BEGIN;

-- Phase 4 Pillar 2: Unified Verified Reviews & Ratings (PG16 additive migration)
-- Mandatory pre-publication moderation: PENDING -> PUBLISHED | REJECTED.
-- Ambiguous historical records stay unverified (verifiedBooking = false) and PENDING until reconciled.

-- 1. Cab / DriverProfile / VendorListing honest zero defaults
ALTER TABLE "Cab"
  ADD COLUMN IF NOT EXISTS "rating" double precision NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "reviewCount" integer NOT NULL DEFAULT 0;

ALTER TABLE "DriverProfile"
  ADD COLUMN IF NOT EXISTS "reviewCount" integer NOT NULL DEFAULT 0;
ALTER TABLE "DriverProfile"
  ALTER COLUMN "rating" SET DEFAULT 0;

ALTER TABLE "VendorListing"
  ALTER COLUMN "rating" SET DEFAULT 0;

-- 2. Extend PackageReview compatibly
ALTER TABLE "PackageReview"
  ADD COLUMN IF NOT EXISTS "organizationId" text,
  ADD COLUMN IF NOT EXISTS "moderationStatus" text NOT NULL DEFAULT 'PENDING',
  ADD COLUMN IF NOT EXISTS "moderatedById" text,
  ADD COLUMN IF NOT EXISTS "moderatedAt" timestamp(3),
  ADD COLUMN IF NOT EXISTS "rejectionReason" text,
  ADD COLUMN IF NOT EXISTS "moderationHistory" jsonb NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE "PackageReview" DROP CONSTRAINT IF EXISTS "kc_pkg_rev_mod_chk";
ALTER TABLE "PackageReview" ADD CONSTRAINT "kc_pkg_rev_mod_chk"
  CHECK ("moderationStatus" IN ('PENDING', 'PUBLISHED', 'REJECTED'));

ALTER TABLE "PackageReview" DROP CONSTRAINT IF EXISTS "kc_pkg_rev_rating_chk";
ALTER TABLE "PackageReview" ADD CONSTRAINT "kc_pkg_rev_rating_chk"
  CHECK ("rating" >= 1 AND "rating" <= 5);

CREATE INDEX IF NOT EXISTS "kc_pkg_rev_mod_idx"
  ON "PackageReview" ("packageId", "moderationStatus", "createdAt");
CREATE INDEX IF NOT EXISTS "kc_pkg_rev_org_mod_idx"
  ON "PackageReview" ("organizationId", "moderationStatus", "createdAt");

-- Safely deduplicate only impossible duplicate non-null booking reviews? Never delete history:
-- Enforce partial unique index on new/non-conflicting pairs where bookingId is populated.
CREATE UNIQUE INDEX IF NOT EXISTS "kc_pkg_rev_booking_uq"
  ON "PackageReview" ("packageId", "bookingId")
  WHERE "bookingId" IS NOT NULL;

-- 3. Extend HotelReview compatibly
ALTER TABLE "HotelReview"
  ADD COLUMN IF NOT EXISTS "organizationId" text,
  ADD COLUMN IF NOT EXISTS "userId" text,
  ADD COLUMN IF NOT EXISTS "bookingId" text,
  ADD COLUMN IF NOT EXISTS "reservationId" text,
  ADD COLUMN IF NOT EXISTS "verifiedBooking" boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "helpful" integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "moderationStatus" text NOT NULL DEFAULT 'PENDING',
  ADD COLUMN IF NOT EXISTS "moderatedById" text,
  ADD COLUMN IF NOT EXISTS "moderatedAt" timestamp(3),
  ADD COLUMN IF NOT EXISTS "rejectionReason" text,
  ADD COLUMN IF NOT EXISTS "moderationHistory" jsonb NOT NULL DEFAULT '[]'::jsonb;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'kc_hotel_rev_user_fk') THEN
    ALTER TABLE "HotelReview"
      ADD CONSTRAINT "kc_hotel_rev_user_fk"
      FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'kc_hotel_rev_res_fk') THEN
    ALTER TABLE "HotelReview"
      ADD CONSTRAINT "kc_hotel_rev_res_fk"
      FOREIGN KEY ("reservationId") REFERENCES "HotelReservation"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

ALTER TABLE "HotelReview" DROP CONSTRAINT IF EXISTS "kc_hotel_rev_mod_chk";
ALTER TABLE "HotelReview" ADD CONSTRAINT "kc_hotel_rev_mod_chk"
  CHECK ("moderationStatus" IN ('PENDING', 'PUBLISHED', 'REJECTED'));

ALTER TABLE "HotelReview" DROP CONSTRAINT IF EXISTS "kc_hotel_rev_rating_chk";
ALTER TABLE "HotelReview" ADD CONSTRAINT "kc_hotel_rev_rating_chk"
  CHECK ("rating" >= 1 AND "rating" <= 5);

CREATE INDEX IF NOT EXISTS "kc_hotel_rev_mod_idx"
  ON "HotelReview" ("hotelId", "moderationStatus", "createdAt");
CREATE INDEX IF NOT EXISTS "kc_hotel_rev_org_mod_idx"
  ON "HotelReview" ("organizationId", "moderationStatus", "createdAt");
CREATE INDEX IF NOT EXISTS "kc_hotel_rev_user_idx"
  ON "HotelReview" ("userId");

CREATE UNIQUE INDEX IF NOT EXISTS "kc_hotel_rev_booking_uq"
  ON "HotelReview" ("hotelId", "bookingId")
  WHERE "bookingId" IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS "kc_hotel_rev_res_uq"
  ON "HotelReview" ("hotelId", "reservationId")
  WHERE "reservationId" IS NOT NULL;

-- 4. Create CabReview
CREATE TABLE IF NOT EXISTS "CabReview" (
  "id" text PRIMARY KEY,
  "cabId" text NOT NULL,
  "organizationId" text,
  "userId" text NOT NULL,
  "bookingId" text,
  "cabReservationId" text,
  "verifiedBooking" boolean NOT NULL DEFAULT true,
  "userName" text NOT NULL,
  "rating" integer NOT NULL,
  "comment" text NOT NULL DEFAULT '',
  "helpful" integer NOT NULL DEFAULT 0,
  "moderationStatus" text NOT NULL DEFAULT 'PENDING',
  "moderatedById" text,
  "moderatedAt" timestamp(3),
  "rejectionReason" text,
  "moderationHistory" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "createdAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "kc_cab_rev_cab_fk" FOREIGN KEY ("cabId") REFERENCES "Cab"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "kc_cab_rev_user_fk" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "kc_cab_rev_res_fk" FOREIGN KEY ("cabReservationId") REFERENCES "CabReservation"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "kc_cab_rev_mod_chk" CHECK ("moderationStatus" IN ('PENDING', 'PUBLISHED', 'REJECTED')),
  CONSTRAINT "kc_cab_rev_rating_chk" CHECK ("rating" BETWEEN 1 AND 5)
);

CREATE INDEX IF NOT EXISTS "kc_cab_rev_mod_idx"
  ON "CabReview" ("cabId", "moderationStatus", "createdAt");
CREATE INDEX IF NOT EXISTS "kc_cab_rev_org_mod_idx"
  ON "CabReview" ("organizationId", "moderationStatus", "createdAt");
CREATE INDEX IF NOT EXISTS "kc_cab_rev_user_idx"
  ON "CabReview" ("userId");
CREATE UNIQUE INDEX IF NOT EXISTS "kc_cab_rev_res_uq"
  ON "CabReview" ("cabId", "cabReservationId")
  WHERE "cabReservationId" IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS "kc_cab_rev_booking_uq"
  ON "CabReview" ("cabId", "bookingId")
  WHERE "bookingId" IS NOT NULL;

-- 5. Create DriverReview
CREATE TABLE IF NOT EXISTS "DriverReview" (
  "id" text PRIMARY KEY,
  "driverProfileId" text NOT NULL,
  "organizationId" text,
  "userId" text NOT NULL,
  "bookingId" text,
  "cabReservationId" text,
  "verifiedBooking" boolean NOT NULL DEFAULT true,
  "userName" text NOT NULL,
  "rating" integer NOT NULL,
  "comment" text NOT NULL DEFAULT '',
  "helpful" integer NOT NULL DEFAULT 0,
  "moderationStatus" text NOT NULL DEFAULT 'PENDING',
  "moderatedById" text,
  "moderatedAt" timestamp(3),
  "rejectionReason" text,
  "moderationHistory" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "createdAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "kc_drv_rev_drv_fk" FOREIGN KEY ("driverProfileId") REFERENCES "DriverProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "kc_drv_rev_user_fk" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "kc_drv_rev_res_fk" FOREIGN KEY ("cabReservationId") REFERENCES "CabReservation"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "kc_drv_rev_mod_chk" CHECK ("moderationStatus" IN ('PENDING', 'PUBLISHED', 'REJECTED')),
  CONSTRAINT "kc_drv_rev_rating_chk" CHECK ("rating" BETWEEN 1 AND 5)
);

CREATE INDEX IF NOT EXISTS "kc_drv_rev_mod_idx"
  ON "DriverReview" ("driverProfileId", "moderationStatus", "createdAt");
CREATE INDEX IF NOT EXISTS "kc_drv_rev_org_mod_idx"
  ON "DriverReview" ("organizationId", "moderationStatus", "createdAt");
CREATE INDEX IF NOT EXISTS "kc_drv_rev_user_idx"
  ON "DriverReview" ("userId");
CREATE UNIQUE INDEX IF NOT EXISTS "kc_drv_rev_res_uq"
  ON "DriverReview" ("driverProfileId", "cabReservationId")
  WHERE "cabReservationId" IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS "kc_drv_rev_booking_uq"
  ON "DriverReview" ("driverProfileId", "bookingId")
  WHERE "bookingId" IS NOT NULL;

-- 6. Create VendorListingReview
CREATE TABLE IF NOT EXISTS "VendorListingReview" (
  "id" text PRIMARY KEY,
  "vendorListingId" text NOT NULL,
  "organizationId" text,
  "userId" text NOT NULL,
  "bookingId" text,
  "verifiedBooking" boolean NOT NULL DEFAULT true,
  "userName" text NOT NULL,
  "rating" integer NOT NULL,
  "comment" text NOT NULL DEFAULT '',
  "helpful" integer NOT NULL DEFAULT 0,
  "moderationStatus" text NOT NULL DEFAULT 'PENDING',
  "moderatedById" text,
  "moderatedAt" timestamp(3),
  "rejectionReason" text,
  "moderationHistory" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "createdAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "kc_vl_rev_vl_fk" FOREIGN KEY ("vendorListingId") REFERENCES "VendorListing"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "kc_vl_rev_user_fk" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "kc_vl_rev_mod_chk" CHECK ("moderationStatus" IN ('PENDING', 'PUBLISHED', 'REJECTED')),
  CONSTRAINT "kc_vl_rev_rating_chk" CHECK ("rating" BETWEEN 1 AND 5)
);

CREATE INDEX IF NOT EXISTS "kc_vl_rev_mod_idx"
  ON "VendorListingReview" ("vendorListingId", "moderationStatus", "createdAt");
CREATE INDEX IF NOT EXISTS "kc_vl_rev_org_mod_idx"
  ON "VendorListingReview" ("organizationId", "moderationStatus", "createdAt");
CREATE INDEX IF NOT EXISTS "kc_vl_rev_user_idx"
  ON "VendorListingReview" ("userId");
CREATE UNIQUE INDEX IF NOT EXISTS "kc_vl_rev_booking_uq"
  ON "VendorListingReview" ("vendorListingId", "bookingId")
  WHERE "bookingId" IS NOT NULL;

-- 7. Create ReviewInvitation (advisory-locked, retry-safe post-trip review invitation deduplication)
CREATE TABLE IF NOT EXISTS "ReviewInvitation" (
  "id" text PRIMARY KEY,
  "organizationId" text,
  "userId" text NOT NULL,
  "entityType" text NOT NULL,
  "itemId" text NOT NULL,
  "sourceType" text NOT NULL,
  "sourceId" text NOT NULL,
  "dedupeKey" text NOT NULL,
  "emailSent" boolean NOT NULL DEFAULT false,
  "emailSentAt" timestamp(3),
  "invitedAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "completedAt" timestamp(3),
  "createdAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "kc_rev_inv_user_fk" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "kc_rev_inv_type_chk" CHECK ("entityType" IN ('HOTEL', 'PACKAGE', 'CAB', 'DRIVER', 'VENDOR_LISTING'))
);

CREATE UNIQUE INDEX IF NOT EXISTS "kc_review_invite_dedupe_key"
  ON "ReviewInvitation" ("dedupeKey");
CREATE INDEX IF NOT EXISTS "kc_review_invite_user_idx"
  ON "ReviewInvitation" ("userId", "completedAt");
CREATE INDEX IF NOT EXISTS "kc_review_invite_org_idx"
  ON "ReviewInvitation" ("organizationId", "invitedAt");

COMMIT;
