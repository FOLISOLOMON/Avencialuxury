# Avencia Quick Price — Phase 0 Technical Audit

**Audit Date:** 2026-12-11  
**Branch:** `main`  
**Scope:** Read-only repository audit prior to implementing Avencia Quick Price Lookup (`docs/AVENCIA_QUICK_PRICE_AUDIT.md`). No production database, `.env`, or deployment configuration was modified.

---

## 1. Existing Architecture

### Framework & Tooling
- **Framework:** Next.js `15.1.7` (App Router) with React `19.0.0` and TypeScript `5.7.3` (`strict: true`).
- **Styling & Design System:** Tailwind CSS `3.4.17` (`tailwind.config.ts`) + CSS custom properties in `src/app/globals.css` supporting monochrome light/dark themes (`darkMode: ["class"]`), `Geist` / `Geist_Mono` fonts (`src/app/layout.tsx`), and `.tabular-nums` currency rendering.
- **Database & ORM:** PostgreSQL via Prisma `6.4.1` (`prisma/schema.prisma`, singleton client in `src/lib/db/prisma.ts`).
- **State & Data Fetching:** Client components with `fetch` + `swr` (`2.5.1`) + custom `BroadcastChannel` / window-event live sync (`src/lib/sync/client-sync.ts`, `src/components/providers/LiveSyncProvider.tsx`).
- **Testing & Build Commands:**
  - Tests: Node.js built-in test runner (`node --test tests/...`) on Node `v24.21.0`.
  - TypeScript: `cmd /c npx tsc --noEmit`.
  - Lint: `cmd /c npm run lint` (`next lint` with `eslint` `9.20.1`).
  - Build: `cmd /c npm run build` (`next build`).

### Frontend Routing & Shell Split
Avencia serves two authenticated application shells plus public routes:
1. **Desktop / Full Operations Shell (`src/app/(op)/layout.tsx` -> `src/components/layout/AppShell.tsx`)**:
   - Used for `OWNER` role routes: `/`, `/sales`, `/products`, `/batches`, `/shipments`, `/inventory`, `/expenses`, `/supplier-invoices`, `/landed-cost`, `/accounting`, `/profit`, `/customers`, `/customer-intelligence`, `/feedback`, `/suppliers`, `/reports`, `/settings`, `/profile`, `/ai`.
   - Includes `DesktopSidebar`, `AppHeader`, `MobileBottomNav`, and `AiFloatingOrb`.
2. **Mobile PWA Shell (`src/app/mobile/layout.tsx`)**:
   - Used for `WORKER` role (and optional mobile use by `OWNER`): `/mobile`, `/mobile/sell`, `/mobile/products`, `/mobile/customers`, `/mobile/sales`, `/mobile/more`.
   - Includes `DesktopOpBanner`, `MobileHeader`, and `MobileNavBar`.
3. **Public Routes (`src/middleware.ts`)**:
   - `/login`, `/setup`, `/forgot-password`, `/reset-password/[token]`, `/invite/[token]`, `/connect`, `/connect/vcard`.
4. **Root Providers (`src/app/layout.tsx` -> `src/components/providers/ClientProviders.tsx`)**:
   - Wraps the entire app in `ThemeProvider`, `ToastProvider`, `SessionMonitor`, `LiveSyncProvider`, and `ServiceWorkerRegister`.

---

## 2. Relevant Files & Components Inspected

| Area | File | Role |
|---|---|---|
| Schema | `prisma/schema.prisma` | `Product`, `Batch`, `BatchItem`, `InventoryTransaction`, `Business`, `Setting`, `User`, `Session` |
| Product Service | `src/lib/services/products.ts` | `getProducts()`, `getProductById()`, `getProductByBarcode()`, stock calculation |
| Product API | `src/app/api/products/route.ts` | `GET /api/products`, `POST /api/products` (role-aware redaction) |
| Product Detail API | `src/app/api/products/[id]/route.ts` | `GET /api/products/[id]`, `PATCH /api/products/[id]` |
| Barcode API | `src/app/api/products/barcode/route.ts` | `GET /api/products/barcode?code=...` |
| Sync Status API | `src/app/api/sync/status/route.ts` | `GET /api/sync/status` (per-business modification timestamps) |
| Auth & Session | `src/lib/auth/session.ts` | `requireAuth()`, `getAuthenticatedUser()`, DB session validation |
| Middleware | `src/middleware.ts` | JWT cookie verification, `/connect` public allowlist, `WORKER` route guard |
| Currency & Utils | `src/lib/utils.ts` | `formatCurrency()`, `serializePlainObject()`, `Money` (`src/components/ui/Money.tsx`) |
| Settings | `src/lib/services/settings.ts` & `src/app/api/settings/route.ts` | `currency` persistence on `Setting` & `Business` |
| Products UI | `src/app/(op)/products/page.tsx` | Desktop catalog table, search, edit sheet |
| Mobile Products UI | `src/app/mobile/products/page.tsx` | Mobile catalog lookup, filter chips |
| Offline DB & Sync | `src/lib/mobile/db.ts`, `src/lib/mobile/sync.ts`, `src/lib/mobile/hooks.ts`, `src/lib/mobile/types.ts` | Existing IndexedDB (`avencia_mobile_db`) & sync manager |
| Providers | `src/components/providers/ClientProviders.tsx`, `LiveSyncProvider.tsx`, `SessionMonitor.tsx`, `ServiceWorkerRegister.tsx` | Global session monitoring, live sync polling, SW registration |
| Service Worker & PWA | `public/sw.js`, `public/manifest.json`, `public/manifest-mobile.json` | Offline shell caching (`avencia-mobile-v6`), push notifications |
| Layout & Nav | `src/components/layout/AppHeader.tsx`, `DesktopSidebar.tsx`, `MoreSheet.tsx`, `ProfileDropdown.tsx`, `src/components/mobile/MobileHeader.tsx`, `src/app/mobile/page.tsx`, `src/app/mobile/more/page.tsx` | Headers, sidebars, logout actions |

---

## 3. Product & Pricing Data Flow

### Product Schema & Variants (`prisma/schema.prisma`)
- `Product` is the single canonical model:
  - Identifiers: `id`, `businessId`, `name`, `sku`, `barcode`, `brand`, `size`, `concentration`, `category`, `imageUrl`.
  - Pricing: `sellingPrice Decimal @db.Decimal(12, 2)` and `defaultCostPrice Decimal @db.Decimal(12, 2)`.
  - Inventory/State: `lowStockThreshold Int @default(3)`, `isActive Boolean @default(true)`, `updatedAt DateTime @updatedAt`.
  - Indexed on `[businessId]`, `[businessId, sku]`, `[businessId, barcode]`, `[businessId, isActive]`.
- There is **no separate ProductVariant table**; distinct sizes or concentrations (e.g., 50ml vs 100ml, EDT vs EDP) are stored as distinct `Product` rows. No Prisma schema change or migration is needed.

### Authoritative Selling Price & Currency
- **Authoritative Selling Price:** `Product.sellingPrice` (exposed numerically as `sellingPriceNum` in `getProducts()`).
  - Historical `SaleItem.unitPrice` is transaction-specific and never used as current catalog price.
  - `Product.defaultCostPrice` and `BatchItem.unitCost` are confidential wholesale costs and must never be used to derive selling prices or exposed to workers / offline lookup cache.
- **Authoritative Currency:** `Setting.currency` / `Business.currency` (default `"GHS"`), formatted via `formatCurrency(amount, currency)` in `src/lib/utils.ts` (`GH₵1,250.00` for `"GHS"`).

### Availability / Stock Calculation Logic (`src/lib/services/products.ts`)
- `getProducts(businessId, search, includeArchived)` sums `BatchItem.quantityRemaining` where `batch.status === "ACTIVE"` and `quantityRemaining > 0` to compute `remainingStock` (`stockLevel`) and `isLowStock = remainingStock <= lowStockThreshold`.
- Archived / soft-deleted products have `isActive: false` (`deleteProduct()` sets `isActive: false`).

### Why `avencia_mobile_db` Cannot Be Reused Directly for Quick Price
Inspecting `src/lib/mobile/db.ts` and `src/lib/mobile/sync.ts` revealed critical gaps:
1. `MobileProduct` caches `costPrice` (unnecessary confidential wholesale cost).
2. `MobileProduct` omits `sku`, `size` (string like `"100ml"`), `imageUrl`, `currency`, `isActive`, and `businessId` partition keys.
3. `avencia_mobile_db` has no `businessId` index/partitioning on `products` and no `catalogVersion` stale-response guard.

Therefore, Quick Price should use a dedicated, strictly minimized, tenant-partitioned IndexedDB database (`avencia_quick_price_db`) while integrating cleanly with `LiveSyncProvider` and `SessionMonitor`.

---

## 4. Recommended Implementation Architecture

1. **Additive Backend Endpoint Enhancement (`GET /api/products?mode=quick-price`)**:
   - Reuse the existing `/api/products` route and `requireAuth(request)` guard rather than creating an unauthenticated or duplicate endpoint.
   - Add `getQuickPriceCatalogMeta(businessId)` and `getQuickPriceProducts(businessId, search)` in `src/lib/services/products.ts`:
     - Returns strictly minimized active (`isActive: true`) product fields: `id`, `businessId`, `name`, `brand`, `size`, `concentration`, `category`, `sku`, `barcode`, `imageUrl`, `sellingPrice`, `remainingStock`, `lowStockThreshold`, `isLowStock`, `isActive`, `updatedAt`.
     - Zero cost fields (`defaultCostPrice`, `stockCostValue`, `batchItems` unit costs are never queried or serialized).
     - Computes `catalogVersion` from `MAX(Product.updatedAt, Batch.updatedAt, BatchItem.updatedAt, InventoryTransaction.createdAt, Business.updatedAt, Setting.updatedAt)` and `activeCount`.
     - Supports conditional incremental sync via `sinceVersion` and `sinceCount`: if unchanged and no `search` param is passed, returns `{ success: true, notModified: true, meta }` with zero full-catalog payload transfer.
2. **Pure Core Engine (`src/lib/quick-price/core.ts`)**:
   - Precomputed normalized search index (`buildQuickPriceSearchIndex`, `searchQuickPriceIndex`) supporting case-insensitive exact, prefix, word-prefix, multi-token AND, and partial matching across `name`, `brand`, `size` (including `"100 ml"` ↔ `"100ml"` normalization), `concentration`, `sku`, `barcode`, and `category`.
   - Ranking priority: exact (barcode/SKU/name/full-name) > prefix > word-prefix > multi-token > partial substring > in-stock tie-breaker > alphabetical.
   - Keyboard shortcut guard (`shouldTriggerQuickPriceShortcut`) supporting `Ctrl + K` and `Cmd + K` while ignoring `input`, `textarea`, `select`, and `contentEditable` targets.
   - Freshness state calculator (`computeFreshness`) and stale-response sync engine (`syncQuickPriceCatalog`).
3. **Global Overlay + Dedicated Route**:
   - `QuickPriceProvider` + `QuickPriceOverlay` mounted in `ClientProviders` (disabled on public routes `/login`, `/setup`, `/forgot-password`, `/reset-password`, `/invite`, `/connect`).
   - Dedicated standalone `/quick-price` route (`src/app/quick-price/layout.tsx` and `page.tsx`) outside `(op)/`, with zero dashboard widgets and immediate input focus.
   - Entry buttons in `AppHeader`, `DesktopSidebar`, `MoreSheet`, `MobileHeader`, and `MobileHomePage`.
   - Deep-link support (`?productId=...&search=...`) on `/products` (OWNER) and `/mobile/products` (WORKER) for "Open Product Details".

---

## 5. Offline Strategy

- **Dedicated IndexedDB (`avencia_quick_price_db`, v1):**
  - `products` store keyed by `${businessId}::${id}` with `by_businessId`, `by_business_sku`, and `by_business_barcode` indexes.
  - `syncMeta` store keyed by `businessId` storing `{ businessId, currency, catalogVersion, productCount, lastSyncedAt, lastAttemptAt, lastError }`.
  - Atomic `readwrite` snapshot replacement deletes removed/archived/inactive products for `businessId` and upserts active products in one transaction (zero duplicates).
- **Stale-Response & Failure Safety:**
  - If network or API fails, existing cached products and `lastSyncedAt` are preserved and `lastError` is recorded.
  - If an incoming sync response has an older `catalogVersion` or older `syncedAt` than local metadata, it is discarded rather than overwriting newer local prices.
- **Freshness Communication:**
  - Explicit states: `Synced recently`, `Last synced at [timestamp]`, `Offline — showing cached prices` (`isLiveVerified: false`), `Offline — no cached prices`, `Sync failed — showing cached prices`, and `Synchronization failed`.
- **Service Worker (`public/sw.js`):**
  - Precache `/quick-price` in `SHELL_ASSETS` (`avencia-mobile-v7`) and serve offline navigation fallback to `/quick-price`.
  - Keep `/api/products` network-only inside `sw.js` (no stale SW `CacheStorage` responses) so IndexedDB remains the single versioned offline catalog cache.

---

## 6. Security Considerations

1. **Authentication & Authorization:** `GET /api/products?mode=quick-price` uses `requireAuth(request)` (PostgreSQL session check). Unauthenticated page requests to `/quick-price` redirect to `/login?returnUrl=/quick-price` via `src/middleware.ts`.
2. **Role Isolation:** Both `OWNER` and `WORKER` can use Quick Price (`Ctrl+K` and `/quick-price`), while `WORKER` remains strictly blocked from all `(op)` desktop routes (`/`, `/products`, `/settings`, `/accounting`, etc.).
3. **Business Data Isolation:** All DB queries filter by `auth.businessId`. IndexedDB keys are partitioned by `businessId`, cross-business sync payloads are rejected, and any foreign `businessId` cache entries are purged when the active session resolves.
4. **Data Minimization:** Quick Price API & IndexedDB never store `defaultCostPrice`, `unitCost`, `stockCostValue`, customer PII, or financial/ledger data.
5. **Session Termination Purge:** Logout (`ProfileDropdown`, `MobileMorePage`) and session revocation/deactivation (`SessionMonitor`) purge `avencia_quick_price_db` and scope metadata immediately.
6. **Read-Only Guarantee:** Quick Price exposes zero edit, price-change, sale-mutation, or stock-adjustment endpoints or controls.

---

## 7. Potential Conflicts & Mitigations

| Potential Conflict | Mitigation |
|---|---|
| Existing `/connect` isolation tests (`tests/connect_page_security.test.mjs`) assert exact patterns in `src/middleware.ts`, `public/sw.js`, `SessionMonitor.tsx`, `LiveSyncProvider.tsx`, `ServiceWorkerRegister.tsx`. | Preserve all `/connect` allowlists/bypasses verbatim; ensure `QuickPriceProvider` also bypasses `/connect`; re-run `tests/connect_page_security.test.mjs`. |
| Uncommitted pre-existing changes on `main` (`public/sw.js`, `src/middleware.ts`, providers, `AVENCIA_PHASE_2B_*` docs). | Do not reset, clean, or overwrite unrelated changes; make surgical additive edits only. |
| PowerShell `npx`/`npm` script execution policy blocks `.ps1` shims. | Invoke `tsc`, `lint`, and `build` via `cmd /c ...` during verification. |
| Next.js 15 `useSearchParams()` requires `<Suspense>` during static prerendering. | Read `window.location.search` inside `useEffect` on `/products` and `/mobile/products` instead of `useSearchParams()`. |
| External `imageUrl` hosts may not be configured in `next.config.*`. | Use standard `<img>` with `onError` graceful fallback placeholder in Quick Price cards. |
| No existing `Ctrl + K` / `Cmd + K` shortcut exists in `src/`. | Register a single guarded listener in `QuickPriceProvider` that skips editable fields (`INPUT`, `TEXTAREA`, `SELECT`, `contentEditable`). |

---

## 8. Exact Implementation Plan

1. **Step 1:** Produce `docs/AVENCIA_QUICK_PRICE_AUDIT.md` (this deliverable).
2. **Step 2:** Add `getQuickPriceCatalogMeta` and `getQuickPriceProducts` to `src/lib/services/products.ts` and wire `mode=quick-price` conditional sync into `src/app/api/products/route.ts`.
3. **Step 3:** Implement `src/lib/quick-price/core.ts`, `src/lib/quick-price/cache.ts`, and `src/lib/quick-price/index.ts`.
4. **Step 4:** Update `src/middleware.ts` (`/quick-price` worker allowance), `SessionMonitor.tsx` / `ProfileDropdown.tsx` / `src/app/mobile/more/page.tsx` (cache purge on logout/ejection), and `public/sw.js` + `public/manifest.json` (PWA precache & shortcut).
5. **Step 5:** Implement `QuickPriceProvider`, `QuickPriceOverlay`, `QuickPriceView`, `/quick-price` route (`layout.tsx` + `page.tsx`), entry triggers (`AppHeader`, `DesktopSidebar`, `MoreSheet`, `MobileHeader`, `MobileHomePage`), and deep-link opening on `/products` and `/mobile/products`.
6. **Step 6:** Create `tests/quick_price.test.mjs` covering all 14 functional/security scenarios + 250-item and 5,000-item performance benchmarks.
7. **Step 7:** Run unit tests, security regression tests, `tsc --noEmit`, `npm run lint`, and `npm run build`; write `docs/AVENCIA_QUICK_PRICE_IMPLEMENTATION.md`.
