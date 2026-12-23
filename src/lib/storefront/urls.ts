export const DEFAULT_STOREFRONT_ORIGIN = "https://avencialuxury.vercel.app";

export interface ResolveStorefrontOriginOptions {
  isProduction?: boolean;
}

function buildCanonicalProductSlug(name: string, id: string): string {
  const slugBase =
    name
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "fragrance";
  return `${slugBase}--${id}`;
}

/**
 * Validates and normalizes a storefront origin URL.
 * Enforces HTTPS in production (allowing HTTP localhost/127.0.0.1 in non-production)
 * and rejects unsafe schemes, embedded credentials, paths, queries, or fragments.
 */
export function resolveStorefrontOrigin(
  rawUrl?: string | null,
  options?: ResolveStorefrontOriginOptions
): string {
  const isProd =
    options?.isProduction ?? process.env.NODE_ENV === "production";
  const trimmed = typeof rawUrl === "string" ? rawUrl.trim() : "";
  if (!trimmed) return DEFAULT_STOREFRONT_ORIGIN;

  try {
    const parsed = new URL(trimmed);
    if (parsed.username || parsed.password) {
      return DEFAULT_STOREFRONT_ORIGIN;
    }

    const isHttps = parsed.protocol === "https:";
    const isLocalHttp =
      !isProd &&
      parsed.protocol === "http:" &&
      (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1");

    if (!isHttps && !isLocalHttp) {
      return DEFAULT_STOREFRONT_ORIGIN;
    }

    return parsed.origin.replace(/\/+$/, "");
  } catch {
    return DEFAULT_STOREFRONT_ORIGIN;
  }
}

/**
 * Returns the centralized canonical storefront origin configured via NEXT_PUBLIC_STORE_URL
 * (with optional server-side STORE_URL fallback), validated safely.
 */
export function getStorefrontBaseUrl(): string {
  const configured =
    process.env.NEXT_PUBLIC_STORE_URL || process.env.STORE_URL || null;
  return resolveStorefrontOrigin(configured);
}

/**
 * Returns the canonical public storefront homepage URL (/store).
 */
export function buildStorefrontHomeUrl(baseUrl?: string): string {
  const origin = baseUrl ? resolveStorefrontOrigin(baseUrl) : getStorefrontBaseUrl();
  return `${origin}/store`;
}

/**
 * Returns a clean public catalogue URL (/shop) with optional safe filter params.
 */
export function buildStorefrontShopUrl(
  params?: {
    family?: string | null;
    category?: string | null;
    search?: string | null;
  },
  baseUrl?: string
): string {
  const origin = baseUrl ? resolveStorefrontOrigin(baseUrl) : getStorefrontBaseUrl();
  const query = new URLSearchParams();

  if (params?.family?.trim()) query.set("family", params.family.trim());
  if (params?.category?.trim()) query.set("category", params.category.trim());
  if (params?.search?.trim()) query.set("search", params.search.trim());

  const qs = query.toString();
  return qs ? `${origin}/shop?${qs}` : `${origin}/shop`;
}

/**
 * Returns a direct public PDP URL (/shop/<slug>) only when the product is eligible:
 * active and positively priced. Returns null for inactive, deleted, or zero-priced items
 * so callers can safely fall back to /store or omit broken links.
 */
export function buildStorefrontProductUrl(
  product: {
    id?: string | null;
    name?: string | null;
    isActive?: boolean | null;
    sellingPrice?: number | string | null;
  },
  baseUrl?: string
): string | null {
  const id = typeof product.id === "string" ? product.id.trim() : "";
  if (!id) return null;
  if (product.isActive === false) return null;

  if (product.sellingPrice !== undefined && product.sellingPrice !== null) {
    const price = Number(product.sellingPrice);
    if (!Number.isFinite(price) || price <= 0) {
      return null;
    }
  }

  const origin = baseUrl ? resolveStorefrontOrigin(baseUrl) : getStorefrontBaseUrl();
  const slug = buildCanonicalProductSlug(product.name?.trim() || "product", id);
  return `${origin}/shop/${slug}`;
}

export interface WhatsAppStatusCaptionProduct {
  name: string;
  brand?: string | null;
  category?: string | null;
  size?: string | null;
  shade?: string | null;
  finish?: string | null;
  concentration?: string | null;
  sellingPrice: number;
  currency?: string | null;
  availableQuantity?: number | null;
  description?: string | null;
}

/**
 * Generates a crisp, ready-to-post WhatsApp Status caption featuring
 * product name, GH₵ selling price, compact details, and direct website link.
 */
export function buildWhatsAppStatusCaption(
  product: WhatsAppStatusCaptionProduct,
  productUrl?: string | null
): string {
  const currencyPrefix =
    !product.currency || product.currency === "GHS" ? "GH₵" : `${product.currency} `;
  const formattedPrice = Number.isFinite(product.sellingPrice)
    ? `${currencyPrefix}${product.sellingPrice.toLocaleString("en-US", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      })}`
    : "";

  const details = [
    product.brand?.trim(),
    product.shade?.trim(),
    product.finish?.trim(),
    product.size?.trim(),
    product.concentration?.trim(),
  ]
    .filter(Boolean)
    .join(" · ");

  const lines: string[] = [`✨ ${product.name.trim()}`];
  if (details) {
    lines.push(details);
  }
  if (formattedPrice) {
    lines.push(`Price: ${formattedPrice}`);
  }
  if (productUrl && productUrl.trim()) {
    lines.push("");
    lines.push(`Order / view details: ${productUrl.trim()}`);
  }

  return lines.join("\n");
}
