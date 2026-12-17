# Avencia Luxury — Hybrid Storefront Architecture & Implementation Plan

## 1. Executive Context & Architectural Principles

Avencia Luxury operates an existing production Next.js 15 App Router business operating system (`(op)` Owner dashboard & `/mobile` Worker PWA) backed by Prisma 6 and Neon PostgreSQL.

This plan extends Avencia with a **public Quiet Luxury customer storefront** and an **internal Online Orders management workflow** while preserving 100% of existing business logic, accounting integrity, POS operations, and staff authentication.

### Non-Negotiable Safety & Architecture Rules
1. **Zero Conflict with Existing Routes:** `/` remains the Owner OP Dashboard (`src/app/(op)/page.tsx`) and `/mobile` remains the Worker PWA. The public customer storefront is anchored at `/store` plus `/shop`, `/shop/[slug]`, `/collections`, `/fragrance-finder`, `/cart`, `/checkout`, `/order-confirmation`, `/order-status`, `/contact`, and `/account`.
2. **Financial Separation:** Online order requests (`OnlineOrder`) are **NOT** completed `Sale` records. They never increase revenue, gross profit, or payment totals, and never deduct FIFO inventory until the Owner explicitly reviews and converts a confirmed order through the existing `createSale()` service (`src/lib/services/sales.ts`).
3. **Strict Data Minimization:** Public storefront APIs and Server Components only project whitelisted retail fields (`id`, `slug`, `name`, `brand`, `category`, `size`, `fragranceFamily`, `fragranceNotes`, `concentration`, `occasionTags`, `description`, `imageUrl`, `sellingPrice`, `availableQuantity`, `availabilityStatus`, `currency`). Purchase cost (`defaultCostPrice`), batch unit costs, supplier records, and internal financial metrics are never queried or serialized for public endpoints.
4. **Auth Isolation:** Staff authentication (`avencia_session`) and optional storefront customer authentication (`avencia_customer_session`) use separate cookies, separate database session tables, and explicit `scope: "storefront_customer"` JWT claims so neither can cross-authenticate into the other's routes.
5. **Production Database Safety:** Schema extensions are additive and saved in `prisma/migrations/20261216120000_add_online_storefront_orders_and_accounts/migration.sql`. No migrations or test writes are executed against the production database.

---

## 2. Route Structure

### Public Customer Storefront (`src/app/(storefront)/`)
| Route | Purpose |
|---|---|
| `/store` | Quiet Luxury storefront homepage (Hero, Featured Fragrances, New Arrivals, Real Best Sellers, Curated Collections, Fragrance Finder spotlight, Brand Story, WhatsApp Concierge) |
| `/shop` | Full active in-stock perfume catalogue with live search, category/fragrance family/price filters, and sorting |
| `/shop/[slug]` | Individual perfume detail page with real recorded metadata, quantity selector, Add to Cart, and product-specific WhatsApp enquiry |
| `/collections` | Curated fragrance collections grouped dynamically from real product categories and fragrance families |
| `/fragrance-finder` | Transparent preference-driven fragrance discovery ranked against genuine in-stock Avencia inventory |
| `/cart` | Full-page shopping cart with server price/stock revalidation |
| `/checkout` | Guest & optional-account order request checkout (`ORDER REQUEST & BUSINESS CONFIRMATION` model) |
| `/order-confirmation` | Order request confirmation screen with unique `AV-ORD-...` reference and WhatsApp confirmation shortcut |
| `/order-status` | Order request tracker (protected by `orderReference` + matching normalized Ghana `phone`) |
| `/contact` | Avencia concierge, phone/WhatsApp lines (`AVENCIA_CONNECT_CONFIG`), and digital contact card integration |
| `/account` | Optional customer sign-in/registration, order request history, contact management, and saved fragrance preferences |

### Public Storefront APIs (`src/app/api/storefront/`)
- `GET /api/storefront/products` — Paginated, filtered public catalogue + filter facets
- `GET /api/storefront/products/[slug]` — Single product detail
- `POST /api/storefront/cart/validate` — Server-authoritative price & availability revalidation
- `POST /api/storefront/orders` — Transactional, idempotent order request creation + customer phone deduplication
- `POST /api/storefront/orders/status` — Reference + normalized phone gated order status lookup
- `POST /api/storefront/fragrance-finder` — Transparent metadata scoring across active in-stock products
- `POST /api/storefront/auth/register` — Optional customer account registration
- `POST /api/storefront/auth/login` — Optional customer login
- `POST /api/storefront/auth/logout` — Revoke customer session & clear cookie
- `GET / PATCH /api/storefront/auth/me` — Fetch/update customer profile, saved preferences, and order history

### Internal Owner Online Order Management (`src/app/(op)/online-orders/` & `src/app/api/online-orders/`)
- `GET /online-orders` — Owner-only management view (KPI strip, status filter tabs, search, live inventory check, WhatsApp customer link, lifecycle status transitions, and Convert to Sale)
- `GET /api/online-orders` — Owner-authenticated list with live available stock per line item
- `GET / PATCH /api/online-orders/[id]` — Inspect & transition order lifecycle (`AWAITING_REVIEW` -> `CONFIRMED` -> `AWAITING_PAYMENT` -> `PAID`/`PARTIALLY_PAID` -> `PROCESSING` -> `READY_FOR_DELIVERY` -> `COMPLETED` / `CANCELLED` / `REJECTED`) with audit logging
- `POST /api/online-orders/[id]/convert-to-sale` — Owner-only single-conversion into a real POS `Sale` via `createSale()`, guarded by `convertedSaleId` and deterministic idempotency key `online-order-<orderId>`

---

## 3. Database Architecture (Additive Only)

1. **`OnlineOrderStatus` Enum:** `AWAITING_REVIEW`, `CONFIRMED`, `AWAITING_PAYMENT`, `PARTIALLY_PAID`, `PAID`, `PROCESSING`, `READY_FOR_DELIVERY`, `COMPLETED`, `CANCELLED`, `REJECTED`.
2. **`OnlineOrder` Model:** Stores `orderReference` (unique), `businessId`, optional `customerId`, optional `accountId`, `customerName`, `customerPhone`, `normalizedPhone`, `deliveryLocation`, `deliveryNotes`, `status`, `subtotal`, `currency`, `idempotencyKey` (unique per business), `convertedSaleId` (unique FK to `Sale`), lifecycle timestamps (`confirmedAt`, `rejectedAt`, `cancelledAt`, `completedAt`, `convertedAt`), `internalNotes`, `rejectionReason`, `cancelReason`.
3. **`OnlineOrderItem` Model:** Snapshot of `productId`, `productName`, `productSize`, `concentration`, `quantity`, `unitPrice`, `lineTotal`.
4. **`StorefrontCustomerAccount` & `StorefrontCustomerSession` Models:** Isolated optional customer accounts linked to `Customer` (deduplicated by `normalizedPhone` within `businessId`), storing saved delivery address and fragrance preferences (`preferredScentVibes`, `preferredFamilies`, `preferredOccasions`, `preferredConcentration`, `budgetMax`).

---

## 4. Component & Service Architecture

- **Pure Core Modules (unit-testable without DB):**
  - `src/lib/storefront/routes.ts` — Canonical `STOREFRONT_PUBLIC_PREFIXES` shared across `middleware.ts`, `SessionMonitor.tsx`, `LiveSyncProvider.tsx`, and `QuickPriceProvider.tsx`.
  - `src/lib/storefront/catalog-core.ts` — Slug utilities, public DTO projection, availability classification, filtering/sorting, collection grouping, and transparent Fragrance Finder scoring.
  - `src/lib/storefront/order-core.ts` — Reference generation, server-authoritative cart/order validation, lifecycle transition matrix, and phone matching.
  - `src/lib/storefront/whatsapp.ts` — Reuses `AVENCIA_CONNECT_CONFIG` and `buildWhatsAppHref`.
  - `src/lib/storefront/rate-limit.ts` — Sliding-window rate limiter for public API routes.
- **Prisma Services:**
  - `src/lib/storefront/catalog.ts` — Queries only `isActive: true` products with `batch.status === "ACTIVE"` and `quantityRemaining > 0`, plus genuine best-seller quantities from non-voided/non-refunded `SaleItem`s.
  - `src/lib/storefront/orders.ts` — Transactional order creation (`pg_advisory_xact_lock` on idempotency key + customer phone), owner management, and `convertOnlineOrderToSale` calling `createSale()`.
  - `src/lib/storefront/customer-auth.ts` — Isolated customer session creation/verification.
- **Quiet Luxury Design System (`src/components/storefront/`):**
  - Deep Burgundy `#451E2D`, Warm Ivory `#F3EBDD`, Cormorant Garamond headings, Montserrat body, existing `/logo/avencia-lockup-*` and `/logo/avencia-mark-*` assets, graceful monogram bottle fallback when `imageUrl` is null or fails to load.

---

## 5. Security, Performance, Risks & Mitigations

- **Price/Total Tampering:** Client cart sends only `{ productId, quantity }`; server computes all `unitPrice` and `subtotal` values from `Product.sellingPrice`.
- **Duplicate Orders:** Checkout generates a deterministic cart `idempotencyKey` per submission attempt; backend enforces uniqueness via advisory lock + `@@unique([businessId, idempotencyKey])`.
- **Duplicate Sales:** `OnlineOrder.convertedSaleId` has a `@unique` constraint and `convertOnlineOrderToSale` checks both `convertedSaleId` and passes `idempotencyKey: "online-order-${order.id}"` to `createSale()`.
- **Guest Order Privacy:** `/api/storefront/orders/status` requires both `orderReference` and matching `normalizedPhone` (`normalizeGhanaPhone`) before returning order details.
- **Middleware / Provider Leak Risk:** Public storefront routes are added to `STOREFRONT_PUBLIC_PREFIXES` so `SessionMonitor`, `LiveSyncProvider`, and `QuickPriceProvider` stay silent on storefront pages.
- **Image Domain Safety:** External product `imageUrl` values render through a resilient `<img>` wrapper with error fallback so unconfigured remote hosts never crash `next/image`.

---

## 6. Testing Strategy

1. Pure unit & security tests in `tests/storefront_hybrid_commerce.test.mjs` covering DTO sanitization, slug parsing, filtering, Fragrance Finder scoring, phone normalization & customer dedupe, server-authoritative cart/order validation, idempotency, lifecycle transitions, double-conversion prevention, WhatsApp URL generation, customer token isolation, and public route boundary guards.
2. Regression tests across existing `tests/` scripts.
3. Static checks: `npx.cmd tsc --noEmit`, `npm.cmd run lint`, and `npm.cmd run build`.
