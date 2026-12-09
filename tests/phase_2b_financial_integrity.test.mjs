/**
 * AVENCIA BUSINESS OS — Financial Reporting & Transaction Integrity Specification v1.0
 * Comprehensive Test Suite covering all 14 Acceptance Criteria.
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  toPesewas,
  fromPesewas,
  allocateOrderDiscountPesewas,
  allocateAmountAcrossGroupsPesewas,
  computeRefundLinesValidation,
  deriveSaleFinancials,
  computeFinancialSummary,
  mergeRecordedSalePayments,
  detectAmbiguousLegacyPaymentPairs,
  evaluateBatchCompletionDecision,
  isDemoOrEmptyBatch,
} from "../src/lib/calculations/reporting-engine.ts";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, "..");

function readRepoFile(relPath) {
  return fs.readFileSync(path.join(REPO_ROOT, relPath), "utf8");
}

describe("Spec v1.0 — Integer Pesewa Proportional Discount Allocation & Edge Cases", () => {
  it("AC1 & Spec Sec 4: allocates GH₵10 discount proportionally across GH₵60 Sugar and GH₵40 Dove", () => {
    const alloc = allocateOrderDiscountPesewas(toPesewas(10), [
      { id: "sugar", lineRevenuePesewas: toPesewas(60) },
      { id: "dove", lineRevenuePesewas: toPesewas(40) },
    ]);

    assert.equal(alloc.get("sugar"), 600); // GH₵6.00
    assert.equal(alloc.get("dove"), 400); // GH₵4.00
    assert.equal(fromPesewas(toPesewas(60) - alloc.get("sugar")), 54);
    assert.equal(fromPesewas(toPesewas(40) - alloc.get("dove")), 36);
  });

  it("Spec Sec 4 Rounding: uses deterministic Largest-Remainder so allocated sum matches discount to the exact pesewa", () => {
    // 1000 pesewas (GH₵10.00) split evenly across 3 equal lines -> 334, 333, 333 (deterministic id ASC)
    const alloc = allocateOrderDiscountPesewas(1000, [
      { id: "line-c", lineRevenuePesewas: 5000 },
      { id: "line-a", lineRevenuePesewas: 5000 },
      { id: "line-b", lineRevenuePesewas: 5000 },
    ]);

    const totalAllocated = Array.from(alloc.values()).reduce((s, v) => s + v, 0);
    assert.equal(totalAllocated, 1000);
    assert.equal(alloc.get("line-a"), 334);
    assert.equal(alloc.get("line-b"), 333);
    assert.equal(alloc.get("line-c"), 333);
  });

  it("handles zero-subtotal orders and caps allocated discount at eligible line revenue", () => {
    const zeroAlloc = allocateOrderDiscountPesewas(500, [
      { id: "zero-line", lineRevenuePesewas: 0 },
    ]);
    assert.equal(zeroAlloc.get("zero-line"), 0);

    const cappedAlloc = allocateOrderDiscountPesewas(15000, [
      { id: "a", lineRevenuePesewas: 6000 },
      { id: "b", lineRevenuePesewas: 4000 },
    ]);
    assert.equal(cappedAlloc.get("a"), 6000);
    assert.equal(cappedAlloc.get("b"), 4000);
  });
});

describe("Spec v1.0 — Transaction Inclusion, Void Exclusion & Cash vs Receivables Separation", () => {
  it("includes COMPLETED, PARTIAL, UNPAID in sales revenue while excluding VOIDED and tracking cash collected separately", () => {
    const summary = computeFinancialSummary({
      sales: [
        {
          id: "sale-completed",
          status: "COMPLETED",
          paymentStatus: "PAID",
          paymentMethod: "CASH",
          subtotal: 200,
          discount: 20,
          totalAmount: 180,
          totalCost: 90,
          grossProfit: 90,
          amountPaid: 180,
          balanceDue: 0,
          salePayments: [{ amount: 180, paymentMethod: "CASH", isVoided: false }],
          saleItems: [
            {
              id: "si-1",
              productId: "p-oud",
              productName: "Oud Royal",
              sku: "OUD-1",
              category: "Perfumes",
              batchId: "b-1",
              quantity: 2,
              revenue: 200,
              cost: 90,
            },
          ],
        },
        {
          id: "sale-partial",
          status: "PARTIAL",
          paymentStatus: "PARTIAL",
          paymentMethod: "MOMO",
          subtotal: 100,
          discount: 10,
          totalAmount: 90,
          totalCost: 40,
          grossProfit: 50,
          amountPaid: 30,
          balanceDue: 60,
          salePayments: [
            { amount: 30, paymentMethod: "MOMO", isVoided: false },
            { amount: 50, paymentMethod: "MOMO", isVoided: true }, // voided payment excluded from cash
          ],
          saleItems: [
            {
              id: "si-2",
              productId: "p-rose",
              productName: "Velvet Rose",
              sku: "ROS-1",
              category: "Perfumes",
              batchId: "b-1",
              quantity: 1,
              revenue: 100,
              cost: 40,
            },
          ],
        },
        {
          id: "sale-unpaid",
          status: "UNPAID",
          paymentStatus: "UNPAID",
          paymentMethod: "CREDIT",
          subtotal: 150,
          discount: 0,
          totalAmount: 150,
          totalCost: 70,
          grossProfit: 80,
          amountPaid: 0,
          balanceDue: 150,
          salePayments: [],
          saleItems: [
            {
              id: "si-3",
              productId: "p-oud",
              productName: "Oud Royal",
              sku: "OUD-1",
              category: "Perfumes",
              batchId: "b-2",
              quantity: 1,
              revenue: 150,
              cost: 70,
            },
          ],
        },
        {
          id: "sale-voided",
          status: "VOIDED",
          paymentStatus: "VOIDED",
          paymentMethod: "CASH",
          subtotal: 500,
          discount: 50,
          totalAmount: 450,
          totalCost: 200,
          grossProfit: 250,
          amountPaid: 0,
          balanceDue: 0,
          salePayments: [{ amount: 450, paymentMethod: "CASH", isVoided: true }],
          saleItems: [
            {
              id: "si-4",
              productId: "p-oud",
              productName: "Oud Royal",
              sku: "OUD-1",
              category: "Perfumes",
              batchId: "b-1",
              quantity: 5,
              revenue: 500,
              cost: 200,
            },
          ],
        },
      ],
      expenses: [{ id: "exp-1", amount: 50, batchId: "b-1" }],
      batches: [
        {
          id: "b-1",
          reference: "BATCH-01",
          status: "ACTIVE",
          totalInvestment: 500,
          purchasedUnits: 10,
          remainingUnits: 7,
        },
        {
          id: "b-2",
          reference: "BATCH-02",
          status: "ACTIVE",
          totalInvestment: 300,
          purchasedUnits: 5,
          remainingUnits: 4,
        },
      ],
    });

    assert.equal(summary.grossSales, 450); // 200 + 100 + 150 (VOIDED 500 excluded)
    assert.equal(summary.totalDiscounts, 30); // 20 + 10 + 0
    assert.equal(summary.totalRefunds, 0);
    assert.equal(summary.netSales, 420); // 450 - 30
    assert.equal(summary.netCogs, 200); // 90 + 40 + 70
    assert.equal(summary.grossProfit, 220); // 420 - 200
    assert.equal(summary.operatingExpenses, 50);
    assert.equal(summary.netProfit, 170); // 220 - 50

    // Cash collected & Receivables dimension strictly separated from sales value
    assert.equal(summary.cashCollected, 210); // 180 + 30 (voided 50 & 450 excluded, unpaid 0)
    assert.equal(summary.outstandingBalances, 210); // 0 + 60 + 150
    assert.deepEqual(summary.orderCounts, {
      activeTotal: 3,
      completed: 1,
      partial: 1,
      unpaid: 1,
      refunded: 0,
      voided: 1,
    });

    // Sell-through based on actual units sold, not monetary revenue
    const b1 = summary.batches.find((b) => b.id === "b-1");
    assert.equal(b1.purchasedUnits, 10);
    assert.equal(b1.remainingUnits, 7);
    assert.equal(b1.sellThroughPct, 30);

    // Company = Product = Batch reconciliation passes in integer pesewas
    assert.equal(summary.reconciliation.allPassed, true, summary.reconciliation.discrepancies.join("; "));
  });
});

describe("Spec v1.0 — Refund Reversal, Return Condition & Company=Product=Batch Reconciliation", () => {
  it("handles partial refund on discounted mixed order with RESALABLE vs DAMAGED/NO_RETURN rules and keeps all reports reconciled", () => {
    // 1 sale with 2 products across 2 batches:
    // Line A (Sugar, Batch 1): 3 units @ 20 = 60, COGS 30 (10/unit), alloc discount = 6 -> net 54 (18/unit)
    // Line B (Dove, Batch 2): 2 units @ 20 = 40, COGS 20 (10/unit), alloc discount = 4 -> net 36 (18/unit)
    // Partial refund 1 unit of Line A (RESALABLE -> restock 1, reverse COGS 10, refund net 18)
    // Partial refund 1 unit of Line B (DAMAGED -> restock 0, reverse COGS 0, refund net 18)
    const summary = computeFinancialSummary({
      sales: [
        {
          id: "sale-mixed",
          status: "COMPLETED",
          paymentStatus: "PAID",
          paymentMethod: "CASH",
          subtotal: 100,
          discount: 10,
          totalAmount: 90,
          totalCost: 50,
          grossProfit: 40,
          amountPaid: 90,
          balanceDue: 0,
          salePayments: [{ amount: 90, paymentMethod: "CASH", isVoided: false }],
          saleItems: [
            {
              id: "li-sugar",
              productId: "p-sugar",
              productName: "Sugar",
              sku: "SUG-1",
              category: "Sweet",
              batchId: "batch-1",
              quantity: 3,
              revenue: 60,
              cost: 30,
            },
            {
              id: "li-dove",
              productId: "p-dove",
              productName: "Dove",
              sku: "DOV-1",
              category: "Clean",
              batchId: "batch-2",
              quantity: 2,
              revenue: 40,
              cost: 20,
            },
          ],
          refunds: [
            {
              id: "ref-1",
              refundAmount: 36, // 18 + 18
              cashRefunded: 36,
              creditApplied: 0,
              returnedCogs: 10, // Only Sugar RESALABLE reversed COGS
              items: [
                {
                  saleItemId: "li-sugar",
                  quantity: 1,
                  refundAmount: 18,
                  returnCondition: "RESALABLE",
                  restockedQuantity: 1,
                  reversedCogs: 10,
                },
                {
                  saleItemId: "li-dove",
                  quantity: 1,
                  refundAmount: 18,
                  returnCondition: "DAMAGED",
                  restockedQuantity: 0,
                  reversedCogs: 0,
                },
              ],
            },
          ],
        },
      ],
      expenses: [{ id: "exp-general", amount: 15, batchId: "batch-1" }],
      batches: [
        {
          id: "batch-1",
          reference: "B-1",
          status: "ACTIVE",
          totalInvestment: 100,
          purchasedUnits: 10,
          remainingUnits: 8,
        },
        {
          id: "batch-2",
          reference: "B-2",
          status: "ACTIVE",
          totalInvestment: 100,
          purchasedUnits: 10,
          remainingUnits: 8,
        },
      ],
    });

    assert.equal(summary.grossSales, 100);
    assert.equal(summary.totalDiscounts, 10);
    assert.equal(summary.totalRefunds, 36);
    assert.equal(summary.netSales, 54); // 100 - 10 - 36
    assert.equal(summary.grossCogs, 50);
    assert.equal(summary.returnedInventoryCogs, 10);
    assert.equal(summary.netCogs, 40); // 50 - 10 (DAMAGED kept in COGS)
    assert.equal(summary.grossProfit, 14); // 54 - 40
    assert.equal(summary.operatingExpenses, 15); // Refunds NOT added to expenses
    assert.equal(summary.netProfit, -1); // 14 - 15

    assert.equal(summary.cashCollected, 90);
    assert.equal(summary.cashRefunded, 36);
    assert.equal(summary.netCashCollected, 54);

    const sugarProd = summary.products.find((p) => p.productId === "p-sugar");
    const doveProd = summary.products.find((p) => p.productId === "p-dove");
    assert.equal(sugarProd.allocatedDiscount, 6);
    assert.equal(sugarProd.refundedRevenue, 18);
    assert.equal(sugarProd.netRevenue, 36); // 60 - 6 - 18
    assert.equal(sugarProd.netCogs, 20); // 30 - 10
    assert.equal(sugarProd.netUnitsSold, 2);

    assert.equal(doveProd.allocatedDiscount, 4);
    assert.equal(doveProd.refundedRevenue, 18);
    assert.equal(doveProd.netRevenue, 18); // 40 - 4 - 18
    assert.equal(doveProd.netCogs, 20); // Damaged -> no COGS reversal
    assert.equal(doveProd.netUnitsSold, 1);

    assert.equal(summary.reconciliation.allPassed, true, summary.reconciliation.discrepancies.join("; "));
  });

  it("handles NO_RETURN refund on historical derived sale without reversing COGS or restoring stock", () => {
    const derived = deriveSaleFinancials({
      id: "sale-no-ret",
      status: "COMPLETED",
      subtotal: 100,
      discount: 0,
      totalAmount: 100,
      totalCost: 45,
      amountPaid: 100,
      balanceDue: 0,
      salePayments: [{ amount: 100, isVoided: false }],
      saleItems: [
        {
          id: "li-1",
          productId: "p-1",
          quantity: 1,
          revenue: 100,
          cost: 45,
        },
      ],
      refunds: [
        {
          id: "ref-no-ret",
          refundAmount: 25,
          cashRefunded: 25,
          creditApplied: 0,
          returnedCogs: 0,
          items: [
            {
              saleItemId: "li-1",
              quantity: 1,
              refundAmount: 25,
              returnCondition: "NO_RETURN",
              restockedQuantity: 0,
              reversedCogs: 0,
            },
          ],
        },
      ],
    });

    assert.equal(fromPesewas(derived.netSalesPesewas), 75);
    assert.equal(fromPesewas(derived.netCogsPesewas), 45);
    assert.equal(fromPesewas(derived.grossProfitPesewas), 30);
    assert.equal(derived.lines[0].restockedQuantity, 0);
  });
});

describe("Spec v1.0 — Persistence, Non-Destructive Refund Guards & Reporting Service Wiring", () => {
  const schema = readRepoFile("prisma/schema.prisma");
  const migration = readRepoFile(
    "prisma/migrations/20261208193000_add_sale_refunds/migration.sql"
  );
  const refundsSvc = readRepoFile("src/lib/services/refunds.ts");
  const reportsSvc = readRepoFile("src/lib/services/reports.ts");
  const refundRoute = readRepoFile("src/app/api/sales/[id]/refund/route.ts");

  it("defines non-destructive SaleRefund and SaleRefundItem models and SQL migration", () => {
    assert.ok(schema.includes("enum RefundMethod"));
    assert.ok(schema.includes("enum ReturnCondition"));
    assert.ok(schema.includes("model SaleRefund {"));
    assert.ok(schema.includes("model SaleRefundItem {"));
    assert.ok(migration.includes('CREATE TABLE "SaleRefund"'));
    assert.ok(migration.includes('CREATE TABLE "SaleRefundItem"'));
  });

  it("enforces fail-closed advisory lock, over-refund protection, RESALABLE-only restocking, and never mutates original Sale/SaleItem financial columns", () => {
    assert.ok(refundsSvc.includes("pg_advisory_xact_lock"));
    assert.ok(refundsSvc.includes("Cumulative refund amount cannot exceed net sale amount."));
    assert.ok(refundsSvc.includes("computeRefundLinesValidation"));
    assert.ok(refundsSvc.includes('l.returnCondition === "RESALABLE" && l.restockedQuantity > 0'));
    assert.ok(refundsSvc.includes('type: "RETURN"'));
    assert.ok(refundsSvc.includes("await syncBatchStatus(tx, bId"));

    // Original historical Sale/SaleItem values must never be overwritten
    assert.ok(!refundsSvc.includes("tx.saleItem.update"));
    assert.ok(!refundsSvc.includes("tx.sale.delete"));
    assert.ok(!refundsSvc.includes("saleUpdateData.subtotal"));
    assert.ok(!refundsSvc.includes("saleUpdateData.discount"));
    assert.ok(!refundsSvc.includes("saleUpdateData.totalAmount"));
    assert.ok(!refundsSvc.includes("saleUpdateData.totalCost"));
    assert.ok(!refundsSvc.includes("saleUpdateData.grossProfit"));
  });

  it("wires central computeFinancialSummary into reports.ts and protects /api/sales/[id]/refund with OWNER role", () => {
    assert.ok(reportsSvc.includes("computeFinancialSummary"));
    assert.ok(reportsSvc.includes("deriveSaleFinancials"));
    assert.ok(reportsSvc.includes("mergeRecordedSalePayments"));
    assert.ok(refundRoute.includes('allowedRoles: ["OWNER"]'));
    assert.ok(refundRoute.includes("SALE_REFUNDED"));
  });
});

describe("Milestone — Payment Reconciliation, Split Tenders & Customer Balance Integrity", () => {
  it("merges SalePayment and DebtPayment allocations while deduplicating overlapping entries and ignoring reversed debt payments", () => {
    const t = "2026-12-08T09:46:45.480Z";
    const merged = mergeRecordedSalePayments({
      saleId: "sale-1",
      salePayments: [
        { id: "sp-1", amount: 25, paymentMethod: "CASH", paymentDate: t, notes: "Debt settlement for Evans", isVoided: false },
        { id: "sp-void", amount: 40, paymentMethod: "CASH", paymentDate: t, isVoided: true },
      ],
      debtPayments: [
        // Matching legacy Evans same-tx dual-write (identical "Debt ..." note within 3s) -> deduplicated
        {
          id: "dp-dup",
          amount: 25,
          paymentMethod: "CASH",
          paymentDate: "2026-12-08T09:46:46.000Z",
          notes: "Debt settlement for Evans",
          allocationBreakdown: [{ saleId: "sale-1", amountApplied: 25 }],
        },
        // Genuine separate MoMo debt settlement on another day
        {
          id: "dp-momo",
          amount: 50,
          paymentMethod: "MOBILE_MONEY",
          paymentDate: "2026-12-06T12:00:00.000Z",
          allocationBreakdown: [{ saleId: "sale-1", amountApplied: 50 }],
        },
        // Reversed debt payment must be ignored
        {
          id: "dp-rev",
          amount: 30,
          paymentMethod: "CASH",
          paymentDate: "2026-12-04T10:00:00.000Z",
          notes: "[REVERSED: Mistake]",
          allocationBreakdown: [{ saleId: "sale-1", amountApplied: 30 }],
        },
      ],
    });

    assert.equal(merged.length, 2);
    assert.equal(
      merged.reduce((s, x) => s + x.amountPesewas, 0),
      7500
    );
    assert.equal(merged.find((x) => x.paymentMethod === "CASH")?.amountPesewas, 2500);
    assert.equal(merged.find((x) => x.paymentMethod === "MOBILE_MONEY")?.amountPesewas, 5000);
  });

  it("computes paymentMethodBreakdown strictly from actual payment transactions (split-tender & legacy COMPLETED separation)", () => {
    const summary = computeFinancialSummary({
      sales: [
        // Completed sale WITHOUT recorded SalePayment rows (legacy unrecorded upfront cash)
        {
          id: "legacy-comp",
          status: "COMPLETED",
          paymentMethod: "CASH",
          subtotal: 200,
          discount: 0,
          totalAmount: 200,
          totalCost: 100,
          amountPaid: 200,
          balanceDue: 0,
          salePayments: [],
          saleItems: [{ id: "i1", productId: "p1", batchId: "b1", quantity: 2, revenue: 200, cost: 100 }],
        },
        // Split-tender order: 40 CASH + 60 MOBILE_MONEY + 20 BANK_TRANSFER
        {
          id: "split-order",
          status: "COMPLETED",
          paymentMethod: "CASH",
          subtotal: 120,
          discount: 0,
          totalAmount: 120,
          totalCost: 60,
          amountPaid: 120,
          balanceDue: 0,
          salePayments: [
            { id: "p-cash", amount: 40, paymentMethod: "CASH" },
            { id: "p-momo", amount: 60, paymentMethod: "MOBILE_MONEY" },
            { id: "p-bank", amount: 20, paymentMethod: "BANK_TRANSFER" },
          ],
          saleItems: [{ id: "i2", productId: "p1", batchId: "b1", quantity: 1, revenue: 120, cost: 60 }],
        },
        // Partial order: 25 CASH paid, 55 balanceDue
        {
          id: "partial-order",
          status: "PARTIAL",
          paymentMethod: "CASH",
          subtotal: 80,
          discount: 0,
          totalAmount: 80,
          totalCost: 40,
          amountPaid: 25,
          balanceDue: 55,
          salePayments: [{ id: "p-part", amount: 25, paymentMethod: "CASH" }],
          saleItems: [{ id: "i3", productId: "p1", batchId: "b1", quantity: 1, revenue: 80, cost: 40 }],
        },
        // Unpaid credit order: 0 paid, 85 balanceDue
        {
          id: "unpaid-order",
          status: "UNPAID",
          paymentMethod: "CASH",
          subtotal: 85,
          discount: 0,
          totalAmount: 85,
          totalCost: 45,
          amountPaid: 0,
          balanceDue: 85,
          salePayments: [],
          saleItems: [{ id: "i4", productId: "p1", batchId: "b1", quantity: 1, revenue: 85, cost: 45 }],
        },
      ],
      batches: [
        { id: "b1", reference: "BATCH-01", status: "ACTIVE", totalInvestment: 245, purchasedUnits: 5, remainingUnits: 0 },
      ],
    });

    assert.equal(summary.netSales, 485);
    assert.equal(summary.cashCollected, 145); // 40 + 60 + 20 + 25 ONLY (NOT 200 legacy or 85 unpaid)
    assert.equal(summary.legacyUnrecordedUpfront, 200);
    assert.equal(summary.outstandingBalances, 140); // 55 + 85

    const cashPm = summary.paymentMethodBreakdown.find((m) => m.method === "CASH");
    const momoPm = summary.paymentMethodBreakdown.find((m) => m.method === "MOBILE MONEY");
    const bankPm = summary.paymentMethodBreakdown.find((m) => m.method === "BANK TRANSFER");
    assert.equal(cashPm.amount, 65);
    assert.equal(cashPm.transactionCount, 2);
    assert.equal(cashPm.orderCount, 2);
    assert.equal(momoPm.amount, 60);
    assert.equal(momoPm.transactionCount, 1);
    assert.equal(bankPm.amount, 20);
    assert.equal(summary.reconciliation.checks.paymentCollectionReconciles, true);
    assert.equal(summary.reconciliation.checks.receivablesReconcile, true);
    assert.equal(summary.reconciliation.allPassed, true);
  });

  it("supports multiple sequential partial refunds capped at net line revenue and updates net cash/receivables cleanly", () => {
    const summary = computeFinancialSummary({
      sales: [
        {
          id: "multi-ref-sale",
          status: "REFUNDED",
          subtotal: 100,
          discount: 10,
          totalAmount: 90,
          totalCost: 45,
          amountPaid: 90,
          balanceDue: 0,
          salePayments: [{ amount: 90, paymentMethod: "MOBILE_MONEY" }],
          saleItems: [
            { id: "li-1", productId: "p1", batchId: "b1", quantity: 3, revenue: 100, cost: 45 },
          ],
          refunds: [
            {
              id: "r1",
              refundAmount: 30,
              cashRefunded: 30,
              returnedCogs: 15,
              items: [
                { saleItemId: "li-1", quantity: 1, refundAmount: 30, returnCondition: "RESALABLE", restockedQuantity: 1, reversedCogs: 15 },
              ],
            },
            {
              id: "r2",
              refundAmount: 60,
              cashRefunded: 60,
              returnedCogs: 30,
              items: [
                { saleItemId: "li-1", quantity: 2, refundAmount: 60, returnCondition: "RESALABLE", restockedQuantity: 2, reversedCogs: 30 },
              ],
            },
          ],
        },
      ],
      batches: [
        { id: "b1", reference: "B-1", status: "ACTIVE", totalInvestment: 45, purchasedUnits: 3, remainingUnits: 3 },
      ],
    });

    assert.equal(summary.netSales, 0);
    assert.equal(summary.netCogs, 0);
    assert.equal(summary.grossProfit, 0);
    assert.equal(summary.cashCollected, 90);
    assert.equal(summary.cashRefunded, 90);
    assert.equal(summary.netCashCollected, 0);
    assert.equal(summary.reconciliation.allPassed, true);
  });
});

describe("Milestone — Automatic Batch Lifecycle Closure & Demo Filtering", () => {
  const batchesSvc = readRepoFile("src/lib/services/batches.ts");
  const salesSvc = readRepoFile("src/lib/services/sales.ts");
  const inventorySvc = readRepoFile("src/lib/services/inventory.ts");

  it("auto-closes ACTIVE batch strictly when totalPurchased > 0 and totalRemaining === 0, keeping 0-unit and remaining-stock batches ACTIVE", () => {
    // 1. Depleted batch -> AUTO_COMPLETE
    const closed = evaluateBatchCompletionDecision({
      status: "ACTIVE",
      batchItems: [{ quantityPurchased: 27, quantityRemaining: 0 }],
    });
    assert.equal(closed.shouldTransition, true);
    assert.equal(closed.nextStatus, "COMPLETED");
    assert.equal(closed.transitionType, "AUTO_COMPLETE");
    assert.equal(closed.sellThroughPct, 100);

    // 2. Zero-unit newly created batch -> stays ACTIVE
    const zeroBatch = evaluateBatchCompletionDecision({
      status: "ACTIVE",
      batchItems: [],
    });
    assert.equal(zeroBatch.shouldTransition, false);
    assert.equal(zeroBatch.nextStatus, "ACTIVE");

    // 3. Batch with remaining stock -> stays ACTIVE
    const partialBatch = evaluateBatchCompletionDecision({
      status: "ACTIVE",
      batchItems: [{ quantityPurchased: 27, quantityRemaining: 2 }],
    });
    assert.equal(partialBatch.shouldTransition, false);
    assert.equal(partialBatch.nextStatus, "ACTIVE");

    // 4. Completed batch with returned units does NOT silently reopen when allowReopen !== true
    const blockedReopen = evaluateBatchCompletionDecision({
      status: "COMPLETED",
      batchItems: [{ quantityPurchased: 27, quantityRemaining: 1 }],
      allowReopen: false,
    });
    assert.equal(blockedReopen.shouldTransition, false);
    assert.equal(blockedReopen.nextStatus, "COMPLETED");

    // 5. Explicit reopen allowed ONLY on void/resalable refund
    const explicitReopen = evaluateBatchCompletionDecision({
      status: "COMPLETED",
      batchItems: [{ quantityPurchased: 27, quantityRemaining: 1 }],
      allowReopen: true,
    });
    assert.equal(explicitReopen.shouldTransition, true);
    assert.equal(explicitReopen.nextStatus, "ACTIVE");
    assert.equal(explicitReopen.transitionType, "REOPEN");
  });

  it("detects empty/demo batches without deleting historical batch records and verifies batch locking + inventory reconciliation", () => {
    assert.equal(isDemoOrEmptyBatch({ reference: "try work", purchasedUnits: 0, totalInvestment: 0, netSales: 0 }), true);
    assert.equal(isDemoOrEmptyBatch({ reference: "BATCH-20261017-715", purchasedUnits: 27, totalInvestment: 589, netSales: 1140 }), false);

    assert.ok(batchesSvc.includes("reconcileActiveBatchesLifecycle"));
    assert.ok(batchesSvc.includes("BATCH_AUTO_COMPLETED"));
    assert.ok(batchesSvc.includes("BATCH_REOPENED"));
    assert.ok(batchesSvc.includes("productIds: lockProductIds"));
    assert.ok(batchesSvc.includes("batchIds: eligibleIds"));
    assert.ok(batchesSvc.includes("batchItemIds: lockBatchItemIds"));
    assert.ok(salesSvc.includes("allowReopen: false"));
    assert.ok(salesSvc.includes("allowReopen: true"));
    assert.ok(inventorySvc.includes("allowReopen: false"));

    // Inventory reconciliation: purchased = sold + remaining + otherMovementUnits
    const invPass = computeFinancialSummary({
      sales: [{ id: "s1", status: "COMPLETED", subtotal: 100, totalAmount: 100, totalCost: 50, amountPaid: 100, balanceDue: 0, salePayments: [{ amount: 100, paymentMethod: "CASH" }], saleItems: [{ id: "i1", productId: "p1", batchId: "b1", quantity: 8, revenue: 100, cost: 50 }] }],
      batches: [{ id: "b1", reference: "B1", status: "ACTIVE", totalInvestment: 100, purchasedUnits: 10, remainingUnits: 2, otherMovementUnits: 0 }],
    });
    assert.equal(invPass.reconciliation.checks.inventoryReconciles, true);
  });
});

describe("Hardening Milestone — Safe Payment Identity, Read-Only GETs, Concurrency, Inventory & Customer Credits", () => {
  it("Req 1 & 3: NEVER drops two legitimate identical payments 60s apart and surfaces ambiguous legacy pairs for review", () => {
    const merged = mergeRecordedSalePayments({
      saleId: "sale-two-50",
      salePayments: [
        {
          id: "sp-checkout",
          amount: 50,
          paymentMethod: "CASH",
          paymentDate: "2026-12-08T10:00:00.000Z",
          notes: "Checkout upfront payment",
          isVoided: false,
        },
      ],
      debtPayments: [
        {
          id: "dp-60s-later",
          amount: 50,
          paymentMethod: "CASH",
          paymentDate: "2026-12-08T10:01:00.000Z",
          notes: "Customer settled remaining balance",
          allocationBreakdown: [{ saleId: "sale-two-50", amountApplied: 50 }],
        },
      ],
    });

    assert.equal(merged.length, 2);
    assert.equal(
      merged.reduce((s, r) => s + r.amountPesewas, 0),
      10000
    );

    const ambiguous = detectAmbiguousLegacyPaymentPairs({
      saleId: "sale-two-50",
      salePayments: [
        {
          id: "sp-checkout",
          amount: 50,
          paymentMethod: "CASH",
          paymentDate: "2026-12-08T10:00:00.000Z",
          notes: "Checkout upfront payment",
        },
      ],
      debtPayments: [
        {
          id: "dp-60s-later",
          amount: 50,
          paymentMethod: "CASH",
          paymentDate: "2026-12-08T10:01:00.000Z",
          notes: "Customer settled remaining balance",
          allocationBreakdown: [{ saleId: "sale-two-50", amountApplied: 50 }],
        },
      ],
    });
    assert.equal(ambiguous.length, 1);
    assert.equal(ambiguous[0].timeDeltaMs, 60_000);
  });

  it("Req 2: deduplicates ONLY explicitly linked SalePayment <-> DebtPayment pairs via debtPaymentId or paymentRef", () => {
    const merged = mergeRecordedSalePayments({
      saleId: "sale-linked",
      salePayments: [
        {
          id: "sp-linked",
          amount: 50,
          paymentMethod: "CASH",
          paymentDate: "2026-12-08T10:00:00.000Z",
          debtPaymentId: "dp-linked",
          paymentRef: "DEBT:dp-linked",
          isVoided: false,
        },
      ],
      debtPayments: [
        {
          id: "dp-linked",
          amount: 50,
          paymentMethod: "CASH",
          paymentDate: "2026-12-08T10:05:00.000Z",
          allocationBreakdown: [{ saleId: "sale-linked", amountApplied: 50 }],
        },
      ],
    });

    assert.equal(merged.length, 1);
    assert.equal(merged[0].amountPesewas, 5000);
    assert.equal(merged[0].source, "SALE_PAYMENT");
  });

  it("Req 4, 5, 6, 7, 8 & 9: verifies GET endpoints are strictly read-only, toggleBatchStatus is removed, refund acquires canonical inventory locks, and TOCTOU is fixed", () => {
    const batchesSvc = readRepoFile("src/lib/services/batches.ts");
    const reportsSvc = readRepoFile("src/lib/services/reports.ts");
    const refundsSvc = readRepoFile("src/lib/services/refunds.ts");
    const batchItemsRoute = readRepoFile("src/app/api/batches/[id]/items/route.ts");
    const reconcileRoute = readRepoFile("src/app/api/batches/reconcile/route.ts");

    // Extract getBatches function body
    const getBatchesSlice = batchesSvc.slice(
      batchesSvc.indexOf("export async function getBatches("),
      batchesSvc.indexOf("export async function closeBatch(")
    );
    assert.ok(!getBatchesSlice.includes("reconcileActiveBatchesLifecycle"));
    assert.ok(!getBatchesSlice.includes(".update("));
    assert.ok(!batchesSvc.includes("export async function toggleBatchStatus"));

    // getBatchReport must NOT call reconcileActiveBatchesLifecycle
    const getBatchReportSlice = reportsSvc.slice(
      reportsSvc.indexOf("export async function getBatchReport("),
      reportsSvc.indexOf("export async function getExpenseReport(")
    );
    assert.ok(!getBatchReportSlice.includes("reconcileActiveBatchesLifecycle"));
    assert.ok(getBatchReportSlice.includes("inventoryTransaction.groupBy"));

    // Authorized maintenance reconcile endpoint
    assert.ok(reconcileRoute.includes('allowedRoles: ["OWNER"]'));
    assert.ok(reconcileRoute.includes("reconcileActiveBatchesLifecycle"));
    assert.ok(reconcileRoute.includes("BATCH_LIFECYCLE_RECONCILED"));

    // createSaleRefund acquires canonical Product ASC -> Batch ASC -> BatchItem ASC locks for RESALABLE
    assert.ok(refundsSvc.includes("acquireInventoryLocks(tx, {"));
    assert.ok(refundsSvc.includes("productIds: lockProductIds"));
    assert.ok(refundsSvc.includes("batchIds: lockBatchIds"));
    assert.ok(refundsSvc.includes("batchItemIds: lockBatchItemIds"));

    // Batch items route revalidates batch status inside transaction after lock
    const lockedIdx = batchItemsRoute.indexOf("acquireInventoryLocks(tx,");
    const revalIdx = batchItemsRoute.indexOf("lockedBatch");
    assert.ok(lockedIdx > 0 && revalIdx > lockedIdx);
  });

  it("Req 10: exercises runtime computeRefundLinesValidation for partial refunds, FIFO cost reversal, and over-refund rejection", () => {
    const saleItems = [
      { id: "si-sugar", productId: "p-sugar", batchId: "b1", quantity: 3, revenue: 60, cost: 30, costPesewas: 3000 },
      { id: "si-dove", productId: "p-dove", batchId: "b2", quantity: 2, revenue: 40, cost: 20, costPesewas: 2000 },
    ];

    // Step 1: Refund 1 RESALABLE Sugar (60 gross - 6 alloc disc = 54 net for 3 units = 18/unit net, 10/unit FIFO cost)
    const step1 = computeRefundLinesValidation({
      orderDiscountPesewas: 1000,
      saleItems,
      priorRefundItems: [],
      requestedItems: [{ saleItemId: "si-sugar", quantity: 1, returnCondition: "RESALABLE" }],
    });
    assert.equal(step1[0].refundAmountPesewas, 1800);
    assert.equal(step1[0].reversedCogsPesewas, 1000);
    assert.equal(step1[0].restockedQuantity, 1);

    // Step 2: Subsequent partial refund of 1 DAMAGED Sugar -> no restock, no COGS reversal
    const step2 = computeRefundLinesValidation({
      orderDiscountPesewas: 1000,
      saleItems,
      priorRefundItems: [
        { saleItemId: "si-sugar", quantity: 1, refundAmountPesewas: 1800, reversedCogsPesewas: 1000 },
      ],
      requestedItems: [{ saleItemId: "si-sugar", quantity: 1, returnCondition: "DAMAGED" }],
    });
    assert.equal(step2[0].refundAmountPesewas, 1800);
    assert.equal(step2[0].reversedCogsPesewas, 0);
    assert.equal(step2[0].restockedQuantity, 0);

    // Step 3: Attempting to refund 2 more Sugar when only 1 remains must throw
    assert.throws(
      () =>
        computeRefundLinesValidation({
          orderDiscountPesewas: 1000,
          saleItems,
          priorRefundItems: [
            { saleItemId: "si-sugar", quantity: 1, refundAmountPesewas: 1800, reversedCogsPesewas: 1000 },
            { saleItemId: "si-sugar", quantity: 1, refundAmountPesewas: 1800, reversedCogsPesewas: 0 },
          ],
          requestedItems: [{ saleItemId: "si-sugar", quantity: 2, returnCondition: "RESALABLE" }],
        }),
      /only 1 refundable remaining/
    );
  });

  it("Req 11 & 12: verifies excess CUSTOMER_CREDIT refund persistence & redemption without counting as cash or expense", () => {
    const schema = readRepoFile("prisma/schema.prisma");
    const refundsSvc = readRepoFile("src/lib/services/refunds.ts");
    const creditSvc = readRepoFile("src/lib/services/customer-credits.ts");
    const debtSvc = readRepoFile("src/lib/services/debt.ts");

    assert.ok(schema.includes("model CustomerCreditEntry {"));
    assert.ok(schema.includes("debtPaymentId  String?"));
    assert.ok(refundsSvc.includes("excessCustomerCreditP"));
    assert.ok(refundsSvc.includes('type: "REFUND_ISSUANCE"'));
    assert.ok(creditSvc.includes("redeemCustomerCredit"));
    assert.ok(creditSvc.includes("payoutCustomerCredit"));
    assert.ok(creditSvc.includes("acquireFailClosedAdvisoryLock"));
    assert.ok(debtSvc.includes("debtPaymentId: debtPayment.id"));
  });

  it("Req 13: reconciles inventory accurately when non-zero DAMAGE, LOSS, TESTER, ADJUSTMENT_OUT, ADJUSTMENT_IN & RETURN movements exist", () => {
    // 20 purchased: 10 sold - 2 resalable returned = 8 net sold; 1 damaged + 1 tester + 1 loss + 2 adj_out - 1 adj_in = 4 other; 8 remaining => 8 + 8 + 4 = 20
    const passRes = computeFinancialSummary({
      sales: [
        {
          id: "s-inv",
          status: "COMPLETED",
          subtotal: 400,
          discount: 0,
          totalAmount: 400,
          totalCost: 200,
          amountPaid: 400,
          balanceDue: 0,
          salePayments: [{ amount: 400, paymentMethod: "CASH" }],
          saleItems: [
            { id: "i1", productId: "p1", batchId: "b-mov", quantity: 10, revenue: 400, cost: 200 },
          ],
          refunds: [
            {
              id: "r1",
              refundAmount: 80,
              cashRefunded: 80,
              returnedCogs: 40,
              items: [
                {
                  saleItemId: "i1",
                  quantity: 2,
                  refundAmount: 80,
                  returnCondition: "RESALABLE",
                  restockedQuantity: 2,
                  reversedCogs: 40,
                },
              ],
            },
          ],
        },
      ],
      batches: [
        {
          id: "b-mov",
          reference: "BATCH-MOV",
          status: "ACTIVE",
          totalInvestment: 500,
          purchasedUnits: 20,
          remainingUnits: 8,
          inventoryMovements: {
            soldUnits: 10,
            resalableReturnUnits: 2,
            damagedUnits: 1,
            lossUnits: 1,
            testerUnits: 1,
            adjustmentOutUnits: 2,
            adjustmentInUnits: 1,
          },
        },
      ],
    });

    assert.equal(passRes.reconciliation.checks.inventoryReconciles, true);
    assert.equal(passRes.reconciliation.allPassed, true);
    assert.equal(passRes.batches[0].unitsSold, 8);
    assert.equal(passRes.batches[0].sellThroughPct, 40);

    // Unexplained 2-unit variance (remainingUnits = 6 instead of 8) MUST trigger inventoryReconciles = false
    const failRes = computeFinancialSummary({
      sales: [],
      batches: [
        {
          id: "b-bad",
          reference: "BATCH-BAD",
          status: "ACTIVE",
          totalInvestment: 100,
          purchasedUnits: 20,
          remainingUnits: 6,
          inventoryMovements: {
            soldUnits: 10,
            resalableReturnUnits: 2,
            damagedUnits: 1,
            lossUnits: 1,
            testerUnits: 1,
            adjustmentOutUnits: 2,
            adjustmentInUnits: 1,
          },
        },
      ],
    });
    assert.equal(failRes.reconciliation.checks.inventoryReconciles, false);
    assert.equal(failRes.reconciliation.allPassed, false);
  });

  it("Req 14, 15 & 16: allocates mixed-batch payments in exact pesewas without rounding drift, excludes CANCELLED/REVERSED expenses, and unifies dashboards", () => {
    // 1000 pesewas split equally across 3 batches -> 334 + 333 + 333 === 1000
    const alloc = allocateAmountAcrossGroupsPesewas(1000, [
      { id: "b1", weightPesewas: 3300 },
      { id: "b2", weightPesewas: 3300 },
      { id: "b3", weightPesewas: 3300 },
    ]);
    assert.equal(alloc.get("b1") + alloc.get("b2") + alloc.get("b3"), 1000);
    assert.equal(alloc.get("b1"), 334);
    assert.equal(alloc.get("b2"), 333);
    assert.equal(alloc.get("b3"), 333);

    // Cancelled & reversed expenses excluded cleanly
    const expSummary = computeFinancialSummary({
      sales: [
        {
          id: "s-exp",
          status: "COMPLETED",
          subtotal: 200,
          totalAmount: 200,
          totalCost: 80,
          amountPaid: 200,
          balanceDue: 0,
          salePayments: [{ amount: 200, paymentMethod: "CASH" }],
          saleItems: [{ id: "i1", productId: "p1", batchId: "b1", quantity: 2, revenue: 200, cost: 80 }],
        },
      ],
      expenses: [
        { id: "e-ok", amount: 30, status: "POSTED" },
        { id: "e-can", amount: 100, status: "CANCELLED" },
        { id: "e-rev", amount: 50, status: "REVERSED" },
      ],
      batches: [{ id: "b1", reference: "B1", status: "COMPLETED", totalInvestment: 80, purchasedUnits: 2, remainingUnits: 0 }],
    });
    assert.equal(expSummary.operatingExpenses, 30);
    assert.equal(expSummary.netProfit, 90); // 200 - 80 - 30
    assert.equal(expSummary.reconciliation.allPassed, true);

    // Dashboard, Profit, and Collections services all import reporting-engine single source of truth
    const dash = readRepoFile("src/components/dashboard/InteractiveDashboard.tsx");
    const profitSvc = readRepoFile("src/lib/services/profit.ts");
    const collectionsSvc = readRepoFile("src/lib/services/collections.ts");
    const collectionsCalc = readRepoFile("src/lib/calculations/collections.ts");
    assert.ok(dash.includes("computeFinancialSummary"));
    assert.ok(profitSvc.includes("computeFinancialSummary"));
    assert.ok(profitSvc.includes('notIn: ["CANCELLED", "REVERSED"]'));
    assert.ok(collectionsSvc.includes("salePayments"));
    assert.ok(collectionsCalc.includes("mergeRecordedSalePayments"));
  });

  it("Stock Edit Hardening: updateBatchItem preserves FIFO/consumed guards, logs PURCHASE delta, and reconciles inventory", () => {
    const batchesSrc = readRepoFile("src/lib/services/batches.ts");
    const routeSrc = readRepoFile("src/app/api/batches/[id]/items/[itemId]/route.ts");
    const batchDetailUi = readRepoFile("src/app/(op)/batches/[id]/page.tsx");
    const productsUi = readRepoFile("src/app/(op)/products/page.tsx");

    assert.ok(batchesSrc.includes("export async function updateBatchItem"));
    assert.ok(batchesSrc.includes("acquireInventoryLocks(tx"));
    assert.ok(batchesSrc.includes('batch.status !== "ACTIVE"'));
    assert.ok(batchesSrc.includes("quantityPurchased < consumedUnits"));
    assert.ok(batchesSrc.includes("Unit cost cannot be changed after sales or stock deductions have started"));
    assert.ok(batchesSrc.includes("syncBatchStatus(tx, batch.id"));

    assert.ok(routeSrc.includes('allowedRoles: ["OWNER"]'));
    assert.ok(routeSrc.includes("BATCH_ITEM_UPDATED"));
    assert.ok(routeSrc.includes("updateBatchItem"));

    assert.ok(batchDetailUi.includes("Edit Batch Stock"));
    assert.ok(productsUi.includes("Stock Quantity (Units)"));

    // Verify reconciliation after editing purchased quantity (e.g., corrected from 10 -> 14 after 3 units sold)
    const editedSummary = computeFinancialSummary({
      sales: [
        {
          id: "s-edit",
          status: "COMPLETED",
          subtotal: 300,
          totalAmount: 300,
          totalCost: 120,
          amountPaid: 300,
          balanceDue: 0,
          salePayments: [{ amount: 300, paymentMethod: "CASH" }],
          saleItems: [{ id: "i-edit", productId: "p-edit", batchId: "b-edit", quantity: 3, revenue: 300, cost: 120 }],
        },
      ],
      batches: [
        {
          id: "b-edit",
          reference: "BATCH-EDIT-1",
          status: "ACTIVE",
          totalInvestment: 560, // 14 * 40
          purchasedUnits: 14,
          remainingUnits: 11,
          inventoryMovements: {
            soldUnits: 3,
            resalableReturnUnits: 0,
            damagedUnits: 0,
            lossUnits: 0,
            testerUnits: 0,
            adjustmentOutUnits: 0,
            adjustmentInUnits: 0,
          },
        },
      ],
    });
    assert.equal(editedSummary.reconciliation.checks.inventoryReconciles, true);
    assert.equal(editedSummary.reconciliation.allPassed, true);
  });
});
