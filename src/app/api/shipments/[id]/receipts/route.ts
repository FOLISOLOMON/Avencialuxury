import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth/session";
import { serializePlainObject } from "@/lib/utils";
import { recordPhysicalReceipt } from "@/lib/services/shipments";

const recordReceiptSchema = z.object({
  receiptNumber: z.string().trim().min(1, "receiptNumber is required"),
  receiptDate: z.string().trim().optional().nullable(),
  idempotencyKey: z.string().trim().optional().nullable(),
  notes: z.string().trim().max(2000).optional().nullable(),
  lines: z
    .array(
      z.object({
        shipmentItemId: z.string().trim().min(1),
        acceptedUnits: z.coerce.number().int().min(0),
        rejectedUnits: z.coerce.number().int().min(0).optional().default(0),
      })
    )
    .min(1, "At least one receipt line is required"),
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
    const parsed = recordReceiptSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || "Invalid physical receipt payload" },
        { status: 400 }
      );
    }

    const receipt = await recordPhysicalReceipt({
      businessId: auth!.businessId,
      shipmentId: id.trim(),
      receiptNumber: parsed.data.receiptNumber,
      receiptDate: parsed.data.receiptDate ? new Date(parsed.data.receiptDate) : undefined,
      idempotencyKey: parsed.data.idempotencyKey ?? null,
      notes: parsed.data.notes ?? null,
      receivedById: auth!.user.id,
      lines: parsed.data.lines,
    });

    return NextResponse.json({ success: true, data: serializePlainObject(receipt) }, { status: 201 });
  } catch (error: any) {
    const msg = error?.message || "Failed to record physical receipt";
    const status = msg.includes("NOT_FOUND") ? 404 : msg.includes("CONFLICT") || msg.includes("DUPLICATE") ? 409 : 400;
    return NextResponse.json({ success: false, error: msg }, { status });
  }
}
