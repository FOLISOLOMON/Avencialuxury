-- Non-destructive SaleRefund & SaleRefundItem migration (Avencia Financial Integrity Spec v1.0)

CREATE TYPE "RefundMethod" AS ENUM ('CASH', 'MOBILE_MONEY', 'BANK_TRANSFER', 'CUSTOMER_CREDIT');
CREATE TYPE "ReturnCondition" AS ENUM ('RESALABLE', 'DAMAGED', 'NO_RETURN');

CREATE TABLE "SaleRefund" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "saleId" TEXT NOT NULL,
    "customerId" TEXT,
    "createdById" TEXT,
    "refundNumber" TEXT NOT NULL,
    "refundDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reason" TEXT NOT NULL,
    "refundMethod" "RefundMethod" NOT NULL DEFAULT 'CASH',
    "refundAmount" DECIMAL(12,2) NOT NULL,
    "refundAmountPesewas" BIGINT NOT NULL DEFAULT 0,
    "cashRefunded" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "cashRefundedPesewas" BIGINT NOT NULL DEFAULT 0,
    "creditApplied" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "creditAppliedPesewas" BIGINT NOT NULL DEFAULT 0,
    "returnedCogs" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "returnedCogsPesewas" BIGINT NOT NULL DEFAULT 0,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SaleRefund_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "SaleRefundItem" (
    "id" TEXT NOT NULL,
    "refundId" TEXT NOT NULL,
    "saleItemId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "batchId" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "allocatedNetUnitPrice" DECIMAL(12,2) NOT NULL,
    "refundAmount" DECIMAL(12,2) NOT NULL,
    "refundAmountPesewas" BIGINT NOT NULL DEFAULT 0,
    "returnCondition" "ReturnCondition" NOT NULL DEFAULT 'NO_RETURN',
    "restockedQuantity" INTEGER NOT NULL DEFAULT 0,
    "reversedCogs" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "reversedCogsPesewas" BIGINT NOT NULL DEFAULT 0,

    CONSTRAINT "SaleRefundItem_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "SaleRefund_businessId_refundNumber_key" ON "SaleRefund"("businessId", "refundNumber");
CREATE INDEX "SaleRefund_businessId_idx" ON "SaleRefund"("businessId");
CREATE INDEX "SaleRefund_saleId_idx" ON "SaleRefund"("saleId");
CREATE INDEX "SaleRefund_customerId_idx" ON "SaleRefund"("customerId");
CREATE INDEX "SaleRefund_refundDate_idx" ON "SaleRefund"("refundDate");

CREATE INDEX "SaleRefundItem_refundId_idx" ON "SaleRefundItem"("refundId");
CREATE INDEX "SaleRefundItem_saleItemId_idx" ON "SaleRefundItem"("saleItemId");
CREATE INDEX "SaleRefundItem_productId_idx" ON "SaleRefundItem"("productId");
CREATE INDEX "SaleRefundItem_batchId_idx" ON "SaleRefundItem"("batchId");

ALTER TABLE "SaleRefund" ADD CONSTRAINT "SaleRefund_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SaleRefund" ADD CONSTRAINT "SaleRefund_saleId_fkey" FOREIGN KEY ("saleId") REFERENCES "Sale"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "SaleRefund" ADD CONSTRAINT "SaleRefund_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "SaleRefund" ADD CONSTRAINT "SaleRefund_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "SaleRefundItem" ADD CONSTRAINT "SaleRefundItem_refundId_fkey" FOREIGN KEY ("refundId") REFERENCES "SaleRefund"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SaleRefundItem" ADD CONSTRAINT "SaleRefundItem_saleItemId_fkey" FOREIGN KEY ("saleItemId") REFERENCES "SaleItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "SaleRefundItem" ADD CONSTRAINT "SaleRefundItem_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "SaleRefundItem" ADD CONSTRAINT "SaleRefundItem_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "Batch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
