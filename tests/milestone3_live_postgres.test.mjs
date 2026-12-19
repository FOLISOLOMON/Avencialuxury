/**
 * AVENCIA — MILESTONE 3 LIVE POSTGRESQL INTEGRATION TEST (Ephemeral Neon Branch / Non-Production ONLY)
 *
 * Tests Promo Codes, Usage Reservation + Cancellation Release, Influencer Real-Cost Profit Attribution,
 * Avencia Scent Circle Referrals, Anti-Abuse, Paid-Only CustomerCreditEntry Reward Issuance,
 * Idempotency, and Full-Refund Reward Reversal.
 */

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire, registerHooks } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

const REPO_ROOT = path.resolve(import.meta.dirname, "..");

if (!process.env.DATABASE_URL) {
  throw new Error("DATABASE_URL must be explicitly set to a non-production branch.");
}
const dbHost = new URL(process.env.DATABASE_URL).hostname;
if (dbHost.includes("ep-broad-sky-b5z12jtq")) {
  throw new Error(`SAFETY ABORT: Refusing to run against production host ${dbHost}`);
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
      return {
        format: "module",
        shortCircuit: true,
        source: transpiled.outputText,
      };
    }
    return nextLoad(url, context);
  },
});

const { prisma } = await import(pathToFileURL(path.join(REPO_ROOT, "src/lib/db/prisma.ts")).href);
const { initializeChartOfAccounts } = await import(
  pathToFileURL(path.join(REPO_ROOT, "src/lib/services/financial-core.ts")).href
);
const promosSvc = await import(pathToFileURL(path.join(REPO_ROOT, "src/lib/marketing/promotions.ts")).href);
const referralsSvc = await import(pathToFileURL(path.join(REPO_ROOT, "src/lib/marketing/referrals.ts")).href);
const ordersSvc = await import(pathToFileURL(path.join(REPO_ROOT, "src/lib/storefront/orders.ts")).href);
const creditsSvc = await import(pathToFileURL(path.join(REPO_ROOT, "src/lib/services/customer-credits.ts")).href);
const refundsSvc = await import(pathToFileURL(path.join(REPO_ROOT, "src/lib/services/refunds.ts")).href);

test("Milestone 3 Live PostgreSQL — Promos, Influencer Attribution, Referrals, Credit Rewards & Reversal", async () => {
  const tag = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const ownerId = `usr_m3_${tag}`;
  const bizId = `biz_m3_${tag}`;
  const prodId = `prod_m3_${tag}`;
  const batchId = `batch_m3_${tag}`;
  const referrerAccId = `acc_ref_${tag}`;

  try {
    // Wait briefly if a freshly branched Neon compute is still waking up
    for (let attempt = 0; attempt < 8; attempt++) {
      try {
        await prisma.$queryRaw`SELECT 1`;
        break;
      } catch (err) {
        if (attempt === 7) throw err;
        await new Promise((r) => setTimeout(r, 2000));
      }
    }

    await prisma.user.create({
      data: {
        id: ownerId,
        name: "M3 Staging Owner",
        email: `m3_owner_${tag}@test.local`,
        passwordHash: "synthetic_hash",
        role: "OWNER",
      },
    });
    await prisma.business.create({
      data: {
        id: bizId,
        name: `Avencia M3 ${tag}`,
        ownerId,
        currency: "GHS",
      },
    });
    await prisma.user.update({ where: { id: ownerId }, data: { businessId: bizId } });
    await initializeChartOfAccounts(bizId);

    await prisma.product.create({
      data: {
        id: prodId,
        businessId: bizId,
        name: `Royal Oud ${tag}`,
        category: "Oud",
        defaultCostPrice: 400,
        sellingPrice: 950,
        isActive: true,
      },
    });
    await prisma.batch.create({
      data: {
        id: batchId,
        businessId: bizId,
        reference: `M3-BATCH-${tag}`,
        status: "ACTIVE",
        purchaseDate: new Date("2026-12-01T10:00:00Z"),
        purchaseCost: 2400,
        totalInvestment: 2400,
        batchItems: {
          create: {
            productId: prodId,
            quantityPurchased: 6,
            quantityRemaining: 6,
            unitCost: 400,
            totalCost: 2400,
          },
        },
      },
    });

    // 1. Influencer Promo Code with CEO maxUses = 1
    await promosSvc.createPromoCode(bizId, ownerId, {
      name: "Efya Influencer Launch",
      code: "EFYA50",
      sourceType: "INFLUENCER",
      influencerName: "Efya",
      discountType: "FIXED_AMOUNT",
      discountValue: 50,
      isUnlimitedUses: false,
      maxUses: 1,
      isActive: true,
    });

    const pOrder1 = await ordersSvc.createOnlineOrder({
      businessId: bizId,
      customerName: "AkuaMensah",
      customerPhone: "0557513558",
      deliveryLocation: "East Legon",
      promoOrReferralCode: "efya50",
      idempotencyKey: `m3_p1_${tag}`,
      items: [{ productId: prodId, quantity: 1 }],
    });
    assert.equal(pOrder1.order.subtotal, 950);
    assert.equal(pOrder1.order.promoCodeApplied, "EFYA50");
    assert.equal(pOrder1.order.promoDiscountAmount, 50);
    assert.equal(pOrder1.order.orderTotal, 900);

    // 2. Second concurrent customer blocked when maxUses = 1 reached
    await assert.rejects(
      () =>
        ordersSvc.createOnlineOrder({
          businessId: bizId,
          customerName: "Kwame Boateng",
          customerPhone: "0556703281",
          deliveryLocation: "Cantonments",
          promoOrReferralCode: "EFYA50",
          idempotencyKey: `m3_p2_${tag}`,
          items: [{ productId: prodId, quantity: 1 }],
        }),
      /maximum usage limit/
    );

    // 3. Cancelling Order 1 releases promo reservation so Kwame can claim it & complete Sale
    const pOrder1Row = await prisma.onlineOrder.findUnique({
      where: { orderReference: pOrder1.order.orderReference },
    });
    await ordersSvc.updateOnlineOrderStatus({
      orderId: pOrder1Row.id,
      businessId: bizId,
      actorId: ownerId,
      nextStatus: "CANCELLED",
      cancelReason: "Customer changed mind",
    });

    const pOrder3 = await ordersSvc.createOnlineOrder({
      businessId: bizId,
      customerName: "Kwame Boateng",
      customerPhone: "0556703281",
      deliveryLocation: "Cantonments",
      promoOrReferralCode: "EFYA50",
      idempotencyKey: `m3_p3_${tag}`,
      items: [{ productId: prodId, quantity: 1 }],
    });
    const pOrder3Row = await prisma.onlineOrder.findUnique({
      where: { orderReference: pOrder3.order.orderReference },
    });
    await ordersSvc.updateOnlineOrderStatus({
      orderId: pOrder3Row.id,
      businessId: bizId,
      actorId: ownerId,
      nextStatus: "CONFIRMED",
    });
    const promoSaleRes = await ordersSvc.convertOnlineOrderToSale({
      orderId: pOrder3Row.id,
      businessId: bizId,
      actorId: ownerId,
      paymentMethod: "MOBILE_MONEY",
      amountPaid: 900,
    });
    assert.equal(Number(promoSaleRes.sale.subtotal), 950);
    assert.equal(Number(promoSaleRes.sale.discount), 50);
    assert.equal(Number(promoSaleRes.sale.totalAmount), 900);

    const promoDashboard = await promosSvc.listPromosWithAttribution(bizId);
    const efyaRow = promoDashboard.promos.find((p) => p.code === "EFYA50");
    assert.equal(efyaRow.metrics.submittedOrders, 2);
    assert.equal(efyaRow.metrics.cancelledOrders, 1);
    assert.equal(efyaRow.metrics.completedQualifyingOrders, 1);
    assert.equal(efyaRow.metrics.netAttributableRevenue, 900);
    assert.equal(efyaRow.metrics.profitContribution, 500);

    // 4. CEO Referral Activation + Anti-Abuse + Paid-Only Credit Reward + Reversal
    await assert.rejects(
      () =>
        referralsSvc.updateReferralProgramSettings(bizId, ownerId, {
          isActive: true,
          rewardType: "FIXED_CREDIT",
          referrerRewardAmount: 60,
          friendDiscountType: "FIXED_AMOUNT",
          friendDiscountAmount: 40,
          eligibilityRule: "FIRST_PAID_ORDER",
          isUnlimitedUsesPerCode: false,
          maxUsesPerCode: null,
          minOrderAmount: null,
        }),
      /maximum qualifying uses/
    );

    await referralsSvc.updateReferralProgramSettings(bizId, ownerId, {
      isActive: true,
      rewardType: "FIXED_CREDIT",
      referrerRewardAmount: 60,
      friendDiscountType: "FIXED_AMOUNT",
      friendDiscountAmount: 40,
      eligibilityRule: "FIRST_PAID_ORDER",
      isUnlimitedUsesPerCode: false,
      maxUsesPerCode: 5,
      minOrderAmount: 300,
    });

    await prisma.storefrontCustomerAccount.create({
      data: {
        id: referrerAccId,
        businessId: bizId,
        name: "Yaa Asantewaa",
        phone: "0244112233",
        normalizedPhone: "233244112233",
        passwordHash: "synthetic",
      },
    });
    const circle = await referralsSvc.getCustomerScentCircleSummary({
      businessId: bizId,
      accountId: referrerAccId,
      customerId: null,
      customerName: "Yaa Asantewaa",
    });
    assert.ok(circle.referralCode);

    // Self-referral rejected
    await assert.rejects(
      () =>
        ordersSvc.createOnlineOrder({
          businessId: bizId,
          accountId: referrerAccId,
          customerName: "Yaa Asantewaa",
          customerPhone: "0244112233",
          deliveryLocation: "Airport Residential",
          promoOrReferralCode: circle.referralCode,
          idempotencyKey: `m3_self_${tag}`,
          items: [{ productId: prodId, quantity: 1 }],
        }),
      /Self-referral is not permitted/
    );

    // Friend applies referral code cleanly
    const friendOrdRes = await ordersSvc.createOnlineOrder({
      businessId: bizId,
      customerName: "Kofi Mensah",
      customerPhone: "0209988776",
      deliveryLocation: "Osu",
      promoOrReferralCode: circle.referralCode,
      idempotencyKey: `m3_friend_${tag}`,
      items: [{ productId: prodId, quantity: 1 }],
    });
    assert.equal(friendOrdRes.order.referralCodeApplied, circle.referralCode);
    assert.equal(friendOrdRes.order.referralDiscountAmount, 40);
    assert.equal(friendOrdRes.order.orderTotal, 910);

    // No premature reward before conversion & payment
    const attrBeforeSale = await prisma.referralAttribution.findFirst({
      where: { businessId: bizId, onlineOrder: { orderReference: friendOrdRes.order.orderReference } },
    });
    assert.equal(attrBeforeSale.status, "PENDING");

    // Convert to PAID Sale -> issues store credit automatically into CustomerCreditEntry
    const friendOrdRow = await prisma.onlineOrder.findUnique({
      where: { orderReference: friendOrdRes.order.orderReference },
    });
    await ordersSvc.updateOnlineOrderStatus({
      orderId: friendOrdRow.id,
      businessId: bizId,
      actorId: ownerId,
      nextStatus: "CONFIRMED",
    });
    const friendSaleRes = await ordersSvc.convertOnlineOrderToSale({
      orderId: friendOrdRow.id,
      businessId: bizId,
      actorId: ownerId,
      paymentMethod: "CASH",
      amountPaid: 910,
    });
    assert.equal(Number(friendSaleRes.sale.totalAmount), 910);

    const updatedAcct = await prisma.storefrontCustomerAccount.findUnique({
      where: { id: referrerAccId },
      select: { customerId: true },
    });
    assert.ok(updatedAcct.customerId);

    const balAfterSale = await creditsSvc.getCustomerCreditBalance(bizId, updatedAcct.customerId);
    assert.equal(balAfterSale.balance, 60);

    // Idempotent replay of reward issuance MUST NOT double-credit
    const replayIssue = await referralsSvc.issueReferralRewardForSale(
      bizId,
      friendSaleRes.sale.id,
      ownerId
    );
    assert.equal(replayIssue.issued, false);
    const balAfterReplay = await creditsSvc.getCustomerCreditBalance(bizId, updatedAcct.customerId);
    assert.equal(balAfterReplay.balance, 60);

    // Full refund reverses referral reward cleanly back to 0 in CustomerCreditEntry
    await refundsSvc.createSaleRefund({
      businessId: bizId,
      saleId: friendSaleRes.sale.id,
      userId: ownerId,
      reason: "Customer returned unopened bottle",
      refundMethod: "CASH",
      items: [
        {
          saleItemId: friendSaleRes.sale.saleItems[0].id,
          quantity: 1,
          returnCondition: "RESALABLE",
        },
      ],
    });

    const balAfterRefund = await creditsSvc.getCustomerCreditBalance(bizId, updatedAcct.customerId);
    assert.equal(balAfterRefund.balance, 0);

    const finalAttr = await prisma.referralAttribution.findUnique({
      where: { id: attrBeforeSale.id },
    });
    assert.equal(finalAttr.status, "REVERSED");
  } finally {
    await prisma.$disconnect();
  }
});
