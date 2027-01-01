BEGIN;

-- Phase 4 Pillar 3: Customer Support, Disputes & Supplier Reliability Appeals (PG16 additive migration)

CREATE TABLE IF NOT EXISTS "SupportTicket" (
  "id" text PRIMARY KEY,
  "ticketRef" text NOT NULL,
  "legacyRef" text,
  "organizationId" text,
  "createdById" text NOT NULL,
  "assignedToId" text,
  "category" text NOT NULL,
  "priority" text NOT NULL DEFAULT 'MEDIUM',
  "status" text NOT NULL DEFAULT 'OPEN',
  "subject" text NOT NULL,
  "bookingId" text,
  "hotelReservationId" text,
  "supplierId" text,
  "appealEventRef" text,
  "appealEvidence" text,
  "appealOutcome" text,
  "slaDueAt" timestamp(3) NOT NULL,
  "escalatedAt" timestamp(3),
  "resolvedAt" timestamp(3),
  "closedAt" timestamp(3),
  "reopenedCount" integer NOT NULL DEFAULT 0,
  "resolutionNote" text,
  "resolutionHistory" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "createdAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "kc_sup_tkt_org_fk" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "kc_sup_tkt_creator_fk" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "kc_sup_tkt_assignee_fk" FOREIGN KEY ("assignedToId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "kc_sup_tkt_supplier_fk" FOREIGN KEY ("supplierId") REFERENCES "Supplier"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "kc_sup_tkt_cat_chk" CHECK ("category" IN ('BOOKING', 'PAYMENT', 'REFUND', 'DISPUTE', 'CHARGEBACK', 'RELIABILITY_APPEAL', 'GENERAL')),
  CONSTRAINT "kc_sup_tkt_pri_chk" CHECK ("priority" IN ('LOW', 'MEDIUM', 'HIGH', 'URGENT')),
  CONSTRAINT "kc_sup_tkt_status_chk" CHECK ("status" IN ('OPEN', 'IN_PROGRESS', 'WAITING_CUSTOMER', 'RESOLVED', 'CLOSED')),
  CONSTRAINT "kc_sup_tkt_outcome_chk" CHECK ("appealOutcome" IS NULL OR "appealOutcome" IN ('UPHELD', 'OVERTURNED', 'PARTIAL'))
);

CREATE UNIQUE INDEX IF NOT EXISTS "kc_support_ticket_ref_uq"
  ON "SupportTicket" ("ticketRef");
CREATE UNIQUE INDEX IF NOT EXISTS "kc_support_legacy_ref_uq"
  ON "SupportTicket" ("legacyRef");
CREATE INDEX IF NOT EXISTS "kc_sup_tkt_org_status_idx"
  ON "SupportTicket" ("organizationId", "status", "createdAt");
CREATE INDEX IF NOT EXISTS "kc_sup_tkt_creator_idx"
  ON "SupportTicket" ("createdById", "createdAt");
CREATE INDEX IF NOT EXISTS "kc_sup_tkt_assignee_idx"
  ON "SupportTicket" ("assignedToId", "status");
CREATE INDEX IF NOT EXISTS "kc_sup_tkt_sla_idx"
  ON "SupportTicket" ("status", "slaDueAt");
CREATE INDEX IF NOT EXISTS "kc_sup_tkt_supplier_idx"
  ON "SupportTicket" ("supplierId", "category");

CREATE TABLE IF NOT EXISTS "SupportMessage" (
  "id" text PRIMARY KEY,
  "ticketId" text NOT NULL,
  "authorId" text NOT NULL,
  "authorRole" text NOT NULL,
  "isInternal" boolean NOT NULL DEFAULT false,
  "body" text NOT NULL,
  "attachments" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "createdAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "kc_sup_msg_tkt_fk" FOREIGN KEY ("ticketId") REFERENCES "SupportTicket"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "kc_sup_msg_author_fk" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "kc_sup_msg_ticket_idx"
  ON "SupportMessage" ("ticketId", "isInternal", "createdAt");

CREATE TABLE IF NOT EXISTS "SupportAttachment" (
  "id" text PRIMARY KEY,
  "messageId" text NOT NULL,
  "fileName" text NOT NULL,
  "mimeType" text NOT NULL,
  "sizeBytes" integer NOT NULL,
  "content" bytea NOT NULL,
  "createdAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "kc_sup_att_msg_fk" FOREIGN KEY ("messageId") REFERENCES "SupportMessage"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "kc_sup_att_size_chk" CHECK ("sizeBytes" > 0 AND "sizeBytes" <= 2097152),
  CONSTRAINT "kc_sup_att_mime_chk" CHECK ("mimeType" IN ('application/pdf', 'image/png', 'image/jpeg', 'image/webp'))
);

CREATE INDEX IF NOT EXISTS "kc_sup_att_msg_idx"
  ON "SupportAttachment" ("messageId");

CREATE TABLE IF NOT EXISTS "SupplierReliabilityExclusion" (
  "id" text PRIMARY KEY,
  "ticketId" text NOT NULL,
  "supplierId" text NOT NULL,
  "organizationId" text NOT NULL,
  "referenceType" text NOT NULL,
  "referenceId" text NOT NULL,
  "reason" text NOT NULL,
  "approvedById" text NOT NULL,
  "createdAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "kc_sup_rel_excl_tkt_fk" FOREIGN KEY ("ticketId") REFERENCES "SupportTicket"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "kc_sup_rel_excl_sup_fk" FOREIGN KEY ("supplierId") REFERENCES "Supplier"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "kc_sup_rel_excl_org_fk" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "kc_sup_rel_excl_type_chk" CHECK ("referenceType" IN ('HOTEL_RESERVATION', 'BOOKING', 'CAB_RESERVATION'))
);

CREATE UNIQUE INDEX IF NOT EXISTS "kc_sup_rel_excl_tkt_uq"
  ON "SupplierReliabilityExclusion" ("ticketId");
CREATE INDEX IF NOT EXISTS "kc_sup_rel_excl_ref_idx"
  ON "SupplierReliabilityExclusion" ("organizationId", "referenceType", "referenceId");
CREATE INDEX IF NOT EXISTS "kc_sup_rel_excl_sup_idx"
  ON "SupplierReliabilityExclusion" ("supplierId");

COMMIT;
