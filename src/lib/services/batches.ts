import { prisma, ensureDefaultBusiness } from "@/lib/db/prisma";
import { BatchStatus, Prisma } from "@prisma/client";
import { createNotification } from "./notifications";
import { automationEngine } from "@/lib/automation/engine";
import { BusinessEventType } from "@/lib/automation/events";
import { acquireInventoryLocks, sortDeterministicIds } from "@/lib/inventory/locking";
import { evaluateBatchCompletionDecision } from "@/lib/calculations/reporting-engine";

export interface BatchItemInput {
  productId: string;
  quantityPurchased: number;
  unitCost: number;
}

export interface CreateBatchInput {
  businessId: string;
  reference: string;
  purchaseDate: Date;
  additionalCosts?: number | null;
  notes?: string | null;
  supplierId?: string | null;
  items?: BatchItemInput[];
}

export async function createBatch(input: CreateBatchInput) {
  await ensureDefaultBusiness(input.businessId);

  if (!input.reference || input.reference.trim() === "") {
    throw new Error("Batch reference is required");
  }

  // Items can be empty — products are added one by one on the batch detail page
  const items = input.items || [];

  let totalPurchaseCost = 0;
  const processedItems = items.map((item) => {
    if (item.quantityPurchased <= 0) {
      throw new Error("Quantity purchased must be greater than zero");
    }
    if (item.unitCost < 0) {
      throw new Error("Unit cost cannot be negative");
    }
    const itemTotal = Math.round(item.quantityPurchased * item.unitCost * 100) / 100;
    totalPurchaseCost += itemTotal;
    return {
      productId: item.productId,
      quantityPurchased: item.quantityPurchased,
      quantityRemaining: item.quantityPurchased,
      unitCost: new Prisma.Decimal(item.unitCost),
      totalCost: new Prisma.Decimal(itemTotal),
    };
  });

  totalPurchaseCost = Math.round(totalPurchaseCost * 100) / 100;
  const additionalCosts = Math.round((input.additionalCosts || 0) * 100) / 100;
  const totalInvestment = Math.round((totalPurchaseCost + additionalCosts) * 100) / 100;

  const batchData: any = {
    businessId: input.businessId,
    supplierId: input.supplierId || null,
    reference: input.reference.trim(),
    purchaseDate: input.purchaseDate,
    purchaseCost: new Prisma.Decimal(totalPurchaseCost),
    additionalCosts: new Prisma.Decimal(additionalCosts),
    totalInvestment: new Prisma.Decimal(totalInvestment),
    notes: input.notes?.trim() || null,
    hasCommencedSales: false,
    salesHistoryStatus: "VERIFIED_UNSOLD",
    batchItems: {
      create: processedItems,
    },
  };

  const batch = await prisma.$transaction(async (tx) => {
    // Stage 4A: Lock referenced Product rows in deterministic ascending ID order
    // before inserting Batch/BatchItem so concurrent FIFO reads serialize on Product.
    const lockProductIds = sortDeterministicIds(processedItems.map((i) => i.productId));
    if (lockProductIds.length > 0) {
      await acquireInventoryLocks(tx, { productIds: lockProductIds });
    }

    const createdBatch = await tx.batch.create({
      data: batchData,
      include: {
        supplier: true,
        batchItems: {
          include: {
            product: true,
          },
        },
      },
    });

    for (const item of processedItems) {
      await tx.inventoryTransaction.create({
        data: {
          businessId: input.businessId,
          productId: item.productId,
          batchId: createdBatch.id,
          type: "PURCHASE",
          quantity: item.quantityPurchased,
          referenceId: createdBatch.id,
          note: `Batch ${createdBatch.reference} purchase`,
        },
      });
    }

    return createdBatch;
  });

  try {
    await createNotification({
      businessId: input.businessId,
      type: "BATCH_CREATED",
      category: "BATCHES",
      severity: "INFO",
      title: "New Batch Ingested",
      message: `Batch #${batch.reference} was created with total investment of GH₵${Number(batch.totalInvestment).toFixed(2)}.`,
      actionLabel: "View Batches",
      actionUrl: `/batches/${batch.id}`,
      entityType: "BATCH",
      entityId: batch.id,
    });

    automationEngine.emit({
      eventType: BusinessEventType.BATCH_CREATED,
      businessId: input.businessId,
      entityType: "BATCH",
      entityId: batch.id,
      dedupeKey: `BATCH_CREATED:${batch.id}`,
      metadata: {
        reference: batch.reference,
        totalInvestment: Number(batch.totalInvestment),
      },
    });
  } catch (err) {
    console.error("Failed to trigger batch created notification/event:", err);
  }

  return batch;
}

export async function getActiveBatches(businessId: string) {
  await ensureDefaultBusiness(businessId);
  return await prisma.batch.findMany({
    where: {
      businessId,
      status: "ACTIVE",
    },
    orderBy: { purchaseDate: "asc" },
    include: {
      supplier: true,
      batchItems: {
        include: {
          product: true,
        },
      },
    },
  });
}

export async function getBatches(businessId: string, statusFilter?: "ALL" | BatchStatus) {
  await ensureDefaultBusiness(businessId);

  const where: Prisma.BatchWhereInput = { businessId };
  if (statusFilter && statusFilter !== "ALL") {
    where.status = statusFilter;
  }

  const batches = await prisma.batch.findMany({
    where,
    orderBy: { purchaseDate: "desc" },
    include: {
      supplier: true,
      batchItems: {
        include: {
          product: true,
        },
      },
      expenses: true,
    },
  });

  return batches.map((b) => {
    const totalPurchased = b.batchItems.reduce((acc, item) => acc + item.quantityPurchased, 0);
    const totalRemaining = b.batchItems.reduce((acc, item) => acc + item.quantityRemaining, 0);
    const totalSold = Math.max(0, totalPurchased - totalRemaining);
    const sellThroughRate = totalPurchased > 0 ? Math.round((totalSold / totalPurchased) * 100) : 0;

    return {
      ...b,
      totalPurchased,
      totalRemaining,
      totalSold,
      sellThroughRate,
      isHighSellThrough: sellThroughRate >= 80,
    };
  });
}

export async function closeBatch(batchId: string, businessId?: string) {
  const existing = await prisma.batch.findFirst({
    where: {
      id: batchId,
      ...(businessId ? { businessId } : {}),
    },
    include: {
      batchItems: true,
    },
  });

  if (!existing) {
    throw new Error("Batch not found");
  }

  if (existing.status === "COMPLETED") {
    return existing;
  }

  const totalRemaining = existing.batchItems.reduce(
    (sum, item) => sum + item.quantityRemaining,
    0
  );

  if (totalRemaining > 0) {
    throw new Error(
      `Cannot close batch #${existing.reference} while ${totalRemaining} sellable unit(s) remain in stock. Adjust or transfer remaining stock first, or wait until the batch sells out.`
    );
  }

  const updated = await prisma.batch.update({
    where: { id: existing.id },
    data: { status: "COMPLETED" },
  });

  try {
    await createNotification({
      businessId: updated.businessId,
      type: "BATCH_COMPLETED",
      category: "BATCHES",
      severity: "SUCCESS",
      title: "Batch Completed",
      message: `Batch #${updated.reference} has been marked as completed.`,
      actionLabel: "View Batches",
      actionUrl: `/batches/${updated.id}`,
      entityType: "BATCH",
      entityId: updated.id,
      dedupeKey: `BATCH_COMPLETED:${updated.id}`,
    });

    automationEngine.emit({
      eventType: BusinessEventType.BATCH_COMPLETED,
      businessId: updated.businessId,
      entityType: "BATCH",
      entityId: updated.id,
      dedupeKey: `BATCH_COMPLETED:${updated.id}`,
      metadata: {
        reference: updated.reference,
      },
    });
  } catch (err) {
    console.error("Failed to trigger batch completed notification/event:", err);
  }

  return updated;
}

export interface BatchLifecycleSyncOptions {
  allowReopen?: boolean;
  reopenReason?: string;
  actorId?: string | null;
}

/**
 * Centralized batch lifecycle state machine.
 * - Automatically transitions ACTIVE -> COMPLETED when totalPurchased > 0 and totalRemaining === 0.
 * - Preserves zero-unit batches as ACTIVE until units are purchased & sold through.
 * - Reopens COMPLETED -> ACTIVE ONLY when allowReopen === true (e.g. voided sale or resalable refund)
 *   and records an explicit audit log entry instead of silently mutating historical status.
 */
export async function evaluateAndSyncBatchLifecycle(
  tx: Prisma.TransactionClient | typeof prisma,
  batchId: string,
  options?: BatchLifecycleSyncOptions
) {
  const batch = await tx.batch.findUnique({
    where: { id: batchId },
    include: { batchItems: true },
  });

  if (!batch || batch.status === "ARCHIVED") return batch;

  const decision = evaluateBatchCompletionDecision({
    status: batch.status,
    batchItems: batch.batchItems.map((i) => ({
      quantityPurchased: i.quantityPurchased,
      quantityRemaining: i.quantityRemaining,
    })),
    allowReopen: options?.allowReopen,
  });

  if (decision.shouldTransition && decision.transitionType === "AUTO_COMPLETE") {
    const updated = await tx.batch.update({
      where: { id: batchId },
      data: { status: "COMPLETED" },
    });

    try {
      if (typeof (tx as any).auditLog?.create === "function") {
        await (tx as any).auditLog.create({
          data: {
            businessId: batch.businessId,
            userId: options?.actorId || null,
            action: "BATCH_AUTO_COMPLETED",
            entityType: "BATCH",
            entityId: batch.id,
            details: {
              reference: batch.reference,
              totalPurchased: decision.totalPurchased,
              totalRemaining: decision.totalRemaining,
              reason: decision.reason,
            },
          },
        });
      }

      await createNotification({
        businessId: batch.businessId,
        type: "BATCH_COMPLETED",
        category: "BATCHES",
        severity: "SUCCESS",
        title: "Batch Sold Out & Closed",
        message: `Batch #${batch.reference} reached 100% sell-through (${decision.totalPurchased}/${decision.totalPurchased} units) and automatically closed as COMPLETED.`,
        actionLabel: "View Batches",
        actionUrl: `/batches/${batch.id}`,
        entityType: "BATCH",
        entityId: batch.id,
        dedupeKey: `BATCH_COMPLETED:${batch.id}`,
      });

      automationEngine.emit({
        eventType: BusinessEventType.BATCH_COMPLETED,
        businessId: batch.businessId,
        entityType: "BATCH",
        entityId: batch.id,
        dedupeKey: `BATCH_COMPLETED:${batch.id}`,
        metadata: {
          reference: batch.reference,
        },
      });
    } catch (err) {
      console.error("Failed to trigger batch completed audit/notification/event:", err);
    }

    return updated;
  }

  if (decision.shouldTransition && decision.transitionType === "REOPEN") {
    const updated = await tx.batch.update({
      where: { id: batchId },
      data: { status: "ACTIVE" },
    });

    try {
      if (typeof (tx as any).auditLog?.create === "function") {
        await (tx as any).auditLog.create({
          data: {
            businessId: batch.businessId,
            userId: options?.actorId || null,
            action: "BATCH_REOPENED",
            entityType: "BATCH",
            entityId: batch.id,
            details: {
              reference: batch.reference,
              totalRemaining: decision.totalRemaining,
              reason: options?.reopenReason || "Inventory restored to completed batch",
            },
          },
        });
      }
    } catch (err) {
      console.error("Failed to record batch reopen audit log:", err);
    }

    return updated;
  }

  if (
    decision.totalRemaining > 0 &&
    decision.totalPurchased > 0 &&
    (decision.totalPurchased - decision.totalRemaining) / decision.totalPurchased >= 0.8
  ) {
    try {
      automationEngine.emit({
        eventType: BusinessEventType.BATCH_NEAR_COMPLETION,
        businessId: batch.businessId,
        entityType: "BATCH",
        entityId: batch.id,
        dedupeKey: `BATCH_NEAR_COMPLETED:${batch.id}`,
        metadata: {
          reference: batch.reference,
          totalPurchased: decision.totalPurchased,
          totalRemaining: decision.totalRemaining,
          sellThroughRate: decision.sellThroughPct,
        },
      });
    } catch (err) {
      console.error("Failed to emit batch near completion event:", err);
    }
  }

  return batch;
}

/**
 * Backward-compatible alias invoking the centralized batch lifecycle evaluator.
 */
export async function syncBatchStatus(
  tx: Prisma.TransactionClient | typeof prisma,
  batchId: string,
  options?: BatchLifecycleSyncOptions
) {
  return evaluateAndSyncBatchLifecycle(tx, batchId, options);
}

/**
 * Scans active batches (or explicit candidate IDs) and automatically closes any depleted
 * batch (totalPurchased > 0 && totalRemaining === 0) under deterministic batch locks.
 */
export async function reconcileActiveBatchesLifecycle(
  businessId: string,
  candidateBatchIds?: string[],
  actorId?: string | null
): Promise<string[]> {
  const candidates = await prisma.batch.findMany({
    where: {
      businessId,
      status: "ACTIVE",
      ...(candidateBatchIds && candidateBatchIds.length > 0 ? { id: { in: candidateBatchIds } } : {}),
    },
    include: { batchItems: true },
  });

  const eligibleBatches = candidates.filter(
    (b) =>
      evaluateBatchCompletionDecision({
        status: b.status,
        batchItems: b.batchItems.map((i) => ({
          quantityPurchased: i.quantityPurchased,
          quantityRemaining: i.quantityRemaining,
        })),
      }).transitionType === "AUTO_COMPLETE"
  );

  const eligibleIds = sortDeterministicIds(eligibleBatches.map((b) => b.id));
  if (eligibleIds.length === 0) return [];

  const lockProductIds = sortDeterministicIds(
    eligibleBatches.flatMap((b) => b.batchItems.map((i) => i.productId))
  );
  const lockBatchItemIds = sortDeterministicIds(
    eligibleBatches.flatMap((b) => b.batchItems.map((i) => i.id))
  );

  const completedIds: string[] = [];
  await prisma.$transaction(
    async (tx) => {
      // Acquire canonical inventory locks in Product ASC -> Batch ASC -> BatchItem ASC order
      await acquireInventoryLocks(tx, {
        productIds: lockProductIds,
        batchIds: eligibleIds,
        batchItemIds: lockBatchItemIds,
      });
      for (const bId of eligibleIds) {
        const res = await evaluateAndSyncBatchLifecycle(tx, bId, {
          allowReopen: false,
          actorId: actorId || null,
        });
        if (res?.status === "COMPLETED") {
          completedIds.push(bId);
        }
      }
    },
    { maxWait: 10000, timeout: 30000 }
  );

  return completedIds;
}

/**
 * Updates additional costs (transport, customs, fees) for a batch and recalculates totalInvestment.
 */
export async function updateBatchAdditionalCosts(
  batchId: string,
  businessId: string,
  additionalCosts: number
) {
  await ensureDefaultBusiness(businessId);

  if (additionalCosts < 0) {
    throw new Error("Additional costs cannot be negative");
  }

  const cleanAdditional = Math.round(additionalCosts * 100) / 100;

  return await prisma.$transaction(async (tx) => {
    const batch = await tx.batch.findFirst({
      where: { id: batchId, businessId },
      include: { batchItems: true },
    });

    if (!batch) {
      throw new Error("Batch not found");
    }

    const shipmentItemId = (batch as any).shipmentItemId;
    if (shipmentItemId !== null && shipmentItemId !== undefined) {
      throw new Error(
        "ERR_SHIPMENT_BATCH_COST_LOCKED: Shipment-linked batch additionalCosts cannot be modified via legacy updateBatchAdditionalCosts; use landed-cost classification and allocation."
      );
    }

    const purchaseCost = batch.batchItems.reduce(
      (sum, item) => sum + item.totalCost.toNumber(),
      0
    );

    const roundedPurchaseCost = Math.round(purchaseCost * 100) / 100;
    const totalInvestment = Math.round((roundedPurchaseCost + cleanAdditional) * 100) / 100;

    return await tx.batch.update({
      where: { id: batchId },
      data: {
        purchaseCost: new Prisma.Decimal(roundedPurchaseCost),
        additionalCosts: new Prisma.Decimal(cleanAdditional),
        totalInvestment: new Prisma.Decimal(totalInvestment),
      },
    });
  });
}
