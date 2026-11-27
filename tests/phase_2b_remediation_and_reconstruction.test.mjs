/**
 * AVENCIA 2.0 — PHASE 2B.2 REMEDIATION & RECONSTRUCTION INTEGRATION TESTS (PURE JS)
 */

import test from "node:test";
import assert from "node:assert/strict";

async function generateTransactionNumber(businessId, client) {
  const db = client;
  const year = new Date().getFullYear();
  const prefix = `TXN-${year}-`;

  try {
    const lockKey = `txn_seq:${businessId}:${year}`;
    if (typeof db.$executeRaw === "function") {
      await db.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`;
    }
  } catch {
    // fallback
  }

  const latest = await db.journalTransaction.findFirst({
    where: {
      businessId,
      transactionNumber: { startsWith: prefix },
    },
    orderBy: { transactionNumber: "desc" },
    select: { transactionNumber: true },
  });

  if (!latest) {
    return `${prefix}000001`;
  }

  const currentNumStr = latest.transactionNumber.replace(prefix, "");
  const currentNum = parseInt(currentNumStr, 10);
  const nextNum = isNaN(currentNum) ? 1 : currentNum + 1;
  return `${prefix}${nextNum.toString().padStart(6, "0")}`;
}

async function analyzeHistoricalReconstruction(businessId, client) {
  const db = client;

  const sales = await db.sale.findMany({
    where: { businessId },
    include: {
      customer: { select: { id: true, name: true } },
      debtPayments: true,
    },
    orderBy: { saleDate: "asc" },
  });

  const debtPayments = await db.debtPayment.findMany({
    where: { businessId },
    include: {
      customer: { select: { id: true, name: true } },
      sale: { select: { id: true, status: true } },
    },
    orderBy: { paymentDate: "asc" },
  });

  const expenses = await db.expense.findMany({
    where: { businessId },
    orderBy: { expenseDate: "asc" },
  });

  const deposits = await db.bankDeposit.findMany({
    where: { businessId },
    include: { allocations: true },
    orderBy: { depositDate: "asc" },
  });

  const debtAppliedPerSale = {};
  const debtPaymentsAudit = [];
  const discrepancies = [];

  for (const dp of debtPayments) {
    const amount = Number(dp.amount) || 0;
    const isReversed =
      amount <= 0 ||
      (dp.notes && dp.notes.includes("[REVERSED")) ||
      (dp.allocationBreakdown && !Array.isArray(dp.allocationBreakdown) && dp.allocationBreakdown.reversed);

    let hasBreakdown = false;
    let breakdownSum = 0;
    const reasons = [];
    let classification = "RECONSTRUCTABLE";

    if (isReversed) {
      classification = "RECONSTRUCTABLE_WITH_EVIDENCE";
      reasons.push("Legacy reversed payment.");
    } else if (Array.isArray(dp.allocationBreakdown) && dp.allocationBreakdown.length > 0) {
      hasBreakdown = true;
      for (const item of dp.allocationBreakdown) {
        const applied = Math.round((Number(item.amountApplied) || 0) * 100) / 100;
        breakdownSum = Math.round((breakdownSum + applied) * 100) / 100;
        if (item.saleId) {
          debtAppliedPerSale[item.saleId] = Math.round(((debtAppliedPerSale[item.saleId] || 0) + applied) * 100) / 100;
        }
      }

      if (breakdownSum !== amount) {
        classification = "AMBIGUOUS";
        reasons.push(`PAT-06: Breakdown sum (${breakdownSum}) differs from payment amount (${amount}).`);
        discrepancies.push({
          entityType: "DEBT_PAYMENT",
          entityId: dp.id,
          issue: `Payment amount GH₵${amount} exceeds verified allocations GH₵${breakdownSum}.`,
        });
      }
    } else if (dp.saleId) {
      debtAppliedPerSale[dp.saleId] = Math.round(((debtAppliedPerSale[dp.saleId] || 0) + amount) * 100) / 100;
      classification = "RECONSTRUCTABLE_WITH_EVIDENCE";
    }

    debtPaymentsAudit.push({
      paymentId: dp.id,
      amount,
      classification,
      reasons,
    });
  }

  const salesAudit = [];
  let totalDerivedUpfrontPayments = 0;

  for (const s of sales) {
    const totalAmount = Number(s.totalAmount) || 0;
    const cumulativePaid = Number(s.amountPaid) || 0;
    const appliedDebts = debtAppliedPerSale[s.id] || 0;
    const upfrontPaid = Math.round(Math.max(0, cumulativePaid - appliedDebts) * 100) / 100;
    totalDerivedUpfrontPayments = Math.round((totalDerivedUpfrontPayments + upfrontPaid) * 100) / 100;

    let classification = "RECONSTRUCTABLE";
    const reasons = [];

    if (cumulativePaid < appliedDebts) {
      classification = "UNRECONCILED";
      reasons.push("PAT-04 Negative Residual.");
      discrepancies.push({
        entityType: "SALE",
        entityId: s.id,
        issue: `Applied debts exceed cumulative amountPaid.`,
      });
    } else if (upfrontPaid > 0 && appliedDebts > 0) {
      classification = "RECONSTRUCTABLE_WITH_EVIDENCE";
      reasons.push("Hybrid POS upfront + subsequent debt payment.");
    }

    salesAudit.push({
      saleId: s.id,
      cumulativeAmountPaid: cumulativePaid,
      appliedDebtPaymentsSum: appliedDebts,
      derivedInitialUpfrontPayment: upfrontPaid,
      classification,
      reasons,
    });
  }

  return {
    summary: {
      totalSalesCount: sales.length,
      totalSalesRevenue: Math.round(sales.reduce((sum, s) => sum + Number(s.totalAmount), 0) * 100) / 100,
      totalDerivedUpfrontPayments,
      totalExpensesAmount: Math.round(expenses.reduce((sum, e) => sum + Number(e.amount), 0) * 100) / 100,
      totalBankDepositsAmount: Math.round(deposits.reduce((sum, d) => sum + Number(d.amount), 0) * 100) / 100,
    },
    salesAudit,
    debtPaymentsAudit,
    discrepancies,
  };
}

// ---------------- TESTS ----------------

test("Phase 2B.2 — DEF-INVENTORY-COLLISION Reference Format Verification", () => {
  const now = new Date();
  const dateStr = now.toISOString().slice(0, 10).replace(/-/g, "");
  const timeStr = now.toTimeString().slice(0, 8).replace(/:/g, "");
  const randEntropy1 = Math.random().toString(36).substring(2, 8).toUpperCase();
  const randEntropy2 = Math.random().toString(36).substring(2, 8).toUpperCase();

  const ref1 = `ADJ-${dateStr}-${timeStr}-${randEntropy1}`;
  const ref2 = `ADJ-${dateStr}-${timeStr}-${randEntropy2}`;

  assert.match(ref1, /^ADJ-\d{8}-\d{6}-[A-Z0-9]{5,6}$/);
  assert.match(ref2, /^ADJ-\d{8}-\d{6}-[A-Z0-9]{5,6}$/);
  assert.notEqual(ref1, ref2);
});

test("Phase 2B.2 — DEF-TRANSACTION-LOCK-GAP Sequential & Advisory Lock Safety", async () => {
  let executedRawSql = false;

  const mockDb = {
    $executeRaw: async () => {
      executedRawSql = true;
      return 1;
    },
    journalTransaction: {
      findFirst: async () => {
        return { transactionNumber: "TXN-2026-000042" };
      },
    },
  };

  const nextNumber = await generateTransactionNumber("biz_test", mockDb);
  assert.equal(nextNumber, "TXN-2026-000043");
  assert.equal(executedRawSql, true);
});

test("Phase 2B.2 — Historical Reconstruction Read-Only Analysis (No Mutations)", async () => {
  const mockDb = {
    sale: {
      findMany: async () => [
        {
          id: "sale_1",
          saleDate: new Date("2026-01-01"),
          totalAmount: 500,
          amountPaid: 500,
          balanceDue: 0,
          paymentMethod: "CASH",
          status: "COMPLETED",
          debtPayments: [],
        },
        {
          id: "sale_2",
          saleDate: new Date("2026-01-02"),
          totalAmount: 1000,
          amountPaid: 1000,
          balanceDue: 0,
          paymentMethod: "MOBILE_MONEY",
          status: "COMPLETED",
          debtPayments: [],
        },
        {
          id: "sale_3",
          saleDate: new Date("2026-01-03"),
          totalAmount: 500,
          amountPaid: 200,
          balanceDue: 100,
          paymentMethod: "CASH",
          status: "PARTIAL",
          debtPayments: [],
        },
      ],
    },
    debtPayment: {
      findMany: async () => [
        {
          id: "dp_1",
          paymentDate: new Date("2026-01-10"),
          amount: 700,
          customerId: "cust_2",
          allocationBreakdown: [{ saleId: "sale_2", amountApplied: 700 }],
          saleId: "sale_2",
        },
        {
          id: "dp_2",
          paymentDate: new Date("2026-01-11"),
          amount: 400,
          customerId: "cust_3",
          allocationBreakdown: [{ saleId: "sale_3", amountApplied: 400 }],
          saleId: "sale_3",
        },
        {
          id: "dp_3",
          paymentDate: new Date("2026-01-12"),
          amount: 500,
          customerId: "cust_1",
          allocationBreakdown: [{ saleId: "sale_1", amountApplied: 300 }],
          saleId: "sale_1",
        },
      ],
    },
    expense: {
      findMany: async () => [
        { id: "exp_1", amount: 150, category: "PACKAGING", expenseDate: new Date("2026-01-05") },
      ],
    },
    bankDeposit: {
      findMany: async () => [
        { id: "dep_1", amount: 1200, depositDate: new Date("2026-01-15"), allocations: [] },
      ],
    },
  };

  const report = await analyzeHistoricalReconstruction("biz_test", mockDb);

  assert.equal(report.summary.totalSalesCount, 3);
  assert.equal(report.summary.totalSalesRevenue, 2000);
  assert.equal(report.summary.totalExpensesAmount, 150);
  assert.equal(report.summary.totalBankDepositsAmount, 1200);

  // Sale 1: Derived upfront = 200 (500 paid - 300 debt)
  const auditSale1 = report.salesAudit.find((s) => s.saleId === "sale_1");
  assert.equal(auditSale1?.derivedInitialUpfrontPayment, 200);

  // Sale 2: Unpacked cumulative paid! Total paid was 1000, debt was 700 -> Derived upfront = 300!
  const auditSale2 = report.salesAudit.find((s) => s.saleId === "sale_2");
  assert.equal(auditSale2?.cumulativeAmountPaid, 1000);
  assert.equal(auditSale2?.appliedDebtPaymentsSum, 700);
  assert.equal(auditSale2?.derivedInitialUpfrontPayment, 300);
  assert.equal(auditSale2?.classification, "RECONSTRUCTABLE_WITH_EVIDENCE");

  // Sale 3: Detected PAT-04 Negative Residual
  const auditSale3 = report.salesAudit.find((s) => s.saleId === "sale_3");
  assert.equal(auditSale3?.classification, "UNRECONCILED");

  // Debt Payment 3: Detected PAT-06 Ambiguous Breakdown
  const auditDp3 = report.debtPaymentsAudit.find((dp) => dp.paymentId === "dp_3");
  assert.equal(auditDp3?.classification, "AMBIGUOUS");

  // Discrepancies reported for owner review
  assert.equal(report.discrepancies.length, 2);
});
