import { prisma } from "@/lib/db/prisma";
import {
  buildMarketingImagePublicId,
  buildProductImagePublicId,
  CLOUDINARY_MARKETING_FOLDER,
  CLOUDINARY_PRODUCT_FOLDER,
  extractCloudinaryMarketingPublicId,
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

async function createSignedFolderUploadPayload(params: {
  folder: string;
  publicId: string;
}) {
  const config = getCloudinaryConfig();
  if (!config) {
    throw new Error(
      "Cloudinary is not configured. Set CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET."
    );
  }

  const timestamp = Math.floor(Date.now() / 1000);
  const allowedFormats = "jpg,jpeg,png,webp";

  const signature = await signCloudinaryParams(
    {
      allowed_formats: allowedFormats,
      folder: params.folder,
      public_id: params.publicId,
      timestamp,
    },
    config.apiSecret
  );

  return {
    uploadUrl: `https://api.cloudinary.com/v1_1/${config.cloudName}/image/upload`,
    cloudName: config.cloudName,
    apiKey: config.apiKey,
    timestamp,
    folder: params.folder,
    publicId: params.publicId,
    allowedFormats,
    signature,
  };
}

export async function createSignedProductUploadPayload(params?: {
  productHint?: string | null;
}) {
  return createSignedFolderUploadPayload({
    folder: CLOUDINARY_PRODUCT_FOLDER,
    publicId: buildProductImagePublicId(params?.productHint),
  });
}

export async function createSignedMarketingUploadPayload(params?: {
  campaignHint?: string | null;
}) {
  return createSignedFolderUploadPayload({
    folder: CLOUDINARY_MARKETING_FOLDER,
    publicId: buildMarketingImagePublicId(params?.campaignHint),
  });
}

async function destroyCloudinaryAssetByPublicId(
  config: CloudinaryConfig,
  publicId: string
): Promise<{ deleted: boolean; reason?: string }> {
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

  return destroyCloudinaryAssetByPublicId(config, publicId);
}

/**
 * Safely deletes a Cloudinary marketing campaign asset ONLY if NO MarketingCampaign record
 * references its canonical publicId (protects duplicated or shared campaign artwork).
 */
export async function deleteCloudinaryMarketingAssetIfUnreferenced(
  imageUrl: string | null | undefined,
  deps?: {
    prismaClient?: Pick<typeof prisma, "marketingCampaign">;
    destroyFn?: (config: CloudinaryConfig, publicId: string) => Promise<{ deleted: boolean; reason?: string }>;
  }
): Promise<{ deleted: boolean; reason?: string }> {
  const config = getCloudinaryConfig();
  if (!config) {
    return { deleted: false, reason: "Cloudinary credentials not configured" };
  }

  const publicId = extractCloudinaryMarketingPublicId(imageUrl, config.cloudName);
  if (!publicId) {
    return { deleted: false, reason: "URL is not a managed Cloudinary marketing asset" };
  }

  const db = deps?.prismaClient || prisma;
  const candidateCampaigns = await db.marketingCampaign.findMany({
    where: {
      imageUrl: { contains: publicId },
    },
    select: { id: true, imageUrl: true },
  });

  const isReferenced = candidateCampaigns.some(
    (c) => extractCloudinaryMarketingPublicId(c.imageUrl, config.cloudName) === publicId
  );

  if (isReferenced) {
    return { deleted: false, reason: "Asset is still referenced by another campaign" };
  }

  const destroyFn = deps?.destroyFn || destroyCloudinaryAssetByPublicId;
  return destroyFn(config, publicId);
}
