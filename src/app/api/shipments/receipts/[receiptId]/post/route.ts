import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth/session";
import { serializePlainObject } from "@/lib/utils";
import { postPhysicalReceiptInventoryAndGrni } from "@/lib/services/shipments";

const postReceiptSchema = z.object({
  idempotencyKey: z.string().trim().optional().nullable(),
});

export async function POST(
  request: Request,
  { params }: { params: Promise<{ receiptId: string }> }
) {
  try {
    const { auth, errorResponse } = await requireAuth(request, { allowedRoles: ["OWNER"] });
    if (errorResponse) return errorResponse;

    const { receiptId } = await params;
    if (!receiptId?.trim()) {
      return NextResponse.json({ success: false, error: "Receipt ID is required" }, { status: 400 });
    }

    const body = await request.json().catch(() => ({}));
    const parsed = postReceiptSchema.safeParse(body || {});
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || "Invalid post receipt payload" },
        { status: 400 }
      );
    }

    const result = await postPhysicalReceiptInventoryAndGrni({
      businessId: auth!.businessId,
      receiptId: receiptId.trim(),
      postedById: auth!.user.id,
      idempotencyKey: parsed.data.idempotencyKey ?? null,
    });

    return NextResponse.json({ success: true, data: serializePlainObject(result) });
  } catch (error: any) {
    const msg = error?.message || "Failed to post physical receipt to inventory & GRNI";
    const status = msg.includes("NOT_FOUND") ? 404 : msg.includes("BLOCKED") || msg.includes("CONFLICT") ? 409 : 400;
    return NextResponse.json({ success: false, error: msg }, { status });
  }
}
