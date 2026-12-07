import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth/session";
import { serializePlainObject } from "@/lib/utils";
import {
  classifyLandedCostInvoiceLine,
  evaluateLandedCostEligibility,
} from "@/lib/services/landed-cost-classification";

const classifyRequestSchema = z.object({
  invoiceLineId: z.string().trim().min(1, "invoiceLineId is required"),
  targetShipmentId: z.string().trim().min(1, "targetShipmentId is required"),
  category: z.string().trim().min(1, "category is required"),
  rationale: z.string().trim().max(1000).optional().nullable(),
  isSupplierCreditAdjustment: z.boolean().optional().default(false),
});

export async function GET(request: Request) {
  try {
    const { auth, errorResponse } = await requireAuth(request, { allowedRoles: ["OWNER"] });
    if (errorResponse) return errorResponse;

    const { searchParams } = new URL(request.url);
    const invoiceLineId = searchParams.get("invoiceLineId")?.trim();
    if (!invoiceLineId) {
      return NextResponse.json(
        { success: false, error: "invoiceLineId query parameter is required" },
        { status: 400 }
      );
    }

    const result = await evaluateLandedCostEligibility({
      businessId: auth!.businessId,
      invoiceLineId,
    });

    return NextResponse.json({ success: true, data: serializePlainObject(result) });
  } catch (error: any) {
    const msg = error?.message || "Failed to evaluate landed-cost eligibility";
    const status = msg.includes("ERR_INVOICE_LINE_NOT_FOUND") ? 404 : 400;
    return NextResponse.json({ success: false, error: msg }, { status });
  }
}

export async function POST(request: Request) {
  try {
    const { auth, errorResponse } = await requireAuth(request, { allowedRoles: ["OWNER"] });
    if (errorResponse) return errorResponse;

    const body = await request.json();
    const parsed = classifyRequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          success: false,
          error: parsed.error.issues[0]?.message || "Invalid classification payload",
        },
        { status: 400 }
      );
    }

    const result = await classifyLandedCostInvoiceLine({
      businessId: auth!.businessId,
      invoiceLineId: parsed.data.invoiceLineId,
      targetShipmentId: parsed.data.targetShipmentId,
      category: parsed.data.category,
      rationale: parsed.data.rationale,
      actorId: auth!.user.id,
      isSupplierCreditAdjustment: parsed.data.isSupplierCreditAdjustment,
    });

    return NextResponse.json({ success: true, data: serializePlainObject(result) });
  } catch (error: any) {
    const msg = error?.message || "Failed to classify landed-cost invoice line";
    const status = msg.includes("NOT_FOUND")
      ? 404
      : msg.includes("FORBIDDEN") || msg.includes("AMBIGUOUS") || msg.includes("EXISTS")
        ? 409
        : 400;
    return NextResponse.json({ success: false, error: msg }, { status });
  }
}
