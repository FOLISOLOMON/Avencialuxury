import { NextResponse } from "next/server";
import { RefundMethod, ReturnCondition } from "@prisma/client";
import { requireAuth } from "@/lib/auth/session";
import { serializePlainObject } from "@/lib/utils";
import { createSaleRefund, getSaleRefunds } from "@/lib/services/refunds";
import { logAudit } from "@/lib/services/audit";

const VALID_REFUND_METHODS = new Set<RefundMethod>([
  "CASH",
  "MOBILE_MONEY",
  "BANK_TRANSFER",
  "CUSTOMER_CREDIT",
]);

const VALID_RETURN_CONDITIONS = new Set<ReturnCondition>([
  "RESALABLE",
  "DAMAGED",
  "NO_RETURN",
]);

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { auth, errorResponse } = await requireAuth(request, { allowedRoles: ["OWNER"] });
    if (errorResponse) return errorResponse;

    const { id: saleId } = await context.params;
    const refunds = await getSaleRefunds(auth!.businessId, saleId);
    return NextResponse.json({ success: true, data: serializePlainObject(refunds) });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: error.message || "Failed to fetch refunds" },
      { status: 500 }
    );
  }
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { auth, errorResponse } = await requireAuth(request, { allowedRoles: ["OWNER"] });
    if (errorResponse) return errorResponse;

    const { id: saleId } = await context.params;
    const body = await request.json();

    if (!body || typeof body !== "object") {
      return NextResponse.json({ success: false, error: "Invalid request payload" }, { status: 400 });
    }

    const reason = typeof body.reason === "string" ? body.reason.trim() : "";
    if (!reason) {
      return NextResponse.json({ success: false, error: "Refund reason is required" }, { status: 400 });
    }

    const refundMethod = (body.refundMethod || "CASH") as RefundMethod;
    if (!VALID_REFUND_METHODS.has(refundMethod)) {
      return NextResponse.json({ success: false, error: "Invalid refund method" }, { status: 400 });
    }

    if (!Array.isArray(body.items) || body.items.length === 0) {
      return NextResponse.json(
        { success: false, error: "At least one refund line item is required" },
        { status: 400 }
      );
    }

    const items = body.items.map((it: any) => {
      const returnCondition = (it.returnCondition || "NO_RETURN") as ReturnCondition;
      if (!VALID_RETURN_CONDITIONS.has(returnCondition)) {
        throw new Error(`Invalid returnCondition: ${it.returnCondition}`);
      }
      return {
        saleItemId: String(it.saleItemId || "").trim(),
        quantity: Number(it.quantity),
        returnCondition,
      };
    });

    const refund = await createSaleRefund({
      businessId: auth!.businessId,
      saleId,
      userId: auth!.user.id,
      reason,
      refundMethod,
      notes: typeof body.notes === "string" ? body.notes : null,
      items,
    });

    await logAudit({
      businessId: auth!.businessId,
      userId: auth!.user.id,
      action: "SALE_REFUNDED",
      entityType: "SALE",
      entityId: saleId,
      details: {
        refundId: refund.id,
        refundNumber: refund.refundNumber,
        refundAmount: Number(refund.refundAmount),
        refundMethod,
        reason,
      },
    });

    return NextResponse.json({ success: true, data: serializePlainObject(refund) });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: error.message || "Failed to record refund" },
      { status: 400 }
    );
  }
}
