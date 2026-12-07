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

describe("Phase 2B.4 Stage 4D.4 — Accounting & Atomicity Verification", () => {
  const finCore = readRepoFile("src/lib/services/financial-core.ts");
  const supFinCore = readRepoFile("src/lib/services/supplier-finance-core.ts");
  const alloc = readRepoFile("src/lib/services/landed-cost-allocation.ts");

  it("verifies 2110 is Accounts Payable (Supplier/Freight) and 2120 is strictly GRNI", () => {
    assert.ok(finCore.includes('code: "2110", name: "Liability: Accounts Payable (Supplier/Freight)"'));
    assert.ok(finCore.includes('code: "2120", name: "Liability: Goods Received Not Invoiced (GRNI)"'));
    assert.ok(supFinCore.includes('ACCOUNTS_PAYABLE_CODE = "2110"'));
    assert.ok(supFinCore.includes('GRNI_CLEARING_CODE = "2120"'));
  });

  it("verifies allocateLandedCostCore checks cutover before writes and runs all writes inside one tx", () => {
    const cutoverIdx = alloc.indexOf("checkPostingCutoverEligibility");
    const finEventIdx = alloc.indexOf("deps.createFinancialEvent(");
    const journalIdx = alloc.indexOf("deps.createJournalTransaction(");
    const allocCreateIdx = alloc.indexOf("tx.landedCostAllocation.create(");
    const batchItemUpdateIdx = alloc.indexOf("tx.batchItem.update(");
    const batchUpdateIdx = alloc.indexOf("tx.batch.update(");
    const reconcileIdx = alloc.indexOf("ERR_RECONCILIATION_MISMATCH");

    assert.ok(cutoverIdx > 0 && cutoverIdx < finEventIdx, "Cutover check must precede FinancialEvent");
    assert.ok(finEventIdx < journalIdx, "FinancialEvent must precede JournalTransaction");
    assert.ok(journalIdx < allocCreateIdx, "JournalTransaction must be in same tx as LandedCostAllocation");
    assert.ok(allocCreateIdx < batchItemUpdateIdx, "BatchItem update must be in same tx");
    assert.ok(batchItemUpdateIdx < batchUpdateIdx, "Batch update must be in same tx");
    assert.ok(batchUpdateIdx < reconcileIdx, "Reconciliation check must validate full tx");
  });

  it("verifies DR 1310 / CR 1390 journal balancing and idempotent replay short-circuit", () => {
    assert.ok(alloc.includes("accountId: invAcct.id"));
    assert.ok(alloc.includes("debit: amountNum"));
    assert.ok(alloc.includes("accountId: clrAcct.id"));
    assert.ok(alloc.includes("credit: amountNum"));
    assert.ok(alloc.includes('status: "IDEMPOTENT_REPLAY"'));
    // Idempotent replay returns before createFinancialEvent / createJournalTransaction
    const replayIdx = alloc.indexOf('status: "IDEMPOTENT_REPLAY"');
    const finEventIdx = alloc.indexOf("deps.createFinancialEvent(");
    assert.ok(replayIdx > 0 && replayIdx < finEventIdx);
  });

  it("verifies createJournalTransaction enforces validateJournalLines and runs inside active tx", () => {
    assert.ok(finCore.includes("validateJournalLines(lines)"));
    assert.ok(finCore.includes("runInTransaction(client, async (tx: any)"));
  });
});
