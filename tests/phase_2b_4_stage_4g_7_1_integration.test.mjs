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
import { allocateStockFIFO } from "../src/lib/inventory/fifo.ts";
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
  throw new Error("SAFETY STOP: Requires DATABASE_URL targeting avencia_stage_4g_baseline_test.");
}

const c1 = new PrismaClient();
const c2 = new PrismaClient();
const RUN_TAG = `s4g71_${Date.now().toString(36)}`;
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
  const existing = await tx.financialEvent.findUnique({ where: { idempotencyKey: input.idempotencyKey } });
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

let txSeq = 1000;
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
    include: { entries: { include: { account: true } } },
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

let bizSeq = 0;
async function createSyntheticBiz(label) {
  bizSeq += 1;
  const suffix = `${RUN_TAG}_${bizSeq}`;
  const owner = await c1.user.create({
    data: { name: `Owner ${suffix}`, email: `s4g71_${suffix}@local`, passwordHash: "nonlogin", role: "OWNER" },
  });
  const biz = await c1.business.create({ data: { name: `${label} ${suffix}`, ownerId: owner.id } });
  SYNTHETIC_BIZ_IDS.add(biz.id);
  for (const [code, name, category, normalBalance] of [
    ["1110", "Cash Drawer", "ASSET", "DEBIT"],
    ["1130", "Commercial Bank", "ASSET", "DEBIT"],
    ["1310", "Merchandise Inventory", "ASSET", "DEBIT"],
    ["1390", "Landed Cost Clearing", "ASSET", "DEBIT"],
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

async function executeFifoSale(client, { businessId, productId, quantity, sellingPrice = 150 }) {
  return await client.$transaction(async (tx) => {
    const candidates = await tx.batchItem.findMany({
      where: { productId, quantityRemaining: { gt: 0 }, batch: { businessId, status: "ACTIVE" } },
      select: { batchId: true, id: true },
    });
    await acquireInventoryLocks(tx, {
      productIds: [productId],
      batchIds: candidates.map((x) => x.batchId),
      batchItemIds: candidates.map((x) => x.id),
    });
    const active = await tx.batchItem.findMany({
      where: { productId, quantityRemaining: { gt: 0 }, batch: { businessId, status: "ACTIVE" } },
      include: { batch: true },
      orderBy: { batch: { purchaseDate: "asc" } },
    });
    const fifo = allocateStockFIFO(
      active.map((x) => ({
        batchId: x.batchId,
        batchReference: x.batch.reference,
        unitCost: Number(x.unitCost),
        quantityRemaining: x.quantityRemaining,
        purchaseDate: x.batch.purchaseDate,
      })),
      quantity
    );
    if (!fifo.isFullyAllocated) throw new Error("INSUFFICIENT_STOCK");
    let totalCostPesewas = 0n;
    const saleItemsCreate = [];
    for (const alloc of fifo.allocations) {
      const bi = active.find((x) => x.batchId === alloc.batchId);
      const unitCostPesewas = parseDecimalToPesewasStrict(String(bi.unitCost));
      const costPesewas = unitCostPesewas * BigInt(alloc.quantity);
      const revPesewas = BigInt(sellingPrice * 100) * BigInt(alloc.quantity);
      totalCostPesewas += costPesewas;
      await tx.batchItem.update({ where: { id: bi.id }, data: { quantityRemaining: { decrement: alloc.quantity } } });
      await tx.batch.update({
        where: { id: bi.batchId },
        data: { hasCommencedSales: true, salesHistoryStatus: "COMMENCED", firstSaleAt: bi.batch.firstSaleAt || new Date() },
      });
      await tx.inventoryTransaction.create({
        data: { businessId, productId, batchId: bi.batchId, type: "SALE", quantity: -alloc.quantity, note: "FIFO sale" },
      });
      saleItemsCreate.push({
        productId,
        batchId: bi.batchId,
        quantity: alloc.quantity,
        unitPrice: sellingPrice,
        unitCost: Number(bi.unitCost),
        revenue: Number(formatPesewasToDecimalString(revPesewas)),
        cost: Number(formatPesewasToDecimalString(costPesewas)),
        profit: Number(formatPesewasToDecimalString(revPesewas - costPesewas)),
      });
    }
    const totalRevPesewas = BigInt(sellingPrice * 100) * BigInt(quantity);
    return await tx.sale.create({
      data: {
        businessId,
        subtotal: Number(formatPesewasToDecimalString(totalRevPesewas)),
        discount: 0,
        totalAmount: Number(formatPesewasToDecimalString(totalRevPesewas)),
        totalCost: Number(formatPesewasToDecimalString(totalCostPesewas)),
        grossProfit: Number(formatPesewasToDecimalString(totalRevPesewas - totalCostPesewas)),
        saleItems: { create: saleItemsCreate },
      },
      include: { saleItems: true },
    });
  });
}

test.before(async () => {
  const [r1] = await c1.$queryRaw`SELECT current_database() AS db, host(inet_server_addr()) AS addr, inet_server_port() AS port, version() AS ver, pg_backend_pid() AS pid`;
  const [r2] = await c2.$queryRaw`SELECT pg_backend_pid() AS pid`;
  assert.equal(r1.db, "avencia_stage_4g_baseline_test");
  assert.equal(r1.addr, "127.0.0.1");
  assert.equal(Number(r1.port), 55432);
  assert.match(r1.ver, /PostgreSQL 16\.16/);
  assert.notEqual(r1.pid, r2.pid);
  console.log(`STAGE_4G_7_1_DB_VERIFIED: db=${r1.db} pid1=${r1.pid} pid2=${r2.pid}`);
});

test.after(async () => {
  await c1.$disconnect();
  await c2.$disconnect();
});

test("INT-01 (Live PostgreSQL): Receipt (6 acc, 2 rej, 2 unrec) -> Inventory -> GRNI (60000n) -> Invoice Match (66000n)", async () => {
  const { biz, owner } = await createSyntheticBiz("INT01");
  const sup = await c1.supplier.create({ data: { businessId: biz.id, name: `Sup1 ${RUN_TAG}` } });
  const prod = await c1.product.create({
    data: { businessId: biz.id, name: `Oud1 ${RUN_TAG}`, sku: `SKU1-${RUN_TAG}`, defaultCostPrice: 100, sellingPrice: 150 },
  });
  const shp = await c1.inboundShipment.create({
    data: {
      businessId: biz.id,
      shipmentNumber: `SHP-INT01-${RUN_TAG}`,
      status: "IN_TRANSIT",
      expectedTotalUnits: 10,
      items: { create: [{ lineNumber: 1, productId: prod.id, expectedUnits: 10, agreedPoUnitCostPesewas: 100_00n, valuationStatus: "VALUED" }] },
    },
    include: { items: true },
  });
  const si = shp.items[0];
  const svc = buildShipmentsSvc(c1);
  const deps = buildSupplierDeps();

  const rec = await svc.recordPhysicalReceipt({
    businessId: biz.id,
    shipmentId: shp.id,
    receiptNumber: `REC-INT01-${RUN_TAG}`,
    idempotencyKey: `idem-int01-${RUN_TAG}`,
    lines: [{ shipmentItemId: si.id, acceptedUnits: 6, rejectedUnits: 2 }],
  });
  const postRec = await svc.postPhysicalReceiptInventoryAndGrni({
    businessId: biz.id,
    receiptId: rec.receipt.id,
    postedById: owner.id,
  });

  const recJrn = await c1.journalTransaction.findUniqueOrThrow({
    where: { id: postRec.receipt.journalTransactionId },
    include: { entries: { include: { account: true } } },
  });
  assert.equal(parseDecimalToPesewasStrict(String(recJrn.entries.find((e) => e.account.code === "1310").debit)), 600_00n);
  assert.equal(parseDecimalToPesewasStrict(String(recJrn.entries.find((e) => e.account.code === "2120").credit)), 600_00n);

  const inv = await c1.supplierInvoice.create({
    data: {
      businessId: biz.id,
      supplierId: sup.id,
      invoiceNumber: `INV-INT01-${RUN_TAG}`,
      invoiceDate: new Date("2026-11-28"),
      totalAmount: 660,
      totalAmountPesewas: 660_00n,
      status: "DRAFT",
      lines: {
        create: [
          {
            lineNumber: 1,
            description: "6 accepted units",
            amount: 660,
            amountPesewas: 660_00n,
            lineType: "GOODS_INVENTORY",
            debitAccountCode: "1310",
            matchedReceiptItemId: rec.receipt.items[0].id,
            matchedUnits: 6,
          },
        ],
      },
    },
  });
  const invRes = await postSupplierInvoiceCore(deps, c1, { businessId: biz.id, invoiceId: inv.id, userId: owner.id });
  assert.equal(invRes.invoice.status, "POSTED");

  const bi = await c1.batchItem.findFirstOrThrow({ where: { batch: { businessId: biz.id } }, include: { batch: true } });
  assert.equal(bi.quantityPurchased, 6);
  assert.equal(bi.quantityRemaining, 6);
  assert.equal(parseDecimalToPesewasStrict(String(bi.totalCost)), 660_00n);
  assert.equal(parseDecimalToPesewasStrict(String(bi.batch.totalInvestment)), 660_00n);
  console.log(`INT-01_EVIDENCE: biz=${biz.id} recJrn=${recJrn.id} inv=${inv.id}`);
});

test("INT-02 & INT-07 (Live PostgreSQL): Legitimate multi-pass PARTIALLY_POSTED invoice, competing match race, and held 1390/IMPORT_VAT invariants", async () => {
  const { biz, owner } = await createSyntheticBiz("INT02");
  const sup = await c1.supplier.create({ data: { businessId: biz.id, name: `Sup2 ${RUN_TAG}` } });
  const prod = await c1.product.create({
    data: { businessId: biz.id, name: `Musk2 ${RUN_TAG}`, sku: `SKU2-${RUN_TAG}`, defaultCostPrice: 100, sellingPrice: 150 },
  });
  const shp = await c1.inboundShipment.create({
    data: {
      businessId: biz.id,
      shipmentNumber: `SHP-INT02-${RUN_TAG}`,
      status: "IN_TRANSIT",
      expectedTotalUnits: 5,
      items: { create: [{ lineNumber: 1, productId: prod.id, expectedUnits: 5, valuationStatus: "MISSING_PO_PRICE" }] },
    },
    include: { items: true },
  });
  const si = shp.items[0];
  const svc = buildShipmentsSvc(c1);
  const deps = buildSupplierDeps();

  const rec = await svc.recordPhysicalReceipt({
    businessId: biz.id,
    shipmentId: shp.id,
    receiptNumber: `REC-INT02-${RUN_TAG}`,
    idempotencyKey: `idem-int02-${RUN_TAG}`,
    lines: [{ shipmentItemId: si.id, acceptedUnits: 5, rejectedUnits: 0 }],
  });

  // Invoice with 1 valid OPERATING_EXPENSE, 1 GOODS_INVENTORY (blocked missing PO price), 1 LANDED_COST (1390), 1 IMPORT_VAT_BLOCKED
  const inv = await c1.supplierInvoice.create({
    data: {
      businessId: biz.id,
      supplierId: sup.id,
      invoiceNumber: `INV-INT02-${RUN_TAG}`,
      invoiceDate: new Date("2026-11-28"),
      totalAmount: 950,
      totalAmountPesewas: 950_00n,
      status: "DRAFT",
      lines: {
        create: [
          { lineNumber: 1, description: "Utilities", amount: 200, amountPesewas: 200_00n, lineType: "OPERATING_EXPENSE", debitAccountCode: "6140" },
          { lineNumber: 2, description: "Goods", amount: 500, amountPesewas: 500_00n, lineType: "GOODS_INVENTORY", debitAccountCode: "1310", matchedReceiptItemId: rec.receipt.items[0].id, matchedUnits: 5 },
          { lineNumber: 3, description: "Freight 1390", amount: 150, amountPesewas: 150_00n, lineType: "LANDED_COST", debitAccountCode: "1390" },
          { lineNumber: 4, description: "Import VAT", amount: 100, amountPesewas: 100_00n, lineType: "IMPORT_VAT_BLOCKED", debitAccountCode: "1390" },
        ],
      },
    },
  });

  // Pass 1: posts Line 1 (20000n), blocks Lines 2,3,4 (75000n held)
  const p1 = await postSupplierInvoiceCore(deps, c1, { businessId: biz.id, invoiceId: inv.id, userId: owner.id });
  assert.equal(p1.invoice.status, "PARTIALLY_POSTED");
  assert.equal(p1.invoice.postedAmountPesewas, 200_00n);
  assert.equal(p1.invoice.heldAmountPesewas, 750_00n);

  // Approve PO price & post receipt -> Pass 2 posts Line 2 (50000n), keeps Lines 3 & 4 (25000n) held!
  await svc.approveShipmentItemPoPrice({ businessId: biz.id, shipmentItemId: si.id, agreedPoUnitCost: "100.00", reviewerId: owner.id, reviewReason: "PO price verified for Stage 4G.7.1 integration test" });
  await svc.postPhysicalReceiptInventoryAndGrni({ businessId: biz.id, receiptId: rec.receipt.id, postedById: owner.id });

  const compInv = await c1.supplierInvoice.create({
    data: {
      businessId: biz.id,
      supplierId: sup.id,
      invoiceNumber: `INV-INT02-COMP-${RUN_TAG}`,
      invoiceDate: new Date("2026-11-28"),
      totalAmount: 500,
      totalAmountPesewas: 500_00n,
      status: "DRAFT",
      lines: {
        create: [{ lineNumber: 1, description: "Competing", amount: 500, amountPesewas: 500_00n, lineType: "GOODS_INVENTORY", debitAccountCode: "1310", matchedReceiptItemId: rec.receipt.items[0].id, matchedUnits: 5 }],
      },
    },
  });

  const b = createBarrier(2);
  const [p2, compRes] = await Promise.all([
    (async () => { await b(); return await postSupplierInvoiceCore(deps, c1, { businessId: biz.id, invoiceId: inv.id, userId: owner.id }); })(),
    (async () => { await b(); return await postSupplierInvoiceCore(deps, c2, { businessId: biz.id, invoiceId: compInv.id, userId: owner.id }); })(),
  ]);
  assert.equal(p2.invoice.status, "PARTIALLY_POSTED");
  assert.equal(p2.invoice.postedAmountPesewas, 700_00n);
  assert.equal(p2.invoice.heldAmountPesewas, 250_00n); // LANDED_COST 150 + IMPORT_VAT_BLOCKED 100
  assert.equal(compRes.invoice.status, "HELD");

  // INT-07: Verify 0n posted to 1390 and held lines preserved
  const entries1390 = await c1.journalEntry.count({ where: { businessId: biz.id, account: { code: "1390" } } });
  assert.equal(entries1390, 0);
  console.log(`INT-02_07_EVIDENCE: biz=${biz.id} postedAP=70000n held=25000n entries1390=0`);
});

test("INT-03 (Live PostgreSQL): FIFO before (3 units) & after (4 units) invoice match (100000n -> 110000n) + Q1-A/C", async () => {
  const { biz, owner } = await createSyntheticBiz("INT03");
  const sup = await c1.supplier.create({ data: { businessId: biz.id, name: `Sup3 ${RUN_TAG}` } });
  const prod = await c1.product.create({
    data: { businessId: biz.id, name: `Amber3 ${RUN_TAG}`, sku: `SKU3-${RUN_TAG}`, defaultCostPrice: 100, sellingPrice: 150 },
  });
  const shp = await c1.inboundShipment.create({
    data: {
      businessId: biz.id,
      shipmentNumber: `SHP-INT03-${RUN_TAG}`,
      status: "IN_TRANSIT",
      expectedTotalUnits: 10,
      items: { create: [{ lineNumber: 1, productId: prod.id, expectedUnits: 10, agreedPoUnitCostPesewas: 100_00n, valuationStatus: "VALUED" }] },
    },
    include: { items: true },
  });
  const si = shp.items[0];
  const svc = buildShipmentsSvc(c1);
  const deps = buildSupplierDeps();

  const rec = await svc.recordPhysicalReceipt({
    businessId: biz.id,
    shipmentId: shp.id,
    receiptNumber: `REC-INT03-${RUN_TAG}`,
    idempotencyKey: `idem-int03-${RUN_TAG}`,
    lines: [{ shipmentItemId: si.id, acceptedUnits: 10, rejectedUnits: 0 }],
  });
  await svc.postPhysicalReceiptInventoryAndGrni({ businessId: biz.id, receiptId: rec.receipt.id, postedById: owner.id });

  // Sell 3 units before invoice matching -> 30000n
  const sale1 = await executeFifoSale(c1, { businessId: biz.id, productId: prod.id, quantity: 3 });
  assert.equal(parseDecimalToPesewasStrict(String(sale1.totalCost)), 300_00n);

  // Match invoice at 110000n -> +7000n 1310, +3000n 5110
  const inv = await c1.supplierInvoice.create({
    data: {
      businessId: biz.id,
      supplierId: sup.id,
      invoiceNumber: `INV-INT03-${RUN_TAG}`,
      invoiceDate: new Date("2026-11-28"),
      totalAmount: 1100,
      totalAmountPesewas: 1100_00n,
      status: "DRAFT",
      lines: {
        create: [{ lineNumber: 1, description: "10 units", amount: 1100, amountPesewas: 1100_00n, lineType: "GOODS_INVENTORY", debitAccountCode: "1310", matchedReceiptItemId: rec.receipt.items[0].id, matchedUnits: 10 }],
      },
    },
  });
  await postSupplierInvoiceCore(deps, c1, { businessId: biz.id, invoiceId: inv.id, userId: owner.id });

  const biMid = await c1.batchItem.findFirstOrThrow({ where: { batch: { businessId: biz.id } }, include: { batch: true } });
  assert.equal(parseDecimalToPesewasStrict(String(biMid.totalCost)), 1070_00n);
  assert.equal(parseDecimalToPesewasStrict(String(biMid.unitCost)), 110_00n);
  assert.equal(parseDecimalToPesewasStrict(String(biMid.batch.totalInvestment)), 1070_00n);

  // Sell 4 units after invoice matching -> 44000n
  const sale2 = await executeFifoSale(c1, { businessId: biz.id, productId: prod.id, quantity: 4 });
  assert.equal(parseDecimalToPesewasStrict(String(sale2.totalCost)), 440_00n);

  const biEnd = await c1.batchItem.findFirstOrThrow({ where: { id: biMid.id } });
  assert.equal(biEnd.quantityRemaining, 3);
  const remValue = parseDecimalToPesewasStrict(String(biEnd.unitCost)) * BigInt(biEnd.quantityRemaining);
  assert.equal(remValue, 330_00n);

  // Historical sale1 unchanged
  const sale1Fresh = await c1.sale.findUniqueOrThrow({ where: { id: sale1.id } });
  assert.equal(parseDecimalToPesewasStrict(String(sale1Fresh.totalCost)), 300_00n);
  console.log(`INT-03_EVIDENCE: biz=${biz.id} sale1=30000n sale2=44000n rem=33000n`);
});

test("INT-04 (Live PostgreSQL): Supplier payment (30000n), replay, competing (15000n+15000n vs 20000n), and reversal", async () => {
  const { biz, owner } = await createSyntheticBiz("INT04");
  const sup = await c1.supplier.create({ data: { businessId: biz.id, name: `Sup4 ${RUN_TAG}` } });
  const deps = buildSupplierDeps();

  const inv = await c1.supplierInvoice.create({
    data: {
      businessId: biz.id,
      supplierId: sup.id,
      invoiceNumber: `INV-INT04-${RUN_TAG}`,
      invoiceDate: new Date("2026-11-28"),
      totalAmount: 500,
      totalAmountPesewas: 500_00n,
      status: "DRAFT",
      lines: { create: [{ lineNumber: 1, description: "Ops", amount: 500, amountPesewas: 500_00n, lineType: "OPERATING_EXPENSE", debitAccountCode: "6140" }] },
    },
  });
  await postSupplierInvoiceCore(deps, c1, { businessId: biz.id, invoiceId: inv.id, userId: owner.id });

  const pay1 = await recordSupplierPaymentCore(deps, c1, {
    businessId: biz.id,
    supplierId: sup.id,
    paymentReference: `PAY-INT04-${RUN_TAG}`,
    tenderCode: "1130",
    amount: 300,
    allocations: [{ invoiceId: inv.id, amount: 300 }],
    idempotencyKey: `idem-p4-${RUN_TAG}`,
    userId: owner.id,
  });
  const replay = await recordSupplierPaymentCore(deps, c2, {
    businessId: biz.id,
    supplierId: sup.id,
    paymentReference: `PAY-INT04-${RUN_TAG}`,
    tenderCode: "1130",
    amount: 300,
    allocations: [{ invoiceId: inv.id, amount: 300 }],
    idempotencyKey: `idem-p4-${RUN_TAG}`,
    userId: owner.id,
  });
  assert.equal(replay.idempotentReplay, true);
  assert.equal(replay.payment.id, pay1.payment.id);

  const b = createBarrier(2);
  const comp = await Promise.allSettled([
    (async () => { await b(); return await recordSupplierPaymentCore(deps, c1, { businessId: biz.id, supplierId: sup.id, paymentReference: `PC1-${RUN_TAG}`, tenderCode: "1110", amount: 150, allocations: [{ invoiceId: inv.id, amount: 150 }], idempotencyKey: `ic1-${RUN_TAG}`, userId: owner.id }); })(),
    (async () => { await b(); return await recordSupplierPaymentCore(deps, c2, { businessId: biz.id, supplierId: sup.id, paymentReference: `PC2-${RUN_TAG}`, tenderCode: "1110", amount: 150, allocations: [{ invoiceId: inv.id, amount: 150 }], idempotencyKey: `ic2-${RUN_TAG}`, userId: owner.id }); })(),
  ]);
  assert.equal(comp.filter((x) => x.status === "fulfilled").length, 1);
  assert.equal(comp.filter((x) => x.status === "rejected").length, 1);

  await reverseSupplierPaymentCore(deps, c1, { businessId: biz.id, paymentId: pay1.payment.id, userId: owner.id, reason: "Reversal test" });
  const finalInv = await c1.supplierInvoice.findUniqueOrThrow({ where: { id: inv.id }, include: { postingEvents: true } });
  assert.equal(finalInv.paidAmountPesewas, 150_00n);
  assert.equal(computeRecognizedApFromEvents(finalInv.postingEvents), 500_00n);
  console.log(`INT-04_EVIDENCE: biz=${biz.id} pay=${pay1.payment.id} finalPaid=15000n recognizedAP=50000n`);
});

test("INT-05 & INT-08 (Live PostgreSQL): Post-FIFO reversal (5 -> 2 -> reverse -> 102000n) & cross-lifecycle GL/inventory reconciliation", async () => {
  const { biz, owner } = await createSyntheticBiz("INT05");
  const sup = await c1.supplier.create({ data: { businessId: biz.id, name: `Sup5 ${RUN_TAG}` } });
  const prod = await c1.product.create({
    data: { businessId: biz.id, name: `Cedar5 ${RUN_TAG}`, sku: `SKU5-${RUN_TAG}`, defaultCostPrice: 100, sellingPrice: 150 },
  });
  const shp = await c1.inboundShipment.create({
    data: {
      businessId: biz.id,
      shipmentNumber: `SHP-INT05-${RUN_TAG}`,
      status: "IN_TRANSIT",
      expectedTotalUnits: 10,
      items: { create: [{ lineNumber: 1, productId: prod.id, expectedUnits: 10, agreedPoUnitCostPesewas: 100_00n, valuationStatus: "VALUED" }] },
    },
    include: { items: true },
  });
  const si = shp.items[0];
  const svc = buildShipmentsSvc(c1);
  const deps = buildSupplierDeps();

  const rec = await svc.recordPhysicalReceipt({
    businessId: biz.id,
    shipmentId: shp.id,
    receiptNumber: `REC-INT05-${RUN_TAG}`,
    idempotencyKey: `idem-int05-${RUN_TAG}`,
    lines: [{ shipmentItemId: si.id, acceptedUnits: 10, rejectedUnits: 0 }],
  });
  await svc.postPhysicalReceiptInventoryAndGrni({ businessId: biz.id, receiptId: rec.receipt.id, postedById: owner.id });

  const sale1 = await executeFifoSale(c1, { businessId: biz.id, productId: prod.id, quantity: 5 });
  const inv = await c1.supplierInvoice.create({
    data: {
      businessId: biz.id,
      supplierId: sup.id,
      invoiceNumber: `INV-INT05-${RUN_TAG}`,
      invoiceDate: new Date("2026-11-28"),
      totalAmount: 1100,
      totalAmountPesewas: 1100_00n,
      status: "DRAFT",
      lines: { create: [{ lineNumber: 1, description: "10 units", amount: 1100, amountPesewas: 1100_00n, lineType: "GOODS_INVENTORY", debitAccountCode: "1310", matchedReceiptItemId: rec.receipt.items[0].id, matchedUnits: 10 }] },
    },
  });
  await postSupplierInvoiceCore(deps, c1, { businessId: biz.id, invoiceId: inv.id, userId: owner.id });
  const sale2 = await executeFifoSale(c1, { businessId: biz.id, productId: prod.id, quantity: 2 });
  assert.equal(parseDecimalToPesewasStrict(String(sale2.totalCost)), 220_00n);

  const b = createBarrier(2);
  const revs = await Promise.allSettled([
    (async () => { await b(); return await reverseSupplierInvoiceCore(deps, c1, { businessId: biz.id, invoiceId: inv.id, userId: owner.id, reason: "Rev A" }); })(),
    (async () => { await b(); return await reverseSupplierInvoiceCore(deps, c2, { businessId: biz.id, invoiceId: inv.id, userId: owner.id, reason: "Rev B" }); })(),
  ]);
  assert.equal(revs.filter((x) => x.status === "fulfilled").length, 1);
  assert.equal(revs.filter((x) => x.status === "rejected").length, 1);

  const biFinal = await c1.batchItem.findFirstOrThrow({ where: { batch: { businessId: biz.id } } });
  assert.equal(parseDecimalToPesewasStrict(String(biFinal.unitCost)), 100_00n);
  assert.equal(parseDecimalToPesewasStrict(String(biFinal.totalCost)), 1020_00n);
  assert.equal(biFinal.quantityRemaining, 3);
  assert.equal(parseDecimalToPesewasStrict(String((await c1.sale.findUniqueOrThrow({ where: { id: sale1.id } })).totalCost)), 500_00n);
  assert.equal(parseDecimalToPesewasStrict(String((await c1.sale.findUniqueOrThrow({ where: { id: sale2.id } })).totalCost)), 220_00n);

  // INT-08 Cross-lifecycle audit across all synthetic businesses created in this run
  for (const bId of SYNTHETIC_BIZ_IDS) {
    const entries = await c1.journalEntry.findMany({ where: { businessId: bId }, include: { account: true } });
    let dr = 0n;
    let cr = 0n;
    for (const e of entries) {
      assert.ok(!["1410", "6150", "6160"].includes(e.account.code));
      dr += parseDecimalToPesewasStrict(String(e.debit));
      cr += parseDecimalToPesewasStrict(String(e.credit));
    }
    assert.equal(dr, cr);

    const batches = await c1.batch.findMany({ where: { businessId: bId }, include: { batchItems: true } });
    for (const bt of batches) {
      let sumBi = 0n;
      for (const item of bt.batchItems) {
        assert.ok(item.quantityRemaining >= 0);
        sumBi += parseDecimalToPesewasStrict(String(item.totalCost));
      }
      assert.equal(parseDecimalToPesewasStrict(String(bt.totalInvestment)), sumBi);
    }
  }
  console.log(`INT-05_08_EVIDENCE: biz=${biz.id} biTotal=102000n allSyntheticBizVerified=${SYNTHETIC_BIZ_IDS.size}`);
});
