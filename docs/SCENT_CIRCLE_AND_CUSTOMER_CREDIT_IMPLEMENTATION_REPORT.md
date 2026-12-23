# Avencia Luxury — Scent Circle & Customer Credit System
## Detailed Implementation Documentation

> **Status:** Implemented & Verified Locally (Unit/Lifecycle Tests, TypeScript, ESLint, Next.js Production Build)  
> **Database Safety Confirmation:** **Zero migrations (`prisma migrate deploy` / `db push`) and zero database writes were executed against `.env`'s `DATABASE_URL` (live production).** Only `npx.cmd prisma generate` was executed locally.

---

## Table of Contents
1. [Executive Overview & Implemented Policy Defaults](#1-executive-overview--implemented-policy-defaults)
2. [Complete File Inventory](#2-complete-file-inventory)
3. [Database Schema & Additive Migration Details](#3-database-schema--additive-migration-details)
4. [Pure BigInt Core Engine & Inventory Costing Fix](#4-pure-bigint-core-engine--inventory-costing-fix)
5. [Services, Global Lock Hierarchy & Double-Entry GL Integration](#5-services-global-lock-hierarchy--double-entry-gl-integration)
6. [API Routes & Frontend UI Changes](#6-api-routes--frontend-ui-changes)
7. [End-to-End Business Flows (Scenarios A, B, C & CEO Approval)](#7-end-to-end-business-flows-scenarios-a-b-c--ceo-approval)
8. [Verification & Test Results](#8-verification--test-results)
9. [Staging Deployment & Production Cutover Runbook](#9-staging-deployment--production-cutover-runbook)

---

## 1. Executive Overview & Implemented Policy Defaults

This implementation completes the end-to-end **Avencia Scent Circle Referral & Unified Customer Credit System**, connecting CEO referrer approval, cross-channel referral acquisition, FIFO lot-level credit storage, POS & authenticated online credit redemption, tender-by-tender `BigInt` refund allocation, sale-void restoration, and cutover-gated double-entry General Ledger postings.

### Implemented CEO Policy Rules
1. **Referral Credit Expiry GL Counterpart:** `Dr 2230 Customer Store Credit Liability / Cr 6130 Marketing & Influencers` for referral rewards (`Cr 4190 Store Credit Breakage Income` for non-referral / exhausted grace expiries).
2. **One-Time 14-Day Return Grace Window:** Governed atomically by `CustomerCreditGraceClaim` (`@unique rootSourceEntryId`) when validly redeemed promotional credit is returned on or after its original expiry date.
3. **Cross-Method Refund Control:** Explicit owner override (`overrideToStoreCredit`) permits Cash/MoMo/Bank refunds to be issued as Store Credit (audited). Converting `STORE_CREDIT` into cash/MoMo/bank/card is strictly prohibited.
4. **Refund After Referral Credit Spent:** Unrecovered spent reward is absorbed and balance is clamped at `0` (logged to `AuditLog` as `unrecoveredPromoCostPesewas`). Unrelated reward lots are never touched.
5. **Fully Refunded First Purchase:** Excluded from prior paid purchase checks, restoring `FIRST_PAID_ORDER` eligibility.

---

## 2. Complete File Inventory

### Created Files
- [`prisma/migrations/20261223120000_scent_circle_credit_redemption_and_gl/migration.sql`](file:///d:/Projects/Avencia%20Project/prisma/migrations/20261223120000_scent_circle_credit_redemption_and_gl/migration.sql)
- [`src/lib/services/customer-credits-core.ts`](file:///d:/Projects/Avencia%20Project/src/lib/services/customer-credits-core.ts)
- [`src/app/api/marketing/referrals/customers/route.ts`](file:///d:/Projects/Avencia%20Project/src/app/api/marketing/referrals/customers/route.ts)
- [`src/app/api/marketing/referrals/codes/route.ts`](file:///d:/Projects/Avencia%20Project/src/app/api/marketing/referrals/codes/route.ts)
- [`src/app/api/marketing/referrals/codes/[id]/route.ts`](file:///d:/Projects/Avencia%20Project/src/app/api/marketing/referrals/codes/%5Bid%5D/route.ts)
- [`tests/scent_circle_credit_redemption.test.mjs`](file:///d:/Projects/Avencia%20Project/tests/scent_circle_credit_redemption.test.mjs)

### Modified Files
- **Schema & COA:** [`prisma/schema.prisma`](file:///d:/Projects/Avencia%20Project/prisma/schema.prisma), [`src/lib/services/financial-core.ts`](file:///d:/Projects/Avencia%20Project/src/lib/services/financial-core.ts)
- **Domain Services:** [`src/lib/services/customer-credits.ts`](file:///d:/Projects/Avencia%20Project/src/lib/services/customer-credits.ts), [`src/lib/services/inventory.ts`](file:///d:/Projects/Avencia%20Project/src/lib/services/inventory.ts), [`src/lib/services/sales.ts`](file:///d:/Projects/Avencia%20Project/src/lib/services/sales.ts), [`src/lib/services/refunds.ts`](file:///d:/Projects/Avencia%20Project/src/lib/services/refunds.ts)
- **Marketing & Storefront:** [`src/lib/marketing/referrals.ts`](file:///d:/Projects/Avencia%20Project/src/lib/marketing/referrals.ts), [`src/lib/marketing/promotions.ts`](file:///d:/Projects/Avencia%20Project/src/lib/marketing/promotions.ts), [`src/lib/storefront/orders.ts`](file:///d:/Projects/Avencia%20Project/src/lib/storefront/orders.ts), [`src/lib/storefront/types.ts`](file:///d:/Projects/Avencia%20Project/src/lib/storefront/types.ts)
- **API Routes:** [`src/app/api/sales/route.ts`](file:///d:/Projects/Avencia%20Project/src/app/api/sales/route.ts), [`src/app/api/storefront/orders/route.ts`](file:///d:/Projects/Avencia%20Project/src/app/api/storefront/orders/route.ts)
- **UI Components & Pages:** [`src/components/marketing/ReferralsTab.tsx`](file:///d:/Projects/Avencia%20Project/src/components/marketing/ReferralsTab.tsx), [`src/components/sales/ReceiptModal.tsx`](file:///d:/Projects/Avencia%20Project/src/components/sales/ReceiptModal.tsx), [`src/components/storefront/CheckoutClient.tsx`](file:///d:/Projects/Avencia%20Project/src/components/storefront/CheckoutClient.tsx), [`src/app/(op)/sales/page.tsx`](file:///d:/Projects/Avencia%20Project/src/app/%28op%29/sales/page.tsx), [`src/app/mobile/sell/page.tsx`](file:///d:/Projects/Avencia%20Project/src/app/mobile/sell/page.tsx), [`src/app/(op)/online-orders/page.tsx`](file:///d:/Projects/Avencia%20Project/src/app/%28op%29/online-orders/page.tsx), [`src/app/(op)/customers/page.tsx`](file:///d:/Projects/Avencia%20Project/src/app/%28op%29/customers/page.tsx)
- **Tests:** [`tests/storefront_lifecycle_verification.test.mjs`](file:///d:/Projects/Avencia%20Project/tests/storefront_lifecycle_verification.test.mjs)

---

## 3. Database Schema & Additive Migration Details

All schema updates in [`prisma/schema.prisma`](file:///d:/Projects/Avencia%20Project/prisma/schema.prisma) and [`migration.sql`](file:///d:/Projects/Avencia%20Project/prisma/migrations/20261223120000_scent_circle_credit_redemption_and_gl/migration.sql) are strictly additive and forward-only:

### Enums Added / Extended
- `RefundMethod`: added `CARD`.
- `CustomerCreditEntryType`: added `CREDIT_RESERVATION`, `CREDIT_RESERVATION_RELEASE`, `CREDIT_EXPIRY`.
- `FinancialEventType`: added `CREDIT_REDEMPTION`, `REFERRAL_REWARD`, `REFERRAL_REVERSAL`, `CREDIT_EXPIRY`.
- `CustomerCreditAllocationEventType` *(new)*: `RESERVE`, `RELEASE`, `REDEEM`, `RESTORE`, `EXPIRE`, `REVERSE`.
- `ReferralCodeStatus` *(new)*: `PENDING_APPROVAL`, `APPROVED`, `SUSPENDED`, `REVOKED`.

### Models Added / Extended
- **`ReferralCode` (extended):** Added `status` (default `PENDING_APPROVAL`), `approvedById`, `approvedAt`, `suspendedAt`, `revokedAt`, `statusReason`. Migration explicitly executes `UPDATE "ReferralCode" SET "status" = 'PENDING_APPROVAL', "isActive" = false WHERE "approvedAt" IS NULL;` so no legacy code is auto-approved.
- **`CustomerCreditEntry` (extended):** Added `onlineOrderId`, `financialEventId`, `remainingPesewas` (`BigInt @default(0)`), `expiresAt`, `reservationExpiresAt`, `rootSourceEntryId`, `rootOrigin`, `restoredFromAllocationId`, `migrationStatus` (default `MIGRATED`; pre-existing rows marked `LEGACY_UNMIGRATED` so balances remain visible until backfilled).
- **`CustomerCreditAllocation` *(new append-only event ledger)*:** Tracks every `RESERVE`, `RELEASE`, `REDEEM`, `RESTORE`, `EXPIRE`, and `REVERSE` event linked to `sourceEntryId`, `triggerEntryId`, optional `parentAllocationId`, `onlineOrderId`, `saleId`, `saleRefundId`, `amountPesewas > 0` (`CHECK` constraint), and `idempotencyKey @unique`.
  - **PostgreSQL Partial Unique Index:**
    ```sql
    CREATE UNIQUE INDEX IF NOT EXISTS "CustomerCreditAllocation_single_terminal_outcome_idx"
      ON "CustomerCreditAllocation" ("parentAllocationId")
      WHERE "parentAllocationId" IS NOT NULL
        AND "eventType" IN ('RELEASE', 'REDEEM', 'REVERSE', 'EXPIRE');
    ```
    Guarantees at the database level that any `RESERVE` allocation can transition to **at most one** terminal outcome (`RELEASE`, `REDEEM`, `REVERSE`, or `EXPIRE`).
- **`CustomerCreditGraceClaim` *(new)*:** `@unique(rootSourceEntryId)` enforces at most one 14-day return grace window per original promotional credit source.
- **`Sale` (extended):** Added `creditApplied` (`Decimal(12,2)`) and `creditAppliedPesewas` (`BigInt`). `Sale.amountPaid` strictly excludes redeemed store credit.
- **`OnlineOrder` (extended):** Added `storeCreditApplied` (`Decimal(12,2)`) and `creditReservationExpiresAt`.
- **`SaleRefundTender` *(new)*:** Persists per-tender refund amounts (`CASH`, `MOBILE_MONEY`, `BANK_TRANSFER`, `CARD`, `OTHER`, `STORE_CREDIT`) linked to `SaleRefund`.
- **`PromoCode` (extended):** Added optional `customerId` FK to `Customer` for future ambassador linkage (influencer commissions remain out of scope).

### Chart of Accounts Additions ([`financial-core.ts`](file:///d:/Projects/Avencia%20Project/src/lib/services/financial-core.ts))
- `2230`: `Liability: Customer Store Credit & Referral Liability` (`LIABILITY`, `CREDIT`)
- `4190`: `Revenue: Store Credit Breakage Income` (`REVENUE`, `CREDIT`)

---

## 4. Pure BigInt Core Engine & Inventory Costing Fix

### [`src/lib/services/customer-credits-core.ts`](file:///d:/Projects/Avencia%20Project/src/lib/services/customer-credits-core.ts)
Zero Prisma/DOM imports for direct Node testability:
- **`selectFifoCreditLots(lots, requestedPesewas, now)`:** Filters eligible lots (`remainingPesewas > 0n` and non-expired) and consumes in strict FIFO order: `expiresAt ASC NULLS LAST → createdAt ASC → id ASC` (soonest-expiring promotional credits spent first, non-expiring refund credits last).
- **`allocateBigIntRefundByTender(input)`:** Pure `BigInt` Hamilton / Largest Remainder allocator:
  - Reduces `balanceDue` first before refunding tenders.
  - Distributes leftover residual pesewas by remainder `DESC`, tie-break: `CASH → MOBILE_MONEY → BANK_TRANSFER → CARD → OTHER → STORE_CREDIT`.
  - Requires explicit `overrideToStoreCredit` for cross-method refunds (`MoMo/Cash → Store Credit`).
  - Strictly throws on attempts to refund `STORE_CREDIT` as cash/MoMo/bank/card.
- **`computeCustomerCreditLiabilitySummary()`:** Enforces `GL(2230) === Available (remainingPesewas) + Active Reserved (unterminated RESERVE allocations)`.
- **`validateSaleSettlementInvariant()`:** Enforces `totalAmountPesewas === amountPaidPesewas + creditAppliedPesewas + balanceDuePesewas`.
- **`computeHistoricalCreditBackfill()`:** Evidence-based FIFO replay classifying clean migrated customers (`MIGRATED`) vs. anomalous/unmatched customers (`UNRESOLVED_HOLD`) without ever inferring unrecorded redemptions.

### [`src/lib/services/inventory.ts`](file:///d:/Projects/Avencia%20Project/src/lib/services/inventory.ts)
- Fixed `ADJUSTMENT_IN` baseline `BatchItem` creation to populate `totalCostPesewas` and `remainingCostPesewas`.
- Fixed the single-batch `adjustStock()` deduction and increment paths to keep `remainingCostPesewas` synchronized with `quantityRemaining`.

---

## 5. Services, Global Lock Hierarchy & Double-Entry GL Integration

### Enforced Global Lock Hierarchy
Every modified service follows this strict ascending lock order to eliminate circular waits:

`1. referral_buyer:{phone}` → `2. online_order_credit:{orderId} (ASC)` → `3. cust_credit:{customerId}` → `4. refund:{saleId}` → `5. inventory (Product ASC → Batch ASC → BatchItem ASC)` → `6. sale_balance_lock / debt_customer` → `7. referral_reward:{saleId}` → `8. txn_seq:{year}`

### Service Changes
- **[`customer-credits.ts`](file:///d:/Projects/Avencia%20Project/src/lib/services/customer-credits.ts):**
  - `computeNetCustomerCreditPesewas()` excludes `UNRESOLVED_HOLD` rows and supports both migrated FIFO lots and `LEGACY_UNMIGRATED` fallback during transition.
  - `postCreditJournalIfCutoverActive()` checks `checkPostingCutoverEligibility(businessId, tx)` and verifies COA accounts exist before posting balanced `FinancialEvent` + `JournalTransaction` entries (`autoPost: true`).
  - Implemented `redeemCustomerCreditInTx()` (`Dr 2230 / Cr 1210`), `reserveCustomerCreditInTx()` (`48h` hold, zero GL entry), `releaseOnlineOrderCreditReservationInTx()` (restores valid lots or expires elapsed lots immediately), `convertReservedCreditToRedemptionInTx()` (`RESERVE → REDEEM`, `Dr 2230 / Cr 1210`), `restoreRedeemedCreditForRefundInTx()` (atomic `CustomerCreditGraceClaim` 14-day return window), and updated `payoutCustomerCredit()` (Owner-only authorized cash payout consuming FIFO lots).
- **[`referrals.ts`](file:///d:/Projects/Avencia%20Project/src/lib/marketing/referrals.ts):**
  - Added `searchCustomersForReferrerApproval()`, `approveCustomerAsReferrer()` (reusing existing CRM `Customer` with zero duplicates), and `updateReferralCodeStatus()` (`APPROVED` / `SUSPENDED` / `REVOKED`; revoking cancels `PENDING` attributions).
  - `getOrCreateCustomerReferralCode()` now creates codes as `PENDING_APPROVAL` (`isActive: false`) until CEO approval.
  - `issueReferralRewardForSale()` pre-resolves `referrerCustomerId`, locks `3. cust_credit → 7. referral_reward`, sets `remainingPesewas` / `rootSourceEntryId` / `rootOrigin` / `expiresAt`, and posts `Dr 6130 / Cr 2230` (when cutover is active).
  - `reverseReferralRewardForSale()` pre-reads reserved orders, locks `2. online_order_credit (ASC) → 3. cust_credit → 7. referral_reward` with bounded retry if a new `RESERVE` is discovered inside `3. cust_credit`, invalidates unconverted reservations (`OnlineOrder.storeCreditApplied = 0`), reverses only unspent `remainingPesewas` (`Dr 2230 / Cr 6130`), and logs `unrecoveredPromoCostPesewas` to `AuditLog`.
  - `getReferralProgramReport()` now returns each code's `status`, `customerId`, `approvedAt`, and live `availableStoreCredit`.
- **[`promotions.ts`](file:///d:/Projects/Avencia%20Project/src/lib/marketing/promotions.ts) & [`orders.ts`](file:///d:/Projects/Avencia%20Project/src/lib/storefront/orders.ts):**
  - Require `ReferralCode.status === "APPROVED"` and `isActive === true`.
  - Enforce cross-channel `FIRST_PAID_ORDER` across paid `OnlineOrder` (`PAID`, `COMPLETED`) **and** paid POS `Sale` (`COMPLETED`, `PAID`), excluding `VOIDED` and `REFUNDED` records.
  - `createOnlineOrder()` pre-generates `orderId`, locks `2. online_order_credit:{preOrderId} → 3. cust_credit:{customerId}` for authenticated customers with `applyStoreCredit`, and persists `storeCreditApplied` + `creditReservationExpiresAt` (`48h`).
  - `updateOnlineOrderStatus()` releases any active credit reservation on `CANCELLED` / `REJECTED`.
  - `convertOnlineOrderToSale()` passes `onlineOrderId` into `createSale()` to convert `RESERVE → REDEEM`.
- **[`sales.ts`](file:///d:/Projects/Avencia%20Project/src/lib/services/sales.ts):**
  - `createSale()` accepts `storeCreditAmount` and `onlineOrderId`, acquires `2. online_order_credit` / `3. cust_credit` **before** `5. inventory`, keeps `Sale.amountPaid` strictly cash/MoMo/bank/card, skips `recordSalePayments()` when `amountPaid === 0`, and runs `redeemCustomerCreditInTx()` or `convertReservedCreditToRedemptionInTx()`.
  - `voidSale()` acquires `3. cust_credit` before `5. inventory` when `creditApplied > 0`, zeros `Sale.balanceDue`, voids `SalePayment` rows, and restores redeemed store credit atomically.
- **[`refunds.ts`](file:///d:/Projects/Avencia%20Project/src/lib/services/refunds.ts):**
  - Pre-reads `sale.customerId` and locks `3. cust_credit → 4. refund:{saleId} → 5. inventory`.
  - Uses `allocateBigIntRefundByTender()` to persist `SaleRefundTender` rows and invokes `restoreRedeemedCreditForRefundInTx()` for restored store credit.

---

## 6. API Routes & Frontend UI Changes

### New & Updated API Routes
| Route | Method | Access | Purpose |
| :--- | :--- | :--- | :--- |
| `/api/marketing/referrals/customers` | `GET` | `OWNER` | Search CRM customers for referrer approval (`?q=`) |
| `/api/marketing/referrals/codes` | `POST` | `OWNER` | Approve a customer & assign auto/custom `ReferralCode` |
| `/api/marketing/referrals/codes/[id]` | `PATCH` | `OWNER` | Suspend, reactivate (`APPROVED`), or revoke a referral code |
| `/api/sales` | `POST` | `OWNER` / `WORKER` | Accepts optional `storeCreditAmount` for POS credit redemption |
| `/api/storefront/orders` | `POST` | Public / Customer Auth | Accepts `applyStoreCredit` (strictly honoured only when `avencia_customer_session` is authenticated) |

### Frontend UI Changes
- **[`ReferralsTab.tsx`](file:///d:/Projects/Avencia%20Project/src/components/marketing/ReferralsTab.tsx):** Added CRM customer search + optional custom code input + **Approve Referrer** action and **Referrer Directory** table showing `Customer`, `Code`, `Status`, `Successful Uses`, `Available Credit`, and `Approve / Reactivate / Suspend / Revoke` buttons.
- **[`sales/page.tsx`](file:///d:/Projects/Avencia%20Project/src/app/%28op%29/sales/page.tsx) & [`mobile/sell/page.tsx`](file:///d:/Projects/Avencia%20Project/src/app/mobile/sell/page.tsx):** When a customer with `customerCreditBalance > 0` is selected, displays available store credit, a **Redeem/Apply Store Credit** toggle + capped amount input, and live `Remaining Cash/MoMo Payable`.
- **[`ReceiptModal.tsx`](file:///d:/Projects/Avencia%20Project/src/components/sales/ReceiptModal.tsx):** Displays `Store Credit Applied` separately from `Cash/MoMo Paid`.
- **[`CheckoutClient.tsx`](file:///d:/Projects/Avencia%20Project/src/components/storefront/CheckoutClient.tsx):** Authenticated customers see their `availableStoreCredit`, an **Apply Store Credit** checkbox, `Credit Reserved`, and `Balance Due on Delivery`.
- **[`online-orders/page.tsx`](file:///d:/Projects/Avencia%20Project/src/app/%28op%29/online-orders/page.tsx):** Shows `Store Credit Reserved` in the order summary.
- **[`customers/page.tsx`](file:///d:/Projects/Avencia%20Project/src/app/%28op%29/customers/page.tsx):** Shows `Credit: GH₵ X.XX` alongside debt status in the customer table.

---

## 7. End-to-End Business Flows (Scenarios A, B, C & CEO Approval)

1. **CEO Referrer Approval:** Owner navigates to `/marketing` → **Referrals**, searches Juliana, clicks **Approve Referrer** (optional custom code), creating/activating her `APPROVED` `ReferralCode` linked to her existing CRM `Customer`.
2. **Acquisition & Reward:** Friend enters Juliana's code at `/checkout` (validated cross-channel against paid `OnlineOrder` + POS `Sale` rows). Once converted and marked `PAID`, `issueReferralRewardForSale()` issues GH₵ 30 into `CustomerCreditEntry` (`REFERRAL_REWARD`, `remainingPesewas = 3000n`) and posts `Dr 6130 / Cr 2230` (when cutover is active).
3. **Scenario A (GH₵ 30 credit on GH₵ 50 purchase):** `creditApplied = 30.00`, `amountPaid (cash) = 20.00`, `balanceDue = 0.00`, `paymentStatus = PAID`, remaining credit = `0.00`.
4. **Scenario B (GH₵ 30 credit on GH₵ 20 purchase):** `creditApplied = 20.00`, `amountPaid = 0.00` (**zero `SalePayment` rows created**), `balanceDue = 0.00`, `paymentStatus = PAID`, remaining credit = `10.00`.
5. **Scenario C (Follow-up GH₵ 25 purchase after Scenario B):** `creditApplied = 10.00`, `amountPaid = 15.00`, `balanceDue = 0.00`, `paymentStatus = PAID`, remaining credit = `0.00`.

---

## 8. Verification & Test Results

| Verification Check | Result | Notes |
| :--- | :--- | :--- |
| **`npx.cmd prisma generate`** | **PASS** (exit `0`) | Generated Prisma Client v6.19.3 locally (no DB write). |
| **Unit & Lifecycle Suites (`node --test`)** | **PASS** (`32 / 32`, `0` failed) | `scent_circle_credit_redemption.test.mjs`, `milestone3_promos_and_referrals.test.mjs`, `milestone3_remediation.test.mjs`, `storefront_hybrid_commerce.test.mjs`, `storefront_lifecycle_verification.test.mjs`. |
| **TypeScript (`npx.cmd tsc --noEmit`)** | **PASS** (exit `0`) | 0 type errors across the entire repo. |
| **ESLint (`npm.cmd run lint`)** | **PASS** (exit `0`) | 0 errors (pre-existing `react-hooks/exhaustive-deps` warnings only). |
| **Production Build (`npm.cmd run build`)** | **PASS** (exit `0`) | Compiled cleanly and generated `111 / 111` static pages. |

---

## 9. Staging Deployment & Production Cutover Runbook

1. **Provision Isolated Staging Branch (Neon):** Create a staging branch from production and take a backup snapshot before migrating.
2. **Apply Additive Migration on Staging:** Run `npx prisma migrate deploy` and verify existing `ReferralCode` rows transitioned to `PENDING_APPROVAL` (`isActive = false`) and legacy `CustomerCreditEntry` rows are marked `LEGACY_UNMIGRATED`.
3. **Run Historical Credit Backfill Audit:** Execute `computeHistoricalCreditBackfill()` over existing `CustomerCreditEntry` rows, inspect any `UNRESOLVED_HOLD` customers, and confirm `SUM(remainingPesewas) === computeNetCustomerCreditPesewas()` for every `MIGRATED` customer.
4. **Staging End-to-End Walkthrough:** Test CEO approval, referral checkout, `mark-paid` reward issuance, Scenarios A/B/C in Desktop POS, Mobile PWA, and Online Checkout, cancellation release, mixed-payment refund, and sale void.
5. **Production Rollout:** After staging sign-off, apply `npx prisma migrate deploy` on production, initialize COA `2230`/`4190`, and approve your chosen referrers from `/marketing` → **Referrals**.
