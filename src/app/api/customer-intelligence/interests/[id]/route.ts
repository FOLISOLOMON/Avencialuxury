import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth/session";
import { serializePlainObject } from "@/lib/utils";
import { updateCustomerInterest } from "@/lib/services/customer-intelligence";

const updateInterestSchema = z.object({
  status: z.enum(["ACTIVE", "FULFILLED", "CANCELLED"]).optional(),
  priority: z.enum(["NORMAL", "HIGH"]).optional(),
  notifyOnRestock: z.boolean().optional(),
  notes: z.string().max(1000).nullable().optional(),
  cancelReason: z.string().max(500).nullable().optional(),
  fulfilledBySaleId: z.string().trim().nullable().optional(),
});

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { auth, errorResponse } = await requireAuth(request);
    if (errorResponse) return errorResponse;

    const { id } = await params;
    if (!id?.trim()) {
      return NextResponse.json({ success: false, error: "Interest ID is required" }, { status: 400 });
    }

    const body = await request.json().catch(() => null);
    const parsed = updateInterestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || "Invalid update payload" },
        { status: 400 }
      );
    }

    const updated = await updateCustomerInterest({
      id: id.trim(),
      businessId: auth!.businessId,
      actorId: auth!.user.id,
      ...parsed.data,
    });

    return NextResponse.json({ success: true, data: serializePlainObject(updated) });
  } catch (error: any) {
    const msg = error?.message || "Failed to update customer interest";
    const status = msg.includes("INTEREST_NOT_FOUND")
      ? 404
      : msg.includes("ACTIVE_INTEREST_EXISTS")
      ? 409
      : 400;
    return NextResponse.json({ success: false, error: msg }, { status });
  }
}
