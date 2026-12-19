import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/session";
import { serializePlainObject } from "@/lib/utils";
import {
  getReferralProgramReport,
  updateReferralProgramSettings,
} from "@/lib/marketing/referrals";

const NO_STORE_HEADERS = { "Cache-Control": "no-store, must-revalidate" };

export async function GET(req: NextRequest) {
  try {
    const { auth, errorResponse } = await requireAuth(req, { allowedRoles: ["OWNER"] });
    if (errorResponse) return errorResponse;

    const report = await getReferralProgramReport(auth!.businessId);
    return NextResponse.json(
      { success: true, data: serializePlainObject(report) },
      { headers: NO_STORE_HEADERS }
    );
  } catch (err: any) {
    console.error("GET /api/marketing/referrals error:", err);
    return NextResponse.json(
      { success: false, error: err?.message || "Failed to load referral report." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

export async function PUT(req: NextRequest) {
  try {
    const { auth, errorResponse } = await requireAuth(req, { allowedRoles: ["OWNER"] });
    if (errorResponse) return errorResponse;

    const body = await req.json();
    const updated = await updateReferralProgramSettings(auth!.businessId, auth!.user.id, {
      isActive: Boolean(body.isActive),
      rewardType: body.rewardType || null,
      referrerRewardAmount:
        body.referrerRewardAmount !== null &&
        body.referrerRewardAmount !== undefined &&
        body.referrerRewardAmount !== ""
          ? Number(body.referrerRewardAmount)
          : null,
      friendDiscountType: body.friendDiscountType || null,
      friendDiscountAmount:
        body.friendDiscountAmount !== null &&
        body.friendDiscountAmount !== undefined &&
        body.friendDiscountAmount !== ""
          ? Number(body.friendDiscountAmount)
          : null,
      eligibilityRule:
        body.eligibilityRule === "ANY_PAID_ORDER" ? "ANY_PAID_ORDER" : "FIRST_PAID_ORDER",
      isUnlimitedUsesPerCode: Boolean(body.isUnlimitedUsesPerCode),
      maxUsesPerCode:
        body.isUnlimitedUsesPerCode ||
        body.maxUsesPerCode === null ||
        body.maxUsesPerCode === undefined ||
        body.maxUsesPerCode === ""
          ? null
          : Number(body.maxUsesPerCode),
      minOrderAmount:
        body.minOrderAmount !== null &&
        body.minOrderAmount !== undefined &&
        body.minOrderAmount !== ""
          ? Number(body.minOrderAmount)
          : null,
      rewardExpiryDays:
        body.rewardExpiryDays !== null &&
        body.rewardExpiryDays !== undefined &&
        body.rewardExpiryDays !== ""
          ? Number(body.rewardExpiryDays)
          : null,
    });

    return NextResponse.json(
      { success: true, data: serializePlainObject(updated) },
      { headers: NO_STORE_HEADERS }
    );
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || "Failed to save referral program settings." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }
}
