import crypto from "crypto";

export const REVIEW_TOKEN_TTL_DAYS = 30;
export const MAX_REVIEW_COMMENT_LENGTH = 2000;

export type VerifiedReviewStatusType =
  | "NOT_REQUESTED"
  | "REQUESTED"
  | "SUBMITTED"
  | "APPROVED"
  | "REJECTED";

export type ReviewLongevityType =
  | "UNDER_4_HOURS"
  | "HOURS_4_TO_6"
  | "HOURS_6_TO_8"
  | "HOURS_8_TO_12"
  | "OVER_12_HOURS";

export type ReviewProjectionType = "SOFT" | "MODERATE" | "STRONG";

export const REVIEW_LONGEVITY_OPTIONS: ReadonlyArray<{
  value: ReviewLongevityType;
  label: string;
}> = [
  { value: "UNDER_4_HOURS", label: "Less than 4 hours" },
  { value: "HOURS_4_TO_6", label: "4–6 hours" },
  { value: "HOURS_6_TO_8", label: "6–8 hours" },
  { value: "HOURS_8_TO_12", label: "8–12 hours" },
  { value: "OVER_12_HOURS", label: "More than 12 hours" },
];

export const REVIEW_PROJECTION_OPTIONS: ReadonlyArray<{
  value: ReviewProjectionType;
  label: string;
}> = [
  { value: "SOFT", label: "Soft" },
  { value: "MODERATE", label: "Moderate" },
  { value: "STRONG", label: "Strong" },
];

export const VALID_LONGEVITY_SET = new Set<ReviewLongevityType>(
  REVIEW_LONGEVITY_OPTIONS.map((o) => o.value)
);

export const VALID_PROJECTION_SET = new Set<ReviewProjectionType>(
  REVIEW_PROJECTION_OPTIONS.map((o) => o.value)
);

export interface SaleItemEligibilityInput {
  saleStatus: string;
  paymentStatus: string;
  balanceDue: number;
  hasCustomer: boolean;
  quantity: number;
  refundedQuantity: number;
}

export function isSaleItemEligibleForVerifiedReview(
  input: SaleItemEligibilityInput
): { eligible: boolean; reason?: string; netQuantity: number } {
  const netQuantity = Math.max(0, Math.floor(input.quantity) - Math.floor(input.refundedQuantity || 0));

  if (!input.hasCustomer) {
    return { eligible: false, netQuantity, reason: "Purchase is not linked to a customer record." };
  }
  if (input.saleStatus === "VOIDED" || input.saleStatus === "REFUNDED") {
    return { eligible: false, netQuantity, reason: "Voided or fully refunded purchases are ineligible." };
  }
  if (input.saleStatus !== "COMPLETED" || input.paymentStatus !== "PAID" || Number(input.balanceDue) > 0) {
    return {
      eligible: false,
      netQuantity,
      reason: "Partial-payment or unsettled purchases are ineligible until fully paid.",
    };
  }
  if (netQuantity <= 0) {
    return { eligible: false, netQuantity: 0, reason: "Purchased item was fully refunded." };
  }

  return { eligible: true, netQuantity };
}

/**
 * Formats a privacy-safe public display name (e.g., "Ama Mensah" -> "Ama M.").
 * Never exposes full surnames, phone numbers, or emails.
 */
export function formatReviewerDisplayName(fullName?: string | null): string {
  const cleaned = (fullName || "").trim().replace(/\s+/g, " ");
  if (!cleaned) return "Avencia Client";
  const parts = cleaned.split(" ").filter(Boolean);
  if (parts.length === 1) {
    return parts[0].slice(0, 32);
  }
  const first = parts[0].slice(0, 24);
  const lastInitial = parts[parts.length - 1][0]?.toUpperCase();
  return lastInitial ? `${first} ${lastInitial}.` : first;
}

export function hashReviewToken(rawToken: string): string {
  return crypto.createHash("sha256").update(rawToken).digest("hex");
}

export function generateReviewToken(now: Date = new Date()): {
  rawToken: string;
  tokenHash: string;
  expiresAt: Date;
} {
  const rawToken = crypto.randomBytes(32).toString("base64url");
  const tokenHash = hashReviewToken(rawToken);
  const expiresAt = new Date(now.getTime() + REVIEW_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000);
  return { rawToken, tokenHash, expiresAt };
}

export type ReviewTokenEvaluationState =
  | "VALID"
  | "ALREADY_SUBMITTED"
  | "REVOKED"
  | "EXPIRED"
  | "INVALID";

export function evaluateReviewTokenState(params: {
  exists: boolean;
  isVerifiedPurchase?: boolean;
  reviewStatus?: string | null;
  reviewTokenExpiresAt?: Date | string | null;
  reviewTokenRevokedAt?: Date | string | null;
  now?: Date;
}): ReviewTokenEvaluationState {
  if (!params.exists || !params.isVerifiedPurchase) {
    return "INVALID";
  }

  if (
    params.reviewStatus === "SUBMITTED" ||
    params.reviewStatus === "APPROVED" ||
    params.reviewStatus === "REJECTED"
  ) {
    return "ALREADY_SUBMITTED";
  }

  if (params.reviewStatus !== "REQUESTED") {
    return "INVALID";
  }

  if (params.reviewTokenRevokedAt) {
    return "REVOKED";
  }

  const now = params.now || new Date();
  if (params.reviewTokenExpiresAt) {
    const exp =
      params.reviewTokenExpiresAt instanceof Date
        ? params.reviewTokenExpiresAt
        : new Date(params.reviewTokenExpiresAt);
    if (Number.isNaN(exp.getTime()) || exp.getTime() <= now.getTime()) {
      return "EXPIRED";
    }
  } else {
    return "INVALID";
  }

  return "VALID";
}

export function validateReviewSubmissionInput(input: {
  rating: unknown;
  longevity?: unknown;
  projection?: unknown;
  comments?: unknown;
}): {
  rating: number;
  longevity: ReviewLongevityType | null;
  projection: ReviewProjectionType | null;
  comments: string;
} {
  const ratingNum = Number(input.rating);
  if (!Number.isInteger(ratingNum) || ratingNum < 1 || ratingNum > 5) {
    throw new Error("Please select an overall rating between 1 and 5 stars.");
  }

  let longevity: ReviewLongevityType | null = null;
  if (input.longevity !== undefined && input.longevity !== null && String(input.longevity).trim() !== "") {
    const val = String(input.longevity).trim().toUpperCase() as ReviewLongevityType;
    if (!VALID_LONGEVITY_SET.has(val)) {
      throw new Error("Invalid fragrance longevity selection.");
    }
    longevity = val;
  }

  let projection: ReviewProjectionType | null = null;
  if (input.projection !== undefined && input.projection !== null && String(input.projection).trim() !== "") {
    const val = String(input.projection).trim().toUpperCase() as ReviewProjectionType;
    if (!VALID_PROJECTION_SET.has(val)) {
      throw new Error("Invalid fragrance projection selection.");
    }
    projection = val;
  }

  let comments = "";
  if (typeof input.comments === "string") {
    // Strip ASCII control characters except newlines/tabs, then normalize whitespace
    comments = input.comments
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
      .trim();
    if (comments.length > MAX_REVIEW_COMMENT_LENGTH) {
      throw new Error(`Written review cannot exceed ${MAX_REVIEW_COMMENT_LENGTH} characters.`);
    }
  }

  return {
    rating: ratingNum,
    longevity,
    projection,
    comments,
  };
}

export interface ApprovedPublicReviewDTO {
  id: string;
  reviewerDisplayName: string;
  rating: number;
  longevity: ReviewLongevityType | null;
  projection: ReviewProjectionType | null;
  comments: string;
  isVerifiedPurchase: boolean;
  submittedAt: string;
}

export interface ApprovedProductReviewSummary {
  totalCount: number;
  averageRating: number | null;
  longevityBreakdown: Array<{ value: ReviewLongevityType; label: string; count: number }>;
  projectionBreakdown: Array<{ value: ReviewProjectionType; label: string; count: number }>;
}

export function summarizeApprovedProductReviews(
  reviews: ApprovedPublicReviewDTO[]
): ApprovedProductReviewSummary {
  const totalCount = reviews.length;
  if (totalCount === 0) {
    return {
      totalCount: 0,
      averageRating: null,
      longevityBreakdown: REVIEW_LONGEVITY_OPTIONS.map((o) => ({ ...o, count: 0 })),
      projectionBreakdown: REVIEW_PROJECTION_OPTIONS.map((o) => ({ ...o, count: 0 })),
    };
  }

  const ratingSum = reviews.reduce((sum, r) => sum + r.rating, 0);
  const averageRating = Math.round((ratingSum / totalCount) * 10) / 10;

  const longevityCounts = new Map<ReviewLongevityType, number>();
  const projectionCounts = new Map<ReviewProjectionType, number>();

  for (const r of reviews) {
    if (r.longevity) {
      longevityCounts.set(r.longevity, (longevityCounts.get(r.longevity) || 0) + 1);
    }
    if (r.projection) {
      projectionCounts.set(r.projection, (projectionCounts.get(r.projection) || 0) + 1);
    }
  }

  return {
    totalCount,
    averageRating,
    longevityBreakdown: REVIEW_LONGEVITY_OPTIONS.map((o) => ({
      ...o,
      count: longevityCounts.get(o.value) || 0,
    })),
    projectionBreakdown: REVIEW_PROJECTION_OPTIONS.map((o) => ({
      ...o,
      count: projectionCounts.get(o.value) || 0,
    })),
  };
}

/**
 * Generates real-only schema.org AggregateRating & Review entries.
 * Returns null when there are zero approved reviews (never fabricates ratings).
 */
export function buildProductReviewJsonLd(
  reviews: ApprovedPublicReviewDTO[],
  summary: ApprovedProductReviewSummary
): {
  aggregateRating: Record<string, unknown>;
  review: Array<Record<string, unknown>>;
} | null {
  if (!summary || summary.totalCount <= 0 || summary.averageRating === null) {
    return null;
  }

  return {
    aggregateRating: {
      "@type": "AggregateRating",
      ratingValue: summary.averageRating.toFixed(1),
      reviewCount: summary.totalCount,
      bestRating: "5",
      worstRating: "1",
    },
    review: reviews.slice(0, 10).map((r) => ({
      "@type": "Review",
      author: {
        "@type": "Person",
        name: r.reviewerDisplayName,
      },
      datePublished: r.submittedAt.slice(0, 10),
      reviewRating: {
        "@type": "Rating",
        ratingValue: String(r.rating),
        bestRating: "5",
        worstRating: "1",
      },
      ...(r.comments ? { reviewBody: r.comments } : {}),
    })),
  };
}

export function buildReviewRequestWhatsAppUrl(params: {
  customerName: string;
  customerPhone?: string | null;
  productName: string;
  reviewUrl: string;
  cleanPhone?: (phone?: string | null) => string;
}): string {
  const rawDigits = (params.customerPhone || "").replace(/[^0-9]/g, "");
  const fallbackClean =
    rawDigits.startsWith("233")
      ? `233${rawDigits.slice(3).replace(/^0+/, "")}`
      : rawDigits.startsWith("0")
      ? `233${rawDigits.replace(/^0+/, "")}`
      : rawDigits.length === 9
      ? `233${rawDigits}`
      : rawDigits;
  const cleanPhone = params.cleanPhone ? params.cleanPhone(params.customerPhone) : fallbackClean;
  const firstName = (params.customerName || "").trim().split(/\s+/)[0] || "Valued Client";
  const text =
    `Hello ${firstName}! ✨\n\n` +
    `Thank you for choosing *Avencia Luxury*. We hope you are enjoying your *${params.productName.trim()}*.\n\n` +
    `We would truly value your honest 15-second review on longevity, scent strength, and overall impression:\n` +
    `${params.reviewUrl}\n\n` +
    `_Avencia Luxury — A Scent Worth Remembering._`;

  const encoded = encodeURIComponent(text);
  return cleanPhone ? `https://wa.me/${cleanPhone}?text=${encoded}` : `https://wa.me/?text=${encoded}`;
}
