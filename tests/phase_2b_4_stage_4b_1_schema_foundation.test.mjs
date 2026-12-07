import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, "..");

function readRepoFile(relPath) {
  return fs.readFileSync(path.join(REPO_ROOT, relPath), "utf8");
}

describe("Phase 2B.4 Stage 4B.1 — Shipment & Physical Receipt Schema Foundation", () => {
  const schema = readRepoFile("prisma/schema.prisma");
  const migration = readRepoFile(
    "prisma/migrations/20261128100000_stage_4b_1_shipment_receipt_foundation/migration.sql"
  );

  it("defines distinct enums for ShipmentStatus, ShipmentItemValuationStatus, ReceiptStatus, and ReceiptLineValuationStatus", () => {
    assert.ok(schema.includes("enum ShipmentStatus"));
    assert.ok(schema.includes("enum ShipmentItemValuationStatus"));
    assert.ok(schema.includes("enum ReceiptStatus"));
    assert.ok(schema.includes("enum ReceiptLineValuationStatus"));
  });

  it("enforces Q3: UNIQUE(shipmentId, lineNumber) and forbids UNIQUE(shipmentId, productId)", () => {
    assert.ok(schema.includes("@@unique([shipmentId, lineNumber])"));
    assert.ok(!schema.includes("@@unique([shipmentId, productId])"));
    assert.ok(migration.includes('CREATE UNIQUE INDEX "InboundShipmentItem_shipmentId_lineNumber_key"'));
    assert.ok(!migration.includes("InboundShipmentItem_shipmentId_productId_key"));
  });

  it("enforces 1 shipment line -> 1 Batch via nullable unique Batch.shipmentItemId", () => {
    assert.ok(schema.includes("shipmentItemId  String?                @unique"));
    assert.ok(migration.includes('ALTER TABLE "Batch" ADD COLUMN "shipmentItemId" TEXT;'));
    assert.ok(migration.includes('CREATE UNIQUE INDEX "Batch_shipmentItemId_key" ON "Batch"("shipmentItemId");'));
  });

  it("enforces Q2 missing PO price hold and full valuation state consistency CHECK constraint", () => {
    assert.ok(migration.includes("chk_inbound_shipment_item_positive_po_price"));
    assert.ok(migration.includes('"agreedPoUnitCostPesewas" IS NULL OR "agreedPoUnitCostPesewas" > 0'));
    assert.ok(migration.includes("chk_receipt_item_valuation_state_consistency"));
    assert.ok(migration.includes('"valuationStatus" = \'BLOCKED_MISSING_PO_PRICE\''));
    assert.ok(migration.includes('"valuationStatus" = \'REJECTED_AT_DELIVERY\''));
    assert.ok(migration.includes('AND "batchId" IS NULL'));
    assert.ok(migration.includes('AND "batchItemId" IS NULL'));
    assert.ok(migration.includes('AND "totalCostPesewas" IS NULL'));
    assert.ok(migration.includes('"valuationStatus" = \'POSTED\''));
    assert.ok(migration.includes('"batchId" IS NOT NULL'));
    assert.ok(migration.includes('"batchItemId" IS NOT NULL'));
    assert.ok(migration.includes('"totalCostPesewas" > 0'));
  });

  it("enforces physical vs inventory-posted unit bounds, replacement-delivery allowance, and deferred triggers", () => {
    assert.ok(migration.includes("chk_inbound_shipment_unit_bounds"));
    assert.ok(migration.includes("chk_inbound_shipment_item_unit_bounds"));
    assert.ok(migration.includes('"inventoryPostedUnits" <= "physicallyReceivedUnits"'));
    assert.ok(!migration.includes('"physicallyReceivedUnits" + "rejectedUnits" <= "expectedUnits"'));
    assert.ok(migration.includes("DEFERRABLE INITIALLY DEFERRED"));
    assert.ok(migration.includes("ERR_AGGREGATE_RECEIPT_EXCEEDED"));
    assert.ok(migration.includes("ERR_RECEIPT_COUNTER_DESYNC"));
    assert.ok(migration.includes("ERR_REJECTED_COUNTER_DESYNC"));
    assert.ok(migration.includes("ERR_INVENTORY_POSTED_COUNTER_DESYNC"));
    assert.ok(migration.includes("ERR_RECEIPT_REVERSAL_INCONSISTENT"));
    assert.ok(migration.includes("trg_verify_shipment_item_counter_aggregate"));
    assert.ok(migration.includes('AFTER INSERT OR UPDATE ON "InboundShipmentItem"'));
    assert.ok(migration.includes('AND r."status" <> \'REVERSED\''));
    assert.ok(migration.includes('AND ri."valuationStatus" <> \'REVERSED\''));
    assert.ok(migration.includes('CASE WHEN ri."valuationStatus" = \'POSTED\' THEN ri."acceptedUnits" ELSE 0 END'));
    assert.ok(migration.includes("fn_assert_receipt_reversal_consistency"));
    assert.ok(!migration.includes('COALESCE(NEW."shipmentItemId", OLD."shipmentItemId")'));
  });

  it("enforces receipt idempotency and receipt-line uniqueness", () => {
    assert.ok(schema.includes("@@unique([businessId, receiptNumber])"));
    assert.ok(schema.includes("@@unique([businessId, idempotencyKey])"));
    assert.ok(schema.includes("@@unique([receiptId, shipmentItemId])"));
    assert.ok(migration.includes('CREATE UNIQUE INDEX "BatchShipmentReceipt_businessId_idempotencyKey_key"'));
    assert.ok(migration.includes('CREATE UNIQUE INDEX "BatchShipmentReceiptItem_receiptId_shipmentItemId_key"'));
  });
});
