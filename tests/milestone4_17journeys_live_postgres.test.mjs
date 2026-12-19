/**
 * AVENCIA — MILESTONE 4 FULL INTEGRATION & QA LIVE POSTGRESQL SUITE
 *
 * Exercises all 17 CEO-approved customer journeys, plus Accounting, Inventory,
 * and Security invariants end-to-end against an isolated ephemeral Neon branch.
 *
 * Safety: Refuses to run against the production Neon host.
 */

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire, registerHooks } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

const REPO_ROOT = path.resolve(import.meta.dirname, "..");

if (!process.env.DATABASE_URL) {
  throw new Error("DATABASE_URL must be explicitly set to an isolated non-production Neon branch.");
}
const dbHost = new URL(process.env.DATABASE_URL).hostname;
if (dbHost.includes("ep-broad-sky-b5z12jtq")) {
  throw new Error(`SAFETY ABORT: Refusing to run Milestone 4 QA suite against production host ${dbHost}`);
}

const require = createRequire(import.meta.url);
const ts = require(path.join(REPO_ROOT, "node_modules/typescript"));
const PRISMA_CLIENT_ENTRY = require.resolve("@prisma/client");

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "@prisma/client") {
      return nextResolve(pathToFileURL(PRISMA_CLIENT_ENTRY).href, context);
    }
    if (specifier.startsWith("@/")) {
      const target = path.join(REPO_ROOT, "src", specifier.slice(2));
      for (const candidate of [target + ".ts", target + ".tsx", path.join(target, "index.ts"), target]) {
        if (fs.existsSync(candidate)) {
          return nextResolve(pathToFileURL(candidate).href, context);
        }
      }
    }
    if ((specifier.startsWith("./") || specifier.startsWith("../")) && !path.extname(specifier)) {
      const parentDir = context.parentURL ? path.dirname(fileURLToPath(context.parentURL)) : REPO_ROOT;
      const target = path.resolve(parentDir, specifier);
      for (const candidate of [target + ".ts", target + ".tsx", path.join(target, "index.ts")]) {
        if (fs.existsSync(candidate)) {
          return nextResolve(pathToFileURL(candidate).href, context);
        }
      }
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url.endsWith(".ts") || url.endsWith(".tsx")) {
      const source = fs.readFileSync(fileURLToPath(url), "utf8");
      const transpiled = ts.transpileModule(source, {
        compilerOptions: {
          module: ts.ModuleKind.ESNext,
          target: ts.ScriptTarget.ES2022,
          esModuleInterop: true,
        },
        fileName: fileURLToPath(url),
      });
      return { format: "module", shortCircuit: true, source: transpiled.outputText };
    }
    return nextLoad(url, context);
  },
});

const { prisma } = await import(pathToFileURL(path.join(REPO_ROOT, "src/lib/db/prisma.ts")).href);
const { initializeChartOfAccounts } = await import(
  pathToFileURL(path.join(REPO_ROOT, "src/lib/services/financial-core.ts")).href
);
const verifiedReviews = await import(
  pathToFileURL(path.join(REPO_ROOT, "src/lib/services/verified-reviews.ts")).href
);
const restockRequests = await import(
  pathToFileURL(path.join(REPO_ROOT, "src/lib/storefront/restock-requests.ts")).href
);
const stockMatching = await import(
  pathToFileURL(path.join(REPO_ROOT, "src/lib/services/stock-matching.ts")).href
);
const incentivesSvc = await import(
  pathToFileURL(path.join(REPO_ROOT, "src/lib/storefront/incentives.ts")).href
);
const settingsSvc = await import(
  pathToFileURL(path.join(REPO_ROOT, "src/lib/services/settings.ts")).href
);
const ordersSvc = await import(
  pathToFileURL(path.join(REPO_ROOT, "src/lib/storefront/orders.ts")).href
);
const promosSvc = await import(
  pathToFileURL(path.join(REPO_ROOT, "src/lib/marketing/promotions.ts")).href
);
const referralsSvc = await import(
  pathToFileURL(path.join(REPO_ROOT, "src/lib/marketing/referrals.ts")).href
);
const productsSvc = await import(
  pathToFileURL(path.join(REPO_ROOT, "src/lib/services/products.ts")).href
);
const batchesSvc = await import(
  pathToFileURL(path.join(REPO_ROOT, "src/lib/services/batches.ts")).href
);
const salesSvc = await import(
  pathToFileURL(path.join(REPO_ROOT, "src/lib/services/sales.ts")).href
);
const refundsSvc = await import(
  pathToFileURL(path.join(REPO_ROOT, "src/lib/services/refunds.ts")).href
);
const creditsSvc = await import(
  pathToFileURL(path.join(REPO_ROOT, "src/lib/services/customer-credits.ts")).href
);
const reportsSvc = await import(
  pathToFileURL(path.join(REPO_ROOT, "src/lib/services/reports.ts")).href
);

async function assertAllJournalsBalanced(businessId) {
  const txns = await prisma.journalTransaction.findMany({
    where: { businessId },
    include: { entries: true },
  });
  for (const jt of txns) {
    const dr = jt.entries.reduce((s, e) => s + Math.round(Number(e.debit) * 100), 0);
    const cr = jt.entries.reduce((s, e) => s + Math.round(Number(e.credit) * 100), 0);
    assert.equal(dr, cr, `Unbalanced journal ${jt.id}: dr=${dr} cr=${cr}`);
    assert.equal(jt.status, "POSTED", `Expected POSTED journal ${jt.id}, got ${jt.status}`);
  }
}

test("Milestone 4 Live PostgreSQL — 17-Journey End-to-End QA, Accounting, Inventory & Security Verification", async () => {
  const tag = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const ownerId = `usr_m4_${tag}`;
  const bizId = `biz_m4_${tag}`;
  const referrerAccId = `acc_m4_ref_${tag}`;

  try {
    for (let i = 0; i < 8; i++) {
      try {
        await prisma.$queryRaw`SELECT 1`;
        break;
      } catch (err) {
        if (i === 7) throw err;
        await new Promise((r) => setTimeout(r, 2000));
      }
    }

    // Seed isolated tenant & CoA
    await prisma.user.create({
      data: {
        id: ownerId,
        name: "Milestone 4 QA Owner",
        email: `m4_owner_${tag}@test.local`,
        passwordHash: "synthetic_hash",
        role: "OWNER",
      },
    });
    await prisma.business.create({
      data: { id: bizId, name: `Avencia M4 QA ${tag}`, ownerId, currency: "GHS" },
    });
    await prisma.user.update({ where: { id: ownerId }, data: { businessId: bizId } });
    await initializeChartOfAccounts(bizId);

    const custBuyer = await prisma.customer.create({
      data: {
        businessId: bizId,
        name: "Ama Mensah",
        phone: "0551112222",
      },
    });
    await prisma.storefrontCustomerAccount.create({
      data: {
        id: referrerAccId,
        businessId: bizId,
        customerId: custBuyer.id,
        name: "Ama Mensah",
        phone: "0551112222",
        normalizedPhone: "233551112222",
        passwordHash: "synthetic",
      },
    });

    const prodInStock = await productsSvc.createProduct({
      businessId: bizId,
      name: `Oud Sovereign ${tag}`,
      brand: "Avencia",
      category: "Oud",
      sellingPrice: 500,
      defaultCostPrice: 200,
      isActive: true,
    });
    const prodOutOfStock = await productsSvc.createProduct({
      businessId: bizId,
      name: `Amber Nocturne ${tag}`,
      brand: "Avencia",
      category: "Amber",
      sellingPrice: 400,
      defaultCostPrice: 150,
      isActive: true,
    });

    await batchesSvc.createBatch({
      businessId: bizId,
      reference: `M4-INIT-${tag}`,
      purchaseDate: new Date("2026-12-01T10:00:00Z"),
      actorId: ownerId,
      items: [{ productId: prodInStock.id, quantityPurchased: 6, unitCost: 200 }],
    });

    // =========================================================================
    // JOURNEYS 1 & 2: Verified Buyer Review Request -> Submission -> Approval -> Storefront Display
    // =========================================================================
    const initialSale = await salesSvc.createSale({
      businessId: bizId,
      creatorId: ownerId,
      customerId: custBuyer.id,
      paymentMethod: "MOBILE_MONEY",
      amountPaid: 500,
      items: [{ productId: prodInStock.id, quantity: 1, unitPrice: 500 }],
    });
    const initialSaleItem = initialSale.saleItems[0];

    const reviewReq = await verifiedReviews.requestVerifiedReview({
      businessId: bizId,
      actorId: ownerId,
      saleItemId: initialSaleItem.id,
      confirmDeliveryReceived: true,
      originUrl: "http://localhost:3000",
    });
    const rawToken = reviewReq.reviewUrl.split("/review/")[1];
    assert.ok(rawToken && rawToken.length >= 20, "Journey 1: review request must generate raw token for delivery");
    assert.ok(reviewReq.whatsappUrl.includes("wa.me/233551112222"), "Journey 1: WhatsApp review link normalized");

    const dbReviewRow = await prisma.customerFeedback.findUnique({
      where: { id: reviewReq.feedbackId },
    });
    assert.notEqual(dbReviewRow.reviewTokenHash, rawToken, "Security: raw token never stored directly");

    // Before approval: Journey 2 visitor sees 0 approved reviews
    const preApprovalPublic = await verifiedReviews.getApprovedProductReviews(prodInStock.id, bizId);
    assert.equal(preApprovalPublic.reviews.length, 0);

    await verifiedReviews.submitPublicVerifiedReview(rawToken, {
      rating: 5,
      longevity: "OVER_12_HOURS",
      projection: "STRONG",
      comments: "Lasts 12 hours easily.",
    });

    // Still hidden prior to admin approval
    const pendingPublic = await verifiedReviews.getApprovedProductReviews(prodInStock.id, bizId);
    assert.equal(pendingPublic.reviews.length, 0);

    await verifiedReviews.moderateVerifiedReview({
      businessId: bizId,
      feedbackId: reviewReq.feedbackId,
      actorId: ownerId,
      decision: "APPROVE",
    });

    const approvedPublic = await verifiedReviews.getApprovedProductReviews(prodInStock.id, bizId);
    assert.equal(approvedPublic.reviews.length, 1, "Journey 2: approved review published");
    assert.equal(approvedPublic.summary.averageRating, 5);
    assert.equal(approvedPublic.reviews[0].reviewerDisplayName, "Ama M.", "Security: privacy-safe display name");
    assert.equal("customerPhone" in approvedPublic.reviews[0], false);

    // =========================================================================
    // JOURNEYS 3, 4 & 5: Out-of-Stock Waitlist -> Genuine Stock Arrival -> Manual WhatsApp Outreach
    // =========================================================================
    const stockBeforeWaitlist = await prisma.batchItem.aggregate({
      where: { productId: prodOutOfStock.id },
      _sum: { quantityRemaining: true },
    });
    assert.equal(stockBeforeWaitlist._sum.quantityRemaining ?? 0, 0);

    await restockRequests.registerPublicRestockInterest({
      businessId: bizId,
      productId: prodOutOfStock.id,
      customerName: "Kofi Boateng",
      customerPhone: "0243334444",
      consentAccepted: true,
    });

    const waitlistBeforeStock = await restockRequests.getProductGroupedWaitlist(bizId, { status: "ACTIVE" });
    const outGroupPre = waitlistBeforeStock.find((g) => g.productId === prodOutOfStock.id);
    assert.ok(outGroupPre);
    assert.equal(outGroupPre.isInStock, false);
    assert.equal(outGroupPre.customers[0].manualWhatsAppUrl, null, "Inventory: no WhatsApp link before genuine stock");

    // Genuine restock via createBatch -> automatic StockArrivalEvent
    await batchesSvc.createBatch({
      businessId: bizId,
      reference: `M4-RESTOCK-${tag}`,
      purchaseDate: new Date("2026-12-05T10:00:00Z"),
      actorId: ownerId,
      items: [{ productId: prodOutOfStock.id, quantityPurchased: 5, unitCost: 150 }],
    });

    const waitlistAfterStock = await restockRequests.getProductGroupedWaitlist(bizId, { status: "ACTIVE" });
    const outGroupPost = waitlistAfterStock.find((g) => g.productId === prodOutOfStock.id);
    assert.equal(outGroupPost.isInStock, true, "Journey 4: stock arrival flags genuine inventory");
    assert.ok(outGroupPost.customers[0].manualWhatsAppUrl?.includes("wa.me/233243334444"));

    const matches = await stockMatching.listCustomerStockMatches(bizId, { productId: prodOutOfStock.id });
    assert.equal(matches.length, 1);
    const waOpen = await stockMatching.recordMatchWhatsAppOpen({
      businessId: bizId,
      matchId: matches[0].id,
      actorId: ownerId,
      preparedMessage: `Hello Kofi, ${prodOutOfStock.name} is back in stock!`,
    });
    assert.ok(waOpen.whatsappUrl.startsWith("https://wa.me/233243334444?text="));
    assert.equal(waOpen.whatsAppLog.status, "QUEUED", "Journey 5: manual WhatsApp notification queued/recorded");

    // =========================================================================
    // JOURNEYS 6, 7, 8 & 9: Free Delivery Progress + Zone Eligibility + Gift Wrapping + Admin Details
    // =========================================================================
    await settingsSvc.updateSettings({
      businessId: bizId,
      freeDeliveryEnabled: true,
      freeDeliveryMinAmount: 800,
      freeDeliveryCurrency: "GHS",
      freeDeliveryEligibleZones: ["East Legon", "Cantonments"],
      giftWrapEnabled: true,
      giftWrapPrice: 50,
    });
    const incConfig = await incentivesSvc.getStorefrontIncentivesConfig(bizId);

    // Journey 6: below threshold (500 + 50 gift wrap must NOT unlock free delivery at 800)
    const evalBelow = incentivesSvc.evaluateFreeDeliveryProgress({
      config: incConfig,
      merchandiseSubtotal: 500,
      discount: 0,
      deliveryZone: "East Legon",
    });
    assert.equal(evalBelow.qualified, false);
    assert.equal(evalBelow.remainingAmount, 300);

    // Journey 7: 2 x 500 = 1000 in East Legon qualifies
    const evalQualifies = incentivesSvc.evaluateFreeDeliveryProgress({
      config: incConfig,
      merchandiseSubtotal: 1000,
      discount: 0,
      deliveryZone: "East Legon",
    });
    assert.equal(evalQualifies.qualified, true);

    // Journey 8 & 9: Order with gift wrap & handwritten message in eligible zone
    const giftOrderRes = await ordersSvc.createOnlineOrder({
      businessId: bizId,
      customerName: "Ama Mensah",
      customerPhone: "0551112222",
      deliveryLocation: "East Legon",
      deliveryZone: "East Legon",
      giftWrapRequested: true,
      giftMessage: "Happy Birthday, my love.",
      idempotencyKey: `m4_gift_${tag}`,
      items: [{ productId: prodInStock.id, quantity: 2 }],
    });
    assert.equal(giftOrderRes.order.giftWrapRequested, true);
    assert.equal(Number(giftOrderRes.order.giftWrapFee), 50);
    assert.equal(giftOrderRes.order.freeDeliveryQualified, true);
    assert.equal(Number(giftOrderRes.order.orderTotal), 1050);

    const adminOrders = await ordersSvc.listOnlineOrdersForOwner({ businessId: bizId });
    const giftAdminRow = adminOrders.find((o) => o.orderReference === giftOrderRes.order.orderReference);
    assert.equal(giftAdminRow.giftMessage, "Happy Birthday, my love.", "Journey 9: Admin sees gift details");

    await ordersSvc.updateOnlineOrderStatus({
      orderId: giftAdminRow.id,
      businessId: bizId,
      actorId: ownerId,
      nextStatus: "CONFIRMED",
    });
    const giftConv = await ordersSvc.convertOnlineOrderToSale({
      orderId: giftAdminRow.id,
      businessId: bizId,
      actorId: ownerId,
      paymentMethod: "MOBILE_MONEY",
      amountPaid: 1050,
    });
    assert.equal(Number(giftConv.sale.giftWrapFee), 50, "Accounting: gift wrap fee carried over once");
    assert.equal(Number(giftConv.sale.totalAmount), 1050);

    // =========================================================================
    // JOURNEYS 10, 11 & 12: Promo Code Creation, Usage Limit (maxUses=1), Influencer Attribution
    // =========================================================================
    const promo = await promosSvc.createPromoCode(bizId, ownerId, {
      name: "Efya VIP Launch",
      code: `EFYA${tag}`.toUpperCase(),
      sourceType: "INFLUENCER",
      influencerName: "Efya",
      discountType: "FIXED_AMOUNT",
      discountValue: 100,
      isUnlimitedUses: false,
      maxUses: 1,
    });

    const promoOrderRes = await ordersSvc.createOnlineOrder({
      businessId: bizId,
      customerName: "Yaw Boateng",
      customerPhone: "0209991111",
      deliveryLocation: "East Legon",
      deliveryZone: "East Legon",
      giftWrapRequested: true,
      giftMessage: "Congratulations!",
      promoOrReferralCode: promo.code,
      idempotencyKey: `m4_promo_${tag}`,
      items: [{ productId: prodInStock.id, quantity: 1 }],
    });
    assert.equal(Number(promoOrderRes.order.discountAmount), 100);
    assert.equal(Number(promoOrderRes.order.orderTotal), 450);
    assert.equal(promoOrderRes.order.freeDeliveryQualified, false);

    // Journey 11: maxUses = 1 blocks second customer
    await assert.rejects(
      () =>
        ordersSvc.createOnlineOrder({
          businessId: bizId,
          customerName: "Akua Second",
          customerPhone: "0208882222",
          deliveryLocation: "East Legon",
          promoOrReferralCode: promo.code,
          idempotencyKey: `m4_promo_limit_${tag}`,
          items: [{ productId: prodInStock.id, quantity: 1 }],
        }),
      /maximum usage limit/i
    );

    const promoOrderRow = await prisma.onlineOrder.findUnique({
      where: { orderReference: promoOrderRes.order.orderReference },
    });
    await ordersSvc.updateOnlineOrderStatus({
      orderId: promoOrderRow.id,
      businessId: bizId,
      actorId: ownerId,
      nextStatus: "CONFIRMED",
    });
    await ordersSvc.convertOnlineOrderToSale({
      orderId: promoOrderRow.id,
      businessId: bizId,
      actorId: ownerId,
      paymentMethod: "CASH",
      amountPaid: 450,
    });

    const promoAttribution = await promosSvc.listPromosWithAttribution(bizId);
    const efyaRow = promoAttribution.promos.find((p) => p.id === promo.id);
    assert.equal(efyaRow.metrics.completedQualifyingOrders, 1, "Journey 12: influencer order tracked");
    assert.equal(efyaRow.metrics.discountsGranted, 100);
    assert.equal(efyaRow.metrics.netAttributableRevenue, 450);
    assert.equal(efyaRow.metrics.profitContribution, 250, "Accounting: real landed-cost profit (450 - 200)");

    // =========================================================================
    // JOURNEYS 13, 14, 15, 16 & 17: Scent Circle Referral -> Friend Discount -> Credit -> Full Refund Reversal
    // =========================================================================
    await referralsSvc.updateReferralProgramSettings(bizId, ownerId, {
      isActive: true,
      rewardType: "FIXED_CREDIT",
      referrerRewardAmount: 40,
      friendDiscountType: "FIXED_AMOUNT",
      friendDiscountAmount: 50,
      eligibilityRule: "FIRST_PAID_ORDER",
      isUnlimitedUsesPerCode: false,
      maxUsesPerCode: 5,
    });

    const refCode = await referralsSvc.getOrCreateCustomerReferralCode({
      businessId: bizId,
      accountId: referrerAccId,
      customerId: custBuyer.id,
      customerName: "Ama Mensah",
    });

    // Security: self-referral rejected
    await assert.rejects(
      () =>
        ordersSvc.createOnlineOrder({
          businessId: bizId,
          accountId: referrerAccId,
          customerName: "Ama Mensah",
          customerPhone: "0551112222",
          deliveryLocation: "East Legon",
          promoOrReferralCode: refCode.code,
          idempotencyKey: `m4_self_ref_${tag}`,
          items: [{ productId: prodOutOfStock.id, quantity: 1 }],
        }),
      /REFERRAL_INVALID/i
    );

    // Journey 14 & 15: Friend applies referral discount & completes qualifying purchase
    const friendOrderRes = await ordersSvc.createOnlineOrder({
      businessId: bizId,
      customerName: "Nana Friend",
      customerPhone: "0557778888",
      deliveryLocation: "Cantonments",
      promoOrReferralCode: refCode.code,
      idempotencyKey: `m4_friend_${tag}`,
      items: [{ productId: prodOutOfStock.id, quantity: 1 }],
    });
    assert.equal(Number(friendOrderRes.order.referralDiscountAmount), 50);
    assert.equal(Number(friendOrderRes.order.orderTotal), 350);

    const friendOrdRow = await prisma.onlineOrder.findUnique({
      where: { orderReference: friendOrderRes.order.orderReference },
    });
    await ordersSvc.updateOnlineOrderStatus({
      orderId: friendOrdRow.id,
      businessId: bizId,
      actorId: ownerId,
      nextStatus: "CONFIRMED",
    });
    const friendConv = await ordersSvc.convertOnlineOrderToSale({
      orderId: friendOrdRow.id,
      businessId: bizId,
      actorId: ownerId,
      paymentMethod: "MOBILE_MONEY",
      amountPaid: 350,
    });

    // Journey 16: Referrer receives GH₵40 store credit
    const balRewarded = await creditsSvc.getCustomerCreditBalance(bizId, custBuyer.id);
    assert.equal(balRewarded.balance, 40, "Journey 16: referrer credited GH₵40");

    // Journey 17: Full refund reverses referral credit & restores inventory cleanly
    const friendSaleItems = await prisma.saleItem.findMany({ where: { saleId: friendConv.sale.id } });
    await refundsSvc.createSaleRefund({
      businessId: bizId,
      saleId: friendConv.sale.id,
      userId: ownerId,
      reason: "Milestone 4 Journey 17 full refund verification",
      refundMethod: "CASH",
      items: friendSaleItems.map((si) => ({
        saleItemId: si.id,
        quantity: si.quantity,
        returnCondition: "RESALABLE",
      })),
    });

    const balAfterRefund = await creditsSvc.getCustomerCreditBalance(bizId, custBuyer.id);
    assert.equal(balAfterRefund.balance, 0, "Journey 17: full refund reverses referral credit to 0");

    // Inventory & Financial Integrity Assertions across all 17 journeys
    const [inStockRem, outStockRem, salesRep] = await Promise.all([
      prisma.batchItem.aggregate({ where: { productId: prodInStock.id }, _sum: { quantityRemaining: true } }),
      prisma.batchItem.aggregate({ where: { productId: prodOutOfStock.id }, _sum: { quantityRemaining: true } }),
      reportsSvc.getSalesReport(bizId),
    ]);
    assert.equal(inStockRem._sum.quantityRemaining, 2, "Inventory FIFO: 6 initial - (1 + 2 + 1) = 2");
    assert.equal(outStockRem._sum.quantityRemaining, 5, "Inventory FIFO: 5 restocked - 1 sold + 1 refunded = 5");
    assert.equal(salesRep.summary.costCoverage.hasUnverifiedZeroCost, false);
    assert.equal(salesRep.summary.costCoverage.verifiedCostCoveragePercent, 100);

    await assertAllJournalsBalanced(bizId);
  } finally {
    await prisma.$disconnect();
  }
});
