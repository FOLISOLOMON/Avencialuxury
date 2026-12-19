import { prisma, ensureDefaultBusiness, DEFAULT_BUSINESS_ID } from "@/lib/db/prisma";
import { logAudit } from "./audit";
import { createNotification } from "./notifications";
import { getStorefrontBaseUrl } from "@/lib/storefront/urls";
import { cleanPhoneForWhatsApp } from "@/lib/mobile/whatsapp";
import {
  buildReviewRequestWhatsAppUrl,
  evaluateReviewTokenState,
  formatReviewerDisplayName,
  generateReviewToken,
  hashReviewToken,
  isSaleItemEligibleForVerifiedReview,
  summarizeApprovedProductReviews,
  validateReviewSubmissionInput,
  type ApprovedProductReviewSummary,
  type ApprovedPublicReviewDTO,
  type ReviewLongevityType,
  type ReviewProjectionType,
  type VerifiedReviewStatusType,
} from "./verified-reviews-core";

export * from "./verified-reviews-core";

function resolveReviewPublicUrl(rawToken: string, originUrl?: string | null): string {
  const base = originUrl?.trim() ? originUrl.trim().replace(/\/+$/, "") : getStorefrontBaseUrl();
  return `${base}/review/${rawToken}`;
}

export interface EligiblePurchaseItemDTO {
  saleId: string;
  saleDate: string;
  saleTotal: number;
  customerId: string;
  customerName: string;
  customerPhone: string | null;
  saleItemId: string;
  productId: string;
  productName: string;
  productBrand: string | null;
  productSize: string | null;
  productImageUrl: string | null;
  quantityPurchased: number;
  refundedQuantity: number;
  netQuantity: number;
  feedbackId: string | null;
  reviewStatus: VerifiedReviewStatusType;
  deliveryConfirmedAt: string | null;
  reviewRequestedAt: string | null;
  reviewTokenExpiresAt: string | null;
  reviewTokenRevokedAt: string | null;
  reviewSubmittedAt: string | null;
  reviewModeratedAt: string | null;
  rating: number | null;
  longevity: ReviewLongevityType | null;
  projection: ReviewProjectionType | null;
  comments: string;
  moderationReason: string | null;
}

/**
 * Lists completed, fully paid purchases and their eligible net-unrefunded sale items
 * for owner review-request & moderation workflows.
 */
export async function listEligiblePurchasesForReview(
  businessId: string,
  options?: {
    search?: string;
    reviewStatus?: VerifiedReviewStatusType | "ALL";
    limit?: number;
  }
): Promise<EligiblePurchaseItemDTO[]> {
  await ensureDefaultBusiness(businessId);
  const limit = Math.min(200, Math.max(1, options?.limit ?? 100));
  const search = options?.search?.trim() || "";

  const where: any = {
    businessId,
    status: "COMPLETED",
    paymentStatus: "PAID",
    balanceDue: { lte: 0 },
    customerId: { not: null },
  };

  if (search) {
    where.OR = [
      { customer: { name: { contains: search, mode: "insensitive" } } },
      { customer: { phone: { contains: search, mode: "insensitive" } } },
      { saleItems: { some: { product: { name: { contains: search, mode: "insensitive" } } } } },
    ];
  }

  const sales = await prisma.sale.findMany({
    where,
    orderBy: { saleDate: "desc" },
    take: limit,
    include: {
      customer: {
        select: { id: true, name: true, phone: true },
      },
      saleItems: {
        include: {
          product: {
            select: { id: true, name: true, brand: true, size: true, imageUrl: true },
          },
          refundItems: {
            select: { quantity: true },
          },
          feedbacks: {
            where: { businessId, isVerifiedPurchase: true },
            take: 1,
          },
        },
      },
    },
  });

  const rows: EligiblePurchaseItemDTO[] = [];

  for (const sale of sales) {
    if (!sale.customer) continue;
    for (const item of sale.saleItems) {
      const refundedQty = (item.refundItems || []).reduce((s, r) => s + Number(r.quantity || 0), 0);
      const eligibility = isSaleItemEligibleForVerifiedReview({
        saleStatus: sale.status,
        paymentStatus: sale.paymentStatus,
        balanceDue: Number(sale.balanceDue),
        hasCustomer: Boolean(sale.customerId),
        quantity: item.quantity,
        refundedQuantity: refundedQty,
      });

      if (!eligibility.eligible) continue;

      const fb = item.feedbacks?.[0] || null;
      const reviewStatus: VerifiedReviewStatusType =
        (fb?.reviewStatus as VerifiedReviewStatusType) || "NOT_REQUESTED";

      if (
        options?.reviewStatus &&
        options.reviewStatus !== "ALL" &&
        reviewStatus !== options.reviewStatus
      ) {
        continue;
      }

      rows.push({
        saleId: sale.id,
        saleDate: sale.saleDate.toISOString(),
        saleTotal: Number(sale.totalAmount),
        customerId: sale.customer.id,
        customerName: sale.customer.name,
        customerPhone: sale.customer.phone || null,
        saleItemId: item.id,
        productId: item.product.id,
        productName: item.product.name,
        productBrand: item.product.brand || null,
        productSize: item.product.size || null,
        productImageUrl: item.product.imageUrl || null,
        quantityPurchased: item.quantity,
        refundedQuantity: refundedQty,
        netQuantity: eligibility.netQuantity,
        feedbackId: fb?.id || null,
        reviewStatus,
        deliveryConfirmedAt: fb?.deliveryConfirmedAt ? fb.deliveryConfirmedAt.toISOString() : null,
        reviewRequestedAt: fb?.reviewRequestedAt ? fb.reviewRequestedAt.toISOString() : null,
        reviewTokenExpiresAt: fb?.reviewTokenExpiresAt ? fb.reviewTokenExpiresAt.toISOString() : null,
        reviewTokenRevokedAt: fb?.reviewTokenRevokedAt ? fb.reviewTokenRevokedAt.toISOString() : null,
        reviewSubmittedAt: fb?.reviewSubmittedAt ? fb.reviewSubmittedAt.toISOString() : null,
        reviewModeratedAt: fb?.reviewModeratedAt ? fb.reviewModeratedAt.toISOString() : null,
        rating: fb?.rating ?? null,
        longevity: (fb?.longevity as ReviewLongevityType) || null,
        projection: (fb?.projection as ReviewProjectionType) || null,
        comments: fb?.comments || "",
        moderationReason: fb?.moderationReason || null,
      });
    }
  }

  return rows;
}

/**
 * Generates or refreshes a secure 30-day verified review link for an eligible sale item.
 * Requires explicit admin confirmation that the customer received/collected the perfume.
 */
export async function requestVerifiedReview(params: {
  businessId: string;
  actorId: string;
  saleItemId: string;
  confirmDeliveryReceived: boolean;
  originUrl?: string | null;
}) {
  await ensureDefaultBusiness(params.businessId);

  if (params.confirmDeliveryReceived !== true) {
    throw new Error(
      "DELIVERY_CONFIRMATION_REQUIRED: You must confirm the customer has received or collected the perfume before requesting a review."
    );
  }

  const saleItem = await prisma.saleItem.findFirst({
    where: {
      id: params.saleItemId,
      sale: { businessId: params.businessId },
    },
    include: {
      product: { select: { id: true, name: true } },
      refundItems: { select: { quantity: true } },
      sale: {
        include: {
          customer: { select: { id: true, name: true, phone: true } },
        },
      },
      feedbacks: {
        where: { businessId: params.businessId },
        take: 1,
      },
    },
  });

  if (!saleItem || !saleItem.sale) {
    throw new Error("SALE_ITEM_NOT_FOUND: Purchased item not found.");
  }

  const refundedQty = saleItem.refundItems.reduce((s, r) => s + Number(r.quantity || 0), 0);
  const eligibility = isSaleItemEligibleForVerifiedReview({
    saleStatus: saleItem.sale.status,
    paymentStatus: saleItem.sale.paymentStatus,
    balanceDue: Number(saleItem.sale.balanceDue),
    hasCustomer: Boolean(saleItem.sale.customerId),
    quantity: saleItem.quantity,
    refundedQuantity: refundedQty,
  });

  if (!eligibility.eligible || !saleItem.sale.customer) {
    throw new Error(`INELIGIBLE_PURCHASE: ${eligibility.reason || "Purchase is not eligible for review."}`);
  }

  const existing = saleItem.feedbacks?.[0] || null;
  if (
    existing &&
    (existing.reviewStatus === "SUBMITTED" ||
      existing.reviewStatus === "APPROVED" ||
      existing.reviewStatus === "REJECTED")
  ) {
    throw new Error(
      "REVIEW_ALREADY_SUBMITTED: This purchased item already has a submitted verified review."
    );
  }

  const now = new Date();
  const { rawToken, tokenHash, expiresAt } = generateReviewToken(now);
  const displayName = formatReviewerDisplayName(saleItem.sale.customer.name);

  const feedback = existing
    ? await prisma.customerFeedback.update({
        where: { id: existing.id },
        data: {
          isVerifiedPurchase: true,
          reviewStatus: "REQUESTED",
          reviewerDisplayName: displayName,
          reviewTokenHash: tokenHash,
          reviewTokenExpiresAt: expiresAt,
          reviewTokenRevokedAt: null,
          deliveryConfirmedAt: existing.deliveryConfirmedAt || now,
          deliveryConfirmedById: existing.deliveryConfirmedById || params.actorId,
          reviewRequestedAt: now,
          reviewRequestedById: params.actorId,
        },
      })
    : await prisma.customerFeedback.create({
        data: {
          businessId: params.businessId,
          customerId: saleItem.sale.customer.id,
          productId: saleItem.productId,
          saleId: saleItem.saleId,
          saleItemId: saleItem.id,
          batchId: saleItem.batchId,
          createdById: params.actorId,
          source: "STOREFRONT_VERIFIED",
          category: "POSITIVE_GENERAL",
          comments: "",
          status: "NEW",
          isVerifiedPurchase: true,
          reviewStatus: "REQUESTED",
          reviewerDisplayName: displayName,
          reviewTokenHash: tokenHash,
          reviewTokenExpiresAt: expiresAt,
          reviewTokenRevokedAt: null,
          deliveryConfirmedAt: now,
          deliveryConfirmedById: params.actorId,
          reviewRequestedAt: now,
          reviewRequestedById: params.actorId,
        },
      });

  const reviewUrl = resolveReviewPublicUrl(rawToken, params.originUrl);
  const whatsappUrl = buildReviewRequestWhatsAppUrl({
    customerName: saleItem.sale.customer.name,
    customerPhone: saleItem.sale.customer.phone,
    productName: saleItem.product.name,
    reviewUrl,
    cleanPhone: cleanPhoneForWhatsApp,
  });

  await logAudit({
    businessId: params.businessId,
    userId: params.actorId,
    action: "VERIFIED_REVIEW_REQUESTED",
    entityType: "CUSTOMER_FEEDBACK",
    entityId: feedback.id,
    details: {
      saleId: saleItem.saleId,
      saleItemId: saleItem.id,
      productId: saleItem.productId,
      expiresAt: expiresAt.toISOString(),
    },
  });

  return {
    feedbackId: feedback.id,
    reviewUrl,
    whatsappUrl,
    expiresAt: expiresAt.toISOString(),
  };
}

export async function revokeVerifiedReviewToken(params: {
  businessId: string;
  actorId: string;
  feedbackId: string;
  reason?: string | null;
}) {
  await ensureDefaultBusiness(params.businessId);
  const existing = await prisma.customerFeedback.findFirst({
    where: { id: params.feedbackId, businessId: params.businessId, isVerifiedPurchase: true },
  });
  if (!existing) {
    throw new Error("REVIEW_RECORD_NOT_FOUND: Verified review record not found.");
  }
  if (existing.reviewStatus !== "REQUESTED") {
    throw new Error("CANNOT_REVOKE_SUBMITTED: Only unsubmitted review links can be revoked.");
  }

  const now = new Date();
  const updated = await prisma.customerFeedback.update({
    where: { id: existing.id },
    data: {
      reviewTokenRevokedAt: now,
      ...(params.reason?.trim() ? { moderationReason: params.reason.trim() } : {}),
    },
  });

  await logAudit({
    businessId: params.businessId,
    userId: params.actorId,
    action: "VERIFIED_REVIEW_TOKEN_REVOKED",
    entityType: "CUSTOMER_FEEDBACK",
    entityId: existing.id,
    details: { reason: params.reason?.trim() || null },
  });

  return updated;
}

export async function reissueVerifiedReviewToken(params: {
  businessId: string;
  actorId: string;
  feedbackId: string;
  originUrl?: string | null;
}) {
  await ensureDefaultBusiness(params.businessId);
  const existing = await prisma.customerFeedback.findFirst({
    where: { id: params.feedbackId, businessId: params.businessId, isVerifiedPurchase: true },
    include: {
      customer: { select: { name: true, phone: true } },
      product: { select: { name: true } },
    },
  });
  if (!existing) {
    throw new Error("REVIEW_RECORD_NOT_FOUND: Verified review record not found.");
  }
  if (existing.reviewStatus !== "REQUESTED") {
    throw new Error("CANNOT_REISSUE_SUBMITTED: This review has already been submitted.");
  }
  if (!existing.deliveryConfirmedAt) {
    throw new Error("DELIVERY_CONFIRMATION_REQUIRED: Delivery must be confirmed first.");
  }

  const now = new Date();
  const { rawToken, tokenHash, expiresAt } = generateReviewToken(now);

  await prisma.customerFeedback.update({
    where: { id: existing.id },
    data: {
      reviewTokenHash: tokenHash,
      reviewTokenExpiresAt: expiresAt,
      reviewTokenRevokedAt: null,
      reviewRequestedAt: now,
      reviewRequestedById: params.actorId,
    },
  });

  const reviewUrl = resolveReviewPublicUrl(rawToken, params.originUrl);
  const whatsappUrl = buildReviewRequestWhatsAppUrl({
    customerName: existing.customer?.name || "Valued Client",
    customerPhone: existing.customer?.phone,
    productName: existing.product?.name || "your Avencia fragrance",
    reviewUrl,
    cleanPhone: cleanPhoneForWhatsApp,
  });

  await logAudit({
    businessId: params.businessId,
    userId: params.actorId,
    action: "VERIFIED_REVIEW_TOKEN_REISSUED",
    entityType: "CUSTOMER_FEEDBACK",
    entityId: existing.id,
    details: { expiresAt: expiresAt.toISOString() },
  });

  return {
    feedbackId: existing.id,
    reviewUrl,
    whatsappUrl,
    expiresAt: expiresAt.toISOString(),
  };
}

export async function moderateVerifiedReview(params: {
  businessId: string;
  actorId: string;
  feedbackId: string;
  decision: "APPROVE" | "REJECT";
  reason?: string | null;
}) {
  await ensureDefaultBusiness(params.businessId);
  const existing = await prisma.customerFeedback.findFirst({
    where: { id: params.feedbackId, businessId: params.businessId, isVerifiedPurchase: true },
  });
  if (!existing) {
    throw new Error("REVIEW_RECORD_NOT_FOUND: Verified review record not found.");
  }
  if (!["SUBMITTED", "APPROVED", "REJECTED"].includes(existing.reviewStatus)) {
    throw new Error("REVIEW_NOT_SUBMITTED: Only submitted reviews can be moderated.");
  }

  const nextStatus = params.decision === "APPROVE" ? "APPROVED" : "REJECTED";
  const now = new Date();

  const updated = await prisma.customerFeedback.update({
    where: { id: existing.id },
    data: {
      reviewStatus: nextStatus,
      reviewModeratedAt: now,
      reviewModeratedById: params.actorId,
      moderationReason: params.reason?.trim() || null,
      status: nextStatus === "APPROVED" ? "RESOLVED" : "REVIEWING",
    },
  });

  await logAudit({
    businessId: params.businessId,
    userId: params.actorId,
    action: nextStatus === "APPROVED" ? "VERIFIED_REVIEW_APPROVED" : "VERIFIED_REVIEW_REJECTED",
    entityType: "CUSTOMER_FEEDBACK",
    entityId: existing.id,
    details: {
      previousStatus: existing.reviewStatus,
      nextStatus,
      reason: params.reason?.trim() || null,
    },
  });

  return updated;
}

export async function getVerifiedReviewMetrics(businessId: string) {
  await ensureDefaultBusiness(businessId);
  const records = await prisma.customerFeedback.findMany({
    where: { businessId, isVerifiedPurchase: true },
    select: {
      reviewStatus: true,
      rating: true,
    },
  });

  let requestsSent = 0;
  let submitted = 0;
  let awaitingApproval = 0;
  let approved = 0;
  let rejected = 0;
  let approvedRatingSum = 0;
  let approvedRatedCount = 0;

  for (const r of records) {
    if (r.reviewStatus !== "NOT_REQUESTED") requestsSent++;
    if (["SUBMITTED", "APPROVED", "REJECTED"].includes(r.reviewStatus)) submitted++;
    if (r.reviewStatus === "SUBMITTED") awaitingApproval++;
    if (r.reviewStatus === "APPROVED") {
      approved++;
      if (typeof r.rating === "number") {
        approvedRatingSum += r.rating;
        approvedRatedCount++;
      }
    }
    if (r.reviewStatus === "REJECTED") rejected++;
  }

  return {
    requestsSent,
    submitted,
    awaitingApproval,
    approved,
    rejected,
    averageApprovedRating:
      approvedRatedCount > 0
        ? Math.round((approvedRatingSum / approvedRatedCount) * 10) / 10
        : null,
  };
}

export async function listSubmittedReviewsForModeration(
  businessId: string,
  options?: { status?: "ALL" | "SUBMITTED" | "APPROVED" | "REJECTED" | "REQUESTED"; limit?: number }
) {
  await ensureDefaultBusiness(businessId);
  const limit = Math.min(200, Math.max(1, options?.limit ?? 100));

  const statusFilter =
    options?.status && options.status !== "ALL"
      ? options.status
      : { in: ["SUBMITTED", "APPROVED", "REJECTED"] as any[] };

  const rows = await prisma.customerFeedback.findMany({
    where: {
      businessId,
      isVerifiedPurchase: true,
      reviewStatus: statusFilter,
    },
    orderBy: [{ reviewSubmittedAt: "desc" }, { reviewRequestedAt: "desc" }],
    take: limit,
    include: {
      customer: { select: { id: true, name: true, phone: true } },
      product: { select: { id: true, name: true, brand: true, size: true, imageUrl: true } },
      sale: { select: { id: true, saleDate: true } },
    },
  });

  return rows.map((r) => ({
    id: r.id,
    saleId: r.saleId,
    saleItemId: r.saleItemId,
    saleDate: r.sale?.saleDate ? r.sale.saleDate.toISOString() : null,
    customerId: r.customerId,
    customerName: r.customer?.name || r.reviewerDisplayName || "Client",
    customerPhone: r.customer?.phone || null,
    reviewerDisplayName: r.reviewerDisplayName || "Avencia Client",
    productId: r.productId,
    productName: r.product?.name || "Fragrance",
    productBrand: r.product?.brand || null,
    productSize: r.product?.size || null,
    productImageUrl: r.product?.imageUrl || null,
    reviewStatus: r.reviewStatus as VerifiedReviewStatusType,
    rating: r.rating,
    longevity: (r.longevity as ReviewLongevityType) || null,
    projection: (r.projection as ReviewProjectionType) || null,
    comments: r.comments,
    deliveryConfirmedAt: r.deliveryConfirmedAt ? r.deliveryConfirmedAt.toISOString() : null,
    reviewRequestedAt: r.reviewRequestedAt ? r.reviewRequestedAt.toISOString() : null,
    reviewTokenExpiresAt: r.reviewTokenExpiresAt ? r.reviewTokenExpiresAt.toISOString() : null,
    reviewTokenRevokedAt: r.reviewTokenRevokedAt ? r.reviewTokenRevokedAt.toISOString() : null,
    reviewSubmittedAt: r.reviewSubmittedAt ? r.reviewSubmittedAt.toISOString() : null,
    reviewModeratedAt: r.reviewModeratedAt ? r.reviewModeratedAt.toISOString() : null,
    moderationReason: r.moderationReason || null,
  }));
}

/**
 * Public unauthenticated token lookup — never exposes PII, phone numbers, emails, or order totals.
 */
export async function getPublicReviewContextByToken(rawToken: string) {
  const cleaned = (rawToken || "").trim();
  if (!cleaned || cleaned.length < 20 || cleaned.length > 200) {
    return { state: "INVALID" as const, context: null };
  }

  const tokenHash = hashReviewToken(cleaned);
  const record = await prisma.customerFeedback.findUnique({
    where: { reviewTokenHash: tokenHash },
    select: {
      id: true,
      isVerifiedPurchase: true,
      reviewStatus: true,
      reviewTokenExpiresAt: true,
      reviewTokenRevokedAt: true,
      reviewerDisplayName: true,
      product: {
        select: {
          id: true,
          name: true,
          brand: true,
          size: true,
          concentration: true,
          imageUrl: true,
        },
      },
    },
  });

  const state = evaluateReviewTokenState({
    exists: Boolean(record),
    isVerifiedPurchase: record?.isVerifiedPurchase,
    reviewStatus: record?.reviewStatus,
    reviewTokenExpiresAt: record?.reviewTokenExpiresAt,
    reviewTokenRevokedAt: record?.reviewTokenRevokedAt,
  });

  if (state !== "VALID" || !record || !record.product) {
    return { state, context: null };
  }

  return {
    state: "VALID" as const,
    context: {
      reviewerDisplayName: record.reviewerDisplayName || "Valued Client",
      product: record.product,
      expiresAt: record.reviewTokenExpiresAt?.toISOString() || null,
    },
  };
}

export async function submitPublicVerifiedReview(
  rawToken: string,
  input: {
    rating: unknown;
    longevity?: unknown;
    projection?: unknown;
    comments?: unknown;
  }
) {
  const cleanedToken = (rawToken || "").trim();
  if (!cleanedToken || cleanedToken.length < 20 || cleanedToken.length > 200) {
    throw new Error("INVALID_REVIEW_LINK: This review link is invalid.");
  }

  const validated = validateReviewSubmissionInput(input);
  const tokenHash = hashReviewToken(cleanedToken);
  const now = new Date();

  const updated = await prisma.$transaction(async (tx) => {
    const record = await tx.customerFeedback.findUnique({
      where: { reviewTokenHash: tokenHash },
      include: {
        product: { select: { id: true, name: true } },
      },
    });

    const state = evaluateReviewTokenState({
      exists: Boolean(record),
      isVerifiedPurchase: record?.isVerifiedPurchase,
      reviewStatus: record?.reviewStatus,
      reviewTokenExpiresAt: record?.reviewTokenExpiresAt,
      reviewTokenRevokedAt: record?.reviewTokenRevokedAt,
      now,
    });

    if (state === "ALREADY_SUBMITTED") {
      throw new Error("REVIEW_ALREADY_SUBMITTED: Your review for this purchase has already been submitted.");
    }
    if (state === "REVOKED") {
      throw new Error("REVIEW_LINK_REVOKED: This review link has been revoked by Avencia.");
    }
    if (state === "EXPIRED") {
      throw new Error("REVIEW_LINK_EXPIRED: This review link has expired.");
    }
    if (state !== "VALID" || !record) {
      throw new Error("INVALID_REVIEW_LINK: This review link is invalid.");
    }

    // Atomic conditional update guarantees single-use even under concurrent POSTs
    const countRes = await tx.customerFeedback.updateMany({
      where: {
        id: record.id,
        reviewStatus: "REQUESTED",
        reviewTokenRevokedAt: null,
      },
      data: {
        rating: validated.rating,
        longevity: validated.longevity,
        projection: validated.projection,
        comments: validated.comments,
        category:
          validated.longevity && !validated.comments
            ? "LONGEVITY"
            : validated.projection && !validated.comments
            ? "PROJECTION"
            : "POSITIVE_GENERAL",
        reviewStatus: "SUBMITTED",
        reviewSubmittedAt: now,
        feedbackDate: now,
        status: "NEW",
      },
    });

    if (countRes.count !== 1) {
      throw new Error("REVIEW_ALREADY_SUBMITTED: Your review for this purchase has already been submitted.");
    }

    return record;
  });

  await createNotification({
    businessId: updated.businessId,
    type: "FEEDBACK_REVIEW_SUBMITTED",
    category: "CUSTOMERS",
    severity: "INFO",
    title: "New Verified Review Awaiting Approval",
    message: `${updated.reviewerDisplayName || "A verified buyer"} submitted a ${validated.rating}-star review for ${updated.product?.name || "a fragrance"}.`,
    entityType: "CUSTOMER_FEEDBACK",
    entityId: updated.id,
    actionUrl: "/feedback",
    actionLabel: "Review & Moderate",
    dedupeKey: `VERIFIED_REVIEW_SUBMITTED:${updated.id}`,
    metadata: {
      productId: updated.productId,
      rating: validated.rating,
    },
  }).catch(() => {});

  await logAudit({
    businessId: updated.businessId,
    action: "VERIFIED_REVIEW_SUBMITTED",
    entityType: "CUSTOMER_FEEDBACK",
    entityId: updated.id,
    details: {
      productId: updated.productId,
      rating: validated.rating,
      longevity: validated.longevity,
      projection: validated.projection,
    },
  }).catch(() => {});

  return {
    submitted: true,
    productName: updated.product?.name || "your fragrance",
  };
}

/**
 * Fetches approved, verified buyer reviews for a storefront product page.
 * Strips all private customer information and never fabricates ratings.
 */
export async function getApprovedProductReviews(
  productId: string,
  businessId = DEFAULT_BUSINESS_ID
): Promise<{
  reviews: ApprovedPublicReviewDTO[];
  summary: ApprovedProductReviewSummary;
}> {
  try {
    const rows = await prisma.customerFeedback.findMany({
      where: {
        businessId,
        productId,
        isVerifiedPurchase: true,
        reviewStatus: "APPROVED",
        rating: { gte: 1, lte: 5 },
      },
      orderBy: [{ reviewSubmittedAt: "desc" }, { createdAt: "desc" }],
      take: 50,
      select: {
        id: true,
        reviewerDisplayName: true,
        rating: true,
        longevity: true,
        projection: true,
        comments: true,
        isVerifiedPurchase: true,
        reviewSubmittedAt: true,
        createdAt: true,
      },
    });

    const reviews: ApprovedPublicReviewDTO[] = rows.map((r) => ({
      id: r.id,
      reviewerDisplayName: r.reviewerDisplayName || "Avencia Client",
      rating: Number(r.rating),
      longevity: (r.longevity as ReviewLongevityType) || null,
      projection: (r.projection as ReviewProjectionType) || null,
      comments: r.comments || "",
      isVerifiedPurchase: Boolean(r.isVerifiedPurchase),
      submittedAt: (r.reviewSubmittedAt || r.createdAt).toISOString(),
    }));

    return {
      reviews,
      summary: summarizeApprovedProductReviews(reviews),
    };
  } catch (err: any) {
    // Graceful fallback if DB migration has not been applied yet
    if (err?.code === "P2021" || err?.code === "P2022") {
      return {
        reviews: [],
        summary: summarizeApprovedProductReviews([]),
      };
    }
    throw err;
  }
}
