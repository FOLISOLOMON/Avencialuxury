import { prisma, ensureDefaultBusiness } from "@/lib/db/prisma";
import { Prisma, InventoryTransactionType, ExpenseCategory } from "@prisma/client";
import { syncBatchStatus } from "./batches";
import { acquireInventoryLocks, sortDeterministicIds } from "@/lib/inventory/locking";

export interface AdjustStockInput {
  businessId: string;
  productId: string;
  batchId?: string | null;
  type: InventoryTransactionType; // DAMAGE | TESTER | LOSS | ADJUSTMENT_IN | ADJUSTMENT_OUT
  quantity: number;
  note?: string | null;
}

export async function adjustStock(input: AdjustStockInput) {
  await ensureDefaultBusiness(input.businessId);

  const { businessId, productId, batchId, type, quantity, note } = input;

  if (quantity <= 0) {
    throw new Error("Adjustment quantity must be greater than 0");
  }

  const isDeduction = ["DAMAGE", "TESTER", "LOSS", "ADJUSTMENT_OUT"].includes(type);

  return await prisma.$transaction(async (tx) => {
    // Stage 4A: Acquire Product lock first in canonical Product ASC -> Batch ASC order
    await acquireInventoryLocks(tx, { productIds: [productId] });

    if (batchId) {
      await acquireInventoryLocks(tx, { batchIds: [batchId] });
      const candidateItems = await tx.batchItem.findMany({
        where: { batchId, productId, batch: { businessId } },
        select: { id: true },
        orderBy: { id: "asc" },
      });
      const itemIds = sortDeterministicIds(candidateItems.map((bi) => bi.id));
      if (itemIds.length > 0) {
        await acquireInventoryLocks(tx, { batchItemIds: itemIds });
      }
    } else {
      const candidateBatches = await tx.batch.findMany({
        where: {
          businessId,
          status: "ACTIVE",
          batchItems: {
            some: {
              productId,
              quantityRemaining: { gt: 0 },
            },
          },
        },
        select: { id: true },
        orderBy: { id: "asc" },
      });
      const candidateBatchIds = sortDeterministicIds(candidateBatches.map((b) => b.id));
      if (candidateBatchIds.length > 0) {
        await acquireInventoryLocks(tx, { batchIds: candidateBatchIds });
        const candidateItems = await tx.batchItem.findMany({
          where: {
            batchId: { in: candidateBatchIds },
            productId,
            quantityRemaining: { gt: 0 },
          },
          select: { id: true },
          orderBy: { id: "asc" },
        });
        const itemIds = sortDeterministicIds(candidateItems.map((bi) => bi.id));
        if (itemIds.length > 0) {
          await acquireInventoryLocks(tx, { batchItemIds: itemIds });
        }
      }
    }

    // Handle multi-batch FIFO deductions cleanly when no specific batchId is provided
    if (!batchId && isDeduction) {
      const fifoBatchItems = await tx.batchItem.findMany({
        where: {
          productId,
          quantityRemaining: { gt: 0 },
          batch: { businessId, status: "ACTIVE" },
        },
        include: { product: true, batch: true },
        orderBy: { batch: { purchaseDate: "asc" } },
      });

      const totalAvailable = fifoBatchItems.reduce((sum, bi) => sum + bi.quantityRemaining, 0);
      if (fifoBatchItems.length === 0 || totalAvailable < quantity) {
        throw new Error(
          `Cannot deduct ${quantity} units. Only ${totalAvailable} units remaining in active batches.`
        );
      }

      let remainingToDeduct = quantity;
      let lastUpdatedBatchItem = fifoBatchItems[0];
      let firstTxn: any = null;
      const touchedBatchIds = new Set<string>();

      for (const bi of fifoBatchItems) {
        if (remainingToDeduct <= 0) break;
        const deduct = Math.min(bi.quantityRemaining, remainingToDeduct);
        const deductCostPesewas =
          bi.remainingCostPesewas !== null
            ? bi.quantityRemaining === deduct
              ? bi.remainingCostPesewas
              : BigInt(
                  Math.min(
                    Number(bi.remainingCostPesewas),
                    Math.round((Number(bi.remainingCostPesewas) / bi.quantityRemaining) * deduct)
                  )
                )
            : null;

        const whereMulti: any = { id: bi.id, quantityRemaining: { gte: deduct } };
        const dataMulti: any = { quantityRemaining: { decrement: deduct } };
        if (deductCostPesewas !== null) {
          whereMulti.remainingCostPesewas = { gte: deductCostPesewas };
          dataMulti.remainingCostPesewas = { decrement: deductCostPesewas };
        }

        const updatedCount = await tx.batchItem.updateMany({
          where: whereMulti,
          data: dataMulti,
        });
        if (updatedCount.count === 0) {
          throw new Error(
            `Concurrent stock conflict: Available stock changed for batch ${bi.batch.reference}.`
          );
        }

        lastUpdatedBatchItem = await tx.batchItem.findUniqueOrThrow({
          where: { id: bi.id },
          include: { product: true, batch: true },
        });

        const txn = await tx.inventoryTransaction.create({
          data: {
            businessId,
            productId,
            batchId: bi.batchId,
            type,
            quantity: deduct,
            note: note || `Manual stock adjustment: ${type}`,
          },
        });
        if (!firstTxn) firstTxn = txn;

        touchedBatchIds.add(bi.batchId);

        if (type === "DAMAGE" || type === "TESTER") {
          const unitCost = bi.unitCost.toNumber();
          const totalExpenseAmount = Math.round(deduct * unitCost * 100) / 100;
          if (totalExpenseAmount > 0) {
            await tx.expense.create({
              data: {
                businessId,
                batchId: bi.batchId,
                category: ExpenseCategory.OPERATIONS,
                description: `${type === "DAMAGE" ? "Damaged/Broken Bottle" : "Store Display Tester"}: ${bi.product.name} (${deduct} unit(s))`,
                amount: new Prisma.Decimal(totalExpenseAmount),
                notes: note || `Auto-logged operational expense from stock adjustment (${type})`,
              },
            });
          }
        }

        remainingToDeduct -= deduct;
      }

      for (const bId of touchedBatchIds) {
        await syncBatchStatus(tx, bId, { allowReopen: false });
      }

      return {
        batchItem: lastUpdatedBatchItem,
        transaction: firstTxn,
      };
    }

    let createdFallbackBatch = false;
    let batchItem = batchId
      ? await tx.batchItem.findFirst({
          where: { batchId, productId, batch: { businessId } },
          include: { product: true, batch: true },
        })
      : await tx.batchItem.findFirst({
          where: {
            productId,
            quantityRemaining: { gt: 0 },
            batch: { businessId, status: "ACTIVE" },
          },
          include: { product: true, batch: true },
          orderBy: { batch: { purchaseDate: "asc" } },
        });

    // DEF-07 Resolution & DEF-INVENTORY-COLLISION Fix:
    // If no active batch exists for a positive adjustment, create an opening adjustment batch
    // with a collision-resistant, traceable reference format: ADJ-YYYYMMDD-HHMMSS-XXXX
    if (!batchItem && !isDeduction) {
      const product = await tx.product.findFirst({
        where: { id: productId, businessId },
      });
      if (!product) {
        throw new Error("Product not found");
      }

      const defaultCost = product.defaultCostPrice.toNumber() || 0;
      const now = new Date();
      const dateStr = now.toISOString().slice(0, 10).replace(/-/g, "");
      const timeStr = now.toTimeString().slice(0, 8).replace(/:/g, "");
      const randEntropy = Math.random().toString(36).substring(2, 8).toUpperCase();
      const refStamp = `ADJ-${dateStr}-${timeStr}-${randEntropy}`;

      const newBatchData: any = {
        businessId,
        reference: refStamp,
        purchaseDate: new Date(),
        status: "ACTIVE",
        purchaseCost: new Prisma.Decimal(Math.round(quantity * defaultCost * 100) / 100),
        totalInvestment: new Prisma.Decimal(Math.round(quantity * defaultCost * 100) / 100),
        hasCommencedSales: false,
        salesHistoryStatus: "VERIFIED_UNSOLD",
        notes: `System-generated baseline batch for ${type} stock adjustment`,
        batchItems: {
          create: [
            {
              productId,
              quantityPurchased: quantity,
              quantityRemaining: 0, // will be incremented below
              unitCost: new Prisma.Decimal(defaultCost),
              totalCost: new Prisma.Decimal(Math.round(quantity * defaultCost * 100) / 100),
            },
          ],
        },
      };

      const newBatch = await tx.batch.create({
        data: newBatchData,
        include: {
          batchItems: {
            include: { product: true, batch: true },
          },
        },
      });

      batchItem = newBatch.batchItems[0];
      createdFallbackBatch = true;
    }

    if (!batchItem) {
      throw new Error("Product is not present in the specified active batch");
    }

    if (isDeduction && batchItem.quantityRemaining < quantity) {
      throw new Error(
        `Cannot adjust ${quantity} units. Only ${batchItem.quantityRemaining} units remaining in this batch.`
      );
    }

    // 1. Atomic BatchItem quantityRemaining update with non-negative stock guard
    if (isDeduction) {
      const updatedCount = await tx.batchItem.updateMany({
        where: {
          id: batchItem.id,
          quantityRemaining: { gte: quantity },
        },
        data: {
          quantityRemaining: { decrement: quantity },
        },
      });
      if (updatedCount.count === 0) {
        throw new Error(
          `Concurrent stock conflict: Only ${batchItem.quantityRemaining} units available in batch.`
        );
      }
    } else {
      await tx.batchItem.update({
        where: { id: batchItem.id },
        data: {
          quantityRemaining: { increment: quantity },
        },
      });
    }

    const updatedBatchItem = await tx.batchItem.findUniqueOrThrow({
      where: { id: batchItem.id },
      include: { product: true, batch: true },
    });

    // 2. Log InventoryTransaction (use PURCHASE when initializing a brand-new fallback batch so inventory reconciliation stays exact)
    const txn = await tx.inventoryTransaction.create({
      data: {
        businessId,
        productId,
        batchId: batchItem.batchId,
        type: createdFallbackBatch ? "PURCHASE" : type,
        quantity,
        note: note || `Manual stock adjustment: ${type}`,
      },
    });

    // 3. Synchronize batch status via centralized lifecycle engine
    // Automatically closes depleted batches; never silently reopens COMPLETED batches on unrelated adjustments.
    await syncBatchStatus(tx, batchItem.batchId, { allowReopen: false });

    // 3. User Decision: Automatically log operational expense equal to cost price for DAMAGE or TESTER
    if (type === "DAMAGE" || type === "TESTER") {
      const unitCost = batchItem.unitCost.toNumber();
      const totalExpenseAmount = Math.round(quantity * unitCost * 100) / 100;

      if (totalExpenseAmount > 0) {
        await tx.expense.create({
          data: {
            businessId,
            batchId: batchItem.batchId,
            category: ExpenseCategory.OPERATIONS,
            description: `${type === "DAMAGE" ? "Damaged/Broken Bottle" : "Store Display Tester"}: ${batchItem.product.name} (${quantity} unit(s))`,
            amount: new Prisma.Decimal(totalExpenseAmount),
            notes: note || `Auto-logged operational expense from stock adjustment (${type})`,
          },
        });
      }
    }

    return {
      batchItem: updatedBatchItem,
      transaction: txn,
    };
  }, { maxWait: 10000, timeout: 20000 });
}

export async function getInventorySummary(businessId: string) {
  await ensureDefaultBusiness(businessId);

  const products = await prisma.product.findMany({
    where: { businessId, isActive: true },
    include: {
      batchItems: {
        where: {
          batch: { status: "ACTIVE" },
          quantityRemaining: { gt: 0 },
        },
      },
    },
    orderBy: { name: "asc" },
  });

  let totalUnitsInStock = 0;
  let totalStockCostValue = 0;
  let totalStockPotentialRevenue = 0;
  let lowStockCount = 0;

  const productSummaries = products.map((p) => {
    const stockUnits = p.batchItems.reduce((sum, bi) => sum + bi.quantityRemaining, 0);
    const stockCostValue = p.batchItems.reduce(
      (sum, bi) => sum + bi.quantityRemaining * bi.unitCost.toNumber(),
      0
    );
    const potentialRevenue = stockUnits * p.sellingPrice.toNumber();
    const isLowStock = stockUnits > 0 && stockUnits <= p.lowStockThreshold;

    totalUnitsInStock += stockUnits;
    totalStockCostValue += stockCostValue;
    totalStockPotentialRevenue += potentialRevenue;
    if (isLowStock) lowStockCount++;

    return {
      id: p.id,
      name: p.name,
      sku: p.sku,
      category: p.category,
      lowStockThreshold: p.lowStockThreshold,
      stockUnits,
      stockCostValue: Math.round(stockCostValue * 100) / 100,
      potentialRevenue: Math.round(potentialRevenue * 100) / 100,
      isLowStock,
      activeBatchesCount: p.batchItems.length,
    };
  });

  return {
    totalUnitsInStock,
    totalStockCostValue: Math.round(totalStockCostValue * 100) / 100,
    totalStockPotentialRevenue: Math.round(totalStockPotentialRevenue * 100) / 100,
    lowStockCount,
    products: productSummaries,
  };
}

export async function getInventoryLedger(
  businessId: string,
  typeFilter?: InventoryTransactionType,
  search?: string
) {
  await ensureDefaultBusiness(businessId);

  const where: any = { businessId };
  if (typeFilter) {
    where.type = typeFilter;
  }
  if (search && search.trim()) {
    where.product = {
      name: { contains: search.trim(), mode: "insensitive" },
    };
  }

  return await prisma.inventoryTransaction.findMany({
    where,
    orderBy: { createdAt: "desc" },
    include: {
      product: { select: { name: true, sku: true } },
      batch: { select: { reference: true, status: true } },
    },
  });
}
