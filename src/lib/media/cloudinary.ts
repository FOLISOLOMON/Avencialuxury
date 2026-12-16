import { prisma } from "@/lib/db/prisma";
import {
  buildProductImagePublicId,
  CLOUDINARY_PRODUCT_FOLDER,
  extractCloudinaryPublicId,
  parseCloudinaryUrl,
  signCloudinaryParams,
} from "./cloudinary-core";

export interface CloudinaryConfig {
  cloudName: string;
  apiKey: string;
  apiSecret: string;
}

export function getCloudinaryConfig(): CloudinaryConfig | null {
  const cloudName = process.env.CLOUDINARY_CLOUD_NAME?.trim();
  const apiKey = process.env.CLOUDINARY_API_KEY?.trim();
  const apiSecret = process.env.CLOUDINARY_API_SECRET?.trim();
  if (cloudName && apiKey && apiSecret) {
    return { cloudName, apiKey, apiSecret };
  }
  return parseCloudinaryUrl(process.env.CLOUDINARY_URL);
}

export function getConfiguredCloudinaryCloudName(): string | null {
  return getCloudinaryConfig()?.cloudName || null;
}

export async function createSignedProductUploadPayload(params?: {
  productHint?: string | null;
}) {
  const config = getCloudinaryConfig();
  if (!config) {
    throw new Error(
      "Cloudinary is not configured. Set CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET."
    );
  }

  const timestamp = Math.floor(Date.now() / 1000);
  const publicId = buildProductImagePublicId(params?.productHint);
  const folder = CLOUDINARY_PRODUCT_FOLDER;
  const allowedFormats = "jpg,jpeg,png,webp";

  const signature = await signCloudinaryParams(
    {
      allowed_formats: allowedFormats,
      folder,
      public_id: publicId,
      timestamp,
    },
    config.apiSecret
  );

  return {
    uploadUrl: `https://api.cloudinary.com/v1_1/${config.cloudName}/image/upload`,
    cloudName: config.cloudName,
    apiKey: config.apiKey,
    timestamp,
    folder,
    publicId,
    allowedFormats,
    signature,
  };
}

/**
 * Safely deletes a Cloudinary product asset ONLY if NO product record references its publicId.
 * Checks by canonical publicId rather than raw URL string so transformed/re-versioned variants
 * and concurrent product updates cannot delete an in-use asset.
 */
export async function deleteCloudinaryAssetIfUnreferenced(
  imageUrl: string | null | undefined
): Promise<{ deleted: boolean; reason?: string }> {
  const config = getCloudinaryConfig();
  if (!config) {
    return { deleted: false, reason: "Cloudinary credentials not configured" };
  }

  const publicId = extractCloudinaryPublicId(imageUrl, config.cloudName);
  if (!publicId) {
    return { deleted: false, reason: "URL is not a managed Cloudinary product asset" };
  }

  const candidateProducts = await prisma.product.findMany({
    where: {
      imageUrl: { contains: publicId },
    },
    select: { id: true, imageUrl: true },
  });

  const isReferenced = candidateProducts.some(
    (p) => extractCloudinaryPublicId(p.imageUrl, config.cloudName) === publicId
  );

  if (isReferenced) {
    return { deleted: false, reason: "Asset is still referenced by a product" };
  }

  const timestamp = Math.floor(Date.now() / 1000);
  const signature = await signCloudinaryParams(
    {
      invalidate: "true",
      public_id: publicId,
      timestamp,
    },
    config.apiSecret
  );

  const form = new URLSearchParams();
  form.set("public_id", publicId);
  form.set("invalidate", "true");
  form.set("timestamp", String(timestamp));
  form.set("api_key", config.apiKey);
  form.set("signature", signature);

  const res = await fetch(
    `https://api.cloudinary.com/v1_1/${config.cloudName}/image/destroy`,
    {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: form.toString(),
    }
  );

  if (!res.ok) {
    return { deleted: false, reason: `Cloudinary destroy returned ${res.status}` };
  }

  const json = await res.json().catch(() => ({}));
  return { deleted: json?.result === "ok" || json?.result === "not found" };
}
