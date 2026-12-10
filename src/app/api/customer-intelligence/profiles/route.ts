import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/session";
import { serializePlainObject } from "@/lib/utils";
import { listCustomerIntelligenceProfiles } from "@/lib/services/customer-intelligence";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET(request: Request) {
  try {
    const { auth, errorResponse } = await requireAuth(request, { allowedRoles: ["OWNER"] });
    if (errorResponse) return errorResponse;

    const { searchParams } = new URL(request.url);
    const search = searchParams.get("search") || undefined;
    const consentParam = (searchParams.get("consent") || "ALL").toUpperCase();
    const consent =
      consentParam === "OPTED_IN" || consentParam === "NOT_OPTED_IN" ? consentParam : "ALL";
    const hasInterests = searchParams.get("hasInterests") === "true";

    const profiles = await listCustomerIntelligenceProfiles(auth!.businessId, {
      search,
      consent,
      hasInterests,
    });

    return NextResponse.json({ success: true, data: serializePlainObject(profiles) });
  } catch (error: any) {
    console.error("GET /api/customer-intelligence/profiles error:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Failed to fetch customer profiles" },
      { status: 500 }
    );
  }
}
