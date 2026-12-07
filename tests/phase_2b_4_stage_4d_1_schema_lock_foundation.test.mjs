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

describe("Phase 2B.4 Stage 4D.1 — Landed Cost Schema, Migration & Lock Primitives", () => {
  const schema = readRepoFile("prisma/schema.prisma");
  const migration = readRepoFile(
    "prisma/migrations/20261128120000_stage_4d_1_landed_cost_schema_foundation/migration.sql"
  );
  const locking = readRepoFile("src/lib/inventory/locking.ts");

  it("defines all approved Stage 4D.1 enums and enum extensions", () => {
    assert.ok(schema.includes("enum LandedCostCategory"));
    assert.ok(schema.includes("enum LandedCostClassificationStatus"));
    assert.ok(schema.includes("enum LandedCostAllocationStatus"));
    assert.ok(schema.includes("LANDED_COST_MANUAL_REVIEW"));
    assert.ok(schema.includes("LANDED_COST_ALLOCATION"));

    assert.ok(migration.includes('CREATE TYPE "LandedCostCategory"'));
    assert.ok(migration.includes('CREATE TYPE "LandedCostClassificationStatus"'));
    assert.ok(migration.includes('CREATE TYPE "LandedCostAllocationStatus"'));
    assert.ok(migration.includes("'LANDED_COST_MANUAL_REVIEW'"));
    assert.ok(migration.includes("'LANDED_COST_ALLOCATION'"));
  });

  it("defines all 5 approved Stage 4D.1 models with business-scoped uniqueness and idempotency", () => {
    for (const model of [
      "LandedCostClassification",
      "LandedCostClassificationEvent",
      "LandedCostAllocation",
      "LandedCostAllocationReversal",
      "LandedCostAllocationCorrection",
    ]) {
      assert.ok(schema.includes(`model ${model}`), `Missing model ${model} in schema.prisma`);
      assert.ok(migration.includes(`CREATE TABLE IF NOT EXISTS "${model}"`), `Missing table ${model} in migration`);
    }

    assert.ok(schema.includes("@@unique([businessId, idempotencyKey])"));
    assert.ok(migration.includes('CREATE UNIQUE INDEX IF NOT EXISTS "LandedCostAllocation_businessId_idempotencyKey_key"'));
    assert.ok(migration.includes('CREATE UNIQUE INDEX IF NOT EXISTS "LandedCostAllocationReversal_businessId_idempotencyKey_key"'));
    assert.ok(migration.includes('CREATE UNIQUE INDEX IF NOT EXISTS "LandedCostAllocationCorrection_businessId_idempotencyKey_key"'));
  });

  it("enforces positive amount/unit CHECK constraints and append-only reversal/correction lineage", () => {
    assert.ok(migration.includes("chk_landed_cost_allocation_positive"));
    assert.ok(migration.includes('"allocatedAmountPesewas" > 0 AND "allocatedUnits" > 0 AND "frozenDenominatorUnits" > 0'));
    assert.ok(migration.includes("chk_landed_cost_allocation_reversal_positive"));
    assert.ok(migration.includes('"reversedAmountPesewas" > 0 AND "reversedUnits" > 0'));
    assert.ok(migration.includes('CREATE UNIQUE INDEX IF NOT EXISTS "LandedCostAllocationReversal_allocationId_key"'));
    assert.ok(migration.includes('CREATE UNIQUE INDEX IF NOT EXISTS "LandedCostAllocationCorrection_reversalId_key"'));
  });

  it("enforces 1:1 SupplierInvoiceLine.targetShipmentId scope and nullable BigInt pesewa fields on BatchItem", () => {
    assert.ok(schema.includes("targetShipmentId    String?"));
    assert.ok(schema.includes('targetShipment      InboundShipment?          @relation("LandedCostTargetShipment"'));
    assert.ok(schema.includes("totalCostPesewas     BigInt?"));
    assert.ok(schema.includes("remainingCostPesewas BigInt?"));

    assert.ok(migration.includes('ADD COLUMN IF NOT EXISTS "targetShipmentId" TEXT'));
    assert.ok(migration.includes('ADD COLUMN IF NOT EXISTS "totalCostPesewas" BIGINT'));
    assert.ok(migration.includes('ADD COLUMN IF NOT EXISTS "remainingCostPesewas" BIGINT'));
    assert.ok(migration.includes("chk_batch_item_pesewa_nonneg"));
    assert.ok(!migration.includes("UPDATE \"BatchItem\""));
  });

  it("implements fail-closed deterministic lock primitives for SupplierInvoiceLine, BatchShipmentReceipt, and BatchShipmentReceiptItem", () => {
    assert.ok(locking.includes("export async function acquireSupplierInvoiceLineLocks("));
    assert.ok(locking.includes("export async function acquireBatchShipmentReceiptLocks("));
    assert.ok(locking.includes("export async function acquireBatchShipmentReceiptItemLocks("));
    assert.ok(locking.includes("ERR_SUPPLIER_INVOICE_LINE_LOCK_FAILED"));
    assert.ok(locking.includes("ERR_BATCH_SHIPMENT_RECEIPT_LOCK_FAILED"));
    assert.ok(locking.includes("ERR_BATCH_SHIPMENT_RECEIPT_ITEM_LOCK_FAILED"));
    assert.ok(locking.includes('FROM "SupplierInvoiceLine"'));
    assert.ok(locking.includes('FROM "BatchShipmentReceipt"'));
    assert.ok(locking.includes('FROM "BatchShipmentReceiptItem"'));
    assert.ok(locking.includes("ORDER BY \"id\" ASC"));
    assert.ok(locking.includes("FOR UPDATE"));
  });

  it("contains zero unauthorized COA accounts (1410, 5120, 6140, 6150, 6160) in Stage 4D.1 migration", () => {
    for (const forbidden of ["1410", "5120", "6140", "6150", "6160"]) {
      assert.ok(!migration.includes(forbidden), `Forbidden account ${forbidden} found in migration`);
    }
  });
});
