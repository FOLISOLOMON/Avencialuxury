import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  parseDecimalToPesewasStrict,
  formatPesewasToDecimalString,
  DEFAULT_MAX_MAGNITUDE_PESEWAS,
} from "../src/lib/financial/pesewa.ts";
import { allocateHareNiemeyerPesewas } from "../src/lib/financial/hare-niemeyer.ts";
import {
  acquireInventoryLocks,
  acquireSupplierInvoiceLocks,
  acquireSupplierPaymentLocks,
} from "../src/lib/inventory/locking.ts";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, "..");

function readRepoFile(relPath) {
  return fs.readFileSync(path.join(REPO_ROOT, relPath), "utf8");
}

describe("Phase 2B.4 Stage 4A — Foundation, BigInt Math, COA & Lock Hardening", () => {
  describe("A. Strict Decimal-to-Pesewa Parser (parseDecimalToPesewasStrict)", () => {
    it("parses valid positive decimal strings and Decimal-like objects to BigInt pesewas", () => {
      assert.equal(parseDecimalToPesewasStrict("123.45"), 12345n);
      assert.equal(parseDecimalToPesewasStrict("123"), 12300n);
      assert.equal(parseDecimalToPesewasStrict("123.4"), 12340n);
      assert.equal(parseDecimalToPesewasStrict("0.05"), 5n);
      assert.equal(parseDecimalToPesewasStrict("0.00"), 0n);
      assert.equal(parseDecimalToPesewasStrict("  +99.90  "), 9990n);
      assert.equal(parseDecimalToPesewasStrict({ toString: () => "99.99" }), 9999n);
      assert.equal(formatPesewasToDecimalString(12345n), "123.45");
      assert.equal(formatPesewasToDecimalString(-505n), "-5.05");
    });

    it("rejects JavaScript Number primitives", () => {
      assert.throws(() => parseDecimalToPesewasStrict(123.45), /UNSAFE_FLOAT_INPUT/);
      assert.throws(() => parseDecimalToPesewasStrict(0), /UNSAFE_FLOAT_INPUT/);
    });

    it("rejects scientific notation, >2 decimals, malformed strings, and null/undefined", () => {
      assert.throws(() => parseDecimalToPesewasStrict("1e5"), /SCIENTIFIC_NOTATION_FORBIDDEN/);
      assert.throws(() => parseDecimalToPesewasStrict("1.2E-2"), /SCIENTIFIC_NOTATION_FORBIDDEN/);
      assert.throws(() => parseDecimalToPesewasStrict("123.456"), /UNSUPPORTED_PRECISION/);
      assert.throws(() => parseDecimalToPesewasStrict(""), /EMPTY_STRING_INPUT/);
      assert.throws(() => parseDecimalToPesewasStrict("   "), /EMPTY_STRING_INPUT/);
      assert.throws(() => parseDecimalToPesewasStrict("NaN"), /INVALID_DECIMAL_FORMAT/);
      assert.throws(() => parseDecimalToPesewasStrict("Infinity"), /INVALID_DECIMAL_FORMAT/);
      assert.throws(() => parseDecimalToPesewasStrict("1,200.00"), /INVALID_DECIMAL_FORMAT/);
      assert.throws(() => parseDecimalToPesewasStrict(".50"), /INVALID_DECIMAL_FORMAT/);
      assert.throws(() => parseDecimalToPesewasStrict(null), /NULL_OR_UNDEFINED_INPUT/);
      assert.throws(() => parseDecimalToPesewasStrict(undefined), /NULL_OR_UNDEFINED_INPUT/);
    });

    it("enforces negative-value and magnitude limits", () => {
      assert.throws(() => parseDecimalToPesewasStrict("-50.00"), /NEGATIVE_VALUE_FORBIDDEN/);
      assert.equal(parseDecimalToPesewasStrict("-50.00", { allowNegative: true }), -5000n);
      assert.equal(parseDecimalToPesewasStrict("-0.00"), 0n);
      assert.equal(
        parseDecimalToPesewasStrict("1000000000000.00"),
        DEFAULT_MAX_MAGNITUDE_PESEWAS
      );
      assert.throws(
        () => parseDecimalToPesewasStrict("1000000000000.01"),
        /MAGNITUDE_EXCEEDED/
      );
    });
  });

  describe("B. Pure-BigInt Hare-Niemeyer Allocation (allocateHareNiemeyerPesewas)", () => {
    it("distributes equal remainders deterministically by ascending target id", () => {
      const res = allocateHareNiemeyerPesewas(100n, [
        { id: "bi_c", weight: 1n },
        { id: "bi_a", weight: 1n },
        { id: "bi_b", weight: 1n },
      ]);
      assert.equal(res.residualPesewas, 1n);
      const byId = Object.fromEntries(res.items.map((i) => [i.id, i]));
      assert.equal(byId.bi_a.allocatedPesewas, 34n);
      assert.equal(byId.bi_a.receivedResidual, true);
      assert.equal(byId.bi_b.allocatedPesewas, 33n);
      assert.equal(byId.bi_c.allocatedPesewas, 33n);
      const sum = res.items.reduce((acc, i) => acc + i.allocatedPesewas, 0n);
      assert.equal(sum, 100n);
    });

    it("handles uneven weights, zero weights, and large BigInt values (> MAX_SAFE_INTEGER)", () => {
      const largeTotal = 9_007_199_254_740_993n; // > Number.MAX_SAFE_INTEGER
      const res = allocateHareNiemeyerPesewas(largeTotal, [
        { id: "lot_1", weight: 3n },
        { id: "lot_2", weight: 0n },
        { id: "lot_3", weight: 7n },
      ]);
      const sum = res.items.reduce((acc, i) => acc + i.allocatedPesewas, 0n);
      assert.equal(sum, largeTotal);
      assert.equal(res.items[1].allocatedPesewas, 0n);
    });

    it("rejects duplicate IDs, invalid weights/totals, and commenced batches", () => {
      assert.throws(
        () => allocateHareNiemeyerPesewas(-1n, [{ id: "a", weight: 1n }]),
        /INVALID_TOTAL_AMOUNT/
      );
      assert.throws(() => allocateHareNiemeyerPesewas(10n, []), /TARGETS_EMPTY/);
      assert.throws(
        () =>
          allocateHareNiemeyerPesewas(10n, [
            { id: "a", weight: 1n },
            { id: "a", weight: 2n },
          ]),
        /DUPLICATE_TARGET_ID/
      );
      assert.throws(
        () => allocateHareNiemeyerPesewas(10n, [{ id: "a", weight: -1n }]),
        /INVALID_WEIGHT/
      );
      assert.throws(
        () => allocateHareNiemeyerPesewas(10n, [{ id: "a", weight: 0n }]),
        /ZERO_TOTAL_WEIGHT/
      );
      assert.throws(
        () =>
          allocateHareNiemeyerPesewas(10n, [
            { id: "a", weight: 5n, hasCommencedSales: true },
          ]),
        /COMMENCED_BATCH_ALLOCATION_FORBIDDEN/
      );
    });
  });

  describe("C. Chart of Accounts (1390 & 2120 only)", () => {
    it("adds 1390 and 2120 to STANDARD_CHART_OF_ACCOUNTS without unapproved accounts", () => {
      const fcSource = readRepoFile("src/lib/services/financial-core.ts");
      assert.ok(
        fcSource.includes('{ code: "1390", name: "Asset: Landed Cost Clearing", category: "ASSET", normalBalance: "DEBIT" }'),
        "1390 Landed Cost Clearing must exist in STANDARD_CHART_OF_ACCOUNTS"
      );
      assert.ok(
        fcSource.includes('{ code: "2120", name: "Liability: Goods Received Not Invoiced (GRNI)", category: "LIABILITY", normalBalance: "CREDIT" }'),
        "2120 GRNI must exist in STANDARD_CHART_OF_ACCOUNTS"
      );
      assert.ok(!fcSource.includes('code: "1410"'), "1410 Import VAT must NOT be added");
    });
  });

  describe("D. Concurrency & Lock Hardening Verification across all 12 Workflows", () => {
    it("acquireSupplierInvoiceLocks locks deterministically ascending and fails closed", async () => {
      const calls = [];
      const mockTx = {
        $queryRaw: async (strings, ...values) => {
          calls.push({ sql: strings.join("?"), values });
          return [];
        },
      };
      const locked = await acquireSupplierInvoiceLocks(mockTx, ["inv_b", "inv_a", "inv_b"]);
      assert.deepEqual(locked, ["inv_a", "inv_b"]);
      assert.equal(calls.length, 1);

      await assert.rejects(() => acquireSupplierInvoiceLocks({}, ["inv_a"]), /ERR_LOCK_CLIENT_UNSUPPORTED/);
      await assert.rejects(
        () =>
          acquireSupplierInvoiceLocks(
            { $queryRaw: async () => { throw new Error("db error"); } },
            ["inv_a"]
          ),
        /ERR_SUPPLIER_INVOICE_LOCK_FAILED/
      );
    });

    it("verifies voidSale, reviewSaleCancellation, and adjustStock acquire Product ASC -> Batch ASC locks", () => {
      const salesSrc = readRepoFile("src/lib/services/sales.ts");
      const invSrc = readRepoFile("src/lib/services/inventory.ts");

      const voidStart = salesSrc.indexOf("export async function voidSale");
      const voidEnd = salesSrc.indexOf("export async function getSales");
      const voidBody = salesSrc.slice(voidStart, voidEnd);
      assert.ok(voidBody.includes("acquireInventoryLocks(tx,"), "voidSale must acquire inventory locks");

      const reviewStart = salesSrc.indexOf("export async function reviewSaleCancellation");
      const reviewBody = salesSrc.slice(reviewStart);
      assert.ok(
        reviewBody.includes("acquireInventoryLocks(tx,"),
        "reviewSaleCancellation must acquire inventory locks"
      );

      assert.ok(invSrc.includes("acquireInventoryLocks(tx, { productIds: [productId] })"));
      assert.ok(invSrc.includes("acquireInventoryLocks(tx, { batchIds:"));
    });

    it("verifies financial-core.ts and payment-ledger-integration.ts use fail-closed advisory locks without $executeRaw swallow", () => {
      const fcSrc = readRepoFile("src/lib/services/financial-core.ts");
      const paySrc = readRepoFile("src/lib/services/payment-ledger-integration.ts");

      assert.ok(fcSrc.includes("await acquireFailClosedAdvisoryLock(db, lockKey)"));
      assert.ok(!fcSrc.includes("$executeRaw"), "financial-core.ts must not use $executeRaw for locks");

      assert.ok(paySrc.includes("await acquireFailClosedAdvisoryLock(tx, lockKey)"));
      assert.ok(paySrc.includes("await acquireFailClosedAdvisoryLock(tx, saleLockKey)"));
      assert.ok(paySrc.includes("await acquireFailClosedAdvisoryLock(tx, custLockKey)"));
      assert.ok(!paySrc.includes("$executeRaw"), "payment-ledger-integration.ts must not use $executeRaw for locks");
    });

    it("verifies supplier-finance.ts uses unified sup_inv, SupplierInvoice FOR UPDATE, and lock-before-read", () => {
      const sfSrc = readRepoFile("src/lib/services/supplier-finance.ts");
      assert.ok(!sfSrc.includes("sup_inv_post:"), "sup_inv_post must be replaced with unified sup_inv");
      assert.ok(!sfSrc.includes("sup_inv_rev:"), "sup_inv_rev must be replaced with unified sup_inv");
      assert.ok(sfSrc.includes("acquireSupplierInvoiceLocks(tx,"));
      assert.ok(sfSrc.includes("select: { id: true, creditId: true, invoiceId: true }"));
    });

    it("Correction A: acquireInventoryLocks locks Product ASC -> Batch ASC -> BatchItem ASC and fails closed", async () => {
      const queries = [];
      const mockTx = {
        $queryRaw: async (strings) => {
          queries.push(strings.join("?"));
          return [];
        },
      };
      const res = await acquireInventoryLocks(mockTx, {
        productIds: ["prod_2", "prod_1"],
        batchIds: ["batch_b", "batch_a"],
        batchItemIds: ["bi_z", "bi_a", "bi_z"],
      });
      assert.deepEqual(res.lockedProductIds, ["prod_1", "prod_2"]);
      assert.deepEqual(res.lockedBatchIds, ["batch_a", "batch_b"]);
      assert.deepEqual(res.lockedBatchItemIds, ["bi_a", "bi_z"]);
      assert.equal(queries.length, 3);
      assert.ok(queries[0].includes('FROM "Product"'));
      assert.ok(queries[1].includes('FROM "Batch"'));
      assert.ok(queries[2].includes('FROM "BatchItem"'));

      await assert.rejects(
        () =>
          acquireInventoryLocks(
            {
              $queryRaw: async (strings) => {
                if (strings.join("").includes('"BatchItem"')) {
                  throw new Error("lock error");
                }
                return [];
              },
            },
            { batchItemIds: ["bi_1"] }
          ),
        /ERR_BATCH_ITEM_LOCK_FAILED/
      );
    });

    it("Correction A: all inventory BatchItem-mutating workflows lock BatchItem and voidSale avoids Promise.all", () => {
      const salesSrc = readRepoFile("src/lib/services/sales.ts");
      const invSrc = readRepoFile("src/lib/services/inventory.ts");
      const prodSrc = readRepoFile("src/lib/services/products.ts");
      const routeSrc = readRepoFile("src/app/api/batches/[id]/items/route.ts");

      const voidStart = salesSrc.indexOf("export async function voidSale");
      const voidEnd = salesSrc.indexOf("export async function getSales");
      const voidBody = salesSrc.slice(voidStart, voidEnd);
      assert.ok(voidBody.includes("batchItemIds:"), "voidSale must lock BatchItem IDs");
      assert.ok(
        !voidBody.includes("sale.saleItems.map(async"),
        "voidSale must not run concurrent unordered Promise.all over saleItems"
      );

      const reviewStart = salesSrc.indexOf("export async function reviewSaleCancellation");
      const reviewBody = salesSrc.slice(reviewStart);
      assert.ok(reviewBody.includes("batchItemIds:"), "reviewSaleCancellation must lock BatchItem IDs");

      assert.ok(invSrc.includes("batchItemIds:"), "adjustStock must lock BatchItem IDs");
      assert.ok(prodSrc.includes("batchItemIds:"), "createProduct must lock BatchItem IDs");
      assert.ok(routeSrc.includes("batchItemIds:"), "batch items route must lock BatchItem IDs");
    });

    it("createBatch acquires deterministic Product ASC locks on tx before creating Batch/BatchItems", () => {
      const batchesSrc = readRepoFile("src/lib/services/batches.ts");
      const createStart = batchesSrc.indexOf("export async function createBatch");
      const createEnd = batchesSrc.indexOf("export async function getActiveBatches");
      const createBody = batchesSrc.slice(createStart, createEnd);

      const sortIdx = createBody.indexOf("sortDeterministicIds(processedItems.map((i) => i.productId))");
      const lockIdx = createBody.indexOf("await acquireInventoryLocks(tx, { productIds: lockProductIds })");
      const createIdx = createBody.indexOf("await tx.batch.create(");

      assert.ok(sortIdx !== -1, "createBatch sorts productIds deterministically");
      assert.ok(lockIdx !== -1, "createBatch calls acquireInventoryLocks(tx, { productIds: lockProductIds })");
      assert.ok(createIdx !== -1, "createBatch creates batch inside tx");
      assert.ok(sortIdx < lockIdx && lockIdx < createIdx, "Product lock occurs on tx before tx.batch.create");
    });

    it("Correction B: acquireSupplierPaymentLocks fails closed and reverseSupplierPayment places txn_seq after invoice updates", async () => {
      const mockTx = { $queryRaw: async () => [] };
      const locked = await acquireSupplierPaymentLocks(mockTx, ["pay_2", "pay_1", "pay_2"]);
      assert.deepEqual(locked, ["pay_1", "pay_2"]);
      await assert.rejects(() => acquireSupplierPaymentLocks({}, ["pay_1"]), /ERR_LOCK_CLIENT_UNSUPPORTED/);

      const sfSrc = readRepoFile("src/lib/services/supplier-finance-core.ts");
      const revStart = sfSrc.indexOf("export async function reverseSupplierPaymentCore");
      const revBody = sfSrc.slice(revStart);

      const payLockIdx = revBody.indexOf("acquireSupplierPaymentLocks(tx, [paymentId])");
      const supPayIdx = revBody.indexOf("`sup_pay:${input.businessId}:${originalPayment.supplierId}`");
      const invLockIdx = revBody.indexOf("acquireSupplierInvoiceLocks(tx, sortedInvoiceIds)");
      const invUpdateIdx = revBody.indexOf("await tx.supplierInvoice.update(");
      const journalRevIdx = revBody.indexOf("reverseJournalTransaction(");

      assert.ok(payLockIdx !== -1 && supPayIdx !== -1 && invLockIdx !== -1 && invUpdateIdx !== -1 && journalRevIdx !== -1);
      assert.ok(payLockIdx < supPayIdx, "SupplierPayment FOR UPDATE precedes sup_pay");
      assert.ok(supPayIdx < invLockIdx, "sup_pay precedes SupplierInvoice FOR UPDATE");
      assert.ok(invLockIdx < invUpdateIdx, "SupplierInvoice FOR UPDATE precedes invoice updates");
      assert.ok(invUpdateIdx < journalRevIdx, "SupplierInvoice updates precede reverseJournalTransaction (txn_seq leaf)");
    });
  });
});
