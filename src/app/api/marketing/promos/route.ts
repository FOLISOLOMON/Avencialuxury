import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/session";
import { serializePlainObject } from "@/lib/utils";
import { createPromoCode, listPromosWithAttribution } from "@/lib/marketing/promotions";

const NO_STORE_HEADERS = { "Cache-Control": "no-store, must-revalidate" };

export async function GET(req: NextRequest) {
  try {
    const { auth, errorResponse } = await requireAuth(req, { allowedRoles: ["OWNER"] });
    if (errorResponse) return errorResponse;

    const data = await listPromosWithAttribution(auth!.businessId);
    return NextResponse.json(
      { success: true, data: serializePlainObject(data) },
      { headers: NO_STORE_HEADERS }
    );
  } catch (err: any) {
    console.error("GET /api/marketing/promos error:", err);
    return NextResponse.json(
      { success: false, error: err?.message || "Failed to load promo codes." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const { auth, errorResponse } = await requireAuth(req, { allowedRoles: ["OWNER"] });
    if (errorResponse) return errorResponse;

    const body = await req.json();
    const created = await createPromoCode(auth!.businessId, auth!.user.id, {
      name: String(body.name || ""),
      code: String(body.code || ""),
      description: body.description ?? null,
      sourceType: body.sourceType === "INFLUENCER" ? "INFLUENCER" : "GENERAL",
      influencerName: body.influencerName ?? null,
      influencerHandle: body.influencerHandle ?? null,
      discountType: body.discountType === "FIXED_AMOUNT" ? "FIXED_AMOUNT" : "PERCENTAGE",
      discountValue: Number(body.discountValue),
      minOrderAmount:
        body.minOrderAmount !== null && body.minOrderAmount !== undefined && body.minOrderAmount !== ""
          ? Number(body.minOrderAmount)
          : null,
      maxDiscountAmount:
        body.maxDiscountAmount !== null && body.maxDiscountAmount !== undefined && body.maxDiscountAmount !== ""
          ? Number(body.maxDiscountAmount)
          : null,
      startsAt: body.startsAt || null,
      expiresAt: body.expiresAt || null,
      isUnlimitedUses: Boolean(body.isUnlimitedUses),
      maxUses:
        body.isUnlimitedUses || body.maxUses === null || body.maxUses === undefined || body.maxUses === ""
          ? null
          : Number(body.maxUses),
      perCustomerLimit:
        body.perCustomerLimit !== null && body.perCustomerLimit !== undefined && body.perCustomerLimit !== ""
          ? Number(body.perCustomerLimit)
          : null,
      isActive: body.isActive !== undefined ? Boolean(body.isActive) : true,
      applicableProductIds: Array.isArray(body.applicableProductIds) ? body.applicableProductIds : [],
      applicableCategories: Array.isArray(body.applicableCategories) ? body.applicableCategories : [],
    });

    return NextResponse.json(
      { success: true, data: serializePlainObject(created) },
      { status: 201, headers: NO_STORE_HEADERS }
    );
  } catch (err: any) {
    const msg = err?.message || "Failed to create promotional code.";
    const isClient =
      msg.includes("must") ||
      msg.includes("Please") ||
      msg.includes("already exists") ||
      msg.includes("already used") ||
      msg.includes("cannot");
    return NextResponse.json(
      { success: false, error: msg },
      { status: isClient ? 400 : 500, headers: NO_STORE_HEADERS }
    );
  }
}
