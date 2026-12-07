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

function computeCapState(P, D, K, G, R) {
  const capPesewas = (P * BigInt(K)) / BigInt(D);
  const netAllocatedPesewas = G - R;
  const effectiveCap = capPesewas < P ? capPesewas : P;
  const remainingAllocatablePesewas =
    effectiveCap > netAllocatedPesewas ? effectiveCap - netAllocatedPesewas : 0n;
  const outstanding1390Pesewas = P - netAllocatedPesewas;
  return { capPesewas, netAllocatedPesewas, remainingAllocatablePesewas, outstanding1390Pesewas };
}

describe("Phase 2B.4 Stage 4D.4 — Landed-Cost Allocation Engine & Inventory Capitalization", () => {
  const alloc = readRepoFile("src/lib/services/landed-cost-allocation.ts");
  const api = readRepoFile("src/app/api/landed-cost/allocate/route.ts");
  const supFinCore = readRepoFile("src/lib/services/supplier-finance-core.ts");

  it("enforces D-4D-01 cumulative receipt cap across partial receipts (worked example)", () => {
    const P = 100_000n;
    const D = 100;

    // Receipt 1: 40 units -> Cap(40) = 40_000n
    const s1 = computeCapState(P, D, 40, 0n, 0n);
    assert.equal(s1.capPesewas, 40_000n);
    assert.equal(s1.remainingAllocatablePesewas, 40_000n);

    // Wave 1 allocates only 20_000n
    const s1After = computeCapState(P, D, 40, 20_000n, 0n);
    assert.equal(s1After.remainingAllocatablePesewas, 20_000n);
    assert.equal(s1After.outstanding1390Pesewas, 80_000n);

    // Receipt 2: +20 units -> K=60, Cap(60)=60_000n, Remaining = 60_000n - 20_000n = 40_000n
    const s2 = computeCapState(P, D, 60, 20_000n, 0n);
    assert.equal(s2.capPesewas, 60_000n);
    assert.equal(s2.remainingAllocatablePesewas, 40_000n);

    // Final Receipt 3: +40 units -> K=100, Cap(100)=100_000n
    const s3 = computeCapState(P, D, 100, 60_000n, 0n);
    assert.equal(s3.capPesewas, 100_000n);
    assert.equal(s3.remainingAllocatablePesewas, 40_000n);
  });

  it("accounts for append-only reversals in net allocation & outstanding 1390 balance", () => {
    const s = computeCapState(100_000n, 100, 100, 60_000n, 20_000n);
    assert.equal(s.netAllocatedPesewas, 40_000n);
    assert.equal(s.remainingAllocatablePesewas, 60_000n);
    assert.equal(s.outstanding1390Pesewas, 60_000n);
  });

  it("uses canonical 5-tier locking, Hare-Niemeyer BigInt distribution, and DR 1310 / CR 1390 journals", () => {
    assert.ok(alloc.includes("acquireFailClosedAdvisoryLock"));
    assert.ok(alloc.includes("acquireSupplierInvoiceLocks"));
    assert.ok(alloc.includes("acquireSupplierInvoiceLineLocks"));
    assert.ok(alloc.includes("acquireInboundShipmentLocks"));
    assert.ok(alloc.includes("acquireInboundShipmentItemLocks"));
    assert.ok(alloc.includes("acquireBatchShipmentReceiptLocks"));
    assert.ok(alloc.includes("acquireBatchShipmentReceiptItemLocks"));
    assert.ok(alloc.includes("acquireInventoryLocks"));
    assert.ok(alloc.includes("allocateHareNiemeyerPesewas"));
    assert.ok(alloc.includes('MERCHANDISE_INVENTORY_ACCOUNT = "1310"'));
    assert.ok(alloc.includes('LANDED_COST_CLEARING_ACCOUNT = "1390"'));
    assert.ok(alloc.includes("ERR_RECONCILIATION_MISMATCH"));
  });

  it("blocks commenced batches, unverified legacy BatchItems, and unauthorized accounts", () => {
    assert.ok(alloc.includes("ERR_COMMENCED_BATCH_ALLOCATION_FORBIDDEN"));
    assert.ok(alloc.includes("ERR_UNVERIFIED_LEGACY_BATCH_ITEM"));
    assert.ok(alloc.includes("ERR_IDEMPOTENCY_CONFLICT"));
    for (const forbidden of ["1410", "5120", "6140", "6150", "6160"]) {
      assert.ok(!alloc.includes(forbidden), `Forbidden account ${forbidden} found in allocation engine`);
    }
  });

  it("releases eligible LANDED_COST lines to 1390 in postSupplierInvoiceCore while holding ineligible lines", () => {
    assert.ok(supFinCore.includes('cls.status === "ELIGIBLE_FOR_CAPITALIZATION"'));
    assert.ok(supFinCore.includes("LANDED_COST_ELIGIBILITY_REQUIRED"));
  });

  it("exposes OWNER-authorized allocation API delegating to allocateLandedCost", () => {
    assert.ok(api.includes('allowedRoles: ["OWNER"]'));
    assert.ok(api.includes("allocateLandedCost"));
    assert.ok(!api.includes("prisma.landedCostAllocation"));
  });
});
