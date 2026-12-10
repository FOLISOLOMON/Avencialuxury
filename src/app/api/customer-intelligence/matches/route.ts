import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/session";
import { serializePlainObject } from "@/lib/utils";
import { listCustomerStockMatches } from "@/lib/services/stock-matching";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET(request: Request) {
  try {
    const { auth, errorResponse } = await requireAuth(request, { allowedRoles: ["OWNER"] });
    if (errorResponse) return errorResponse;

    const { searchParams } = new URL(request.url);
    const eventId = searchParams.get("eventId") || undefined;
    const productId = searchParams.get("productId") || undefined;
    const customerId = searchParams.get("customerId") || undefined;
    const contactStatus = searchParams.get("contactStatus") || "ALL";
    const includeSuperseded = searchParams.get("includeSuperseded") === "true";
    const limitParam = parseInt(searchParams.get("limit") || "100", 10);
    const limit = Number.isFinite(limitParam) ? limitParam : 100;

    const matches = await listCustomerStockMatches(auth!.businessId, {
      eventId,
      productId,
      customerId,
      contactStatus,
      includeSuperseded,
      limit,
    });

    return NextResponse.json({ success: true, data: serializePlainObject(matches) });
  } catch (error: any) {
    console.error("GET /api/customer-intelligence/matches error:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Failed to fetch customer stock matches" },
      { status: 500 }
    );
  }
}
