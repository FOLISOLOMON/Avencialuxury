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

const PRISMA_SHIM_URL = "redteam-sec://prisma-shim";
const NEXT_HEADERS_SHIM_URL = "redteam-sec://next-headers-shim";
const NEXT_CACHE_SHIM_URL = "redteam-sec://next-cache-shim";
const NEXT_SERVER_SHIM_URL = "redteam-sec://next-server-shim";

process.env.AUTH_SECRET = "redteam_test_secret_at_least_32_bytes_long_123456";

globalThis.__RT_PRISMA__ = {};
globalThis.__RT_COOKIES__ = new Map();
globalThis.__RT_ENSURE_BIZ__ = async () => ({ id: "biz_rt", currency: "GHS" });

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "@prisma/client") {
      return nextResolve(pathToFileURL(PRISMA_CLIENT_ENTRY).href, context);
    }
    if (specifier === "@/lib/db/prisma" || specifier.endsWith("/db/prisma")) {
      return { url: PRISMA_SHIM_URL, shortCircuit: true };
    }
    if (specifier === "next/headers") {
      return { url: NEXT_HEADERS_SHIM_URL, shortCircuit: true };
    }
    if (specifier === "next/cache") {
      return { url: NEXT_CACHE_SHIM_URL, shortCircuit: true };
    }
    if (specifier === "next/server") {
      return { url: NEXT_SERVER_SHIM_URL, shortCircuit: true };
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
          export const DEFAULT_BUSINESS_ID = "biz_rt";
          export const prisma = new Proxy({}, {
            get(_target, prop) { return globalThis.__RT_PRISMA__[prop]; }
          });
          export async function ensureDefaultBusiness(...args) {
            return await globalThis.__RT_ENSURE_BIZ__(...args);
          }
        `,
      };
    }
    if (url === NEXT_HEADERS_SHIM_URL) {
      return {
        format: "module",
        shortCircuit: true,
        source: `
          export async function cookies() {
            return {
              get(name) {
                const val = globalThis.__RT_COOKIES__.get(name);
                return val ? { name, value: val } : undefined;
              },
            };
          }
        `,
      };
    }
    if (url === NEXT_CACHE_SHIM_URL) {
      return {
        format: "module",
        shortCircuit: true,
        source: `export function revalidatePath() {}`,
      };
    }
    if (url === NEXT_SERVER_SHIM_URL) {
      return {
        format: "module",
        shortCircuit: true,
        source: `
          export class NextResponse {
            constructor(body, init = {}) {
              this._body = body;
              this.status = init.status || 200;
              this.headers = new Headers(init.headers || {});
              this._deletedCookies = [];
              this.cookies = {
                delete: (name) => { this._deletedCookies.push(name); },
                set: () => {},
              };
            }
            async json() { return JSON.parse(this._body); }
            static json(data, init = {}) {
              return new NextResponse(JSON.stringify(data), init);
            }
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

function readRepoFile(relPath) {
  return fs.readFileSync(path.join(REPO_ROOT, relPath), "utf8");
}

const { Prisma } = await import("@prisma/client");
const { sanitizeReturnUrl } = await import("../src/lib/auth/redirect.ts");
const { sanitizeSaleForWorker } = await import("../src/lib/services/sale-sanitizer.ts");
const {
  signSessionToken,
  verifySessionToken,
  utf8ToBase64Url,
  bufferToBase64Url,
} = await import("../src/lib/auth/token.ts");
const {
  requireAuth,
  INACTIVITY_TIMEOUT_MS,
  SESSION_COOKIE_NAME,
} = await import("../src/lib/auth/session.ts");
const {
  registerStorefrontCustomer,
  verifyCustomerSessionToken,
  signCustomerSessionToken,
} = await import("../src/lib/storefront/customer-auth.ts");
const { createOnlineOrder } = await import("../src/lib/storefront/orders.ts");
const { generateOrderReference } = await import("../src/lib/storefront/order-core.ts");
const { createSale } = await import("../src/lib/services/sales.ts");
const { recordSalePayments } = await import("../src/lib/services/payment-ledger-integration.ts");
const { recordDebtPayment } = await import("../src/lib/services/debt.ts");
const { createSaleAction } = await import("../src/lib/actions/sale-actions.ts");
const {
  updateCustomerAction,
  getCustomersAction,
  getCustomerByIdAction,
} = await import("../src/lib/actions/customer-actions.ts");
const { getOptimizedProductImageUrl } = await import("../src/lib/media/cloudinary-core.ts");

function createTestDb() {
  let seq = 1;
  const nextId = (prefix) => `${prefix}_${seq++}`;
  const lockCalls = [];

  const state = {
    users: [
      {
        id: "owner_1",
        name: "Owner",
        email: "owner@avencia.test",
        role: "OWNER",
        isActive: true,
        businessId: "biz_rt",
      },
      {
        id: "worker_1",
        name: "Worker",
        email: "worker@avencia.test",
        role: "WORKER",
        isActive: true,
        businessId: "biz_rt",
      },
    ],
    sessions: [],
    customers: [
      {
        id: "cust_vip",
        businessId: "biz_rt",
        name: "VIP Customer",
        phone: "+233551234567",
        email: "vip@example.com",
        notes: "Private VIP note",
        isActive: true,
        createdAt: new Date("2026-12-01T00:00:00Z"),
      },
    ],
    storefrontAccounts: [],
    storefrontSessions: [],
    products: [
      {
        id: "prod_1",
        businessId: "biz_rt",
        name: "Oud Reserve",
        sellingPrice: new Prisma.Decimal("300.00"),
        defaultCostPrice: new Prisma.Decimal("120.00"),
        lowStockThreshold: 2,
        isActive: true,
        createdAt: new Date("2026-12-01T00:00:00Z"),
      },
    ],
    batches: [
      {
        id: "batch_1",
        businessId: "biz_rt",
        reference: "B-001",
        purchaseDate: new Date("2026-12-01T00:00:00Z"),
        status: "ACTIVE",
        hasCommencedSales: false,
      },
    ],
    batchItems: [
      {
        id: "bi_1",
        batchId: "batch_1",
        productId: "prod_1",
        quantityPurchased: 10,
        quantityRemaining: 10,
        unitCost: new Prisma.Decimal("120.00"),
        totalCostPesewas: BigInt(120000),
        remainingCostPesewas: BigInt(120000),
      },
    ],
    onlineOrders: [],
    onlineOrderItems: [],
    sales: [],
    saleItems: [],
    salePayments: [],
    debtPayments: [],
    inventoryTransactions: [],
    accountsCoa: [
      { id: "acc_1110", businessId: "biz_rt", code: "1110", name: "Cash", isActive: true },
      { id: "acc_1120", businessId: "biz_rt", code: "1120", name: "MoMo", isActive: true },
      { id: "acc_1130", businessId: "biz_rt", code: "1130", name: "Bank", isActive: true },
      { id: "acc_1190", businessId: "biz_rt", code: "1190", name: "Other", isActive: true },
      { id: "acc_1210", businessId: "biz_rt", code: "1210", name: "AR", isActive: true },
    ],
    financialEvents: [],
    journalTransactions: [],
    journalEntries: [],
    notifications: [],
    auditLogs: [],
  };

  const db = {
    $queryRaw: async (strings, ...values) => {
      lockCalls.push({ sql: strings.join("?"), values });
      return [{ pg_advisory_xact_lock: "" }];
    },
    $transaction: async (fn) => await fn(db),
    business: {
      findUnique: async () => ({ id: "biz_rt", currency: "GHS" }),
    },
    session: {
      findUnique: async ({ where }) => {
        const s = state.sessions.find((x) => x.id === where.id);
        if (!s) return null;
        return { ...s, user: state.users.find((u) => u.id === s.userId) || null };
      },
      updateMany: async ({ where, data }) => {
        let count = 0;
        for (const s of state.sessions) {
          if (where.id && s.id !== where.id) continue;
          if (where.revokedAt === null && s.revokedAt !== null) continue;
          Object.assign(s, data);
          count++;
        }
        return { count };
      },
      update: async ({ where, data }) => {
        const s = state.sessions.find((x) => x.id === where.id);
        if (s) Object.assign(s, data);
        return s;
      },
    },
    storefrontCustomerAccount: {
      findUnique: async ({ where }) => {
        if (where?.businessId_normalizedPhone) {
          return (
            state.storefrontAccounts.find(
              (a) =>
                a.businessId === where.businessId_normalizedPhone.businessId &&
                a.normalizedPhone === where.businessId_normalizedPhone.normalizedPhone
            ) || null
          );
        }
        return null;
      },
      create: async ({ data }) => {
        const rec = { id: nextId("sfacc"), isActive: true, createdAt: new Date(), ...data };
        state.storefrontAccounts.push(rec);
        return rec;
      },
      updateMany: async () => {
        throw new Error("storefrontCustomerAccount.updateMany must NOT be called during checkout!");
      },
    },
    storefrontCustomerSession: {
      create: async ({ data }) => {
        const rec = { id: nextId("sfsess"), revokedAt: null, createdAt: new Date(), ...data };
        state.storefrontSessions.push(rec);
        return rec;
      },
    },
    customer: {
      findMany: async ({ where }) =>
        state.customers
          .filter((c) => (!where?.businessId || c.businessId === where.businessId) && c.isActive)
          .map((c) => ({
            ...c,
            creditEntries: [],
            debtPayments: [],
            sales: state.sales.filter((s) => s.customerId === c.id),
          })),
      findFirst: async ({ where }) => {
        const c = state.customers.find(
          (x) => x.id === where.id && (!where.businessId || x.businessId === where.businessId)
        );
        if (!c) return null;
        return {
          ...c,
          creditEntries: [],
          debtPayments: [],
          sales: state.sales.filter((s) => s.customerId === c.id),
        };
      },
      create: async ({ data }) => {
        const rec = { id: nextId("cust"), isActive: true, createdAt: new Date(), ...data };
        state.customers.push(rec);
        return rec;
      },
      update: async ({ where, data }) => {
        const c = state.customers.find((x) => x.id === where.id);
        if (c) Object.assign(c, data);
        return c;
      },
    },
    product: {
      findMany: async ({ where }) => {
        const ids = where?.id?.in;
        return state.products
          .filter(
            (p) =>
              (!where?.businessId || p.businessId === where.businessId) &&
              (where?.isActive === undefined || p.isActive === where.isActive) &&
              (!ids || ids.includes(p.id))
          )
          .map((p) => ({
            ...p,
            batchItems: state.batchItems
              .filter((bi) => bi.productId === p.id && bi.quantityRemaining > 0)
              .map((bi) => ({ ...bi, batch: state.batches.find((b) => b.id === bi.batchId) })),
          }));
      },
      findUnique: async ({ where }) => state.products.find((p) => p.id === where.id) || null,
      findFirst: async ({ where }) => state.products.find((p) => p.id === where.id) || null,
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
        return b ? { ...b, batchItems: state.batchItems.filter((bi) => bi.batchId === b.id) } : null;
      },
      updateMany: async () => ({ count: 0 }),
      update: async ({ where, data }) => {
        const b = state.batches.find((x) => x.id === where.id);
        if (b) Object.assign(b, data);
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
            if (where?.quantityRemaining?.gt !== undefined && bi.quantityRemaining <= 0) return false;
            return true;
          })
          .map((bi) => ({ ...bi, batch: state.batches.find((b) => b.id === bi.batchId) }));
      },
      updateMany: async ({ where, data }) => {
        const bi = state.batchItems.find((x) => x.id === where.id);
        if (!bi || bi.quantityRemaining < (where?.quantityRemaining?.gte || 0)) return { count: 0 };
        if (data?.quantityRemaining?.decrement) bi.quantityRemaining -= data.quantityRemaining.decrement;
        if (data?.remainingCostPesewas?.decrement) bi.remainingCostPesewas -= data.remainingCostPesewas.decrement;
        return { count: 1 };
      },
    },
    onlineOrder: {
      findUnique: async ({ where }) => {
        if (where?.orderReference) {
          const o = state.onlineOrders.find((x) => x.orderReference === where.orderReference);
          return o ? { ...o, items: state.onlineOrderItems.filter((i) => i.orderId === o.id) } : null;
        }
        if (where?.businessId_idempotencyKey) {
          const { businessId, idempotencyKey } = where.businessId_idempotencyKey;
          const o = state.onlineOrders.find(
            (x) => x.businessId === businessId && x.idempotencyKey === idempotencyKey
          );
          return o ? { ...o, items: state.onlineOrderItems.filter((i) => i.orderId === o.id) } : null;
        }
        return null;
      },
      create: async ({ data }) => {
        const id = nextId("ord");
        const { items, ...rest } = data;
        const rec = { id, createdAt: new Date(), updatedAt: new Date(), ...rest };
        state.onlineOrders.push(rec);
        for (const it of items.create) {
          state.onlineOrderItems.push({ id: nextId("oi"), orderId: id, ...it });
        }
        return { ...rec, items: state.onlineOrderItems.filter((i) => i.orderId === id) };
      },
    },
    sale: {
      findFirst: async ({ where }) => {
        const marker = where?.notes?.contains;
        const s = state.sales.find(
          (x) =>
            (!where?.id || x.id === where.id) &&
            (!where?.businessId || x.businessId === where.businessId) &&
            (!marker || (x.notes || "").includes(marker))
        );
        return s ? { ...s, saleItems: state.saleItems.filter((si) => si.saleId === s.id) } : null;
      },
      findMany: async ({ where }) =>
        state.sales.filter(
          (s) =>
            (!where?.businessId || s.businessId === where.businessId) &&
            (!where?.customerId || s.customerId === where.customerId) &&
            (!where?.status?.notIn || !where.status.notIn.includes(s.status))
        ),
      create: async ({ data }) => {
        const id = nextId("sale");
        const { saleItems, ...rest } = data;
        const s = { id, createdAt: new Date(), updatedAt: new Date(), ...rest };
        state.sales.push(s);
        const createdItems = saleItems.create.map((si) => {
          const item = {
            id: nextId("si"),
            saleId: id,
            product: state.products.find((p) => p.id === si.productId) || null,
            ...si,
          };
          state.saleItems.push(item);
          return item;
        });
        return { ...s, saleItems: createdItems };
      },
      update: async ({ where, data }) => {
        const s = state.sales.find((x) => x.id === where.id);
        if (s) Object.assign(s, data);
        return s;
      },
    },
    salePayment: {
      findFirst: async () => null,
      create: async ({ data }) => {
        const rec = { id: nextId("sp"), ...data };
        state.salePayments.push(rec);
        return rec;
      },
      update: async ({ where, data }) => {
        const rec = state.salePayments.find((x) => x.id === where.id);
        if (rec) Object.assign(rec, data);
        return rec;
      },
    },
    debtPayment: {
      findUnique: async ({ where }) =>
        state.debtPayments.find((d) => d.idempotencyKey === where.idempotencyKey) || null,
      create: async ({ data }) => {
        const rec = { id: nextId("dp"), ...data };
        state.debtPayments.push(rec);
        return rec;
      },
    },
    inventoryTransaction: {
      create: async ({ data }) => {
        const rec = { id: nextId("inv"), ...data };
        state.inventoryTransactions.push(rec);
        return rec;
      },
    },
    account: {
      findUnique: async ({ where }) =>
        state.accountsCoa.find(
          (a) => a.businessId === where.businessId_code.businessId && a.code === where.businessId_code.code
        ) || null,
      findMany: async ({ where }) =>
        state.accountsCoa.filter((a) => (where?.id?.in || []).includes(a.id)),
    },
    financialEvent: {
      findUnique: async () => null,
      create: async ({ data }) => ({ id: nextId("fe"), ...data }),
    },
    journalTransaction: {
      findFirst: async () => null,
      create: async ({ data }) => {
        const rec = { id: nextId("jt"), ...data };
        state.journalTransactions.push(rec);
        return rec;
      },
      findUniqueOrThrow: async ({ where }) => ({ id: where.id }),
      update: async ({ where, data }) => ({ id: where.id, ...data }),
    },
    journalEntry: {
      createMany: async ({ data }) => ({ count: data.length }),
    },
    notification: {
      findFirst: async () => null,
      create: async () => ({ id: nextId("notif") }),
    },
    notificationSetting: {
      findUnique: async () => null,
    },
    auditLog: {
      create: async ({ data }) => ({ id: nextId("audit"), ...data }),
    },
    automationExecution: {
      findFirst: async () => null,
      create: async () => ({ id: nextId("auto") }),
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

  return { state, db, lockCalls };
}

describe("Avencia Luxury — Red-Team Security Remediation Regression Suite", () => {
  let ctx;

  beforeEach(() => {
    ctx = createTestDb();
    globalThis.__RT_PRISMA__ = ctx.db;
    globalThis.__RT_COOKIES__.clear();
  });

  it("AVN-SEC-001: Unverified storefront registration does NOT link to existing CRM customer and /me strictly scopes by accountId", async () => {
    const reg = await registerStorefrontCustomer({
      businessId: "biz_rt",
      name: "Attacker",
      phone: "0551234567", // Matches VIP Customer phone!
      password: "Password123!",
    });
    assert.equal(ctx.state.storefrontAccounts.length, 1);
    assert.equal(ctx.state.storefrontAccounts[0].customerId, null);
    assert.equal(reg.account.name, "Attacker");

    const meRoute = readRepoFile("src/app/api/storefront/auth/me/route.ts");
    assert.ok(meRoute.includes("accountId: auth.account.id"));
    assert.ok(!meRoute.includes("customerId: auth.account.customerId"));
    assert.ok(meRoute.includes("convertedFromOnlineOrder"));
  });

  it("AVN-SEC-006: createOnlineOrder rejects cross-customer idempotencyKey replay with IDEMPOTENCY_KEY_CONFLICT", async () => {
    const first = await createOnlineOrder({
      businessId: "biz_rt",
      customerName: "VIP Customer",
      customerPhone: "0551234567",
      deliveryLocation: "Osu, Accra",
      idempotencyKey: "shared_idemp_key_001",
      items: [{ productId: "prod_1", quantity: 1 }],
    });
    assert.equal(first.idempotentReplay, false);

    // Same phone replays cleanly
    const replay = await createOnlineOrder({
      businessId: "biz_rt",
      customerName: "VIP Customer",
      customerPhone: "0551234567",
      deliveryLocation: "Osu, Accra",
      idempotencyKey: "shared_idemp_key_001",
      items: [{ productId: "prod_1", quantity: 1 }],
    });
    assert.equal(replay.idempotentReplay, true);

    // Different phone attempting to steal victim's order summary is rejected
    await assert.rejects(
      () =>
        createOnlineOrder({
          businessId: "biz_rt",
          customerName: "Attacker",
          customerPhone: "0249998888",
          deliveryLocation: "Tema",
          idempotencyKey: "shared_idemp_key_001",
          items: [{ productId: "prod_1", quantity: 1 }],
        }),
      /IDEMPOTENCY_KEY_CONFLICT/
    );
  });

  it("AVN-SEC-002: createSale and recordSalePayments reject split-tender overpayment, mismatch, negative tenders, and negative discounts", async () => {
    // 1. Split payment total exceeding sale totalAmount (300)
    await assert.rejects(
      () =>
        createSale({
          businessId: "biz_rt",
          creatorId: "owner_1",
          items: [{ productId: "prod_1", quantity: 1, unitPrice: 300 }],
          amountPaid: 300,
          payments: [
            { paymentMethod: "CASH", amount: 200 },
            { paymentMethod: "MOBILE_MONEY", amount: 200 },
          ],
        }),
      /cannot exceed sale total amount/i
    );

    // 2. Split payment mismatch with amountPaid
    await assert.rejects(
      () =>
        createSale({
          businessId: "biz_rt",
          creatorId: "owner_1",
          items: [{ productId: "prod_1", quantity: 1, unitPrice: 300 }],
          amountPaid: 300,
          payments: [{ paymentMethod: "CASH", amount: 150 }],
        }),
      /must match amountPaid/i
    );

    // 3. Negative discount rejected
    await assert.rejects(
      () =>
        createSale({
          businessId: "biz_rt",
          creatorId: "owner_1",
          discount: -50,
          items: [{ productId: "prod_1", quantity: 1, unitPrice: 300 }],
        }),
      /Discount must be a valid non-negative number/i
    );

    // 4. recordSalePayments enforces validation even when isCheckoutPayment === true
    ctx.state.sales.push({
      id: "sale_chk_1",
      businessId: "biz_rt",
      customerId: null,
      status: "COMPLETED",
      totalAmount: new Prisma.Decimal("300.00"),
      amountPaid: new Prisma.Decimal("300.00"),
      balanceDue: new Prisma.Decimal("0.00"),
    });
    await assert.rejects(
      () =>
        recordSalePayments(
          {
            businessId: "biz_rt",
            saleId: "sale_chk_1",
            payments: [{ paymentMethod: "CASH", amount: 500 }],
            isCheckoutPayment: true,
          },
          ctx.db
        ),
      /cannot exceed sale total amount/i
    );
  });

  it("AVN-SEC-003 & AVN-SEC-008: Server Actions lock WORKER unitPrice, strip cost/profit fields, and block WORKER customer edits", async () => {
    const workerSession = {
      id: "sess_w1",
      userId: "worker_1",
      revokedAt: null,
      expiresAt: new Date(Date.now() + 3600_000),
      lastActiveAt: new Date(),
    };
    ctx.state.sessions.push(workerSession);
    const workerToken = await signSessionToken({
      userId: "worker_1",
      email: "worker@avencia.test",
      role: "WORKER",
      businessId: "biz_rt",
      sessionId: "sess_w1",
    });
    globalThis.__RT_COOKIES__.set(SESSION_COOKIE_NAME, workerToken);

    // Attacker worker attempts to sell prod_1 (300 GHS) for 1 GHS via createSaleAction
    const res = await createSaleAction({
      businessId: "biz_rt",
      items: [{ productId: "prod_1", quantity: 1, unitPrice: 1 }],
    });
    assert.equal(res.success, true, res.error);
    assert.equal(Number(res.data.totalAmount), 300); // Locked to server price!
    assert.equal("totalCost" in res.data, false);
    assert.equal("grossProfit" in res.data, false);
    assert.equal("unitCost" in res.data.saleItems[0], false);
    assert.equal("profit" in res.data.saleItems[0], false);

    // Attacker worker attempts updateCustomerAction -> rejected
    const updRes = await updateCustomerAction({
      id: "cust_vip",
      businessId: "biz_rt",
      name: "Hijacked",
    });
    assert.equal(updRes.success, false);
    assert.match(updRes.error, /OWNER/i);

    // Attacker worker calls getCustomersAction / getCustomerByIdAction -> sales/profit stripped
    const listRes = await getCustomersAction();
    assert.equal(listRes.success, true);
    assert.equal("totalProfit" in listRes.data[0], false);
    assert.equal("sales" in listRes.data[0], false);

    const detailRes = await getCustomerByIdAction("cust_vip");
    assert.equal(detailRes.success, true);
    assert.equal("sales" in detailRes.data, false);

    // Sanitizer direct verification
    const sanitized = sanitizeSaleForWorker({
      id: "s1",
      totalAmount: 300,
      totalCost: 120,
      grossProfit: 180,
      notes: "Walk-in [idemp:secret-key-123]",
      saleItems: [{ id: "si1", productId: "prod_1", quantity: 1, unitPrice: 300, unitCost: 120, cost: 120, costPesewas: 12000n, profit: 180, revenue: 300 }],
    });
    assert.equal(sanitized.notes, "Walk-in");
    assert.equal("totalCost" in sanitized, false);
    assert.equal("grossProfit" in sanitized, false);
    assert.equal("costPesewas" in sanitized.saleItems[0], false);
  });

  it("AVN-SEC-004: sanitizeReturnUrl blocks DOM XSS (javascript:) and Open Redirects, and enforces WORKER boundaries", () => {
    for (const bad of [
      "javascript:alert(1)",
      "JAVASCRIPT:alert(1)",
      "https://evil.com/phish",
      "//evil.com",
      "/\\evil.com",
      "/api/sales",
      "/login",
      "/mobile\r\nSet-Cookie: evil=1",
    ]) {
      assert.equal(sanitizeReturnUrl(bad), null, `Must reject ${bad}`);
    }
    assert.equal(sanitizeReturnUrl("/sales?tab=pos", { role: "OWNER" }), "/sales?tab=pos");
    assert.equal(sanitizeReturnUrl("/accounting", { role: "WORKER" }), null);
    assert.equal(sanitizeReturnUrl("/mobile/sell", { role: "WORKER" }), "/mobile/sell");
    assert.equal(sanitizeReturnUrl("/quick-price", { role: "WORKER" }), "/quick-price");

    assert.ok(readRepoFile("src/middleware.ts").includes("sanitizeReturnUrl"));
    assert.ok(readRepoFile("src/app/login/page.tsx").includes("sanitizeReturnUrl"));
  });

  it("AVN-SEC-005 & AVN-SEC-008: Notifications, Push, and Debt summary/PATCH enforce OWNER role", () => {
    for (const route of [
      "src/app/api/notifications/route.ts",
      "src/app/api/notifications/unread-count/route.ts",
      "src/app/api/notifications/read-all/route.ts",
      "src/app/api/notifications/[id]/route.ts",
      "src/app/api/notifications/[id]/read/route.ts",
      "src/app/api/push/subscribe/route.ts",
      "src/app/api/push/unsubscribe/route.ts",
      "src/app/api/push/vapid-public-key/route.ts",
    ]) {
      assert.ok(
        readRepoFile(route).includes('allowedRoles: ["OWNER"]'),
        `${route} must enforce OWNER role`
      );
    }

    const debtRoute = readRepoFile("src/app/api/debt/route.ts");
    assert.ok(debtRoute.includes('auth!.user.role !== "OWNER"'));
    assert.ok(debtRoute.includes('requireAuth(request, { allowedRoles: ["OWNER"] })'));
  });

  it("AVN-SEC-007: recordDebtPayment acquires customer-scoped advisory lock and enforces businessId on idempotency replay", async () => {
    ctx.state.sales.push({
      id: "sale_debt_1",
      businessId: "biz_rt",
      customerId: "cust_vip",
      status: "UNPAID",
      paymentStatus: "UNPAID",
      totalAmount: new Prisma.Decimal("200.00"),
      amountPaid: new Prisma.Decimal("0.00"),
      balanceDue: new Prisma.Decimal("200.00"),
      saleDate: new Date("2026-12-01T00:00:00Z"),
    });

    await recordDebtPayment({
      businessId: "biz_rt",
      collectorId: "owner_1",
      customerId: "cust_vip",
      amount: 100,
      paymentMethod: "CASH",
      idempotencyKey: "dp_key_1",
    });

    assert.ok(
      ctx.lockCalls.some((c) => c.values.some((v) => String(v).includes("debt_customer:biz_rt:cust_vip"))),
      "Must acquire customer-scoped advisory lock"
    );

    // Cross-business idempotency key collision must fail closed
    await assert.rejects(
      () =>
        recordDebtPayment({
          businessId: "other_biz",
          collectorId: "owner_1",
          customerId: "cust_vip",
          amount: 50,
          paymentMethod: "CASH",
          idempotencyKey: "dp_key_1",
        }),
      /Idempotency key conflict across business boundaries/
    );
  });

  it("AVN-SEC-009: Token verification rejects missing exp / alg=none, requireAuth enforces inactivity timeout & userId match, login omits raw token", async () => {
    // Token without exp rejected
    const header = utf8ToBase64Url(JSON.stringify({ alg: "HS256", typ: "JWT" }));
    const noExpPayload = utf8ToBase64Url(
      JSON.stringify({ userId: "owner_1", role: "OWNER", sessionId: "s1", businessId: "biz_rt" })
    );
    const key = await crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode(process.env.AUTH_SECRET),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"]
    );
    const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${header}.${noExpPayload}`));
    assert.equal(await verifySessionToken(`${header}.${noExpPayload}.${bufferToBase64Url(sig)}`), null);

    // Customer token without exp rejected
    const custNoExp = utf8ToBase64Url(
      JSON.stringify({ scope: "storefront_customer", accountId: "a1", sessionId: "s1" })
    );
    const custSig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${header}.${custNoExp}`));
    assert.equal(
      await verifyCustomerSessionToken(`${header}.${custNoExp}.${bufferToBase64Url(custSig)}`),
      null
    );
    // Valid customer token accepted
    const validCust = await signCustomerSessionToken({
      accountId: "a1",
      businessId: "biz_rt",
      sessionId: "s1",
    });
    assert.equal((await verifyCustomerSessionToken(validCust))?.accountId, "a1");

    // Inactivity timeout enforced in requireAuth
    ctx.state.sessions.push({
      id: "sess_stale",
      userId: "owner_1",
      revokedAt: null,
      expiresAt: new Date(Date.now() + 3600_000),
      lastActiveAt: new Date(Date.now() - INACTIVITY_TIMEOUT_MS - 60_000),
    });
    const staleToken = await signSessionToken({
      userId: "owner_1",
      email: "owner@avencia.test",
      role: "OWNER",
      businessId: "biz_rt",
      sessionId: "sess_stale",
    });
    const req = new Request("http://localhost/api/products", {
      headers: { cookie: `${SESSION_COOKIE_NAME}=${staleToken}` },
    });
    const authRes = await requireAuth(req);
    assert.equal(authRes.errorResponse?.status, 401);

    // Login route does not return raw token in JSON body
    const loginSrc = readRepoFile("src/app/api/auth/login/route.ts");
    assert.ok(!loginSrc.includes("token,\n      },\n      token,"));
    assert.ok(loginSrc.indexOf("verifyPassword(") < loginSrc.indexOf("!user.isActive"));
  });

  it("AVN-SEC-010..018: Headers, rate limits, atomic token claims, CSV formula neutralization, barcode, order ref entropy & AI bounds", () => {
    const nextCfg = readRepoFile("next.config.mjs");
    for (const hdr of [
      "X-Frame-Options",
      "X-Content-Type-Options",
      "Referrer-Policy",
      "Permissions-Policy",
      "Strict-Transport-Security",
      "Content-Security-Policy",
    ]) {
      assert.ok(nextCfg.includes(hdr), `next.config.mjs missing ${hdr}`);
    }

    assert.ok(readRepoFile("src/app/api/auth/forgot-password/route.ts").includes("429"));
    assert.ok(readRepoFile("src/app/api/auth/reset-password/route.ts").includes("429"));
    assert.ok(readRepoFile("src/app/api/auth/reset-password/route.ts").includes("updateMany"));
    assert.ok(readRepoFile("src/app/api/team/accept-invite/route.ts").includes("429"));
    assert.ok(readRepoFile("src/lib/services/team.ts").includes("updateMany"));

    const exportSrc = readRepoFile("src/app/api/data/export/route.ts");
    assert.ok(exportSrc.includes("X-Content-Type-Options"));
    assert.ok(exportSrc.includes("[=+\\-@"));

    const barcodeSrc = readRepoFile("src/app/api/products/barcode/route.ts");
    assert.ok(barcodeSrc.includes("SAFE_BARCODE_REGEX"));
    assert.ok(barcodeSrc.includes("encodeURIComponent"));
    assert.ok(barcodeSrc.includes("MAX_BARCODE_CACHE_ENTRIES"));

    assert.match(generateOrderReference(), /^AV-ORD-\d{8}-[0-9A-F]{32}$/);
    assert.equal(getOptimizedProductImageUrl("javascript:alert(1)", "card"), null);
    assert.equal(getOptimizedProductImageUrl("/logo/avencia-mark-dark.png", "card"), "/logo/avencia-mark-dark.png");

    const aiChat = readRepoFile("src/app/api/ai/chat/route.ts");
    assert.ok(!aiChat.includes('m.role === "system"'));

    const mw = readRepoFile("src/middleware.ts");
    assert.ok(!mw.includes('pathname.includes(".")'));
  });
});
