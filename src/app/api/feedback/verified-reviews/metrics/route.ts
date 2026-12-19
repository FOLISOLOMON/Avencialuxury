import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/session";
import {
  getVerifiedReviewMetrics,
  listSubmittedReviewsForModeration,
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
    const statusParam = (searchParams.get("status") || "ALL").toUpperCase();
    const allowed = new Set(["ALL", "SUBMITTED", "APPROVED", "REJECTED", "REQUESTED"]);
    const status = (allowed.has(statusParam) ? statusParam : "ALL") as
      | "ALL"
      | "SUBMITTED"
      | "APPROVED"
      | "REJECTED"
      | "REQUESTED";

    const [metrics, reviews] = await Promise.all([
      getVerifiedReviewMetrics(auth!.businessId),
      listSubmittedReviewsForModeration(auth!.businessId, { status }),
    ]);

    return NextResponse.json({
      success: true,
      data: serializePlainObject({ metrics, reviews }),
    });
  } catch (error: any) {
    console.error("GET /api/feedback/verified-reviews/metrics error:", error);
    return NextResponse.json(
      { success: false, error: error?.message || "Failed to load verified review metrics." },
      { status: 500 }
    );
  }
}
