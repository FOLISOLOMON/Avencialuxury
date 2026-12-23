import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/session";
import { searchCustomersForReferrerApproval } from "@/lib/marketing/referrals";
import { serializePlainObject } from "@/lib/utils";

const NO_STORE_HEADERS = { "Cache-Control": "no-store, must-revalidate" };

export async function GET(req: NextRequest) {
  try {
    const { auth, errorResponse } = await requireAuth(req, { allowedRoles: ["OWNER"] });
    if (errorResponse) return errorResponse;

    const { searchParams } = new URL(req.url);
    const q = searchParams.get("q") || "";
    const customers = await searchCustomersForReferrerApproval(auth!.businessId, q);

    return NextResponse.json(
      { success: true, data: serializePlainObject(customers) },
      { headers: NO_STORE_HEADERS }
    );
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || "Failed to search customers." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
