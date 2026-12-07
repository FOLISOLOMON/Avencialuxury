-- Phase 2B.4 Stage 4B.1: Inbound Shipments & Physical Receipt Foundation
-- Strictly additive migration; preserves all historical Stage 1-4A Batch and BatchItem records.

-- CreateEnums
CREATE TYPE "ShipmentStatus" AS ENUM ('DRAFT', 'IN_TRANSIT', 'PARTIALLY_RECEIVED', 'FULLY_RECEIVED', 'CANCELLED');
CREATE TYPE "ShipmentItemValuationStatus" AS ENUM ('VALUED', 'MISSING_PO_PRICE', 'MANUAL_REVIEW_REQUIRED', 'APPROVED_FOR_POSTING');
CREATE TYPE "ReceiptStatus" AS ENUM ('PENDING_VERIFICATION', 'POSTED', 'PARTIALLY_POSTED_WITH_HELD_LINES', 'MANUAL_REVIEW_REQUIRED', 'REVERSED');
CREATE TYPE "ReceiptLineValuationStatus" AS ENUM ('VALUED_READY_FOR_POSTING', 'POSTED', 'BLOCKED_MISSING_PO_PRICE', 'REJECTED_AT_DELIVERY', 'REVERSED');

-- CreateTable InboundShipment
CREATE TABLE "InboundShipment" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "shipmentNumber" TEXT NOT NULL,
    "supplierId" TEXT,
    "status" "ShipmentStatus" NOT NULL DEFAULT 'DRAFT',
    "expectedTotalUnits" INTEGER NOT NULL,
    "physicallyReceivedUnits" INTEGER NOT NULL DEFAULT 0,
    "inventoryPostedUnits" INTEGER NOT NULL DEFAULT 0,
    "isScopeFrozen" BOOLEAN NOT NULL DEFAULT false,
    "notes" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InboundShipment_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "chk_inbound_shipment_unit_bounds" CHECK (
        "expectedTotalUnits" > 0
        AND "physicallyReceivedUnits" >= 0
        AND "inventoryPostedUnits" >= 0
        AND "physicallyReceivedUnits" <= "expectedTotalUnits"
        AND "inventoryPostedUnits" <= "physicallyReceivedUnits"
    )
);

-- CreateTable InboundShipmentItem
CREATE TABLE "InboundShipmentItem" (
    "id" TEXT NOT NULL,
    "shipmentId" TEXT NOT NULL,
    "lineNumber" INTEGER NOT NULL,
    "productId" TEXT NOT NULL,
    "expectedUnits" INTEGER NOT NULL,
    "physicallyReceivedUnits" INTEGER NOT NULL DEFAULT 0,
    "inventoryPostedUnits" INTEGER NOT NULL DEFAULT 0,
    "rejectedUnits" INTEGER NOT NULL DEFAULT 0,
    "agreedPoUnitCostPesewas" BIGINT,
    "valuationStatus" "ShipmentItemValuationStatus" NOT NULL DEFAULT 'MISSING_PO_PRICE',
    "reviewReason" TEXT,
    "reviewedById" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InboundShipmentItem_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "chk_inbound_shipment_item_unit_bounds" CHECK (
        "lineNumber" > 0
        AND "expectedUnits" > 0
        AND "physicallyReceivedUnits" >= 0
        AND "inventoryPostedUnits" >= 0
        AND "rejectedUnits" >= 0
        AND "physicallyReceivedUnits" <= "expectedUnits"
        AND "inventoryPostedUnits" <= "physicallyReceivedUnits"
    ),
    CONSTRAINT "chk_inbound_shipment_item_positive_po_price" CHECK (
        "agreedPoUnitCostPesewas" IS NULL OR "agreedPoUnitCostPesewas" > 0
    )
);

-- CreateTable BatchShipmentReceipt
CREATE TABLE "BatchShipmentReceipt" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "shipmentId" TEXT NOT NULL,
    "receiptNumber" TEXT NOT NULL,
    "receiptDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "status" "ReceiptStatus" NOT NULL DEFAULT 'PENDING_VERIFICATION',
    "idempotencyKey" TEXT,
    "notes" TEXT,
    "receivedById" TEXT,
    "journalTransactionId" TEXT,
    "reversedAt" TIMESTAMP(3),
    "reversedById" TEXT,
    "reversalReason" TEXT,
    "reversalJournalId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BatchShipmentReceipt_pkey" PRIMARY KEY ("id")
);

-- CreateTable BatchShipmentReceiptItem
CREATE TABLE "BatchShipmentReceiptItem" (
    "id" TEXT NOT NULL,
    "receiptId" TEXT NOT NULL,
    "shipmentItemId" TEXT NOT NULL,
    "acceptedUnits" INTEGER NOT NULL DEFAULT 0,
    "rejectedUnits" INTEGER NOT NULL DEFAULT 0,
    "valuationStatus" "ReceiptLineValuationStatus" NOT NULL DEFAULT 'BLOCKED_MISSING_PO_PRICE',
    "agreedPoUnitCostPesewas" BIGINT,
    "totalCostPesewas" BIGINT,
    "batchId" TEXT,
    "batchItemId" TEXT,
    "reviewReason" TEXT,
    "reviewedById" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BatchShipmentReceiptItem_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "chk_receipt_item_unit_bounds" CHECK (
        "acceptedUnits" >= 0
        AND "rejectedUnits" >= 0
        AND ("acceptedUnits" + "rejectedUnits") > 0
    ),
    CONSTRAINT "chk_receipt_item_positive_pesewas" CHECK (
        ("agreedPoUnitCostPesewas" IS NULL OR "agreedPoUnitCostPesewas" > 0)
        AND ("totalCostPesewas" IS NULL OR "totalCostPesewas" > 0)
    ),
    CONSTRAINT "chk_receipt_item_valuation_state_consistency" CHECK (
        (
            "valuationStatus" = 'BLOCKED_MISSING_PO_PRICE'
            AND "batchId" IS NULL
            AND "batchItemId" IS NULL
            AND "totalCostPesewas" IS NULL
        )
        OR (
            "valuationStatus" = 'REJECTED_AT_DELIVERY'
            AND "acceptedUnits" = 0
            AND "rejectedUnits" > 0
            AND "batchId" IS NULL
            AND "batchItemId" IS NULL
            AND "totalCostPesewas" IS NULL
        )
        OR (
            "valuationStatus" = 'VALUED_READY_FOR_POSTING'
            AND "acceptedUnits" > 0
            AND "agreedPoUnitCostPesewas" IS NOT NULL
            AND "agreedPoUnitCostPesewas" > 0
            AND "totalCostPesewas" IS NOT NULL
            AND "totalCostPesewas" > 0
            AND "batchId" IS NULL
            AND "batchItemId" IS NULL
        )
        OR (
            "valuationStatus" = 'POSTED'
            AND "acceptedUnits" > 0
            AND "agreedPoUnitCostPesewas" IS NOT NULL
            AND "agreedPoUnitCostPesewas" > 0
            AND "batchId" IS NOT NULL
            AND "batchItemId" IS NOT NULL
            AND "totalCostPesewas" IS NOT NULL
            AND "totalCostPesewas" > 0
        )
        OR (
            "valuationStatus" = 'REVERSED'
        )
    )
);

-- AlterTable Batch: Enforce 1 shipment line -> 1 Batch via nullable unique FK
ALTER TABLE "Batch" ADD COLUMN "shipmentItemId" TEXT;
CREATE UNIQUE INDEX "Batch_shipmentItemId_key" ON "Batch"("shipmentItemId");

-- Indexes
CREATE UNIQUE INDEX "InboundShipment_businessId_shipmentNumber_key" ON "InboundShipment"("businessId", "shipmentNumber");
CREATE INDEX "InboundShipment_businessId_status_idx" ON "InboundShipment"("businessId", "status");
CREATE INDEX "InboundShipment_businessId_supplierId_idx" ON "InboundShipment"("businessId", "supplierId");

CREATE UNIQUE INDEX "InboundShipmentItem_shipmentId_lineNumber_key" ON "InboundShipmentItem"("shipmentId", "lineNumber");
CREATE INDEX "InboundShipmentItem_shipmentId_idx" ON "InboundShipmentItem"("shipmentId");
CREATE INDEX "InboundShipmentItem_productId_idx" ON "InboundShipmentItem"("productId");

CREATE UNIQUE INDEX "BatchShipmentReceipt_businessId_receiptNumber_key" ON "BatchShipmentReceipt"("businessId", "receiptNumber");
CREATE UNIQUE INDEX "BatchShipmentReceipt_businessId_idempotencyKey_key" ON "BatchShipmentReceipt"("businessId", "idempotencyKey");
CREATE INDEX "BatchShipmentReceipt_businessId_shipmentId_idx" ON "BatchShipmentReceipt"("businessId", "shipmentId");
CREATE INDEX "BatchShipmentReceipt_businessId_status_idx" ON "BatchShipmentReceipt"("businessId", "status");

CREATE UNIQUE INDEX "BatchShipmentReceiptItem_receiptId_shipmentItemId_key" ON "BatchShipmentReceiptItem"("receiptId", "shipmentItemId");
CREATE INDEX "BatchShipmentReceiptItem_shipmentItemId_idx" ON "BatchShipmentReceiptItem"("shipmentItemId");
CREATE INDEX "BatchShipmentReceiptItem_batchId_idx" ON "BatchShipmentReceiptItem"("batchId");
CREATE INDEX "BatchShipmentReceiptItem_batchItemId_idx" ON "BatchShipmentReceiptItem"("batchItemId");

-- Foreign Keys
ALTER TABLE "Batch" ADD CONSTRAINT "Batch_shipmentItemId_fkey" FOREIGN KEY ("shipmentItemId") REFERENCES "InboundShipmentItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "InboundShipment" ADD CONSTRAINT "InboundShipment_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "InboundShipment" ADD CONSTRAINT "InboundShipment_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "Supplier"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "InboundShipmentItem" ADD CONSTRAINT "InboundShipmentItem_shipmentId_fkey" FOREIGN KEY ("shipmentId") REFERENCES "InboundShipment"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "InboundShipmentItem" ADD CONSTRAINT "InboundShipmentItem_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "BatchShipmentReceipt" ADD CONSTRAINT "BatchShipmentReceipt_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "BatchShipmentReceipt" ADD CONSTRAINT "BatchShipmentReceipt_shipmentId_fkey" FOREIGN KEY ("shipmentId") REFERENCES "InboundShipment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "BatchShipmentReceiptItem" ADD CONSTRAINT "BatchShipmentReceiptItem_receiptId_fkey" FOREIGN KEY ("receiptId") REFERENCES "BatchShipmentReceipt"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "BatchShipmentReceiptItem" ADD CONSTRAINT "BatchShipmentReceiptItem_shipmentItemId_fkey" FOREIGN KEY ("shipmentItemId") REFERENCES "InboundShipmentItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "BatchShipmentReceiptItem" ADD CONSTRAINT "BatchShipmentReceiptItem_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "Batch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "BatchShipmentReceiptItem" ADD CONSTRAINT "BatchShipmentReceiptItem_batchItemId_fkey" FOREIGN KEY ("batchItemId") REFERENCES "BatchItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Deferred Constraint Triggers: Enforce cross-row aggregate over-receipt protection
-- without rejecting valid multi-row transactions on intermediate row states, and
-- without blocking replacement deliveries (rejectedUnits do not consume expectedUnits).
CREATE OR REPLACE FUNCTION fn_assert_shipment_item_receipt_aggregate(p_shipment_item_id TEXT)
RETURNS VOID AS $$
DECLARE
    v_expected INTEGER;
    v_phys_received INTEGER;
    v_inv_posted INTEGER;
    v_rejected_recorded INTEGER;
    v_sum_accepted INTEGER;
    v_sum_rejected INTEGER;
    v_sum_posted INTEGER;
BEGIN
    IF p_shipment_item_id IS NULL THEN
        RETURN;
    END IF;

    SELECT "expectedUnits", "physicallyReceivedUnits", "inventoryPostedUnits", "rejectedUnits"
      INTO v_expected, v_phys_received, v_inv_posted, v_rejected_recorded
      FROM "InboundShipmentItem"
     WHERE "id" = p_shipment_item_id
     FOR UPDATE;

    IF NOT FOUND THEN
        RETURN;
    END IF;

    SELECT
        COALESCE(SUM(ri."acceptedUnits"), 0)::INTEGER,
        COALESCE(SUM(ri."rejectedUnits"), 0)::INTEGER,
        COALESCE(SUM(CASE WHEN ri."valuationStatus" = 'POSTED' THEN ri."acceptedUnits" ELSE 0 END), 0)::INTEGER
      INTO v_sum_accepted, v_sum_rejected, v_sum_posted
      FROM "BatchShipmentReceiptItem" ri
      JOIN "BatchShipmentReceipt" r ON r."id" = ri."receiptId"
     WHERE ri."shipmentItemId" = p_shipment_item_id
       AND r."status" <> 'REVERSED'
       AND ri."valuationStatus" <> 'REVERSED';

    IF v_sum_accepted > v_expected THEN
        RAISE EXCEPTION 'ERR_AGGREGATE_RECEIPT_EXCEEDED: Accepted units (%) exceed expected units (%) for shipmentItemId=%',
            v_sum_accepted, v_expected, p_shipment_item_id USING ERRCODE = 'P0001';
    END IF;

    IF v_sum_accepted <> v_phys_received THEN
        RAISE EXCEPTION 'ERR_RECEIPT_COUNTER_DESYNC: Aggregate accepted units (%) != physicallyReceivedUnits (%) for shipmentItemId=%',
            v_sum_accepted, v_phys_received, p_shipment_item_id USING ERRCODE = 'P0001';
    END IF;

    IF v_sum_rejected <> v_rejected_recorded THEN
        RAISE EXCEPTION 'ERR_REJECTED_COUNTER_DESYNC: Aggregate rejected units (%) != rejectedUnits (%) for shipmentItemId=%',
            v_sum_rejected, v_rejected_recorded, p_shipment_item_id USING ERRCODE = 'P0001';
    END IF;

    IF v_sum_posted <> v_inv_posted THEN
        RAISE EXCEPTION 'ERR_INVENTORY_POSTED_COUNTER_DESYNC: Aggregate POSTED accepted units (%) != inventoryPostedUnits (%) for shipmentItemId=%',
            v_sum_posted, v_inv_posted, p_shipment_item_id USING ERRCODE = 'P0001';
    END IF;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION fn_assert_receipt_reversal_consistency(p_receipt_id TEXT)
RETURNS VOID AS $$
DECLARE
    v_receipt_status "ReceiptStatus";
    v_mismatch_count INTEGER;
BEGIN
    IF p_receipt_id IS NULL THEN
        RETURN;
    END IF;

    SELECT "status"
      INTO v_receipt_status
      FROM "BatchShipmentReceipt"
     WHERE "id" = p_receipt_id;

    IF NOT FOUND THEN
        RETURN;
    END IF;

    SELECT COUNT(*)::INTEGER
      INTO v_mismatch_count
      FROM "BatchShipmentReceiptItem"
     WHERE "receiptId" = p_receipt_id
       AND (
           (v_receipt_status = 'REVERSED' AND "valuationStatus" <> 'REVERSED')
           OR (v_receipt_status <> 'REVERSED' AND "valuationStatus" = 'REVERSED')
       );

    IF v_mismatch_count > 0 THEN
        RAISE EXCEPTION 'ERR_RECEIPT_REVERSAL_INCONSISTENT: Receipt % status (%) mismatches % receipt line(s) reversal state',
            p_receipt_id, v_receipt_status, v_mismatch_count USING ERRCODE = 'P0001';
    END IF;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION fn_verify_shipment_item_receipt_aggregate()
RETURNS TRIGGER AS $$
DECLARE
    v_shipment_item_id TEXT;
BEGIN
    IF TG_TABLE_NAME = 'BatchShipmentReceiptItem' THEN
        IF TG_OP = 'DELETE' THEN
            PERFORM fn_assert_shipment_item_receipt_aggregate(OLD."shipmentItemId");
        ELSIF TG_OP = 'INSERT' THEN
            PERFORM fn_assert_shipment_item_receipt_aggregate(NEW."shipmentItemId");
            PERFORM fn_assert_receipt_reversal_consistency(NEW."receiptId");
        ELSIF TG_OP = 'UPDATE' THEN
            IF OLD."shipmentItemId" IS NOT NULL THEN
                PERFORM fn_assert_shipment_item_receipt_aggregate(OLD."shipmentItemId");
            END IF;
            IF NEW."shipmentItemId" IS NOT NULL AND NEW."shipmentItemId" IS DISTINCT FROM OLD."shipmentItemId" THEN
                PERFORM fn_assert_shipment_item_receipt_aggregate(NEW."shipmentItemId");
            END IF;
            IF NEW."receiptId" IS NOT NULL THEN
                PERFORM fn_assert_receipt_reversal_consistency(NEW."receiptId");
            END IF;
            IF OLD."receiptId" IS NOT NULL AND OLD."receiptId" IS DISTINCT FROM NEW."receiptId" THEN
                PERFORM fn_assert_receipt_reversal_consistency(OLD."receiptId");
            END IF;
        END IF;
    ELSIF TG_TABLE_NAME = 'BatchShipmentReceipt' THEN
        PERFORM fn_assert_receipt_reversal_consistency(NEW."id");
        FOR v_shipment_item_id IN
            SELECT DISTINCT "shipmentItemId" FROM "BatchShipmentReceiptItem" WHERE "receiptId" = NEW."id"
        LOOP
            PERFORM fn_assert_shipment_item_receipt_aggregate(v_shipment_item_id);
        END LOOP;
    ELSIF TG_TABLE_NAME = 'InboundShipmentItem' THEN
        PERFORM fn_assert_shipment_item_receipt_aggregate(NEW."id");
    END IF;
    RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE CONSTRAINT TRIGGER trg_verify_receipt_item_aggregate
AFTER INSERT OR UPDATE OR DELETE ON "BatchShipmentReceiptItem"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW
EXECUTE FUNCTION fn_verify_shipment_item_receipt_aggregate();

CREATE CONSTRAINT TRIGGER trg_verify_receipt_reversal_aggregate
AFTER UPDATE OF "status" ON "BatchShipmentReceipt"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW
EXECUTE FUNCTION fn_verify_shipment_item_receipt_aggregate();

CREATE CONSTRAINT TRIGGER trg_verify_shipment_item_counter_aggregate
AFTER INSERT OR UPDATE ON "InboundShipmentItem"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW
EXECUTE FUNCTION fn_verify_shipment_item_receipt_aggregate();
