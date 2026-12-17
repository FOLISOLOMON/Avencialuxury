# Avencia Luxury — Hybrid Storefront Final Implementation & Testing Report

**Branch:** `feat/hybrid-luxury-storefront`  
**Plan Document:** [docs/AVENCIA_HYBRID_STOREFRONT_PLAN.md](file:///d:/Projects/Avencia%20Project/docs/AVENCIA_HYBRID_STOREFRONT_PLAN.md)

---

## A. Executive Summary

Avencia Luxury has been extended with a **Quiet Luxury public fragrance storefront** and an **internal Online Orders management workflow**, built directly on top of Avencia's existing Next.js 15 App Router, Prisma, and PostgreSQL architecture without disrupting any existing Owner OP, Worker PWA, POS, inventory, refund, or financial systems.

Customers can now:
- Discover Avencia at `/store` and browse real, active, in-stock perfumes at `/shop` and `/collections` with live prices (`GH₵`) and availability indicators.
- Inspect real recorded scent metadata on `/shop/[slug]` and receive transparent, non-fabricated fragrance matches on `/fragrance-finder`.
- Manage a persistent shopping bag across page reloads, validate prices and stock authoritatively on the server, and submit guest order requests (`/checkout`) with zero mandatory registration.
- Track order requests securely (`/order-status`), consult Avencia on WhatsApp using Avencia's real contact numbers (`0556703281`, `0557513558`), or optionally create an isolated customer account (`/account`) to view order requests, past purchases, and saved preferences.

Internally, the business owner gains a dedicated **Online Orders** workspace (`/online-orders`) to review incoming requests against live batch stock, message customers on WhatsApp, manage order statuses, and convert confirmed orders into authoritative POS sales in a single idempotent action.

---

## B. Architecture

- **Zero Route Conflicts:** `/` remains the authenticated Owner OP Dashboard and `/mobile` remains the Worker PWA. All public storefront pages live under `src/app/(storefront)/` (`/store`, `/shop`, `/shop/[slug]`, `/collections`, `/fragrance-finder`, `/cart`, `/checkout`, `/order-confirmation`, `/order-status`, `/contact`, `/account`).
- **Unified Public Route Boundary:** `STOREFRONT_PUBLIC_PREFIXES` in `src/lib/storefront/routes.ts` is consumed by `src/middleware.ts` and client providers (`SessionMonitor.tsx`, `LiveSyncProvider.tsx`, `QuickPriceProvider.tsx`), ensuring public visitors never trigger internal staff session checks or background OP sync calls.
- **Reusable Existing Services:**
  - Phone validation/normalization & WhatsApp URL construction reuse `src/lib/connect/contact.ts` and `src/lib/connect/config.ts`.
  - Customer deduplication reuses `findActiveCustomerByNormalizedPhone` (`src/lib/services/customer-dedupe-core.ts`) and `formatGhanaPhoneNumber` (`src/lib/utils.ts`).
  - Advisory locking reuses `acquireFailClosedAdvisoryLock` (`src/lib/inventory/locking.ts`).
  - Password hashing/verification reuses `src/lib/auth/password.ts`.
  - Order-to-sale conversion delegates directly to `createSale()` (`src/lib/services/sales.ts`) rather than introducing a parallel sales/FIFO/ledger engine.

---

## C. Features Delivered

### Public Storefront (`src/app/(storefront)/` & `src/components/storefront/`)
1. **Quiet Luxury Visual System:** Deep Burgundy (`#451E2D`), Warm Ivory (`#F3EBDD`), Cormorant Garamond headings, Montserrat body typography, existing `/logo/avencia-lockup-*` and `/logo/avencia-mark-*` brand assets, and graceful monogram bottle fallback (`ProductImage.tsx`) when `imageUrl` is absent or fails to load.
2. **Storefront Homepage (`/store`):** Hero, Featured Fragrances, Curated Collections, New Arrivals, Most Requested Perfumes (computed strictly from non-voided/non-refunded `SaleItem` counts), Fragrance Finder spotlight, Brand Story, and WhatsApp Concierge.
3. **Catalogue & Product Details (`/shop`, `/shop/[slug]`, `/collections`):** Live search, category/fragrance family/concentration/max-budget filters, sorting, real stock & price display, and product pages displaying only recorded database metadata.
4. **Persistent Cart & Slide-Over Drawer (`/cart`, `CartDrawer.tsx`, `StorefrontCartProvider.tsx`):** `localStorage` persistence with automatic server-side revalidation via `POST /api/storefront/cart/validate`.
5. **Guest Checkout & Order Requests (`/checkout`, `/order-confirmation`):** Collects customer name, Ghana mobile number, delivery location, and optional delivery notes; enforces idempotent submission, safe customer matching/deduplication, and displays a unique `AV-ORD-YYYYMMDD-XXXX` reference clearly marked as awaiting Avencia's confirmation.
6. **Order Tracking (`/order-status`):** Protected lookup requiring both `orderReference` and matching normalized checkout phone number (`POST /api/storefront/orders/status`).
7. **WhatsApp Customer Concierge (`/contact`, `src/lib/storefront/whatsapp.ts`):** Product-specific, order-specific, finder-specific, and general WhatsApp click-to-chat links using Avencia's verified phone lines.
8. **Fragrance Finder (`/fragrance-finder`):** Transparent metadata scoring (`recommendFragrances`) across real active in-stock products with factual match reasons.
9. **Optional Customer Accounts (`/account`):** Isolated registration, sign-in, sign-out, profile/delivery/fragrance preference saving, online order history, and linked purchase history (`GET`/`PATCH /api/storefront/auth/me`).

### Internal Owner Operations (`src/app/(op)/online-orders/` & `src/app/api/online-orders/`)
10. **Owner Online Orders Workspace (`/online-orders`):** Linked in `DesktopSidebar.tsx` (with live `AWAITING_REVIEW` count badge) and `MoreSheet.tsx`. Supports status filtering, search, live active-stock verification per line item, internal review notes, WhatsApp customer outreach, lifecycle transitions (`CONFIRMED`, `AWAITING_PAYMENT`, `PROCESSING`, `READY_FOR_DELIVERY`, `COMPLETED`, `CANCELLED`, `REJECTED`), and single-conversion **Convert to POS Sale** modal.

---

## D. Features Not Completed / Deferred

- **Live End-to-End Browser & Database Execution Against PostgreSQL:** Deliberately **not executed** in this phase because `.env` points to the live Avencia database and the additive migration has not been applied to production. No automated browser (Playwright/DevTools) walkthrough was run against a live server with the new tables migrated.
- **Explicit Stock Reservation Hold Prior to Confirmation:** Deferred by design; stock availability is checked live at checkout and again in `/online-orders` before owner confirmation and conversion via `createSale()` FIFO deduction.

---

## E. Database Changes

- **Schema Additions (`prisma/schema.prisma`):**
  - Enum `OnlineOrderStatus`
  - Models `OnlineOrder`, `OnlineOrderItem`, `StorefrontCustomerAccount`, `StorefrontCustomerSession`
  - Additive relation fields on `Business`, `Product`, `Customer`, and `Sale`
- **Migration Created:** `prisma/migrations/20261216120000_add_online_storefront_orders_and_accounts/migration.sql`
- **Production Database Confirmation:** **Zero migrations (`prisma migrate deploy` / `db push`) and zero database writes were executed against the production database.** Only local Prisma Client code generation (`npx.cmd prisma generate`) was run.

---

## F. Security Assessment

- **Data Minimization:** Public DTO mapper (`toPublicStorefrontProduct`) and Prisma `select` projections whitelist only retail fields; `defaultCostPrice`, `unitCost`, `profit`, `supplierId`, and internal batch structures are never queried or serialized.
- **Server-Authoritative Pricing & Stock:** Cart validation and order creation ignore any client-supplied prices or totals and recompute line totals strictly from `Product.sellingPrice` and live `ACTIVE` batch `quantityRemaining` inside a PostgreSQL transaction.
- **Idempotency & Concurrency:** Order creation uses `pg_advisory_xact_lock` + `@@unique([businessId, idempotencyKey])`. Sale conversion uses `convertedSaleId` (`@unique`) + `createSale({ idempotencyKey: "online-order-" + order.id })`.
- **Auth & Token Isolation:** Customer sessions use a separate cookie (`avencia_customer_session`), separate table (`StorefrontCustomerSession`), and explicit `scope: "storefront_customer"` JWT claim. `verifySessionToken` in `src/lib/auth/token.ts` explicitly rejects any non-staff scoped token, preventing cross-authentication into Owner/Worker routes.
- **Endpoint Guardrails:** All public storefront endpoints enforce Zod schema validation and sliding-window rate limiting (`src/lib/storefront/rate-limit.ts`). All internal `/api/online-orders/**` endpoints require `requireAuth(req, { allowedRoles: ["OWNER"] })`.

---

## G. Testing Results

| Check / Suite | Result | Details |
|---|---|---|
| TypeScript (`npx.cmd tsc --noEmit`) | **PASS** | Exit code `0`, 0 errors |
| ESLint (`npm.cmd run lint`) | **PASS** | Exit code `0`, 0 errors (0 warnings in storefront/online-orders files; pre-existing hook-deps warnings in unrelated `(op)` pages unchanged) |
| Production Build (`npm.cmd run build`) | **PASS** | Exit code `0`, all 11 storefront pages, 13 new API routes, `/online-orders`, and middleware compiled cleanly |
| New Storefront Suite (`tests/storefront_hybrid_commerce.test.mjs`) | **PASS** | 13 / 13 tests passed across 5 suites (DTO sanitization, slugs, availability, filters, Fragrance Finder, cart/order validation, lifecycle & conversion guards, WhatsApp, rate limiting, token isolation, route boundaries) |
| Existing Security & Regression Suites (`connect_page_security.test.mjs`, `quick_price.test.mjs`, `duplicate_customer_stage1.test.mjs`, `phase_2a_release_security.test.mjs`, `qa_authorization_security.test.js`, `qa_business_logic.test.js`) | **PASS** | 99 / 99 tests passed across 27 suites (total **112 / 112 passed**, 0 failed, 0 skipped) |
| Live Browser / Live DB Integration Tests | **NOT RUN** | Requires applying the additive migration to a staging/non-production database first |

---

## H. Business Integrity Verification

- **Existing POS Workflows:** Preserved untouched; `createSale()` continues to govern all revenue, FIFO batch deductions, `SalePayment`, and ledger postings.
- **Existing Inventory & Financial Logic:** Preserved untouched; `OnlineOrder` records are completely separate from `Sale`, `SaleItem`, `DebtPayment`, and `JournalEntry`.
- **Unconfirmed Orders Excluded from Reporting:** `createOnlineOrder()` only writes `OnlineOrder` / `OnlineOrderItem` rows (`status: AWAITING_REVIEW`) and never creates `Sale` or `InventoryTransaction` entries.
- **Duplicate Sales Prevented:** `OnlineOrder.convertedSaleId` is `@unique`, `canConvertOrderToSale()` blocks already-converted or unconfirmed orders, and `convertOnlineOrderToSale()` supplies deterministic `idempotencyKey: "online-order-" + order.id` to `createSale()`.

---

## I. Remaining Risks

1. **Pending Schema Migration (High — Operational):** Because production migrations were intentionally not run, `/store` and `/online-orders` API routes querying `OnlineOrder` or `StorefrontCustomerAccount` will fail until `prisma migrate deploy` applies `20261216120000_add_online_storefront_orders_and_accounts` on the target database.
2. **In-Memory Rate Limiting (Low — Architectural):** `rate-limit.ts` uses per-instance sliding windows, suitable for single-instance or burst throttling; high-volume multi-region traffic would benefit from Redis/Upstash backing later.
3. **Root `/` vs `/store` Entry Point (Low — Product Routing):** Root `/` remains the Owner OP Dashboard to avoid breaking existing staff workflows and bookmarks; if the owner later wants `avencialuxury.vercel.app/` to serve shoppers while moving OP to `/op`, that can be done as a deliberate cutover.

---

## J. Final Review & Deployment Instructions

### 1. Run Locally (Against a Non-Production Database)
1. Point `DATABASE_URL` in `.env` to a non-production/staging PostgreSQL database.
2. Apply migrations: `npx prisma migrate deploy`
3. Start dev server: `npm run dev`

### 2. Routes to Inspect
- **Customer Storefront:** `/store`, `/shop`, `/collections`, `/fragrance-finder`, `/cart`, `/checkout`, `/order-status`, `/contact`, `/account`
- **Owner Management:** `/online-orders` (and existing `/`, `/sales`, `/products`, `/reports`)

### 3. Manual Verification Steps (Staging)
1. Open `/store` and `/shop` in an incognito browser (unauthenticated) — verify real products, prices, and stock show cleanly with zero `/login` redirects.
2. Add items to bag, refresh browser, proceed to `/checkout`, submit guest order with a valid Ghana phone (`055...`) — confirm `AV-ORD-...` reference appears.
3. Check `/reports` and `/sales` as Owner — confirm revenue, profit, and physical stock have **not** changed.
4. Open `/online-orders` as Owner — inspect the new order, click **Confirm Order**, then click **Convert to POS Sale & Deduct Stock**, and verify a single `Sale` is created and subsequent conversion attempts are blocked.
5. Test `/order-status` using the order reference and checkout phone number.

### 4. Production Deployment Prerequisites
1. Review and merge `feat/hybrid-luxury-storefront` into `main` when ready.
2. Run `npx prisma migrate deploy` against the target database so the 4 new storefront tables and `OnlineOrderStatus` enum exist before traffic reaches the new routes.
3. Verify `AUTH_SECRET` (>= 32 bytes) is configured in Vercel environment variables.
