export const CLOUDINARY_PRODUCT_FOLDER = "avencia/products";
export const CLOUDINARY_MARKETING_FOLDER = "avencia/marketing";
export const MAX_PRODUCT_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB
export const MAX_CAMPAIGN_IMAGE_BYTES = 8 * 1024 * 1024; // 8 MB
export const ALLOWED_IMAGE_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
] as const;

export type AllowedImageMimeType = (typeof ALLOWED_IMAGE_MIME_TYPES)[number];
export type StorefrontImageVariant = "card" | "detail" | "thumb" | "og";
export type CampaignImageVariant = "thumb" | "preview" | "mobile" | "desktop";

export interface ParsedCloudinaryCredentials {
  cloudName: string;
  apiKey: string;
  apiSecret: string;
}

/**
 * Parses a standard Cloudinary connection URL:
 * `cloudinary://<api_key>:<api_secret>@<cloud_name>`
 */
export function parseCloudinaryUrl(
  rawUrl: string | null | undefined
): ParsedCloudinaryCredentials | null {
  if (!rawUrl || typeof rawUrl !== "string") return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "cloudinary:") return null;
    const apiKey = decodeURIComponent(parsed.username || "").trim();
    const apiSecret = decodeURIComponent(parsed.password || "").trim();
    const cloudName = parsed.hostname.trim();
    if (!apiKey || !apiSecret || !cloudName) return null;
    return { cloudName, apiKey, apiSecret };
  } catch {
    return null;
  }
}

const VARIANT_TRANSFORMS: Record<StorefrontImageVariant, string> = {
  thumb: "f_auto,q_auto,c_limit,w_240",
  card: "f_auto,q_auto,c_limit,w_640",
  detail: "f_auto,q_auto,c_limit,w_1200",
  og: "f_jpg,q_auto:good,c_fill,g_auto,w_1200,h_630",
};

const CAMPAIGN_VARIANT_TRANSFORMS: Record<CampaignImageVariant, string> = {
  thumb: "f_auto,q_auto,c_limit,w_320",
  preview: "f_auto,q_auto,c_limit,w_800",
  mobile: "f_auto,q_auto,c_limit,w_900",
  desktop: "f_auto,q_auto,c_limit,w_1600",
};

export function isAllowedImageMimeType(mime: string): mime is AllowedImageMimeType {
  return (ALLOWED_IMAGE_MIME_TYPES as readonly string[]).includes(
    String(mime || "").toLowerCase().trim()
  );
}

/**
 * Inspects leading file bytes to verify real image format (JPEG, PNG, WebP),
 * preventing spoofed file extensions or MIME headers.
 */
export function detectImageFormatFromBytes(
  bytes: Uint8Array
): AllowedImageMimeType | null {
  if (!bytes || bytes.length < 12) return null;

  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return "image/png";
  }

  // WebP: "RIFF" .... "WEBP"
  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return "image/webp";
  }

  return null;
}

/**
 * Builds a collision-resistant public_id slug within avencia/products.
 * Note: Cloudinary receives `folder` separately, so this returns the filename segment.
 */
export function buildProductImagePublicId(productHint?: string | null): string {
  const slug = String(productHint || "perfume")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 36);
  const ts = Date.now().toString(36);
  const randomBytes = crypto.getRandomValues(new Uint8Array(6));
  const rand = Array.from(randomBytes, (b) => b.toString(36).padStart(2, "0"))
    .join("")
    .slice(0, 8);
  return `${slug || "perfume"}-${ts}-${rand}`;
}

/**
 * Builds a collision-resistant public_id slug within avencia/marketing.
 */
export function buildMarketingImagePublicId(campaignHint?: string | null): string {
  const slug = String(campaignHint || "campaign")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 36);
  const ts = Date.now().toString(36);
  const randomBytes = crypto.getRandomValues(new Uint8Array(6));
  const rand = Array.from(randomBytes, (b) => b.toString(36).padStart(2, "0"))
    .join("")
    .slice(0, 8);
  return `${slug || "campaign"}-${ts}-${rand}`;
}

/**
 * Generates Cloudinary SHA-1 upload/destroy signature per official Cloudinary spec:
 * Sort non-empty signed params alphabetically as `key=value` joined by `&`, append `apiSecret`, SHA-1 hex.
 */
export async function signCloudinaryParams(
  params: Record<string, string | number | undefined | null>,
  apiSecret: string
): Promise<string> {
  if (!apiSecret || !apiSecret.trim()) {
    throw new Error("Cloudinary API secret is required for signing.");
  }

  const pairs = Object.entries(params)
    .filter(([, val]) => val !== undefined && val !== null && String(val) !== "")
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}=${v}`);

  const toSign = `${pairs.join("&")}${apiSecret}`;
  const encoded = new TextEncoder().encode(toSign);
  const digest = await crypto.subtle.digest("SHA-1", encoded);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export interface ValidateCloudinaryUrlOptions {
  requireCloudName?: boolean;
  allowTransformSegment?: boolean;
}

const SAFE_CLOUDINARY_FILENAME_REGEX = /^[a-z0-9][a-z0-9_-]*\.(jpg|jpeg|png|webp)$/i;

/**
 * Validates that a product image URL is a trusted HTTPS Cloudinary delivery URL
 * pointing to the expected cloud name and `avencia/products/<filename>` asset.
 */
export function validateCloudinaryProductImageUrl(
  rawUrl: string,
  expectedCloudName?: string | null,
  options?: ValidateCloudinaryUrlOptions
): { valid: boolean; normalizedUrl: string | null; publicId: string | null; reason?: string } {
  const trimmed = String(rawUrl || "").trim();
  if (!trimmed) {
    return { valid: false, normalizedUrl: null, publicId: null, reason: "Image URL is empty." };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, normalizedUrl: null, publicId: null, reason: "Malformed image URL." };
  }

  if (parsed.protocol !== "https:") {
    return {
      valid: false,
      normalizedUrl: null,
      publicId: null,
      reason: "Product image URL must use HTTPS.",
    };
  }

  if (parsed.username || parsed.password || parsed.port) {
    return {
      valid: false,
      normalizedUrl: null,
      publicId: null,
      reason: "Cloudinary product image URLs must not include credentials or custom ports.",
    };
  }

  if (parsed.hostname.toLowerCase() !== "res.cloudinary.com") {
    return {
      valid: false,
      normalizedUrl: null,
      publicId: null,
      reason: "Product images must be hosted on Cloudinary (res.cloudinary.com).",
    };
  }

  if (parsed.search || parsed.hash) {
    return {
      valid: false,
      normalizedUrl: null,
      publicId: null,
      reason: "Cloudinary product image URLs must not contain query strings or fragments.",
    };
  }

  const trimmedExpectedCloud = expectedCloudName?.trim() || "";
  if (options?.requireCloudName && !trimmedExpectedCloud) {
    return {
      valid: false,
      normalizedUrl: null,
      publicId: null,
      reason: "Cloudinary account is not configured on the server.",
    };
  }

  const segments = parsed.pathname.split("/").filter(Boolean);
  // Expected shape: /<cloudName>/image/upload/[optional v12345]/avencia/products/<asset>.<ext>
  if (segments.length < 5 || segments[1] !== "image" || segments[2] !== "upload") {
    return {
      valid: false,
      normalizedUrl: null,
      publicId: null,
      reason: "Invalid Cloudinary image upload path.",
    };
  }

  const cloudName = segments[0];
  if (trimmedExpectedCloud && cloudName !== trimmedExpectedCloud) {
    return {
      valid: false,
      normalizedUrl: null,
      publicId: null,
      reason: "Image URL does not belong to Avencia's configured Cloudinary account.",
    };
  }

  let tail = segments.slice(3);
  if (
    options?.allowTransformSegment &&
    tail.length > 0 &&
    !tail[0].match(/^v\d+$/) &&
    (tail[0].includes(",") || tail[0].startsWith("f_") || tail[0].startsWith("w_"))
  ) {
    tail = tail.slice(1);
  }

  // Optional single version segment v<digits>
  if (tail.length > 0 && /^v\d+$/.test(tail[0])) {
    tail = tail.slice(1);
  }

  const expectedFolderParts = CLOUDINARY_PRODUCT_FOLDER.split("/");
  if (
    tail.length !== expectedFolderParts.length + 1 ||
    tail[0] !== expectedFolderParts[0] ||
    tail[1] !== expectedFolderParts[1]
  ) {
    return {
      valid: false,
      normalizedUrl: null,
      publicId: null,
      reason: `Image URL must reside directly inside ${CLOUDINARY_PRODUCT_FOLDER}.`,
    };
  }

  const fileName = tail[2];
  if (!SAFE_CLOUDINARY_FILENAME_REGEX.test(fileName)) {
    return {
      valid: false,
      normalizedUrl: null,
      publicId: null,
      reason: "Invalid Cloudinary image filename or extension.",
    };
  }

  const publicId = `${CLOUDINARY_PRODUCT_FOLDER}/${fileName.replace(/\.[a-zA-Z0-9]+$/, "")}`;

  return {
    valid: true,
    normalizedUrl: `https://res.cloudinary.com${parsed.pathname}`,
    publicId,
  };
}

export function extractCloudinaryPublicId(
  imageUrl: string | null | undefined,
  expectedCloudName?: string | null
): string | null {
  if (!imageUrl) return null;
  const check = validateCloudinaryProductImageUrl(imageUrl, expectedCloudName, {
    allowTransformSegment: true,
  });
  return check.valid ? check.publicId : null;
}

/**
 * Injects deterministic Cloudinary optimization transforms (f_auto, q_auto, responsive width)
 * without duplicating transformation segments if already applied.
 */
export function getOptimizedProductImageUrl(
  rawUrl: string | null | undefined,
  variant: StorefrontImageVariant = "card"
): string | null {
  if (!rawUrl || !rawUrl.trim()) return null;
  const trimmed = rawUrl.trim();

  const check = validateCloudinaryProductImageUrl(trimmed, null, {
    allowTransformSegment: true,
  });
  if (!check.valid) {
    return trimmed.startsWith("/") && !trimmed.startsWith("//") ? trimmed : null;
  }

  const parsed = new URL(trimmed);
  const uploadMarker = "/image/upload/";
  const idx = parsed.pathname.indexOf(uploadMarker);
  if (idx === -1) return trimmed;

  const prefix = parsed.pathname.slice(0, idx + uploadMarker.length);
  const remainder = parsed.pathname.slice(idx + uploadMarker.length);
  const transform = VARIANT_TRANSFORMS[variant];

  // Strip any leading transformation segment (does not start with v<digits>/ or avencia/)
  const parts = remainder.split("/");
  const cleanedParts =
    parts.length > 0 &&
    !parts[0].match(/^v\d+$/) &&
    !remainder.startsWith(`${CLOUDINARY_PRODUCT_FOLDER}/`) &&
    (parts[0].includes(",") || parts[0].startsWith("f_") || parts[0].startsWith("w_"))
      ? parts.slice(1)
      : parts;

  return `${parsed.origin}${prefix}${transform}/${cleanedParts.join("/")}`;
}

function validateCloudinaryFolderImageUrl(
  rawUrl: string,
  expectedFolder: string,
  expectedCloudName?: string | null,
  options?: ValidateCloudinaryUrlOptions
): { valid: boolean; normalizedUrl: string | null; publicId: string | null; reason?: string } {
  const trimmed = String(rawUrl || "").trim();
  if (!trimmed) {
    return { valid: false, normalizedUrl: null, publicId: null, reason: "Image URL is empty." };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, normalizedUrl: null, publicId: null, reason: "Malformed image URL." };
  }

  if (parsed.protocol !== "https:") {
    return {
      valid: false,
      normalizedUrl: null,
      publicId: null,
      reason: "Campaign image URL must use HTTPS.",
    };
  }

  if (parsed.username || parsed.password || parsed.port) {
    return {
      valid: false,
      normalizedUrl: null,
      publicId: null,
      reason: "Cloudinary image URLs must not include credentials or custom ports.",
    };
  }

  if (parsed.hostname.toLowerCase() !== "res.cloudinary.com") {
    return {
      valid: false,
      normalizedUrl: null,
      publicId: null,
      reason: "Campaign artwork must be hosted on Cloudinary (res.cloudinary.com).",
    };
  }

  if (parsed.search || parsed.hash) {
    return {
      valid: false,
      normalizedUrl: null,
      publicId: null,
      reason: "Cloudinary image URLs must not contain query strings or fragments.",
    };
  }

  const trimmedExpectedCloud = expectedCloudName?.trim() || "";
  if (options?.requireCloudName && !trimmedExpectedCloud) {
    return {
      valid: false,
      normalizedUrl: null,
      publicId: null,
      reason: "Cloudinary account is not configured on the server.",
    };
  }

  const segments = parsed.pathname.split("/").filter(Boolean);
  if (segments.length < 5 || segments[1] !== "image" || segments[2] !== "upload") {
    return {
      valid: false,
      normalizedUrl: null,
      publicId: null,
      reason: "Invalid Cloudinary image upload path.",
    };
  }

  const cloudName = segments[0];
  if (trimmedExpectedCloud && cloudName !== trimmedExpectedCloud) {
    return {
      valid: false,
      normalizedUrl: null,
      publicId: null,
      reason: "Image URL does not belong to Avencia's configured Cloudinary account.",
    };
  }

  let tail = segments.slice(3);
  if (
    options?.allowTransformSegment &&
    tail.length > 0 &&
    !tail[0].match(/^v\d+$/) &&
    (tail[0].includes(",") || tail[0].startsWith("f_") || tail[0].startsWith("w_"))
  ) {
    tail = tail.slice(1);
  }

  if (tail.length > 0 && /^v\d+$/.test(tail[0])) {
    tail = tail.slice(1);
  }

  const expectedFolderParts = expectedFolder.split("/");
  if (
    tail.length !== expectedFolderParts.length + 1 ||
    tail[0] !== expectedFolderParts[0] ||
    tail[1] !== expectedFolderParts[1]
  ) {
    return {
      valid: false,
      normalizedUrl: null,
      publicId: null,
      reason: `Image URL must reside directly inside ${expectedFolder}.`,
    };
  }

  const fileName = tail[2];
  if (!SAFE_CLOUDINARY_FILENAME_REGEX.test(fileName)) {
    return {
      valid: false,
      normalizedUrl: null,
      publicId: null,
      reason: "Invalid Cloudinary image filename or extension.",
    };
  }

  const publicId = `${expectedFolder}/${fileName.replace(/\.[a-zA-Z0-9]+$/, "")}`;

  return {
    valid: true,
    normalizedUrl: `https://res.cloudinary.com${parsed.pathname}`,
    publicId,
  };
}

/**
 * Validates that a campaign image URL is a trusted HTTPS Cloudinary delivery URL
 * pointing to the expected cloud name and `avencia/marketing/<filename>` asset.
 */
export function validateCloudinaryMarketingImageUrl(
  rawUrl: string,
  expectedCloudName?: string | null,
  options?: ValidateCloudinaryUrlOptions
): { valid: boolean; normalizedUrl: string | null; publicId: string | null; reason?: string } {
  return validateCloudinaryFolderImageUrl(
    rawUrl,
    CLOUDINARY_MARKETING_FOLDER,
    expectedCloudName,
    options
  );
}

export function extractCloudinaryMarketingPublicId(
  imageUrl: string | null | undefined,
  expectedCloudName?: string | null
): string | null {
  if (!imageUrl) return null;
  const check = validateCloudinaryMarketingImageUrl(imageUrl, expectedCloudName, {
    allowTransformSegment: true,
  });
  return check.valid ? check.publicId : null;
}

/**
 * Injects deterministic Cloudinary optimization transforms (f_auto, q_auto, responsive width)
 * for Marketing Studio campaign artwork without duplicating transform segments.
 */
export function getOptimizedMarketingImageUrl(
  rawUrl: string | null | undefined,
  variant: CampaignImageVariant = "desktop"
): string | null {
  if (!rawUrl || !rawUrl.trim()) return null;
  const trimmed = rawUrl.trim();

  const check = validateCloudinaryMarketingImageUrl(trimmed, null, {
    allowTransformSegment: true,
  });
  if (!check.valid) {
    return null;
  }

  const parsed = new URL(trimmed);
  const uploadMarker = "/image/upload/";
  const idx = parsed.pathname.indexOf(uploadMarker);
  if (idx === -1) return trimmed;

  const prefix = parsed.pathname.slice(0, idx + uploadMarker.length);
  const remainder = parsed.pathname.slice(idx + uploadMarker.length);
  const transform = CAMPAIGN_VARIANT_TRANSFORMS[variant];

  const parts = remainder.split("/");
  const cleanedParts =
    parts.length > 0 &&
    !parts[0].match(/^v\d+$/) &&
    !remainder.startsWith(`${CLOUDINARY_MARKETING_FOLDER}/`) &&
    (parts[0].includes(",") || parts[0].startsWith("f_") || parts[0].startsWith("w_"))
      ? parts.slice(1)
      : parts;

  return `${parsed.origin}${prefix}${transform}/${cleanedParts.join("/")}`;
}
