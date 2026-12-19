import { prisma, ensureDefaultBusiness } from "@/lib/db/prisma";
import { BatchStatus, Prisma } from "@prisma/client";
import { createNotification } from "./notifications";
import { automationEngine } from "@/lib/automation/engine";
import { BusinessEventType } from "@/lib/automation/events";
import { acquireInventoryLocks, sortDeterministicIds } from "@/lib/inventory/locking";
import {
  evaluateBatchCompletionDecision,
  validateZeroCostConfirmation,
} from "@/lib/calculations/reporting-engine";
import { logAudit } from "./audit";
import {
  recordAndProcessStockArrival,
  buildStockArrivalIdempotencyKey,
} from "./stock-matching";

export interface BatchItemInput {
  productId: string;
  quantityPurchased: number;
  unitCost: number;
  isZeroCostConfirmed?: boolean;
  zeroCostConfirmationReason?: string | null;
}

export interface CreateBatchInput {
  businessId: string;
  reference: string;
  purchaseDate: Date;
  additionalCosts?: number | null;
  notes?: string | null;
  supplierId?: string | null;
  actorId?: string | null;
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
  const confirmedAt = new Date();
  const confirmedZeroCostItems: Array<{
    productId: string;
    quantityPurchased: number;
    reason: string | null;
  }> = [];

  const processedItems = items.map((item) => {
    if (item.quantityPurchased <= 0) {
      throw new Error("Quantity purchased must be greater than zero");
    }
    const zeroCostCheck = validateZeroCostConfirmation({
      unitCost: item.unitCost,
      isZeroCostConfirmed: item.isZeroCostConfirmed,
      zeroCostConfirmationReason: item.zeroCostConfirmationReason,
    });
    if (zeroCostCheck.isZeroCostConfirmed) {
      confirmedZeroCostItems.push({
        productId: item.productId,
        quantityPurchased: item.quantityPurchased,
        reason: zeroCostCheck.zeroCostConfirmationReason,
      });
    }
    const itemTotal = Math.round(item.quantityPurchased * item.unitCost * 100) / 100;
    totalPurchaseCost += itemTotal;
    return {
      productId: item.productId,
      quantityPurchased: item.quantityPurchased,
      quantityRemaining: item.quantityPurchased,
      unitCost: new Prisma.Decimal(item.unitCost),
      totalCost: new Prisma.Decimal(itemTotal),
      isZeroCostConfirmed: zeroCostCheck.isZeroCostConfirmed,
      zeroCostConfirmedAt: zeroCostCheck.isZeroCostConfirmed ? confirmedAt : null,
      zeroCostConfirmedById: zeroCostCheck.isZeroCostConfirmed
        ? input.actorId || null
        : null,
      zeroCostConfirmationReason: zeroCostCheck.zeroCostConfirmationReason,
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

    for (const zcItem of confirmedZeroCostItems) {
      const matched = batch.batchItems?.find((bi) => bi.productId === zcItem.productId);
      await logAudit({
        businessId: input.businessId,
        userId: input.actorId || null,
        action: "ZERO_COST_INVENTORY_CONFIRMED",
        entityType: "BATCH_ITEM",
        entityId: matched?.id || `${batch.id}:${zcItem.productId}`,
        details: {
          source: "BATCH_CREATE",
          batchId: batch.id,
          batchReference: batch.reference,
          productId: zcItem.productId,
          quantity: zcItem.quantityPurchased,
          unitCost: 0,
          reason: zcItem.reason,
        },
      });
    }

    for (const item of batch.batchItems || []) {
      if (item.quantityPurchased > 0) {
        await recordAndProcessStockArrival({
          businessId: input.businessId,
          sourceType: "BATCH_CREATE",
          sourceId: batch.id,
          productId: item.productId,
          batchId: batch.id,
          quantityReceived: item.quantityPurchased,
          idempotencyKey: buildStockArrivalIdempotencyKey(
            "BATCH_CREATE",
            batch.id,
            item.productId
          ),
        });
      }
    }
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

export interface UpdateBatchItemInput {
  businessId: string;
  batchId: string;
  batchItemId: string;
  quantityPurchased: number;
  unitCost?: number;
  isZeroCostConfirmed?: boolean;
  zeroCostConfirmationReason?: string | null;
  reason?: string | null;
  actorId?: string | null;
}

/**
 * Edits the purchased quantity (and optionally unit cost before sales begin)
 * on an ACTIVE batch line while preserving FIFO & inventory reconciliation invariants.
 */
export async function updateBatchItem(input: UpdateBatchItemInput) {
  await ensureDefaultBusiness(input.businessId);

  const {
    businessId,
    batchId,
    batchItemId,
    quantityPurchased,
    unitCost,
    isZeroCostConfirmed,
    zeroCostConfirmationReason,
    reason,
    actorId,
  } = input;

  if (!Number.isInteger(quantityPurchased) || quantityPurchased < 1) {
    throw new Error("Quantity purchased must be a positive whole number (at least 1).");
  }
  if (unitCost !== undefined && (!Number.isFinite(unitCost) || unitCost < 0)) {
    throw new Error("Unit cost must be a non-negative number.");
  }

  return await (async () => {
    let confirmedZeroCostAudit: {
      batchItemId: string;
      productId: string;
      quantity: number;
      reason: string | null;
    } | null = null;

    const txResult = await prisma.$transaction(
      async (tx) => {
      const itemRef = await tx.batchItem.findFirst({
        where: { id: batchItemId, batchId, batch: { businessId } },
        select: { id: true, productId: true },
      });

      if (!itemRef) {
        throw new Error("Batch item not found");
      }

      // Canonical lock order: Product ASC -> Batch ASC -> BatchItem ASC
      await acquireInventoryLocks(tx, {
        productIds: [itemRef.productId],
        batchIds: [batchId],
        batchItemIds: [batchItemId],
      });

      const batch = await tx.batch.findFirst({
        where: { id: batchId, businessId },
      });
      if (!batch) {
        throw new Error("Batch not found");
      }
      if (batch.status !== "ACTIVE") {
        throw new Error("Cannot edit stock on a completed or archived batch.");
      }

      const existingItem = await tx.batchItem.findUnique({
        where: { id: batchItemId },
        include: { product: true },
      });
      if (!existingItem || existingItem.batchId !== batchId) {
        throw new Error("Batch item not found");
      }

      const consumedUnits = existingItem.quantityPurchased - existingItem.quantityRemaining;
      if (quantityPurchased < consumedUnits) {
        throw new Error(
          `Cannot set quantity to ${quantityPurchased}. ${consumedUnits} unit(s) from this batch line have already been sold or deducted.`
        );
      }

      const prevUnitCostP = Math.round(existingItem.unitCost.toNumber() * 100);
      const nextUnitCostP = unitCost !== undefined ? Math.round(unitCost * 100) : prevUnitCostP;

      if (nextUnitCostP !== prevUnitCostP && (consumedUnits > 0 || batch.hasCommencedSales)) {
        throw new Error(
          "Unit cost cannot be changed after sales or stock deductions have started on this batch (FIFO protection)."
        );
      }

      const deltaQty = quantityPurchased - existingItem.quantityPurchased;
      const nextQuantityRemaining = quantityPurchased - consumedUnits;
      const nextTotalCostP = nextUnitCostP * quantityPurchased;
      const nextTotalCost = nextTotalCostP / 100;
      const nextUnitCost = nextUnitCostP / 100;

      // Require explicit owner confirmation whenever setting cost to 0, or modifying an unconfirmed zero-cost item
      let zeroCostFields: Partial<Prisma.BatchItemUncheckedUpdateInput> = {};
      if (nextUnitCostP === 0) {
        const alreadyConfirmed = Boolean(existingItem.isZeroCostConfirmed);
        if (!alreadyConfirmed) {
          const zcCheck = validateZeroCostConfirmation({
            unitCost: 0,
            isZeroCostConfirmed,
            zeroCostConfirmationReason: zeroCostConfirmationReason ?? reason,
          });
          zeroCostFields = {
            isZeroCostConfirmed: true,
            zeroCostConfirmedAt: new Date(),
            zeroCostConfirmedById: actorId || null,
            zeroCostConfirmationReason: zcCheck.zeroCostConfirmationReason,
          };
        } else if (unitCost !== undefined && isZeroCostConfirmed) {
          const zcCheck = validateZeroCostConfirmation({
            unitCost: 0,
            isZeroCostConfirmed: true,
            zeroCostConfirmationReason:
              zeroCostConfirmationReason ??
              reason ??
              existingItem.zeroCostConfirmationReason,
          });
          zeroCostFields = {
            isZeroCostConfirmed: true,
            zeroCostConfirmedAt: new Date(),
            zeroCostConfirmedById: actorId || null,
            zeroCostConfirmationReason: zcCheck.zeroCostConfirmationReason,
          };
        }
      } else if (unitCost !== undefined && existingItem.isZeroCostConfirmed) {
        zeroCostFields = {
          isZeroCostConfirmed: false,
          zeroCostConfirmedAt: null,
          zeroCostConfirmedById: null,
          zeroCostConfirmationReason: null,
        };
      }

      const updateData: Prisma.BatchItemUpdateInput = {
        quantityPurchased,
        quantityRemaining: nextQuantityRemaining,
        unitCost: new Prisma.Decimal(nextUnitCost),
        totalCost: new Prisma.Decimal(nextTotalCost),
        ...zeroCostFields,
      };

      if (existingItem.totalCostPesewas !== null || existingItem.remainingCostPesewas !== null) {
        updateData.totalCostPesewas = BigInt(nextTotalCostP);
        if (consumedUnits === 0) {
          updateData.remainingCostPesewas = BigInt(nextTotalCostP);
        } else {
          const prevRemP = Number(existingItem.remainingCostPesewas ?? BigInt(0));
          updateData.remainingCostPesewas = BigInt(Math.max(0, prevRemP + deltaQty * nextUnitCostP));
        }
      }

      const updatedItem = await tx.batchItem.update({
        where: { id: existingItem.id },
        data: updateData,
        include: { product: true },
      });

      if (deltaQty !== 0) {
        await tx.inventoryTransaction.create({
          data: {
            businessId,
            productId: existingItem.productId,
            batchId: batch.id,
            type: "PURCHASE",
            quantity: deltaQty,
            referenceId: batch.id,
            note:
              reason && reason.trim()
                ? `${reason.trim()} (qty ${existingItem.quantityPurchased} -> ${quantityPurchased})`
                : `Batch quantity corrected from ${existingItem.quantityPurchased} to ${quantityPurchased}`,
          },
        });
      }

      const allItems = await tx.batchItem.findMany({ where: { batchId: batch.id } });
      const purchaseCost =
        Math.round(allItems.reduce((sum, i) => sum + i.totalCost.toNumber(), 0) * 100) / 100;
      const totalInvestment =
        Math.round((purchaseCost + batch.additionalCosts.toNumber()) * 100) / 100;

      await tx.batch.update({
        where: { id: batch.id },
        data: {
          purchaseCost: new Prisma.Decimal(purchaseCost),
          totalInvestment: new Prisma.Decimal(totalInvestment),
        },
      });

      await syncBatchStatus(tx, batch.id, {
        allowReopen: false,
        actorId: actorId || null,
      });

      if (zeroCostFields.isZeroCostConfirmed) {
        confirmedZeroCostAudit = {
          batchItemId: updatedItem.id,
          productId: updatedItem.productId,
          quantity: updatedItem.quantityPurchased,
          reason: (zeroCostFields.zeroCostConfirmationReason as string | null) ?? null,
        };
      }

      return {
        batchItem: updatedItem,
        previous: {
          quantityPurchased: existingItem.quantityPurchased,
          quantityRemaining: existingItem.quantityRemaining,
          unitCost: existingItem.unitCost.toNumber(),
        },
        batchTotals: { purchaseCost, totalInvestment },
      };
    },
    { maxWait: 10000, timeout: 20000 }
    );

    if (confirmedZeroCostAudit) {
      const auditPayload: {
        batchItemId: string;
        productId: string;
        quantity: number;
        reason: string | null;
      } = confirmedZeroCostAudit;
      await logAudit({
        businessId,
        userId: actorId || null,
        action: "ZERO_COST_INVENTORY_CONFIRMED",
        entityType: "BATCH_ITEM",
        entityId: auditPayload.batchItemId,
        details: {
          source: "BATCH_ITEM_UPDATE",
          batchId,
          productId: auditPayload.productId,
          quantity: auditPayload.quantity,
          unitCost: 0,
          reason: auditPayload.reason,
        },
      }).catch((err) => {
        console.error("Failed to log ZERO_COST_INVENTORY_CONFIRMED audit:", err);
      });
    }

    return txResult;
  })();
}
