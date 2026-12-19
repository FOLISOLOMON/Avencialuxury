import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/session";
import { prisma } from "@/lib/db/prisma";
import { logAudit } from "@/lib/services/audit";
import { serializePlainObject } from "@/lib/utils";
import { updatePromoCode } from "@/lib/marketing/promotions";

const NO_STORE_HEADERS = { "Cache-Control": "no-store, must-revalidate" };

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { auth, errorResponse } = await requireAuth(req, { allowedRoles: ["OWNER"] });
    if (errorResponse) return errorResponse;

    const { id } = await context.params;
    const body = await req.json();
    const updated = await updatePromoCode(auth!.businessId, id, auth!.user.id, body);

    return NextResponse.json(
      { success: true, data: serializePlainObject(updated) },
      { headers: NO_STORE_HEADERS }
    );
  } catch (err: any) {
    const msg = err?.message || "Failed to update promotional code.";
    return NextResponse.json(
      { success: false, error: msg },
      { status: msg.includes("not found") ? 404 : 400, headers: NO_STORE_HEADERS }
    );
  }
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { auth, errorResponse } = await requireAuth(req, { allowedRoles: ["OWNER"] });
    if (errorResponse) return errorResponse;

    const { id } = await context.params;
    const existing = await prisma.promoCode.findFirst({
      where: { id, businessId: auth!.businessId },
      include: { _count: { select: { redemptions: true } } },
    });
    if (!existing) {
      return NextResponse.json(
        { success: false, error: "Promotional code not found." },
        { status: 404, headers: NO_STORE_HEADERS }
      );
    }

    if (existing._count.redemptions > 0) {
      // Preserve audit/attribution integrity if orders already used it
      await prisma.promoCode.update({
        where: { id: existing.id },
        data: { isActive: false },
      });
      await logAudit({
        businessId: auth!.businessId,
        userId: auth!.user.id,
        action: "PROMO_CODE_DEACTIVATED",
        entityType: "PROMO_CODE",
        entityId: existing.id,
        details: { code: existing.code, reason: "Has redemptions" },
      });
      return NextResponse.json(
        { success: true, deactivatedOnly: true },
        { headers: NO_STORE_HEADERS }
      );
    }

    await prisma.promoCode.delete({ where: { id: existing.id } });
    await logAudit({
      businessId: auth!.businessId,
      userId: auth!.user.id,
      action: "PROMO_CODE_DELETED",
      entityType: "PROMO_CODE",
      entityId: existing.id,
      details: { code: existing.code },
    });

    return NextResponse.json({ success: true }, { headers: NO_STORE_HEADERS });
  } catch (err: any) {
    console.error("DELETE /api/marketing/promos/[id] error:", err);
    return NextResponse.json(
      { success: false, error: "Failed to remove promotional code." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
