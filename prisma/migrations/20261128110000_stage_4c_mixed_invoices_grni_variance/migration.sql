-- Stage 4C: Mixed Supplier Invoices (D-2), GRNI Matching & Merchandise Purchase-Price Variance (D-1.3)
-- Additive migration preserving all Stage 3 & Stage 4B tables/constraints.

-- 1. Extend SupplierInvoiceStatus and SupplierInvoiceLineType enums
ALTER TYPE "SupplierInvoiceStatus" ADD VALUE IF NOT EXISTS 'HELD';
ALTER TYPE "SupplierInvoiceStatus" ADD VALUE IF NOT EXISTS 'PARTIALLY_POSTED';

ALTER TYPE "SupplierInvoiceLineType" ADD VALUE IF NOT EXISTS 'LANDED_COST';
ALTER TYPE "SupplierInvoiceLineType" ADD VALUE IF NOT EXISTS 'IMPORT_VAT_BLOCKED';

-- 2. New Stage 4C enums
DO $$ BEGIN
  CREATE TYPE "SupplierInvoiceLinePostingStatus" AS ENUM (
    'LINE_DRAFT',
    'LINE_BLOCKED',
    'LINE_POSTED',
    'LINE_REVERSED'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE "SupplierInvoicePostingEventType" AS ENUM (
    'POST',
    'REVERSE'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- 3. Preserve POL-4.11 single valuation authority on BatchItem.totalCost & Batch.totalInvestment
-- (No separate remainingCostPesewas column added on BatchItem)

-- 4. SupplierInvoice posted/held pesewa tracking
ALTER TABLE "SupplierInvoice"
  ADD COLUMN IF NOT EXISTS "postedAmountPesewas" BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "heldAmountPesewas" BIGINT NOT NULL DEFAULT 0;

ALTER TABLE "SupplierInvoice"
  DROP CONSTRAINT IF EXISTS "chk_supplier_invoice_posted_held_nonneg";

ALTER TABLE "SupplierInvoice"
  ADD CONSTRAINT "chk_supplier_invoice_posted_held_nonneg"
  CHECK ("postedAmountPesewas" >= 0 AND "heldAmountPesewas" >= 0);

-- 5. SupplierInvoicePostingEvent (Q4 Option A: immutable posting/reversal event lineage)
CREATE TABLE IF NOT EXISTS "SupplierInvoicePostingEvent" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "invoiceId" TEXT NOT NULL,
  "eventType" "SupplierInvoicePostingEventType" NOT NULL,
  "postedAmountPesewas" BIGINT NOT NULL,
  "financialEventId" TEXT,
  "journalTransactionId" TEXT,
  "actorId" TEXT,
  "reason" TEXT,
  "lineIdsJson" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SupplierInvoicePostingEvent_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "SupplierInvoicePostingEvent_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "SupplierInvoicePostingEvent_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "SupplierInvoice"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "chk_supplier_invoice_posting_event_positive" CHECK ("postedAmountPesewas" > 0)
);

CREATE INDEX IF NOT EXISTS "SupplierInvoicePostingEvent_businessId_invoiceId_idx"
  ON "SupplierInvoicePostingEvent"("businessId", "invoiceId");
CREATE INDEX IF NOT EXISTS "SupplierInvoicePostingEvent_invoiceId_eventType_idx"
  ON "SupplierInvoicePostingEvent"("invoiceId", "eventType");

-- 6. SupplierInvoiceLine Stage 4C columns
ALTER TABLE "SupplierInvoiceLine"
  ADD COLUMN IF NOT EXISTS "postingStatus" "SupplierInvoiceLinePostingStatus" NOT NULL DEFAULT 'LINE_DRAFT',
  ADD COLUMN IF NOT EXISTS "blockingReason" TEXT,
  ADD COLUMN IF NOT EXISTS "matchedReceiptItemId" TEXT,
  ADD COLUMN IF NOT EXISTS "matchedUnits" INTEGER,
  ADD COLUMN IF NOT EXISTS "postingEventId" TEXT,
  ADD COLUMN IF NOT EXISTS "reversalEventId" TEXT;

ALTER TABLE "SupplierInvoiceLine"
  DROP CONSTRAINT IF EXISTS "SupplierInvoiceLine_matchedReceiptItemId_fkey",
  ADD CONSTRAINT "SupplierInvoiceLine_matchedReceiptItemId_fkey"
    FOREIGN KEY ("matchedReceiptItemId") REFERENCES "BatchShipmentReceiptItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "SupplierInvoiceLine"
  DROP CONSTRAINT IF EXISTS "SupplierInvoiceLine_postingEventId_fkey",
  ADD CONSTRAINT "SupplierInvoiceLine_postingEventId_fkey"
    FOREIGN KEY ("postingEventId") REFERENCES "SupplierInvoicePostingEvent"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "SupplierInvoiceLine"
  DROP CONSTRAINT IF EXISTS "SupplierInvoiceLine_reversalEventId_fkey",
  ADD CONSTRAINT "SupplierInvoiceLine_reversalEventId_fkey"
    FOREIGN KEY ("reversalEventId") REFERENCES "SupplierInvoicePostingEvent"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "SupplierInvoiceLine"
  DROP CONSTRAINT IF EXISTS "chk_supplier_invoice_line_matched_units_positive",
  ADD CONSTRAINT "chk_supplier_invoice_line_matched_units_positive"
    CHECK ("matchedUnits" IS NULL OR "matchedUnits" > 0);

CREATE INDEX IF NOT EXISTS "SupplierInvoiceLine_matchedReceiptItemId_idx"
  ON "SupplierInvoiceLine"("matchedReceiptItemId");
CREATE INDEX IF NOT EXISTS "SupplierInvoiceLine_postingStatus_idx"
  ON "SupplierInvoiceLine"("postingStatus");

-- 6b. SupplierInvoiceLineReceiptMatch (1 GOODS_INVENTORY line -> many BatchShipmentReceiptItem)
CREATE TABLE IF NOT EXISTS "SupplierInvoiceLineReceiptMatch" (
  "id" TEXT NOT NULL,
  "invoiceLineId" TEXT NOT NULL,
  "receiptItemId" TEXT NOT NULL,
  "matchedUnits" INTEGER NOT NULL,
  "allocatedAmountPesewas" BIGINT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SupplierInvoiceLineReceiptMatch_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "SupplierInvoiceLineReceiptMatch_invoiceLineId_fkey" FOREIGN KEY ("invoiceLineId") REFERENCES "SupplierInvoiceLine"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "SupplierInvoiceLineReceiptMatch_receiptItemId_fkey" FOREIGN KEY ("receiptItemId") REFERENCES "BatchShipmentReceiptItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "chk_supplier_invoice_line_receipt_match_units_positive" CHECK ("matchedUnits" > 0)
);

CREATE UNIQUE INDEX IF NOT EXISTS "SupplierInvoiceLineReceiptMatch_invoiceLineId_receiptItemId_key"
  ON "SupplierInvoiceLineReceiptMatch"("invoiceLineId", "receiptItemId");
CREATE INDEX IF NOT EXISTS "SupplierInvoiceLineReceiptMatch_receiptItemId_idx"
  ON "SupplierInvoiceLineReceiptMatch"("receiptItemId");

-- 7. PurchasePriceVarianceRecord (D-1.3 audit & reversal lineage)
CREATE TABLE IF NOT EXISTS "PurchasePriceVarianceRecord" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "invoiceId" TEXT NOT NULL,
  "invoiceLineId" TEXT NOT NULL,
  "receiptItemId" TEXT NOT NULL,
  "batchItemId" TEXT NOT NULL,
  "matchedUnits" INTEGER NOT NULL,
  "acceptedUnits" INTEGER NOT NULL,
  "remainingUnitsAtMatch" INTEGER NOT NULL,
  "receiptEstimatePesewas" BIGINT NOT NULL,
  "actualInvoicePesewas" BIGINT NOT NULL,
  "totalVariancePesewas" BIGINT NOT NULL,
  "inventoryVariancePesewas" BIGINT NOT NULL,
  "cogsVariancePesewas" BIGINT NOT NULL,
  "clampedExcessToCogsPesewas" BIGINT NOT NULL DEFAULT 0,
  "journalTransactionId" TEXT NOT NULL,
  "isReversed" BOOLEAN NOT NULL DEFAULT FALSE,
  "reversalJournalId" TEXT,
  "reversedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PurchasePriceVarianceRecord_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PurchasePriceVarianceRecord_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "PurchasePriceVarianceRecord_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "SupplierInvoice"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "PurchasePriceVarianceRecord_invoiceLineId_fkey" FOREIGN KEY ("invoiceLineId") REFERENCES "SupplierInvoiceLine"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "PurchasePriceVarianceRecord_receiptItemId_fkey" FOREIGN KEY ("receiptItemId") REFERENCES "BatchShipmentReceiptItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "PurchasePriceVarianceRecord_batchItemId_fkey" FOREIGN KEY ("batchItemId") REFERENCES "BatchItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "PurchasePriceVarianceRecord_businessId_invoiceId_idx"
  ON "PurchasePriceVarianceRecord"("businessId", "invoiceId");
CREATE INDEX IF NOT EXISTS "PurchasePriceVarianceRecord_invoiceLineId_idx"
  ON "PurchasePriceVarianceRecord"("invoiceLineId");
CREATE INDEX IF NOT EXISTS "PurchasePriceVarianceRecord_receiptItemId_idx"
  ON "PurchasePriceVarianceRecord"("receiptItemId");
CREATE INDEX IF NOT EXISTS "PurchasePriceVarianceRecord_batchItemId_idx"
  ON "PurchasePriceVarianceRecord"("batchItemId");

-- 8. Immutability trigger on SupplierInvoicePostingEvent (append-only Q4 Option A)
CREATE OR REPLACE FUNCTION fn_prevent_supplier_invoice_posting_event_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'SupplierInvoicePostingEvent is immutable and cannot be %', TG_OP;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS "trg_immutable_supplier_invoice_posting_event" ON "SupplierInvoicePostingEvent";
CREATE TRIGGER "trg_immutable_supplier_invoice_posting_event"
  BEFORE UPDATE OR DELETE ON "SupplierInvoicePostingEvent"
  FOR EACH ROW
  EXECUTE FUNCTION fn_prevent_supplier_invoice_posting_event_mutation();
