import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/session";
import {
  listEligiblePurchasesForReview,
  type VerifiedReviewStatusType,
} from "@/lib/services/verified-reviews";
import { serializePlainObject } from "@/lib/utils";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET(request: Request) {
  try {
    const { auth, errorResponse } = await requireAuth(request, {
      allowedRoles: ["OWNER"],
    });
    if (errorResponse) return errorResponse;

    const { searchParams } = new URL(request.url);
    const search = searchParams.get("search") || undefined;
    const statusParam = (searchParams.get("reviewStatus") || "ALL").toUpperCase();
    const validStatuses = new Set([
      "ALL",
      "NOT_REQUESTED",
      "REQUESTED",
      "SUBMITTED",
      "APPROVED",
      "REJECTED",
    ]);
    const reviewStatus = (validStatuses.has(statusParam) ? statusParam : "ALL") as
      | VerifiedReviewStatusType
      | "ALL";

    const items = await listEligiblePurchasesForReview(auth!.businessId, {
      search,
      reviewStatus,
    });

    return NextResponse.json({
      success: true,
      data: serializePlainObject(items),
    });
  } catch (error: any) {
    console.error("GET /api/feedback/verified-reviews/eligible error:", error);
    return NextResponse.json(
      { success: false, error: error?.message || "Failed to load eligible purchases." },
      { status: 500 }
    );
  }
}
