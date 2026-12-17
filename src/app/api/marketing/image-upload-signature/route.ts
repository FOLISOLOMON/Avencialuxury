import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth/session";
import {
  createSignedMarketingUploadPayload,
  getCloudinaryConfig,
} from "@/lib/media/cloudinary";
import {
  isAllowedImageMimeType,
  MAX_CAMPAIGN_IMAGE_BYTES,
} from "@/lib/media/cloudinary-core";
import {
  checkDistributedRateLimit,
  getClientIpAddress,
} from "@/lib/storefront/rate-limit";

const SignatureRequestSchema = z.object({
  mimeType: z.string().min(1),
  fileSize: z.number().int().positive(),
  campaignHint: z.string().max(120).optional().nullable(),
});

export async function POST(req: Request) {
  try {
    const { auth, errorResponse } = await requireAuth(req, { allowedRoles: ["OWNER"] });
    if (errorResponse) return errorResponse;

    const rl = await checkDistributedRateLimit(`marketing_cloudinary_sig:${auth!.user.id}`, {
      maxRequests: 30,
      windowMs: 60_000,
      sharedStore: "db",
      ipAddress: getClientIpAddress(req),
    });
    if (!rl.allowed) {
      return NextResponse.json(
        { success: false, error: "Too many upload signature requests. Please wait a minute." },
        { status: 429, headers: { "Retry-After": String(rl.retryAfterSeconds) } }
      );
    }

    if (!getCloudinaryConfig()) {
      return NextResponse.json(
        {
          success: false,
          error:
            "Cloudinary image storage is not configured yet. Add CLOUDINARY_URL or CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET to your server environment.",
        },
        { status: 503 }
      );
    }

    const body = await req.json().catch(() => null);
    const parsed = SignatureRequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: "Invalid upload metadata." },
        { status: 400 }
      );
    }

    if (!isAllowedImageMimeType(parsed.data.mimeType)) {
      return NextResponse.json(
        {
          success: false,
          error: "Unsupported image format. Please upload a JPEG, PNG, or WebP artwork file.",
        },
        { status: 400 }
      );
    }

    if (parsed.data.fileSize > MAX_CAMPAIGN_IMAGE_BYTES) {
      return NextResponse.json(
        {
          success: false,
          error: "Artwork exceeds the 8 MB size limit. Please choose a smaller file.",
        },
        { status: 400 }
      );
    }

    const payload = await createSignedMarketingUploadPayload({
      campaignHint: parsed.data.campaignHint,
    });

    return NextResponse.json(
      { success: true, data: payload },
      { headers: { "Cache-Control": "no-store, must-revalidate" } }
    );
  } catch (err: any) {
    console.error("POST /api/marketing/image-upload-signature error:", err);
    return NextResponse.json(
      { success: false, error: "Failed to initialize campaign artwork upload." },
      { status: 500 }
    );
  }
}
