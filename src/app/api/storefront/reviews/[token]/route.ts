import { NextResponse } from "next/server";
import { z } from "zod";
import {
  getPublicReviewContextByToken,
  submitPublicVerifiedReview,
} from "@/lib/services/verified-reviews";
import {
  checkDistributedRateLimit,
  getClientIpAddress,
} from "@/lib/storefront/rate-limit";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate",
};

const SubmitReviewSchema = z.object({
  rating: z.number().int().min(1).max(5),
  longevity: z
    .enum(["UNDER_4_HOURS", "HOURS_4_TO_6", "HOURS_6_TO_8", "HOURS_8_TO_12", "OVER_12_HOURS"])
    .optional()
    .nullable(),
  projection: z.enum(["SOFT", "MODERATE", "STRONG"]).optional().nullable(),
  comments: z.string().max(2000).optional().nullable(),
});

export async function GET(
  req: Request,
  context: { params: Promise<{ token: string }> }
) {
  try {
    const ip = getClientIpAddress(req);
    const rl = await checkDistributedRateLimit(`sf_review_get:${ip}`, {
      maxRequests: 30,
      windowMs: 60_000,
      sharedStore: "db",
      ipAddress: ip,
    });
    if (!rl.allowed) {
      return NextResponse.json(
        { success: false, error: "Too many requests. Please wait a moment and try again." },
        {
          status: 429,
          headers: { ...NO_STORE_HEADERS, "Retry-After": String(rl.retryAfterSeconds) },
        }
      );
    }

    const { token } = await context.params;
    const result = await getPublicReviewContextByToken(token);

    if (result.state !== "VALID" || !result.context) {
      const statusMap: Record<string, number> = {
        INVALID: 404,
        EXPIRED: 410,
        REVOKED: 410,
        ALREADY_SUBMITTED: 409,
      };
      return NextResponse.json(
        { success: false, state: result.state },
        { status: statusMap[result.state] || 400, headers: NO_STORE_HEADERS }
      );
    }

    return NextResponse.json(
      { success: true, state: "VALID", data: result.context },
      { headers: NO_STORE_HEADERS }
    );
  } catch (error: any) {
    console.error("GET /api/storefront/reviews/[token] error:", error);
    return NextResponse.json(
      { success: false, error: "Unable to verify review link." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

export async function POST(
  req: Request,
  context: { params: Promise<{ token: string }> }
) {
  try {
    const ip = getClientIpAddress(req);
    const rl = await checkDistributedRateLimit(`sf_review_post:${ip}`, {
      maxRequests: 10,
      windowMs: 60_000,
      sharedStore: "db",
      ipAddress: ip,
    });
    if (!rl.allowed) {
      return NextResponse.json(
        { success: false, error: "Too many submissions from this device. Please wait a minute." },
        {
          status: 429,
          headers: { ...NO_STORE_HEADERS, "Retry-After": String(rl.retryAfterSeconds) },
        }
      );
    }

    const { token } = await context.params;
    const body = await req.json().catch(() => null);
    const parsed = SubmitReviewSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          success: false,
          error: parsed.error.issues[0]?.message || "Please check your review rating and fields.",
        },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const result = await submitPublicVerifiedReview(token, parsed.data);
    return NextResponse.json(
      { success: true, data: result },
      { status: 201, headers: NO_STORE_HEADERS }
    );
  } catch (error: any) {
    const msg = error?.message || "Failed to submit verified review.";
    const status = msg.includes("ALREADY_SUBMITTED")
      ? 409
      : msg.includes("EXPIRED") || msg.includes("REVOKED")
      ? 410
      : msg.includes("INVALID_REVIEW_LINK")
      ? 404
      : 400;
    return NextResponse.json(
      { success: false, error: msg.replace(/^[A-Z_]+:\s*/, "") },
      { status, headers: NO_STORE_HEADERS }
    );
  }
}
