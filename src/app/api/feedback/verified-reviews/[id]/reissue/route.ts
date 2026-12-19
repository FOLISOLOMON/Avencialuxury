import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/session";
import { reissueVerifiedReviewToken } from "@/lib/services/verified-reviews";
import { serializePlainObject } from "@/lib/utils";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { auth, errorResponse } = await requireAuth(request, {
      allowedRoles: ["OWNER"],
    });
    if (errorResponse) return errorResponse;

    const { id } = await context.params;
    const reqOrigin = (() => {
      try {
        return new URL(request.url).origin;
      } catch {
        return null;
      }
    })();

    const result = await reissueVerifiedReviewToken({
      businessId: auth!.businessId,
      actorId: auth!.user.id,
      feedbackId: id,
      originUrl: reqOrigin,
    });

    return NextResponse.json({
      success: true,
      data: serializePlainObject(result),
    });
  } catch (error: any) {
    const msg = error?.message || "Failed to reissue review link.";
    const status = msg.includes("NOT_FOUND") ? 404 : 400;
    return NextResponse.json({ success: false, error: msg }, { status });
  }
}
