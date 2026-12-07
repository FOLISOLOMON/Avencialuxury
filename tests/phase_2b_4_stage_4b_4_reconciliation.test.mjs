import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { createShipmentsService } from "../src/lib/services/shipments-core.ts";
import {
  parseDecimalToPesewasStrict,
  formatPesewasToDecimalString,
} from "../src/lib/financial/pesewa.ts";
import {
  acquireFailClosedAdvisoryLock,
  acquireInboundShipmentLocks,
  acquireInboundShipmentItemLocks,
  acquireInventoryLocks,
  sortDeterministicIds,
} from "../src/lib/inventory/locking.ts";
import { allocateStockFIFO } from "../src/lib/inventory/fifo.ts";

function createIntegratedReconciliationDb() {
  let idSeq = 1;
  const nextId = (prefix) => `${prefix}_${idSeq++}`;
  const cloneMap = (m) => new Map(Array.from(m.entries()).map(([k, v]) => [k, structuredClone(v)]));

  const state = {
    cutoverActivated: true,
    products: new Map([
      ["prod_1", { id: "prod_1", businessId: "biz_1", name: "Oud Royale" }],
      ["prod_2", { id: "prod_2", businessId: "biz_1", name: "Amber Noir" }],
    ]),
    accounts: new Map([
      ["acc_1310", { id: "acc_1310", businessId: "biz_1", code: "1310", isActive: true }],
      ["acc_2120", { id: "acc_2120", businessId: "biz_1", code: "2120", isActive: true }],
    ]),
    shipments: new Map(),
    shipmentItems: new Map(),
    receipts: new Map(),
    receiptItems: new Map(),
    batches: new Map(),
    batchItems: new Map(),
    inventoryTxns: [],
    financialEvents: new Map(),
    journalTxns: new Map(),
  };

  function makeTx(working) {
    return {
      _working: working,
      $queryRaw: async () => [],
      setting: {
        findFirst: async ({ where }) =>
          working.cutoverActivated && where.businessId === "biz_1"
            ? { businessId: "biz_1", cutoverActivatedAt: new Date("2026-11-28T00:00:00Z") }
            : null,
      },
      account: {
        findFirst: async ({ where }) => {
          for (const a of working.accounts.values()) {
            if (a.businessId === where.businessId && a.code === where.code && a.isActive === where.isActive) return a;
          }
          return null;
        },
      },
      product: {
        findMany: async ({ where }) =>
          where.id.in.map((id) => working.products.get(id)).filter((p) => p && p.businessId === where.businessId),
      },
      inboundShipment: {
        findUnique: async ({ where }) => {
          const key = where.businessId_shipmentNumber;
          for (const s of working.shipments.values()) {
            if (s.businessId === key.businessId && s.shipmentNumber === key.shipmentNumber) return s;
          }
          return null;
        },
        findFirst: async ({ where, include }) => {
          const s = working.shipments.get(where.id);
          if (!s || s.businessId !== where.businessId) return null;
          if (!include) return { ...s };
          const items = Array.from(working.shipmentItems.values()).filter((i) => i.shipmentId === s.id);
          return { ...s, items };
        },
        create: async ({ data }) => {
          const id = nextId("ship");
          const s = { ...data, id, items: undefined };
          working.shipments.set(id, s);
          const createdItems = [];
          for (const item of data.items.create) {
            const itemId = nextId("sitem");
            const row = { id: itemId, shipmentId: id, ...item };
            working.shipmentItems.set(itemId, row);
            createdItems.push(row);
          }
          return { ...s, items: createdItems };
        },
        update: async ({ where, data }) => {
          const s = working.shipments.get(where.id);
          if (data.physicallyReceivedUnits?.increment) s.physicallyReceivedUnits += data.physicallyReceivedUnits.increment;
          if (data.inventoryPostedUnits?.increment) s.inventoryPostedUnits += data.inventoryPostedUnits.increment;
          if (data.status !== undefined) s.status = data.status;
          if (data.isScopeFrozen !== undefined) s.isScopeFrozen = data.isScopeFrozen;
          return { ...s };
        },
      },
      inboundShipmentItem: {
        findMany: async ({ where }) =>
          where.id.in.map((id) => working.shipmentItems.get(id)).filter((i) => i && i.shipmentId === where.shipmentId),
        findFirst: async ({ where }) => {
          const i = working.shipmentItems.get(where.id);
          if (!i) return null;
          const s = working.shipments.get(i.shipmentId);
          return s && s.businessId === where.shipment.businessId ? { id: i.id, shipmentId: i.shipmentId } : null;
        },
        findUniqueOrThrow: async ({ where }) => ({ ...working.shipmentItems.get(where.id) }),
        update: async ({ where, data }) => {
          const i = working.shipmentItems.get(where.id);
          if (data.physicallyReceivedUnits?.increment) i.physicallyReceivedUnits += data.physicallyReceivedUnits.increment;
          if (data.rejectedUnits?.increment) i.rejectedUnits += data.rejectedUnits.increment;
          if (data.inventoryPostedUnits?.increment) i.inventoryPostedUnits += data.inventoryPostedUnits.increment;
          if (data.agreedPoUnitCostPesewas !== undefined) i.agreedPoUnitCostPesewas = data.agreedPoUnitCostPesewas;
          if (data.valuationStatus !== undefined) i.valuationStatus = data.valuationStatus;
          if (data.reviewReason !== undefined) i.reviewReason = data.reviewReason;
          if (data.reviewedById !== undefined) i.reviewedById = data.reviewedById;
          if (data.reviewedAt !== undefined) i.reviewedAt = data.reviewedAt;
          return { ...i };
        },
      },
      batchShipmentReceipt: {
        findFirst: async ({ where, include }) => {
          for (const r of working.receipts.values()) {
            const matchId = where.id ? r.id === where.id : true;
            const matchKey = where.idempotencyKey ? r.idempotencyKey === where.idempotencyKey : true;
            if (r.businessId === where.businessId && matchId && matchKey) {
              const items = Array.from(working.receiptItems.values())
                .filter((ri) => ri.receiptId === r.id)
                .map((ri) => ({ ...ri, shipmentItem: working.shipmentItems.get(ri.shipmentItemId) }));
              const shipment = include?.shipment ? working.shipments.get(r.shipmentId) : undefined;
              return { ...r, items, shipment };
            }
          }
          return null;
        },
        create: async ({ data }) => {
          const id = nextId("rcpt");
          const r = { ...data, id, items: undefined };
          working.receipts.set(id, r);
          const createdLines = [];
          for (const line of data.items.create) {
            const lineId = nextId("ritem");
            const row = { id: lineId, receiptId: id, ...line };
            working.receiptItems.set(lineId, row);
            createdLines.push(row);
          }
          return { ...r, items: createdLines };
        },
        update: async ({ where, data }) => {
          const r = working.receipts.get(where.id);
          Object.assign(r, data);
          return { ...r, items: Array.from(working.receiptItems.values()).filter((ri) => ri.receiptId === r.id) };
        },
        count: async ({ where }) =>
          Array.from(working.receipts.values()).filter((r) => r.shipmentId === where.shipmentId).length,
      },
      batchShipmentReceiptItem: {
        findMany: async ({ where }) =>
          Array.from(working.receiptItems.values()).filter((ri) => {
            const r = working.receipts.get(ri.receiptId);
            return (
              ri.shipmentItemId === where.shipmentItemId &&
              ri.valuationStatus === where.valuationStatus &&
              r &&
              r.status !== "REVERSED"
            );
          }),
        update: async ({ where, data }) => {
          const ri = working.receiptItems.get(where.id);
          Object.assign(ri, data);
          return { ...ri };
        },
        count: async ({ where }) =>
          Array.from(working.receiptItems.values()).filter(
            (ri) => ri.receiptId === where.receiptId && ri.valuationStatus === where.valuationStatus
          ).length,
      },
      batch: {
        findMany: async ({ where }) =>
          Array.from(working.batches.values()).filter((b) => where.shipmentItemId.in.includes(b.shipmentItemId)),
        findUnique: async ({ where }) => {
          for (const b of working.batches.values()) {
            if (b.shipmentItemId === where.shipmentItemId) return { ...b };
          }
          return null;
        },
        create: async ({ data }) => {
          const id = nextId("batch");
          const b = { ...data, id, batchItems: undefined };
          working.batches.set(id, b);
          const createdItems = [];
          for (const bi of data.batchItems.create) {
            const biId = nextId("bi");
            const row = { id: biId, batchId: id, ...bi };
            working.batchItems.set(biId, row);
            createdItems.push(row);
          }
          return { ...b, batchItems: createdItems };
        },
        update: async ({ where, data }) => {
          const b = working.batches.get(where.id);
          Object.assign(b, data);
          return { ...b };
        },
      },
      batchItem: {
        findMany: async ({ where }) =>
          Array.from(working.batchItems.values()).filter(
            (bi) => where.batchId.in.includes(bi.batchId) && where.productId.in.includes(bi.productId)
          ),
        findFirst: async ({ where }) => {
          for (const bi of working.batchItems.values()) {
            if (bi.batchId === where.batchId && bi.productId === where.productId) return { ...bi };
          }
          return null;
        },
        update: async ({ where, data }) => {
          const bi = working.batchItems.get(where.id);
          Object.assign(bi, data);
          return { ...bi };
        },
      },
      inventoryTransaction: {
        create: async ({ data }) => {
          const row = { id: nextId("invtxn"), ...data };
          working.inventoryTxns.push(row);
          return row;
        },
      },
    };
  }

  const db = {
    $transaction: async (fn) => {
      const working = {
        cutoverActivated: state.cutoverActivated,
        products: cloneMap(state.products),
        accounts: cloneMap(state.accounts),
        shipments: cloneMap(state.shipments),
        shipmentItems: cloneMap(state.shipmentItems),
        receipts: cloneMap(state.receipts),
        receiptItems: cloneMap(state.receiptItems),
        batches: cloneMap(state.batches),
        batchItems: cloneMap(state.batchItems),
        inventoryTxns: structuredClone(state.inventoryTxns),
        financialEvents: cloneMap(state.financialEvents),
        journalTxns: cloneMap(state.journalTxns),
      };
      const res = await fn(makeTx(working));
      Object.assign(state, working);
      return res;
    },
  };

  const service = createShipmentsService({
    prisma: db,
    ensureDefaultBusiness: async () => {},
    parseDecimalToPesewasStrict,
    formatPesewasToDecimalString,
    acquireFailClosedAdvisoryLock,
    acquireInboundShipmentLocks,
    acquireInboundShipmentItemLocks,
    acquireInventoryLocks,
    sortDeterministicIds,
    checkPostingCutoverEligibility: async (businessId, client) => {
      const s = await client.setting.findFirst({ where: { businessId } });
      return s?.cutoverActivatedAt
        ? { eligible: true, cutoverDate: s.cutoverActivatedAt }
        : { eligible: false, cutoverDate: null, reason: "ERR_CUTOVER_NOT_APPROVED" };
    },
    createFinancialEvent: async (input, tx) => {
      for (const fe of tx._working.financialEvents.values()) {
        if (fe.idempotencyKey === input.idempotencyKey) return { ...fe, isIdempotentReplay: true };
      }
      const id = nextId("fe");
      const row = { id, ...input, isIdempotentReplay: false };
      tx._working.financialEvents.set(id, row);
      return row;
    },
    createJournalTransaction: async (input, tx) => {
      const id = nextId("jrn");
      const row = { id, ...input };
      tx._working.journalTxns.set(id, row);
      return row;
    },
  });

  return { state, db, service };
}

describe("Phase 2B.4 Stage 4B.4 — Integrated Verification & Financial Reconciliation", () => {
  it("reconciles quantities, Batch/BatchItem pesewas, GRNI (1310=2120), and FIFO allocation across partial, replacement, rejected, and released-price receipts", async () => {
    const { state, db, service } = createIntegratedReconciliationDb();

    // Shipment with repeated SKU (prod_1 on L1 @ 100.00, L2 missing PO price) + prod_2 on L3 @ 50.00
    const ship = await service.createInboundShipment(
      {
        businessId: "biz_1",
        shipmentNumber: "SHP-REC-1",
        status: "IN_TRANSIT",
        items: [
          { lineNumber: 1, productId: "prod_1", expectedUnits: 10, agreedPoUnitCost: "100.00" },
          { lineNumber: 2, productId: "prod_1", expectedUnits: 4 }, // Missing PO price
          { lineNumber: 3, productId: "prod_2", expectedUnits: 5, agreedPoUnitCost: "50.00" },
        ],
      },
      db
    );
    const [l1, l2, l3] = ship.items;

    // Receipt 1: L1 partial (6 accepted, 2 rejected), L2 missing PO (4 accepted), L3 rejected-only (0 accepted, 5 rejected)
    const r1 = await service.recordPhysicalReceipt(
      {
        businessId: "biz_1",
        shipmentId: ship.id,
        receiptNumber: "RCP-R1",
        receiptDate: new Date("2026-11-28T08:00:00Z"),
        lines: [
          { shipmentItemId: l1.id, acceptedUnits: 6, rejectedUnits: 2 },
          { shipmentItemId: l2.id, acceptedUnits: 4, rejectedUnits: 0 },
          { shipmentItemId: l3.id, acceptedUnits: 0, rejectedUnits: 5 },
        ],
      },
      db
    );
    // Blocked because L2 has missing PO price
    await assert.rejects(
      () =>
        service.postPhysicalReceiptInventoryAndGrni(
          { businessId: "biz_1", receiptId: r1.receipt.id, postedById: "owner_1" },
          db
        ),
      /RECEIPT_BLOCKED_MISSING_PO_PRICE/
    );

    // Approve L2 PO price -> 125.00 GHS (12,500p)
    await service.approveShipmentItemPoPrice(
      {
        businessId: "biz_1",
        shipmentItemId: l2.id,
        agreedPoUnitCost: "125.00",
        reviewerId: "owner_1",
        reviewReason: "Approved supplier PO",
      },
      db
    );

    // Post Receipt 1
    await service.postPhysicalReceiptInventoryAndGrni(
      { businessId: "biz_1", receiptId: r1.receipt.id, postedById: "owner_1", idempotencyKey: "post_r1" },
      db
    );

    // Cross-receipt reuse of same FinancialEvent idempotencyKey must fail closed
    const r2 = await service.recordPhysicalReceipt(
      {
        businessId: "biz_1",
        shipmentId: ship.id,
        receiptNumber: "RCP-R2",
        receiptDate: new Date("2026-11-28T09:00:00Z"),
        lines: [{ shipmentItemId: l1.id, acceptedUnits: 4, rejectedUnits: 0 }], // Replacement/remaining 4 for L1
      },
      db
    );
    await assert.rejects(
      () =>
        service.postPhysicalReceiptInventoryAndGrni(
          { businessId: "biz_1", receiptId: r2.receipt.id, postedById: "owner_1", idempotencyKey: "post_r1" },
          db
        ),
      /DUPLICATE_GRNI_JOURNAL/
    );

    // Post Receipt 2 with its own idempotencyKey
    await service.postPhysicalReceiptInventoryAndGrni(
      { businessId: "biz_1", receiptId: r2.receipt.id, postedById: "owner_1", idempotencyKey: "post_r2" },
      db
    );

    // 1. Quantity Reconciliation (shipment vs items vs receipt lines)
    const shipment = state.shipments.get(ship.id);
    const items = Array.from(state.shipmentItems.values());
    const sumItemPhys = items.reduce((s, i) => s + i.physicallyReceivedUnits, 0);
    const sumItemPosted = items.reduce((s, i) => s + i.inventoryPostedUnits, 0);
    assert.equal(shipment.physicallyReceivedUnits, sumItemPhys);
    assert.equal(shipment.inventoryPostedUnits, sumItemPosted);
    assert.equal(state.shipmentItems.get(l1.id).physicallyReceivedUnits, 10);
    assert.equal(state.shipmentItems.get(l1.id).rejectedUnits, 2);
    assert.equal(state.shipmentItems.get(l1.id).inventoryPostedUnits, 10);
    assert.equal(state.shipmentItems.get(l2.id).inventoryPostedUnits, 4);
    assert.equal(state.shipmentItems.get(l3.id).inventoryPostedUnits, 0);

    // 2. Inventory Reconciliation (exact BigInt pesewas, 1 Batch per shipmentItemId)
    assert.equal(state.batches.size, 2); // L1 and L2 only; L3 rejected-only created 0 Batches
    let totalBatchPesewas = 0n;
    for (const b of state.batches.values()) {
      assert.equal(b.additionalCosts, "0.00");
      const batchItems = Array.from(state.batchItems.values()).filter((bi) => bi.batchId === b.id);
      assert.equal(batchItems.length, 1);
      const biPesewas = parseDecimalToPesewasStrict(batchItems[0].totalCost);
      assert.equal(parseDecimalToPesewasStrict(b.purchaseCost), biPesewas);
      assert.equal(parseDecimalToPesewasStrict(b.totalInvestment), biPesewas);
      totalBatchPesewas += biPesewas;
    }
    // L1: 10 * 100.00 = 1000.00 (100,000p); L2: 4 * 125.00 = 500.00 (50,000p) -> 150,000p
    assert.equal(totalBatchPesewas, 150000n);

    // 3. GRNI Financial Reconciliation (DR 1310 === CR 2120 === 150,000p)
    let totalDr1310Pesewas = 0n;
    let totalCr2120Pesewas = 0n;
    for (const j of state.journalTxns.values()) {
      for (const line of j.lines) {
        if (line.accountId === "acc_1310") totalDr1310Pesewas += parseDecimalToPesewasStrict(line.debit.toFixed(2));
        if (line.accountId === "acc_2120") totalCr2120Pesewas += parseDecimalToPesewasStrict(line.credit.toFixed(2));
      }
    }
    assert.equal(totalDr1310Pesewas, totalBatchPesewas);
    assert.equal(totalCr2120Pesewas, totalBatchPesewas);

    // 4. FIFO Compatibility on created Batches (prod_1 across L1 and L2)
    const prod1Batches = Array.from(state.batches.values()).map((b) => {
      const bi = Array.from(state.batchItems.values()).find((x) => x.batchId === b.id);
      return {
        batchId: b.id,
        batchReference: b.reference,
        unitCost: Number(bi.unitCost),
        quantityRemaining: bi.quantityRemaining,
        purchaseDate: b.purchaseDate,
      };
    });
    const fifo = allocateStockFIFO(prod1Batches, 12);
    assert.equal(fifo.isFullyAllocated, true);
    assert.equal(fifo.totalCost, 1250); // 10 * 100 + 2 * 125
  });
});
