import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth/session";
import { requestVerifiedReview } from "@/lib/services/verified-reviews";
import { serializePlainObject } from "@/lib/utils";

const RequestReviewSchema = z.object({
  saleItemId: z.string().trim().min(1, "saleItemId is required"),
  confirmDeliveryReceived: z.literal(true, {
    errorMap: () => ({
      message:
        "Please confirm that the customer has received or collected the perfume before requesting a review.",
    }),
  }),
});

export async function POST(request: Request) {
  try {
    const { auth, errorResponse } = await requireAuth(request, {
      allowedRoles: ["OWNER"],
    });
    if (errorResponse) return errorResponse;

    const body = await request.json().catch(() => null);
    const parsed = RequestReviewSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          success: false,
          error: parsed.error.issues[0]?.message || "Invalid review request payload.",
        },
        { status: 400 }
      );
    }

    const reqOrigin = (() => {
      try {
        return new URL(request.url).origin;
      } catch {
        return null;
      }
    })();

    const result = await requestVerifiedReview({
      businessId: auth!.businessId,
      actorId: auth!.user.id,
      saleItemId: parsed.data.saleItemId,
      confirmDeliveryReceived: parsed.data.confirmDeliveryReceived,
      originUrl: reqOrigin,
    });

    return NextResponse.json(
      { success: true, data: serializePlainObject(result) },
      { status: 201 }
    );
  } catch (error: any) {
    const msg = error?.message || "Failed to generate verified review request.";
    const status = msg.includes("NOT_FOUND")
      ? 404
      : msg.includes("ALREADY_SUBMITTED")
      ? 409
      : 400;
    return NextResponse.json({ success: false, error: msg }, { status });
  }
}
