-- Additive migration: extend Supplier with Partner Hub lifecycle, location, compliance & categoryDetails columns
ALTER TABLE "Supplier"
  ADD COLUMN IF NOT EXISTS "location" TEXT DEFAULT 'Srinagar',
  ADD COLUMN IF NOT EXISTS "gstin" TEXT,
  ADD COLUMN IF NOT EXISTS "payoutUpiOrBank" TEXT,
  ADD COLUMN IF NOT EXISTS "categoryDetails" TEXT,
  ADD COLUMN IF NOT EXISTS "verificationStatus" TEXT NOT NULL DEFAULT 'PENDING',
  ADD COLUMN IF NOT EXISTS "remarks" TEXT,
  ADD COLUMN IF NOT EXISTS "reviewedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "reviewedBy" TEXT,
  ADD COLUMN IF NOT EXISTS "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN IF NOT EXISTS "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- Safe non-destructive status backfill for already-verified suppliers or users with verified listings
UPDATE "Supplier" s
SET "verificationStatus" = 'VERIFIED'
WHERE s."verificationStatus" = 'PENDING'
  AND s."userId" IS NOT NULL
  AND (
    EXISTS (
      SELECT 1 FROM "User" u
      WHERE u."id" = s."userId" AND LOWER(u."role") IN ('supplier', 'vendor')
    )
    OR EXISTS (
      SELECT 1 FROM "VendorListing" vl
      WHERE vl."vendorId" = s."userId" AND UPPER(vl."verificationStatus") = 'VERIFIED'
    )
  );

CREATE INDEX IF NOT EXISTS "Supplier_email_idx" ON "Supplier"("email");
CREATE INDEX IF NOT EXISTS "Supplier_verificationStatus_idx" ON "Supplier"("verificationStatus");
