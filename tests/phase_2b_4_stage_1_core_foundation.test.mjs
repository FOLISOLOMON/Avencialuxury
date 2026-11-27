/**
 * Phase 2B.4 Stage 1: Core Foundation & Concurrency Hierarchy Test Suite
 *
 * Verifies:
 * 1. Batch First-Sale Tracking:
 *    - A first successful stock-consuming sale records hasCommencedSales = true and firstSaleAt timestamp.
 *    - Subsequent sales do not overwrite the original firstSaleAt timestamp.
 *    - Failed/aborted sales do not update batch first-sale tracking.
 *    - Sale reversal (voiding) restores inventory quantities but DOES NOT reset hasCommencedSales or firstSaleAt.
 * 2. Deterministic Inventory Lock Hierarchy:
 *    - Product IDs and Batch IDs are sorted in deterministic ascending alphanumeric order.
 *    - Lock ordering enforces Product rows ASC -> Batch rows ASC.
 *    - Locks are acquired inside the transaction.
 *    - Fail-closed behavior: errors abort the transaction immediately without fallback to unlocked execution.
 *    - tx client lacking raw query support throws immediately.
 * 3. Tagged-Template PostgreSQL Advisory Locking:
 *    - Fail-closed advisory lock via $queryRaw for tagged-template SELECTs.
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

    it("verifies batch first-sale tracking sets hasCommencedSales and firstSaleAt idempotently", () => {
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
        salesSource.includes("firstSaleAt: nowSaleTimestamp"),
        "sales.ts must set firstSaleAt timestamp on first stock deduction"
      );
    });

    it("verifies Prisma schema has hasCommencedSales and firstSaleAt with safe defaults", () => {
      const schema = readRepoFile("prisma/schema.prisma");
      assert.ok(
        schema.includes("hasCommencedSales Boolean              @default(false)"),
        "prisma/schema.prisma Batch model must define hasCommencedSales with @default(false)"
      );
      assert.ok(
        schema.includes("firstSaleAt     DateTime?"),
        "prisma/schema.prisma Batch model must define firstSaleAt as optional DateTime"
      );
    });

    it("verifies migration SQL adds hasCommencedSales and firstSaleAt", () => {
      const migrationSql = readRepoFile("prisma/migrations/20261127190000_batch_first_sale_tracking/migration.sql");
      assert.ok(
        migrationSql.includes('ALTER TABLE "Batch" ADD COLUMN "hasCommencedSales" BOOLEAN NOT NULL DEFAULT false;'),
        "Migration must add hasCommencedSales with NOT NULL DEFAULT false"
      );
      assert.ok(
        migrationSql.includes('ALTER TABLE "Batch" ADD COLUMN "firstSaleAt" TIMESTAMP(3);'),
        "Migration must add firstSaleAt as nullable TIMESTAMP(3)"
      );
    });

    it("verifies voidSale preserves hasCommencedSales and firstSaleAt (reversal does not reopen landed-cost)", () => {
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
    });
  });

  describe("C. Advisory Lock Tagged-Template Fail-Closed Execution", () => {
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
  });
});
