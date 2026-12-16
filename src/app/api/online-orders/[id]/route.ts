import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth/session";
import { prisma } from "@/lib/db/prisma";
import { updateOnlineOrderStatus } from "@/lib/storefront/orders";
import { serializePlainObject } from "@/lib/utils";

const PatchOrderSchema = z.object({
  status: z
    .enum([
      "AWAITING_REVIEW",
      "CONFIRMED",
      "AWAITING_PAYMENT",
      "PARTIALLY_PAID",
      "PAID",
      "PROCESSING",
      "READY_FOR_DELIVERY",
      "COMPLETED",
      "CANCELLED",
      "REJECTED",
    ])
    .optional(),
  internalNotes: z.string().max(1000).optional().nullable(),
  rejectionReason: z.string().max(500).optional().nullable(),
  cancelReason: z.string().max(500).optional().nullable(),
});

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { auth, errorResponse } = await requireAuth(req, {
      allowedRoles: ["OWNER"],
    });
    if (errorResponse) return errorResponse;

    const { id } = await context.params;
    const order = await prisma.onlineOrder.findFirst({
      where: { id, businessId: auth!.businessId },
      include: {
        items: true,
        customer: { select: { id: true, name: true, phone: true, email: true } },
        convertedSale: { select: { id: true, status: true, paymentStatus: true, totalAmount: true } },
      },
    });

    if (!order) {
      return NextResponse.json({ success: false, error: "Order not found." }, { status: 404 });
    }

    return NextResponse.json({ success: true, data: serializePlainObject(order) });
  } catch (err) {
    console.error("GET /api/online-orders/[id] error:", err);
    return NextResponse.json(
      { success: false, error: "Failed to load online order." },
      { status: 500 }
    );
  }
}

export async function PATCH(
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
    const parsed = PatchOrderSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || "Invalid update payload." },
        { status: 400 }
      );
    }

    const updated = await updateOnlineOrderStatus({
      orderId: id,
      businessId: auth!.businessId,
      actorId: auth!.user.id,
      nextStatus: parsed.data.status,
      internalNotes: parsed.data.internalNotes,
      rejectionReason: parsed.data.rejectionReason,
      cancelReason: parsed.data.cancelReason,
    });

    return NextResponse.json({ success: true, data: serializePlainObject(updated) });
  } catch (err: any) {
    console.error("PATCH /api/online-orders/[id] error:", err);
    return NextResponse.json(
      { success: false, error: err?.message || "Failed to update order." },
      { status: 400 }
    );
  }
}
