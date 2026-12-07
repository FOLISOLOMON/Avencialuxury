import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { createRequire } from "node:module";

import {
  acquireFailClosedAdvisoryLock,
  acquireInboundShipmentItemLocks,
  acquireInboundShipmentLocks,
  acquireInventoryLocks,
  acquireSupplierInvoiceLocks,
  sortDeterministicIds,
} from "../src/lib/inventory/locking.ts";
import { createShipmentsService } from "../src/lib/services/shipments-core.ts";
import {
  computeRecognizedApFromEvents,
  postSupplierInvoiceCore,
  reverseSupplierInvoiceCore,
} from "../src/lib/services/supplier-finance-core.ts";
import { computePurchasePriceVariance } from "../src/lib/financial/price-variance.ts";
import {
  formatPesewasToDecimalString,
  parseDecimalToPesewasStrict,
} from "../src/lib/financial/pesewa.ts";

const require = createRequire(import.meta.url);
const { PrismaClient } = require(
  path.join(process.env.LOCALAPPDATA, "AvenciaStage4G", "prisma-client")
);

if (!process.env.DATABASE_URL || !process.env.DATABASE_URL.includes("avencia_stage_4g_baseline_test")) {
  throw new Error(
    "SAFETY STOP: phase_2b_4_stage_4g_6_synthetic_posting.test.mjs requires DATABASE_URL targeting avencia_stage_4g_baseline_test."
  );
}

const c1 = new PrismaClient();
const c2 = new PrismaClient();
const RUN_TAG = `s4g6_${Date.now().toString(36)}`;
const SYNTHETIC_BIZ_IDS = new Set();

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

// Synthetic-business-only DI gate callback: never modifies Setting or real cutover state
async function syntheticOnlyCutoverGate(businessId, client) {
  if (SYNTHETIC_BIZ_IDS.has(businessId)) {
    return { eligible: true, cutoverDate: new Date("2026-11-28T00:00:00Z") };
  }
  const db = client || c1;
  const setting = await db.setting.findFirst({ where: { businessId } });
  if (!setting || !setting.cutoverActivatedAt) {
    return {
      eligible: false,
      cutoverDate: null,
      reason: "ERR_CUTOVER_NOT_APPROVED: Closed for non-synthetic businesses.",
    };
  }
  return { eligible: true, cutoverDate: setting.cutoverActivatedAt };
}

async function pgCreateFinancialEvent(input, tx) {
  const existing = await tx.financialEvent.findUnique({
    where: { idempotencyKey: input.idempotencyKey },
  });
  if (existing) return existing;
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

let txSeqCounter = 100;
async function pgCreateJournalTransaction(input, tx) {
  await acquireFailClosedAdvisoryLock(tx, `txn_seq:${input.businessId}`);
  let drSum = 0n;
  let crSum = 0n;
  for (const l of input.lines) {
    drSum += parseDecimalToPesewasStrict(String(l.debit || 0));
    crSum += parseDecimalToPesewasStrict(String(l.credit || 0));
  }
  if (drSum !== crSum || drSum <= 0n) {
    throw new Error(`Unbalanced journal in test helper: dr=${drSum} cr=${crSum}`);
  }
  txSeqCounter += 1;
  const draft = await tx.journalTransaction.create({
    data: {
      businessId: input.businessId,
      transactionNumber: `JRN-${RUN_TAG}-${txSeqCounter}`,
      description: input.description,
      transactionDate: input.transactionDate ? new Date(input.transactionDate) : new Date(),
      status: "DRAFT",
      eventId: input.eventId || null,
      postedById: input.postedById || null,
      entries: {
        create: input.lines.map((l, idx) => ({
          businessId: input.businessId,
          lineNumber: idx + 1,
          accountId: l.accountId,
          debit: l.debit || 0,
          credit: l.credit || 0,
          description: l.description || null,
        })),
      },
    },
  });
  return await tx.journalTransaction.update({
    where: { id: draft.id },
    data: { status: "POSTED", postedAt: new Date() },
    include: { entries: true },
  });
}

async function pgReverseJournalTransaction(input, tx) {
  await acquireFailClosedAdvisoryLock(tx, `jrn_rev:${input.businessId}:${input.transactionId}`);
  const orig = await tx.journalTransaction.findUniqueOrThrow({
    where: { id: input.transactionId },
    include: { entries: { orderBy: { lineNumber: "asc" } } },
  });
  const existingRev = await tx.journalReversal.findUnique({
    where: { originalTransactionId: orig.id },
  });
  if (existingRev) {
    throw new Error(`DUPLICATE_JOURNAL_REVERSAL: ${orig.id}`);
  }
  const revEvent = await pgCreateFinancialEvent(
    {
      businessId: input.businessId,
      eventType: "REVERSAL",
      sourceType: "JOURNAL_TRANSACTION",
      sourceId: orig.id,
      idempotencyKey: `rev_${orig.id}`,
      metadata: { reason: input.reason },
    },
    tx
  );
  const revTx = await pgCreateJournalTransaction(
    {
      businessId: input.businessId,
      description: `Reversal: ${orig.description} (${input.reason})`,
      eventId: revEvent.id,
      postedById: input.reversedById || null,
      lines: orig.entries.map((e) => ({
        accountId: e.accountId,
        debit: Number(e.credit),
        credit: Number(e.debit),
        description: `Reversal of line ${e.lineNumber}`,
      })),
    },
    tx
  );
  await tx.journalReversal.create({
    data: {
      businessId: input.businessId,
      originalTransactionId: orig.id,
      reversalTransactionId: revTx.id,
      reason: input.reason,
      reversedById: input.reversedById || null,
    },
  });
  return revTx;
}

function buildShipmentsSvc(db, overrideCreateJournal) {
  return createShipmentsService({
    prisma: db,
    ensureDefaultBusiness: async () => {},
    acquireFailClosedAdvisoryLock,
    acquireInboundShipmentLocks,
    acquireInboundShipmentItemLocks,
    acquireInventoryLocks,
    sortDeterministicIds,
    checkPostingCutoverEligibility: syntheticOnlyCutoverGate,
    createFinancialEvent: pgCreateFinancialEvent,
    createJournalTransaction: overrideCreateJournal || pgCreateJournalTransaction,
    reverseJournalTransaction: pgReverseJournalTransaction,
    parseDecimalToPesewasStrict,
    formatPesewasToDecimalString,
  });
}

function buildSupplierDeps() {
  return {
    ensureDefaultBusiness: async () => {},
    checkPostingCutoverEligibility: syntheticOnlyCutoverGate,
    acquireFailClosedAdvisoryLock,
    acquireSupplierInvoiceLocks,
    acquireInventoryLocks,
    sortDeterministicIds,
    createFinancialEvent: pgCreateFinancialEvent,
    createJournalTransaction: pgCreateJournalTransaction,
    reverseJournalTransaction: pgReverseJournalTransaction,
    computePurchasePriceVariance,
    formatPesewasToDecimalString,
    parseDecimalToPesewasStrict,
  };
}

let bizSeq = 0;
async function createSyntheticBusinessWithCoa(label) {
  bizSeq += 1;
  const suffix = `${RUN_TAG}_${bizSeq}`;
  const owner = await c1.user.create({
    data: {
      name: `Synthetic Owner ${suffix}`,
      email: `syn_${suffix}@stage4g6.local`,
      passwordHash: "synthetic_nonlogin",
      role: "OWNER",
    },
  });
  const biz = await c1.business.create({
    data: { name: `${label} ${suffix}`, ownerId: owner.id },
  });
  SYNTHETIC_BIZ_IDS.add(biz.id);

  const coa = [
    ["1110", "Cash Drawer", "ASSET", "DEBIT"],
    ["1310", "Merchandise Inventory", "ASSET", "DEBIT"],
    ["1390", "Landed Cost Clearing", "ASSET", "DEBIT"],
    ["2110", "Accounts Payable", "LIABILITY", "CREDIT"],
    ["2120", "GRNI Clearing", "LIABILITY", "CREDIT"],
    ["5110", "Cost of Goods Sold", "EXPENSE", "DEBIT"],
    ["6120", "Packaging & Supplies", "EXPENSE", "DEBIT"],
    ["6140", "Store Operations & Utilities", "EXPENSE", "DEBIT"],
  ];
  for (const [code, name, category, normalBalance] of coa) {
    await c1.account.create({ data: { businessId: biz.id, code, name, category, normalBalance } });
  }
  return { biz, owner };
}

test.before(async () => {
  const [r1] = await c1.$queryRaw`SELECT current_database() AS db, host(inet_server_addr()) AS addr, inet_server_port() AS port, version() AS ver, pg_backend_pid() AS pid`;
  const [r2] = await c2.$queryRaw`SELECT pg_backend_pid() AS pid`;
  assert.equal(r1.db, "avencia_stage_4g_baseline_test");
  assert.equal(r1.addr, "127.0.0.1");
  assert.equal(Number(r1.port), 55432);
  assert.match(r1.ver, /PostgreSQL 16\.16/);
  assert.notEqual(r1.pid, r2.pid);
  console.log(`IDENTITY_VERIFIED: db=${r1.db} pid1=${r1.pid} pid2=${r2.pid}`);
});

test.after(async () => {
  await c1.$disconnect();
  await c2.$disconnect();
});

test("PG-4G5-01 (Live PostgreSQL): Receipt posting, concurrent duplicate posting, idempotency, and atomic rollback on journal failure", async () => {
  const { biz, owner } = await createSyntheticBusinessWithCoa("PG4G5_01");
  const prod = await c1.product.create({
    data: { businessId: biz.id, name: `Oud ${RUN_TAG}`, sku: `SKU-1-${RUN_TAG}`, defaultCostPrice: 100, sellingPrice: 150 },
  });
  const shp = await c1.inboundShipment.create({
    data: {
      businessId: biz.id,
      shipmentNumber: `SHP-01-${RUN_TAG}`,
      status: "IN_TRANSIT",
      expectedTotalUnits: 10,
      items: {
        create: [{ lineNumber: 1, productId: prod.id, expectedUnits: 10, agreedPoUnitCostPesewas: 100_00n, valuationStatus: "VALUED" }],
      },
    },
    include: { items: true },
  });
  const si = shp.items[0];
  const svc1 = buildShipmentsSvc(c1);
  const svc2 = buildShipmentsSvc(c2);

  // 1. Record physical receipt (4 accepted units)
  const recRes = await svc1.recordPhysicalReceipt({
    businessId: biz.id,
    shipmentId: shp.id,
    receiptNumber: `REC-01-${RUN_TAG}`,
    idempotencyKey: `idem-rec-01-${RUN_TAG}`,
    lines: [{ shipmentItemId: si.id, acceptedUnits: 4, rejectedUnits: 0 }],
  });

  // 2. Concurrent duplicate posting of same receiptId across c1 and c2
  const b = createBarrier(2);
  const [p1, p2] = await Promise.all([
    (async () => {
      await b();
      return await svc1.postPhysicalReceiptInventoryAndGrni({ businessId: biz.id, receiptId: recRes.receipt.id, postedById: owner.id });
    })(),
    (async () => {
      await b();
      return await svc2.postPhysicalReceiptInventoryAndGrni({ businessId: biz.id, receiptId: recRes.receipt.id, postedById: owner.id });
    })(),
  ]);
  assert.equal([p1.idempotentReplay, p2.idempotentReplay].filter((x) => !x).length, 1);
  assert.equal([p1.idempotentReplay, p2.idempotentReplay].filter((x) => x).length, 1);
  assert.equal(p1.receipt.journalTransactionId, p2.receipt.journalTransactionId);
  const postedJrnId = p1.receipt.journalTransactionId;

  assert.equal(await c1.batch.count({ where: { businessId: biz.id } }), 1);
  assert.equal(await c1.batchItem.count({ where: { batch: { businessId: biz.id } } }), 1);
  assert.equal(await c1.inventoryTransaction.count({ where: { businessId: biz.id, type: "PURCHASE" } }), 1);
  assert.equal(await c1.journalTransaction.count({ where: { businessId: biz.id } }), 1);

  const postSi = await c1.inboundShipmentItem.findUniqueOrThrow({ where: { id: si.id } });
  assert.equal(postSi.inventoryPostedUnits, 4);

  // Verify DR 1310 / CR 2120 = 400.00
  const jrn = await c1.journalTransaction.findUniqueOrThrow({
    where: { id: postedJrnId },
    include: { entries: { include: { account: true } } },
  });
  const e1310 = jrn.entries.find((e) => e.account.code === "1310");
  const e2120 = jrn.entries.find((e) => e.account.code === "2120");
  assert.equal(parseDecimalToPesewasStrict(String(e1310.debit)), 400_00n);
  assert.equal(parseDecimalToPesewasStrict(String(e2120.credit)), 400_00n);

  // 3. Simulated journal failure on second receipt -> atomic rollback
  const rec2 = await svc1.recordPhysicalReceipt({
    businessId: biz.id,
    shipmentId: shp.id,
    receiptNumber: `REC-02-${RUN_TAG}`,
    idempotencyKey: `idem-rec-02-${RUN_TAG}`,
    lines: [{ shipmentItemId: si.id, acceptedUnits: 3, rejectedUnits: 0 }],
  });
  const failingSvc = buildShipmentsSvc(c1, async () => {
    throw new Error("SIMULATED_JOURNAL_FAILURE");
  });
  await assert.rejects(
    () => failingSvc.postPhysicalReceiptInventoryAndGrni({ businessId: biz.id, receiptId: rec2.receipt.id, postedById: owner.id }),
    /SIMULATED_JOURNAL_FAILURE/
  );
  const afterFailSi = await c1.inboundShipmentItem.findUniqueOrThrow({ where: { id: si.id } });
  assert.equal(afterFailSi.inventoryPostedUnits, 4); // unchanged
  assert.equal(await c1.journalTransaction.count({ where: { businessId: biz.id } }), 1);
  console.log(`PG-4G5-01_EVIDENCE: biz=${biz.id} jrn=${p1.journalTransactionId}`);
});

test("PG-4G5-02 (Live PostgreSQL): Supplier invoice matching, competing matches, Q1 PPV (10/5/5/50.00), and held 1390/VAT lines", async () => {
  const { biz, owner } = await createSyntheticBusinessWithCoa("PG4G5_02");
  const sup = await c1.supplier.create({ data: { businessId: biz.id, name: `Sup ${RUN_TAG}` } });
  const prod = await c1.product.create({
    data: { businessId: biz.id, name: `Rose ${RUN_TAG}`, sku: `SKU-2-${RUN_TAG}`, defaultCostPrice: 100, sellingPrice: 150 },
  });
  const shp = await c1.inboundShipment.create({
    data: {
      businessId: biz.id,
      shipmentNumber: `SHP-02-${RUN_TAG}`,
      status: "IN_TRANSIT",
      expectedTotalUnits: 10,
      items: {
        create: [{ lineNumber: 1, productId: prod.id, expectedUnits: 10, agreedPoUnitCostPesewas: 100_00n, valuationStatus: "VALUED" }],
      },
    },
    include: { items: true },
  });
  const si = shp.items[0];
  const svc = buildShipmentsSvc(c1);
  const deps = buildSupplierDeps();

  // Two partial receipts (6 + 4 = 10 units) posted to inventory -> 1 Batch/BatchItem (10 units @ 100.00 = 1000.00)
  const recA = await svc.recordPhysicalReceipt({
    businessId: biz.id,
    shipmentId: shp.id,
    receiptNumber: `REC-2A-${RUN_TAG}`,
    idempotencyKey: `idem-2A-${RUN_TAG}`,
    lines: [{ shipmentItemId: si.id, acceptedUnits: 6, rejectedUnits: 0 }],
  });
  const recB = await svc.recordPhysicalReceipt({
    businessId: biz.id,
    shipmentId: shp.id,
    receiptNumber: `REC-2B-${RUN_TAG}`,
    idempotencyKey: `idem-2B-${RUN_TAG}`,
    lines: [{ shipmentItemId: si.id, acceptedUnits: 4, rejectedUnits: 0 }],
  });
  await svc.postPhysicalReceiptInventoryAndGrni({ businessId: biz.id, receiptId: recA.receipt.id, postedById: owner.id });
  await svc.postPhysicalReceiptInventoryAndGrni({ businessId: biz.id, receiptId: recB.receipt.id, postedById: owner.id });

  const batch = await c1.batch.findFirstOrThrow({ where: { businessId: biz.id }, include: { batchItems: true } });
  const bi = batch.batchItems[0];
  assert.equal(bi.quantityPurchased, 10);
  assert.equal(parseDecimalToPesewasStrict(String(bi.totalCost)), 1000_00n);

  // Prior FIFO sale of 5 units @ 100.00 = 500.00 (5 remaining)
  await c1.batchItem.update({ where: { id: bi.id }, data: { quantityRemaining: 5 } });
  await c1.batch.update({ where: { id: batch.id }, data: { hasCommencedSales: true, salesHistoryStatus: "COMMENCED", firstSaleAt: new Date() } });
  const histSale = await c1.sale.create({
    data: {
      businessId: biz.id,
      subtotal: 750,
      discount: 0,
      totalAmount: 750,
      totalCost: 500,
      grossProfit: 250,
      saleItems: {
        create: [{ productId: prod.id, batchId: batch.id, quantity: 5, unitPrice: 150, unitCost: 100, revenue: 750, cost: 500, profit: 250 }],
      },
    },
    include: { saleItems: true },
  });

  // Competing invoices matching the same partial receipt items + held LANDED_COST & IMPORT_VAT_BLOCKED lines
  const inv1 = await c1.supplierInvoice.create({
    data: {
      businessId: biz.id,
      supplierId: sup.id,
      invoiceNumber: `INV-2A-${RUN_TAG}`,
      invoiceDate: new Date("2026-11-28"),
      totalAmount: 1450,
      totalAmountPesewas: 1450_00n,
      status: "DRAFT",
      lines: {
        create: [
          {
            lineNumber: 1,
            description: "Matched 10 units (1100.00 vs 1000.00 GRNI -> +100.00 total var, +50.00 inv, +50.00 COGS)",
            amount: 1100,
            amountPesewas: 1100_00n,
            lineType: "GOODS_INVENTORY",
            debitAccountCode: "1310",
            receiptMatches: {
              create: [
                { receiptItemId: recA.receipt.items[0].id, matchedUnits: 6 },
                { receiptItemId: recB.receipt.items[0].id, matchedUnits: 4 },
              ],
            },
          },
          { lineNumber: 2, description: "Freight 1390", amount: 200, amountPesewas: 200_00n, lineType: "LANDED_COST", debitAccountCode: "1390" },
          { lineNumber: 3, description: "Import VAT", amount: 150, amountPesewas: 150_00n, lineType: "IMPORT_VAT_BLOCKED", debitAccountCode: "1390" },
        ],
      },
    },
  });
  const inv2 = await c1.supplierInvoice.create({
    data: {
      businessId: biz.id,
      supplierId: sup.id,
      invoiceNumber: `INV-2B-${RUN_TAG}`,
      invoiceDate: new Date("2026-11-28"),
      totalAmount: 1100,
      totalAmountPesewas: 1100_00n,
      status: "DRAFT",
      lines: {
        create: [
          {
            lineNumber: 1,
            description: "Competing match",
            amount: 1100,
            amountPesewas: 1100_00n,
            lineType: "GOODS_INVENTORY",
            debitAccountCode: "1310",
            receiptMatches: {
              create: [
                { receiptItemId: recA.receipt.items[0].id, matchedUnits: 6 },
                { receiptItemId: recB.receipt.items[0].id, matchedUnits: 4 },
              ],
            },
          },
        ],
      },
    },
  });

  const b = createBarrier(2);
  const [res1, res2] = await Promise.all([
    (async () => {
      await b();
      return await postSupplierInvoiceCore(deps, c1, { businessId: biz.id, invoiceId: inv1.id, userId: owner.id });
    })(),
    (async () => {
      await b();
      return await postSupplierInvoiceCore(deps, c2, { businessId: biz.id, invoiceId: inv2.id, userId: owner.id });
    })(),
  ]);

  const statuses = [res1.invoice.status, res2.invoice.status].sort();
  assert.deepEqual(statuses, ["HELD", "PARTIALLY_POSTED"]);

  const winner = res1.invoice.status === "PARTIALLY_POSTED" ? res1.invoice : res2.invoice;
  assert.equal(winner.postedAmountPesewas, 1100_00n);
  assert.equal(winner.heldAmountPesewas, 350_00n); // 200 LANDED_COST + 150 IMPORT_VAT_BLOCKED

  // Verify 10/5/5/+50.00 valuation reconciliation
  const biAfter = await c1.batchItem.findUniqueOrThrow({ where: { id: bi.id } });
  const batchAfter = await c1.batch.findUniqueOrThrow({ where: { id: batch.id } });
  const saleItemAfter = await c1.saleItem.findUniqueOrThrow({ where: { id: histSale.saleItems[0].id } });

  assert.equal(parseDecimalToPesewasStrict(String(biAfter.totalCost)), 1050_00n);
  assert.equal(parseDecimalToPesewasStrict(String(batchAfter.totalInvestment)), 1050_00n);
  assert.equal(parseDecimalToPesewasStrict(String(biAfter.unitCost)), 110_00n);
  assert.equal(parseDecimalToPesewasStrict(String(saleItemAfter.cost)), 500_00n);

  // Verify no 1390 entries created & all journals balance in pesewas
  const allEntries = await c1.journalEntry.findMany({ where: { businessId: biz.id }, include: { account: true } });
  assert.ok(!allEntries.some((e) => e.account.code === "1390"));
  let dr = 0n;
  let cr = 0n;
  for (const e of allEntries) {
    dr += parseDecimalToPesewasStrict(String(e.debit));
    cr += parseDecimalToPesewasStrict(String(e.credit));
  }
  assert.equal(dr, cr);
  console.log(`PG-4G5-02_EVIDENCE: biz=${biz.id} winner=${winner.id} dr=cr=${dr}`);
});

test("PG-4G5-04 (Live PostgreSQL): Supplier invoice reversal (before & after FIFO sale), competing duplicate reversals, and receipt-reversal deferred triggers", async () => {
  const { biz, owner } = await createSyntheticBusinessWithCoa("PG4G5_04");
  const sup = await c1.supplier.create({ data: { businessId: biz.id, name: `Sup4 ${RUN_TAG}` } });
  const prod = await c1.product.create({
    data: { businessId: biz.id, name: `Ambergris ${RUN_TAG}`, sku: `SKU-4-${RUN_TAG}`, defaultCostPrice: 100, sellingPrice: 150 },
  });
  const shp = await c1.inboundShipment.create({
    data: {
      businessId: biz.id,
      shipmentNumber: `SHP-04-${RUN_TAG}`,
      status: "IN_TRANSIT",
      expectedTotalUnits: 10,
      items: {
        create: [{ lineNumber: 1, productId: prod.id, expectedUnits: 10, agreedPoUnitCostPesewas: 100_00n, valuationStatus: "VALUED" }],
      },
    },
    include: { items: true },
  });
  const si = shp.items[0];
  const svc = buildShipmentsSvc(c1);
  const deps = buildSupplierDeps();

  const rec = await svc.recordPhysicalReceipt({
    businessId: biz.id,
    shipmentId: shp.id,
    receiptNumber: `REC-04-${RUN_TAG}`,
    idempotencyKey: `idem-04-${RUN_TAG}`,
    lines: [{ shipmentItemId: si.id, acceptedUnits: 10, rejectedUnits: 0 }],
  });
  await svc.postPhysicalReceiptInventoryAndGrni({ businessId: biz.id, receiptId: rec.receipt.id, postedById: owner.id });

  const batch = await c1.batch.findFirstOrThrow({ where: { businessId: biz.id }, include: { batchItems: true } });
  const bi = batch.batchItems[0];

  // Prior sale of 5 units @ 100.00 -> 5 remaining
  await c1.batchItem.update({ where: { id: bi.id }, data: { quantityRemaining: 5 } });

  const inv = await c1.supplierInvoice.create({
    data: {
      businessId: biz.id,
      supplierId: sup.id,
      invoiceNumber: `INV-04-${RUN_TAG}`,
      invoiceDate: new Date("2026-11-28"),
      totalAmount: 1100,
      totalAmountPesewas: 1100_00n,
      status: "DRAFT",
      lines: {
        create: [
          {
            lineNumber: 1,
            description: "Goods 10 units",
            amount: 1100,
            amountPesewas: 1100_00n,
            lineType: "GOODS_INVENTORY",
            debitAccountCode: "1310",
            matchedReceiptItemId: rec.receipt.items[0].id,
            matchedUnits: 10,
          },
        ],
      },
    },
  });
  await postSupplierInvoiceCore(deps, c1, { businessId: biz.id, invoiceId: inv.id, userId: owner.id });

  // Simulate subsequent FIFO sale of 2 units @ 110.00 -> 3 remaining
  await c1.batchItem.update({ where: { id: bi.id }, data: { quantityRemaining: 3 } });

  // Competing duplicate reversals across c1 and c2
  const b = createBarrier(2);
  const revResults = await Promise.allSettled([
    (async () => {
      await b();
      return await reverseSupplierInvoiceCore(deps, c1, { businessId: biz.id, invoiceId: inv.id, userId: owner.id, reason: "Post-FIFO reversal 1" });
    })(),
    (async () => {
      await b();
      return await reverseSupplierInvoiceCore(deps, c2, { businessId: biz.id, invoiceId: inv.id, userId: owner.id, reason: "Post-FIFO reversal 2" });
    })(),
  ]);
  assert.equal(revResults.filter((x) => x.status === "fulfilled").length, 1);
  assert.equal(revResults.filter((x) => x.status === "rejected").length, 1);

  const biFinal = await c1.batchItem.findUniqueOrThrow({ where: { id: bi.id } });
  assert.equal(parseDecimalToPesewasStrict(String(biFinal.unitCost)), 100_00n);
  assert.equal(parseDecimalToPesewasStrict(String(biFinal.totalCost)), 1020_00n);

  const events = await c1.supplierInvoicePostingEvent.findMany({ where: { invoiceId: inv.id }, orderBy: { createdAt: "asc" } });
  assert.equal(events.length, 2);
  assert.equal(computeRecognizedApFromEvents(events), 0n);

  // PostgreSQL deferred receipt-reversal constraint checks
  const shp2 = await c1.inboundShipment.create({
    data: {
      businessId: biz.id,
      shipmentNumber: `SHP-04R-${RUN_TAG}`,
      status: "IN_TRANSIT",
      expectedTotalUnits: 5,
      items: { create: [{ lineNumber: 1, productId: prod.id, expectedUnits: 5, agreedPoUnitCostPesewas: 100_00n, valuationStatus: "VALUED" }] },
    },
    include: { items: true },
  });
  const si2 = shp2.items[0];
  const recR = await svc.recordPhysicalReceipt({
    businessId: biz.id,
    shipmentId: shp2.id,
    receiptNumber: `REC-04R-${RUN_TAG}`,
    idempotencyKey: `idem-04R-${RUN_TAG}`,
    lines: [{ shipmentItemId: si2.id, acceptedUnits: 5, rejectedUnits: 0 }],
  });

  // Independent line reversal while header != REVERSED must fail at COMMIT
  await assert.rejects(
    () =>
      c1.$transaction(async (tx) => {
        await tx.batchShipmentReceiptItem.update({
          where: { id: recR.receipt.items[0].id },
          data: { valuationStatus: "REVERSED" },
        });
      }),
    /P0001|ERR_RECEIPT_COUNTER_DESYNC|ERR_RECEIPT_REVERSAL/i
  );

  // Full receipt reversal (header REVERSED + line REVERSED + counter decremented) commits cleanly
  await c1.$transaction(async (tx) => {
    await tx.batchShipmentReceipt.update({
      where: { id: recR.receipt.id },
      data: { status: "REVERSED", reversedAt: new Date(), reversedById: owner.id, reversalReason: "Pre-sale DB trigger check" },
    });
    await tx.batchShipmentReceiptItem.update({
      where: { id: recR.receipt.items[0].id },
      data: { valuationStatus: "REVERSED" },
    });
    await tx.inboundShipmentItem.update({
      where: { id: si2.id },
      data: { physicallyReceivedUnits: 0 },
    });
  });

  // Verify real cutover gate remains CLOSED for non-synthetic businesses
  const nonSynGate = await syntheticOnlyCutoverGate("non_synthetic_biz_check", c1);
  assert.equal(nonSynGate.eligible, false);
  console.log(`PG-4G5-04_EVIDENCE: biz=${biz.id} inv=${inv.id} recognizedAP=0`);
});
