import { NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { Prisma } from "@prisma/client";
import { serializePlainObject } from "@/lib/utils";
import { requireAuth } from "@/lib/auth/session";
import { logAudit } from "@/lib/services/audit";
import { acquireInventoryLocks } from "@/lib/inventory/locking";
import {
  recordAndProcessStockArrival,
  buildStockArrivalIdempotencyKey,
} from "@/lib/services/stock-matching";
import { validateZeroCostConfirmation } from "@/lib/calculations/reporting-engine";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { auth, errorResponse } = await requireAuth(request, { allowedRoles: ["OWNER"] });
    if (errorResponse) return errorResponse;

    const businessId = auth!.businessId;

    const { id: batchId } = await params;
    if (!batchId || !batchId.trim()) {
      return NextResponse.json({ success: false, error: "Batch ID is required" }, { status: 400 });
    }

    const body = await request.json();
    if (!body || typeof body !== "object") {
      return NextResponse.json({ success: false, error: "Invalid JSON payload" }, { status: 400 });
    }

    const { productId, quantityPurchased, unitCost } = body;

    if (!productId || typeof productId !== "string" || !productId.trim()) {
      return NextResponse.json({ success: false, error: "Product ID is required" }, { status: 400 });
    }

    const qty = parseInt(quantityPurchased, 10);
    if (isNaN(qty) || qty <= 0) {
      return NextResponse.json({ success: false, error: "Quantity purchased must be a positive integer (> 0)" }, { status: 400 });
    }

    const cost = parseFloat(unitCost);
    if (isNaN(cost) || cost < 0) {
      return NextResponse.json({ success: false, error: "Unit cost must be a non-negative number (>= 0)" }, { status: 400 });
    }

    const zeroCostCheck = validateZeroCostConfirmation({
      unitCost: cost,
      isZeroCostConfirmed: body.isZeroCostConfirmed === true,
      zeroCostConfirmationReason:
        typeof body.zeroCostConfirmationReason === "string"
          ? body.zeroCostConfirmationReason
          : null,
    });

    // Verify batch belongs to this business and is ACTIVE
    const batch = await prisma.batch.findFirst({
      where: { id: batchId.trim(), businessId },
    });

    if (!batch) {
      return NextResponse.json({ success: false, error: "Batch not found" }, { status: 404 });
    }

    if (batch.status !== "ACTIVE") {
      return NextResponse.json({ success: false, error: "Cannot add items to a completed or closed batch" }, { status: 400 });
    }

    const totalCost = Math.round(qty * cost * 100) / 100;

    // Acquire Product ASC -> Batch ASC -> BatchItem ASC inside one atomic transaction
    const { batchItem, purchaseTxnId } = await prisma.$transaction(async (tx) => {
      await acquireInventoryLocks(tx, { productIds: [productId.trim()], batchIds: [batch.id] });

      // Re-validate batch status inside the locked transaction to eliminate TOCTOU races
      const lockedBatch = await tx.batch.findFirst({
        where: { id: batch.id, businessId },
        select: { id: true, status: true },
      });
      if (!lockedBatch || lockedBatch.status !== "ACTIVE") {
        throw new Error("Cannot add items to a completed or closed batch");
      }

      const existingItemRef = await tx.batchItem.findFirst({
        where: { batchId: batch.id, productId: productId.trim() },
        select: { id: true },
      });
      if (existingItemRef) {
        await acquireInventoryLocks(tx, { batchItemIds: [existingItemRef.id] });
      }

      const existingItem = existingItemRef
        ? await tx.batchItem.findUnique({ where: { id: existingItemRef.id } })
        : null;

      if (existingItem) {
        // Increment the existing line using weighted-average unit cost for remaining stock
        const newQtyPurchased = existingItem.quantityPurchased + qty;
        const newQtyRemaining = existingItem.quantityRemaining + qty;
        const newTotalCost = Math.round((existingItem.totalCost.toNumber() + totalCost) * 100) / 100;
        const remainingOldCost = existingItem.quantityRemaining * existingItem.unitCost.toNumber();
        const weightedUnitCost =
          newQtyRemaining > 0
            ? Math.round(((remainingOldCost + totalCost) / newQtyRemaining) * 100) / 100
            : cost;

        const updated = await tx.batchItem.update({
          where: { id: existingItem.id },
          data: {
            quantityPurchased: newQtyPurchased,
            quantityRemaining: newQtyRemaining,
            unitCost: new Prisma.Decimal(weightedUnitCost),
            totalCost: new Prisma.Decimal(newTotalCost),
            ...(weightedUnitCost === 0 && zeroCostCheck.isZeroCostConfirmed
              ? {
                  isZeroCostConfirmed: true,
                  zeroCostConfirmedAt: new Date(),
                  zeroCostConfirmedById: auth!.user.id,
                  zeroCostConfirmationReason: zeroCostCheck.zeroCostConfirmationReason,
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
          include: { product: true },
        });

        const invTxn = await tx.inventoryTransaction.create({
          data: {
            businessId,
            productId: productId.trim(),
            batchId: batch.id,
            type: "PURCHASE",
            quantity: qty,
            referenceId: batch.id,
            note: `Added to batch ${batch.reference}`,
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

        await tx.product.updateMany({
          where: { id: productId.trim(), businessId, isActive: false },
          data: { isActive: true },
        });

        return { batchItem: updated, purchaseTxnId: invTxn.id };
      }

      const created = await tx.batchItem.create({
        data: {
          batchId: batch.id,
          productId: productId.trim(),
          quantityPurchased: qty,
          quantityRemaining: qty,
          unitCost: new Prisma.Decimal(cost),
          totalCost: new Prisma.Decimal(totalCost),
          isZeroCostConfirmed: zeroCostCheck.isZeroCostConfirmed,
          zeroCostConfirmedAt: zeroCostCheck.isZeroCostConfirmed ? new Date() : null,
          zeroCostConfirmedById: zeroCostCheck.isZeroCostConfirmed ? auth!.user.id : null,
          zeroCostConfirmationReason: zeroCostCheck.zeroCostConfirmationReason,
        },
        include: { product: true },
      });

      const invTxn = await tx.inventoryTransaction.create({
        data: {
          businessId,
          productId: productId.trim(),
          batchId: batch.id,
          type: "PURCHASE",
          quantity: qty,
          referenceId: batch.id,
          note: `Added to batch ${batch.reference}`,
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

      await tx.product.updateMany({
        where: { id: productId.trim(), businessId, isActive: false },
        data: { isActive: true },
      });

      return { batchItem: created, purchaseTxnId: invTxn.id };
    });

    await logAudit({
      businessId,
      userId: auth!.user.id,
      action: "BATCH_ITEM_ADDED",
      entityType: "BATCH",
      entityId: batch.id,
      details: {
        productId: productId.trim(),
        quantityPurchased: qty,
        unitCost: cost,
        isZeroCostConfirmed: zeroCostCheck.isZeroCostConfirmed,
        zeroCostConfirmationReason: zeroCostCheck.zeroCostConfirmationReason,
      },
    });

    if (zeroCostCheck.isZeroCostConfirmed) {
      await logAudit({
        businessId,
        userId: auth!.user.id,
        action: "ZERO_COST_INVENTORY_CONFIRMED",
        entityType: "BATCH_ITEM",
        entityId: batchItem.id,
        details: {
          source: "BATCH_ITEM_ADD",
          batchId: batch.id,
          productId: productId.trim(),
          quantityPurchased: qty,
          unitCost: cost,
          reason: zeroCostCheck.zeroCostConfirmationReason,
        },
      });
    }

    try {
      await recordAndProcessStockArrival({
        businessId,
        sourceType: "BATCH_ITEM_ADD",
        sourceId: batch.id,
        productId: productId.trim(),
        batchId: batch.id,
        quantityReceived: qty,
        idempotencyKey: buildStockArrivalIdempotencyKey(
          "BATCH_ITEM_ADD",
          batch.id,
          productId.trim(),
          purchaseTxnId
        ),
      });
    } catch (err) {
      console.error("[BatchItemAdd] Non-blocking stock arrival matching failed:", err);
    }

    return NextResponse.json({ success: true, data: serializePlainObject(batchItem) });
  } catch (error: any) {
    console.error("POST /api/batches/[id]/items error:", error);
    return NextResponse.json({ success: false, error: error.message || "Failed to add item to batch" }, { status: 400 });
  }
}
