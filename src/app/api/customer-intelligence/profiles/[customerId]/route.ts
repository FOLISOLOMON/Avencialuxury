import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/session";
import { serializePlainObject } from "@/lib/utils";
import {
  getCustomerIntelligenceProfile,
  sanitizeCustomerIntelligenceProfileForRole,
} from "@/lib/services/customer-intelligence";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET(
  request: Request,
  { params }: { params: Promise<{ customerId: string }> }
) {
  try {
    const { auth, errorResponse } = await requireAuth(request);
    if (errorResponse) return errorResponse;

    const { customerId } = await params;
    if (!customerId?.trim()) {
      return NextResponse.json({ success: false, error: "Customer ID is required" }, { status: 400 });
    }

    const profile = await getCustomerIntelligenceProfile(auth!.businessId, customerId.trim());
    const responseData = sanitizeCustomerIntelligenceProfileForRole(profile, auth!.user.role);

    return NextResponse.json({ success: true, data: serializePlainObject(responseData) });
  } catch (error: any) {
    const msg = error?.message || "Failed to fetch customer intelligence profile";
    const status = msg.includes("CUSTOMER_NOT_FOUND") ? 404 : 500;
    return NextResponse.json({ success: false, error: msg }, { status });
  }
}
