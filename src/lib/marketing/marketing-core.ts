export const MARKETING_CAMPAIGN_TYPES = [
  "SEASONAL_PROMOTION",
  "DISCOUNT_PROMOTION",
  "NEW_ARRIVALS",
  "FEATURED_COLLECTION",
  "PRODUCT_SPOTLIGHT",
  "SPECIAL_OFFER",
  "GENERAL_ANNOUNCEMENT",
] as const;

export type MarketingCampaignTypeValue = (typeof MARKETING_CAMPAIGN_TYPES)[number];

export const MARKETING_CAMPAIGN_STATUSES = [
  "DRAFT",
  "SCHEDULED",
  "ACTIVE",
  "PAUSED",
  "EXPIRED",
  "ARCHIVED",
] as const;

export type MarketingCampaignStatusValue = (typeof MARKETING_CAMPAIGN_STATUSES)[number];

export const MARKETING_DESTINATION_TYPES = [
  "SHOP_ALL",
  "PRODUCT",
  "COLLECTION",
  "INTERNAL_PAGE",
  "NONE",
] as const;

export type MarketingDestinationTypeValue = (typeof MARKETING_DESTINATION_TYPES)[number];

export const MARKETING_PLACEMENTS = [
  "HOMEPAGE_BANNER",
  "ANNOUNCEMENT_BAR",
] as const;

export type MarketingPlacementValue = (typeof MARKETING_PLACEMENTS)[number];

export const AVENCIA_TIMEZONE = "Africa/Accra";
export const MIN_CAMPAIGN_PRIORITY = 1;
export const MAX_CAMPAIGN_PRIORITY = 1000;
export const DEFAULT_CAMPAIGN_PRIORITY = 50;

export const MARKETING_CAMPAIGN_TYPE_LABELS: Record<MarketingCampaignTypeValue, string> = {
  SEASONAL_PROMOTION: "Seasonal Promotion",
  DISCOUNT_PROMOTION: "Discount Promotion",
  NEW_ARRIVALS: "New Arrivals",
  FEATURED_COLLECTION: "Featured Collection",
  PRODUCT_SPOTLIGHT: "Product Spotlight",
  SPECIAL_OFFER: "Special Offer",
  GENERAL_ANNOUNCEMENT: "General Announcement",
};

export const MARKETING_CAMPAIGN_STATUS_LABELS: Record<MarketingCampaignStatusValue, string> = {
  DRAFT: "Draft",
  SCHEDULED: "Scheduled",
  ACTIVE: "Active",
  PAUSED: "Paused",
  EXPIRED: "Expired",
  ARCHIVED: "Archived",
};

export const APPROVED_INTERNAL_PAGES = [
  { path: "/store", label: "Storefront Home" },
  { path: "/shop", label: "Shop All Fragrances" },
  { path: "/collections", label: "Collections Lookbook" },
  { path: "/fragrance-finder", label: "Fragrance Finder" },
  { path: "/contact", label: "Concierge & Contact" },
  { path: "/order-status", label: "Track Order" },
] as const;

const APPROVED_INTERNAL_PAGE_SET = new Set<string>(
  APPROVED_INTERNAL_PAGES.map((p) => p.path)
);

export interface MarketingCampaignRecord {
  id: string;
  businessId?: string;
  name: string;
  type: MarketingCampaignTypeValue;
  headline: string | null;
  message: string | null;
  announcementText: string | null;
  imageUrl: string | null;
  buttonText: string | null;
  destinationType: MarketingDestinationTypeValue;
  destinationValue: string | null;
  placements: MarketingPlacementValue[];
  priority: number;
  status: MarketingCampaignStatusValue;
  startsAt: Date | string | null;
  endsAt: Date | string | null;
  publishedAt: Date | string | null;
  ctaClicks?: number;
  lastClickedAt?: Date | string | null;
  createdAt: Date | string;
  updatedAt: Date | string;
}

export interface PublicAnnouncementDto {
  id: string;
  type: MarketingCampaignTypeValue;
  announcementText: string;
  buttonText: string | null;
  ctaHref: string | null;
  endsAt: string | null;
}

export interface PublicBannerDto {
  id: string;
  type: MarketingCampaignTypeValue;
  headline: string;
  message: string | null;
  imageUrl: string | null;
  buttonText: string | null;
  ctaHref: string | null;
  endsAt: string | null;
}

export interface MarketingDestinationLookupProduct {
  id: string;
  name: string;
  category?: string | null;
  fragranceFamily?: string | null;
  isActive: boolean;
}

export interface MarketingDestinationLookup {
  activeProductsById: Map<string, MarketingDestinationLookupProduct>;
  availableCategories?: Set<string>;
  availableFamilies?: Set<string>;
  categoryLabels?: string[];
  familyLabels?: string[];
}

export interface ResolvedDestination {
  href: string | null;
  fallbackUsed: boolean;
  warning: string | null;
}

// ==========================================
// TIMEZONE HELPERS (Africa/Accra, GMT+0)
// ==========================================

function toDateOrNull(value: Date | string | null | undefined): Date | null {
  if (value === null || value === undefined || value === "") return null;
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

/**
 * Formats a UTC Date/ISO timestamp for owner display in Africa/Accra timezone.
 */
export function formatAccraDateTime(value: Date | string | null | undefined): string {
  const d = toDateOrNull(value);
  if (!d) return "—";
  try {
    return new Intl.DateTimeFormat("en-GB", {
      timeZone: AVENCIA_TIMEZONE,
      year: "numeric",
      month: "short",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).format(d) + " GMT";
  } catch {
    return d.toISOString();
  }
}

/**
 * Converts a Date/ISO timestamp into a `<input type="datetime-local">` value in Africa/Accra.
 */
export function toAccraDateTimeInputValue(value: Date | string | null | undefined): string {
  const d = toDateOrNull(value);
  if (!d) return "";
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: AVENCIA_TIMEZONE,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).formatToParts(d);
    const get = (type: string) => parts.find((p) => p.type === type)?.value || "";
    const hour = get("hour") === "24" ? "00" : get("hour");
    return `${get("year")}-${get("month")}-${get("day")}T${hour}:${get("minute")}`;
  } catch {
    return d.toISOString().slice(0, 16);
  }
}

/**
 * Parses either an explicit ISO timestamp (with offset/Z) or a bare `YYYY-MM-DDTHH:mm`
 * local input interpreted in Africa/Accra (UTC+0, no DST) into a UTC Date.
 */
export function parseAccraDateTimeInputToUtc(
  value: string | Date | null | undefined
): { valid: boolean; date: Date | null; reason?: string } {
  if (value === null || value === undefined || value === "") {
    return { valid: true, date: null };
  }
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) {
      return { valid: false, date: null, reason: "Invalid date value." };
    }
    return { valid: true, date: value };
  }

  const trimmed = String(value).trim();
  if (!trimmed) return { valid: true, date: null };

  // Bare HTML datetime-local string: YYYY-MM-DDTHH:mm or YYYY-MM-DDTHH:mm:ss
  // Africa/Accra is permanently UTC+0 (GMT) with no DST.
  const bareMatch = trimmed.match(
    /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/
  );
  if (bareMatch) {
    const [, y, m, d, hh, mm, ss] = bareMatch;
    const year = Number(y);
    const month = Number(m);
    const day = Number(d);
    const hour = Number(hh);
    const minute = Number(mm);
    const second = Number(ss || "0");
    const utcMs = Date.UTC(year, month - 1, day, hour, minute, second, 0);
    const date = new Date(utcMs);
    if (
      Number.isNaN(date.getTime()) ||
      date.getUTCFullYear() !== year ||
      date.getUTCMonth() !== month - 1 ||
      date.getUTCDate() !== day ||
      date.getUTCHours() !== hour ||
      date.getUTCMinutes() !== minute
    ) {
      return { valid: false, date: null, reason: "Calendar date or time is invalid." };
    }
    return { valid: true, date };
  }

  // Must carry explicit timezone designator (Z or +/-HH:MM) or valid ISO date
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) {
    return { valid: false, date: null, reason: "Invalid date/time format." };
  }
  return { valid: true, date: parsed };
}

// ==========================================
// TEXT SANITIZATION & XSS GUARD
// ==========================================

const DANGEROUS_MARKUP_REGEX =
  /<\s*\/?\s*(script|iframe|object|embed|svg|style|link|meta|base|form)\b|javascript\s*:|vbscript\s*:|data\s*:\s*text\/html|<[^>]*\bon[a-z]+\s*=/i;

export function containsDangerousHtmlOrScript(input: string | null | undefined): boolean {
  if (!input) return false;
  return DANGEROUS_MARKUP_REGEX.test(String(input));
}

export function sanitizeMarketingText(
  input: string | null | undefined,
  maxLength: number
): string | null {
  if (input === null || input === undefined) return null;
  const cleaned = String(input)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .replace(/<[^>]*>/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return null;
  return cleaned.slice(0, maxLength);
}

// ==========================================
// CTA DESTINATION VALIDATION & RESOLUTION
// ==========================================

const UNSAFE_URL_SCHEME_REGEX =
  /^(https?:|\/\/|javascript:|data:|vbscript:|mailto:|tel:|file:|ftp:)/i;

function slugifyNameForProductHref(name: string): string {
  const cleaned = String(name || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return cleaned || "fragrance";
}

function extractProductIdFromSlugOrId(slugOrId: string): string {
  const trimmed = String(slugOrId || "").trim();
  if (!trimmed) return "";
  const idx = trimmed.lastIndexOf("--");
  if (idx !== -1 && idx + 2 < trimmed.length) {
    return trimmed.slice(idx + 2);
  }
  return trimmed;
}

export function validateMarketingDestination(
  destinationType: MarketingDestinationTypeValue,
  destinationValue: string | null | undefined
): { valid: boolean; normalizedValue: string | null; reason?: string } {
  const raw = destinationValue ? String(destinationValue).trim() : "";

  if (raw && (UNSAFE_URL_SCHEME_REGEX.test(raw) || raw.includes("\\") || raw.includes(".."))) {
    return {
      valid: false,
      normalizedValue: null,
      reason: "External, protocol-relative, or unsafe destination URLs are not permitted.",
    };
  }

  if (raw && containsDangerousHtmlOrScript(raw)) {
    return {
      valid: false,
      normalizedValue: null,
      reason: "Destination contains unsafe characters or script payloads.",
    };
  }

  switch (destinationType) {
    case "NONE":
      return { valid: true, normalizedValue: null };

    case "SHOP_ALL":
      return { valid: true, normalizedValue: "/shop" };

    case "INTERNAL_PAGE": {
      if (!raw || !APPROVED_INTERNAL_PAGE_SET.has(raw)) {
        return {
          valid: false,
          normalizedValue: null,
          reason: "Please choose an approved internal Avencia storefront page.",
        };
      }
      return { valid: true, normalizedValue: raw };
    }

    case "PRODUCT": {
      if (!raw) {
        return {
          valid: false,
          normalizedValue: null,
          reason: "Please select a product for Product Spotlight destinations.",
        };
      }
      const productId = extractProductIdFromSlugOrId(raw);
      if (!/^[a-z0-9][a-z0-9_-]{1,120}$/i.test(productId)) {
        return {
          valid: false,
          normalizedValue: null,
          reason: "Invalid product identifier.",
        };
      }
      return { valid: true, normalizedValue: productId };
    }

    case "COLLECTION": {
      if (!raw) {
        return {
          valid: false,
          normalizedValue: null,
          reason: "Please select a fragrance family or collection.",
        };
      }
      let kind = "family";
      let label = raw;
      if (raw.startsWith("family:")) {
        kind = "family";
        label = raw.slice("family:".length).trim();
      } else if (raw.startsWith("category:")) {
        kind = "category";
        label = raw.slice("category:".length).trim();
      }
      const sanitizedLabel = sanitizeMarketingText(label, 80);
      if (!sanitizedLabel || /[<>\\]/.test(sanitizedLabel)) {
        return {
          valid: false,
          normalizedValue: null,
          reason: "Invalid collection or fragrance family value.",
        };
      }
      return { valid: true, normalizedValue: `${kind}:${sanitizedLabel}` };
    }

    default:
      return {
        valid: false,
        normalizedValue: null,
        reason: "Unsupported CTA destination type.",
      };
  }
}

export function resolveMarketingDestinationHref(
  destinationType: MarketingDestinationTypeValue,
  destinationValue: string | null | undefined,
  lookup?: MarketingDestinationLookup
): ResolvedDestination {
  const check = validateMarketingDestination(destinationType, destinationValue);
  if (!check.valid) {
    return {
      href: "/shop",
      fallbackUsed: true,
      warning: check.reason || "Destination configuration is invalid; defaulting to Shop All.",
    };
  }

  switch (destinationType) {
    case "NONE":
      return { href: null, fallbackUsed: false, warning: null };

    case "SHOP_ALL":
      return { href: "/shop", fallbackUsed: false, warning: null };

    case "INTERNAL_PAGE":
      return {
        href: check.normalizedValue || "/shop",
        fallbackUsed: false,
        warning: null,
      };

    case "PRODUCT": {
      const productId = check.normalizedValue || "";
      if (!lookup) {
        return {
          href: productId ? `/shop/${encodeURIComponent(productId)}` : "/shop",
          fallbackUsed: false,
          warning: null,
        };
      }
      const product = lookup.activeProductsById.get(productId);
      if (!product || !product.isActive) {
        return {
          href: "/shop",
          fallbackUsed: true,
          warning: "Linked product is unavailable or inactive; visitors will be routed to Shop All.",
        };
      }
      const slug = `${slugifyNameForProductHref(product.name)}--${product.id}`;
      return {
        href: `/shop/${slug}`,
        fallbackUsed: false,
        warning: null,
      };
    }

    case "COLLECTION": {
      const normalized = check.normalizedValue || "";
      if (normalized.startsWith("category:")) {
        const cat = normalized.slice("category:".length);
        if (lookup?.availableCategories && !lookup.availableCategories.has(cat.toLowerCase())) {
          return {
            href: "/collections",
            fallbackUsed: true,
            warning: `Category "${cat}" has no active stock; visitors will be routed to Collections.`,
          };
        }
        return {
          href: `/shop?category=${encodeURIComponent(cat)}`,
          fallbackUsed: false,
          warning: null,
        };
      }
      const fam = normalized.startsWith("family:")
        ? normalized.slice("family:".length)
        : normalized;
      if (lookup?.availableFamilies && !lookup.availableFamilies.has(fam.toLowerCase())) {
        return {
          href: "/collections",
          fallbackUsed: true,
          warning: `Collection "${fam}" has no active stock; visitors will be routed to Collections.`,
        };
      }
      return {
        href: `/shop?family=${encodeURIComponent(fam)}`,
        fallbackUsed: false,
        warning: null,
      };
    }
  }
}

// ==========================================
// CAMPAIGN INPUT VALIDATION
// ==========================================

export interface CampaignInputPayload {
  name?: unknown;
  type?: unknown;
  headline?: unknown;
  message?: unknown;
  announcementText?: unknown;
  imageUrl?: unknown;
  buttonText?: unknown;
  destinationType?: unknown;
  destinationValue?: unknown;
  placements?: unknown;
  priority?: unknown;
  status?: unknown;
  startsAt?: unknown;
  endsAt?: unknown;
  publishNow?: unknown;
  expectedUpdatedAt?: unknown;
}

export interface ValidatedCampaignData {
  name: string;
  type: MarketingCampaignTypeValue;
  headline: string | null;
  message: string | null;
  announcementText: string | null;
  imageUrl: string | null;
  buttonText: string | null;
  destinationType: MarketingDestinationTypeValue;
  destinationValue: string | null;
  placements: MarketingPlacementValue[];
  priority: number;
  status: MarketingCampaignStatusValue;
  startsAt: Date | null;
  endsAt: Date | null;
  publishNow: boolean;
}

export function validateMarketingCampaignInput(
  raw: CampaignInputPayload
): { valid: true; data: ValidatedCampaignData } | { valid: false; errors: Record<string, string>; message: string } {
  const errors: Record<string, string> = {};

  const rawStringsToCheck = [
    raw.name,
    raw.headline,
    raw.message,
    raw.announcementText,
    raw.buttonText,
    raw.destinationValue,
  ];
  for (const val of rawStringsToCheck) {
    if (typeof val === "string" && containsDangerousHtmlOrScript(val)) {
      return {
        valid: false,
        errors: { form: "Unsafe HTML, script tags, or JavaScript URIs are not allowed in campaign text." },
        message: "Unsafe HTML or script payload rejected.",
      };
    }
  }

  const name = sanitizeMarketingText(typeof raw.name === "string" ? raw.name : "", 120);
  if (!name || name.length < 2) {
    errors.name = "Internal campaign name must be at least 2 characters.";
  }

  const type = String(raw.type || "SEASONAL_PROMOTION") as MarketingCampaignTypeValue;
  if (!(MARKETING_CAMPAIGN_TYPES as readonly string[]).includes(type)) {
    errors.type = "Invalid campaign type.";
  }

  const rawPlacements = Array.isArray(raw.placements) ? raw.placements : [];
  const placements = Array.from(
    new Set(
      rawPlacements
        .map((p) => String(p))
        .filter((p): p is MarketingPlacementValue =>
          (MARKETING_PLACEMENTS as readonly string[]).includes(p)
        )
    )
  );
  if (placements.length === 0) {
    errors.placements = "Select at least one display placement (Homepage Banner or Announcement Bar).";
  }

  const status = String(raw.status || "DRAFT") as MarketingCampaignStatusValue;
  if (!(MARKETING_CAMPAIGN_STATUSES as readonly string[]).includes(status)) {
    errors.status = "Invalid campaign publication status.";
  } else if (status === "EXPIRED") {
    errors.status =
      "Campaign status EXPIRED is computed automatically from the end date and cannot be set manually.";
  }

  const priorityNum =
    raw.priority === undefined || raw.priority === null || raw.priority === ""
      ? DEFAULT_CAMPAIGN_PRIORITY
      : Number(raw.priority);
  if (
    !Number.isInteger(priorityNum) ||
    priorityNum < MIN_CAMPAIGN_PRIORITY ||
    priorityNum > MAX_CAMPAIGN_PRIORITY
  ) {
    errors.priority = `Priority must be a whole number between ${MIN_CAMPAIGN_PRIORITY} and ${MAX_CAMPAIGN_PRIORITY}.`;
  }

  const headline = sanitizeMarketingText(
    typeof raw.headline === "string" ? raw.headline : null,
    120
  );
  const message = sanitizeMarketingText(
    typeof raw.message === "string" ? raw.message : null,
    360
  );
  const announcementText = sanitizeMarketingText(
    typeof raw.announcementText === "string" ? raw.announcementText : null,
    200
  );
  const buttonText = sanitizeMarketingText(
    typeof raw.buttonText === "string" ? raw.buttonText : null,
    40
  );

  if (placements.includes("HOMEPAGE_BANNER") && !headline) {
    errors.headline = "Public headline is required when Homepage Banner placement is selected.";
  }
  if (placements.includes("ANNOUNCEMENT_BAR") && !announcementText) {
    errors.announcementText =
      "Announcement bar message is required when Announcement Bar placement is selected.";
  }

  const destinationType = String(
    raw.destinationType || "SHOP_ALL"
  ) as MarketingDestinationTypeValue;
  if (!(MARKETING_DESTINATION_TYPES as readonly string[]).includes(destinationType)) {
    errors.destinationType = "Invalid CTA destination type.";
  } else {
    const destCheck = validateMarketingDestination(
      destinationType,
      typeof raw.destinationValue === "string" ? raw.destinationValue : null
    );
    if (!destCheck.valid) {
      errors.destinationValue = destCheck.reason || "Invalid CTA destination.";
    }
  }

  const startsCheck = parseAccraDateTimeInputToUtc(
    raw.startsAt as string | Date | null | undefined
  );
  if (!startsCheck.valid) {
    errors.startsAt = startsCheck.reason || "Invalid start date and time.";
  }
  const endsCheck = parseAccraDateTimeInputToUtc(
    raw.endsAt as string | Date | null | undefined
  );
  if (!endsCheck.valid) {
    errors.endsAt = endsCheck.reason || "Invalid end date and time.";
  }

  if (startsCheck.date && endsCheck.date && endsCheck.date.getTime() <= startsCheck.date.getTime()) {
    errors.endsAt = "End date and time must be strictly later than start date and time.";
  }

  if (status === "SCHEDULED" && !startsCheck.date) {
    errors.startsAt = "A start date and time is required for scheduled campaigns.";
  }

  const imageUrl =
    typeof raw.imageUrl === "string" && raw.imageUrl.trim() ? raw.imageUrl.trim() : null;

  if (Object.keys(errors).length > 0) {
    const firstMsg = Object.values(errors)[0] || "Invalid marketing campaign data.";
    return { valid: false, errors, message: firstMsg };
  }

  const destNormalized = validateMarketingDestination(
    destinationType,
    typeof raw.destinationValue === "string" ? raw.destinationValue : null
  );

  return {
    valid: true,
    data: {
      name: name!,
      type,
      headline,
      message,
      announcementText,
      imageUrl,
      buttonText:
        destinationType === "NONE" ? null : buttonText || (placements.includes("HOMEPAGE_BANNER") ? "Explore Collection" : null),
      destinationType,
      destinationValue: destNormalized.normalizedValue,
      placements,
      priority: priorityNum,
      status,
      startsAt: startsCheck.date,
      endsAt: endsCheck.date,
      publishNow: Boolean(raw.publishNow),
    },
  };
}

// ==========================================
// LIFECYCLE, ELIGIBILITY & PRIORITY ENGINE
// ==========================================

/**
 * Computes authoritative effective campaign status server-side using UTC timestamps.
 */
export function computeEffectiveCampaignStatus(
  campaign: Pick<MarketingCampaignRecord, "status" | "startsAt" | "endsAt">,
  now: Date = new Date()
): MarketingCampaignStatusValue {
  if (
    campaign.status === "DRAFT" ||
    campaign.status === "PAUSED" ||
    campaign.status === "ARCHIVED" ||
    campaign.status === "EXPIRED"
  ) {
    return campaign.status;
  }

  const nowMs = now.getTime();
  const startsAt = toDateOrNull(campaign.startsAt);
  const endsAt = toDateOrNull(campaign.endsAt);

  if (endsAt && nowMs >= endsAt.getTime()) {
    return "EXPIRED";
  }

  if (startsAt && nowMs < startsAt.getTime()) {
    return "SCHEDULED";
  }

  return "ACTIVE";
}

export function isCampaignEligibleForPlacement(
  campaign: MarketingCampaignRecord,
  placement: MarketingPlacementValue,
  now: Date = new Date()
): boolean {
  if (!Array.isArray(campaign.placements) || !campaign.placements.includes(placement)) {
    return false;
  }
  const effective = computeEffectiveCampaignStatus(campaign, now);
  if (effective !== "ACTIVE") return false;

  if (placement === "HOMEPAGE_BANNER") {
    return Boolean(campaign.headline && campaign.headline.trim().length > 0);
  }
  if (placement === "ANNOUNCEMENT_BAR") {
    return Boolean(campaign.announcementText && campaign.announcementText.trim().length > 0);
  }
  return false;
}

/**
 * Deterministic priority comparator:
 * 1. Explicit owner priority (higher integer wins)
 * 2. Latest publishedAt timestamp (falling back to updatedAt)
 * 3. Latest updatedAt timestamp
 * 4. Stable lexical ID tie-breaker
 */
export function compareCampaignPriority(
  a: MarketingCampaignRecord,
  b: MarketingCampaignRecord
): number {
  const prioDiff = Number(b.priority || 0) - Number(a.priority || 0);
  if (prioDiff !== 0) return prioDiff;

  const aPubMs = toDateOrNull(a.publishedAt)?.getTime() ?? toDateOrNull(a.updatedAt)?.getTime() ?? 0;
  const bPubMs = toDateOrNull(b.publishedAt)?.getTime() ?? toDateOrNull(b.updatedAt)?.getTime() ?? 0;
  if (bPubMs !== aPubMs) return bPubMs - aPubMs;

  const aUpdMs = toDateOrNull(a.updatedAt)?.getTime() ?? 0;
  const bUpdMs = toDateOrNull(b.updatedAt)?.getTime() ?? 0;
  if (bUpdMs !== aUpdMs) return bUpdMs - aUpdMs;

  return a.id.localeCompare(b.id);
}

export function selectWinningCampaignForPlacement<T extends MarketingCampaignRecord>(
  campaigns: T[],
  placement: MarketingPlacementValue,
  now: Date = new Date()
): {
  winner: T | null;
  fallbacks: T[];
  orderedEligible: T[];
} {
  const eligible = campaigns
    .filter((c) => isCampaignEligibleForPlacement(c, placement, now))
    .sort(compareCampaignPriority);

  return {
    winner: eligible[0] || null,
    fallbacks: eligible.slice(1),
    orderedEligible: eligible,
  };
}

/**
 * Strictly maps a winning announcement campaign to a whitelisted public DTO.
 * Never exposes internal campaign names, click counts, priority numbers, or user IDs.
 */
export function toPublicAnnouncementDto(
  campaign: MarketingCampaignRecord,
  resolvedHref: string | null
): PublicAnnouncementDto {
  const endsAt = toDateOrNull(campaign.endsAt);
  return {
    id: campaign.id,
    type: campaign.type,
    announcementText: campaign.announcementText || "",
    buttonText: resolvedHref ? campaign.buttonText || "View" : null,
    ctaHref: resolvedHref,
    endsAt: endsAt ? endsAt.toISOString() : null,
  };
}

/**
 * Strictly maps a winning homepage banner campaign to a whitelisted public DTO.
 * Never exposes internal campaign names, click counts, priority numbers, or user IDs.
 */
export function toPublicBannerDto(
  campaign: MarketingCampaignRecord,
  resolvedHref: string | null
): PublicBannerDto {
  const endsAt = toDateOrNull(campaign.endsAt);
  return {
    id: campaign.id,
    type: campaign.type,
    headline: campaign.headline || "",
    message: campaign.message || null,
    imageUrl: campaign.imageUrl || null,
    buttonText: resolvedHref ? campaign.buttonText || "Explore" : null,
    ctaHref: resolvedHref,
    endsAt: endsAt ? endsAt.toISOString() : null,
  };
}

/**
 * Computes the single winning Announcement Bar and single winning Homepage Banner
 * for public storefront presentation.
 */
export function selectPublicMarketingDisplay(
  campaigns: MarketingCampaignRecord[],
  now: Date = new Date(),
  destinationLookup?: MarketingDestinationLookup
): {
  announcement: PublicAnnouncementDto | null;
  homepageBanner: PublicBannerDto | null;
} {
  const announcementSel = selectWinningCampaignForPlacement(
    campaigns,
    "ANNOUNCEMENT_BAR",
    now
  );
  const bannerSel = selectWinningCampaignForPlacement(
    campaigns,
    "HOMEPAGE_BANNER",
    now
  );

  let announcement: PublicAnnouncementDto | null = null;
  if (announcementSel.winner) {
    const resolved = resolveMarketingDestinationHref(
      announcementSel.winner.destinationType,
      announcementSel.winner.destinationValue,
      destinationLookup
    );
    announcement = toPublicAnnouncementDto(announcementSel.winner, resolved.href);
  }

  let homepageBanner: PublicBannerDto | null = null;
  if (bannerSel.winner) {
    const resolved = resolveMarketingDestinationHref(
      bannerSel.winner.destinationType,
      bannerSel.winner.destinationValue,
      destinationLookup
    );
    homepageBanner = toPublicBannerDto(bannerSel.winner, resolved.href);
  }

  return { announcement, homepageBanner };
}

// ==========================================
// ANNOUNCEMENT DISMISSAL HELPERS
// ==========================================

export const ANNOUNCEMENT_DISMISS_STORAGE_KEY = "avencia_dismissed_announcements_v1";

export function parseDismissedAnnouncementIds(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((id): id is string => typeof id === "string" && id.trim().length > 0);
  } catch {
    return [];
  }
}

export function isAnnouncementDismissed(
  campaignId: string | null | undefined,
  dismissedIds: string[]
): boolean {
  if (!campaignId) return false;
  return dismissedIds.includes(campaignId);
}

export function addDismissedAnnouncementId(
  campaignId: string,
  dismissedIds: string[],
  maxEntries = 25
): string[] {
  const filtered = dismissedIds.filter((id) => id !== campaignId);
  return [campaignId, ...filtered].slice(0, maxEntries);
}
