import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { createShipmentsService } from "../src/lib/services/shipments-core.ts";
import { parseDecimalToPesewasStrict } from "../src/lib/financial/pesewa.ts";
import {
  acquireFailClosedAdvisoryLock,
  acquireInboundShipmentLocks,
  acquireInboundShipmentItemLocks,
  sortDeterministicIds,
} from "../src/lib/inventory/locking.ts";

const {
  createInboundShipment,
  addInboundShipmentLines,
  getInboundShipmentById,
  transitionInboundShipmentStatus,
  recordPhysicalReceipt,
  approveShipmentItemPoPrice,
} = createShipmentsService({
  prisma: null,
  ensureDefaultBusiness: async () => {},
  parseDecimalToPesewasStrict,
  acquireFailClosedAdvisoryLock,
  acquireInboundShipmentLocks,
  acquireInboundShipmentItemLocks,
  sortDeterministicIds,
});

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, "..");

function createMockDb() {
  let idSeq = 1;
  const nextId = (prefix) => `${prefix}_${idSeq++}`;

  const state = {
    products: new Map([
      ["prod_1", { id: "prod_1", businessId: "biz_1", name: "Oud Royale" }],
      ["prod_2", { id: "prod_2", businessId: "biz_1", name: "Amber Noir" }],
      ["prod_other", { id: "prod_other", businessId: "biz_2", name: "Foreign" }],
    ]),
    suppliers: new Map([
      ["sup_1", { id: "sup_1", businessId: "biz_1", name: "Paris House" }],
    ]),
    shipments: new Map(),
    shipmentItems: new Map(),
    receipts: new Map(),
    receiptItems: new Map(),
    lockCalls: [],
  };

  const tx = {
    $queryRaw: async (strings, ...values) => {
      state.lockCalls.push({ sql: strings.join("?"), values });
      return [];
    },
    product: {
      findMany: async ({ where }) => {
        const ids = where.id.in;
        return ids
          .map((id) => state.products.get(id))
          .filter((p) => p && p.businessId === where.businessId);
      },
    },
    supplier: {
      findFirst: async ({ where }) => {
        const s = state.suppliers.get(where.id);
        return s && s.businessId === where.businessId ? s : null;
      },
    },
    inboundShipment: {
      findUnique: async ({ where }) => {
        const key = where.businessId_shipmentNumber;
        for (const s of state.shipments.values()) {
          if (s.businessId === key.businessId && s.shipmentNumber === key.shipmentNumber) {
            return s;
          }
        }
        return null;
      },
      findFirst: async ({ where, include }) => {
        const s = state.shipments.get(where.id);
        if (!s || s.businessId !== where.businessId) return null;
        if (!include) return { ...s };
        const items = Array.from(state.shipmentItems.values()).filter((i) => i.shipmentId === s.id);
        return { ...s, items };
      },
      create: async ({ data }) => {
        const id = nextId("ship");
        const shipment = {
          id,
          businessId: data.businessId,
          shipmentNumber: data.shipmentNumber,
          supplierId: data.supplierId,
          status: data.status,
          expectedTotalUnits: data.expectedTotalUnits,
          physicallyReceivedUnits: 0,
          inventoryPostedUnits: 0,
          isScopeFrozen: false,
          notes: data.notes,
          createdById: data.createdById,
          createdAt: new Date(),
        };
        state.shipments.set(id, shipment);
        const createdItems = [];
        for (const item of data.items.create) {
          const itemId = nextId("sitem");
          const row = {
            id: itemId,
            shipmentId: id,
            ...item,
          };
          state.shipmentItems.set(itemId, row);
          createdItems.push(row);
        }
        return { ...shipment, items: createdItems };
      },
      update: async ({ where, data }) => {
        const s = state.shipments.get(where.id);
        if (data.expectedTotalUnits?.increment) {
          s.expectedTotalUnits += data.expectedTotalUnits.increment;
        }
        if (data.physicallyReceivedUnits?.increment) {
          s.physicallyReceivedUnits += data.physicallyReceivedUnits.increment;
        }
        if (data.status !== undefined) s.status = data.status;
        if (data.isScopeFrozen !== undefined) s.isScopeFrozen = data.isScopeFrozen;
        const items = Array.from(state.shipmentItems.values()).filter((i) => i.shipmentId === s.id);
        return { ...s, items };
      },
    },
    inboundShipmentItem: {
      createMany: async ({ data }) => {
        for (const item of data) {
          const itemId = nextId("sitem");
          state.shipmentItems.set(itemId, { id: itemId, ...item });
        }
        return { count: data.length };
      },
      findMany: async ({ where }) => {
        return where.id.in
          .map((id) => state.shipmentItems.get(id))
          .filter((i) => i && i.shipmentId === where.shipmentId);
      },
      findFirst: async ({ where }) => {
        const i = state.shipmentItems.get(where.id);
        if (!i) return null;
        const s = state.shipments.get(i.shipmentId);
        if (!s || s.businessId !== where.shipment.businessId) return null;
        return { id: i.id, shipmentId: i.shipmentId };
      },
      findUniqueOrThrow: async ({ where }) => {
        const i = state.shipmentItems.get(where.id);
        if (!i) throw new Error("Not found");
        return { ...i };
      },
      update: async ({ where, data }) => {
        const i = state.shipmentItems.get(where.id);
        if (data.physicallyReceivedUnits?.increment) {
          i.physicallyReceivedUnits += data.physicallyReceivedUnits.increment;
        }
        if (data.rejectedUnits?.increment) {
          i.rejectedUnits += data.rejectedUnits.increment;
        }
        if (data.agreedPoUnitCostPesewas !== undefined) i.agreedPoUnitCostPesewas = data.agreedPoUnitCostPesewas;
        if (data.valuationStatus !== undefined) i.valuationStatus = data.valuationStatus;
        if (data.reviewReason !== undefined) i.reviewReason = data.reviewReason;
        if (data.reviewedById !== undefined) i.reviewedById = data.reviewedById;
        if (data.reviewedAt !== undefined) i.reviewedAt = data.reviewedAt;
        return { ...i };
      },
    },
    batchShipmentReceipt: {
      findFirst: async ({ where }) => {
        for (const r of state.receipts.values()) {
          if (r.businessId === where.businessId && r.idempotencyKey === where.idempotencyKey) {
            const items = Array.from(state.receiptItems.values()).filter((ri) => ri.receiptId === r.id);
            return { ...r, items };
          }
        }
        return null;
      },
      create: async ({ data }) => {
        const id = nextId("rcpt");
        const r = {
          id,
          businessId: data.businessId,
          shipmentId: data.shipmentId,
          receiptNumber: data.receiptNumber,
          receiptDate: data.receiptDate,
          status: data.status,
          idempotencyKey: data.idempotencyKey,
          notes: data.notes,
          receivedById: data.receivedById,
        };
        state.receipts.set(id, r);
        const createdLines = [];
        for (const line of data.items.create) {
          const lineId = nextId("ritem");
          const row = { id: lineId, receiptId: id, ...line };
          state.receiptItems.set(lineId, row);
          createdLines.push(row);
        }
        return { ...r, items: createdLines };
      },
      update: async ({ where, data }) => {
        const r = state.receipts.get(where.id);
        if (data.status !== undefined) r.status = data.status;
        return { ...r };
      },
      count: async ({ where }) => {
        return Array.from(state.receipts.values()).filter(
          (r) => r.shipmentId === where.shipmentId
        ).length;
      },
    },
    batchShipmentReceiptItem: {
      findMany: async ({ where }) => {
        return Array.from(state.receiptItems.values()).filter((ri) => {
          const r = state.receipts.get(ri.receiptId);
          return (
            ri.shipmentItemId === where.shipmentItemId &&
            ri.valuationStatus === where.valuationStatus &&
            r &&
            r.status !== "REVERSED"
          );
        });
      },
      update: async ({ where, data }) => {
        const ri = state.receiptItems.get(where.id);
        Object.assign(ri, data);
        return { ...ri };
      },
      count: async ({ where }) => {
        return Array.from(state.receiptItems.values()).filter(
          (ri) => ri.receiptId === where.receiptId && ri.valuationStatus === where.valuationStatus
        ).length;
      },
    },
  };

  return {
    state,
    db: {
      $transaction: async (fn) => await fn(tx),
      inboundShipment: tx.inboundShipment,
    },
  };
}

describe("Phase 2B.4 Stage 4B.2 — Shipment & Physical Receipt Services", () => {
  it("A. Shipment management: creates, allows repeated product across lines, rejects duplicates/frozen/cross-tenant", async () => {
    const { db, state } = createMockDb();

    const shipment = await createInboundShipment(
      {
        businessId: "biz_1",
        shipmentNumber: "SHP-001",
        supplierId: "sup_1",
        status: "IN_TRANSIT",
        items: [
          { lineNumber: 1, productId: "prod_1", expectedUnits: 10, agreedPoUnitCost: "100.00" },
          { lineNumber: 2, productId: "prod_1", expectedUnits: 5, agreedPoUnitCost: "120.00" },
        ],
      },
      db
    );
    assert.equal(shipment.expectedTotalUnits, 15);
    assert.equal(shipment.items.length, 2);
    assert.equal(shipment.items[0].agreedPoUnitCostPesewas, 10000n);
    assert.equal(shipment.items[1].agreedPoUnitCostPesewas, 12000n);

    await assert.rejects(
      () =>
        createInboundShipment(
          {
            businessId: "biz_1",
            shipmentNumber: "SHP-001",
            items: [{ lineNumber: 1, productId: "prod_1", expectedUnits: 1 }],
          },
          db
        ),
      /DUPLICATE_SHIPMENT_NUMBER/
    );

    await assert.rejects(
      () =>
        addInboundShipmentLines(
          {
            businessId: "biz_1",
            shipmentId: shipment.id,
            items: [{ lineNumber: 1, productId: "prod_2", expectedUnits: 2 }],
          },
          db
        ),
      /DUPLICATE_LINE_NUMBER/
    );

    await assert.rejects(
      () =>
        createInboundShipment(
          {
            businessId: "biz_1",
            shipmentNumber: "SHP-002",
            items: [{ lineNumber: 1, productId: "prod_other", expectedUnits: 2 }],
          },
          db
        ),
      /TENANT_PRODUCT_MISMATCH/
    );

    await assert.rejects(() => getInboundShipmentById("biz_2", shipment.id, db), /SHIPMENT_NOT_FOUND/);

    // Frozen shipment guard
    state.shipments.get(shipment.id).isScopeFrozen = true;
    await assert.rejects(
      () =>
        addInboundShipmentLines(
          {
            businessId: "biz_1",
            shipmentId: shipment.id,
            items: [{ lineNumber: 3, productId: "prod_2", expectedUnits: 4 }],
          },
          db
        ),
      /SHIPMENT_SCOPE_FROZEN/
    );
    await assert.rejects(
      () =>
        transitionInboundShipmentStatus(
          { businessId: "biz_1", shipmentId: shipment.id, targetStatus: "CANCELLED" },
          db
        ),
      /SHIPMENT_SCOPE_FROZEN/
    );
  });

  it("B. Physical receipts: partial, mixed accepted/rejected, replacement delivery, over-receipt rejection", async () => {
    const { db, state } = createMockDb();
    const shipment = await createInboundShipment(
      {
        businessId: "biz_1",
        shipmentNumber: "SHP-100",
        status: "IN_TRANSIT",
        items: [{ lineNumber: 1, productId: "prod_1", expectedUnits: 10, agreedPoUnitCost: "50.00" }],
      },
      db
    );
    const lineId = shipment.items[0].id;

    // 1. First delivery: 8 accepted, 2 rejected
    const r1 = await recordPhysicalReceipt(
      {
        businessId: "biz_1",
        shipmentId: shipment.id,
        receiptNumber: "RCP-1",
        idempotencyKey: "idem_1",
        lines: [{ shipmentItemId: lineId, acceptedUnits: 8, rejectedUnits: 2 }],
      },
      db
    );
    assert.equal(r1.idempotentReplay, false);
    assert.equal(r1.receipt.status, "PENDING_VERIFICATION");
    assert.equal(r1.receipt.items[0].valuationStatus, "VALUED_READY_FOR_POSTING");
    assert.equal(r1.receipt.items[0].totalCostPesewas, 40000n);
    assert.equal(state.shipmentItems.get(lineId).physicallyReceivedUnits, 8);
    assert.equal(state.shipmentItems.get(lineId).rejectedUnits, 2);
    assert.equal(state.shipmentItems.get(lineId).inventoryPostedUnits, 0);
    assert.equal(state.shipments.get(shipment.id).status, "PARTIALLY_RECEIVED");

    // 2. Replacement delivery: 2 accepted, 0 rejected
    const r2 = await recordPhysicalReceipt(
      {
        businessId: "biz_1",
        shipmentId: shipment.id,
        receiptNumber: "RCP-2",
        idempotencyKey: "idem_2",
        lines: [{ shipmentItemId: lineId, acceptedUnits: 2, rejectedUnits: 0 }],
      },
      db
    );
    assert.equal(r2.receipt.items[0].totalCostPesewas, 10000n);
    assert.equal(state.shipmentItems.get(lineId).physicallyReceivedUnits, 10);
    assert.equal(state.shipmentItems.get(lineId).rejectedUnits, 2);
    assert.equal(state.shipmentItems.get(lineId).inventoryPostedUnits, 0);
    assert.equal(state.shipments.get(shipment.id).status, "FULLY_RECEIVED");

    // 3. Over-receipt rejected
    await assert.rejects(
      () =>
        recordPhysicalReceipt(
          {
            businessId: "biz_1",
            shipmentId: shipment.id,
            receiptNumber: "RCP-3",
            lines: [{ shipmentItemId: lineId, acceptedUnits: 1 }],
          },
          db
        ),
      /ERR_OVER_RECEIPT/
    );
  });

  it("C. Idempotency: same key + same payload replays; conflicting payload rejects", async () => {
    const { db, state } = createMockDb();
    const shipment = await createInboundShipment(
      {
        businessId: "biz_1",
        shipmentNumber: "SHP-200",
        status: "IN_TRANSIT",
        items: [{ lineNumber: 1, productId: "prod_1", expectedUnits: 10, agreedPoUnitCost: "25.00" }],
      },
      db
    );
    const lineId = shipment.items[0].id;

    const first = await recordPhysicalReceipt(
      {
        businessId: "biz_1",
        shipmentId: shipment.id,
        receiptNumber: "RCP-200",
        idempotencyKey: "key_abc",
        lines: [{ shipmentItemId: lineId, acceptedUnits: 4, rejectedUnits: 1 }],
      },
      db
    );
    assert.equal(first.idempotentReplay, false);

    const replay = await recordPhysicalReceipt(
      {
        businessId: "biz_1",
        shipmentId: shipment.id,
        receiptNumber: "RCP-200",
        idempotencyKey: "key_abc",
        lines: [{ shipmentItemId: lineId, acceptedUnits: 4, rejectedUnits: 1 }],
      },
      db
    );
    assert.equal(replay.idempotentReplay, true);
    assert.equal(state.shipmentItems.get(lineId).physicallyReceivedUnits, 4);

    await assert.rejects(
      () =>
        recordPhysicalReceipt(
          {
            businessId: "biz_1",
            shipmentId: shipment.id,
            receiptNumber: "RCP-200-CONFLICT",
            idempotencyKey: "key_abc",
            lines: [{ shipmentItemId: lineId, acceptedUnits: 5, rejectedUnits: 1 }],
          },
          db
        ),
      /IDEMPOTENCY_CONFLICT/
    );
  });

  it("D. Missing PO price: blocks valuation, records physical units, releases on manual approval without creating inventory/GL", async () => {
    const { db, state } = createMockDb();
    const shipment = await createInboundShipment(
      {
        businessId: "biz_1",
        shipmentNumber: "SHP-300",
        status: "IN_TRANSIT",
        items: [{ lineNumber: 1, productId: "prod_1", expectedUnits: 6 }],
      },
      db
    );
    const lineId = shipment.items[0].id;
    assert.equal(shipment.items[0].valuationStatus, "MISSING_PO_PRICE");

    const r = await recordPhysicalReceipt(
      {
        businessId: "biz_1",
        shipmentId: shipment.id,
        receiptNumber: "RCP-300",
        lines: [{ shipmentItemId: lineId, acceptedUnits: 6, rejectedUnits: 0 }],
      },
      db
    );
    assert.equal(r.receipt.status, "MANUAL_REVIEW_REQUIRED");
    assert.equal(r.receipt.items[0].valuationStatus, "BLOCKED_MISSING_PO_PRICE");
    assert.equal(r.receipt.items[0].totalCostPesewas, null);
    assert.equal(r.receipt.items[0].batchId, null);
    assert.equal(r.receipt.items[0].batchItemId, null);
    assert.equal(state.shipmentItems.get(lineId).physicallyReceivedUnits, 6);
    assert.equal(state.shipmentItems.get(lineId).inventoryPostedUnits, 0);

    await assert.rejects(
      () =>
        approveShipmentItemPoPrice(
          {
            businessId: "biz_1",
            shipmentItemId: lineId,
            agreedPoUnitCost: "0.00",
            reviewerId: "user_owner",
            reviewReason: "PO verified",
          },
          db
        ),
      /INVALID_PO_UNIT_COST/
    );

    const approved = await approveShipmentItemPoPrice(
      {
        businessId: "biz_1",
        shipmentItemId: lineId,
        agreedPoUnitCost: "85.50",
        reviewerId: "user_owner",
        reviewReason: "Verified PO #PO-99",
      },
      db
    );
    assert.equal(approved.valuationStatus, "APPROVED_FOR_POSTING");
    assert.equal(approved.agreedPoUnitCostPesewas, 8550n);
    assert.equal(approved.reviewedById, "user_owner");
    assert.equal(state.receiptItems.get(r.receipt.items[0].id).valuationStatus, "VALUED_READY_FOR_POSTING");
    assert.equal(state.receiptItems.get(r.receipt.items[0].id).totalCostPesewas, 51300n);
    assert.equal(state.receipts.get(r.receipt.id).status, "PENDING_VERIFICATION");
    assert.equal(state.shipmentItems.get(lineId).inventoryPostedUnits, 0);
  });

  it("E. Boundary check: Stage 4B.2 methods in shipments-core.ts contain zero Batch, BatchItem, InventoryTransaction, or JournalTransaction mutations", () => {
    const fullSrc = fs.readFileSync(path.join(REPO_ROOT, "src/lib/services/shipments-core.ts"), "utf8");
    const stage4B2Src = fullSrc.split("// D. STAGE 4B.3: INVENTORY & GRNI POSTING")[0];
    assert.ok(!stage4B2Src.includes(".batch.create("));
    assert.ok(!stage4B2Src.includes(".batchItem.create("));
    assert.ok(!stage4B2Src.includes(".inventoryTransaction.create("));
    assert.ok(!stage4B2Src.includes("createJournalTransaction("));
  });

  it("F. Scope freezing & idempotency edge cases: partial/rejected/missing-price freeze, line addition before/after, rejected-qty conflict, reordered lines", async () => {
    const { db, state } = createMockDb();

    // 1. Adding line BEFORE any receipt succeeds
    const s1 = await createInboundShipment(
      {
        businessId: "biz_1",
        shipmentNumber: "SHP-F1",
        status: "IN_TRANSIT",
        items: [{ lineNumber: 1, productId: "prod_1", expectedUnits: 10, agreedPoUnitCost: "50.00" }],
      },
      db
    );
    const s1Updated = await addInboundShipmentLines(
      {
        businessId: "biz_1",
        shipmentId: s1.id,
        items: [{ lineNumber: 2, productId: "prod_2", expectedUnits: 5, agreedPoUnitCost: "60.00" }],
      },
      db
    );
    assert.equal(s1Updated.expectedTotalUnits, 15);
    assert.equal(s1Updated.isScopeFrozen, false);

    // 2. Partial receipt automatically freezes scope & blocks addInboundShipmentLines
    await recordPhysicalReceipt(
      {
        businessId: "biz_1",
        shipmentId: s1.id,
        receiptNumber: "RCP-F1",
        idempotencyKey: "idem_f1",
        lines: [
          { shipmentItemId: s1Updated.items[0].id, acceptedUnits: 4, rejectedUnits: 0 },
          { shipmentItemId: s1Updated.items[1].id, acceptedUnits: 2, rejectedUnits: 1 },
        ],
      },
      db
    );
    assert.equal(state.shipments.get(s1.id).isScopeFrozen, true);

    await assert.rejects(
      () =>
        addInboundShipmentLines(
          {
            businessId: "biz_1",
            shipmentId: s1.id,
            items: [{ lineNumber: 3, productId: "prod_1", expectedUnits: 1 }],
          },
          db
        ),
      /SHIPMENT_SCOPE_FROZEN/
    );

    // 3. Reordering identical receipt lines does NOT cause an idempotency conflict
    const reorderedReplay = await recordPhysicalReceipt(
      {
        businessId: "biz_1",
        shipmentId: s1.id,
        receiptNumber: "RCP-F1-RETRY",
        idempotencyKey: "idem_f1",
        lines: [
          { shipmentItemId: s1Updated.items[1].id, acceptedUnits: 2, rejectedUnits: 1 },
          { shipmentItemId: s1Updated.items[0].id, acceptedUnits: 4, rejectedUnits: 0 },
        ],
      },
      db
    );
    assert.equal(reorderedReplay.idempotentReplay, true);

    // 4. Reusing idempotency key with changed rejectedUnits returns IDEMPOTENCY_CONFLICT
    await assert.rejects(
      () =>
        recordPhysicalReceipt(
          {
            businessId: "biz_1",
            shipmentId: s1.id,
            receiptNumber: "RCP-F1-CONFLICT",
            idempotencyKey: "idem_f1",
            lines: [
              { shipmentItemId: s1Updated.items[0].id, acceptedUnits: 4, rejectedUnits: 0 },
              { shipmentItemId: s1Updated.items[1].id, acceptedUnits: 2, rejectedUnits: 9 },
            ],
          },
          db
        ),
      /IDEMPOTENCY_CONFLICT/
    );

    // 5. Rejected-only receipt automatically freezes scope & blocks line addition
    const s2 = await createInboundShipment(
      {
        businessId: "biz_1",
        shipmentNumber: "SHP-F2",
        status: "IN_TRANSIT",
        items: [{ lineNumber: 1, productId: "prod_1", expectedUnits: 5, agreedPoUnitCost: "40.00" }],
      },
      db
    );
    await recordPhysicalReceipt(
      {
        businessId: "biz_1",
        shipmentId: s2.id,
        receiptNumber: "RCP-F2",
        lines: [{ shipmentItemId: s2.items[0].id, acceptedUnits: 0, rejectedUnits: 5 }],
      },
      db
    );
    assert.equal(state.shipments.get(s2.id).isScopeFrozen, true);
    await assert.rejects(
      () =>
        addInboundShipmentLines(
          {
            businessId: "biz_1",
            shipmentId: s2.id,
            items: [{ lineNumber: 2, productId: "prod_2", expectedUnits: 2 }],
          },
          db
        ),
      /SHIPMENT_SCOPE_FROZEN/
    );

    // 6. Missing-price receipt automatically freezes scope
    const s3 = await createInboundShipment(
      {
        businessId: "biz_1",
        shipmentNumber: "SHP-F3",
        status: "IN_TRANSIT",
        items: [{ lineNumber: 1, productId: "prod_1", expectedUnits: 3 }],
      },
      db
    );
    await recordPhysicalReceipt(
      {
        businessId: "biz_1",
        shipmentId: s3.id,
        receiptNumber: "RCP-F3",
        lines: [{ shipmentItemId: s3.items[0].id, acceptedUnits: 3, rejectedUnits: 0 }],
      },
      db
    );
    assert.equal(state.shipments.get(s3.id).isScopeFrozen, true);
  });
});
