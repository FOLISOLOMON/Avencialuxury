import { prisma, ensureDefaultBusiness } from "@/lib/db/prisma";
import { BatchStatus, Prisma } from "@prisma/client";
import { createNotification } from "./notifications";
import { automationEngine } from "@/lib/automation/engine";
import { BusinessEventType } from "@/lib/automation/events";
import { acquireInventoryLocks, sortDeterministicIds } from "@/lib/inventory/locking";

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

export async function toggleBatchStatus(batchId: string, newStatus: BatchStatus) {
  return await prisma.batch.update({
    where: { id: batchId },
    data: { status: newStatus },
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

/**
 * Synchronizes batch status automatically.
 * Transitions to COMPLETED if total quantityRemaining === 0.
 * Transitions to ACTIVE if total quantityRemaining > 0 and batch is currently COMPLETED.
 */
export async function syncBatchStatus(
  tx: Prisma.TransactionClient | typeof prisma,
  batchId: string
) {
  const batch = await tx.batch.findUnique({
    where: { id: batchId },
    include: { batchItems: true },
  });

  if (!batch || batch.status === "ARCHIVED") return batch;

  const totalPurchased = batch.batchItems.reduce((sum, item) => sum + item.quantityPurchased, 0);
  const totalRemaining = batch.batchItems.reduce((sum, item) => sum + item.quantityRemaining, 0);

  if (totalRemaining === 0 && batch.status === "ACTIVE") {
    const updated = await tx.batch.update({
      where: { id: batchId },
      data: { status: "COMPLETED" },
    });

    try {
      await createNotification({
        businessId: batch.businessId,
        type: "BATCH_COMPLETED",
        category: "BATCHES",
        severity: "SUCCESS",
        title: "Batch Sold Out",
        message: `Batch #${batch.reference} is now 100% sold out and marked as completed.`,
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
      console.error("Failed to trigger batch completed notification/event:", err);
    }

    return updated;
  } else {
    if (totalRemaining > 0 && totalPurchased > 0 && (totalPurchased - totalRemaining) / totalPurchased >= 0.8) {
      try {
        automationEngine.emit({
          eventType: BusinessEventType.BATCH_NEAR_COMPLETION,
          businessId: batch.businessId,
          entityType: "BATCH",
          entityId: batch.id,
          dedupeKey: `BATCH_NEAR_COMPLETED:${batch.id}`,
          metadata: {
            reference: batch.reference,
            totalPurchased,
            totalRemaining,
            sellThroughRate: Math.round(((totalPurchased - totalRemaining) / totalPurchased) * 100),
          },
        });
      } catch (err) {
        console.error("Failed to emit batch near completion event:", err);
      }
    }

    // If totalRemaining > 0 and batch was COMPLETED (e.g. after sale void or stock return),
    // reactivate batch so restored stock is visible and sellable across all screens.
    if (totalRemaining > 0 && batch.status === "COMPLETED") {
      return await tx.batch.update({
        where: { id: batchId },
        data: { status: "ACTIVE" },
      });
    }
  }

  return batch;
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
