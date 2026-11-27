-- Phase 2B.4 Stage 2: Expense Ledger Lifecycle Migration
-- CreateEnum
CREATE TYPE "ExpenseStatus" AS ENUM ('DRAFT', 'POSTED', 'CANCELLED', 'REVERSED');

-- AlterTable
ALTER TABLE "Expense"
  ADD COLUMN "amountPesewas" BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN "status" "ExpenseStatus" NOT NULL DEFAULT 'DRAFT',
  ADD COLUMN "receiptUrl" TEXT,
  ADD COLUMN "receiptRequired" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "isManagerOverride" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "overrideManagerId" TEXT,
  ADD COLUMN "overrideReason" TEXT,
  ADD COLUMN "overrideTimestamp" TIMESTAMP(3),
  ADD COLUMN "createdById" TEXT,
  ADD COLUMN "postedAt" TIMESTAMP(3),
  ADD COLUMN "postedById" TEXT,
  ADD COLUMN "journalEntryId" TEXT,
  ADD COLUMN "reversalReason" TEXT,
  ADD COLUMN "reversedAt" TIMESTAMP(3),
  ADD COLUMN "reversedById" TEXT,
  ADD COLUMN "reversalJournalId" TEXT,
  ADD COLUMN "compensatingExpenseId" TEXT;

-- Update existing historical expenses: compute amountPesewas from amount
UPDATE "Expense" SET "amountPesewas" = CAST(ROUND("amount" * 100) AS BIGINT) WHERE "amountPesewas" = 0;

-- CreateIndex
CREATE INDEX "Expense_businessId_status_idx" ON "Expense"("businessId", "status");
