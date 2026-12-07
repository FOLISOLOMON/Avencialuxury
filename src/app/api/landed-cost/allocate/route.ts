import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth/session";
import { serializePlainObject } from "@/lib/utils";
import { allocateLandedCost } from "@/lib/services/landed-cost-allocation";

const allocateRequestSchema = z.object({
  invoiceLineId: z.string().trim().min(1, "invoiceLineId is required"),
  idempotencyKey: z.string().trim().min(1, "idempotencyKey is required"),
  requestedAmountPesewas: z
    .string()
    .regex(/^\d+$/, "requestedAmountPesewas must be a positive integer string")
    .optional()
    .nullable(),
  receiptItemIds: z.array(z.string().trim().min(1)).optional().nullable(),
});

export async function POST(request: Request) {
  try {
    const { auth, errorResponse } = await requireAuth(request, { allowedRoles: ["OWNER"] });
    if (errorResponse) return errorResponse;

    const body = await request.json();
    const parsed = allocateRequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          success: false,
          error: parsed.error.issues[0]?.message || "Invalid landed-cost allocation payload",
        },
        { status: 400 }
      );
    }

    const requestedAmountPesewas = parsed.data.requestedAmountPesewas
      ? BigInt(parsed.data.requestedAmountPesewas)
      : null;

    const result = await allocateLandedCost({
      businessId: auth!.businessId,
      invoiceLineId: parsed.data.invoiceLineId,
      idempotencyKey: parsed.data.idempotencyKey,
      actorId: auth!.user.id,
      requestedAmountPesewas,
      receiptItemIds: parsed.data.receiptItemIds ?? null,
    });

    return NextResponse.json({ success: true, data: serializePlainObject(result) });
  } catch (error: any) {
    const msg = error?.message || "Failed to allocate landed cost";
    const status = msg.includes("NOT_FOUND")
      ? 404
      : msg.includes("CONFLICT") || msg.includes("FORBIDDEN") || msg.includes("EXCEEDS")
        ? 409
        : 400;
    return NextResponse.json({ success: false, error: msg }, { status });
  }
}
