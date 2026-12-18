-- Phase 3: Operator Storefronts, Scoped CMS, Multi-Tenant Meta Leadgen & Durable Webhooks (Non-Destructive Additive Migration)

-- 1. Inquiry external attribution & Meta idempotency keys
ALTER TABLE "Inquiry"
  ADD COLUMN IF NOT EXISTS "externalLeadId" TEXT,
  ADD COLUMN IF NOT EXISTS "metaPageId" TEXT,
  ADD COLUMN IF NOT EXISTS "metaFormId" TEXT,
  ADD COLUMN IF NOT EXISTS "metaAdId" TEXT,
  ADD COLUMN IF NOT EXISTS "campaignAttribution" TEXT;

CREATE INDEX IF NOT EXISTS "Inquiry_organizationId_externalLeadId_idx" ON "Inquiry"("organizationId", "externalLeadId");
CREATE UNIQUE INDEX IF NOT EXISTS "Inquiry_organizationId_externalLeadId_key"
  ON "Inquiry"("organizationId", "externalLeadId")
  WHERE "externalLeadId" IS NOT NULL;

-- 2. Scoped CMS tables (BlogPost, SeasonalCampaign, Curator, SiteContent)
ALTER TABLE "BlogPost"
  ADD COLUMN IF NOT EXISTS "organizationId" TEXT;
ALTER TABLE "SeasonalCampaign"
  ADD COLUMN IF NOT EXISTS "organizationId" TEXT;
ALTER TABLE "Curator"
  ADD COLUMN IF NOT EXISTS "organizationId" TEXT;
ALTER TABLE "SiteContent"
  ADD COLUMN IF NOT EXISTS "organizationId" TEXT;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'BlogPost_organizationId_fkey') THEN
    ALTER TABLE "BlogPost"
      ADD CONSTRAINT "BlogPost_organizationId_fkey"
      FOREIGN KEY ("organizationId") REFERENCES "Organization"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'SeasonalCampaign_organizationId_fkey') THEN
    ALTER TABLE "SeasonalCampaign"
      ADD CONSTRAINT "SeasonalCampaign_organizationId_fkey"
      FOREIGN KEY ("organizationId") REFERENCES "Organization"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Curator_organizationId_fkey') THEN
    ALTER TABLE "Curator"
      ADD CONSTRAINT "Curator_organizationId_fkey"
      FOREIGN KEY ("organizationId") REFERENCES "Organization"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'SiteContent_organizationId_fkey') THEN
    ALTER TABLE "SiteContent"
      ADD CONSTRAINT "SiteContent_organizationId_fkey"
      FOREIGN KEY ("organizationId") REFERENCES "Organization"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

-- Backfill legacy SiteContent/BlogPost/Curator/SeasonalCampaign rows to kc-primary-dmc if present
UPDATE "SiteContent"
SET "organizationId" = 'kc-primary-dmc'
WHERE "organizationId" IS NULL
  AND EXISTS (SELECT 1 FROM "Organization" WHERE "id" = 'kc-primary-dmc');

UPDATE "BlogPost"
SET "organizationId" = 'kc-primary-dmc'
WHERE "organizationId" IS NULL
  AND EXISTS (SELECT 1 FROM "Organization" WHERE "id" = 'kc-primary-dmc');

UPDATE "Curator"
SET "organizationId" = 'kc-primary-dmc'
WHERE "organizationId" IS NULL
  AND EXISTS (SELECT 1 FROM "Organization" WHERE "id" = 'kc-primary-dmc');

UPDATE "SeasonalCampaign"
SET "organizationId" = 'kc-primary-dmc'
WHERE "organizationId" IS NULL
  AND EXISTS (SELECT 1 FROM "Organization" WHERE "id" = 'kc-primary-dmc');

-- Drop old global SiteContent sectionKey unique index cleanly and replace with composite (organizationId, sectionKey)
ALTER TABLE "SiteContent" DROP CONSTRAINT IF EXISTS "SiteContent_sectionKey_key";
DROP INDEX IF EXISTS "SiteContent_sectionKey_key";

CREATE UNIQUE INDEX IF NOT EXISTS "SiteContent_organizationId_sectionKey_key" ON "SiteContent"("organizationId", "sectionKey");
CREATE UNIQUE INDEX IF NOT EXISTS "SiteContent_global_null_sectionKey_key" ON "SiteContent"("sectionKey") WHERE "organizationId" IS NULL;
CREATE INDEX IF NOT EXISTS "SiteContent_organizationId_sectionKey_idx" ON "SiteContent"("organizationId", "sectionKey");
CREATE INDEX IF NOT EXISTS "BlogPost_organizationId_createdAt_idx" ON "BlogPost"("organizationId", "createdAt");
CREATE INDEX IF NOT EXISTS "SeasonalCampaign_organizationId_createdAt_idx" ON "SeasonalCampaign"("organizationId", "createdAt");
CREATE INDEX IF NOT EXISTS "Curator_organizationId_createdAt_idx" ON "Curator"("organizationId", "createdAt");

-- 3. Multi-Tenant Meta Page Bindings
CREATE TABLE IF NOT EXISTS "MetaPageBinding" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "pageId" TEXT NOT NULL,
  "pageName" TEXT,
  "adAccountId" TEXT,
  "encryptedPageToken" TEXT,
  "verifyToken" TEXT,
  "defaultPipelineStage" TEXT NOT NULL DEFAULT 'QUOTE_SENT',
  "routingStrategy" TEXT NOT NULL DEFAULT 'ROUND_ROBIN',
  "defaultPriceMarginPct" DOUBLE PRECISION NOT NULL DEFAULT 18.0,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "lastWebhookAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "MetaPageBinding_pkey" PRIMARY KEY ("id")
);

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'MetaPageBinding_organizationId_fkey') THEN
    ALTER TABLE "MetaPageBinding"
      ADD CONSTRAINT "MetaPageBinding_organizationId_fkey"
      FOREIGN KEY ("organizationId") REFERENCES "Organization"("id")
      ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS "MetaPageBinding_pageId_key" ON "MetaPageBinding"("pageId");
CREATE INDEX IF NOT EXISTS "MetaPageBinding_organizationId_isActive_idx" ON "MetaPageBinding"("organizationId", "isActive");

-- 4. Durable Idempotent Webhook Event Log
CREATE TABLE IF NOT EXISTS "WebhookEventLog" (
  "id" TEXT NOT NULL,
  "provider" TEXT NOT NULL,
  "externalEventId" TEXT NOT NULL,
  "organizationId" TEXT,
  "payloadHash" TEXT NOT NULL,
  "rawPayload" TEXT,
  "status" TEXT NOT NULL DEFAULT 'RECEIVED',
  "attempts" INTEGER NOT NULL DEFAULT 1,
  "errorMessage" TEXT,
  "processedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "WebhookEventLog_pkey" PRIMARY KEY ("id")
);

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'WebhookEventLog_organizationId_fkey') THEN
    ALTER TABLE "WebhookEventLog"
      ADD CONSTRAINT "WebhookEventLog_organizationId_fkey"
      FOREIGN KEY ("organizationId") REFERENCES "Organization"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS "WebhookEventLog_provider_externalEventId_key" ON "WebhookEventLog"("provider", "externalEventId");
CREATE INDEX IF NOT EXISTS "WebhookEventLog_status_createdAt_idx" ON "WebhookEventLog"("status", "createdAt");
CREATE INDEX IF NOT EXISTS "WebhookEventLog_organizationId_createdAt_idx" ON "WebhookEventLog"("organizationId", "createdAt");
