import { Prisma } from "@prisma/client";

/**
 * Phase 2B.4 Stage 1: Deterministic Inventory Concurrency Locking Hierarchy
 *
 * Implements strict two-phase deterministic lock acquisition:
 * Product rows ascending by ID -> Batch rows ascending by ID
 *
 * Requirements:
 * 1. Lock acquisition inside the relevant interactive transaction.
 * 2. Deterministic lock ordering (ascending alphanumeric ID sort).
 * 3. Fail-closed behavior: aborts immediately if locks cannot be established or tx client lacks required method.
 * 4. Tagged-template PostgreSQL queries using $queryRaw for SELECT operations.
 */

export interface InventoryLockInput {
  productIds?: string[] | null;
  batchIds?: string[] | null;
}

export interface LockedInventoryResources {
  lockedProductIds: string[];
  lockedBatchIds: string[];
}

/**
 * Normalizes, de-duplicates, and sorts an array of IDs in strict ascending alphanumeric order.
 */
export function sortDeterministicIds(ids?: (string | null | undefined)[] | null): string[] {
  if (!ids || ids.length === 0) return [];
  const validIds = ids
    .filter((id): id is string => typeof id === "string" && id.trim().length > 0)
    .map((id) => id.trim());
  return Array.from(new Set(validIds)).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

/**
 * Acquires row-level pessimistic locks (SELECT ... FOR UPDATE) on Products and Batches
 * in strict hierarchical and ascending order: Product ASC -> Batch ASC.
 *
 * Uses tx.$queryRaw with tagged template queries and fails closed if:
 * - The tx client lacks $queryRaw
 * - Any query rejects or fails
 *
 * @param tx - Interactive transaction client
 * @param input - Product and Batch IDs to lock
 */
export async function acquireInventoryLocks(
  tx: any,
  input: InventoryLockInput
): Promise<LockedInventoryResources> {
  if (!tx) {
    throw new Error("ERR_LOCK_CLIENT_MISSING: Transaction client is required for lock acquisition");
  }

  const sortedProductIds = sortDeterministicIds(input.productIds);
  const sortedBatchIds = sortDeterministicIds(input.batchIds);

  // If there are no resources to lock, return cleanly
  if (sortedProductIds.length === 0 && sortedBatchIds.length === 0) {
    return { lockedProductIds: [], lockedBatchIds: [] };
  }

  // Fail-closed enforcement: raw query capability is required for PostgreSQL row-level locks
  if (typeof tx.$queryRaw !== "function") {
    throw new Error(
      "ERR_LOCK_CLIENT_UNSUPPORTED: Transaction client does not support raw queries required for pessimistic row locks"
    );
  }

  // Phase 1: Lock Product rows ascending by ID
  if (sortedProductIds.length > 0) {
    try {
      await tx.$queryRaw`
        SELECT "id"
        FROM "Product"
        WHERE "id" IN (${Prisma.join(sortedProductIds)})
        ORDER BY "id" ASC
        FOR UPDATE
      `;
    } catch (err: any) {
      throw new Error(`ERR_PRODUCT_LOCK_FAILED: Failed to acquire pessimistic lock on products: ${err?.message || err}`);
    }
  }

  // Phase 2: Lock Batch rows ascending by ID
  if (sortedBatchIds.length > 0) {
    try {
      await tx.$queryRaw`
        SELECT "id", "hasCommencedSales"
        FROM "Batch"
        WHERE "id" IN (${Prisma.join(sortedBatchIds)})
        ORDER BY "id" ASC
        FOR UPDATE
      `;
    } catch (err: any) {
      throw new Error(`ERR_BATCH_LOCK_FAILED: Failed to acquire pessimistic lock on batches: ${err?.message || err}`);
    }
  }

  return {
    lockedProductIds: sortedProductIds,
    lockedBatchIds: sortedBatchIds,
  };
}

/**
 * Acquires a transaction-scoped PostgreSQL advisory lock using $queryRaw.
 * Strictly fail-closed: throws if tx.$queryRaw is missing or fails.
 */
export async function acquireFailClosedAdvisoryLock(
  tx: any,
  lockKey: string
): Promise<void> {
  if (!tx) {
    throw new Error("ERR_LOCK_CLIENT_MISSING: Transaction client is required for advisory lock");
  }
  if (!lockKey || !lockKey.trim()) {
    throw new Error("ERR_LOCK_KEY_MISSING: Advisory lock key is required");
  }

  if (typeof tx.$queryRaw !== "function") {
    throw new Error(
      "ERR_LOCK_CLIENT_UNSUPPORTED: Transaction client does not support raw queries required for advisory locking"
    );
  }

  try {
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey.trim()}))`;
  } catch (err: any) {
    throw new Error(`ERR_ADVISORY_LOCK_FAILED: Failed to acquire advisory lock for key "${lockKey}": ${err?.message || err}`);
  }
}
