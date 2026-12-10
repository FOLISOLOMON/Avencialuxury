import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/session";
import { serializePlainObject } from "@/lib/utils";
import { listStockArrivalEvents } from "@/lib/services/stock-matching";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET(request: Request) {
  try {
    const { auth, errorResponse } = await requireAuth(request, { allowedRoles: ["OWNER"] });
    if (errorResponse) return errorResponse;

    const { searchParams } = new URL(request.url);
    const status = searchParams.get("status") || "ALL";
    const productId = searchParams.get("productId") || undefined;
    const limitParam = parseInt(searchParams.get("limit") || "50", 10);
    const limit = Number.isFinite(limitParam) ? limitParam : 50;

    const events = await listStockArrivalEvents(auth!.businessId, {
      status,
      productId,
      limit,
    });

    return NextResponse.json({ success: true, data: serializePlainObject(events) });
  } catch (error: any) {
    console.error("GET /api/customer-intelligence/arrival-events error:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Failed to list stock arrival events" },
      { status: 500 }
    );
  }
}
