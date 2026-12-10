import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/session";
import { serializePlainObject } from "@/lib/utils";
import { recomputeCustomerDerivedPreferences } from "@/lib/services/customer-intelligence";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ customerId: string }> }
) {
  try {
    const { auth, errorResponse } = await requireAuth(request, { allowedRoles: ["OWNER"] });
    if (errorResponse) return errorResponse;

    const { customerId } = await params;
    if (!customerId?.trim()) {
      return NextResponse.json({ success: false, error: "Customer ID is required" }, { status: 400 });
    }

    const summary = await recomputeCustomerDerivedPreferences(auth!.businessId, customerId.trim());
    return NextResponse.json({ success: true, data: serializePlainObject(summary) });
  } catch (error: any) {
    const msg = error?.message || "Failed to recompute customer derived preferences";
    const status = msg.includes("CUSTOMER_NOT_FOUND") ? 404 : 400;
    return NextResponse.json({ success: false, error: msg }, { status });
  }
}
