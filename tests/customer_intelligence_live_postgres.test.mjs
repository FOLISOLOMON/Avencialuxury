/**
 * AVENCIA — STAGE 5 LIVE POSTGRESQL INTEGRATION TEST
 *
 * Tests real PrismaClient + PostgreSQL constraints, partial unique indexes,
 * Customer Intelligence service, Stock Matching service, Reconciliation,
 * WhatsApp handoff logging, and strict multi-tenant isolation against the
 * non-production .env PostgreSQL database using isolated synthetic businesses
 * that are cleaned up completely in `finally`.
 */

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire, registerHooks } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

const REPO_ROOT = path.resolve(import.meta.dirname, "..");

// Load .env if DATABASE_URL is not already in process.env
if (!process.env.DATABASE_URL) {
  const envPath = path.join(REPO_ROOT, ".env");
  if (fs.existsSync(envPath)) {
    for (const line of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const idx = trimmed.indexOf("=");
      if (idx === -1) continue;
      const key = trimmed.slice(0, idx).trim();
      const val = trimmed.slice(idx + 1).trim().replace(/^["']|["']$/g, "");
      if (!process.env[key]) process.env[key] = val;
    }
  }
}

const require = createRequire(import.meta.url);
const ts = require("D:/Projects/Avencia Project/node_modules/typescript");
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

const { PrismaClient } = require(PRISMA_CLIENT_ENTRY);
const prisma = new PrismaClient();

const { createCustomerIntelligenceService } = await import(
  pathToFileURL(path.join(REPO_ROOT, "src/lib/services/customer-intelligence-core.ts")).href
);
const { createStockMatchingService } = await import(
  pathToFileURL(path.join(REPO_ROOT, "src/lib/services/stock-matching-core.ts")).href
);
const { cleanPhoneForWhatsApp, getNewStockMatchWhatsAppUrl } = await import(
  pathToFileURL(path.join(REPO_ROOT, "src/lib/mobile/whatsapp.ts")).href
);
const { createNotification } = await import(
  pathToFileURL(path.join(REPO_ROOT, "src/lib/services/notifications.ts")).href
);

test("Stage 5 Live PostgreSQL — End-to-End Customer Intelligence, Matching, Partial Unique Index & WhatsApp Logging", async () => {
  const tag = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const ownerAId = `usr_ci_s5_a_${tag}`;
  const ownerBId = `usr_ci_s5_b_${tag}`;
  const bizAId = `biz_ci_s5_a_${tag}`;
  const bizBId = `biz_ci_s5_b_${tag}`;

  const ciService = createCustomerIntelligenceService({
    db: prisma,
    audit: async (entry) => {
      await prisma.auditLog.create({
        data: {
          businessId: entry.businessId,
          userId: entry.userId || null,
          action: entry.action,
          entityType: entry.entityType,
          entityId: entry.entityId || null,
          details: entry.details || undefined,
        },
      });
    },
  });

  const matchService = createStockMatchingService({
    db: prisma,
    notify: createNotification,
    recomputeDerived: ciService.recomputeCustomerDerivedPreferences,
    cleanPhone: cleanPhoneForWhatsApp,
    buildMatchWhatsAppUrl: getNewStockMatchWhatsAppUrl,
    audit: async (entry) => {
      await prisma.auditLog.create({
        data: {
          businessId: entry.businessId,
          userId: entry.userId || null,
          action: entry.action,
          entityType: entry.entityType,
          entityId: entry.entityId || null,
          details: entry.details || undefined,
        },
      });
    },
  });

  try {
    // 1. Provision isolated synthetic businesses & owners
    await prisma.user.create({
      data: {
        id: ownerAId,
        name: "Stage5 Owner A",
        email: `owner_a_${tag}@test.local`,
        passwordHash: "synthetic_hash",
        role: "OWNER",
      },
    });
    await prisma.user.create({
      data: {
        id: ownerBId,
        name: "Stage5 Owner B",
        email: `owner_b_${tag}@test.local`,
        passwordHash: "synthetic_hash",
        role: "OWNER",
      },
    });

    await prisma.business.create({
      data: {
        id: bizAId,
        name: "Avencia Stage5 Test A",
        ownerId: ownerAId,
      },
    });
    await prisma.business.create({
      data: {
        id: bizBId,
        name: "Avencia Stage5 Test B",
        ownerId: ownerBId,
      },
    });

    // 2. Create customers (one with profile/consent, one without profile, one in tenant B)
    const custOptedIn = await prisma.customer.create({
      data: {
        businessId: bizAId,
        name: "Ama Mensah",
        phone: "0554663443",
        email: "ama@test.local",
      },
    });
    const custWishlistOnly = await prisma.customer.create({
      data: {
        businessId: bizAId,
        name: "Kofi Boateng",
        phone: "0241112233",
      },
    });
    const custTenantB = await prisma.customer.create({
      data: {
        businessId: bizBId,
        name: "Tenant B Client",
        phone: "0200000000",
      },
    });

    // 3. Create products & active batch stock
    const prodFull = await prisma.product.create({
      data: {
        businessId: bizAId,
        name: "Dior Sauvage Elixir",
        brand: "Dior",
        category: "Perfumes",
        size: "60ml",
        fragranceFamily: "Woody Spicy",
        fragranceNotes: ["Lavender", "Nutmeg", "Sandalwood"],
        concentration: "Elixir",
        occasionTags: ["Evening", "Date Night"],
        imageUrl: "https://cdn.example.com/sauvage.jpg",
        sellingPrice: 1200,
        defaultCostPrice: 800,
      },
    });
    const prodTenantB = await prisma.product.create({
      data: {
        businessId: bizBId,
        name: "Dior Sauvage Elixir",
        brand: "Dior",
        sellingPrice: 1200,
        defaultCostPrice: 800,
      },
    });

    const batchA = await prisma.batch.create({
      data: {
        businessId: bizAId,
        reference: `S5-BATCH-${tag}`,
        purchaseDate: new Date(),
        status: "ACTIVE",
        purchaseCost: 8000,
        totalInvestment: 8000,
        batchItems: {
          create: [
            {
              productId: prodFull.id,
              quantityPurchased: 10,
              quantityRemaining: 10,
              unitCost: 800,
              totalCost: 8000,
            },
          ],
        },
      },
    });

    // 4. Profile retrieval before profile row exists defaults consent=false
    const initialProfile = await ciService.getCustomerIntelligenceProfile(bizAId, custOptedIn.id);
    assert.equal(initialProfile.consent.generalNewStockConsent, false);

    // 5. Update manual preferences & consent
    await ciService.upsertManualPreferences({
      businessId: bizAId,
      customerId: custOptedIn.id,
      actorId: ownerAId,
      manualPreferredBrands: ["Dior", "Creed"],
      manualFragranceFamilies: ["Woody Spicy"],
      manualFragranceNotes: ["Sandalwood"],
      manualOccasions: ["Date Night"],
      budgetMin: 500,
      budgetMax: 1500,
      staffNotes: "Loves warm woody scents",
    });

    await ciService.updateGeneralConsent({
      businessId: bizAId,
      customerId: custOptedIn.id,
      actorId: ownerAId,
      generalNewStockConsent: true,
      generalConsentNotes: "Opted in at boutique",
    });

    // 6. Interested product lifecycle + live PostgreSQL partial unique index verification
    const int1 = await ciService.addCustomerInterest({
      businessId: bizAId,
      customerId: custWishlistOnly.id,
      productId: prodFull.id,
      actorId: ownerAId,
      priority: "HIGH",
      source: "CUSTOMER_REQUEST",
      notifyOnRestock: true,
      notes: "First restock request",
    });
    assert.equal(int1.notifyOnRestock, true);

    // Verify product-specific notifyOnRestock did NOT enable generalNewStockConsent
    const wishlistProfile = await ciService.getCustomerIntelligenceProfile(bizAId, custWishlistOnly.id);
    assert.equal(wishlistProfile.consent.generalNewStockConsent, false);

    // Direct Prisma raw insert must ALSO be blocked by PostgreSQL partial unique index CustomerInterestedProduct_active_unique_idx
    await assert.rejects(
      () =>
        prisma.customerInterestedProduct.create({
          data: {
            businessId: bizAId,
            customerId: custWishlistOnly.id,
            productId: prodFull.id,
            status: "ACTIVE",
          },
        }),
      (err) => err?.code === "P2002" || /unique/i.test(String(err?.message || ""))
    );

    // Fulfill, repeat, cancel, repeat -> all 3 rows preserved in PostgreSQL
    await ciService.updateCustomerInterest({
      id: int1.id,
      businessId: bizAId,
      actorId: ownerAId,
      status: "FULFILLED",
    });
    const int2 = await ciService.addCustomerInterest({
      businessId: bizAId,
      customerId: custWishlistOnly.id,
      productId: prodFull.id,
      actorId: ownerAId,
      notifyOnRestock: true,
      notes: "Second request after purchase",
    });
    await ciService.updateCustomerInterest({
      id: int2.id,
      businessId: bizAId,
      actorId: ownerAId,
      status: "CANCELLED",
      cancelReason: "Travelled",
    });
    const int3 = await ciService.addCustomerInterest({
      businessId: bizAId,
      customerId: custWishlistOnly.id,
      productId: prodFull.id,
      actorId: ownerAId,
      priority: "HIGH",
      notifyOnRestock: true,
      notes: "Third active request",
    });
    assert.equal(int3.status, "ACTIVE");
    const intHistory = await ciService.listCustomerInterests(bizAId, {
      customerId: custWishlistOnly.id,
      productId: prodFull.id,
      status: "ALL",
    });
    assert.equal(intHistory.length, 3);

    // 7. Purchase-derived recomputation across COMPLETED, UNPAID, VOIDED, and partial SaleRefund
    const saleCompleted = await prisma.sale.create({
      data: {
        businessId: bizAId,
        customerId: custOptedIn.id,
        creatorId: ownerAId,
        subtotal: 2400,
        discount: 0,
        totalAmount: 2400,
        totalCost: 1600,
        grossProfit: 800,
        status: "COMPLETED",
        paymentStatus: "PAID",
        amountPaid: 2400,
        balanceDue: 0,
        saleItems: {
          create: [
            {
              productId: prodFull.id,
              batchId: batchA.id,
              quantity: 2,
              unitPrice: 1200,
              unitCost: 800,
              revenue: 2400,
              cost: 1600,
              profit: 800,
            },
          ],
        },
      },
      include: { saleItems: true },
    });

    await prisma.sale.create({
      data: {
        businessId: bizAId,
        customerId: custOptedIn.id,
        creatorId: ownerAId,
        subtotal: 1200,
        discount: 0,
        totalAmount: 1200,
        totalCost: 800,
        grossProfit: 400,
        status: "UNPAID",
        paymentStatus: "UNPAID",
        amountPaid: 0,
        balanceDue: 1200,
        saleItems: {
          create: [
            {
              productId: prodFull.id,
              batchId: batchA.id,
              quantity: 1,
              unitPrice: 1200,
              unitCost: 800,
              revenue: 1200,
              cost: 800,
              profit: 400,
            },
          ],
        },
      },
    });

    await prisma.sale.create({
      data: {
        businessId: bizAId,
        customerId: custOptedIn.id,
        creatorId: ownerAId,
        subtotal: 3600,
        discount: 0,
        totalAmount: 3600,
        totalCost: 2400,
        grossProfit: 1200,
        status: "VOIDED",
        paymentStatus: "PAID",
        amountPaid: 3600,
        balanceDue: 0,
        saleItems: {
          create: [
            {
              productId: prodFull.id,
              batchId: batchA.id,
              quantity: 3,
              unitPrice: 1200,
              unitCost: 800,
              revenue: 3600,
              cost: 2400,
              profit: 1200,
            },
          ],
        },
      },
    });

    // Partial refund of 1 unit from saleCompleted
    await prisma.saleRefund.create({
      data: {
        businessId: bizAId,
        saleId: saleCompleted.id,
        customerId: custOptedIn.id,
        createdById: ownerAId,
        refundNumber: `REF-S5-${tag}`,
        reason: "Customer changed mind on 1 bottle",
        refundMethod: "CASH",
        refundAmount: 1200,
        refundAmountPesewas: 120000n,
        cashRefunded: 1200,
        cashRefundedPesewas: 120000n,
        items: {
          create: [
            {
              saleItemId: saleCompleted.saleItems[0].id,
              productId: prodFull.id,
              batchId: batchA.id,
              quantity: 1,
              allocatedNetUnitPrice: 1200,
              refundAmount: 1200,
              refundAmountPesewas: 120000n,
              returnCondition: "RESALABLE",
              restockedQuantity: 1,
            },
          ],
        },
      },
    });

    const derived = await ciService.recomputeCustomerDerivedPreferences(bizAId, custOptedIn.id);
    // 2 (COMPLETED) - 1 (REFUND) + 1 (UNPAID) = 2 net units; VOIDED (3 units) excluded
    assert.equal(derived.derivedValidOrderCount, 2);
    assert.equal(derived.derivedNetUnitsCount, 2);

    // Manual prefs & consent remained untouched
    const reloadedProfile = await ciService.getCustomerIntelligenceProfile(bizAId, custOptedIn.id);
    assert.deepEqual(reloadedProfile.manualPreferences.preferredBrands, ["Dior", "Creed"]);
    assert.equal(reloadedProfile.consent.generalNewStockConsent, true);

    // 8. Stock arrival event + idempotency + repeat arrival + tenant isolation
    const arrKey1 = `BATCH_CREATE:${batchA.id}:${prodFull.id}`;
    const arr1 = await matchService.recordAndProcessStockArrival({
      businessId: bizAId,
      sourceType: "BATCH_CREATE",
      sourceId: batchA.id,
      productId: prodFull.id,
      batchId: batchA.id,
      quantityReceived: 10,
      idempotencyKey: arrKey1,
    });
    assert.equal(arr1.processed, true);
    assert.equal(arr1.matchCount, 2);

    const arr1Replay = await matchService.recordAndProcessStockArrival({
      businessId: bizAId,
      sourceType: "BATCH_CREATE",
      sourceId: batchA.id,
      productId: prodFull.id,
      batchId: batchA.id,
      quantityReceived: 10,
      idempotencyKey: arrKey1,
    });
    assert.equal(arr1Replay.idempotentReplay, true);

    // Second genuine arrival refreshes opportunities
    const arr2 = await matchService.recordAndProcessStockArrival({
      businessId: bizAId,
      sourceType: "BATCH_ITEM_ADD",
      sourceId: batchA.id,
      productId: prodFull.id,
      batchId: batchA.id,
      quantityReceived: 4,
      idempotencyKey: `BATCH_ITEM_ADD:${batchA.id}:${prodFull.id}:second_${tag}`,
    });
    assert.equal(arr2.processed, true);
    assert.equal(arr2.matchCount, 2);

    const activeMatches = await matchService.listCustomerStockMatches(bizAId, {
      includeSuperseded: false,
    });
    assert.equal(activeMatches.length, 2);
    assert.ok(activeMatches.every((m) => m.arrivalSequence === 2));

    // 9. Reconciliation recovers missing PURCHASE txn and skips Batch quantity correction txn
    const missedTxn = await prisma.inventoryTransaction.create({
      data: {
        businessId: bizAId,
        productId: prodFull.id,
        batchId: batchA.id,
        type: "PURCHASE",
        quantity: 3,
        referenceId: `rcpt_missed_${tag}`,
        note: "Goods receipt #RCPT-S5",
      },
    });
    await prisma.inventoryTransaction.create({
      data: {
        businessId: bizAId,
        productId: prodFull.id,
        batchId: batchA.id,
        type: "PURCHASE",
        quantity: 2,
        referenceId: batchA.id,
        note: "Batch quantity corrected from 10 to 12",
      },
    });

    const recon = await matchService.reconcileMissingStockArrivalEvents(bizAId, {
      lookbackHours: 1,
    });
    assert.equal(recon.createdEvents, 1);
    const recoveredEvent = await prisma.stockArrivalEvent.findFirst({
      where: { businessId: bizAId, idempotencyKey: `RECONCILED_PURCHASE:${missedTxn.id}` },
    });
    assert.ok(recoveredEvent);
    assert.equal(recoveredEvent.status, "PROCESSED");

    // 10. Manual WhatsApp handoff & contact status lifecycle
    const targetMatch = activeMatches.find((m) => m.customerId === custOptedIn.id);
    assert.ok(targetMatch);

    const waOpen = await matchService.recordMatchWhatsAppOpen({
      businessId: bizAId,
      matchId: targetMatch.id,
      actorId: ownerAId,
      preparedMessage: "Hello Ama Mensah! Dior Sauvage Elixir is back in stock.",
    });
    assert.equal(waOpen.whatsAppLog.status, "QUEUED");
    assert.equal(waOpen.whatsAppLog.messageType, "NEW_STOCK_MATCH");
    assert.equal(waOpen.whatsAppLog.phone, "233554663443");
    assert.equal(waOpen.match.contactStatus, "WHATSAPP_OPENED");
    assert.ok(waOpen.whatsappUrl.startsWith("https://wa.me/233554663443?text="));

    await matchService.updateMatchContactStatus({
      businessId: bizAId,
      matchId: targetMatch.id,
      status: "MARKED_CONTACTED",
      note: "Sent via WhatsApp desktop",
      actorId: ownerAId,
    });
    await matchService.updateMatchContactStatus({
      businessId: bizAId,
      matchId: targetMatch.id,
      status: "PURCHASED",
      note: "Reserved & paid",
      actorId: ownerAId,
    });

    const history = await matchService.listMatchContactHistory(bizAId, {
      matchId: targetMatch.id,
    });
    assert.equal(history.length, 3);
    assert.equal(history[0].newStatus, "PURCHASED");

    // 11. Cross-tenant isolation verification
    await assert.rejects(
      () => ciService.getCustomerIntelligenceProfile(bizAId, custTenantB.id),
      /CUSTOMER_NOT_FOUND/
    );
    await assert.rejects(
      () =>
        ciService.addCustomerInterest({
          businessId: bizAId,
          customerId: custOptedIn.id,
          productId: prodTenantB.id,
        }),
      /PRODUCT_NOT_FOUND/
    );
    await assert.rejects(
      () =>
        matchService.recordMatchWhatsAppOpen({
          businessId: bizBId,
          matchId: targetMatch.id,
          preparedMessage: "Cross-tenant attempt",
        }),
      /MATCH_NOT_FOUND/
    );

    const ovB = await matchService.getCustomerIntelligenceOverview(bizBId);
    assert.equal(ovB.kpis.pendingMatchesCount, 0);
  } finally {
    // Clean up ONLY the isolated synthetic test data (historical records remain untouched)
    await prisma.saleRefund.deleteMany({ where: { businessId: { in: [bizAId, bizBId] } } }).catch(() => {});
    await prisma.sale.deleteMany({ where: { businessId: { in: [bizAId, bizBId] } } }).catch(() => {});
    await prisma.batch.deleteMany({ where: { businessId: { in: [bizAId, bizBId] } } }).catch(() => {});
    await prisma.business.deleteMany({ where: { id: { in: [bizAId, bizBId] } } }).catch(() => {});
    await prisma.user.deleteMany({ where: { id: { in: [ownerAId, ownerBId] } } }).catch(() => {});
    await prisma.$disconnect();
  }
});
