/**
 * AVENCIA — MILESTONE 3 FINAL REMEDIATION LIVE POSTGRESQL TEST
 * Runs strictly on an isolated ephemeral Neon child branch from preview-staging.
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
      return { format: "module", shortCircuit: true, source: transpiled.outputText };
    }
    return nextLoad(url, context);
  },
});

const { prisma } = await import(pathToFileURL(path.join(REPO_ROOT, "src/lib/db/prisma.ts")).href);
const { initializeChartOfAccounts } = await import(
  pathToFileURL(path.join(REPO_ROOT, "src/lib/services/financial-core.ts")).href
);
const batchesSvc = await import(pathToFileURL(path.join(REPO_ROOT, "src/lib/services/batches.ts")).href);
const productsSvc = await import(pathToFileURL(path.join(REPO_ROOT, "src/lib/services/products.ts")).href);
const salesSvc = await import(pathToFileURL(path.join(REPO_ROOT, "src/lib/services/sales.ts")).href);
const reportsSvc = await import(pathToFileURL(path.join(REPO_ROOT, "src/lib/services/reports.ts")).href);
const profitSvc = await import(pathToFileURL(path.join(REPO_ROOT, "src/lib/services/profit.ts")).href);
const promosSvc = await import(pathToFileURL(path.join(REPO_ROOT, "src/lib/marketing/promotions.ts")).href);
const referralsSvc = await import(pathToFileURL(path.join(REPO_ROOT, "src/lib/marketing/referrals.ts")).href);
const ordersSvc = await import(pathToFileURL(path.join(REPO_ROOT, "src/lib/storefront/orders.ts")).href);
const creditsSvc = await import(pathToFileURL(path.join(REPO_ROOT, "src/lib/services/customer-credits.ts")).href);
const refundsSvc = await import(pathToFileURL(path.join(REPO_ROOT, "src/lib/services/refunds.ts")).href);

async function assertAllJournalsBalanced(businessId) {
  const txns = await prisma.journalTransaction.findMany({
    where: { businessId },
    include: { entries: true },
  });
  for (const jt of txns) {
    const debitSum = jt.entries.reduce((s, l) => s + Math.round(Number(l.debit) * 100), 0);
    const creditSum = jt.entries.reduce((s, l) => s + Math.round(Number(l.credit) * 100), 0);
    assert.equal(
      debitSum,
      creditSum,
      `Unbalanced journal transaction ${jt.id}: debits=${debitSum} credits=${creditSum}`
    );
  }
}

test("Milestone 3 Remediation Live PostgreSQL — Zero-Cost Controls, Cost Coverage, Concurrency, Rollback/Retry & Referrals", async () => {
  const tag = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const ownerId = `usr_m3r_${tag}`;
  const bizId = `biz_m3r_${tag}`;
  const referrerAccId = `acc_m3r_${tag}`;

  try {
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
        name: "M3 Remediation Owner",
        email: `m3r_owner_${tag}@test.local`,
        passwordHash: "synthetic_hash",
        role: "OWNER",
      },
    });
    await prisma.business.create({
      data: { id: bizId, name: `M3 Remediation ${tag}`, ownerId, currency: "GHS" },
    });
    await prisma.user.update({ where: { id: ownerId }, data: { businessId: bizId } });
    await initializeChartOfAccounts(bizId);

    // 1. Products setup (positive cost, confirmed zero cost, unverified historical zero cost)
    const prodPositive = await productsSvc.createProduct({
      businessId: bizId,
      name: `Oud Royale ${tag}`,
      sellingPrice: 350,
      defaultCostPrice: 120,
      isActive: true,
    });
    const prodZeroConfirmed = await productsSvc.createProduct({
      businessId: bizId,
      name: `Promo Mini ${tag}`,
      sellingPrice: 100,
      defaultCostPrice: 0,
      isActive: true,
    });
    const prodZeroHistorical = await productsSvc.createProduct({
      businessId: bizId,
      name: `Legacy NoCost ${tag}`,
      sellingPrice: 300,
      defaultCostPrice: 0,
      isActive: true,
    });
    const prodRetry = await productsSvc.createProduct({
      businessId: bizId,
      name: `Retry Amber ${tag}`,
      sellingPrice: 280,
      defaultCostPrice: 95,
      isActive: true,
    });

    // 2. Reject unconfirmed zero-cost across createProduct (initialStock > 0), createBatch, and updateBatchItem
    await assert.rejects(
      () =>
        productsSvc.createProduct({
          businessId: bizId,
          name: `Rejected Zero Prod ${tag}`,
          sellingPrice: 150,
          defaultCostPrice: 0,
          initialStock: 2,
          isZeroCostConfirmed: false,
        }),
      /explicit owner confirmation/i
    );
    const notCreated = await prisma.product.findFirst({
      where: { businessId: bizId, name: `Rejected Zero Prod ${tag}` },
    });
    assert.equal(notCreated, null, "Unconfirmed zero-cost createProduct must fail before creating product row");

    await assert.rejects(
      () =>
        batchesSvc.createBatch({
          businessId: bizId,
          reference: `BATCH-FAIL-${tag}`,
          purchaseDate: new Date("2026-12-01T10:00:00Z"),
          actorId: ownerId,
          items: [{ productId: prodZeroConfirmed.id, quantityPurchased: 3, unitCost: 0 }],
        }),
      /explicit owner confirmation/i
    );

    const editableBatch = await batchesSvc.createBatch({
      businessId: bizId,
      reference: `BATCH-EDIT-${tag}`,
      purchaseDate: new Date("2026-12-02T10:00:00Z"),
      actorId: ownerId,
      items: [{ productId: prodZeroConfirmed.id, quantityPurchased: 2, unitCost: 50 }],
    });
    const editableLine = editableBatch.batchItems[0];
    await assert.rejects(
      () =>
        batchesSvc.updateBatchItem({
          businessId: bizId,
          batchId: editableBatch.id,
          batchItemId: editableLine.id,
          quantityPurchased: 2,
          unitCost: 0,
          isZeroCostConfirmed: false,
          actorId: ownerId,
        }),
      /explicit owner confirmation/i
    );
    // Confirmed zero-cost via updateBatchItem succeeds + writes audit
    const updatedToZero = await batchesSvc.updateBatchItem({
      businessId: bizId,
      batchId: editableBatch.id,
      batchItemId: editableLine.id,
      quantityPurchased: 2,
      unitCost: 0,
      isZeroCostConfirmed: true,
      zeroCostConfirmationReason: "Vendor waived cost on promotional shipment",
      actorId: ownerId,
    });
    assert.equal(updatedToZero.batchItem.isZeroCostConfirmed, true);

    // 3. Confirmed zero-cost initialStock in createProduct succeeds and records AuditLog
    const prodInitConfirmed = await productsSvc.createProduct({
      businessId: bizId,
      name: `Sample Coffret ${tag}`,
      sellingPrice: 80,
      defaultCostPrice: 0,
      initialStock: 4,
      batchId: editableBatch.id,
      actorId: ownerId,
      isZeroCostConfirmed: true,
      zeroCostConfirmationReason: "Complimentary sample units from supplier",
    });
    const auditZero = await prisma.auditLog.findFirst({
      where: {
        businessId: bizId,
        action: "ZERO_COST_INVENTORY_CONFIRMED",
        entityType: "BATCH_ITEM",
      },
    });
    assert.ok(auditZero, "ZERO_COST_INVENTORY_CONFIRMED audit log must be recorded");
    assert.ok(prodInitConfirmed.id);

    // 4. Seed confirmed zero-cost batch + positive-cost batch + simulated legacy unverified zero-cost batch item
    await batchesSvc.createBatch({
      businessId: bizId,
      reference: `BATCH-MAIN-${tag}`,
      purchaseDate: new Date("2026-12-03T10:00:00Z"),
      actorId: ownerId,
      items: [
        {
          productId: prodZeroConfirmed.id,
          quantityPurchased: 5,
          unitCost: 0,
          isZeroCostConfirmed: true,
          zeroCostConfirmationReason: "Confirmed free gift allocation",
        },
        {
          productId: prodPositive.id,
          quantityPurchased: 10,
          unitCost: 120,
        },
      ],
    });
    const legacyBatch = await prisma.batch.create({
      data: {
        businessId: bizId,
        reference: `BATCH-LEGACY-${tag}`,
        status: "ACTIVE",
        purchaseDate: new Date("2026-12-01T08:00:00Z"),
        purchaseCost: 0,
        totalInvestment: 0,
        batchItems: {
          create: {
            productId: prodZeroHistorical.id,
            quantityPurchased: 2,
            quantityRemaining: 2,
            unitCost: 0,
            totalCost: 0,
            isZeroCostConfirmed: false,
          },
        },
      },
    });
    assert.ok(legacyBatch.id);

    // 5. Create influencer promo codes & test confirmed zero-cost vs unverified zero-cost attribution + reports
    const infConfirmedPromo = await promosSvc.createPromoCode(bizId, ownerId, {
      name: "Confirmed Promo Campaign",
      code: `INFCONF${tag}`.toUpperCase(),
      sourceType: "INFLUENCER",
      influencerName: "Ama Verified",
      discountType: "FIXED_AMOUNT",
      discountValue: 10,
      isUnlimitedUses: true,
    });
    const infUnverifiedPromo = await promosSvc.createPromoCode(bizId, ownerId, {
      name: "Legacy NoCost Campaign",
      code: `INFUNV${tag}`.toUpperCase(),
      sourceType: "INFLUENCER",
      influencerName: "Kofi Legacy",
      discountType: "FIXED_AMOUNT",
      discountValue: 10,
      isUnlimitedUses: true,
    });

    // Place + convert order for confirmed zero-cost item with INFCONF promo
    const confOrderRes = await ordersSvc.createOnlineOrder({
      businessId: bizId,
      customerName: "Abena Conf",
      customerPhone: "0241111111",
      deliveryLocation: "East Legon",
      promoOrReferralCode: infConfirmedPromo.code,
      idempotencyKey: `conf_${tag}`,
      items: [{ productId: prodZeroConfirmed.id, quantity: 1 }],
    });
    const confOrderRow = await prisma.onlineOrder.findUnique({
      where: { orderReference: confOrderRes.order.orderReference },
    });
    await ordersSvc.updateOnlineOrderStatus({
      orderId: confOrderRow.id,
      businessId: bizId,
      actorId: ownerId,
      nextStatus: "CONFIRMED",
    });
    const confConv = await ordersSvc.convertOnlineOrderToSale({
      orderId: confOrderRow.id,
      businessId: bizId,
      actorId: ownerId,
      paymentMethod: "MOBILE_MONEY",
      amountPaid: 90,
    });
    const confSaleItem = await prisma.saleItem.findFirst({ where: { saleId: confConv.sale.id } });
    assert.equal(confSaleItem.isZeroCostConfirmed, true, "SaleItem must inherit isZeroCostConfirmed");

    // Check report BEFORE introducing unverified zero-cost sale: costCoverage must show 100% verified
    const cleanSalesReport = await reportsSvc.getSalesReport(bizId);
    assert.equal(cleanSalesReport.summary.costCoverage.hasUnverifiedZeroCost, false);
    assert.equal(cleanSalesReport.summary.costCoverage.verifiedCostCoveragePercent, 100);
    assert.equal(cleanSalesReport.summary.costCoverage.confirmedZeroCostLineCount, 1);

    // Place + convert order for historical unverified zero-cost item
    const unvOrderRes = await ordersSvc.createOnlineOrder({
      businessId: bizId,
      customerName: "Yaw Legacy",
      customerPhone: "0242222222",
      deliveryLocation: "East Legon",
      promoOrReferralCode: infUnverifiedPromo.code,
      idempotencyKey: `unv_${tag}`,
      items: [{ productId: prodZeroHistorical.id, quantity: 1 }],
    });
    const unvOrderRow = await prisma.onlineOrder.findUnique({
      where: { orderReference: unvOrderRes.order.orderReference },
    });
    await ordersSvc.updateOnlineOrderStatus({
      orderId: unvOrderRow.id,
      businessId: bizId,
      actorId: ownerId,
      nextStatus: "CONFIRMED",
    });
    await ordersSvc.convertOnlineOrderToSale({
      orderId: unvOrderRow.id,
      businessId: bizId,
      actorId: ownerId,
      paymentMethod: "CASH",
      amountPaid: 290,
    });

    // Verify reports & profit summary surface costCoverage warning
    const [salesRep, profitRep, promoRep] = await Promise.all([
      reportsSvc.getSalesReport(bizId),
      profitSvc.getFinancialSummary(bizId),
      promosSvc.listPromosWithAttribution(bizId),
    ]);
    assert.equal(salesRep.summary.costCoverage.hasUnverifiedZeroCost, true);
    assert.equal(salesRep.summary.costCoverage.unverifiedZeroCostSalesCount, 1);
    assert.equal(salesRep.summary.costCoverage.unverifiedZeroCostRevenue, 290);
    assert.equal(salesRep.summary.costCoverage.confirmedZeroCostLineCount, 1);
    assert.equal(profitRep.costCoverage.hasUnverifiedZeroCost, true);
    assert.equal(profitRep.costCoverage.verifiedCostCoveragePercent, 50);

    const confPromoRow = promoRep.promos.find((p) => p.id === infConfirmedPromo.id);
    const unvPromoRow = promoRep.promos.find((p) => p.id === infUnverifiedPromo.id);
    assert.equal(confPromoRow.metrics.profitContribution, 90, "Confirmed zero cost should compute exact profit");
    assert.equal(unvPromoRow.metrics.profitContribution, null, "Unverified zero cost must remain null / unknown");

    // 6. Failed transaction rollback & retry on positive-cost product with 0 stock initially
    const retryOrderRes = await ordersSvc.createOnlineOrder({
      businessId: bizId,
      customerName: "Esi Retry",
      customerPhone: "0243333333",
      deliveryLocation: "East Legon",
      idempotencyKey: `retry_${tag}`,
      items: [{ productId: prodRetry.id, quantity: 2 }],
    }).catch(() => null);
    assert.equal(retryOrderRes, null, "Out-of-stock order creation blocked by catalog stock");

    // Add 2 units at positive cost -> create order -> simulate batch depletion -> conversion fails -> replenish -> retry succeeds
    await batchesSvc.createBatch({
      businessId: bizId,
      reference: `BATCH-RET-${tag}`,
      purchaseDate: new Date("2026-12-04T10:00:00Z"),
      actorId: ownerId,
      items: [{ productId: prodRetry.id, quantityPurchased: 2, unitCost: 95 }],
    });
    const retryOrd = await ordersSvc.createOnlineOrder({
      businessId: bizId,
      customerName: "Esi Retry",
      customerPhone: "0243333333",
      deliveryLocation: "East Legon",
      idempotencyKey: `retry2_${tag}`,
      items: [{ productId: prodRetry.id, quantity: 2 }],
    });
    const retryOrdRow = await prisma.onlineOrder.findUnique({
      where: { orderReference: retryOrd.order.orderReference },
    });
    await ordersSvc.updateOnlineOrderStatus({
      orderId: retryOrdRow.id,
      businessId: bizId,
      actorId: ownerId,
      nextStatus: "CONFIRMED",
    });
    // Temporarily sell 1 unit in store so conversion of 2 fails cleanly
    await salesSvc.createSale({
      businessId: bizId,
      creatorId: ownerId,
      paymentMethod: "CASH",
      amountPaid: 280,
      items: [{ productId: prodRetry.id, quantity: 1, unitPrice: 280 }],
    });
    await assert.rejects(
      () =>
        ordersSvc.convertOnlineOrderToSale({
          orderId: retryOrdRow.id,
          businessId: bizId,
          actorId: ownerId,
          paymentMethod: "MOBILE_MONEY",
          amountPaid: 560,
        }),
      /Insufficient stock/i
    );
    const ordStillConfirmed = await prisma.onlineOrder.findUnique({ where: { id: retryOrdRow.id } });
    assert.equal(ordStillConfirmed.convertedSaleId, null, "Failed TX must roll back cleanly");
    assert.equal(ordStillConfirmed.status, "CONFIRMED");

    // Replenish 2 units and retry
    await batchesSvc.createBatch({
      businessId: bizId,
      reference: `BATCH-RET2-${tag}`,
      purchaseDate: new Date("2026-12-05T10:00:00Z"),
      actorId: ownerId,
      items: [{ productId: prodRetry.id, quantityPurchased: 2, unitCost: 95 }],
    });
    const retryConv = await ordersSvc.convertOnlineOrderToSale({
      orderId: retryOrdRow.id,
      businessId: bizId,
      actorId: ownerId,
      paymentMethod: "MOBILE_MONEY",
      amountPaid: 560,
    });
    assert.equal(retryConv.alreadyConverted, false);
    assert.equal(Number(retryConv.sale.totalCost), 190);

    // 7. Concurrent conversion test + Referral issuance & full-refund reversal on positive-cost product
    const referrerCust = await prisma.customer.create({
      data: {
        businessId: bizId,
        name: "Nana Referrer",
        phone: "0557000001",
      },
    });
    await prisma.storefrontCustomerAccount.create({
      data: {
        id: referrerAccId,
        businessId: bizId,
        name: "Nana Referrer",
        phone: "0557000001",
        normalizedPhone: "233557000001",
        passwordHash: "synthetic",
      },
    });
    await referralsSvc.updateReferralProgramSettings(bizId, ownerId, {
      isActive: true,
      rewardType: "FIXED_CREDIT",
      referrerRewardAmount: 30,
      friendDiscountType: "FIXED_AMOUNT",
      friendDiscountAmount: 25,
      eligibilityRule: "FIRST_PAID_ORDER",
      isUnlimitedUsesPerCode: false,
      maxUsesPerCode: 5,
    });
    const refCodeRow = await referralsSvc.getOrCreateCustomerReferralCode({
      businessId: bizId,
      accountId: referrerAccId,
      customerId: referrerCust.id,
      customerName: "Nana Referrer",
    });

    const refOrder = await ordersSvc.createOnlineOrder({
      businessId: bizId,
      customerName: "Kweku Friend",
      customerPhone: "0558888888",
      deliveryLocation: "East Legon",
      promoOrReferralCode: refCodeRow.code,
      idempotencyKey: `conc_ref_${tag}`,
      items: [{ productId: prodPositive.id, quantity: 2 }],
    });
    const refOrdRow = await prisma.onlineOrder.findUnique({
      where: { orderReference: refOrder.order.orderReference },
    });
    await ordersSvc.updateOnlineOrderStatus({
      orderId: refOrdRow.id,
      businessId: bizId,
      actorId: ownerId,
      nextStatus: "CONFIRMED",
    });

    // Fire 2 concurrent convertOnlineOrderToSale calls for the exact same order
    const [c1, c2] = await Promise.all([
      ordersSvc.convertOnlineOrderToSale({
        orderId: refOrdRow.id,
        businessId: bizId,
        actorId: ownerId,
        paymentMethod: "MOBILE_MONEY",
        amountPaid: 675,
      }),
      ordersSvc.convertOnlineOrderToSale({
        orderId: refOrdRow.id,
        businessId: bizId,
        actorId: ownerId,
        paymentMethod: "MOBILE_MONEY",
        amountPaid: 675,
      }),
    ]);
    assert.equal(c1.sale.id, c2.sale.id, "Concurrent conversions must yield identical single Sale ID");

    const matchingSales = await prisma.sale.findMany({
      where: { businessId: bizId, notes: { contains: `[idemp:online-order-${refOrdRow.id}]` } },
    });
    assert.equal(matchingSales.length, 1, "Concurrent conversion must create strictly 1 Sale row");

    const rewardEntries = await prisma.customerCreditEntry.findMany({
      where: { businessId: bizId, customerId: referrerCust.id, type: "REFERRAL_REWARD" },
    });
    assert.equal(rewardEntries.length, 1, "Concurrent conversion must issue strictly 1 REFERRAL_REWARD");
    assert.equal(Number(rewardEntries[0].amount), 30);

    // FIFO stock verification: 10 initial - 2 sold = 8 remaining
    const posBatchItem = await prisma.batchItem.findFirst({
      where: { productId: prodPositive.id, batch: { businessId: bizId } },
    });
    assert.equal(posBatchItem.quantityRemaining, 8, "FIFO must deduct exact 2 units once");

    // Full refund reverses referral reward cleanly
    const saleItemsForRef = await prisma.saleItem.findMany({ where: { saleId: c1.sale.id } });
    await refundsSvc.createSaleRefund({
      businessId: bizId,
      saleId: c1.sale.id,
      userId: ownerId,
      reason: "Customer return for full refund verification",
      refundMethod: "CASH",
      items: saleItemsForRef.map((si) => ({
        saleItemId: si.id,
        quantity: si.quantity,
        returnCondition: "RESALABLE",
      })),
    });

    const balAfterRefund = await creditsSvc.getCustomerCreditBalance(bizId, referrerCust.id);
    assert.equal(balAfterRefund.balance, 0, "Full refund must reverse referral credit back to 0");

    // Verify deferred failure logging inside createSale preserves committed Sale & sibling notifications
    const deferredLogs = [];
    const queuedDeferred = [];
    let notifyCompleted = false;
    const defSale = await salesSvc.createSale(
      {
        businessId: bizId,
        creatorId: ownerId,
        paymentMethod: "CASH",
        amountPaid: 350,
        items: [{ productId: prodPositive.id, quantity: 1, unitPrice: 350 }],
      },
      {
        deferPostCommit: (fn) => queuedDeferred.push(fn),
        notify: async () => {
          notifyCompleted = true;
          return { skipped: false };
        },
        evalInventory: async () => {
          const err = new Error("Simulated inventory transition timeout");
          err.code = "ETIMEDOUT";
          throw err;
        },
        deferredLogger: (msg, payload) => deferredLogs.push({ msg, payload }),
      }
    );
    assert.ok(defSale.id, "Sale must commit cleanly before deferred tasks execute");
    assert.equal(queuedDeferred.length, 1);
    await queuedDeferred[0]();
    assert.equal(notifyCompleted, true, "Sibling notifyFn must still succeed when evalInventory fails");
    assert.equal(deferredLogs.length, 1);
    assert.equal(deferredLogs[0].payload.taskName, "inventory_transition");
    assert.equal(deferredLogs[0].payload.businessId, bizId);
    assert.equal(deferredLogs[0].payload.saleId, defSale.id);
    assert.equal(deferredLogs[0].payload.productId, prodPositive.id);
    assert.equal(deferredLogs[0].payload.errorCode, "ETIMEDOUT");

    // Verify all GL journal transactions across entire tenant are balanced
    await assertAllJournalsBalanced(bizId);
  } finally {
    await prisma.$disconnect();
  }
});
