import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth/session";
import { serializePlainObject } from "@/lib/utils";
import {
  getInboundShipmentById,
  transitionInboundShipmentStatus,
} from "@/lib/services/shipments";

const transitionSchema = z.object({
  targetStatus: z.enum(["IN_TRANSIT", "CANCELLED"]),
});

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { auth, errorResponse } = await requireAuth(request, { allowedRoles: ["OWNER"] });
    if (errorResponse) return errorResponse;

    const { id } = await params;
    if (!id?.trim()) {
      return NextResponse.json({ success: false, error: "Shipment ID is required" }, { status: 400 });
    }

    const shipment = await getInboundShipmentById(auth!.businessId, id.trim());
    return NextResponse.json({ success: true, data: serializePlainObject(shipment) });
  } catch (error: any) {
    const msg = error?.message || "Failed to load shipment";
    const status = msg.includes("NOT_FOUND") ? 404 : 400;
    return NextResponse.json({ success: false, error: msg }, { status });
  }
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { auth, errorResponse } = await requireAuth(request, { allowedRoles: ["OWNER"] });
    if (errorResponse) return errorResponse;

    const { id } = await params;
    if (!id?.trim()) {
      return NextResponse.json({ success: false, error: "Shipment ID is required" }, { status: 400 });
    }

    const body = await request.json();
    const parsed = transitionSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || "Invalid status transition payload" },
        { status: 400 }
      );
    }

    const updated = await transitionInboundShipmentStatus({
      businessId: auth!.businessId,
      shipmentId: id.trim(),
      targetStatus: parsed.data.targetStatus,
    });

    return NextResponse.json({ success: true, data: serializePlainObject(updated) });
  } catch (error: any) {
    const msg = error?.message || "Failed to update shipment status";
    const status = msg.includes("NOT_FOUND")
      ? 404
      : msg.includes("FROZEN") || msg.includes("INVALID_STATUS") || msg.includes("BLOCKED")
        ? 409
        : 400;
    return NextResponse.json({ success: false, error: msg }, { status });
  }
}
