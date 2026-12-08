import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth/session";
import { serializePlainObject } from "@/lib/utils";
import { approveShipmentItemPoPrice } from "@/lib/services/shipments";

const approvePriceSchema = z.object({
  agreedPoUnitCost: z.union([z.string(), z.number()]).refine(
    (v) => String(v).trim().length > 0,
    "agreedPoUnitCost is required"
  ),
  reviewReason: z.string().trim().min(1, "reviewReason is required"),
});

export async function POST(
  request: Request,
  { params }: { params: Promise<{ itemId: string }> }
) {
  try {
    const { auth, errorResponse } = await requireAuth(request, { allowedRoles: ["OWNER"] });
    if (errorResponse) return errorResponse;

    const { itemId } = await params;
    if (!itemId?.trim()) {
      return NextResponse.json({ success: false, error: "Shipment item ID is required" }, { status: 400 });
    }

    const body = await request.json();
    const parsed = approvePriceSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || "Invalid PO price approval payload" },
        { status: 400 }
      );
    }

    const updated = await approveShipmentItemPoPrice({
      businessId: auth!.businessId,
      shipmentItemId: itemId.trim(),
      agreedPoUnitCost: String(parsed.data.agreedPoUnitCost).trim(),
      reviewerId: auth!.user.id,
      reviewReason: parsed.data.reviewReason,
    });

    return NextResponse.json({ success: true, data: serializePlainObject(updated) });
  } catch (error: any) {
    const msg = error?.message || "Failed to approve PO unit price";
    const status = msg.includes("NOT_FOUND") ? 404 : 400;
    return NextResponse.json({ success: false, error: msg }, { status });
  }
}
