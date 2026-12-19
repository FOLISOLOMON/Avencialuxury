/**
 * Pure business rules for Milestone 3:
 * Promotional Codes, Influencer Attribution, and Avencia Scent Circle Referrals.
 * Zero runtime cross-file imports so Node native test runner imports directly.
 */

export type PromoDiscountTypeValue = "PERCENTAGE" | "FIXED_AMOUNT";
export type PromoCodeSourceTypeValue = "GENERAL" | "INFLUENCER";
export type PromoRedemptionStatusValue = "RESERVED" | "COMPLETED" | "CANCELLED" | "REFUNDED";

export type ReferralRewardTypeValue = "FIXED_CREDIT" | "PERCENTAGE_CREDIT";
export type ReferralDiscountTypeValue = "PERCENTAGE" | "FIXED_AMOUNT";
export type ReferralEligibilityRuleValue = "FIRST_PAID_ORDER" | "ANY_PAID_ORDER";
export type ReferralAttributionStatusValue = "PENDING" | "REWARDED" | "CANCELLED" | "REVERSED";

export function roundCurrency(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export function normalizePromoOrReferralCode(raw: string): string {
  return String(raw || "")
    .trim()
    .toUpperCase()
    .replace(/\s+/g, "");
}

export interface PromoCodeInput {
  name: string;
  code: string;
  description?: string | null;
  sourceType: PromoCodeSourceTypeValue;
  influencerName?: string | null;
  influencerHandle?: string | null;
  discountType: PromoDiscountTypeValue;
  discountValue: number;
  minOrderAmount?: number | null;
  maxDiscountAmount?: number | null;
  startsAt?: string | Date | null;
  expiresAt?: string | Date | null;
  isUnlimitedUses: boolean;
  maxUses?: number | null;
  perCustomerLimit?: number | null;
  isActive?: boolean;
  applicableProductIds?: string[];
  applicableCategories?: string[];
}

export function validatePromoCodeInput(input: PromoCodeInput): {
  ok: boolean;
  error?: string;
  normalizedCode?: string;
} {
  if (!input.name || input.name.trim().length < 2) {
    return { ok: false, error: "Promotion name must be at least 2 characters." };
  }

  const normalizedCode = normalizePromoOrReferralCode(input.code);
  if (!/^[A-Z0-9_-]{3,40}$/.test(normalizedCode)) {
    return {
      ok: false,
      error: "Code must be 3–40 characters using letters, numbers, hyphens, or underscores.",
    };
  }

  if (input.sourceType === "INFLUENCER" && !input.influencerName?.trim()) {
    return { ok: false, error: "Please enter the influencer name for an influencer code." };
  }

  const discountVal = Number(input.discountValue);
  if (!Number.isFinite(discountVal) || discountVal <= 0) {
    return { ok: false, error: "Discount value must be greater than zero." };
  }
  if (input.discountType === "PERCENTAGE" && discountVal > 100) {
    return { ok: false, error: "Percentage discount cannot exceed 100%." };
  }

  if (
    input.minOrderAmount !== null &&
    input.minOrderAmount !== undefined &&
    (!Number.isFinite(Number(input.minOrderAmount)) || Number(input.minOrderAmount) < 0)
  ) {
    return { ok: false, error: "Minimum order amount cannot be negative." };
  }

  if (
    input.maxDiscountAmount !== null &&
    input.maxDiscountAmount !== undefined &&
    (!Number.isFinite(Number(input.maxDiscountAmount)) || Number(input.maxDiscountAmount) <= 0)
  ) {
    return { ok: false, error: "Maximum discount cap must be greater than zero." };
  }

  // CEO-controlled usage limits: explicit unlimited flag OR positive integer maxUses
  if (!input.isUnlimitedUses) {
    const m = Number(input.maxUses);
    if (!Number.isInteger(m) || m < 1) {
      return {
        ok: false,
        error: "Please enter a maximum number of uses (at least 1) or select Unlimited Uses.",
      };
    }
  }

  if (input.perCustomerLimit !== null && input.perCustomerLimit !== undefined) {
    const p = Number(input.perCustomerLimit);
    if (!Number.isInteger(p) || p < 1) {
      return { ok: false, error: "Per-customer usage limit must be a whole number of at least 1." };
    }
  }

  if (input.startsAt && input.expiresAt) {
    const start = new Date(input.startsAt);
    const end = new Date(input.expiresAt);
    if (isNaN(start.getTime()) || isNaN(end.getTime())) {
      return { ok: false, error: "Invalid promotion start or expiry date." };
    }
    if (end.getTime() < start.getTime()) {
      return { ok: false, error: "Expiry date cannot be earlier than start date." };
    }
  }

  return { ok: true, normalizedCode };
}

export interface PromoRecordForEval {
  id: string;
  code: string;
  name: string;
  sourceType: PromoCodeSourceTypeValue;
  discountType: PromoDiscountTypeValue;
  discountValue: number;
  minOrderAmount: number | null;
  maxDiscountAmount: number | null;
  startsAt: Date | null;
  expiresAt: Date | null;
  isUnlimitedUses: boolean;
  maxUses: number | null;
  perCustomerLimit: number | null;
  isActive: boolean;
  applicableProductIds: string[];
  applicableCategories: string[];
  currentReservations: number;
}

export interface PromoCartLine {
  productId: string;
  category?: string | null;
  lineTotal: number;
}

export function evaluatePromoCodeEligibility(params: {
  promo: PromoRecordForEval;
  lines: PromoCartLine[];
  merchandiseSubtotal: number;
  customerRedemptionCount: number;
  now?: Date;
  currency?: string;
}): {
  valid: boolean;
  reason?: string;
  discountAmount: number;
  eligibleSubtotal: number;
} {
  const { promo, lines, merchandiseSubtotal, customerRedemptionCount } = params;
  const now = params.now || new Date();
  const curr = params.currency || "GHS";
  const prefix = curr === "GHS" ? "GH₵" : `${curr} `;

  if (!promo.isActive) {
    return {
      valid: false,
      reason: "This promotional code is currently inactive.",
      discountAmount: 0,
      eligibleSubtotal: 0,
    };
  }

  if (promo.startsAt && now.getTime() < promo.startsAt.getTime()) {
    return {
      valid: false,
      reason: "This promotional code is not active yet.",
      discountAmount: 0,
      eligibleSubtotal: 0,
    };
  }

  if (promo.expiresAt && now.getTime() > promo.expiresAt.getTime()) {
    return {
      valid: false,
      reason: "This promotional code has expired.",
      discountAmount: 0,
      eligibleSubtotal: 0,
    };
  }

  if (!promo.isUnlimitedUses) {
    if (promo.maxUses === null || promo.maxUses < 1) {
      return {
        valid: false,
        reason: "This promotional code does not have a valid usage limit configured.",
        discountAmount: 0,
        eligibleSubtotal: 0,
      };
    }
    if (promo.currentReservations >= promo.maxUses) {
      return {
        valid: false,
        reason: "This promotional code has reached its maximum usage limit.",
        discountAmount: 0,
        eligibleSubtotal: 0,
      };
    }
  }

  if (promo.perCustomerLimit !== null && customerRedemptionCount >= promo.perCustomerLimit) {
    return {
      valid: false,
      reason: "You have already reached the per-customer usage limit for this promotional code.",
      discountAmount: 0,
      eligibleSubtotal: 0,
    };
  }

  if (promo.minOrderAmount !== null && merchandiseSubtotal < promo.minOrderAmount) {
    return {
      valid: false,
      reason: `Minimum order of ${prefix}${promo.minOrderAmount.toFixed(2)} is required for code ${promo.code}.`,
      discountAmount: 0,
      eligibleSubtotal: 0,
    };
  }

  const hasProductScope = promo.applicableProductIds.length > 0;
  const hasCategoryScope = promo.applicableCategories.length > 0;
  const categorySet = new Set(promo.applicableCategories.map((c) => c.trim().toLowerCase()));
  const productSet = new Set(promo.applicableProductIds);

  let eligibleSubtotal = 0;
  if (!hasProductScope && !hasCategoryScope) {
    eligibleSubtotal = roundCurrency(merchandiseSubtotal);
  } else {
    for (const line of lines) {
      const productMatches = hasProductScope && productSet.has(line.productId);
      const categoryMatches =
        hasCategoryScope && line.category ? categorySet.has(line.category.trim().toLowerCase()) : false;
      if (productMatches || categoryMatches) {
        eligibleSubtotal = roundCurrency(eligibleSubtotal + line.lineTotal);
      }
    }
  }

  if (eligibleSubtotal <= 0) {
    return {
      valid: false,
      reason: `Code ${promo.code} does not apply to the fragrances in your bag.`,
      discountAmount: 0,
      eligibleSubtotal: 0,
    };
  }

  let rawDiscount = 0;
  if (promo.discountType === "PERCENTAGE") {
    rawDiscount = roundCurrency(eligibleSubtotal * (promo.discountValue / 100));
    if (promo.maxDiscountAmount !== null && promo.maxDiscountAmount > 0) {
      rawDiscount = Math.min(rawDiscount, promo.maxDiscountAmount);
    }
  } else {
    rawDiscount = promo.discountValue;
  }

  const discountAmount = Math.max(0, roundCurrency(Math.min(eligibleSubtotal, rawDiscount)));

  return {
    valid: true,
    discountAmount,
    eligibleSubtotal,
  };
}

export interface ReferralProgramConfigInput {
  isActive: boolean;
  rewardType: ReferralRewardTypeValue | null;
  referrerRewardAmount: number | null;
  friendDiscountType: ReferralDiscountTypeValue | null;
  friendDiscountAmount: number | null;
  eligibilityRule: ReferralEligibilityRuleValue;
  isUnlimitedUsesPerCode: boolean;
  maxUsesPerCode: number | null;
  minOrderAmount: number | null;
  rewardExpiryDays?: number | null;
}

export function isReferralProgramConfigured(cfg: ReferralProgramConfigInput | null | undefined): boolean {
  if (!cfg || !cfg.isActive) return false;
  if (!cfg.rewardType || !cfg.referrerRewardAmount || cfg.referrerRewardAmount <= 0) return false;
  if (cfg.rewardType === "PERCENTAGE_CREDIT" && cfg.referrerRewardAmount > 100) return false;
  if (!cfg.friendDiscountType || !cfg.friendDiscountAmount || cfg.friendDiscountAmount <= 0) return false;
  if (cfg.friendDiscountType === "PERCENTAGE" && cfg.friendDiscountAmount > 100) return false;
  if (!cfg.isUnlimitedUsesPerCode && (!cfg.maxUsesPerCode || !Number.isInteger(cfg.maxUsesPerCode) || cfg.maxUsesPerCode < 1)) {
    return false;
  }
  return true;
}

export function validateReferralProgramConfig(input: ReferralProgramConfigInput): {
  ok: boolean;
  error?: string;
} {
  if (
    input.minOrderAmount !== null &&
    input.minOrderAmount !== undefined &&
    (!Number.isFinite(input.minOrderAmount) || input.minOrderAmount < 0)
  ) {
    return { ok: false, error: "Referral minimum order amount cannot be negative." };
  }

  if (
    input.rewardExpiryDays !== null &&
    input.rewardExpiryDays !== undefined &&
    (!Number.isInteger(input.rewardExpiryDays) || input.rewardExpiryDays < 1)
  ) {
    return { ok: false, error: "Reward expiry days must be a whole number of at least 1." };
  }

  if (!input.isActive) {
    return { ok: true };
  }

  if (!input.rewardType) {
    return { ok: false, error: "Please select the referrer reward type before activating referrals." };
  }
  if (!input.referrerRewardAmount || !Number.isFinite(input.referrerRewardAmount) || input.referrerRewardAmount <= 0) {
    return { ok: false, error: "Please enter a positive referrer reward amount before activating referrals." };
  }
  if (input.rewardType === "PERCENTAGE_CREDIT" && input.referrerRewardAmount > 100) {
    return { ok: false, error: "Percentage referral reward cannot exceed 100%." };
  }

  if (!input.friendDiscountType) {
    return { ok: false, error: "Please select the friend's welcome discount type before activating referrals." };
  }
  if (!input.friendDiscountAmount || !Number.isFinite(input.friendDiscountAmount) || input.friendDiscountAmount <= 0) {
    return { ok: false, error: "Please enter a positive friend welcome discount before activating referrals." };
  }
  if (input.friendDiscountType === "PERCENTAGE" && input.friendDiscountAmount > 100) {
    return { ok: false, error: "Friend welcome percentage discount cannot exceed 100%." };
  }

  if (!input.isUnlimitedUsesPerCode) {
    if (!input.maxUsesPerCode || !Number.isInteger(input.maxUsesPerCode) || input.maxUsesPerCode < 1) {
      return {
        ok: false,
        error: "Please enter maximum qualifying uses per referral code (at least 1) or choose Unlimited.",
      };
    }
  }

  return { ok: true };
}

export function evaluateReferralEligibility(params: {
  program: ReferralProgramConfigInput | null | undefined;
  codeIsActive: boolean;
  codeUsageCount: number;
  merchandiseSubtotal: number;
  referrer: {
    customerId?: string | null;
    accountId?: string | null;
    normalizedPhone?: string | null;
  };
  buyer: {
    customerId?: string | null;
    accountId?: string | null;
    normalizedPhone: string;
  };
  buyerPriorNonCancelledOrdersCount: number;
  buyerPriorReferralAttributionsCount: number;
  isCycleReferral: boolean;
  currency?: string;
}): {
  valid: boolean;
  reason?: string;
  welcomeDiscountAmount: number;
  expectedRewardAmount: number;
} {
  const {
    program,
    codeIsActive,
    codeUsageCount,
    merchandiseSubtotal,
    referrer,
    buyer,
    buyerPriorNonCancelledOrdersCount,
    buyerPriorReferralAttributionsCount,
    isCycleReferral,
  } = params;
  const curr = params.currency || "GHS";
  const prefix = curr === "GHS" ? "GH₵" : `${curr} `;

  if (!program || !isReferralProgramConfigured(program)) {
    return {
      valid: false,
      reason: "Avencia Scent Circle referrals are currently unavailable.",
      welcomeDiscountAmount: 0,
      expectedRewardAmount: 0,
    };
  }

  if (!codeIsActive) {
    return {
      valid: false,
      reason: "This referral code is inactive.",
      welcomeDiscountAmount: 0,
      expectedRewardAmount: 0,
    };
  }

  // Self-referral protection
  const sameAccount =
    Boolean(referrer.accountId && buyer.accountId && referrer.accountId === buyer.accountId);
  const sameCustomer =
    Boolean(referrer.customerId && buyer.customerId && referrer.customerId === buyer.customerId);
  const samePhone =
    Boolean(referrer.normalizedPhone && buyer.normalizedPhone && referrer.normalizedPhone === buyer.normalizedPhone);

  if (sameAccount || sameCustomer || samePhone) {
    return {
      valid: false,
      reason: "Self-referral is not permitted on your own account or phone number.",
      welcomeDiscountAmount: 0,
      expectedRewardAmount: 0,
    };
  }

  if (isCycleReferral) {
    return {
      valid: false,
      reason: "Circular mutual referrals between two accounts are not permitted.",
      welcomeDiscountAmount: 0,
      expectedRewardAmount: 0,
    };
  }

  if (buyerPriorReferralAttributionsCount > 0) {
    return {
      valid: false,
      reason: "Only one referral welcome reward can be claimed per customer.",
      welcomeDiscountAmount: 0,
      expectedRewardAmount: 0,
    };
  }

  if (program.eligibilityRule === "FIRST_PAID_ORDER" && buyerPriorNonCancelledOrdersCount > 0) {
    return {
      valid: false,
      reason: "Referral welcome discounts apply to first-time customer orders only.",
      welcomeDiscountAmount: 0,
      expectedRewardAmount: 0,
    };
  }

  if (!program.isUnlimitedUsesPerCode && program.maxUsesPerCode !== null && codeUsageCount >= program.maxUsesPerCode) {
    return {
      valid: false,
      reason: "This referral code has reached its maximum permitted uses.",
      welcomeDiscountAmount: 0,
      expectedRewardAmount: 0,
    };
  }

  if (program.minOrderAmount !== null && merchandiseSubtotal < program.minOrderAmount) {
    return {
      valid: false,
      reason: `Minimum order of ${prefix}${program.minOrderAmount.toFixed(2)} is required to use this referral code.`,
      welcomeDiscountAmount: 0,
      expectedRewardAmount: 0,
    };
  }

  const friendDiscountVal = Number(program.friendDiscountAmount || 0);
  const rawWelcomeDiscount =
    program.friendDiscountType === "PERCENTAGE"
      ? roundCurrency(merchandiseSubtotal * (friendDiscountVal / 100))
      : friendDiscountVal;
  const welcomeDiscountAmount = Math.max(0, roundCurrency(Math.min(merchandiseSubtotal, rawWelcomeDiscount)));

  const netPaidMerchandise = Math.max(0, roundCurrency(merchandiseSubtotal - welcomeDiscountAmount));
  const rewardVal = Number(program.referrerRewardAmount || 0);
  const expectedRewardAmount =
    program.rewardType === "PERCENTAGE_CREDIT"
      ? roundCurrency(netPaidMerchandise * (rewardVal / 100))
      : roundCurrency(rewardVal);

  return {
    valid: true,
    welcomeDiscountAmount,
    expectedRewardAmount,
  };
}

export function generateReferralCodeCandidate(name: string, suffix = ""): string {
  const letters = String(name || "SCENT")
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 6) || "SCENT";
  return suffix ? `${letters}-AVENCIA-${suffix}` : `${letters}-AVENCIA`;
}

export interface InfluencerRedemptionInput {
  status: PromoRedemptionStatusValue;
  discountAmount: number;
  sale?: {
    status: string;
    paymentStatus: string;
    totalAmount: number;
    totalCost: number;
    saleItems?: Array<{
      cost: number;
      revenue: number;
      isZeroCostConfirmed?: boolean | null;
    }>;
    refunds: Array<{
      refundAmount: number;
      returnedCogs: number;
    }>;
  } | null;
}

export function isSaleCostUnverified(sale: {
  totalAmount: number;
  totalCost: number;
  saleItems?: Array<{
    cost: number;
    revenue: number;
    isZeroCostConfirmed?: boolean | null;
  }>;
}): boolean {
  const rev = Number(sale.totalAmount);
  if (rev <= 0) return false;
  if (Array.isArray(sale.saleItems) && sale.saleItems.length > 0) {
    return sale.saleItems.some(
      (item) =>
        Number(item.revenue) > 0 &&
        Number(item.cost) <= 0 &&
        !item.isZeroCostConfirmed
    );
  }
  return Number(sale.totalCost) <= 0;
}

export function computeInfluencerAttributionMetrics(params: {
  applicationCount: number;
  redemptions: InfluencerRedemptionInput[];
}) {
  let submittedOrders = 0;
  let completedQualifyingOrders = 0;
  let cancelledOrders = 0;
  let refundedOrders = 0;
  let grossSalesRevenue = 0;
  let discountsGranted = 0;
  let refundsTotal = 0;
  let profitContribution: number | null = 0;
  let hasUnreliableCost = false;

  for (const r of params.redemptions) {
    submittedOrders += 1;

    if (r.status === "CANCELLED" || r.sale?.status === "VOIDED") {
      cancelledOrders += 1;
      continue;
    }

    if (r.status === "REFUNDED" || r.sale?.status === "REFUNDED") {
      refundedOrders += 1;
      if (r.sale) {
        const rev = Number(r.sale.totalAmount);
        const ref = r.sale.refunds.reduce((s, x) => s + Number(x.refundAmount), 0);
        grossSalesRevenue = roundCurrency(grossSalesRevenue + rev);
        discountsGranted = roundCurrency(discountsGranted + Number(r.discountAmount));
        refundsTotal = roundCurrency(refundsTotal + ref);
        const returnedCost = r.sale.refunds.reduce((s, x) => s + Number(x.returnedCogs), 0);
        const saleCost = Number(r.sale.totalCost);
        if (isSaleCostUnverified(r.sale)) {
          hasUnreliableCost = true;
        } else if (profitContribution !== null) {
          const netRev = rev - ref;
          const netCost = Math.max(0, saleCost - returnedCost);
          profitContribution = roundCurrency(profitContribution + (netRev - netCost));
        }
      }
      continue;
    }

    if (r.sale && r.sale.paymentStatus === "PAID") {
      completedQualifyingOrders += 1;
      const rev = Number(r.sale.totalAmount);
      const ref = r.sale.refunds.reduce((s, x) => s + Number(x.refundAmount), 0);
      grossSalesRevenue = roundCurrency(grossSalesRevenue + rev);
      discountsGranted = roundCurrency(discountsGranted + Number(r.discountAmount));
      refundsTotal = roundCurrency(refundsTotal + ref);
      const saleCost = Number(r.sale.totalCost);
      const returnedCost = r.sale.refunds.reduce((s, x) => s + Number(x.returnedCogs), 0);
      if (isSaleCostUnverified(r.sale)) {
        hasUnreliableCost = true;
      } else if (profitContribution !== null) {
        const netRev = rev - ref;
        const netCost = Math.max(0, saleCost - returnedCost);
        profitContribution = roundCurrency(profitContribution + (netRev - netCost));
      }
    }
  }

  return {
    codeApplications: params.applicationCount,
    submittedOrders,
    completedQualifyingOrders,
    cancelledOrders,
    refundedOrders,
    totalSalesRevenue: grossSalesRevenue,
    discountsGranted,
    refundsTotal,
    netAttributableRevenue: Math.max(0, roundCurrency(grossSalesRevenue - refundsTotal)),
    profitContribution: hasUnreliableCost ? null : profitContribution,
  };
}
