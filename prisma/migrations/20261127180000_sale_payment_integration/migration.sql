-- Phase 2B.3: SalePayment, Split-Tender & Ledger Integration Migration

-- CreateTable SalePayment
CREATE TABLE "SalePayment" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "saleId" TEXT NOT NULL,
    "customerId" TEXT,
    "collectorId" TEXT,
    "amount" DECIMAL(12,2) NOT NULL,
    "paymentMethod" "PaymentMethod" NOT NULL DEFAULT 'CASH',
    "paymentDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "paymentRef" TEXT,
    "idempotencyKey" TEXT,
    "isVoided" BOOLEAN NOT NULL DEFAULT false,
    "voidReason" TEXT,
    "notes" TEXT,
    "eventId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SalePayment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "SalePayment_idempotencyKey_key" ON "SalePayment"("idempotencyKey");

-- CreateIndex
CREATE INDEX "SalePayment_businessId_idx" ON "SalePayment"("businessId");

-- CreateIndex
CREATE INDEX "SalePayment_businessId_saleId_idx" ON "SalePayment"("businessId", "saleId");

-- CreateIndex
CREATE INDEX "SalePayment_businessId_paymentDate_idx" ON "SalePayment"("businessId", "paymentDate");

-- CreateIndex
CREATE INDEX "SalePayment_businessId_customerId_idx" ON "SalePayment"("businessId", "customerId");

-- CreateIndex
CREATE INDEX "SalePayment_businessId_paymentMethod_idx" ON "SalePayment"("businessId", "paymentMethod");

-- CreateIndex
CREATE INDEX "SalePayment_eventId_idx" ON "SalePayment"("eventId");

-- AddForeignKey
ALTER TABLE "SalePayment" ADD CONSTRAINT "SalePayment_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalePayment" ADD CONSTRAINT "SalePayment_saleId_fkey" FOREIGN KEY ("saleId") REFERENCES "Sale"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalePayment" ADD CONSTRAINT "SalePayment_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalePayment" ADD CONSTRAINT "SalePayment_collectorId_fkey" FOREIGN KEY ("collectorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalePayment" ADD CONSTRAINT "SalePayment_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "FinancialEvent"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Check Constraint for Positive Payment Amount
ALTER TABLE "SalePayment" ADD CONSTRAINT "chk_salepayment_positive_amount" CHECK ("amount" > 0);
