-- Phase 4: Consumer Marketplace Schema Extensions (Additive Expand Migration)

ALTER TABLE "Package"
  ADD COLUMN IF NOT EXISTS "category" TEXT NOT NULL DEFAULT 'Holiday Packages';

CREATE INDEX IF NOT EXISTS "Package_category_isActive_moderationStatus_idx"
  ON "Package"("category", "isActive", "moderationStatus");

ALTER TABLE "Inquiry"
  ADD COLUMN IF NOT EXISTS "consentAccepted" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "utmSource" TEXT,
  ADD COLUMN IF NOT EXISTS "utmMedium" TEXT,
  ADD COLUMN IF NOT EXISTS "utmCampaign" TEXT;

ALTER TABLE "PackageReview"
  ADD COLUMN IF NOT EXISTS "bookingId" TEXT,
  ADD COLUMN IF NOT EXISTS "verifiedBooking" BOOLEAN NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS "PackageReview_packageId_isVerified_idx"
  ON "PackageReview"("packageId", "isVerified");

CREATE TABLE IF NOT EXISTS "HomepageCollection" (
  "id" TEXT NOT NULL,
  "slug" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "subtitle" TEXT,
  "sectionType" TEXT NOT NULL DEFAULT 'FEATURED_PRODUCTS',
  "organizationId" TEXT,
  "visibilityRule" TEXT NOT NULL DEFAULT 'ALL',
  "configJson" JSONB NOT NULL DEFAULT '{}'::jsonb,
  "sortOrder" INTEGER NOT NULL DEFAULT 0,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "startsAt" TIMESTAMP(3),
  "endsAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "HomepageCollection_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "HomepageCollection_slug_key" ON "HomepageCollection"("slug");
CREATE INDEX IF NOT EXISTS "HomepageCollection_isActive_sortOrder_idx" ON "HomepageCollection"("isActive", "sortOrder");
CREATE INDEX IF NOT EXISTS "HomepageCollection_organizationId_sortOrder_idx" ON "HomepageCollection"("organizationId", "sortOrder");

DO $$ BEGIN
  ALTER TABLE "HomepageCollection"
    ADD CONSTRAINT "HomepageCollection_organizationId_fkey"
    FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS "WishlistItem" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "organizationId" TEXT,
  "itemType" TEXT NOT NULL,
  "itemId" TEXT NOT NULL,
  "titleSnapshot" TEXT,
  "priceSnapshot" DOUBLE PRECISION,
  "imageSnapshot" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "WishlistItem_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "WishlistItem_userId_itemType_itemId_key"
  ON "WishlistItem"("userId", "itemType", "itemId");
CREATE INDEX IF NOT EXISTS "WishlistItem_userId_createdAt_idx"
  ON "WishlistItem"("userId", "createdAt");

DO $$ BEGIN
  ALTER TABLE "WishlistItem"
    ADD CONSTRAINT "WishlistItem_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "WishlistItem"
    ADD CONSTRAINT "WishlistItem_organizationId_fkey"
    FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS "InquiryQuote" (
  "id" TEXT NOT NULL,
  "inquiryId" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "summary" TEXT,
  "priceInr" DECIMAL(12, 2) NOT NULL,
  "currency" TEXT NOT NULL DEFAULT 'INR',
  "inclusionsJson" JSONB,
  "cancellationPolicy" TEXT,
  "validUntil" TIMESTAMP(3),
  "status" TEXT NOT NULL DEFAULT 'SUBMITTED',
  "createdByUserId" TEXT,
  "acceptedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "InquiryQuote_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "InquiryQuote_inquiryId_status_idx"
  ON "InquiryQuote"("inquiryId", "status");
CREATE INDEX IF NOT EXISTS "InquiryQuote_organizationId_createdAt_idx"
  ON "InquiryQuote"("organizationId", "createdAt");

DO $$ BEGIN
  ALTER TABLE "InquiryQuote"
    ADD CONSTRAINT "InquiryQuote_inquiryId_fkey"
    FOREIGN KEY ("inquiryId") REFERENCES "Inquiry"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "InquiryQuote"
    ADD CONSTRAINT "InquiryQuote_organizationId_fkey"
    FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS "MarketplaceEvent" (
  "id" TEXT NOT NULL,
  "eventType" TEXT NOT NULL,
  "sessionHash" TEXT NOT NULL,
  "userId" TEXT,
  "organizationId" TEXT,
  "itemType" TEXT,
  "itemId" TEXT,
  "metadataJson" JSONB,
  "consentGranted" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "MarketplaceEvent_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "MarketplaceEvent_eventType_createdAt_idx"
  ON "MarketplaceEvent"("eventType", "createdAt");
CREATE INDEX IF NOT EXISTS "MarketplaceEvent_organizationId_createdAt_idx"
  ON "MarketplaceEvent"("organizationId", "createdAt");

DO $$ BEGIN
  ALTER TABLE "MarketplaceEvent"
    ADD CONSTRAINT "MarketplaceEvent_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "MarketplaceEvent"
    ADD CONSTRAINT "MarketplaceEvent_organizationId_fkey"
    FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;
