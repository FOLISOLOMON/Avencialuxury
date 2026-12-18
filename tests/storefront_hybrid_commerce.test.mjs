import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import {
  buildProductSlug,
  computeAvailabilityStatus,
  extractCatalogFacets,
  extractProductIdFromSlug,
  filterAndSortStorefrontProducts,
  recommendFragrances,
  toPublicStorefrontProduct,
} from "../src/lib/storefront/catalog-core.ts";
import {
  canConvertOrderToSale,
  consolidateCartItems,
  generateOrderReference,
  isValidOrderStatusTransition,
  validateAndPriceCart,
} from "../src/lib/storefront/order-core.ts";
import {
  isPublicClientPath,
  isStorefrontPublicPath,
  STOREFRONT_PUBLIC_PREFIXES,
} from "../src/lib/storefront/routes.ts";
import { checkSlidingWindowRateLimit } from "../src/lib/storefront/rate-limit.ts";
import {
  buildWhatsAppHref,
  normalizeGhanaPhone,
} from "../src/lib/connect/contact.ts";
import { AVENCIA_CONNECT_CONFIG } from "../src/lib/connect/config.ts";
import {
  bufferToBase64Url,
  utf8ToBase64Url,
  verifySessionToken,
} from "../src/lib/auth/token.ts";

const ROOT = process.cwd();

function readProjectFile(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), "utf-8");
}

describe("Avencia Luxury Hybrid Storefront — Unit, Security & Integration Contracts", () => {
  describe("1. Public Product DTO Sanitization & Availability Rules", () => {
    it("strictly strips internal cost, supplier, and profit fields from public DTOs", () => {
      const rawRecord = {
        id: "prod_001",
        name: "After 12",
        brand: "Avencia Reserve",
        category: "Unisex",
        size: "100ml",
        fragranceFamily: "Woody Amber",
        fragranceNotes: ["Saffron", "Cedarwood", "Amber"],
        concentration: "Eau de Parfum",
        occasionTags: ["Evening", "Special Events"],
        description: "Deep warm woods.",
        imageUrl: null,
        sellingPrice: 280,
        defaultCostPrice: 110,
        supplierId: "sup_secret",
        profitMargin: 170,
        lowStockThreshold: 3,
        isActive: true,
        createdAt: new Date("2026-12-09T14:00:00.000Z"),
        batchItems: [
          { quantityRemaining: 2, unitCost: 110, batch: { status: "ACTIVE" } },
          { quantityRemaining: 5, unitCost: 95, batch: { status: "COMPLETED" } },
        ],
      };

      const dto = toPublicStorefrontProduct(rawRecord, { currency: "GHS", unitsSold: 4 });

      assert.equal(dto.id, "prod_001");
      assert.equal(dto.sellingPrice, 280);
      assert.equal(dto.availableQuantity, 2); // Only ACTIVE batch remaining counts
      assert.equal(dto.availabilityStatus, "LOW_STOCK");
      assert.equal("defaultCostPrice" in dto, false);
      assert.equal("supplierId" in dto, false);
      assert.equal("profitMargin" in dto, false);
      assert.equal("batchItems" in dto, false);
      assert.equal(JSON.stringify(dto).includes("110"), false);
      assert.equal(JSON.stringify(dto).includes("sup_secret"), false);
    });

    it("generates and extracts reversible product slugs accurately", () => {
      const slug = buildProductSlug("Berrys Weekend Violet (100ml)", "cmxg123abc");
      assert.equal(slug, "berrys-weekend-violet-100ml--cmxg123abc");
      assert.equal(extractProductIdFromSlug(slug), "cmxg123abc");
      assert.equal(extractProductIdFromSlug("cmxg123abc"), "cmxg123abc");
    });

    it("computes IN_STOCK, LOW_STOCK, and OUT_OF_STOCK cleanly", () => {
      assert.equal(computeAvailabilityStatus(0, 3), "OUT_OF_STOCK");
      assert.equal(computeAvailabilityStatus(2, 3), "LOW_STOCK");
      assert.equal(computeAvailabilityStatus(10, 3), "IN_STOCK");
    });

    it("filters, searches, and extracts real catalog facets without exposing zero-stock items", () => {
      const p1 = toPublicStorefrontProduct(
        {
          id: "p1",
          name: "9 am",
          category: "Fresh",
          fragranceFamily: "Citrus",
          concentration: "EDP",
          sellingPrice: 120,
          isActive: true,
          createdAt: "2026-12-09T10:00:00Z",
          availableQuantity: 5,
        },
        { unitsSold: 2 }
      );
      const p2 = toPublicStorefrontProduct(
        {
          id: "p2",
          name: "After 12",
          category: "Evening",
          fragranceFamily: "Woody",
          concentration: "Extrait",
          sellingPrice: 350,
          isActive: true,
          createdAt: "2026-12-10T10:00:00Z",
          availableQuantity: 0,
        },
        { unitsSold: 8 }
      );
      const p3 = toPublicStorefrontProduct(
        {
          id: "p3",
          name: "LA Rose",
          category: "Floral",
          fragranceFamily: "Floral",
          concentration: "EDP",
          sellingPrice: 200,
          isActive: true,
          createdAt: "2026-12-11T10:00:00Z",
          availableQuantity: 4,
        },
        { unitsSold: 6 }
      );

      const defaultVisible = filterAndSortStorefrontProducts([p1, p2, p3]);
      assert.deepEqual(
        defaultVisible.map((p) => p.id),
        ["p3", "p1"]
      );

      const searchMatch = filterAndSortStorefrontProducts([p1, p2, p3], { search: "rose" });
      assert.deepEqual(
        searchMatch.map((p) => p.id),
        ["p3"]
      );

      const budgetMatch = filterAndSortStorefrontProducts([p1, p2, p3], { maxPrice: 150 });
      assert.deepEqual(
        budgetMatch.map((p) => p.id),
        ["p1"]
      );

      const facets = extractCatalogFacets([p1, p3]);
      assert.deepEqual(facets.categories, ["Floral", "Fresh"]);
      assert.equal(facets.minPrice, 120);
      assert.equal(facets.maxPrice, 200);
    });
  });

  describe("2. Transparent Fragrance Finder Scoring", () => {
    it("recommends only available perfumes and provides factual metadata match reasons", () => {
      const fresh = toPublicStorefrontProduct({
        id: "f1",
        name: "Ocean Mist",
        fragranceFamily: "Fresh Citrus",
        fragranceNotes: ["Bergamot", "Marine"],
        occasionTags: ["Daily Signature"],
        sellingPrice: 180,
        isActive: true,
        createdAt: "2026-12-10T00:00:00Z",
        availableQuantity: 6,
      });
      const woody = toPublicStorefrontProduct({
        id: "w1",
        name: "Velvet Cedar",
        fragranceFamily: "Woody",
        fragranceNotes: ["Sandalwood", "Vetiver"],
        occasionTags: ["Evening"],
        sellingPrice: 420,
        isActive: true,
        createdAt: "2026-12-10T00:00:00Z",
        availableQuantity: 3,
      });
      const soldOut = toPublicStorefrontProduct({
        id: "so1",
        name: "Gone Citrus",
        fragranceFamily: "Fresh Citrus",
        sellingPrice: 150,
        isActive: true,
        createdAt: "2026-12-10T00:00:00Z",
        availableQuantity: 0,
      });

      const recs = recommendFragrances([fresh, woody, soldOut], {
        vibes: ["fresh"],
        occasions: ["Daily"],
        budgetMax: 250,
      });

      assert.equal(recs.length, 1);
      assert.equal(recs[0].product.id, "f1");
      assert.equal(recs.some((r) => r.product.id === "w1"), false);
      assert.equal(recs.some((r) => r.product.id === "so1"), false);
      assert.ok(recs[0].reasons.some((r) => r.includes("budget")));
    });
  });

  describe("3. Server-Authoritative Cart & Order Validation", () => {
    it("rejects manipulated client prices, invalid quantities, and oversold stock", () => {
      const p1 = toPublicStorefrontProduct({
        id: "prod_a",
        name: "Menglusi",
        sellingPrice: 95,
        isActive: true,
        createdAt: "2026-12-09T00:00:00Z",
        availableQuantity: 2,
      });
      const catalog = new Map([["prod_a", p1]]);

      // Even if a client tries to pass extra fields or duplicate product rows, prices come from server catalog
      const validated = validateAndPriceCart(
        [
          { productId: "prod_a", quantity: 1 },
          { productId: "prod_a", quantity: 1 },
        ],
        catalog
      );
      assert.equal(validated.hasIssues, false);
      assert.equal(validated.items[0].acceptedQuantity, 2);
      assert.equal(validated.items[0].unitPrice, 95);
      assert.equal(validated.subtotal, 190);

      // Overselling is flagged & capped
      const over = validateAndPriceCart([{ productId: "prod_a", quantity: 5 }], catalog);
      assert.equal(over.hasIssues, true);
      assert.equal(over.items[0].acceptedQuantity, 2);

      // Non-integer / zero quantities are rejected
      assert.throws(() => consolidateCartItems([{ productId: "prod_a", quantity: 0 }]));
      assert.throws(() => consolidateCartItems([{ productId: "prod_a", quantity: 1.5 }]));
    });

    it("generates unique AV-ORD-YYYYMMDD-<32HEX> (128-bit) references and enforces Ghana phone validation", () => {
      const ref = generateOrderReference(new Date("2026-12-16T10:00:00Z"));
      assert.match(ref, /^AV-ORD-20261216-[0-9A-F]{32}$/);

      const ok = normalizeGhanaPhone("055 670 3281");
      assert.equal(ok.waDigits, "233556703281");
      assert.throws(() => normalizeGhanaPhone("12345"));
    });

    it("enforces order lifecycle transitions and single sale conversion guard", () => {
      assert.equal(isValidOrderStatusTransition("AWAITING_REVIEW", "CONFIRMED"), true);
      assert.equal(isValidOrderStatusTransition("AWAITING_REVIEW", "REJECTED"), true);
      assert.equal(isValidOrderStatusTransition("REJECTED", "CONFIRMED"), false);
      assert.equal(isValidOrderStatusTransition("COMPLETED", "CANCELLED"), false);

      assert.equal(
        canConvertOrderToSale({ status: "AWAITING_REVIEW", convertedSaleId: null }).allowed,
        false
      );
      assert.equal(
        canConvertOrderToSale({ status: "REJECTED", convertedSaleId: null }).allowed,
        false
      );
      assert.equal(
        canConvertOrderToSale({ status: "CONFIRMED", convertedSaleId: "sale_123" }).allowed,
        false
      );
      assert.equal(
        canConvertOrderToSale({ status: "CONFIRMED", convertedSaleId: null }).allowed,
        true
      );
    });
  });

  describe("4. WhatsApp Links & Rate Limiter", () => {
    it("uses real Avencia numbers from AVENCIA_CONNECT_CONFIG", () => {
      assert.equal(AVENCIA_CONNECT_CONFIG.phoneLines[0].localNumber, "0557513558");
      const url = buildWhatsAppHref(
        AVENCIA_CONNECT_CONFIG.phoneLines[0].localNumber,
        "Hello Avencia!"
      );
      assert.ok(url.startsWith("https://wa.me/233557513558?text="));
    });

    it("blocks requests exceeding sliding window limit", () => {
      const key = `test_rl_${Date.now()}`;
      assert.equal(checkSlidingWindowRateLimit(key, { maxRequests: 2, windowMs: 60_000 }).allowed, true);
      assert.equal(checkSlidingWindowRateLimit(key, { maxRequests: 2, windowMs: 60_000 }).allowed, true);
      const third = checkSlidingWindowRateLimit(key, { maxRequests: 2, windowMs: 60_000 });
      assert.equal(third.allowed, false);
      assert.ok(third.retryAfterSeconds >= 1);
    });
  });

  describe("5. Auth Isolation, Route Boundaries & Financial Separation Contracts", () => {
    it("rejects storefront_customer tokens when verified by staff verifySessionToken", async () => {
      process.env.AUTH_SECRET = "0123456789abcdef0123456789abcdef_test_secret_32b";
      const header = utf8ToBase64Url(JSON.stringify({ alg: "HS256", typ: "JWT" }));
      const payload = utf8ToBase64Url(
        JSON.stringify({
          scope: "storefront_customer",
          accountId: "acc_1",
          businessId: "biz_default_avencia",
          sessionId: "sess_1",
          iat: Math.floor(Date.now() / 1000),
          exp: Math.floor(Date.now() / 1000) + 3600,
        })
      );
      const dataToSign = `${header}.${payload}`;
      const key = await crypto.subtle.importKey(
        "raw",
        new TextEncoder().encode(process.env.AUTH_SECRET),
        { name: "HMAC", hash: "SHA-256" },
        false,
        ["sign"]
      );
      const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(dataToSign));
      const customerJwt = `${dataToSign}.${bufferToBase64Url(sig)}`;

      const staffResult = await verifySessionToken(customerJwt);
      assert.equal(staffResult, null);
    });

    it("isolates all public storefront paths in middleware and client providers", () => {
      for (const prefix of STOREFRONT_PUBLIC_PREFIXES) {
        assert.equal(isStorefrontPublicPath(prefix), true);
        assert.equal(isPublicClientPath(prefix), true);
      }
      assert.equal(isStorefrontPublicPath("/"), false);
      assert.equal(isStorefrontPublicPath("/online-orders"), false);
      assert.equal(isStorefrontPublicPath("/mobile"), false);

      const middlewareSrc = readProjectFile("src/middleware.ts");
      assert.ok(middlewareSrc.includes("/api/storefront/"));
      assert.ok(middlewareSrc.includes("isStorefrontPublicPath"));

      for (const provider of [
        "src/components/providers/SessionMonitor.tsx",
        "src/components/providers/LiveSyncProvider.tsx",
        "src/components/quick-price/QuickPriceProvider.tsx",
      ]) {
        const src = readProjectFile(provider);
        assert.ok(src.includes("isPublicClientPath"), `${provider} must use isPublicClientPath`);
      }
    });

    it("guards internal /api/online-orders routes with OWNER role and keeps guest orders financially separated", () => {
      for (const route of [
        "src/app/api/online-orders/route.ts",
        "src/app/api/online-orders/[id]/route.ts",
        "src/app/api/online-orders/[id]/convert-to-sale/route.ts",
      ]) {
        const src = readProjectFile(route);
        assert.ok(
          src.includes('allowedRoles: ["OWNER"]'),
          `${route} must enforce OWNER role`
        );
      }

      const ordersSvc = readProjectFile("src/lib/storefront/orders.ts");
      const createFnBody = ordersSvc.slice(
        ordersSvc.indexOf("export async function createOnlineOrder"),
        ordersSvc.indexOf("export async function lookupOnlineOrderByReferenceAndPhone")
      );
      assert.equal(createFnBody.includes("createSale("), false);
      assert.equal(createFnBody.includes("batchItem.update"), false);
      assert.ok(ordersSvc.includes("idempotencyKey: `online-order-${order.id}`"));
      assert.ok(ordersSvc.includes("convertedSaleId: sale.id"));
    });

    it("defines additive OnlineOrder and StorefrontCustomerAccount tables and migration SQL", () => {
      const schema = readProjectFile("prisma/schema.prisma");
      const migration = readProjectFile(
        "prisma/migrations/20261216120000_add_online_storefront_orders_and_accounts/migration.sql"
      );
      for (const symbol of [
        "OnlineOrderStatus",
        "OnlineOrder",
        "OnlineOrderItem",
        "StorefrontCustomerAccount",
        "StorefrontCustomerSession",
      ]) {
        assert.ok(schema.includes(symbol), `schema missing ${symbol}`);
        assert.ok(migration.includes(symbol), `migration missing ${symbol}`);
      }
    });
  });
});
