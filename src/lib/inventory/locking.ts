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
  batchItemIds?: string[] | null;
}

export interface LockedInventoryResources {
  lockedProductIds: string[];
  lockedBatchIds: string[];
  lockedBatchItemIds: string[];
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
  const sortedBatchItemIds = sortDeterministicIds(input.batchItemIds);

  // If there are no resources to lock, return cleanly
  if (sortedProductIds.length === 0 && sortedBatchIds.length === 0 && sortedBatchItemIds.length === 0) {
    return { lockedProductIds: [], lockedBatchIds: [], lockedBatchItemIds: [] };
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
        WHERE "id" = ANY(${sortedProductIds}::text[])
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
        WHERE "id" = ANY(${sortedBatchIds}::text[])
        ORDER BY "id" ASC
        FOR UPDATE
      `;
    } catch (err: any) {
      throw new Error(`ERR_BATCH_LOCK_FAILED: Failed to acquire pessimistic lock on batches: ${err?.message || err}`);
    }
  }

  // Phase 3: Lock BatchItem rows ascending by ID
  if (sortedBatchItemIds.length > 0) {
    try {
      await tx.$queryRaw`
        SELECT "id"
        FROM "BatchItem"
        WHERE "id" = ANY(${sortedBatchItemIds}::text[])
        ORDER BY "id" ASC
        FOR UPDATE
      `;
    } catch (err: any) {
      throw new Error(`ERR_BATCH_ITEM_LOCK_FAILED: Failed to acquire pessimistic lock on batch items: ${err?.message || err}`);
    }
  }

  return {
    lockedProductIds: sortedProductIds,
    lockedBatchIds: sortedBatchIds,
    lockedBatchItemIds: sortedBatchItemIds,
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
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey.trim()}))::text`;
  } catch (err: any) {
    throw new Error(`ERR_ADVISORY_LOCK_FAILED: Failed to acquire advisory lock for key "${lockKey}": ${err?.message || err}`);
  }
}

/**
 * Acquires row-level pessimistic locks (SELECT ... FOR UPDATE) on SupplierInvoice rows
 * in strict ascending ID order, failing closed if raw queries are unavailable or reject.
 */
export async function acquireSupplierInvoiceLocks(
  tx: any,
  invoiceIds?: (string | null | undefined)[] | null
): Promise<string[]> {
  if (!tx) {
    throw new Error("ERR_LOCK_CLIENT_MISSING: Transaction client is required for lock acquisition");
  }

  const sortedInvoiceIds = sortDeterministicIds(invoiceIds);
  if (sortedInvoiceIds.length === 0) {
    return [];
  }

  if (typeof tx.$queryRaw !== "function") {
    throw new Error(
      "ERR_LOCK_CLIENT_UNSUPPORTED: Transaction client does not support raw queries required for SupplierInvoice pessimistic row locks"
    );
  }

  try {
    await tx.$queryRaw`
      SELECT "id"
      FROM "SupplierInvoice"
      WHERE "id" = ANY(${sortedInvoiceIds}::text[])
      ORDER BY "id" ASC
      FOR UPDATE
    `;
  } catch (err: any) {
    throw new Error(
      `ERR_SUPPLIER_INVOICE_LOCK_FAILED: Failed to acquire pessimistic lock on supplier invoices: ${err?.message || err}`
    );
  }

  return sortedInvoiceIds;
}

/**
 * Acquires row-level pessimistic locks (SELECT ... FOR UPDATE) on SupplierPayment rows
 * in strict ascending ID order, failing closed if raw queries are unavailable or reject.
 */
export async function acquireSupplierPaymentLocks(
  tx: any,
  paymentIds?: (string | null | undefined)[] | null
): Promise<string[]> {
  if (!tx) {
    throw new Error("ERR_LOCK_CLIENT_MISSING: Transaction client is required for lock acquisition");
  }

  const sortedPaymentIds = sortDeterministicIds(paymentIds);
  if (sortedPaymentIds.length === 0) {
    return [];
  }

  if (typeof tx.$queryRaw !== "function") {
    throw new Error(
      "ERR_LOCK_CLIENT_UNSUPPORTED: Transaction client does not support raw queries required for SupplierPayment pessimistic row locks"
    );
  }

  try {
    await tx.$queryRaw`
      SELECT "id"
      FROM "SupplierPayment"
      WHERE "id" = ANY(${sortedPaymentIds}::text[])
      ORDER BY "id" ASC
      FOR UPDATE
    `;
  } catch (err: any) {
    throw new Error(
      `ERR_SUPPLIER_PAYMENT_LOCK_FAILED: Failed to acquire pessimistic lock on supplier payments: ${err?.message || err}`
    );
  }

  return sortedPaymentIds;
}

/**
 * Acquires row-level pessimistic locks (SELECT ... FOR UPDATE) on InboundShipment rows
 * in strict ascending ID order, failing closed if raw queries are unavailable or reject.
 */
export async function acquireInboundShipmentLocks(
  tx: any,
  shipmentIds?: (string | null | undefined)[] | null
): Promise<string[]> {
  if (!tx) {
    throw new Error("ERR_LOCK_CLIENT_MISSING: Transaction client is required for lock acquisition");
  }

  const sortedShipmentIds = sortDeterministicIds(shipmentIds);
  if (sortedShipmentIds.length === 0) {
    return [];
  }

  if (typeof tx.$queryRaw !== "function") {
    throw new Error(
      "ERR_LOCK_CLIENT_UNSUPPORTED: Transaction client does not support raw queries required for InboundShipment pessimistic row locks"
    );
  }

  try {
    await tx.$queryRaw`
      SELECT "id"
      FROM "InboundShipment"
      WHERE "id" = ANY(${sortedShipmentIds}::text[])
      ORDER BY "id" ASC
      FOR UPDATE
    `;
  } catch (err: any) {
    throw new Error(
      `ERR_INBOUND_SHIPMENT_LOCK_FAILED: Failed to acquire pessimistic lock on inbound shipments: ${err?.message || err}`
    );
  }

  return sortedShipmentIds;
}

/**
 * Acquires row-level pessimistic locks (SELECT ... FOR UPDATE) on InboundShipmentItem rows
 * in strict ascending ID order, failing closed if raw queries are unavailable or reject.
 */
export async function acquireInboundShipmentItemLocks(
  tx: any,
  shipmentItemIds?: (string | null | undefined)[] | null
): Promise<string[]> {
  if (!tx) {
    throw new Error("ERR_LOCK_CLIENT_MISSING: Transaction client is required for lock acquisition");
  }

  const sortedItemIds = sortDeterministicIds(shipmentItemIds);
  if (sortedItemIds.length === 0) {
    return [];
  }

  if (typeof tx.$queryRaw !== "function") {
    throw new Error(
      "ERR_LOCK_CLIENT_UNSUPPORTED: Transaction client does not support raw queries required for InboundShipmentItem pessimistic row locks"
    );
  }

  try {
    await tx.$queryRaw`
      SELECT "id"
      FROM "InboundShipmentItem"
      WHERE "id" = ANY(${sortedItemIds}::text[])
      ORDER BY "id" ASC
      FOR UPDATE
    `;
  } catch (err: any) {
    throw new Error(
      `ERR_INBOUND_SHIPMENT_ITEM_LOCK_FAILED: Failed to acquire pessimistic lock on inbound shipment items: ${err?.message || err}`
    );
  }

  return sortedItemIds;
}

/**
 * Tier 2: Acquires row-level pessimistic locks (SELECT ... FOR UPDATE) on SupplierInvoiceLine rows
 * in strict ascending ID order, failing closed if raw queries are unavailable or reject.
 */
export async function acquireSupplierInvoiceLineLocks(
  tx: any,
  invoiceLineIds?: (string | null | undefined)[] | null
): Promise<string[]> {
  if (!tx) {
    throw new Error("ERR_LOCK_CLIENT_MISSING: Transaction client is required for lock acquisition");
  }

  const sortedLineIds = sortDeterministicIds(invoiceLineIds);
  if (sortedLineIds.length === 0) {
    return [];
  }

  if (typeof tx.$queryRaw !== "function") {
    throw new Error(
      "ERR_LOCK_CLIENT_UNSUPPORTED: Transaction client does not support raw queries required for SupplierInvoiceLine pessimistic row locks"
    );
  }

  try {
    await tx.$queryRaw`
      SELECT "id"
      FROM "SupplierInvoiceLine"
      WHERE "id" = ANY(${sortedLineIds}::text[])
      ORDER BY "id" ASC
      FOR UPDATE
    `;
  } catch (err: any) {
    throw new Error(
      `ERR_SUPPLIER_INVOICE_LINE_LOCK_FAILED: Failed to acquire pessimistic lock on supplier invoice lines: ${err?.message || err}`
    );
  }

  return sortedLineIds;
}

/**
 * Tier 3: Acquires row-level pessimistic locks (SELECT ... FOR UPDATE) on BatchShipmentReceipt rows
 * in strict ascending ID order, failing closed if raw queries are unavailable or reject.
 */
export async function acquireBatchShipmentReceiptLocks(
  tx: any,
  receiptIds?: (string | null | undefined)[] | null
): Promise<string[]> {
  if (!tx) {
    throw new Error("ERR_LOCK_CLIENT_MISSING: Transaction client is required for lock acquisition");
  }

  const sortedReceiptIds = sortDeterministicIds(receiptIds);
  if (sortedReceiptIds.length === 0) {
    return [];
  }

  if (typeof tx.$queryRaw !== "function") {
    throw new Error(
      "ERR_LOCK_CLIENT_UNSUPPORTED: Transaction client does not support raw queries required for BatchShipmentReceipt pessimistic row locks"
    );
  }

  try {
    await tx.$queryRaw`
      SELECT "id"
      FROM "BatchShipmentReceipt"
      WHERE "id" = ANY(${sortedReceiptIds}::text[])
      ORDER BY "id" ASC
      FOR UPDATE
    `;
  } catch (err: any) {
    throw new Error(
      `ERR_BATCH_SHIPMENT_RECEIPT_LOCK_FAILED: Failed to acquire pessimistic lock on batch shipment receipts: ${err?.message || err}`
    );
  }

  return sortedReceiptIds;
}

/**
 * Tier 3: Acquires row-level pessimistic locks (SELECT ... FOR UPDATE) on BatchShipmentReceiptItem rows
 * in strict ascending ID order, failing closed if raw queries are unavailable or reject.
 */
export async function acquireBatchShipmentReceiptItemLocks(
  tx: any,
  receiptItemIds?: (string | null | undefined)[] | null
): Promise<string[]> {
  if (!tx) {
    throw new Error("ERR_LOCK_CLIENT_MISSING: Transaction client is required for lock acquisition");
  }

  const sortedReceiptItemIds = sortDeterministicIds(receiptItemIds);
  if (sortedReceiptItemIds.length === 0) {
    return [];
  }

  if (typeof tx.$queryRaw !== "function") {
    throw new Error(
      "ERR_LOCK_CLIENT_UNSUPPORTED: Transaction client does not support raw queries required for BatchShipmentReceiptItem pessimistic row locks"
    );
  }

  try {
    await tx.$queryRaw`
      SELECT "id"
      FROM "BatchShipmentReceiptItem"
      WHERE "id" = ANY(${sortedReceiptItemIds}::text[])
      ORDER BY "id" ASC
      FOR UPDATE
    `;
  } catch (err: any) {
    throw new Error(
      `ERR_BATCH_SHIPMENT_RECEIPT_ITEM_LOCK_FAILED: Failed to acquire pessimistic lock on batch shipment receipt items: ${err?.message || err}`
    );
  }

  return sortedReceiptItemIds;
}
