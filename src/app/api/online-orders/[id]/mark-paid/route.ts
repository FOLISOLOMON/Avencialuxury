import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth/session";
import { markOnlineOrderPaid } from "@/lib/storefront/orders";
import { serializePlainObject } from "@/lib/utils";

const MarkPaidSchema = z.object({
  paymentMethod: z.string().min(1).max(40).default("MOBILE_MONEY"),
  amountPaid: z.number().positive().optional(),
  notes: z.string().max(500).optional().nullable(),
});

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { auth, errorResponse } = await requireAuth(req, {
      allowedRoles: ["OWNER"],
    });
    if (errorResponse) return errorResponse;

    const { id } = await context.params;
    const body = await req.json();
    const parsed = MarkPaidSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          success: false,
          error: parsed.error.issues[0]?.message || "Invalid payment details.",
        },
        { status: 400 }
      );
    }

    const result = await markOnlineOrderPaid({
      orderId: id,
      businessId: auth!.businessId,
      actorId: auth!.user.id,
      paymentMethod: parsed.data.paymentMethod,
      amountPaid: parsed.data.amountPaid,
      notes: parsed.data.notes,
    });

    return NextResponse.json({
      success: true,
      data: serializePlainObject(result),
    });
  } catch (err: any) {
    console.error("POST /api/online-orders/[id]/mark-paid error:", err);
    return NextResponse.json(
      { success: false, error: err?.message || "Failed to record order payment." },
      { status: 400 }
    );
  }
}
