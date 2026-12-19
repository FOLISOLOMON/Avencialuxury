-- Milestone 3 Final Remediation: Explicit Owner Zero-Cost Confirmation & Auditability
-- Strictly additive migration. Does not modify historical financial or inventory records.

ALTER TABLE "BatchItem"
  ADD COLUMN IF NOT EXISTS "isZeroCostConfirmed" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "zeroCostConfirmedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "zeroCostConfirmedById" TEXT,
  ADD COLUMN IF NOT EXISTS "zeroCostConfirmationReason" TEXT;

ALTER TABLE "SaleItem"
  ADD COLUMN IF NOT EXISTS "isZeroCostConfirmed" BOOLEAN NOT NULL DEFAULT false;
