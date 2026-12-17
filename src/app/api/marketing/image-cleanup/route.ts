import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth/session";
import {
  deleteCloudinaryMarketingAssetIfUnreferenced,
  getCloudinaryConfig,
} from "@/lib/media/cloudinary";
import { isMissingMarketingTableError } from "@/lib/marketing/service";
import {
  checkDistributedRateLimit,
  getClientIpAddress,
} from "@/lib/storefront/rate-limit";

const CleanupSchema = z.object({
  imageUrl: z.string().min(1).max(1000),
});

export async function POST(req: Request) {
  try {
    const { auth, errorResponse } = await requireAuth(req, { allowedRoles: ["OWNER"] });
    if (errorResponse) return errorResponse;

    const rl = await checkDistributedRateLimit(`marketing_cloudinary_cleanup:${auth!.user.id}`, {
      maxRequests: 30,
      windowMs: 60_000,
      sharedStore: "db",
      ipAddress: getClientIpAddress(req),
    });
    if (!rl.allowed) {
      return NextResponse.json(
        { success: false, error: "Too many cleanup requests. Please wait a minute." },
        { status: 429, headers: { "Retry-After": String(rl.retryAfterSeconds) } }
      );
    }

    if (!getCloudinaryConfig()) {
      return NextResponse.json({
        success: true,
        data: { deleted: false, reason: "Cloudinary not configured" },
      });
    }

    const body = await req.json().catch(() => null);
    const parsed = CleanupSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: "Invalid image URL for cleanup." },
        { status: 400 }
      );
    }

    const result = await deleteCloudinaryMarketingAssetIfUnreferenced(parsed.data.imageUrl);
    return NextResponse.json(
      { success: true, data: result },
      { headers: { "Cache-Control": "no-store, must-revalidate" } }
    );
  } catch (err: any) {
    if (isMissingMarketingTableError(err)) {
      return NextResponse.json(
        {
          success: false,
          error:
            "Marketing Studio's database migration has not been applied yet. Please apply migration 20261217100000_add_marketing_campaigns before running artwork cleanup.",
        },
        { status: 503, headers: { "Cache-Control": "no-store, must-revalidate" } }
      );
    }
    console.error("POST /api/marketing/image-cleanup error:", err);
    return NextResponse.json(
      { success: false, error: "Failed to clean up campaign artwork." },
      { status: 500 }
    );
  }
}
