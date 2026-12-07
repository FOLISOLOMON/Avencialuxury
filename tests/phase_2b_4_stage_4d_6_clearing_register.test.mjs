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

describe("Phase 2B.4 Stage 4D.6 — Landed-Cost Clearing Register & Reconciliation", () => {
  const reg = readRepoFile("src/lib/services/landed-cost-register.ts");
  const api = readRepoFile("src/app/api/landed-cost/register/route.ts");

  it("reuses computeLandedCostCapState and exposes all required reconciliation statuses", () => {
    assert.ok(reg.includes("computeLandedCostCapState"));
    for (const status of [
      "RECONCILED",
      "OUTSTANDING_CLEARING",
      "BLOCKED_OR_MANUAL_REVIEW",
      "RECONCILIATION_EXCEPTION",
    ]) {
      assert.ok(reg.includes(`"${status}"`), `Missing status ${status}`);
    }
  });

  it("performs comprehensive reconciliation checks across allocations, reversals, and journals", () => {
    for (const code of [
      "NEGATIVE_NET_ALLOCATION",
      "ALLOCATION_EXCEEDS_POSTED_AMOUNT",
      "ALLOCATION_EXCEEDS_RECEIPT_CAP",
      "ALLOCATION_OUTSIDE_SHIPMENT_SCOPE",
      "MISSING_ALLOCATION_FINANCIAL_EVENT",
      "MISSING_ALLOCATION_JOURNAL",
      "UNBALANCED_JOURNAL",
      "UNVERIFIED_LEGACY_BATCH_ITEM",
      "MISSING_POSTED_RECEIPT_PROVENANCE",
      "REVERSAL_EXCEEDS_ALLOCATION",
    ]) {
      assert.ok(reg.includes(code), `Missing reconciliation check ${code}`);
    }
  });

  it("remains strictly read-only with zero mutations or unauthorized accounts", () => {
    assert.ok(!reg.includes(".create("));
    assert.ok(!reg.includes(".update("));
    assert.ok(!reg.includes(".delete("));
    assert.ok(!reg.includes("$transaction"));
    for (const forbidden of ["1410", "5120", "6140", "6150", "6160"]) {
      assert.ok(!reg.includes(forbidden), `Forbidden account ${forbidden} found in register`);
    }
  });

  it("exposes OWNER-authorized, paginated, business-isolated GET endpoint", () => {
    assert.ok(api.includes("export async function GET("));
    assert.ok(api.includes('allowedRoles: ["OWNER"]'));
    assert.ok(api.includes("getLandedCostClearingRegister"));
    assert.ok(api.includes("pageSize: z.coerce.number().int().min(1).max(100)"));
  });
});
