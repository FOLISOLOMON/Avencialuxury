-- Additive, reversible hardening migration for explicit SalePayment <-> DebtPayment identity
-- and persistent CustomerCreditEntry ledger (excess CUSTOMER_CREDIT refund liability).
--
-- Rollback instructions:
--   DROP TABLE IF EXISTS "CustomerCreditEntry";
--   DROP TYPE IF EXISTS "CustomerCreditEntryType";
--   ALTER TABLE "SalePayment" DROP CONSTRAINT IF EXISTS "SalePayment_debtPaymentId_fkey";
--   DROP INDEX IF EXISTS "SalePayment_debtPaymentId_idx";
--   ALTER TABLE "SalePayment" DROP COLUMN IF EXISTS "debtPaymentId";

-- 1. CreateEnum CustomerCreditEntryType
CREATE TYPE "CustomerCreditEntryType" AS ENUM ('REFUND_ISSUANCE', 'CREDIT_REDEMPTION', 'CASH_PAYOUT', 'REVERSAL');

-- 2. AlterTable SalePayment: add nullable debtPaymentId FK
ALTER TABLE "SalePayment" ADD COLUMN "debtPaymentId" TEXT;

-- 3. CreateIndex on SalePayment.debtPaymentId
CREATE INDEX "SalePayment_debtPaymentId_idx" ON "SalePayment"("debtPaymentId");

-- 4. AddForeignKey SalePayment.debtPaymentId -> DebtPayment.id
ALTER TABLE "SalePayment" ADD CONSTRAINT "SalePayment_debtPaymentId_fkey"
  FOREIGN KEY ("debtPaymentId") REFERENCES "DebtPayment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- 5. CreateTable CustomerCreditEntry
CREATE TABLE "CustomerCreditEntry" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "saleRefundId" TEXT,
    "saleId" TEXT,
    "createdById" TEXT,
    "type" "CustomerCreditEntryType" NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "amountPesewas" BIGINT NOT NULL,
    "reference" TEXT,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CustomerCreditEntry_pkey" PRIMARY KEY ("id")
);

-- 6. CreateIndexes & Foreign Keys on CustomerCreditEntry
CREATE UNIQUE INDEX "CustomerCreditEntry_saleRefundId_key" ON "CustomerCreditEntry"("saleRefundId");
CREATE INDEX "CustomerCreditEntry_businessId_customerId_idx" ON "CustomerCreditEntry"("businessId", "customerId");
CREATE INDEX "CustomerCreditEntry_businessId_createdAt_idx" ON "CustomerCreditEntry"("businessId", "createdAt");
CREATE INDEX "CustomerCreditEntry_saleId_idx" ON "CustomerCreditEntry"("saleId");

ALTER TABLE "CustomerCreditEntry" ADD CONSTRAINT "CustomerCreditEntry_businessId_fkey"
  FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "CustomerCreditEntry" ADD CONSTRAINT "CustomerCreditEntry_customerId_fkey"
  FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "CustomerCreditEntry" ADD CONSTRAINT "CustomerCreditEntry_saleRefundId_fkey"
  FOREIGN KEY ("saleRefundId") REFERENCES "SaleRefund"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "CustomerCreditEntry" ADD CONSTRAINT "CustomerCreditEntry_saleId_fkey"
  FOREIGN KEY ("saleId") REFERENCES "Sale"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "CustomerCreditEntry" ADD CONSTRAINT "CustomerCreditEntry_createdById_fkey"
  FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
