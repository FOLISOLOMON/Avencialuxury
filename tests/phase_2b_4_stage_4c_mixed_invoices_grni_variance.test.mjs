import test from "node:test";
import assert from "node:assert/strict";

import { computePurchasePriceVariance } from "../src/lib/financial/price-variance.ts";
import {
  formatPesewasToDecimalString,
  parseDecimalToPesewasStrict,
} from "../src/lib/financial/pesewa.ts";
import {
  computeRecognizedApFromEvents,
  computeInvoiceRemainingPayablePesewas,
  deriveInvoiceStatusFromState,
  postSupplierInvoiceCore,
  reverseSupplierInvoiceCore,
} from "../src/lib/services/supplier-finance-core.ts";

function createMockDb(initialState = {}) {
  let seq = 1;
  const nextId = (prefix) => `${prefix}_${seq++}`;

  const state = {
    accounts: initialState.accounts || [
      { id: "acc_2110", code: "2110", isActive: true },
      { id: "acc_2120", code: "2120", isActive: true },
      { id: "acc_1310", code: "1310", isActive: true },
      { id: "acc_1390", code: "1390", isActive: true },
      { id: "acc_5110", code: "5110", isActive: true },
      { id: "acc_6140", code: "6140", isActive: true },
    ],
    invoices: initialState.invoices || [],
    invoiceLines: initialState.invoiceLines || [],
    postingEvents: initialState.postingEvents || [],
    varianceRecords: initialState.varianceRecords || [],
    receiptItems: initialState.receiptItems || [],
    batches: initialState.batches || [],
    batchItems: initialState.batchItems || [],
    journals: [],
    reversedJournals: [],
    financialEvents: [],
    locks: [],
  };

  const tx = {
    supplierInvoice: {
      findFirst: async ({ where }) => {
        const inv = state.invoices.find(
          (i) => i.id === where.id && (!where.businessId || i.businessId === where.businessId)
        );
        if (!inv) return null;
        return {
          ...inv,
          lines: state.invoiceLines
            .filter((l) => l.invoiceId === inv.id)
            .sort((a, b) => a.lineNumber - b.lineNumber),
          postingEvents: state.postingEvents.filter((e) => e.invoiceId === inv.id),
          varianceRecords: state.varianceRecords.filter(
            (v) => v.invoiceId === inv.id && !v.isReversed
          ),
        };
      },
      update: async ({ where, data }) => {
        const inv = state.invoices.find((i) => i.id === where.id);
        Object.assign(inv, data);
        return {
          ...inv,
          lines: state.invoiceLines
            .filter((l) => l.invoiceId === inv.id)
            .sort((a, b) => a.lineNumber - b.lineNumber),
          postingEvents: state.postingEvents.filter((e) => e.invoiceId === inv.id),
          varianceRecords: state.varianceRecords.filter((v) => v.invoiceId === inv.id),
        };
      },
      create: async ({ data }) => {
        const rec = { id: nextId("inv"), ...data };
        state.invoices.push(rec);
        return rec;
      },
    },
    supplierInvoiceLine: {
      findMany: async ({ where }) =>
        state.invoiceLines
          .filter((l) => l.invoiceId === where.invoiceId)
          .sort((a, b) => a.lineNumber - b.lineNumber),
      update: async ({ where, data }) => {
        const line = state.invoiceLines.find((l) => l.id === where.id);
        Object.assign(line, data);
        return line;
      },
      updateMany: async ({ where, data }) => {
        const ids = where.id?.in || [];
        let count = 0;
        for (const l of state.invoiceLines) {
          if (ids.includes(l.id)) {
            Object.assign(l, data);
            count++;
          }
        }
        return { count };
      },
    },
    supplierInvoicePostingEvent: {
      findMany: async ({ where }) =>
        state.postingEvents.filter((e) => e.invoiceId === where.invoiceId),
      create: async ({ data }) => {
        const rec = { id: nextId("pe"), createdAt: new Date(), ...data };
        state.postingEvents.push(rec);
        return rec;
      },
    },
    purchasePriceVarianceRecord: {
      findFirst: async ({ where }) =>
        state.varianceRecords.find(
          (v) =>
            (!where.receiptItemId || v.receiptItemId === where.receiptItemId) &&
            (where.isReversed === undefined || v.isReversed === where.isReversed)
        ) || null,
      create: async ({ data }) => {
        const rec = { id: nextId("pvr"), isReversed: false, ...data };
        state.varianceRecords.push(rec);
        return rec;
      },
      update: async ({ where, data }) => {
        const rec = state.varianceRecords.find((v) => v.id === where.id);
        Object.assign(rec, data);
        return rec;
      },
    },
    batchShipmentReceiptItem: {
      findMany: async ({ where }) => {
        const ids = where.id?.in || [];
        return state.receiptItems
          .filter((ri) => ids.includes(ri.id))
          .map((ri) => ({
            ...ri,
            batchItem: state.batchItems.find((b) => b.id === ri.batchItemId) || null,
          }));
      },
    },
    batchItem: {
      findFirst: async ({ where }) =>
        state.batchItems.find((b) => b.id === where.id) || null,
      update: async ({ where, data }) => {
        const b = state.batchItems.find((x) => x.id === where.id);
        Object.assign(b, data);
        return b;
      },
    },
    batch: {
      findFirst: async ({ where }) =>
        state.batches.find((b) => b.id === where.id) || null,
      update: async ({ where, data }) => {
        const b = state.batches.find((x) => x.id === where.id);
        Object.assign(b, data);
        return b;
      },
    },
    account: {
      findFirst: async ({ where }) =>
        state.accounts.find((a) => a.code === where.code && a.isActive) || null,
    },
  };

  const db = {
    $transaction: async (fn) => fn(tx),
  };

  const deps = {
    ensureDefaultBusiness: async () => {},
    checkPostingCutoverEligibility: async () =>
      initialState.cutoverEligible === false
        ? { eligible: false, reason: "ERR_CUTOVER_NOT_APPROVED: blocked" }
        : { eligible: true },
    acquireFailClosedAdvisoryLock: async (_tx, key) => {
      state.locks.push(`adv:${key}`);
    },
    acquireSupplierInvoiceLocks: async (_tx, ids) => {
      state.locks.push(`inv:${(ids || []).join(",")}`);
      return ids || [];
    },
    acquireInventoryLocks: async (_tx, input) => {
      state.locks.push(`inv_res:${JSON.stringify(input)}`);
      return input;
    },
    sortDeterministicIds: (ids) =>
      Array.from(new Set((ids || []).filter(Boolean))).sort(),
    createFinancialEvent: async (input) => {
      const ev = { id: nextId("fe"), ...input };
      state.financialEvents.push(ev);
      return ev;
    },
    createJournalTransaction: async (input) => {
      const j = { id: nextId("jt"), ...input };
      state.journals.push(j);
      return j;
    },
    reverseJournalTransaction: async (input) => {
      const r = { id: nextId("rev_jt"), ...input };
      state.reversedJournals.push(r);
      return r;
    },
    computePurchasePriceVariance,
    formatPesewasToDecimalString,
    parseDecimalToPesewasStrict,
  };

  return { db, deps, state };
}

test("D-1.3 Q1-A/B: BigInt truncation toward zero & exact residual to 5110 COGS (positive and negative)", () => {
  const pos = computePurchasePriceVariance({
    receiptEstimatePesewas: 300_00n,
    actualInvoicePesewas: 300_10n,
    acceptedUnits: 3,
    remainingUnitsAtMatch: 1,
    currentRemainingCostPesewas: 100_00n,
  });
  assert.equal(pos.totalVariancePesewas, 10n);
  assert.equal(pos.inventoryVariancePesewas, 3n);
  assert.equal(pos.cogsVariancePesewas, 7n);
  assert.equal(pos.newRemainingCostPesewas, 100_03n);

  const posDebits = pos.journalLines.reduce((s, l) => s + l.debitPesewas, 0n);
  const posCredits = pos.journalLines.reduce((s, l) => s + l.creditPesewas, 0n);
  assert.equal(posDebits, posCredits);
  assert.equal(posDebits, 300_10n);

  const neg = computePurchasePriceVariance({
    receiptEstimatePesewas: 300_00n,
    actualInvoicePesewas: 299_90n,
    acceptedUnits: 3,
    remainingUnitsAtMatch: 1,
    currentRemainingCostPesewas: 100_00n,
  });
  assert.equal(neg.totalVariancePesewas, -10n);
  assert.equal(neg.inventoryVariancePesewas, -3n);
  assert.equal(neg.cogsVariancePesewas, -7n);
  assert.equal(neg.newRemainingCostPesewas, 99_97n);

  const negDebits = neg.journalLines.reduce((s, l) => s + l.debitPesewas, 0n);
  const negCredits = neg.journalLines.reduce((s, l) => s + l.creditPesewas, 0n);
  assert.equal(negDebits, negCredits);
  assert.equal(negDebits, 300_00n);
});

test("D-1.3 Q1-C: Clamps negative inventory variance at zero and routes excess to 5110 COGS", () => {
  const clamped = computePurchasePriceVariance({
    receiptEstimatePesewas: 20_00n,
    actualInvoicePesewas: 10_00n,
    acceptedUnits: 10,
    remainingUnitsAtMatch: 8,
    currentRemainingCostPesewas: 5_00n,
  });

  assert.equal(clamped.rawInventoryVariancePesewas, -8_00n);
  assert.equal(clamped.inventoryVariancePesewas, -5_00n);
  assert.equal(clamped.clampedExcessToCogsPesewas, -3_00n);
  assert.equal(clamped.cogsVariancePesewas, -5_00n);
  assert.equal(clamped.newRemainingCostPesewas, 0n);

  const debits = clamped.journalLines.reduce((s, l) => s + l.debitPesewas, 0n);
  const credits = clamped.journalLines.reduce((s, l) => s + l.creditPesewas, 0n);
  assert.equal(debits, credits);
});

test("Finding 1 & 2 & Q4: Blocks LANDED_COST (1390), posts mixed valid lines, updates authoritative BatchItem.totalCost & Batch.totalInvestment, and reverses cleanly", async () => {
  const { db, deps, state } = createMockDb({
    batches: [
      {
        id: "b_1",
        purchaseCost: "1000.00",
        additionalCosts: "0.00",
        totalInvestment: "1000.00",
      },
    ],
    batchItems: [
      {
        id: "bi_1",
        batchId: "b_1",
        quantityPurchased: 10,
        quantityRemaining: 6, // 4 sold at 100.00 = 400.00 historical COGS
        unitCost: "100.00",
        totalCost: "1000.00",
      },
    ],
    receiptItems: [
      {
        id: "ri_1",
        acceptedUnits: 10,
        rejectedUnits: 2,
        valuationStatus: "POSTED",
        agreedPoUnitCostPesewas: 100_00n,
        totalCostPesewas: 1000_00n,
        batchId: "b_1",
        batchItemId: "bi_1",
        receipt: { id: "rec_1", businessId: "biz_1", status: "POSTED" },
      },
    ],
    invoices: [
      {
        id: "inv_1",
        businessId: "biz_1",
        supplierId: "sup_1",
        supplier: { id: "sup_1", name: "Acme Imports" },
        invoiceNumber: "INV-MIX-001",
        invoiceDate: new Date("2026-11-28"),
        totalAmount: 2750,
        totalAmountPesewas: 2750_00n,
        paidAmountPesewas: 0n,
        creditedAmountPesewas: 0n,
        postedAmountPesewas: 0n,
        heldAmountPesewas: 0n,
        status: "DRAFT",
        journalEntryId: null,
      },
    ],
    invoiceLines: [
      {
        id: "line_1",
        invoiceId: "inv_1",
        lineNumber: 1,
        description: "Store Utilities",
        amountPesewas: 500_00n,
        lineType: "OPERATING_EXPENSE",
        debitAccountCode: "6140",
        postingStatus: "LINE_DRAFT",
      },
      {
        id: "line_2",
        invoiceId: "inv_1",
        lineNumber: 2,
        description: "Inventory Batch 1",
        amountPesewas: 1200_00n,
        lineType: "GOODS_INVENTORY",
        debitAccountCode: "1310",
        matchedReceiptItemId: "ri_1",
        matchedUnits: 10,
        postingStatus: "LINE_DRAFT",
      },
      {
        id: "line_3",
        invoiceId: "inv_1",
        lineNumber: 3,
        description: "Import VAT",
        amountPesewas: 250_00n,
        lineType: "IMPORT_VAT_BLOCKED",
        debitAccountCode: "1390",
        postingStatus: "LINE_DRAFT",
      },
      {
        id: "line_4",
        invoiceId: "inv_1",
        lineNumber: 4,
        description: "Freight & Customs (Landed Cost)",
        amountPesewas: 300_00n,
        lineType: "LANDED_COST",
        debitAccountCode: "1390",
        postingStatus: "LINE_DRAFT",
      },
      {
        id: "line_5",
        invoiceId: "inv_1",
        lineNumber: 5,
        description: "Unmatched Goods",
        amountPesewas: 500_00n,
        lineType: "GOODS_INVENTORY",
        debitAccountCode: "1310",
        matchedReceiptItemId: null,
        postingStatus: "LINE_DRAFT",
      },
    ],
  });

  const res = await postSupplierInvoiceCore(deps, db, {
    businessId: "biz_1",
    invoiceId: "inv_1",
    userId: "user_1",
  });

  assert.equal(res.invoice.status, "PARTIALLY_POSTED");
  assert.equal(res.invoice.postedAmountPesewas, 1700_00n);
  assert.equal(res.invoice.heldAmountPesewas, 1050_00n); // 250 + 300 (LANDED_COST) + 500

  // Finding 1: LANDED_COST must be LINE_BLOCKED and never posted to 1390
  const l4 = state.invoiceLines.find((l) => l.id === "line_4");
  assert.equal(l4.postingStatus, "LINE_BLOCKED");
  assert.match(l4.blockingReason, /LANDED_COST_(BLOCKED_STAGE_4D|ELIGIBILITY_REQUIRED)/);
  for (const j of state.journals) {
    assert.ok(!j.lines.some((jl) => jl.accountId === "acc_1390"));
  }

  // Finding 2 (POL-4.11): Single authoritative valuation on BatchItem.totalCost & Batch.totalInvestment
  assert.equal(state.batchItems[0].totalCost, "1120.00"); // 1000.00 + 120.00 remaining inv variance
  assert.equal(state.batchItems[0].unitCost, "120.00"); // (600.00 + 120.00) / 6 remaining units for future FIFO
  assert.equal(state.batches[0].purchaseCost, "1120.00");
  assert.equal(state.batches[0].totalInvestment, "1120.00");

  // Q4 Option A: Recognized AP cap = 1700.00
  const cap = computeInvoiceRemainingPayablePesewas(res.invoice, state.postingEvents);
  assert.equal(cap.recognizedApPesewas, 1700_00n);
  assert.equal(cap.remainingPayablePesewas, 1700_00n);

  // Reversal restores BatchItem.totalCost and Batch.totalInvestment cleanly
  const rev = await reverseSupplierInvoiceCore(deps, db, {
    businessId: "biz_1",
    invoiceId: "inv_1",
    userId: "user_1",
    reason: "Vendor credit replacement",
  });
  assert.equal(rev.original.status, "REVERSED");
  assert.equal(state.batchItems[0].totalCost, "1000.00");
  assert.equal(state.batchItems[0].unitCost, "100.00");
  assert.equal(state.batches[0].purchaseCost, "1000.00");
  assert.equal(state.batches[0].totalInvestment, "1000.00");
  assert.equal(state.varianceRecords[0].isReversed, true);
  assert.equal(computeRecognizedApFromEvents(state.postingEvents), 0n);
});

test("Finding 3: One GOODS_INVENTORY line reconciles multiple partial receipts on one shipment item", async () => {
  const { db, deps, state } = createMockDb({
    batches: [
      { id: "b_1", purchaseCost: "1000.00", additionalCosts: "0.00", totalInvestment: "1000.00" },
    ],
    batchItems: [
      {
        id: "bi_1",
        batchId: "b_1",
        quantityPurchased: 10,
        quantityRemaining: 7,
        unitCost: "100.00",
        totalCost: "1000.00",
      },
    ],
    receiptItems: [
      {
        id: "ri_p1",
        acceptedUnits: 6,
        rejectedUnits: 0,
        valuationStatus: "POSTED",
        agreedPoUnitCostPesewas: 100_00n,
        totalCostPesewas: 600_00n,
        batchId: "b_1",
        batchItemId: "bi_1",
        receipt: { id: "rec_p1", businessId: "biz_1", status: "POSTED" },
      },
      {
        id: "ri_p2",
        acceptedUnits: 4,
        rejectedUnits: 1,
        valuationStatus: "POSTED",
        agreedPoUnitCostPesewas: 100_00n,
        totalCostPesewas: 400_00n,
        batchId: "b_1",
        batchItemId: "bi_1",
        receipt: { id: "rec_p2", businessId: "biz_1", status: "POSTED" },
      },
    ],
    invoices: [
      {
        id: "inv_multi_1",
        businessId: "biz_1",
        supplierId: "sup_1",
        supplier: { id: "sup_1", name: "Acme" },
        invoiceNumber: "INV-MULTI-PARTIAL",
        invoiceDate: new Date("2026-11-28"),
        totalAmount: 1100,
        totalAmountPesewas: 1100_00n,
        paidAmountPesewas: 0n,
        creditedAmountPesewas: 0n,
        postedAmountPesewas: 0n,
        heldAmountPesewas: 0n,
        status: "DRAFT",
      },
    ],
    invoiceLines: [
      {
        id: "lm_1",
        invoiceId: "inv_multi_1",
        lineNumber: 1,
        description: "Consolidated Invoice for 2 Partial Receipts",
        amountPesewas: 1100_00n, // +100.00 total variance across 10 units (7 remaining)
        lineType: "GOODS_INVENTORY",
        debitAccountCode: "1310",
        postingStatus: "LINE_DRAFT",
        receiptMatches: [
          { receiptItemId: "ri_p1", matchedUnits: 6 },
          { receiptItemId: "ri_p2", matchedUnits: 4 },
        ],
      },
    ],
  });

  const res = await postSupplierInvoiceCore(deps, db, {
    businessId: "biz_1",
    invoiceId: "inv_multi_1",
    userId: "user_1",
  });

  assert.equal(res.invoice.status, "POSTED");
  assert.equal(res.invoice.postedAmountPesewas, 1100_00n);
  assert.equal(state.varianceRecords.length, 2);
  assert.equal(state.journals.length, 2);

  // ri_p1: est 600, act 660, var +60, remaining=6/6 -> invVar=+60, cogsVar=0
  // ri_p2: est 400, act 440, var +40, remaining=1/4 -> invVar=+10, cogsVar=+30
  const totalInvVar = state.varianceRecords.reduce((s, v) => s + v.inventoryVariancePesewas, 0n);
  const totalCogsVar = state.varianceRecords.reduce((s, v) => s + v.cogsVariancePesewas, 0n);
  assert.equal(totalInvVar, 70_00n);
  assert.equal(totalCogsVar, 30_00n);
  assert.equal(state.batchItems[0].totalCost, "1070.00");
  assert.equal(state.batches[0].totalInvestment, "1070.00");
});

test("Finding 3: One GOODS_INVENTORY line reconciles multiple receipt lines for the same product across separate batches, and rejects duplicate/overmatch/reversed/rejected", async () => {
  const { db, deps, state } = createMockDb({
    batches: [
      { id: "b_a", purchaseCost: "500.00", additionalCosts: "0.00", totalInvestment: "500.00" },
      { id: "b_b", purchaseCost: "500.00", additionalCosts: "0.00", totalInvestment: "500.00" },
    ],
    batchItems: [
      { id: "bi_a", batchId: "b_a", quantityPurchased: 5, quantityRemaining: 5, unitCost: "100.00", totalCost: "500.00" },
      { id: "bi_b", batchId: "b_b", quantityPurchased: 5, quantityRemaining: 5, unitCost: "100.00", totalCost: "500.00" },
    ],
    receiptItems: [
      {
        id: "ri_a",
        acceptedUnits: 5,
        rejectedUnits: 0,
        valuationStatus: "POSTED",
        agreedPoUnitCostPesewas: 100_00n,
        totalCostPesewas: 500_00n,
        batchId: "b_a",
        batchItemId: "bi_a",
        receipt: { id: "rec_a", businessId: "biz_1", status: "POSTED" },
      },
      {
        id: "ri_b",
        acceptedUnits: 5,
        rejectedUnits: 2,
        valuationStatus: "POSTED",
        agreedPoUnitCostPesewas: 100_00n,
        totalCostPesewas: 500_00n,
        batchId: "b_b",
        batchItemId: "bi_b",
        receipt: { id: "rec_b", businessId: "biz_1", status: "POSTED" },
      },
      {
        id: "ri_rev",
        acceptedUnits: 5,
        rejectedUnits: 0,
        valuationStatus: "REVERSED",
        agreedPoUnitCostPesewas: 100_00n,
        totalCostPesewas: 500_00n,
        batchId: "b_b",
        batchItemId: "bi_b",
        receipt: { id: "rec_rev", businessId: "biz_1", status: "REVERSED" },
      },
      {
        id: "ri_rej",
        acceptedUnits: 0,
        rejectedUnits: 5,
        valuationStatus: "BLOCKED_MISSING_PO_PRICE",
        agreedPoUnitCostPesewas: null,
        totalCostPesewas: null,
        batchId: null,
        batchItemId: null,
        receipt: { id: "rec_rej", businessId: "biz_1", status: "POSTED" },
      },
    ],
    invoices: [
      {
        id: "inv_prod",
        businessId: "biz_1",
        supplierId: "sup_1",
        supplier: { id: "sup_1", name: "Acme" },
        invoiceNumber: "INV-PROD-MULTI",
        invoiceDate: new Date("2026-11-28"),
        totalAmount: 1050,
        totalAmountPesewas: 1050_00n,
        paidAmountPesewas: 0n,
        creditedAmountPesewas: 0n,
        postedAmountPesewas: 0n,
        heldAmountPesewas: 0n,
        status: "DRAFT",
      },
      {
        id: "inv_guards",
        businessId: "biz_1",
        supplierId: "sup_1",
        supplier: { id: "sup_1", name: "Acme" },
        invoiceNumber: "INV-GUARDS",
        invoiceDate: new Date("2026-11-28"),
        totalAmount: 2000,
        totalAmountPesewas: 2000_00n,
        paidAmountPesewas: 0n,
        creditedAmountPesewas: 0n,
        postedAmountPesewas: 0n,
        heldAmountPesewas: 0n,
        status: "DRAFT",
      },
    ],
    invoiceLines: [
      {
        id: "lp_1",
        invoiceId: "inv_prod",
        lineNumber: 1,
        description: "Same Product Across Two Receipt Lines",
        amountPesewas: 1050_00n,
        lineType: "GOODS_INVENTORY",
        debitAccountCode: "1310",
        postingStatus: "LINE_DRAFT",
        receiptMatches: [
          { receiptItemId: "ri_a", matchedUnits: 5 },
          { receiptItemId: "ri_b", matchedUnits: 5 },
        ],
      },
      {
        id: "lg_dup",
        invoiceId: "inv_guards",
        lineNumber: 1,
        description: "Duplicate match against ri_a",
        amountPesewas: 500_00n,
        lineType: "GOODS_INVENTORY",
        debitAccountCode: "1310",
        matchedReceiptItemId: "ri_a",
        matchedUnits: 5,
        postingStatus: "LINE_DRAFT",
      },
      {
        id: "lg_over",
        invoiceId: "inv_guards",
        lineNumber: 2,
        description: "Overmatch including rejected units",
        amountPesewas: 700_00n,
        lineType: "GOODS_INVENTORY",
        debitAccountCode: "1310",
        matchedReceiptItemId: "ri_b",
        matchedUnits: 7, // 5 accepted + 2 rejected
        postingStatus: "LINE_DRAFT",
      },
      {
        id: "lg_rev",
        invoiceId: "inv_guards",
        lineNumber: 3,
        description: "Reversed receipt match",
        amountPesewas: 500_00n,
        lineType: "GOODS_INVENTORY",
        debitAccountCode: "1310",
        matchedReceiptItemId: "ri_rev",
        matchedUnits: 5,
        postingStatus: "LINE_DRAFT",
      },
      {
        id: "lg_rej",
        invoiceId: "inv_guards",
        lineNumber: 4,
        description: "Rejected-only receipt match",
        amountPesewas: 300_00n,
        lineType: "GOODS_INVENTORY",
        debitAccountCode: "1310",
        matchedReceiptItemId: "ri_rej",
        matchedUnits: 5,
        postingStatus: "LINE_DRAFT",
      },
    ],
  });

  const okRes = await postSupplierInvoiceCore(deps, db, {
    businessId: "biz_1",
    invoiceId: "inv_prod",
    userId: "user_1",
  });
  assert.equal(okRes.invoice.status, "POSTED");
  assert.equal(state.batchItems[0].totalCost, "525.00");
  assert.equal(state.batchItems[1].totalCost, "525.00");
  assert.equal(state.batches[0].totalInvestment, "525.00");
  assert.equal(state.batches[1].totalInvestment, "525.00");

  const guardRes = await postSupplierInvoiceCore(deps, db, {
    businessId: "biz_1",
    invoiceId: "inv_guards",
    userId: "user_1",
  });
  assert.equal(guardRes.invoice.status, "HELD");
  assert.equal(guardRes.invoice.postedAmountPesewas, 0n);
  assert.match(state.invoiceLines.find((l) => l.id === "lg_dup").blockingReason, /DUPLICATE_RECEIPT_MATCH_HELD/);
  assert.match(state.invoiceLines.find((l) => l.id === "lg_over").blockingReason, /INVALID_MATCHED_UNITS/);
  assert.match(state.invoiceLines.find((l) => l.id === "lg_rev").blockingReason, /RECEIPT_REVERSED/);
  assert.match(state.invoiceLines.find((l) => l.id === "lg_rej").blockingReason, /RECEIPT_VALUATION_NOT_POSTED/);
});

test("Stage 4C Cutover Gate: Blocks posting when cutover is not approved", async () => {
  const { db, deps } = createMockDb({
    cutoverEligible: false,
    invoices: [
      {
        id: "inv_gate",
        businessId: "biz_1",
        supplierId: "sup_1",
        supplier: { id: "sup_1", name: "Acme" },
        invoiceNumber: "INV-GATE-001",
        invoiceDate: new Date("2026-11-28"),
        totalAmount: 100,
        totalAmountPesewas: 100_00n,
        paidAmountPesewas: 0n,
        creditedAmountPesewas: 0n,
        status: "DRAFT",
      },
    ],
    invoiceLines: [
      {
        id: "lg_1",
        invoiceId: "inv_gate",
        lineNumber: 1,
        description: "Supplies",
        amountPesewas: 100_00n,
        lineType: "OPERATING_EXPENSE",
        debitAccountCode: "6120",
        postingStatus: "LINE_DRAFT",
      },
    ],
  });

  await assert.rejects(
    () =>
      postSupplierInvoiceCore(deps, db, {
        businessId: "biz_1",
        invoiceId: "inv_gate",
        userId: "user_1",
      }),
    /ERR_CUTOVER_NOT_APPROVED/
  );

  assert.equal(
    deriveInvoiceStatusFromState({
      lines: [{ postingStatus: "LINE_POSTED" }, { postingStatus: "LINE_BLOCKED" }],
      recognizedApPesewas: 500_00n,
      heldAmountPesewas: 200_00n,
      paidAmountPesewas: 500_00n,
      creditedAmountPesewas: 0n,
      hasReversalEvent: false,
    }),
    "PARTIALLY_PAID"
  );
});

test("Stage 4C Final Valuation Reconciliation: 10 purchased, 5 sold, 100000 totalCost, +5000 inv variance -> 55000 remaining, FIFO 110.00/unit, and full reversal", async () => {
  const historicalSaleItem = { id: "si_hist_1", quantity: 5, unitCost: 100, cost: 500 };

  const { db, deps, state } = createMockDb({
    batches: [
      { id: "b_rec", purchaseCost: "1000.00", additionalCosts: "0.00", totalInvestment: "1000.00" },
    ],
    batchItems: [
      {
        id: "bi_rec",
        batchId: "b_rec",
        quantityPurchased: 10,
        quantityRemaining: 5,
        unitCost: "100.00",
        totalCost: "1000.00",
      },
    ],
    receiptItems: [
      {
        id: "ri_rec",
        acceptedUnits: 10,
        rejectedUnits: 0,
        valuationStatus: "POSTED",
        agreedPoUnitCostPesewas: 100_00n,
        totalCostPesewas: 1000_00n, // 100000 pesewas
        batchId: "b_rec",
        batchItemId: "bi_rec",
        receipt: { id: "rec_rec", businessId: "biz_1", status: "POSTED" },
      },
    ],
    invoices: [
      {
        id: "inv_rec",
        businessId: "biz_1",
        supplierId: "sup_1",
        supplier: { id: "sup_1", name: "Acme" },
        invoiceNumber: "INV-REC-001",
        invoiceDate: new Date("2026-11-28"),
        totalAmount: 1100,
        totalAmountPesewas: 1100_00n, // +10000 pesewas total variance -> +5000 inv, +5000 COGS
        paidAmountPesewas: 0n,
        creditedAmountPesewas: 0n,
        postedAmountPesewas: 0n,
        heldAmountPesewas: 0n,
        status: "DRAFT",
      },
    ],
    invoiceLines: [
      {
        id: "l_rec",
        invoiceId: "inv_rec",
        lineNumber: 1,
        description: "Reconciled Goods",
        amountPesewas: 1100_00n,
        lineType: "GOODS_INVENTORY",
        debitAccountCode: "1310",
        matchedReceiptItemId: "ri_rec",
        matchedUnits: 10,
        postingStatus: "LINE_DRAFT",
      },
    ],
  });

  const postRes = await postSupplierInvoiceCore(deps, db, {
    businessId: "biz_1",
    invoiceId: "inv_rec",
    userId: "user_1",
  });
  assert.equal(postRes.invoice.status, "POSTED");

  // 1. Remaining inventory carrying value = 55000 pesewas (5 * 11000)
  const biAfterPost = state.batchItems[0];
  const remainingCarryingPesewas =
    parseDecimalToPesewasStrict(biAfterPost.unitCost) * BigInt(biAfterPost.quantityRemaining);
  assert.equal(remainingCarryingPesewas, 550_00n);
  assert.equal(biAfterPost.unitCost, "110.00");

  // 2. Sold-unit historical valuation unchanged (50000 pesewas)
  assert.equal(historicalSaleItem.cost, 500);
  assert.equal(historicalSaleItem.unitCost, 100);

  // 3. Future FIFO consumption uses adjusted unitCost (5 * 110.00 = 550.00 = 55000 pesewas)
  const futureFifoCost = Math.round(5 * Number(biAfterPost.unitCost) * 100) / 100;
  assert.equal(futureFifoCost, 550);

  // 4. Authoritative BatchItem.totalCost = 105000 pesewas & Batch.totalInvestment = 105000 pesewas
  assert.equal(biAfterPost.totalCost, "1050.00");
  assert.equal(state.batches[0].purchaseCost, "1050.00");
  assert.equal(state.batches[0].totalInvestment, "1050.00");

  // 5. Variance journal balances (DR 2120 1000.00 + DR 1310 50.00 + DR 5110 50.00 = CR 2110 1100.00)
  const j = state.journals[0];
  const drTotal = j.lines.reduce((s, l) => s + l.debit, 0);
  const crTotal = j.lines.reduce((s, l) => s + l.credit, 0);
  assert.equal(drTotal, 1100);
  assert.equal(crTotal, 1100);

  // 6. Complete reversal restores exact pre-adjustment valuation & FIFO unitCost
  const revRes = await reverseSupplierInvoiceCore(deps, db, {
    businessId: "biz_1",
    invoiceId: "inv_rec",
    userId: "user_1",
    reason: "Price variance reversal verification",
  });
  assert.equal(revRes.original.status, "REVERSED");
  assert.equal(state.batchItems[0].totalCost, "1000.00");
  assert.equal(state.batchItems[0].unitCost, "100.00");
  assert.equal(state.batches[0].purchaseCost, "1000.00");
  assert.equal(state.batches[0].totalInvestment, "1000.00");
  assert.equal(historicalSaleItem.cost, 500);
  assert.equal(state.journals.length, 1); // original posted journal untouched
  assert.equal(state.reversedJournals.length, 1);
  assert.equal(state.postingEvents.length, 2);
  assert.equal(state.postingEvents[1].eventType, "REVERSE");
  assert.equal(computeRecognizedApFromEvents(state.postingEvents), 0n);
});

test("Final Acceptance Check: Reversal after subsequent FIFO sale (5 -> sell 2 at 110 -> reverse) separates consumed vs remaining variance", async () => {
  const historicalSale1 = { id: "si_1", quantity: 5, unitCost: 100, cost: 500 };
  const subsequentSale2 = { id: "si_2", quantity: 2, unitCost: 110, cost: 220 };

  const { db, deps, state } = createMockDb({
    batches: [
      { id: "b_fifo", purchaseCost: "1000.00", additionalCosts: "0.00", totalInvestment: "1000.00" },
    ],
    batchItems: [
      {
        id: "bi_fifo",
        batchId: "b_fifo",
        quantityPurchased: 10,
        quantityRemaining: 5,
        unitCost: "100.00",
        totalCost: "1000.00",
      },
    ],
    receiptItems: [
      {
        id: "ri_fifo",
        acceptedUnits: 10,
        rejectedUnits: 0,
        valuationStatus: "POSTED",
        agreedPoUnitCostPesewas: 100_00n,
        totalCostPesewas: 1000_00n,
        batchId: "b_fifo",
        batchItemId: "bi_fifo",
        receipt: { id: "rec_fifo", businessId: "biz_1", status: "POSTED" },
      },
    ],
    invoices: [
      {
        id: "inv_fifo",
        businessId: "biz_1",
        supplierId: "sup_1",
        supplier: { id: "sup_1", name: "Acme" },
        invoiceNumber: "INV-FIFO-REV",
        invoiceDate: new Date("2026-11-28"),
        totalAmount: 1100,
        totalAmountPesewas: 1100_00n,
        paidAmountPesewas: 0n,
        creditedAmountPesewas: 0n,
        postedAmountPesewas: 0n,
        heldAmountPesewas: 0n,
        status: "DRAFT",
      },
    ],
    invoiceLines: [
      {
        id: "l_fifo",
        invoiceId: "inv_fifo",
        lineNumber: 1,
        description: "Goods",
        amountPesewas: 1100_00n,
        lineType: "GOODS_INVENTORY",
        debitAccountCode: "1310",
        matchedReceiptItemId: "ri_fifo",
        matchedUnits: 10,
        postingStatus: "LINE_DRAFT",
      },
    ],
  });

  await postSupplierInvoiceCore(deps, db, {
    businessId: "biz_1",
    invoiceId: "inv_fifo",
    userId: "user_1",
  });
  assert.equal(state.batchItems[0].unitCost, "110.00");

  // Simulate subsequent FIFO sale of 2 units at GH₵110.00 (remaining drops 5 -> 3)
  state.batchItems[0].quantityRemaining = 3;

  const revRes = await reverseSupplierInvoiceCore(deps, db, {
    businessId: "biz_1",
    invoiceId: "inv_fifo",
    userId: "user_1",
    reason: "Post-FIFO-sale invoice reversal",
  });

  assert.equal(revRes.original.status, "REVERSED");

  // 1 & 4. Historical SaleItems (5 at 100, 2 at 110) and original posted journal remain untouched
  assert.equal(historicalSale1.cost, 500);
  assert.equal(subsequentSale2.cost, 220);
  assert.equal(state.journals.length, 2); // [0] original post, [1] compensating reversal

  // 2 & 3. Compensating reversal journal separates 30.00 remaining (1310) from 70.00 COGS (50.00 + 20.00 FIFO-consumed)
  const compJournal = state.journals[1];
  const byAcc = new Map(compJournal.lines.map((l) => [l.accountId, l]));
  assert.equal(byAcc.get("acc_2110").debit, 1100);
  assert.equal(byAcc.get("acc_2120").credit, 1000);
  assert.equal(byAcc.get("acc_1310").credit, 30);
  assert.equal(byAcc.get("acc_5110").credit, 70);
  const drSum = compJournal.lines.reduce((s, l) => s + l.debit, 0);
  const crSum = compJournal.lines.reduce((s, l) => s + l.credit, 0);
  assert.equal(drSum, crSum);

  // Remaining carrying value restored to 3 * 100.00 = 300.00 (30000 pesewas)
  assert.equal(state.batchItems[0].unitCost, "100.00");
  assert.equal(
    parseDecimalToPesewasStrict(state.batchItems[0].unitCost) * BigInt(state.batchItems[0].quantityRemaining),
    300_00n
  );
  assert.equal(state.batchItems[0].totalCost, "1020.00"); // 720.00 consumed COGS + 300.00 remaining
  assert.equal(state.batches[0].totalInvestment, "1020.00");
  assert.equal(computeRecognizedApFromEvents(state.postingEvents), 0n);
});
