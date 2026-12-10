import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/session";
import { serializePlainObject } from "@/lib/utils";
import { listMatchContactHistory } from "@/lib/services/stock-matching";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET(request: Request) {
  try {
    const { auth, errorResponse } = await requireAuth(request, { allowedRoles: ["OWNER"] });
    if (errorResponse) return errorResponse;

    const { searchParams } = new URL(request.url);
    const matchId = searchParams.get("matchId") || undefined;
    const customerId = searchParams.get("customerId") || undefined;
    const productId = searchParams.get("productId") || undefined;
    const limitParam = parseInt(searchParams.get("limit") || "100", 10);
    const limit = Number.isFinite(limitParam) ? limitParam : 100;

    const history = await listMatchContactHistory(auth!.businessId, {
      matchId,
      customerId,
      productId,
      limit,
    });

    return NextResponse.json({ success: true, data: serializePlainObject(history) });
  } catch (error: any) {
    console.error("GET /api/customer-intelligence/contact-history error:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Failed to load contact history" },
      { status: 500 }
    );
  }
}
