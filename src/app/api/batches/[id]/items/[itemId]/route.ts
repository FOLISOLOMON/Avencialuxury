import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/session";
import { serializePlainObject } from "@/lib/utils";
import { updateBatchItem } from "@/lib/services/batches";
import { logAudit } from "@/lib/services/audit";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string; itemId: string }> }
) {
  try {
    const { auth, errorResponse } = await requireAuth(request, { allowedRoles: ["OWNER"] });
    if (errorResponse) return errorResponse;

    const { id: batchId, itemId } = await context.params;
    if (!batchId?.trim() || !itemId?.trim()) {
      return NextResponse.json(
        { success: false, error: "Batch ID and Batch Item ID are required" },
        { status: 400 }
      );
    }

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json({ success: false, error: "Invalid JSON payload" }, { status: 400 });
    }

    const quantityPurchased = Number(body.quantityPurchased);
    if (!Number.isInteger(quantityPurchased) || quantityPurchased < 1) {
      return NextResponse.json(
        { success: false, error: "Quantity purchased must be a positive whole number (>= 1)" },
        { status: 400 }
      );
    }

    let unitCost: number | undefined = undefined;
    if (body.unitCost !== undefined && body.unitCost !== null && body.unitCost !== "") {
      unitCost = Number(body.unitCost);
      if (!Number.isFinite(unitCost) || unitCost < 0) {
        return NextResponse.json(
          { success: false, error: "Unit cost must be a valid non-negative number" },
          { status: 400 }
        );
      }
    }

    const reason = typeof body.reason === "string" ? body.reason.trim() : null;
    const isZeroCostConfirmed = body.isZeroCostConfirmed === true;
    const zeroCostConfirmationReason =
      typeof body.zeroCostConfirmationReason === "string"
        ? body.zeroCostConfirmationReason.trim()
        : null;

    const result = await updateBatchItem({
      businessId: auth!.businessId,
      batchId: batchId.trim(),
      batchItemId: itemId.trim(),
      quantityPurchased,
      unitCost,
      isZeroCostConfirmed,
      zeroCostConfirmationReason,
      reason,
      actorId: auth!.user.id,
    });

    await logAudit({
      businessId: auth!.businessId,
      userId: auth!.user.id,
      action: "BATCH_ITEM_UPDATED",
      entityType: "BATCH_ITEM",
      entityId: itemId.trim(),
      details: {
        batchId: batchId.trim(),
        productId: result.batchItem.productId,
        previousQuantityPurchased: result.previous.quantityPurchased,
        newQuantityPurchased: result.batchItem.quantityPurchased,
        previousQuantityRemaining: result.previous.quantityRemaining,
        newQuantityRemaining: result.batchItem.quantityRemaining,
        previousUnitCost: result.previous.unitCost,
        newUnitCost: Number(result.batchItem.unitCost),
        reason,
      },
    });

    return NextResponse.json({ success: true, data: serializePlainObject(result) });
  } catch (error: any) {
    console.error("PATCH /api/batches/[id]/items/[itemId] error:", error);
    return NextResponse.json(
      { success: false, error: error?.message || "Failed to update batch item" },
      { status: 400 }
    );
  }
}
