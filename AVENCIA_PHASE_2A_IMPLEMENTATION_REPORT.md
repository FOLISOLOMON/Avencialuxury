# AVENCIA 2.0 — PHASE 2A STABILIZATION IMPLEMENTATION REPORT

**Milestone:** Phase 2A — Security, Inventory, Offline Sync & Operational Data Integrity Stabilization  
**Date:** November 27, 2026  
**Prepared For:** Avencia Business Owners  
**Implementation Branch:** `phase-2a-stabilization` (branched from `main` at baseline commit `5c0f3830c98fb8a57c6520505067fe5011ed066f`)  
**Deployment & Production DB Status:** Zero production deployments executed; zero production database migrations or destructive queries run.

---

## 1. Executive Summary

Following the Phase 1 System Reality Audit ([AVENCIA_PHASE_1_SYSTEM_REALITY_AUDIT.md](./AVENCIA_PHASE_1_SYSTEM_REALITY_AUDIT.md)), **Phase 2A Stabilization** has been implemented and verified on the isolated branch `phase-2a-stabilization`.

This milestone delivers four foundational guarantees for Avencia's daily operations:
1. **Security Containment:** Closed public unauthenticated access to `/api/automation/history` (protecting customer WhatsApp logs and phone numbers), removed spoofable `x-vercel-cron` header bypasses, enforced server-side `requireAuth()` / `OWNER` authorization across all batch, supplier, notification, push, WhatsApp, profile, and barcode routes, added independent session/role verification (`requireServerActionAuth`) to all 8 Next.js Server Action modules, restricted unauthorized worker POS discounts, and implemented a deployment-compatible `AuditLog`-backed + in-memory login rate limiter (`HTTP 429`).
2. **Inventory & Valuation Integrity:** Removed silent phantom stock creation (`BATCH-DIRECT-YYYY`) from `createSale()`, enforced atomic non-negative conditional stock deductions (`quantityRemaining >= deductQuantity`), prevented manual batch closure when sellable stock remains, unified sellable stock definitions (`ACTIVE` batches) across Catalog, Inventory, POS, and Reports, and grounded report stock valuation in actual batch unit costs (`stockCostValue`).
3. **Offline Mobile POS Idempotency & Failure Recovery:** Enforced server-side transaction-locked idempotency on both offline sales (`X-Offline-Idempotency-Key` / `idempotencyKey`) and offline debt payments (`X-Idempotency-Key` / `idempotencyKey`), capped automatic background retries for failed items (`MAX_AUTO_RETRIES = 3`) so failed items do not infinitely hammer the server, and added in-app inspection, manual retry, and item-level discard controls in `SyncStatusBadge.tsx` without wiping other offline data.
4. **Operational Financial Record Corrections:** Added owner-only Expense Correction (`PATCH /api/expenses`) and Auditable Expense Voiding (`DELETE /api/expenses` — preserving the historical row with `amount = 0`, `[VOIDED ...]` stamp, and `AuditLog`), implemented atomic multi-sale FIFO Debt Payment Reversal (`DELETE /api/debt`) with bank-deposit allocation protection, blocked voiding sales that still carry unreversed debt payments, and fixed the `CUSTOM` date range expense filter defect on `/reports`.

---

## 2. Git Baseline and Branch

- **Baseline Branch:** `main`
- **Baseline HEAD Commit:** `5c0f3830c98fb8a57c6520505067fe5011ed066f` (*"fix(collections): display period bank deposits and FIFO prior-period allocation breakdown"*)
- **Implementation Branch Created:** `phase-2a-stabilization`
- **Uncommitted / Untracked Files Preserved:** All prior documentation files (`AVENCIA_MASTER_SYSTEM_DOCUMENTATION.md`, `AVENCIA_PHASE_1_SYSTEM_REALITY_AUDIT.md`, `docs/**`) were preserved untouched.

---

## 3. Implemented Changes Overview

| Stage | Subsystem | Key Files Modified | Summary of Changes |
| :--- | :--- | :--- | :--- |
| **Stage 1** | Security & Access Control | `src/middleware.ts`, `src/lib/auth/session.ts`, `src/app/api/automation/{cron,history}/route.ts`, `src/app/api/auth/login/route.ts`, `src/app/api/batches/[id]/**`, `src/app/api/suppliers/[id]/route.ts`, `src/app/api/notifications/**`, `src/app/api/push/**`, `src/app/api/whatsapp/remind/route.ts`, `src/app/api/profile/route.ts`, `src/app/api/products/barcode/route.ts`, `src/lib/actions/*-actions.ts` | Locked down public automation history, hardened cron secret verification, secured all 17 previously unguarded API routes and all 8 Server Action modules, redacted worker cost data on barcode/profile lookups, blocked worker POS discounts, and added login rate limiting. |
| **Stage 2** | Inventory & Valuation Integrity | `src/lib/services/sales.ts`, `src/lib/services/batches.ts`, `src/lib/services/inventory.ts`, `src/lib/services/products.ts`, `src/lib/services/reports.ts`, `src/app/(op)/reports/page.tsx`, `execution/restore_stock_and_clear_sales.mjs` | Removed `BATCH-DIRECT` phantom stock auto-creation, enforced atomic conditional `updateMany` stock deduction (`gte: deductQuantity`), unified `ACTIVE` batch stock rules, blocked closing non-empty batches, computed weighted-average batch item cost on duplicate batch additions, and grounded `/reports` stock valuation in actual batch costs. |
| **Stage 3** | Offline POS Idempotency & Recovery | `src/lib/services/sales.ts`, `src/lib/services/debt.ts`, `src/app/api/sales/route.ts`, `src/lib/mobile/sync.ts`, `src/lib/mobile/hooks.ts`, `src/components/mobile/SyncStatusBadge.tsx` | Added transaction-locked idempotency for sales and debt payments, wired `idempotencyKey` transmission in `MobileSyncManager` for both sales and debt payments, capped automatic retries at 3, and added failed-item retry/discard UI in `SyncStatusBadge.tsx`. |
| **Stage 4** | Financial Record Corrections | `src/lib/services/expenses.ts`, `src/app/api/expenses/route.ts`, `src/app/(op)/expenses/page.tsx`, `src/lib/services/debt.ts`, `src/app/api/debt/route.ts`, `src/lib/calculations/collections.ts`, `src/lib/services/customers.ts`, `src/app/(op)/customers/page.tsx`, `src/app/(op)/reports/page.tsx` | Implemented owner-only Expense Correction & Auditable Expense Voiding, owner-only atomic multi-sale Debt Payment Reversal, voided-sale debt payment integrity guard, collections exclusion of reversed/voided debt payments, and fixed `/reports` `CUSTOM` date range expense filtering. |

---

## 4. Security Fixes (Stage 1)

1. **Public Automation History Locked Down (`SEC-01` Fixed):**
   - [src/middleware.ts](file:///d:/Projects/Avencia%20Project/src/middleware.ts#L29-L36): Changed public path bypass from `pathname.startsWith("/api/automation/")` to exact match `pathname === "/api/automation/cron"`.
   - [src/app/api/automation/history/route.ts](file:///d:/Projects/Avencia%20Project/src/app/api/automation/history/route.ts#L7-L13): Added `requireAuth(request, { allowedRoles: ["OWNER"] })` and scoped queries to `auth!.businessId`.
2. **Cron Authorization Hardened (`SEC-02` Fixed):**
   - [src/app/api/automation/cron/route.ts](file:///d:/Projects/Avencia%20Project/src/app/api/automation/cron/route.ts#L13-L43): Removed `x-vercel-cron` header trust, enforced `crypto.timingSafeEqual` comparison against `CRON_SECRET`, and configured `verifyCronAuth` to fail closed (`return false`) when `CRON_SECRET` is missing.
3. **Owner-Only & Authenticated API Routes Secured (`SEC-04` Fixed):**
   - Enforced `requireAuth(req, { allowedRoles: ["OWNER"] })` and `AuditLog` tracking on:
     - [src/app/api/batches/[id]/route.ts](file:///d:/Projects/Avencia%20Project/src/app/api/batches/%5Bid%5D/route.ts) (`GET`, `PATCH`)
     - [src/app/api/batches/[id]/items/route.ts](file:///d:/Projects/Avencia%20Project/src/app/api/batches/%5Bid%5D/items/route.ts) (`POST`)
     - [src/app/api/batches/[id]/close/route.ts](file:///d:/Projects/Avencia%20Project/src/app/api/batches/%5Bid%5D/close/route.ts) (`POST`)
     - [src/app/api/suppliers/[id]/route.ts](file:///d:/Projects/Avencia%20Project/src/app/api/suppliers/%5Bid%5D/route.ts) (`GET`, `PATCH`, `DELETE`)
     - [src/app/api/push/devices/route.ts](file:///d:/Projects/Avencia%20Project/src/app/api/push/devices/route.ts) (`GET`)
     - [src/app/api/push/test/route.ts](file:///d:/Projects/Avencia%20Project/src/app/api/push/test/route.ts) (`POST`)
   - Enforced `requireAuth(req)` and tenant scoping (`auth!.businessId`) on:
     - [src/app/api/notifications/route.ts](file:///d:/Projects/Avencia%20Project/src/app/api/notifications/route.ts), `unread-count/route.ts`, `read-all/route.ts`, `[id]/route.ts`, `[id]/read/route.ts`
     - [src/app/api/push/subscribe/route.ts](file:///d:/Projects/Avencia%20Project/src/app/api/push/subscribe/route.ts), `unsubscribe/route.ts`, `vapid-public-key/route.ts`
     - [src/app/api/whatsapp/remind/route.ts](file:///d:/Projects/Avencia%20Project/src/app/api/whatsapp/remind/route.ts)
     - [src/app/api/profile/route.ts](file:///d:/Projects/Avencia%20Project/src/app/api/profile/route.ts) (redacting owner-only metrics/settings for `WORKER`)
     - [src/app/api/products/barcode/route.ts](file:///d:/Projects/Avencia%20Project/src/app/api/products/barcode/route.ts) (redacting `defaultCostPrice`, `defaultCostPriceNum`, and `batchItems` unit costs when `auth.user.role === "WORKER"`).
4. **Server Actions Independently Authenticated (`SEC-05` Fixed):**
   - Added `requireServerActionAuth()` in [src/lib/auth/session.ts](file:///d:/Projects/Avencia%20Project/src/lib/auth/session.ts#L291-L358) and enforced it across all 8 Server Action files (`batch-actions.ts`, `customer-actions.ts`, `expense-actions.ts`, `product-actions.ts`, `profit-actions.ts`, `report-actions.ts`, `sale-actions.ts`, `savings-actions.ts`).
5. **Worker Discount Restriction (`SEC-06` Fixed):**
   - [src/app/api/sales/route.ts](file:///d:/Projects/Avencia%20Project/src/app/api/sales/route.ts#L176-L183) and [src/lib/actions/sale-actions.ts](file:///d:/Projects/Avencia%20Project/src/lib/actions/sale-actions.ts#L17-L19) reject non-zero discounts from `WORKER` sessions with `403 Forbidden`.
   - *Owner Policy Note:* Because `Setting` does not yet define a configurable worker discount cap, worker discounts are conservatively locked to `GH₵0.00` (only `OWNER` accounts can apply discounts). If the owners wish to allow workers a small capped discount (e.g., up to 5%) in the future, it can be added to `Setting`.
6. **Deployment-Compatible Login Rate Limiting (`SEC-07` Fixed):**
   - [src/app/api/auth/login/route.ts](file:///d:/Projects/Avencia%20Project/src/app/api/auth/login/route.ts#L34-L98): Implemented `isLoginRateLimited()`, which queries consecutive `AUTH_LOGIN_FAILED` entries in PostgreSQL `AuditLog` within a 15-minute window (resetting on `AUTH_LOGIN_SUCCESS`) with an in-memory fallback map, returning `429 Too Many Requests` (`Retry-After: 900`) after 5 failed attempts per email or 10 per IP.

---

## 5. Inventory Integrity Improvements (Stage 2)

1. **Phantom Stock Creation Removed (`RISK-01` Fixed):**
   - In [src/lib/services/sales.ts](file:///d:/Projects/Avencia%20Project/src/lib/services/sales.ts#L142-L151), removed the entire `BATCH-DIRECT-YYYY` auto-batch creation block. When `!fifoResult.isFullyAllocated`, `createSale()` now aborts the transaction and throws:
     `Insufficient stock for "<Product Name>". Available: X, Requested: Y.`
2. **Atomic Non-Negative Stock Deduction:**
   - In [src/lib/services/sales.ts](file:///d:/Projects/Avencia%20Project/src/lib/services/sales.ts#L285-L304) and [src/lib/services/inventory.ts](file:///d:/Projects/Avencia%20Project/src/lib/services/inventory.ts#L50-L64), replaced unconditional `tx.batchItem.update` calls with conditional `tx.batchItem.updateMany({ where: { id, quantityRemaining: { gte: deductQuantity } }, data: { quantityRemaining: { decrement: deductQuantity } } })`. If a concurrent checkout depletes the batch item in parallel (`updated.count === 0`), the transaction rolls back cleanly with a concurrency conflict error rather than driving `quantityRemaining` negative.
3. **Unified Sellable Stock Definition & Safe Batch Closure (`RISK-07` Fixed):**
   - Standardized sellable stock across `products.ts`, `inventory.ts`, `sales.ts`, and `reports.ts` (`getProductReport`) as `BatchItem` records with `quantityRemaining > 0` in `ACTIVE` batches (`batch.status === "ACTIVE"`).
   - Updated `closeBatch()` ([src/lib/services/batches.ts](file:///d:/Projects/Avencia%20Project/src/lib/services/batches.ts#L196-L225)) to reject manual closure of any batch that still has `totalRemaining > 0`, preventing sellable stock from becoming hidden while still in stock.
   - Updated `syncBatchStatus()` ([src/lib/services/batches.ts](file:///d:/Projects/Avencia%20Project/src/lib/services/batches.ts#L341-L347)) so that if a sale from a `COMPLETED` batch is voided or stock is returned (`totalRemaining > 0`), the batch automatically transitions back to `ACTIVE`.
4. **Batch-Level Stock Cost Valuation:**
   - `getProducts()` and `getProductById()` ([src/lib/services/products.ts](file:///d:/Projects/Avencia%20Project/src/lib/services/products.ts#L202-L270)) now compute `stockCostValue = sum(quantityRemaining * unitCost)` across active batches.
   - [src/app/(op)/reports/page.tsx](file:///d:/Projects/Avencia%20Project/src/app/%28op%29/reports/page.tsx#L230-L240) now uses `p.stockCostValue` (actual batch cost) rather than multiplying by `defaultCostPriceNum`.

---

## 6. Offline Sync Improvements (Stage 3)

1. **Server-Enforced Sale Idempotency (`RISK-06` Fixed):**
   - [src/app/api/sales/route.ts](file:///d:/Projects/Avencia%20Project/src/app/api/sales/route.ts#L185-L189) extracts `X-Offline-Idempotency-Key`, `X-Idempotency-Key`, or `body.idempotencyKey` and passes it to `createSale()`.
   - [src/lib/services/sales.ts](file:///d:/Projects/Avencia%20Project/src/lib/services/sales.ts#L55-L100) checks for existing sales matching `[idemp:<key>]` before the transaction and acquires a PostgreSQL transaction-scoped advisory lock (`SELECT pg_advisory_xact_lock(hashtext(...))`) inside `prisma.$transaction` before re-verifying, ensuring concurrent or sequential retries return the original sale without duplicate rows or double stock deductions.
2. **Offline Debt Payment Idempotency Transmission & Concurrency Lock:**
   - [src/lib/mobile/sync.ts](file:///d:/Projects/Avencia%20Project/src/lib/mobile/sync.ts#L244-L256) now transmits `"X-Idempotency-Key": pendingDebt.offlineId` and `idempotencyKey: pendingDebt.offlineId` to `POST /api/debt`.
   - [src/lib/services/debt.ts](file:///d:/Projects/Avencia%20Project/src/lib/services/debt.ts#L152-L214) acquires a transaction-level advisory lock and re-verifies `tx.debtPayment.findUnique({ where: { idempotencyKey } })` inside `prisma.$transaction`.
3. **Failure Recovery Without Data Loss:**
   - [src/lib/mobile/sync.ts](file:///d:/Projects/Avencia%20Project/src/lib/mobile/sync.ts#L123-L276) caps automatic background retries at `MAX_AUTO_RETRIES = 3` (and immediately pauses auto-retry on `4xx` validation rejections) while preserving failed items in IndexedDB.
   - [src/components/mobile/SyncStatusBadge.tsx](file:///d:/Projects/Avencia%20Project/src/components/mobile/SyncStatusBadge.tsx#L158-L320) and [src/lib/mobile/hooks.ts](file:///d:/Projects/Avencia%20Project/src/lib/mobile/hooks.ts#L196-L273) now display pending debt payments alongside pending sales/customers, show server error messages on failed items, and provide **"Retry"** and **"Discard Failed Item"** buttons so workers can recover without logging out or losing other offline records.

---

## 7. Financial Correction Workflows (Stage 4)

1. **Owner-Only Expense Correction & Auditable Voiding (`RISK-09` Fixed):**
   - Implemented `updateExpense()` and `voidExpense()` in [src/lib/services/expenses.ts](file:///d:/Projects/Avencia%20Project/src/lib/services/expenses.ts#L131-L287) and exposed owner-only `PATCH /api/expenses` and `DELETE /api/expenses` in [src/app/api/expenses/route.ts](file:///d:/Projects/Avencia%20Project/src/app/api/expenses/route.ts#L85-L180).
   - Voiding an expense sets `amount = 0`, detaches any `batchId`, prefixes `[VOIDED]`, records the original amount and reason in `notes`, and writes an `EXPENSE_VOIDED` entry in `AuditLog`—preserving the historical voucher record without distorting profit calculations.
   - Added **Correct** and **Void** actions and confirmation modal to [src/app/(op)/expenses/page.tsx](file:///d:/Projects/Avencia%20Project/src/app/%28op%29/expenses/page.tsx).
2. **Owner-Only Atomic Debt Payment Reversal (`RISK-09` Fixed):**
   - Implemented `reverseDebtPayment()` in [src/lib/services/debt.ts](file:///d:/Projects/Avencia%20Project/src/lib/services/debt.ts#L409-L618) and exposed owner-only `DELETE /api/debt` in [src/app/api/debt/route.ts](file:///d:/Projects/Avencia%20Project/src/app/api/debt/route.ts#L136-L181).
   - Atomically restores `amountPaid`, `balanceDue`, `paymentStatus`, and `status` across all affected sales (supporting both single-sale and multi-sale FIFO `allocationBreakdown`), blocks reversal if the payment was already allocated to a recorded `BankDeposit`, preserves the `DebtPayment` row with `amount = 0` and full reversal metadata in `allocationBreakdown` and `notes`, prevents repeated reversals, and logs `DEBT_PAYMENT_REVERSED` in `AuditLog`.
   - Added a **Debt Payment History & Reverse** section to the Customer Detail Sheet in [src/app/(op)/customers/page.tsx](file:///d:/Projects/Avencia%20Project/src/app/%28op%29/customers/page.tsx#L1071-L1175).
3. **Voided Sale & Debt Payment Integrity (`RISK-08` Fixed):**
   - `voidSale()` and `reviewSaleCancellation()` ([src/lib/services/sales.ts](file:///d:/Projects/Avencia%20Project/src/lib/services/sales.ts#L455-L520)) now invoke `hasActiveDebtPaymentsForSale()` and block voiding any sale that has active (unreversed) debt payments allocated to it until those debt payments are reversed first.
   - `extractCollectionItems()` ([src/lib/calculations/collections.ts](file:///d:/Projects/Avencia%20Project/src/lib/calculations/collections.ts#L158-L250)) excludes reversed debt payments and any multi-sale allocation slice pointing to a voided sale.
4. **Executive Reports Custom Date Filter Fixed (`RISK-11` Fixed):**
   - [src/app/(op)/reports/page.tsx](file:///d:/Projects/Avencia%20Project/src/app/%28op%29/reports/page.tsx#L136-L170) now applies the exact same inclusive `CUSTOM` date range boundary (`00:00:00.000` to `23:59:59.999`) to both `filteredSales` and `filteredExpenses`.

---

## 8. Database Changes and Migration Safety

- **Zero Production Database Operations Executed:** Because `.env` points to the live Neon PostgreSQL database and no separate disposable test database URL was provided, **zero migrations, schema pushes, or data mutations were executed against Neon PostgreSQL**.
- **100% Live Schema Compatibility:** All Phase 2A features (`Sale` idempotency with `pg_advisory_xact_lock` + `[idemp:<key>]`, `DebtPayment.idempotencyKey`, `DebtPayment` reversal metadata in `allocationBreakdown` JSON + `notes`, auditable `Expense` voiding/correction, and `AuditLog`-backed login rate limiting) were engineered to operate directly on the **existing migrated columns** in `prisma/schema.prisma`, preventing any runtime `P2022 column does not exist` errors on the live database.

---

## 9. Test Results

All pure unit and verification suites were executed locally and passed with **0 failures** and **0 TypeScript compiler errors**:

| Verification Suite / Command | Result | Details |
| :--- | :--- | :--- |
| `node --test tests/phase_2a_stabilization.test.mjs` | **PASS (18 / 18 tests)** | Verified Stage 1 security guards, Stage 2 inventory & valuation rules, Stage 3 offline idempotency & retry caps, and Stage 4 financial corrections & collections integrity. |
| `node --test tests/weekly_collections_and_bank_deposits.test.mjs` | **PASS (16 / 16 tests)** | Verified collections extraction, FIFO bank deposit allocation, over-allocation prevention, and period breakdowns. |
| `node --test tests/cash_backed_allocation.test.js` | **PASS (23 / 23 tests)** | Verified cash-backed profit realization and allocation rules. |
| `node --test tests/qa_authorization_security.test.js` | **PASS (25 / 25 tests)** | Verified JWT signing, RBAC data minimization, 30-minute edit window, debt waterfall, and cancellation workflows. |
| `npx.cmd tsx src/lib/calculations/financial.test.ts` | **PASS** | Pure financial math unit tests passed. |
| `npx.cmd tsx src/lib/inventory/fifo.test.ts` | **PASS** | Pure FIFO batch allocation unit tests passed. |
| `npx.cmd tsc --noEmit` | **PASS (0 errors)** | Full repository TypeScript typecheck succeeded cleanly. |

---

## 10. Acceptance Criteria Matrix

| Requirement | Status | Evidence |
| :--- | :--- | :--- |
| **Unauthenticated users cannot access protected resources** | **VERIFIED** | `src/middleware.ts:29-36`, `tests/phase_2a_stabilization.test.mjs` (1.1, 1.2, 1.5) |
| **Workers cannot perform owner-only operations** | **VERIFIED** | `allowedRoles: ["OWNER"]` added to `/api/batches/[id]*`, `/api/suppliers/[id]`, `/api/push/{devices,test}`, `/api/automation/history`, `/api/expenses`, `/api/debt` (`DELETE`), `/api/sales` (`DELETE`). |
| **Owner-only Server Actions independently verify authorization** | **VERIFIED** | `requireServerActionAuth()` in `src/lib/auth/session.ts:291-358` enforced across all 8 files in `src/lib/actions/*-actions.ts`. |
| **Public automation history is protected** | **VERIFIED** | `src/middleware.ts:33`, `src/app/api/automation/history/route.ts:8-11`. |
| **Cron authorization cannot be bypassed through a spoofable header** | **VERIFIED** | `x-vercel-cron` trust removed in `src/app/api/automation/cron/route.ts:26-43`; uses `crypto.timingSafeEqual` and fails closed. |
| **Sensitive worker data is appropriately redacted** | **VERIFIED** | Cost fields redacted for `WORKER` in `src/app/api/products/barcode/route.ts:211-236`, `src/app/api/profile/route.ts:16-30`, and `src/lib/actions/product-actions.ts:24-28`. |
| **Worker discount restrictions are enforced server-side** | **VERIFIED** | `src/app/api/sales/route.ts:176-183`, `src/lib/actions/sale-actions.ts:17-19`. |
| **Login rate limiting is appropriately implemented** | **VERIFIED** | `isLoginRateLimited()` backed by PostgreSQL `AuditLog` + memory fallback in `src/app/api/auth/login/route.ts:34-137`. |
| **No phantom stock creation (`BATCH-DIRECT` removed)** | **VERIFIED** | `src/lib/services/sales.ts:142-151` rejects out-of-stock sales with `Insufficient stock`. |
| **Concurrent sales cannot create negative inventory** | **VERIFIED** | Conditional `tx.batchItem.updateMany({ where: { id, quantityRemaining: { gte: deductQuantity } } })` in `src/lib/services/sales.ts:285-304` and `inventory.ts:50-64`. |
| **Stock totals and valuations are consistent across screens** | **VERIFIED** | `ACTIVE` batch filter unified across `sales.ts`, `products.ts`, `inventory.ts`, `reports.ts`; `closeBatch()` blocks closing non-empty batches (`batches.ts:214-219`); `/reports` uses `stockCostValue` (`reports/page.tsx:230-240`). |
| **Replaying the same offline sale or debt payment produces no duplicate** | **VERIFIED** | `pg_advisory_xact_lock` + idempotency key checks in `sales.ts:55-100` and `debt.ts:152-214`; `MobileSyncManager` sends `idempotencyKey` for both (`sync.ts:189, 250`). |
| **Failed offline items do not endlessly retry and remain recoverable** | **VERIFIED** | `MAX_AUTO_RETRIES = 3` in `src/lib/mobile/sync.ts:25` and Retry/Discard UI in `src/components/mobile/SyncStatusBadge.tsx:193-315`. |
| **Expenses can be safely corrected or voided by an owner with audit logs** | **VERIFIED** | `updateExpense()` and `voidExpense()` in `src/lib/services/expenses.ts:131-287`, `PATCH/DELETE /api/expenses`, and `/expenses` UI. |
| **Debt payments can be safely reversed by an owner across multi-sale FIFO** | **VERIFIED** | `reverseDebtPayment()` in `src/lib/services/debt.ts:409-618`, `DELETE /api/debt`, and `/customers` UI. |
| **Voided sales do not leave inconsistent debt payment allocations** | **VERIFIED** | `hasActiveDebtPaymentsForSale()` in `src/lib/services/sales.ts:455-520` and `extractCollectionItems()` in `src/lib/calculations/collections.ts:158-250`. |
| **Custom-date reports calculate the appropriate expense period** | **VERIFIED** | `filteredExpenses` `CUSTOM` date branch added in `src/app/(op)/reports/page.tsx:161-167`. |

---

## 11. Outstanding Risks & Deferred Scope (Sections 11 & 12)

Per the approved Phase 2A scope boundaries, the following structural accounting and database items remain deferred to **Phase 2B**:
1. **Batch Landed Cost (`additionalCosts`) Amortization into Unit COGS (`RISK-03`):** `Batch.additionalCosts` (shipping/customs) is still tracked at the batch header level rather than amortized into `BatchItem.unitCost`.
2. **Four-Bucket Financial Allocation Engine (`STOCK_CAPITAL`, `OPERATIONS`, `OWNERS_PAY`, `RESERVE_AND_GROWTH`) (`RISK-02`):** The `/profit` module still uses the 3-bucket 50/30/20 (`SAVINGS`/`NEEDS`/`WANTS`) split until the owners approve the Phase 2B financial accounting reconstruction.
3. **Database Unique Constraints on `Product.sku`, `Product.barcode`, `Batch.reference`, and Dedicated `Sale.idempotencyKey` Column:** Deferred from physical schema migration until a staging/development database is confirmed or a scheduled maintenance window with a verified Neon branch backup is approved.

---

## 13. Files Changed (29 Modified, 2 New)

### Modified Tracked Files (29)
1. `execution/restore_stock_and_clear_sales.mjs`
2. `src/middleware.ts`
3. `src/lib/auth/session.ts`
4. `src/lib/calculations/collections.ts`
5. `src/lib/mobile/hooks.ts`
6. `src/lib/mobile/sync.ts`
7. `src/lib/services/batches.ts`
8. `src/lib/services/customers.ts`
9. `src/lib/services/debt.ts`
10. `src/lib/services/expenses.ts`
11. `src/lib/services/inventory.ts`
12. `src/lib/services/products.ts`
13. `src/lib/services/reports.ts`
14. `src/lib/services/sales.ts`
15. `src/lib/actions/batch-actions.ts`
16. `src/lib/actions/customer-actions.ts`
17. `src/lib/actions/expense-actions.ts`
18. `src/lib/actions/product-actions.ts`
19. `src/lib/actions/profit-actions.ts`
20. `src/lib/actions/report-actions.ts`
21. `src/lib/actions/sale-actions.ts`
22. `src/lib/actions/savings-actions.ts`
23. `src/app/api/auth/login/route.ts`
24. `src/app/api/automation/cron/route.ts`
25. `src/app/api/automation/history/route.ts`
26. `src/app/api/batches/[id]/route.ts`
27. `src/app/api/batches/[id]/items/route.ts`
28. `src/app/api/batches/[id]/close/route.ts`
29. `src/app/api/debt/route.ts`
30. `src/app/api/expenses/route.ts`
31. `src/app/api/notifications/route.ts`
32. `src/app/api/notifications/unread-count/route.ts`
33. `src/app/api/notifications/read-all/route.ts`
34. `src/app/api/notifications/[id]/route.ts`
35. `src/app/api/notifications/[id]/read/route.ts`
36. `src/app/api/products/barcode/route.ts`
37. `src/app/api/profile/route.ts`
38. `src/app/api/push/devices/route.ts`
39. `src/app/api/push/subscribe/route.ts`
40. `src/app/api/push/unsubscribe/route.ts`
41. `src/app/api/push/test/route.ts`
42. `src/app/api/push/vapid-public-key/route.ts`
43. `src/app/api/sales/route.ts`
44. `src/app/api/suppliers/[id]/route.ts`
45. `src/app/api/whatsapp/remind/route.ts`
46. `src/app/(op)/customers/page.tsx`
47. `src/app/(op)/expenses/page.tsx`
48. `src/app/(op)/reports/page.tsx`
49. `src/components/mobile/SyncStatusBadge.tsx`

### New Files Added on Branch (2)
1. `tests/phase_2a_stabilization.test.mjs`
2. `AVENCIA_PHASE_2A_IMPLEMENTATION_REPORT.md`

---

## 14. Git Commit(s)

Committed locally on dedicated branch `phase-2a-stabilization` (see commit hash in completion summary). Not merged to `main` and not pushed to remote.

---

## 15. Recommended Next Milestone

### **PHASE 2B — LANDED COST AMORTIZATION & FOUR-BUCKET FINANCIAL ALLOCATION ENGINE**
Now that security, stock truth, offline sync idempotency, expense corrections, and debt payment reversals are stabilized, Phase 2B should:
1. Apportion `Batch.additionalCosts` (shipping/customs) into landed unit COGS (`BatchItem`) and prevent double-counting with batch-linked expenses.
2. Replace the fixed 50/30/20 (`SAVINGS`/`NEEDS`/`WANTS`) split with the **Four-Bucket Financial Priority Waterfall** (`1. STOCK_CAPITAL`, `2. OPERATIONS`, `3. OWNERS_PAY`, `4. RESERVE_AND_GROWTH`), complete with an inflow/outflow disbursement ledger so owners can track recovered stock capital, actual owner payouts, and reserve withdrawals.

---

## 16. Deployment Status

**NOTHING WAS DEPLOYED.**
- No changes were pushed to GitHub or deployed to Vercel.
- No migrations or mutations were executed against the production Neon PostgreSQL database.
- All changes reside strictly on the local git branch `phase-2a-stabilization` awaiting owner review and approval.
