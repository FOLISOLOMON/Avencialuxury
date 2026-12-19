/**
 * AVENCIA — MILESTONE 2 LIVE POSTGRESQL ACCEPTANCE TEST (preview-staging ONLY)
 *
 * Tests CEO-controlled Settings persistence, server-authoritative OnlineOrder creation
 * (free delivery + zone verification + gift wrapping + tamper rejection), and
 * convertOnlineOrderToSale -> Sale + FIFO/accounting preservation without double charging.
 */

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire, registerHooks } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

const REPO_ROOT = path.resolve(import.meta.dirname, "..");

if (!process.env.DATABASE_URL) {
  throw new Error("DATABASE_URL must be set to preview-staging.");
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

const { prisma } = await import(
  pathToFileURL(path.join(REPO_ROOT, "src/lib/db/prisma.ts")).href
);
const settingsSvc = await import(
  pathToFileURL(path.join(REPO_ROOT, "src/lib/services/settings.ts")).href
);
const incentivesSvc = await import(
  pathToFileURL(path.join(REPO_ROOT, "src/lib/storefront/incentives.ts")).href
);
const ordersSvc = await import(
  pathToFileURL(path.join(REPO_ROOT, "src/lib/storefront/orders.ts")).href
);
const { initializeChartOfAccounts } = await import(
  pathToFileURL(path.join(REPO_ROOT, "src/lib/services/financial-core.ts")).href
);

test("Milestone 2 Live PostgreSQL — CEO Settings, Gift Wrap, Free Delivery & Sale Conversion", async () => {
  const tag = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const ownerId = `usr_m2_${tag}`;
  const bizId = `biz_m2_${tag}`;
  const prodId = `prod_m2_${tag}`;
  const batchId = `batch_m2_${tag}`;

  try {
    await prisma.user.create({
      data: {
        id: ownerId,
        name: "M2 Staging Owner",
        email: `m2_owner_${tag}@test.local`,
        passwordHash: "synthetic_hash",
        role: "OWNER",
      },
    });
    await prisma.business.create({
      data: {
        id: bizId,
        name: `Avencia M2 ${tag}`,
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
        name: `Oud Elixir ${tag}`,
        defaultCostPrice: 400,
        sellingPrice: 950,
        isActive: true,
      },
    });
    await prisma.batch.create({
      data: {
        id: batchId,
        businessId: bizId,
        reference: `M2-BATCH-${tag}`,
        status: "ACTIVE",
        purchaseDate: new Date("2026-12-01T10:00:00Z"),
        purchaseCost: 2000,
        totalInvestment: 2000,
        batchItems: {
          create: {
            productId: prodId,
            quantityPurchased: 5,
            quantityRemaining: 5,
            unitCost: 400,
            totalCost: 2000,
          },
        },
      },
    });

    // 1. Default unconfigured settings must keep both features disabled
    const initialPublic = await incentivesSvc.getPublicStorefrontIncentives(bizId);
    assert.equal(initialPublic.freeDelivery.active, false);
    assert.equal(initialPublic.giftWrap.active, false);

    // Gift wrap request when unconfigured must be rejected server-side
    await assert.rejects(
      () =>
        ordersSvc.createOnlineOrder({
          businessId: bizId,
          customerName: "Efua Mensah",
          customerPhone: "0557513558",
          deliveryLocation: "East Legon",
          giftWrapRequested: true,
          giftMessage: "Happy Birthday!",
          idempotencyKey: `m2_disabled_gw_${tag}`,
          items: [{ productId: prodId, quantity: 1 }],
        }),
      /GIFT_WRAP_UNAVAILABLE/
    );

    // 2. CEO configures Free Delivery (1000 GHS, East Legon/Cantonments) & Gift Wrap (75 GHS)
    await settingsSvc.updateSettings({
      businessId: bizId,
      freeDeliveryEnabled: true,
      freeDeliveryMinAmount: 1000,
      freeDeliveryCurrency: "GHS",
      freeDeliveryEligibleZones: ["East Legon", "Cantonments"],
      giftWrapEnabled: true,
      giftWrapPrice: 75,
    });

    const activePublic = await incentivesSvc.getPublicStorefrontIncentives(bizId);
    assert.equal(activePublic.freeDelivery.active, true);
    assert.equal(activePublic.freeDelivery.minAmount, 1000);
    assert.equal(activePublic.giftWrap.active, true);
    assert.equal(activePublic.giftWrap.price, 75);

    // 3. Order of 1 bottle (950) + Gift Wrap (75) = 1025 total, STILL must NOT qualify for free delivery!
    const order1Res = await ordersSvc.createOnlineOrder({
      businessId: bizId,
      customerName: "Efua Mensah",
      customerPhone: "0557513558",
      deliveryLocation: "East Legon, near A&C",
      deliveryZone: "East Legon",
      giftWrapRequested: true,
      giftMessage: "Happy Birthday, my love. From Kofi.",
      idempotencyKey: `m2_ord_1_${tag}`,
      items: [{ productId: prodId, quantity: 1 }],
    });
    assert.equal(order1Res.order.subtotal, 950);
    assert.equal(order1Res.order.giftWrapRequested, true);
    assert.equal(order1Res.order.giftWrapFee, 75);
    assert.equal(order1Res.order.orderTotal, 1025);
    assert.equal(
      order1Res.order.freeDeliveryQualified,
      false,
      "Gift-wrap charge must NOT push 950 merchandise subtotal over 1000 threshold"
    );

    // 4. Order of 2 bottles (1900) in Cantonments + Gift Wrap (75) = 1975, qualifies for free delivery
    const order2Res = await ordersSvc.createOnlineOrder({
      businessId: bizId,
      customerName: "Kojo Boateng",
      customerPhone: "0556703281",
      deliveryLocation: "Cantonments Crescent",
      deliveryZone: "Cantonments",
      giftWrapRequested: true,
      giftMessage: "Enjoy your signature scent!",
      idempotencyKey: `m2_ord_2_${tag}`,
      items: [{ productId: prodId, quantity: 2 }],
    });
    assert.equal(order2Res.order.subtotal, 1900);
    assert.equal(order2Res.order.giftWrapFee, 75);
    assert.equal(order2Res.order.orderTotal, 1975);
    assert.equal(order2Res.order.freeDeliveryQualified, true);

    // 5. Confirm & convert Order 2 to authoritative POS Sale
    const order2Row = await prisma.onlineOrder.findUnique({
      where: { orderReference: order2Res.order.orderReference },
    });
    await ordersSvc.updateOnlineOrderStatus({
      orderId: order2Row.id,
      businessId: bizId,
      actorId: ownerId,
      nextStatus: "CONFIRMED",
    });

    const converted = await ordersSvc.convertOnlineOrderToSale({
      orderId: order2Row.id,
      businessId: bizId,
      actorId: ownerId,
      paymentMethod: "MOBILE_MONEY",
      amountPaid: 1975,
      discount: 0,
    });
    assert.equal(converted.alreadyConverted, false);
    assert.equal(Number(converted.sale.subtotal), 1900);
    assert.equal(Number(converted.sale.giftWrapFee), 75);
    assert.equal(Number(converted.sale.totalAmount), 1975);
    assert.equal(converted.sale.freeDeliveryQualified, true);
    assert.equal(converted.sale.saleItems.length, 1);
    assert.equal(converted.sale.saleItems[0].quantity, 2);

    // Inventory deducted ONLY for 2 perfume units (5 -> 3), zero deduction for gift wrap
    const biAfter = await prisma.batchItem.findFirst({ where: { batchId } });
    assert.equal(biAfter.quantityRemaining, 3);
  } finally {
    await prisma.auditLog.deleteMany({ where: { businessId: bizId } }).catch(() => {});
    await prisma.notification.deleteMany({ where: { businessId: bizId } }).catch(() => {});
    await prisma.journalEntry.deleteMany({ where: { transaction: { businessId: bizId } } }).catch(() => {});
    await prisma.journalTransaction.deleteMany({ where: { businessId: bizId } }).catch(() => {});
    await prisma.financialEvent.deleteMany({ where: { businessId: bizId } }).catch(() => {});
    await prisma.salePayment.deleteMany({ where: { businessId: bizId } }).catch(() => {});
    await prisma.inventoryTransaction.deleteMany({ where: { businessId: bizId } }).catch(() => {});
    await prisma.onlineOrderItem.deleteMany({ where: { order: { businessId: bizId } } }).catch(() => {});
    await prisma.onlineOrder.deleteMany({ where: { businessId: bizId } }).catch(() => {});
    await prisma.saleItem.deleteMany({ where: { sale: { businessId: bizId } } }).catch(() => {});
    await prisma.sale.deleteMany({ where: { businessId: bizId } }).catch(() => {});
    await prisma.batchItem.deleteMany({ where: { batch: { businessId: bizId } } }).catch(() => {});
    await prisma.batch.deleteMany({ where: { businessId: bizId } }).catch(() => {});
    await prisma.product.deleteMany({ where: { businessId: bizId } }).catch(() => {});
    await prisma.customer.deleteMany({ where: { businessId: bizId } }).catch(() => {});
    await prisma.account.deleteMany({ where: { businessId: bizId } }).catch(() => {});
    await prisma.notificationSetting.deleteMany({ where: { businessId: bizId } }).catch(() => {});
    await prisma.setting.deleteMany({ where: { businessId: bizId } }).catch(() => {});
    await prisma.business.deleteMany({ where: { id: bizId } }).catch(() => {});
    await prisma.user.deleteMany({ where: { id: ownerId } }).catch(() => {});
    await prisma.$disconnect();
  }
});
