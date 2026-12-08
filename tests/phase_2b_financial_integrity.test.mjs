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
  deriveSaleFinancials,
  computeFinancialSummary,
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
    assert.ok(refundsSvc.includes("refundable remaining"));
    assert.ok(refundsSvc.includes('l.returnCondition === "RESALABLE" && l.restockedQuantity > 0'));
    assert.ok(refundsSvc.includes('type: "RETURN"'));
    assert.ok(refundsSvc.includes("await syncBatchStatus(tx, bId)"));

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
    assert.ok(refundRoute.includes('allowedRoles: ["OWNER"]'));
    assert.ok(refundRoute.includes("SALE_REFUNDED"));
  });
});
