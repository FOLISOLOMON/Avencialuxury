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
import { allocateStockFIFO } from "../src/lib/inventory/fifo.ts";
import { createShipmentsService } from "../src/lib/services/shipments-core.ts";
import {
  computeInvoiceRemainingPayablePesewas,
  postSupplierInvoiceCore,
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
    "SAFETY STOP: phase_2b_4_stage_4g_live_postgres.test.mjs requires DATABASE_URL targeting avencia_stage_4g_baseline_test on 127.0.0.1:55432."
  );
}

const c1 = new PrismaClient();
const c2 = new PrismaClient();
const c3 = new PrismaClient();

const RUN_TAG = `s4g_${Date.now().toString(36)}`;

function createBarrier(count) {
  let arrived = 0;
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  return async () => {
    arrived += 1;
    if (arrived >= count) {
      release();
    }
    await gate;
  };
}

async function checkClosedCutoverGate(businessId, client) {
  const db = client || c1;
  const setting = await db.setting.findFirst({ where: { businessId } });
  if (!setting || !setting.cutoverActivatedAt) {
    return {
      eligible: false,
      cutoverDate: null,
      reason:
        "ERR_CUTOVER_NOT_APPROVED: Official general ledger cutover date has not been approved by the Product Owner and Accountant. Actual ledger posting remains strictly blocked.",
    };
  }
  return { eligible: true, cutoverDate: setting.cutoverActivatedAt };
}

function buildShipmentsService(db) {
  return createShipmentsService({
    prisma: db,
    ensureDefaultBusiness: async () => {},
    acquireFailClosedAdvisoryLock,
    acquireInboundShipmentLocks,
    acquireInboundShipmentItemLocks,
    acquireInventoryLocks,
    sortDeterministicIds,
    checkPostingCutoverEligibility: checkClosedCutoverGate,
    createFinancialEvent: async () => {
      throw new Error("Unexpected createFinancialEvent under closed cutover gate");
    },
    createJournalTransaction: async () => {
      throw new Error("Unexpected createJournalTransaction under closed cutover gate");
    },
    reverseJournalTransaction: async () => {
      throw new Error("Unexpected reverseJournalTransaction under closed cutover gate");
    },
    parseDecimalToPesewasStrict,
    formatPesewasToDecimalString,
  });
}

function buildSupplierDeps() {
  return {
    ensureDefaultBusiness: async () => {},
    checkPostingCutoverEligibility: checkClosedCutoverGate,
    acquireFailClosedAdvisoryLock,
    acquireSupplierInvoiceLocks,
    acquireInventoryLocks,
    sortDeterministicIds,
    createFinancialEvent: async () => {
      throw new Error("Unexpected createFinancialEvent under closed cutover gate");
    },
    createJournalTransaction: async () => {
      throw new Error("Unexpected createJournalTransaction under closed cutover gate");
    },
    reverseJournalTransaction: async () => {
      throw new Error("Unexpected reverseJournalTransaction under closed cutover gate");
    },
    computePurchasePriceVariance,
    formatPesewasToDecimalString,
    parseDecimalToPesewasStrict,
  };
}

let bizSeq = 0;
async function createTestBusiness(label) {
  bizSeq += 1;
  const suffix = `${RUN_TAG}_${bizSeq}`;
  const owner = await c1.user.create({
    data: {
      name: `Owner ${suffix}`,
      email: `owner_${suffix}@stage4g.local`,
      passwordHash: "stage4g_nonlogin_hash",
      role: "OWNER",
    },
  });
  return await c1.business.create({
    data: {
      name: `${label} ${suffix}`,
      ownerId: owner.id,
    },
  });
}

test.before(async () => {
  const [r1] = await c1.$queryRaw`SELECT current_database() AS db, inet_server_addr()::text AS addr, inet_server_port() AS port, version() AS ver, pg_backend_pid() AS pid`;
  const [r2] = await c2.$queryRaw`SELECT pg_backend_pid() AS pid`;
  const [r3] = await c3.$queryRaw`SELECT pg_backend_pid() AS pid`;
  assert.equal(r1.db, "avencia_stage_4g_baseline_test");
  assert.ok(r1.addr === "127.0.0.1" || r1.addr === "127.0.0.1/32");
  assert.equal(Number(r1.port), 55432);
  assert.match(r1.ver, /PostgreSQL 16\.16/);
  assert.notEqual(r1.pid, r2.pid);
  assert.notEqual(r2.pid, r3.pid);
});

test.after(async () => {
  await c1.$disconnect();
  await c2.$disconnect();
  await c3.$disconnect();
});

test("MC-01 (Live PostgreSQL): Concurrent FIFO stock consumption prevents overselling and maintains commencement state", async () => {
  const biz = await createTestBusiness("MC01 Biz");
  const prod = await c1.product.create({
    data: { businessId: biz.id, name: `Oud Royale ${RUN_TAG}`, sku: `SKU-${RUN_TAG}-1`, defaultCostPrice: 100, sellingPrice: 150 },
  });
  const batch = await c1.batch.create({
    data: {
      businessId: biz.id,
      reference: `B-MC01-${RUN_TAG}`,
      purchaseDate: new Date("2026-11-28T10:00:00Z"),
      status: "ACTIVE",
      purchaseCost: 500,
      additionalCosts: 0,
      totalInvestment: 500,
      hasCommencedSales: false,
      salesHistoryStatus: "VERIFIED_UNSOLD",
      batchItems: {
        create: [{ productId: prod.id, quantityPurchased: 5, quantityRemaining: 5, unitCost: 100, totalCost: 500 }],
      },
    },
    include: { batchItems: true },
  });
  const bi = batch.batchItems[0];

  const barrier = createBarrier(2);

  async function attemptSale(client, tag) {
    return await client.$transaction(async (tx) => {
      await barrier();
      await acquireInventoryLocks(tx, { productIds: [prod.id], batchIds: [batch.id], batchItemIds: [bi.id] });
      const active = await tx.batchItem.findMany({
        where: { productId: prod.id, quantityRemaining: { gt: 0 }, batch: { businessId: biz.id, status: "ACTIVE" } },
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
        3
      );
      if (!fifo.isFullyAllocated) {
        throw new Error(`INSUFFICIENT_STOCK_${tag}: available=${fifo.totalQuantityAllocated}`);
      }
      await tx.batchItem.update({ where: { id: bi.id }, data: { quantityRemaining: { decrement: 3 } } });
      await tx.batch.update({
        where: { id: batch.id },
        data: { hasCommencedSales: true, salesHistoryStatus: "COMMENCED", firstSaleAt: new Date() },
      });
      const sale = await tx.sale.create({
        data: {
          businessId: biz.id,
          subtotal: 450,
          discount: 0,
          totalAmount: 450,
          totalCost: 300,
          grossProfit: 150,
          paymentMethod: "CASH",
          paymentStatus: "PAID",
          amountPaid: 450,
          status: "COMPLETED",
          saleItems: {
            create: [
              {
                productId: prod.id,
                batchId: batch.id,
                quantity: 3,
                unitPrice: 150,
                unitCost: 100,
                revenue: 450,
                cost: 300,
                profit: 150,
              },
            ],
          },
        },
      });
      await tx.inventoryTransaction.create({
        data: { businessId: biz.id, productId: prod.id, batchId: batch.id, type: "SALE", quantity: -3, note: `Sale ${tag}` },
      });
      return sale.id;
    });
  }

  const results = await Promise.allSettled([attemptSale(c1, "C1"), attemptSale(c2, "C2")]);
  const fulfilled = results.filter((r) => r.status === "fulfilled");
  const rejected = results.filter((r) => r.status === "rejected");

  assert.equal(fulfilled.length, 1);
  assert.equal(rejected.length, 1);
  assert.match(rejected[0].reason.message, /INSUFFICIENT_STOCK/);

  const finalBi = await c1.batchItem.findUniqueOrThrow({ where: { id: bi.id } });
  const finalBatch = await c1.batch.findUniqueOrThrow({ where: { id: batch.id } });
  const salesCount = await c1.sale.count({ where: { businessId: biz.id } });
  const txnCount = await c1.inventoryTransaction.count({ where: { businessId: biz.id } });

  assert.equal(finalBi.quantityRemaining, 2);
  assert.equal(finalBatch.hasCommencedSales, true);
  assert.equal(finalBatch.salesHistoryStatus, "COMMENCED");
  assert.ok(finalBatch.firstSaleAt !== null);
  assert.equal(salesCount, 1);
  assert.equal(txnCount, 1);
});

test("MC-02 (Live PostgreSQL): Concurrent stock adjustment and sale serialize cleanly with no negative stock", async () => {
  const biz = await createTestBusiness("MC02 Biz");
  const prod = await c1.product.create({
    data: { businessId: biz.id, name: `Amber ${RUN_TAG}`, sku: `SKU-${RUN_TAG}-2`, defaultCostPrice: 80, sellingPrice: 120 },
  });
  const batch = await c1.batch.create({
    data: {
      businessId: biz.id,
      reference: `B-MC02-${RUN_TAG}`,
      purchaseDate: new Date("2026-11-28T10:00:00Z"),
      status: "ACTIVE",
      purchaseCost: 320,
      additionalCosts: 0,
      totalInvestment: 320,
      hasCommencedSales: false,
      salesHistoryStatus: "VERIFIED_UNSOLD",
      batchItems: {
        create: [{ productId: prod.id, quantityPurchased: 4, quantityRemaining: 4, unitCost: 80, totalCost: 320 }],
      },
    },
    include: { batchItems: true },
  });
  const bi = batch.batchItems[0];
  const barrier = createBarrier(2);

  const saleTask = c1.$transaction(async (tx) => {
    await barrier();
    await acquireInventoryLocks(tx, { productIds: [prod.id], batchIds: [batch.id], batchItemIds: [bi.id] });
    const fresh = await tx.batchItem.findUniqueOrThrow({ where: { id: bi.id } });
    if (fresh.quantityRemaining < 3) throw new Error("SALE_REJECTED_INSUFFICIENT");
    await tx.batchItem.update({ where: { id: bi.id }, data: { quantityRemaining: fresh.quantityRemaining - 3 } });
    await tx.inventoryTransaction.create({
      data: { businessId: biz.id, productId: prod.id, batchId: batch.id, type: "SALE", quantity: -3, note: "MC02 sale" },
    });
    return "SALE_OK";
  });

  const adjTask = c2.$transaction(async (tx) => {
    await barrier();
    await acquireInventoryLocks(tx, { productIds: [prod.id], batchIds: [batch.id], batchItemIds: [bi.id] });
    const fresh = await tx.batchItem.findUniqueOrThrow({ where: { id: bi.id } });
    if (fresh.quantityRemaining < 2) throw new Error("ADJUSTMENT_REJECTED_INSUFFICIENT");
    await tx.batchItem.update({ where: { id: bi.id }, data: { quantityRemaining: fresh.quantityRemaining - 2 } });
    await tx.inventoryTransaction.create({
      data: { businessId: biz.id, productId: prod.id, batchId: batch.id, type: "DAMAGE", quantity: -2, note: "MC02 damage" },
    });
    return "ADJ_OK";
  });

  const outcomes = await Promise.allSettled([saleTask, adjTask]);
  assert.equal(outcomes.filter((o) => o.status === "fulfilled").length, 1);
  assert.equal(outcomes.filter((o) => o.status === "rejected").length, 1);

  const finalBi = await c1.batchItem.findUniqueOrThrow({ where: { id: bi.id } });
  const txns = await c1.inventoryTransaction.findMany({ where: { businessId: biz.id } });
  assert.ok(finalBi.quantityRemaining >= 0);
  assert.equal(txns.length, 1);
  assert.equal(finalBi.quantityPurchased + txns[0].quantity, finalBi.quantityRemaining);
});

test("MC-03 (Live PostgreSQL): Concurrent receipt recording, idempotency replay, and closed-gate posting block", async () => {
  const biz = await createTestBusiness("MC03 Biz");
  const prod = await c1.product.create({
    data: { businessId: biz.id, name: `Musk ${RUN_TAG}`, sku: `SKU-${RUN_TAG}-3`, defaultCostPrice: 100, sellingPrice: 150 },
  });
  const shipment = await c1.inboundShipment.create({
    data: {
      businessId: biz.id,
      shipmentNumber: `SHP-${RUN_TAG}`,
      status: "IN_TRANSIT",
      expectedTotalUnits: 10,
      items: {
        create: [
          {
            lineNumber: 1,
            productId: prod.id,
            expectedUnits: 10,
            agreedPoUnitCostPesewas: 100_00n,
            valuationStatus: "VALUED",
          },
        ],
      },
    },
    include: { items: true },
  });
  const si = shipment.items[0];
  const svc1 = buildShipmentsService(c1);
  const svc2 = buildShipmentsService(c2);

  // Part A: Concurrent over-receipt attempt (6 + 6 > 10)
  const barrierA = createBarrier(2);
  const rA = await Promise.allSettled([
    (async () => {
      await barrierA();
      return await svc1.recordPhysicalReceipt({
        businessId: biz.id,
        shipmentId: shipment.id,
        receiptNumber: `REC-${RUN_TAG}-A1`,
        idempotencyKey: `idem-${RUN_TAG}-A1`,
        lines: [{ shipmentItemId: si.id, acceptedUnits: 6, rejectedUnits: 0 }],
      });
    })(),
    (async () => {
      await barrierA();
      return await svc2.recordPhysicalReceipt({
        businessId: biz.id,
        shipmentId: shipment.id,
        receiptNumber: `REC-${RUN_TAG}-A2`,
        idempotencyKey: `idem-${RUN_TAG}-A2`,
        lines: [{ shipmentItemId: si.id, acceptedUnits: 6, rejectedUnits: 0 }],
      });
    })(),
  ]);
  assert.equal(rA.filter((x) => x.status === "fulfilled").length, 1);
  assert.equal(rA.filter((x) => x.status === "rejected").length, 1);

  const afterSi = await c1.inboundShipmentItem.findUniqueOrThrow({ where: { id: si.id } });
  const afterShp = await c1.inboundShipment.findUniqueOrThrow({ where: { id: shipment.id } });
  assert.equal(afterSi.physicallyReceivedUnits, 6);
  assert.equal(afterShp.isScopeFrozen, true);

  // Part B: Concurrent identical idempotent replay
  const barrierB = createBarrier(2);
  const rB = await Promise.all([
    (async () => {
      await barrierB();
      return await svc1.recordPhysicalReceipt({
        businessId: biz.id,
        shipmentId: shipment.id,
        receiptNumber: `REC-${RUN_TAG}-B1`,
        idempotencyKey: `idem-${RUN_TAG}-B-SHARED`,
        lines: [{ shipmentItemId: si.id, acceptedUnits: 2, rejectedUnits: 1 }],
      });
    })(),
    (async () => {
      await barrierB();
      return await svc2.recordPhysicalReceipt({
        businessId: biz.id,
        shipmentId: shipment.id,
        receiptNumber: `REC-${RUN_TAG}-B1`,
        idempotencyKey: `idem-${RUN_TAG}-B-SHARED`,
        lines: [{ shipmentItemId: si.id, acceptedUnits: 2, rejectedUnits: 1 }],
      });
    })(),
  ]);
  assert.equal(rB[0].receipt.id, rB[1].receipt.id);

  // Part C: Concurrent postPhysicalReceiptInventoryAndGrni under CLOSED cutover gate -> both fail closed
  const barrierC = createBarrier(2);
  const rC = await Promise.allSettled([
    (async () => {
      await barrierC();
      return await svc1.postPhysicalReceiptInventoryAndGrni({ businessId: biz.id, receiptId: rB[0].receipt.id, postedById: "u1" });
    })(),
    (async () => {
      await barrierC();
      return await svc2.postPhysicalReceiptInventoryAndGrni({ businessId: biz.id, receiptId: rB[0].receipt.id, postedById: "u2" });
    })(),
  ]);
  assert.equal(rC.filter((x) => x.status === "rejected").length, 2);
  for (const rej of rC) {
    assert.match(rej.reason.message, /ERR_CUTOVER_NOT_APPROVED/);
  }
  assert.equal(await c1.batch.count({ where: { businessId: biz.id } }), 0);
  assert.equal(await c1.journalTransaction.count({ where: { businessId: biz.id } }), 0);
});

test("MC-04 & MC-05 (Live PostgreSQL): Closed-gate invoice matching block & concurrent subledger credit cap enforcement", async () => {
  const biz = await createTestBusiness("MC0405 Biz");
  const sup = await c1.supplier.create({ data: { businessId: biz.id, name: `Sup ${RUN_TAG}` } });

  // MC-04: Closed cutover gate blocks postSupplierInvoiceCore across concurrent clients with zero mutations
  const draftInv = await c1.supplierInvoice.create({
    data: {
      businessId: biz.id,
      supplierId: sup.id,
      invoiceNumber: `INV-GATE-${RUN_TAG}`,
      invoiceDate: new Date("2026-11-28"),
      totalAmount: 100,
      totalAmountPesewas: 100_00n,
      status: "DRAFT",
      lines: {
        create: [{ lineNumber: 1, description: "Supplies", amount: 100, amountPesewas: 100_00n, lineType: "OPERATING_EXPENSE", debitAccountCode: "6120" }],
      },
    },
  });
  const deps = buildSupplierDeps();
  const b4 = createBarrier(2);
  const invRes = await Promise.allSettled([
    (async () => {
      await b4();
      return await postSupplierInvoiceCore(deps, c1, { businessId: biz.id, invoiceId: draftInv.id, userId: "u1" });
    })(),
    (async () => {
      await b4();
      return await postSupplierInvoiceCore(deps, c2, { businessId: biz.id, invoiceId: draftInv.id, userId: "u2" });
    })(),
  ]);
  assert.equal(invRes.filter((x) => x.status === "rejected").length, 2);
  assert.match(invRes[0].reason.message, /ERR_CUTOVER_NOT_APPROVED/);
  assert.equal(await c1.supplierInvoicePostingEvent.count({ where: { invoiceId: draftInv.id } }), 0);
  assert.equal(await c1.journalTransaction.count({ where: { businessId: biz.id } }), 0);

  // MC-05: Concurrent subledger-only zero-GL SupplierCreditApplication against RecognizedAP (500.00)
  const postedInv = await c1.supplierInvoice.create({
    data: {
      businessId: biz.id,
      supplierId: sup.id,
      invoiceNumber: `INV-SUB-${RUN_TAG}`,
      invoiceDate: new Date("2026-11-28"),
      totalAmount: 500,
      totalAmountPesewas: 500_00n,
      postedAmountPesewas: 500_00n,
      status: "POSTED",
      postingEvents: {
        create: [{ businessId: biz.id, eventType: "POST", postedAmountPesewas: 500_00n, actorId: "seed" }],
      },
    },
  });
  const credit = await c1.supplierCredit.create({
    data: {
      businessId: biz.id,
      supplierId: sup.id,
      creditNumber: `CRD-${RUN_TAG}`,
      creditDate: new Date("2026-11-28"),
      totalAmount: 500,
      totalAmountPesewas: 500_00n,
      status: "POSTED",
    },
  });

  const b5 = createBarrier(2);
  async function applyCredit(client, amountPesewas) {
    return await client.$transaction(async (tx) => {
      await b5();
      await acquireFailClosedAdvisoryLock(tx, `sup_crd:${biz.id}:${credit.id}`);
      await acquireFailClosedAdvisoryLock(tx, `sup_inv:${biz.id}:${postedInv.id}`);
      await acquireSupplierInvoiceLocks(tx, [postedInv.id]);

      const inv = await tx.supplierInvoice.findUniqueOrThrow({
        where: { id: postedInv.id },
        include: { postingEvents: true },
      });
      const crd = await tx.supplierCredit.findUniqueOrThrow({ where: { id: credit.id } });
      const { remainingPayablePesewas } = computeInvoiceRemainingPayablePesewas(inv, inv.postingEvents);
      if (amountPesewas > remainingPayablePesewas) {
        throw new Error(`Overapplication Violation: ${amountPesewas} > ${remainingPayablePesewas}`);
      }
      const app = await tx.supplierCreditApplication.create({
        data: {
          businessId: biz.id,
          creditId: crd.id,
          invoiceId: inv.id,
          amount: Number(amountPesewas) / 100,
          amountPesewas,
        },
      });
      await tx.supplierCredit.update({
        where: { id: crd.id },
        data: { appliedAmount: Number(crd.appliedAmountPesewas + amountPesewas) / 100, appliedAmountPesewas: crd.appliedAmountPesewas + amountPesewas, status: "PARTIALLY_APPLIED" },
      });
      const newCredited = inv.creditedAmountPesewas + amountPesewas;
      await tx.supplierInvoice.update({
        where: { id: inv.id },
        data: { creditedAmount: Number(newCredited) / 100, creditedAmountPesewas: newCredited, status: "PARTIALLY_PAID" },
      });
      return app.id;
    });
  }

  const crdRes = await Promise.allSettled([applyCredit(c1, 300_00n), applyCredit(c2, 300_00n)]);
  assert.equal(crdRes.filter((x) => x.status === "fulfilled").length, 1);
  assert.equal(crdRes.filter((x) => x.status === "rejected").length, 1);
  assert.match(crdRes.find((x) => x.status === "rejected").reason.message, /Overapplication Violation/);

  const finalInv = await c1.supplierInvoice.findUniqueOrThrow({ where: { id: postedInv.id } });
  assert.equal(finalInv.creditedAmountPesewas, 300_00n);
  assert.equal(await c1.journalTransaction.count({ where: { businessId: biz.id } }), 0);
});

test("MC-06 & Section 11 (Live PostgreSQL): Concurrent reversals, deferred triggers (journal balance & shipment aggregates), and immutability triggers", async () => {
  const biz = await createTestBusiness("MC06 Biz");
  const acc1310 = await c1.account.create({
    data: { businessId: biz.id, code: "1310", name: "Merchandise Inventory", category: "ASSET", normalBalance: "DEBIT" },
  });
  const acc2120 = await c1.account.create({
    data: { businessId: biz.id, code: "2120", name: "GRNI Clearing", category: "LIABILITY", normalBalance: "CREDIT" },
  });

  // 1. Balanced journal (DRAFT -> entries -> POSTED) commits; unbalanced journal fails at COMMIT (trg_verify_journal_balance)
  const jt = await c1.$transaction(async (tx) => {
    const draft = await tx.journalTransaction.create({
      data: {
        businessId: biz.id,
        transactionNumber: `JT-${RUN_TAG}-1`,
        description: "Balanced test journal",
        status: "DRAFT",
        entries: {
          create: [
            { businessId: biz.id, lineNumber: 1, accountId: acc1310.id, debit: 100, credit: 0 },
            { businessId: biz.id, lineNumber: 2, accountId: acc2120.id, debit: 0, credit: 100 },
          ],
        },
      },
    });
    return await tx.journalTransaction.update({ where: { id: draft.id }, data: { status: "POSTED" } });
  });

  await assert.rejects(
    () =>
      c1.$transaction(async (tx) => {
        const draft = await tx.journalTransaction.create({
          data: {
            businessId: biz.id,
            transactionNumber: `JT-${RUN_TAG}-2`,
            description: "Unbalanced test journal",
            status: "DRAFT",
            entries: {
              create: [
                { businessId: biz.id, lineNumber: 1, accountId: acc1310.id, debit: 100, credit: 0 },
                { businessId: biz.id, lineNumber: 2, accountId: acc2120.id, debit: 0, credit: 90 },
              ],
            },
          },
        });
        await tx.journalTransaction.update({ where: { id: draft.id }, data: { status: "POSTED" } });
      }),
    (err) => /P0001|unbalanced|balance/i.test(String(err.message))
  );
  assert.equal(await c1.journalTransaction.count({ where: { businessId: biz.id, transactionNumber: `JT-${RUN_TAG}-2` } }), 0);

  // 2. MC-06: Concurrent reversals of same JournalTransaction -> only 1 succeeds
  const b6 = createBarrier(2);
  async function attemptReverse(client, txNum) {
    return await client.$transaction(async (tx) => {
      await b6();
      await acquireFailClosedAdvisoryLock(tx, `jrn_rev:${biz.id}:${jt.id}`);
      const existingRev = await tx.journalReversal.findUnique({ where: { originalTransactionId: jt.id } });
      if (existingRev) throw new Error("DUPLICATE_REVERSAL_BLOCKED");
      const revDraft = await tx.journalTransaction.create({
        data: {
          businessId: biz.id,
          transactionNumber: `JT-${RUN_TAG}-REV-${txNum}`,
          description: `Reversal ${txNum}`,
          status: "DRAFT",
          entries: {
            create: [
              { businessId: biz.id, lineNumber: 1, accountId: acc1310.id, debit: 0, credit: 100 },
              { businessId: biz.id, lineNumber: 2, accountId: acc2120.id, debit: 100, credit: 0 },
            ],
          },
        },
      });
      const revTx = await tx.journalTransaction.update({ where: { id: revDraft.id }, data: { status: "POSTED" } });
      await tx.journalReversal.create({
        data: { businessId: biz.id, originalTransactionId: jt.id, reversalTransactionId: revTx.id, reason: "Test reversal" },
      });
      return revTx.id;
    });
  }
  const revRes = await Promise.allSettled([attemptReverse(c1, 10), attemptReverse(c2, 11)]);
  assert.equal(revRes.filter((x) => x.status === "fulfilled").length, 1);
  assert.equal(revRes.filter((x) => x.status === "rejected").length, 1);
  assert.equal(await c1.journalReversal.count({ where: { originalTransactionId: jt.id } }), 1);

  // 3. Immutability triggers (trg_immutable_posted_transaction, trg_immutable_posted_entry, trg_immutable_reversals, trg_immutable_supplier_invoice_posting_event)
  await assert.rejects(() => c1.$executeRaw`UPDATE "JournalTransaction" SET description = 'tamper' WHERE id = ${jt.id}`, /P0001|immutable/i);
  await assert.rejects(() => c1.$executeRaw`DELETE FROM "JournalEntry" WHERE "transactionId" = ${jt.id}`, /P0001|immutable/i);
  await assert.rejects(() => c1.$executeRaw`UPDATE "JournalReversal" SET reason = 'tamper' WHERE "originalTransactionId" = ${jt.id}`, /P0001|immutable/i);

  const pe = await c1.supplierInvoicePostingEvent.findFirst({ where: { businessId: { not: "" } } });
  if (pe) {
    await assert.rejects(() => c1.$executeRaw`DELETE FROM "SupplierInvoicePostingEvent" WHERE id = ${pe.id}`, /P0001|immutable/i);
  }

  // 4. Deferred shipment-item & receipt aggregate triggers (trg_verify_shipment_item_counter_aggregate, trg_verify_receipt_item_aggregate)
  const prod = await c1.product.create({
    data: { businessId: biz.id, name: `Cedar ${RUN_TAG}`, sku: `SKU-${RUN_TAG}-TRG`, defaultCostPrice: 50, sellingPrice: 80 },
  });
  const shp = await c1.inboundShipment.create({
    data: {
      businessId: biz.id,
      shipmentNumber: `SHP-TRG-${RUN_TAG}`,
      status: "IN_TRANSIT",
      expectedTotalUnits: 10,
      items: { create: [{ lineNumber: 1, productId: prod.id, expectedUnits: 10, agreedPoUnitCostPesewas: 50_00n, valuationStatus: "VALUED" }] },
    },
    include: { items: true },
  });
  const si = shp.items[0];

  // Deliberate invalid counter mutation without receipt lines must fail at COMMIT
  await assert.rejects(
    () =>
      c1.$transaction(async (tx) => {
        await tx.inboundShipmentItem.update({ where: { id: si.id }, data: { physicallyReceivedUnits: 5 } });
      }),
    /P0001|physicallyReceivedUnits|aggregate/i
  );
  await assert.rejects(
    () =>
      c1.$transaction(async (tx) => {
        await tx.inboundShipmentItem.update({ where: { id: si.id }, data: { rejectedUnits: 3 } });
      }),
    /P0001|rejectedUnits|aggregate/i
  );
  // Immediate CHECK constraint chk_inbound_shipment_item_unit_bounds (23514) rejects inventoryPostedUnits > physicallyReceivedUnits
  await assert.rejects(
    () =>
      c1.$transaction(async (tx) => {
        await tx.inboundShipmentItem.update({ where: { id: si.id }, data: { inventoryPostedUnits: 2 } });
      }),
    /23514|chk_inbound_shipment_item_unit_bounds/i
  );

  // Deferred trigger trg_verify_shipment_item_counter_aggregate (P0001) rejects inventoryPostedUnits when receipt is not POSTED
  await assert.rejects(
    () =>
      c1.$transaction(async (tx) => {
        const rec = await tx.batchShipmentReceipt.create({
          data: {
            businessId: biz.id,
            shipmentId: shp.id,
            receiptNumber: `REC-TRG-${RUN_TAG}`,
            status: "PENDING_VERIFICATION",
          },
        });
        await tx.batchShipmentReceiptItem.create({
          data: {
            receiptId: rec.id,
            shipmentItemId: si.id,
            acceptedUnits: 2,
            rejectedUnits: 0,
            valuationStatus: "BLOCKED_MISSING_PO_PRICE",
          },
        });
        await tx.inboundShipmentItem.update({
          where: { id: si.id },
          data: { physicallyReceivedUnits: 2, inventoryPostedUnits: 2 },
        });
      }),
    /P0001|inventoryPostedUnits|aggregate/i
  );

  // Confirm zero partial state left on si
  const siClean = await c1.inboundShipmentItem.findUniqueOrThrow({ where: { id: si.id } });
  assert.equal(siClean.physicallyReceivedUnits, 0);
  assert.equal(siClean.rejectedUnits, 0);
  assert.equal(siClean.inventoryPostedUnits, 0);

  // 5. Section 12: Exact BigInt GL reconciliation across all committed entries for this run's business
  const entries = await c1.journalEntry.findMany({ where: { businessId: biz.id } });
  let drSum = 0n;
  let crSum = 0n;
  for (const e of entries) {
    drSum += parseDecimalToPesewasStrict(String(e.debit));
    crSum += parseDecimalToPesewasStrict(String(e.credit));
  }
  assert.equal(drSum, crSum);
  assert.equal(drSum, 200_00n);
});
