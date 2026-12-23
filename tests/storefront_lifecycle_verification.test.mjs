import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire, registerHooks } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

const REPO_ROOT = path.resolve(import.meta.dirname, "..");
const require = createRequire(import.meta.url);
const ts = require(path.join(REPO_ROOT, "node_modules/typescript"));
const PRISMA_CLIENT_ENTRY = require.resolve("@prisma/client");
const PRISMA_SHIM_URL = "storefront-verify://prisma-shim";

globalThis.__MOCK_PRISMA__ = {};
globalThis.__MOCK_ENSURE_DEFAULT_BIZ__ = async () => ({ id: "biz_test", currency: "GHS" });

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "@prisma/client") {
      return nextResolve(pathToFileURL(PRISMA_CLIENT_ENTRY).href, context);
    }
    if (specifier === "@/lib/db/prisma" || specifier.endsWith("/db/prisma")) {
      return { url: PRISMA_SHIM_URL, shortCircuit: true };
    }
    if (specifier.startsWith("@/")) {
      const target = path.join(REPO_ROOT, "src", specifier.slice(2));
      for (const candidate of [
        target + ".ts",
        target + ".tsx",
        path.join(target, "index.ts"),
        target,
      ]) {
        if (fs.existsSync(candidate)) {
          return nextResolve(pathToFileURL(candidate).href, context);
        }
      }
    }
    if ((specifier.startsWith("./") || specifier.startsWith("../")) && !path.extname(specifier)) {
      const parentDir = context.parentURL
        ? path.dirname(fileURLToPath(context.parentURL))
        : REPO_ROOT;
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
    if (url === PRISMA_SHIM_URL) {
      return {
        format: "module",
        shortCircuit: true,
        source: `
          export const DEFAULT_BUSINESS_ID = "biz_test";
          export const prisma = new Proxy({}, {
            get(_target, prop) { return globalThis.__MOCK_PRISMA__[prop]; }
          });
          export async function ensureDefaultBusiness(...args) {
            return await globalThis.__MOCK_ENSURE_DEFAULT_BIZ__(...args);
          }
        `,
      };
    }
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
      return { format: "module", shortCircuit: true, source: transpiled.outputText };
    }
    return nextLoad(url, context);
  },
});

const { Prisma } = await import("@prisma/client");
const {
  createOnlineOrder,
  lookupOnlineOrderByReferenceAndPhone,
  updateOnlineOrderStatus,
  convertOnlineOrderToSale,
  markOnlineOrderPaid,
} = await import("../src/lib/storefront/orders.ts");

function createInMemoryStore() {
  let seq = 1;
  const nextId = (prefix) => `${prefix}_${seq++}`;

  const state = {
    business: { id: "biz_test", currency: "GHS" },
    products: [
      {
        id: "prod_after12",
        businessId: "biz_test",
        name: "After 12",
        brand: "Avencia",
        category: "Unisex",
        size: "100ml",
        fragranceFamily: "Woody",
        fragranceNotes: ["Amber", "Cedar"],
        concentration: "EDP",
        occasionTags: ["Evening"],
        description: "Warm evening scent",
        imageUrl: null,
        sellingPrice: new Prisma.Decimal("280.00"),
        lowStockThreshold: 2,
        isActive: true,
        createdAt: new Date("2026-12-09T10:00:00Z"),
      },
      {
        id: "prod_9am",
        businessId: "biz_test",
        name: "9 am",
        brand: "Avencia",
        category: "Fresh",
        size: "100ml",
        fragranceFamily: "Citrus",
        fragranceNotes: ["Bergamot"],
        concentration: "EDP",
        occasionTags: ["Daily"],
        description: "Crisp morning fragrance",
        imageUrl: null,
        sellingPrice: new Prisma.Decimal("120.00"),
        lowStockThreshold: 2,
        isActive: true,
        createdAt: new Date("2026-12-09T10:00:00Z"),
      },
    ],
    batches: [
      {
        id: "batch_2",
        businessId: "biz_test",
        reference: "BATCH - 2",
        purchaseDate: new Date("2026-12-09T00:00:00Z"),
        status: "ACTIVE",
        hasCommencedSales: false,
        salesHistoryStatus: "VERIFIED_UNSOLD",
        firstSaleAt: null,
      },
    ],
    batchItems: [
      {
        id: "bi_after12",
        batchId: "batch_2",
        productId: "prod_after12",
        quantityPurchased: 5,
        quantityRemaining: 5,
        unitCost: new Prisma.Decimal("110.00"),
        totalCostPesewas: BigInt(55000),
        remainingCostPesewas: BigInt(55000),
      },
      {
        id: "bi_9am",
        batchId: "batch_2",
        productId: "prod_9am",
        quantityPurchased: 6,
        quantityRemaining: 6,
        unitCost: new Prisma.Decimal("50.00"),
        totalCostPesewas: BigInt(30000),
        remainingCostPesewas: BigInt(30000),
      },
    ],
    customers: [
      {
        id: "cust_ama",
        businessId: "biz_test",
        name: "Ama Mensah",
        phone: "233551112222",
        email: null,
        notes: null,
        isActive: true,
        createdAt: new Date("2026-12-01T00:00:00Z"),
      },
    ],
    accounts: [],
    onlineOrders: [],
    onlineOrderItems: [],
    sales: [],
    saleItems: [],
    salePayments: [],
    inventoryTransactions: [],
    financialEvents: [],
    journalTransactions: [],
    journalEntries: [],
    accountsCoa: [
      { id: "acc_1110", businessId: "biz_test", code: "1110", name: "Cash", isActive: true },
      { id: "acc_1120", businessId: "biz_test", code: "1120", name: "MoMo", isActive: true },
      { id: "acc_1130", businessId: "biz_test", code: "1130", name: "Bank", isActive: true },
      { id: "acc_1190", businessId: "biz_test", code: "1190", name: "Other", isActive: true },
      { id: "acc_1210", businessId: "biz_test", code: "1210", name: "AR", isActive: true },
    ],
    notifications: [],
    auditLogs: [],
  };

  function hydrateBatchItemsForProduct(productId) {
    return state.batchItems
      .filter((bi) => bi.productId === productId && bi.quantityRemaining > 0)
      .map((bi) => {
        const batch = state.batches.find((b) => b.id === bi.batchId);
        return { ...bi, batch };
      })
      .filter((bi) => bi.batch && bi.batch.status === "ACTIVE");
  }

  function hydrateOrder(o) {
    if (!o) return null;
    return {
      ...o,
      items: state.onlineOrderItems.filter((i) => i.orderId === o.id),
    };
  }

  const db = {
    $queryRaw: async () => [{ pg_advisory_xact_lock: "" }],
    $transaction: async (fn) => await fn(db),

    business: {
      findUnique: async ({ where }) =>
        where.id === state.business.id ? state.business : null,
    },

    product: {
      findMany: async ({ where }) => {
        const ids = where?.id?.in;
        return state.products
          .filter((p) => {
            if (where?.businessId && p.businessId !== where.businessId) return false;
            if (where?.isActive !== undefined && p.isActive !== where.isActive) return false;
            if (ids && !ids.includes(p.id)) return false;
            return true;
          })
          .map((p) => ({
            ...p,
            batchItems: hydrateBatchItemsForProduct(p.id),
          }));
      },
      findUnique: async ({ where }) =>
        state.products.find((p) => p.id === where.id) || null,
    },

    batch: {
      findMany: async ({ where }) =>
        state.batches.filter(
          (b) =>
            (!where?.businessId || b.businessId === where.businessId) &&
            (!where?.status || b.status === where.status)
        ),
      findUnique: async ({ where }) => {
        const b = state.batches.find((x) => x.id === where.id);
        if (!b) return null;
        return {
          ...b,
          batchItems: state.batchItems.filter((bi) => bi.batchId === b.id),
        };
      },
      updateMany: async ({ where, data }) => {
        let count = 0;
        for (const b of state.batches) {
          if (where?.id && b.id !== where.id) continue;
          if (
            where?.hasCommencedSales !== undefined &&
            b.hasCommencedSales !== where.hasCommencedSales
          ) {
            continue;
          }
          Object.assign(b, data);
          count++;
        }
        return { count };
      },
      update: async ({ where, data }) => {
        const b = state.batches.find((x) => x.id === where.id);
        if (!b) return null;
        Object.assign(b, data);
        return b;
      },
    },

    batchItem: {
      findMany: async ({ where }) => {
        const pidIn = where?.productId?.in;
        const pidEq = typeof where?.productId === "string" ? where.productId : null;
        return state.batchItems
          .filter((bi) => {
            if (pidIn && !pidIn.includes(bi.productId)) return false;
            if (pidEq && bi.productId !== pidEq) return false;
            if (where?.quantityRemaining?.gt !== undefined && bi.quantityRemaining <= 0) {
              return false;
            }
            const batch = state.batches.find((b) => b.id === bi.batchId);
            if (where?.batch?.status && batch?.status !== where.batch.status) return false;
            return true;
          })
          .map((bi) => ({
            ...bi,
            batch: state.batches.find((b) => b.id === bi.batchId),
          }));
      },
      updateMany: async ({ where, data }) => {
        const bi = state.batchItems.find((x) => x.id === where.id);
        if (!bi) return { count: 0 };
        if (
          where?.quantityRemaining?.gte !== undefined &&
          bi.quantityRemaining < where.quantityRemaining.gte
        ) {
          return { count: 0 };
        }
        if (data?.quantityRemaining?.decrement) {
          bi.quantityRemaining -= data.quantityRemaining.decrement;
        }
        if (data?.remainingCostPesewas?.decrement) {
          bi.remainingCostPesewas -= data.remainingCostPesewas.decrement;
        }
        return { count: 1 };
      },
    },

    customer: {
      findMany: async ({ where }) =>
        state.customers.filter(
          (c) =>
            (!where?.businessId || c.businessId === where.businessId) &&
            (where?.isActive === undefined || c.isActive === where.isActive) &&
            (!where?.phone?.not || c.phone !== null)
        ),
      create: async ({ data }) => {
        const created = {
          id: nextId("cust"),
          createdAt: new Date(),
          isActive: true,
          email: null,
          notes: null,
          ...data,
        };
        state.customers.push(created);
        return created;
      },
    },

    storefrontCustomerAccount: {
      updateMany: async ({ where, data }) => {
        let count = 0;
        for (const a of state.accounts) {
          if (where?.id && a.id !== where.id) continue;
          if (where?.customerId === null && a.customerId !== null) continue;
          Object.assign(a, data);
          count++;
        }
        return { count };
      },
    },

    onlineOrder: {
      findUnique: async ({ where }) => {
        if (where?.orderReference) {
          return hydrateOrder(
            state.onlineOrders.find((o) => o.orderReference === where.orderReference)
          );
        }
        if (where?.businessId_idempotencyKey) {
          const { businessId, idempotencyKey } = where.businessId_idempotencyKey;
          return hydrateOrder(
            state.onlineOrders.find(
              (o) => o.businessId === businessId && o.idempotencyKey === idempotencyKey
            )
          );
        }
        return null;
      },
      findFirst: async ({ where }) => {
        const found = state.onlineOrders.find((o) => {
          if (where?.id && o.id !== where.id) return false;
          if (where?.businessId && o.businessId !== where.businessId) return false;
          if (where?.orderReference && o.orderReference !== where.orderReference) return false;
          if (where?.normalizedPhone && o.normalizedPhone !== where.normalizedPhone) return false;
          return true;
        });
        return hydrateOrder(found);
      },
      create: async ({ data }) => {
        const orderId = data.id || nextId("ord");
        const { items, ...rest } = data;
        const createdOrder = {
          id: orderId,
          confirmedAt: null,
          rejectedAt: null,
          cancelledAt: null,
          completedAt: null,
          convertedSaleId: null,
          convertedAt: null,
          internalNotes: null,
          rejectionReason: null,
          cancelReason: null,
          createdAt: new Date(),
          updatedAt: new Date(),
          ...rest,
        };
        state.onlineOrders.push(createdOrder);
        for (const item of items.create) {
          state.onlineOrderItems.push({
            id: nextId("oi"),
            orderId,
            createdAt: new Date(),
            ...item,
          });
        }
        return hydrateOrder(createdOrder);
      },
      update: async ({ where, data }) => {
        const o = state.onlineOrders.find((x) => x.id === where.id);
        if (!o) throw new Error("OnlineOrder not found");
        Object.assign(o, data, { updatedAt: new Date() });
        return hydrateOrder(o);
      },
    },

    sale: {
      findFirst: async ({ where }) => {
        const marker = where?.notes?.contains;
        const found = state.sales.find((s) => {
          if (where?.businessId && s.businessId !== where.businessId) return false;
          if (marker && !(s.notes || "").includes(marker)) return false;
          return true;
        });
        if (!found) return null;
        return {
          ...found,
          saleItems: state.saleItems.filter((si) => si.saleId === found.id),
        };
      },
      findUnique: async ({ where }) => {
        const found = state.sales.find((s) => s.id === where.id);
        if (!found) return null;
        return {
          ...found,
          saleItems: state.saleItems.filter((si) => si.saleId === found.id),
        };
      },
      create: async ({ data }) => {
        const saleId = nextId("sale");
        const { saleItems, ...rest } = data;
        const sale = {
          id: saleId,
          createdAt: new Date(),
          updatedAt: new Date(),
          ...rest,
        };
        state.sales.push(sale);
        const createdItems = saleItems.create.map((si) => {
          const item = { id: nextId("si"), saleId, ...si };
          state.saleItems.push(item);
          return item;
        });
        return {
          ...sale,
          customer: state.customers.find((c) => c.id === sale.customerId) || null,
          creator: { id: "owner_1", name: "Owner", email: "owner@avencia.com" },
          saleItems: createdItems,
        };
      },
      update: async ({ where, data }) => {
        const s = state.sales.find((x) => x.id === where.id);
        if (s) Object.assign(s, data);
        return s;
      },
    },

    salePayment: {
      findFirst: async ({ where }) =>
        state.salePayments.find(
          (sp) =>
            (!where?.businessId || sp.businessId === where.businessId) &&
            (!where?.idempotencyKey || sp.idempotencyKey === where.idempotencyKey)
        ) || null,
      findMany: async ({ where }) =>
        state.salePayments.filter((sp) => sp.saleId === where.saleId && !sp.isVoided),
      create: async ({ data }) => {
        const rec = { id: nextId("sp"), createdAt: new Date(), ...data };
        state.salePayments.push(rec);
        return rec;
      },
      update: async ({ where, data }) => {
        const rec = state.salePayments.find((sp) => sp.id === where.id);
        if (rec) Object.assign(rec, data);
        return rec;
      },
    },

    inventoryTransaction: {
      create: async ({ data }) => {
        const rec = { id: nextId("inv"), createdAt: new Date(), ...data };
        state.inventoryTransactions.push(rec);
        return rec;
      },
    },

    account: {
      findUnique: async ({ where }) => {
        const { businessId, code } = where.businessId_code;
        return (
          state.accountsCoa.find((a) => a.businessId === businessId && a.code === code) || null
        );
      },
      findMany: async ({ where }) => {
        const ids = where?.id?.in || [];
        return state.accountsCoa.filter(
          (a) =>
            ids.includes(a.id) &&
            (!where?.businessId || a.businessId === where.businessId) &&
            (where?.isActive === undefined || a.isActive === where.isActive)
        );
      },
    },

    financialEvent: {
      findUnique: async () => null,
      create: async ({ data }) => {
        const rec = { id: nextId("fe"), ...data };
        state.financialEvents.push(rec);
        return rec;
      },
    },

    journalTransaction: {
      findFirst: async () =>
        state.journalTransactions[state.journalTransactions.length - 1] || null,
      findUnique: async ({ where }) => {
        const rec = state.journalTransactions.find((j) => j.id === where.id);
        return rec
          ? { ...rec, entries: state.journalEntries.filter((e) => e.transactionId === rec.id) }
          : null;
      },
      findUniqueOrThrow: async ({ where }) => {
        const rec = state.journalTransactions.find((j) => j.id === where.id);
        if (!rec) throw new Error("JournalTransaction not found");
        return { ...rec, entries: state.journalEntries.filter((e) => e.transactionId === rec.id) };
      },
      create: async ({ data }) => {
        const rec = { id: nextId("jt"), ...data };
        state.journalTransactions.push(rec);
        return rec;
      },
      update: async ({ where, data }) => {
        const rec = state.journalTransactions.find((j) => j.id === where.id);
        if (rec) Object.assign(rec, data);
        return rec;
      },
    },

    journalEntry: {
      createMany: async ({ data }) => {
        for (const row of data) {
          state.journalEntries.push({ id: nextId("je"), ...row });
        }
        return { count: data.length };
      },
    },

    notification: {
      findFirst: async () => null,
      create: async ({ data }) => {
        const rec = { id: nextId("notif"), ...data };
        state.notifications.push(rec);
        return rec;
      },
    },

    notificationSetting: {
      findUnique: async () => null,
    },

    auditLog: {
      create: async ({ data }) => {
        const rec = { id: nextId("audit"), ...data };
        state.auditLogs.push(rec);
        return rec;
      },
    },

    automationExecution: {
      findMany: async () => [],
    },
    setting: {
      findUnique: async () => null,
    },
    promoCode: {
      findUnique: async () => null,
      update: async () => ({}),
    },
    promoRedemption: {
      findUnique: async () => null,
      create: async ({ data }) => ({ id: nextId("pr"), ...data }),
      updateMany: async () => ({ count: 0 }),
    },
    referralProgramSettings: {
      findUnique: async () => null,
    },
    referralAttribution: {
      findUnique: async () => null,
      create: async ({ data }) => ({ id: nextId("ra"), ...data }),
      updateMany: async () => ({ count: 0 }),
    },
    referralCode: {
      findUnique: async () => null,
      findFirst: async () => null,
    },
    customerCreditEntry: {
      findMany: async () => [],
    },
  };

  return { state, db };
}

describe("Avencia Storefront — Poor-Network Retries, Customer Isolation, Partial Payments & Full Lifecycle", () => {
  let store;

  beforeEach(() => {
    store = createInMemoryStore();
    globalThis.__MOCK_PRISMA__ = store.db;
  });

  it("prevents duplicate orders when a customer retries on a poor network with the same idempotencyKey", async () => {
    const payload = {
      businessId: "biz_test",
      customerName: "Ama Mensah",
      customerPhone: "0551112222",
      deliveryLocation: "East Legon, Accra",
      idempotencyKey: "sf_retry_network_key_001",
      items: [{ productId: "prod_after12", quantity: 1 }],
    };

    const first = await createOnlineOrder(payload);
    const retry = await createOnlineOrder(payload);

    assert.equal(first.idempotentReplay, false);
    assert.equal(retry.idempotentReplay, true);
    assert.equal(retry.order.orderReference, first.order.orderReference);
    assert.equal(store.state.onlineOrders.length, 1);
    assert.equal(store.state.onlineOrderItems.length, 1);
    // Unconfirmed order request must NOT touch Sales or deduct batch stock
    assert.equal(store.state.sales.length, 0);
    assert.equal(store.state.batchItems[0].quantityRemaining, 5);
  });

  it("matches compatible customer names safely, prevents merging two different customers with same phone, and protects order-status lookup", async () => {
    // 1. Same customer ("Ama Mensah") reuses cust_ama
    const amaOrder = await createOnlineOrder({
      businessId: "biz_test",
      customerName: "Ama Mensah",
      customerPhone: "055 111 2222",
      deliveryLocation: "Cantonments",
      idempotencyKey: "sf_ama_001",
      items: [{ productId: "prod_9am", quantity: 1 }],
    });

    const amaRecord = store.state.onlineOrders.find(
      (o) => o.orderReference === amaOrder.order.orderReference
    );
    assert.equal(amaRecord.customerId, "cust_ama");

    // 2. Different person ("Kwame Boateng") accidentally using the same phone number must NOT merge into Ama Mensah!
    const kwameOrder = await createOnlineOrder({
      businessId: "biz_test",
      customerName: "Kwame Boateng",
      customerPhone: "+233551112222",
      deliveryLocation: "Airport Residential",
      idempotencyKey: "sf_kwame_001",
      items: [{ productId: "prod_9am", quantity: 1 }],
    });

    const kwameRecord = store.state.onlineOrders.find(
      (o) => o.orderReference === kwameOrder.order.orderReference
    );
    assert.equal(kwameRecord.customerId, null);
    assert.ok(kwameRecord.internalNotes.includes("Review required"));

    // 3. Order-status lookup rejects wrong phone even if orderReference is valid
    const blockedLookup = await lookupOnlineOrderByReferenceAndPhone({
      businessId: "biz_test",
      orderReference: amaOrder.order.orderReference,
      phone: "0249998888",
    });
    assert.equal(blockedLookup, null);

    const validLookup = await lookupOnlineOrderByReferenceAndPhone({
      businessId: "biz_test",
      orderReference: amaOrder.order.orderReference,
      phone: "0551112222",
    });
    assert.equal(validLookup.orderReference, amaOrder.order.orderReference);
  });

  it("supports complete rejection and cancellation lifecycles cleanly without touching sales or stock", async () => {
    const ord1 = await createOnlineOrder({
      businessId: "biz_test",
      customerName: "Ama Mensah",
      customerPhone: "0551112222",
      deliveryLocation: "Osu",
      idempotencyKey: "sf_reject_001",
      items: [{ productId: "prod_after12", quantity: 1 }],
    });
    const ord1Db = store.state.onlineOrders[0];

    // Reject requires a reason
    await assert.rejects(() =>
      updateOnlineOrderStatus({
        orderId: ord1Db.id,
        businessId: "biz_test",
        actorId: "owner_1",
        nextStatus: "REJECTED",
        rejectionReason: "",
      })
    );

    const rejected = await updateOnlineOrderStatus({
      orderId: ord1Db.id,
      businessId: "biz_test",
      actorId: "owner_1",
      nextStatus: "REJECTED",
      rejectionReason: "Out of stock",
    });
    assert.equal(rejected.status, "REJECTED");
    assert.equal(rejected.rejectionReason, "Out of stock");

    // Cannot convert a rejected order to sale
    await assert.rejects(() =>
      convertOnlineOrderToSale({
        orderId: ord1Db.id,
        businessId: "biz_test",
        actorId: "owner_1",
        paymentMethod: "CASH",
        amountPaid: 280,
      })
    );

    // Cancellation flow
    const ord2 = await createOnlineOrder({
      businessId: "biz_test",
      customerName: "Ama Mensah",
      customerPhone: "0551112222",
      deliveryLocation: "Tema",
      idempotencyKey: "sf_cancel_001",
      items: [{ productId: "prod_9am", quantity: 1 }],
    });
    const ord2Db = store.state.onlineOrders.find(
      (o) => o.orderReference === ord2.order.orderReference
    );
    await updateOnlineOrderStatus({
      orderId: ord2Db.id,
      businessId: "biz_test",
      actorId: "owner_1",
      nextStatus: "CONFIRMED",
    });
    const cancelled = await updateOnlineOrderStatus({
      orderId: ord2Db.id,
      businessId: "biz_test",
      actorId: "owner_1",
      nextStatus: "CANCELLED",
      cancelReason: "Customer postponed",
    });
    assert.equal(cancelled.status, "CANCELLED");
    assert.equal(store.state.sales.length, 0);
    assert.equal(store.state.batchItems[0].quantityRemaining, 5);
    assert.equal(store.state.batchItems[1].quantityRemaining, 6);
  });

  it("verifies full fulfillment lifecycle, partial payment conversion, single stock deduction, and double-conversion protection", async () => {
    // 1. Place order for 2 × After 12 (GH₵560 total) under unmerged customer name
    const placed = await createOnlineOrder({
      businessId: "biz_test",
      customerName: "Kofi Asante",
      customerPhone: "0551112222", // Same phone as Ama -> unmerged until confirmed/converted
      deliveryLocation: "Labone, Accra",
      idempotencyKey: "sf_partial_lifecycle_001",
      items: [{ productId: "prod_after12", quantity: 2 }],
    });
    const orderRecord = store.state.onlineOrders[0];
    assert.equal(orderRecord.status, "AWAITING_REVIEW");
    assert.equal(store.state.batchItems[0].quantityRemaining, 5); // Untouched before conversion

    // 2. Owner confirms order
    const confirmed = await updateOnlineOrderStatus({
      orderId: orderRecord.id,
      businessId: "biz_test",
      actorId: "owner_1",
      nextStatus: "CONFIRMED",
    });
    assert.equal(confirmed.status, "CONFIRMED");

    // 3. Owner converts to POS Sale with PARTIAL PAYMENT (GH₵200 paid of GH₵560)
    const conv = await convertOnlineOrderToSale({
      orderId: orderRecord.id,
      businessId: "biz_test",
      actorId: "owner_1",
      paymentMethod: "MOBILE_MONEY",
      amountPaid: 200,
    });

    assert.equal(conv.alreadyConverted, false);
    assert.equal(conv.sale.paymentStatus, "PARTIAL");
    assert.equal(Number(conv.sale.amountPaid), 200);
    assert.equal(Number(conv.sale.balanceDue), 360);
    assert.equal(conv.order.status, "PARTIALLY_PAID");
    assert.equal(conv.order.convertedSaleId, conv.sale.id);
    // Stock deducted EXACTLY ONCE (5 - 2 = 3)
    assert.equal(store.state.batchItems[0].quantityRemaining, 3);
    // Customer Kofi Asante got an isolated customer record instead of merging into Ama Mensah
    assert.notEqual(conv.order.customerId, "cust_ama");

    // 4. Attempting a second conversion must NOT create a second sale or deduct stock again
    const replayConv = await convertOnlineOrderToSale({
      orderId: orderRecord.id,
      businessId: "biz_test",
      actorId: "owner_1",
      paymentMethod: "MOBILE_MONEY",
      amountPaid: 200,
    });
    assert.equal(replayConv.alreadyConverted, true);
    assert.equal(store.state.sales.length, 1);
    assert.equal(store.state.batchItems[0].quantityRemaining, 3);

    // 5. Continue remaining fulfillment lifecycle -> PAID -> PROCESSING -> READY_FOR_DELIVERY -> COMPLETED
    await updateOnlineOrderStatus({
      orderId: orderRecord.id,
      businessId: "biz_test",
      actorId: "owner_1",
      nextStatus: "PAID",
    });
    await updateOnlineOrderStatus({
      orderId: orderRecord.id,
      businessId: "biz_test",
      actorId: "owner_1",
      nextStatus: "PROCESSING",
    });
    await updateOnlineOrderStatus({
      orderId: orderRecord.id,
      businessId: "biz_test",
      actorId: "owner_1",
      nextStatus: "READY_FOR_DELIVERY",
    });
    const completed = await updateOnlineOrderStatus({
      orderId: orderRecord.id,
      businessId: "biz_test",
      actorId: "owner_1",
      nextStatus: "COMPLETED",
    });
    assert.equal(completed.status, "COMPLETED");
    assert.ok(completed.completedAt instanceof Date);
  });

  it("supports payment-on-delivery fulfillment lifecycle: CONFIRMED -> PROCESSING -> READY_FOR_DELIVERY -> PAID -> COMPLETED", async () => {
    const res = await createOnlineOrder({
      businessId: "biz_test",
      customerName: "Ama Mensah",
      customerPhone: "0551112222",
      deliveryLocation: "Cantonments, Accra",
      idempotencyKey: "sf_pod_lifecycle_001",
      items: [{ productId: "prod_after12", quantity: 1 }],
    });
    const orderRecord = store.state.onlineOrders[0];

    await updateOnlineOrderStatus({
      orderId: orderRecord.id,
      businessId: "biz_test",
      actorId: "owner_1",
      nextStatus: "CONFIRMED",
    });
    await updateOnlineOrderStatus({
      orderId: orderRecord.id,
      businessId: "biz_test",
      actorId: "owner_1",
      nextStatus: "PROCESSING",
    });
    await updateOnlineOrderStatus({
      orderId: orderRecord.id,
      businessId: "biz_test",
      actorId: "owner_1",
      nextStatus: "READY_FOR_DELIVERY",
    });

    // Convert to UNPAID POS sale (payment on delivery default amountPaid = 0)
    const conv = await convertOnlineOrderToSale({
      orderId: orderRecord.id,
      businessId: "biz_test",
      actorId: "owner_1",
      paymentMethod: "MOBILE_MONEY",
      amountPaid: 0,
    });
    assert.equal(conv.order.status, "AWAITING_PAYMENT");
    assert.equal(conv.sale.paymentStatus, "UNPAID");
    assert.equal(Number(conv.sale.balanceDue), 280);
    assert.equal(store.state.batchItems[0].quantityRemaining, 4);

    // Mark Paid on delivery -> settles sale & automatically marks order COMPLETED
    orderRecord.convertedSale = store.state.sales[0];
    const paidRes = await markOnlineOrderPaid({
      orderId: orderRecord.id,
      businessId: "biz_test",
      actorId: "owner_1",
      paymentMethod: "MOBILE_MONEY",
    });
    assert.equal(paidRes.sale.paymentStatus, "PAID");
    assert.equal(paidRes.order.status, "COMPLETED");
    assert.ok(paidRes.order.completedAt instanceof Date);
  });
});
