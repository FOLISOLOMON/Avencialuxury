import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth/session";
import {
  createSignedProductUploadPayload,
  getCloudinaryConfig,
} from "@/lib/media/cloudinary";
import {
  isAllowedImageMimeType,
  MAX_PRODUCT_IMAGE_BYTES,
} from "@/lib/media/cloudinary-core";
import { checkSlidingWindowRateLimit } from "@/lib/storefront/rate-limit";

const SignatureRequestSchema = z.object({
  mimeType: z.string().min(1),
  fileSize: z.number().int().positive(),
  productHint: z.string().max(120).optional().nullable(),
});

export async function POST(req: Request) {
  try {
    const { auth, errorResponse } = await requireAuth(req, { allowedRoles: ["OWNER"] });
    if (errorResponse) return errorResponse;

    const rl = checkSlidingWindowRateLimit(`cloudinary_sig:${auth!.user.id}`, {
      maxRequests: 30,
      windowMs: 60_000,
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
            "Cloudinary image storage is not configured yet. Add CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET to your server environment.",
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
          error: "Unsupported image format. Please upload a JPEG, PNG, or WebP file.",
        },
        { status: 400 }
      );
    }

    if (parsed.data.fileSize > MAX_PRODUCT_IMAGE_BYTES) {
      return NextResponse.json(
        {
          success: false,
          error: "Image exceeds the 5 MB size limit. Please choose a smaller file.",
        },
        { status: 400 }
      );
    }

    const payload = await createSignedProductUploadPayload({
      productHint: parsed.data.productHint,
    });

    return NextResponse.json(
      { success: true, data: payload },
      { headers: { "Cache-Control": "no-store, must-revalidate" } }
    );
  } catch (err: any) {
    console.error("POST /api/products/image-upload-signature error:", err);
    return NextResponse.json(
      { success: false, error: err?.message || "Failed to initialize image upload." },
      { status: 500 }
    );
  }
}
