# AVENCIA LUXURY — FINAL RELEASE MANIFEST AUDIT & PREVIEW DEPLOYMENT PREPARATION

**Date:** `2026-12-16`  
**Branch / Base:** `feat/hybrid-luxury-storefront` @ `769305b`  
**Verdict:** **`READY FOR OWNER GIT APPROVAL`**

> **Boundary Confirmation:** No `git add`, `git commit`, or `git push` was run; no deployment to Vercel Preview or Production was triggered; no production migration or data write occurred; `.tmp/seed_preview_staging.mjs` was prepared but **NOT executed**; the Neon backup was accessed **read-only** via an ephemeral `read_only` replica compute that was deleted immediately after verification.

---

## Executive Verdict: `READY FOR OWNER GIT APPROVAL`

All 5 audit and preparation tasks passed verification cleanly:
1. **Git Manifest & Sensitive Diff Review:** `126/126` pre-report workspace entries reconciled cleanly (`114` application release files + `12` pre-existing documentation files; plus this report = `127` entries total). Direct code review of sensitive paths uncovered **zero newly introduced security or financial defects**.
2. **Live Backup Accessibility:** Ephemeral `read_only` Neon replica compute attached to `prod-backup-pre-release-20261216`, live SQL confirmed `pg_is_in_recovery() = true`, all `18/18` expected core/financial/storefront/migration tables present, `19/19` migrations applied with matching checksum, and the temporary compute was cleanly detached afterward.
3. **Preview Schema & Seed Script:** Confirmed `preview-staging` (`ep-wild-darkness-b5tyl9jt`) contains all `69` schema tables with `0` rows of customer/business data. Created repeatable `--seed` / `--rollback` synthetic script at [`.tmp/seed_preview_staging.mjs`](file:///d:/Projects/Avencia%20Project/.tmp/seed_preview_staging.mjs) (unexecuted pending owner approval).
4. **Cloudinary Isolation:** Confirmed Preview's `CLOUDINARY_URL` points to non-existent `avencia-preview-test` and cannot reach, overwrite, or delete production Cloudinary assets.
5. **Cron Verification Plan:** Confirmed [vercel.json](file:///d:/Projects/Avencia%20Project/vercel.json) matches `/api/automation/cron?task=cleanup` (`0 3 * * *`) and documented a complete 5-case non-production test plan.

---

## Task 1 — Complete Reconciled Git Release Manifest & Code Review

**Reconciliation:** `git status --porcelain -uall` returned **`126` entries** prior to creating this final report (`3` pre-staged `A`, `50` modified ` M`, `73` untracked `??`), saved in machine-readable format to [`.tmp/release_manifest.json`](file:///d:/Projects/Avencia%20Project/.tmp/release_manifest.json):
- **Application Release Manifest (`114` files):** `50` modified tracked files + `64` untracked application/config/migration/test files. All `114` are necessary and contain **no unrelated changes**.
- **Documentation & Audit Reports Manifest (`12` existing + `1` this report = `13` files):** Excluded from the core application release commit unless owner prefers bundling docs together (recommended: separate `docs:` commit after code approval).
- **Ignored / Excluded Artifacts (correctly omitted by `.gitignore`):** `.env`, `.tmp/` (including `.tmp/release_manifest.json` & `.tmp/seed_preview_staging.mjs`), `.next/`, `.vercel/`, `node_modules/`, `*.tsbuildinfo`.
- **Newly Discovered Code/Repo Observations During Sensitive Review:**
  - Direct review of `src/lib/auth/*`, `src/middleware.ts`, `src/app/api/auth/*`, `src/app/api/automation/cron/route.ts`, `src/lib/automation/scheduler.ts`, `src/lib/services/{sales,payment-ledger-integration,debt,audit}.ts`, `src/app/api/online-orders/[id]/convert-to-sale/route.ts`, `src/lib/storefront/{orders,rate-limit}.ts`, `src/lib/media/cloudinary-core.ts`, `prisma/{schema.prisma,migrations/20261216120000_*/migration.sql}`, `next.config.mjs`, and `vercel.json` found **zero functional defects or credential leaks**.
  - Minor non-blocking note carried forward for post-launch hardening: `workerName` in `src/lib/services/email.ts` (`sendWorkerInvitationEmail`) is interpolated into HTML without entity escaping (owner-supplied input only, low risk).
  - Windows CRLF notices on 18 modified LF files (`LF will be replaced by CRLF...`) are normal Git client line-ending behavior on Windows; no corrupted files detected (`Migration.sql` SHA-256 verified identical under both raw & LF).

### 1.1 Exact Application Release Manifest (`114` Files — Machine-Reconciled)

#### Modified Tracked Files (`50`)
- Dependencies & Prisma: `package.json`, `package-lock.json`, `prisma/schema.prisma`
- Auth, Middleware & Security: `src/middleware.ts`, `src/app/login/page.tsx`, `src/lib/auth/session.ts`, `src/lib/auth/token.ts`, `src/app/api/auth/forgot-password/route.ts`, `src/app/api/auth/login/route.ts`, `src/app/api/auth/me/route.ts`, `src/app/api/auth/reset-password/route.ts`, `src/app/api/team/accept-invite/route.ts`, `src/lib/services/team.ts`
- RBAC, Data & Financial Services: `src/app/api/ai/chat/route.ts`, `src/lib/ai/tools.ts`, `src/app/api/data/export/route.ts`, `src/app/api/debt/route.ts`, `src/app/api/sales/route.ts`, `src/app/api/sales/[id]/edit/route.ts`, `src/app/api/sync/status/route.ts`, `src/lib/actions/customer-actions.ts`, `src/lib/actions/product-actions.ts`, `src/lib/actions/sale-actions.ts`, `src/lib/services/audit.ts`, `src/lib/services/debt.ts`, `src/lib/services/payment-ledger-integration.ts`, `src/lib/services/sales.ts`
- Notifications, Push & Automation: `src/app/api/automation/cron/route.ts`, `src/lib/automation/scheduler.ts`, `src/app/api/notifications/route.ts`, `src/app/api/notifications/read-all/route.ts`, `src/app/api/notifications/unread-count/route.ts`, `src/app/api/notifications/[id]/route.ts`, `src/app/api/notifications/[id]/read/route.ts`, `src/app/api/push/subscribe/route.ts`, `src/app/api/push/unsubscribe/route.ts`, `src/app/api/push/vapid-public-key/route.ts`
- Products & Cloudinary Integration: `src/app/(op)/products/page.tsx`, `src/app/api/products/route.ts`, `src/app/api/products/[id]/route.ts`, `src/app/api/products/barcode/route.ts`
- Storefront PWA & Shell Isolation: `public/sw.js`, `src/lib/mobile/sync.ts`, `src/components/layout/DesktopSidebar.tsx`, `src/components/layout/MoreSheet.tsx`, `src/components/providers/LiveSyncProvider.tsx`, `src/components/providers/ServiceWorkerRegister.tsx`, `src/components/providers/SessionMonitor.tsx`, `src/components/quick-price/QuickPriceProvider.tsx`
- Tests: `tests/phase_2a_stabilization.test.mjs`

#### Untracked New Application Files (`64`)
- Config & DB Migration (`3`): `next.config.mjs`, `vercel.json`, `prisma/migrations/20261216120000_add_online_storefront_orders_and_accounts/migration.sql`
- Auth & Sales Helpers (`2`): `src/lib/auth/redirect.ts`, `src/lib/services/sale-sanitizer.ts`
- Cloudinary (`5`): `src/app/api/products/image-cleanup/route.ts`, `src/app/api/products/image-upload-signature/route.ts`, `src/components/products/ProductImageUploader.tsx`, `src/lib/media/cloudinary-core.ts`, `src/lib/media/cloudinary.ts`
- Storefront Pages & Layout (`13`): `src/app/(op)/online-orders/page.tsx`, `src/app/(storefront)/layout.tsx`, `src/app/(storefront)/account/page.tsx`, `src/app/(storefront)/cart/page.tsx`, `src/app/(storefront)/checkout/page.tsx`, `src/app/(storefront)/collections/page.tsx`, `src/app/(storefront)/contact/page.tsx`, `src/app/(storefront)/fragrance-finder/page.tsx`, `src/app/(storefront)/order-confirmation/page.tsx`, `src/app/(storefront)/order-status/page.tsx`, `src/app/(storefront)/shop/page.tsx`, `src/app/(storefront)/shop/[slug]/page.tsx`, `src/app/(storefront)/store/page.tsx`
- Storefront & Online Orders API (`13`): `src/app/api/online-orders/route.ts`, `src/app/api/online-orders/[id]/route.ts`, `src/app/api/online-orders/[id]/convert-to-sale/route.ts`, `src/app/api/storefront/auth/login/route.ts`, `src/app/api/storefront/auth/logout/route.ts`, `src/app/api/storefront/auth/me/route.ts`, `src/app/api/storefront/auth/register/route.ts`, `src/app/api/storefront/cart/validate/route.ts`, `src/app/api/storefront/fragrance-finder/route.ts`, `src/app/api/storefront/orders/route.ts`, `src/app/api/storefront/orders/status/route.ts`, `src/app/api/storefront/products/route.ts`, `src/app/api/storefront/products/[slug]/route.ts`
- Storefront UI Components (`14`): `src/components/storefront/AccountClient.tsx`, `src/components/storefront/CartDrawer.tsx`, `src/components/storefront/CartPageClient.tsx`, `src/components/storefront/CheckoutClient.tsx`, `src/components/storefront/FragranceFinderClient.tsx`, `src/components/storefront/OrderConfirmationClient.tsx`, `src/components/storefront/OrderStatusClient.tsx`, `src/components/storefront/ProductCard.tsx`, `src/components/storefront/ProductDetailClient.tsx`, `src/components/storefront/ProductImage.tsx`, `src/components/storefront/ShopCatalogClient.tsx`, `src/components/storefront/StorefrontCartProvider.tsx`, `src/components/storefront/StorefrontFooter.tsx`, `src/components/storefront/StorefrontHeader.tsx`
- Storefront Domain & Rate Limiter (`9`): `src/lib/storefront/catalog-core.ts`, `src/lib/storefront/catalog.ts`, `src/lib/storefront/customer-auth.ts`, `src/lib/storefront/order-core.ts`, `src/lib/storefront/orders.ts`, `src/lib/storefront/rate-limit.ts`, `src/lib/storefront/routes.ts`, `src/lib/storefront/types.ts`, `src/lib/storefront/whatsapp.ts`
- Security & Feature Tests (`5`): `tests/cloudinary_product_images.test.mjs`, `tests/redteam_security_remediation.test.mjs`, `tests/security_gate_verification.test.mjs`, `tests/storefront_hybrid_commerce.test.mjs`, `tests/storefront_lifecycle_verification.test.mjs`

### 1.2 Exact Documentation Manifest (`13` Files — Pre-Staged & Untracked Reports)
- **Pre-staged (`3`):** `AVENCIA_PHASE_2B_0_1_CORRECTED_FINANCIAL_BLUEPRINT.md`, `AVENCIA_PHASE_2B_FINANCIAL_ARCHITECTURE_AUDIT.md`, `PROJECT_DOCUMENTATION.md`
- **Untracked reports (`10`):** `AVENCIA_CLOUDINARY_FINAL_ACCEPTANCE_REPORT.md`, `AVENCIA_CLOUDINARY_IMAGE_IMPLEMENTATION_REPORT.md`, `AVENCIA_CONTROLLED_PRODUCTION_RELEASE_REPORT.md`, `AVENCIA_FINAL_PRODUCTION_RELEASE_BLOCKER_REPORT.md`, `AVENCIA_FINAL_RELEASE_MANIFEST_AUDIT_REPORT.md`, `AVENCIA_PREPRODUCTION_SECURITY_GATE_REPORT.md`, `AVENCIA_PREVIEW_RELEASE_READINESS_REPORT.md`, `AVENCIA_REDTEAM_SECURITY_ASSESSMENT_REPORT.md`, `docs/AVENCIA_HYBRID_STOREFRONT_DELIVERY_REPORT.md`, `docs/AVENCIA_HYBRID_STOREFRONT_PLAN.md`

### 1.3 Proposed Explicit Staging Commands (For Owner Review — NOT Executed)

If committing a clean **application-only release commit** first:
```powershell
# 1. Optional: unstage the 3 pre-staged Phase 2B docs so they can be committed separately
git reset HEAD -- "AVENCIA_PHASE_2B_0_1_CORRECTED_FINANCIAL_BLUEPRINT.md" "AVENCIA_PHASE_2B_FINANCIAL_ARCHITECTURE_AUDIT.md" "PROJECT_DOCUMENTATION.md"

# 2. Explicitly stage all 114 application release files (generated cleanly from .tmp/release_manifest.json)
git add -- "package-lock.json" "package.json" "prisma/schema.prisma" "public/sw.js" "src/app/(op)/products/page.tsx" "src/app/api/ai/chat/route.ts" "src/app/api/auth/forgot-password/route.ts" "src/app/api/auth/login/route.ts" "src/app/api/auth/me/route.ts" "src/app/api/auth/reset-password/route.ts" "src/app/api/automation/cron/route.ts" "src/app/api/data/export/route.ts" "src/app/api/debt/route.ts" "src/app/api/notifications/[id]/read/route.ts" "src/app/api/notifications/[id]/route.ts" "src/app/api/notifications/read-all/route.ts" "src/app/api/notifications/route.ts" "src/app/api/notifications/unread-count/route.ts" "src/app/api/products/[id]/route.ts" "src/app/api/products/barcode/route.ts" "src/app/api/products/route.ts" "src/app/api/push/subscribe/route.ts" "src/app/api/push/unsubscribe/route.ts" "src/app/api/push/vapid-public-key/route.ts" "src/app/api/sales/[id]/edit/route.ts" "src/app/api/sales/route.ts" "src/app/api/sync/status/route.ts" "src/app/api/team/accept-invite/route.ts" "src/app/login/page.tsx" "src/components/layout/DesktopSidebar.tsx" "src/components/layout/MoreSheet.tsx" "src/components/providers/LiveSyncProvider.tsx" "src/components/providers/ServiceWorkerRegister.tsx" "src/components/providers/SessionMonitor.tsx" "src/components/quick-price/QuickPriceProvider.tsx" "src/lib/actions/customer-actions.ts" "src/lib/actions/product-actions.ts" "src/lib/actions/sale-actions.ts" "src/lib/ai/tools.ts" "src/lib/auth/session.ts" "src/lib/auth/token.ts" "src/lib/automation/scheduler.ts" "src/lib/mobile/sync.ts" "src/lib/services/audit.ts" "src/lib/services/debt.ts" "src/lib/services/payment-ledger-integration.ts" "src/lib/services/sales.ts" "src/lib/services/team.ts" "src/middleware.ts" "tests/phase_2a_stabilization.test.mjs" "next.config.mjs" "prisma/migrations/20261216120000_add_online_storefront_orders_and_accounts/migration.sql" "src/app/(op)/online-orders/page.tsx" "src/app/(storefront)/account/page.tsx" "src/app/(storefront)/cart/page.tsx" "src/app/(storefront)/checkout/page.tsx" "src/app/(storefront)/collections/page.tsx" "src/app/(storefront)/contact/page.tsx" "src/app/(storefront)/fragrance-finder/page.tsx" "src/app/(storefront)/layout.tsx" "src/app/(storefront)/order-confirmation/page.tsx" "src/app/(storefront)/order-status/page.tsx" "src/app/(storefront)/shop/[slug]/page.tsx" "src/app/(storefront)/shop/page.tsx" "src/app/(storefront)/store/page.tsx" "src/app/api/online-orders/[id]/convert-to-sale/route.ts" "src/app/api/online-orders/[id]/route.ts" "src/app/api/online-orders/route.ts" "src/app/api/products/image-cleanup/route.ts" "src/app/api/products/image-upload-signature/route.ts" "src/app/api/storefront/auth/login/route.ts" "src/app/api/storefront/auth/logout/route.ts" "src/app/api/storefront/auth/me/route.ts" "src/app/api/storefront/auth/register/route.ts" "src/app/api/storefront/cart/validate/route.ts" "src/app/api/storefront/fragrance-finder/route.ts" "src/app/api/storefront/orders/route.ts" "src/app/api/storefront/orders/status/route.ts" "src/app/api/storefront/products/[slug]/route.ts" "src/app/api/storefront/products/route.ts" "src/components/products/ProductImageUploader.tsx" "src/components/storefront/AccountClient.tsx" "src/components/storefront/CartDrawer.tsx" "src/components/storefront/CartPageClient.tsx" "src/components/storefront/CheckoutClient.tsx" "src/components/storefront/FragranceFinderClient.tsx" "src/components/storefront/OrderConfirmationClient.tsx" "src/components/storefront/OrderStatusClient.tsx" "src/components/storefront/ProductCard.tsx" "src/components/storefront/ProductDetailClient.tsx" "src/components/storefront/ProductImage.tsx" "src/components/storefront/ShopCatalogClient.tsx" "src/components/storefront/StorefrontCartProvider.tsx" "src/components/storefront/StorefrontFooter.tsx" "src/components/storefront/StorefrontHeader.tsx" "src/lib/auth/redirect.ts" "src/lib/media/cloudinary-core.ts" "src/lib/media/cloudinary.ts" "src/lib/services/sale-sanitizer.ts" "src/lib/storefront/catalog-core.ts" "src/lib/storefront/catalog.ts" "src/lib/storefront/customer-auth.ts" "src/lib/storefront/order-core.ts" "src/lib/storefront/orders.ts" "src/lib/storefront/rate-limit.ts" "src/lib/storefront/routes.ts" "src/lib/storefront/types.ts" "src/lib/storefront/whatsapp.ts" "tests/cloudinary_product_images.test.mjs" "tests/redteam_security_remediation.test.mjs" "tests/security_gate_verification.test.mjs" "tests/storefront_hybrid_commerce.test.mjs" "tests/storefront_lifecycle_verification.test.mjs" "vercel.json"
```

---

## Task 2 — Live Read-Only Backup Accessibility Verification (`PASS`)

Executed against Neon backup branch `prod-backup-pre-release-20261216` (`br-empty-bread-b5giyql4`):
- **Temporary Compute Attached:** `id=ep-bold-flower-b5xdrnl8`, `type=read_only`, `host=ep-bold-flower-b5xdrnl8.c-7.us-east-2.aws.neon.tech`.
- **SQL Read-Only Confirmation:**
  - `SELECT pg_is_in_recovery()` -> **`true`** (PostgreSQL replica running strictly in read-only recovery mode; writes impossible).
  - `information_schema.tables` verified **`18 / 18` expected core, ledger, storefront & migration tables present:** `AuditLog`, `Batch`, `BatchItem`, `Business`, `Customer`, `JournalEntry`, `JournalTransaction`, `OnlineOrder`, `OnlineOrderItem`, `Product`, `Sale`, `SaleItem`, `SalePayment`, `SaleRefund`, `StorefrontCustomerAccount`, `StorefrontCustomerSession`, `User`, `_prisma_migrations`.
  - `_prisma_migrations`: **`19` total / `19` applied**; `20261216120000_add_online_storefront_orders_and_accounts` present (`checksum = 6ba5ec627ee26aa7e072aee5a1dd8bd582b5e6bb906aef287830c90551e823d9`, `finished_at = 2026-12-16T14:02:10.485Z`).
- **Compute Detached Cleanly:** `neon.cmd postgres computes delete ep-bold-flower-b5xdrnl8` succeeded (`REMAINING_COMPUTES_ON_BACKUP: []`), leaving `prod-backup-pre-release-20261216` untouched and recoverable.

---

## Task 3 — Preview Database Schema Inspection & Repeatable Seed Script (`READY — NOT EXECUTED`)

- **Isolated `preview-staging` Inspection (`ep-wild-darkness-b5tyl9jt`):**
  - **`69` schema tables present** (exact match to production schema, including all 4 storefront tables).
  - **All entity row counts confirmed `0`:** `User: 0`, `Business: 0`, `Customer: 0`, `Product: 0`, `Batch: 0`, `Sale: 0`, `OnlineOrder: 0`, `StorefrontCustomerAccount: 0`, `Account: 0`, `_prisma_migrations: 0` (expected because `--schema-only` copies DDL only).
- **Prepared Repeatable Seed & Rollback Script:** [`.tmp/seed_preview_staging.mjs`](file:///d:/Projects/Avencia%20Project/.tmp/seed_preview_staging.mjs) *(unexecuted)*:
  - Enforces a hostname safety guard requiring `ep-wild-darkness-b5tyl9jt` and rejecting `ep-broad-sky-b5z12jtq`.
  - `--seed`: clears prior synthetic fixtures, then seeds `biz_default_avencia`, 13 Chart of Accounts entries (`1110..6100`), 1 synthetic Owner (`owner.preview@avencia.invalid`), 1 synthetic Worker (`worker.preview@avencia.invalid`), 3 synthetic Perfume Products + 1 Active Batch (`30` total bottles), and 2 synthetic Customers (`0550000001`, `0550000002`).
  - `--rollback`: verifies no non-synthetic users exist and removes all seeded synthetic records cleanly.

---

## Task 4 — Cloudinary Preview Isolation & Test Configuration Guide (`VERIFIED ISOLATED`)

- **Leakage Proof:** Vercel Preview's `CLOUDINARY_URL` points to `avencia-preview-test` with dummy key/secret (`preview_test_key` / `preview_test_secret`). In [`src/lib/media/cloudinary-core.ts`](file:///d:/Projects/Avencia%20Project/src/lib/media/cloudinary-core.ts#L153-L235) and [`src/lib/media/cloudinary.ts`](file:///d:/Projects/Avencia%20Project/src/lib/media/cloudinary.ts#L16-L108):
  - Uploads target `https://api.cloudinary.com/v1_1/${config.cloudName}/image/upload` (`avencia-preview-test`), never production's cloud name.
  - `validateCloudinaryProductImageUrl` and `extractCloudinaryPublicId` reject any URL whose hostname segment does not equal `config.cloudName`.
  - Destroys require a valid SHA-1 signature generated with `config.apiSecret` and target only `config.cloudName`.
- **Optional Test Upload Setup (If Owner Wants Real Upload Testing on Preview):** Either set Preview's `CLOUDINARY_URL` to a separate free non-production Cloudinary cloud (`cloudinary://<test_key>:<test_secret>@<test_cloud>`), or leave placeholder credentials in place during non-media Preview UI checks so zero assets touch Cloudinary. *(Do NOT copy production `CLOUDINARY_URL` into Preview.)*

---

## Task 5 — Vercel Cron Configuration & 5-Case Non-Production Test Plan

- **Verified Config:** [vercel.json](file:///d:/Projects/Avencia%20Project/vercel.json) defines `GET /api/automation/cron?task=cleanup` on daily schedule `"0 3 * * *"` (compatible with all Vercel tiers). [`src/app/api/automation/cron/route.ts`](file:///d:/Projects/Avencia%20Project/src/app/api/automation/cron/route.ts#L27-L40) strictly validates `Authorization: Bearer <CRON_SECRET>` using `crypto.timingSafeEqual`.
- **Preview Verification Test Plan (Execute ONLY against isolated Preview URL + Preview `CRON_SECRET`):**
  1. **Missing / wrong Bearer token:** `GET <preview-url>/api/automation/cron?task=cleanup` with no header and with `?secret=<CRON_SECRET>` and with `Authorization: Bearer wrong` -> assert HTTP `401`.
  2. **Valid Bearer token:** `GET <preview-url>/api/automation/cron?task=cleanup` with `Authorization: Bearer <PREVIEW_CRON_SECRET>` -> assert HTTP `200` and `{ deletedCount, prunedRateLimitLogs }`.
  3. **Expired notification deletion:** Insert 1 expired notification (`expiresAt = now - 1h`) and 1 active notification (`expiresAt = now + 24h`) in `preview-staging`, invoke cleanup -> confirm only the expired notification is deleted.
  4. **`RATE_LIMIT_HIT` >24h pruning:** Insert 1 `RATE_LIMIT_HIT` row (`createdAt = now - 25h`) and 1 recent `RATE_LIMIT_HIT` row (`createdAt = now - 1h`) in `preview-staging`, invoke cleanup -> confirm only the 25h-old row is deleted (`prunedRateLimitLogs === 1`).
  5. **Audit preservation:** Insert 1 `SALE_CREATED` `AuditLog` row (`createdAt = now - 48h`) in `preview-staging`, invoke cleanup -> confirm `SALE_CREATED` row remains untouched.

---

## Remaining Owner Actions Before Preview & Production

1. **Git Approval & Push:** Review the manifest above, run the explicit staging commands (`git reset` on the 3 pre-staged docs if separating docs, then `git add -- ...` on the 114 app files), commit cleanly, and push `feat/hybrid-luxury-storefront` to `origin`.
2. **Approve Preview Seeding:** Authorize executing `node .tmp/seed_preview_staging.mjs --seed` against `preview-staging` (`ep-wild-darkness-b5tyl9jt`) prior to interactive Preview browser testing.
3. **Authorize Preview Deployment & Browser Tests:** Trigger Vercel Preview deployment (via push or API) and run SSO-authenticated browser acceptance checks + the 5 Cron tests against Preview only.
4. **Separate Explicit Production Gate:** Only after Preview passes cleanly, authorize Production branch promotion (`main` merge) and post-promotion smoke verification (noting production `20261216120000_*` migration is already verified applied).
