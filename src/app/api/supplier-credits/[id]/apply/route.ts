import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth/session";
import { serializePlainObject } from "@/lib/utils";
import { applySupplierCredit } from "@/lib/services/supplier-finance";

const applyCreditSchema = z.object({
  invoiceId: z.string().trim().min(1, "invoiceId is required"),
  amount: z.coerce.number().positive("Application amount must be > 0"),
});

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { auth, errorResponse } = await requireAuth(request, { allowedRoles: ["OWNER"] });
    if (errorResponse) return errorResponse;

    const { id } = await params;
    if (!id?.trim()) {
      return NextResponse.json({ success: false, error: "Credit ID is required" }, { status: 400 });
    }

    const body = await request.json();
    const parsed = applyCreditSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || "Invalid credit application payload" },
        { status: 400 }
      );
    }

    const result = await applySupplierCredit({
      businessId: auth!.businessId,
      creditId: id.trim(),
      invoiceId: parsed.data.invoiceId,
      amount: parsed.data.amount,
      userId: auth!.user.id,
    });

    return NextResponse.json({ success: true, data: serializePlainObject(result) });
  } catch (error: any) {
    const msg = error?.message || "Failed to apply supplier credit";
    const status = msg.includes("not found") ? 404 : msg.includes("exceeds") ? 409 : 400;
    return NextResponse.json({ success: false, error: msg }, { status });
  }
}
