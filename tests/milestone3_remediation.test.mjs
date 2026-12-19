import test from "node:test";
import assert from "node:assert/strict";

const {
  validateZeroCostConfirmation,
  computeFinancialSummary,
} = await import("../src/lib/calculations/reporting-engine.ts");

const {
  computeInfluencerAttributionMetrics,
  isSaleCostUnverified,
} = await import("../src/lib/marketing/promotions-core.ts");

const { runDeferredPostCommitTasks } = await import(
  "../src/lib/services/sales-post-commit.ts"
);

test("Milestone 3 Remediation — validateZeroCostConfirmation enforces explicit owner confirmation & reason", () => {
  assert.throws(
    () => validateZeroCostConfirmation({ unitCost: -1 }),
    /non-negative/i
  );

  assert.throws(
    () => validateZeroCostConfirmation({ unitCost: 0, isZeroCostConfirmed: false }),
    /explicit owner confirmation/i
  );

  assert.throws(
    () =>
      validateZeroCostConfirmation({
        unitCost: 0,
        isZeroCostConfirmed: true,
        zeroCostConfirmationReason: "  no ",
      }),
    /at least 3 characters/i
  );

  const confirmed = validateZeroCostConfirmation({
    unitCost: 0,
    isZeroCostConfirmed: true,
    zeroCostConfirmationReason: "  Supplier promotional bonus stock  ",
  });
  assert.equal(confirmed.isZeroCost, true);
  assert.equal(confirmed.isZeroCostConfirmed, true);
  assert.equal(confirmed.zeroCostConfirmationReason, "Supplier promotional bonus stock");

  const positive = validateZeroCostConfirmation({ unitCost: 145.5 });
  assert.equal(positive.isZeroCost, false);
  assert.equal(positive.isZeroCostConfirmed, false);
  assert.equal(positive.zeroCostConfirmationReason, null);
});

test("Milestone 3 Remediation — costCoverage distinguishes confirmed zero-cost from unverified zero-cost stock", () => {
  const positiveSummary = computeFinancialSummary({
    sales: [
      {
        id: "sale-pos",
        status: "COMPLETED",
        paymentStatus: "PAID",
        paymentMethod: "CASH",
        subtotal: 300,
        discount: 0,
        totalAmount: 300,
        totalCost: 120,
        amountPaid: 300,
        balanceDue: 0,
        saleItems: [
          {
            id: "si-pos",
            productId: "p1",
            quantity: 1,
            revenue: 300,
            cost: 120,
            isZeroCostConfirmed: false,
          },
        ],
      },
    ],
  });
  assert.equal(positiveSummary.costCoverage.hasUnverifiedZeroCost, false);
  assert.equal(positiveSummary.costCoverage.positiveCostLineCount, 1);
  assert.equal(positiveSummary.costCoverage.verifiedCostCoveragePercent, 100);
  assert.equal(positiveSummary.reconciliation.allPassed, true);

  const confirmedZeroSummary = computeFinancialSummary({
    sales: [
      {
        id: "sale-zc-ok",
        status: "COMPLETED",
        paymentStatus: "PAID",
        paymentMethod: "MOBILE_MONEY",
        subtotal: 300,
        discount: 10,
        totalAmount: 290,
        totalCost: 0,
        amountPaid: 290,
        balanceDue: 0,
        saleItems: [
          {
            id: "si-zc-ok",
            productId: "p2",
            quantity: 1,
            revenue: 300,
            cost: 0,
            isZeroCostConfirmed: true,
          },
        ],
      },
    ],
  });
  assert.equal(confirmedZeroSummary.grossProfit, 290);
  assert.equal(confirmedZeroSummary.costCoverage.hasUnverifiedZeroCost, false);
  assert.equal(confirmedZeroSummary.costCoverage.confirmedZeroCostLineCount, 1);
  assert.equal(confirmedZeroSummary.costCoverage.unverifiedZeroCostLineCount, 0);
  assert.equal(confirmedZeroSummary.costCoverage.verifiedCostCoveragePercent, 100);
  assert.equal(confirmedZeroSummary.reconciliation.allPassed, true);

  const unverifiedZeroSummary = computeFinancialSummary({
    sales: [
      {
        id: "sale-zc-unv",
        status: "COMPLETED",
        paymentStatus: "PAID",
        paymentMethod: "CASH",
        subtotal: 300,
        discount: 10,
        totalAmount: 290,
        totalCost: 0,
        amountPaid: 290,
        balanceDue: 0,
        saleItems: [
          {
            id: "si-zc-unv",
            productId: "p3",
            quantity: 1,
            revenue: 300,
            cost: 0,
            isZeroCostConfirmed: false,
          },
        ],
      },
    ],
  });
  assert.equal(unverifiedZeroSummary.costCoverage.hasUnverifiedZeroCost, true);
  assert.equal(unverifiedZeroSummary.costCoverage.unverifiedZeroCostSalesCount, 1);
  assert.equal(unverifiedZeroSummary.costCoverage.unverifiedZeroCostLineCount, 1);
  assert.equal(unverifiedZeroSummary.costCoverage.unverifiedZeroCostRevenue, 290);
  assert.equal(unverifiedZeroSummary.costCoverage.verifiedCostCoveragePercent, 0);
  assert.equal(unverifiedZeroSummary.reconciliation.allPassed, true);

  const mixedSummary = computeFinancialSummary({
    sales: [
      {
        id: "sale-m1",
        status: "COMPLETED",
        subtotal: 500,
        discount: 0,
        totalAmount: 500,
        totalCost: 200,
        amountPaid: 500,
        saleItems: [
          { id: "si-m1", productId: "p1", quantity: 1, revenue: 300, cost: 200, isZeroCostConfirmed: false },
          { id: "si-m2", productId: "p2", quantity: 1, revenue: 200, cost: 0, isZeroCostConfirmed: true },
        ],
      },
      {
        id: "sale-m2",
        status: "COMPLETED",
        subtotal: 300,
        discount: 10,
        totalAmount: 290,
        totalCost: 0,
        amountPaid: 290,
        saleItems: [
          { id: "si-m3", productId: "p3", quantity: 1, revenue: 300, cost: 0, isZeroCostConfirmed: false },
        ],
      },
      {
        id: "sale-m3-refunded",
        status: "REFUNDED",
        subtotal: 150,
        discount: 0,
        totalAmount: 150,
        totalCost: 0,
        amountPaid: 150,
        saleItems: [
          { id: "si-m4", productId: "p4", quantity: 1, revenue: 150, cost: 0, isZeroCostConfirmed: false },
        ],
        refunds: [
          {
            refundAmount: 150,
            cashRefunded: 150,
            items: [{ saleItemId: "si-m4", quantity: 1, refundAmount: 150, reversedCogs: 0 }],
          },
        ],
      },
    ],
  });
  assert.equal(mixedSummary.costCoverage.totalLines, 3);
  assert.equal(mixedSummary.costCoverage.positiveCostLineCount, 1);
  assert.equal(mixedSummary.costCoverage.confirmedZeroCostLineCount, 1);
  assert.equal(mixedSummary.costCoverage.unverifiedZeroCostLineCount, 1);
  assert.equal(mixedSummary.costCoverage.unverifiedZeroCostSalesCount, 1);
  assert.equal(mixedSummary.costCoverage.unverifiedZeroCostRevenue, 290);
  assert.equal(mixedSummary.costCoverage.verifiedCostCoveragePercent, 66.67);
  assert.equal(mixedSummary.reconciliation.allPassed, true);
});

test("Milestone 3 Remediation — Influencer attribution distinguishes confirmed zero-cost vs missing cost", () => {
  assert.equal(
    isSaleCostUnverified({
      totalAmount: 290,
      totalCost: 0,
      saleItems: [{ cost: 0, revenue: 290, isZeroCostConfirmed: false }],
    }),
    true
  );

  assert.equal(
    isSaleCostUnverified({
      totalAmount: 290,
      totalCost: 0,
      saleItems: [{ cost: 0, revenue: 290, isZeroCostConfirmed: true }],
    }),
    false
  );

  const unverifiedMetrics = computeInfluencerAttributionMetrics({
    applicationCount: 1,
    redemptions: [
      {
        status: "COMPLETED",
        discountAmount: 10,
        sale: {
          status: "COMPLETED",
          paymentStatus: "PAID",
          totalAmount: 290,
          totalCost: 0,
          saleItems: [{ cost: 0, revenue: 300, isZeroCostConfirmed: false }],
          refunds: [],
        },
      },
    ],
  });
  assert.equal(unverifiedMetrics.netAttributableRevenue, 290);
  assert.equal(unverifiedMetrics.profitContribution, null);

  const confirmedZeroMetrics = computeInfluencerAttributionMetrics({
    applicationCount: 1,
    redemptions: [
      {
        status: "COMPLETED",
        discountAmount: 10,
        sale: {
          status: "COMPLETED",
          paymentStatus: "PAID",
          totalAmount: 290,
          totalCost: 0,
          saleItems: [{ cost: 0, revenue: 300, isZeroCostConfirmed: true }],
          refunds: [],
        },
      },
    ],
  });
  assert.equal(confirmedZeroMetrics.netAttributableRevenue, 290);
  assert.equal(confirmedZeroMetrics.profitContribution, 290);
});

test("Milestone 3 Closure — runDeferredPostCommitTasks logs failures cleanly, isolates siblings, and omits PII", async () => {
  const logs = [];
  const logger = (message, payload) => {
    logs.push({ message, payload });
  };

  let siblingRan = false;
  let otherProductRan = false;

  const errWithCode = Object.assign(new Error("Connection reset for customer Abena Mensah 0551234567"), {
    code: "P1001",
  });

  const summary = await runDeferredPostCommitTasks(
    [
      {
        taskName: "sale_notification",
        businessId: "biz_123",
        saleId: "sale_456",
        run: async () => {
          siblingRan = true;
        },
      },
      {
        taskName: "inventory_transition",
        businessId: "biz_123",
        saleId: "sale_456",
        productId: "prod_fail",
        run: async () => {
          throw errWithCode;
        },
      },
      {
        taskName: "inventory_transition",
        businessId: "biz_123",
        saleId: "sale_456",
        productId: "prod_ok",
        run: async () => {
          otherProductRan = true;
        },
      },
    ],
    logger
  );

  assert.equal(summary.total, 3);
  assert.equal(summary.succeeded, 2);
  assert.equal(summary.failed, 1);
  assert.equal(siblingRan, true, "Sibling sale_notification must still complete");
  assert.equal(otherProductRan, true, "Other product inventory_transition must still complete");
  assert.equal(logs.length, 1);
  assert.equal(logs[0].message, "[Sales][DeferredPostCommitError]");
  assert.deepEqual(Object.keys(logs[0].payload).sort(), [
    "businessId",
    "errorCode",
    "errorMessage",
    "errorName",
    "event",
    "productId",
    "saleId",
    "taskName",
  ]);
  assert.equal(logs[0].payload.event, "DEFERRED_POST_COMMIT_TASK_FAILED");
  assert.equal(logs[0].payload.taskName, "inventory_transition");
  assert.equal(logs[0].payload.businessId, "biz_123");
  assert.equal(logs[0].payload.saleId, "sale_456");
  assert.equal(logs[0].payload.productId, "prod_fail");
  assert.equal(logs[0].payload.errorCode, "P1001");
  assert.equal("customerId" in logs[0].payload, false);
  assert.equal(logs[0].payload.errorMessage.includes("0551234567"), false);
  assert.equal(logs[0].payload.errorMessage.includes("[REDACTED_PHONE]"), true);

  // A throwing logger must never crash or abort remaining tasks
  let afterThrowRan = false;
  const throwingLogger = () => {
    throw new Error("Logging sink unavailable");
  };
  const safeRes = await runDeferredPostCommitTasks(
    [
      {
        taskName: "inventory_transition",
        businessId: "biz_123",
        saleId: "sale_789",
        productId: "prod_bad",
        run: async () => {
          throw new Error("Transient DB error");
        },
      },
      {
        taskName: "customer_preferences_recompute",
        businessId: "biz_123",
        saleId: "sale_789",
        run: async () => {
          afterThrowRan = true;
        },
      },
    ],
    throwingLogger
  );
  assert.equal(safeRes.succeeded, 1);
  assert.equal(safeRes.failed, 1);
  assert.equal(afterThrowRan, true);

  // Clean run emits zero error logs
  const cleanLogs = [];
  const okRes = await runDeferredPostCommitTasks(
    [
      {
        taskName: "sale_notification",
        businessId: "biz_123",
        saleId: "sale_ok",
        run: async () => {},
      },
    ],
    (msg, p) => cleanLogs.push({ msg, p })
  );
  assert.deepEqual(okRes, { total: 1, succeeded: 1, failed: 0 });
  assert.equal(cleanLogs.length, 0);
});
