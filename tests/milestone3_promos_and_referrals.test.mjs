import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const REPO_ROOT = path.resolve(import.meta.dirname, "..");

const {
  validatePromoCodeInput,
  evaluatePromoCodeEligibility,
  validateReferralProgramConfig,
  isReferralProgramConfigured,
  evaluateReferralEligibility,
  computeInfluencerAttributionMetrics,
  generateReferralCodeCandidate,
} = await import("../src/lib/marketing/promotions-core.ts");

test("Milestone 3 — Promo Code Validation (CEO-controlled limits, zero guessed defaults)", () => {
  const noLimitSpecified = validatePromoCodeInput({
    name: "VIP Launch",
    code: "vip 15",
    sourceType: "GENERAL",
    discountType: "PERCENTAGE",
    discountValue: 15,
    isUnlimitedUses: false,
    maxUses: null,
  });
  assert.equal(noLimitSpecified.ok, false);

  const missingInfluencer = validatePromoCodeInput({
    name: "Influencer Campaign",
    code: "EFYA50",
    sourceType: "INFLUENCER",
    influencerName: "",
    discountType: "FIXED_AMOUNT",
    discountValue: 50,
    isUnlimitedUses: false,
    maxUses: 20,
  });
  assert.equal(missingInfluencer.ok, false);

  const over100 = validatePromoCodeInput({
    name: "Invalid %",
    code: "HUGE120",
    sourceType: "GENERAL",
    discountType: "PERCENTAGE",
    discountValue: 120,
    isUnlimitedUses: true,
  });
  assert.equal(over100.ok, false);

  const valid = validatePromoCodeInput({
    name: "Efya Edit",
    code: " efya50 ",
    sourceType: "INFLUENCER",
    influencerName: "Efya",
    discountType: "FIXED_AMOUNT",
    discountValue: 50,
    isUnlimitedUses: false,
    maxUses: 20,
  });
  assert.equal(valid.ok, true);
  assert.equal(valid.normalizedCode, "EFYA50");
});

test("Milestone 3 — Promo Eligibility, Scope, Usage Limits & Cap", () => {
  const basePromo = {
    id: "p1",
    code: "OUD20",
    name: "Oud 20% Off",
    sourceType: "GENERAL",
    discountType: "PERCENTAGE",
    discountValue: 20,
    minOrderAmount: 400,
    maxDiscountAmount: 150,
    startsAt: new Date("2026-01-01T00:00:00Z"),
    expiresAt: new Date("2026-12-31T23:59:59Z"),
    isUnlimitedUses: false,
    maxUses: 5,
    perCustomerLimit: 1,
    isActive: true,
    applicableProductIds: [],
    applicableCategories: ["Oud"],
    currentReservations: 2,
  };

  // Below min order amount
  const lowOrder = evaluatePromoCodeEligibility({
    promo: basePromo,
    lines: [{ productId: "prod1", category: "Oud", lineTotal: 350 }],
    merchandiseSubtotal: 350,
    customerRedemptionCount: 0,
    now: new Date("2026-06-01T12:00:00Z"),
  });
  assert.equal(lowOrder.valid, false);

  // Scoped only to Oud category (400 in Oud -> 20% = 80; 600 Floral ignored)
  const scoped = evaluatePromoCodeEligibility({
    promo: basePromo,
    lines: [
      { productId: "prod1", category: "Oud", lineTotal: 400 },
      { productId: "prod2", category: "Floral", lineTotal: 600 },
    ],
    merchandiseSubtotal: 1000,
    customerRedemptionCount: 0,
    now: new Date("2026-06-01T12:00:00Z"),
  });
  assert.equal(scoped.valid, true);
  assert.equal(scoped.eligibleSubtotal, 400);
  assert.equal(scoped.discountAmount, 80);

  // Max discount cap triggers (20% of 1000 = 200 -> capped at 150)
  const capped = evaluatePromoCodeEligibility({
    promo: basePromo,
    lines: [{ productId: "prod1", category: "Oud", lineTotal: 1000 }],
    merchandiseSubtotal: 1000,
    customerRedemptionCount: 0,
    now: new Date("2026-06-01T12:00:00Z"),
  });
  assert.equal(capped.valid, true);
  assert.equal(capped.discountAmount, 150);

  // Reached global limit
  const exhausted = evaluatePromoCodeEligibility({
    promo: { ...basePromo, currentReservations: 5 },
    lines: [{ productId: "prod1", category: "Oud", lineTotal: 1000 }],
    merchandiseSubtotal: 1000,
    customerRedemptionCount: 0,
    now: new Date("2026-06-01T12:00:00Z"),
  });
  assert.equal(exhausted.valid, false);

  // Reached per-customer limit
  const repeatCust = evaluatePromoCodeEligibility({
    promo: basePromo,
    lines: [{ productId: "prod1", category: "Oud", lineTotal: 1000 }],
    merchandiseSubtotal: 1000,
    customerRedemptionCount: 1,
    now: new Date("2026-06-01T12:00:00Z"),
  });
  assert.equal(repeatCust.valid, false);
});

test("Milestone 3 — Influencer Attribution Uses Real Landed-Cost Profit Contribution", () => {
  const metrics = computeInfluencerAttributionMetrics({
    applicationCount: 8,
    redemptions: [
      {
        status: "COMPLETED",
        discountAmount: 50,
        sale: { status: "COMPLETED", paymentStatus: "PAID", totalAmount: 950, totalCost: 400, refunds: [] },
      },
      {
        status: "CANCELLED",
        discountAmount: 50,
        sale: null,
      },
      {
        status: "REFUNDED",
        discountAmount: 50,
        sale: {
          status: "REFUNDED",
          paymentStatus: "PAID",
          totalAmount: 500,
          totalCost: 220,
          refunds: [{ refundAmount: 500, returnedCogs: 220 }],
        },
      },
    ],
  });

  assert.equal(metrics.codeApplications, 8);
  assert.equal(metrics.submittedOrders, 3);
  assert.equal(metrics.completedQualifyingOrders, 1);
  assert.equal(metrics.cancelledOrders, 1);
  assert.equal(metrics.refundedOrders, 1);
  assert.equal(metrics.totalSalesRevenue, 1450);
  assert.equal(metrics.refundsTotal, 500);
  assert.equal(metrics.netAttributableRevenue, 950);
  assert.equal(metrics.profitContribution, 550);

  // Missing cost data returns null rather than reporting gross revenue as profit
  const missingCost = computeInfluencerAttributionMetrics({
    applicationCount: 1,
    redemptions: [
      {
        status: "COMPLETED",
        discountAmount: 20,
        sale: { status: "COMPLETED", paymentStatus: "PAID", totalAmount: 500, totalCost: 0, refunds: [] },
      },
    ],
  });
  assert.equal(missingCost.profitContribution, null);
});

test("Milestone 3 — Referral CEO Config & Anti-Abuse Protections", () => {
  const unconfigured = validateReferralProgramConfig({
    isActive: true,
    rewardType: null,
    referrerRewardAmount: null,
    friendDiscountType: "PERCENTAGE",
    friendDiscountAmount: 10,
    eligibilityRule: "FIRST_PAID_ORDER",
    isUnlimitedUsesPerCode: false,
    maxUsesPerCode: null,
    minOrderAmount: null,
  });
  assert.equal(unconfigured.ok, false);
  assert.equal(isReferralProgramConfigured({ isActive: false, rewardType: null, referrerRewardAmount: null, friendDiscountType: null, friendDiscountAmount: null, eligibilityRule: "FIRST_PAID_ORDER", isUnlimitedUsesPerCode: false, maxUsesPerCode: null, minOrderAmount: null }), false);

  const activeCfg = {
    isActive: true,
    rewardType: "FIXED_CREDIT",
    referrerRewardAmount: 60,
    friendDiscountType: "FIXED_AMOUNT",
    friendDiscountAmount: 40,
    eligibilityRule: "FIRST_PAID_ORDER",
    isUnlimitedUsesPerCode: false,
    maxUsesPerCode: 5,
    minOrderAmount: 300,
  };
  assert.equal(validateReferralProgramConfig(activeCfg).ok, true);
  assert.equal(isReferralProgramConfigured(activeCfg), true);

  // Self-referral by same phone
  const selfPhone = evaluateReferralEligibility({
    program: activeCfg,
    codeIsActive: true,
    codeUsageCount: 0,
    merchandiseSubtotal: 600,
    referrer: { accountId: "acc1", customerId: "cust1", normalizedPhone: "233557513558" },
    buyer: { accountId: null, customerId: null, normalizedPhone: "233557513558" },
    buyerPriorNonCancelledOrdersCount: 0,
    buyerPriorReferralAttributionsCount: 0,
    isCycleReferral: false,
  });
  assert.equal(selfPhone.valid, false);

  // Mutual cycle referral blocked
  const cycle = evaluateReferralEligibility({
    program: activeCfg,
    codeIsActive: true,
    codeUsageCount: 0,
    merchandiseSubtotal: 600,
    referrer: { accountId: "acc1", customerId: "cust1", normalizedPhone: "233557513558" },
    buyer: { accountId: "acc2", customerId: "cust2", normalizedPhone: "233556703281" },
    buyerPriorNonCancelledOrdersCount: 0,
    buyerPriorReferralAttributionsCount: 0,
    isCycleReferral: true,
  });
  assert.equal(cycle.valid, false);

  // Returning buyer blocked under FIRST_PAID_ORDER
  const returningBuyer = evaluateReferralEligibility({
    program: activeCfg,
    codeIsActive: true,
    codeUsageCount: 0,
    merchandiseSubtotal: 600,
    referrer: { accountId: "acc1", customerId: "cust1", normalizedPhone: "233557513558" },
    buyer: { accountId: "acc2", customerId: "cust2", normalizedPhone: "233556703281" },
    buyerPriorNonCancelledOrdersCount: 1,
    buyerPriorReferralAttributionsCount: 0,
    isCycleReferral: false,
  });
  assert.equal(returningBuyer.valid, false);

  // Valid friend purchase
  const validFriend = evaluateReferralEligibility({
    program: activeCfg,
    codeIsActive: true,
    codeUsageCount: 0,
    merchandiseSubtotal: 600,
    referrer: { accountId: "acc1", customerId: "cust1", normalizedPhone: "233557513558" },
    buyer: { accountId: null, customerId: null, normalizedPhone: "233556703281" },
    buyerPriorNonCancelledOrdersCount: 0,
    buyerPriorReferralAttributionsCount: 0,
    isCycleReferral: false,
  });
  assert.equal(validFriend.valid, true);
  assert.equal(validFriend.welcomeDiscountAmount, 40);
  assert.equal(validFriend.expectedRewardAmount, 60);
  assert.equal(generateReferralCodeCandidate("Ama Mensah"), "AMAMEN-AVENCIA");

  // Confirm no Milestone 4 code leaked prematurely and unified CustomerCreditEntry is reused
  const referralsSrc = fs.readFileSync(path.join(REPO_ROOT, "src/lib/marketing/referrals.ts"), "utf8");
  assert.match(referralsSrc, /customerCreditEntry\.create/);
});
