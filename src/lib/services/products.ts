import { prisma, ensureDefaultBusiness } from "@/lib/db/prisma";
import { Prisma } from "@prisma/client";
import { createBatch, syncBatchStatus } from "./batches";
import { generateProductSku } from "@/lib/utils";
import { acquireInventoryLocks } from "@/lib/inventory/locking";
import { normalizeStringList } from "./customer-intelligence-core";
import {
  recordAndProcessStockArrival,
  buildStockArrivalIdempotencyKey,
} from "./stock-matching";
import { normalizeProductGender } from "@/lib/storefront/fragrance-taxonomy";
import {
  isFragranceCategory,
  normalizeCategoryName,
} from "@/lib/catalog/product-taxonomy";
import { validateZeroCostConfirmation } from "@/lib/calculations/reporting-engine";
import { logAudit } from "./audit";

export interface CreateProductInput {
  businessId: string;
  name: string;
  barcode?: string | null;
  sku?: string | null;
  description?: string | null;
  category?: string | null;
  brand?: string | null;
  size?: string | null;
  fragranceFamily?: string | null;
  fragranceNotes?: string[] | null;
  concentration?: string | null;
  occasionTags?: string[] | null;
  gender?: string | null;
  longevity?: string | null;
  sillage?: string | null;
  shade?: string | null;
  finish?: string | null;
  imageUrl?: string | null;
  sellingPrice: number;
  defaultCostPrice: number;
  lowStockThreshold?: number | null;
  initialStock?: number | null;
  batchId?: string | null;
  actorId?: string | null;
  isZeroCostConfirmed?: boolean;
  zeroCostConfirmationReason?: string | null;
}

export interface UpdateProductInput {
  id: string;
  businessId: string;
  name?: string | null;
  barcode?: string | null;
  sku?: string | null;
  description?: string | null;
  category?: string | null;
  brand?: string | null;
  size?: string | null;
  fragranceFamily?: string | null;
  fragranceNotes?: string[] | null;
  concentration?: string | null;
  occasionTags?: string[] | null;
  gender?: string | null;
  longevity?: string | null;
  sillage?: string | null;
  shade?: string | null;
  finish?: string | null;
  imageUrl?: string | null;
  sellingPrice?: number | null;
  defaultCostPrice?: number | null;
  lowStockThreshold?: number | null;
  isActive?: boolean | null;
}

function isOptionalBeautyColumnError(err: unknown): boolean {
  const code = (err as { code?: string })?.code;
  const name = (err as { name?: string })?.name;
  const msg = err instanceof Error ? err.message : String(err || "");
  return (
    code === "P2022" ||
    name === "PrismaClientValidationError" ||
    ((msg.includes("Unknown field") ||
      msg.includes("Unknown argument") ||
      msg.includes("does not exist")) &&
      (msg.includes("shade") || msg.includes("finish")))
  );
}

export async function createProduct(input: CreateProductInput) {
  await ensureDefaultBusiness(input.businessId);

  if (!input.name || input.name.trim() === "") {
    throw new Error("Product name is required");
  }
  if (input.sellingPrice < 0 || input.defaultCostPrice < 0) {
    throw new Error("Prices cannot be negative");
  }

  const zeroCostCheck =
    input.initialStock && input.initialStock > 0
      ? validateZeroCostConfirmation({
          unitCost: input.defaultCostPrice,
          isZeroCostConfirmed: input.isZeroCostConfirmed,
          zeroCostConfirmationReason: input.zeroCostConfirmationReason,
        })
      : null;

  const finalSku = input.sku?.trim() || generateProductSku(input.name, input.brand, input.size);

  const normalizedGender =
    input.gender !== undefined ? normalizeProductGender(input.gender) : undefined;
  const normalizedCategory = normalizeCategoryName(input.category);

  const createData: any = {
    businessId: input.businessId,
    name: input.name.trim(),
    barcode: input.barcode?.trim() || null,
    sku: finalSku,
    description: input.description?.trim() || null,
    category: normalizedCategory,
    brand: input.brand?.trim() || null,
    size: input.size?.trim() || null,
    fragranceFamily: input.fragranceFamily?.trim() || null,
    fragranceNotes: normalizeStringList(input.fragranceNotes),
    concentration: input.concentration?.trim() || null,
    occasionTags: normalizeStringList(input.occasionTags),
    imageUrl: input.imageUrl?.trim() || null,
    sellingPrice: new Prisma.Decimal(input.sellingPrice),
    defaultCostPrice: new Prisma.Decimal(input.defaultCostPrice),
    lowStockThreshold: input.lowStockThreshold ?? 3,
  };
  if (normalizedGender !== undefined) createData.gender = normalizedGender;
  if (input.longevity !== undefined) createData.longevity = input.longevity?.trim() || null;
  if (input.sillage !== undefined) createData.sillage = input.sillage?.trim() || null;
  if (input.shade !== undefined) createData.shade = input.shade?.trim() || null;
  if (input.finish !== undefined) createData.finish = input.finish?.trim() || null;

  let product;
  try {
    product = await prisma.product.create({
      data: createData,
    });
  } catch (err) {
    if (!isOptionalBeautyColumnError(err)) throw err;
    const fallbackData = { ...createData };
    delete fallbackData.shade;
    delete fallbackData.finish;
    product = await prisma.product.create({
      data: fallbackData,
    });
  }

  // If user entered initial stock, attach item to that batch (or fallback to latest active batch)
  if (input.initialStock && input.initialStock > 0) {
    let batch = null;
    if (input.batchId) {
      batch = await prisma.batch.findFirst({
        where: { id: input.batchId, businessId: input.businessId, status: "ACTIVE" },
      });
    }

    if (!batch) {
      batch = await prisma.batch.findFirst({
        where: { businessId: input.businessId, status: "ACTIVE" },
        orderBy: { createdAt: "desc" },
      });
    }

    if (!batch) {
      const initialBatchData: any = {
        businessId: input.businessId,
        reference: `BATCH-${new Date().getFullYear()}-01`,
        purchaseDate: new Date(),
        status: "ACTIVE",
        purchaseCost: new Prisma.Decimal(0),
        additionalCosts: new Prisma.Decimal(0),
        totalInvestment: new Prisma.Decimal(0),
        hasCommencedSales: false,
        salesHistoryStatus: "VERIFIED_UNSOLD",
        notes: "Initial inventory batch",
      };

      batch = await prisma.batch.create({
        data: initialBatchData,
      });
    }

    if (batch) {
      const qty = input.initialStock;
      const cost = input.defaultCostPrice;
      const totalCost = Math.round(qty * cost * 100) / 100;

      await prisma.$transaction(async (tx) => {
        await acquireInventoryLocks(tx, { productIds: [product.id], batchIds: [batch.id] });

        const existingItemRef = await tx.batchItem.findFirst({
          where: { batchId: batch.id, productId: product.id },
          select: { id: true },
        });
        if (existingItemRef) {
          await acquireInventoryLocks(tx, { batchItemIds: [existingItemRef.id] });
        }

        const existingItem = existingItemRef
          ? await tx.batchItem.findUnique({ where: { id: existingItemRef.id } })
          : null;

        if (existingItem) {
          const newQtyPurchased = existingItem.quantityPurchased + qty;
          const newQtyRemaining = existingItem.quantityRemaining + qty;
          const newTotalCost = Math.round((existingItem.totalCost.toNumber() + totalCost) * 100) / 100;

          await tx.batchItem.update({
            where: { id: existingItem.id },
            data: {
              quantityPurchased: newQtyPurchased,
              quantityRemaining: newQtyRemaining,
              unitCost: new Prisma.Decimal(cost),
              totalCost: new Prisma.Decimal(newTotalCost),
              ...(zeroCostCheck?.isZeroCostConfirmed
                ? {
                    isZeroCostConfirmed: true,
                    zeroCostConfirmedAt: new Date(),
                    zeroCostConfirmedById: input.actorId || null,
                    zeroCostConfirmationReason: zeroCostCheck.zeroCostConfirmationReason,
                  }
                : {}),
            },
          });
        } else {
          await tx.batchItem.create({
            data: {
              batchId: batch.id,
              productId: product.id,
              quantityPurchased: qty,
              quantityRemaining: qty,
              unitCost: new Prisma.Decimal(cost),
              totalCost: new Prisma.Decimal(totalCost),
              isZeroCostConfirmed: zeroCostCheck?.isZeroCostConfirmed ?? false,
              zeroCostConfirmedAt: zeroCostCheck?.isZeroCostConfirmed ? new Date() : null,
              zeroCostConfirmedById: zeroCostCheck?.isZeroCostConfirmed
                ? input.actorId || null
                : null,
              zeroCostConfirmationReason:
                zeroCostCheck?.zeroCostConfirmationReason ?? null,
            },
          });
        }

        await tx.inventoryTransaction.create({
          data: {
            businessId: input.businessId,
            productId: product.id,
            batchId: batch.id,
            type: "PURCHASE",
            quantity: qty,
            referenceId: batch.id,
            note: `Initial stock added to batch ${batch.reference}`,
          },
        });

        const allItems = await tx.batchItem.findMany({ where: { batchId: batch.id } });
        const newPurchaseCost = allItems.reduce((sum, i) => sum + i.totalCost.toNumber(), 0);
        const newTotalInvestment = Math.round((newPurchaseCost + batch.additionalCosts.toNumber()) * 100) / 100;

        await tx.batch.update({
          where: { id: batch.id },
          data: {
            purchaseCost: new Prisma.Decimal(Math.round(newPurchaseCost * 100) / 100),
            totalInvestment: new Prisma.Decimal(newTotalInvestment),
          },
        });

        await syncBatchStatus(tx, batch.id, { allowReopen: false });
      });

      if (zeroCostCheck?.isZeroCostConfirmed) {
        await logAudit({
          businessId: input.businessId,
          userId: input.actorId || null,
          action: "ZERO_COST_INVENTORY_CONFIRMED",
          entityType: "BATCH_ITEM",
          entityId: `${batch.id}:${product.id}`,
          details: {
            source: "PRODUCT_INITIAL_STOCK",
            batchId: batch.id,
            productId: product.id,
            productName: product.name,
            quantity: qty,
            unitCost: cost,
            reason: zeroCostCheck.zeroCostConfirmationReason,
          },
        }).catch((err) => {
          console.error("Failed to log ZERO_COST_INVENTORY_CONFIRMED audit:", err);
        });
      }

      try {
        await recordAndProcessStockArrival({
          businessId: input.businessId,
          sourceType: "PRODUCT_INITIAL_STOCK",
          sourceId: product.id,
          productId: product.id,
          batchId: batch.id,
          quantityReceived: qty,
          idempotencyKey: buildStockArrivalIdempotencyKey(
            "PRODUCT_INITIAL_STOCK",
            product.id,
            product.id,
            batch.id
          ),
        });
      } catch (err) {
        console.error("[ProductCreate] Non-blocking initial stock arrival matching failed:", err);
      }
    }
  }

  return product;
}


export async function getProducts(businessId: string, search?: string, includeArchived = false) {
  await ensureDefaultBusiness(businessId);

  const where: Prisma.ProductWhereInput = {
    businessId,
    ...(includeArchived ? {} : { isActive: true }),
  };

  if (search && search.trim() !== "") {
    const q = search.trim();
    where.OR = [
      { name: { contains: q, mode: "insensitive" } },
      { barcode: { contains: q, mode: "insensitive" } },
      { sku: { contains: q, mode: "insensitive" } },
      { brand: { contains: q, mode: "insensitive" } },
      { category: { contains: q, mode: "insensitive" } },
      { shade: { contains: q, mode: "insensitive" } },
      { finish: { contains: q, mode: "insensitive" } },
    ];
  }

  let products;
  try {
    products = await prisma.product.findMany({
      where,
      orderBy: { createdAt: "desc" },
      include: {
        batchItems: {
          select: {
            quantityRemaining: true,
            unitCost: true,
            batch: {
              select: {
                status: true,
              },
            },
          },
        },
      },
    });
  } catch (err) {
    if (!isOptionalBeautyColumnError(err)) throw err;
    const fallbackWhere = { ...where };
    if (search && search.trim() !== "") {
      const q = search.trim();
      fallbackWhere.OR = [
        { name: { contains: q, mode: "insensitive" } },
        { barcode: { contains: q, mode: "insensitive" } },
        { sku: { contains: q, mode: "insensitive" } },
        { brand: { contains: q, mode: "insensitive" } },
        { category: { contains: q, mode: "insensitive" } },
      ];
    }
    products = await prisma.product.findMany({
      where: fallbackWhere,
      orderBy: { createdAt: "desc" },
      include: {
        batchItems: {
          select: {
            quantityRemaining: true,
            unitCost: true,
            batch: {
              select: {
                status: true,
              },
            },
          },
        },
      },
    });
  }

  return products.map((p) => {
    const activeBatchItems = p.batchItems.filter(
      (bi) => bi.batch.status === "ACTIVE" && bi.quantityRemaining > 0
    );
    const remainingStock = activeBatchItems.reduce((sum, bi) => sum + bi.quantityRemaining, 0);
    const stockCostValue =
      Math.round(
        activeBatchItems.reduce(
          (sum, bi) => sum + bi.quantityRemaining * bi.unitCost.toNumber(),
          0
        ) * 100
      ) / 100;

    const sellingPriceNum = p.sellingPrice.toNumber();
    const defaultCostPriceNum = p.defaultCostPrice.toNumber();
    const isLowStock = remainingStock <= p.lowStockThreshold;

    return {
      ...p,
      sellingPriceNum,
      defaultCostPriceNum,
      remainingStock,
      stockLevel: remainingStock,
      stockCostValue,
      isLowStock,
    };
  });
}

export async function getProductById(id: string, businessId: string) {
  await ensureDefaultBusiness(businessId);

  const p = await prisma.product.findFirst({
    where: { id, businessId },
    include: {
      batchItems: {
        select: {
          quantityRemaining: true,
          unitCost: true,
          batch: { select: { status: true } },
        },
      },
    },
  });

  if (!p) return null;

  const activeBatchItems = p.batchItems.filter(
    (bi) => bi.batch.status === "ACTIVE" && bi.quantityRemaining > 0
  );
  const remainingStock = activeBatchItems.reduce((sum, bi) => sum + bi.quantityRemaining, 0);
  const stockCostValue =
    Math.round(
      activeBatchItems.reduce(
        (sum, bi) => sum + bi.quantityRemaining * bi.unitCost.toNumber(),
        0
      ) * 100
    ) / 100;

  return {
    ...p,
    sellingPriceNum: p.sellingPrice.toNumber(),
    defaultCostPriceNum: p.defaultCostPrice.toNumber(),
    remainingStock,
    stockLevel: remainingStock,
    stockCostValue,
    isLowStock: remainingStock <= p.lowStockThreshold,
  };
}

export async function getProductByBarcode(barcode: string, businessId: string) {
  await ensureDefaultBusiness(businessId);

  const cleanBarcode = barcode.trim();
  if (!cleanBarcode) return null;

  const p = await prisma.product.findFirst({
    where: {
      businessId,
      barcode: cleanBarcode,
      isActive: true,
    },
    include: {
      batchItems: {
        select: {
          quantityRemaining: true,
          unitCost: true,
          batch: { select: { status: true } },
        },
      },
    },
  });

  if (!p) return null;

  const remainingStock = p.batchItems
    .filter((bi) => bi.batch.status === "ACTIVE")
    .reduce((sum, bi) => sum + bi.quantityRemaining, 0);

  return {
    ...p,
    sellingPriceNum: p.sellingPrice.toNumber(),
    defaultCostPriceNum: p.defaultCostPrice.toNumber(),
    remainingStock,
    isLowStock: remainingStock <= p.lowStockThreshold,
  };
}

export async function updateProduct(input: UpdateProductInput) {
  await ensureDefaultBusiness(input.businessId);

  const data: any = {};
  if (input.name) data.name = input.name.trim();
  if (input.barcode !== undefined) data.barcode = input.barcode?.trim() || null;
  if (input.sku !== undefined) data.sku = input.sku?.trim() || null;
  if (input.description !== undefined) data.description = input.description?.trim() || null;
  if (input.category !== undefined) data.category = normalizeCategoryName(input.category);
  if (input.brand !== undefined) data.brand = input.brand?.trim() || null;
  if (input.size !== undefined) data.size = input.size?.trim() || null;
  if (input.fragranceFamily !== undefined) data.fragranceFamily = input.fragranceFamily?.trim() || null;
  if (input.fragranceNotes !== undefined) data.fragranceNotes = normalizeStringList(input.fragranceNotes);
  if (input.concentration !== undefined) data.concentration = input.concentration?.trim() || null;
  if (input.occasionTags !== undefined) data.occasionTags = normalizeStringList(input.occasionTags);
  if (input.gender !== undefined) data.gender = input.gender ? normalizeProductGender(input.gender) : null;
  if (input.longevity !== undefined) data.longevity = input.longevity?.trim() || null;
  if (input.sillage !== undefined) data.sillage = input.sillage?.trim() || null;
  if (input.shade !== undefined) data.shade = input.shade?.trim() || null;
  if (input.finish !== undefined) data.finish = input.finish?.trim() || null;
  if (input.imageUrl !== undefined) data.imageUrl = input.imageUrl?.trim() || null;
  if (input.sellingPrice !== undefined && input.sellingPrice !== null) {
    data.sellingPrice = new Prisma.Decimal(input.sellingPrice);
  }
  if (input.defaultCostPrice !== undefined && input.defaultCostPrice !== null) {
    data.defaultCostPrice = new Prisma.Decimal(input.defaultCostPrice);
  }
  if (input.lowStockThreshold !== undefined && input.lowStockThreshold !== null) {
    data.lowStockThreshold = input.lowStockThreshold;
  }
  if (input.isActive !== undefined && input.isActive !== null) {
    data.isActive = input.isActive;
  }

  const existing = await prisma.product.findFirst({
    where: { id: input.id, businessId: input.businessId },
  });
  if (!existing) {
    throw new Error("Product not found");
  }

  try {
    return await prisma.product.update({
      where: { id: existing.id },
      data,
    });
  } catch (err) {
    if (!isOptionalBeautyColumnError(err)) throw err;
    const fallbackData = { ...data };
    delete fallbackData.shade;
    delete fallbackData.finish;
    return await prisma.product.update({
      where: { id: existing.id },
      data: fallbackData,
    });
  }
}

export interface BulkUpdateCategoryInput {
  businessId: string;
  productIds: string[];
  category: string;
  clearFragranceFields?: boolean;
  resetDefaultPerfumeSize?: boolean;
}

export async function bulkUpdateProductCategory(input: BulkUpdateCategoryInput) {
  await ensureDefaultBusiness(input.businessId);
  const normalizedCategory = normalizeCategoryName(input.category);
  if (!normalizedCategory) {
    throw new Error("A valid target category is required");
  }

  const uniqueIds = Array.from(
    new Set(input.productIds.map((id) => String(id || "").trim()).filter(Boolean))
  );
  if (uniqueIds.length === 0) {
    throw new Error("Select at least one product to update");
  }

  const isTargetFragrance = isFragranceCategory(normalizedCategory);
  const updateData: Prisma.ProductUpdateManyMutationInput = {
    category: normalizedCategory,
  };

  if (input.clearFragranceFields && !isTargetFragrance) {
    updateData.fragranceFamily = null;
    updateData.concentration = null;
    updateData.longevity = null;
    updateData.sillage = null;
    updateData.gender = null;
  }

  const result = await prisma.$transaction(async (tx) => {
    const updated = await tx.product.updateMany({
      where: {
        businessId: input.businessId,
        id: { in: uniqueIds },
      },
      data: updateData,
    });

    let resetSizeCount = 0;
    if (input.resetDefaultPerfumeSize && !isTargetFragrance) {
      const sizeReset = await tx.product.updateMany({
        where: {
          businessId: input.businessId,
          id: { in: uniqueIds },
          size: "100ml",
        },
        data: { size: null },
      });
      resetSizeCount = sizeReset.count;
    }

    return {
      updatedCount: updated.count,
      resetSizeCount,
      category: normalizedCategory,
    };
  });

  return result;
}

export async function deleteProduct(id: string, businessId: string) {
  await ensureDefaultBusiness(businessId);

  const existing = await prisma.product.findFirst({
    where: { id, businessId },
  });
  if (!existing) {
    throw new Error("Product not found");
  }

  return await prisma.product.update({
    where: { id: existing.id },
    data: { isActive: false },
  });
}

export interface QuickPriceCatalogMeta {
  businessId: string;
  currency: string;
  catalogVersion: number;
  activeCount: number;
  syncedAt: string;
}

export interface QuickPriceProductRecord {
  id: string;
  businessId: string;
  name: string;
  brand: string | null;
  size: string | null;
  concentration: string | null;
  shade?: string | null;
  finish?: string | null;
  category: string | null;
  sku: string | null;
  barcode: string | null;
  imageUrl: string | null;
  sellingPrice: number;
  remainingStock: number;
  lowStockThreshold: number;
  isLowStock: boolean;
  isActive: boolean;
  updatedAt: Date;
}

/**
 * Computes lightweight version metadata for conditional Quick Price synchronization.
 */
export async function getQuickPriceCatalogMeta(businessId: string): Promise<QuickPriceCatalogMeta> {
  await ensureDefaultBusiness(businessId);

  const [business, lastProduct, activeCount, lastBatch, lastBatchItem, lastInvTxn] = await Promise.all([
    prisma.business.findUnique({
      where: { id: businessId },
      select: {
        currency: true,
        updatedAt: true,
        settings: {
          select: {
            currency: true,
            updatedAt: true,
          },
        },
      },
    }),
    prisma.product.findFirst({
      where: { businessId },
      orderBy: { updatedAt: "desc" },
      select: { updatedAt: true },
    }),
    prisma.product.count({
      where: { businessId, isActive: true },
    }),
    prisma.batch.findFirst({
      where: { businessId },
      orderBy: { updatedAt: "desc" },
      select: { updatedAt: true },
    }),
    prisma.batchItem.findFirst({
      where: { batch: { businessId } },
      orderBy: { updatedAt: "desc" },
      select: { updatedAt: true },
    }),
    prisma.inventoryTransaction.findFirst({
      where: { businessId },
      orderBy: { createdAt: "desc" },
      select: { createdAt: true },
    }),
  ]);

  const timestamps = [
    business?.updatedAt,
    business?.settings?.updatedAt,
    lastProduct?.updatedAt,
    lastBatch?.updatedAt,
    lastBatchItem?.updatedAt,
    lastInvTxn?.createdAt,
  ]
    .filter((d): d is Date => d instanceof Date)
    .map((d) => d.getTime());

  const catalogVersion = timestamps.length > 0 ? Math.max(...timestamps) : 0;
  const currency = business?.settings?.currency || business?.currency || "GHS";

  return {
    businessId,
    currency,
    catalogVersion,
    activeCount,
    syncedAt: new Date().toISOString(),
  };
}

/**
 * Returns strictly minimized active product records for Quick Price Lookup.
 * Deliberately excludes wholesale cost prices, inventory valuation, and cost history.
 */
export async function getQuickPriceProducts(
  businessId: string,
  search?: string
): Promise<QuickPriceProductRecord[]> {
  const products = await getProducts(businessId, search, false);

  return products.map((p) => ({
    id: p.id,
    businessId: p.businessId,
    name: p.name,
    brand: p.brand ?? null,
    size: p.size ?? null,
    concentration: p.concentration ?? null,
    shade: (p as any).shade ?? null,
    finish: (p as any).finish ?? null,
    category: p.category ?? null,
    sku: p.sku ?? null,
    barcode: p.barcode ?? null,
    imageUrl: p.imageUrl ?? null,
    sellingPrice: p.sellingPriceNum,
    remainingStock: p.remainingStock,
    lowStockThreshold: p.lowStockThreshold,
    isLowStock: p.isLowStock,
    isActive: p.isActive,
    updatedAt: p.updatedAt,
  }));
}
