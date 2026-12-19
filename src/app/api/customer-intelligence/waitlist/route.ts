import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/session";
import { getProductGroupedWaitlist } from "@/lib/storefront/restock-requests";
import { serializePlainObject } from "@/lib/utils";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET(request: Request) {
  try {
    const { auth, errorResponse } = await requireAuth(request);
    if (errorResponse) return errorResponse;

    const { searchParams } = new URL(request.url);
    const statusParam = (searchParams.get("status") || "ALL").toUpperCase();
    const status =
      statusParam === "ACTIVE" || statusParam === "FULFILLED" || statusParam === "CANCELLED"
        ? statusParam
        : "ALL";

    const groups = await getProductGroupedWaitlist(auth!.businessId, { status });

    return NextResponse.json({
      success: true,
      data: serializePlainObject(groups),
    });
  } catch (error: any) {
    console.error("GET /api/customer-intelligence/waitlist error:", error);
    return NextResponse.json(
      { success: false, error: error?.message || "Failed to load grouped restock waitlist." },
      { status: 500 }
    );
  }
}
