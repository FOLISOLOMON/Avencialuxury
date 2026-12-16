-- Additive migration for Avencia Hybrid Luxury Storefront & Online Orders
-- Safe to apply forward-only; does not modify or drop any existing business/financial tables.

-- CreateEnum
CREATE TYPE "OnlineOrderStatus" AS ENUM (
  'AWAITING_REVIEW',
  'CONFIRMED',
  'AWAITING_PAYMENT',
  'PARTIALLY_PAID',
  'PAID',
  'PROCESSING',
  'READY_FOR_DELIVERY',
  'COMPLETED',
  'CANCELLED',
  'REJECTED'
);

-- CreateTable
CREATE TABLE "StorefrontCustomerAccount" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "customerId" TEXT,
  "name" TEXT NOT NULL,
  "phone" TEXT NOT NULL,
  "normalizedPhone" TEXT NOT NULL,
  "email" TEXT,
  "passwordHash" TEXT NOT NULL,
  "defaultDeliveryLocation" TEXT,
  "preferredScentVibes" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "preferredFamilies" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "preferredOccasions" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "preferredConcentration" TEXT,
  "budgetMax" DECIMAL(12,2),
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "StorefrontCustomerAccount_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StorefrontCustomerSession" (
  "id" TEXT NOT NULL,
  "accountId" TEXT NOT NULL,
  "tokenHash" TEXT NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "lastActiveAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "revokedAt" TIMESTAMP(3),
  "userAgent" TEXT,
  "ipAddress" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "StorefrontCustomerSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OnlineOrder" (
  "id" TEXT NOT NULL,
  "orderReference" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "customerId" TEXT,
  "accountId" TEXT,
  "customerName" TEXT NOT NULL,
  "customerPhone" TEXT NOT NULL,
  "normalizedPhone" TEXT NOT NULL,
  "deliveryLocation" TEXT NOT NULL,
  "deliveryNotes" TEXT,
  "status" "OnlineOrderStatus" NOT NULL DEFAULT 'AWAITING_REVIEW',
  "subtotal" DECIMAL(12,2) NOT NULL,
  "currency" TEXT NOT NULL DEFAULT 'GHS',
  "idempotencyKey" TEXT NOT NULL,
  "convertedSaleId" TEXT,
  "convertedAt" TIMESTAMP(3),
  "confirmedAt" TIMESTAMP(3),
  "rejectedAt" TIMESTAMP(3),
  "cancelledAt" TIMESTAMP(3),
  "completedAt" TIMESTAMP(3),
  "internalNotes" TEXT,
  "rejectionReason" TEXT,
  "cancelReason" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "OnlineOrder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OnlineOrderItem" (
  "id" TEXT NOT NULL,
  "orderId" TEXT NOT NULL,
  "productId" TEXT NOT NULL,
  "productName" TEXT NOT NULL,
  "productSize" TEXT,
  "concentration" TEXT,
  "quantity" INTEGER NOT NULL,
  "unitPrice" DECIMAL(12,2) NOT NULL,
  "lineTotal" DECIMAL(12,2) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "OnlineOrderItem_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "StorefrontCustomerAccount_customerId_key" ON "StorefrontCustomerAccount"("customerId");
CREATE UNIQUE INDEX "StorefrontCustomerAccount_businessId_normalizedPhone_key" ON "StorefrontCustomerAccount"("businessId", "normalizedPhone");
CREATE INDEX "StorefrontCustomerAccount_businessId_isActive_idx" ON "StorefrontCustomerAccount"("businessId", "isActive");

CREATE INDEX "StorefrontCustomerSession_accountId_idx" ON "StorefrontCustomerSession"("accountId");
CREATE INDEX "StorefrontCustomerSession_expiresAt_idx" ON "StorefrontCustomerSession"("expiresAt");

CREATE UNIQUE INDEX "OnlineOrder_orderReference_key" ON "OnlineOrder"("orderReference");
CREATE UNIQUE INDEX "OnlineOrder_convertedSaleId_key" ON "OnlineOrder"("convertedSaleId");
CREATE UNIQUE INDEX "OnlineOrder_businessId_idempotencyKey_key" ON "OnlineOrder"("businessId", "idempotencyKey");
CREATE INDEX "OnlineOrder_businessId_status_createdAt_idx" ON "OnlineOrder"("businessId", "status", "createdAt");
CREATE INDEX "OnlineOrder_businessId_normalizedPhone_idx" ON "OnlineOrder"("businessId", "normalizedPhone");
CREATE INDEX "OnlineOrder_businessId_customerId_idx" ON "OnlineOrder"("businessId", "customerId");

CREATE INDEX "OnlineOrderItem_orderId_idx" ON "OnlineOrderItem"("orderId");
CREATE INDEX "OnlineOrderItem_productId_idx" ON "OnlineOrderItem"("productId");

-- AddForeignKey
ALTER TABLE "StorefrontCustomerAccount" ADD CONSTRAINT "StorefrontCustomerAccount_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "StorefrontCustomerAccount" ADD CONSTRAINT "StorefrontCustomerAccount_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "StorefrontCustomerSession" ADD CONSTRAINT "StorefrontCustomerSession_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "StorefrontCustomerAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "OnlineOrder" ADD CONSTRAINT "OnlineOrder_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "OnlineOrder" ADD CONSTRAINT "OnlineOrder_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "OnlineOrder" ADD CONSTRAINT "OnlineOrder_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "StorefrontCustomerAccount"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "OnlineOrder" ADD CONSTRAINT "OnlineOrder_convertedSaleId_fkey" FOREIGN KEY ("convertedSaleId") REFERENCES "Sale"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "OnlineOrderItem" ADD CONSTRAINT "OnlineOrderItem_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "OnlineOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "OnlineOrderItem" ADD CONSTRAINT "OnlineOrderItem_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
