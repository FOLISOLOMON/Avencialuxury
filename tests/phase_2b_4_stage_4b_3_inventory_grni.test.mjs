import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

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

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, "..");

function createStage4B3MockDb({ cutoverActivated = true, failJournal = false, failInventoryTxn = false } = {}) {
  let idSeq = 1;
  const nextId = (prefix) => `${prefix}_${idSeq++}`;

  const cloneMap = (m) => new Map(Array.from(m.entries()).map(([k, v]) => [k, structuredClone(v)]));

  const state = {
    cutoverActivated,
    products: new Map([
      ["prod_1", { id: "prod_1", businessId: "biz_1", name: "Oud Royale" }],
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
    lockCalls: [],
  };

  function makeTx(working) {
    return {
      _working: working,
      $queryRaw: async (strings, ...values) => {
        working.lockCalls.push({ sql: strings.join("?"), values });
        return [];
      },
      setting: {
        findFirst: async ({ where }) =>
          working.cutoverActivated && where.businessId === "biz_1"
            ? { businessId: "biz_1", cutoverActivatedAt: new Date("2026-11-28T00:00:00Z") }
            : null,
      },
      account: {
        findFirst: async ({ where }) => {
          for (const a of working.accounts.values()) {
            if (a.businessId === where.businessId && a.code === where.code && a.isActive === where.isActive) {
              return a;
            }
          }
          return null;
        },
      },
      product: {
        findMany: async ({ where }) =>
          where.id.in
            .map((id) => working.products.get(id))
            .filter((p) => p && p.businessId === where.businessId),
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
        update: async ({ where, data }) => {
          const i = working.shipmentItems.get(where.id);
          if (data.physicallyReceivedUnits?.increment) i.physicallyReceivedUnits += data.physicallyReceivedUnits.increment;
          if (data.rejectedUnits?.increment) i.rejectedUnits += data.rejectedUnits.increment;
          if (data.inventoryPostedUnits?.increment) i.inventoryPostedUnits += data.inventoryPostedUnits.increment;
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
                .map((ri) => ({
                  ...ri,
                  shipmentItem: working.shipmentItems.get(ri.shipmentItemId),
                }));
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
          const items = Array.from(working.receiptItems.values()).filter((ri) => ri.receiptId === r.id);
          return { ...r, items };
        },
      },
      batchShipmentReceiptItem: {
        update: async ({ where, data }) => {
          const ri = working.receiptItems.get(where.id);
          Object.assign(ri, data);
          return { ...ri };
        },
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
          if (failInventoryTxn) throw new Error("SIMULATED_INV_TXN_FAILURE");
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
        lockCalls: [...state.lockCalls],
      };
      const tx = makeTx(working);
      const res = await fn(tx);
      // Commit working snapshot to state
      Object.assign(state, working);
      return res;
    },
  };

  const checkPostingCutoverEligibility = async (businessId, client) => {
    const s = await client.setting.findFirst({ where: { businessId } });
    if (!s?.cutoverActivatedAt) {
      return { eligible: false, cutoverDate: null, reason: "ERR_CUTOVER_NOT_APPROVED" };
    }
    return { eligible: true, cutoverDate: s.cutoverActivatedAt };
  };

  const createFinancialEvent = async (input, tx) => {
    // Notice tx has no $transaction (proving nested-tx is not used)
    assert.equal(typeof tx.$transaction, "undefined", "Must execute inside active tx without nested $transaction");
    const targetMap = tx._working.financialEvents;
    for (const fe of targetMap.values()) {
      if (fe.idempotencyKey === input.idempotencyKey) {
        return { ...fe, isIdempotentReplay: true };
      }
    }
    const id = nextId("fe");
    const row = { id, ...input, isIdempotentReplay: false };
    targetMap.set(id, row);
    return row;
  };

  const createJournalTransaction = async (input, tx) => {
    assert.equal(typeof tx.$transaction, "undefined", "Must reuse active tx without nested $transaction");
    if (failJournal) throw new Error("SIMULATED_JOURNAL_FAILURE");
    const debitSum = input.lines.reduce((s, l) => s + l.debit, 0);
    const creditSum = input.lines.reduce((s, l) => s + l.credit, 0);
    assert.equal(debitSum, creditSum);
    const id = nextId("jrn");
    const row = { id, ...input };
    tx._working.journalTxns.set(id, row);
    return row;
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
    checkPostingCutoverEligibility,
    createFinancialEvent,
    createJournalTransaction,
  });

  return { state, db, service };
}

describe("Phase 2B.4 Stage 4B.3 — Inventory & GRNI Integration", () => {
  it("1. Posts accepted valued receipt to Batch/BatchItem, PURCHASE txn, DR 1310 / CR 2120, and replays idempotently", async () => {
    const { state, db, service } = createStage4B3MockDb({ cutoverActivated: true });
    const ship = await service.createInboundShipment(
      {
        businessId: "biz_1",
        shipmentNumber: "SHP-301",
        status: "IN_TRANSIT",
        items: [{ lineNumber: 1, productId: "prod_1", expectedUnits: 10, agreedPoUnitCost: "100.50" }],
      },
      db
    );
    const lineId = ship.items[0].id;

    const { receipt } = await service.recordPhysicalReceipt(
      {
        businessId: "biz_1",
        shipmentId: ship.id,
        receiptNumber: "RCP-301",
        lines: [{ shipmentItemId: lineId, acceptedUnits: 6, rejectedUnits: 2 }],
      },
      db
    );

    const posted = await service.postPhysicalReceiptInventoryAndGrni(
      { businessId: "biz_1", receiptId: receipt.id, postedById: "user_1" },
      db
    );
    assert.equal(posted.idempotentReplay, false);
    assert.equal(posted.totalGrniPesewas, 60300n); // 6 * 10050p = 60300p (603.00 GHS)
    assert.equal(posted.totalPostedUnits, 6);
    assert.equal(state.batches.size, 1);
    assert.equal(state.batchItems.size, 1);
    const bi = Array.from(state.batchItems.values())[0];
    assert.equal(bi.quantityPurchased, 6);
    assert.equal(bi.quantityRemaining, 6);
    assert.equal(bi.totalCost, "603.00");
    assert.equal(bi.unitCost, "100.50");
    assert.equal(state.inventoryTxns.length, 1);
    assert.equal(state.inventoryTxns[0].type, "PURCHASE");
    assert.equal(state.inventoryTxns[0].quantity, 6);
    assert.equal(state.shipmentItems.get(lineId).inventoryPostedUnits, 6);
    assert.equal(state.shipments.get(ship.id).inventoryPostedUnits, 6);
    assert.equal(state.journalTxns.size, 1);
    const jrn = Array.from(state.journalTxns.values())[0];
    assert.equal(jrn.lines[0].accountId, "acc_1310");
    assert.equal(jrn.lines[0].debit, 603);
    assert.equal(jrn.lines[1].accountId, "acc_2120");
    assert.equal(jrn.lines[1].credit, 603);

    // Duplicate posting replay
    const replay = await service.postPhysicalReceiptInventoryAndGrni(
      { businessId: "biz_1", receiptId: receipt.id, postedById: "user_1" },
      db
    );
    assert.equal(replay.idempotentReplay, true);
    assert.equal(state.batches.size, 1);
    assert.equal(state.journalTxns.size, 1);
  });

  it("2. Multiple partial receipts on same line accumulate into 1 Batch; repeated product on separate lines produces separate Batches", async () => {
    const { state, db, service } = createStage4B3MockDb({ cutoverActivated: true });
    const ship = await service.createInboundShipment(
      {
        businessId: "biz_1",
        shipmentNumber: "SHP-302",
        status: "IN_TRANSIT",
        items: [
          { lineNumber: 1, productId: "prod_1", expectedUnits: 10, agreedPoUnitCost: "100.00" },
          { lineNumber: 2, productId: "prod_1", expectedUnits: 5, agreedPoUnitCost: "120.00" },
        ],
      },
      db
    );
    const l1 = ship.items[0].id;
    const l2 = ship.items[1].id;

    const r1 = await service.recordPhysicalReceipt(
      {
        businessId: "biz_1",
        shipmentId: ship.id,
        receiptNumber: "RCP-P1",
        lines: [
          { shipmentItemId: l1, acceptedUnits: 4 },
          { shipmentItemId: l2, acceptedUnits: 5 },
        ],
      },
      db
    );
    await service.postPhysicalReceiptInventoryAndGrni(
      { businessId: "biz_1", receiptId: r1.receipt.id, postedById: "user_1" },
      db
    );
    assert.equal(state.batches.size, 2);

    // Second partial receipt on line 1 accumulates into line 1's existing Batch
    const r2 = await service.recordPhysicalReceipt(
      {
        businessId: "biz_1",
        shipmentId: ship.id,
        receiptNumber: "RCP-P2",
        lines: [{ shipmentItemId: l1, acceptedUnits: 6 }],
      },
      db
    );
    await service.postPhysicalReceiptInventoryAndGrni(
      { businessId: "biz_1", receiptId: r2.receipt.id, postedById: "user_1" },
      db
    );
    assert.equal(state.batches.size, 2); // Still 2 Batches total!
    const b1 = Array.from(state.batches.values()).find((b) => b.shipmentItemId === l1);
    const bi1 = Array.from(state.batchItems.values()).find((bi) => bi.batchId === b1.id);
    assert.equal(bi1.quantityPurchased, 10);
    assert.equal(bi1.quantityRemaining, 10);
    assert.equal(bi1.totalCost, "1000.00");
    assert.equal(b1.purchaseCost, "1000.00");
    assert.equal(b1.totalInvestment, "1000.00");
  });

  it("3. Fails closed when cutover gate is closed or PO price is missing, with zero inventory/GL mutations", async () => {
    const { state, db, service } = createStage4B3MockDb({ cutoverActivated: false });
    const ship = await service.createInboundShipment(
      {
        businessId: "biz_1",
        shipmentNumber: "SHP-303",
        status: "IN_TRANSIT",
        items: [
          { lineNumber: 1, productId: "prod_1", expectedUnits: 5, agreedPoUnitCost: "50.00" },
          { lineNumber: 2, productId: "prod_1", expectedUnits: 5 },
        ],
      },
      db
    );

    const rValued = await service.recordPhysicalReceipt(
      {
        businessId: "biz_1",
        shipmentId: ship.id,
        receiptNumber: "RCP-303A",
        lines: [{ shipmentItemId: ship.items[0].id, acceptedUnits: 5 }],
      },
      db
    );
    await assert.rejects(
      () =>
        service.postPhysicalReceiptInventoryAndGrni(
          { businessId: "biz_1", receiptId: rValued.receipt.id, postedById: "user_1" },
          db
        ),
      /ERR_CUTOVER_NOT_APPROVED/
    );
    assert.equal(state.batches.size, 0);
    assert.equal(state.inventoryTxns.length, 0);
    assert.equal(state.journalTxns.size, 0);
    assert.equal(state.shipmentItems.get(ship.items[0].id).inventoryPostedUnits, 0);

    const rBlocked = await service.recordPhysicalReceipt(
      {
        businessId: "biz_1",
        shipmentId: ship.id,
        receiptNumber: "RCP-303B",
        lines: [{ shipmentItemId: ship.items[1].id, acceptedUnits: 5 }],
      },
      db
    );
    await assert.rejects(
      () =>
        service.postPhysicalReceiptInventoryAndGrni(
          { businessId: "biz_1", receiptId: rBlocked.receipt.id, postedById: "user_1" },
          db
        ),
      /RECEIPT_BLOCKED_MISSING_PO_PRICE/
    );
  });

  it("4. Rolls back all Batch/BatchItem/InventoryTransaction/counter mutations atomically if journal or inventory fails", async () => {
    const { state, db, service } = createStage4B3MockDb({ cutoverActivated: true, failJournal: true });
    const ship = await service.createInboundShipment(
      {
        businessId: "biz_1",
        shipmentNumber: "SHP-304",
        status: "IN_TRANSIT",
        items: [{ lineNumber: 1, productId: "prod_1", expectedUnits: 4, agreedPoUnitCost: "75.00" }],
      },
      db
    );
    const { receipt } = await service.recordPhysicalReceipt(
      {
        businessId: "biz_1",
        shipmentId: ship.id,
        receiptNumber: "RCP-304",
        lines: [{ shipmentItemId: ship.items[0].id, acceptedUnits: 4 }],
      },
      db
    );

    await assert.rejects(
      () =>
        service.postPhysicalReceiptInventoryAndGrni(
          { businessId: "biz_1", receiptId: receipt.id, postedById: "user_1" },
          db
        ),
      /SIMULATED_JOURNAL_FAILURE/
    );
    assert.equal(state.batches.size, 0);
    assert.equal(state.batchItems.size, 0);
    assert.equal(state.inventoryTxns.length, 0);
    assert.equal(state.shipmentItems.get(ship.items[0].id).inventoryPostedUnits, 0);
    assert.equal(state.receipts.get(receipt.id).status, "PENDING_VERIFICATION");

    const invFail = createStage4B3MockDb({ cutoverActivated: true, failInventoryTxn: true });
    const ship2 = await invFail.service.createInboundShipment(
      {
        businessId: "biz_1",
        shipmentNumber: "SHP-305",
        status: "IN_TRANSIT",
        items: [{ lineNumber: 1, productId: "prod_1", expectedUnits: 4, agreedPoUnitCost: "75.00" }],
      },
      invFail.db
    );
    const r2 = await invFail.service.recordPhysicalReceipt(
      {
        businessId: "biz_1",
        shipmentId: ship2.id,
        receiptNumber: "RCP-305",
        lines: [{ shipmentItemId: ship2.items[0].id, acceptedUnits: 4 }],
      },
      invFail.db
    );
    await assert.rejects(
      () =>
        invFail.service.postPhysicalReceiptInventoryAndGrni(
          { businessId: "biz_1", receiptId: r2.receipt.id, postedById: "user_1" },
          invFail.db
        ),
      /SIMULATED_INV_TXN_FAILURE/
    );
    assert.equal(invFail.state.batches.size, 0);
    assert.equal(invFail.state.journalTxns.size, 0);
  });

  it("5. Static check: financial-core.ts runInTransaction prevents nested $transaction on active TransactionClient", () => {
    const fcSrc = fs.readFileSync(path.join(REPO_ROOT, "src/lib/services/financial-core.ts"), "utf8");
    assert.ok(fcSrc.includes("async function runInTransaction"));
    assert.ok(fcSrc.includes('typeof client.$transaction !== "function"'));
  });
});
