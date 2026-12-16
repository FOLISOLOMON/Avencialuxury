import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth/session";
import {
  deleteCloudinaryAssetIfUnreferenced,
  getCloudinaryConfig,
} from "@/lib/media/cloudinary";
import { checkSlidingWindowRateLimit } from "@/lib/storefront/rate-limit";

const CleanupSchema = z.object({
  imageUrl: z.string().min(1).max(1000),
});

export async function POST(req: Request) {
  try {
    const { auth, errorResponse } = await requireAuth(req, { allowedRoles: ["OWNER"] });
    if (errorResponse) return errorResponse;

    const rl = checkSlidingWindowRateLimit(`cloudinary_cleanup:${auth!.user.id}`, {
      maxRequests: 30,
      windowMs: 60_000,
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

    const result = await deleteCloudinaryAssetIfUnreferenced(parsed.data.imageUrl);
    return NextResponse.json({ success: true, data: result });
  } catch (err: any) {
    console.error("POST /api/products/image-cleanup error:", err);
    return NextResponse.json(
      { success: false, error: err?.message || "Failed to clean up image." },
      { status: 500 }
    );
  }
}
