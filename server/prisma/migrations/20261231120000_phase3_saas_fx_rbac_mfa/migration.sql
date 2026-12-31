BEGIN;

CREATE TABLE "Subscription" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "userId" TEXT,
  "provider" TEXT NOT NULL DEFAULT 'RAZORPAY',
  "providerSubscriptionId" TEXT,
  "planId" TEXT NOT NULL DEFAULT 'STARTER',
  "billingCycle" TEXT NOT NULL DEFAULT 'MONTHLY',
  "status" TEXT NOT NULL DEFAULT 'ACTIVE',
  "amountInr" DECIMAL(12,2) NOT NULL DEFAULT 0,
  "currency" TEXT NOT NULL DEFAULT 'INR',
  "currentPeriodStart" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "currentPeriodEnd" TIMESTAMP(3) NOT NULL,
  "cancelAtPeriodEnd" BOOLEAN NOT NULL DEFAULT false,
  "gracePeriodEndsAt" TIMESTAMP(3),
  "lastPaymentAt" TIMESTAMP(3),
  "lastFailureReason" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "Subscription_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "Subscription_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "Subscription_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "Subscription_provider_check" CHECK ("provider" IN ('RAZORPAY', 'STRIPE')),
  CONSTRAINT "Subscription_planId_check" CHECK ("planId" IN ('STARTER', 'PRO_DMC', 'ENTERPRISE')),
  CONSTRAINT "Subscription_billingCycle_check" CHECK ("billingCycle" IN ('MONTHLY', 'ANNUAL')),
  CONSTRAINT "Subscription_status_check" CHECK ("status" IN ('TRIALING', 'ACTIVE', 'PAST_DUE', 'CANCELLED', 'EXPIRED')),
  CONSTRAINT "Subscription_amount_check" CHECK ("amountInr" >= 0)
);

CREATE UNIQUE INDEX "Subscription_providerSubscriptionId_key" ON "Subscription"("providerSubscriptionId");
CREATE INDEX "Subscription_organizationId_status_idx" ON "Subscription"("organizationId", "status");
CREATE INDEX "Subscription_currentPeriodEnd_idx" ON "Subscription"("currentPeriodEnd");

CREATE TABLE "FxRate" (
  "id" TEXT NOT NULL,
  "baseCurrency" TEXT NOT NULL DEFAULT 'INR',
  "targetCurrency" TEXT NOT NULL,
  "rateFromInr" DECIMAL(18,8) NOT NULL,
  "source" TEXT NOT NULL DEFAULT 'LIVE_API',
  "fetchedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "FxRate_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "FxRate_positive_rate_check" CHECK ("rateFromInr" > 0),
  CONSTRAINT "FxRate_source_check" CHECK ("source" IN ('LIVE_API', 'ADMIN_SET'))
);

CREATE UNIQUE INDEX "FxRate_targetCurrency_key" ON "FxRate"("targetCurrency");

CREATE TABLE "TeamInvite" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "invitedByUserId" TEXT,
  "email" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "role" TEXT NOT NULL DEFAULT 'agent',
  "tokenHash" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "acceptedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "TeamInvite_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "TeamInvite_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "TeamInvite_status_check" CHECK ("status" IN ('PENDING', 'ACCEPTED', 'REVOKED', 'EXPIRED'))
);

CREATE UNIQUE INDEX "TeamInvite_tokenHash_key" ON "TeamInvite"("tokenHash");
CREATE INDEX "TeamInvite_organizationId_status_idx" ON "TeamInvite"("organizationId", "status");
CREATE INDEX "TeamInvite_email_status_idx" ON "TeamInvite"("email", "status");

CREATE TABLE "UserMfa" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "secretEncrypted" TEXT NOT NULL,
  "recoveryCodeHashesJson" JSONB NOT NULL,
  "enabled" BOOLEAN NOT NULL DEFAULT false,
  "verifiedAt" TIMESTAMP(3),
  "lastUsedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "UserMfa_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "UserMfa_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "UserMfa_userId_key" ON "UserMfa"("userId");

COMMIT;
