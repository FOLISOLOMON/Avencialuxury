# AVENCIA LUXURY — SCENT CIRCLE & CUSTOMER CREDIT SYSTEM
## Master Implementation Plan & Technical Specification (Consolidated Rounds 1–8)

> **Status:** Planning & Architecture Complete — Ready for Read-Only Staging Audit & Final CEO Policy Sign-Off.  
> **Execution Boundary:** Zero application code, Prisma schema, database records, settings, migrations, or git history have been modified. Implementation begins **only** after explicit CEO approval.

---

## Table of Contents
1. [Executive Summary & Readiness Verdict](#1-executive-summary--readiness-verdict)
2. [Verified Existing Architecture & Accounting Execution Paths](#2-verified-existing-architecture--accounting-execution-paths)
3. [Final Proposed Database Architecture (Strictly Additive)](#3-final-proposed-database-architecture-strictly-additive)
4. [Global Deterministic Lock Hierarchy & Concurrency Controls](#4-global-deterministic-lock-hierarchy--concurrency-controls)
5. [Credit Allocation, Reservation & Grace Lifecycle](#5-credit-allocation-reservation--grace-lifecycle)
6. [Referral Eligibility, CEO Approval & Reversal Rules](#6-referral-eligibility-ceo-approval--reversal-rules)
7. [Mixed-Payment Refund Allocation & Boundary Rules](#7-mixed-payment-refund-allocation--boundary-rules)
8. [Complete General-Ledger Architecture & Cutover Reconciliation](#8-complete-general-ledger-architecture--cutover-reconciliation)
9. [POS & Online Checkout Integration + Discount Stacking](#9-pos--online-checkout-integration--discount-stacking)
10. [Staging Audit Security & Pre-Implementation Gate](#10-staging-audit-security--pre-implementation-gate)
11. [Phased Implementation Roadmap & Rollback Strategy](#11-phased-implementation-roadmap--rollback-strategy)
12. [Master Acceptance-Test Matrix (Isolated Staging Postgres)](#12-master-acceptance-test-matrix-isolated-staging-postgres)
13. [Remaining CEO Policy Decisions](#13-remaining-ceo-policy-decisions)

---

## 1. Executive Summary & Readiness Verdict

### Current Audit Finding
Avencia already has the core database models (`ReferralProgramSetting`, `ReferralCode`, `ReferralAttribution`, `CustomerCreditEntry`), referral reward issuance/reversal (`referrals.ts`), and credit balance math (`customer-credits.ts`). However, the end-to-end journey is **not yet operational** because:
1. **CEO Referrer Approval & Code Management** is missing (codes are auto-created only when a customer opens `/account`).
2. **Credit Redemption (`redeemCustomerCredit`)** is not wired to any API route, Desktop/Mobile POS (`/sales`, `/mobile/sell`), or Online Checkout (`/checkout`).
3. **Double-Entry GL Integration** is incomplete: `createSale()` does not post `SALE_CHECKOUT` (`Dr 1210 / Cr 4110`, `Dr 5110 / Cr 1310`), `createSaleRefund()` does not post `CUSTOMER_REFUND`, and `CustomerCreditEntry` does not post to `2230 Store Credit Liability` or `6130 Marketing`.
4. **Lot-Level Allocation, Expiry & Cross-Channel `FIRST_PAID_ORDER`** are not yet enforced.

### Channel Policy
- **Desktop & Mobile POS (`/sales`, `/mobile/sell`):** Immediate atomic credit redemption inside `createSale()` for selected CRM `Customer`s.
- **Public Online Storefront (`/checkout`):** **Authenticated `/account` customers only** (`avencia_customer_session` linked to CRM `Customer`), using 48-hour `RESERVE` holds. Guest checkout cannot redeem store credit.

### Readiness Verdict
- **Technical Design:** Complete and internally consistent across locking, allocation, refunds, grace entitlement, and double-entry accounting.
- **Pre-Implementation Gate:** **NOT READY FOR IMPLEMENTATION** until (1) an isolated read-only Neon staging branch (`STAGING_READONLY_DATABASE_URL`) is audited for `1210`, `1310`, `5110`, and `CustomerCreditEntry` cutover balances, and (2) the CEO signs off on the 4 policy decisions in Section 13.

---

## 2. Verified Existing Architecture & Accounting Execution Paths

| Scenario | Verified Existing Service & Flow | Records & GL Behaviour |
| :--- | :--- | :--- |
| **1. Fully Paid POS Sale** | `createSale()` ([sales.ts](file:///d:/Projects/Avencia%20Project/src/lib/services/sales.ts)) -> `recordSalePayments()` ([payment-ledger-integration.ts](file:///d:/Projects/Avencia%20Project/src/lib/services/payment-ledger-integration.ts)) | Writes `Sale`, `SaleItem`, `InventoryTransaction`, `BatchItem` decrement, `SalePayment`. Posts `SALE_PAYMENT` (`Dr 1110/1120/1130 / Cr 1210 AR`). **Does NOT post `SALE_CHECKOUT` (`Dr 1210 / Cr 4110`, `Dr 5110 / Cr 1310`).** |
| **2. Unpaid POS Sale** | `createSale()` (`amountPaid = 0`) | Writes `Sale` (`balanceDue = totalAmount`, `UNPAID`) and FIFO stock deduction. **Posts zero GL entries.** |
| **3. Partially Paid POS Sale** | `createSale()` -> `recordSalePayments()` (`0 < amountPaid < totalAmount`) | Writes `SalePayment` for partial amount; posts `SALE_PAYMENT` (`Dr Tender / Cr 1210`) for partial amount only. |
| **4. Debt Settlement** | `recordDebtPayment()` ([debt.ts](file:///d:/Projects/Avencia%20Project/src/lib/services/debt.ts)) / `recordCustomerDebtSettlement()` | Writes `DebtPayment`, updates `Sale.amountPaid` & `balanceDue`, posts `DEBT_PAYMENT` (`Dr Tender / Cr 1210`). |
| **5. Online Order Conversion** | `convertOnlineOrderToSale()` ([orders.ts](file:///d:/Projects/Avencia%20Project/src/lib/storefront/orders.ts)) -> `createSale()` (`amountPaid = 0`) -> `markOnlineOrderPaid()` | Starts `AWAITING_PAYMENT` (`UNPAID`); `markOnlineOrderPaid()` calls `recordSalePayments()` and auto-completes order to `COMPLETED`. |
| **6. Sale Refund** | `createSaleRefund()` ([refunds.ts](file:///d:/Projects/Avencia%20Project/src/lib/services/refunds.ts)) | Validates per-line quantity & `allocatedNetUnitPrice` (`computeRefundLinesValidation`), restocks `RESALABLE` items (`returnedCogsPesewas`), writes `REFUND_ISSUANCE` for excess `CUSTOMER_CREDIT`. **Does NOT post `CUSTOMER_REFUND` GL journal.** |
| **7. Cutover Gate** | `checkPostingCutoverEligibility()` ([expenses.ts](file:///d:/Projects/Avencia%20Project/src/lib/services/expenses.ts#L499-L553)) & `/api/accounting/cutover` | Fail-closed `Setting.cutoverActivatedAt` gate already used by `expenses`, `shipments`, `landed-cost`, and `supplier-finance`. |

---

## 3. Final Proposed Database Architecture (Strictly Additive)

1. **`ReferralCodeStatus` enum & `ReferralCode`:**
   - Enum: `PENDING_APPROVAL`, `APPROVED`, `SUSPENDED`, `REVOKED`.
   - Columns on `ReferralCode`: `status ReferralCodeStatus @default(PENDING_APPROVAL)`, `approvedById String?`, `approvedAt DateTime?`, `suspendedAt DateTime?`, `revokedAt DateTime?`, `statusReason String?`.
2. **`CustomerCreditEntryType` enum & `CustomerCreditEntry`:**
   - Add `CREDIT_RESERVATION`, `CREDIT_RESERVATION_RELEASE`, `CREDIT_EXPIRY`.
   - Columns: `remainingPesewas BigInt @default(0)`, `expiresAt DateTime?`, `reservationExpiresAt DateTime?`, `onlineOrderId String?`, `financialEventId String?`, `rootSourceEntryId String?`, `rootOrigin String?`, `restoredFromAllocationId String?`.
   - Index: `@@index([businessId, customerId, expiresAt, remainingPesewas])`.
3. **Append-Only `CustomerCreditAllocation` Event Ledger:**
   - Enum `CustomerCreditAllocationEventType`: `RESERVE`, `RELEASE`, `REDEEM`, `RESTORE`, `EXPIRE`, `REVERSE`.
   - Columns: `id`, `businessId`, `customerId`, `sourceEntryId` (FK -> `CustomerCreditEntry`), `eventType`, `triggerEntryId` (FK -> `CustomerCreditEntry`), `parentAllocationId` (self-FK: `RELEASE`/`REDEEM` -> `RESERVE`; `RESTORE` -> `REDEEM`), `onlineOrderId`, `saleId`, `saleRefundId`, `amountPesewas BigInt`, `idempotencyKey String @unique`, `createdAt`.
   - **Terminal-State Partial Unique Index (PostgreSQL):**
     ```sql
     CREATE UNIQUE INDEX "CustomerCreditAllocation_single_terminal_outcome_idx"
     ON "CustomerCreditAllocation" ("parentAllocationId")
     WHERE "parentAllocationId" IS NOT NULL
       AND "eventType" IN ('RELEASE', 'REDEEM', 'REVERSE', 'EXPIRE');
     ```
4. **`CustomerCreditGraceClaim` (Atomic One-Time Grace Entitlement):**
   - Columns: `id`, `businessId`, `rootSourceEntryId String @unique`, `claimedByRefundId String`, `claimedAt DateTime`, `graceExpiresAt DateTime`.
5. **`Sale`, `OnlineOrder` & `PromoCode`:**
   - `Sale`: `creditApplied Decimal @default(0) @db.Decimal(12, 2)`, `creditAppliedPesewas BigInt @default(0)`.
   - `OnlineOrder`: `storeCreditApplied Decimal @default(0) @db.Decimal(12, 2)`, `creditReservationExpiresAt DateTime?`.
   - `PromoCode`: optional `customerId String?` (`Customer?` FK for future ambassador linkage; commissions remain out of scope).
6. **Chart of Accounts (`financial-core.ts`):**
   - `2230`: `Liability: Customer Store Credit & Referral Liability` (`LIABILITY`, `CREDIT`).
   - `4190`: `Revenue: Store Credit Breakage Income` (`REVENUE`, `CREDIT`, if selected by CEO).

---

## 4. Global Deterministic Lock Hierarchy & Concurrency Controls

Every transaction in the system—including post-commit transactions—strictly obeys this ascending lock hierarchy:

$$\text{1. } \texttt{referral\_buyer:\{phone\}} \;\rightarrow\; \text{2. } \texttt{online\_order\_credit:\{orderId\}}\uparrow \;\rightarrow\; \text{3. } \texttt{cust\_credit:\{customerId\}} \;\rightarrow\; \text{4. } \texttt{refund:\{saleId\}} \;\rightarrow\; \text{5. } \texttt{inventory (Product}\uparrow\text{, Batch}\uparrow\text{, BatchItem}\uparrow\text{)} \;\rightarrow\; \text{6. } \texttt{sale\_pay:\{saleId\}} \;\rightarrow\; \text{7. } \texttt{referral\_reward:\{saleId\}}$$

| Operation | Exact Lock Acquisition Order |
| :--- | :--- |
| **POS Sale (no credit)** | `5. inventory` -> `6. sale_pay:{saleId}` |
| **POS Credit Redemption** | `3. cust_credit:{customerId}` -> `5. inventory` -> `6. sale_pay:{saleId}` |
| **Online Reservation** | `1. referral_buyer:{phone}` (if referral) -> `3. cust_credit:{customerId}` |
| **Online Conversion** | `2. online_order_credit:{orderId}` -> `3. cust_credit:{customerId}` -> `5. inventory` -> `6. sale_pay:{saleId}` |
| **Reservation Release / Expiry** | `2. online_order_credit:{orderId}` -> `3. cust_credit:{customerId}` |
| **Sale Refund + Credit Restoration** | `3. cust_credit:{customerId}` -> `4. refund:{saleId}` -> `5. inventory` |
| **Referral Reward Issuance** | Pre-resolve `referrerCustomerId` -> `3. cust_credit:{referrerCustomerId}` -> `7. referral_reward:{saleId}` |
| **Referral Reversal** | Pre-read `referrerCustomerId` & reserved `onlineOrderId`s -> `2. online_order_credit:{orderId}` (ASC) -> `3. cust_credit:{referrerCustomerId}` -> `7. referral_reward:{saleId}` |

- **Deadlocks & Retries:** Bounded retry wrapper (max 3 attempts, jittered backoff) on PostgreSQL `40P01`. Deterministic `idempotencyKey`s prevent duplicate writes on retry.

---

## 5. Credit Allocation, Reservation & Grace Lifecycle

### A. FIFO Consumption & Reservation Lifecycle
- **Eligible Lots:** `type IN ('REFERRAL_REWARD', 'REFUND_ISSUANCE')`, `remainingPesewas > 0`, `(expiresAt IS NULL OR expiresAt > now)`.
- **FIFO Sort:** `expiresAt ASC NULLS LAST, createdAt ASC, id ASC`.
- **48-Hour Online Reservation:**
  - **Retain:** `AWAITING_REVIEW`, `CONFIRMED`, `PROCESSING`, `READY_FOR_DELIVERY` (until converted or `48h` `creditReservationExpiresAt`).
  - **Auto-Release:** `CANCELLED`, `REJECTED`, or `AWAITING_REVIEW`/`CONFIRMED` past `48h`.
  - **Expiry While Reserved:** If `sourceEntry.expiresAt <= now` at release time, `remainingPesewas` stays `0` and immediately records `CREDIT_EXPIRY` + expiry GL journal.
  - **Late Conversion (after `48h` release):** Re-attempts FIFO allocation; if insufficient, blocks conversion cleanly for owner outreach.
  - **Multiple Reservations:** Permitted up to `availableRemainingPesewas`, serialized by `cust_credit:{customerId}`.

### B. Root-Source Grace Entitlement (One-Time 14-Day Return Window)
- Every `REFERRAL_REWARD` sets `rootSourceEntryId = self.id`. Restored `REFUND_ISSUANCE` lots inherit their parent's `rootSourceEntryId`.
- If a validly redeemed credit is returned **before** `expiresAt`: restored lot inherits `expiresAt` (no extension).
- If returned **on/after** `expiresAt`: atomically inserts `CustomerCreditGraceClaim` (`@unique rootSourceEntryId`, `graceExpiresAt = refundDate + 14d`).
  - Subsequent partial refunds on the same sale inherit the **same fixed `graceExpiresAt`** (never extended).
  - Subsequent buy-and-return cycles after `graceExpiresAt` see `CustomerCreditGraceClaim` already exists and immediately expire (`CREDIT_EXPIRY`).

---

## 6. Referral Eligibility, CEO Approval & Reversal Rules

### A. CEO Approval & Migration
- Migration sets all pre-existing `ReferralCode` rows to `status = 'PENDING_APPROVAL'`, `isActive = false` (no auto-approval).
- `issueReferralRewardForSale()` and `reverseReferralRewardForSale()` inspect `ReferralAttribution.status` and `Sale.paymentStatus` (not `ReferralCode.status`), preserving all pre-migration `PENDING` attributions and earned credits.
- CEO searches CRM `Customer`s in `/marketing` -> `ReferralsTab.tsx` to **Approve & Assign Code**, **Suspend**, **Reactivate**, or **Revoke**.

### B. Cross-Channel `FIRST_PAID_ORDER` Eligibility
Qualifies **only if** buyer has `0` active/claimed `ReferralAttribution`s (`PENDING` or `REWARDED`) AND `0` prior paid purchases across POS and Online:
- **Disqualifies:** Fully paid POS `Sale` (`COMPLETED`, `PAID`), fully paid `OnlineOrder` (`PAID`/`COMPLETED`), partially refunded paid `Sale`.
- **Does Not Disqualify:** Unpaid/partial sales (though an existing `PENDING` `ReferralAttribution` still blocks stacking), cancelled/rejected/abandoned online orders, `VOIDED` sales, and fully refunded (`REFUNDED`) purchases *(CEO Decision #4)*.

### C. Referral Reversals (All Scenarios)
1. **Available (`remaining = 30`):** Reverses GH₵ 30 -> `Dr 2230 30 / Cr 6130 30`.
2. **Reserved on Unconverted Online Order (GH₵ 20 reserved, GH₵ 10 available):** Cancels reservation (`RELEASE` + `OnlineOrder.storeCreditApplied = 0` + owner alert), reverses full GH₵ 30 -> `Dr 2230 30 / Cr 6130 30`. Invalid reservation cannot convert.
3. **Partially Redeemed (GH₵ 20 spent, GH₵ 10 left):** Reverses **only unspent GH₵ 10** -> `Dr 2230 10 / Cr 6130 10`; spent GH₵ 20 logged as `unrecoveredPromoCostPesewas = 2000` in `AuditLog` (no negative balance).
4. **Fully Redeemed / Already Expired (`remaining = 0`):** `ReferralAttribution.status = REVERSED`, `REFERRAL_REVERSAL` (`amount = 0`); **no GL entry**.
5. **Unrelated Rewards (`Lot R2`):** Untouched because reversal targets only `Lot R1` (`referralAttributionId`).

---

## 7. Mixed-Payment Refund Allocation & Boundary Rules

### Deterministic Integer-Pesewa Algorithm
1. Enforce per-`saleItemId`: `requestedQty <= saleItem.quantity - sum(priorRefundItem.quantity)` and `requestedRefundP <= saleNetP - priorRefundedP`.
2. `balanceReductionP = min(currentBalanceDueP, requestedRefundP)`; `remainingRefundableP = requestedRefundP - balanceReductionP`.
3. `remainingCashCapP = amountPaidP - priorCashRefundedP`; `remainingCreditCapP = creditAppliedP - priorCreditRestoredP`.
4. **If `refundMethod === "CUSTOMER_CREDIT"`:** `cashRefundedP = 0`; `creditRestoreP = min(remainingCreditCapP, remainingRefundableP)`; `excessCreditP = remainingRefundableP - creditRestoreP`.
5. **If Cash/MoMo/Bank:** Proportional split `creditRestoreP = min(remainingCreditCapP, round(remainingRefundableP * remainingCreditCapP / (remainingCashCapP + remainingCreditCapP)))`; `cashRefundedP = min(remainingCashCapP, remainingRefundableP - creditRestoreP)` (with any 1-pesewa rounding residual absorbed within caps).

### Worked Examples
- **Mixed (GH₵ 50 = GH₵ 30 Credit + GH₵ 20 Cash; Return GH₵ 25):** Restores **GH₵ 15.00 Credit** + **GH₵ 10.00 Cash**. Second return of GH₵ 25 restores remaining **GH₵ 15.00 Credit** + **GH₵ 10.00 Cash**.
- **Outstanding Balance (GH₵ 50 = GH₵ 20 Credit + GH₵ 10 Cash + GH₵ 20 `balanceDue`; Return GH₵ 35):** Reduces `balanceDue` by **GH₵ 20.00** -> remaining GH₵ 15.00 splits **GH₵ 10.00 Credit** + **GH₵ 5.00 Cash**.
- **Residual Pesewa (GH₵ 30 = GH₵ 10 Credit + GH₵ 20 Cash; Return GH₵ 10):** `round(1000 * 1000 / 3000) = 333` (**GH₵ 3.33 Credit**) + **GH₵ 6.67 Cash**. Second return of GH₵ 20 restores **GH₵ 6.67 Credit** + **GH₵ 13.33 Cash**.

---

## 8. Complete General-Ledger Architecture & Cutover Reconciliation

### Full Journal Matrix (Gated by `Setting.cutoverActivatedAt`)

| Event | Debit | Credit |
| :--- | :--- | :--- |
| **`SALE_CHECKOUT` (`createSale`)** | `1210 AR`: `totalAmount`<br>`4120 Discounts`: `discount`<br>`5110 COGS`: `totalCost` | `4110 Gross Sales`: `subtotal + giftWrapFee`<br>`1310 Inventory`: `totalCost` |
| **`SALE_PAYMENT` / `DEBT_PAYMENT`** | `1110/1120/1130 Tender`: `cashPaid` | `1210 AR`: `cashPaid` |
| **`CREDIT_REDEMPTION`** | `2230 Store Credit Liability`: `creditApplied` | `1210 AR`: `creditApplied` |
| **`REFERRAL_REWARD` Issuance** | `6130 Marketing & Influencers`: `reward` | `2230 Store Credit Liability`: `reward` |
| **`REFERRAL_REVERSAL` (Unspent)** | `2230 Store Credit Liability`: `unspent` | `6130 Marketing & Influencers`: `unspent` |
| **`CREDIT_EXPIRY`** | `2230 Store Credit Liability`: `expired` | `6130 Marketing` *(referral)* or `4190 Breakage` *(non-referral)* |
| **`CUSTOMER_REFUND` (`createSaleRefund`)** | `4130 Sales Returns`: `refundAmount`<br>`1310 Inventory`: `returnedCogs` *(if resalable)* | `1210 AR`: `balanceReduction`<br>`1110/1120 Tender`: `cashRefunded`<br>`2230 Liability`: `creditRestore + excessCredit`<br>`5110 COGS`: `returnedCogs` |

### Sale Invariant (Integer Pesewas)
`totalAmountP === amountPaidP + creditAppliedP + balanceDueP` (Scenario A: `50 = 20 + 30 + 0`; Scenario B: `20 = 0 + 20 + 0` with **0 `SalePayment` rows**; Scenario C: `25 = 15 + 10 + 0`).

### Inventory (`1310`) & COGS (`5110`) Cutover Formulas
- **`1310` Inventory:** `sum(COALESCE(remainingCostPesewas, quantityRemaining * unitCost))` across **all** `BatchItem`s with `quantityRemaining > 0 OR remainingCostPesewas > 0` (flagging any `ARCHIVED` batch with residual value for CEO review). Independently reconciled against `InventoryTransaction` unit movements.
- **`5110` Net COGS:** `sum(Sale.totalCost where status != 'VOIDED') - sum(SaleRefund.returnedCogsPesewas) + sum(DAMAGE/LOSS/TESTER/ADJ_OUT cost) - sum(ADJ_IN cost)`.
- **Historical `CustomerCreditEntry` Opening Balances:** Audited customer-by-customer by origin (`REFERRAL_REWARD` -> `6130`/`3210`; `REFUND_ISSUANCE` -> `4130`/`3210`; `REVERSED`/`REDEEMED`/`EXPIRED` -> `0`; `ANOMALOUS` -> `UNRESOLVED_HOLD`). Zero fabricated historical journals and zero automatic `3420` plugs.

---

## 9. POS & Online Checkout Integration + Discount Stacking

### Authoritative 5-Step Stacking Order
1. **Merchandise Subtotal** (`sum(qty * unitPrice)`)
2. **Promotional / Referral Welcome Discount** (1 code per order; `PromoCode` and `ReferralCode` are mutually exclusive)
3. **Order Total** (`subtotal - discount + giftWrapFee`) -> determines `Sale.totalAmount` and `grossProfit`
4. **Store Credit Application** (`min(availableStoreCredit, orderTotal)`) -> `Sale.creditApplied` / `OnlineOrder.storeCreditApplied`
5. **Remaining Payable** (`orderTotal - creditApplied`) -> Cash / MoMo / Bank / Card or `balanceDue`

---

## 10. Staging Audit Security & Pre-Implementation Gate

Before running any cutover audit query:
1. Provision an isolated **Neon Staging Branch** from production at a documented `snapshot_ts`.
2. Verify `current_database()`, Neon branch ID, and non-production host.
3. Use a dedicated **`avencia_readonly`** role (`SELECT` only; zero `INSERT/UPDATE/DELETE/CREATE` or inherited write roles).
4. Ensure production `DATABASE_URL` is absent from the audit process.
5. Output report must log `branch_id`, `snapshot_ts`, `current_user`, and `read_only_verified = true`.

---

## 11. Phased Implementation Roadmap & Rollback Strategy

| Phase | Scope | Dependencies | Rollback / Safe Disablement |
| :--- | :--- | :--- | :--- |
| **Phase 0** | Read-only Staging Cutover Audit (`1210`, `1310`, `5110`, `2230`) + CEO sign-off on Section 13 | Staging branch + `avencia_readonly` | Read-only; zero mutations |
| **Phase 1** | Schema (`CustomerCreditAllocation`, `CustomerCreditGraceClaim`, `ReferralCodeStatus`, `Sale.creditApplied`, `OnlineOrder.storeCreditApplied`, COA `2230`/`4190`), `PENDING_APPROVAL` migration, FIFO engine | Phase 0 + CEO Sign-off | Additive DDL; clean rollback before first live use |
| **Phase 2** | Full GL postings (`SALE_CHECKOUT`, `CUSTOMER_REFUND`, `2230`, `6130`), `createSale()` credit redemption, 6-scenario reversals, proportional refunds & grace claims | Phase 1 | `FEATURE_STORE_CREDIT_REDEMPTION=false`; GL corrections via `reverseTransaction()` only |
| **Phase 3** | Online `CREDIT_RESERVATION` lifecycle (`48h` sweep, partial unique index) & cross-channel `FIRST_PAID_ORDER` locks | Phase 2 | `FEATURE_ONLINE_CREDIT_RESERVATION=false` |
| **Phase 4A** | CEO Referrer Search, Approval, Suspend/Revoke & Directory UI (`/marketing`) | Phase 1 | **Parallel with Phase 4B** |
| **Phase 4B** | POS (`/sales`, `/mobile/sell`, `ReceiptModal`) & Authenticated `/checkout`, `/online-orders`, `/customers` UI | Phase 2 & 3 | **Parallel with Phase 4A** |
| **Phase 5** | Full 15-group Staging Acceptance Suite -> CEO Production Cutover Sign-off -> Production Migration & Opening-Balance Reconciliation | Phase 4A & 4B | Strict staging gate before production |

---

## 12. Master Acceptance-Test Matrix (Isolated Staging Postgres)

1. **Scenarios A, B, C** (POS & Online Checkout) + **zero `SalePayment` rows on Scenario B**.
2. **FIFO across multiple lots** with different expiry dates (soonest-expiring first).
3. **Expiry sweep by origin** (`REFERRAL_REWARD` -> `6130`/`4190` vs non-expiring `REFUND_ISSUANCE`).
4. **Two separate partial refunds** on mixed-payment sale (proportional split + residual pesewa + line qty/value caps).
5. **Grace entitlement anti-abuse:** Two partial refunds sharing 1 fixed `graceExpiresAt`, and two buy-and-return cycles blocking a second grace extension.
6. **Referral reversals** (available, partially redeemed, fully redeemed, expired, unrelated Lot #2 untouched).
7. **Reserved-credit reversal** (GH₵ 30 earned -> GH₵ 20 reserved -> referred sale refunded -> reservation invalidated, conversion blocked).
8. **Concurrent POS redemption** & **Concurrent online release vs. conversion** (partial unique index `23505` + dual locks).
9. **48-hour reservation expiry** (including source lot expired while reserved).
10. **Historical opening-balance reconciliation** (`1210`, `1310`, `5110`, `2230` exact match; zero duplicate postings).
11. **Duplicate reward & journal prevention** (idempotent replays).
12. **Cross-channel `FIRST_PAID_ORDER`** (POS paid vs unpaid/voided/refunded vs concurrent checkouts).
13. **Discount stacking** (1 code max -> Order Total -> Store Credit -> Payable).
14. **Existing referral-code migration** (`PENDING_APPROVAL` blocks new uses while preserving existing `PENDING` attributions).
15. **Full GL Trial Balance check** (`sum(debits) === sum(credits)` across all transactions).

---

## 13. Remaining CEO Policy Decisions

1. **Referral Credit Expiry GL Account:** Reverse `6130 Marketing & Influencers` *(Recommended)* or credit `4190 Store Credit Breakage Income`?
2. **14-Day Return Grace Window:** Approve the one-time 14-day grace window for returns of merchandise bought with validly redeemed promo credit past its original expiry *(Recommended)* or enforce strict forfeiture?
3. **Refund After Credit Spent:** Absorb unrecovered spent reward & clamp at GH₵ 0 + `AuditLog` alert *(Recommended)* or allow negative clawback?
4. **Fully Refunded First Purchase:** Confirm it restores `FIRST_PAID_ORDER` eligibility *(Recommended: Yes)*.
5. **Cutover Opening-Balance Offsets:** Approve exact `MIGRATION_OPENING_BALANCE` offsets once the Phase 0 read-only staging audit produces the measured balances.
