import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth/session";
import { serializePlainObject } from "@/lib/utils";
import { reverseLandedCostAllocation } from "@/lib/services/landed-cost-reversal";

const reverseSchema = z.object({
  allocationId: z.string().trim().min(1, "allocationId is required"),
  reason: z.string().trim().min(1, "reason is required"),
  idempotencyKey: z.string().trim().min(1, "idempotencyKey is required"),
  reversedAmountPesewas: z
    .string()
    .regex(/^\d+$/, "reversedAmountPesewas must be a positive integer string")
    .optional()
    .nullable(),
});

export async function POST(request: Request) {
  try {
    const { auth, errorResponse } = await requireAuth(request, { allowedRoles: ["OWNER"] });
    if (errorResponse) return errorResponse;

    const body = await request.json();
    const parsed = reverseSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || "Invalid reversal payload" },
        { status: 400 }
      );
    }

    const result = await reverseLandedCostAllocation({
      businessId: auth!.businessId,
      allocationId: parsed.data.allocationId,
      reason: parsed.data.reason,
      idempotencyKey: parsed.data.idempotencyKey,
      actorId: auth!.user.id,
      reversedAmountPesewas: parsed.data.reversedAmountPesewas
        ? BigInt(parsed.data.reversedAmountPesewas)
        : null,
    });

    return NextResponse.json({ success: true, data: serializePlainObject(result) });
  } catch (error: any) {
    const msg = error?.message || "Failed to reverse landed-cost allocation";
    const status = msg.includes("NOT_FOUND")
      ? 404
      : msg.includes("CONFLICT") || msg.includes("BLOCKED") || msg.includes("ALREADY_REVERSED")
        ? 409
        : 400;
    return NextResponse.json({ success: false, error: msg }, { status });
  }
}
