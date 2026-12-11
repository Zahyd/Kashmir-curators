-- Phase 0 Security Hardening: non-destructive additive columns for session revocation & tenant-scoped portal keys
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "sessionVersion" INTEGER NOT NULL DEFAULT 0;

ALTER TABLE "PortalAccessKey" ADD COLUMN IF NOT EXISTS "organizationId" TEXT;

CREATE INDEX IF NOT EXISTS "PortalAccessKey_organizationId_idx" ON "PortalAccessKey"("organizationId");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'PortalAccessKey_organizationId_fkey'
  ) THEN
    ALTER TABLE "PortalAccessKey"
      ADD CONSTRAINT "PortalAccessKey_organizationId_fkey"
      FOREIGN KEY ("organizationId") REFERENCES "Organization"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;
