import { NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { serializePlainObject } from "@/lib/utils";
import { requireAuth } from "@/lib/auth/session";
import { logAudit } from "@/lib/services/audit";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { auth, errorResponse } = await requireAuth(request, { allowedRoles: ["OWNER"] });
    if (errorResponse) return errorResponse;

    const { id } = await params;
    if (!id || !id.trim()) {
      return NextResponse.json({ success: false, error: "Batch ID is required" }, { status: 400 });
    }

    const batch = await prisma.batch.findFirst({
      where: { id: id.trim(), businessId: auth!.businessId },
      include: {
        supplier: true,
        batchItems: {
          include: {
            product: {
              select: {
                id: true,
                name: true,
                sku: true,
                barcode: true,
                brand: true,
                size: true,
                category: true,
                sellingPrice: true,
                defaultCostPrice: true,
              },
            },
          },
          orderBy: { createdAt: "asc" },
        },
      },
    });

    if (!batch) {
      return NextResponse.json({ success: false, error: "Batch not found" }, { status: 404 });
    }

    return NextResponse.json({ success: true, data: serializePlainObject(batch) });
  } catch (error: any) {
    console.error("GET /api/batches/[id] error:", error);
    return NextResponse.json({ success: false, error: error.message || "Failed to fetch batch details" }, { status: 500 });
  }
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { auth, errorResponse } = await requireAuth(request, { allowedRoles: ["OWNER"] });
    if (errorResponse) return errorResponse;

    const { id } = await params;
    if (!id || !id.trim()) {
      return NextResponse.json({ success: false, error: "Batch ID is required" }, { status: 400 });
    }

    const body = await request.json();
    const { additionalCosts, notes, supplierId } = body;

    const existing = await prisma.batch.findFirst({
      where: { id: id.trim(), businessId: auth!.businessId },
    });
    if (!existing) {
      return NextResponse.json({ success: false, error: "Batch not found" }, { status: 404 });
    }

    const existingShipmentItemId = (existing as any).shipmentItemId;
    if (additionalCosts !== undefined && existingShipmentItemId !== null && existingShipmentItemId !== undefined) {
      return NextResponse.json(
        {
          success: false,
          error:
            "ERR_SHIPMENT_BATCH_COST_LOCKED: Shipment-linked batch additionalCosts cannot be modified via legacy PATCH /api/batches/[id]; use landed-cost classification and allocation.",
        },
        { status: 409 }
      );
    }

    if (additionalCosts !== undefined && (isNaN(Number(additionalCosts)) || Number(additionalCosts) < 0)) {
      return NextResponse.json({ success: false, error: "Additional costs must be a non-negative number" }, { status: 400 });
    }

    const updatedCost = additionalCosts !== undefined ? Math.round(Number(additionalCosts) * 100) / 100 : Number(existing.additionalCosts);
    const newTotalInvestment = Math.round((Number(existing.purchaseCost) + updatedCost) * 100) / 100;

    const updated = await prisma.batch.update({
      where: { id: existing.id },
      data: {
        additionalCosts: updatedCost,
        totalInvestment: newTotalInvestment,
        notes: notes !== undefined ? notes : existing.notes,
        supplierId: supplierId !== undefined ? (supplierId ? String(supplierId).trim() : null) : existing.supplierId,
      },
      include: {
        supplier: true,
      },
    });

    await logAudit({
      businessId: auth!.businessId,
      userId: auth!.user.id,
      action: "BATCH_UPDATED",
      entityType: "BATCH",
      entityId: existing.id,
      details: { additionalCosts: updatedCost, totalInvestment: newTotalInvestment },
    });

    return NextResponse.json({ success: true, data: serializePlainObject(updated) });
  } catch (error: any) {
    console.error("PATCH /api/batches/[id] error:", error);
    return NextResponse.json({ success: false, error: error.message || "Failed to update batch" }, { status: 500 });
  }
}
