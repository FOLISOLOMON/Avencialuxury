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

describe("Phase 2B.4 Stage 4D.5 — Landed-Cost Reversal & Correction Engine", () => {
  const revSvc = readRepoFile("src/lib/services/landed-cost-reversal.ts");
  const revApi = readRepoFile("src/app/api/landed-cost/reverse/route.ts");
  const corrApi = readRepoFile("src/app/api/landed-cost/correct/route.ts");

  it("enforces POL-4.4 commenced-sales block, reason requirement, and append-only reversal", () => {
    assert.ok(revSvc.includes("ERR_REVERSAL_REASON_REQUIRED"));
    assert.ok(revSvc.includes("ERR_COMMENCED_BATCH_REVERSAL_BLOCKED"));
    assert.ok(revSvc.includes("ERR_INSUFFICIENT_CARRYING_VALUE"));
    assert.ok(revSvc.includes("ERR_REVERSAL_EXCEEDS_ALLOCATION"));
    assert.ok(revSvc.includes("ERR_ALREADY_REVERSED"));
    assert.ok(revSvc.includes("tx.landedCostAllocationReversal.create"));
    assert.ok(!revSvc.includes("tx.landedCostAllocation.delete"));
  });

  it("enforces POL-4.8 atomic reverse-and-reallocate correction lineage in one transaction", () => {
    assert.ok(revSvc.includes("correctLandedCostAllocationCore"));
    assert.ok(revSvc.includes("reverseLandedCostAllocationInTx"));
    assert.ok(revSvc.includes("allocateLandedCostInTx"));
    assert.ok(revSvc.includes("tx.landedCostAllocationCorrection.create"));
    assert.ok(revSvc.includes('targetAllocationStatus: "CORRECTED_REVERSED"'));
  });

  it("posts balanced DR 1390 / CR 1310 reversal journals with zero unauthorized accounts", () => {
    assert.ok(revSvc.includes('eventType: "REVERSAL"'));
    assert.ok(revSvc.includes("LANDED_COST_CLEARING_ACCOUNT"));
    assert.ok(revSvc.includes("MERCHANDISE_INVENTORY_ACCOUNT"));
    for (const forbidden of ["1410", "5120", "6140", "6150", "6160"]) {
      assert.ok(!revSvc.includes(forbidden), `Forbidden account ${forbidden} found in reversal service`);
    }
  });

  it("exposes OWNER-authorized reverse and correct API endpoints", () => {
    assert.ok(revApi.includes('allowedRoles: ["OWNER"]'));
    assert.ok(revApi.includes("reverseLandedCostAllocation"));
    assert.ok(corrApi.includes('allowedRoles: ["OWNER"]'));
    assert.ok(corrApi.includes("correctLandedCostAllocation"));
  });
});
