BEGIN;

CREATE TABLE "Coupon" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT,
  "code" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "description" TEXT,
  "discountType" TEXT NOT NULL DEFAULT 'PERCENTAGE',
  "discountValue" DECIMAL(12,2) NOT NULL,
  "maxDiscountInr" DECIMAL(12,2),
  "minOrderInr" DECIMAL(12,2) NOT NULL DEFAULT 0,
  "applicableCategoriesJson" JSONB,
  "firstBookingOnly" BOOLEAN NOT NULL DEFAULT false,
  "usageLimit" INTEGER,
  "perUserLimit" INTEGER NOT NULL DEFAULT 1,
  "usedCount" INTEGER NOT NULL DEFAULT 0,
  "validFrom" TIMESTAMP(3),
  "validUntil" TIMESTAMP(3),
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "Coupon_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "Coupon_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "Coupon_discountType_check" CHECK ("discountType" IN ('PERCENTAGE', 'FLAT')),
  CONSTRAINT "Coupon_discountValue_check" CHECK ("discountValue" >= 0),
  CONSTRAINT "Coupon_minOrderInr_check" CHECK ("minOrderInr" >= 0),
  CONSTRAINT "Coupon_usedCount_check" CHECK ("usedCount" >= 0),
  CONSTRAINT "Coupon_usageLimit_check" CHECK ("usageLimit" IS NULL OR ("usageLimit" >= 1 AND "usedCount" <= "usageLimit")),
  CONSTRAINT "Coupon_perUserLimit_check" CHECK ("perUserLimit" >= 1)
);

CREATE UNIQUE INDEX "Coupon_code_key" ON "Coupon"("code");
CREATE INDEX "Coupon_organizationId_isActive_idx" ON "Coupon"("organizationId", "isActive");
CREATE INDEX "Coupon_isActive_validUntil_idx" ON "Coupon"("isActive", "validUntil");

CREATE TABLE "CouponRedemption" (
  "id" TEXT NOT NULL,
  "couponId" TEXT NOT NULL,
  "userId" TEXT,
  "organizationId" TEXT,
  "referenceType" TEXT NOT NULL,
  "referenceId" TEXT NOT NULL,
  "discountInr" DECIMAL(12,2) NOT NULL,
  "orderAmountInr" DECIMAL(12,2) NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'REDEEMED',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "CouponRedemption_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "CouponRedemption_couponId_fkey" FOREIGN KEY ("couponId") REFERENCES "Coupon"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "CouponRedemption_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "CouponRedemption_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "CouponRedemption_referenceType_check" CHECK ("referenceType" IN ('CART', 'BOOKING', 'INQUIRY')),
  CONSTRAINT "CouponRedemption_status_check" CHECK ("status" IN ('RESERVED', 'REDEEMED', 'RELEASED')),
  CONSTRAINT "CouponRedemption_amounts_check" CHECK ("discountInr" >= 0 AND "orderAmountInr" >= 0)
);

CREATE UNIQUE INDEX "CouponRedemption_couponId_referenceType_referenceId_key" ON "CouponRedemption"("couponId", "referenceType", "referenceId");
CREATE INDEX "CouponRedemption_couponId_userId_idx" ON "CouponRedemption"("couponId", "userId");
CREATE INDEX "CouponRedemption_organizationId_createdAt_idx" ON "CouponRedemption"("organizationId", "createdAt");

CREATE TABLE "Cart" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "organizationId" TEXT,
  "couponCode" TEXT,
  "currency" TEXT NOT NULL DEFAULT 'INR',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "Cart_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "Cart_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "Cart_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "Cart_userId_key" ON "Cart"("userId");
CREATE INDEX "Cart_organizationId_idx" ON "Cart"("organizationId");

CREATE TABLE "CartItem" (
  "id" TEXT NOT NULL,
  "cartId" TEXT NOT NULL,
  "itemType" TEXT NOT NULL,
  "itemId" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "location" TEXT,
  "imageUrl" TEXT,
  "checkIn" TIMESTAMP(3),
  "checkOut" TIMESTAMP(3),
  "quantity" INTEGER NOT NULL DEFAULT 1,
  "guests" INTEGER NOT NULL DEFAULT 2,
  "metadataJson" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "CartItem_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "CartItem_cartId_fkey" FOREIGN KEY ("cartId") REFERENCES "Cart"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "CartItem_itemType_check" CHECK ("itemType" IN ('HOTEL', 'CAB', 'PACKAGE', 'ACTIVITY')),
  CONSTRAINT "CartItem_quantity_check" CHECK ("quantity" >= 1 AND "quantity" <= 50),
  CONSTRAINT "CartItem_guests_check" CHECK ("guests" >= 1 AND "guests" <= 200)
);

CREATE INDEX "CartItem_cartId_idx" ON "CartItem"("cartId");
CREATE INDEX "CartItem_itemType_itemId_idx" ON "CartItem"("itemType", "itemId");

CREATE TABLE "Invoice" (
  "id" TEXT NOT NULL,
  "invoiceNumber" TEXT NOT NULL,
  "kind" TEXT NOT NULL DEFAULT 'TAX_INVOICE',
  "financialYear" TEXT NOT NULL,
  "sequenceNo" INTEGER NOT NULL,
  "organizationId" TEXT,
  "userId" TEXT,
  "bookingId" TEXT,
  "inquiryId" TEXT,
  "parentInvoiceId" TEXT,
  "customerName" TEXT NOT NULL,
  "customerEmail" TEXT,
  "customerState" TEXT,
  "customerGstin" TEXT,
  "supplierName" TEXT NOT NULL DEFAULT 'Kashmir Curators',
  "supplierGstin" TEXT,
  "supplierState" TEXT NOT NULL DEFAULT 'Jammu and Kashmir',
  "sacCode" TEXT NOT NULL DEFAULT '998551',
  "taxableInr" DECIMAL(12,2) NOT NULL,
  "discountInr" DECIMAL(12,2) NOT NULL DEFAULT 0,
  "cgstInr" DECIMAL(12,2) NOT NULL DEFAULT 0,
  "sgstInr" DECIMAL(12,2) NOT NULL DEFAULT 0,
  "igstInr" DECIMAL(12,2) NOT NULL DEFAULT 0,
  "totalGstInr" DECIMAL(12,2) NOT NULL DEFAULT 0,
  "grandTotalInr" DECIMAL(12,2) NOT NULL,
  "taxRatePct" DECIMAL(5,2) NOT NULL DEFAULT 5,
  "lineItemsJson" JSONB NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'ISSUED',
  "notes" TEXT,
  "issuedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "Invoice_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "Invoice_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "Invoice_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "Invoice_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "Invoice_parentInvoiceId_fkey" FOREIGN KEY ("parentInvoiceId") REFERENCES "Invoice"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "Invoice_kind_check" CHECK ("kind" IN ('TAX_INVOICE', 'CREDIT_NOTE')),
  CONSTRAINT "Invoice_status_check" CHECK ("status" IN ('ISSUED', 'VOIDED', 'REFUNDED')),
  CONSTRAINT "Invoice_sequenceNo_check" CHECK ("sequenceNo" >= 1),
  CONSTRAINT "Invoice_amounts_check" CHECK ("taxableInr" >= 0 AND "discountInr" >= 0 AND "totalGstInr" >= 0 AND "grandTotalInr" >= 0)
);

CREATE UNIQUE INDEX "Invoice_invoiceNumber_key" ON "Invoice"("invoiceNumber");
CREATE UNIQUE INDEX "Invoice_kind_financialYear_sequenceNo_key" ON "Invoice"("kind", "financialYear", "sequenceNo");
CREATE INDEX "Invoice_bookingId_idx" ON "Invoice"("bookingId");
CREATE INDEX "Invoice_userId_issuedAt_idx" ON "Invoice"("userId", "issuedAt");
CREATE INDEX "Invoice_organizationId_issuedAt_idx" ON "Invoice"("organizationId", "issuedAt");

COMMIT;
