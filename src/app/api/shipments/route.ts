import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth/session";
import { serializePlainObject } from "@/lib/utils";
import {
  createInboundShipment,
  listInboundShipments,
  type ShipmentStatusValue,
} from "@/lib/services/shipments";

const shipmentLineSchema = z.object({
  lineNumber: z.coerce.number().int().min(1),
  productId: z.string().trim().min(1, "productId is required"),
  expectedUnits: z.coerce.number().int().min(1),
  agreedPoUnitCost: z.union([z.string(), z.number()]).optional().nullable(),
});

const createShipmentSchema = z.object({
  shipmentNumber: z.string().trim().min(1, "shipmentNumber is required"),
  supplierId: z.string().trim().optional().nullable(),
  status: z.enum(["DRAFT", "IN_TRANSIT"]).optional(),
  notes: z.string().trim().max(2000).optional().nullable(),
  items: z.array(shipmentLineSchema).min(1, "At least one shipment line is required"),
});

export async function GET(request: Request) {
  try {
    const { auth, errorResponse } = await requireAuth(request, { allowedRoles: ["OWNER"] });
    if (errorResponse) return errorResponse;

    const { searchParams } = new URL(request.url);
    const statusParam = searchParams.get("status")?.trim();
    const supplierIdParam = searchParams.get("supplierId")?.trim();

    const validStatuses: ShipmentStatusValue[] = [
      "DRAFT",
      "IN_TRANSIT",
      "PARTIALLY_RECEIVED",
      "FULLY_RECEIVED",
      "CANCELLED",
    ];
    const status =
      statusParam && validStatuses.includes(statusParam as ShipmentStatusValue)
        ? (statusParam as ShipmentStatusValue)
        : undefined;

    let shipments = await listInboundShipments(auth!.businessId, { status });
    if (supplierIdParam) {
      shipments = shipments.filter((s: any) => s.supplierId === supplierIdParam);
    }

    return NextResponse.json({ success: true, data: serializePlainObject(shipments) });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: error?.message || "Failed to load inbound shipments" },
      { status: 400 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const { auth, errorResponse } = await requireAuth(request, { allowedRoles: ["OWNER"] });
    if (errorResponse) return errorResponse;

    const body = await request.json();
    const parsed = createShipmentSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || "Invalid shipment payload" },
        { status: 400 }
      );
    }

    const shipment = await createInboundShipment({
      businessId: auth!.businessId,
      shipmentNumber: parsed.data.shipmentNumber,
      supplierId: parsed.data.supplierId ?? null,
      status: parsed.data.status,
      notes: parsed.data.notes ?? null,
      createdById: auth!.user.id,
      items: parsed.data.items.map((item) => ({
        lineNumber: item.lineNumber,
        productId: item.productId,
        expectedUnits: item.expectedUnits,
        agreedPoUnitCost:
          item.agreedPoUnitCost !== null && item.agreedPoUnitCost !== undefined && String(item.agreedPoUnitCost).trim() !== ""
            ? String(item.agreedPoUnitCost).trim()
            : null,
      })),
    });

    return NextResponse.json({ success: true, data: serializePlainObject(shipment) }, { status: 201 });
  } catch (error: any) {
    const msg = error?.message || "Failed to create inbound shipment";
    const status = msg.includes("DUPLICATE") ? 409 : 400;
    return NextResponse.json({ success: false, error: msg }, { status });
  }
}
