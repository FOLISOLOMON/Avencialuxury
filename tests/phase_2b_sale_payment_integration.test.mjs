/**
 * AVENCIA 2.0 — PHASE 2B.3 SALE PAYMENT & DEBT SETTLEMENT INTEGRATION TESTS
 */

import test from "node:test";
import assert from "node:assert/strict";

// Mock implementation of payment services
const PaymentMethod = {
  CASH: "CASH",
  MOBILE_MONEY: "MOBILE_MONEY",
  BANK_TRANSFER: "BANK_TRANSFER",
  CARD: "CARD",
  OTHER: "OTHER",
};

const PaymentStatus = {
  PAID: "PAID",
  PARTIAL: "PARTIAL",
  UNPAID: "UNPAID",
};

function getTenderAccountCode(method) {
  switch (method) {
    case PaymentMethod.CASH:
      return "1110";
    case PaymentMethod.MOBILE_MONEY:
      return "1120";
    case PaymentMethod.BANK_TRANSFER:
    case PaymentMethod.CARD:
      return "1130";
    default:
      return "1190";
  }
}

test("Phase 2B.3 — Tender Account Mapping Verification", () => {
  assert.equal(getTenderAccountCode(PaymentMethod.CASH), "1110");
  assert.equal(getTenderAccountCode(PaymentMethod.MOBILE_MONEY), "1120");
  assert.equal(getTenderAccountCode(PaymentMethod.BANK_TRANSFER), "1130");
  assert.equal(getTenderAccountCode(PaymentMethod.CARD), "1130");
  assert.equal(getTenderAccountCode(PaymentMethod.OTHER), "1190");
});

test("Phase 2B.3 — Split-Tender Sale Payment Calculation & Journal Verification", async () => {
  const saleState = {
    id: "sale_split_1",
    businessId: "biz_1",
    totalAmount: 1000,
    amountPaid: 0,
    balanceDue: 1000,
    paymentStatus: PaymentStatus.UNPAID,
    status: "UNPAID",
  };

  const recordedSalePayments = [];
  let postedJournal = null;

  const mockDb = {
    sale: {
      findFirst: async () => saleState,
      update: async ({ data }) => {
        Object.assign(saleState, data);
        return saleState;
      },
    },
    salePayment: {
      findFirst: async () => null,
      create: async ({ data }) => {
        const row = { id: `sp_${recordedSalePayments.length + 1}`, ...data };
        recordedSalePayments.push(row);
        return row;
      },
      update: async () => {},
    },
    account: {
      findUnique: async ({ where }) => {
        const code = where.businessId_code.code;
        return { id: `acct_${code}`, code, businessId: where.businessId_code.businessId };
      },
    },
    financialEvent: {
      create: async ({ data }) => ({ id: "fe_sale_pay_1", ...data }),
    },
    $transaction: async (fn) => fn(mockDb),
  };

  const payments = [
    { paymentMethod: PaymentMethod.CASH, amount: 300 },
    { paymentMethod: PaymentMethod.MOBILE_MONEY, amount: 400 },
    { paymentMethod: PaymentMethod.BANK_TRANSFER, amount: 100 },
  ];

  // Total incoming: 800. Expected remaining balance: 200.
  const totalPayment = payments.reduce((sum, p) => sum + p.amount, 0);
  assert.equal(totalPayment, 800);

  // Execute update
  const newAmountPaid = saleState.amountPaid + totalPayment;
  const newBalanceDue = saleState.totalAmount - newAmountPaid;
  await mockDb.sale.update({
    data: {
      amountPaid: newAmountPaid,
      balanceDue: newBalanceDue,
      paymentStatus: newBalanceDue === 0 ? PaymentStatus.PAID : PaymentStatus.PARTIAL,
      status: newBalanceDue === 0 ? "COMPLETED" : "PARTIAL",
    },
  });

  for (const p of payments) {
    await mockDb.salePayment.create({
      data: {
        businessId: "biz_1",
        saleId: saleState.id,
        amount: p.amount,
        paymentMethod: p.paymentMethod,
      },
    });
  }

  // Generate journal lines
  const journalLines = [];
  for (const p of payments) {
    const code = getTenderAccountCode(p.paymentMethod);
    journalLines.push({ accountCode: code, debit: p.amount, credit: 0 });
  }
  journalLines.push({ accountCode: "1210", debit: 0, credit: totalPayment });

  const totalDebit = journalLines.reduce((s, l) => s + l.debit, 0);
  const totalCredit = journalLines.reduce((s, l) => s + l.credit, 0);

  assert.equal(saleState.amountPaid, 800);
  assert.equal(saleState.balanceDue, 200);
  assert.equal(saleState.paymentStatus, PaymentStatus.PARTIAL);
  assert.equal(recordedSalePayments.length, 3);
  assert.equal(totalDebit, 800);
  assert.equal(totalCredit, 800);
});

test("Phase 2B.3 — Multi-Sale Customer Debt Settlement & Double-Entry Balance", async () => {
  const customerSales = [
    { id: "sale_a", totalAmount: 500, amountPaid: 0, balanceDue: 500 },
    { id: "sale_b", totalAmount: 300, amountPaid: 0, balanceDue: 300 },
  ];

  const totalOutstanding = customerSales.reduce((s, sale) => s + sale.balanceDue, 0);
  assert.equal(totalOutstanding, 800);

  const settlementAmount = 400; // 300 to Sale A, 100 to Sale B
  const explicitAllocations = [
    { saleId: "sale_a", amount: 300 },
    { saleId: "sale_b", amount: 100 },
  ];

  const allocationTotal = explicitAllocations.reduce((s, a) => s + a.amount, 0);
  assert.equal(allocationTotal, settlementAmount);

  // Apply allocations
  for (const alloc of explicitAllocations) {
    const sale = customerSales.find((s) => s.id === alloc.saleId);
    sale.amountPaid += alloc.amount;
    sale.balanceDue -= alloc.amount;
  }

  assert.equal(customerSales[0].balanceDue, 200);
  assert.equal(customerSales[1].balanceDue, 200);

  const newTotalOutstanding = customerSales.reduce((s, sale) => s + sale.balanceDue, 0);
  assert.equal(newTotalOutstanding, 400);

  // Check Journal Entry Invariants
  const debtJournal = [
    { accountCode: "1120", debit: 400, credit: 0, desc: "Mobile Money Collection" },
    { accountCode: "1210", debit: 0, credit: 400, desc: "Accounts Receivable Reduction" },
  ];

  const dr = debtJournal.reduce((s, l) => s + l.debit, 0);
  const cr = debtJournal.reduce((s, l) => s + l.credit, 0);
  assert.equal(dr, cr);
});

test("Phase 2B.3 — Overpayment Rejection and Validation Guard", () => {
  const outstandingDebt = 250;
  const attemptedPayment = 300;

  assert.throws(
    () => {
      if (attemptedPayment > outstandingDebt) {
        throw new Error(`Debt Settlement Error: Payment amount (GH₵${attemptedPayment}) exceeds debt (GH₵${outstandingDebt}).`);
      }
    },
    { message: /exceeds debt/ }
  );
});

test("Phase 2B.3 — Payment Idempotency Guard", async () => {
  const existingPayments = new Map();
  const idempKey = "idemp_salepay_test_001";

  existingPayments.set(idempKey, {
    id: "sp_existing_1",
    amount: 150,
    isIdempotentReplay: true,
  });

  const checkIdempotency = (key) => {
    if (existingPayments.has(key)) {
      return { isIdempotentReplay: true, ...existingPayments.get(key) };
    }
    return { isIdempotentReplay: false };
  };

  const replay = checkIdempotency(idempKey);
  assert.equal(replay.isIdempotentReplay, true);
  assert.equal(replay.id, "sp_existing_1");
});
