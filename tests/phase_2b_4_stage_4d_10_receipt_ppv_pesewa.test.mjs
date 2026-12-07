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

describe("Phase 2B.4 Stage 4D.10 — Physical Receipt & PPV Pesewa Valuation Integration", () => {
  const ship = readRepoFile("src/lib/services/shipments-core.ts");
  const supFin = readRepoFile("src/lib/services/supplier-finance-core.ts");

  it("B-01: initializes and increments BatchItem.totalCostPesewas and remainingCostPesewas on physical receipt posting", () => {
    assert.ok(ship.includes("totalCostPesewas: lineCostPesewas"));
    assert.ok(ship.includes("remainingCostPesewas: lineCostPesewas"));
    assert.ok(ship.includes("batchItemUpdateData.totalCostPesewas = nextTotalPesewas"));
    assert.ok(ship.includes("batchItemUpdateData.remainingCostPesewas ="));
  });

  it("H-01: maintains BatchItem.totalCostPesewas and remainingCostPesewas on PPV posting and reversal", () => {
    assert.ok(supFin.includes("ppvBatchItemData.totalCostPesewas = nextTotalPesewas"));
    assert.ok(supFin.includes("ppvBatchItemData.remainingCostPesewas = variance.newRemainingCostPesewas"));
    assert.ok(supFin.includes("revBatchItemData.totalCostPesewas = clampedTotal"));
    assert.ok(supFin.includes("revBatchItemData.remainingCostPesewas = clampedRemaining"));
  });

  it("M-01: includes productIds in postSupplierInvoiceCore acquireInventoryLocks call", () => {
    assert.ok(supFin.includes("productIds: productIdsToLock"));
  });
});
