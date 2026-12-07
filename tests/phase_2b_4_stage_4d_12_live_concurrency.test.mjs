import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { AsyncLocalStorage } from "node:async_hooks";
import { createRequire, registerHooks } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

const REPO_ROOT = path.resolve(import.meta.dirname, "..");
const require = createRequire(import.meta.url);
const ts = require("D:/Projects/Avencia Project/node_modules/typescript");

if (
  !process.env.DATABASE_URL ||
  !process.env.DATABASE_URL.includes("127.0.0.1:55432") ||
  !process.env.DATABASE_URL.includes("avencia_stage_4d_12_test")
) {
  throw new Error(
    "SAFETY STOP: Requires disposable local DATABASE_URL targeting 127.0.0.1:55432/avencia_stage_4d_12_test."
  );
}

const PRISMA_CLIENT_ENTRY = require.resolve("@prisma/client");
const { PrismaClient } = require(PRISMA_CLIENT_ENTRY);
const c1 = new PrismaClient();
const c2 = new PrismaClient();
const dbAls = new AsyncLocalStorage();
globalThis.__STAGE_4D_12_DB_ALS__ = dbAls;
globalThis.__STAGE_4D_12_DEFAULT_DB__ = c1;

const PRISMA_SHIM_URL = "stage4d12://prisma-shim";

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
          export const DEFAULT_BUSINESS_ID = "biz_default_avencia";
          export const prisma = new Proxy({}, {
            get(_t, prop) {
              const client = globalThis.__STAGE_4D_12_DB_ALS__.getStore() || globalThis.__STAGE_4D_12_DEFAULT_DB__;
              const val = client[prop];
              return typeof val === "function" ? val.bind(client) : val;
            }
          });
          export async function ensureDefaultBusiness() { return {}; }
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

const RUN_TAG = `s4d12_${Date.now().toString(36)}`;

function createBarrier(count) {
  let arrived = 0;
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  return async () => {
    arrived += 1;
    if (arrived >= count) release();
    await gate;
  };
}

let txSeq = 10000;
async function pgCreateFinancialEvent(input, tx) {
  const existing = await tx.financialEvent.findUnique({
    where: { idempotencyKey: input.idempotencyKey },
  });
  if (existing) {
    return Object.assign(existing, { isIdempotentReplay: true });
  }
  return await tx.financialEvent.create({
    data: {
      businessId: input.businessId,
      eventType: input.eventType,
      sourceType: input.sourceType,
      sourceId: input.sourceId,
      eventSequence: input.eventSequence ?? 1,
      idempotencyKey: input.idempotencyKey,
      metadata: input.metadata || {},
    },
  });
}

async function pgCreateJournalTransaction(input, tx) {
  const { acquireFailClosedAdvisoryLock } = await import("../src/lib/inventory/locking.ts");
  const { parseDecimalToPesewasStrict } = await import("../src/lib/financial/pesewa.ts");
  await acquireFailClosedAdvisoryLock(tx, `txn_seq:${input.businessId}`);

  let dr = 0n;
  let cr = 0n;
  for (const l of input.lines) {
    dr += parseDecimalToPesewasStrict(String(l.debit || 0));
    cr += parseDecimalToPesewasStrict(String(l.credit || 0));
  }
  if (dr !== cr || dr <= 0n) {
    throw new Error(`UNBALANCED_JOURNAL: dr=${dr} cr=${cr}`);
  }

  txSeq += 1;
  const draft = await tx.journalTransaction.create({
    data: {
      businessId: input.businessId,
      transactionNumber: `JRN-${RUN_TAG}-${txSeq}`,
      transactionDate: new Date(),
      eventId: input.eventId || null,
      description: input.description,
      status: "DRAFT",
    },
  });

  await tx.journalEntry.createMany({
    data: input.lines.map((l, idx) => ({
      transactionId: draft.id,
      businessId: input.businessId,
      accountId: l.accountId,
      debit: l.debit,
      credit: l.credit,
      lineNumber: idx + 1,
      description: l.description || null,
    })),
  });

  return await tx.journalTransaction.update({
    where: { id: draft.id },
    data: { status: "POSTED", postedAt: new Date() },
  });
}

async function pgReverseJournalTransaction(input, tx) {
  const { acquireFailClosedAdvisoryLock } = await import("../src/lib/inventory/locking.ts");
  await acquireFailClosedAdvisoryLock(tx, `txn_seq:${input.businessId}`);

  const orig = await tx.journalTransaction.findUniqueOrThrow({
    where: { id: input.transactionId },
    include: { entries: { orderBy: { lineNumber: "asc" } } },
  });

  txSeq += 1;
  const draftRev = await tx.journalTransaction.create({
    data: {
      businessId: input.businessId,
      transactionNumber: `JRN-REV-${RUN_TAG}-${txSeq}`,
      transactionDate: new Date(),
      description: `REVERSAL of ${orig.transactionNumber}: ${input.reason}`,
      status: "DRAFT",
    },
  });

  await tx.journalEntry.createMany({
    data: orig.entries.map((e, idx) => ({
      transactionId: draftRev.id,
      businessId: input.businessId,
      accountId: e.accountId,
      debit: e.credit,
      credit: e.debit,
      lineNumber: idx + 1,
      description: `Reversal: ${input.reason}`,
    })),
  });

  const revTxn = await tx.journalTransaction.update({
    where: { id: draftRev.id },
    data: { status: "POSTED", postedAt: new Date() },
  });

  const revLink = await tx.journalReversal.create({
    data: {
      businessId: input.businessId,
      originalTransactionId: orig.id,
      reversalTransactionId: revTxn.id,
      reason: input.reason,
      reversedById: input.reversedById || null,
    },
  });

  return { originalTransaction: orig, reversalTransaction: revTxn, reversalLink: revLink };
}

test("Stage 4D.12 Live PostgreSQL Concurrency & Integrity Suite (CT-01 through CT-07)", async (t) => {
  const locking = await import("../src/lib/inventory/locking.ts");
  const pesewa = await import("../src/lib/financial/pesewa.ts");
  const priceVariance = await import("../src/lib/financial/price-variance.ts");
  const expenses = await import("../src/lib/services/expenses.ts");
  const shipmentsCore = await import("../src/lib/services/shipments-core.ts");
  const clsMod = await import("../src/lib/services/landed-cost-classification.ts");
  const allocMod = await import("../src/lib/services/landed-cost-allocation.ts");
  const revMod = await import("../src/lib/services/landed-cost-reversal.ts");
  const regMod = await import("../src/lib/services/landed-cost-register.ts");
  const supFinCore = await import("../src/lib/services/supplier-finance-core.ts");
  const salesMod = await import("../src/lib/services/sales.ts");

  const shipService = shipmentsCore.createShipmentsService({
    prisma: c1,
    ensureDefaultBusiness: async () => ({}),
    parseDecimalToPesewasStrict: pesewa.parseDecimalToPesewasStrict,
    formatPesewasToDecimalString: pesewa.formatPesewasToDecimalString,
    acquireFailClosedAdvisoryLock: locking.acquireFailClosedAdvisoryLock,
    acquireInboundShipmentLocks: locking.acquireInboundShipmentLocks,
    acquireInboundShipmentItemLocks: locking.acquireInboundShipmentItemLocks,
    acquireInventoryLocks: locking.acquireInventoryLocks,
    sortDeterministicIds: locking.sortDeterministicIds,
    checkPostingCutoverEligibility: expenses.checkPostingCutoverEligibility,
    createFinancialEvent: pgCreateFinancialEvent,
    createJournalTransaction: pgCreateJournalTransaction,
  });

  const clsDeps = {
    ensureDefaultBusiness: async () => ({}),
    acquireFailClosedAdvisoryLock: locking.acquireFailClosedAdvisoryLock,
    acquireSupplierInvoiceLocks: locking.acquireSupplierInvoiceLocks,
    acquireSupplierInvoiceLineLocks: locking.acquireSupplierInvoiceLineLocks,
    acquireInboundShipmentLocks: locking.acquireInboundShipmentLocks,
  };

  const allocDeps = {
    ensureDefaultBusiness: async () => ({}),
    checkPostingCutoverEligibility: expenses.checkPostingCutoverEligibility,
    acquireFailClosedAdvisoryLock: locking.acquireFailClosedAdvisoryLock,
    acquireSupplierInvoiceLocks: locking.acquireSupplierInvoiceLocks,
    acquireSupplierInvoiceLineLocks: locking.acquireSupplierInvoiceLineLocks,
    acquireInboundShipmentLocks: locking.acquireInboundShipmentLocks,
    acquireInboundShipmentItemLocks: locking.acquireInboundShipmentItemLocks,
    acquireBatchShipmentReceiptLocks: locking.acquireBatchShipmentReceiptLocks,
    acquireBatchShipmentReceiptItemLocks: locking.acquireBatchShipmentReceiptItemLocks,
    acquireInventoryLocks: locking.acquireInventoryLocks,
    sortDeterministicIds: locking.sortDeterministicIds,
    createFinancialEvent: pgCreateFinancialEvent,
    createJournalTransaction: pgCreateJournalTransaction,
  };

  const supDeps = {
    ensureDefaultBusiness: async () => ({}),
    checkPostingCutoverEligibility: expenses.checkPostingCutoverEligibility,
    acquireFailClosedAdvisoryLock: locking.acquireFailClosedAdvisoryLock,
    acquireSupplierInvoiceLocks: locking.acquireSupplierInvoiceLocks,
    acquireSupplierPaymentLocks: locking.acquireSupplierPaymentLocks,
    acquireInventoryLocks: locking.acquireInventoryLocks,
    sortDeterministicIds: locking.sortDeterministicIds,
    parseDecimalToPesewasStrict: pesewa.parseDecimalToPesewasStrict,
    formatPesewasToDecimalString: pesewa.formatPesewasToDecimalString,
    computePurchasePriceVariance: priceVariance.computePurchasePriceVariance,
    createFinancialEvent: pgCreateFinancialEvent,
    createJournalTransaction: pgCreateJournalTransaction,
    reverseJournalTransaction: pgReverseJournalTransaction,
  };

  async function seedBusiness(suffix) {
    const owner = await c1.user.create({
      data: {
        name: `Owner ${RUN_TAG}_${suffix}`,
        email: `owner_${RUN_TAG}_${suffix}@test.local`,
        passwordHash: "synthetic_hash",
        role: "OWNER",
      },
    });
    const biz = await c1.business.create({
      data: {
        name: `Avencia 4D12 ${RUN_TAG}_${suffix}`,
        ownerId: owner.id,
        currency: "GHS",
      },
    });
    await c1.setting.create({
      data: {
        businessId: biz.id,
        currency: "GHS",
        cutoverActivatedAt: new Date("2026-11-30T00:00:00Z"),
      },
    });
    await c1.account.createMany({
      data: [
        { businessId: biz.id, code: "1110", name: "Cash Drawer", category: "ASSET", normalBalance: "DEBIT" },
        { businessId: biz.id, code: "1120", name: "MoMo", category: "ASSET", normalBalance: "DEBIT" },
        { businessId: biz.id, code: "1130", name: "Bank", category: "ASSET", normalBalance: "DEBIT" },
        { businessId: biz.id, code: "1210", name: "AR", category: "ASSET", normalBalance: "DEBIT" },
        { businessId: biz.id, code: "1310", name: "Inventory", category: "ASSET", normalBalance: "DEBIT" },
        { businessId: biz.id, code: "1390", name: "Landed Cost Clearing", category: "ASSET", normalBalance: "DEBIT" },
        { businessId: biz.id, code: "2110", name: "Accounts Payable", category: "LIABILITY", normalBalance: "CREDIT" },
        { businessId: biz.id, code: "2120", name: "GRNI", category: "LIABILITY", normalBalance: "CREDIT" },
        { businessId: biz.id, code: "4110", name: "Sales Revenue", category: "REVENUE", normalBalance: "CREDIT" },
        { businessId: biz.id, code: "4120", name: "Sales Discounts", category: "REVENUE", normalBalance: "DEBIT" },
        { businessId: biz.id, code: "5110", name: "COGS", category: "EXPENSE", normalBalance: "DEBIT" },
      ],
    });
    const supplier = await c1.supplier.create({
      data: { businessId: biz.id, name: `Supplier ${suffix}` },
    });
    const product = await c1.product.create({
      data: {
        businessId: biz.id,
        name: `Fragrance ${suffix}`,
        sku: `SKU-${RUN_TAG}-${suffix}`,
        sellingPrice: "200.00",
        defaultCostPrice: "33.33",
      },
    });
    const customer = await c1.customer.create({
      data: {
        businessId: biz.id,
        name: `Customer ${suffix}`,
        phone: `02400000${suffix.slice(-2).padStart(2, "0")}`,
      },
    });
    return { owner, biz, supplier, product, customer };
  }

  async function assertAllJournalsBalanced(businessId) {
    const txns = await c1.journalTransaction.findMany({
      where: { businessId },
      include: { entries: true },
    });
    for (const txn of txns) {
      let dr = 0n;
      let cr = 0n;
      for (const e of txn.entries) {
        dr += pesewa.parseDecimalToPesewasStrict(String(e.debit));
        cr += pesewa.parseDecimalToPesewasStrict(String(e.credit));
      }
      assert.equal(dr, cr, `Journal ${txn.transactionNumber} unbalanced: dr=${dr} cr=${cr}`);
    }
  }

  await t.test("CT-01: Concurrent Landed-Cost Allocation vs FIFO Sale (c1 vs c2)", async () => {
    const { owner, biz, supplier, product, customer } = await seedBusiness("ct01");
    // Create shipment + receipt via real Stage 4D.10 shipmentsCore (sets BatchItem.totalCostPesewas & remainingCostPesewas)
    const shp = await shipService.createInboundShipment({
      businessId: biz.id,
      shipmentNumber: `SHP-CT01-${RUN_TAG}`,
      supplierId: supplier.id,
      createdById: owner.id,
      items: [{ lineNumber: 1, productId: product.id, expectedUnits: 3, agreedPoUnitCost: "33.33" }],
    });
    const shipItem = shp.items[0];
    await shipService.transitionInboundShipmentStatus({
      businessId: biz.id,
      shipmentId: shp.id,
      targetStatus: "IN_TRANSIT",
    });
    const rcpt = await shipService.recordPhysicalReceipt({
      businessId: biz.id,
      shipmentId: shp.id,
      receiptNumber: `RCPT-CT01-${RUN_TAG}`,
      receivedById: owner.id,
      idempotencyKey: `rcpt_ct01_${RUN_TAG}`,
      lines: [{ shipmentItemId: shipItem.id, acceptedUnits: 3, rejectedUnits: 0 }],
    });
    const postedRcpt = await shipService.postPhysicalReceiptInventoryAndGrni({
      businessId: biz.id,
      receiptId: rcpt.receipt.id,
      postedById: owner.id,
      idempotencyKey: `rcpt_post_ct01_${RUN_TAG}`,
    });
    const batchItemId = postedRcpt.receipt.items[0].batchItemId;
    const batchId = postedRcpt.receipt.items[0].batchId;

    // Verify Stage 4D.10 initialized pesewa fields (3 * 3333 = 9999p)
    const biInit = await c1.batchItem.findUniqueOrThrow({ where: { id: batchItemId } });
    assert.equal(biInit.totalCostPesewas, 9_999n);
    assert.equal(biInit.remainingCostPesewas, 9_999n);

    // Create & classify & post landed-cost invoice (1_000p)
    const inv = await c1.supplierInvoice.create({
      data: {
        businessId: biz.id,
        supplierId: supplier.id,
        invoiceNumber: `INV-CT01-${RUN_TAG}`,
        invoiceDate: new Date(),
        totalAmount: "10.00",
        totalAmountPesewas: 1_000n,
        status: "DRAFT",
      },
    });
    const line = await c1.supplierInvoiceLine.create({
      data: {
        invoiceId: inv.id,
        lineNumber: 1,
        description: "Freight",
        amount: "10.00",
        amountPesewas: 1_000n,
        lineType: "LANDED_COST",
        debitAccountCode: "1390",
        postingStatus: "LINE_DRAFT",
      },
    });
    await clsMod.classifyLandedCostInvoiceLineCore(clsDeps, c1, {
      businessId: biz.id,
      invoiceLineId: line.id,
      targetShipmentId: shp.id,
      category: "FREIGHT_INTL",
      actorId: owner.id,
    });
    await supFinCore.postSupplierInvoiceCore(supDeps, c1, {
      businessId: biz.id,
      invoiceId: inv.id,
      postedById: owner.id,
    });

    // Compete: c1 runs allocateLandedCostCore, c2 runs createSale (1 unit)
    const barrier = createBarrier(2);
    const [allocRes, saleRes] = await Promise.allSettled([
      (async () => {
        await barrier();
        return allocMod.allocateLandedCostCore(allocDeps, c1, {
          businessId: biz.id,
          invoiceLineId: line.id,
          idempotencyKey: `alloc_ct01_${RUN_TAG}`,
          actorId: owner.id,
        });
      })(),
      (async () => {
        await barrier();
        return dbAls.run(c2, () =>
          salesMod.createSale({
            businessId: biz.id,
            creatorId: owner.id,
            customerId: customer.id,
            amountPaid: 0,
            paymentMethod: "CASH",
            items: [{ productId: product.id, quantity: 1, unitPrice: 200 }],
          })
        );
      })(),
    ]);

    // Sale must always succeed; allocation either succeeded BEFORE sale (total=10_999p) or rejected AFTER sale (total=9_999p)
    assert.equal(saleRes.status, "fulfilled", `Sale failed: ${saleRes.reason}`);
    const biFinal = await c1.batchItem.findUniqueOrThrow({ where: { id: batchItemId } });
    const saleItem = await c1.saleItem.findFirstOrThrow({
      where: { saleId: saleRes.value.id },
    });

    if (allocRes.status === "fulfilled") {
      // Allocation serialized first: total = 10_999p, sale 1 of 3 = floor(10_999 / 3) = 3_666p, rem = 7_333p
      assert.equal(biFinal.totalCostPesewas, 10_999n);
      assert.equal(saleItem.costPesewas, 3_666n);
      assert.equal(biFinal.remainingCostPesewas, 7_333n);
    } else {
      // Sale serialized first -> batch.hasCommencedSales = true -> allocation blocked fail-closed!
      assert.match(String(allocRes.reason), /ERR_COMMENCED_BATCH_ALLOCATION_FORBIDDEN/);
      assert.equal(biFinal.totalCostPesewas, 9_999n);
      assert.equal(saleItem.costPesewas, 3_333n);
      assert.equal(biFinal.remainingCostPesewas, 6_666n);
    }
    assert.equal(biFinal.totalCostPesewas, BigInt(saleItem.costPesewas) + BigInt(biFinal.remainingCostPesewas));
    await assertAllJournalsBalanced(biz.id);
  });

  await t.test("CT-02: Concurrent Sale Void vs Sale Void (c1 vs c2)", async () => {
    const { owner, biz, supplier, product, customer } = await seedBusiness("ct02");
    const shp = await shipService.createInboundShipment({
      businessId: biz.id,
      shipmentNumber: `SHP-CT02-${RUN_TAG}`,
      supplierId: supplier.id,
      createdById: owner.id,
      items: [{ lineNumber: 1, productId: product.id, expectedUnits: 3, agreedPoUnitCost: "33.34" }],
    });
    await shipService.transitionInboundShipmentStatus({ businessId: biz.id, shipmentId: shp.id, targetStatus: "IN_TRANSIT" });
    const rcpt = await shipService.recordPhysicalReceipt({
      businessId: biz.id,
      shipmentId: shp.id,
      receiptNumber: `RCPT-CT02-${RUN_TAG}`,
      receivedById: owner.id,
      idempotencyKey: `rcpt_ct02_${RUN_TAG}`,
      lines: [{ shipmentItemId: shp.items[0].id, acceptedUnits: 3, rejectedUnits: 0 }],
    });
    const posted = await shipService.postPhysicalReceiptInventoryAndGrni({
      businessId: biz.id,
      receiptId: rcpt.receipt.id,
      postedById: owner.id,
      idempotencyKey: `rcpt_post_ct02_${RUN_TAG}`,
    });
    const batchItemId = posted.receipt.items[0].batchItemId;

    const sale = await dbAls.run(c1, () =>
      salesMod.createSale({
        businessId: biz.id,
        creatorId: owner.id,
        customerId: customer.id,
        amountPaid: 0,
        paymentMethod: "CASH",
        items: [{ productId: product.id, quantity: 2, unitPrice: 200 }],
      })
    );

    const barrier = createBarrier(2);
    const [v1, v2] = await Promise.allSettled([
      (async () => {
        await barrier();
        return dbAls.run(c1, () => salesMod.voidSale(sale.id, "Void race 1", biz.id));
      })(),
      (async () => {
        await barrier();
        return dbAls.run(c2, () => salesMod.voidSale(sale.id, "Void race 2", biz.id));
      })(),
    ]);

    const ok = [v1, v2].filter((r) => r.status === "fulfilled");
    const err = [v1, v2].filter((r) => r.status === "rejected");
    assert.equal(ok.length, 1, `Exactly one voidSale must succeed; reasons: v1=${v1.reason}, v2=${v2.reason}`);
    assert.equal(err.length, 1, "Duplicate concurrent voidSale must reject");

    const bi = await c1.batchItem.findUniqueOrThrow({ where: { id: batchItemId } });
    assert.equal(bi.quantityRemaining, 3);
    assert.equal(bi.remainingCostPesewas, 10_002n);
    assert.equal(bi.totalCostPesewas, 10_002n);
  });

  await t.test("CT-03 & CT-04: Concurrent PPV Posting vs Landed-Cost Allocation & PPV Reversal", async () => {
    const { owner, biz, supplier, product } = await seedBusiness("ct03");
    const shp = await shipService.createInboundShipment({
      businessId: biz.id,
      shipmentNumber: `SHP-CT03-${RUN_TAG}`,
      supplierId: supplier.id,
      createdById: owner.id,
      items: [{ lineNumber: 1, productId: product.id, expectedUnits: 4, agreedPoUnitCost: "100.00" }],
    });
    await shipService.transitionInboundShipmentStatus({ businessId: biz.id, shipmentId: shp.id, targetStatus: "IN_TRANSIT" });
    const rcpt = await shipService.recordPhysicalReceipt({
      businessId: biz.id,
      shipmentId: shp.id,
      receiptNumber: `RCPT-CT03-${RUN_TAG}`,
      receivedById: owner.id,
      idempotencyKey: `rcpt_ct03_${RUN_TAG}`,
      lines: [{ shipmentItemId: shp.items[0].id, acceptedUnits: 4, rejectedUnits: 0 }],
    });
    const posted = await shipService.postPhysicalReceiptInventoryAndGrni({
      businessId: biz.id,
      receiptId: rcpt.receipt.id,
      postedById: owner.id,
      idempotencyKey: `rcpt_post_ct03_${RUN_TAG}`,
    });
    const rcptItemId = posted.receipt.items[0].id;
    const batchItemId = posted.receipt.items[0].batchItemId;

    // Goods invoice with +5_000p PPV (40_000p GRNI -> 45_000p actual)
    const goodsInv = await c1.supplierInvoice.create({
      data: {
        businessId: biz.id,
        supplierId: supplier.id,
        invoiceNumber: `GINV-CT03-${RUN_TAG}`,
        invoiceDate: new Date(),
        totalAmount: "450.00",
        totalAmountPesewas: 45_000n,
        status: "DRAFT",
      },
    });
    await c1.supplierInvoiceLine.create({
      data: {
        invoiceId: goodsInv.id,
        lineNumber: 1,
        description: "Goods",
        amount: "450.00",
        amountPesewas: 45_000n,
        lineType: "GOODS_INVENTORY",
        debitAccountCode: "1310",
        matchedReceiptItemId: rcptItemId,
        matchedUnits: 4,
        postingStatus: "LINE_DRAFT",
      },
    });

    // Landed-cost invoice (8_000p)
    const lcInv = await c1.supplierInvoice.create({
      data: {
        businessId: biz.id,
        supplierId: supplier.id,
        invoiceNumber: `LCINV-CT03-${RUN_TAG}`,
        invoiceDate: new Date(),
        totalAmount: "80.00",
        totalAmountPesewas: 8_000n,
        status: "DRAFT",
      },
    });
    const lcLine = await c1.supplierInvoiceLine.create({
      data: {
        invoiceId: lcInv.id,
        lineNumber: 1,
        description: "Duty",
        amount: "80.00",
        amountPesewas: 8_000n,
        lineType: "LANDED_COST",
        debitAccountCode: "1390",
        postingStatus: "LINE_DRAFT",
      },
    });
    await clsMod.classifyLandedCostInvoiceLineCore(clsDeps, c1, {
      businessId: biz.id,
      invoiceLineId: lcLine.id,
      targetShipmentId: shp.id,
      category: "IMPORT_CUSTOMS_DUTY",
      actorId: owner.id,
    });
    await supFinCore.postSupplierInvoiceCore(supDeps, c1, {
      businessId: biz.id,
      invoiceId: lcInv.id,
      postedById: owner.id,
    });

    // CT-03: Concurrent PPV posting (c1) vs Landed-cost allocation (c2)
    const barrier = createBarrier(2);
    const [ppvRes, lcRes] = await Promise.allSettled([
      (async () => {
        await barrier();
        return supFinCore.postSupplierInvoiceCore(supDeps, c1, {
          businessId: biz.id,
          invoiceId: goodsInv.id,
          postedById: owner.id,
        });
      })(),
      (async () => {
        await barrier();
        return allocMod.allocateLandedCostCore(allocDeps, c2, {
          businessId: biz.id,
          invoiceLineId: lcLine.id,
          idempotencyKey: `alloc_ct03_${RUN_TAG}`,
          actorId: owner.id,
        });
      })(),
    ]);

    assert.equal(ppvRes.status, "fulfilled", `PPV failed: ${ppvRes.reason}`);
    assert.equal(lcRes.status, "fulfilled", `LC failed: ${lcRes.reason}`);

    const biMid = await c1.batchItem.findUniqueOrThrow({ where: { id: batchItemId } });
    // 40_000 + 5_000 (PPV) + 8_000 (LC) = 53_000p!
    assert.equal(biMid.totalCostPesewas, 53_000n);
    assert.equal(biMid.remainingCostPesewas, 53_000n);
    assert.equal(pesewa.parseDecimalToPesewasStrict(String(biMid.totalCost)), 53_000n);

    // CT-04: Concurrent PPV reversal (c1) vs Landed-cost reversal (c2)
    const lcAllocId = lcRes.value.allocations[0].id;
    const b2 = createBarrier(2);
    const [ppvRev, lcRev] = await Promise.allSettled([
      (async () => {
        await b2();
        return supFinCore.reverseSupplierInvoiceCore(supDeps, c1, {
          businessId: biz.id,
          invoiceId: goodsInv.id,
          reason: "Reverse PPV",
          reversedById: owner.id,
        });
      })(),
      (async () => {
        await b2();
        return revMod.reverseLandedCostAllocationCore(allocDeps, c2, {
          businessId: biz.id,
          allocationId: lcAllocId,
          reason: "Reverse LC",
          idempotencyKey: `rev_ct04_${RUN_TAG}`,
          actorId: owner.id,
        });
      })(),
    ]);
    assert.equal(ppvRev.status, "fulfilled", `PPV rev failed: ${ppvRev.reason}`);
    assert.equal(lcRev.status, "fulfilled", `LC rev failed: ${lcRev.reason}`);

    const biEnd = await c1.batchItem.findUniqueOrThrow({ where: { id: batchItemId } });
    assert.equal(biEnd.totalCostPesewas, 40_000n);
    assert.equal(biEnd.remainingCostPesewas, 40_000n);
    assert.equal(pesewa.parseDecimalToPesewasStrict(String(biEnd.totalCost)), 40_000n);
    await assertAllJournalsBalanced(biz.id);
  });

  await t.test("CT-05, CT-06 & CT-07: Concurrent Idempotency, Failure Rollback & Exact Pesewa Conservation", async () => {
    const { owner, biz, supplier, product, customer } = await seedBusiness("ct05");
    const shp = await shipService.createInboundShipment({
      businessId: biz.id,
      shipmentNumber: `SHP-CT05-${RUN_TAG}`,
      supplierId: supplier.id,
      createdById: owner.id,
      items: [{ lineNumber: 1, productId: product.id, expectedUnits: 3, agreedPoUnitCost: "33.33" }],
    });
    await shipService.transitionInboundShipmentStatus({ businessId: biz.id, shipmentId: shp.id, targetStatus: "IN_TRANSIT" });
    const rcpt = await shipService.recordPhysicalReceipt({
      businessId: biz.id,
      shipmentId: shp.id,
      receiptNumber: `RCPT-CT05-${RUN_TAG}`,
      receivedById: owner.id,
      idempotencyKey: `rcpt_ct05_${RUN_TAG}`,
      lines: [{ shipmentItemId: shp.items[0].id, acceptedUnits: 3, rejectedUnits: 0 }],
    });
    const posted = await shipService.postPhysicalReceiptInventoryAndGrni({
      businessId: biz.id,
      receiptId: rcpt.receipt.id,
      postedById: owner.id,
      idempotencyKey: `rcpt_post_ct05_${RUN_TAG}`,
    });
    const batchItemId = posted.receipt.items[0].batchItemId;

    const lcInv = await c1.supplierInvoice.create({
      data: {
        businessId: biz.id,
        supplierId: supplier.id,
        invoiceNumber: `LCINV-CT05-${RUN_TAG}`,
        invoiceDate: new Date(),
        totalAmount: "0.02",
        totalAmountPesewas: 2n,
        status: "DRAFT",
      },
    });
    const lcLine = await c1.supplierInvoiceLine.create({
      data: {
        invoiceId: lcInv.id,
        lineNumber: 1,
        description: "Handling",
        amount: "0.02",
        amountPesewas: 2n,
        lineType: "LANDED_COST",
        debitAccountCode: "1390",
        postingStatus: "LINE_DRAFT",
      },
    });
    await clsMod.classifyLandedCostInvoiceLineCore(clsDeps, c1, {
      businessId: biz.id,
      invoiceLineId: lcLine.id,
      targetShipmentId: shp.id,
      category: "PORT_TERMINAL_HANDLING",
      actorId: owner.id,
    });
    await supFinCore.postSupplierInvoiceCore(supDeps, c1, {
      businessId: biz.id,
      invoiceId: lcInv.id,
      postedById: owner.id,
    });

    // CT-06: Failure injection rollback on FinancialEvent failure
    const failingEventDeps = {
      ...allocDeps,
      createFinancialEvent: async () => {
        throw new Error("INJECTED_EVENT_FAILURE");
      },
    };
    await assert.rejects(
      allocMod.allocateLandedCostCore(failingEventDeps, c1, {
        businessId: biz.id,
        invoiceLineId: lcLine.id,
        idempotencyKey: `fail_ct06_${RUN_TAG}`,
        actorId: owner.id,
      }),
      /INJECTED_EVENT_FAILURE/
    );
    const biAfterFail = await c1.batchItem.findUniqueOrThrow({ where: { id: batchItemId } });
    assert.equal(biAfterFail.totalCostPesewas, 9_999n);

    // CT-05: Concurrent same idempotencyKey (c1 vs c2)
    const barrier = createBarrier(2);
    const sameKey = `same_ct05_${RUN_TAG}`;
    const [a1, a2] = await Promise.allSettled([
      (async () => {
        await barrier();
        return allocMod.allocateLandedCostCore(allocDeps, c1, {
          businessId: biz.id,
          invoiceLineId: lcLine.id,
          idempotencyKey: sameKey,
          actorId: owner.id,
        });
      })(),
      (async () => {
        await barrier();
        return allocMod.allocateLandedCostCore(allocDeps, c2, {
          businessId: biz.id,
          invoiceLineId: lcLine.id,
          idempotencyKey: sameKey,
          actorId: owner.id,
        });
      })(),
    ]);
    assert.equal(a1.status, "fulfilled");
    assert.equal(a2.status, "fulfilled");
    const statuses = [a1.value.status, a2.value.status].sort();
    assert.deepEqual(statuses, ["ALLOCATED", "IDEMPOTENT_REPLAY"]);

    // CT-07: BatchItem now has 9_999n + 2n = 10_001n across 3 units -> 3 sequential 1-unit sales consume 3_333 + 3_334 + 3_334 = 10_001n!
    const s1 = await dbAls.run(c1, () =>
      salesMod.createSale({
        businessId: biz.id,
        creatorId: owner.id,
        customerId: customer.id,
        amountPaid: 0,
        paymentMethod: "CASH",
        items: [{ productId: product.id, quantity: 1, unitPrice: 200 }],
      })
    );
    const s2 = await dbAls.run(c2, () =>
      salesMod.createSale({
        businessId: biz.id,
        creatorId: owner.id,
        customerId: customer.id,
        amountPaid: 0,
        paymentMethod: "CASH",
        items: [{ productId: product.id, quantity: 1, unitPrice: 200 }],
      })
    );
    const s3 = await dbAls.run(c1, () =>
      salesMod.createSale({
        businessId: biz.id,
        creatorId: owner.id,
        customerId: customer.id,
        amountPaid: 0,
        paymentMethod: "CASH",
        items: [{ productId: product.id, quantity: 1, unitPrice: 200 }],
      })
    );

    const si1 = await c1.saleItem.findFirstOrThrow({ where: { saleId: s1.id } });
    const si2 = await c1.saleItem.findFirstOrThrow({ where: { saleId: s2.id } });
    const si3 = await c1.saleItem.findFirstOrThrow({ where: { saleId: s3.id } });
    assert.deepEqual([si1.costPesewas, si2.costPesewas, si3.costPesewas], [3_333n, 3_334n, 3_334n]);

    const biZero = await c1.batchItem.findUniqueOrThrow({ where: { id: batchItemId } });
    assert.equal(biZero.quantityRemaining, 0);
    assert.equal(biZero.remainingCostPesewas, 0n);

    // Register & GL 1390 reconciliation
    const reg = await regMod.getLandedCostClearingRegisterCore(
      { ensureDefaultBusiness: async () => ({}) },
      c1,
      { businessId: biz.id }
    );
    assert.equal(reg.summary.exceptionCount, 0);
    assert.equal(reg.summary.totalOutstanding1390Pesewas, 0n);
    assert.equal(reg.entries[0].reconciliationStatus, "RECONCILED");
    await assertAllJournalsBalanced(biz.id);
  });

  t.after(async () => {
    await c1.$disconnect();
    await c2.$disconnect();
  });
});
