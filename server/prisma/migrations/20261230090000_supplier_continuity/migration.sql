BEGIN;

CREATE TABLE "ListingSeasonalRate" (
  id text CONSTRAINT kc_listing_rate_pk PRIMARY KEY,
  "listingId" text NOT NULL CONSTRAINT kc_listing_rate_listing_fk
    REFERENCES "VendorListing"(id) ON DELETE CASCADE ON UPDATE CASCADE,
  "seasonName" text NOT NULL,
  "startDate" date NOT NULL, "endDate" date NOT NULL,
  "flatRate" numeric(12,2), multiplier numeric(6,4),
  "isActive" boolean NOT NULL DEFAULT true,
  "createdAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" timestamp(3) NOT NULL,
  CONSTRAINT kc_listing_rate_dates CHECK ("startDate" <= "endDate" AND length(btrim("seasonName")) BETWEEN 1 AND 100),
  CONSTRAINT kc_listing_rate_price CHECK (
    num_nonnulls("flatRate",multiplier) = 1 AND
    ("flatRate" IS NULL OR "flatRate" BETWEEN 0 AND 9999999999.99) AND
    (multiplier IS NULL OR multiplier BETWEEN 0.0001 AND 10)
  )
);
CREATE INDEX kc_listing_rate_window_idx ON "ListingSeasonalRate" ("listingId","isActive","startDate","endDate");

-- The writer locks VendorListing before reading the window, just like a
-- hold. Guard other READ COMMITTED writers too, without requiring btree_gist.
CREATE FUNCTION kc_listing_rate_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='UPDATE' AND NEW."listingId" <> OLD."listingId" THEN
    RAISE EXCEPTION 'INVENTORY_CONFLICT: cannot reassign a tariff';
  END IF;
  PERFORM id FROM "VendorListing" WHERE id = NEW."listingId" FOR UPDATE;
  IF NEW."isActive" AND EXISTS (
    SELECT 1 FROM "ListingSeasonalRate" r WHERE r."listingId" = NEW."listingId"
      AND r."isActive" AND r.id <> NEW.id
      AND r."startDate" <= NEW."endDate" AND r."endDate" >= NEW."startDate"
  ) THEN RAISE EXCEPTION 'INVENTORY_CONFLICT: overlapping listing rates'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER kc_listing_rate_guard BEFORE INSERT OR UPDATE ON "ListingSeasonalRate"
  FOR EACH ROW EXECUTE FUNCTION kc_listing_rate_guard();

CREATE FUNCTION kc_listing_rate_change() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE item text; tenant text;
BEGIN
  item := CASE WHEN TG_OP='DELETE' THEN OLD."listingId" ELSE NEW."listingId" END;
  SELECT coalesce("organizationId",'kc-primary-dmc') INTO tenant FROM "VendorListing" WHERE id=item;
  PERFORM kc_note_inventory(tenant,'LISTING',item);
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER kc_listing_rate_journal AFTER INSERT OR UPDATE OR DELETE ON "ListingSeasonalRate"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION kc_listing_rate_change();

CREATE TABLE "RecoveryProposal" (
  id text CONSTRAINT kc_recovery_pk PRIMARY KEY,
  "impactId" text NOT NULL CONSTRAINT kc_recovery_impact_fk
    REFERENCES "DisruptionImpact"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  "bookingId" text NOT NULL CONSTRAINT kc_recovery_booking_fk
    REFERENCES "Booking"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  "organizationId" text NOT NULL CONSTRAINT kc_recovery_org_fk
    REFERENCES "Organization"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  "supplierId" text CONSTRAINT kc_recovery_supplier_fk REFERENCES "Supplier"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  "resourceKey" text, "driverProfileId" text,
  "entityType" text NOT NULL, "itemId" text NOT NULL,
  "hotelId" text CONSTRAINT kc_recovery_hotel_fk REFERENCES "Hotel"(id) ON DELETE SET NULL ON UPDATE CASCADE,
  "cabId" text CONSTRAINT kc_recovery_cab_fk REFERENCES "Cab"(id) ON DELETE SET NULL ON UPDATE CASCADE,
  "vendorListingId" text CONSTRAINT kc_recovery_listing_fk REFERENCES "VendorListing"(id) ON DELETE SET NULL ON UPDATE CASCADE,
  "roomCategory" text, "slotStart" text, quantity integer NOT NULL, "partySize" integer NOT NULL,
  "startDate" date NOT NULL, "endDate" date NOT NULL,
  "priceSnapshot" jsonb NOT NULL, status text NOT NULL DEFAULT 'PROPOSED',
  "expiresAt" timestamp(3) NOT NULL, "createdById" text NOT NULL,
  "approvedById" text, "approvedAt" timestamp(3),
  "holdId" text CONSTRAINT kc_recovery_hold_fk REFERENCES "RateHold"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  "createdAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" timestamp(3) NOT NULL,
  CONSTRAINT kc_recovery_selection CHECK (
    "endDate" - "startDate" BETWEEN 1 AND 60 AND quantity > 0 AND "partySize" >= quantity
    AND "entityType" IN ('HOTEL','CAB','LISTING')
    AND ("hotelId" IS NULL OR ("entityType"='HOTEL' AND "itemId"="hotelId"))
    AND ("cabId" IS NULL OR ("entityType"='CAB' AND "itemId"="cabId"))
    AND ("vendorListingId" IS NULL OR ("entityType"='LISTING' AND "itemId"="vendorListingId"))
  ),
  CONSTRAINT kc_recovery_state CHECK (
    (status IN ('PROPOSED','EXPIRED') AND num_nonnulls("approvedAt","approvedById","holdId")=0)
    OR (status IN ('APPROVED','EXPIRED','SUPPLIER_CONFIRMED','RECOVERED')
        AND num_nonnulls("approvedAt","approvedById","holdId")=3)
  )
);
CREATE UNIQUE INDEX kc_recovery_hold_key ON "RecoveryProposal" ("holdId");
-- Even separate advisories about one booking cannot win competing approvals.
CREATE UNIQUE INDEX kc_recovery_one_winner ON "RecoveryProposal" ("bookingId")
  WHERE status IN ('APPROVED','SUPPLIER_CONFIRMED','RECOVERED');
CREATE INDEX kc_recovery_impact_idx ON "RecoveryProposal" ("impactId","createdAt");
CREATE INDEX kc_recovery_booking_idx ON "RecoveryProposal" ("bookingId",status);
CREATE INDEX kc_recovery_expiry_idx ON "RecoveryProposal" ("organizationId",status,"expiresAt");

CREATE FUNCTION kc_recovery_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='INSERT' THEN
    IF num_nonnulls(NEW."hotelId",NEW."cabId",NEW."vendorListingId") <> 1 OR NEW.status <> 'PROPOSED' THEN
      RAISE EXCEPTION 'INVENTORY_CONFLICT: invalid replacement';
    END IF;
  ELSIF (OLD."impactId",OLD."bookingId",OLD."organizationId",OLD."entityType",OLD."itemId",OLD."roomCategory",
         OLD."slotStart",OLD.quantity,OLD."partySize",OLD."startDate",OLD."endDate",OLD."priceSnapshot",OLD."expiresAt",
         OLD."createdById",OLD."supplierId",OLD."resourceKey",OLD."driverProfileId") IS DISTINCT FROM
        (NEW."impactId",NEW."bookingId",NEW."organizationId",NEW."entityType",NEW."itemId",NEW."roomCategory",
         NEW."slotStart",NEW.quantity,NEW."partySize",NEW."startDate",NEW."endDate",NEW."priceSnapshot",NEW."expiresAt",
         NEW."createdById",NEW."supplierId",NEW."resourceKey",NEW."driverProfileId")
    OR (OLD."holdId" IS NOT NULL AND (OLD."holdId",OLD."approvedAt",OLD."approvedById") IS DISTINCT FROM
        (NEW."holdId",NEW."approvedAt",NEW."approvedById"))
    OR (NEW.status <> OLD.status AND NOT (
      (OLD.status='PROPOSED' AND NEW.status IN ('APPROVED','EXPIRED')) OR
      (OLD.status='APPROVED' AND NEW.status IN ('EXPIRED','SUPPLIER_CONFIRMED')) OR
      (OLD.status='SUPPLIER_CONFIRMED' AND NEW.status='RECOVERED'))) THEN
    RAISE EXCEPTION 'INVENTORY_CONFLICT: immutable proposal or invalid transition';
  END IF;
  IF TG_OP='UPDATE' AND OLD.status='PROPOSED' AND NEW.status='APPROVED' THEN
    IF NEW."expiresAt" <= clock_timestamp() AT TIME ZONE 'UTC' OR NOT EXISTS (
      SELECT 1 FROM "RateHold" h WHERE h.id=NEW."holdId" AND h.status='ACTIVE'
        AND h."expiresAt" > clock_timestamp() AT TIME ZONE 'UTC'
        AND h."supplierOrgId"=NEW."organizationId" AND h."entityType"=NEW."entityType" AND h."itemId"=NEW."itemId"
        AND h."startDate"=NEW."startDate" AND h."endDate"=NEW."endDate" AND h."quantityHeld"=NEW.quantity
        AND h."partySize"=NEW."partySize" AND h."priceSnapshot"=NEW."priceSnapshot"
        AND h."resourceKey" IS NOT DISTINCT FROM NEW."resourceKey"
        AND h."driverProfileId" IS NOT DISTINCT FROM NEW."driverProfileId"
        AND h."slotStart" IS NOT DISTINCT FROM NEW."slotStart" AND h."roomCategory" IS NOT DISTINCT FROM NEW."roomCategory"
        AND h."bookingId" IS NULL AND h."quoteId" IS NULL AND h."buyerOrgId" IS NULL
    ) THEN RAISE EXCEPTION 'INVENTORY_CONFLICT: proposal expired or hold mismatch'; END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER kc_recovery_guard BEFORE INSERT OR UPDATE ON "RecoveryProposal"
  FOR EACH ROW EXECUTE FUNCTION kc_recovery_guard();

-- A normal desk/checkout conversion cannot bypass supplier confirmation.
-- The existing expiry worker owns the hold and counter transitions.
CREATE FUNCTION kc_recovery_hold_state() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status='CONVERTED' AND EXISTS (
    SELECT 1 FROM "RecoveryProposal" WHERE "holdId"=NEW.id AND status<>'SUPPLIER_CONFIRMED'
  ) THEN
    RAISE EXCEPTION 'INVENTORY_CONFLICT: recovery requires supplier confirmation';
  ELSIF NEW.status IN ('RELEASED','EXPIRED') THEN
    UPDATE "RecoveryProposal" SET status='EXPIRED',"updatedAt"=clock_timestamp() AT TIME ZONE 'UTC'
      WHERE "holdId"=NEW.id AND status='APPROVED';
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER kc_recovery_hold_state AFTER UPDATE OF status ON "RateHold"
  FOR EACH ROW WHEN (OLD.status IS DISTINCT FROM NEW.status) EXECUTE FUNCTION kc_recovery_hold_state();

CREATE TABLE "EmergencyAllotment" (
  id text CONSTRAINT kc_emergency_pk PRIMARY KEY, "actionId" text NOT NULL,
  "advisoryId" text NOT NULL CONSTRAINT kc_emergency_advisory_fk
    REFERENCES "TravelAdvisory"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  "organizationId" text NOT NULL CONSTRAINT kc_emergency_org_fk
    REFERENCES "Organization"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  "supplierId" text CONSTRAINT kc_emergency_supplier_fk REFERENCES "Supplier"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  "allotmentId" text NOT NULL CONSTRAINT kc_emergency_pool_fk
    REFERENCES "InventoryAllotment"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  "resourceKey" text NOT NULL, "allotmentDate" date NOT NULL,
  "previousUnits" integer NOT NULL, "totalUnits" integer NOT NULL,
  "authorizedById" text NOT NULL, "createdAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT kc_emergency_increase CHECK ("previousUnits" >= 0 AND "totalUnits" > "previousUnits")
);
CREATE UNIQUE INDEX kc_emergency_action_key ON "EmergencyAllotment" ("actionId","allotmentId");
CREATE INDEX kc_emergency_pool_idx ON "EmergencyAllotment" ("allotmentId");
CREATE INDEX kc_emergency_advisory_idx ON "EmergencyAllotment" ("organizationId","advisoryId");

-- Include time waiting for inventory and journal locks in the authority
-- window. A failed deferred check rolls back the counters and the journal.
CREATE FUNCTION kc_emergency_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE at_commit timestamp := clock_timestamp() AT TIME ZONE 'UTC';
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM "TravelAdvisory" a WHERE a.id=NEW."advisoryId" AND a."isVerified"
      AND upper(btrim(a.status)) IN ('CAUTION','RESTRICTED','CLOSED')
      AND (a."validFrom" IS NULL OR a."validFrom"<=at_commit)
      AND (a."validUntil" IS NULL OR a."validUntil">at_commit)
  ) OR NOT EXISTS (
    SELECT 1 FROM "InventoryAllotment" i WHERE i.id=NEW."allotmentId" AND NOT i."isBlocked"
      AND i."organizationId"=NEW."organizationId" AND i."resourceKey"=NEW."resourceKey"
      AND i."allotmentDate"=NEW."allotmentDate" AND i."totalUnits"=NEW."totalUnits"
  ) THEN RAISE EXCEPTION 'INVENTORY_CONFLICT: advisory expired or release changed'; END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER kc_emergency_guard AFTER INSERT ON "EmergencyAllotment"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION kc_emergency_guard();

-- Legacy settlement membership is TEXT. Malformed records must suppress
-- publication, without throwing a cast error or counting a partial payout.
CREATE FUNCTION kc_settlement_members(raw_ids text) RETURNS text[]
LANGUAGE plpgsql IMMUTABLE STRICT AS $$
DECLARE ids jsonb; members text[];
BEGIN
  ids := raw_ids::jsonb;
  IF jsonb_typeof(ids) <> 'array' OR jsonb_array_length(ids) = 0 THEN RETURN NULL; END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(ids) AS e(val) WHERE jsonb_typeof(val) <> 'string')
    THEN RETURN NULL; END IF;
  SELECT array_agg(val) INTO members FROM jsonb_array_elements_text(ids) AS e(val);
  RETURN members;
EXCEPTION WHEN data_exception THEN RETURN NULL;
END $$;
COMMIT;
