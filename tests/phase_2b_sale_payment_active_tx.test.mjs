import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire, registerHooks } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

const REPO_ROOT = path.resolve(import.meta.dirname, "..");
const require = createRequire(import.meta.url);
const ts = require("D:/Projects/Avencia Project/node_modules/typescript");
const PRISMA_CLIENT_ENTRY = require.resolve("@prisma/client");
const PRISMA_SHIM_URL = "stage4d-release://prisma-shim";

globalThis.__MOCK_ENSURE_DEFAULT_BIZ__ = async () => {};
globalThis.__MOCK_PRISMA__ = {};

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
      for (const candidate of [target + ".ts", target + ".tsx", path.join(target, "index.ts"), target]) {
        if (fs.existsSync(candidate)) {
          return nextResolve(pathToFileURL(candidate).href, context);
        }
      }
    }
    if ((specifier.startsWith("./") || specifier.startsWith("../")) && !path.extname(specifier)) {
      const parentDir = context.parentURL ? path.dirname(fileURLToPath(context.parentURL)) : REPO_ROOT;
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

const { recordSalePayments } = await import("../src/lib/services/payment-ledger-integration.ts");

function buildMockTxClient() {
  const lockCalls = [];
  const createdPayments = [];
  const updatedPayments = [];

  const tx = {
    $queryRaw: async (...args) => {
      lockCalls.push(args);
      return [{ pg_advisory_xact_lock: "" }];
    },
    salePayment: {
      findFirst: async () => null,
      create: async ({ data }) => {
        const row = { id: `sp_${createdPayments.length + 1}`, ...data };
        createdPayments.push(row);
        return row;
      },
      update: async ({ where, data }) => {
        updatedPayments.push({ where, data });
        return { id: where.id, ...data };
      },
    },
    sale: {
      findFirst: async () => ({
        id: "sale_paid_1",
        businessId: "biz_1",
        customerId: null,
        status: "COMPLETED",
        totalAmount: 100,
        amountPaid: 100,
        balanceDue: 0,
      }),
    },
    account: {
      findUnique: async ({ where }) => ({
        id: `acct_${where.businessId_code.code}`,
        code: where.businessId_code.code,
        isActive: true,
      }),
      findMany: async () => [
        { id: "acct_1110", code: "1110", isActive: true },
        { id: "acct_1210", code: "1210", isActive: true },
      ],
    },
    financialEvent: {
      findFirst: async () => null,
      findUnique: async () => null,
      create: async ({ data }) => ({ id: "fe_1", ...data }),
    },
    journalTransaction: {
      findFirst: async () => null,
      create: async ({ data }) => ({ id: "jt_1", ...data }),
      findUniqueOrThrow: async ({ where }) => ({ id: where.id }),
      update: async ({ where, data }) => ({ id: where.id, ...data }),
    },
    journalEntry: {
      createMany: async ({ data }) => ({ count: data.length }),
    },
  };

  return { tx, lockCalls, createdPayments, updatedPayments };
}

describe("payment-ledger-integration active tx vs top-level PrismaClient", () => {
  it("runs directly on an active tx without $transaction (simulating sales.ts createSale with amountPaid > 0)", async () => {
    const { tx, lockCalls, createdPayments, updatedPayments } = buildMockTxClient();
    assert.equal(typeof tx.$transaction, "undefined");

    const res = await recordSalePayments(
      {
        businessId: "biz_1",
        saleId: "sale_paid_1",
        collectorId: "user_1",
        payments: [{ paymentMethod: "CASH", amount: 100 }],
        idempotencyKey: "sp_idemp_active_tx_1",
        autoPostLedger: true,
        isCheckoutPayment: true,
      },
      tx
    );

    assert.equal(res.isIdempotentReplay, false);
    assert.equal(res.saleId, "sale_paid_1");
    assert.equal(res.totalPayment, 100);
    assert.equal(lockCalls.length, 3);
    assert.equal(createdPayments.length, 1);
    assert.equal(updatedPayments.length, 1);
  });

  it("calls $transaction when passed a top-level PrismaClient", async () => {
    const { tx, createdPayments } = buildMockTxClient();
    let transactionInvocations = 0;

    const topLevelClient = {
      ...tx,
      $transaction: async (fn) => {
        transactionInvocations += 1;
        return await fn(tx);
      },
    };

    const res = await recordSalePayments(
      {
        businessId: "biz_1",
        saleId: "sale_paid_1",
        collectorId: "user_1",
        payments: [{ paymentMethod: "CASH", amount: 100 }],
        idempotencyKey: "sp_idemp_top_client_1",
        autoPostLedger: true,
        isCheckoutPayment: true,
      },
      topLevelClient
    );

    assert.equal(transactionInvocations, 1);
    assert.equal(res.isIdempotentReplay, false);
    assert.equal(createdPayments.length, 1);
  });
});
