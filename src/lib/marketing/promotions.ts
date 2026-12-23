import { Prisma } from "@prisma/client";
import { prisma, ensureDefaultBusiness } from "@/lib/db/prisma";
import { logAudit } from "@/lib/services/audit";
import { normalizeGhanaPhone } from "@/lib/connect/contact";
import { getStorefrontProductsByIds } from "@/lib/storefront/catalog";
import { validateAndPriceCart } from "@/lib/storefront/order-core";
import type { CartClientItemInput } from "@/lib/storefront/types";
import {
  computeInfluencerAttributionMetrics,
  evaluatePromoCodeEligibility,
  evaluateReferralEligibility,
  normalizePromoOrReferralCode,
  roundCurrency,
  validatePromoCodeInput,
  type PromoCodeInput,
  type PromoCodeSourceTypeValue,
  type PromoDiscountTypeValue,
  type PromoRedemptionStatusValue,
} from "./promotions-core";
import { getReferralProgramSettings } from "./referrals";

export async function listPromosWithAttribution(businessId: string) {
  await ensureDefaultBusiness(businessId);

  const promos = await prisma.promoCode.findMany({
    where: { businessId },
    include: {
      redemptions: {
        include: {
          sale: {
            select: {
              id: true,
              status: true,
              paymentStatus: true,
              totalAmount: true,
              totalCost: true,
              saleItems: {
                select: {
                  cost: true,
                  revenue: true,
                  isZeroCostConfirmed: true,
                },
              },
              refunds: {
                select: {
                  refundAmount: true,
                  returnedCogs: true,
                },
              },
            },
          },
        },
      },
    },
    orderBy: [{ createdAt: "desc" }],
  });

  const rows = promos.map((p) => {
    const metrics = computeInfluencerAttributionMetrics({
      applicationCount: p.applicationCount,
      redemptions: p.redemptions.map((r) => ({
        status: r.status as PromoRedemptionStatusValue,
        discountAmount: Number(r.discountAmount),
        sale: r.sale
          ? {
              status: r.sale.status,
              paymentStatus: r.sale.paymentStatus,
              totalAmount: Number(r.sale.totalAmount),
              totalCost: Number(r.sale.totalCost),
              saleItems: r.sale.saleItems.map((si) => ({
                cost: Number(si.cost),
                revenue: Number(si.revenue),
                isZeroCostConfirmed: si.isZeroCostConfirmed,
              })),
              refunds: r.sale.refunds.map((rf) => ({
                refundAmount: Number(rf.refundAmount),
                returnedCogs: Number(rf.returnedCogs),
              })),
            }
          : null,
      })),
    });

    return {
      id: p.id,
      name: p.name,
      code: p.code,
      description: p.description,
      sourceType: p.sourceType as PromoCodeSourceTypeValue,
      influencerName: p.influencerName,
      influencerHandle: p.influencerHandle,
      discountType: p.discountType as PromoDiscountTypeValue,
      discountValue: Number(p.discountValue),
      minOrderAmount: p.minOrderAmount !== null ? Number(p.minOrderAmount) : null,
      maxDiscountAmount: p.maxDiscountAmount !== null ? Number(p.maxDiscountAmount) : null,
      startsAt: p.startsAt ? p.startsAt.toISOString() : null,
      expiresAt: p.expiresAt ? p.expiresAt.toISOString() : null,
      isUnlimitedUses: p.isUnlimitedUses,
      maxUses: p.maxUses,
      perCustomerLimit: p.perCustomerLimit,
      isActive: p.isActive,
      applicableProductIds: p.applicableProductIds,
      applicableCategories: p.applicableCategories,
      currentReservations: p.currentReservations,
      createdAt: p.createdAt.toISOString(),
      updatedAt: p.updatedAt.toISOString(),
      metrics,
    };
  });

  const influencerSummary = rows
    .filter((r) => r.sourceType === "INFLUENCER")
    .reduce(
      (acc, r) => ({
        totalInfluencerCodes: acc.totalInfluencerCodes + 1,
        codeApplications: acc.codeApplications + r.metrics.codeApplications,
        submittedOrders: acc.submittedOrders + r.metrics.submittedOrders,
        completedQualifyingOrders: acc.completedQualifyingOrders + r.metrics.completedQualifyingOrders,
        totalSalesRevenue: roundCurrency(acc.totalSalesRevenue + r.metrics.totalSalesRevenue),
        discountsGranted: roundCurrency(acc.discountsGranted + r.metrics.discountsGranted),
        refundsTotal: roundCurrency(acc.refundsTotal + r.metrics.refundsTotal),
        netAttributableRevenue: roundCurrency(acc.netAttributableRevenue + r.metrics.netAttributableRevenue),
      }),
      {
        totalInfluencerCodes: 0,
        codeApplications: 0,
        submittedOrders: 0,
        completedQualifyingOrders: 0,
        totalSalesRevenue: 0,
        discountsGranted: 0,
        refundsTotal: 0,
        netAttributableRevenue: 0,
      }
    );

  const [products, categoriesRaw] = await Promise.all([
    prisma.product.findMany({
      where: { businessId, isActive: true },
      select: { id: true, name: true, category: true },
      orderBy: { name: "asc" },
    }),
    prisma.product.findMany({
      where: { businessId, isActive: true, category: { not: null } },
      select: { category: true },
      distinct: ["category"],
    }),
  ]);

  return {
    promos: rows,
    influencerSummary,
    scopeOptions: {
      products,
      categories: categoriesRaw.map((c) => c.category!).filter(Boolean),
    },
  };
}

export async function createPromoCode(businessId: string, actorId: string, input: PromoCodeInput) {
  await ensureDefaultBusiness(businessId);
  const check = validatePromoCodeInput(input);
  if (!check.ok || !check.normalizedCode) {
    throw new Error(check.error || "Invalid promotional code input.");
  }

  // Also ensure code does not collide with an existing customer referral code
  const referralConflict = await prisma.referralCode.findFirst({
    where: { businessId, code: check.normalizedCode },
    select: { id: true },
  });
  if (referralConflict) {
    throw new Error(`Code ${check.normalizedCode} is already used as a customer referral code.`);
  }

  try {
    const created = await prisma.promoCode.create({
      data: {
        businessId,
        name: input.name.trim(),
        code: check.normalizedCode,
        description: input.description?.trim() || null,
        sourceType: input.sourceType,
        influencerName: input.sourceType === "INFLUENCER" ? input.influencerName?.trim() || null : null,
        influencerHandle: input.sourceType === "INFLUENCER" ? input.influencerHandle?.trim() || null : null,
        discountType: input.discountType,
        discountValue: new Prisma.Decimal(input.discountValue),
        minOrderAmount:
          input.minOrderAmount !== null && input.minOrderAmount !== undefined
            ? new Prisma.Decimal(input.minOrderAmount)
            : null,
        maxDiscountAmount:
          input.maxDiscountAmount !== null && input.maxDiscountAmount !== undefined
            ? new Prisma.Decimal(input.maxDiscountAmount)
            : null,
        startsAt: input.startsAt ? new Date(input.startsAt) : null,
        expiresAt: input.expiresAt ? new Date(input.expiresAt) : null,
        isUnlimitedUses: Boolean(input.isUnlimitedUses),
        maxUses: input.isUnlimitedUses ? null : Number(input.maxUses),
        perCustomerLimit:
          input.perCustomerLimit !== null && input.perCustomerLimit !== undefined
            ? Number(input.perCustomerLimit)
            : null,
        isActive: input.isActive !== undefined ? Boolean(input.isActive) : true,
        applicableProductIds: Array.isArray(input.applicableProductIds) ? input.applicableProductIds : [],
        applicableCategories: Array.isArray(input.applicableCategories) ? input.applicableCategories : [],
        createdById: actorId,
      },
    });

    await logAudit({
      businessId,
      userId: actorId,
      action: "PROMO_CODE_CREATED",
      entityType: "PROMO_CODE",
      entityId: created.id,
      details: {
        code: created.code,
        sourceType: created.sourceType,
        influencerName: created.influencerName,
        isUnlimitedUses: created.isUnlimitedUses,
        maxUses: created.maxUses,
      },
    });

    return created;
  } catch (err: any) {
    if (err?.code === "P2002") {
      throw new Error(`Promotional code ${check.normalizedCode} already exists.`);
    }
    throw err;
  }
}

export async function updatePromoCode(
  businessId: string,
  promoId: string,
  actorId: string,
  patch: Partial<PromoCodeInput>
) {
  const existing = await prisma.promoCode.findFirst({
    where: { id: promoId, businessId },
  });
  if (!existing) {
    throw new Error("Promotional code not found.");
  }

  const merged: PromoCodeInput = {
    name: patch.name !== undefined ? patch.name : existing.name,
    code: patch.code !== undefined ? patch.code : existing.code,
    description: patch.description !== undefined ? patch.description : existing.description,
    sourceType: (patch.sourceType || existing.sourceType) as PromoCodeSourceTypeValue,
    influencerName: patch.influencerName !== undefined ? patch.influencerName : existing.influencerName,
    influencerHandle: patch.influencerHandle !== undefined ? patch.influencerHandle : existing.influencerHandle,
    discountType: (patch.discountType || existing.discountType) as PromoDiscountTypeValue,
    discountValue:
      patch.discountValue !== undefined ? Number(patch.discountValue) : Number(existing.discountValue),
    minOrderAmount:
      patch.minOrderAmount !== undefined
        ? patch.minOrderAmount
        : existing.minOrderAmount !== null
        ? Number(existing.minOrderAmount)
        : null,
    maxDiscountAmount:
      patch.maxDiscountAmount !== undefined
        ? patch.maxDiscountAmount
        : existing.maxDiscountAmount !== null
        ? Number(existing.maxDiscountAmount)
        : null,
    startsAt: patch.startsAt !== undefined ? patch.startsAt : existing.startsAt,
    expiresAt: patch.expiresAt !== undefined ? patch.expiresAt : existing.expiresAt,
    isUnlimitedUses:
      patch.isUnlimitedUses !== undefined ? patch.isUnlimitedUses : existing.isUnlimitedUses,
    maxUses: patch.maxUses !== undefined ? patch.maxUses : existing.maxUses,
    perCustomerLimit:
      patch.perCustomerLimit !== undefined ? patch.perCustomerLimit : existing.perCustomerLimit,
    isActive: patch.isActive !== undefined ? patch.isActive : existing.isActive,
    applicableProductIds:
      patch.applicableProductIds !== undefined ? patch.applicableProductIds : existing.applicableProductIds,
    applicableCategories:
      patch.applicableCategories !== undefined ? patch.applicableCategories : existing.applicableCategories,
  };

  const check = validatePromoCodeInput(merged);
  if (!check.ok || !check.normalizedCode) {
    throw new Error(check.error || "Invalid promotional code update.");
  }

  const updated = await prisma.promoCode.update({
    where: { id: existing.id },
    data: {
      name: merged.name.trim(),
      code: check.normalizedCode,
      description: merged.description?.trim() || null,
      sourceType: merged.sourceType,
      influencerName: merged.sourceType === "INFLUENCER" ? merged.influencerName?.trim() || null : null,
      influencerHandle: merged.sourceType === "INFLUENCER" ? merged.influencerHandle?.trim() || null : null,
      discountType: merged.discountType,
      discountValue: new Prisma.Decimal(merged.discountValue),
      minOrderAmount:
        merged.minOrderAmount !== null && merged.minOrderAmount !== undefined
          ? new Prisma.Decimal(merged.minOrderAmount)
          : null,
      maxDiscountAmount:
        merged.maxDiscountAmount !== null && merged.maxDiscountAmount !== undefined
          ? new Prisma.Decimal(merged.maxDiscountAmount)
          : null,
      startsAt: merged.startsAt ? new Date(merged.startsAt) : null,
      expiresAt: merged.expiresAt ? new Date(merged.expiresAt) : null,
      isUnlimitedUses: Boolean(merged.isUnlimitedUses),
      maxUses: merged.isUnlimitedUses ? null : Number(merged.maxUses),
      perCustomerLimit:
        merged.perCustomerLimit !== null && merged.perCustomerLimit !== undefined
          ? Number(merged.perCustomerLimit)
          : null,
      isActive: Boolean(merged.isActive),
      applicableProductIds: merged.applicableProductIds || [],
      applicableCategories: merged.applicableCategories || [],
    },
  });

  await logAudit({
    businessId,
    userId: actorId,
    action: "PROMO_CODE_UPDATED",
    entityType: "PROMO_CODE",
    entityId: updated.id,
    details: { code: updated.code, isActive: updated.isActive },
  });

  return updated;
}

/**
 * Authoritative checkout validation for either a PromoCode (General/Influencer)
 * or a Customer ReferralCode (Avencia Scent Circle).
 */
export async function validateStorefrontCode(params: {
  businessId: string;
  code: string;
  items: CartClientItemInput[];
  customerPhone?: string | null;
  accountId?: string | null;
  customerId?: string | null;
  currency?: string;
}) {
  const codeNorm = normalizePromoOrReferralCode(params.code);
  if (!codeNorm) {
    return { valid: false, reason: "Please enter a promotional or referral code." };
  }

  const productIds = Array.from(new Set(params.items.map((i) => i.productId)));
  const [liveProducts, productCats] = await Promise.all([
    getStorefrontProductsByIds(productIds, params.businessId),
    prisma.product.findMany({
      where: { id: { in: productIds }, businessId: params.businessId },
      select: { id: true, category: true },
    }),
  ]);
  const catMap = new Map(productCats.map((p) => [p.id, p.category]));
  const cartCheck = validateAndPriceCart(params.items, liveProducts);
  if (cartCheck.hasIssues || cartCheck.items.length === 0) {
    return {
      valid: false,
      reason: cartCheck.issues[0] || "Your bag contains unavailable items.",
    };
  }

  let buyerNormalizedPhone = "";
  if (params.customerPhone?.trim()) {
    try {
      buyerNormalizedPhone = normalizeGhanaPhone(params.customerPhone.trim()).waDigits;
    } catch {
      buyerNormalizedPhone = "";
    }
  }

  // 1. Check PromoCode
  const promo = await prisma.promoCode.findUnique({
    where: { businessId_code: { businessId: params.businessId, code: codeNorm } },
  });
  if (promo) {
    await prisma.promoCode.update({
      where: { id: promo.id },
      data: { applicationCount: { increment: 1 } },
    });

    const customerRedemptionCount =
      promo.perCustomerLimit !== null && (buyerNormalizedPhone || params.customerId || params.accountId)
        ? await prisma.promoRedemption.count({
            where: {
              businessId: params.businessId,
              promoCodeId: promo.id,
              status: { in: ["RESERVED", "COMPLETED"] },
              OR: [
                ...(buyerNormalizedPhone ? [{ normalizedPhone: buyerNormalizedPhone }] : []),
                ...(params.customerId ? [{ customerId: params.customerId }] : []),
                ...(params.accountId ? [{ accountId: params.accountId }] : []),
              ],
            },
          })
        : 0;

    const evalRes = evaluatePromoCodeEligibility({
      promo: {
        id: promo.id,
        code: promo.code,
        name: promo.name,
        sourceType: promo.sourceType as PromoCodeSourceTypeValue,
        discountType: promo.discountType as PromoDiscountTypeValue,
        discountValue: Number(promo.discountValue),
        minOrderAmount: promo.minOrderAmount !== null ? Number(promo.minOrderAmount) : null,
        maxDiscountAmount: promo.maxDiscountAmount !== null ? Number(promo.maxDiscountAmount) : null,
        startsAt: promo.startsAt,
        expiresAt: promo.expiresAt,
        isUnlimitedUses: promo.isUnlimitedUses,
        maxUses: promo.maxUses,
        perCustomerLimit: promo.perCustomerLimit,
        isActive: promo.isActive,
        applicableProductIds: promo.applicableProductIds,
        applicableCategories: promo.applicableCategories,
        currentReservations: promo.currentReservations,
      },
      lines: cartCheck.items.map((pi) => ({
        productId: pi.productId,
        category: catMap.get(pi.productId) || null,
        lineTotal: pi.lineTotal,
      })),
      merchandiseSubtotal: cartCheck.subtotal,
      customerRedemptionCount,
      currency: params.currency,
    });

    if (!evalRes.valid) {
      return { valid: false, reason: evalRes.reason || "Code cannot be applied to this order." };
    }

    return {
      valid: true,
      kind: "PROMO" as const,
      code: promo.code,
      label: promo.name,
      promoCodeId: promo.id,
      discountAmount: evalRes.discountAmount,
      merchandiseSubtotal: cartCheck.subtotal,
      postDiscountSubtotal: Math.max(0, roundCurrency(cartCheck.subtotal - evalRes.discountAmount)),
    };
  }

  // 2. Check Customer ReferralCode
  const referral = await prisma.referralCode.findUnique({
    where: { businessId_code: { businessId: params.businessId, code: codeNorm } },
    include: {
      account: { select: { id: true, customerId: true, normalizedPhone: true } },
      customer: { select: { id: true, phone: true } },
    },
  });
  if (referral) {
    const program = await getReferralProgramSettings(params.businessId);
    let referrerPhone: string | null = referral.account?.normalizedPhone || null;
    if (!referrerPhone && referral.customer?.phone) {
      try {
        referrerPhone = normalizeGhanaPhone(referral.customer.phone).waDigits;
      } catch {
        referrerPhone = null;
      }
    }

    const activeUsesCount = await prisma.referralAttribution.count({
      where: {
        businessId: params.businessId,
        referralCodeId: referral.id,
        status: { in: ["PENDING", "REWARDED"] },
      },
    });

    const buyerConditions: Prisma.OnlineOrderWhereInput[] = [
      ...(buyerNormalizedPhone ? [{ normalizedPhone: buyerNormalizedPhone }] : []),
      ...(params.customerId ? [{ customerId: params.customerId }] : []),
      ...(params.accountId ? [{ accountId: params.accountId }] : []),
    ];

    const [priorOnlinePaidCount, priorPosPaidCount, priorReferralsCount, buyerOwnReferral] =
      await Promise.all([
        buyerConditions.length > 0
          ? prisma.onlineOrder.count({
              where: {
                businessId: params.businessId,
                status: { in: ["PAID", "COMPLETED"] },
                OR: buyerConditions,
              },
            })
          : Promise.resolve(0),
        params.customerId || buyerNormalizedPhone
          ? prisma.sale.count({
              where: {
                businessId: params.businessId,
                status: "COMPLETED",
                paymentStatus: "PAID",
                OR: [
                  ...(params.customerId ? [{ customerId: params.customerId }] : []),
                  ...(buyerNormalizedPhone
                    ? [{ customer: { phone: { contains: buyerNormalizedPhone.slice(-9) } } }]
                    : []),
                ],
              },
            })
          : Promise.resolve(0),
        buyerConditions.length > 0
          ? prisma.referralAttribution.count({
              where: {
                businessId: params.businessId,
                status: { in: ["PENDING", "REWARDED"] },
                OR: [
                  ...(buyerNormalizedPhone ? [{ referredNormalizedPhone: buyerNormalizedPhone }] : []),
                  ...(params.customerId ? [{ referredCustomerId: params.customerId }] : []),
                  ...(params.accountId ? [{ referredAccountId: params.accountId }] : []),
                ],
              },
            })
          : Promise.resolve(0),
        params.accountId || params.customerId
          ? prisma.referralCode.findFirst({
              where: {
                businessId: params.businessId,
                OR: [
                  ...(params.accountId ? [{ accountId: params.accountId }] : []),
                  ...(params.customerId ? [{ customerId: params.customerId }] : []),
                ],
              },
              select: { id: true },
            })
          : Promise.resolve(null),
      ]);
    const priorOrdersCount = priorOnlinePaidCount + priorPosPaidCount;

    let isCycleReferral = false;
    if (buyerOwnReferral && (referral.accountId || referral.customerId || referrerPhone)) {
      const cycleCount = await prisma.referralAttribution.count({
        where: {
          businessId: params.businessId,
          referralCodeId: buyerOwnReferral.id,
          status: { in: ["PENDING", "REWARDED"] },
          OR: [
            ...(referrerPhone ? [{ referredNormalizedPhone: referrerPhone }] : []),
            ...(referral.customerId ? [{ referredCustomerId: referral.customerId }] : []),
            ...(referral.accountId ? [{ referredAccountId: referral.accountId }] : []),
          ],
        },
      });
      isCycleReferral = cycleCount > 0;
    }

    const evalRef = evaluateReferralEligibility({
      program,
      codeIsActive: referral.isActive && (referral as any).status === "APPROVED",
      codeUsageCount: activeUsesCount,
      merchandiseSubtotal: cartCheck.subtotal,
      referrer: {
        accountId: referral.accountId,
        customerId: referral.customerId,
        normalizedPhone: referrerPhone,
      },
      buyer: {
        accountId: params.accountId,
        customerId: params.customerId,
        normalizedPhone: buyerNormalizedPhone,
      },
      buyerPriorNonCancelledOrdersCount: priorOrdersCount,
      buyerPriorReferralAttributionsCount: priorReferralsCount,
      isCycleReferral,
      currency: params.currency,
    });

    if (!evalRef.valid) {
      return { valid: false, reason: evalRef.reason || "Referral code is not eligible." };
    }

    return {
      valid: true,
      kind: "REFERRAL" as const,
      code: referral.code,
      label: "Scent Circle Welcome Privilege",
      referralCodeId: referral.id,
      discountAmount: evalRef.welcomeDiscountAmount,
      merchandiseSubtotal: cartCheck.subtotal,
      postDiscountSubtotal: Math.max(0, roundCurrency(cartCheck.subtotal - evalRef.welcomeDiscountAmount)),
    };
  }

  return {
    valid: false,
    reason: `Code "${codeNorm}" was not recognized.`,
  };
}
