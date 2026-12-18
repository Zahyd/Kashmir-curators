-- Phase 2: Unified Supply Catalog, Moderation, Inventory Allotments & Rate Holds (Non-Destructive Additive Migration)

-- 1. Package tenancy, marketplace visibility & moderation
ALTER TABLE "Package"
  ADD COLUMN IF NOT EXISTS "organizationId" TEXT,
  ADD COLUMN IF NOT EXISTS "visibilityScope" TEXT NOT NULL DEFAULT 'MARKETPLACE_SHARED',
  ADD COLUMN IF NOT EXISTS "moderationStatus" TEXT NOT NULL DEFAULT 'VERIFIED',
  ADD COLUMN IF NOT EXISTS "cancellationPolicy" TEXT,
  ADD COLUMN IF NOT EXISTS "taxRatePct" DOUBLE PRECISION DEFAULT 5.0;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Package_organizationId_fkey') THEN
    ALTER TABLE "Package"
      ADD CONSTRAINT "Package_organizationId_fkey"
      FOREIGN KEY ("organizationId") REFERENCES "Organization"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

UPDATE "Package"
SET "organizationId" = (SELECT "id" FROM "Organization" WHERE "id" = 'kc-primary-dmc' LIMIT 1)
WHERE "organizationId" IS NULL
  AND EXISTS (SELECT 1 FROM "Organization" WHERE "id" = 'kc-primary-dmc');

CREATE INDEX IF NOT EXISTS "Package_organizationId_createdAt_idx" ON "Package"("organizationId", "createdAt");
CREATE INDEX IF NOT EXISTS "Package_visibilityScope_moderationStatus_isActive_idx" ON "Package"("visibilityScope", "moderationStatus", "isActive");

-- 2. Hotel visibility & moderation
ALTER TABLE "Hotel"
  ADD COLUMN IF NOT EXISTS "visibilityScope" TEXT NOT NULL DEFAULT 'MARKETPLACE_SHARED',
  ADD COLUMN IF NOT EXISTS "moderationStatus" TEXT NOT NULL DEFAULT 'VERIFIED';

CREATE INDEX IF NOT EXISTS "Hotel_visibilityScope_moderationStatus_isActive_idx" ON "Hotel"("visibilityScope", "moderationStatus", "isActive");

-- 3. Cab visibility
ALTER TABLE "Cab"
  ADD COLUMN IF NOT EXISTS "visibilityScope" TEXT NOT NULL DEFAULT 'MARKETPLACE_SHARED';

CREATE INDEX IF NOT EXISTS "Cab_visibilityScope_verificationStatus_isActive_idx" ON "Cab"("visibilityScope", "verificationStatus", "isActive");

-- 4. VendorListing canonical supply references, visibility & moderation audit fields
ALTER TABLE "VendorListing"
  ADD COLUMN IF NOT EXISTS "hotelId" TEXT,
  ADD COLUMN IF NOT EXISTS "cabId" TEXT,
  ADD COLUMN IF NOT EXISTS "packageId" TEXT,
  ADD COLUMN IF NOT EXISTS "visibilityScope" TEXT NOT NULL DEFAULT 'MARKETPLACE_SHARED',
  ADD COLUMN IF NOT EXISTS "moderatedBy" TEXT,
  ADD COLUMN IF NOT EXISTS "moderatedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "moderationNotes" TEXT;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'VendorListing_hotelId_fkey') THEN
    ALTER TABLE "VendorListing"
      ADD CONSTRAINT "VendorListing_hotelId_fkey"
      FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'VendorListing_cabId_fkey') THEN
    ALTER TABLE "VendorListing"
      ADD CONSTRAINT "VendorListing_cabId_fkey"
      FOREIGN KEY ("cabId") REFERENCES "Cab"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'VendorListing_packageId_fkey') THEN
    ALTER TABLE "VendorListing"
      ADD CONSTRAINT "VendorListing_packageId_fkey"
      FOREIGN KEY ("packageId") REFERENCES "Package"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS "VendorListing_verificationStatus_visibilityScope_isActive_idx" ON "VendorListing"("verificationStatus", "visibilityScope", "isActive");
CREATE INDEX IF NOT EXISTS "VendorListing_hotelId_idx" ON "VendorListing"("hotelId");
CREATE INDEX IF NOT EXISTS "VendorListing_cabId_idx" ON "VendorListing"("cabId");
CREATE INDEX IF NOT EXISTS "VendorListing_packageId_idx" ON "VendorListing"("packageId");

-- 5. Backfill missing HotelReservation.secureToken before disabling legacy UUID public fallback (P2-3)
UPDATE "HotelReservation"
SET "secureToken" = md5(random()::text || clock_timestamp()::text || "id"::text)
WHERE "secureToken" IS NULL OR "secureToken" = '';

-- 6. InventoryAllotment transactional stock ledger
CREATE TABLE IF NOT EXISTS "InventoryAllotment" (
  "id" TEXT NOT NULL,
  "resourceKey" TEXT NOT NULL,
  "entityType" TEXT NOT NULL,
  "organizationId" TEXT,
  "hotelId" TEXT,
  "cabId" TEXT,
  "packageId" TEXT,
  "vendorListingId" TEXT,
  "roomCategoryName" TEXT,
  "allotmentDate" TIMESTAMP(3) NOT NULL,
  "totalUnits" INTEGER NOT NULL DEFAULT 1,
  "bookedUnits" INTEGER NOT NULL DEFAULT 0,
  "heldUnits" INTEGER NOT NULL DEFAULT 0,
  "netRate" DOUBLE PRECISION,
  "isBlocked" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "InventoryAllotment_pkey" PRIMARY KEY ("id")
);

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'InventoryAllotment_organizationId_fkey') THEN
    ALTER TABLE "InventoryAllotment"
      ADD CONSTRAINT "InventoryAllotment_organizationId_fkey"
      FOREIGN KEY ("organizationId") REFERENCES "Organization"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'InventoryAllotment_hotelId_fkey') THEN
    ALTER TABLE "InventoryAllotment"
      ADD CONSTRAINT "InventoryAllotment_hotelId_fkey"
      FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id")
      ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'InventoryAllotment_cabId_fkey') THEN
    ALTER TABLE "InventoryAllotment"
      ADD CONSTRAINT "InventoryAllotment_cabId_fkey"
      FOREIGN KEY ("cabId") REFERENCES "Cab"("id")
      ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'InventoryAllotment_packageId_fkey') THEN
    ALTER TABLE "InventoryAllotment"
      ADD CONSTRAINT "InventoryAllotment_packageId_fkey"
      FOREIGN KEY ("packageId") REFERENCES "Package"("id")
      ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'InventoryAllotment_vendorListingId_fkey') THEN
    ALTER TABLE "InventoryAllotment"
      ADD CONSTRAINT "InventoryAllotment_vendorListingId_fkey"
      FOREIGN KEY ("vendorListingId") REFERENCES "VendorListing"("id")
      ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS "InventoryAllotment_resourceKey_allotmentDate_key" ON "InventoryAllotment"("resourceKey", "allotmentDate");
CREATE INDEX IF NOT EXISTS "InventoryAllotment_organizationId_allotmentDate_idx" ON "InventoryAllotment"("organizationId", "allotmentDate");
CREATE INDEX IF NOT EXISTS "InventoryAllotment_hotelId_allotmentDate_idx" ON "InventoryAllotment"("hotelId", "allotmentDate");
CREATE INDEX IF NOT EXISTS "InventoryAllotment_cabId_allotmentDate_idx" ON "InventoryAllotment"("cabId", "allotmentDate");
CREATE INDEX IF NOT EXISTS "InventoryAllotment_packageId_allotmentDate_idx" ON "InventoryAllotment"("packageId", "allotmentDate");

-- 7. RateHold transactional expiry-tracked inventory lock
CREATE TABLE IF NOT EXISTS "RateHold" (
  "id" TEXT NOT NULL,
  "holdCode" TEXT NOT NULL,
  "buyerOrgId" TEXT,
  "supplierOrgId" TEXT,
  "heldByUserId" TEXT,
  "entityType" TEXT NOT NULL,
  "itemId" TEXT NOT NULL,
  "hotelId" TEXT,
  "cabId" TEXT,
  "packageId" TEXT,
  "vendorListingId" TEXT,
  "roomCategory" TEXT,
  "title" TEXT NOT NULL,
  "netRate" DOUBLE PRECISION NOT NULL,
  "quantityHeld" INTEGER NOT NULL DEFAULT 1,
  "startDate" TIMESTAMP(3) NOT NULL,
  "endDate" TIMESTAMP(3) NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'ACTIVE',
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "releasedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "RateHold_pkey" PRIMARY KEY ("id")
);

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'RateHold_buyerOrgId_fkey') THEN
    ALTER TABLE "RateHold"
      ADD CONSTRAINT "RateHold_buyerOrgId_fkey"
      FOREIGN KEY ("buyerOrgId") REFERENCES "Organization"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'RateHold_supplierOrgId_fkey') THEN
    ALTER TABLE "RateHold"
      ADD CONSTRAINT "RateHold_supplierOrgId_fkey"
      FOREIGN KEY ("supplierOrgId") REFERENCES "Organization"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'RateHold_hotelId_fkey') THEN
    ALTER TABLE "RateHold"
      ADD CONSTRAINT "RateHold_hotelId_fkey"
      FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'RateHold_cabId_fkey') THEN
    ALTER TABLE "RateHold"
      ADD CONSTRAINT "RateHold_cabId_fkey"
      FOREIGN KEY ("cabId") REFERENCES "Cab"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'RateHold_packageId_fkey') THEN
    ALTER TABLE "RateHold"
      ADD CONSTRAINT "RateHold_packageId_fkey"
      FOREIGN KEY ("packageId") REFERENCES "Package"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'RateHold_vendorListingId_fkey') THEN
    ALTER TABLE "RateHold"
      ADD CONSTRAINT "RateHold_vendorListingId_fkey"
      FOREIGN KEY ("vendorListingId") REFERENCES "VendorListing"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS "RateHold_holdCode_key" ON "RateHold"("holdCode");
CREATE INDEX IF NOT EXISTS "RateHold_buyerOrgId_status_idx" ON "RateHold"("buyerOrgId", "status");
CREATE INDEX IF NOT EXISTS "RateHold_supplierOrgId_status_idx" ON "RateHold"("supplierOrgId", "status");
CREATE INDEX IF NOT EXISTS "RateHold_status_expiresAt_idx" ON "RateHold"("status", "expiresAt");
CREATE INDEX IF NOT EXISTS "RateHold_itemId_status_idx" ON "RateHold"("itemId", "status");
