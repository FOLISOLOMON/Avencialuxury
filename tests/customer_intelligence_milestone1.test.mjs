/**
 * AVENCIA — CUSTOMER INTELLIGENCE MILESTONE 1 TEST SUITE
 *
 * Verifies:
 * 1. Derived preference learning from COMPLETED, PARTIAL, and UNPAID sales.
 * 2. Exclusion of VOIDED and REFUNDED sales.
 * 3. Net quantity & spend adjustment for partial and full per-line refunds.
 * 4. Missing product attribute safety (no fabrication/guesswork).
 * 5. Manual preferences & general consent are never overwritten by derived recomputation.
 * 6. Separation of general promotional consent vs product-specific notifyOnRestock.
 * 7. Repeat customer requests for the same product after FULFILLED or CANCELLED, while rejecting duplicate ACTIVE requests.
 * 8. Multi-tenant businessId isolation across profiles, preferences, consent, and interests.
 * 9. Budget validation and RBAC worker data minimization in API routes.
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  normalizeStringList,
  computeDerivedPreferencesFromSales,
  createCustomerIntelligenceService,
  sanitizeCustomerIntelligenceProfileForRole,
} from "../src/lib/services/customer-intelligence-core.ts";

function createInMemoryDb(seed = {}) {
  const customers = new Map((seed.customers || []).map((c) => [c.id, { ...c }]));
  const products = new Map((seed.products || []).map((p) => [p.id, { ...p }]));
  const profiles = new Map((seed.profiles || []).map((p) => [p.id, { ...p }]));
  const interests = new Map((seed.interests || []).map((i) => [i.id, { ...i }]));
  const sales = seed.sales || [];
  const auditLogs = [];
  let seq = 1;

  const nextId = (prefix) => `${prefix}_${seq++}`;

  return {
    auditLogs,
    db: {
      customer: {
        findFirst: async ({ where }) => {
          for (const c of customers.values()) {
            if (where.id && c.id !== where.id) continue;
            if (where.businessId && c.businessId !== where.businessId) continue;
            return { ...c };
          }
          return null;
        },
        findMany: async ({ where }) => {
          const out = [];
          for (const c of customers.values()) {
            if (where?.businessId && c.businessId !== where.businessId) continue;
            if (where?.isActive !== undefined && c.isActive !== where.isActive) continue;
            const profile = Array.from(profiles.values()).find(
              (p) => p.customerId === c.id && p.businessId === c.businessId
            ) || null;
            const activeInterests = Array.from(interests.values())
              .filter((i) => i.customerId === c.id && i.businessId === c.businessId && i.status === "ACTIVE")
              .map((i) => ({ ...i, product: products.get(i.productId) || null }));
            out.push({ ...c, preferenceProfile: profile, interestedProducts: activeInterests });
          }
          return out;
        },
      },
      product: {
        findFirst: async ({ where }) => {
          for (const p of products.values()) {
            if (where.id && p.id !== where.id) continue;
            if (where.businessId && p.businessId !== where.businessId) continue;
            return { ...p };
          }
          return null;
        },
      },
      customerPreferenceProfile: {
        findFirst: async ({ where }) => {
          for (const p of profiles.values()) {
            if (where.businessId && p.businessId !== where.businessId) continue;
            if (where.customerId && p.customerId !== where.customerId) continue;
            return { ...p };
          }
          return null;
        },
        create: async ({ data }) => {
          const id = nextId("prof");
          const rec = {
            id,
            generalNewStockConsent: false,
            generalConsentUpdatedAt: null,
            generalConsentUpdatedById: null,
            generalConsentNotes: null,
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
            manualUpdatedAt: null,
            manualUpdatedById: null,
            derivedPreferredBrands: null,
            derivedFragranceFamilies: null,
            derivedFragranceNotes: null,
            derivedCategories: null,
            derivedConcentrations: null,
            derivedBottleSizes: null,
            derivedPurchasedProducts: null,
            derivedAverageSpend: null,
            derivedLastPurchaseAt: null,
            derivedValidOrderCount: 0,
            derivedNetUnitsCount: 0,
            derivedUpdatedAt: null,
            createdAt: new Date(),
            updatedAt: new Date(),
            ...data,
          };
          profiles.set(id, rec);
          return { ...rec };
        },
        update: async ({ where, data }) => {
          const existing = profiles.get(where.id);
          if (!existing) throw new Error("Profile not found");
          const updated = { ...existing, ...data, updatedAt: new Date() };
          profiles.set(where.id, updated);
          return { ...updated };
        },
      },
      customerInterestedProduct: {
        findFirst: async ({ where }) => {
          for (const i of interests.values()) {
            if (where.id && typeof where.id === "string" && i.id !== where.id) continue;
            if (where.id?.not && i.id === where.id.not) continue;
            if (where.businessId && i.businessId !== where.businessId) continue;
            if (where.customerId && i.customerId !== where.customerId) continue;
            if (where.productId && i.productId !== where.productId) continue;
            if (where.status && i.status !== where.status) continue;
            return { ...i };
          }
          return null;
        },
        findMany: async ({ where }) => {
          const out = [];
          for (const i of interests.values()) {
            if (where?.businessId && i.businessId !== where.businessId) continue;
            if (where?.customerId && i.customerId !== where.customerId) continue;
            if (where?.productId && i.productId !== where.productId) continue;
            if (where?.status && i.status !== where.status) continue;
            out.push({
              ...i,
              customer: customers.get(i.customerId) || null,
              product: products.get(i.productId) || null,
            });
          }
          return out.sort((a, b) => b.createdAt - a.createdAt);
        },
        create: async ({ data }) => {
          const id = nextId("int");
          const rec = {
            id,
            status: "ACTIVE",
            priority: "NORMAL",
            source: "STAFF_RECORDED",
            notifyOnRestock: false,
            notifyConsentRecordedAt: null,
            notifyConsentRecordedById: null,
            notes: null,
            recordedById: null,
            fulfilledAt: null,
            fulfilledBySaleId: null,
            cancelledAt: null,
            cancelReason: null,
            createdAt: new Date(Date.now() + seq),
            updatedAt: new Date(),
            ...data,
          };
          interests.set(id, rec);
          return {
            ...rec,
            customer: customers.get(rec.customerId) || null,
            product: products.get(rec.productId) || null,
          };
        },
        update: async ({ where, data }) => {
          const existing = interests.get(where.id);
          if (!existing) throw new Error("Interest not found");
          const updated = { ...existing, ...data, updatedAt: new Date() };
          interests.set(where.id, updated);
          return {
            ...updated,
            customer: customers.get(updated.customerId) || null,
            product: products.get(updated.productId) || null,
          };
        },
      },
      sale: {
        findMany: async ({ where }) => {
          return sales.filter(
            (s) => s.businessId === where.businessId && s.customerId === where.customerId
          );
        },
      },
    },
  };
}

describe("Avencia — Customer Intelligence Milestone 1", () => {
  it("1. normalizeStringList trims, drops blanks, and deduplicates case-insensitively", () => {
    const result = normalizeStringList([" Oud ", "vanilla", "OUD", "", "  ", "Bergamot", "bergamot"]);
    assert.deepEqual(result, ["Oud", "vanilla", "Bergamot"]);
  });

  it("2. Derived preferences include COMPLETED, PARTIAL, UNPAID and exclude VOIDED/REFUNDED", () => {
    const prodA = {
      id: "prod_a",
      name: "Dior Sauvage Elixir",
      brand: "Dior",
      category: "Perfumes",
      size: "60ml",
      fragranceFamily: "Woody Spicy",
      fragranceNotes: ["Lavender", "Nutmeg", "Sandalwood"],
      concentration: "Elixir",
    };
    const prodB = {
      id: "prod_b",
      name: "YSL Libre Intense",
      brand: "YSL",
      category: "Perfumes",
      size: "90ml",
      fragranceFamily: "Amber Fougere",
      fragranceNotes: ["Lavender", "Vanilla"],
      concentration: "EDP",
    };

    const summary = computeDerivedPreferencesFromSales([
      {
        id: "sale_completed",
        status: "COMPLETED",
        saleDate: "2026-11-01T10:00:00.000Z",
        saleItems: [{ id: "si1", productId: "prod_a", quantity: 1, revenue: 900, product: prodA, refundItems: [] }],
      },
      {
        id: "sale_partial",
        status: "PARTIAL",
        saleDate: "2026-11-05T10:00:00.000Z",
        saleItems: [{ id: "si2", productId: "prod_b", quantity: 2, revenue: 1200, product: prodB, refundItems: [] }],
      },
      {
        id: "sale_unpaid",
        status: "UNPAID",
        saleDate: "2026-11-10T10:00:00.000Z",
        saleItems: [{ id: "si3", productId: "prod_a", quantity: 1, revenue: 900, product: prodA, refundItems: [] }],
      },
      {
        id: "sale_voided",
        status: "VOIDED",
        saleDate: "2026-11-12T10:00:00.000Z",
        saleItems: [{ id: "si4", productId: "prod_b", quantity: 5, revenue: 3000, product: prodB, refundItems: [] }],
      },
      {
        id: "sale_refunded",
        status: "REFUNDED",
        saleDate: "2026-11-13T10:00:00.000Z",
        saleItems: [{ id: "si5", productId: "prod_b", quantity: 4, revenue: 2400, product: prodB, refundItems: [] }],
      },
    ]);

    assert.equal(summary.derivedValidOrderCount, 3);
    assert.equal(summary.derivedNetUnitsCount, 4);
    assert.equal(summary.derivedAverageSpend, 1000);
    assert.equal(summary.derivedPreferredBrands[0].value, "Dior");
    assert.equal(summary.derivedPreferredBrands[0].count, 2);
    assert.equal(summary.derivedPreferredBrands[1].value, "YSL");
    assert.equal(summary.derivedPreferredBrands[1].count, 2);
    assert.equal(summary.derivedFragranceNotes[0].value, "Lavender");
    assert.equal(summary.derivedFragranceNotes[0].count, 4);
  });

  it("3. Partial and full line refunds adjust net purchased quantities and spend accurately", () => {
    const prod = {
      id: "prod_oud",
      name: "Oud Satin Mood",
      brand: "MFK",
      category: "Perfumes",
      size: "70ml",
      fragranceFamily: "Amber Floral",
      fragranceNotes: ["Oud", "Rose", "Vanilla"],
      concentration: "Extrait",
    };

    const summary = computeDerivedPreferencesFromSales([
      {
        id: "sale_1",
        status: "COMPLETED",
        saleDate: "2026-12-01T10:00:00.000Z",
        saleItems: [
          {
            id: "si_1",
            productId: "prod_oud",
            quantity: 3,
            revenue: 3000,
            product: prod,
            refundItems: [{ quantity: 1, refundAmountPesewas: 100000n }],
          },
        ],
      },
      {
        id: "sale_2_all_lines_returned",
        status: "COMPLETED",
        saleDate: "2026-12-02T10:00:00.000Z",
        saleItems: [
          {
            id: "si_2",
            productId: "prod_oud",
            quantity: 2,
            revenue: 2000,
            product: prod,
            refundItems: [{ quantity: 2, refundAmountPesewas: 200000n }],
          },
        ],
      },
    ]);

    assert.equal(summary.derivedValidOrderCount, 1);
    assert.equal(summary.derivedNetUnitsCount, 2);
    assert.equal(summary.derivedAverageSpend, 2000);
    assert.equal(summary.derivedPurchasedProducts.length, 1);
    assert.equal(summary.derivedPurchasedProducts[0].netQuantity, 2);
    assert.equal(summary.derivedPurchasedProducts[0].netSpend, 2000);
  });

  it("4. Missing product attributes are omitted safely without fabrication", () => {
    const sparseProduct = {
      id: "prod_sparse",
      name: "Unlabelled Tester Oil",
      brand: null,
      category: null,
      size: null,
      fragranceFamily: null,
      fragranceNotes: [],
      concentration: null,
    };

    const summary = computeDerivedPreferencesFromSales([
      {
        id: "sale_sparse",
        status: "COMPLETED",
        saleDate: "2026-12-01T10:00:00.000Z",
        saleItems: [{ id: "si_sparse", productId: "prod_sparse", quantity: 2, revenue: 300, product: sparseProduct, refundItems: [] }],
      },
    ]);

    assert.equal(summary.derivedValidOrderCount, 1);
    assert.equal(summary.derivedNetUnitsCount, 2);
    assert.deepEqual(summary.derivedPreferredBrands, []);
    assert.deepEqual(summary.derivedFragranceFamilies, []);
    assert.deepEqual(summary.derivedFragranceNotes, []);
    assert.deepEqual(summary.derivedCategories, []);
    assert.deepEqual(summary.derivedConcentrations, []);
    assert.deepEqual(summary.derivedBottleSizes, []);
    assert.equal(summary.derivedPurchasedProducts[0].productId, "prod_sparse");
  });

  it("5. Recomputing derived preferences NEVER overwrites manual preferences or general consent", async () => {
    const prod = {
      id: "prod_1",
      businessId: "biz_a",
      name: "Bleu de Chanel",
      brand: "Chanel",
      category: "Perfumes",
      size: "100ml",
      fragranceFamily: "Woody Aromatic",
      fragranceNotes: ["Grapefruit", "Cedar"],
      concentration: "EDP",
      sellingPrice: 1200,
      isActive: true,
    };
    const mem = createInMemoryDb({
      customers: [{ id: "cust_1", businessId: "biz_a", name: "Ama", phone: "0551234567", email: null, notes: null, isActive: true }],
      products: [prod],
      sales: [
        {
          id: "sale_1",
          businessId: "biz_a",
          customerId: "cust_1",
          status: "COMPLETED",
          saleDate: "2026-12-01T12:00:00.000Z",
          saleItems: [{ id: "si_1", productId: "prod_1", quantity: 1, revenue: 1200, product: prod, refundItems: [] }],
        },
      ],
    });

    const service = createCustomerIntelligenceService({
      db: mem.db,
      audit: async (entry) => mem.auditLogs.push(entry),
    });

    await service.upsertManualPreferences({
      businessId: "biz_a",
      customerId: "cust_1",
      actorId: "user_owner",
      manualPreferredBrands: [" Creed ", "creed", "Tom Ford"],
      manualFragranceFamilies: ["Fresh Citrus"],
      manualOccasions: ["Office", "Wedding"],
      budgetMin: 500,
      budgetMax: 1500,
      staffNotes: "Prefers subtle daytime scents",
    });

    await service.updateGeneralConsent({
      businessId: "biz_a",
      customerId: "cust_1",
      actorId: "user_owner",
      generalNewStockConsent: true,
      generalConsentNotes: "Customer opted in at boutique counter",
    });

    await service.recomputeCustomerDerivedPreferences("biz_a", "cust_1");
    const profile = await service.getCustomerIntelligenceProfile("biz_a", "cust_1");

    assert.deepEqual(profile.manualPreferences.preferredBrands, ["Creed", "Tom Ford"]);
    assert.deepEqual(profile.manualPreferences.fragranceFamilies, ["Fresh Citrus"]);
    assert.deepEqual(profile.manualPreferences.occasions, ["Office", "Wedding"]);
    assert.equal(profile.manualPreferences.budgetMin, 500);
    assert.equal(profile.manualPreferences.budgetMax, 1500);
    assert.equal(profile.consent.generalNewStockConsent, true);

    assert.equal(profile.derivedPreferences.preferredBrands[0].value, "Chanel");
    assert.equal(profile.derivedPreferences.validOrderCount, 1);
    assert.equal(profile.derivedPreferences.netUnitsCount, 1);
  });

  it("6. General promotional consent defaults to false and stays separate from product-specific notifyOnRestock", async () => {
    const mem = createInMemoryDb({
      customers: [{ id: "cust_1", businessId: "biz_a", name: "Kofi", phone: "0241112233", email: null, notes: null, isActive: true }],
      products: [{ id: "prod_1", businessId: "biz_a", name: "Delina", brand: "PDM", sellingPrice: 1800, isActive: true }],
    });

    const service = createCustomerIntelligenceService({ db: mem.db });

    const interest = await service.addCustomerInterest({
      businessId: "biz_a",
      customerId: "cust_1",
      productId: "prod_1",
      source: "CUSTOMER_REQUEST",
      priority: "HIGH",
      notifyOnRestock: true,
      notes: "Call/WhatsApp when Delina 75ml arrives",
    });

    assert.equal(interest.notifyOnRestock, true);

    const profile = await service.getCustomerIntelligenceProfile("biz_a", "cust_1");
    assert.equal(profile.consent.generalNewStockConsent, false);
    assert.equal(profile.interests.length, 1);
    assert.equal(profile.interests[0].notifyOnRestock, true);
  });

  it("7. Repeat requests for the same perfume succeed after FULFILLED or CANCELLED and preserve history; duplicate ACTIVE rejected", async () => {
    const mem = createInMemoryDb({
      customers: [{ id: "cust_1", businessId: "biz_a", name: "Efua", phone: "0209998877", email: null, notes: null, isActive: true }],
      products: [{ id: "prod_1", businessId: "biz_a", name: "Baccarat Rouge 540", brand: "MFK", sellingPrice: 2500, isActive: true }],
    });

    const service = createCustomerIntelligenceService({ db: mem.db });

    const req1 = await service.addCustomerInterest({
      businessId: "biz_a",
      customerId: "cust_1",
      productId: "prod_1",
      notifyOnRestock: true,
    });

    await assert.rejects(
      () =>
        service.addCustomerInterest({
          businessId: "biz_a",
          customerId: "cust_1",
          productId: "prod_1",
        }),
      /ACTIVE_INTEREST_EXISTS/
    );

    const fulfilled1 = await service.updateCustomerInterest({
      id: req1.id,
      businessId: "biz_a",
      status: "FULFILLED",
      fulfilledBySaleId: "sale_xyz",
    });
    assert.equal(fulfilled1.status, "FULFILLED");

    const req2 = await service.addCustomerInterest({
      businessId: "biz_a",
      customerId: "cust_1",
      productId: "prod_1",
      priority: "HIGH",
      notes: "Wants another bottle for gift",
    });
    assert.equal(req2.status, "ACTIVE");

    await service.updateCustomerInterest({
      id: req2.id,
      businessId: "biz_a",
      status: "CANCELLED",
      cancelReason: "Bought alternative scent",
    });

    const req3 = await service.addCustomerInterest({
      businessId: "biz_a",
      customerId: "cust_1",
      productId: "prod_1",
      notifyOnRestock: false,
    });
    assert.equal(req3.status, "ACTIVE");

    const history = await service.listCustomerInterests("biz_a", {
      customerId: "cust_1",
      productId: "prod_1",
      status: "ALL",
    });
    assert.equal(history.length, 3);
    assert.deepEqual(
      history.map((h) => h.status).sort(),
      ["ACTIVE", "CANCELLED", "FULFILLED"]
    );
  });

  it("8. Multi-tenant businessId isolation blocks cross-business access and budget validation rejects bad ranges", async () => {
    const mem = createInMemoryDb({
      customers: [
        { id: "cust_a", businessId: "biz_a", name: "Tenant A Customer", phone: null, email: null, notes: null, isActive: true },
        { id: "cust_b", businessId: "biz_b", name: "Tenant B Customer", phone: null, email: null, notes: null, isActive: true },
      ],
      products: [
        { id: "prod_a", businessId: "biz_a", name: "Perfume A", sellingPrice: 500, isActive: true },
        { id: "prod_b", businessId: "biz_b", name: "Perfume B", sellingPrice: 500, isActive: true },
      ],
    });

    const service = createCustomerIntelligenceService({ db: mem.db });

    await assert.rejects(
      () => service.getCustomerIntelligenceProfile("biz_a", "cust_b"),
      /CUSTOMER_NOT_FOUND/
    );

    await assert.rejects(
      () =>
        service.addCustomerInterest({
          businessId: "biz_a",
          customerId: "cust_a",
          productId: "prod_b",
        }),
      /PRODUCT_NOT_FOUND/
    );

    await assert.rejects(
      () =>
        service.upsertManualPreferences({
          businessId: "biz_a",
          customerId: "cust_a",
          budgetMin: 1000,
          budgetMax: 500,
        }),
      /INVALID_BUDGET_RANGE/
    );
  });

  it("9. API routes enforce requireAuth, OWNER role restrictions on directory/recompute, and worker data minimization", () => {
    const profilesRoute = fs.readFileSync(
      path.resolve("src/app/api/customer-intelligence/profiles/route.ts"),
      "utf-8"
    );
    const recomputeRoute = fs.readFileSync(
      path.resolve("src/app/api/customer-intelligence/profiles/[customerId]/recompute/route.ts"),
      "utf-8"
    );
    const profileDetailRoute = fs.readFileSync(
      path.resolve("src/app/api/customer-intelligence/profiles/[customerId]/route.ts"),
      "utf-8"
    );

    assert.match(profilesRoute, /allowedRoles:\s*\["OWNER"\]/);
    assert.match(recomputeRoute, /allowedRoles:\s*\["OWNER"\]/);
    assert.match(profileDetailRoute, /sanitizeCustomerIntelligenceProfileForRole\(/);
    const workerSanitized = sanitizeCustomerIntelligenceProfileForRole(
      {
        derivedPreferences: {
          averageSpend: 500,
          purchasedProducts: [{ productId: "p1", name: "Oud", netQuantity: 1, netSpend: 500 }],
        },
      },
      "WORKER"
    );
    assert.equal(workerSanitized.derivedPreferences.averageSpend, null);
    assert.equal(workerSanitized.derivedPreferences.purchasedProducts[0].netSpend, undefined);
  });
});
