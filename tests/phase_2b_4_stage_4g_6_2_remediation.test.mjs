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
  acquireSupplierPaymentLocks,
  sortDeterministicIds,
} from "../src/lib/inventory/locking.ts";
import { createShipmentsService } from "../src/lib/services/shipments-core.ts";
import {
  computeRecognizedApFromEvents,
  postSupplierInvoiceCore,
  recordSupplierPaymentCore,
  reverseSupplierInvoiceCore,
  reverseSupplierPaymentCore,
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
    "SAFETY STOP: phase_2b_4_stage_4g_6_2_remediation.test.mjs requires DATABASE_URL targeting avencia_stage_4g_baseline_test."
  );
}

const c1 = new PrismaClient();
const c2 = new PrismaClient();
const RUN_TAG = `s4g62_${Date.now().toString(36)}`;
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

async function syntheticOnlyCutoverGate(businessId, client) {
  if (SYNTHETIC_BIZ_IDS.has(businessId)) {
    return { eligible: true, cutoverDate: new Date("2026-11-28T00:00:00Z") };
  }
  const db = client || c1;
  const setting = await db.setting.findFirst({ where: { businessId } });
  if (!setting || !setting.cutoverActivatedAt) {
    return { eligible: false, cutoverDate: null, reason: "ERR_CUTOVER_NOT_APPROVED" };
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

let txSeq = 500;
async function pgCreateJournalTransaction(input, tx) {
  await acquireFailClosedAdvisoryLock(tx, `txn_seq:${input.businessId}`);
  let dr = 0n;
  let cr = 0n;
  for (const l of input.lines) {
    dr += parseDecimalToPesewasStrict(String(l.debit || 0));
    cr += parseDecimalToPesewasStrict(String(l.credit || 0));
  }
  if (dr !== cr || dr <= 0n) throw new Error(`Unbalanced journal: ${dr} != ${cr}`);
  txSeq += 1;
  const draft = await tx.journalTransaction.create({
    data: {
      businessId: input.businessId,
      transactionNumber: `JRN-${RUN_TAG}-${txSeq}`,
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
  const existingRev = await tx.journalReversal.findUnique({ where: { originalTransactionId: orig.id } });
  if (existingRev) throw new Error(`DUPLICATE_JOURNAL_REVERSAL: ${orig.id}`);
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
      description: `Reversal: ${orig.description}`,
      eventId: revEvent.id,
      postedById: input.reversedById || null,
      lines: orig.entries.map((e) => ({
        accountId: e.accountId,
        debit: Number(e.credit),
        credit: Number(e.debit),
        description: `Reversal line ${e.lineNumber}`,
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

function buildSupplierDeps() {
  return {
    ensureDefaultBusiness: async () => {},
    checkPostingCutoverEligibility: syntheticOnlyCutoverGate,
    acquireFailClosedAdvisoryLock,
    acquireSupplierInvoiceLocks,
    acquireSupplierPaymentLocks,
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

function buildShipmentsSvc(db) {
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
    createJournalTransaction: pgCreateJournalTransaction,
    reverseJournalTransaction: pgReverseJournalTransaction,
    parseDecimalToPesewasStrict,
    formatPesewasToDecimalString,
  });
}

let bizSeq = 0;
async function createSyntheticBiz(label) {
  bizSeq += 1;
  const suffix = `${RUN_TAG}_${bizSeq}`;
  const owner = await c1.user.create({
    data: {
      name: `Owner ${suffix}`,
      email: `s4g62_${suffix}@local`,
      passwordHash: "nonlogin",
      role: "OWNER",
    },
  });
  const biz = await c1.business.create({ data: { name: `${label} ${suffix}`, ownerId: owner.id } });
  SYNTHETIC_BIZ_IDS.add(biz.id);
  for (const [code, name, category, normalBalance] of [
    ["1110", "Cash Drawer", "ASSET", "DEBIT"],
    ["1130", "Commercial Bank", "ASSET", "DEBIT"],
    ["1310", "Merchandise Inventory", "ASSET", "DEBIT"],
    ["2110", "Accounts Payable", "LIABILITY", "CREDIT"],
    ["2120", "GRNI Clearing", "LIABILITY", "CREDIT"],
    ["5110", "Cost of Goods Sold", "EXPENSE", "DEBIT"],
    ["6120", "Packaging & Supplies", "EXPENSE", "DEBIT"],
    ["6140", "Store Operations", "EXPENSE", "DEBIT"],
  ]) {
    await c1.account.create({ data: { businessId: biz.id, code, name, category, normalBalance } });
  }
  return { biz, owner };
}

test.after(async () => {
  await c1.$disconnect();
  await c2.$disconnect();
});

test("Objective 1 (Live PostgreSQL): Multi-pass operating-expense posting & multi-PPV post-FIFO reversal produce distinct FinancialEvent sequences", async () => {
  const { biz, owner } = await createSyntheticBiz("OBJ1");
  const sup = await c1.supplier.create({ data: { businessId: biz.id, name: `Sup ${RUN_TAG}` } });
  const deps = buildSupplierDeps();

  // 1. stdEvent multi-pass test: Pass 1 posts Line 1 (6140), blocks Line 2 (IMPORT_VAT_BLOCKED); Pass 2 reclassifies Line 2 -> OPERATING_EXPENSE (6120) & posts
  const inv = await c1.supplierInvoice.create({
    data: {
      businessId: biz.id,
      supplierId: sup.id,
      invoiceNumber: `INV-MP-${RUN_TAG}`,
      invoiceDate: new Date("2026-11-28"),
      totalAmount: 350,
      totalAmountPesewas: 350_00n,
      status: "DRAFT",
      lines: {
        create: [
          { lineNumber: 1, description: "Utilities", amount: 200, amountPesewas: 200_00n, lineType: "OPERATING_EXPENSE", debitAccountCode: "6140" },
          { lineNumber: 2, description: "Held Line", amount: 150, amountPesewas: 150_00n, lineType: "IMPORT_VAT_BLOCKED", debitAccountCode: "6120" },
        ],
      },
    },
    include: { lines: { orderBy: { lineNumber: "asc" } } },
  });

  const p1 = await postSupplierInvoiceCore(deps, c1, { businessId: biz.id, invoiceId: inv.id, userId: owner.id });
  assert.equal(p1.invoice.status, "PARTIALLY_POSTED");

  await c1.supplierInvoiceLine.update({
    where: { id: inv.lines[1].id },
    data: { lineType: "OPERATING_EXPENSE", debitAccountCode: "6120" },
  });
  const p2 = await postSupplierInvoiceCore(deps, c2, { businessId: biz.id, invoiceId: inv.id, userId: owner.id });
  assert.equal(p2.invoice.status, "POSTED");
  assert.equal(p2.invoice.postedAmountPesewas, 350_00n);

  const stdEvents = await c1.financialEvent.findMany({
    where: { businessId: biz.id, sourceType: "SUPPLIER_INVOICE", sourceId: inv.id, eventType: "EXPENSE_ACCRUAL" },
    orderBy: { eventSequence: "asc" },
  });
  assert.deepEqual(stdEvents.map((e) => e.eventSequence), [1, 2]);

  // 2. revEvent multi-PPV post-FIFO reversal test: 1 GOODS_INVENTORY line -> 2 partial receipts -> FIFO sale -> reversal
  const prod = await c1.product.create({
    data: { businessId: biz.id, name: `Oud ${RUN_TAG}`, sku: `SKU-MP-${RUN_TAG}`, defaultCostPrice: 100, sellingPrice: 150 },
  });
  const shp = await c1.inboundShipment.create({
    data: {
      businessId: biz.id,
      shipmentNumber: `SHP-MP-${RUN_TAG}`,
      status: "IN_TRANSIT",
      expectedTotalUnits: 10,
      items: { create: [{ lineNumber: 1, productId: prod.id, expectedUnits: 10, agreedPoUnitCostPesewas: 100_00n, valuationStatus: "VALUED" }] },
    },
    include: { items: true },
  });
  const si = shp.items[0];
  const svc = buildShipmentsSvc(c1);
  const recA = await svc.recordPhysicalReceipt({ businessId: biz.id, shipmentId: shp.id, receiptNumber: `RA-${RUN_TAG}`, idempotencyKey: `ira-${RUN_TAG}`, lines: [{ shipmentItemId: si.id, acceptedUnits: 6, rejectedUnits: 0 }] });
  const recB = await svc.recordPhysicalReceipt({ businessId: biz.id, shipmentId: shp.id, receiptNumber: `RB-${RUN_TAG}`, idempotencyKey: `irb-${RUN_TAG}`, lines: [{ shipmentItemId: si.id, acceptedUnits: 4, rejectedUnits: 0 }] });
  await svc.postPhysicalReceiptInventoryAndGrni({ businessId: biz.id, receiptId: recA.receipt.id, postedById: owner.id });
  await svc.postPhysicalReceiptInventoryAndGrni({ businessId: biz.id, receiptId: recB.receipt.id, postedById: owner.id });

  const invGoods = await c1.supplierInvoice.create({
    data: {
      businessId: biz.id,
      supplierId: sup.id,
      invoiceNumber: `INV-GR-${RUN_TAG}`,
      invoiceDate: new Date("2026-11-28"),
      totalAmount: 1100,
      totalAmountPesewas: 1100_00n,
      status: "DRAFT",
      lines: {
        create: [
          {
            lineNumber: 1,
            description: "2 Partial Receipts",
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
    include: { lines: true },
  });
  await postSupplierInvoiceCore(deps, c1, { businessId: biz.id, invoiceId: invGoods.id, userId: owner.id });

  // Reduce remaining units 10 -> 2 so BOTH PPV records (remainingAtMatch=6 and 4) hit FIFO-consumed split on reversal
  const bi = await c1.batchItem.findFirstOrThrow({ where: { batch: { businessId: biz.id } } });
  await c1.batchItem.update({ where: { id: bi.id }, data: { quantityRemaining: 2 } });

  // Concurrent reversal attempts -> 1 succeeds, 1 rejects, 2 distinct REVERSAL FinancialEvents (seq 1, 2)
  const b = createBarrier(2);
  const revs = await Promise.allSettled([
    (async () => { await b(); return await reverseSupplierInvoiceCore(deps, c1, { businessId: biz.id, invoiceId: invGoods.id, userId: owner.id, reason: "Rev 1" }); })(),
    (async () => { await b(); return await reverseSupplierInvoiceCore(deps, c2, { businessId: biz.id, invoiceId: invGoods.id, userId: owner.id, reason: "Rev 2" }); })(),
  ]);
  assert.equal(revs.filter((x) => x.status === "fulfilled").length, 1);
  assert.equal(revs.filter((x) => x.status === "rejected").length, 1);

  const revEvents = await c1.financialEvent.findMany({
    where: { businessId: biz.id, sourceType: "SUPPLIER_INVOICE_LINE", sourceId: invGoods.lines[0].id, eventType: "REVERSAL" },
    orderBy: { eventSequence: "asc" },
  });
  assert.deepEqual(revEvents.map((e) => e.eventSequence), [1, 2]);
  console.log(`OBJ1_EVIDENCE: stdSeqs=${stdEvents.map((e) => e.eventSequence).join(",")} revSeqs=${revEvents.map((e) => e.eventSequence).join(",")}`);
});

test("Objective 2 / PG-4G5-03 (Live PostgreSQL): recordSupplierPaymentCore & reverseSupplierPaymentCore concurrency, idempotency, overpayment block, and GL reconciliation", async () => {
  const { biz, owner } = await createSyntheticBiz("PG4G5_03");
  const sup = await c1.supplier.create({ data: { businessId: biz.id, name: `Sup3 ${RUN_TAG}` } });
  const deps = buildSupplierDeps();

  const inv = await c1.supplierInvoice.create({
    data: {
      businessId: biz.id,
      supplierId: sup.id,
      invoiceNumber: `INV-PAY-${RUN_TAG}`,
      invoiceDate: new Date("2026-11-28"),
      totalAmount: 500,
      totalAmountPesewas: 500_00n,
      status: "DRAFT",
      lines: {
        create: [{ lineNumber: 1, description: "Ops", amount: 500, amountPesewas: 500_00n, lineType: "OPERATING_EXPENSE", debitAccountCode: "6140" }],
      },
    },
  });
  await postSupplierInvoiceCore(deps, c1, { businessId: biz.id, invoiceId: inv.id, userId: owner.id });

  // 1. Successful payment of 300.00 (remaining RecognizedAP = 200.00)
  const pay1 = await recordSupplierPaymentCore(deps, c1, {
    businessId: biz.id,
    supplierId: sup.id,
    paymentReference: `PAY-1-${RUN_TAG}`,
    tenderCode: "1130",
    amount: 300,
    allocations: [{ invoiceId: inv.id, amount: 300 }],
    idempotencyKey: `idem-pay1-${RUN_TAG}`,
    userId: owner.id,
  });
  assert.equal(pay1.idempotentReplay, false);

  // Idempotent replay
  const pay1Replay = await recordSupplierPaymentCore(deps, c2, {
    businessId: biz.id,
    supplierId: sup.id,
    paymentReference: `PAY-1-${RUN_TAG}`,
    tenderCode: "1130",
    amount: 300,
    allocations: [{ invoiceId: inv.id, amount: 300 }],
    idempotencyKey: `idem-pay1-${RUN_TAG}`,
    userId: owner.id,
  });
  assert.equal(pay1Replay.idempotentReplay, true);
  assert.equal(pay1Replay.payment.id, pay1.payment.id);

  // 2. Competing concurrent payments of 150.00 each against 200.00 remaining -> 1 succeeds, 1 rejects Overpayment
  const b = createBarrier(2);
  const comp = await Promise.allSettled([
    (async () => {
      await b();
      return await recordSupplierPaymentCore(deps, c1, {
        businessId: biz.id,
        supplierId: sup.id,
        paymentReference: `PAY-C1-${RUN_TAG}`,
        tenderCode: "1110",
        amount: 150,
        allocations: [{ invoiceId: inv.id, amount: 150 }],
        idempotencyKey: `idem-c1-${RUN_TAG}`,
        userId: owner.id,
      });
    })(),
    (async () => {
      await b();
      return await recordSupplierPaymentCore(deps, c2, {
        businessId: biz.id,
        supplierId: sup.id,
        paymentReference: `PAY-C2-${RUN_TAG}`,
        tenderCode: "1110",
        amount: 150,
        allocations: [{ invoiceId: inv.id, amount: 150 }],
        idempotencyKey: `idem-c2-${RUN_TAG}`,
        userId: owner.id,
      });
    })(),
  ]);
  assert.equal(comp.filter((x) => x.status === "fulfilled").length, 1);
  assert.equal(comp.filter((x) => x.status === "rejected").length, 1);
  assert.match(comp.find((x) => x.status === "rejected").reason.message, /Overpayment Violation/);

  const invAfterPay = await c1.supplierInvoice.findUniqueOrThrow({ where: { id: inv.id }, include: { postingEvents: true } });
  assert.equal(invAfterPay.paidAmountPesewas, 450_00n);
  assert.equal(invAfterPay.status, "PARTIALLY_PAID");
  assert.equal(computeRecognizedApFromEvents(invAfterPay.postingEvents), 500_00n);

  // 3. Reverse pay1 (300.00) -> paidAmountPesewas drops 450.00 -> 150.00, status remains PARTIALLY_PAID
  const rev = await reverseSupplierPaymentCore(deps, c1, {
    businessId: biz.id,
    paymentId: pay1.payment.id,
    userId: owner.id,
    reason: "Bank bounce",
  });
  assert.equal(rev.original.status, "REVERSED");
  await assert.rejects(
    () => reverseSupplierPaymentCore(deps, c2, { businessId: biz.id, paymentId: pay1.payment.id, userId: owner.id, reason: "Dup" }),
    /Duplicate Reversal Error/
  );

  const invAfterRev = await c1.supplierInvoice.findUniqueOrThrow({ where: { id: inv.id } });
  assert.equal(invAfterRev.paidAmountPesewas, 150_00n);
  assert.equal(invAfterRev.status, "PARTIALLY_PAID");

  // 4. Verify all GL journals balance in pesewas
  const entries = await c1.journalEntry.findMany({ where: { businessId: biz.id } });
  let dr = 0n;
  let cr = 0n;
  for (const e of entries) {
    dr += parseDecimalToPesewasStrict(String(e.debit));
    cr += parseDecimalToPesewasStrict(String(e.credit));
  }
  assert.equal(dr, cr);
  console.log(`PG-4G5-03_EVIDENCE: biz=${biz.id} pay=${pay1.payment.id} dr=cr=${dr}`);
});
