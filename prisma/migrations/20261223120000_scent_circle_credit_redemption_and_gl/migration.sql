-- Strictly additive migration for Avencia Scent Circle & Customer Credit System
-- Do NOT drop existing tables or columns. Existing ReferralCode rows default to PENDING_APPROVAL.

-- 1. Enums
DO $$ BEGIN
  ALTER TYPE "RefundMethod" ADD VALUE IF NOT EXISTS 'CARD';
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TYPE "CustomerCreditEntryType" ADD VALUE IF NOT EXISTS 'CREDIT_RESERVATION';
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TYPE "CustomerCreditEntryType" ADD VALUE IF NOT EXISTS 'CREDIT_RESERVATION_RELEASE';
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TYPE "CustomerCreditEntryType" ADD VALUE IF NOT EXISTS 'CREDIT_EXPIRY';
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TYPE "FinancialEventType" ADD VALUE IF NOT EXISTS 'CREDIT_REDEMPTION';
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TYPE "FinancialEventType" ADD VALUE IF NOT EXISTS 'REFERRAL_REWARD';
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TYPE "FinancialEventType" ADD VALUE IF NOT EXISTS 'REFERRAL_REVERSAL';
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TYPE "FinancialEventType" ADD VALUE IF NOT EXISTS 'CREDIT_EXPIRY';
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE "CustomerCreditAllocationEventType" AS ENUM ('RESERVE', 'RELEASE', 'REDEEM', 'RESTORE', 'EXPIRE', 'REVERSE');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE "ReferralCodeStatus" AS ENUM ('PENDING_APPROVAL', 'APPROVED', 'SUSPENDED', 'REVOKED');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- 2. Extend Sale
ALTER TABLE "Sale"
  ADD COLUMN IF NOT EXISTS "creditApplied" DECIMAL(12, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "creditAppliedPesewas" BIGINT NOT NULL DEFAULT 0;

-- 3. Extend OnlineOrder
ALTER TABLE "OnlineOrder"
  ADD COLUMN IF NOT EXISTS "storeCreditApplied" DECIMAL(12, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "creditReservationExpiresAt" TIMESTAMP(3);

-- 4. Extend PromoCode (optional CRM Customer link for future ambassador support)
ALTER TABLE "PromoCode"
  ADD COLUMN IF NOT EXISTS "customerId" TEXT;

DO $$ BEGIN
  ALTER TABLE "PromoCode"
    ADD CONSTRAINT "PromoCode_customerId_fkey"
    FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- 5. Extend ReferralCode (no auto-approval of legacy codes)
ALTER TABLE "ReferralCode"
  ADD COLUMN IF NOT EXISTS "status" "ReferralCodeStatus" NOT NULL DEFAULT 'PENDING_APPROVAL',
  ADD COLUMN IF NOT EXISTS "approvedById" TEXT,
  ADD COLUMN IF NOT EXISTS "approvedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "suspendedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "revokedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "statusReason" TEXT;

-- Explicitly deactivate all pre-existing codes until CEO approves them
UPDATE "ReferralCode"
SET "status" = 'PENDING_APPROVAL', "isActive" = false
WHERE "approvedAt" IS NULL;

-- 6. Extend CustomerCreditEntry
ALTER TABLE "CustomerCreditEntry"
  ADD COLUMN IF NOT EXISTS "onlineOrderId" TEXT,
  ADD COLUMN IF NOT EXISTS "financialEventId" TEXT,
  ADD COLUMN IF NOT EXISTS "remainingPesewas" BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "expiresAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "reservationExpiresAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "rootSourceEntryId" TEXT,
  ADD COLUMN IF NOT EXISTS "rootOrigin" TEXT,
  ADD COLUMN IF NOT EXISTS "restoredFromAllocationId" TEXT,
  ADD COLUMN IF NOT EXISTS "migrationStatus" TEXT NOT NULL DEFAULT 'MIGRATED';

-- Mark pre-existing rows for controlled backfill audit (do not lose visibility)
UPDATE "CustomerCreditEntry"
SET "migrationStatus" = 'LEGACY_UNMIGRATED'
WHERE "remainingPesewas" = 0 AND "rootSourceEntryId" IS NULL;

CREATE INDEX IF NOT EXISTS "CustomerCreditEntry_businessId_customerId_expiresAt_remainingPesewas_idx"
  ON "CustomerCreditEntry" ("businessId", "customerId", "expiresAt", "remainingPesewas");
CREATE INDEX IF NOT EXISTS "CustomerCreditEntry_onlineOrderId_idx"
  ON "CustomerCreditEntry" ("onlineOrderId");
CREATE INDEX IF NOT EXISTS "CustomerCreditEntry_rootSourceEntryId_idx"
  ON "CustomerCreditEntry" ("rootSourceEntryId");

-- 7. SaleRefundTender
CREATE TABLE IF NOT EXISTS "SaleRefundTender" (
  "id" TEXT NOT NULL,
  "refundId" TEXT NOT NULL,
  "tenderType" TEXT NOT NULL,
  "amount" DECIMAL(12, 2) NOT NULL,
  "amountPesewas" BIGINT NOT NULL,
  "creditEntryId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SaleRefundTender_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "SaleRefundTender_refundId_fkey" FOREIGN KEY ("refundId") REFERENCES "SaleRefund"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "SaleRefundTender_refundId_idx" ON "SaleRefundTender" ("refundId");
CREATE INDEX IF NOT EXISTS "SaleRefundTender_tenderType_idx" ON "SaleRefundTender" ("tenderType");

-- 8. CustomerCreditAllocation (append-only event ledger)
CREATE TABLE IF NOT EXISTS "CustomerCreditAllocation" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "customerId" TEXT NOT NULL,
  "sourceEntryId" TEXT NOT NULL,
  "eventType" "CustomerCreditAllocationEventType" NOT NULL,
  "triggerEntryId" TEXT NOT NULL,
  "parentAllocationId" TEXT,
  "onlineOrderId" TEXT,
  "saleId" TEXT,
  "saleRefundId" TEXT,
  "amountPesewas" BIGINT NOT NULL,
  "idempotencyKey" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CustomerCreditAllocation_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "CustomerCreditAllocation_amount_positive_chk" CHECK ("amountPesewas" > 0),
  CONSTRAINT "CustomerCreditAllocation_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "CustomerCreditAllocation_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "CustomerCreditAllocation_sourceEntryId_fkey" FOREIGN KEY ("sourceEntryId") REFERENCES "CustomerCreditEntry"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "CustomerCreditAllocation_triggerEntryId_fkey" FOREIGN KEY ("triggerEntryId") REFERENCES "CustomerCreditEntry"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "CustomerCreditAllocation_parentAllocationId_fkey" FOREIGN KEY ("parentAllocationId") REFERENCES "CustomerCreditAllocation"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "CustomerCreditAllocation_idempotencyKey_key"
  ON "CustomerCreditAllocation" ("idempotencyKey");
CREATE INDEX IF NOT EXISTS "CustomerCreditAllocation_businessId_customerId_eventType_idx"
  ON "CustomerCreditAllocation" ("businessId", "customerId", "eventType");
CREATE INDEX IF NOT EXISTS "CustomerCreditAllocation_sourceEntryId_eventType_idx"
  ON "CustomerCreditAllocation" ("sourceEntryId", "eventType");
CREATE INDEX IF NOT EXISTS "CustomerCreditAllocation_triggerEntryId_idx"
  ON "CustomerCreditAllocation" ("triggerEntryId");
CREATE INDEX IF NOT EXISTS "CustomerCreditAllocation_parentAllocationId_idx"
  ON "CustomerCreditAllocation" ("parentAllocationId");
CREATE INDEX IF NOT EXISTS "CustomerCreditAllocation_onlineOrderId_idx"
  ON "CustomerCreditAllocation" ("onlineOrderId");
CREATE INDEX IF NOT EXISTS "CustomerCreditAllocation_saleId_idx"
  ON "CustomerCreditAllocation" ("saleId");
CREATE INDEX IF NOT EXISTS "CustomerCreditAllocation_saleRefundId_idx"
  ON "CustomerCreditAllocation" ("saleRefundId");

-- Critical PostgreSQL partial unique index: guarantees ONE terminal outcome per RESERVE allocation
CREATE UNIQUE INDEX IF NOT EXISTS "CustomerCreditAllocation_single_terminal_outcome_idx"
  ON "CustomerCreditAllocation" ("parentAllocationId")
  WHERE "parentAllocationId" IS NOT NULL
    AND "eventType" IN ('RELEASE', 'REDEEM', 'REVERSE', 'EXPIRE');

-- 9. CustomerCreditGraceClaim (one-time 14-day return grace per root credit source)
CREATE TABLE IF NOT EXISTS "CustomerCreditGraceClaim" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "rootSourceEntryId" TEXT NOT NULL,
  "claimedByRefundId" TEXT NOT NULL,
  "claimedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "graceExpiresAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "CustomerCreditGraceClaim_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "CustomerCreditGraceClaim_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "CustomerCreditGraceClaim_rootSourceEntryId_fkey" FOREIGN KEY ("rootSourceEntryId") REFERENCES "CustomerCreditEntry"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "CustomerCreditGraceClaim_rootSourceEntryId_key"
  ON "CustomerCreditGraceClaim" ("rootSourceEntryId");
CREATE INDEX IF NOT EXISTS "CustomerCreditGraceClaim_businessId_claimedByRefundId_idx"
  ON "CustomerCreditGraceClaim" ("businessId", "claimedByRefundId");
