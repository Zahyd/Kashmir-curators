BEGIN;

-- 1. Notification deduplication key (allows multiple NULLs; prevents duplicate event delivery across retries)
ALTER TABLE "Notification"
  ADD COLUMN IF NOT EXISTS "dedupeKey" text;

CREATE UNIQUE INDEX IF NOT EXISTS "kc_notification_dedupe_key"
  ON "Notification" ("dedupeKey");

-- 2. RecoveryProposal lifecycle, supplier confirmation, recovery linkage & immutable audit fields
ALTER TABLE "RecoveryProposal"
  ADD COLUMN IF NOT EXISTS "supplierConfirmedById" text,
  ADD COLUMN IF NOT EXISTS "supplierConfirmedAt" timestamp(3),
  ADD COLUMN IF NOT EXISTS "recoveredById" text,
  ADD COLUMN IF NOT EXISTS "recoveredAt" timestamp(3),
  ADD COLUMN IF NOT EXISTS "recoveredReservationId" text,
  ADD COLUMN IF NOT EXISTS "expiredAt" timestamp(3),
  ADD COLUMN IF NOT EXISTS "expiredReason" text,
  ADD COLUMN IF NOT EXISTS "originalPricePaise" bigint,
  ADD COLUMN IF NOT EXISTS "priceDeltaPaise" bigint,
  ADD COLUMN IF NOT EXISTS "auditHistory" jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS "termsVersion" integer NOT NULL DEFAULT 1;

CREATE INDEX IF NOT EXISTS "kc_recovery_supplier_idx"
  ON "RecoveryProposal" ("supplierId", status, "expiresAt");

-- Keep existing kc_recovery_one_winner partial unique index intact:
-- UNIQUE ("bookingId") WHERE status IN ('APPROVED','SUPPLIER_CONFIRMED','RECOVERED').
-- Fixing SUPPLIER_CONFIRMED -> EXPIRED below prevents stuck holds from blocking future recoveries.

ALTER TABLE "RecoveryProposal" DROP CONSTRAINT IF EXISTS "kc_recovery_state";
ALTER TABLE "RecoveryProposal" ADD CONSTRAINT "kc_recovery_state" CHECK (
  (status IN ('PROPOSED','EXPIRED') AND num_nonnulls("approvedAt","approvedById","holdId") = 0
    AND num_nonnulls("supplierConfirmedAt","supplierConfirmedById","recoveredAt","recoveredById","recoveredReservationId") = 0)
  OR (status IN ('APPROVED','EXPIRED') AND num_nonnulls("approvedAt","approvedById","holdId") = 3
    AND num_nonnulls("recoveredAt","recoveredById","recoveredReservationId") = 0)
  OR (status IN ('SUPPLIER_CONFIRMED','EXPIRED')
    AND num_nonnulls("approvedAt","approvedById","holdId","supplierConfirmedAt","supplierConfirmedById") = 5
    AND num_nonnulls("recoveredAt","recoveredById","recoveredReservationId") = 0)
  OR (status = 'RECOVERED'
    AND num_nonnulls("approvedAt","approvedById","holdId","supplierConfirmedAt","supplierConfirmedById",
                     "recoveredAt","recoveredById","recoveredReservationId") = 8)
);

-- 3. Upgrade kc_recovery_guard() to support full PROPOSED -> APPROVED -> SUPPLIER_CONFIRMED -> RECOVERED lifecycle
--    plus safe SUPPLIER_CONFIRMED -> EXPIRED reconciliation when the backing hold expires/releases.
CREATE OR REPLACE FUNCTION kc_recovery_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  now_utc timestamp := clock_timestamp() AT TIME ZONE 'UTC';
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF num_nonnulls(NEW."hotelId", NEW."cabId", NEW."vendorListingId") <> 1 OR NEW.status <> 'PROPOSED' THEN
      RAISE EXCEPTION 'INVENTORY_CONFLICT: invalid replacement';
    END IF;
    RETURN NEW;
  END IF;

  -- Preserve all commercial & resource snapshot columns immutably
  IF (OLD."impactId", OLD."bookingId", OLD."organizationId", OLD."entityType", OLD."itemId", OLD."roomCategory",
      OLD."slotStart", OLD.quantity, OLD."partySize", OLD."startDate", OLD."endDate", OLD."priceSnapshot", OLD."expiresAt",
      OLD."createdById", OLD."supplierId", OLD."resourceKey", OLD."driverProfileId",
      OLD."originalPricePaise", OLD."priceDeltaPaise", OLD."termsVersion") IS DISTINCT FROM
     (NEW."impactId", NEW."bookingId", NEW."organizationId", NEW."entityType", NEW."itemId", NEW."roomCategory",
      NEW."slotStart", NEW.quantity, NEW."partySize", NEW."startDate", NEW."endDate", NEW."priceSnapshot", NEW."expiresAt",
      NEW."createdById", NEW."supplierId", NEW."resourceKey", NEW."driverProfileId",
      NEW."originalPricePaise", NEW."priceDeltaPaise", NEW."termsVersion")
     OR (OLD."holdId" IS NOT NULL AND (OLD."holdId", OLD."approvedAt", OLD."approvedById") IS DISTINCT FROM
         (NEW."holdId", NEW."approvedAt", NEW."approvedById"))
     OR (OLD."supplierConfirmedAt" IS NOT NULL AND (OLD."supplierConfirmedAt", OLD."supplierConfirmedById") IS DISTINCT FROM
         (NEW."supplierConfirmedAt", NEW."supplierConfirmedById"))
     OR (OLD."recoveredAt" IS NOT NULL AND (OLD."recoveredAt", OLD."recoveredById", OLD."recoveredReservationId") IS DISTINCT FROM
         (NEW."recoveredAt", NEW."recoveredById", NEW."recoveredReservationId"))
     OR (NEW.status <> OLD.status AND NOT (
       (OLD.status = 'PROPOSED' AND NEW.status IN ('APPROVED','EXPIRED')) OR
       (OLD.status = 'APPROVED' AND NEW.status IN ('EXPIRED','SUPPLIER_CONFIRMED')) OR
       (OLD.status = 'SUPPLIER_CONFIRMED' AND NEW.status IN ('EXPIRED','RECOVERED'))
     )) THEN
    RAISE EXCEPTION 'INVENTORY_CONFLICT: immutable proposal or invalid transition';
  END IF;

  IF OLD.status = 'PROPOSED' AND NEW.status = 'APPROVED' THEN
    IF NEW."expiresAt" <= now_utc OR NOT EXISTS (
      SELECT 1 FROM "RateHold" h WHERE h.id = NEW."holdId" AND h.status = 'ACTIVE'
        AND h."expiresAt" > now_utc
        AND h."supplierOrgId" = NEW."organizationId" AND h."entityType" = NEW."entityType" AND h."itemId" = NEW."itemId"
        AND h."startDate" = NEW."startDate" AND h."endDate" = NEW."endDate" AND h."quantityHeld" = NEW.quantity
        AND h."partySize" = NEW."partySize" AND h."priceSnapshot" = NEW."priceSnapshot"
        AND h."resourceKey" IS NOT DISTINCT FROM NEW."resourceKey"
        AND h."driverProfileId" IS NOT DISTINCT FROM NEW."driverProfileId"
        AND h."slotStart" IS NOT DISTINCT FROM NEW."slotStart" AND h."roomCategory" IS NOT DISTINCT FROM NEW."roomCategory"
        AND h."bookingId" IS NULL AND h."quoteId" IS NULL AND h."buyerOrgId" IS NULL
    ) THEN
      RAISE EXCEPTION 'INVENTORY_CONFLICT: proposal expired or hold mismatch';
    END IF;
  END IF;

  IF OLD.status = 'APPROVED' AND NEW.status = 'SUPPLIER_CONFIRMED' THEN
    IF NOT EXISTS (
      SELECT 1 FROM "RateHold" h WHERE h.id = NEW."holdId" AND h.status = 'ACTIVE'
        AND h."expiresAt" > now_utc
    ) THEN
      RAISE EXCEPTION 'INVENTORY_CONFLICT: backing hold expired before supplier confirmation';
    END IF;
  END IF;

  IF OLD.status = 'SUPPLIER_CONFIRMED' AND NEW.status = 'EXPIRED' THEN
    IF EXISTS (
      SELECT 1 FROM "RateHold" h WHERE h.id = NEW."holdId"
        AND h.status = 'ACTIVE' AND h."expiresAt" > now_utc
    ) THEN
      RAISE EXCEPTION 'INVENTORY_CONFLICT: cannot expire supplier-confirmed proposal while hold is active';
    END IF;
    IF EXISTS (
      SELECT 1 FROM "RateHold" h WHERE h.id = NEW."holdId" AND h.status = 'CONVERTED'
    ) THEN
      RAISE EXCEPTION 'INVENTORY_CONFLICT: cannot expire proposal with a converted hold';
    END IF;
  END IF;

  IF OLD.status = 'SUPPLIER_CONFIRMED' AND NEW.status = 'RECOVERED' THEN
    IF NOT EXISTS (
      SELECT 1 FROM "RateHold" h WHERE h.id = NEW."holdId" AND h.status = 'CONVERTED'
    ) THEN
      RAISE EXCEPTION 'INVENTORY_CONFLICT: recovery completion requires a converted replacement hold';
    END IF;
  END IF;

  RETURN NEW;
END $$;

-- 4. Upgrade kc_recovery_hold_state() so RELEASED/EXPIRED holds expire BOTH APPROVED and SUPPLIER_CONFIRMED
--    proposals cleanly, unblocking kc_recovery_one_winner for subsequent recovery proposals.
CREATE OR REPLACE FUNCTION kc_recovery_hold_state() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  now_utc timestamp := clock_timestamp() AT TIME ZONE 'UTC';
  reason text;
  entry jsonb;
BEGIN
  IF NEW.status = 'CONVERTED' AND EXISTS (
    SELECT 1 FROM "RecoveryProposal" WHERE "holdId" = NEW.id AND status <> 'SUPPLIER_CONFIRMED'
  ) THEN
    RAISE EXCEPTION 'INVENTORY_CONFLICT: recovery requires supplier confirmation';
  ELSIF NEW.status IN ('RELEASED','EXPIRED') THEN
    reason := CASE WHEN NEW.status = 'EXPIRED' THEN 'HOLD_EXPIRED' ELSE 'HOLD_RELEASED' END;
    entry := jsonb_build_object(
      'status', 'EXPIRED',
      'actorId', 'system:hold-trigger',
      'actorRole', 'system',
      'at', to_char(now_utc, 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
      'note', reason
    );
    UPDATE "RecoveryProposal"
      SET status = 'EXPIRED',
          "expiredAt" = COALESCE("expiredAt", now_utc),
          "expiredReason" = COALESCE("expiredReason", reason),
          "auditHistory" = COALESCE("auditHistory", '[]'::jsonb) || jsonb_build_array(entry),
          "updatedAt" = now_utc
      WHERE "holdId" = NEW.id AND status IN ('APPROVED', 'SUPPLIER_CONFIRMED');
  END IF;
  RETURN NULL;
END $$;

COMMIT;
