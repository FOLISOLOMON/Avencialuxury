# AVENCIA LUXURY — PREVIEW RELEASE READINESS & GIT CLEANUP REPORT

**Date:** `2026-12-16`  
**Branch:** `feat/hybrid-luxury-storefront` (HEAD `769305b`)  
**Vercel Project:** `avencialuxury` (`prj_9kWCplJSbv94lXeSDjV97Sc6A3I8`)  
**Boundary Compliance:** No `git commit` or `git push` executed, no production migration executed, no production data/secrets modified, and no deployment to Vercel Production executed.

---

## 1. Git Cleanup Inventory & Proposed Commit Contents

**Repository Status Summary (`git status --porcelain -uall`):** **125 total entries** (`3` already staged `A`, `50` modified tracked `M`, `72` untracked `??`), zero `.env*`/`.tmp/`/`.next/`/`node_modules/`/`*.log` leaks (all ignored by `.gitignore`), and **0 real secrets** found across a regex scan of all changed/untracked files (`4` scanner hits verified as benign JSDoc examples and unit-test dummy secrets).

### A. Proposed **Release Commit #1** — Application, Schema, Security, Storefront, Cloudinary & Tests (`114 files`)

1. **Configuration & Dependencies (`4` files)**
   - `M` `package.json`, `package-lock.json` *(security dependency patches: `next@15.5.31`, `nodemailer@10.6.7`, `ws@8.23.3`, `source-map-js@1.3.0`, `cross-spawn@7.1.2`, removed unused `next-auth`)*
   - `??` [next.config.mjs](file:///d:/Projects/Avencia%20Project/next.config.mjs) *(CSP, HSTS, `X-Frame-Options`, `Permissions-Policy`, Cloudinary `images.remotePatterns`)*
   - `??` [vercel.json](file:///d:/Projects/Avencia%20Project/vercel.json) *(newly prepared daily `03:00 UTC` cleanup cron schedule)*

2. **Database Schema & Additive Migration (`2` files)**
   - `M` [prisma/schema.prisma](file:///d:/Projects/Avencia%20Project/prisma/schema.prisma)
   - `??` [prisma/migrations/20261216120000_add_online_storefront_orders_and_accounts/migration.sql](file:///d:/Projects/Avencia%20Project/prisma/migrations/20261216120000_add_online_storefront_orders_and_accounts/migration.sql)

3. **Security Hardening, Auth, RBAC, Financial & Scheduler (`34` modified + `3` new lib files)**
   - `M` `src/middleware.ts`, `src/app/login/page.tsx`, `src/lib/auth/session.ts`, `src/lib/auth/token.ts`, `??` `src/lib/auth/redirect.ts`
   - `M` `src/app/api/auth/{login,me,forgot-password,reset-password}/route.ts`, `M` `src/app/api/team/accept-invite/route.ts`, `M` `src/lib/services/team.ts`
   - `M` `src/app/api/ai/chat/route.ts`, `src/lib/ai/tools.ts`, `M` `src/app/api/data/export/route.ts`, `M` `src/app/api/debt/route.ts`, `M` `src/app/api/sync/status/route.ts`
   - `M` `src/app/api/notifications/{route,read-all,unread-count,[id]/route,[id]/read/route}.ts`, `M` `src/app/api/push/{subscribe,unsubscribe,vapid-public-key}/route.ts`
   - `M` `src/app/api/automation/cron/route.ts`, `M` `src/lib/automation/scheduler.ts` *(Bearer-only cron auth + 24h `RATE_LIMIT_HIT` retention pruning)*
   - `M` `src/lib/actions/{customer-actions,product-actions,sale-actions}.ts`
   - `M` `src/app/api/sales/route.ts`, `M` `src/app/api/sales/[id]/edit/route.ts`, `??` `src/lib/services/sale-sanitizer.ts`
   - `M` `src/lib/services/{audit,debt,payment-ledger-integration,sales}.ts` *(rate-limit log filtering, debt lock hardening, transaction resilience)*
   - `M` `src/lib/mobile/sync.ts`, `M` `public/sw.js`
   - `M` `src/components/layout/{DesktopSidebar,MoreSheet}.tsx`, `M` `src/components/providers/{LiveSyncProvider,ServiceWorkerRegister,SessionMonitor}.tsx`, `M` `src/components/quick-price/QuickPriceProvider.tsx`

4. **Cloudinary Product Images & Cleanup (`3` modified + `6` new files)**
   - `M` `src/app/(op)/products/page.tsx`, `M` `src/app/api/products/route.ts`, `M` `src/app/api/products/[id]/route.ts`, `M` `src/app/api/products/barcode/route.ts`
   - `??` `src/app/api/products/image-upload-signature/route.ts`, `??` `src/app/api/products/image-cleanup/route.ts`
   - `??` `src/components/products/ProductImageUploader.tsx`
   - `??` `src/lib/media/cloudinary-core.ts`, `??` `src/lib/media/cloudinary.ts`

5. **Hybrid Luxury Storefront & Online Orders (`52` new files)**
   - `??` `src/app/(op)/online-orders/page.tsx`
   - `??` `src/app/(storefront)/{layout,account,cart,checkout,collections,contact,fragrance-finder,order-confirmation,order-status,shop,shop/[slug],store}/...page.tsx` (`12` files)
   - `??` `src/app/api/online-orders/{route,[id]/route,[id]/convert-to-sale/route}.ts` (`3` files)
   - `??` `src/app/api/storefront/{auth/login,auth/logout,auth/me,auth/register,cart/validate,fragrance-finder,orders,orders/status,products,products/[slug]}/route.ts` (`10` files)
   - `??` `src/components/storefront/*.tsx` (`14` components)
   - `??` `src/lib/storefront/{catalog-core,catalog,customer-auth,order-core,orders,rate-limit,routes,types,whatsapp}.ts` (`9` files + `3` counted above? Exact check: 1 + 12 + 3 + 10 + 14 + 9 = 49 storefront files)

6. **Automated Regression & Security Verification Tests (`6` files)**
   - `M` `tests/phase_2a_stabilization.test.mjs` *(test 4.4 updated cleanly; 18/18 pass)*
   - `??` `tests/cloudinary_product_images.test.mjs`, `??` `tests/redteam_security_remediation.test.mjs`, `??` `tests/security_gate_verification.test.mjs`, `??` `tests/storefront_hybrid_commerce.test.mjs`, `??` `tests/storefront_lifecycle_verification.test.mjs`

### B. **Pre-Staged (`A`) & Documentation / Audit Reports (`11 files`) — Owner Review Decision**
- **Currently Staged in Git Index (`git status` = `A`, from prior Phase 2B work):**
  - `AVENCIA_PHASE_2B_0_1_CORRECTED_FINANCIAL_BLUEPRINT.md`
  - `AVENCIA_PHASE_2B_FINANCIAL_ARCHITECTURE_AUDIT.md`
  - `PROJECT_DOCUMENTATION.md`
- **Untracked Delivery, Security & Release Reports (`8` files):**
  - `docs/AVENCIA_HYBRID_STOREFRONT_PLAN.md`, `docs/AVENCIA_HYBRID_STOREFRONT_DELIVERY_REPORT.md`
  - `AVENCIA_CLOUDINARY_IMAGE_IMPLEMENTATION_REPORT.md`, `AVENCIA_CLOUDINARY_FINAL_ACCEPTANCE_REPORT.md`
  - `AVENCIA_REDTEAM_SECURITY_ASSESSMENT_REPORT.md`, `AVENCIA_PREPRODUCTION_SECURITY_GATE_REPORT.md`
  - `AVENCIA_FINAL_PRODUCTION_RELEASE_BLOCKER_REPORT.md`, `AVENCIA_CONTROLLED_PRODUCTION_RELEASE_REPORT.md`
  - *(Plus this report: `AVENCIA_PREVIEW_RELEASE_READINESS_REPORT.md`.)*
- **Note:** Should you wish to keep release history focused, these markdown audit/planning reports can either be committed in a separate `docs:` commit after the code commit, archived under `docs/`, or un-staged before committing code (`git reset HEAD *.md`).

---

## 2. Production Migration Reconciliation Evidence (Read-Only)

Verified read-only against Neon `production` (`ep-broad-sky-b5z12jtq-pooler.c-7.us-east-2.aws.neon.tech/neondb`):

- **Migration Record in `_prisma_migrations`:**
  - `migration_name`: `20261216120000_add_online_storefront_orders_and_accounts`
  - `checksum` (DB): `6ba5ec627ee26aa7e072aee5a1dd8bd582b5e6bb906aef287830c90551e823d9`
  - `started_at`: `2026-12-16T14:02:08.947Z`
  - `finished_at`: `2026-12-16T14:02:10.485Z`
  - `applied_steps_count`: `1`
  - `rolled_back_at`: `null`
  - `logs`: `null`
- **Local Repository Checksum (`migration.sql`):**
  - Raw SHA-256: `6ba5ec627ee26aa7e072aee5a1dd8bd582b5e6bb906aef287830c90551e823d9`
  - LF-normalized SHA-256: `6ba5ec627ee26aa7e072aee5a1dd8bd582b5e6bb906aef287830c90551e823d9`
  - **Result:** **Exact bit-for-bit match** (`0` drift).
- **Schema Verification:** All 4 storefront tables (`OnlineOrder`, `OnlineOrderItem`, `StorefrontCustomerAccount`, `StorefrontCustomerSession`) exist in `public`, and `npx.cmd prisma migrate status` confirms **19/19 migrations applied — Database schema is up to date!**
- **Conclusion:** **No `prisma migrate deploy` execution is required on production** for this release.

---

## 3. Production Backup Recoverability Result

Verified against `prod-backup-pre-release-20261216` (`br-empty-bread-b5giyql4`):
- **Branch State:** `ready` (exists and untouched; `primary: false`, `default: false`)
- **Snapshot Lineage:** `parent_id: br-frosty-hall-b5oxw61f` (`production`), `parent_lsn: 0/55EA2D0`, `parent_timestamp: 2026-12-16T20:25:01Z`, `init_source: parent-data`, `pg_version: 18`, `logical_size: 40,615,936` bytes (exact match to production `40,615,936` bytes).
- **Recoverability:** Non-destructive read-only inspection or full point-in-time branch promotion can be attached immediately via:
  - Attach read-only compute: `neon branches add-compute prod-backup-pre-release-20261216 --project-id fancy-brook-57676485 --type read_only`
  - Or Neon Console / CLI `branches restore` if rollback were ever needed.
- **Limitations:**
  1. `protected: false` (Neon branch protection requires a paid plan, so avoid accidental manual deletion until post-release verification completes).
  2. Currently has `--no-compute` attached (`compute_time_seconds: 0`), meaning attaching a compute endpoint takes ~1–3 seconds before SQL connections are served.

---

## 4. Isolated Vercel Preview Environment Readiness

Created dedicated **schema-only** Neon branch **`preview-staging`** (`br-proud-feather-b5d226zr`, host `ep-wild-darkness-b5tyl9jt-pooler.c-7.us-east-2.aws.neon.tech`, 0 real customer rows) and configured **5 isolated `preview`-only environment variables** on Vercel project `avencialuxury` (`prj_9kWCplJSbv94lXeSDjV97Sc6A3I8`), leaving all `production` variables untouched:

| Key | Target Scope | Type | Configuration Source |
| --- | --- | --- | --- |
| `DATABASE_URL` | `["preview"]` | `sensitive` | Pooled connection string for isolated `preview-staging` Neon branch (**never** production) |
| `AUTH_SECRET` | `["preview"]` | `sensitive` | Fresh 256-bit (64-hex) CSPRNG secret dedicated solely to Preview |
| `CRON_SECRET` | `["preview"]` | `sensitive` | Fresh 256-bit (64-hex) CSPRNG secret dedicated solely to Preview |
| `CLOUDINARY_URL` | `["preview"]` | `sensitive` | Isolated non-production placeholder (`avencia-preview-test`) — swap with dedicated test Cloudinary creds if testing live image uploads on Preview |
| `ALLOW_REAL_DATA_AI_TRANSMISSION` | `["preview"]` | `plain` | `"false"` |
| `NEXTAUTH_URL` | `["production","preview"]` | `sensitive` | Pre-existing Vercel entry (untouched) |

*(Intentionally omitted from `preview`: `SMTP_*`, `VAPID_PRIVATE_KEY`, `GEMINI_API_KEY`, and production `CLOUDINARY_URL` so Preview cannot send customer emails/push notifications or modify production Cloudinary assets.)*

---

## 5. Cron Scheduling Status & Prepared Configuration

- **Observed Production State:** `vercel.json` was **absent** from the repository root (`Test-Path vercel.json === False`), meaning automated Vercel Cron execution of daily notification + `RATE_LIMIT_HIT` cleanup was **not declared in code**.
- **Endpoint Security Confirmed:** [`src/app/api/automation/cron/route.ts`](file:///d:/Projects/Avencia%20Project/src/app/api/automation/cron/route.ts) strictly requires `Authorization: Bearer <CRON_SECRET>` using `crypto.timingSafeEqual()`, fails closed when `CRON_SECRET` is unset, and runs `cleanupExpiredNotifications()` when `task=cleanup` (pruning expired notifications and `RATE_LIMIT_HIT` rows older than 24h).
- **Prepared Local File (Not Deployed / Not Committed):** Created [vercel.json](file:///d:/Projects/Avencia%20Project/vercel.json):
  ```json
  {
    "crons": [
      {
        "path": "/api/automation/cron?task=cleanup",
        "schedule": "0 3 * * *"
      }
    ]
  }
  ```
  When deployed with `CRON_SECRET` set in Vercel environment variables, Vercel Cron automatically sends `Authorization: Bearer <CRON_SECRET>`.

---

## 6. Rate-Limiting Recommendation (4 `redis-only` Storefront Endpoints)

The 7 sensitive write/auth endpoints (`auth/forgot-password`, `auth/reset-password`, `team/accept-invite` GET/POST, `storefront/auth/login`, `storefront/auth/register`, `storefront/orders`, `storefront/orders/status`) already enforce **globally across serverless instances via PostgreSQL (`sharedStore: "db"`)**.

The remaining 4 high-read/utility endpoints (`GET /api/storefront/products`, `GET /api/storefront/products/[slug]`, `POST /api/storefront/cart/validate`, `POST /api/storefront/fragrance-finder`) currently use `sharedStore: "redis-only"` and fall back to **per-instance memory** when Redis is absent:

1. **Recommended Best Option (Zero Code Changes): Vercel WAF Custom Rate Limiting**
   - Add edge rate-limiting rules in Vercel Firewall matching `/api/storefront/products*`, `/api/storefront/cart/validate`, and `/api/storefront/fragrance-finder` (e.g., 120 req/min per IP). Drops floods at the CDN edge *before* Next.js Functions or Neon Postgres are billed. *(Requires Vercel Pro plan / Firewall Rate Limiting entitlement — do not upgrade without owner approval.)*
2. **Alternative (Zero Code Changes — Already Implemented Tier 1): Upstash Redis**
   - Setting `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` activates Tier 1 in [`src/lib/storefront/rate-limit.ts`](file:///d:/Projects/Avencia%20Project/src/lib/storefront/rate-limit.ts#L76-L115) globally across all 11 rate-limited routes. An Upstash free tier (external account created only by owner) covers moderate storefront volume without changing code.

---

## 7. Outstanding Blockers & Owner Authorization Gate

1. **Owner Git Review & Commit/Push Authorization:** Approve and commit the clean code + `vercel.json` changes on `feat/hybrid-luxury-storefront` (deciding whether to keep the 11 markdown docs in the same commit or a separate commit) and push to `origin`.
2. **Optional Non-Production Cloudinary Credential for Preview:** If live browser Cloudinary image upload testing is needed on the Preview deployment, replace Preview's placeholder `CLOUDINARY_URL` with a non-production test Cloudinary account.
3. **Preview Deployment & Browser Acceptance:** Once committed/pushed, authorize Vercel Preview deployment against `preview-staging` (`br-proud-feather-b5d226zr`) and run live browser acceptance checks under Vercel Team SSO (`ssoProtection: all_except_custom_domains`).
4. **Seed Preview Schema-Only DB:** Before testing login on Preview (`preview-staging` is `--schema-only` with 0 users), seed a synthetic test Owner/Product into `preview-staging` if interactive Preview browser login is desired.

**Execution paused cleanly before commit, Preview deployment, or Production promotion. Awaiting explicit owner authorization.**
