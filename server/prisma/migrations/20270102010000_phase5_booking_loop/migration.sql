-- Phase 5 Slice 1: Booking Loop — 1-Tap WhatsApp Supplier Confirmation, Quote-Open Telemetry & 48h Price-Freeze Holds
-- Strictly additive PostgreSQL 16 migration. Zero destructive operations.

-- 1. Honest Quote-Open Telemetry on Inquiry
ALTER TABLE "Inquiry"
  ADD COLUMN IF NOT EXISTS "quoteFirstViewedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "quoteLastViewedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "quoteViewCount" INTEGER NOT NULL DEFAULT 0;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'kc_inq_quote_views_nonneg') THEN
    ALTER TABLE "Inquiry"
      ADD CONSTRAINT "kc_inq_quote_views_nonneg" CHECK ("quoteViewCount" >= 0);
  END IF;
END $$;

-- 2. 48-Hour Price-Freeze Hold columns on RateHold
ALTER TABLE "RateHold"
  ADD COLUMN IF NOT EXISTS "holdKind" TEXT NOT NULL DEFAULT 'CHECKOUT',
  ADD COLUMN IF NOT EXISTS "frozenPricePaise" INTEGER;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'kc_hold_kind_chk') THEN
    ALTER TABLE "RateHold"
      ADD CONSTRAINT "kc_hold_kind_chk" CHECK ("holdKind" IN ('CHECKOUT', 'PRICE_FREEZE'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'kc_hold_frozen_paise_chk') THEN
    ALTER TABLE "RateHold"
      ADD CONSTRAINT "kc_hold_frozen_paise_chk" CHECK ("frozenPricePaise" IS NULL OR "frozenPricePaise" >= 0);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS "kc_hold_user_kind_idx"
  ON "RateHold" ("heldByUserId", "holdKind", "status", "expiresAt");

-- 3. Zero-Login 1-Tap WhatsApp Supplier Confirmation Tokens
CREATE TABLE IF NOT EXISTS "SupplierConfirmationToken" (
  "id" TEXT NOT NULL,
  "tokenHash" TEXT NOT NULL,
  "entityType" TEXT NOT NULL,
  "entityId" TEXT NOT NULL,
  "hotelReservationId" TEXT,
  "bookingId" TEXT,
  "organizationId" TEXT,
  "supplierName" TEXT NOT NULL,
  "supplierPhone" TEXT,
  "itemTitle" TEXT NOT NULL,
  "summaryJson" JSONB NOT NULL DEFAULT '{}'::jsonb,
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "confirmationRef" TEXT,
  "declineReason" TEXT,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "respondedAt" TIMESTAMP(3),
  "createdByUserId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "SupplierConfirmationToken_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "kc_sup_conf_type_chk" CHECK ("entityType" IN ('HOTEL_RESERVATION', 'BOOKING', 'CAB_RESERVATION')),
  CONSTRAINT "kc_sup_conf_status_chk" CHECK ("status" IN ('PENDING', 'CONFIRMED', 'DECLINED', 'EXPIRED', 'REVOKED'))
);

CREATE UNIQUE INDEX IF NOT EXISTS "kc_sup_conf_hash_uq"
  ON "SupplierConfirmationToken" ("tokenHash");

CREATE INDEX IF NOT EXISTS "kc_sup_conf_entity_idx"
  ON "SupplierConfirmationToken" ("entityType", "entityId", "status");

CREATE INDEX IF NOT EXISTS "kc_sup_conf_org_idx"
  ON "SupplierConfirmationToken" ("organizationId", "status", "createdAt");

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'kc_sup_conf_res_fk') THEN
    ALTER TABLE "SupplierConfirmationToken"
      ADD CONSTRAINT "kc_sup_conf_res_fk"
      FOREIGN KEY ("hotelReservationId") REFERENCES "HotelReservation"("id")
      ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'kc_sup_conf_bkg_fk') THEN
    ALTER TABLE "SupplierConfirmationToken"
      ADD CONSTRAINT "kc_sup_conf_bkg_fk"
      FOREIGN KEY ("bookingId") REFERENCES "Booking"("id")
      ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'kc_sup_conf_org_fk') THEN
    ALTER TABLE "SupplierConfirmationToken"
      ADD CONSTRAINT "kc_sup_conf_org_fk"
      FOREIGN KEY ("organizationId") REFERENCES "Organization"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;
