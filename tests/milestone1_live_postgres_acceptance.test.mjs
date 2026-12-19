/**
 * AVENCIA — MILESTONE 1 LIVE POSTGRESQL ACCEPTANCE TEST
 *
 * Tests real PrismaClient + PostgreSQL constraints, partial unique indexes,
 * verified buyer review lifecycle, token security, moderation, public Notify-Me
 * waitlist registration, identity conflict isolation, stock arrival matching,
 * manual WhatsApp outreach, and financial/inventory non-interference.
 *
 * Safety: Refuses to run against the production Neon host. Always targets
 * preview-staging (ep-wild-darkness-b5tyl9jt-pooler.c-7.us-east-2.aws.neon.tech)
 * using an isolated synthetic business cleaned up completely in `finally`.
 */

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire, registerHooks } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

const REPO_ROOT = path.resolve(import.meta.dirname, "..");

if (!process.env.DATABASE_URL) {
  throw new Error(
    "DATABASE_URL must be explicitly set to the non-production preview-staging Neon branch before running this acceptance test."
  );
}
const dbHost = new URL(process.env.DATABASE_URL).hostname;
if (dbHost.includes("ep-broad-sky-b5z12jtq")) {
  throw new Error(`SAFETY ABORT: Refusing to run acceptance test against production host ${dbHost}`);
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
const verifiedReviews = await import(
  pathToFileURL(path.join(REPO_ROOT, "src/lib/services/verified-reviews.ts")).href
);
const restockRequests = await import(
  pathToFileURL(path.join(REPO_ROOT, "src/lib/storefront/restock-requests.ts")).href
);
const stockMatching = await import(
  pathToFileURL(path.join(REPO_ROOT, "src/lib/services/stock-matching.ts")).href
);

test("Milestone 1 Live PostgreSQL Acceptance — Verified Reviews + Public Notify-Me Waitlist", async () => {
  const tag = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const ownerId = `usr_m1_${tag}`;
  const bizId = `biz_m1_${tag}`;
  const custEligibleId = `cust_elig_${tag}`;
  const custConflictExistingId = `cust_conf_${tag}`;
  const prodInStockId = `prod_in_${tag}`;
  const prodOut1Id = `prod_out1_${tag}`;
  const prodOut2Id = `prod_out2_${tag}`;
  const batchId = `batch_m1_${tag}`;
  const batchItemId = `bi_m1_${tag}`;

  const saleEligibleId = `sale_elig_${tag}`;
  const salePartialId = `sale_part_${tag}`;
  const saleUnpaidId = `sale_unpaid_${tag}`;
  const saleVoidedId = `sale_void_${tag}`;
  const saleRefundedId = `sale_ref_${tag}`;

  const siEligibleId = `si_elig_${tag}`;
  const siPartialId = `si_part_${tag}`;
  const siUnpaidId = `si_unpaid_${tag}`;
  const siVoidedId = `si_void_${tag}`;
  const siRefundedId = `si_ref_${tag}`;

  try {
    // Seed isolated synthetic business & owner
    await prisma.user.create({
      data: {
        id: ownerId,
        name: "M1 Acceptance Owner",
        email: `m1_owner_${tag}@test.local`,
        passwordHash: "synthetic_hash",
        role: "OWNER",
      },
    });
    await prisma.business.create({
      data: {
        id: bizId,
        name: `Avencia Acceptance ${tag}`,
        ownerId,
        currency: "GHS",
      },
    });
    await prisma.user.update({
      where: { id: ownerId },
      data: { businessId: bizId },
    });

    await prisma.customer.createMany({
      data: [
        {
          id: custEligibleId,
          businessId: bizId,
          name: "Ama Mensah",
          phone: "0556703281",
          email: "ama.private@example.com",
        },
        {
          id: custConflictExistingId,
          businessId: bizId,
          name: "Abena Osei",
          phone: "0557513558",
        },
      ],
    });

    await prisma.product.createMany({
      data: [
        {
          id: prodInStockId,
          businessId: bizId,
          name: `Royal Oud Reserve ${tag}`,
          brand: "Maison Avencia",
          size: "100ml",
          concentration: "Extrait de Parfum",
          defaultCostPrice: 500,
          sellingPrice: 1200,
          isActive: true,
        },
        {
          id: prodOut1Id,
          businessId: bizId,
          name: `Velvet Amber ${tag}`,
          brand: "Maison Avencia",
          size: "100ml",
          concentration: "Eau de Parfum",
          defaultCostPrice: 450,
          sellingPrice: 950,
          isActive: true,
        },
        {
          id: prodOut2Id,
          businessId: bizId,
          name: `Saffron Noir ${tag}`,
          brand: "Maison Avencia",
          size: "50ml",
          concentration: "Eau de Parfum",
          defaultCostPrice: 380,
          sellingPrice: 780,
          isActive: true,
        },
      ],
    });

    await prisma.batch.create({
      data: {
        id: batchId,
        businessId: bizId,
        reference: `BATCH-M1-${tag}`,
        status: "ACTIVE",
        purchaseDate: new Date("2026-12-01T10:00:00Z"),
        purchaseCost: 2500,
        totalInvestment: 2500,
        batchItems: {
          create: {
            id: batchItemId,
            productId: prodInStockId,
            quantityPurchased: 5,
            quantityRemaining: 5,
            unitCost: 500,
            totalCost: 2500,
          },
        },
      },
    });

    // Seed 5 sales: 1 eligible, 4 ineligible (partial, unpaid, voided, fully refunded)
    await prisma.sale.create({
      data: {
        id: saleEligibleId,
        businessId: bizId,
        customerId: custEligibleId,
        creatorId: ownerId,
        subtotal: 1200,
        discount: 0,
        totalAmount: 1200,
        totalCost: 500,
        grossProfit: 700,
        paymentMethod: "MOBILE_MONEY",
        paymentStatus: "PAID",
        amountPaid: 1200,
        balanceDue: 0,
        status: "COMPLETED",
        saleItems: {
          create: {
            id: siEligibleId,
            productId: prodInStockId,
            batchId,
            quantity: 1,
            unitPrice: 1200,
            unitCost: 500,
            revenue: 1200,
            cost: 500,
            profit: 700,
          },
        },
      },
    });

    await prisma.sale.create({
      data: {
        id: salePartialId,
        businessId: bizId,
        customerId: custEligibleId,
        creatorId: ownerId,
        subtotal: 1200,
        discount: 0,
        totalAmount: 1200,
        totalCost: 500,
        grossProfit: 700,
        paymentMethod: "MOBILE_MONEY",
        paymentStatus: "PARTIAL",
        amountPaid: 600,
        balanceDue: 600,
        status: "PARTIAL",
        saleItems: {
          create: {
            id: siPartialId,
            productId: prodInStockId,
            batchId,
            quantity: 1,
            unitPrice: 1200,
            unitCost: 500,
            revenue: 1200,
            cost: 500,
            profit: 700,
          },
        },
      },
    });

    await prisma.sale.create({
      data: {
        id: saleUnpaidId,
        businessId: bizId,
        customerId: custEligibleId,
        creatorId: ownerId,
        subtotal: 1200,
        discount: 0,
        totalAmount: 1200,
        totalCost: 500,
        grossProfit: 700,
        paymentMethod: "CASH",
        paymentStatus: "UNPAID",
        amountPaid: 0,
        balanceDue: 1200,
        status: "UNPAID",
        saleItems: {
          create: {
            id: siUnpaidId,
            productId: prodInStockId,
            batchId,
            quantity: 1,
            unitPrice: 1200,
            unitCost: 500,
            revenue: 1200,
            cost: 500,
            profit: 700,
          },
        },
      },
    });

    await prisma.sale.create({
      data: {
        id: saleVoidedId,
        businessId: bizId,
        customerId: custEligibleId,
        creatorId: ownerId,
        subtotal: 1200,
        discount: 0,
        totalAmount: 1200,
        totalCost: 500,
        grossProfit: 700,
        paymentMethod: "CASH",
        paymentStatus: "PAID",
        amountPaid: 1200,
        balanceDue: 0,
        status: "VOIDED",
        saleItems: {
          create: {
            id: siVoidedId,
            productId: prodInStockId,
            batchId,
            quantity: 1,
            unitPrice: 1200,
            unitCost: 500,
            revenue: 1200,
            cost: 500,
            profit: 700,
          },
        },
      },
    });

    await prisma.sale.create({
      data: {
        id: saleRefundedId,
        businessId: bizId,
        customerId: custEligibleId,
        creatorId: ownerId,
        subtotal: 1200,
        discount: 0,
        totalAmount: 1200,
        totalCost: 500,
        grossProfit: 700,
        paymentMethod: "CASH",
        paymentStatus: "PAID",
        amountPaid: 1200,
        balanceDue: 0,
        status: "COMPLETED",
        saleItems: {
          create: {
            id: siRefundedId,
            productId: prodInStockId,
            batchId,
            quantity: 1,
            unitPrice: 1200,
            unitCost: 500,
            revenue: 1200,
            cost: 500,
            profit: 700,
          },
        },
        refunds: {
          create: {
            businessId: bizId,
            customerId: custEligibleId,
            createdById: ownerId,
            refundNumber: `REF-M1-${tag}`,
            reason: "Acceptance test full refund",
            refundAmount: 1200,
            refundAmountPesewas: BigInt(120000),
            cashRefunded: 1200,
            cashRefundedPesewas: BigInt(120000),
            items: {
              create: {
                saleItemId: siRefundedId,
                productId: prodInStockId,
                batchId,
                quantity: 1,
                allocatedNetUnitPrice: 1200,
                refundAmount: 1200,
                refundAmountPesewas: BigInt(120000),
                returnCondition: "RESALABLE",
                restockedQuantity: 1,
              },
            },
          },
        },
      },
    });

    // =========================================================================
    // PART A: VERIFIED BUYER REVIEWS ACCEPTANCE
    // =========================================================================
    const eligibleList = await verifiedReviews.listEligiblePurchasesForReview(bizId);
    assert.deepEqual(
      eligibleList.map((r) => r.saleItemId),
      [siEligibleId],
      "Only COMPLETED+PAID+unrefunded item should appear in eligible purchases"
    );

    // Reject partial, unpaid, voided, refunded
    for (const badSaleItemId of [siPartialId, siUnpaidId, siVoidedId, siRefundedId]) {
      await assert.rejects(
        () =>
          verifiedReviews.requestVerifiedReview({
            businessId: bizId,
            actorId: ownerId,
            saleItemId: badSaleItemId,
            confirmDeliveryReceived: true,
          }),
        /INELIGIBLE_PURCHASE/
      );
    }

    // Delivery confirmation gate
    await assert.rejects(
      () =>
        verifiedReviews.requestVerifiedReview({
          businessId: bizId,
          actorId: ownerId,
          saleItemId: siEligibleId,
          confirmDeliveryReceived: false,
        }),
      /DELIVERY_CONFIRMATION_REQUIRED/
    );

    // Generate valid review request
    const req1 = await verifiedReviews.requestVerifiedReview({
      businessId: bizId,
      actorId: ownerId,
      saleItemId: siEligibleId,
      confirmDeliveryReceived: true,
      originUrl: "http://localhost:3000",
    });
    assert.ok(req1.whatsappUrl.startsWith("https://wa.me/233556703281?text="));
    const token1 = req1.reviewUrl.split("/review/")[1];
    assert.ok(token1 && token1.length >= 32);

    // Verify raw token is NOT stored in DB
    const dbFb1 = await prisma.customerFeedback.findUnique({ where: { id: req1.feedbackId } });
    assert.ok(dbFb1.reviewTokenHash);
    assert.notEqual(dbFb1.reviewTokenHash, token1);
    assert.ok(dbFb1.deliveryConfirmedAt);

    // Revoke & verify REVOKED state
    await verifiedReviews.revokeVerifiedReviewToken({
      businessId: bizId,
      actorId: ownerId,
      feedbackId: req1.feedbackId,
      reason: "Testing revocation",
    });
    const revokedCtx = await verifiedReviews.getPublicReviewContextByToken(token1);
    assert.equal(revokedCtx.state, "REVOKED");
    await assert.rejects(
      () => verifiedReviews.submitPublicVerifiedReview(token1, { rating: 5 }),
      /REVIEW_LINK_REVOKED/
    );

    // Reissue & verify old token invalid, new token valid
    const reissued = await verifiedReviews.reissueVerifiedReviewToken({
      businessId: bizId,
      actorId: ownerId,
      feedbackId: req1.feedbackId,
      originUrl: "http://localhost:3000",
    });
    const token2 = reissued.reviewUrl.split("/review/")[1];
    assert.notEqual(token2, token1);
    assert.equal((await verifiedReviews.getPublicReviewContextByToken(token1)).state, "INVALID");
    const validCtx = await verifiedReviews.getPublicReviewContextByToken(token2);
    assert.equal(validCtx.state, "VALID");
    assert.equal(validCtx.context.reviewerDisplayName, "Ama M.");
    // Privacy check: no phone, email, or totals
    const ctxSerialized = JSON.stringify(validCtx.context);
    assert.equal(ctxSerialized.includes("0556703281"), false);
    assert.equal(ctxSerialized.includes("ama.private@example.com"), false);
    assert.equal(ctxSerialized.includes("1200"), false);

    // Test expired token handling temporarily, then restore valid expiry
    await prisma.customerFeedback.update({
      where: { id: req1.feedbackId },
      data: { reviewTokenExpiresAt: new Date(Date.now() - 60_000) },
    });
    assert.equal((await verifiedReviews.getPublicReviewContextByToken(token2)).state, "EXPIRED");
    await assert.rejects(
      () => verifiedReviews.submitPublicVerifiedReview(token2, { rating: 5 }),
      /REVIEW_LINK_EXPIRED/
    );
    await prisma.customerFeedback.update({
      where: { id: req1.feedbackId },
      data: { reviewTokenExpiresAt: new Date(Date.now() + 86_400_000) },
    });

    // Submit review
    const submitted = await verifiedReviews.submitPublicVerifiedReview(token2, {
      rating: 5,
      longevity: "OVER_12_HOURS",
      projection: "STRONG",
      comments: "Authentic bottle, lasted past 12 hours!",
    });
    assert.equal(submitted.submitted, true);

    // Duplicate submission prevented
    assert.equal((await verifiedReviews.getPublicReviewContextByToken(token2)).state, "ALREADY_SUBMITTED");
    await assert.rejects(
      () => verifiedReviews.submitPublicVerifiedReview(token2, { rating: 4 }),
      /REVIEW_ALREADY_SUBMITTED/
    );

    // Before approval, zero public reviews
    const beforeApprove = await verifiedReviews.getApprovedProductReviews(prodInStockId, bizId);
    assert.equal(beforeApprove.summary.totalCount, 0);
    assert.equal(verifiedReviews.buildProductReviewJsonLd(beforeApprove.reviews, beforeApprove.summary), null);

    // Approve & verify published review + privacy
    await verifiedReviews.moderateVerifiedReview({
      businessId: bizId,
      actorId: ownerId,
      feedbackId: req1.feedbackId,
      decision: "APPROVE",
    });
    const afterApprove = await verifiedReviews.getApprovedProductReviews(prodInStockId, bizId);
    assert.equal(afterApprove.summary.totalCount, 1);
    assert.equal(afterApprove.summary.averageRating, 5);
    assert.equal(afterApprove.reviews[0].isVerifiedPurchase, true);
    assert.equal(afterApprove.reviews[0].reviewerDisplayName, "Ama M.");

    // Reject & verify hidden without deleting sale
    await verifiedReviews.moderateVerifiedReview({
      businessId: bizId,
      actorId: ownerId,
      feedbackId: req1.feedbackId,
      decision: "REJECT",
      reason: "Test hide",
    });
    const afterReject = await verifiedReviews.getApprovedProductReviews(prodInStockId, bizId);
    assert.equal(afterReject.summary.totalCount, 0);
    const saleStillIntact = await prisma.sale.findUnique({ where: { id: saleEligibleId } });
    assert.ok(saleStillIntact);

    // Re-approve for final metrics check
    await verifiedReviews.moderateVerifiedReview({
      businessId: bizId,
      actorId: ownerId,
      feedbackId: req1.feedbackId,
      decision: "APPROVE",
    });
    const metrics = await verifiedReviews.getVerifiedReviewMetrics(bizId);
    assert.deepEqual(metrics, {
      requestsSent: 1,
      submitted: 1,
      awaitingApproval: 0,
      approved: 1,
      rejected: 0,
      averageApprovedRating: 5,
    });

    // =========================================================================
    // PART B: PUBLIC NOTIFY-ME WAITLIST & STOCK ARRIVAL ACCEPTANCE
    // =========================================================================
    const saleCountBefore = await prisma.sale.count({ where: { businessId: bizId } });
    const journalCountBefore = await prisma.journalEntry.count({
      where: { transaction: { businessId: bizId } },
    });
    const stockBefore = await prisma.batchItem.aggregate({
      where: { batch: { businessId: bizId } },
      _sum: { quantityRemaining: true },
    });

    // Reject in-stock product
    await assert.rejects(
      () =>
        restockRequests.registerPublicRestockInterest({
          businessId: bizId,
          productId: prodInStockId,
          customerName: "Kofi Boateng",
          customerPhone: "0244123456",
          consentAccepted: true,
        }),
      /PRODUCT_IN_STOCK/
    );

    // Register on out-of-stock product 1
    const reg1 = await restockRequests.registerPublicRestockInterest({
      businessId: bizId,
      productId: prodOut1Id,
      customerName: "Kofi Boateng",
      customerPhone: "024 412 3456",
      consentAccepted: true,
    });
    assert.equal(reg1.registered, true);
    assert.equal(reg1.alreadyRegistered, false);

    // Duplicate registration suppressed cleanly
    const reg1Dup = await restockRequests.registerPublicRestockInterest({
      businessId: bizId,
      productId: prodOut1Id,
      customerName: "Kofi Boateng",
      customerPhone: "+233244123456",
      consentAccepted: true,
    });
    assert.equal(reg1Dup.alreadyRegistered, true);

    // Same customer can register for a SECOND out-of-stock product
    const reg2 = await restockRequests.registerPublicRestockInterest({
      businessId: bizId,
      productId: prodOut2Id,
      customerName: "Kofi Boateng",
      customerPhone: "0244123456",
      consentAccepted: true,
    });
    assert.equal(reg2.alreadyRegistered, false);

    // Identity conflict protection: phone belongs to Abena Osei, request uses "Kwaku Mensah"
    const regConflict = await restockRequests.registerPublicRestockInterest({
      businessId: bizId,
      productId: prodOut1Id,
      customerName: "Kwaku Mensah",
      customerPhone: "0557513558",
      consentAccepted: true,
    });
    assert.equal(regConflict.alreadyRegistered, false);

    // Verify existing CRM customer Abena Osei was NOT overwritten or merged
    const abenaAfter = await prisma.customer.findUnique({ where: { id: custConflictExistingId } });
    assert.equal(abenaAfter.name, "Abena Osei");
    assert.equal(abenaAfter.phone, "0557513558");

    // Verify financial & inventory non-interference after waitlist registrations
    assert.equal(await prisma.sale.count({ where: { businessId: bizId } }), saleCountBefore);
    assert.equal(
      await prisma.journalEntry.count({ where: { transaction: { businessId: bizId } } }),
      journalCountBefore
    );
    const stockAfterWaitlist = await prisma.batchItem.aggregate({
      where: { batch: { businessId: bizId } },
      _sum: { quantityRemaining: true },
    });
    assert.equal(stockAfterWaitlist._sum.quantityRemaining, stockBefore._sum.quantityRemaining);

    // Verify grouped waitlist while still out of stock
    const waitlistPre = await restockRequests.getProductGroupedWaitlist(bizId, { status: "ACTIVE" });
    const out1GroupPre = waitlistPre.find((g) => g.productId === prodOut1Id);
    assert.ok(out1GroupPre);
    assert.equal(out1GroupPre.interestedCount, 2);
    assert.equal(out1GroupPre.isInStock, false);
    assert.equal(out1GroupPre.customers.every((c) => c.manualWhatsAppUrl === null), true);
    const conflictRow = out1GroupPre.customers.find((c) => c.customerName === "Kwaku Mensah");
    assert.ok(conflictRow.identityConflictNote);
    assert.equal(conflictRow.whatsappNumber, "055 751 3558");

    // False stock arrival check: arrival event while stock is 0 must be SKIPPED with 0 matches
    const fakeArrival = await stockMatching.recordAndProcessStockArrival({
      businessId: bizId,
      sourceType: "BATCH_ITEM_ADD",
      sourceId: `fake_${tag}`,
      productId: prodOut1Id,
      quantityReceived: 3,
      idempotencyKey: `M1_FAKE_ARR_${tag}`,
    });
    assert.equal(fakeArrival.event.status, "SKIPPED");
    assert.equal(fakeArrival.matchCount, 0);

    // Genuine restock: add 4 units to ACTIVE batch for prodOut1Id
    const restockBi = await prisma.batchItem.create({
      data: {
        batchId,
        productId: prodOut1Id,
        quantityPurchased: 4,
        quantityRemaining: 4,
        unitCost: 450,
        totalCost: 1800,
      },
    });
    const realArrival = await stockMatching.recordAndProcessStockArrival({
      businessId: bizId,
      sourceType: "BATCH_ITEM_ADD",
      sourceId: restockBi.id,
      productId: prodOut1Id,
      batchId,
      quantityReceived: 4,
      idempotencyKey: `M1_REAL_ARR_${tag}`,
    });
    assert.equal(realArrival.event.status, "PROCESSED");
    assert.equal(realArrival.matchCount, 2);

    // Duplicate arrival idempotency check
    const realArrivalDup = await stockMatching.recordAndProcessStockArrival({
      businessId: bizId,
      sourceType: "BATCH_ITEM_ADD",
      sourceId: restockBi.id,
      productId: prodOut1Id,
      batchId,
      quantityReceived: 4,
      idempotencyKey: `M1_REAL_ARR_${tag}`,
    });
    assert.equal(realArrivalDup.idempotentReplay, true);

    // Open WhatsApp manually for the conflict-isolated lead (verifies requestedPhone fallback!)
    const matches = await stockMatching.listCustomerStockMatches(bizId, { productId: prodOut1Id });
    assert.equal(matches.length, 2);
    const conflictMatch = matches.find((m) => m.customer.name === "Kwaku Mensah");
    assert.ok(conflictMatch);

    const waOpenRes = await stockMatching.recordMatchWhatsAppOpen({
      businessId: bizId,
      matchId: conflictMatch.id,
      actorId: ownerId,
      preparedMessage: `Hello Kwaku, ${prodOut1Id} is back in stock!`,
    });
    assert.ok(waOpenRes.whatsappUrl.startsWith("https://wa.me/233557513558?text="));
    assert.equal(waOpenRes.whatsAppLog.status, "QUEUED");

    await stockMatching.updateMatchContactStatus({
      businessId: bizId,
      matchId: conflictMatch.id,
      actorId: ownerId,
      status: "MARKED_CONTACTED",
      note: "Sent via manual WhatsApp",
    });

    const waitlistPost = await restockRequests.getProductGroupedWaitlist(bizId, { status: "ACTIVE" });
    const out1GroupPost = waitlistPost.find((g) => g.productId === prodOut1Id);
    assert.equal(out1GroupPost.isInStock, true);
    assert.equal(out1GroupPost.availableQuantity, 4);
    assert.equal(out1GroupPost.contactedCount, 1);
  } finally {
    // Full cleanup of isolated synthetic business & records
    await prisma.auditLog.deleteMany({ where: { businessId: bizId } }).catch(() => {});
    await prisma.notification.deleteMany({ where: { businessId: bizId } }).catch(() => {});
    await prisma.whatsAppLog.deleteMany({ where: { businessId: bizId } }).catch(() => {});
    await prisma.customerMatchContactLog.deleteMany({ where: { businessId: bizId } }).catch(() => {});
    await prisma.customerStockMatch.deleteMany({ where: { businessId: bizId } }).catch(() => {});
    await prisma.stockArrivalEvent.deleteMany({ where: { businessId: bizId } }).catch(() => {});
    await prisma.customerInterestedProduct.deleteMany({ where: { businessId: bizId } }).catch(() => {});
    await prisma.customerFeedback.deleteMany({ where: { businessId: bizId } }).catch(() => {});
    await prisma.saleRefundItem.deleteMany({ where: { refund: { businessId: bizId } } }).catch(() => {});
    await prisma.saleRefund.deleteMany({ where: { businessId: bizId } }).catch(() => {});
    await prisma.saleItem.deleteMany({ where: { sale: { businessId: bizId } } }).catch(() => {});
    await prisma.sale.deleteMany({ where: { businessId: bizId } }).catch(() => {});
    await prisma.batchItem.deleteMany({ where: { batch: { businessId: bizId } } }).catch(() => {});
    await prisma.batch.deleteMany({ where: { businessId: bizId } }).catch(() => {});
    await prisma.product.deleteMany({ where: { businessId: bizId } }).catch(() => {});
    await prisma.customer.deleteMany({ where: { businessId: bizId } }).catch(() => {});
    await prisma.business.deleteMany({ where: { id: bizId } }).catch(() => {});
    await prisma.user.deleteMany({ where: { id: ownerId } }).catch(() => {});
    await prisma.$disconnect();
  }
});
