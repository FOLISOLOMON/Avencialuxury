import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth/session";
import { serializePlainObject } from "@/lib/utils";
import { correctLandedCostAllocation } from "@/lib/services/landed-cost-reversal";

const correctSchema = z.object({
  sourceAllocationId: z.string().trim().min(1, "sourceAllocationId is required"),
  targetInvoiceLineId: z.string().trim().min(1).optional().nullable(),
  requestedAmountPesewas: z
    .string()
    .regex(/^\d+$/, "requestedAmountPesewas must be a positive integer string")
    .optional()
    .nullable(),
  targetReceiptItemIds: z.array(z.string().trim().min(1)).optional().nullable(),
  reason: z.string().trim().min(1, "reason is required"),
  idempotencyKey: z.string().trim().min(1, "idempotencyKey is required"),
});

export async function POST(request: Request) {
  try {
    const { auth, errorResponse } = await requireAuth(request, { allowedRoles: ["OWNER"] });
    if (errorResponse) return errorResponse;

    const body = await request.json();
    const parsed = correctSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || "Invalid correction payload" },
        { status: 400 }
      );
    }

    const result = await correctLandedCostAllocation({
      businessId: auth!.businessId,
      sourceAllocationId: parsed.data.sourceAllocationId,
      targetInvoiceLineId: parsed.data.targetInvoiceLineId ?? null,
      requestedAmountPesewas: parsed.data.requestedAmountPesewas
        ? BigInt(parsed.data.requestedAmountPesewas)
        : null,
      targetReceiptItemIds: parsed.data.targetReceiptItemIds ?? null,
      reason: parsed.data.reason,
      idempotencyKey: parsed.data.idempotencyKey,
      actorId: auth!.user.id,
    });

    return NextResponse.json({ success: true, data: serializePlainObject(result) });
  } catch (error: any) {
    const msg = error?.message || "Failed to correct landed-cost allocation";
    const status = msg.includes("NOT_FOUND")
      ? 404
      : msg.includes("CONFLICT") || msg.includes("BLOCKED") || msg.includes("ALREADY_REVERSED")
        ? 409
        : 400;
    return NextResponse.json({ success: false, error: msg }, { status });
  }
}
