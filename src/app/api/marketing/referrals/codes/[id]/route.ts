import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/session";
import { updateReferralCodeStatus } from "@/lib/marketing/referrals";
import { serializePlainObject } from "@/lib/utils";

const NO_STORE_HEADERS = { "Cache-Control": "no-store, must-revalidate" };

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { auth, errorResponse } = await requireAuth(req, { allowedRoles: ["OWNER"] });
    if (errorResponse) return errorResponse;

    const { id } = await context.params;
    const body = await req.json();
    const status = String(body?.status || "").toUpperCase();
    if (status !== "APPROVED" && status !== "SUSPENDED" && status !== "REVOKED") {
      return NextResponse.json(
        { success: false, error: "Status must be APPROVED, SUSPENDED, or REVOKED." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const updated = await updateReferralCodeStatus({
      businessId: auth!.businessId,
      actorId: auth!.user.id,
      referralCodeId: id,
      status: status as "APPROVED" | "SUSPENDED" | "REVOKED",
      reason: body?.reason ? String(body.reason).trim() : null,
    });

    return NextResponse.json(
      { success: true, data: serializePlainObject(updated) },
      { headers: NO_STORE_HEADERS }
    );
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || "Failed to update referral status." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }
}
