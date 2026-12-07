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

describe("Phase 2B.4 Stage 4D.2 — Exact FIFO Pesewa Consumption & Sale Reversal Integrity", () => {
  const schema = readRepoFile("prisma/schema.prisma");
  const migration = readRepoFile(
    "prisma/migrations/20261128130000_stage_4d_2_sale_item_cost_pesewas/migration.sql"
  );
  const fifo = readRepoFile("src/lib/inventory/fifo.ts");
  const sales = readRepoFile("src/lib/services/sales.ts");

  it("persists nullable SaleItem.costPesewas BigInt with non-negative CHECK constraint and zero legacy backfill", () => {
    assert.ok(schema.includes("costPesewas BigInt?"));
    assert.ok(migration.includes('ADD COLUMN IF NOT EXISTS "costPesewas" BIGINT'));
    assert.ok(migration.includes("chk_sale_item_cost_pesewas_nonneg"));
    assert.ok(migration.includes('"costPesewas" IS NULL OR "costPesewas" >= 0'));
    assert.ok(!migration.includes('UPDATE "SaleItem"'));
  });

  it("implements pure BigInt consumeBatchItemCostPesewas with final-unit residual absorption", () => {
    assert.ok(fifo.includes("export function consumeBatchItemCostPesewas("));
    assert.ok(fifo.includes("if (deductQuantity === quantityRemaining)"));
    assert.ok(fifo.includes("consumedCostPesewas: remainingCostPesewas"));
    assert.ok(fifo.includes("nextRemainingCostPesewas: 0n"));
    assert.ok(fifo.includes("(remainingCostPesewas * BigInt(deductQuantity)) / BigInt(quantityRemaining)"));
  });

  it("verifies exact conservation on 10_001n pesewas across 3 sequential 1-unit sales", () => {
    // Pure BigInt replication of consumeBatchItemCostPesewas invariant
    let remQty = 3;
    let remCost = 10_001n;
    const consumed = [];

    for (let i = 0; i < 3; i++) {
      const c = remQty === 1 ? remCost : (remCost * 1n) / BigInt(remQty);
      consumed.push(c);
      remCost -= c;
      remQty -= 1;
    }

    assert.deepEqual(consumed, [3_333n, 3_334n, 3_334n]);
    assert.equal(remCost, 0n);
    assert.equal(consumed[0] + consumed[1] + consumed[2], 10_001n);
  });

  it("wires sales.ts createSale, voidSale, and reviewSaleCancellation to exact pesewa deduction & restoration", () => {
    assert.ok(sales.includes("consumeBatchItemCostPesewas"));
    assert.ok(sales.includes("formatPesewasToDecimalString"));
    assert.ok(sales.includes("costPesewas: sa.costPesewas"));
    assert.ok(sales.includes("whereClause.remainingCostPesewas"));
    assert.ok(sales.includes("dataClause.remainingCostPesewas"));
    assert.ok(sales.includes("restoreData.remainingCostPesewas"));
    assert.ok(sales.includes("increment: BigInt(itemCostPesewas)"));
  });
});
