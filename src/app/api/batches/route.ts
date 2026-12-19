import { NextResponse } from "next/server";
import { createBatch, getBatches } from "@/lib/services/batches";
import { serializePlainObject } from "@/lib/utils";
import { requireAuth } from "@/lib/auth/session";
import { logAudit } from "@/lib/services/audit";

export async function GET(request: Request) {
  try {
    const { auth, errorResponse } = await requireAuth(request, { allowedRoles: ["OWNER"] });
    if (errorResponse) return errorResponse;

    const { searchParams } = new URL(request.url);
    const status = searchParams.get("status") as any;
    const batches = await getBatches(auth!.businessId, status || "ALL");
    return NextResponse.json({ success: true, data: serializePlainObject(batches) });
  } catch (error: any) {
    console.error("GET /api/batches error:", error);
    return NextResponse.json({ success: false, error: error.message || "Failed to fetch batches" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const { auth, errorResponse } = await requireAuth(request, { allowedRoles: ["OWNER"] });
    if (errorResponse) return errorResponse;

    const body = await request.json();

    if (!body || typeof body !== "object") {
      return NextResponse.json({ success: false, error: "Invalid JSON payload" }, { status: 400 });
    }

    if (!body.reference || typeof body.reference !== "string" || !body.reference.trim()) {
      return NextResponse.json({ success: false, error: "Batch reference code is required" }, { status: 400 });
    }

    let additionalCosts = 0;
    if (body.additionalCosts !== undefined && body.additionalCosts !== null) {
      additionalCosts = parseFloat(body.additionalCosts);
      if (isNaN(additionalCosts) || additionalCosts < 0) {
        return NextResponse.json({ success: false, error: "Additional costs must be a valid non-negative number" }, { status: 400 });
      }
    }

    let purchaseDate = new Date();
    if (body.purchaseDate) {
      const parsedDate = new Date(body.purchaseDate);
      if (!isNaN(parsedDate.getTime())) {
        purchaseDate = parsedDate;
      }
    }

    const items: Array<{
      productId: string;
      quantityPurchased: number;
      unitCost: number;
      isZeroCostConfirmed?: boolean;
      zeroCostConfirmationReason?: string | null;
    }> = [];
    if (Array.isArray(body.items)) {
      for (let index = 0; index < body.items.length; index++) {
        const item = body.items[index];
        if (!item.productId || typeof item.productId !== "string") {
          return NextResponse.json({ success: false, error: `Item at position ${index + 1} must have a valid productId` }, { status: 400 });
        }
        const qty = parseInt(item.quantityPurchased, 10);
        if (isNaN(qty) || qty <= 0) {
          return NextResponse.json({ success: false, error: `Item at position ${index + 1} quantity must be a positive integer` }, { status: 400 });
        }
        const unitCost = parseFloat(item.unitCost);
        if (isNaN(unitCost) || unitCost < 0) {
          return NextResponse.json({ success: false, error: `Item at position ${index + 1} unit cost must be a non-negative number` }, { status: 400 });
        }
        items.push({
          productId: item.productId.trim(),
          quantityPurchased: qty,
          unitCost,
          isZeroCostConfirmed: item.isZeroCostConfirmed === true,
          zeroCostConfirmationReason:
            typeof item.zeroCostConfirmationReason === "string"
              ? item.zeroCostConfirmationReason
              : null,
        });
      }
    }

    const batch = await createBatch({
      businessId: auth!.businessId,
      supplierId: body.supplierId ? String(body.supplierId).trim() : undefined,
      reference: body.reference.trim(),
      purchaseDate,
      additionalCosts,
      notes: body.notes ? String(body.notes).trim() : undefined,
      actorId: auth!.user.id,
      items,
    });

    await logAudit({
      businessId: auth!.businessId,
      userId: auth!.user.id,
      action: "BATCH_CREATED",
      entityType: "BATCH",
      entityId: batch.id,
      details: { reference: batch.reference, itemsCount: items.length },
    });

    return NextResponse.json({ success: true, data: serializePlainObject(batch) });
  } catch (error: any) {
    console.error("POST /api/batches error:", error);
    return NextResponse.json({ success: false, error: error.message || "Failed to create batch" }, { status: 400 });
  }
}
