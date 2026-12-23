import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/session";
import { approveCustomerAsReferrer } from "@/lib/marketing/referrals";
import { serializePlainObject } from "@/lib/utils";

const NO_STORE_HEADERS = { "Cache-Control": "no-store, must-revalidate" };

export async function POST(req: NextRequest) {
  try {
    const { auth, errorResponse } = await requireAuth(req, { allowedRoles: ["OWNER"] });
    if (errorResponse) return errorResponse;

    const body = await req.json();
    const customerId = String(body?.customerId || "").trim();
    if (!customerId) {
      return NextResponse.json(
        { success: false, error: "Customer ID is required." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const approved = await approveCustomerAsReferrer({
      businessId: auth!.businessId,
      actorId: auth!.user.id,
      customerId,
      customCode: body?.customCode ? String(body.customCode).trim() : null,
      reason: body?.reason ? String(body.reason).trim() : null,
    });

    return NextResponse.json(
      { success: true, data: serializePlainObject(approved) },
      { status: 201, headers: NO_STORE_HEADERS }
    );
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || "Failed to approve referrer." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }
}
