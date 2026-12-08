import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth/session";
import { serializePlainObject } from "@/lib/utils";
import { reverseSupplierCreditApplication } from "@/lib/services/supplier-finance";

const reverseAppSchema = z.object({
  reason: z.string().trim().min(1, "Reversal reason is required"),
});

export async function POST(
  request: Request,
  { params }: { params: Promise<{ applicationId: string }> }
) {
  try {
    const { auth, errorResponse } = await requireAuth(request, { allowedRoles: ["OWNER"] });
    if (errorResponse) return errorResponse;

    const { applicationId } = await params;
    if (!applicationId?.trim()) {
      return NextResponse.json({ success: false, error: "Application ID is required" }, { status: 400 });
    }

    const body = await request.json();
    const parsed = reverseAppSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || "Invalid reversal payload" },
        { status: 400 }
      );
    }

    const result = await reverseSupplierCreditApplication({
      businessId: auth!.businessId,
      applicationId: applicationId.trim(),
      userId: auth!.user.id,
      reason: parsed.data.reason,
    });

    return NextResponse.json({ success: true, data: serializePlainObject(result) });
  } catch (error: any) {
    const msg = error?.message || "Failed to reverse supplier credit application";
    const status = msg.includes("not found") ? 404 : msg.includes("already") ? 409 : 400;
    return NextResponse.json({ success: false, error: msg }, { status });
  }
}
