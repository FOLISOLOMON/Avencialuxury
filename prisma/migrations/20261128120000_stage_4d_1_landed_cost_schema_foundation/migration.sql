-- Stage 4D.1: Landed Cost Schema, Pesewa Foundation & Integrity Constraints
-- Strictly additive migration. Preserves all Stage 3, 4B, and 4C tables and constraints.
-- Zero legacy data backfills, zero unapproved COA accounts, zero cutover changes.

-- 1. Extend existing enums
ALTER TYPE "FinancialEventType" ADD VALUE IF NOT EXISTS 'LANDED_COST_ALLOCATION';
ALTER TYPE "SupplierCreditLineType" ADD VALUE IF NOT EXISTS 'LANDED_COST_MANUAL_REVIEW';

-- 2. Stage 4D.1 enums
DO $$ BEGIN
  CREATE TYPE "LandedCostCategory" AS ENUM (
    'FREIGHT_INTL',
    'INBOUND_WAREHOUSE_TRANSPORT',
    'IMPORT_CUSTOMS_DUTY',
    'CUSTOMS_BROKERAGE_CLEARANCE',
    'PORT_TERMINAL_HANDLING',
    'CARGO_INSURANCE',
    'MANDATORY_IMPORT_INSPECTION',
    'IMPORT_VAT',
    'DEMURRAGE_PENALTY_STORAGE',
    'WAREHOUSE_RENT_UTILITIES',
    'CUSTOMER_DELIVERY',
    'MARKETING_PROMO',
    'RETAIL_PACKAGING',
    'GENERAL_OPEX',
    'UNCLASSIFIED'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE "LandedCostClassificationStatus" AS ENUM (
    'PENDING_CLASSIFICATION',
    'ELIGIBLE_FOR_CAPITALIZATION',
    'BLOCKED_NON_CAPITALIZABLE',
    'BLOCKED_IMPORT_VAT',
    'MANUAL_REVIEW_REQUIRED'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE "LandedCostAllocationStatus" AS ENUM (
    'ALLOCATED',
    'REVERSED',
    'CORRECTED_REVERSED'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- 3. BatchItem exact pesewa fields (nullable for legacy UNVERIFIED_LEGACY rows; no invented backfill)
ALTER TABLE "BatchItem"
  ADD COLUMN IF NOT EXISTS "totalCostPesewas" BIGINT,
  ADD COLUMN IF NOT EXISTS "remainingCostPesewas" BIGINT;

ALTER TABLE "BatchItem"
  DROP CONSTRAINT IF EXISTS "chk_batch_item_pesewa_nonneg";

ALTER TABLE "BatchItem"
  ADD CONSTRAINT "chk_batch_item_pesewa_nonneg"
  CHECK (
    ("totalCostPesewas" IS NULL OR "totalCostPesewas" >= 0)
    AND ("remainingCostPesewas" IS NULL OR "remainingCostPesewas" >= 0)
  );

-- 4. SupplierInvoiceLine 1:1 target shipment scope restriction
ALTER TABLE "SupplierInvoiceLine"
  ADD COLUMN IF NOT EXISTS "targetShipmentId" TEXT;

ALTER TABLE "SupplierInvoiceLine"
  DROP CONSTRAINT IF EXISTS "SupplierInvoiceLine_targetShipmentId_fkey",
  ADD CONSTRAINT "SupplierInvoiceLine_targetShipmentId_fkey"
    FOREIGN KEY ("targetShipmentId") REFERENCES "InboundShipment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE INDEX IF NOT EXISTS "SupplierInvoiceLine_targetShipmentId_idx"
  ON "SupplierInvoiceLine"("targetShipmentId");

-- 5. LandedCostClassification
CREATE TABLE IF NOT EXISTS "LandedCostClassification" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "invoiceLineId" TEXT NOT NULL,
  "targetShipmentId" TEXT NOT NULL,
  "category" "LandedCostCategory" NOT NULL DEFAULT 'UNCLASSIFIED',
  "status" "LandedCostClassificationStatus" NOT NULL DEFAULT 'PENDING_CLASSIFICATION',
  "rationale" TEXT,
  "classifiedById" TEXT,
  "classifiedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "LandedCostClassification_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "LandedCostClassification_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "LandedCostClassification_invoiceLineId_fkey" FOREIGN KEY ("invoiceLineId") REFERENCES "SupplierInvoiceLine"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "LandedCostClassification_targetShipmentId_fkey" FOREIGN KEY ("targetShipmentId") REFERENCES "InboundShipment"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "LandedCostClassification_invoiceLineId_key"
  ON "LandedCostClassification"("invoiceLineId");
CREATE INDEX IF NOT EXISTS "LandedCostClassification_businessId_status_idx"
  ON "LandedCostClassification"("businessId", "status");
CREATE INDEX IF NOT EXISTS "LandedCostClassification_targetShipmentId_idx"
  ON "LandedCostClassification"("targetShipmentId");

-- 6. LandedCostClassificationEvent (append-only classification history)
CREATE TABLE IF NOT EXISTS "LandedCostClassificationEvent" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "classificationId" TEXT NOT NULL,
  "previousStatus" "LandedCostClassificationStatus",
  "newStatus" "LandedCostClassificationStatus" NOT NULL,
  "previousCategory" "LandedCostCategory",
  "newCategory" "LandedCostCategory" NOT NULL,
  "reason" TEXT,
  "actorId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "LandedCostClassificationEvent_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "LandedCostClassificationEvent_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "LandedCostClassificationEvent_classificationId_fkey" FOREIGN KEY ("classificationId") REFERENCES "LandedCostClassification"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "LandedCostClassificationEvent_businessId_classificationId_idx"
  ON "LandedCostClassificationEvent"("businessId", "classificationId");
CREATE INDEX IF NOT EXISTS "LandedCostClassificationEvent_classificationId_createdAt_idx"
  ON "LandedCostClassificationEvent"("classificationId", "createdAt");

-- 7. LandedCostAllocation (immutable allocation event)
CREATE TABLE IF NOT EXISTS "LandedCostAllocation" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "invoiceId" TEXT NOT NULL,
  "invoiceLineId" TEXT NOT NULL,
  "shipmentId" TEXT NOT NULL,
  "receiptId" TEXT NOT NULL,
  "receiptItemId" TEXT NOT NULL,
  "batchId" TEXT NOT NULL,
  "batchItemId" TEXT NOT NULL,
  "allocatedUnits" INTEGER NOT NULL,
  "frozenDenominatorUnits" INTEGER NOT NULL,
  "allocatedAmountPesewas" BIGINT NOT NULL,
  "status" "LandedCostAllocationStatus" NOT NULL DEFAULT 'ALLOCATED',
  "financialEventId" TEXT,
  "journalTransactionId" TEXT,
  "idempotencyKey" TEXT NOT NULL,
  "allocatedById" TEXT,
  "allocatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "LandedCostAllocation_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "LandedCostAllocation_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "LandedCostAllocation_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "SupplierInvoice"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "LandedCostAllocation_invoiceLineId_fkey" FOREIGN KEY ("invoiceLineId") REFERENCES "SupplierInvoiceLine"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "LandedCostAllocation_shipmentId_fkey" FOREIGN KEY ("shipmentId") REFERENCES "InboundShipment"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "LandedCostAllocation_receiptId_fkey" FOREIGN KEY ("receiptId") REFERENCES "BatchShipmentReceipt"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "LandedCostAllocation_receiptItemId_fkey" FOREIGN KEY ("receiptItemId") REFERENCES "BatchShipmentReceiptItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "LandedCostAllocation_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "Batch"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "LandedCostAllocation_batchItemId_fkey" FOREIGN KEY ("batchItemId") REFERENCES "BatchItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "chk_landed_cost_allocation_positive" CHECK (
    "allocatedAmountPesewas" > 0 AND "allocatedUnits" > 0 AND "frozenDenominatorUnits" > 0
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS "LandedCostAllocation_businessId_idempotencyKey_key"
  ON "LandedCostAllocation"("businessId", "idempotencyKey");
CREATE INDEX IF NOT EXISTS "LandedCostAllocation_businessId_invoiceLineId_idx"
  ON "LandedCostAllocation"("businessId", "invoiceLineId");
CREATE INDEX IF NOT EXISTS "LandedCostAllocation_shipmentId_idx"
  ON "LandedCostAllocation"("shipmentId");
CREATE INDEX IF NOT EXISTS "LandedCostAllocation_receiptId_idx"
  ON "LandedCostAllocation"("receiptId");
CREATE INDEX IF NOT EXISTS "LandedCostAllocation_receiptItemId_idx"
  ON "LandedCostAllocation"("receiptItemId");
CREATE INDEX IF NOT EXISTS "LandedCostAllocation_batchId_idx"
  ON "LandedCostAllocation"("batchId");
CREATE INDEX IF NOT EXISTS "LandedCostAllocation_batchItemId_idx"
  ON "LandedCostAllocation"("batchItemId");

-- 8. LandedCostAllocationReversal (append-only reversal)
CREATE TABLE IF NOT EXISTS "LandedCostAllocationReversal" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "allocationId" TEXT NOT NULL,
  "invoiceLineId" TEXT NOT NULL,
  "batchId" TEXT NOT NULL,
  "batchItemId" TEXT NOT NULL,
  "reversedUnits" INTEGER NOT NULL,
  "reversedAmountPesewas" BIGINT NOT NULL,
  "reason" TEXT NOT NULL,
  "financialEventId" TEXT,
  "journalReversalId" TEXT,
  "idempotencyKey" TEXT NOT NULL,
  "reversedById" TEXT,
  "reversedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "LandedCostAllocationReversal_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "LandedCostAllocationReversal_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "LandedCostAllocationReversal_allocationId_fkey" FOREIGN KEY ("allocationId") REFERENCES "LandedCostAllocation"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "LandedCostAllocationReversal_invoiceLineId_fkey" FOREIGN KEY ("invoiceLineId") REFERENCES "SupplierInvoiceLine"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "LandedCostAllocationReversal_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "Batch"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "LandedCostAllocationReversal_batchItemId_fkey" FOREIGN KEY ("batchItemId") REFERENCES "BatchItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "chk_landed_cost_allocation_reversal_positive" CHECK (
    "reversedAmountPesewas" > 0 AND "reversedUnits" > 0
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS "LandedCostAllocationReversal_allocationId_key"
  ON "LandedCostAllocationReversal"("allocationId");
CREATE UNIQUE INDEX IF NOT EXISTS "LandedCostAllocationReversal_businessId_idempotencyKey_key"
  ON "LandedCostAllocationReversal"("businessId", "idempotencyKey");
CREATE INDEX IF NOT EXISTS "LandedCostAllocationReversal_businessId_invoiceLineId_idx"
  ON "LandedCostAllocationReversal"("businessId", "invoiceLineId");
CREATE INDEX IF NOT EXISTS "LandedCostAllocationReversal_batchId_idx"
  ON "LandedCostAllocationReversal"("batchId");
CREATE INDEX IF NOT EXISTS "LandedCostAllocationReversal_batchItemId_idx"
  ON "LandedCostAllocationReversal"("batchItemId");

-- 9. LandedCostAllocationCorrection (append-only correction lineage)
CREATE TABLE IF NOT EXISTS "LandedCostAllocationCorrection" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "sourceAllocationId" TEXT NOT NULL,
  "reversalId" TEXT NOT NULL,
  "replacementAllocationIdsJson" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  "actorId" TEXT,
  "idempotencyKey" TEXT NOT NULL,
  "correctedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "LandedCostAllocationCorrection_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "LandedCostAllocationCorrection_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "LandedCostAllocationCorrection_sourceAllocationId_fkey" FOREIGN KEY ("sourceAllocationId") REFERENCES "LandedCostAllocation"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "LandedCostAllocationCorrection_reversalId_fkey" FOREIGN KEY ("reversalId") REFERENCES "LandedCostAllocationReversal"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "LandedCostAllocationCorrection_reversalId_key"
  ON "LandedCostAllocationCorrection"("reversalId");
CREATE UNIQUE INDEX IF NOT EXISTS "LandedCostAllocationCorrection_businessId_idempotencyKey_key"
  ON "LandedCostAllocationCorrection"("businessId", "idempotencyKey");
CREATE INDEX IF NOT EXISTS "LandedCostAllocationCorrection_businessId_sourceAllocationId_idx"
  ON "LandedCostAllocationCorrection"("businessId", "sourceAllocationId");
