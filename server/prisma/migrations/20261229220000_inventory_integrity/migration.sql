BEGIN;

CREATE INDEX "RateHold_resourceKey_status_expiresAt_idx"
  ON "RateHold" ("resourceKey","status","expiresAt");
CREATE INDEX "InventoryChange_organizationId_entityType_itemId_id_idx"
  ON "InventoryChange" ("organizationId","entityType","itemId","id");
ALTER TABLE "InventoryChange"
  ADD COLUMN "eventName" TEXT NOT NULL DEFAULT 'inventory-updated';

-- PostgreSQL considers NaN greater than ordinary numbers. Check an upper
-- bound too, and reject malformed or sub-paise negotiated amounts.
CREATE FUNCTION kc_buyer_rates_valid(rates jsonb) RETURNS boolean
LANGUAGE plpgsql IMMUTABLE STRICT AS $$
DECLARE entry record; amount numeric; n integer := 0;
BEGIN
  IF jsonb_typeof(rates) <> 'object' THEN RETURN false; END IF;
  FOR entry IN SELECT * FROM jsonb_each(rates) LOOP
    n := n + 1;
    IF n > 100 OR entry.key !~ '^[a-zA-Z0-9_-]{1,120}$' OR jsonb_typeof(entry.value) <> 'number'
      THEN RETURN false; END IF;
    amount := entry.value::numeric;
    IF amount NOT BETWEEN 0 AND 9999999999.99 OR round(amount,2) <> amount THEN RETURN false; END IF;
  END LOOP;
  RETURN true;
END $$;

ALTER TABLE "InventoryAllotment" ADD CONSTRAINT kc_tariffs CHECK (
  "retailRate" <= 9999999999.99 AND "netRate" <= 9999999999.99
  AND round("netRate"::numeric,2)::float8 = "netRate"
  AND kc_buyer_rates_valid("buyerRates")
) NOT VALID;
ALTER TABLE "InventoryAllotment" ADD CONSTRAINT kc_service_day CHECK (
  "allotmentDate" = date_trunc('day',"allotmentDate")
  AND ("slotStart" IS NULL OR ("vendorListingId" IS NOT NULL AND "entityType"='LISTING'
    AND "resourceKey"='LISTING:' || "vendorListingId" || ':SLOT:' || "slotStart"))
) NOT VALID;

CREATE FUNCTION kc_protect_hold() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD."requestHash" IS NOT NULL AND
    ((NEW."requestHash",NEW."requestKey",NEW."priceSnapshot",NEW."netRate",NEW."resourceKey",
      NEW."startDate",NEW."endDate",NEW."partySize",NEW."quantityHeld",NEW."itemId",
      NEW."entityType",NEW."slotStart",NEW."quoteId",NEW."heldByUserId",NEW."roomCategory")
      IS DISTINCT FROM
     (OLD."requestHash",OLD."requestKey",OLD."priceSnapshot",OLD."netRate",OLD."resourceKey",
      OLD."startDate",OLD."endDate",OLD."partySize",OLD."quantityHeld",OLD."itemId",
      OLD."entityType",OLD."slotStart",OLD."quoteId",OLD."heldByUserId",OLD."roomCategory")
     OR (OLD."bookingId" IS NOT NULL AND OLD."bookingId" IS DISTINCT FROM NEW."bookingId")
     OR (OLD."reservationId" IS NOT NULL AND OLD."reservationId" IS DISTINCT FROM NEW."reservationId")
     OR (NEW.status <> OLD.status AND NOT (
       (OLD.status='ACTIVE' AND NEW.status IN ('CONVERTED','RELEASED','EXPIRED')) OR
       (OLD.status='CONVERTED' AND NEW.status='RELEASED')))) THEN
    RAISE EXCEPTION 'INVENTORY_CONFLICT: immutable commitment or invalid transition';
  END IF;
  IF OLD.status='ACTIVE' AND NEW.status='CONVERTED' AND
     OLD."expiresAt" <= clock_timestamp() AT TIME ZONE 'UTC' THEN
    RAISE EXCEPTION 'INVENTORY_CONFLICT: expired commitment';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER kc_protect_hold BEFORE UPDATE ON "RateHold"
  FOR EACH ROW EXECUTE FUNCTION kc_protect_hold();

-- kc_dispatch_capacity and kc_fleet_calendar run alphabetically. Make their
-- exclusive ends agree for legacy same-day input; never accept reversed trips.
CREATE FUNCTION kc_dispatch_bounds() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status IN ('ALLOCATED','PENDING_DISPATCH','DISPATCHED','AT_PICKUP','ON_TRIP','IN_PROGRESS')
     AND (TG_OP='INSERT' OR (OLD."startDate",OLD."endDate") IS DISTINCT FROM (NEW."startDate",NEW."endDate")
          OR OLD.status NOT IN ('ALLOCATED','PENDING_DISPATCH','DISPATCHED','AT_PICKUP','ON_TRIP','IN_PROGRESS')) THEN
    IF NEW."endDate" < NEW."startDate" THEN
      RAISE EXCEPTION 'INVENTORY_CONFLICT: invalid trip dates';
    ELSIF NEW."endDate" = NEW."startDate" THEN
      NEW."endDate" := date_trunc('day', NEW."startDate" + interval '5:30') + interval '1 day' - interval '5:30';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER kc_dispatch_bounds BEFORE INSERT OR UPDATE ON "CabReservation"
  FOR EACH ROW EXECUTE FUNCTION kc_dispatch_bounds();

-- A process tailing all tenants needs a single commit order. The earlier
-- per-tenant locks could also deadlock when two transactions touched both
-- supplier and buyer in opposite order. Lock only during deferred append,
-- BEFORE the statement allocates any BIGSERIAL defaults (sequence CACHE 1).
CREATE FUNCTION kc_journal_gate() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('kc:inventory-journal:v1',0));
  RETURN NULL;
END $$;
CREATE TRIGGER kc_journal_gate BEFORE INSERT ON "InventoryChange"
  FOR EACH STATEMENT EXECUTE FUNCTION kc_journal_gate();

CREATE FUNCTION kc_note_inventory(tenant text, kind text, item text, event_name text DEFAULT 'inventory-updated')
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF item IS NULL OR tenant IS NULL THEN RETURN; END IF;
  INSERT INTO "InventoryChange" ("organizationId","entityType","itemId","transactionId","eventName","createdAt")
    VALUES (tenant,kind,item,txid_current(),event_name,clock_timestamp() AT TIME ZONE 'UTC') ON CONFLICT DO NOTHING;
END $$;

-- Preserve the first cause for each item in a transaction. A deleted parent
-- journals itself; a cascading child must never fall back to another tenant.
CREATE OR REPLACE FUNCTION kc_inventory_change() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE rec jsonb; kind text; item text; tenant text;
BEGIN
  rec := CASE WHEN TG_OP='DELETE' THEN to_jsonb(OLD) ELSE to_jsonb(NEW) END;
  IF TG_TABLE_NAME IN ('InventoryAllotment','RateHold') THEN
    kind := CASE WHEN rec->>'entityType'='HOUSEBOAT' THEN 'HOTEL' ELSE rec->>'entityType' END;
    item := coalesce(rec->>'hotelId',rec->>'cabId',rec->>'vendorListingId',rec->>'packageId',rec->>'itemId');
    tenant := coalesce(rec->>'supplierOrgId',rec->>'organizationId','kc-primary-dmc');
  ELSIF TG_TABLE_NAME IN ('HotelRoom','HotelReservation','RoomCategory','SeasonalRate') THEN
    kind := 'HOTEL';
    item := rec->>'hotelId';
    IF TG_TABLE_NAME='SeasonalRate' THEN
      SELECT "hotelId" INTO item FROM "RoomCategory" WHERE id=rec->>'categoryId';
    END IF;
    SELECT coalesce("organizationId",'kc-primary-dmc') INTO tenant FROM "Hotel" WHERE id=item;
  ELSIF TG_TABLE_NAME='CabReservation' THEN
    kind := 'CAB';
    item := rec->>'cabId';
    SELECT coalesce("organizationId",'kc-primary-dmc') INTO tenant FROM "Cab" WHERE id=item;
  ELSE
    kind := CASE WHEN TG_TABLE_NAME='VendorListing' THEN 'LISTING' ELSE upper(TG_TABLE_NAME) END;
    tenant := coalesce(rec->>'organizationId','kc-primary-dmc');
    item := rec->>'id';
    IF TG_OP='UPDATE' AND OLD."organizationId" IS DISTINCT FROM NEW."organizationId" THEN
      PERFORM kc_note_inventory(coalesce(OLD."organizationId",'kc-primary-dmc'),kind,item);
    END IF;
  END IF;
  PERFORM kc_note_inventory(tenant,kind,item,
    CASE WHEN TG_TABLE_NAME='InventoryAllotment' THEN 'allotment-updated' ELSE 'inventory-updated' END);
  RETURN NULL;
END $$;

CREATE OR REPLACE FUNCTION kc_related_inventory_change() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE rec jsonb; previous jsonb; driver text; affected record;
BEGIN
  rec := CASE WHEN TG_OP='DELETE' THEN to_jsonb(OLD) ELSE to_jsonb(NEW) END;
  previous := CASE WHEN TG_OP='UPDATE' THEN to_jsonb(OLD) END;
  IF TG_TABLE_NAME='RateHold' THEN
    IF rec->>'buyerOrgId' IS DISTINCT FROM rec->>'supplierOrgId' THEN
      PERFORM kc_note_inventory(rec->>'buyerOrgId',rec->>'entityType',rec->>'itemId');
    END IF;
    IF rec->>'entityType'<>'CAB' THEN RETURN NULL; END IF;
  END IF;
  IF TG_TABLE_NAME='DriverProfile' AND TG_OP='UPDATE' AND
     (rec->>'status',rec->>'approvalStatus',rec->>'activeVehicleId') IS NOT DISTINCT FROM
     (previous->>'status',previous->>'approvalStatus',previous->>'activeVehicleId') THEN RETURN NULL; END IF;
  driver := CASE WHEN TG_TABLE_NAME='DriverProfile' THEN rec->>'id' ELSE rec->>'driverProfileId' END;
  FOR affected IN SELECT id,coalesce("organizationId",'kc-primary-dmc') AS org FROM "Cab"
    WHERE "driverProfileId" IN (driver,previous->>'driverProfileId') OR id=previous->>'cabId' LOOP
    PERFORM kc_note_inventory(affected.org,'CAB',affected.id);
  END LOOP;
  RETURN NULL;
END $$;

CREATE FUNCTION kc_maintenance_change() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE affected record;
BEGIN
  FOR affected IN
    WITH calendars AS (
      SELECT OLD.content AS doc, OLD."organizationId" AS tenant WHERE TG_OP <> 'INSERT' AND OLD."sectionKey"='fleet_operations'
      UNION ALL
      SELECT NEW.content, NEW."organizationId" WHERE TG_OP <> 'DELETE' AND NEW."sectionKey"='fleet_operations'
    ), blocks AS (
      SELECT coalesce(tenant,'kc-primary-dmc') AS org, b->>'cabId' AS id, b
      FROM calendars, LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(doc->'manualBlockings')='array'
        THEN doc->'manualBlockings' ELSE '[]'::jsonb END) b
    )
    SELECT org,blocks.id FROM blocks JOIN "Cab" c ON c.id=blocks.id AND coalesce(c."organizationId",'kc-primary-dmc')=org
      GROUP BY org,blocks.id,b HAVING count(*)=1
  LOOP
    PERFORM kc_note_inventory(affected.org,'CAB',affected.id);
  END LOOP;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER kc_maintenance_journal AFTER INSERT OR UPDATE OR DELETE ON "SiteContent"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION kc_maintenance_change();
COMMIT;
