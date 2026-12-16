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

const PRISMA_SHIM_URL = "sec-gate://prisma-shim";
const NEXT_SERVER_SHIM_URL = "sec-gate://next-server-shim";
const SCHEDULER_SHIM_URL = "sec-gate://scheduler-shim";

globalThis.__SG_PRISMA__ = {};
globalThis.__SG_ENSURE_BIZ__ = async () => ({ id: "biz_sg", currency: "GHS" });
globalThis.__SG_CRON_CALLS__ = [];

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "@prisma/client") {
      return nextResolve(pathToFileURL(PRISMA_CLIENT_ENTRY).href, context);
    }
    if (specifier === "@/lib/db/prisma" || specifier.endsWith("/db/prisma")) {
      return { url: PRISMA_SHIM_URL, shortCircuit: true };
    }
    if (specifier === "next/server") {
      return { url: NEXT_SERVER_SHIM_URL, shortCircuit: true };
    }
    if (specifier === "@/lib/automation/scheduler") {
      return { url: SCHEDULER_SHIM_URL, shortCircuit: true };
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
          export const DEFAULT_BUSINESS_ID = "biz_sg";
          export const prisma = new Proxy({}, {
            get(_target, prop) { return globalThis.__SG_PRISMA__[prop]; }
          });
          export async function ensureDefaultBusiness(...args) {
            return await globalThis.__SG_ENSURE_BIZ__(...args);
          }
        `,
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
            }
            async json() { return JSON.parse(this._body); }
            static json(data, init = {}) {
              return new NextResponse(JSON.stringify(data), init);
            }
          }
          export class NextRequest extends Request {}
        `,
      };
    }
    if (url === SCHEDULER_SHIM_URL) {
      return {
        format: "module",
        shortCircuit: true,
        source: `
          const rec = (name) => async (bizId) => {
            globalThis.__SG_CRON_CALLS__.push({ name, bizId });
            return { ok: true };
          };
          export const runDailySummary = rec("daily");
          export const runWeeklySummary = rec("weekly");
          export const scanDormantCustomers = rec("dormancy");
          export const cleanupExpiredNotifications = rec("cleanup");
          export const runDebtReminders = rec("debts");
          export const runStockMatchingRecovery = rec("stock_matching");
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

const { generateOrderReference } = await import("../src/lib/storefront/order-core.ts");
const { lookupOnlineOrderByReferenceAndPhone } = await import("../src/lib/storefront/orders.ts");
const { checkDistributedRateLimit } = await import("../src/lib/storefront/rate-limit.ts");
const { getAuditLogs } = await import("../src/lib/services/audit.ts");
const cronRoute = await import("../src/app/api/automation/cron/route.ts");

describe("Avencia Luxury — Final Pre-Production Security Gate Verification", () => {
  let auditRows;
  let orders;

  beforeEach(() => {
    auditRows = [];
    globalThis.__SG_CRON_CALLS__ = [];
    orders = [
      {
        id: "ord_legacy",
        businessId: "biz_sg",
        orderReference: "AV-ORD-20261215-A1B2",
        normalizedPhone: "233551234567",
        customerName: "Ama Mensah",
        customerPhone: "+233 55 123 4567",
        deliveryLocation: "Osu",
        status: "AWAITING_REVIEW",
        subtotal: 280,
        currency: "GHS",
        createdAt: new Date("2026-12-15T10:00:00Z"),
        items: [],
      },
      {
        id: "ord_128",
        businessId: "biz_sg",
        orderReference: generateOrderReference(new Date("2026-12-16T10:00:00Z")),
        normalizedPhone: "233249998888",
        customerName: "Kwame Boateng",
        customerPhone: "+233 24 999 8888",
        deliveryLocation: "Airport",
        status: "CONFIRMED",
        subtotal: 450,
        currency: "GHS",
        createdAt: new Date("2026-12-16T10:00:00Z"),
        items: [],
      },
    ];

    globalThis.__SG_PRISMA__ = {
      auditLog: {
        count: async ({ where }) =>
          auditRows.filter(
            (r) =>
              r.action === where.action &&
              r.entityId === where.entityId &&
              r.createdAt >= where.createdAt.gte
          ).length,
        create: async ({ data }) => {
          const row = { id: `aud_${auditRows.length + 1}`, createdAt: new Date(), ...data };
          auditRows.push(row);
          return row;
        },
        findMany: async ({ where }) =>
          auditRows.filter((r) => {
            if (where.action?.not && r.action === where.action.not) return false;
            if (typeof where.action === "string" && r.action !== where.action) return false;
            return true;
          }),
      },
      onlineOrder: {
        findFirst: async ({ where }) =>
          orders.find(
            (o) =>
              o.businessId === where.businessId &&
              o.orderReference === where.orderReference &&
              o.normalizedPhone === where.normalizedPhone
          ) || null,
      },
    };
  });

  describe("Task 1 — 128-bit Order Reference Entropy & Lookup Compatibility", () => {
    it("generates 128-bit (32 hex char) unpredictable, collision-free references", () => {
      const seen = new Set();
      for (let i = 0; i < 1000; i++) {
        const ref = generateOrderReference(new Date("2026-12-16T12:00:00Z"));
        assert.match(ref, /^AV-ORD-20261216-[0-9A-F]{32}$/);
        assert.equal(seen.has(ref), false);
        seen.add(ref);
      }
      assert.equal(seen.size, 1000);
    });

    it("preserves legacy and 128-bit lookup while requiring matching phone number", async () => {
      const legacy = await lookupOnlineOrderByReferenceAndPhone({
        businessId: "biz_sg",
        orderReference: "AV-ORD-20261215-A1B2",
        phone: "0551234567",
      });
      assert.equal(legacy?.orderReference, "AV-ORD-20261215-A1B2");

      const ref128 = orders[1].orderReference;
      const modern = await lookupOnlineOrderByReferenceAndPhone({
        businessId: "biz_sg",
        orderReference: ref128,
        phone: "0249998888",
      });
      assert.equal(modern?.orderReference, ref128);

      // Reference alone with wrong phone must NOT expose order info
      const denied = await lookupOnlineOrderByReferenceAndPhone({
        businessId: "biz_sg",
        orderReference: ref128,
        phone: "0551234567",
      });
      assert.equal(denied, null);

      const statusRouteSrc = fs.readFileSync(
        path.join(REPO_ROOT, "src/app/api/storefront/orders/status/route.ts"),
        "utf8"
      );
      assert.ok(statusRouteSrc.includes(".max(64)"));
    });
  });

  describe("Task 2 — Distributed Fail-Safe Rate Limiting", () => {
    it("enforces shared PostgreSQL rate limit across independent calls and excludes RATE_LIMIT_HIT from getAuditLogs", async () => {
      delete process.env.UPSTASH_REDIS_REST_URL;
      delete process.env.UPSTASH_REDIS_REST_TOKEN;

      const key = `gate_rl_${Date.now()}`;
      const r1 = await checkDistributedRateLimit(key, {
        maxRequests: 2,
        windowMs: 60_000,
        sharedStore: "db",
        ipAddress: "203.0.113.10",
      });
      const r2 = await checkDistributedRateLimit(key, {
        maxRequests: 2,
        windowMs: 60_000,
        sharedStore: "db",
        ipAddress: "203.0.113.10",
      });
      const r3 = await checkDistributedRateLimit(key, {
        maxRequests: 2,
        windowMs: 60_000,
        sharedStore: "db",
        ipAddress: "203.0.113.10",
      });

      assert.equal(r1.allowed, true);
      assert.equal(r1.backend, "postgres");
      assert.equal(r2.allowed, true);
      assert.equal(r3.allowed, false);
      assert.equal(r3.backend, "postgres");
      assert.ok(r3.retryAfterSeconds >= 1);

      // Normal getAuditLogs must hide internal RATE_LIMIT_HIT rows
      auditRows.push({
        id: "aud_real",
        businessId: "biz_sg",
        action: "SALE_CREATED",
        entityType: "SALE",
        createdAt: new Date(),
      });
      const logs = await getAuditLogs("biz_sg");
      assert.equal(logs.logs.length, 1);
      assert.equal(logs.logs[0].action, "SALE_CREATED");
    });

    it("fails safely to in-memory limiter if shared DB store errors", async () => {
      globalThis.__SG_PRISMA__.auditLog.count = async () => {
        throw new Error("DB timeout");
      };

      const key = `gate_rl_fallback_${Date.now()}`;
      const r1 = await checkDistributedRateLimit(key, {
        maxRequests: 1,
        windowMs: 60_000,
        sharedStore: "db",
      });
      const r2 = await checkDistributedRateLimit(key, {
        maxRequests: 1,
        windowMs: 60_000,
        sharedStore: "db",
      });

      assert.equal(r1.allowed, true);
      assert.equal(r1.backend, "memory");
      assert.equal(r2.allowed, false);
      assert.equal(r2.backend, "memory");
    });

    it("verifies full 6-condition distributed rate-limiter failure matrix and multi-instance behavior", async () => {
      const prevUrl = process.env.UPSTASH_REDIS_REST_URL;
      const prevToken = process.env.UPSTASH_REDIS_REST_TOKEN;

      const createMockPg = () => {
        const rows = [];
        return {
          rows,
          client: {
            auditLog: {
              count: async ({ where }) =>
                rows.filter(
                  (r) =>
                    r.action === where.action &&
                    r.entityId === where.entityId &&
                    r.createdAt >= where.createdAt.gte
                ).length,
              create: async ({ data }) => {
                rows.push({ createdAt: new Date(), ...data });
                return rows[rows.length - 1];
              },
            },
          },
        };
      };

      const createMockRedisFetch = (shouldFail = false) => {
        const counts = new Map();
        return async (_url, init) => {
          if (shouldFail) {
            throw new Error("Upstash Redis network unreachable");
          }
          const body = JSON.parse(init.body);
          const redisKey = body[0][1];
          const next = (counts.get(redisKey) || 0) + 1;
          counts.set(redisKey, next);
          return new Response(
            JSON.stringify([{ result: next }, { result: 1 }, { result: 55_000 }]),
            { status: 200, headers: { "content-type": "application/json" } }
          );
        };
      };

      try {
        // Condition 1: Redis available (with PG also available) -> uses upstash_redis, does not hit PG
        process.env.UPSTASH_REDIS_REST_URL = "https://redis.avencia.test";
        process.env.UPSTASH_REDIS_REST_TOKEN = "token_test";
        const pg1 = createMockPg();
        const redisFetch1 = createMockRedisFetch(false);
        const c1a = await checkDistributedRateLimit("c1_key", {
          maxRequests: 2,
          windowMs: 60_000,
          sharedStore: "db",
          _deps: { fetchImpl: redisFetch1, prismaClient: pg1.client, businessId: "biz_sg" },
        });
        const c1b = await checkDistributedRateLimit("c1_key", {
          maxRequests: 2,
          windowMs: 60_000,
          sharedStore: "db",
          _deps: { fetchImpl: redisFetch1, prismaClient: pg1.client, businessId: "biz_sg" },
        });
        const c1c = await checkDistributedRateLimit("c1_key", {
          maxRequests: 2,
          windowMs: 60_000,
          sharedStore: "db",
          _deps: { fetchImpl: redisFetch1, prismaClient: pg1.client, businessId: "biz_sg" },
        });
        assert.equal(c1a.backend, "upstash_redis");
        assert.equal(c1a.allowed, true);
        assert.equal(c1b.allowed, true);
        assert.equal(c1c.allowed, false);
        assert.equal(c1c.backend, "upstash_redis");
        assert.equal(pg1.rows.length, 0);

        // Condition 2: Redis unavailable (network error), PG available -> falls back cleanly to postgres
        const pg2 = createMockPg();
        const failingRedis = createMockRedisFetch(true);
        const c2a = await checkDistributedRateLimit("c2_key", {
          maxRequests: 1,
          windowMs: 60_000,
          sharedStore: "db",
          _deps: { fetchImpl: failingRedis, prismaClient: pg2.client, businessId: "biz_sg" },
        });
        const c2b = await checkDistributedRateLimit("c2_key", {
          maxRequests: 1,
          windowMs: 60_000,
          sharedStore: "db",
          _deps: { fetchImpl: failingRedis, prismaClient: pg2.client, businessId: "biz_sg" },
        });
        assert.equal(c2a.backend, "postgres");
        assert.equal(c2a.allowed, true);
        assert.equal(c2b.backend, "postgres");
        assert.equal(c2b.allowed, false);

        // Condition 3 & 5: Redis unavailable + PG unavailable -> falls back to memory, still enforces per-instance limit
        const brokenPg = {
          auditLog: {
            count: async () => {
              throw new Error("PostgreSQL connection refused");
            },
            create: async () => {
              throw new Error("PostgreSQL connection refused");
            },
          },
        };
        const mem3 = new Map();
        const c3a = await checkDistributedRateLimit("c3_key", {
          maxRequests: 1,
          windowMs: 60_000,
          sharedStore: "db",
          _deps: {
            fetchImpl: failingRedis,
            prismaClient: brokenPg,
            businessId: "biz_sg",
            memoryStore: mem3,
          },
        });
        const c3b = await checkDistributedRateLimit("c3_key", {
          maxRequests: 1,
          windowMs: 60_000,
          sharedStore: "db",
          _deps: {
            fetchImpl: failingRedis,
            prismaClient: brokenPg,
            businessId: "biz_sg",
            memoryStore: mem3,
          },
        });
        assert.equal(c3a.backend, "memory");
        assert.equal(c3a.allowed, true);
        assert.equal(c3b.backend, "memory");
        assert.equal(c3b.allowed, false);

        // Condition 4: PG unavailable, Redis available -> Tier 1 Redis handles limit cleanly with zero failure
        const redisFetch4 = createMockRedisFetch(false);
        const c4a = await checkDistributedRateLimit("c4_key", {
          maxRequests: 1,
          windowMs: 60_000,
          sharedStore: "db",
          _deps: { fetchImpl: redisFetch4, prismaClient: brokenPg, businessId: "biz_sg" },
        });
        const c4b = await checkDistributedRateLimit("c4_key", {
          maxRequests: 1,
          windowMs: 60_000,
          sharedStore: "db",
          _deps: { fetchImpl: redisFetch4, prismaClient: brokenPg, businessId: "biz_sg" },
        });
        assert.equal(c4a.backend, "upstash_redis");
        assert.equal(c4a.allowed, true);
        assert.equal(c4b.backend, "upstash_redis");
        assert.equal(c4b.allowed, false);

        // Condition 6: Multi-instance simulation (Instance A vs Instance B with separate memory maps)
        delete process.env.UPSTASH_REDIS_REST_URL;
        delete process.env.UPSTASH_REDIS_REST_TOKEN;
        const sharedPg6 = createMockPg();
        const instanceAMem = new Map();
        const instanceBMem = new Map();

        // sharedStore: "db" shares state across Instance A & Instance B via PG
        for (let i = 0; i < 3; i++) {
          const r = await checkDistributedRateLimit("c6_shared_db", {
            maxRequests: 4,
            windowMs: 60_000,
            sharedStore: "db",
            _deps: { prismaClient: sharedPg6.client, businessId: "biz_sg", memoryStore: instanceAMem },
          });
          assert.equal(r.allowed, true);
          assert.equal(r.backend, "postgres");
        }
        const instB4 = await checkDistributedRateLimit("c6_shared_db", {
          maxRequests: 4,
          windowMs: 60_000,
          sharedStore: "db",
          _deps: { prismaClient: sharedPg6.client, businessId: "biz_sg", memoryStore: instanceBMem },
        });
        const instB5 = await checkDistributedRateLimit("c6_shared_db", {
          maxRequests: 4,
          windowMs: 60_000,
          sharedStore: "db",
          _deps: { prismaClient: sharedPg6.client, businessId: "biz_sg", memoryStore: instanceBMem },
        });
        assert.equal(instB4.allowed, true);
        assert.equal(instB5.allowed, false);
        assert.equal(instB5.backend, "postgres");

        // sharedStore: "redis-only" without Redis falls back to isolated per-instance memory
        const roA = await checkDistributedRateLimit("c6_ro", {
          maxRequests: 1,
          windowMs: 60_000,
          sharedStore: "redis-only",
          _deps: { memoryStore: instanceAMem },
        });
        const roB = await checkDistributedRateLimit("c6_ro", {
          maxRequests: 1,
          windowMs: 60_000,
          sharedStore: "redis-only",
          _deps: { memoryStore: instanceBMem },
        });
        assert.equal(roA.backend, "memory");
        assert.equal(roA.allowed, true);
        assert.equal(roB.backend, "memory");
        assert.equal(roB.allowed, true);

        // Verify ALL auth, registration, recovery, invite, and checkout/status routes use sharedStore: "db" (never "redis-only")
        const sensitiveRoutes = [
          "src/app/api/auth/forgot-password/route.ts",
          "src/app/api/auth/reset-password/route.ts",
          "src/app/api/team/accept-invite/route.ts",
          "src/app/api/storefront/auth/login/route.ts",
          "src/app/api/storefront/auth/register/route.ts",
          "src/app/api/storefront/orders/route.ts",
          "src/app/api/storefront/orders/status/route.ts",
        ];
        for (const relPath of sensitiveRoutes) {
          const src = fs.readFileSync(path.join(REPO_ROOT, relPath), "utf8");
          assert.ok(
            src.includes('sharedStore: "db"') && !src.includes('sharedStore: "redis-only"'),
            `${relPath} must use sharedStore: "db"`
          );
        }

        // Verify AuditLog RATE_LIMIT_HIT retention pruning exists in scheduler cleanup
        const schedulerSrc = fs.readFileSync(
          path.join(REPO_ROOT, "src/lib/automation/scheduler.ts"),
          "utf8"
        );
        assert.ok(
          schedulerSrc.includes('action: "RATE_LIMIT_HIT"') &&
            schedulerSrc.includes("auditLog.deleteMany"),
          "cleanupExpiredNotifications must prune stale RATE_LIMIT_HIT audit rows"
        );
      } finally {
        if (prevUrl !== undefined) process.env.UPSTASH_REDIS_REST_URL = prevUrl;
        else delete process.env.UPSTASH_REDIS_REST_URL;
        if (prevToken !== undefined) process.env.UPSTASH_REDIS_REST_TOKEN = prevToken;
        else delete process.env.UPSTASH_REDIS_REST_TOKEN;
      }
    });
  });

  describe("Task 4 — Bearer-Only Cron Authentication", () => {
    it("rejects query-string ?secret= fallback, fails closed without CRON_SECRET, and accepts valid Bearer token", async () => {
      const secret = "cron_gate_test_secret_value_123456";
      process.env.CRON_SECRET = secret;

      // Query string secret MUST be rejected (401)
      const queryReq = new Request(
        `https://avencia.test/api/automation/cron?task=daily&secret=${secret}`,
        { method: "GET" }
      );
      const queryRes = await cronRoute.GET(queryReq);
      assert.equal(queryRes.status, 401);
      assert.equal(globalThis.__SG_CRON_CALLS__.length, 0);

      // Missing CRON_SECRET fails closed (401)
      delete process.env.CRON_SECRET;
      const missingRes = await cronRoute.POST(
        new Request("https://avencia.test/api/automation/cron?task=daily", {
          method: "POST",
          headers: { authorization: `Bearer ${secret}` },
        })
      );
      assert.equal(missingRes.status, 401);

      // Valid Bearer token succeeds (200)
      process.env.CRON_SECRET = secret;
      const okRes = await cronRoute.POST(
        new Request("https://avencia.test/api/automation/cron?task=daily", {
          method: "POST",
          headers: { authorization: `Bearer ${secret}` },
        })
      );
      assert.equal(okRes.status, 200);
      assert.equal(globalThis.__SG_CRON_CALLS__.length, 1);
      assert.equal(globalThis.__SG_CRON_CALLS__[0].name, "daily");
    });
  });
});
