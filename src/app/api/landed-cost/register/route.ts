import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth/session";
import { serializePlainObject } from "@/lib/utils";
import { getLandedCostClearingRegister } from "@/lib/services/landed-cost-register";

const registerQuerySchema = z.object({
  supplierId: z.string().trim().optional(),
  invoiceId: z.string().trim().optional(),
  targetShipmentId: z.string().trim().optional(),
  classificationStatus: z
    .enum([
      "PENDING_CLASSIFICATION",
      "ELIGIBLE_FOR_CAPITALIZATION",
      "BLOCKED_NON_CAPITALIZABLE",
      "BLOCKED_IMPORT_VAT",
      "MANUAL_REVIEW_REQUIRED",
    ])
    .optional(),
  reconciliationStatus: z
    .enum([
      "RECONCILED",
      "OUTSTANDING_CLEARING",
      "BLOCKED_OR_MANUAL_REVIEW",
      "RECONCILIATION_EXCEPTION",
    ])
    .optional(),
  hasOutstandingClearing: z.enum(["true", "false"]).optional(),
  onlyAllocated: z.enum(["true", "false"]).optional(),
  onlyReversed: z.enum(["true", "false"]).optional(),
  onlyManualReview: z.enum(["true", "false"]).optional(),
  page: z.coerce.number().int().min(1).optional(),
  pageSize: z.coerce.number().int().min(1).max(100).optional(),
});

export async function GET(request: Request) {
  try {
    const { auth, errorResponse } = await requireAuth(request, { allowedRoles: ["OWNER"] });
    if (errorResponse) return errorResponse;

    const { searchParams } = new URL(request.url);
    const raw = Object.fromEntries(searchParams.entries());
    const parsed = registerQuerySchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || "Invalid query parameters" },
        { status: 400 }
      );
    }

    const q = parsed.data;
    const result = await getLandedCostClearingRegister({
      businessId: auth!.businessId,
      supplierId: q.supplierId,
      invoiceId: q.invoiceId,
      targetShipmentId: q.targetShipmentId,
      classificationStatus: q.classificationStatus,
      reconciliationStatus: q.reconciliationStatus,
      hasOutstandingClearing: q.hasOutstandingClearing === "true" ? true : undefined,
      onlyAllocated: q.onlyAllocated === "true" ? true : undefined,
      onlyReversed: q.onlyReversed === "true" ? true : undefined,
      onlyManualReview: q.onlyManualReview === "true" ? true : undefined,
      page: q.page,
      pageSize: q.pageSize,
    });

    return NextResponse.json({ success: true, data: serializePlainObject(result) });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: error?.message || "Failed to load landed-cost clearing register" },
      { status: 400 }
    );
  }
}
