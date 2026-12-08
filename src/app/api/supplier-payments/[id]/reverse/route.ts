import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth/session";
import { serializePlainObject } from "@/lib/utils";
import { reverseSupplierPayment } from "@/lib/services/supplier-finance";

const reversePaymentSchema = z.object({
  reason: z.string().trim().min(1, "Reversal reason is required"),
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
      return NextResponse.json({ success: false, error: "Payment ID is required" }, { status: 400 });
    }

    const body = await request.json();
    const parsed = reversePaymentSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || "Invalid payment reversal payload" },
        { status: 400 }
      );
    }

    const result = await reverseSupplierPayment({
      businessId: auth!.businessId,
      paymentId: id.trim(),
      userId: auth!.user.id,
      reason: parsed.data.reason,
    });

    return NextResponse.json({ success: true, data: serializePlainObject(result) });
  } catch (error: any) {
    const msg = error?.message || "Failed to reverse supplier payment";
    const status = msg.includes("NOT_FOUND") ? 404 : msg.includes("ALREADY") ? 409 : 400;
    return NextResponse.json({ success: false, error: msg }, { status });
  }
}
