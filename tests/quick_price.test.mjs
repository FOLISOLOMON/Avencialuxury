import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import {
  buildQuickPriceSearchIndex,
  computeFreshness,
  createMemoryQuickPriceCache,
  formatCopyPrice,
  formatCopyProductAndPrice,
  formatQuickPriceCurrency,
  getAvailabilityDisplay,
  sanitizeQuickPriceProduct,
  searchQuickPriceIndex,
  searchQuickPriceProducts,
  shouldTriggerQuickPriceShortcut,
  syncQuickPriceCatalog,
} from "../src/lib/quick-price/core.ts";

const ROOT = process.cwd();

function readProjectFile(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), "utf-8");
}

function makeProduct(overrides = {}) {
  return {
    id: overrides.id ?? "prod_1",
    businessId: overrides.businessId ?? "biz_1",
    name: overrides.name ?? "Dior Sauvage EDP",
    brand: overrides.brand ?? "Dior",
    size: overrides.size ?? "100ml",
    concentration: overrides.concentration ?? "EDP",
    category: overrides.category ?? "Perfumes",
    sku: overrides.sku ?? "AV-DIO-100ML-A1B2",
    barcode: overrides.barcode ?? "3348901486385",
    imageUrl: overrides.imageUrl ?? null,
    sellingPrice: overrides.sellingPrice ?? 1250,
    currency: overrides.currency ?? "GHS",
    remainingStock: overrides.remainingStock ?? 8,
    lowStockThreshold: overrides.lowStockThreshold ?? 3,
    isLowStock: overrides.isLowStock ?? false,
    isActive: overrides.isActive ?? true,
    updatedAt: overrides.updatedAt ?? "2026-12-11T10:00:00.000Z",
    syncedAt: overrides.syncedAt ?? "2026-12-11T10:00:00.000Z",
  };
}

describe("Avencia Quick Price — Functional, Offline, Security & Performance Suite", () => {
  describe("1. Search & Ranking Accuracy", () => {
    const catalog = [
      makeProduct({
        id: "p1",
        name: "Dior Sauvage EDP",
        brand: "Dior",
        size: "100ml",
        sku: "AV-DIO-100-01",
        barcode: "3348901486385",
        sellingPrice: 1250,
        remainingStock: 6,
      }),
      makeProduct({
        id: "p2",
        name: "Dior Sauvage EDP",
        brand: "Dior",
        size: "200ml",
        sku: "AV-DIO-200-02",
        barcode: "3348901486392",
        sellingPrice: 1950,
        remainingStock: 2,
        isLowStock: true,
      }),
      makeProduct({
        id: "p3",
        name: "Dior Sauvage Elixir",
        brand: "Dior",
        size: "60ml",
        concentration: "Extrait",
        sku: "AV-DIO-060-03",
        barcode: "3348901567572",
        sellingPrice: 1650,
        remainingStock: 0,
      }),
      makeProduct({
        id: "p4",
        name: "Bleu de Chanel EDP",
        brand: "Chanel",
        size: "100ml",
        sku: "AV-CHA-100-04",
        barcode: "3145891073607",
        sellingPrice: 1450,
        remainingStock: 10,
      }),
      makeProduct({
        id: "p5",
        name: "Sauvage Inspired Body Mist",
        brand: "Avencia",
        size: "250ml",
        sku: "AV-AVX-250-05",
        barcode: "6001234567890",
        sellingPrice: 180,
        remainingStock: 12,
      }),
    ];

    it("Scenario 1: Search exact product name returns immediate ranked match", () => {
      const results = searchQuickPriceProducts(catalog, "Bleu de Chanel EDP");
      assert.ok(results.length >= 1);
      assert.equal(results[0].product.id, "p4");
      assert.equal(results[0].matchReason, "exact");
      assert.equal(results[0].product.sellingPrice, 1450);
    });

    it("Scenario 2: Search partial name prioritizes exact > prefix > word-prefix > partial", () => {
      const results = searchQuickPriceProducts(catalog, "dior sauvage");
      assert.equal(results.length, 3);
      assert.equal(results[0].product.id, "p1"); // prefix & in stock
      assert.equal(results[1].product.id, "p2"); // prefix & in stock
      assert.equal(results[2].product.id, "p3"); // prefix & out of stock

      const wordResults = searchQuickPriceProducts(catalog, "sauvage");
      assert.ok(wordResults.some((r) => r.product.id === "p1"));
      assert.ok(wordResults.some((r) => r.product.id === "p5"));
    });

    it("Scenario 3: Search by SKU finds the exact product", () => {
      const results = searchQuickPriceProducts(catalog, "AV-CHA-100-04");
      assert.equal(results.length, 1);
      assert.equal(results[0].product.id, "p4");
      assert.equal(results[0].matchReason, "exact");
    });

    it("Scenario 4: Search by barcode finds the exact product", () => {
      const results = searchQuickPriceProducts(catalog, "3348901567572");
      assert.equal(results.length, 1);
      assert.equal(results[0].product.id, "p3");
      assert.equal(results[0].matchReason, "exact");
    });

    it("Scenario 5: Multiple sizes display all variants and match compact/spaced size queries", () => {
      const allSizes = searchQuickPriceProducts(catalog, "Dior Sauvage");
      assert.deepEqual(
        allSizes.map((r) => r.product.size),
        ["100ml", "200ml", "60ml"]
      );

      const spacedSize = searchQuickPriceProducts(catalog, "Dior 100 ml");
      assert.equal(spacedSize.length, 1);
      assert.equal(spacedSize[0].product.id, "p1");
    });

    it("Scenario 12b: Archived/inactive products are excluded from search results", () => {
      const withArchived = [
        ...catalog,
        makeProduct({
          id: "p_arch",
          name: "Dior Sauvage Vintage",
          isActive: false,
          sellingPrice: 999,
        }),
      ];
      const results = searchQuickPriceProducts(withArchived, "Dior Sauvage");
      assert.equal(results.some((r) => r.product.id === "p_arch"), false);
    });
  });

  describe("2. Price Formatting, Availability & Quick Copy Helpers", () => {
    it("Scenario 6: Formats GHS prices and copy strings accurately without duplicating brand", () => {
      assert.equal(formatQuickPriceCurrency(1250, "GHS"), "GH₵1,250.00");
      assert.equal(formatQuickPriceCurrency(45, "USD"), "USD 45.00");

      const dior = makeProduct({
        name: "Dior Sauvage EDP",
        brand: "Dior",
        size: "100ml",
        concentration: "EDP",
        sellingPrice: 1250,
        currency: "GHS",
      });
      assert.equal(formatCopyPrice(dior), "GH₵1,250.00");
      assert.equal(formatCopyProductAndPrice(dior), "Dior Sauvage EDP (100ml) — GH₵1,250.00");

      const baccarat = makeProduct({
        name: "Baccarat Rouge 540",
        brand: "Maison Francis Kurkdjian",
        size: "70ml",
        concentration: "Extrait",
        sellingPrice: 2800,
        currency: "GHS",
      });
      assert.equal(
        formatCopyProductAndPrice(baccarat),
        "Maison Francis Kurkdjian Baccarat Rouge 540 (Extrait • 70ml) — GH₵2,800.00"
      );
    });

    it("Computes availability badges accurately for in-stock, low-stock, and out-of-stock", () => {
      assert.equal(getAvailabilityDisplay(makeProduct({ remainingStock: 10, lowStockThreshold: 3 })).status, "in_stock");
      assert.equal(getAvailabilityDisplay(makeProduct({ remainingStock: 2, lowStockThreshold: 3 })).status, "low_stock");
      assert.equal(getAvailabilityDisplay(makeProduct({ remainingStock: 0, lowStockThreshold: 3 })).status, "out_of_stock");
    });
  });

  describe("3. Offline Cache, Sync, Freshness & Stale-Response Protection", () => {
    it("Scenarios 7 & 8: Poor/no internet still serves cached products and reports offline freshness", async () => {
      const adapter = createMemoryQuickPriceCache();
      await syncQuickPriceCatalog({
        businessId: "biz_1",
        adapter,
        isOnline: true,
        fetcher: async () => ({
          success: true,
          notModified: false,
          data: [makeProduct({ id: "p1", name: "Dior Sauvage EDP", sellingPrice: 1250 })],
          meta: {
            businessId: "biz_1",
            currency: "GHS",
            catalogVersion: 1000,
            activeCount: 1,
            syncedAt: "2026-12-11T12:00:00.000Z",
          },
        }),
      });

      // Go offline
      const offlineSync = await syncQuickPriceCatalog({
        businessId: "biz_1",
        adapter,
        isOnline: false,
        fetcher: async () => {
          throw new Error("Should not fetch while offline");
        },
      });
      assert.equal(offlineSync.status, "offline");
      assert.equal(offlineSync.products.length, 1);
      assert.equal(offlineSync.products[0].sellingPrice, 1250);

      const freshness = computeFreshness({
        isOnline: false,
        isSyncing: false,
        lastSyncedAt: offlineSync.meta?.lastSyncedAt || null,
        lastError: null,
        productCount: offlineSync.products.length,
      });
      assert.equal(freshness.status, "offline_cached");
      assert.equal(freshness.label, "Offline — showing cached prices");
      assert.equal(freshness.isLiveVerified, false);
    });

    it("Scenario 9: First use offline without cache shows clear connection message", async () => {
      const adapter = createMemoryQuickPriceCache();
      const products = await adapter.getBusinessProducts("biz_new");
      assert.equal(products.length, 0);

      const freshness = computeFreshness({
        isOnline: false,
        isSyncing: false,
        lastSyncedAt: null,
        lastError: null,
        productCount: 0,
      });
      assert.equal(freshness.status, "offline_empty");
      assert.equal(freshness.label, "Offline — no cached prices");
      assert.match(freshness.detail, /Connect to the internet once/i);
    });

    it("Scenario 10: Failed synchronization preserves existing cache and timestamp", async () => {
      const adapter = createMemoryQuickPriceCache();
      await syncQuickPriceCatalog({
        businessId: "biz_1",
        adapter,
        isOnline: true,
        fetcher: async () => ({
          success: true,
          data: [makeProduct({ id: "p1", sellingPrice: 1250 })],
          meta: {
            businessId: "biz_1",
            currency: "GHS",
            catalogVersion: 2000,
            activeCount: 1,
            syncedAt: "2026-12-11T12:00:00.000Z",
          },
        }),
      });

      const failedSync = await syncQuickPriceCatalog({
        businessId: "biz_1",
        adapter,
        isOnline: true,
        fetcher: async () => {
          throw new Error("Gateway Timeout");
        },
      });

      assert.equal(failedSync.status, "error");
      assert.equal(failedSync.products.length, 1);
      assert.equal(failedSync.products[0].sellingPrice, 1250);
      assert.equal(failedSync.meta?.lastSyncedAt, "2026-12-11T12:00:00.000Z");
      assert.equal(failedSync.meta?.lastError, "Gateway Timeout");

      const freshness = computeFreshness({
        isOnline: true,
        isSyncing: false,
        lastSyncedAt: failedSync.meta?.lastSyncedAt || null,
        lastError: failedSync.meta?.lastError || null,
        productCount: failedSync.products.length,
      });
      assert.equal(freshness.status, "sync_failed_cached");
      assert.equal(freshness.isLiveVerified, false);
    });

    it("Scenario 11 & 12: Updates changed prices, strips confidential costs, removes archived, and ignores stale responses", async () => {
      const adapter = createMemoryQuickPriceCache();

      // Initial sync (version 2000)
      await syncQuickPriceCatalog({
        businessId: "biz_1",
        adapter,
        isOnline: true,
        fetcher: async () => ({
          success: true,
          data: [
            {
              ...makeProduct({ id: "p1", sellingPrice: 1250 }),
              defaultCostPrice: 600, // Should be stripped
              stockCostValue: 4800,
            },
            makeProduct({ id: "p_arch", name: "Old Perfume", sellingPrice: 500 }),
          ],
          meta: {
            businessId: "biz_1",
            currency: "GHS",
            catalogVersion: 2000,
            activeCount: 2,
            syncedAt: "2026-12-11T12:00:00.000Z",
          },
        }),
      });

      let cached = await adapter.getBusinessProducts("biz_1");
      assert.equal(cached.length, 2);
      assert.equal(cached[0].defaultCostPrice, undefined);
      assert.equal(cached[0].stockCostValue, undefined);

      // Newer sync (version 3000): p1 price updated to 1350, p_arch archived/removed
      const updated = await syncQuickPriceCatalog({
        businessId: "biz_1",
        adapter,
        isOnline: true,
        fetcher: async () => ({
          success: true,
          data: [makeProduct({ id: "p1", sellingPrice: 1350 })],
          meta: {
            businessId: "biz_1",
            currency: "GHS",
            catalogVersion: 3000,
            activeCount: 1,
            syncedAt: "2026-12-11T12:05:00.000Z",
          },
        }),
      });

      assert.equal(updated.status, "updated");
      assert.equal(updated.products.length, 1);
      assert.equal(updated.products[0].sellingPrice, 1350);

      // Out-of-order stale sync response (version 1500) must NOT overwrite version 3000
      const stale = await syncQuickPriceCatalog({
        businessId: "biz_1",
        adapter,
        isOnline: true,
        fetcher: async () => ({
          success: true,
          data: [makeProduct({ id: "p1", sellingPrice: 999 })],
          meta: {
            businessId: "biz_1",
            currency: "GHS",
            catalogVersion: 1500,
            activeCount: 1,
            syncedAt: "2026-12-11T11:30:00.000Z",
          },
        }),
      });

      assert.equal(stale.status, "stale_ignored");
      const finalProducts = await adapter.getBusinessProducts("biz_1");
      assert.equal(finalProducts[0].sellingPrice, 1350);
    });
  });

  describe("4. Multi-Business Isolation, Security & Shortcut Contracts", () => {
    it("Scenario 14: Isolates cache per businessId and rejects cross-business API responses", async () => {
      const adapter = createMemoryQuickPriceCache();

      await syncQuickPriceCatalog({
        businessId: "biz_alpha",
        adapter,
        isOnline: true,
        fetcher: async () => ({
          success: true,
          data: [makeProduct({ id: "a1", businessId: "biz_alpha", name: "Alpha Oud", sellingPrice: 800 })],
          meta: {
            businessId: "biz_alpha",
            currency: "GHS",
            catalogVersion: 100,
            activeCount: 1,
            syncedAt: "2026-12-11T12:00:00.000Z",
          },
        }),
      });

      await syncQuickPriceCatalog({
        businessId: "biz_beta",
        adapter,
        isOnline: true,
        fetcher: async () => ({
          success: true,
          data: [makeProduct({ id: "b1", businessId: "biz_beta", name: "Beta Rose", sellingPrice: 950 })],
          meta: {
            businessId: "biz_beta",
            currency: "GHS",
            catalogVersion: 100,
            activeCount: 1,
            syncedAt: "2026-12-11T12:00:00.000Z",
          },
        }),
      });

      const alphaItems = await adapter.getBusinessProducts("biz_alpha");
      const betaItems = await adapter.getBusinessProducts("biz_beta");
      assert.equal(alphaItems.length, 1);
      assert.equal(alphaItems[0].name, "Alpha Oud");
      assert.equal(betaItems.length, 1);
      assert.equal(betaItems[0].name, "Beta Rose");

      // Cross-business payload rejected when syncing biz_alpha
      const crossAttempt = await syncQuickPriceCatalog({
        businessId: "biz_alpha",
        adapter,
        isOnline: true,
        fetcher: async () => ({
          success: true,
          data: [makeProduct({ id: "b1", businessId: "biz_beta", name: "Leaked Beta", sellingPrice: 10 })],
          meta: {
            businessId: "biz_beta",
            currency: "GHS",
            catalogVersion: 999,
            activeCount: 1,
            syncedAt: "2026-12-11T12:10:00.000Z",
          },
        }),
      });

      assert.equal(crossAttempt.status, "error");
      assert.match(crossAttempt.error || "", /Cross-business/i);
      assert.equal((await adapter.getBusinessProducts("biz_alpha"))[0].name, "Alpha Oud");
    });

    it("Sanitizer strips sensitive cost keys even if passed", () => {
      const clean = sanitizeQuickPriceProduct(
        {
          id: "p_sec",
          name: "Test Perfume",
          sellingPrice: 500,
          defaultCostPrice: 200,
          costPrice: 200,
          stockCostValue: 1000,
        },
        "biz_1"
      );
      assert.ok(clean);
      assert.equal("defaultCostPrice" in clean, false);
      assert.equal("costPrice" in clean, false);
      assert.equal("stockCostValue" in clean, false);
      assert.equal(clean.sellingPrice, 500);
    });

    it("Scenario 13 & Auth Contracts: Middleware, API route, and session purge enforce authorization", () => {
      const apiRoute = readProjectFile("src/app/api/products/route.ts");
      assert.match(apiRoute, /requireAuth\(request\)/);
      assert.match(apiRoute, /mode === "quick-price"/);

      const serviceSrc = readProjectFile("src/lib/services/products.ts");
      const qpFnMatch = serviceSrc.match(/export async function getQuickPriceProducts[\s\S]*$/);
      assert.ok(qpFnMatch);
      assert.equal(qpFnMatch[0].includes("defaultCostPrice"), false);
      assert.equal(qpFnMatch[0].includes("stockCostValue"), false);

      const middleware = readProjectFile("src/middleware.ts");
      assert.equal(middleware.includes('"/quick-price"'), true);
      assert.equal(middleware.includes("PUBLIC_PATHS"), true);
      // Verify /quick-price is NOT in PUBLIC_PATHS (must remain authenticated)
      const publicPathsBlock = middleware.match(/const PUBLIC_PATHS\s*=\s*\[[\s\S]*?\];/);
      assert.ok(publicPathsBlock);
      assert.equal(publicPathsBlock[0].includes("/quick-price"), false);

      // Verify logout & session ejection clear Quick Price cache
      const sessionMonitor = readProjectFile("src/components/providers/SessionMonitor.tsx");
      assert.match(sessionMonitor, /clearQuickPriceCache/);
      const profileDropdown = readProjectFile("src/components/layout/ProfileDropdown.tsx");
      assert.match(profileDropdown, /clearQuickPriceCache/);
      const mobileMore = readProjectFile("src/app/mobile/more/page.tsx");
      assert.match(mobileMore, /clearQuickPriceCache/);
    });

    it("Keyboard shortcut Ctrl+K / Cmd+K works globally and skips editable inputs", () => {
      assert.equal(
        shouldTriggerQuickPriceShortcut({ key: "k", ctrlKey: true, target: { tagName: "BODY" } }),
        true
      );
      assert.equal(
        shouldTriggerQuickPriceShortcut({ key: "K", metaKey: true, target: { tagName: "DIV" } }),
        true
      );
      assert.equal(
        shouldTriggerQuickPriceShortcut({ key: "k", ctrlKey: true, target: { tagName: "INPUT" } }),
        false
      );
      assert.equal(
        shouldTriggerQuickPriceShortcut({ key: "k", ctrlKey: true, target: { tagName: "TEXTAREA" } }),
        false
      );
      assert.equal(
        shouldTriggerQuickPriceShortcut({
          key: "k",
          ctrlKey: true,
          target: { tagName: "DIV", isContentEditable: true },
        }),
        false
      );
    });
  });

  describe("5. Performance Benchmark (Realistic 250 & Large 5,000 Catalog)", () => {
    function buildSyntheticCatalog(count) {
      const brands = ["Dior", "Chanel", "Creed", "Tom Ford", "Lattafa", "Armaf", "YSL", "Nishane"];
      const sizes = ["30ml", "50ml", "60ml", "100ml", "150ml", "200ml"];
      const list = [];
      for (let i = 0; i < count; i++) {
        const brand = brands[i % brands.length];
        const size = sizes[i % sizes.length];
        list.push(
          makeProduct({
            id: `bench_${i}`,
            name: `${brand} Signature Elixir No ${i}`,
            brand,
            size,
            sku: `AV-${brand.slice(0, 3).toUpperCase()}-${size.toUpperCase()}-${i}`,
            barcode: `3348901${String(i).padStart(6, "0")}`,
            sellingPrice: 350 + (i % 20) * 75,
            remainingStock: i % 15,
          })
        );
      }
      // Inject target Dior Sauvage entries
      list[Math.floor(count / 2)] = makeProduct({
        id: "target_sauvage",
        name: "Dior Sauvage EDP",
        brand: "Dior",
        size: "100ml",
        sku: "AV-DIO-100ML-9999",
        barcode: "3348901486385",
        sellingPrice: 1250,
        remainingStock: 9,
      });
      return list;
    }

    it("Meets < 1s local search target on 250-item realistic and 5,000-item large catalogs", () => {
      const queries = [
        "Dior Sauvage",
        "Dior Sauvage EDP",
        "AV-DIO-100ML-9999",
        "3348901486385",
        "Creed 100 ml",
        "Lattafa",
      ];

      for (const size of [250, 5000]) {
        const catalog = buildSyntheticCatalog(size);
        const t0 = performance.now();
        const index = buildQuickPriceSearchIndex(catalog);
        const indexBuildMs = performance.now() - t0;

        const timings = [];
        for (let iter = 0; iter < 5; iter++) {
          for (const q of queries) {
            const s0 = performance.now();
            const res = searchQuickPriceIndex(index, q, 25);
            const dt = performance.now() - s0;
            timings.push(dt);
            assert.ok(res.length > 0, `Expected results for query "${q}" on size ${size}`);
          }
        }

        const avgMs = timings.reduce((a, b) => a + b, 0) / timings.length;
        const maxMs = Math.max(...timings);
        console.log(
          `[QuickPrice Benchmark] catalog=${size} indexBuild=${indexBuildMs.toFixed(
            2
          )}ms avgSearch=${avgMs.toFixed(3)}ms maxSearch=${maxMs.toFixed(3)}ms`
        );

        assert.ok(indexBuildMs < 250, `Index build too slow for ${size}: ${indexBuildMs}ms`);
        assert.ok(maxMs < 100, `Search exceeded 100ms for ${size}: ${maxMs}ms`);
      }
    });
  });
});
