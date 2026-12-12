import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import {
  UNASSIGNED_BATCH_KEY,
  extractCollectionItems,
  calculateDepositAllocations,
  buildCollectionsReport,
} from "../src/lib/calculations/collections.ts";

const ROOT = process.cwd();

function readProjectFile(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), "utf-8");
}

describe("Avencia — Batch-Scoped Weekly Collections & Bank Deposits", () => {
  it("1. Single-batch sales and debt payments track collected, deposited, awaiting, debt, and capital recovery accurately", () => {
    const batches = [
      {
        id: "batch_1",
        reference: "BATCH-2026-01",
        status: "ACTIVE",
        purchaseDate: new Date("2026-10-01T00:00:00Z"),
        totalInvestment: 1000,
      },
    ];

    const sales = [
      {
        id: "s1",
        saleDate: new Date("2026-10-10T10:00:00Z"),
        totalAmount: 600,
        discount: 0,
        amountPaid: 400, // 200 upfront + 200 debt payment
        balanceDue: 200,
        paymentMethod: "CASH",
        status: "PARTIAL",
        saleItems: [
          { id: "si1", batchId: "batch_1", quantity: 2, revenue: 600 },
        ],
        salePayments: [
          {
            id: "sp1",
            amount: 200,
            paymentMethod: "CASH",
            paymentDate: new Date("2026-10-10T10:00:00Z"),
          },
          {
            id: "sp2",
            amount: 200,
            paymentMethod: "MOBILE_MONEY",
            paymentDate: new Date("2026-10-12T12:00:00Z"),
            debtPaymentId: "dp1",
          },
        ],
      },
    ];

    const debtPayments = [
      {
        id: "dp1",
        amount: 200,
        paymentDate: new Date("2026-10-12T12:00:00Z"),
        paymentMethod: "MOBILE_MONEY",
        saleId: "s1",
      },
    ];

    const items = extractCollectionItems(sales, debtPayments);
    assert.equal(items.length, 2);

    const allocResult = calculateDepositAllocations(items, [], 300, {
      batchId: "batch_1",
      batchLabel: "Batch #BATCH-2026-01",
    });
    assert.equal(allocResult.success, true);
    assert.equal(allocResult.availablePool, 400);
    assert.equal(allocResult.newAllocations.length, 2);
    assert.equal(allocResult.newAllocations[0].batchId, "batch_1");
    assert.equal(allocResult.newAllocations[0].amount, 200);
    assert.equal(allocResult.newAllocations[1].batchId, "batch_1");
    assert.equal(allocResult.newAllocations[1].amount, 100);

    const existingAllocations = allocResult.newAllocations.map((na, idx) => ({
      id: `alloc_${idx}`,
      depositId: "dep_1",
      batchId: na.batchId,
      amount: na.amount,
      collectionType: na.collectionType,
      collectionId: na.collectionId,
      collectionDate: na.collectionDate,
    }));

    const deposits = [
      {
        id: "dep_1",
        batchId: "batch_1",
        batchReference: "BATCH-2026-01",
        amount: 300,
        depositDate: new Date("2026-10-13T09:00:00Z"),
        reference: "GCB-101",
        createdAt: new Date("2026-10-13T09:00:00Z"),
      },
    ];

    const report = buildCollectionsReport({
      collectionItems: items,
      allocations: existingAllocations,
      deposits,
      batches,
      sales,
    });

    assert.equal(report.batchBreakdown.length, 1);
    const b1 = report.batchBreakdown[0];
    assert.equal(b1.batchId, "batch_1");
    assert.equal(b1.allTimeCollected, 400);
    assert.equal(b1.allTimeDeposited, 300);
    assert.equal(b1.allTimeAwaitingDeposit, 100);
    assert.equal(b1.outstandingDebt, 200);
    assert.equal(b1.investmentRecoveredAmount, 400);
    assert.equal(b1.investmentRecoveryPct, 40);
    assert.equal(b1.remainingToRecover, 600);
    assert.equal(b1.reconciliationStatus, "AWAITING_DEPOSIT");
  });

  it("2. Multi-batch sale with order discount & multiple payments splits proportionally to the exact pesewa (zero drift)", () => {
    const batches = [
      { id: "b1", reference: "B1", status: "ACTIVE", purchaseDate: new Date("2026-10-01T00:00:00Z"), totalInvestment: 200 },
      { id: "b2", reference: "B2", status: "ACTIVE", purchaseDate: new Date("2026-10-02T00:00:00Z"), totalInvestment: 200 },
      { id: "b3", reference: "B3", status: "ACTIVE", purchaseDate: new Date("2026-10-03T00:00:00Z"), totalInvestment: 200 },
    ];

    // 3 equal lines of GH₵50 each (150 gross), GH₵50 order discount -> GH₵100 net
    // Collection of GH₵100 across 3 equal batches must split as 33.34 + 33.33 + 33.33 = 100.00 exactly
    const sales = [
      {
        id: "s_multi",
        saleDate: new Date("2026-10-10T10:00:00Z"),
        totalAmount: 100,
        discount: 50,
        amountPaid: 100,
        balanceDue: 0,
        paymentMethod: "CASH",
        status: "COMPLETED",
        saleItems: [
          { id: "li_1", batchId: "b1", quantity: 1, revenue: 50 },
          { id: "li_2", batchId: "b2", quantity: 1, revenue: 50 },
          { id: "li_3", batchId: "b3", quantity: 1, revenue: 50 },
        ],
        salePayments: [
          { id: "sp_multi", amount: 100, paymentMethod: "CASH", paymentDate: new Date("2026-10-10T10:00:00Z") },
        ],
      },
    ];

    const items = extractCollectionItems(sales, []);
    const report = buildCollectionsReport({
      collectionItems: items,
      allocations: [],
      deposits: [],
      batches,
      sales,
    });

    const sumBatchesCollected = Math.round(
      report.batchBreakdown.reduce((s, b) => s + b.allTimeCollected, 0) * 100
    ) / 100;
    assert.equal(sumBatchesCollected, report.metrics.allTimeCollected);
    assert.equal(sumBatchesCollected, 100);

    const amounts = report.batchBreakdown.map((b) => b.allTimeCollected).sort((a, b) => b - a);
    assert.deepEqual(amounts, [33.34, 33.33, 33.33]);
  });

  it("3. Single-batch deposit enforcement blocks over-depositing Batch A even when Batch B has surplus cash", () => {
    const batches = [
      { id: "batch_a", reference: "BATCH-A", status: "ACTIVE", purchaseDate: new Date("2026-10-01T00:00:00Z"), totalInvestment: 500 },
      { id: "batch_b", reference: "BATCH-B", status: "ACTIVE", purchaseDate: new Date("2026-10-05T00:00:00Z"), totalInvestment: 500 },
    ];

    const sales = [
      {
        id: "sale_a",
        saleDate: new Date("2026-10-10T10:00:00Z"),
        totalAmount: 200,
        amountPaid: 200,
        balanceDue: 0,
        paymentMethod: "CASH",
        status: "COMPLETED",
        saleItems: [{ id: "sia", batchId: "batch_a", quantity: 1, revenue: 200 }],
        salePayments: [{ id: "spa", amount: 200, paymentMethod: "CASH", paymentDate: new Date("2026-10-10T10:00:00Z") }],
      },
      {
        id: "sale_b",
        saleDate: new Date("2026-10-11T10:00:00Z"),
        totalAmount: 800,
        amountPaid: 800,
        balanceDue: 0,
        paymentMethod: "CASH",
        status: "COMPLETED",
        saleItems: [{ id: "sib", batchId: "batch_b", quantity: 2, revenue: 800 }],
        salePayments: [{ id: "spb", amount: 800, paymentMethod: "CASH", paymentDate: new Date("2026-10-11T10:00:00Z") }],
      },
    ];

    const items = extractCollectionItems(sales, []);

    // Total pool is 1000, but Batch A only has 200. Trying to deposit 250 into Batch A must fail!
    const failA = calculateDepositAllocations(items, [], 250, {
      batchId: "batch_a",
      batchLabel: "Batch #BATCH-A",
    });
    assert.equal(failA.success, false);
    assert.equal(failA.availablePool, 200);
    assert.match(failA.error || "", /Batch #BATCH-A/);

    // Depositing 500 into Batch B touches ONLY Batch B
    const passB = calculateDepositAllocations(items, [], 500, {
      batchId: "batch_b",
      batchLabel: "Batch #BATCH-B",
    });
    assert.equal(passB.success, true);
    assert.equal(passB.availablePool, 800);
    assert.equal(passB.newAllocations.length, 1);
    assert.equal(passB.newAllocations[0].batchId, "batch_b");
    assert.equal(passB.newAllocations[0].collectionId, "spb");
    assert.equal(passB.newAllocations[0].amount, 500);
  });

  it("4. Backward compatibility: historical null-batch deposits stay stable when new batch-scoped deposits are added", () => {
    const batches = [
      { id: "b1", reference: "B1", status: "ACTIVE", purchaseDate: new Date("2026-10-01T00:00:00Z"), totalInvestment: 300 },
      { id: "b2", reference: "B2", status: "ACTIVE", purchaseDate: new Date("2026-10-02T00:00:00Z"), totalInvestment: 300 },
    ];

    // Mixed sale: 50% b1, 50% b2 (GH₵200 paid)
    const sales = [
      {
        id: "s_mix",
        saleDate: new Date("2026-10-10T10:00:00Z"),
        totalAmount: 200,
        amountPaid: 200,
        balanceDue: 0,
        paymentMethod: "CASH",
        status: "COMPLETED",
        saleItems: [
          { id: "l1", batchId: "b1", quantity: 1, revenue: 100 },
          { id: "l2", batchId: "b2", quantity: 1, revenue: 100 },
        ],
        salePayments: [
          { id: "sp_mix", amount: 200, paymentMethod: "CASH", paymentDate: new Date("2026-10-10T10:00:00Z") },
        ],
      },
    ];

    const items = extractCollectionItems(sales, []);

    // Legacy null-batch deposit of GH₵100 stored with legacy collectionId = sale.id ("s_mix")
    const legacyAlloc = [
      {
        id: "alloc_legacy",
        depositId: "dep_legacy",
        batchId: null,
        amount: 100,
        collectionType: "SALE_INITIAL",
        collectionId: "s_mix",
        collectionDate: new Date("2026-10-10T10:00:00Z"),
      },
    ];

    // Legacy GH₵100 splits 50/50 -> b1 has 50 deposited (50 awaiting), b2 has 50 deposited (50 awaiting)
    const depB1 = calculateDepositAllocations(items, legacyAlloc, 50, {
      batchId: "b1",
      batchLabel: "Batch #B1",
    });
    assert.equal(depB1.success, true);
    assert.equal(depB1.availablePool, 50);
    assert.equal(depB1.newAllocations[0].batchId, "b1");

    const allAllocs = [
      ...legacyAlloc,
      {
        id: "alloc_b1",
        depositId: "dep_b1",
        batchId: "b1",
        amount: 50,
        collectionType: depB1.newAllocations[0].collectionType,
        collectionId: depB1.newAllocations[0].collectionId,
        collectionDate: depB1.newAllocations[0].collectionDate,
      },
    ];

    const report = buildCollectionsReport({
      collectionItems: items,
      allocations: allAllocs,
      deposits: [
        { id: "dep_legacy", batchId: null, amount: 100, depositDate: new Date("2026-10-11T10:00:00Z"), createdAt: new Date("2026-10-11T10:00:00Z") },
        { id: "dep_b1", batchId: "b1", batchReference: "B1", amount: 50, depositDate: new Date("2026-10-12T10:00:00Z"), createdAt: new Date("2026-10-12T10:00:00Z") },
      ],
      batches,
      sales,
    });

    const rowB1 = report.batchBreakdown.find((b) => b.batchId === "b1");
    const rowB2 = report.batchBreakdown.find((b) => b.batchId === "b2");
    assert.equal(rowB1.allTimeDeposited, 100);
    assert.equal(rowB1.allTimeAwaitingDeposit, 0);
    assert.equal(rowB1.reconciliationStatus, "RECONCILED");
    assert.equal(rowB2.allTimeDeposited, 50);
    assert.equal(rowB2.allTimeAwaitingDeposit, 50);
    assert.equal(rowB2.reconciliationStatus, "AWAITING_DEPOSIT");
  });

  it("5. Partial cash refunds & voided sales: batch recovery and filtered batch report match exactly", () => {
    const batches = [
      { id: "b1", reference: "B1", status: "ACTIVE", purchaseDate: new Date("2026-10-01T00:00:00Z"), totalInvestment: 500 },
      { id: "b2", reference: "B2", status: "ACTIVE", purchaseDate: new Date("2026-10-02T00:00:00Z"), totalInvestment: 500 },
    ];

    const sales = [
      {
        id: "s1",
        saleDate: new Date("2026-10-10T10:00:00Z"),
        totalAmount: 400,
        amountPaid: 400,
        balanceDue: 0,
        paymentMethod: "CASH",
        status: "COMPLETED",
        saleItems: [
          { id: "si1", batchId: "b1", quantity: 1, revenue: 300 },
          { id: "si2", batchId: "b2", quantity: 1, revenue: 100 },
        ],
        salePayments: [
          { id: "sp1", amount: 400, paymentMethod: "CASH", paymentDate: new Date("2026-10-10T10:00:00Z") },
        ],
        refunds: [
          {
            id: "ref1",
            refundDate: new Date("2026-10-11T10:00:00Z"),
            cashRefunded: 100,
            items: [{ saleItemId: "si1", batchId: "b1", refundAmount: 100 }],
          },
        ],
      },
      {
        id: "s_void",
        saleDate: new Date("2026-10-10T11:00:00Z"),
        totalAmount: 900,
        amountPaid: 900,
        balanceDue: 0,
        paymentMethod: "CASH",
        status: "VOIDED",
        saleItems: [{ id: "si_void", batchId: "b2", quantity: 1, revenue: 900 }],
      },
    ];

    const items = extractCollectionItems(sales, []);
    const filteredReport = buildCollectionsReport({
      collectionItems: items,
      allocations: [],
      deposits: [],
      batches,
      sales,
      filterBatchId: "b1",
    });

    assert.equal(filteredReport.selectedBatchId, "b1");
    assert.equal(filteredReport.metrics.totalCollected, 300);
    assert.equal(filteredReport.metrics.cashRefunded, 100);
    assert.equal(filteredReport.metrics.netCashFlow, 200);
    assert.equal(filteredReport.batchBreakdown.length, 2);

    const b1 = filteredReport.batchBreakdown.find((b) => b.batchId === "b1");
    assert.equal(b1.investmentRecoveredAmount, 200); // 300 collected - 100 refunded
    assert.equal(b1.investmentRecoveryPct, 40);
  });

  it("6. Schema, migration, and API route security contracts", () => {
    const schema = readProjectFile("prisma/schema.prisma");
    assert.match(schema, /model BankDeposit[\s\S]*batchId\s+String\?/);
    assert.match(schema, /model DepositAllocation[\s\S]*batchId\s+String\?/);

    const migration = readProjectFile(
      "prisma/migrations/20261212094500_batch_scoped_bank_deposits/migration.sql"
    );
    assert.match(migration, /ALTER TABLE "BankDeposit" ADD COLUMN "batchId" TEXT/);
    assert.match(migration, /ALTER TABLE "DepositAllocation" ADD COLUMN "batchId" TEXT/);

    const collectionsRoute = readProjectFile("src/app/api/reports/collections/route.ts");
    assert.match(collectionsRoute, /allowedRoles:\s*\["OWNER"\]/);
    assert.match(collectionsRoute, /batchId/);

    const depositsRoute = readProjectFile("src/app/api/deposits/route.ts");
    assert.match(depositsRoute, /allowedRoles:\s*\["OWNER"\]/);
    assert.match(depositsRoute, /batchId/);

    assert.equal(UNASSIGNED_BATCH_KEY, "__UNASSIGNED__");
  });
});
