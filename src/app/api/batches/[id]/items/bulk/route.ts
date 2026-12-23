import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { requireAuth } from "@/lib/auth/session";
import { logAudit } from "@/lib/services/audit";
import { acquireInventoryLocks, sortDeterministicIds } from "@/lib/inventory/locking";
import {
  recordAndProcessStockArrival,
  buildStockArrivalIdempotencyKey,
} from "@/lib/services/stock-matching";
import { validateZeroCostConfirmation } from "@/lib/calculations/reporting-engine";
import { generateProductSku, serializePlainObject } from "@/lib/utils";
import { normalizeCategoryName } from "@/lib/catalog/product-taxonomy";

const ExistingLineSchema = z.object({
  mode: z.literal("existing"),
  productId: z.string().trim().min(1, "Product is required"),
  quantityPurchased: z.coerce.number().int().positive("Quantity must be at least 1"),
  unitCost: z.coerce.number().min(0, "Unit cost cannot be negative"),
  isZeroCostConfirmed: z.boolean().optional(),
  zeroCostConfirmationReason: z.string().max(250).optional().nullable(),
});

const NewLineSchema = z.object({
  mode: z.literal("new"),
  name: z.string().trim().min(1, "Product name is required").max(160),
  brand: z.string().trim().max(100).optional().nullable(),
  category: z.string().trim().min(1, "Category is required").max(80),
  size: z.string().trim().max(40).optional().nullable(),
  shade: z.string().trim().max(80).optional().nullable(),
  finish: z.string().trim().max(60).optional().nullable(),
  sku: z.string().trim().max(80).optional().nullable(),
  barcode: z.string().trim().max(80).optional().nullable(),
  sellingPrice: z.coerce.number().positive("Selling price must be greater than 0"),
  quantityPurchased: z.coerce.number().int().positive("Quantity must be at least 1"),
  unitCost: z.coerce.number().min(0, "Unit cost cannot be negative"),
  isZeroCostConfirmed: z.boolean().optional(),
  zeroCostConfirmationReason: z.string().max(250).optional().nullable(),
});

const BulkBatchItemsSchema = z.object({
  lines: z
    .array(z.discriminatedUnion("mode", [ExistingLineSchema, NewLineSchema]))
    .min(1, "Add at least one item line")
    .max(100, "Maximum 100 lines per bulk submission"),
});

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { auth, errorResponse } = await requireAuth(request, {
      allowedRoles: ["OWNER"],
    });
    if (errorResponse) return errorResponse;

    const businessId = auth!.businessId;
    const { id: batchId } = await params;
    if (!batchId || !batchId.trim()) {
      return NextResponse.json(
        { success: false, error: "Batch ID is required" },
        { status: 400 }
      );
    }

    const body = await request.json();
    const parsed = BulkBatchItemsSchema.safeParse(body);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      const lineIdx =
        typeof issue?.path?.[1] === "number" ? issue.path[1] + 1 : null;
      const msg = lineIdx
        ? `Row ${lineIdx}: ${issue.message}`
        : issue?.message || "Invalid bulk batch items payload";
      return NextResponse.json({ success: false, error: msg }, { status: 400 });
    }

    // Validate zero-cost confirmations across every row before starting the transaction
    const validatedLines = parsed.data.lines.map((line, index) => {
      try {
        const zc = validateZeroCostConfirmation({
          unitCost: line.unitCost,
          isZeroCostConfirmed: line.isZeroCostConfirmed === true,
          zeroCostConfirmationReason: line.zeroCostConfirmationReason ?? null,
        });
        return { line, zeroCost: zc, rowNumber: index + 1 };
      } catch (err: any) {
        throw new Error(`Row ${index + 1}: ${err?.message || "Invalid unit cost"}`);
      }
    });

    const batchCheck = await prisma.batch.findFirst({
      where: { id: batchId.trim(), businessId },
      select: { id: true, status: true, reference: true },
    });
    if (!batchCheck) {
      return NextResponse.json(
        { success: false, error: "Batch not found" },
        { status: 404 }
      );
    }
    if (batchCheck.status !== "ACTIVE") {
      return NextResponse.json(
        {
          success: false,
          error: "Cannot add items to a completed or closed batch",
        },
        { status: 400 }
      );
    }

    const existingProductIds = sortDeterministicIds(
      validatedLines
        .filter((v) => v.line.mode === "existing")
        .map((v) => (v.line as z.infer<typeof ExistingLineSchema>).productId)
    );

    if (existingProductIds.length > 0) {
      const foundProducts = await prisma.product.findMany({
        where: { businessId, id: { in: existingProductIds } },
        select: { id: true },
      });
      const foundSet = new Set(foundProducts.map((p) => p.id));
      for (const v of validatedLines) {
        if (v.line.mode === "existing" && !foundSet.has(v.line.productId)) {
          return NextResponse.json(
            {
              success: false,
              error: `Row ${v.rowNumber}: Selected product was not found in this business.`,
            },
            { status: 400 }
          );
        }
      }
    }

    const txResult = await prisma.$transaction(
      async (tx) => {
        // Acquire canonical inventory locks: Product ASC -> Batch ASC -> BatchItem ASC
        await acquireInventoryLocks(tx, {
          productIds: existingProductIds,
          batchIds: [batchCheck.id],
        });

        const lockedBatch = await tx.batch.findFirst({
          where: { id: batchCheck.id, businessId },
        });
        if (!lockedBatch || lockedBatch.status !== "ACTIVE") {
          throw new Error("Cannot add items to a completed or closed batch");
        }

        const existingItemsRefs =
          existingProductIds.length > 0
            ? await tx.batchItem.findMany({
                where: {
                  batchId: lockedBatch.id,
                  productId: { in: existingProductIds },
                },
                select: { id: true, productId: true },
              })
            : [];

        if (existingItemsRefs.length > 0) {
          await acquireInventoryLocks(tx, {
            batchItemIds: sortDeterministicIds(existingItemsRefs.map((r) => r.id)),
          });
        }

        const createdProducts: Array<{ id: string; name: string; category: string | null }> = [];
        const arrivalEvents: Array<{
          productId: string;
          quantity: number;
          purchaseTxnId: string;
        }> = [];
        const zeroCostAuditItems: Array<{
          batchItemId: string;
          productId: string;
          quantity: number;
          reason: string | null;
        }> = [];

        const batchItemByProductId = new Map<string, any>();
        if (existingItemsRefs.length > 0) {
          const loaded = await tx.batchItem.findMany({
            where: { id: { in: existingItemsRefs.map((r) => r.id) } },
          });
          for (const bi of loaded) {
            batchItemByProductId.set(bi.productId, bi);
          }
        }

        let processedCount = 0;

        for (const entry of validatedLines) {
          const { line, zeroCost } = entry;
          let targetProductId: string;

          if (line.mode === "new") {
            const normalizedCategory = normalizeCategoryName(line.category);
            const sku =
              line.sku?.trim() ||
              generateProductSku(
                line.name,
                line.brand || undefined,
                line.shade || line.size || undefined
              );

            const createdProduct = await tx.product.create({
              data: {
                businessId,
                name: line.name.trim(),
                brand: line.brand?.trim() || null,
                category: normalizedCategory,
                size: line.size?.trim() || null,
                shade: line.shade?.trim() || null,
                finish: line.finish?.trim() || null,
                sku,
                barcode: line.barcode?.trim() || null,
                sellingPrice: new Prisma.Decimal(line.sellingPrice),
                defaultCostPrice: new Prisma.Decimal(line.unitCost),
                lowStockThreshold: 3,
                isActive: true,
              },
            });
            targetProductId = createdProduct.id;
            createdProducts.push({
              id: createdProduct.id,
              name: createdProduct.name,
              category: createdProduct.category,
            });
          } else {
            targetProductId = line.productId;
          }

          const qty = line.quantityPurchased;
          const cost = line.unitCost;
          const lineTotalCost = Math.round(qty * cost * 100) / 100;
          const existingItem = batchItemByProductId.get(targetProductId) || null;
          let savedBatchItem: any;

          if (existingItem) {
            const newQtyPurchased = existingItem.quantityPurchased + qty;
            const newQtyRemaining = existingItem.quantityRemaining + qty;
            const newTotalCost =
              Math.round((existingItem.totalCost.toNumber() + lineTotalCost) * 100) / 100;
            const remainingOldCost =
              existingItem.quantityRemaining * existingItem.unitCost.toNumber();
            const weightedUnitCost =
              newQtyRemaining > 0
                ? Math.round(((remainingOldCost + lineTotalCost) / newQtyRemaining) * 100) / 100
                : cost;

            savedBatchItem = await tx.batchItem.update({
              where: { id: existingItem.id },
              data: {
                quantityPurchased: newQtyPurchased,
                quantityRemaining: newQtyRemaining,
                unitCost: new Prisma.Decimal(weightedUnitCost),
                totalCost: new Prisma.Decimal(newTotalCost),
                ...(weightedUnitCost === 0 && zeroCost.isZeroCostConfirmed
                  ? {
                      isZeroCostConfirmed: true,
                      zeroCostConfirmedAt: new Date(),
                      zeroCostConfirmedById: auth!.user.id,
                      zeroCostConfirmationReason: zeroCost.zeroCostConfirmationReason,
                    }
                  : weightedUnitCost > 0 && existingItem.isZeroCostConfirmed
                  ? {
                      isZeroCostConfirmed: false,
                      zeroCostConfirmedAt: null,
                      zeroCostConfirmedById: null,
                      zeroCostConfirmationReason: null,
                    }
                  : {}),
              },
            });
          } else {
            savedBatchItem = await tx.batchItem.create({
              data: {
                batchId: lockedBatch.id,
                productId: targetProductId,
                quantityPurchased: qty,
                quantityRemaining: qty,
                unitCost: new Prisma.Decimal(cost),
                totalCost: new Prisma.Decimal(lineTotalCost),
                isZeroCostConfirmed: zeroCost.isZeroCostConfirmed,
                zeroCostConfirmedAt: zeroCost.isZeroCostConfirmed ? new Date() : null,
                zeroCostConfirmedById: zeroCost.isZeroCostConfirmed
                  ? auth!.user.id
                  : null,
                zeroCostConfirmationReason: zeroCost.zeroCostConfirmationReason,
              },
            });
          }

          batchItemByProductId.set(targetProductId, savedBatchItem);

          const invTxn = await tx.inventoryTransaction.create({
            data: {
              businessId,
              productId: targetProductId,
              batchId: lockedBatch.id,
              type: "PURCHASE",
              quantity: qty,
              referenceId: lockedBatch.id,
              note: `Bulk added to batch ${lockedBatch.reference}`,
            },
          });

          if (line.mode === "existing") {
            await tx.product.updateMany({
              where: { id: targetProductId, businessId, isActive: false },
              data: { isActive: true },
            });
          }

          if (zeroCost.isZeroCostConfirmed) {
            zeroCostAuditItems.push({
              batchItemId: savedBatchItem.id,
              productId: targetProductId,
              quantity: qty,
              reason: zeroCost.zeroCostConfirmationReason,
            });
          }

          arrivalEvents.push({
            productId: targetProductId,
            quantity: qty,
            purchaseTxnId: invTxn.id,
          });
          processedCount += 1;
        }

        const allItems = await tx.batchItem.findMany({
          where: { batchId: lockedBatch.id },
        });
        const newPurchaseCost = allItems.reduce(
          (sum, i) => sum + i.totalCost.toNumber(),
          0
        );
        const roundedPurchaseCost = Math.round(newPurchaseCost * 100) / 100;
        const newTotalInvestment =
          Math.round((roundedPurchaseCost + lockedBatch.additionalCosts.toNumber()) * 100) /
          100;

        const updatedBatch = await tx.batch.update({
          where: { id: lockedBatch.id },
          data: {
            purchaseCost: new Prisma.Decimal(roundedPurchaseCost),
            totalInvestment: new Prisma.Decimal(newTotalInvestment),
          },
          include: {
            batchItems: {
              include: { product: true },
            },
          },
        });

        return {
          processedCount,
          createdProducts,
          arrivalEvents,
          zeroCostAuditItems,
          batch: updatedBatch,
        };
      },
      { maxWait: 10000, timeout: 30000 }
    );

    await logAudit({
      businessId,
      userId: auth!.user.id,
      action: "BATCH_ITEMS_BULK_ADDED",
      entityType: "BATCH",
      entityId: batchCheck.id,
      details: {
        processedCount: txResult.processedCount,
        newProductsCreated: txResult.createdProducts.length,
        reference: batchCheck.reference,
      },
    });

    for (const zc of txResult.zeroCostAuditItems) {
      await logAudit({
        businessId,
        userId: auth!.user.id,
        action: "ZERO_COST_INVENTORY_CONFIRMED",
        entityType: "BATCH_ITEM",
        entityId: zc.batchItemId,
        details: {
          source: "BATCH_ITEM_BULK_ADD",
          batchId: batchCheck.id,
          productId: zc.productId,
          quantityPurchased: zc.quantity,
          unitCost: 0,
          reason: zc.reason,
        },
      }).catch(() => {});
    }

    for (const ev of txResult.arrivalEvents) {
      try {
        await recordAndProcessStockArrival({
          businessId,
          sourceType: "BATCH_ITEM_ADD",
          sourceId: batchCheck.id,
          productId: ev.productId,
          batchId: batchCheck.id,
          quantityReceived: ev.quantity,
          idempotencyKey: buildStockArrivalIdempotencyKey(
            "BATCH_ITEM_ADD",
            batchCheck.id,
            ev.productId,
            ev.purchaseTxnId
          ),
        });
      } catch (err) {
        console.error(
          "[BatchItemBulkAdd] Non-blocking stock arrival matching failed:",
          err
        );
      }
    }

    return NextResponse.json({
      success: true,
      data: serializePlainObject({
        processedCount: txResult.processedCount,
        createdProductsCount: txResult.createdProducts.length,
        batch: txResult.batch,
      }),
    });
  } catch (error: any) {
    console.error("POST /api/batches/[id]/items/bulk error:", error);
    return NextResponse.json(
      {
        success: false,
        error: error?.message || "Failed to add bulk items to batch",
      },
      { status: 400 }
    );
  }
}
