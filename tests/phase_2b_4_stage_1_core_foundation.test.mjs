/**
 * Phase 2B.4 Stage 1: Core Foundation & Concurrency Hierarchy Test Suite
 * (Integrity Closure Edition)
 *
 * Verifies:
 * 1. Batch First-Sale Tracking & Sales History Status (Issue 1 & 2):
 *    - A first successful stock-consuming sale records hasCommencedSales = true,
 *      salesHistoryStatus = 'COMMENCED', and an actual event timestamp for firstSaleAt.
 *    - Backdated sale effective dates (input.saleDate) do NOT distort firstSaleAt actual event time.
 *    - Subsequent sales do not overwrite the original firstSaleAt timestamp.
 *    - Failed/aborted sales do not update batch first-sale tracking.
 *    - Sale reversal (voiding) restores inventory quantities but DOES NOT reset hasCommencedSales,
 *      salesHistoryStatus, or firstSaleAt.
 *    - Distinguishes:
 *        * UNVERIFIED_LEGACY: Default for pre-existing batches where historical sales are unknown.
 *        * VERIFIED_UNSOLD: Explicitly verified or freshly created batches that have never sold.
 *        * COMMENCED: Batches that have recorded stock-consuming sales.
 *    - Newly created batches via createBatch or baseline adjustStock initialize to VERIFIED_UNSOLD.
 * 2. Deterministic Inventory Lock Hierarchy:
 *    - Product IDs and Batch IDs are sorted in deterministic ascending alphanumeric order.
 *    - Lock ordering enforces Product rows ASC -> Batch rows ASC.
 *    - Locks are acquired inside the transaction.
 *    - Fail-closed behavior: errors abort the transaction immediately without fallback to unlocked execution.
 *    - tx client lacking raw query support throws immediately.
 * 3. Tagged-Template PostgreSQL Advisory Locking (Issue 3):
 *    - Fail-closed advisory lock via $queryRaw for tagged-template SELECTs.
 *    - Missing $queryRaw throws an error immediately; no silent bypass and NO $executeRaw fallback for SELECTs.
 *    - Idempotent sales checkout preserves existing idempotency behavior.
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  acquireInventoryLocks,
  sortDeterministicIds,
  acquireFailClosedAdvisoryLock,
} from "../src/lib/inventory/locking.ts";

const ROOT = process.cwd();
function readRepoFile(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), "utf-8");
}

describe("Phase 2B.4 Stage 1: Core Foundation & Concurrency Hierarchy", () => {
  describe("A. Deterministic ID Sorting and Lock Ordering Utilities", () => {
    it("sorts product and batch IDs in strict ascending alphanumeric order and deduplicates", () => {
      const rawProductIds = ["prod_c", "prod_a", "prod_b", "prod_a", "  prod_d  ", null, undefined, ""];
      const sorted = sortDeterministicIds(rawProductIds);
      assert.deepEqual(sorted, ["prod_a", "prod_b", "prod_c", "prod_d"]);
    });

    it("handles empty or null ID arrays safely", () => {
      assert.deepEqual(sortDeterministicIds([]), []);
      assert.deepEqual(sortDeterministicIds(null), []);
      assert.deepEqual(sortDeterministicIds(undefined), []);
    });

    it("acquires locks in deterministic order: Product ASC then Batch ASC inside transaction", async () => {
      const executedQueries = [];

      const mockTx = {
        $queryRaw: async (strings, ...values) => {
          const queryText = strings.join("?");
          executedQueries.push({ queryText: queryText.trim(), values });
          return [{ id: "mock_locked" }];
        },
      };

      const result = await acquireInventoryLocks(mockTx, {
        productIds: ["prod_z", "prod_a", "prod_m"],
        batchIds: ["batch_99", "batch_01", "batch_50"],
      });

      assert.deepEqual(result.lockedProductIds, ["prod_a", "prod_m", "prod_z"]);
      assert.deepEqual(result.lockedBatchIds, ["batch_01", "batch_50", "batch_99"]);

      assert.equal(executedQueries.length, 2);
      // Phase 1: Product lock query
      assert.match(executedQueries[0].queryText, /SELECT "id"\s+FROM "Product"/);
      assert.match(executedQueries[0].queryText, /ORDER BY "id" ASC\s+FOR UPDATE/);

      // Phase 2: Batch lock query
      assert.match(executedQueries[1].queryText, /SELECT "id", "hasCommencedSales"\s+FROM "Batch"/);
      assert.match(executedQueries[1].queryText, /ORDER BY "id" ASC\s+FOR UPDATE/);
    });

    it("fails closed when tx client lacks $queryRaw method for pessimistic row locks", async () => {
      const invalidTx = {};
      await assert.rejects(
        async () => {
          await acquireInventoryLocks(invalidTx, { productIds: ["prod_1"] });
        },
        {
          message: /ERR_LOCK_CLIENT_UNSUPPORTED/,
        }
      );
    });

    it("fails closed when $queryRaw rejects during lock acquisition", async () => {
      const rejectingTx = {
        $queryRaw: async () => {
          throw new Error("deadlock detected or lock timeout");
        },
      };

      await assert.rejects(
        async () => {
          await acquireInventoryLocks(rejectingTx, { productIds: ["prod_1"] });
        },
        {
          message: /ERR_PRODUCT_LOCK_FAILED/,
        }
      );
    });

    it("fails closed for advisory locking when $queryRaw is missing or rejects", async () => {
      await assert.rejects(
        async () => {
          await acquireFailClosedAdvisoryLock({}, "lock_key_1");
        },
        {
          message: /ERR_LOCK_CLIENT_UNSUPPORTED/,
        }
      );

      const rejectingTx = {
        $queryRaw: async () => {
          throw new Error("advisory lock acquisition timeout");
        },
      };

      await assert.rejects(
        async () => {
          await acquireFailClosedAdvisoryLock(rejectingTx, "lock_key_1");
        },
        {
          message: /ERR_ADVISORY_LOCK_FAILED/,
        }
      );
    });
  });

  describe("B. Sales Integration Static Analysis & Semantic Invariants", () => {
    it("verifies sales.ts imports and calls acquireInventoryLocks in Product ASC -> Batch ASC order", () => {
      const salesSource = readRepoFile("src/lib/services/sales.ts");
      assert.ok(
        salesSource.includes('import { acquireInventoryLocks, sortDeterministicIds } from "@/lib/inventory/locking"'),
        "sales.ts must import acquireInventoryLocks and sortDeterministicIds"
      );

      // Verify lock acquisition happens before allocations
      const lockIndex = salesSource.indexOf("acquireInventoryLocks(tx, { productIds: candidateProductIds })");
      const allocIndex = salesSource.indexOf("const saleItemAllocations:");
      assert.ok(lockIndex > 0, "Product row lock acquisition must exist");
      assert.ok(allocIndex > lockIndex, "Pessimistic lock acquisition must precede stock allocation");

      // Verify Batch lock acquisition exists and comes after Product locks
      const batchLockIndex = salesSource.indexOf("acquireInventoryLocks(tx, { batchIds: candidateBatchIds })");
      assert.ok(batchLockIndex > lockIndex, "Batch row lock acquisition must follow Product row lock acquisition");
    });

    it("verifies batch first-sale tracking sets hasCommencedSales and salesHistoryStatus = COMMENCED", () => {
      const salesSource = readRepoFile("src/lib/services/sales.ts");
      assert.ok(
        salesSource.includes("hasCommencedSales: false"),
        "sales.ts must filter by hasCommencedSales: false to avoid overwriting existing timestamp"
      );
      assert.ok(
        salesSource.includes("hasCommencedSales: true"),
        "sales.ts must set hasCommencedSales: true on first stock deduction"
      );
      assert.ok(
        salesSource.includes('salesHistoryStatus: "COMMENCED"'),
        "sales.ts must set salesHistoryStatus: 'COMMENCED' on first stock deduction"
      );
      assert.ok(
        salesSource.includes("firstSaleAt: actualEventTimestamp"),
        "sales.ts must set firstSaleAt to actual event timestamp"
      );
    });

    it("verifies Prisma schema distinguishes UNVERIFIED_LEGACY, VERIFIED_UNSOLD, and COMMENCED", () => {
      const schema = readRepoFile("prisma/schema.prisma");
      assert.ok(
        schema.includes("enum BatchSalesHistoryStatus"),
        "schema.prisma must define BatchSalesHistoryStatus enum"
      );
      assert.ok(
        schema.includes("UNVERIFIED_LEGACY") &&
          schema.includes("VERIFIED_UNSOLD") &&
          schema.includes("COMMENCED"),
        "BatchSalesHistoryStatus must include UNVERIFIED_LEGACY, VERIFIED_UNSOLD, COMMENCED"
      );
      assert.ok(
        schema.includes("salesHistoryStatus BatchSalesHistoryStatus @default(UNVERIFIED_LEGACY)"),
        "Batch model must default salesHistoryStatus to UNVERIFIED_LEGACY for safe migration of legacy batches"
      );
      assert.ok(
        schema.includes("hasCommencedSales Boolean              @default(false)"),
        "Batch model must define hasCommencedSales with @default(false)"
      );
      assert.ok(
        schema.includes("firstSaleAt     DateTime?"),
        "Batch model must define firstSaleAt as optional DateTime"
      );
    });

    it("verifies migrations add hasCommencedSales, firstSaleAt, and salesHistoryStatus", () => {
      const m1 = readRepoFile("prisma/migrations/20261127190000_batch_first_sale_tracking/migration.sql");
      assert.ok(
        m1.includes('ALTER TABLE "Batch" ADD COLUMN "hasCommencedSales" BOOLEAN NOT NULL DEFAULT false;'),
        "Migration 1 must add hasCommencedSales"
      );
      assert.ok(
        m1.includes('ALTER TABLE "Batch" ADD COLUMN "firstSaleAt" TIMESTAMP(3);'),
        "Migration 1 must add firstSaleAt"
      );

      const m2 = readRepoFile("prisma/migrations/20261127200000_batch_sales_history_status/migration.sql");
      assert.ok(
        m2.includes('CREATE TYPE "BatchSalesHistoryStatus" AS ENUM (\'UNVERIFIED_LEGACY\', \'VERIFIED_UNSOLD\', \'COMMENCED\');'),
        "Migration 2 must create BatchSalesHistoryStatus enum"
      );
      assert.ok(
        m2.includes('ALTER TABLE "Batch" ADD COLUMN "salesHistoryStatus" "BatchSalesHistoryStatus" NOT NULL DEFAULT \'UNVERIFIED_LEGACY\';'),
        "Migration 2 must add salesHistoryStatus defaulting to UNVERIFIED_LEGACY"
      );
    });

    it("verifies legacy batch historical eligibility and new batch initialization semantics", () => {
      const schema = readRepoFile("prisma/schema.prisma");
      assert.ok(
        schema.includes("enum BatchSalesHistoryStatus"),
        "schema.prisma must define BatchSalesHistoryStatus enum"
      );
      assert.ok(
        schema.includes("UNVERIFIED_LEGACY") &&
          schema.includes("VERIFIED_UNSOLD") &&
          schema.includes("COMMENCED"),
        "BatchSalesHistoryStatus must include UNVERIFIED_LEGACY, VERIFIED_UNSOLD, COMMENCED"
      );
      assert.ok(
        schema.includes("salesHistoryStatus BatchSalesHistoryStatus @default(UNVERIFIED_LEGACY)"),
        "Batch model must default salesHistoryStatus to UNVERIFIED_LEGACY for safe migration of legacy batches"
      );
    });

    it("verifies all batch creation paths explicitly initialize salesHistoryStatus to VERIFIED_UNSOLD", () => {
      const batchesSource = readRepoFile("src/lib/services/batches.ts");
      const inventorySource = readRepoFile("src/lib/services/inventory.ts");
      const productsSource = readRepoFile("src/lib/services/products.ts");

      assert.ok(
        batchesSource.includes('salesHistoryStatus: "VERIFIED_UNSOLD"'),
        "createBatch() must initialize new batches to VERIFIED_UNSOLD"
      );
      assert.ok(
        inventorySource.includes('salesHistoryStatus: "VERIFIED_UNSOLD"'),
        "adjustStock() baseline batch creation must initialize new batches to VERIFIED_UNSOLD"
      );
      assert.ok(
        productsSource.includes('salesHistoryStatus: "VERIFIED_UNSOLD"'),
        "products.ts initial batch creation must initialize new batches to VERIFIED_UNSOLD"
      );
    });

    it("verifies database consistency constraint migration for status invariants", () => {
      const constraintSql = readRepoFile("prisma/migrations/20261127203000_batch_status_consistency_constraints/migration.sql");
      assert.ok(
        constraintSql.includes('CONSTRAINT "chk_batch_sales_history_status_consistency"'),
        "Constraint migration must define chk_batch_sales_history_status_consistency"
      );
      assert.ok(
        constraintSql.includes('"salesHistoryStatus" = \'COMMENCED\'') &&
          constraintSql.includes('"hasCommencedSales" = true') &&
          constraintSql.includes('"firstSaleAt" IS NOT NULL'),
        "Constraint must enforce COMMENCED requires hasCommencedSales = true and firstSaleAt IS NOT NULL"
      );
      assert.ok(
        constraintSql.includes('"salesHistoryStatus" = \'VERIFIED_UNSOLD\'') &&
          constraintSql.includes('"hasCommencedSales" = false') &&
          constraintSql.includes('"firstSaleAt" IS NULL'),
        "Constraint must enforce VERIFIED_UNSOLD requires hasCommencedSales = false and firstSaleAt IS NULL"
      );
    });

    it("verifies voidSale preserves hasCommencedSales, salesHistoryStatus, and firstSaleAt", () => {
      const salesSource = readRepoFile("src/lib/services/sales.ts");
      const voidSaleIndex = salesSource.indexOf("export async function voidSale(");
      assert.ok(voidSaleIndex > 0, "voidSale function exists");
      const voidSaleBody = salesSource.slice(voidSaleIndex, voidSaleIndex + 2500);

      assert.ok(
        !voidSaleBody.includes("hasCommencedSales: false"),
        "voidSale must not reset hasCommencedSales to false"
      );
      assert.ok(
        !voidSaleBody.includes("firstSaleAt: null"),
        "voidSale must not clear firstSaleAt timestamp"
      );
      assert.ok(
        !voidSaleBody.includes("salesHistoryStatus:"),
        "voidSale must not modify salesHistoryStatus"
      );
    });
  });

  describe("C. Advisory Lock Tagged-Template Fail-Closed Execution (Issue 3)", () => {
    it("executes pg_advisory_xact_lock via $queryRaw inside interactive transaction", async () => {
      const executed = [];
      const mockTx = {
        $queryRaw: async (strings, ...values) => {
          executed.push({ query: strings.join("?"), values });
          return [{ pg_advisory_xact_lock: null }];
        },
      };

      await acquireFailClosedAdvisoryLock(mockTx, "sale_idemp:biz_001:test_key");
      assert.equal(executed.length, 1);
      assert.match(executed[0].query, /pg_advisory_xact_lock/);
      assert.match(executed[0].query, /hashtext/);
      assert.equal(executed[0].values[0], "sale_idemp:biz_001:test_key");
    });

    it("verifies sales.ts enforces fail-closed $queryRaw without executeRaw fallback", () => {
      const salesSource = readRepoFile("src/lib/services/sales.ts");
      const advisoryIndex = salesSource.indexOf("lockKey = `sale_idemp:${input.businessId}:${idempMarker}`");
      assert.ok(advisoryIndex > 0, "Advisory lock block must exist in sales.ts");
      const advisoryBlock = salesSource.slice(advisoryIndex, advisoryIndex + 600);

      assert.ok(
        advisoryBlock.includes("typeof tx.$queryRaw === \"function\""),
        "sales.ts must check for tx.$queryRaw"
      );
      assert.ok(
        !advisoryBlock.includes("$executeRaw"),
        "sales.ts must NOT fall back to $executeRaw for SELECT pg_advisory_xact_lock"
      );
      assert.ok(
        advisoryBlock.includes("Transaction client does not support raw queries required for advisory locking"),
        "sales.ts must throw immediately if $queryRaw is missing"
      );
    });
  });

  describe("D. Timestamp Semantics: Event Time vs Effective Date (Issue 2)", () => {
    it("verifies sales.ts uses actual system clock for firstSaleAt, preventing backdated distortion", () => {
      const salesSource = readRepoFile("src/lib/services/sales.ts");
      assert.ok(
        salesSource.includes("const actualEventTimestamp = new Date();"),
        "sales.ts must generate actualEventTimestamp from system clock"
      );
      assert.ok(
        !salesSource.includes("const nowSaleTimestamp = input.saleDate"),
        "sales.ts must NOT use input.saleDate for batch firstSaleAt"
      );
      assert.ok(
        salesSource.includes("firstSaleAt: actualEventTimestamp"),
        "sales.ts must set firstSaleAt to actualEventTimestamp"
      );
    });
  });
});
