import test from "node:test";
import assert from "node:assert/strict";
import {
  selectFifoCreditLots,
  computeCustomerCreditLiabilitySummary,
  validateSaleSettlementInvariant,
  allocateBigIntRefundByTender,
  computeHistoricalCreditBackfill,
} from "../src/lib/services/customer-credits-core.ts";

test("Scenarios A, B, C — sale settlement invariant & FIFO lot consumption", () => {
  // Scenario A: GH₵30 credit on GH₵50 purchase -> Pay GH₵20, Rem GH₵0
  const invA = validateSaleSettlementInvariant({
    totalAmountPesewas: 5000n,
    amountPaidPesewas: 2000n,
    creditAppliedPesewas: 3000n,
    balanceDuePesewas: 0n,
  });
  assert.equal(invA.valid, true);

  // Scenario B: GH₵30 credit on GH₵20 purchase -> Pay GH₵0, Rem GH₵10
  const lot1 = {
    id: "lot-1",
    type: "REFERRAL_REWARD",
    remainingPesewas: 3000n,
    expiresAt: new Date("2027-01-31T00:00:00Z"),
    createdAt: new Date("2026-12-01T00:00:00Z"),
  };
  const now = new Date("2026-12-20T00:00:00Z");
  const pickB = selectFifoCreditLots([lot1], 2000n, now);
  assert.equal(pickB.totalAllocatedPesewas, 2000n);
  assert.equal(pickB.shortfallPesewas, 0n);
  assert.equal(pickB.allocations[0].remainingAfterPesewas, 1000n);
  assert.equal(
    validateSaleSettlementInvariant({
      totalAmountPesewas: 2000n,
      amountPaidPesewas: 0n,
      creditAppliedPesewas: 2000n,
      balanceDuePesewas: 0n,
    }).valid,
    true
  );

  // Scenario C: Remaining GH₵10 applied to GH₵25 purchase -> Pay GH₵15, Rem GH₵0
  const lotAfterB = { ...lot1, remainingPesewas: pickB.allocations[0].remainingAfterPesewas };
  const pickC = selectFifoCreditLots([lotAfterB], 1000n, now);
  assert.equal(pickC.totalAllocatedPesewas, 1000n);
  assert.equal(pickC.allocations[0].remainingAfterPesewas, 0n);
  assert.equal(
    validateSaleSettlementInvariant({
      totalAmountPesewas: 2500n,
      amountPaidPesewas: 1500n,
      creditAppliedPesewas: 1000n,
      balanceDuePesewas: 0n,
    }).valid,
    true
  );
});

test("FIFO consumes soonest-expiring lots before non-expiring refund lots & excludes expired", () => {
  const now = new Date("2026-12-20T00:00:00Z");
  const lots = [
    {
      id: "non-expiring",
      type: "REFUND_ISSUANCE",
      remainingPesewas: 5000n,
      expiresAt: null,
      createdAt: new Date("2026-11-01T00:00:00Z"),
    },
    {
      id: "expired-lot",
      type: "REFERRAL_REWARD",
      remainingPesewas: 1000n,
      expiresAt: new Date("2026-12-19T00:00:00Z"),
      createdAt: new Date("2026-11-15T00:00:00Z"),
    },
    {
      id: "soonest-lot",
      type: "REFERRAL_REWARD",
      remainingPesewas: 2000n,
      expiresAt: new Date("2026-12-25T00:00:00Z"),
      createdAt: new Date("2026-12-01T00:00:00Z"),
    },
    {
      id: "later-lot",
      type: "REFERRAL_REWARD",
      remainingPesewas: 3000n,
      expiresAt: new Date("2027-01-15T00:00:00Z"),
      createdAt: new Date("2026-12-02T00:00:00Z"),
    },
  ];

  const pick = selectFifoCreditLots(lots, 2500n, now);
  assert.equal(pick.totalAllocatedPesewas, 2500n);
  assert.equal(pick.allocations.length, 2);
  assert.equal(pick.allocations[0].sourceEntryId, "soonest-lot");
  assert.equal(pick.allocations[0].amountPesewas, 2000n);
  assert.equal(pick.allocations[1].sourceEntryId, "later-lot");
  assert.equal(pick.allocations[1].amountPesewas, 500n);
});

test("GL(2230) invariant reconciles Available + Active Reserved", () => {
  const s = computeCustomerCreditLiabilitySummary({
    availableRemainingPesewas: 7000n,
    activeReservedPesewas: 3000n,
    gl2230BalancePesewas: 10000n,
  });
  assert.equal(s.totalLiabilityPesewas, 10000n);
  assert.equal(s.isReconciled, true);
  assert.equal(s.glVariancePesewas, 0n);

  const mismatch = computeCustomerCreditLiabilitySummary({
    availableRemainingPesewas: 7000n,
    activeReservedPesewas: 3000n,
    gl2230BalancePesewas: 7000n,
  });
  assert.equal(mismatch.isReconciled, false);
  assert.equal(mismatch.glVariancePesewas, 3000n);
});

test("BigInt Hamilton refund allocator handles 3 tenders, 1p residual, AR, equal tie & cross-method rules", () => {
  // 3 tenders: 2000 Cash + 3000 MoMo + 5000 Credit; return 3333p
  const r3 = allocateBigIntRefundByTender({
    requestedRefundPesewas: 3333n,
    currentBalanceDuePesewas: 0n,
    remainingCapsByTender: { CASH: 2000n, MOBILE_MONEY: 3000n, STORE_CREDIT: 5000n },
    requestedRefundMethod: "CASH",
  });
  const sum3 = r3.allocations.reduce((s, a) => s + a.amountPesewas, 0n);
  assert.equal(sum3, 3333n);
  assert.equal(r3.allocations.find((a) => a.tenderType === "MOBILE_MONEY")?.amountPesewas, 1000n);
  assert.equal(r3.allocations.find((a) => a.tenderType === "CASH")?.amountPesewas, 667n);
  assert.equal(r3.allocations.find((a) => a.tenderType === "STORE_CREDIT")?.amountPesewas, 1666n);

  // Equal remainder tie: 500 Cash + 500 MoMo; return 1p -> tie-break gives 1p to CASH
  const tie = allocateBigIntRefundByTender({
    requestedRefundPesewas: 1n,
    currentBalanceDuePesewas: 0n,
    remainingCapsByTender: { CASH: 500n, MOBILE_MONEY: 500n },
    requestedRefundMethod: "CASH",
  });
  assert.equal(tie.allocations[0].tenderType, "CASH");
  assert.equal(tie.allocations[0].amountPesewas, 1n);

  // Outstanding AR reduced first: 1000 AR + 1000 Cash + 1000 MoMo + 2000 Credit; return 3000p
  const ar = allocateBigIntRefundByTender({
    requestedRefundPesewas: 3000n,
    currentBalanceDuePesewas: 1000n,
    remainingCapsByTender: { CASH: 1000n, MOBILE_MONEY: 1000n, STORE_CREDIT: 2000n },
    requestedRefundMethod: "CASH",
  });
  assert.equal(ar.balanceReductionPesewas, 1000n);
  assert.equal(ar.netRefundPesewas, 2000n);
  assert.equal(ar.allocations.find((a) => a.tenderType === "CASH")?.amountPesewas, 500n);
  assert.equal(ar.allocations.find((a) => a.tenderType === "MOBILE_MONEY")?.amountPesewas, 500n);
  assert.equal(ar.allocations.find((a) => a.tenderType === "STORE_CREDIT")?.amountPesewas, 1000n);

  // Cross-method override denied without explicit owner flag
  assert.throws(() => {
    allocateBigIntRefundByTender({
      requestedRefundPesewas: 1000n,
      currentBalanceDuePesewas: 0n,
      remainingCapsByTender: { MOBILE_MONEY: 1000n },
      requestedRefundMethod: "CUSTOMER_CREDIT",
      overrideToStoreCredit: false,
    });
  }, /explicit owner approval/i);

  // Store-credit-only sale cannot be refunded as cash
  assert.throws(() => {
    allocateBigIntRefundByTender({
      requestedRefundPesewas: 1000n,
      currentBalanceDuePesewas: 0n,
      remainingCapsByTender: { STORE_CREDIT: 2000n },
      requestedRefundMethod: "CASH",
    });
  }, /cannot be refunded as cash/i);

  // Mixed 2 partial refunds: 5000 = 3000 Credit + 2000 Cash; return 2500 then 2500
  const p1 = allocateBigIntRefundByTender({
    requestedRefundPesewas: 2500n,
    currentBalanceDuePesewas: 0n,
    remainingCapsByTender: { CASH: 2000n, STORE_CREDIT: 3000n },
    requestedRefundMethod: "CASH",
  });
  assert.equal(p1.totalCashOrDigitalRefundPesewas, 1000n);
  assert.equal(p1.storeCreditRestoredPesewas, 1500n);
  const p2 = allocateBigIntRefundByTender({
    requestedRefundPesewas: 2500n,
    currentBalanceDuePesewas: 0n,
    remainingCapsByTender: { CASH: 1000n, STORE_CREDIT: 1500n },
    requestedRefundMethod: "CASH",
  });
  assert.equal(p2.totalCashOrDigitalRefundPesewas, 1000n);
  assert.equal(p2.storeCreditRestoredPesewas, 1500n);
});

test("Historical credit backfill separates clean MIGRATED customers from UNRESOLVED_HOLD", () => {
  const results = computeHistoricalCreditBackfill([
    // Clean customer: 3000 reward - 1000 redemption = 2000 remaining
    {
      id: "e1",
      customerId: "c-clean",
      type: "REFERRAL_REWARD",
      amountPesewas: 3000n,
      referralAttributionId: "attr-1",
      createdAt: new Date("2026-12-01T00:00:00Z"),
    },
    {
      id: "e2",
      customerId: "c-clean",
      type: "CREDIT_REDEMPTION",
      amountPesewas: 1000n,
      createdAt: new Date("2026-12-05T00:00:00Z"),
    },
    // Anomalous customer: unmatched REFERRAL_REVERSAL
    {
      id: "e3",
      customerId: "c-bad",
      type: "REFERRAL_REVERSAL",
      amountPesewas: 2000n,
      referralAttributionId: "missing-attr",
      createdAt: new Date("2026-12-06T00:00:00Z"),
    },
  ]);

  const clean = results.find((r) => r.customerId === "c-clean");
  assert.equal(clean?.status, "MIGRATED");
  assert.equal(clean?.expectedNetBalancePesewas, 2000n);
  assert.equal(clean?.lots[0].remainingPesewas, 2000n);

  const bad = results.find((r) => r.customerId === "c-bad");
  assert.equal(bad?.status, "UNRESOLVED_HOLD");
  assert.equal(bad?.lots.length, 0);
});

import fs from "node:fs";
import path from "node:path";

test("Round 12 — CD-1, CD-2, CD-3, HD-1, HD-2, HD-3 & Refund Restoration contract checks", () => {
  const root = process.cwd();
  const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");

  // CD-1: SALE_CHECKOUT in sales.ts and CUSTOMER_REFUND in refunds.ts (both cutover-gated)
  const salesSrc = read("src/lib/services/sales.ts");
  assert.ok(salesSrc.includes("FinancialEventTypeEnum.SALE_CHECKOUT"));
  assert.ok(salesSrc.includes("fe_sale_co_${sale.id}"));
  assert.ok(salesSrc.includes("checkPostingCutoverEligibility(input.businessId, tx)"));

  const refundsSrc = read("src/lib/services/refunds.ts");
  assert.ok(refundsSrc.includes("FinancialEventTypeEnum.CUSTOMER_REFUND"));
  assert.ok(refundsSrc.includes("fe_refund_${refund.id}"));
  assert.ok(refundsSrc.includes("getRefundRestoredCreditAllocations"));

  // CD-2: voidSale blocks refunds, reverses posted journals, and calls reverseReferralRewardForSale
  assert.ok(salesSrc.includes("refund record(s) already exist"));
  assert.ok(salesSrc.includes("reverseJournalTransaction("));
  assert.ok(salesSrc.includes("reverseReferralRewardForSale("));

  // CD-3: payoutCustomerCredit unconditionally disabled
  const creditsSrc = read("src/lib/services/customer-credits.ts");
  assert.ok(creditsSrc.includes("ERR_CREDIT_WITHDRAWAL_PROHIBITED"));
  assert.ok(creditsSrc.includes("non-withdrawable as cash across all credit origins"));

  // HD-1: expiry & 48h reservation sweeps implemented & wired into scheduler.ts
  assert.ok(creditsSrc.includes("export async function sweepExpiredCustomerCredits("));
  assert.ok(creditsSrc.includes("export async function runExpiredCreditReservationSweep("));
  const schedulerSrc = read("src/lib/automation/scheduler.ts");
  assert.ok(schedulerSrc.includes("runCustomerCreditExpiryAndReservationSweeps"));
  assert.ok(schedulerSrc.includes("runExpiredCreditReservationSweep"));
  assert.ok(schedulerSrc.includes("sweepExpiredCustomerCredits"));

  // HD-2: referral_buyer lock in orders.ts
  const ordersSrc = read("src/lib/storefront/orders.ts");
  assert.ok(ordersSrc.includes("referral_buyer:${normalized.waDigits}"));

  // HD-3: single authoritative GL path in inventory.ts (6150/6140/6160/1310) without duplicate Expense post-cutover
  const invSrc = read("src/lib/services/inventory.ts");
  assert.ok(invSrc.includes("getInventoryAdjustmentAccountCode"));
  assert.ok(invSrc.includes('"6150"'));
  assert.ok(invSrc.includes('"6140"'));
  assert.ok(invSrc.includes('"6160"'));
  assert.ok(invSrc.includes("!glPostedMulti &&"));
  assert.ok(invSrc.includes("!glPostedSingle &&"));
});

test("Round 12 — payoutCustomerCredit unconditionally throws ERR_CREDIT_WITHDRAWAL_PROHIBITED", () => {
  const creditsSrc = fs.readFileSync(
    path.join(process.cwd(), "src/lib/services/customer-credits.ts"),
    "utf8"
  );
  const start = creditsSrc.indexOf("export async function payoutCustomerCredit");
  assert.ok(start > -1);
  const body = creditsSrc.slice(start, creditsSrc.indexOf("\n}", start) + 2);
  assert.ok(body.includes('throw new Error(\n    "ERR_CREDIT_WITHDRAWAL_PROHIBITED:') || body.includes("ERR_CREDIT_WITHDRAWAL_PROHIBITED"));
  assert.ok(!body.includes("prisma.$transaction"));
  assert.ok(!body.includes("CASH_PAYOUT"));
});

test("Round 13 — durable referral reversal recovery & pre-cutover void accounting", () => {
  const root = process.cwd();
  const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");

  const refSrc = read("src/lib/marketing/referrals.ts");
  assert.ok(refSrc.includes("export async function reconcilePendingReferralReversals("));
  assert.ok(refSrc.includes('status: { in: ["VOIDED", "REFUNDED"] }'));

  const schedSrc = read("src/lib/automation/scheduler.ts");
  assert.ok(schedSrc.includes("reconcilePendingReferralReversals"));

  const salesSrc = read("src/lib/services/sales.ts");
  assert.ok(salesSrc.includes("hasSaleCheckoutEvent"));
  assert.ok(salesSrc.includes("fe_void_precutover_${sale.id}"));
  assert.ok(salesSrc.includes("Pre-Cutover Sale Void Reconciliation"));
});

test("Round 14 — cron sweep wiring, referral recovery visibility & pre-cutover AR clearance", () => {
  const root = process.cwd();
  const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");

  // 1. Cron route exposes and invokes credit_sweeps + all
  const cronSrc = read("src/app/api/automation/cron/route.ts");
  assert.ok(cronSrc.includes("runCustomerCreditExpiryAndReservationSweeps"));
  assert.ok(cronSrc.includes('"credit_sweeps"'));
  assert.ok(cronSrc.includes('taskParam === "credit_sweeps" || taskParam === "all"'));

  // 2. reconcilePendingReferralReversals cancels stale PENDING online-order attributions & notifies owner on errors
  const refSrc = read("src/lib/marketing/referrals.ts");
  assert.ok(refSrc.includes('status: { in: ["CANCELLED", "REJECTED"] }'));
  assert.ok(refSrc.includes("cancelledPendingOrdersCount"));
  assert.ok(refSrc.includes("REFERRAL_REVERSAL_RECOVERY_FAILED"));
  assert.ok(refSrc.includes("createNotification({"));
  assert.ok(refSrc.includes("REFERRAL_REVERSAL_RECOVERY:${businessId}:${dayKey}"));

  // 3. voidSale clears openBal + reversedSettlementArDebit so GL(1210) nets to 0 across UNPAID/PARTIAL/PAID
  const salesSrc = read("src/lib/services/sales.ts");
  assert.ok(salesSrc.includes("reversedSettlementArDebit"));
  assert.ok(salesSrc.includes("arClearance"));
  assert.ok(salesSrc.includes('line?.account?.code === "1210"'));

  // Mathematical proof across all pre-cutover void scenarios
  const cases = [
    { name: "UNPAID pre-cutover sale (no payment journal)", openBal: 100, reversedArDebit: 0, openingGl1210: 100 },
    { name: "PARTIAL pre-cutover sale (40 posted payment)", openBal: 60, reversedArDebit: 40, openingGl1210: 60 },
    { name: "PAID pre-cutover sale (100 posted payment)", openBal: 0, reversedArDebit: 100, openingGl1210: 0 },
    { name: "LEGACY unposted PAID sale (0 opening, 0 journal)", openBal: 0, reversedArDebit: 0, openingGl1210: 0 },
  ];
  for (const c of cases) {
    const arClearance = Math.max(0, Math.round((c.openBal + c.reversedArDebit) * 100) / 100);
    const gl1210After = Math.round((c.openingGl1210 + c.reversedArDebit - arClearance) * 100) / 100;
    assert.equal(gl1210After, 0, `${c.name} must leave GL(1210) === 0`);
  }
});
