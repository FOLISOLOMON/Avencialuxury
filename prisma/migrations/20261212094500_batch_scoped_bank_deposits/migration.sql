-- AlterTable
ALTER TABLE "BankDeposit" ADD COLUMN "batchId" TEXT;

-- AlterTable
ALTER TABLE "DepositAllocation" ADD COLUMN "batchId" TEXT;

-- CreateIndex
CREATE INDEX "BankDeposit_businessId_batchId_idx" ON "BankDeposit"("businessId", "batchId");

-- CreateIndex
CREATE INDEX "DepositAllocation_businessId_batchId_idx" ON "DepositAllocation"("businessId", "batchId");

-- AddForeignKey
ALTER TABLE "BankDeposit" ADD CONSTRAINT "BankDeposit_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "Batch"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DepositAllocation" ADD CONSTRAINT "DepositAllocation_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "Batch"("id") ON DELETE SET NULL ON UPDATE CASCADE;
