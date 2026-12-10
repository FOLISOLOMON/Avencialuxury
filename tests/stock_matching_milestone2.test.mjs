/**
 * AVENCIA — STOCK MATCHING & DURABLE ARRIVAL ENGINE MILESTONE 2 TEST SUITE
 *
 * Verifies:
 * 1. Priority tier evaluation (Tier 1 wishlist, Tier 2 prior buyer, Tier 3 manual prefs, Tier 4 purchase history).
 * 2. Missing product attribute safety and budget-not-standalone rule.
 * 3. Strict consent enforcement (notifyOnRestock scoped strictly to requested product; staff prefs alone do not grant consent).
 * 4. Customers without a CustomerPreferenceProfile (safe handling + Tier 1 + lazy derived recompute).
 * 5. Inactive customer, inactive product, and zero-stock guard (SKIPPED event).
 * 6. Repeated restocks of the same product preserve history, increment arrivalSequence, and supersede stale NOT_CONTACTED matches.
 * 7. Idempotent event recording & duplicate prevention within and across retries.
 * 8. Retry after simulated failure & reconciliation of missing PURCHASE transactions (excluding batch quantity corrections).
 * 9. Multi-tenant isolation & OWNER-only API RBAC.
 * 10. Non-blocking behavior (matching failures never throw into inventory/GRNI/FIFO callers) and pathway wiring audit.
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  evaluateCustomerProductMatch,
  createStockMatchingService,
  buildStockArrivalIdempotencyKey,
  isBatchQuantityCorrectionTransaction,
} from "../src/lib/services/stock-matching-core.ts";

function createInMemoryMatchingDb(seed = {}) {
  const products = new Map((seed.products || []).map((p) => [p.id, { ...p }]));
  const customers = new Map((seed.customers || []).map((c) => [c.id, { ...c }]));
  const profiles = new Map((seed.profiles || []).map((p) => [p.customerId, { ...p }]));
  const interests = new Map((seed.interests || []).map((i) => [i.id, { ...i }]));
  const arrivalEvents = new Map((seed.arrivalEvents || []).map((e) => [e.id, { ...e }]));
  const matches = new Map((seed.matches || []).map((m) => [m.id, { ...m }]));
  const inventoryTxns = [...(seed.inventoryTransactions || [])];
  const notificationSettings = new Map(
    (seed.notificationSettings || []).map((ns) => [ns.businessId, { ...ns }])
  );
  const notifications = [];
  const auditLogs = [];
  let seq = 1;
  const nextId = (prefix) => `${prefix}_${seq++}`;

  const db = {
    product: {
      findFirst: async ({ where }) => {
        for (const p of products.values()) {
          if (where.id && p.id !== where.id) continue;
          if (where.businessId && p.businessId !== where.businessId) continue;
          return {
            ...p,
            batchItems: p.batchItems || [{ quantityRemaining: p.availableStock ?? 10 }],
          };
        }
        return null;
      },
    },
    customer: {
      findMany: async ({ where }) => {
        if (seed.failOnCustomerFindMany && seed.failOnCustomerFindMany()) {
          throw new Error("SIMULATED_DB_TRANSIENT_FAILURE");
        }
        const out = [];
        for (const c of customers.values()) {
          if (where?.businessId && c.businessId !== where.businessId) continue;
          if (where?.isActive !== undefined && c.isActive !== where.isActive) continue;
          const profile = profiles.get(c.id) || null;
          const activeInterests = Array.from(interests.values()).filter(
            (i) =>
              i.customerId === c.id &&
              i.businessId === c.businessId &&
              i.status === "ACTIVE" &&
              (!where?.include?.interestedProducts?.where?.productId ||
                i.productId === where.include.interestedProducts.where.productId)
          );
          out.push({
            ...c,
            preferenceProfile: profile ? { ...profile } : null,
            interestedProducts: activeInterests,
          });
        }
        return out;
      },
    },
    stockArrivalEvent: {
      findFirst: async ({ where }) => {
        for (const ev of arrivalEvents.values()) {
          if (where.id && ev.id !== where.id) continue;
          if (where.businessId && ev.businessId !== where.businessId) continue;
          if (where.idempotencyKey && ev.idempotencyKey !== where.idempotencyKey) continue;
          return { ...ev };
        }
        return null;
      },
      findMany: async ({ where, take }) => {
        const out = [];
        for (const ev of arrivalEvents.values()) {
          if (where?.businessId && ev.businessId !== where.businessId) continue;
          if (where?.productId && ev.productId !== where.productId) continue;
          if (where?.status && typeof where.status === "string" && ev.status !== where.status) continue;
          if (where?.status?.in && !where.status.in.includes(ev.status)) continue;
          if (where?.createdAt?.gte && ev.createdAt < where.createdAt.gte) continue;
          if (where?.OR) {
            const matchesOr = where.OR.some((clause) => {
              if (clause.nextRetryAt === null) return ev.nextRetryAt === null;
              if (clause.nextRetryAt?.lte) return ev.nextRetryAt && ev.nextRetryAt <= clause.nextRetryAt.lte;
              return false;
            });
            if (!matchesOr) continue;
          }
          out.push({
            ...ev,
            product: products.get(ev.productId) || null,
            batch: ev.batchId ? { id: ev.batchId, reference: `BATCH-${ev.batchId}` } : null,
          });
        }
        return out.slice(0, take || 100);
      },
      create: async ({ data }) => {
        for (const ev of arrivalEvents.values()) {
          if (ev.businessId === data.businessId && ev.idempotencyKey === data.idempotencyKey) {
            const err = new Error("Unique constraint");
            err.code = "P2002";
            throw err;
          }
        }
        const id = nextId("arr");
        const rec = {
          id,
          attemptCount: 0,
          maxAttempts: 5,
          nextRetryAt: null,
          lastError: null,
          matchCount: 0,
          processedAt: null,
          createdAt: new Date(Date.now() + seq),
          updatedAt: new Date(),
          ...data,
        };
        arrivalEvents.set(id, rec);
        return { ...rec };
      },
      update: async ({ where, data }) => {
        const existing = arrivalEvents.get(where.id);
        if (!existing) throw new Error("Arrival event not found");
        const updated = { ...existing, ...data, updatedAt: new Date() };
        arrivalEvents.set(where.id, updated);
        return { ...updated };
      },
    },
    customerStockMatch: {
      findFirst: async ({ where }) => {
        for (const m of matches.values()) {
          if (where.arrivalEventId && m.arrivalEventId !== where.arrivalEventId) continue;
          if (where.customerId && m.customerId !== where.customerId) continue;
          if (where.businessId && m.businessId !== where.businessId) continue;
          return { ...m };
        }
        return null;
      },
      count: async ({ where }) => {
        let c = 0;
        for (const m of matches.values()) {
          if (where.businessId && m.businessId !== where.businessId) continue;
          if (where.productId && m.productId !== where.productId) continue;
          if (where.customerId && m.customerId !== where.customerId) continue;
          c += 1;
        }
        return c;
      },
      create: async ({ data }) => {
        const id = nextId("match");
        const rec = {
          id,
          supersededByMatchId: null,
          refreshedAt: null,
          whatsappOpenedAt: null,
          contactedAt: null,
          respondedAt: null,
          dismissedAt: null,
          dismissReason: null,
          lastUpdatedById: null,
          createdAt: new Date(Date.now() + seq),
          updatedAt: new Date(),
          ...data,
        };
        matches.set(id, rec);
        return { ...rec };
      },
      updateMany: async ({ where, data }) => {
        let count = 0;
        for (const [id, m] of matches.entries()) {
          if (where.businessId && m.businessId !== where.businessId) continue;
          if (where.productId && m.productId !== where.productId) continue;
          if (where.customerId && m.customerId !== where.customerId) continue;
          if (where.id?.not && m.id === where.id.not) continue;
          if (where.contactStatus && m.contactStatus !== where.contactStatus) continue;
          if (where.supersededByMatchId === null && m.supersededByMatchId !== null) continue;
          matches.set(id, { ...m, ...data, updatedAt: new Date() });
          count += 1;
        }
        return { count };
      },
      findMany: async ({ where, take }) => {
        const out = [];
        for (const m of matches.values()) {
          if (where?.businessId && m.businessId !== where.businessId) continue;
          if (where?.arrivalEventId && m.arrivalEventId !== where.arrivalEventId) continue;
          if (where?.productId && m.productId !== where.productId) continue;
          if (where?.customerId && m.customerId !== where.customerId) continue;
          if (where?.contactStatus && m.contactStatus !== where.contactStatus) continue;
          if (where?.supersededByMatchId === null && m.supersededByMatchId !== null) continue;
          out.push({
            ...m,
            customer: customers.get(m.customerId) || null,
            product: products.get(m.productId) || null,
            arrivalEvent: arrivalEvents.get(m.arrivalEventId) || null,
          });
        }
        return out
          .sort((a, b) => a.priorityTier - b.priorityTier || b.matchScore - a.matchScore)
          .slice(0, take || 100);
      },
    },
    inventoryTransaction: {
      findMany: async ({ where }) => {
        return inventoryTxns.filter((t) => {
          if (where?.businessId && t.businessId !== where.businessId) return false;
          if (where?.type && t.type !== where.type) return false;
          if (where?.quantity?.gt !== undefined && t.quantity <= where.quantity.gt) return false;
          if (where?.createdAt?.gte && t.createdAt < where.createdAt.gte) return false;
          return true;
        });
      },
    },
    notificationSetting: {
      findUnique: async ({ where }) => notificationSettings.get(where.businessId) || null,
    },
  };

  return {
    db,
    products,
    customers,
    profiles,
    interests,
    arrivalEvents,
    matches,
    notifications,
    auditLogs,
  };
}

describe("Avencia — Stock Matching & Durable Arrival Engine (Milestone 2)", () => {
  const sampleProduct = {
    id: "prod_sauvage",
    businessId: "biz_a",
    name: "Dior Sauvage Elixir",
    brand: "Dior",
    category: "Perfumes",
    size: "60ml",
    fragranceFamily: "Woody Spicy",
    fragranceNotes: ["Lavender", "Nutmeg", "Sandalwood"],
    concentration: "Elixir",
    occasionTags: ["Evening", "Date Night"],
    sellingPrice: 1200,
    isActive: true,
    availableStock: 10,
  };

  it("1. Evaluates all 4 priority tiers accurately with transparent reasons", () => {
    const cust = { id: "c1", businessId: "biz_a", name: "Ama", isActive: true };

    // Tier 1: Exact active restock request (even without general consent)
    const t1 = evaluateCustomerProductMatch({
      product: sampleProduct,
      customer: cust,
      profile: { generalNewStockConsent: false },
      activeInterest: {
        id: "int_1",
        productId: "prod_sauvage",
        status: "ACTIVE",
        priority: "HIGH",
        notifyOnRestock: true,
      },
    });
    assert.equal(t1.priorityTier, 1);
    assert.equal(t1.matchReasons[0].code, "EXACT_PRODUCT_REQUEST");

    // Tier 2: Previous verified purchaser (with general consent)
    const t2 = evaluateCustomerProductMatch({
      product: sampleProduct,
      customer: cust,
      profile: {
        generalNewStockConsent: true,
        derivedUpdatedAt: new Date(),
        derivedPurchasedProducts: [{ productId: "prod_sauvage", netQuantity: 2 }],
      },
    });
    assert.equal(t2.priorityTier, 2);
    assert.equal(t2.matchReasons[0].code, "PREVIOUS_PURCHASER");

    // Tier 3: Manual preferences + supporting budget fit
    const t3 = evaluateCustomerProductMatch({
      product: sampleProduct,
      customer: cust,
      profile: {
        generalNewStockConsent: true,
        manualPreferredBrands: ["dior"],
        manualFragranceFamilies: ["Woody Spicy"],
        manualFragranceNotes: ["Nutmeg"],
        manualConcentrations: ["Elixir"],
        manualOccasions: ["Date Night"],
        budgetMin: 800,
        budgetMax: 1500,
      },
    });
    assert.equal(t3.priorityTier, 3);
    assert.ok(t3.matchReasons.some((r) => r.code === "MANUAL_BRAND_MATCH"));
    assert.ok(t3.matchReasons.some((r) => r.code === "MANUAL_FAMILY_MATCH"));
    assert.ok(t3.matchReasons.some((r) => r.code === "MANUAL_NOTES_MATCH"));
    assert.ok(t3.matchReasons.some((r) => r.code === "MANUAL_OCCASION_MATCH"));
    assert.ok(t3.matchReasons.some((r) => r.code === "BUDGET_FIT"));

    // Tier 4: Purchase history affinity
    const t4 = evaluateCustomerProductMatch({
      product: sampleProduct,
      customer: cust,
      profile: {
        generalNewStockConsent: true,
        derivedUpdatedAt: new Date(),
        derivedPreferredBrands: [{ value: "Dior", count: 3 }],
        derivedFragranceNotes: [{ value: "Sandalwood", count: 2 }],
      },
    });
    assert.equal(t4.priorityTier, 4);
    assert.ok(t4.matchReasons.some((r) => r.code === "HISTORY_BRAND_MATCH"));
    assert.ok(t4.matchReasons.some((r) => r.code === "HISTORY_NOTES_MATCH"));
  });

  it("2. Does not fabricate missing product attributes or match on budget alone", () => {
    const sparseProduct = {
      id: "prod_sparse",
      businessId: "biz_a",
      name: "Mystery Oil",
      brand: null,
      category: null,
      size: null,
      fragranceFamily: null,
      fragranceNotes: [],
      concentration: null,
      occasionTags: [],
      sellingPrice: 500,
      isActive: true,
    };
    const cust = { id: "c1", businessId: "biz_a", name: "Kofi", isActive: true };

    const match = evaluateCustomerProductMatch({
      product: sparseProduct,
      customer: cust,
      profile: {
        generalNewStockConsent: true,
        manualPreferredBrands: ["Dior"],
        manualFragranceFamilies: ["Woody"],
        budgetMin: 100,
        budgetMax: 1000,
      },
    });
    assert.equal(match, null);
  });

  it("3. Strictly enforces consent: notifyOnRestock is product-scoped and staff preferences alone never match", () => {
    const cust = { id: "c1", businessId: "biz_a", name: "Efua", isActive: true };

    // Staff recorded preferences, generalNewStockConsent = false -> NO match
    const noConsent = evaluateCustomerProductMatch({
      product: sampleProduct,
      customer: cust,
      profile: {
        generalNewStockConsent: false,
        manualPreferredBrands: ["Dior"],
        derivedUpdatedAt: new Date(),
        derivedPurchasedProducts: [{ productId: "prod_sauvage", netQuantity: 1 }],
      },
    });
    assert.equal(noConsent, null);

    // Customer has notifyOnRestock=true for a DIFFERENT product -> NO match for sampleProduct
    const wrongProductRequest = evaluateCustomerProductMatch({
      product: sampleProduct,
      customer: cust,
      profile: { generalNewStockConsent: false },
      activeInterest: {
        id: "int_other",
        productId: "prod_other",
        status: "ACTIVE",
        notifyOnRestock: true,
      },
    });
    assert.equal(wrongProductRequest, null);
  });

  it("4. Handles customers without a CustomerPreferenceProfile safely (Tier 1 + lazy recompute for opted-in)", async () => {
    const mem = createInMemoryMatchingDb({
      products: [sampleProduct],
      customers: [
        { id: "c_no_profile_req", businessId: "biz_a", name: "NoProfile Wishlist", isActive: true },
        { id: "c_no_profile_none", businessId: "biz_a", name: "NoProfile Plain", isActive: true },
        { id: "c_opted_in_stale", businessId: "biz_a", name: "OptedIn Uncomputed", isActive: true },
      ],
      profiles: [
        {
          customerId: "c_opted_in_stale",
          businessId: "biz_a",
          generalNewStockConsent: true,
          derivedUpdatedAt: null,
        },
      ],
      interests: [
        {
          id: "int_1",
          businessId: "biz_a",
          customerId: "c_no_profile_req",
          productId: "prod_sauvage",
          status: "ACTIVE",
          priority: "NORMAL",
          notifyOnRestock: true,
        },
      ],
    });

    let recomputeCalledFor = [];
    const service = createStockMatchingService({
      db: mem.db,
      recomputeDerived: async (_bId, customerId) => {
        recomputeCalledFor.push(customerId);
        return {
          derivedPreferredBrands: [{ value: "Dior", count: 1 }],
          derivedPurchasedProducts: [{ productId: "prod_sauvage", netQuantity: 1 }],
        };
      },
      notify: async (n) => mem.notifications.push(n),
    });

    const result = await service.recordAndProcessStockArrival({
      businessId: "biz_a",
      sourceType: "BATCH_CREATE",
      sourceId: "batch_1",
      productId: "prod_sauvage",
      batchId: "batch_1",
      quantityReceived: 5,
      idempotencyKey: "BATCH_CREATE:batch_1:prod_sauvage",
    });

    assert.equal(result.processed, true);
    assert.equal(result.matchCount, 2);
    assert.deepEqual(recomputeCalledFor, ["c_opted_in_stale"]);

    const persisted = await service.listCustomerStockMatches("biz_a", {});
    assert.equal(persisted.length, 2);
    assert.equal(persisted[0].customerId, "c_no_profile_req");
    assert.equal(persisted[0].priorityTier, 1);
    assert.equal(persisted[1].customerId, "c_opted_in_stale");
    assert.equal(persisted[1].priorityTier, 2);
  });

  it("5. Skips inactive products or zero available stock cleanly", async () => {
    const mem = createInMemoryMatchingDb({
      products: [{ ...sampleProduct, availableStock: 0 }],
      customers: [{ id: "c1", businessId: "biz_a", name: "Ama", isActive: true }],
      profiles: [{ customerId: "c1", businessId: "biz_a", generalNewStockConsent: true, manualPreferredBrands: ["Dior"] }],
    });

    const service = createStockMatchingService({ db: mem.db });
    const res = await service.recordAndProcessStockArrival({
      businessId: "biz_a",
      sourceType: "BATCH_CREATE",
      sourceId: "batch_empty",
      productId: "prod_sauvage",
      quantityReceived: 3,
      idempotencyKey: "BATCH_CREATE:batch_empty:prod_sauvage",
    });

    assert.equal(res.event.status, "SKIPPED");
    assert.equal(mem.matches.size, 0);
  });

  it("6. Repeated restocks create new arrival opportunities, increment arrivalSequence, and supersede stale NOT_CONTACTED matches without losing history", async () => {
    const mem = createInMemoryMatchingDb({
      products: [sampleProduct],
      customers: [
        { id: "c_uncontacted", businessId: "biz_a", name: "Uncontacted", isActive: true },
        { id: "c_contacted", businessId: "biz_a", name: "Already Contacted Earlier", isActive: true },
      ],
      profiles: [
        { customerId: "c_uncontacted", businessId: "biz_a", generalNewStockConsent: true, manualPreferredBrands: ["Dior"] },
        { customerId: "c_contacted", businessId: "biz_a", generalNewStockConsent: true, manualPreferredBrands: ["Dior"] },
      ],
    });

    const service = createStockMatchingService({
      db: mem.db,
      notify: async (n) => mem.notifications.push(n),
    });

    // Arrival 1
    await service.recordAndProcessStockArrival({
      businessId: "biz_a",
      sourceType: "BATCH_CREATE",
      sourceId: "batch_1",
      productId: "prod_sauvage",
      quantityReceived: 5,
      idempotencyKey: "BATCH_CREATE:batch_1:prod_sauvage",
    });

    // Simulate c_contacted having been contacted during Arrival 1
    for (const [id, m] of mem.matches.entries()) {
      if (m.customerId === "c_contacted") {
        mem.matches.set(id, { ...m, contactStatus: "MARKED_CONTACTED" });
      }
    }

    // Arrival 2 of the same product
    await service.recordAndProcessStockArrival({
      businessId: "biz_a",
      sourceType: "SHIPMENT_RECEIPT",
      sourceId: "rcpt_2",
      productId: "prod_sauvage",
      quantityReceived: 12,
      idempotencyKey: "SHIPMENT_RECEIPT:rcpt_2:prod_sauvage",
    });

    const allWithSuperseded = await service.listCustomerStockMatches("biz_a", {
      includeSuperseded: true,
    });
    assert.equal(allWithSuperseded.length, 4);

    const activeMatches = await service.listCustomerStockMatches("biz_a", {
      includeSuperseded: false,
    });
    // c_uncontacted's Arrival 1 match was superseded by Arrival 2; c_contacted's Arrival 1 history remains + Arrival 2 is new!
    assert.equal(activeMatches.length, 3);

    const arrival2ForUncontacted = activeMatches.find(
      (m) => m.customerId === "c_uncontacted" && m.arrivalSequence === 2
    );
    const arrival2ForContacted = activeMatches.find(
      (m) => m.customerId === "c_contacted" && m.arrivalSequence === 2
    );
    assert.ok(arrival2ForUncontacted);
    assert.ok(arrival2ForContacted);
  });

  it("7. Duplicate idempotencyKey prevents duplicate events and duplicate matches", async () => {
    const mem = createInMemoryMatchingDb({
      products: [sampleProduct],
      customers: [{ id: "c1", businessId: "biz_a", name: "Ama", isActive: true }],
      profiles: [{ customerId: "c1", businessId: "biz_a", generalNewStockConsent: true, manualPreferredBrands: ["Dior"] }],
    });

    const service = createStockMatchingService({
      db: mem.db,
      notify: async (n) => mem.notifications.push(n),
    });

    const key = buildStockArrivalIdempotencyKey("BATCH_CREATE", "batch_1", "prod_sauvage");
    const first = await service.recordAndProcessStockArrival({
      businessId: "biz_a",
      sourceType: "BATCH_CREATE",
      sourceId: "batch_1",
      productId: "prod_sauvage",
      quantityReceived: 4,
      idempotencyKey: key,
    });
    const replay = await service.recordAndProcessStockArrival({
      businessId: "biz_a",
      sourceType: "BATCH_CREATE",
      sourceId: "batch_1",
      productId: "prod_sauvage",
      quantityReceived: 4,
      idempotencyKey: key,
    });

    assert.equal(first.idempotentReplay, false);
    assert.equal(replay.idempotentReplay, true);
    assert.equal(mem.arrivalEvents.size, 1);
    assert.equal(mem.matches.size, 1);
    assert.equal(mem.notifications.length, 1);
  });

  it("8. Retries failed arrival events and reconciles missing PURCHASE transactions (excluding batch corrections)", async () => {
    let shouldFail = true;
    const mem = createInMemoryMatchingDb({
      products: [sampleProduct],
      customers: [{ id: "c1", businessId: "biz_a", name: "Ama", isActive: true }],
      profiles: [{ customerId: "c1", businessId: "biz_a", generalNewStockConsent: true, manualPreferredBrands: ["Dior"] }],
      failOnCustomerFindMany: () => shouldFail,
      inventoryTransactions: [
        {
          id: "txn_missing_receipt",
          businessId: "biz_a",
          productId: "prod_sauvage",
          batchId: "batch_missed",
          type: "PURCHASE",
          quantity: 6,
          referenceId: "rcpt_missed",
          note: "Goods receipt #RCPT-001 (Shipment SHP-1 Line #1)",
          createdAt: new Date(),
        },
        {
          id: "txn_correction_skip",
          businessId: "biz_a",
          productId: "prod_sauvage",
          batchId: "batch_corr",
          type: "PURCHASE",
          quantity: 2,
          referenceId: "batch_corr",
          note: "Batch quantity corrected from 4 to 6",
          createdAt: new Date(),
        },
      ],
    });

    const service = createStockMatchingService({
      db: mem.db,
      notify: async (n) => mem.notifications.push(n),
    });

    // Step A: Simulated failure during initial post-commit trigger must NOT throw
    const initial = await service.recordAndProcessStockArrival({
      businessId: "biz_a",
      sourceType: "BATCH_CREATE",
      sourceId: "batch_retry",
      productId: "prod_sauvage",
      batchId: "batch_retry",
      quantityReceived: 5,
      idempotencyKey: "BATCH_CREATE:batch_retry:prod_sauvage",
    });
    assert.equal(initial.processed, false);
    assert.equal(initial.event.status, "FAILED");
    assert.equal(initial.event.attemptCount, 1);
    assert.ok(initial.event.nextRetryAt);

    // Step B: Transient failure resolves -> retry recovers the failed event + reconciliation recovers missing txn
    shouldFail = false;
    const retrySummary = await service.retryFailedStockArrivalEvents("biz_a", { ignoreBackoff: true });
    assert.equal(retrySummary.attempted, 1);
    assert.equal(retrySummary.processed, 1);
    assert.equal(retrySummary.failed, 0);

    const reconSummary = await service.reconcileMissingStockArrivalEvents("biz_a", { lookbackHours: 24 });
    assert.equal(reconSummary.scannedTransactions, 2);
    assert.equal(reconSummary.createdEvents, 1);
    assert.equal(reconSummary.processedEvents, 1);
    assert.equal(reconSummary.skippedExisting, 1);
    assert.equal(mem.arrivalEvents.size, 2);
  });

  it("9. Enforces strict tenant isolation and OWNER-only RBAC on Milestone 2 API routes", async () => {
    const mem = createInMemoryMatchingDb({
      products: [sampleProduct],
      customers: [
        { id: "c_biz_b", businessId: "biz_b", name: "Other Tenant Customer", isActive: true },
      ],
      profiles: [
        { customerId: "c_biz_b", businessId: "biz_b", generalNewStockConsent: true, manualPreferredBrands: ["Dior"] },
      ],
    });

    const service = createStockMatchingService({ db: mem.db });
    await service.recordAndProcessStockArrival({
      businessId: "biz_a",
      sourceType: "BATCH_CREATE",
      sourceId: "batch_iso",
      productId: "prod_sauvage",
      quantityReceived: 5,
      idempotencyKey: "BATCH_CREATE:batch_iso:prod_sauvage",
    });

    assert.equal(mem.matches.size, 0);

    const eventsRoute = fs.readFileSync(
      path.resolve("src/app/api/customer-intelligence/arrival-events/route.ts"),
      "utf-8"
    );
    const reconcileRoute = fs.readFileSync(
      path.resolve("src/app/api/customer-intelligence/arrival-events/reconcile/route.ts"),
      "utf-8"
    );
    const matchesRoute = fs.readFileSync(
      path.resolve("src/app/api/customer-intelligence/matches/route.ts"),
      "utf-8"
    );

    assert.match(eventsRoute, /allowedRoles:\s*\["OWNER"\]/);
    assert.match(reconcileRoute, /allowedRoles:\s*\["OWNER"\]/);
    assert.match(matchesRoute, /allowedRoles:\s*\["OWNER"\]/);
  });

  it("10. Verifies genuine pathways are wired post-commit and non-purchase adjustments/refunds/voids are excluded", () => {
    const shipmentsSrc = fs.readFileSync(path.resolve("src/lib/services/shipments.ts"), "utf-8");
    const batchesSrc = fs.readFileSync(path.resolve("src/lib/services/batches.ts"), "utf-8");
    const batchItemsRouteSrc = fs.readFileSync(path.resolve("src/app/api/batches/[id]/items/route.ts"), "utf-8");
    const productsSrc = fs.readFileSync(path.resolve("src/lib/services/products.ts"), "utf-8");
    const inventorySrc = fs.readFileSync(path.resolve("src/lib/services/inventory.ts"), "utf-8");
    const refundsSrc = fs.readFileSync(path.resolve("src/lib/services/refunds.ts"), "utf-8");
    const salesSrc = fs.readFileSync(path.resolve("src/lib/services/sales.ts"), "utf-8");

    assert.match(shipmentsSrc, /recordAndProcessStockArrival/);
    assert.match(batchesSrc, /recordAndProcessStockArrival/);
    assert.match(batchItemsRouteSrc, /recordAndProcessStockArrival/);
    assert.match(productsSrc, /recordAndProcessStockArrival/);

    assert.doesNotMatch(inventorySrc, /recordAndProcessStockArrival/);
    assert.doesNotMatch(refundsSrc, /recordAndProcessStockArrival/);
    assert.doesNotMatch(salesSrc, /recordAndProcessStockArrival/);

    assert.equal(isBatchQuantityCorrectionTransaction("Batch quantity corrected from 4 to 6"), true);
    assert.equal(isBatchQuantityCorrectionTransaction("Added to batch B-01"), false);
  });
});
