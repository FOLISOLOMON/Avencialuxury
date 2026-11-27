# AVENCIA 2.0 — PHASE 2A CONDITIONAL REMEDIATION & MERGE READINESS REPORT

**Milestone:** Phase 2A — Conditional Remediation (`DEF-01` through `DEF-05`) & Merge Readiness  
**Date:** November 27, 2026  
**Prepared For:** Avencia Business Owners  
**Repository:** `D:/Projects/Avencia Project`  
**Implementation Branch:** `phase-2a-stabilization`  
**Baseline `main` Commit:** `5c0f3830c98fb8a57c6520505067fe5011ed066f`  
**Prior Phase 2A Implementation Commit:** `794b4fd14c0d061786752017f68613e6e7491678`  
**Database & Deployment Safety:** Zero production database mutations, zero migrations, zero pushes, and zero deployments executed.

---

## 1. Executive Summary

Following the independent Phase 2A technical review ([AVENCIA_PHASE_2A_INDEPENDENT_VERIFICATION_REPORT.md](./AVENCIA_PHASE_2A_INDEPENDENT_VERIFICATION_REPORT.md)), which issued an **`APPROVE WITH CONDITIONS`** verdict based on five medium-severity conditions (`DEF-01` through `DEF-05`), all five conditions have been remediated, verified with behavioral unit tests, and typechecked on the `phase-2a-stabilization` branch:

1. **Condition 1 (`DEF-01` — Mobile Draft Idempotency & Retry Reliability):** Implemented a draft-scoped idempotency lifecycle ([src/lib/mobile/draft-idempotency.ts](file:///d:/Projects/Avencia%20Project/src/lib/mobile/draft-idempotency.ts)) wired into both mobile sales checkout ([src/app/mobile/sell/page.tsx](file:///d:/Projects/Avencia%20Project/src/app/mobile/sell/page.tsx)) and mobile debt payment collection ([src/components/mobile/RecordPaymentModal.tsx](file:///d:/Projects/Avencia%20Project/src/components/mobile/RecordPaymentModal.tsx)). Both forms now retain the **exact same `draftIdempotencyKey`** across network timeouts, uncertain responses, and repeated submit taps, block simultaneous double-tap submissions via synchronous `inFlightRef` locks, enforce online-authoritative server confirmation with clear offline draft-preservation banners, rotate keys only after confirmed server completion or explicit draft reset, and render success screens and WhatsApp receipts strictly from **server-confirmed** transaction payloads.
2. **Condition 2 (`DEF-02` — Sale Idempotency Marker Preservation & Concurrent Replay Audit):** Added `buildIdempotencyMarker()`, `extractIdempotencyMarker()`, `stripIdempotencyMarker()`, and `mergeNotesPreservingIdempotencyMarker()` in [src/lib/services/sales.ts](file:///d:/Projects/Avencia%20Project/src/lib/services/sales.ts#L48-L98). Editing or clearing a sale's notes via `editSale()` now preserves the database `[idemp:<key>]` marker while stripping internal markers from user-facing `GET /api/sales` responses and edit history snapshots. Additionally, `createSale()` now returns `{ sale, isIdempotentReplay: true }` from inside `prisma.$transaction` on a concurrent advisory-lock hit and exits immediately before post-transaction notifications, automation events, or `logAudit("SALE_CREATED")`, preventing duplicate audit logs on concurrent replays.
3. **Condition 3 (`DEF-03` — Sale Edit/Cancellation Authorization & Active Debt Payment Checks):** Hardened `editSale()`, `requestSaleCancellation()`, and `reviewSaleCancellation()` in [src/lib/services/sales.ts](file:///d:/Projects/Avencia%20Project/src/lib/services/sales.ts#L728-L1080) and their API routes (`PATCH /api/sales/[id]/edit`, `POST /api/sales/[id]/cancel-request`, `POST /api/sales/cancellations`) to enforce `businessId` ownership, restrict `WORKER` cancellation requests strictly to sales created by that worker (`sale.creatorId === params.requester.id`), and use `hasActiveDebtPaymentsForSale()` in `editSale()` so multi-sale FIFO debt payments (`saleId = null`) are accurately detected while reversed debt payments (`amount = 0`) no longer falsely block edits.
4. **Condition 4 (`DEF-04` — Worker Mobile POS Pricing & Discount UI Restrictions):** Updated [src/app/mobile/sell/page.tsx](file:///d:/Projects/Avencia%20Project/src/app/mobile/sell/page.tsx#L59-L660) to default conservatively to `"WORKER"` restrictions (unlocking price/discount editing only when `/api/auth/me` confirms `role === "OWNER"`). For `WORKER` users, unit price is rendered as read-only text (`GH₵X.XX`), the `"Sales Discount (GH₵)"` section is hidden, cart totals use authoritative product selling prices with zero discount, and post-sale receipts use server-confirmed amounts and line items.
5. **Condition 5 (`DEF-05` — Quarantine & Production Protection of Destructive Restoration Script):** Quarantined [execution/restore_stock_and_clear_sales.mjs](file:///d:/Projects/Avencia%20Project/execution/restore_stock_and_clear_sales.mjs) by default (`QUARANTINE_OVERRIDE_PHRASE`), removed top-level `new PrismaClient()` instantiation, added deterministic target hostname parsing (`parseDatabaseHost`, `isProductionOrCloudHost`, `validateRestorationTarget`) that unconditionally blocks Neon and cloud hosts (`neon.tech`, `aws.neon.tech`, `ep-`, non-localhost) even when `--confirm` is passed, required explicit `--target-host` and `--business-id` scoping, and ensured `DepositAllocation` and multi-sale `DebtPayment` records cannot be orphaned.

---

## 2. Baseline Verification (Stage 0)

| Verification Item | Expected | Actual Verified | Status |
| :--- | :--- | :--- | :--- |
| **Repository Root** | `D:/Projects/Avencia Project` | `D:/Projects/Avencia Project` | **VERIFIED** |
| **Active Branch** | `phase-2a-stabilization` | `phase-2a-stabilization` | **VERIFIED** |
| **Baseline `main` Commit** | `5c0f3830c98fb8a57c6520505067fe5011ed066f` | `5c0f3830c98fb8a57c6520505067fe5011ed066f` | **VERIFIED** |
| **Phase 2A Commit Before Remediation** | `794b4fd14c0d061786752017f68613e6e7491678` | `794b4fd14c0d061786752017f68613e6e7491678` | **VERIFIED** |
| **Preserved Untracked Documentation** | All prior docs & audit reports intact | `AVENCIA_MASTER_SYSTEM_DOCUMENTATION.md`, `AVENCIA_PHASE_1_SYSTEM_REALITY_AUDIT.md`, `AVENCIA_PHASE_2A_INDEPENDENT_VERIFICATION_REPORT.md`, `docs/**` preserved | **VERIFIED** |

---

## 3. Branch and Commit Details

- **Branch:** `phase-2a-stabilization` (branched from `main` at `5c0f3830c98fb8a57c6520505067fe5011ed066f`)
- **Commit 1 (Phase 2A Core Implementation):** `794b4fd14c0d061786752017f68613e6e7491678`
- **Commit 2 (Phase 2A Conditional Remediation):** Committed on `phase-2a-stabilization` (see commit hash in final completion summary).
- **`main` Branch Status:** Untouched at `5c0f3830c98fb8a57c6520505067fe5011ed066f` (not merged, not pushed, not deployed).

---

## 4. Detailed Resolution of Each of the Five Conditions

### 4.1 Condition 1 (`DEF-01`): Mobile Draft Idempotency & Retry Reliability
- **Root Cause Identified in Review:**
  - `src/app/mobile/sell/page.tsx` and `src/components/mobile/RecordPaymentModal.tsx` generated a fresh `idempotencyKey` inside their submit click handlers on every button tap, meaning a manual retry after a dropped connection or timeout sent a brand-new key. Additionally, the success screen and WhatsApp receipt link in `sell/page.tsx` used local client state rather than the server-confirmed sale payload.
- **Remediation Implemented:**
  - Created [src/lib/mobile/draft-idempotency.ts](file:///d:/Projects/Avencia%20Project/src/lib/mobile/draft-idempotency.ts) providing `createDraftIdempotencyKey()`, `createDraftSubmissionController()`, `buildServerConfirmedSaleReceipt()`, and `buildServerConfirmedDebtReceipt()`.
  - Updated [src/app/mobile/sell/page.tsx](file:///d:/Projects/Avencia%20Project/src/app/mobile/sell/page.tsx#L63-L355) and [src/components/mobile/RecordPaymentModal.tsx](file:///d:/Projects/Avencia%20Project/src/components/mobile/RecordPaymentModal.tsx#L41-L165):
    - Holds `draftIdempotencyKey` in component state (`useState`) and guards submission with `inFlightRef.current` to prevent simultaneous double-tap submissions.
    - Reuses the **exact same `draftIdempotencyKey`** across all retries of the same cart or debt payment if a network error, timeout, or server error occurs.
    - Rotates `draftIdempotencyKey` **only** when the server confirms transaction success (`json.success && json.data`) or when the user explicitly resets/abandons the draft (`handleResetForNextSale`, `handleAbandonAndClearCart`, or closing `RecordPaymentModal`).
    - Preserves online-authoritative validation for sales and debt payments: when `!isOnline`, displays a clear connection banner explaining that server confirmation is required while preserving the draft and idempotency key for retry when connectivity returns.

### 4.2 Condition 2 (`DEF-02`): Sale Idempotency Marker Preservation & Concurrent Replay Audit
- **Root Cause Identified in Review:**
  - `createSale()` stored `[idemp:<key>]` in `Sale.notes`, which could be overwritten if `editSale()` updated `Sale.notes` within the 30-minute edit window; `buildIdempotencyMarker()` did not strip `[` or `]` characters; and an in-transaction concurrent idempotent replay (`existingInTx` at line 105) fell through to post-transaction `logAudit("SALE_CREATED")`.
- **Remediation Implemented:**
  - In [src/lib/services/sales.ts](file:///d:/Projects/Avencia%20Project/src/lib/services/sales.ts#L48-L98):
    - `buildIdempotencyMarker()` strips all non-token characters (`[^a-zA-Z0-9_\-:./]`), preventing bracket injection or marker corruption.
    - `mergeNotesPreservingIdempotencyMarker(existingNotes, newNotes)` extracts any existing `[idemp:<key>]` marker from `sale.notes` and preserves it whenever `editSale()` updates or clears user-facing notes.
    - `stripIdempotencyMarker()` removes internal `[idemp:<key>]` tokens from user-facing `GET /api/sales` responses ([src/app/api/sales/route.ts](file:///d:/Projects/Avencia%20Project/src/app/api/sales/route.ts#L50-L92)) and `editHistory` snapshots.
    - `createSale()` now returns `{ sale, isIdempotentReplay: true }` from inside `prisma.$transaction` when `existingInTx` is found after acquiring `pg_advisory_xact_lock`, and immediately returns `Object.assign(createdSale, { idempotentReplay: true })` at line 405—skipping post-transaction notifications, automation events, inventory transition evaluations, and `logAudit("SALE_CREATED")`.

### 4.3 Condition 3 (`DEF-03`): Sale Edit/Cancellation Authorization & Active Debt Payment Checks
- **Root Cause Identified in Review:**
  - `editSale()`, `requestSaleCancellation()`, and `reviewSaleCancellation()` did not verify `businessId` ownership; `requestSaleCancellation()` allowed a worker to request cancellation on another worker's sale; and `editSale()` checked `if (sale.debtPayments.length > 0)` instead of `hasActiveDebtPaymentsForSale()`, missing multi-sale FIFO debt payments (`saleId = null`) and falsely blocking edits after a direct debt payment was reversed (`amount = 0`).
- **Remediation Implemented:**
  - In [src/lib/services/sales.ts](file:///d:/Projects/Avencia%20Project/src/lib/services/sales.ts#L728-L1080) and API routes ([src/app/api/sales/[id]/edit/route.ts](file:///d:/Projects/Avencia%20Project/src/app/api/sales/%5Bid%5D/edit/route.ts#L18-L29), [src/app/api/sales/[id]/cancel-request/route.ts](file:///d:/Projects/Avencia%20Project/src/app/api/sales/%5Bid%5D/cancel-request/route.ts#L28-L37), [src/app/api/sales/cancellations/route.ts](file:///d:/Projects/Avencia%20Project/src/app/api/sales/cancellations/route.ts#L53-L59)):
    - All three functions accept and enforce `businessId: auth!.businessId`.
    - `requestSaleCancellation()` strictly verifies `if (params.requester.role === "WORKER" && (!sale.creatorId || sale.creatorId !== params.requester.id))` and rejects cross-worker cancellation requests with `Unauthorized: Workers can only request cancellation for sales that they created.`
    - `editSale()` calls `hasActiveDebtPaymentsForSale(db, sale.businessId, sale.id, sale.customerId)`—accurately detecting active multi-sale FIFO allocations in `allocationBreakdown` while allowing edits if a prior debt payment was reversed. It also verifies that any updated `customerId` belongs to `sale.businessId` and prevents removing/changing the customer on a credit sale with active debt payments or unpaid balance.

### 4.4 Condition 4 (`DEF-04`): Worker Mobile POS Pricing & Discount UI Restrictions
- **Root Cause Identified in Review:**
  - `/mobile/sell` rendered an editable `<input type="number">` for item `unitPrice` and the `"Sales Discount (GH₵)"` section to `WORKER` accounts, even though `POST /api/sales` forced `unitPrice = configuredSellingPrice` and rejected worker discounts (`403`).
- **Remediation Implemented:**
  - In [src/app/mobile/sell/page.tsx](file:///d:/Projects/Avencia%20Project/src/app/mobile/sell/page.tsx#L59-L660):
    - Initializes `userRole` conservatively to `"WORKER"` (`canEditPricing = false`) and upgrades to `"OWNER"` only when `/api/auth/me` confirms `role === "OWNER"`.
    - When `canEditPricing` is `false` (`WORKER`), item price is rendered as static read-only text (`GH₵{item.product.sellingPrice.toFixed(2)}`), `updateUnitPrice` is a no-op, the `"Sales Discount (GH₵)"` card is hidden, and `subtotal`/`discountVal` calculations use `resolveAuthoritativeCartUnitPrice()` and `resolveAuthoritativeDiscount()`.
    - When `canEditPricing` is `true` (`OWNER`), full unit-price and discount editing functionality remains available.
    - Both the post-sale confirmation card and WhatsApp receipt link use `buildServerConfirmedSaleReceipt()` so displayed totals and item prices always match the server-committed record.

### 4.5 Condition 5 (`DEF-05`): Production Protection & Quarantine of Destructive Restoration Script
- **Root Cause Identified in Review:**
  - `execution/restore_stock_and_clear_sales.mjs` had no production Neon hostname block, no `businessId` scope, instantiated `PrismaClient` at top-level import, and only deleted `DebtPayment` rows where `saleId IN (saleIds)` (orphaning multi-sale FIFO debt payments and `DepositAllocation` records if ever executed with `--confirm`).
- **Remediation Implemented:**
  - Rewrote [execution/restore_stock_and_clear_sales.mjs](file:///d:/Projects/Avencia%20Project/execution/restore_stock_and_clear_sales.mjs) as a **quarantined maintenance module**:
    - Removed top-level `new PrismaClient()` instantiation so importing or inspecting the file never opens a database connection.
    - Exported `parseDatabaseHost()`, `isProductionOrCloudHost()`, and `validateRestorationTarget()`.
    - Default quarantine (`QUARANTINE_OVERRIDE_PHRASE = "I_AUTHORIZE_DESTRUCTIVE_MAINTENANCE_RESET"`) blocks both ordinary invocation and `--confirm` invocation immediately.
    - Requires explicit `--target-host=<hostname>` matching the parsed `DATABASE_URL` hostname and `--business-id=<id>` scoping.
    - Unconditionally blocks Neon and cloud hosts (`neon.tech`, `aws.neon.tech`, `ep-`, non-localhost) with `[PRODUCTION BLOCK]`.
    - Scopes all queries inside `runQuarantinedRestoration()` to `businessId` and cleans up `DepositAllocation`, `BankDeposit`, and all business `DebtPayment` rows (including `saleId: null` multi-sale payments) so records can never be orphaned.

---

## 5. Files Changed in Conditional Remediation

### Modified Files (9)
1. [execution/restore_stock_and_clear_sales.mjs](file:///d:/Projects/Avencia%20Project/execution/restore_stock_and_clear_sales.mjs)
2. [src/app/api/sales/route.ts](file:///d:/Projects/Avencia%20Project/src/app/api/sales/route.ts)
3. [src/app/api/sales/[id]/cancel-request/route.ts](file:///d:/Projects/Avencia%20Project/src/app/api/sales/%5Bid%5D/cancel-request/route.ts)
4. [src/app/api/sales/[id]/edit/route.ts](file:///d:/Projects/Avencia%20Project/src/app/api/sales/%5Bid%5D/edit/route.ts)
5. [src/app/api/sales/cancellations/route.ts](file:///d:/Projects/Avencia%20Project/src/app/api/sales/cancellations/route.ts)
6. [src/app/mobile/sell/page.tsx](file:///d:/Projects/Avencia%20Project/src/app/mobile/sell/page.tsx)
7. [src/components/mobile/RecordPaymentModal.tsx](file:///d:/Projects/Avencia%20Project/src/components/mobile/RecordPaymentModal.tsx)
8. [src/components/mobile/SyncStatusBadge.tsx](file:///d:/Projects/Avencia%20Project/src/components/mobile/SyncStatusBadge.tsx)
9. [src/lib/services/sales.ts](file:///d:/Projects/Avencia%20Project/src/lib/services/sales.ts)
*(Plus corrected the Section 13 file-count heading typo in [AVENCIA_PHASE_2A_IMPLEMENTATION_REPORT.md](file:///d:/Projects/Avencia%20Project/AVENCIA_PHASE_2A_IMPLEMENTATION_REPORT.md#L179-L181))*

### Newly Added Files (4)
1. [src/lib/mobile/draft-idempotency.ts](file:///d:/Projects/Avencia%20Project/src/lib/mobile/draft-idempotency.ts)
2. [src/lib/services/sales-idempotency-auth.ts](file:///d:/Projects/Avencia%20Project/src/lib/services/sales-idempotency-auth.ts)
3. [tests/phase_2a_conditional_remediation.test.mjs](file:///d:/Projects/Avencia%20Project/tests/phase_2a_conditional_remediation.test.mjs)
4. [AVENCIA_PHASE_2A_CONDITIONAL_REMEDIATION_REPORT.md](file:///d:/Projects/Avencia%20Project/AVENCIA_PHASE_2A_CONDITIONAL_REMEDIATION_REPORT.md)

---

## 6. Security and Authorization Improvements

- **Cross-Tenant Boundary Enforcement on Sale Edits & Cancellations:** `editSale()`, `requestSaleCancellation()`, and `reviewSaleCancellation()` now verify `sale.businessId === params.businessId` (and `request.businessId === params.businessId`) at the service layer and verify `customer.businessId === sale.businessId` when re-assigning a customer.
- **Cross-Worker Cancellation Protection:** `requestSaleCancellation()` rejects any `WORKER` attempt to request cancellation on a sale where `!sale.creatorId || sale.creatorId !== params.requester.id`.
- **Multi-Sale FIFO Active Debt Protection on Sale Edits:** `editSale()` uses `hasActiveDebtPaymentsForSale()` to inspect both `dp.saleId === sale.id` and multi-sale `allocationBreakdown` JSON entries, preventing edits after partial debt settlement while unblocking edits if an erroneous debt payment was reversed by the owner.

---

## 7. Idempotency Improvements

- **Draft-Scoped Client Idempotency Persistence:** Mobile POS sales and debt payment modals retain their `draftIdempotencyKey` across network failures, timeouts, and repeated submit clicks, rotating only on confirmed completion or explicit draft abandonment.
- **Sanitized & Persistent `[idemp:<key>]` Markers:** `buildIdempotencyMarker()` strips bracket/control characters; `mergeNotesPreservingIdempotencyMarker()` ensures 30-minute note edits never strip `[idemp:<key>]` in the database; and `stripIdempotencyMarker()` keeps user-facing notes clean.
- **Side-Effect-Free Concurrent Replay:** Concurrent requests that hit the in-transaction `pg_advisory_xact_lock` idempotency check return `{ sale: existingInTx, isIdempotentReplay: true }` and exit before post-transaction notifications, automation events, or `SALE_CREATED` audit logging.

---

## 8. Mobile POS Behavior

- **Online-Authoritative Checkout & Debt Settlement:** When offline, `/mobile/sell` and `RecordPaymentModal` display a clear `"No Internet Connection — Draft Preserved"` banner and refuse to fabricate offline completion, preserving the user's cart/payment draft and idempotency key for safe retry upon reconnection.
- **Role-Aware Worker UI:** Workers see read-only product selling prices and no discount input on `/mobile/sell`; owners retain full price override and discount controls.
- **Server-Confirmed Receipts:** The completion card and WhatsApp receipt generator use `buildServerConfirmedSaleReceipt()` and `buildServerConfirmedDebtReceipt()`, ensuring customer receipts always match authoritative server figures.

---

## 9. Restoration Script Disposition

- **Disposition:** Quarantined in place at [execution/restore_stock_and_clear_sales.mjs](file:///d:/Projects/Avencia%20Project/execution/restore_stock_and_clear_sales.mjs) with multi-layer deterministic safety gates (`validateRestorationTarget()`).
- **Guarantees:**
  - Importing the module makes zero database connections.
  - Ordinary invocation and `--confirm` invocation abort immediately with `[QUARANTINED]`.
  - Any target URL pointing to Neon (`neon.tech`, `aws.neon.tech`, `ep-`) or any non-localhost host aborts with `[PRODUCTION BLOCK]`.
  - Unscoped execution without `--business-id=<id>` and `--target-host=<hostname>` aborts with `[SAFETY BLOCK]`.

---

## 10. Tests Executed & 11. Tests Passed and Failed

All 7 test suites and full TypeScript compilation were executed and passed with **0 failures**:

| Test Suite / Command | Total Tests | Passed | Failed | Execution Type |
| :--- | :---: | :---: | :---: | :--- |
| `node --test tests/phase_2a_conditional_remediation.test.mjs` | **18** | **18** | **0** | **Behavioral Runtime Execution** (invokes real functions from `src/lib/mobile/draft-idempotency.ts`, `src/lib/services/sales-idempotency-auth.ts` with in-memory DB & audit mocks, and `execution/restore_stock_and_clear_sales.mjs`) |
| `node --test tests/phase_2a_stabilization.test.mjs` | **18** | **18** | **0** | Hybrid behavioral (`allocateStockFIFO`, `extractCollectionItems`) + source guard assertions |
| `node --test tests/weekly_collections_and_bank_deposits.test.mjs` | **16** | **16** | **0** | **Behavioral Runtime Execution** (`src/lib/calculations/collections.ts`) |
| `node --test tests/cash_backed_allocation.test.js` | **23** | **23** | **0** | Behavioral math & state-machine verification |
| `node --test tests/qa_authorization_security.test.js` | **25** | **25** | **0** | Behavioral crypto, RBAC, 30m window, and debt waterfall verification |
| `npx.cmd tsx src/lib/calculations/financial.test.ts` | **3** | **3** | **0** | **Behavioral Runtime Execution** (`src/lib/calculations/financial.ts`) |
| `npx.cmd tsx src/lib/inventory/fifo.test.ts` | **7** | **7** | **0** | **Behavioral Runtime Execution** (`src/lib/inventory/fifo.ts`) |
| `npx.cmd tsc --noEmit` | — | **PASS** | **0 errors** | Full repository static type verification |

---

## 12. Tests Not Performed

Per the strict database safety rules (because `.env` points to the live Neon production database containing real Avencia business records and no disposable isolated test database is configured):
- **Live PostgreSQL database mutation/concurrency integration tests** (executing physical SQL `UPDATE` locks or `SELECT pg_advisory_xact_lock` against a running PostgreSQL instance) were not executed against Neon. Instead, service-level concurrency, replay, authorization, and rollback flows were tested behaviorally using in-memory transactional mocks in `tests/phase_2a_conditional_remediation.test.mjs`.

---

## 13. Database Safety Confirmation

- **Zero database migrations (`prisma migrate`) or schema pushes (`prisma db push`) were executed.**
- **Zero sales, debt payments, expenses, batches, or inventory mutations were executed against Neon.**
- **`execution/restore_stock_and_clear_sales.mjs` was never executed against any database.**
- **No environment variables (`.env`) or production configurations were altered or exposed.**

---

## 14. Diff Summary (Baseline `main` to Head of `phase-2a-stabilization`)

Across the complete `phase-2a-stabilization` branch compared to `main` (`5c0f3830c98fb8a57c6520505067fe5011ed066f`):
- **49 modified tracked application files**
- **6 newly added branch files:**
  - `src/lib/mobile/draft-idempotency.ts`
  - `src/lib/services/sales-idempotency-auth.ts`
  - `tests/phase_2a_stabilization.test.mjs`
  - `tests/phase_2a_conditional_remediation.test.mjs`
  - `AVENCIA_PHASE_2A_IMPLEMENTATION_REPORT.md`
  - `AVENCIA_PHASE_2A_CONDITIONAL_REMEDIATION_REPORT.md`

---

## 15. Remaining Risks & Phase 2B Scope

All five medium-severity conditions (`DEF-01` through `DEF-05`) and the implementation report file-count typo (`DEF-09`) from the independent verification gate have been resolved.

The only remaining items are the **approved Phase 2B architectural & schema enhancements** (none of which block merging Phase 2A):
1. **Batch Landed Cost (`additionalCosts`) Amortization into Unit COGS (`RISK-03`).**
2. **Four-Bucket Financial Allocation Engine (`STOCK_CAPITAL`, `OPERATIONS`, `OWNERS_PAY`, `RESERVE_AND_GROWTH`) (`RISK-02`).**
3. **Physical DDL `@unique` constraints on `Product.sku`, `Product.barcode`, `Batch.reference`, and a dedicated `Sale.idempotencyKey` column** (to be applied during a scheduled Phase 2B maintenance window with a verified Neon branch backup).

---

## 16. Merge Readiness Recommendation

### **FINAL RECOMMENDATION: `READY FOR MERGE REVIEW`**

All Phase 2A stabilization requirements and all five conditional remediation items (`DEF-01` through `DEF-05`) are complete, verified by behavioral and regression test suites (107 passing test assertions across 7 test suites, 0 failures, 0 TypeScript errors), and committed cleanly to `phase-2a-stabilization`. The branch is ready for business-owner merge review.
