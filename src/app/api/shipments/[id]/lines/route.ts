import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth/session";
import { serializePlainObject } from "@/lib/utils";
import { addInboundShipmentLines } from "@/lib/services/shipments";

const addLinesSchema = z.object({
  items: z
    .array(
      z.object({
        lineNumber: z.coerce.number().int().min(1),
        productId: z.string().trim().min(1),
        expectedUnits: z.coerce.number().int().min(1),
        agreedPoUnitCost: z.union([z.string(), z.number()]).optional().nullable(),
      })
    )
    .min(1, "At least one line is required"),
});

export async function POST(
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
    const parsed = addLinesSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || "Invalid shipment lines payload" },
        { status: 400 }
      );
    }

    const updated = await addInboundShipmentLines({
      businessId: auth!.businessId,
      shipmentId: id.trim(),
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

    return NextResponse.json({ success: true, data: serializePlainObject(updated) });
  } catch (error: any) {
    const msg = error?.message || "Failed to add shipment lines";
    const status = msg.includes("NOT_FOUND") ? 404 : msg.includes("FROZEN") || msg.includes("DUPLICATE") ? 409 : 400;
    return NextResponse.json({ success: false, error: msg }, { status });
  }
}
