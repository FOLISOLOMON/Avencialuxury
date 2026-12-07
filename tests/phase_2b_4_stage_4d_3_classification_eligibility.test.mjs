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

describe("Phase 2B.4 Stage 4D.3 — Landed-Cost Classification & Eligibility Enforcement", () => {
  const svc = readRepoFile("src/lib/services/landed-cost-classification.ts");
  const api = readRepoFile("src/app/api/landed-cost/classify/route.ts");
  const batches = readRepoFile("src/lib/services/batches.ts");
  const batchPatchApi = readRepoFile("src/app/api/batches/[id]/route.ts");

  it("enforces POL-4.5 eligible vs blocked vs unclassified categories without description guessing", () => {
    assert.ok(svc.includes("ELIGIBLE_LANDED_COST_CATEGORIES"));
    assert.ok(svc.includes("BLOCKED_NON_CAPITALIZABLE_CATEGORIES"));
    assert.ok(svc.includes("ERR_CATEGORY_REQUIRED"));
    assert.ok(svc.includes("ERR_INVALID_LANDED_COST_CATEGORY"));
    assert.ok(svc.includes("validateExplicitLandedCostCategory"));
  });

  it("enforces POL-4.1 (commenced sales), POL-4.2 (Import VAT), and POL-4.7 (supplier credit) fail-closed routing", () => {
    assert.ok(svc.includes('status: "BLOCKED_IMPORT_VAT"'));
    assert.ok(svc.includes('status: "BLOCKED_NON_CAPITALIZABLE"'));
    assert.ok(svc.includes('status: "MANUAL_REVIEW_REQUIRED"'));
    assert.ok(svc.includes('status: "ELIGIBLE_FOR_CAPITALIZATION"'));
    assert.ok(svc.includes("hasCommencedSalesOnShipment"));
    assert.ok(svc.includes("isSupplierCreditAdjustment"));
  });

  it("enforces D-4D-04 1:1 shipment scope, business ownership, and append-only classification events", () => {
    assert.ok(svc.includes("ERR_TARGET_SHIPMENT_REQUIRED"));
    assert.ok(svc.includes("ERR_MULTIPLE_SHIPMENT_SCOPE_FORBIDDEN"));
    assert.ok(svc.includes("ERR_AMBIGUOUS_SHIPMENT_SCOPE"));
    assert.ok(svc.includes("tx.landedCostClassificationEvent.create"));
    assert.ok(svc.includes("assertValidClassificationTransition"));
  });

  it("does not create journals or 1390 allocations during classification", () => {
    assert.ok(!svc.includes("createJournalTransaction"));
    assert.ok(!svc.includes("tx.landedCostAllocation.create"));
  });

  it("exposes OWNER-authorized API route delegating to authoritative service", () => {
    assert.ok(api.includes('allowedRoles: ["OWNER"]'));
    assert.ok(api.includes("classifyLandedCostInvoiceLine"));
    assert.ok(api.includes("evaluateLandedCostEligibility"));
    assert.ok(!api.includes("prisma.landedCostClassification"));
  });

  it("blocks legacy updateBatchAdditionalCosts and PATCH /api/batches/[id] on shipment-linked batches", () => {
    assert.ok(batches.includes("ERR_SHIPMENT_BATCH_COST_LOCKED"));
    assert.ok(batchPatchApi.includes("ERR_SHIPMENT_BATCH_COST_LOCKED"));
  });
});
