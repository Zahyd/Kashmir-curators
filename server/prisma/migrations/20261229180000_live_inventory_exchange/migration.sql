BEGIN;

ALTER TABLE "InventoryAllotment"
  ADD COLUMN "retailRate" DECIMAL(12,2),
  ADD COLUMN "buyerRates" JSONB,
  ADD COLUMN "minOccupancy" INTEGER,
  ADD COLUMN "maxOccupancy" INTEGER,
  ADD COLUMN "slotStart" TEXT,
  ADD COLUMN "slotEnd" TEXT,
  ADD CONSTRAINT "inventory_capacity" CHECK (
    "heldUnits" >= 0 AND "bookedUnits" >= 0 AND "totalUnits" >= 0
    AND "heldUnits" <= "totalUnits" - "bookedUnits"
    AND "netRate" >= 0 AND "retailRate" >= 0
  ) NOT VALID,
  ADD CONSTRAINT "inventory_occupancy" CHECK (
    "minOccupancy" > 0 AND "maxOccupancy" > 0 AND "minOccupancy" <= "maxOccupancy"
  ),
  ADD CONSTRAINT "inventory_slot" CHECK (
    ("slotStart" IS NULL AND "slotEnd" IS NULL) OR
    ("slotStart" IS NOT NULL AND "slotEnd" IS NOT NULL AND "slotStart" < "slotEnd"
      AND "slotStart" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
      AND "slotEnd" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$')
  );
CREATE INDEX "InventoryAllotment_vendorListingId_allotmentDate_idx"
  ON "InventoryAllotment" ("vendorListingId", "allotmentDate");

ALTER TABLE "RateHold"
  ADD COLUMN "requestKey" TEXT,
  ADD COLUMN "requestHash" TEXT,
  ADD COLUMN "resourceKey" TEXT,
  ADD COLUMN "slotStart" TEXT,
  ADD COLUMN "driverProfileId" TEXT,
  ADD COLUMN "partySize" INTEGER,
  ADD COLUMN "priceSnapshot" JSONB,
  ADD COLUMN "quoteId" TEXT,
  ADD COLUMN "bookingId" TEXT,
  ADD COLUMN "reservationId" TEXT,
  ADD CONSTRAINT "hold_quantity_dates" CHECK (
    "quantityHeld" > 0 AND "partySize" > 0 AND "endDate" > "startDate"
  ) NOT VALID;
CREATE UNIQUE INDEX "RateHold_requestKey_key" ON "RateHold" ("requestKey");
CREATE UNIQUE INDEX "RateHold_bookingId_key" ON "RateHold" ("bookingId");
CREATE UNIQUE INDEX "RateHold_reservationId_key" ON "RateHold" ("reservationId");
CREATE INDEX "RateHold_quoteId_status_idx" ON "RateHold" ("quoteId","status");
CREATE UNIQUE INDEX "one_live_commitment_per_quote" ON "RateHold" ("quoteId")
  WHERE "status" IN ('ACTIVE','CONVERTED');
CREATE INDEX "RateHold_driverProfileId_status_startDate_endDate_idx"
  ON "RateHold" ("driverProfileId","status","startDate","endDate");

-- All dispatch writers, including legacy automation and driver acceptance, share
-- the vehicle and chauffeur locks taken by the exchange. Times are stored as UTC.
CREATE FUNCTION kc_guard_dispatch() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  vehicle "Cab"%ROWTYPE;
  finish timestamp := CASE WHEN NEW."endDate" > NEW."startDate" THEN NEW."endDate"
                            ELSE NEW."startDate" + interval '1 day' END;
  first_day timestamp := date_trunc('day', NEW."startDate" + interval '5:30');
  last_day timestamp := date_trunc('day', finish + interval '5:30' - interval '1 millisecond');
BEGIN
  IF NEW.status NOT IN ('ALLOCATED','PENDING_DISPATCH','DISPATCHED','AT_PICKUP','ON_TRIP','IN_PROGRESS') THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' AND OLD.status IN ('ALLOCATED','PENDING_DISPATCH','DISPATCHED','AT_PICKUP','ON_TRIP','IN_PROGRESS')
     AND (OLD."cabId",OLD."driverProfileId",OLD."startDate",OLD."endDate",OLD."travelersCount")
         IS NOT DISTINCT FROM (NEW."cabId",NEW."driverProfileId",NEW."startDate",NEW."endDate",NEW."travelersCount")
     THEN RETURN NEW; END IF;
  IF NEW."cabId" IS NOT NULL THEN
    SELECT * INTO vehicle FROM "Cab" WHERE id = NEW."cabId" FOR UPDATE;
    IF NOT FOUND OR NOT vehicle."isActive" OR vehicle."verificationStatus" <> 'APPROVED' OR
       (vehicle."organizationId" IS DISTINCT FROM NEW."organizationId" AND vehicle."organizationId" IS NOT NULL
        AND vehicle."visibilityScope" <> 'MARKETPLACE_SHARED') OR
       (vehicle."driverProfileId" IS NOT NULL AND NEW."driverProfileId" IS NOT NULL AND
        vehicle."driverProfileId" <> NEW."driverProfileId") OR
       NEW."travelersCount" NOT BETWEEN 1 AND vehicle.capacity THEN
      RAISE EXCEPTION 'INVENTORY_CONFLICT: vehicle capacity or approval';
    END IF;
    NEW."driverProfileId" := coalesce(NEW."driverProfileId", vehicle."driverProfileId");
  END IF;
  IF NEW."driverProfileId" IS NOT NULL THEN
    PERFORM 1 FROM "DriverProfile" WHERE id = NEW."driverProfileId" AND "approvalStatus" = 'APPROVED' FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'INVENTORY_CONFLICT: chauffeur approval'; END IF;
  END IF;
  IF EXISTS (SELECT FROM "CabReservation" r WHERE r.id <> NEW.id
             AND (r."cabId" = NEW."cabId" OR r."driverProfileId" = NEW."driverProfileId")
             AND r.status IN ('ALLOCATED','PENDING_DISPATCH','DISPATCHED','AT_PICKUP','ON_TRIP','IN_PROGRESS')
             AND r."startDate" < finish AND (CASE WHEN r."endDate" > r."startDate" THEN r."endDate"
               ELSE r."startDate" + interval '1 day' END) > NEW."startDate")
     OR EXISTS (SELECT FROM "RateHold" h WHERE h.status = 'ACTIVE' AND h."expiresAt" > clock_timestamp() AT TIME ZONE 'UTC'
               AND (h."cabId" = NEW."cabId" OR h."driverProfileId" = NEW."driverProfileId")
               AND h."startDate" <= last_day AND h."endDate" > first_day)
     OR EXISTS (SELECT FROM "InventoryAllotment" a WHERE a."cabId" = NEW."cabId"
               AND a."allotmentDate" BETWEEN first_day AND last_day
               AND (a."isBlocked" OR a."totalUnits" <= a."bookedUnits")) THEN
    RAISE EXCEPTION 'INVENTORY_CONFLICT: vehicle or chauffeur unavailable';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER kc_dispatch_capacity BEFORE INSERT OR UPDATE ON "CabReservation"
  FOR EACH ROW EXECUTE FUNCTION kc_guard_dispatch();

CREATE TABLE "InventoryChange" (
  "id" BIGSERIAL PRIMARY KEY,
  "organizationId" TEXT NOT NULL,
  "entityType" TEXT NOT NULL,
  "itemId" TEXT NOT NULL,
  "transactionId" BIGINT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX "InventoryChange_organizationId_entityType_itemId_transactionId_key"
  ON "InventoryChange" ("organizationId","entityType","itemId","transactionId");
CREATE INDEX "InventoryChange_organizationId_id_idx" ON "InventoryChange" ("organizationId","id");
CREATE INDEX "InventoryChange_createdAt_idx" ON "InventoryChange" ("createdAt");

-- The deferred journal is also the SSE replay log. Serialize only the final
-- append per organization so a higher cursor can never commit before a lower one.
CREATE FUNCTION kc_inventory_change() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  rec jsonb;
  kind text;
  item text;
  owner_id text;
BEGIN
  rec := CASE WHEN TG_OP = 'DELETE' THEN to_jsonb(OLD) ELSE to_jsonb(NEW) END;
  IF TG_TABLE_NAME IN ('InventoryAllotment','RateHold') THEN
    kind := CASE WHEN rec->>'entityType' = 'HOUSEBOAT' THEN 'HOTEL' ELSE rec->>'entityType' END;
    item := coalesce(rec->>'hotelId', rec->>'cabId', rec->>'vendorListingId', rec->>'packageId', rec->>'itemId');
    owner_id := coalesce(rec->>'supplierOrgId',rec->>'organizationId');
  ELSIF TG_TABLE_NAME IN ('HotelRoom','HotelReservation','RoomCategory','SeasonalRate') THEN
    kind := 'HOTEL';
    item := rec->>'hotelId';
    IF TG_TABLE_NAME = 'SeasonalRate' THEN
      SELECT "hotelId" INTO item FROM "RoomCategory" WHERE id = rec->>'categoryId';
    END IF;
    SELECT "organizationId" INTO owner_id FROM "Hotel" WHERE id = item;
  ELSIF TG_TABLE_NAME = 'CabReservation' THEN
    kind := 'CAB';
    item := rec->>'cabId';
    SELECT "organizationId" INTO owner_id FROM "Cab" WHERE id = item;
  ELSE
    kind := CASE WHEN TG_TABLE_NAME = 'VendorListing' THEN 'LISTING' ELSE upper(TG_TABLE_NAME) END;
    owner_id := rec->>'organizationId';
    item := rec->>'id';
  END IF;
  IF item IS NULL THEN RETURN NULL; END IF;
  owner_id := coalesce(owner_id,'kc-primary-dmc');
  PERFORM pg_advisory_xact_lock(hashtextextended('inventory-events:' || owner_id,0));
  INSERT INTO "InventoryChange" ("organizationId","entityType","itemId","transactionId")
    VALUES (owner_id,kind,item,txid_current()) ON CONFLICT DO NOTHING;
  RETURN NULL;
END $$;
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['InventoryAllotment','RateHold','HotelRoom','HotelReservation','CabReservation',
                            'RoomCategory','SeasonalRate','Hotel','Cab','VendorListing','Package'] LOOP
    EXECUTE format('CREATE CONSTRAINT TRIGGER kc_inventory_journal AFTER INSERT OR UPDATE OR DELETE ON %I
                    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION kc_inventory_change()', t);
  END LOOP;
END $$;
COMMIT;
