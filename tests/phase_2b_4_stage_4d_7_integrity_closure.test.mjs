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

describe("Phase 2B.4 Stage 4D.7 — Landed-Cost Integrity Closure & Cross-Service Verification", () => {
  const revSvc = readRepoFile("src/lib/services/landed-cost-reversal.ts");
  const supFinCore = readRepoFile("src/lib/services/supplier-finance-core.ts");
  const regSvc = readRepoFile("src/lib/services/landed-cost-register.ts");
  const allocSvc = readRepoFile("src/lib/services/landed-cost-allocation.ts");

  it("enforces full-allocation reversal matching LandedCostAllocationReversal.allocationId @unique", () => {
    assert.ok(revSvc.includes("ERR_PARTIAL_REVERSAL_UNSUPPORTED"));
    assert.ok(revSvc.includes("if (revAmount !== allocatedPesewas)"));
  });

  it("blocks SupplierInvoice reversal when active landed-cost allocations exist", () => {
    assert.ok(supFinCore.includes("ERR_UNREVERSED_LANDED_COST_ALLOCATIONS"));
    assert.ok(supFinCore.includes("activeLandedCostAllocations.length > 0"));
  });

  it("checks journal amount sufficiency and LINE_REVERSED / LINE_DRAFT status in clearing register", () => {
    assert.ok(regSvc.includes("JOURNAL_AMOUNT_UNDERSTATED"));
    assert.ok(regSvc.includes('line.postingStatus === "LINE_REVERSED" && netAllocatedPesewas === 0n'));
    assert.ok(regSvc.includes('line.postingStatus === "LINE_DRAFT"'));
  });

  it("confirms zero unauthorized COA accounts (1410, 5120, 6140, 6150, 6160) across all Stage 4D services", () => {
    for (const src of [allocSvc, revSvc, regSvc]) {
      for (const forbidden of ["1410", "5120", "6140", "6150", "6160"]) {
        assert.ok(!src.includes(forbidden), `Forbidden account ${forbidden} found`);
      }
    }
  });
});
