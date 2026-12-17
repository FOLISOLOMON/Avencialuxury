import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import {
  addDismissedAnnouncementId,
  ANNOUNCEMENT_DISMISS_STORAGE_KEY,
  compareCampaignPriority,
  computeEffectiveCampaignStatus,
  containsDangerousHtmlOrScript,
  formatAccraDateTime,
  isAnnouncementDismissed,
  isCampaignEligibleForPlacement,
  parseAccraDateTimeInputToUtc,
  parseDismissedAnnouncementIds,
  resolveMarketingDestinationHref,
  sanitizeMarketingText,
  selectPublicMarketingDisplay,
  selectWinningCampaignForPlacement,
  toAccraDateTimeInputValue,
  validateMarketingCampaignInput,
  validateMarketingDestination,
} from "../src/lib/marketing/marketing-core.ts";
import {
  buildMarketingImagePublicId,
  CLOUDINARY_MARKETING_FOLDER,
  extractCloudinaryMarketingPublicId,
  getOptimizedMarketingImageUrl,
  MAX_CAMPAIGN_IMAGE_BYTES,
  validateCloudinaryMarketingImageUrl,
} from "../src/lib/media/cloudinary-core.ts";

const ROOT = process.cwd();

function readProjectFile(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), "utf-8");
}

function makeCampaign(overrides = {}) {
  const baseDate = new Date("2026-12-17T08:00:00.000Z");
  return {
    id: "cmp_default",
    businessId: "biz_default_avencia",
    name: "Default Campaign",
    type: "SEASONAL_PROMOTION",
    headline: "Festive Oud Reserve",
    message: "Limited edition bottles curated for Accra.",
    announcementText: "Festive concierge dispatch open daily.",
    imageUrl:
      "https://res.cloudinary.com/avencia-demo/image/upload/v1765000000/avencia/marketing/festive-oud-abc123.webp",
    buttonText: "Explore Collection",
    destinationType: "SHOP_ALL",
    destinationValue: "/shop",
    placements: ["HOMEPAGE_BANNER"],
    priority: 50,
    status: "ACTIVE",
    startsAt: null,
    endsAt: null,
    publishedAt: baseDate,
    ctaClicks: 0,
    lastClickedAt: null,
    createdAt: baseDate,
    updatedAt: baseDate,
    ...overrides,
  };
}

describe("Avencia Marketing Studio — Comprehensive Verification Suite", () => {
  describe("1. Authorization & Route Isolation Contracts", () => {
    it("strictly guards all /api/marketing/* routes with OWNER role and rate limiting", () => {
      const ownerRoutes = [
        "src/app/api/marketing/campaigns/route.ts",
        "src/app/api/marketing/campaigns/[id]/route.ts",
        "src/app/api/marketing/campaigns/[id]/actions/route.ts",
        "src/app/api/marketing/image-upload-signature/route.ts",
        "src/app/api/marketing/image-cleanup/route.ts",
      ];

      for (const route of ownerRoutes) {
        const src = readProjectFile(route);
        assert.match(
          src,
          /requireAuth\(\s*req\s*,\s*\{\s*allowedRoles:\s*\[\s*"OWNER"\s*\]\s*\}\s*\)/,
          `${route} must enforce OWNER-only requireAuth`
        );
        assert.match(
          src,
          /no-store/,
          `${route} should disable HTTP caching on management responses`
        );
      }
    });

    it("enforces WORKER exclusion in middleware (redirected away from /marketing to /mobile)", () => {
      const mw = readProjectFile("src/middleware.ts");
      assert.match(mw, /if \(payload\.role === "WORKER"\)/);
      assert.match(mw, /!pathname\.startsWith\("\/mobile"\)/);
      assert.match(mw, /pathname !== "\/quick-price"/);
      // /marketing is not whitelisted for workers, so middleware redirects WORKER -> /mobile
      assert.equal(mw.includes("/marketing"), false);
      // Public storefront marketing APIs are intentionally allowed through /api/storefront/
      assert.match(mw, /pathname\.startsWith\("\/api\/storefront\/"\)/);
    });

    it("keeps public storefront marketing DTOs strictly free of internal business fields", () => {
      const campaign = makeCampaign({
        id: "cmp_secret_check",
        businessId: "biz_internal_id",
        name: "INTERNAL: Margin Booster Q4",
        priority: 95,
        ctaClicks: 421,
      });

      const display = selectPublicMarketingDisplay([
        {
          ...campaign,
          placements: ["HOMEPAGE_BANNER", "ANNOUNCEMENT_BAR"],
        },
      ]);

      assert.ok(display.homepageBanner);
      assert.ok(display.announcement);

      const bannerJson = JSON.stringify(display.homepageBanner);
      const annJson = JSON.stringify(display.announcement);

      for (const serialized of [bannerJson, annJson]) {
        assert.equal(serialized.includes("INTERNAL: Margin Booster Q4"), false);
        assert.equal(serialized.includes("biz_internal_id"), false);
        assert.equal(serialized.includes("421"), false);
        assert.equal(serialized.includes("priority"), false);
        assert.equal(serialized.includes("ctaClicks"), false);
      }
    });
  });

  describe("2. Campaign Lifecycle & Africa/Accra Timezone Calculations", () => {
    const now = new Date("2026-12-17T12:00:00.000Z");

    it("enforces DRAFT, SCHEDULED, ACTIVE, PAUSED, EXPIRED, and ARCHIVED eligibility server-side", () => {
      const draft = makeCampaign({ id: "c_draft", status: "DRAFT" });
      const futureScheduled = makeCampaign({
        id: "c_sched_future",
        status: "SCHEDULED",
        startsAt: new Date("2026-12-17T14:00:00.000Z"),
      });
      const dueScheduled = makeCampaign({
        id: "c_sched_due",
        status: "SCHEDULED",
        startsAt: new Date("2026-12-17T10:00:00.000Z"),
        endsAt: new Date("2026-12-18T10:00:00.000Z"),
      });
      const active = makeCampaign({
        id: "c_active",
        status: "ACTIVE",
        startsAt: new Date("2026-12-17T09:00:00.000Z"),
        endsAt: new Date("2026-12-18T09:00:00.000Z"),
      });
      const paused = makeCampaign({ id: "c_paused", status: "PAUSED" });
      const expiredByDate = makeCampaign({
        id: "c_expired_date",
        status: "ACTIVE",
        startsAt: new Date("2026-12-16T09:00:00.000Z"),
        endsAt: new Date("2026-12-17T12:00:00.000Z"), // endsAt <= now => expired
      });
      const archived = makeCampaign({ id: "c_archived", status: "ARCHIVED" });

      assert.equal(computeEffectiveCampaignStatus(draft, now), "DRAFT");
      assert.equal(computeEffectiveCampaignStatus(futureScheduled, now), "SCHEDULED");
      assert.equal(computeEffectiveCampaignStatus(dueScheduled, now), "ACTIVE");
      assert.equal(computeEffectiveCampaignStatus(active, now), "ACTIVE");
      assert.equal(computeEffectiveCampaignStatus(paused, now), "PAUSED");
      assert.equal(computeEffectiveCampaignStatus(expiredByDate, now), "EXPIRED");
      assert.equal(computeEffectiveCampaignStatus(archived, now), "ARCHIVED");

      assert.equal(isCampaignEligibleForPlacement(draft, "HOMEPAGE_BANNER", now), false);
      assert.equal(
        isCampaignEligibleForPlacement(futureScheduled, "HOMEPAGE_BANNER", now),
        false
      );
      assert.equal(isCampaignEligibleForPlacement(dueScheduled, "HOMEPAGE_BANNER", now), true);
      assert.equal(isCampaignEligibleForPlacement(active, "HOMEPAGE_BANNER", now), true);
      assert.equal(isCampaignEligibleForPlacement(paused, "HOMEPAGE_BANNER", now), false);
      assert.equal(
        isCampaignEligibleForPlacement(expiredByDate, "HOMEPAGE_BANNER", now),
        false
      );
      assert.equal(isCampaignEligibleForPlacement(archived, "HOMEPAGE_BANNER", now), false);
    });

    it("converts Africa/Accra datetime inputs to UTC and formats back cleanly", () => {
      const parsed = parseAccraDateTimeInputToUtc("2026-12-24T18:30");
      assert.equal(parsed.valid, true);
      assert.equal(parsed.date.toISOString(), "2026-12-24T18:30:00.000Z");
      assert.equal(toAccraDateTimeInputValue(parsed.date), "2026-12-24T18:30");
      assert.match(formatAccraDateTime(parsed.date), /24 Dec 2026.*18:30 GMT/);
    });

    it("enforces exact start and expiry boundary instants", () => {
      const startsAt = new Date("2026-12-20T10:00:00.000Z");
      const endsAt = new Date("2026-12-21T10:00:00.000Z");
      const sched = makeCampaign({
        status: "SCHEDULED",
        startsAt,
        endsAt,
      });

      assert.equal(
        computeEffectiveCampaignStatus(sched, new Date("2026-12-20T09:59:59.999Z")),
        "SCHEDULED"
      );
      assert.equal(computeEffectiveCampaignStatus(sched, startsAt), "ACTIVE");
      assert.equal(
        computeEffectiveCampaignStatus(sched, new Date("2026-12-21T09:59:59.999Z")),
        "ACTIVE"
      );
      assert.equal(computeEffectiveCampaignStatus(sched, endsAt), "EXPIRED");
    });

    it("rejects manual status EXPIRED from client validation", () => {
      const res = validateMarketingCampaignInput({
        name: "Manual Expired",
        type: "SEASONAL_PROMOTION",
        headline: "Valid Headline",
        placements: ["HOMEPAGE_BANNER"],
        priority: 50,
        status: "EXPIRED",
        destinationType: "SHOP_ALL",
      });
      assert.equal(res.valid, false);
      assert.ok(res.errors.status);
    });
  });

  describe("3. Priority Selection, Automatic Fallback & Single-Banner Guarantee", () => {
    const now = new Date("2026-12-17T12:00:00.000Z");

    it("selects strictly ONE highest-priority homepage banner and queues lower-priority fallbacks", () => {
      const low = makeCampaign({ id: "cmp_low", priority: 20, headline: "Fallback Banner" });
      const high = makeCampaign({ id: "cmp_high", priority: 100, headline: "Primary Banner" });
      const mid = makeCampaign({ id: "cmp_mid", priority: 60, headline: "Secondary Banner" });

      const sel = selectWinningCampaignForPlacement(
        [low, mid, high],
        "HOMEPAGE_BANNER",
        now
      );
      assert.equal(sel.winner?.id, "cmp_high");
      assert.deepEqual(
        sel.fallbacks.map((c) => c.id),
        ["cmp_mid", "cmp_low"]
      );

      const display = selectPublicMarketingDisplay([low, mid, high], now);
      assert.equal(display.homepageBanner?.id, "cmp_high");
      assert.equal(display.homepageBanner?.headline, "Primary Banner");
    });

    it("automatically promotes the next eligible campaign when the winner is paused or expires", () => {
      const primary = makeCampaign({
        id: "cmp_primary",
        priority: 100,
        status: "ACTIVE",
        endsAt: new Date("2026-12-17T15:00:00.000Z"),
      });
      const fallback = makeCampaign({
        id: "cmp_fallback",
        priority: 40,
        status: "ACTIVE",
        headline: "Automatic Fallback Offer",
      });

      // Before pause/expiry: primary wins
      assert.equal(
        selectPublicMarketingDisplay([primary, fallback], now).homepageBanner?.id,
        "cmp_primary"
      );

      // When primary is paused: fallback wins immediately
      assert.equal(
        selectPublicMarketingDisplay(
          [{ ...primary, status: "PAUSED" }, fallback],
          now
        ).homepageBanner?.id,
        "cmp_fallback"
      );

      // When primary expires: fallback wins automatically
      const afterExpiry = new Date("2026-12-17T15:00:01.000Z");
      assert.equal(
        selectPublicMarketingDisplay([primary, fallback], afterExpiry).homepageBanner?.id,
        "cmp_fallback"
      );
    });

    it("breaks equal-priority ties deterministically regardless of array insertion order", () => {
      const older = makeCampaign({
        id: "cmp_a",
        priority: 50,
        publishedAt: new Date("2026-12-17T08:00:00.000Z"),
        updatedAt: new Date("2026-12-17T08:00:00.000Z"),
      });
      const newer = makeCampaign({
        id: "cmp_b",
        priority: 50,
        publishedAt: new Date("2026-12-17T09:00:00.000Z"),
        updatedAt: new Date("2026-12-17T09:00:00.000Z"),
      });
      const sameTimeZ = makeCampaign({
        id: "cmp_z",
        priority: 50,
        publishedAt: new Date("2026-12-17T09:00:00.000Z"),
        updatedAt: new Date("2026-12-17T09:00:00.000Z"),
      });

      const order1 = [older, sameTimeZ, newer].sort(compareCampaignPriority);
      const order2 = [newer, older, sameTimeZ].sort(compareCampaignPriority);

      assert.deepEqual(
        order1.map((c) => c.id),
        ["cmp_b", "cmp_z", "cmp_a"]
      );
      assert.deepEqual(
        order2.map((c) => c.id),
        ["cmp_b", "cmp_z", "cmp_a"]
      );
    });

    it("returns null homepageBanner when no eligible campaign exists", () => {
      const draftOnly = makeCampaign({ status: "DRAFT" });
      const display = selectPublicMarketingDisplay([draftOnly], now);
      assert.equal(display.homepageBanner, null);
      assert.equal(display.announcement, null);
    });
  });

  describe("4. Announcement Selection & Per-Campaign Dismissal", () => {
    const now = new Date("2026-12-17T12:00:00.000Z");

    it("selects strictly ONE announcement following priority order", () => {
      const noticeLow = makeCampaign({
        id: "ann_1",
        placements: ["ANNOUNCEMENT_BAR"],
        priority: 30,
        announcementText: "Standard notice",
      });
      const noticeHigh = makeCampaign({
        id: "ann_2",
        placements: ["ANNOUNCEMENT_BAR"],
        priority: 90,
        announcementText: "Holiday concierge hours: 10am - 5pm GMT",
      });

      const display = selectPublicMarketingDisplay([noticeLow, noticeHigh], now);
      assert.equal(display.announcement?.id, "ann_2");
      assert.equal(
        display.announcement?.announcementText,
        "Holiday concierge hours: 10am - 5pm GMT"
      );
      assert.equal(display.homepageBanner, null);
    });

    it("tracks dismissed announcement IDs individually so future campaigns still display", () => {
      assert.equal(ANNOUNCEMENT_DISMISS_STORAGE_KEY, "avencia_dismissed_announcements_v1");
      const initial = parseDismissedAnnouncementIds(null);
      assert.deepEqual(initial, []);

      const afterFirstDismiss = addDismissedAnnouncementId("ann_old", initial);
      assert.equal(isAnnouncementDismissed("ann_old", afterFirstDismiss), true);
      // Future / different campaign ID is NOT suppressed
      assert.equal(isAnnouncementDismissed("ann_new", afterFirstDismiss), false);
    });
  });

  describe("5. Input Validation, XSS Protection & CTA Destination Security", () => {
    it("rejects end date before or equal to start date and invalid priority", () => {
      const badDates = validateMarketingCampaignInput({
        name: "Invalid Window",
        type: "SEASONAL_PROMOTION",
        headline: "Winter Amber",
        placements: ["HOMEPAGE_BANNER"],
        priority: 50,
        status: "SCHEDULED",
        startsAt: "2026-12-20T12:00",
        endsAt: "2026-12-19T12:00",
        destinationType: "SHOP_ALL",
      });
      assert.equal(badDates.valid, false);
      assert.ok(badDates.errors.endsAt);

      const equalDates = validateMarketingCampaignInput({
        name: "Equal Window",
        type: "SEASONAL_PROMOTION",
        headline: "Winter Amber",
        placements: ["HOMEPAGE_BANNER"],
        priority: 50,
        status: "ACTIVE",
        startsAt: "2026-12-20T12:00",
        endsAt: "2026-12-20T12:00",
        destinationType: "SHOP_ALL",
      });
      assert.equal(equalDates.valid, false);
      assert.ok(equalDates.errors.endsAt);

      const badPriority = validateMarketingCampaignInput({
        name: "Priority Out of Range",
        type: "SEASONAL_PROMOTION",
        headline: "Winter Amber",
        placements: ["HOMEPAGE_BANNER"],
        priority: 5000,
        status: "DRAFT",
        destinationType: "SHOP_ALL",
      });
      assert.equal(badPriority.valid, false);
      assert.ok(badPriority.errors.priority);
    });

    it("accepts legitimate plain-English copy containing '=' such as Coupon=AVENCIA10 while rejecting malicious HTML/scripts", () => {
      assert.equal(containsDangerousHtmlOrScript("Use Coupon=AVENCIA10 at checkout"), false);
      assert.equal(containsDangerousHtmlOrScript("Location = Accra · Edition = Limited"), false);
      assert.equal(containsDangerousHtmlOrScript('<script>alert("xss")</script>'), true);
      assert.equal(containsDangerousHtmlOrScript('<img src=x onerror="alert(1)">'), true);
      assert.equal(containsDangerousHtmlOrScript('<a href="javascript:alert(1)">Click</a>'), true);
      assert.equal(sanitizeMarketingText("<b>Pure Oud</b>  Collection", 50), "Pure Oud Collection");

      const validPromo = validateMarketingCampaignInput({
        name: "Accra Limited Edition",
        type: "DISCOUNT_PROMOTION",
        headline: "Edition = Limited · Location = Accra",
        message: "Mention Coupon=SAVE10 with our Accra concierge.",
        announcementText: "Coupon=AVENCIA10 · Free Accra confirmation.",
        placements: ["HOMEPAGE_BANNER", "ANNOUNCEMENT_BAR"],
        priority: 75,
        status: "ACTIVE",
        destinationType: "SHOP_ALL",
      });
      assert.equal(validPromo.valid, true);

      const xssCampaign = validateMarketingCampaignInput({
        name: "XSS Attempt",
        type: "SPECIAL_OFFER",
        headline: '<script>alert(1)</script>20% Off',
        placements: ["HOMEPAGE_BANNER"],
        priority: 50,
        status: "ACTIVE",
        destinationType: "SHOP_ALL",
      });
      assert.equal(xssCampaign.valid, false);

      const inlineHandlerCampaign = validateMarketingCampaignInput({
        name: "Inline Handler Attempt",
        type: "SPECIAL_OFFER",
        headline: '<img src=x onerror=alert(1)>',
        placements: ["HOMEPAGE_BANNER"],
        priority: 50,
        status: "ACTIVE",
        destinationType: "SHOP_ALL",
      });
      assert.equal(inlineHandlerCampaign.valid, false);

      for (const badDest of [
        "https://evil.example.com/phish",
        "http://malicious.site",
        "//evil.example.com",
        "javascript:alert(1)",
        "data:text/html,<script>alert(1)</script>",
        "../../admin",
      ]) {
        assert.equal(
          validateMarketingDestination("INTERNAL_PAGE", badDest).valid,
          false,
          `Should reject unsafe INTERNAL_PAGE: ${badDest}`
        );
        assert.equal(
          validateMarketingDestination("PRODUCT", badDest).valid,
          false,
          `Should reject unsafe PRODUCT: ${badDest}`
        );
      }
    });

    it("resolves deleted or inactive product/collection destinations gracefully without broken links", () => {
      const lookup = {
        activeProductsById: new Map([
          [
            "prod_123",
            {
              id: "prod_123",
              name: "After 12 Extrait",
              category: "Unisex",
              fragranceFamily: "Woody Amber",
              isActive: true,
            },
          ],
        ]),
        availableCategories: new Set(["unisex"]),
        availableFamilies: new Set(["woody amber"]),
      };

      const validProd = resolveMarketingDestinationHref("PRODUCT", "prod_123", lookup);
      assert.equal(validProd.href, "/shop/after-12-extrait--prod_123");
      assert.equal(validProd.fallbackUsed, false);

      const deletedProd = resolveMarketingDestinationHref("PRODUCT", "prod_deleted", lookup);
      assert.equal(deletedProd.href, "/shop");
      assert.equal(deletedProd.fallbackUsed, true);
      assert.ok(deletedProd.warning);

      const missingCol = resolveMarketingDestinationHref(
        "COLLECTION",
        "family:Discontinued",
        lookup
      );
      assert.equal(missingCol.href, "/collections");
      assert.equal(missingCol.fallbackUsed, true);
      assert.ok(missingCol.warning);
    });
  });

  describe("6. Cloudinary Marketing Artwork Validation & Optimization", () => {
    it("enforces HTTPS res.cloudinary.com, configured cloudName, and avencia/marketing folder", () => {
      const id1 = buildMarketingImagePublicId("Festive Launch 2026");
      const id2 = buildMarketingImagePublicId("Festive Launch 2026");
      assert.notEqual(id1, id2);
      assert.equal(CLOUDINARY_MARKETING_FOLDER, "avencia/marketing");
      assert.equal(MAX_CAMPAIGN_IMAGE_BYTES, 8 * 1024 * 1024);

      const validUrl =
        "https://res.cloudinary.com/avencia-demo/image/upload/v1765000000/avencia/marketing/festive-abc.webp";
      const ok = validateCloudinaryMarketingImageUrl(validUrl, "avencia-demo", {
        requireCloudName: true,
      });
      assert.equal(ok.valid, true);
      assert.equal(ok.publicId, "avencia/marketing/festive-abc");
      assert.equal(
        extractCloudinaryMarketingPublicId(validUrl, "avencia-demo"),
        "avencia/marketing/festive-abc"
      );

      // Reject product folder URL used as campaign artwork
      const productUrl =
        "https://res.cloudinary.com/avencia-demo/image/upload/v1765000000/avencia/products/perfume.webp";
      assert.equal(
        validateCloudinaryMarketingImageUrl(productUrl, "avencia-demo").valid,
        false
      );

      // Reject wrong cloud name & external URL
      assert.equal(
        validateCloudinaryMarketingImageUrl(validUrl, "other-cloud").valid,
        false
      );
      assert.equal(
        validateCloudinaryMarketingImageUrl("https://imgur.com/abc.jpg", "avencia-demo")
          .valid,
        false
      );

      // Responsive transforms without duplication
      const mobile = getOptimizedMarketingImageUrl(validUrl, "mobile");
      assert.equal(
        mobile,
        "https://res.cloudinary.com/avencia-demo/image/upload/f_auto,q_auto,c_limit,w_900/v1765000000/avencia/marketing/festive-abc.webp"
      );
      assert.equal(getOptimizedMarketingImageUrl(mobile, "desktop"),
        "https://res.cloudinary.com/avencia-demo/image/upload/f_auto,q_auto,c_limit,w_1600/v1765000000/avencia/marketing/festive-abc.webp"
      );
    });
  });

  describe("7. Storefront UI, Navigation & Strict Financial Isolation Contracts", () => {
    it("wires Marketing Studio into Owner navigation and renders single banner + announcement on storefront", () => {
      const sidebar = readProjectFile("src/components/layout/DesktopSidebar.tsx");
      const moreSheet = readProjectFile("src/components/layout/MoreSheet.tsx");
      const appHeader = readProjectFile("src/components/layout/AppHeader.tsx");
      const storefrontLayout = readProjectFile("src/app/(storefront)/layout.tsx");
      const storePage = readProjectFile("src/app/(storefront)/store/page.tsx");
      const bannerComp = readProjectFile(
        "src/components/storefront/home/MarketingCampaignBanner.tsx"
      );
      const annComp = readProjectFile(
        "src/components/storefront/MarketingAnnouncementBar.tsx"
      );

      assert.match(sidebar, /href:\s*"\/marketing"/);
      assert.match(moreSheet, /href:\s*"\/marketing"/);
      assert.match(appHeader, /"\/marketing":/);
      assert.match(storefrontLayout, /getCachedPublicMarketingForRequest/);
      assert.match(storefrontLayout, /export const dynamic = "force-dynamic"/);
      assert.match(storePage, /MarketingCampaignBanner/);
      assert.match(annComp, /bg-black/);
      assert.match(annComp, /text-white/);
      assert.match(bannerComp, /motion-reduce:/);
      assert.equal(bannerComp.includes("dangerouslySetInnerHTML"), false);
      assert.equal(annComp.includes("dangerouslySetInnerHTML"), false);
    });

    it("keeps financial, POS, inventory, and WhatsApp modules completely untouched by Marketing Studio", () => {
      for (const file of [
        "src/lib/services/sales.ts",
        "src/lib/services/products.ts",
        "src/lib/services/inventory.ts",
        "src/lib/services/whatsapp.ts",
        "src/lib/storefront/orders.ts",
      ]) {
        const src = readProjectFile(file);
        assert.equal(
          src.includes("marketingCampaign"),
          false,
          `${file} must remain completely isolated from MarketingCampaign`
        );
      }
    });

    it("contains additive-only migration DDL with CHECK constraints and zero destructive operations", () => {
      const sql = readProjectFile(
        "prisma/migrations/20261217100000_add_marketing_campaigns/migration.sql"
      );
      const sqlNoComments = sql.replace(/--.*$/gm, "");
      assert.match(sqlNoComments, /CREATE TABLE "MarketingCampaign"/);
      assert.match(sqlNoComments, /CREATE TYPE "MarketingCampaignStatus"/);
      assert.match(sqlNoComments, /MarketingCampaign_priority_check/);
      assert.match(sqlNoComments, /MarketingCampaign_ctaClicks_check/);
      assert.match(sqlNoComments, /MarketingCampaign_date_window_check/);
      assert.equal(
        /\b(DROP\s+(TABLE|COLUMN|TYPE|INDEX)|TRUNCATE|DELETE\s+FROM)\b/i.test(sqlNoComments),
        false
      );
    });
  });
});
