/**
 * AVENCIA — MILESTONE 4 STAGE 2: SHARED QUICK CUSTOMER INTELLIGENCE DRAWER TEST SUITE
 *
 * Covers:
 * 1. Profile & interests loading (`GET /profiles/[customerId]` + `GET /interests`).
 * 2. Manual preference payload building, metadata suggestions, budget validation, and `PUT /preferences`.
 * 3. Derived preference protection during manual preference updates.
 * 4. Specific perfume search, request creation (`POST /interests`), and updates (`PATCH /interests/[id]`).
 * 5. Duplicate active request handling (client check + HTTP 409 `ACTIVE_INTEREST_EXISTS`).
 * 6. Consent separation (general consent defaults to saved false; restock requests stay separate).
 * 7. Owner & worker endpoint accessibility (`requireAuth` without OWNER lockout + tenant isolation).
 * 8. Worker financial data redaction across GET /profiles, PUT /preferences, and PUT /consent.
 * 9. Loading, failed-save error handling, duplicate-submit locks, and unsaved draft preservation.
 * 10. Responsive Sheet usage and Stage 2 strict non-integration into sales/checkout pages.
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  INITIAL_REQUEST_FORM_STATE,
  buildManualPreferencesPayload,
  createQuickIntelligenceApiClient,
  extractProductMetadataSuggestions,
  filterProductsForRequestSearch,
  hasActiveInterestForProduct,
  mapProfileToFormStates,
  splitCsvTokens,
  toggleCsvToken,
} from "../src/components/customer-intelligence/quick-sales-intelligence-helpers.ts";
import {
  createCustomerIntelligenceService,
  sanitizeCustomerIntelligenceProfileForRole,
} from "../src/lib/services/customer-intelligence-core.ts";

function readRepoFile(relPath) {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), "utf8");
}

function makeSampleProfile(overrides = {}) {
  return {
    customer: {
      id: "cust_1",
      name: "Nana Ama",
      phone: "233551234567",
      email: "nana@example.com",
      notes: null,
      createdAt: "2026-10-01T10:00:00.000Z",
    },
    consent: {
      generalNewStockConsent: false,
      generalConsentUpdatedAt: null,
      generalConsentNotes: null,
    },
    manualPreferences: {
      preferredBrands: ["Dior"],
      fragranceFamilies: ["Amber Floral"],
      fragranceNotes: ["Vanilla", "Oud"],
      categories: ["Perfumes"],
      concentrations: ["EDP"],
      bottleSizes: ["100ml"],
      occasions: ["Evening"],
      budgetMin: 350,
      budgetMax: 1200,
      staffNotes: "Loves warm vanilla scents",
      manualUpdatedAt: "2026-11-01T10:00:00.000Z",
    },
    derivedPreferences: {
      preferredBrands: [{ value: "YSL", count: 2, lastSeenAt: "2026-11-15T10:00:00.000Z" }],
      fragranceFamilies: [{ value: "Oriental", count: 2, lastSeenAt: "2026-11-15T10:00:00.000Z" }],
      fragranceNotes: [{ value: "Coffee", count: 2, lastSeenAt: "2026-11-15T10:00:00.000Z" }],
      categories: [{ value: "Perfumes", count: 2, lastSeenAt: "2026-11-15T10:00:00.000Z" }],
      concentrations: [{ value: "EDP", count: 2, lastSeenAt: "2026-11-15T10:00:00.000Z" }],
      bottleSizes: [{ value: "90ml", count: 2, lastSeenAt: "2026-11-15T10:00:00.000Z" }],
      purchasedProducts: [
        {
          productId: "prod_1",
          name: "Black Opium",
          brand: "YSL",
          category: "Perfumes",
          size: "90ml",
          netQuantity: 2,
          netSpend: 1600,
          lastPurchasedAt: "2026-11-15T10:00:00.000Z",
        },
      ],
      averageSpend: 800,
      lastPurchaseAt: "2026-11-15T10:00:00.000Z",
      validOrderCount: 2,
      netUnitsCount: 2,
      derivedUpdatedAt: "2026-11-15T10:00:00.000Z",
    },
    interests: [],
    ...overrides,
  };
}

describe("Milestone 4 Stage 2 — QuickSalesIntelligenceSheet", () => {
  it("1. Loads customer profile and full requests list on open", async () => {
    const calls = [];
    const profile = makeSampleProfile();
    const interests = [
      { id: "int_1", productId: "prod_2", status: "ACTIVE", notifyOnRestock: true, priority: "HIGH" },
      { id: "int_2", productId: "prod_3", status: "FULFILLED", notifyOnRestock: false, priority: "NORMAL" },
    ];

    const client = createQuickIntelligenceApiClient(async (url) => {
      calls.push(url);
      if (url === "/api/customer-intelligence/profiles/cust_1") {
        return { ok: true, status: 200, json: async () => ({ success: true, data: profile }) };
      }
      if (url === "/api/customer-intelligence/interests?customerId=cust_1&status=ALL") {
        return { ok: true, status: 200, json: async () => ({ success: true, data: interests }) };
      }
      throw new Error(`Unexpected URL: ${url}`);
    });

    const loaded = await client.loadProfileAndInterests("cust_1");
    assert.deepEqual(calls, [
      "/api/customer-intelligence/profiles/cust_1",
      "/api/customer-intelligence/interests?customerId=cust_1&status=ALL",
    ]);
    assert.equal(loaded.profile.customer.name, "Nana Ama");
    assert.equal(loaded.interests.length, 2);

    const forms = mapProfileToFormStates(loaded.profile);
    assert.equal(forms.preferences.preferredBrandsCsv, "Dior");
    assert.equal(forms.preferences.budgetMin, "350");
    assert.equal(forms.preferences.budgetMax, "1200");
    assert.equal(forms.consent.generalNewStockConsent, false);
  });

  it("2. Validates manual preference forms, builds PUT /preferences payload, and extracts catalog metadata", async () => {
    const products = [
      {
        id: "p1",
        name: "Sauvage Elixir",
        brand: "Dior",
        size: "60ml",
        fragranceFamily: "Woody Spicy",
        fragranceNotes: ["Nutmeg", "Lavender"],
        concentration: "Elixir",
        occasionTags: ["Evening", "Wedding"],
        isActive: true,
      },
      {
        id: "p2",
        name: "Archived Perfume",
        brand: "Hidden Brand",
        size: "30ml",
        isActive: false,
      },
    ];

    const suggestions = extractProductMetadataSuggestions(products);
    assert.deepEqual(suggestions.brands, ["Dior"]);
    assert.deepEqual(suggestions.fragranceNotes, ["Lavender", "Nutmeg"]);
    assert.deepEqual(suggestions.bottleSizes, ["60ml"]);

    assert.deepEqual(splitCsvTokens("Dior, dior , Creed, "), ["Dior", "Creed"]);
    assert.equal(toggleCsvToken("Dior", "Creed"), "Dior, Creed");
    assert.equal(toggleCsvToken("Dior, Creed", "dior"), "Creed");

    assert.throws(
      () =>
        buildManualPreferencesPayload({
          preferredBrandsCsv: "Dior",
          fragranceFamiliesCsv: "",
          fragranceNotesCsv: "",
          concentrationsCsv: "",
          bottleSizesCsv: "",
          occasionsCsv: "",
          budgetMin: "900",
          budgetMax: "500",
          staffNotes: "",
        }),
      /Minimum budget cannot exceed maximum budget/
    );

    const payload = buildManualPreferencesPayload({
      preferredBrandsCsv: "Dior, YSL, dior",
      fragranceFamiliesCsv: "Amber Floral",
      fragranceNotesCsv: "Vanilla, Oud",
      concentrationsCsv: "EDP, Elixir",
      bottleSizesCsv: "100ml",
      occasionsCsv: "Wedding, Evening",
      budgetMin: "400",
      budgetMax: "1500",
      staffNotes: "Prefers long-lasting scents",
    });

    assert.deepEqual(payload, {
      manualPreferredBrands: ["Dior", "YSL"],
      manualFragranceFamilies: ["Amber Floral"],
      manualFragranceNotes: ["Vanilla", "Oud"],
      manualConcentrations: ["EDP", "Elixir"],
      manualBottleSizes: ["100ml"],
      manualOccasions: ["Wedding", "Evening"],
      budgetMin: 400,
      budgetMax: 1500,
      staffNotes: "Prefers long-lasting scents",
    });

    let sentBody = null;
    const client = createQuickIntelligenceApiClient(async (_url, init) => {
      sentBody = JSON.parse(String(init?.body || "{}"));
      return {
        ok: true,
        status: 200,
        json: async () => ({ success: true, data: makeSampleProfile() }),
      };
    });

    await client.saveManualPreferences("cust_1", payload);
    assert.deepEqual(sentBody, payload);
  });

  it("3. Derived preferences are preserved when manual preferences are saved", async () => {
    const profiles = new Map([
      [
        "cust_1",
        {
          id: "prof_1",
          businessId: "biz_1",
          customerId: "cust_1",
          manualPreferredBrands: [],
          manualFragranceFamilies: [],
          manualFragranceNotes: [],
          manualCategories: [],
          manualConcentrations: [],
          manualBottleSizes: [],
          manualOccasions: [],
          budgetMin: null,
          budgetMax: null,
          staffNotes: null,
          generalNewStockConsent: false,
          derivedPreferredBrands: [{ value: "Chanel", count: 3, lastSeenAt: "2026-12-01" }],
          derivedFragranceFamilies: [{ value: "Floral", count: 3, lastSeenAt: "2026-12-01" }],
          derivedFragranceNotes: [{ value: "Rose", count: 3, lastSeenAt: "2026-12-01" }],
          derivedCategories: [{ value: "Perfumes", count: 3, lastSeenAt: "2026-12-01" }],
          derivedConcentrations: [{ value: "EDP", count: 3, lastSeenAt: "2026-12-01" }],
          derivedBottleSizes: [{ value: "100ml", count: 3, lastSeenAt: "2026-12-01" }],
          derivedPurchasedProducts: [
            { productId: "p_chanel", name: "Coco Mademoiselle", netQuantity: 3, netSpend: 2400 },
          ],
          derivedAverageSpend: 800,
          derivedValidOrderCount: 3,
          derivedNetUnitsCount: 3,
        },
      ],
    ]);

    const service = createCustomerIntelligenceService({
      ensureBusiness: async () => {},
      audit: async () => {},
      db: {
        customer: {
          findFirst: async ({ where }) =>
            where.id === "cust_1" && where.businessId === "biz_1"
              ? { id: "cust_1", businessId: "biz_1", name: "Nana", phone: "233551234567", isActive: true }
              : null,
        },
        customerPreferenceProfile: {
          findFirst: async () => profiles.get("cust_1") || null,
          update: async ({ data }) => {
            const next = { ...profiles.get("cust_1"), ...data };
            profiles.set("cust_1", next);
            return next;
          },
          create: async ({ data }) => data,
        },
        customerInterestedProduct: {
          findMany: async () => [],
        },
      },
    });

    const updated = await service.upsertManualPreferences({
      businessId: "biz_1",
      customerId: "cust_1",
      actorId: "user_worker",
      manualPreferredBrands: ["Tom Ford"],
      staffNotes: "Likes smoky oud",
    });

    assert.deepEqual(updated.manualPreferences.preferredBrands, ["Tom Ford"]);
    assert.deepEqual(updated.derivedPreferences.preferredBrands, [
      { value: "Chanel", count: 3, lastSeenAt: "2026-12-01" },
    ]);
    assert.equal(updated.derivedPreferences.validOrderCount, 3);
    assert.equal(updated.consent.generalNewStockConsent, false);
  });

  it("4. Searches existing perfumes, creates requests, and updates statuses via PATCH", async () => {
    const catalog = [
      { id: "p1", name: "Yara Moi", brand: "Lattafa", size: "100ml", fragranceFamily: "Sweet Floral", isActive: true },
      { id: "p2", name: "Baccarat Rouge 540", brand: "MFK", size: "70ml", fragranceFamily: "Amber", isActive: true },
      { id: "p3", name: "Archived Item", brand: "Old", size: "50ml", isActive: false },
    ];

    assert.equal(filterProductsForRequestSearch(catalog, "baccarat").length, 1);
    assert.equal(filterProductsForRequestSearch(catalog, "lattafa")[0].id, "p1");
    assert.equal(filterProductsForRequestSearch(catalog, "").length, 2);

    const calls = [];
    const client = createQuickIntelligenceApiClient(async (url, init) => {
      calls.push({ url, method: init?.method, body: init?.body ? JSON.parse(String(init.body)) : null });
      return {
        ok: true,
        status: init?.method === "POST" ? 201 : 200,
        json: async () => ({
          success: true,
          data: { id: "int_new", status: "ACTIVE", productId: "p2", notifyOnRestock: true },
        }),
      };
    });

    await client.createProductRequest({
      customerId: "cust_1",
      productId: "p2",
      priority: "HIGH",
      source: "CUSTOMER_REQUEST",
      notifyOnRestock: true,
      notes: "Notify when 70ml arrives",
    });

    await client.updateProductRequest("int_new", { status: "FULFILLED" });

    assert.equal(calls[0].url, "/api/customer-intelligence/interests");
    assert.equal(calls[0].method, "POST");
    assert.equal(calls[0].body.priority, "HIGH");
    assert.equal(calls[0].body.notifyOnRestock, true);

    assert.equal(calls[1].url, "/api/customer-intelligence/interests/int_new");
    assert.equal(calls[1].method, "PATCH");
    assert.deepEqual(calls[1].body, { status: "FULFILLED" });
  });

  it("5. Prevents duplicate active requests on client and handles HTTP 409 safely", async () => {
    const interests = [
      { id: "int_1", productId: "p1", status: "ACTIVE" },
      { id: "int_2", productId: "p2", status: "FULFILLED" },
    ];

    assert.equal(hasActiveInterestForProduct(interests, "p1"), true);
    assert.equal(hasActiveInterestForProduct(interests, "p2"), false);

    const client = createQuickIntelligenceApiClient(async () => ({
      ok: false,
      status: 409,
      json: async () => ({ success: false, error: "ACTIVE_INTEREST_EXISTS: already active" }),
    }));

    await assert.rejects(
      () =>
        client.createProductRequest({
          customerId: "cust_1",
          productId: "p1",
          priority: "NORMAL",
          source: "CUSTOMER_REQUEST",
          notifyOnRestock: true,
          notes: null,
        }),
      /An active restock request already exists for this customer and perfume/
    );
  });

  it("6. Keeps general consent separate from restock requests and never auto-enables it", async () => {
    assert.equal(INITIAL_REQUEST_FORM_STATE.notifyOnRestock, false);

    const formsFromEmpty = mapProfileToFormStates({
      customer: { id: "c1", phone: "233551234567" },
      manualPreferences: { preferredBrands: ["Dior"] },
      consent: undefined,
    });
    assert.equal(formsFromEmpty.consent.generalNewStockConsent, false);

    let consentPayload = null;
    const client = createQuickIntelligenceApiClient(async (url, init) => {
      assert.equal(url, "/api/customer-intelligence/profiles/cust_1/consent");
      consentPayload = JSON.parse(String(init?.body || "{}"));
      return {
        ok: true,
        status: 200,
        json: async () => ({
          success: true,
          data: makeSampleProfile({
            consent: {
              generalNewStockConsent: true,
              generalConsentUpdatedAt: "2026-12-10T12:00:00.000Z",
              generalConsentNotes: "Customer opted in at counter",
            },
          }),
        }),
      };
    });

    const updated = await client.saveGeneralConsent("cust_1", {
      generalNewStockConsent: true,
      generalConsentNotes: "Customer opted in at counter",
    });

    assert.deepEqual(consentPayload, {
      generalNewStockConsent: true,
      generalConsentNotes: "Customer opted in at counter",
    });
    assert.equal(updated.consent.generalNewStockConsent, true);
  });

  it("7. Enforces shared OWNER/WORKER authentication and tenant isolation across API routes", () => {
    const profileRoute = readRepoFile("src/app/api/customer-intelligence/profiles/[customerId]/route.ts");
    const prefsRoute = readRepoFile("src/app/api/customer-intelligence/profiles/[customerId]/preferences/route.ts");
    const consentRoute = readRepoFile("src/app/api/customer-intelligence/profiles/[customerId]/consent/route.ts");
    const interestsRoute = readRepoFile("src/app/api/customer-intelligence/interests/route.ts");
    const interestByIdRoute = readRepoFile("src/app/api/customer-intelligence/interests/[id]/route.ts");

    for (const src of [profileRoute, prefsRoute, consentRoute, interestsRoute, interestByIdRoute]) {
      assert.match(src, /requireAuth\(request\)/);
      assert.match(src, /auth!\.businessId/);
      assert.doesNotMatch(src, /allowedRoles:\s*\[\s*"OWNER"\s*\]/);
    }
  });

  it("8. Redacts averageSpend and netSpend for WORKER across profile GET, preferences PUT, and consent PUT", () => {
    const raw = makeSampleProfile();

    const workerView = sanitizeCustomerIntelligenceProfileForRole(raw, "WORKER");
    assert.equal(workerView.derivedPreferences.averageSpend, null);
    assert.equal(workerView.derivedPreferences.purchasedProducts[0].netSpend, undefined);
    assert.equal(workerView.derivedPreferences.purchasedProducts[0].netQuantity, 2);

    const ownerView = sanitizeCustomerIntelligenceProfileForRole(raw, "OWNER");
    assert.equal(ownerView.derivedPreferences.averageSpend, 800);
    assert.equal(ownerView.derivedPreferences.purchasedProducts[0].netSpend, 1600);

    const profileRoute = readRepoFile("src/app/api/customer-intelligence/profiles/[customerId]/route.ts");
    const prefsRoute = readRepoFile("src/app/api/customer-intelligence/profiles/[customerId]/preferences/route.ts");
    const consentRoute = readRepoFile("src/app/api/customer-intelligence/profiles/[customerId]/consent/route.ts");

    for (const src of [profileRoute, prefsRoute, consentRoute]) {
      assert.match(src, /sanitizeCustomerIntelligenceProfileForRole\(/);
    }

    const sheetSrc = readRepoFile("src/components/customer-intelligence/QuickSalesIntelligenceSheet.tsx");
    assert.match(sheetSrc, /if\s*\(\s*userRole\s*===\s*"WORKER"\s*\)\s*return\s*false/);
  });

  it("9. Preserves unsaved edits on failed save and guards against duplicate submissions", async () => {
    const client = createQuickIntelligenceApiClient(async () => ({
      ok: false,
      status: 500,
      json: async () => ({ success: false, error: "Temporary database error" }),
    }));

    await assert.rejects(
      () =>
        client.saveManualPreferences(
          "cust_1",
          buildManualPreferencesPayload({
            preferredBrandsCsv: "Creed",
            fragranceFamiliesCsv: "",
            fragranceNotesCsv: "",
            concentrationsCsv: "",
            bottleSizesCsv: "",
            occasionsCsv: "",
            budgetMin: "",
            budgetMax: "",
            staffNotes: "Keep unsaved input",
          })
        ),
      /Temporary database error/
    );

    const sheetSrc = readRepoFile("src/components/customer-intelligence/QuickSalesIntelligenceSheet.tsx");
    assert.match(sheetSrc, /submitLockRef/);
    assert.match(sheetSrc, /setPrefsForm\(mapped\.preferences\)/);
    assert.match(sheetSrc, /setConsentForm\(mapped\.consent\)/);
    // Switching tabs must not clear form state
    assert.match(sheetSrc, /handleTabChange[\s\S]*setActiveTab\(nextTab\)/);
    // Only loads when open and customerId exists
    assert.match(sheetSrc, /if\s*\(\s*isOpen\s*&&\s*customerId\s*\)/);
  });

  it("10. Uses responsive Sheet container and keeps checkout calculations & financial logic isolated", () => {
    const sheetSrc = readRepoFile("src/components/customer-intelligence/QuickSalesIntelligenceSheet.tsx");
    assert.match(sheetSrc, /<Sheet[\s\S]*size="lg"/);
    assert.match(sheetSrc, /overflow-x-auto/);
    assert.match(sheetSrc, /Notify on restock for this perfume/);
    assert.doesNotMatch(sheetSrc, /\/api\/sales/);
    assert.doesNotMatch(sheetSrc, /\/api\/debt/);
  });
});
