import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/session";
import { serializePlainObject } from "@/lib/utils";
import { getCustomerIntelligenceOverview } from "@/lib/services/stock-matching";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET(request: Request) {
  try {
    const { auth, errorResponse } = await requireAuth(request, { allowedRoles: ["OWNER"] });
    if (errorResponse) return errorResponse;

    const overview = await getCustomerIntelligenceOverview(auth!.businessId);
    return NextResponse.json({ success: true, data: serializePlainObject(overview) });
  } catch (error: any) {
    console.error("GET /api/customer-intelligence/overview error:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Failed to load customer intelligence overview" },
      { status: 500 }
    );
  }
}
