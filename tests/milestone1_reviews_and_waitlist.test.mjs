import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import {
  REVIEW_TOKEN_TTL_DAYS,
  isSaleItemEligibleForVerifiedReview,
  formatReviewerDisplayName,
  generateReviewToken,
  hashReviewToken,
  evaluateReviewTokenState,
  validateReviewSubmissionInput,
  summarizeApprovedProductReviews,
  buildProductReviewJsonLd,
  buildReviewRequestWhatsAppUrl,
} from "../src/lib/services/verified-reviews-core.ts";
import {
  validateRestockRegistrationInput,
  resolveWaitlistCustomerStrategy,
  isDuplicateActiveWaitlistEntry,
} from "../src/lib/storefront/restock-requests-core.ts";
import { normalizeGhanaPhone } from "../src/lib/connect/contact.ts";
import { areCustomerNamesCompatible } from "../src/lib/storefront/order-core.ts";
import { evaluateCustomerProductMatch } from "../src/lib/services/stock-matching-core.ts";
import { isStorefrontPublicPath } from "../src/lib/storefront/routes.ts";
import { filterAndSortStorefrontProducts } from "../src/lib/storefront/catalog-core.ts";

const ROOT = process.cwd();

describe("Milestone 1 — Verified Buyer Reviews & Public Notify-Me Waitlist", () => {
  describe("1. Verified Review Purchase Eligibility", () => {
    it("allows only completed, fully paid, linked, net-unrefunded sale items", () => {
      const ok = isSaleItemEligibleForVerifiedReview({
        saleStatus: "COMPLETED",
        paymentStatus: "PAID",
        balanceDue: 0,
        hasCustomer: true,
        quantity: 2,
        refundedQuantity: 1,
      });
      assert.equal(ok.eligible, true);
      assert.equal(ok.netQuantity, 1);
    });

    it("rejects partial-payment, unpaid, voided, fully refunded, and unlinked purchases", () => {
      assert.equal(
        isSaleItemEligibleForVerifiedReview({
          saleStatus: "PARTIAL",
          paymentStatus: "PARTIAL",
          balanceDue: 250,
          hasCustomer: true,
          quantity: 1,
          refundedQuantity: 0,
        }).eligible,
        false
      );

      assert.equal(
        isSaleItemEligibleForVerifiedReview({
          saleStatus: "COMPLETED",
          paymentStatus: "UNPAID",
          balanceDue: 500,
          hasCustomer: true,
          quantity: 1,
          refundedQuantity: 0,
        }).eligible,
        false
      );

      assert.equal(
        isSaleItemEligibleForVerifiedReview({
          saleStatus: "VOIDED",
          paymentStatus: "PAID",
          balanceDue: 0,
          hasCustomer: true,
          quantity: 1,
          refundedQuantity: 0,
        }).eligible,
        false
      );

      assert.equal(
        isSaleItemEligibleForVerifiedReview({
          saleStatus: "COMPLETED",
          paymentStatus: "PAID",
          balanceDue: 0,
          hasCustomer: true,
          quantity: 1,
          refundedQuantity: 1,
        }).eligible,
        false
      );

      assert.equal(
        isSaleItemEligibleForVerifiedReview({
          saleStatus: "COMPLETED",
          paymentStatus: "PAID",
          balanceDue: 0,
          hasCustomer: false,
          quantity: 1,
          refundedQuantity: 0,
        }).eligible,
        false
      );
    });
  });

  describe("2. Review Token Security, 30-Day Expiry, Revocation & Privacy", () => {
    it("generates 256-bit random tokens, SHA-256 hashes, and 30-day expiry", () => {
      const now = new Date("2026-12-18T10:00:00Z");
      const t1 = generateReviewToken(now);
      const t2 = generateReviewToken(now);

      assert.notEqual(t1.rawToken, t2.rawToken);
      assert.notEqual(t1.tokenHash, t1.rawToken);
      assert.equal(hashReviewToken(t1.rawToken), t1.tokenHash);
      assert.equal(t1.tokenHash.length, 64);

      const expectedDays = (t1.expiresAt.getTime() - now.getTime()) / (24 * 60 * 60 * 1000);
      assert.equal(expectedDays, REVIEW_TOKEN_TTL_DAYS);
      assert.equal(REVIEW_TOKEN_TTL_DAYS, 30);
    });

    it("evaluates VALID, ALREADY_SUBMITTED, REVOKED, EXPIRED, and INVALID states accurately", () => {
      const now = new Date("2026-12-18T10:00:00Z");
      const future = new Date("2027-01-10T10:00:00Z");
      const past = new Date("2026-12-01T10:00:00Z");

      assert.equal(
        evaluateReviewTokenState({
          exists: true,
          isVerifiedPurchase: true,
          reviewStatus: "REQUESTED",
          reviewTokenExpiresAt: future,
          reviewTokenRevokedAt: null,
          now,
        }),
        "VALID"
      );

      assert.equal(
        evaluateReviewTokenState({
          exists: true,
          isVerifiedPurchase: true,
          reviewStatus: "SUBMITTED",
          reviewTokenExpiresAt: future,
          now,
        }),
        "ALREADY_SUBMITTED"
      );

      assert.equal(
        evaluateReviewTokenState({
          exists: true,
          isVerifiedPurchase: true,
          reviewStatus: "REQUESTED",
          reviewTokenExpiresAt: future,
          reviewTokenRevokedAt: now,
          now,
        }),
        "REVOKED"
      );

      assert.equal(
        evaluateReviewTokenState({
          exists: true,
          isVerifiedPurchase: true,
          reviewStatus: "REQUESTED",
          reviewTokenExpiresAt: past,
          now,
        }),
        "EXPIRED"
      );

      assert.equal(evaluateReviewTokenState({ exists: false, now }), "INVALID");
    });

    it("formats privacy-safe reviewer display names without phone or surname exposure", () => {
      assert.equal(formatReviewerDisplayName("Ama Mensah"), "Ama M.");
      assert.equal(formatReviewerDisplayName("Kwame"), "Kwame");
      assert.equal(formatReviewerDisplayName("  "), "Avencia Client");
    });

    it("builds manual WhatsApp review request links using normalized Ghana phone", () => {
      const url = buildReviewRequestWhatsAppUrl({
        customerName: "Ama Mensah",
        customerPhone: "0556703281",
        productName: "Lattafa Khamrah",
        reviewUrl: "https://avencialuxury.vercel.app/review/abc123",
      });
      assert.ok(url.startsWith("https://wa.me/233556703281?text="));
      assert.ok(decodeURIComponent(url).includes("https://avencialuxury.vercel.app/review/abc123"));
    });
  });

  describe("3. Review Validation, Summary & Real-Only JSON-LD", () => {
    it("allows optional longevity, projection, and comments while enforcing rating 1-5", () => {
      const minimal = validateReviewSubmissionInput({ rating: 5 });
      assert.equal(minimal.rating, 5);
      assert.equal(minimal.longevity, null);
      assert.equal(minimal.projection, null);
      assert.equal(minimal.comments, "");

      const full = validateReviewSubmissionInput({
        rating: 4,
        longevity: "HOURS_8_TO_12",
        projection: "STRONG",
        comments: "  Lasts all day on clothing.\u0007  ",
      });
      assert.equal(full.longevity, "HOURS_8_TO_12");
      assert.equal(full.projection, "STRONG");
      assert.equal(full.comments, "Lasts all day on clothing.");

      assert.throws(() => validateReviewSubmissionInput({ rating: 0 }));
      assert.throws(() => validateReviewSubmissionInput({ rating: 6 }));
      assert.throws(() => validateReviewSubmissionInput({ rating: 4.5 }));
    });

    it("returns null JSON-LD when zero approved reviews exist (never fabricates ratings)", () => {
      const emptySummary = summarizeApprovedProductReviews([]);
      assert.equal(emptySummary.totalCount, 0);
      assert.equal(emptySummary.averageRating, null);
      assert.equal(buildProductReviewJsonLd([], emptySummary), null);
    });

    it("computes real summary & JSON-LD from approved reviews only", () => {
      const reviews = [
        {
          id: "rev_1",
          reviewerDisplayName: "Ama M.",
          rating: 5,
          longevity: "OVER_12_HOURS",
          projection: "STRONG",
          comments: "Authentic and long lasting.",
          isVerifiedPurchase: true,
          submittedAt: "2026-12-18T09:00:00.000Z",
        },
        {
          id: "rev_2",
          reviewerDisplayName: "Kojo A.",
          rating: 4,
          longevity: "HOURS_8_TO_12",
          projection: "MODERATE",
          comments: "",
          isVerifiedPurchase: true,
          submittedAt: "2026-12-17T09:00:00.000Z",
        },
      ];
      const summary = summarizeApprovedProductReviews(reviews);
      assert.equal(summary.totalCount, 2);
      assert.equal(summary.averageRating, 4.5);

      const ld = buildProductReviewJsonLd(reviews, summary);
      assert.ok(ld);
      assert.equal(ld.aggregateRating.ratingValue, "4.5");
      assert.equal(ld.aggregateRating.reviewCount, 2);
      assert.equal(ld.review.length, 2);
    });
  });

  describe("4. Public Notify-Me Waitlist, Deduplication & Stock Matching", () => {
    it("validates Ghana WhatsApp numbers and requires consent", () => {
      const ok = validateRestockRegistrationInput(
        {
          productId: "prod_1",
          customerName: "Efua Boateng",
          customerPhone: "055 751 3558",
          consentAccepted: true,
        },
        normalizeGhanaPhone
      );
      assert.equal(ok.normalizedPhone.waDigits, "233557513558");
      assert.equal(ok.normalizedPhone.display, "055 751 3558");

      assert.throws(() =>
        validateRestockRegistrationInput(
          {
            productId: "prod_1",
            customerName: "Efua Boateng",
            customerPhone: "055 751 3558",
            consentAccepted: false,
          },
          normalizeGhanaPhone
        )
      );

      assert.throws(() =>
        validateRestockRegistrationInput(
          {
            productId: "prod_1",
            customerName: "Efua Boateng",
            customerPhone: "0111234567",
            consentAccepted: true,
          },
          normalizeGhanaPhone
        )
      );
    });

    it("never silently merges conflicting phone/name identities", () => {
      const samePerson = resolveWaitlistCustomerStrategy({
        matchedCustomer: { id: "cust_1", name: "Ama Mensah" },
        submittedName: "Ama M.",
        formattedPhone: "055 751 3558",
        namesCompatibleFn: areCustomerNamesCompatible,
      });
      assert.equal(samePerson.action, "USE_EXISTING");

      const conflict = resolveWaitlistCustomerStrategy({
        matchedCustomer: { id: "cust_1", name: "Ama Mensah" },
        submittedName: "Kwaku Boateng",
        formattedPhone: "055 751 3558",
        namesCompatibleFn: areCustomerNamesCompatible,
      });
      assert.equal(conflict.action, "CREATE_ISOLATED_CONFLICT");
      assert.ok(conflict.identityConflictNote.includes("Ama Mensah"));
      assert.ok(conflict.identityConflictNote.includes("Kwaku Boateng"));

      assert.equal(
        isDuplicateActiveWaitlistEntry({ existingByCustomerId: false, existingByPhone: true }),
        true
      );
    });

    it("generates Tier-1 stock arrival match for public Notify-Me waitlist even without general consent", () => {
      const match = evaluateCustomerProductMatch({
        product: {
          id: "prod_oud",
          businessId: "biz_1",
          name: "Oud Royal",
          isActive: true,
        },
        customer: {
          id: "cust_waitlist",
          businessId: "biz_1",
          name: "Efua Boateng",
          isActive: true,
        },
        profile: { generalNewStockConsent: false },
        activeInterest: {
          id: "int_1",
          productId: "prod_oud",
          status: "ACTIVE",
          priority: "NORMAL",
          notifyOnRestock: true,
        },
      });
      assert.ok(match);
      assert.equal(match.priorityTier, 1);
      assert.equal(match.matchReasons[0].code, "EXACT_PRODUCT_REQUEST");
    });
  });

  describe("5. Route Isolation, Default /shop Behavior & Guardrails", () => {
    it("allows /review/* as a public storefront path and bypasses service worker caching", () => {
      assert.equal(isStorefrontPublicPath("/review/sample-token-123"), true);
      const swSrc = fs.readFileSync(path.join(ROOT, "public/sw.js"), "utf-8");
      assert.match(swSrc, /"\/review"/);
    });

    it("hides out-of-stock products on /shop by default while revealing them when toggled on", () => {
      const products = [
        {
          id: "p1",
          slug: "in-stock--p1",
          name: "In Stock Perfume",
          fragranceNotes: [],
          occasionTags: [],
          sellingPrice: 500,
          currency: "GHS",
          availableQuantity: 4,
          availabilityStatus: "IN_STOCK",
          createdAt: "2026-12-01T00:00:00.000Z",
        },
        {
          id: "p2",
          slug: "sold-out--p2",
          name: "Sold Out Perfume",
          fragranceNotes: [],
          occasionTags: [],
          sellingPrice: 650,
          currency: "GHS",
          availableQuantity: 0,
          availabilityStatus: "OUT_OF_STOCK",
          createdAt: "2026-12-02T00:00:00.000Z",
        },
      ];

      const defaultVisible = filterAndSortStorefrontProducts(products, {});
      assert.deepEqual(defaultVisible.map((p) => p.id), ["p1"]);

      const withSoldOut = filterAndSortStorefrontProducts(products, { includeOutOfStock: true });
      assert.deepEqual(withSoldOut.map((p) => p.id).sort(), ["p1", "p2"]);

      const shopClientSrc = fs.readFileSync(
        path.join(ROOT, "src/components/storefront/ShopCatalogClient.tsx"),
        "utf-8"
      );
      assert.match(shopClientSrc, /useState\(false\)/);
      assert.match(shopClientSrc, /Show Sold-Out Fragrances/);
    });

    it("enforces delivery confirmation in verified-reviews service and API route", () => {
      const reqRouteSrc = fs.readFileSync(
        path.join(ROOT, "src/app/api/feedback/verified-reviews/request/route.ts"),
        "utf-8"
      );
      assert.match(reqRouteSrc, /confirmDeliveryReceived:\s*z\.literal\(true/);
    });
  });
});
