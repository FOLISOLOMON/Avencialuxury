import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth/session";
import { moderateVerifiedReview } from "@/lib/services/verified-reviews";
import { serializePlainObject } from "@/lib/utils";

const ModerateSchema = z.object({
  decision: z.enum(["APPROVE", "REJECT"]),
  reason: z.string().trim().max(500).optional().nullable(),
});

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
    const body = await request.json().catch(() => null);
    const parsed = ModerateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          success: false,
          error: parsed.error.issues[0]?.message || "Invalid moderation payload.",
        },
        { status: 400 }
      );
    }

    const updated = await moderateVerifiedReview({
      businessId: auth!.businessId,
      actorId: auth!.user.id,
      feedbackId: id,
      decision: parsed.data.decision,
      reason: parsed.data.reason,
    });

    return NextResponse.json({
      success: true,
      data: serializePlainObject(updated),
    });
  } catch (error: any) {
    const msg = error?.message || "Failed to moderate verified review.";
    const status = msg.includes("NOT_FOUND") ? 404 : 400;
    return NextResponse.json({ success: false, error: msg }, { status });
  }
}
