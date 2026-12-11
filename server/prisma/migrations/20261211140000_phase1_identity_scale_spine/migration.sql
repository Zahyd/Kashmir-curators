-- Phase 1: Multi-Tenant Identity, Auth & PostgreSQL Scale Spine (Non-Destructive Additive Migration)

-- 1. Harden Organization for verified custom domains, marketplace fee basis points, and verified flag
ALTER TABLE "Organization"
  ADD COLUMN IF NOT EXISTS "domainVerifiedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "platformCommissionBps" INTEGER NOT NULL DEFAULT 1000,
  ADD COLUMN IF NOT EXISTS "isMarketplaceVerified" BOOLEAN NOT NULL DEFAULT false;

UPDATE "Organization" SET "domain" = NULL WHERE "domain" IS NOT NULL AND BTRIM("domain") = '';

CREATE UNIQUE INDEX IF NOT EXISTS "Organization_domain_key" ON "Organization"("domain");

-- 2. OrganizationMembership table linking Users <-> Organizations cleanly
CREATE TABLE IF NOT EXISTS "OrganizationMembership" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "role" TEXT NOT NULL DEFAULT 'member',
  "status" TEXT NOT NULL DEFAULT 'ACTIVE',
  "isDefault" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "OrganizationMembership_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "OrganizationMembership_userId_organizationId_key"
  ON "OrganizationMembership"("userId", "organizationId");
CREATE INDEX IF NOT EXISTS "OrganizationMembership_organizationId_status_idx"
  ON "OrganizationMembership"("organizationId", "status");
CREATE INDEX IF NOT EXISTS "OrganizationMembership_userId_status_idx"
  ON "OrganizationMembership"("userId", "status");

DO $$ BEGIN
  ALTER TABLE "OrganizationMembership"
    ADD CONSTRAINT "OrganizationMembership_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "OrganizationMembership"
    ADD CONSTRAINT "OrganizationMembership_organizationId_fkey"
    FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- 3. PortalAccessKey SHA-256 hash column + unique index
ALTER TABLE "PortalAccessKey"
  ADD COLUMN IF NOT EXISTS "accessKeyHash" TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS "PortalAccessKey_accessKeyHash_key" ON "PortalAccessKey"("accessKeyHash");
CREATE INDEX IF NOT EXISTS "PortalAccessKey_accessKeyHash_idx" ON "PortalAccessKey"("accessKeyHash");
CREATE INDEX IF NOT EXISTS "PortalAccessKey_organizationId_createdAt_idx" ON "PortalAccessKey"("organizationId", "createdAt");

-- 4. Additive organizationId + composite indexes across operational models
ALTER TABLE "Supplier" ADD COLUMN IF NOT EXISTS "organizationId" TEXT;
ALTER TABLE "VendorListing" ADD COLUMN IF NOT EXISTS "organizationId" TEXT;
ALTER TABLE "VendorSettlement" ADD COLUMN IF NOT EXISTS "organizationId" TEXT;
ALTER TABLE "DriverPayout" ADD COLUMN IF NOT EXISTS "organizationId" TEXT;
ALTER TABLE "DriverSosAlert" ADD COLUMN IF NOT EXISTS "organizationId" TEXT;
ALTER TABLE "TransactionLedger" ADD COLUMN IF NOT EXISTS "organizationId" TEXT;
ALTER TABLE "AuditLog" ADD COLUMN IF NOT EXISTS "organizationId" TEXT;
ALTER TABLE "Notification" ADD COLUMN IF NOT EXISTS "organizationId" TEXT;
ALTER TABLE "WhatsAppMessage" ADD COLUMN IF NOT EXISTS "organizationId" TEXT;
ALTER TABLE "EmailDispatchRecord" ADD COLUMN IF NOT EXISTS "organizationId" TEXT;
ALTER TABLE "InboundEmailLog" ADD COLUMN IF NOT EXISTS "organizationId" TEXT;
ALTER TABLE "AiAgentActionLog" ADD COLUMN IF NOT EXISTS "organizationId" TEXT;
ALTER TABLE "LeadActivity" ADD COLUMN IF NOT EXISTS "organizationId" TEXT;
ALTER TABLE "LeadNote" ADD COLUMN IF NOT EXISTS "organizationId" TEXT;
ALTER TABLE "FollowUpReminder" ADD COLUMN IF NOT EXISTS "organizationId" TEXT;
ALTER TABLE "InquiryDocument" ADD COLUMN IF NOT EXISTS "organizationId" TEXT;
ALTER TABLE "CabDispatchOffer" ADD COLUMN IF NOT EXISTS "organizationId" TEXT;
ALTER TABLE "EmployeeAttendance" ADD COLUMN IF NOT EXISTS "organizationId" TEXT;
ALTER TABLE "EmployeeSession" ADD COLUMN IF NOT EXISTS "organizationId" TEXT;
ALTER TABLE "CustomerSearchIntent" ADD COLUMN IF NOT EXISTS "organizationId" TEXT;
ALTER TABLE "DisruptionImpact" ADD COLUMN IF NOT EXISTS "organizationId" TEXT;

DO $$ BEGIN ALTER TABLE "Supplier" ADD CONSTRAINT "Supplier_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE SET NULL ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "VendorListing" ADD CONSTRAINT "VendorListing_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE SET NULL ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "VendorSettlement" ADD CONSTRAINT "VendorSettlement_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE SET NULL ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "DriverPayout" ADD CONSTRAINT "DriverPayout_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE SET NULL ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "DriverSosAlert" ADD CONSTRAINT "DriverSosAlert_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE SET NULL ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "TransactionLedger" ADD CONSTRAINT "TransactionLedger_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE SET NULL ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE SET NULL ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "Notification" ADD CONSTRAINT "Notification_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE SET NULL ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "WhatsAppMessage" ADD CONSTRAINT "WhatsAppMessage_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE SET NULL ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "EmailDispatchRecord" ADD CONSTRAINT "EmailDispatchRecord_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE SET NULL ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "InboundEmailLog" ADD CONSTRAINT "InboundEmailLog_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE SET NULL ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "AiAgentActionLog" ADD CONSTRAINT "AiAgentActionLog_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE SET NULL ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "LeadActivity" ADD CONSTRAINT "LeadActivity_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE SET NULL ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "LeadNote" ADD CONSTRAINT "LeadNote_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE SET NULL ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "FollowUpReminder" ADD CONSTRAINT "FollowUpReminder_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE SET NULL ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "InquiryDocument" ADD CONSTRAINT "InquiryDocument_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE SET NULL ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "CabDispatchOffer" ADD CONSTRAINT "CabDispatchOffer_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE SET NULL ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "EmployeeAttendance" ADD CONSTRAINT "EmployeeAttendance_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE SET NULL ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "EmployeeSession" ADD CONSTRAINT "EmployeeSession_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE SET NULL ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "CustomerSearchIntent" ADD CONSTRAINT "CustomerSearchIntent_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE SET NULL ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "DisruptionImpact" ADD CONSTRAINT "DisruptionImpact_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE SET NULL ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Composite (organizationId, createdAt) indexes across operational tables
CREATE INDEX IF NOT EXISTS "User_organizationId_createdAt_idx" ON "User"("organizationId", "createdAt");
CREATE INDEX IF NOT EXISTS "Hotel_organizationId_createdAt_idx" ON "Hotel"("organizationId", "createdAt");
CREATE INDEX IF NOT EXISTS "Cab_organizationId_createdAt_idx" ON "Cab"("organizationId", "createdAt");
CREATE INDEX IF NOT EXISTS "Booking_organizationId_createdAt_idx" ON "Booking"("organizationId", "createdAt");
CREATE INDEX IF NOT EXISTS "Inquiry_organizationId_createdAt_idx" ON "Inquiry"("organizationId", "createdAt");
CREATE INDEX IF NOT EXISTS "CabReservation_organizationId_createdAt_idx" ON "CabReservation"("organizationId", "createdAt");
CREATE INDEX IF NOT EXISTS "HotelReservation_organizationId_createdAt_idx" ON "HotelReservation"("organizationId", "createdAt");
CREATE INDEX IF NOT EXISTS "DriverProfile_organizationId_createdAt_idx" ON "DriverProfile"("organizationId", "createdAt");
CREATE INDEX IF NOT EXISTS "Supplier_organizationId_createdAt_idx" ON "Supplier"("organizationId", "createdAt");
CREATE INDEX IF NOT EXISTS "VendorListing_organizationId_createdAt_idx" ON "VendorListing"("organizationId", "createdAt");
CREATE INDEX IF NOT EXISTS "VendorSettlement_organizationId_createdAt_idx" ON "VendorSettlement"("organizationId", "createdAt");
CREATE INDEX IF NOT EXISTS "DriverPayout_organizationId_createdAt_idx" ON "DriverPayout"("organizationId", "createdAt");
CREATE INDEX IF NOT EXISTS "DriverSosAlert_organizationId_createdAt_idx" ON "DriverSosAlert"("organizationId", "createdAt");
CREATE INDEX IF NOT EXISTS "TransactionLedger_organizationId_createdAt_idx" ON "TransactionLedger"("organizationId", "createdAt");
CREATE INDEX IF NOT EXISTS "AuditLog_organizationId_createdAt_idx" ON "AuditLog"("organizationId", "createdAt");
CREATE INDEX IF NOT EXISTS "Notification_organizationId_createdAt_idx" ON "Notification"("organizationId", "createdAt");
CREATE INDEX IF NOT EXISTS "WhatsAppMessage_organizationId_createdAt_idx" ON "WhatsAppMessage"("organizationId", "createdAt");
CREATE INDEX IF NOT EXISTS "EmailDispatchRecord_organizationId_createdAt_idx" ON "EmailDispatchRecord"("organizationId", "createdAt");
CREATE INDEX IF NOT EXISTS "InboundEmailLog_organizationId_createdAt_idx" ON "InboundEmailLog"("organizationId", "createdAt");
CREATE INDEX IF NOT EXISTS "AiAgentActionLog_organizationId_createdAt_idx" ON "AiAgentActionLog"("organizationId", "createdAt");
CREATE INDEX IF NOT EXISTS "LeadActivity_organizationId_createdAt_idx" ON "LeadActivity"("organizationId", "createdAt");
CREATE INDEX IF NOT EXISTS "LeadNote_organizationId_createdAt_idx" ON "LeadNote"("organizationId", "createdAt");
CREATE INDEX IF NOT EXISTS "FollowUpReminder_organizationId_createdAt_idx" ON "FollowUpReminder"("organizationId", "createdAt");
CREATE INDEX IF NOT EXISTS "InquiryDocument_organizationId_createdAt_idx" ON "InquiryDocument"("organizationId", "createdAt");
CREATE INDEX IF NOT EXISTS "CabDispatchOffer_organizationId_createdAt_idx" ON "CabDispatchOffer"("organizationId", "createdAt");
CREATE INDEX IF NOT EXISTS "EmployeeAttendance_organizationId_createdAt_idx" ON "EmployeeAttendance"("organizationId", "createdAt");
CREATE INDEX IF NOT EXISTS "EmployeeSession_organizationId_createdAt_idx" ON "EmployeeSession"("organizationId", "createdAt");
CREATE INDEX IF NOT EXISTS "CustomerSearchIntent_organizationId_createdAt_idx" ON "CustomerSearchIntent"("organizationId", "createdAt");
CREATE INDEX IF NOT EXISTS "DisruptionImpact_organizationId_createdAt_idx" ON "DisruptionImpact"("organizationId", "createdAt");
