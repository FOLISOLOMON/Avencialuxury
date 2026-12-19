# AVENCIA LUXURY — FINAL PRODUCTION RELEASE BLOCKER REVIEW REPORT

**Date:** December 16, 2026  
**Branch:** `feat/hybrid-luxury-storefront`  
**Framework / Runtime:** Next.js `15.5.31` (App Router), React `19.0.0`, Prisma `6.19.3`, PostgreSQL (Neon), Node.js `v24.21.0`  
**Production Release Decision:** **SAFE TO PROCEED WITH CONDITIONS**

---

## 1. Executive Release Decision & Remaining Exploitable Vulnerabilities

**Verdict:** **SAFE TO PROCEED WITH CONDITIONS**

After eliminating all **Critical** advisories and patching `nodemailer` (`8.0.11 -> 10.6.7`), `ws` (`8.22.0 -> 8.23.3`), `source-map-js` (`1.2.1 -> 1.3.0`), and `cross-spawn` (`7.0.6 -> 7.1.2`), fixing a live-Neon interactive transaction expiration defect discovered during staging (`createSale` -> `recordSalePayments`), adding 24-hour `RATE_LIMIT_HIT` retention pruning, repairing Phase 2A stabilization test 4.4 cleanly (`18/18` passing), and passing **7/7 live isolated Neon staging checks**, **zero confirmed exploitable CRITICAL or HIGH vulnerabilities remain in Avencia's production runtime code paths.**

Two items remain flagged as **non-exploitable / mitigated residual dependency findings** (do not warrant blind major-version upgrades prior to launch, but are scheduled post-launch):
1. `zod@3.25.76` (`GHSA-mrhx-c7xc-m3w5`, High): memory exhaustion if validating huge unconstrained collections. **Mitigated** on all public/storefront Zod schemas via explicit `.max()` array and string length bounds.
2. Build/CLI-only transitive advisories (`next@15.5.31` nested `postcss@8.4.31`, and `@prisma/config@6.19.3` -> `deepmerge-ts` / `effect`): not reachable from untrusted HTTP runtime requests.

---

## 2. Dependency Remediation Status & Complete Advisory Table

### 2.1 Patched & Eliminated During This Blocker Review

| Package | Previous Version | Patched Version | Eliminated Advisories | Compatibility Result |
| --- | --- | --- | --- | --- |
| `nodemailer` (direct prod) | `8.0.11` | `10.6.7` | All 15 HIGH advisories (`GHSA-p6gq-j5cr-w38f`, `GHSA-8m3c-c648-2xjj`, `GHSA-wmmp-3585-3rmp`, `GHSA-2x7j-588g-ccc2`, `GHSA-cc9r-2j5m-2m83`, `GHSA-6vj9-mwq6-2f5v`, `GHSA-8vvx-rff5-p5rq`, `GHSA-v53p-9fqp-m79j`, `GHSA-39m8-27wv-hr27`, `GHSA-8c8m-p3m8-cjg8`, `GHSA-m943-m63m-w62w`, `GHSA-85x2-q946-cp5h`, `GHSA-4ffr-jq9g-5ffx`, `GHSA-g73g-hqqh-jr95`, `GHSA-4g23-2xm8-66gc`) | Verified clean via `tsc --noEmit` (`0` errors) and `next build` (`email.ts` only uses `createTransport`, `sendMail`, `verify`). |
| `ws` (transitive prod via `@google/genai@2.30.0`) | `8.22.0` | `8.23.3` | `GHSA-37g9-w4hg-h9qr` (HIGH) | Non-breaking minor update; cleanly resolved. |
| `source-map-js` (transitive build via `postcss`) | `1.2.1` | `1.3.0` | `GHSA-68fv-2mgg-jv7q` (HIGH) | Non-breaking minor update; `postcss@8.5.28` & nested `postcss@8.4.31` deduped to `1.3.0`. |
| `cross-spawn` (transitive dev via `eslint@9.39.5`) | `7.0.6` | `7.1.2` | `GHSA-ghv9-86vm-4v8m`, `GHSA-m6qr-m48x-3xhh`, `GHSA-w3gc-668g-rf8f` (CRITICAL) | Non-breaking patch/minor update; **0 CRITICAL advisories remain**. |
| `postcss-selector-parser` / `semver` (dev) | Older minors | Updated | Dev moderate advisories | Non-breaking updates via `npm update`. |

**Overall Audit Delta:**
- **Production (`npm audit --omit=dev`):** Reduced from `10` (`0 Critical, 9 High, 1 Moderate`) to **`7` (`0 Critical, 6 High, 1 Moderate`)**.
- **Full Audit (`npm audit`):** Reduced from `19` (`1 Critical, 9 High, 9 Moderate`) to **`13` (`0 Critical, 6 High, 7 Moderate`)**.

### 2.2 Complete Inventory of All Remaining Advisories

| Package & Installed Version | Audit Scope & Path | GHSA / Advisory ID | Severity | Vulnerable Range | Patched Version | Reachable in Avencia? | Auth Required? | Actual Business Impact | Recommended Remediation |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `zod@3.25.76` | Direct prod | `GHSA-mrhx-c7xc-m3w5` | **HIGH** | `<4.6.6` | `4.6.7` (major v4) | **Partially mitigated.** Used on public & internal API routes (`POST /api/storefront/orders`, `auth/*`, `products/*`). | Unauthenticated on public routes; staff auth on internal routes | Potential memory/CPU spike on very large collections, mitigated by `.max(50)` / `.max(120)` / `.max(500)` constraints on all storefront schemas + body parsing limits. | Enforce strict `.max()` on every collection schema (done for storefront); schedule breaking `zod` v3->v4 migration in post-launch sprint. |
| `postcss@8.4.31` (nested under `next@15.5.31`) | Transitive prod (`next > postcss`) | `GHSA-6g55-p6wh-862q`, `GHSA-r28c-9q8g-f849`, `GHSA-qx2v-qp2m-jg93`, `GHSA-fxqj-rqcc-2cmp` | **HIGH** (`postcss`) / **MOD** (`next`) | `<=8.5.22` | `postcss@8.5.35` (`next@16.5.2` major) | **No (build-time only).** Only invoked during `next build` on trusted first-party CSS; top-level `postcss` is already `8.5.28`. | N/A (not exposed at runtime) | None against production runtime; no attacker-supplied CSS is parsed on server. | Upgrade to `next@16.x` in planned framework upgrade sprint (do not rush Next 15 -> 16 before launch). |
| `deepmerge-ts@7.1.5` | Transitive CLI (`@prisma/client -> prisma@6.19.3 -> @prisma/config@6.19.3`) | `GHSA-ggr8-5vv4-36mx` | **HIGH** | `<8.0.0` | `8.0.2` | **No (CLI-only).** Only inside `@prisma/config` used by Prisma CLI, not `@prisma/client` query runtime. | Admin / CI shell only | None in production request handling. | Track Prisma 7+/8 migration when upgrading Prisma major versions. |
| `effect@3.21.0` | Transitive CLI (`@prisma/config@6.19.3`) | `GHSA-7589-6fvf-x4pw` | **HIGH** | `<=3.22.0` | `4.2.1` | **No (CLI-only).** Used internally by `@prisma/config` schema tooling, never exposed to untrusted regex/schema input at runtime. | Admin / CI shell only | None in production request handling. | Resolved alongside future Prisma major upgrade. |
| `@prisma/config@6.19.3` & `prisma@6.19.3` | Direct CLI / peer link | Meta-advisories via `deepmerge-ts` & `effect` | **HIGH** | `6.13.0-dev.1 - 7.10.0` | Prisma major | **No (CLI-only).** | Admin / CI shell only | None in runtime app. | Keep on `6.19.3` for stability until post-launch major Prisma upgrade. |
| `minimatch@10.2.6` & `minimatch@3.1.5` | Dev-only (`eslint@9.39.5`, `@typescript-eslint/*@8.70.1`) | `GHSA-g3hv-75wg-m249`, `GHSA-c859-jr93-m5j4` | **MOD** | `>=7.0.0 <11.0.1` / `<=11.0.7` | `11.0.13` | **No (dev tooling only).** Not shipped in `.next` runtime bundle. | Developer / CI lint only | None in production. | Upgrade `eslint` / `@typescript-eslint` major toolchain later. |
| `@typescript-eslint/{eslint-plugin,parser,type-utils,typescript-estree,utils}@8.70.1` | Dev-only (`eslint-config-next@15.5.31`) | Meta-advisories via `minimatch` | **MOD** | `6.16.0 - 8.72.2` | Toolchain update | **No (dev tooling only).** | Developer / CI lint only | None in production. | Upgrade with ESLint toolchain post-launch. |

---

## 3. Distributed Rate-Limiter Failure Behavior & `AuditLog` Impact

### 3.1 Architecture (`checkDistributedRateLimit()` in `src/lib/storefront/rate-limit.ts`)

`checkDistributedRateLimit()` implements a **3-tier fail-safe pipeline**:
1. **Tier 1 — Upstash Redis REST Pipeline** (`UPSTASH_REDIS_REST_URL` + `UPSTASH_REDIS_REST_TOKEN`, 1.5s `AbortController` timeout). Returns `{ backend: "upstash_redis" }`.
2. **Tier 2 — Shared PostgreSQL Sliding Window (`AuditLog`)** when `options.sharedStore === "db"`. Counts/inserts `action = "RATE_LIMIT_HIT"` scoped by `entityId = key`. Returns `{ backend: "postgres" }`.
3. **Tier 3 — Per-Instance In-Memory Sliding Window** (`checkSlidingWindowRateLimit()`). Returns `{ backend: "memory" }`.

### 3.2 Tested 6-Condition Failure Matrix (`tests/security_gate_verification.test.mjs`)

| Condition | Shared Mode | Redis State | PostgreSQL State | Observed Active Backend | Cross-Instance Protection? | Auth / App Impact | Test Status |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **1. Redis available** | `db` or `redis-only` | Available | Available | `upstash_redis` | **Yes (Global)** | PG untouched (`0` `AuditLog` writes). Exceeding `maxRequests` returns `allowed: false` + `Retry-After`. | **PASS** |
| **2. Redis down, PG up** | `db` | Network/HTTP error | Available | `postgres` | **Yes (Global)** | Falls back seamlessly within 1.5s to shared PG `AuditLog` counter; enforces exact limit. | **PASS** |
| **3. Redis down, PG down** | `db` | Unavailable | DB timeout / error | `memory` | **No (Per-Instance Only)** | Fails open to local sliding-window memory so app stays responsive while enforcing local burst limits. | **PASS** |
| **4. PG down, Redis up** | `db` | Available | DB timeout / error | `upstash_redis` | **Yes (Global)** | Tier 1 Redis handles request cleanly before Tier 2 PG is ever called. | **PASS** |
| **5. Both shared stores down** | `db` | Unconfigured/failing | Throwing error | `memory` | **No (Per-Instance Only)** | Enforces per-instance cap (`allowed: false` on overflow); never throws HTTP 500. | **PASS** |
| **6a. Multi-instance (Instance A + B)** | `db` | Unconfigured | Available | `postgres` | **Yes (Shared)** | 3 hits on Instance A + 1 on Instance B succeeds (`max=4`); 5th hit on Instance B blocked (`allowed: false`). | **PASS** |
| **6b. Multi-instance (Instance A + B)** | `redis-only` | Unconfigured | Available | `memory` | **No (Isolated Memory)** | Instance A and Instance B track separate counters (`roA.allowed === true`, `roB.allowed === true`). Explicitly documented risk when Upstash is absent. | **PASS** |

### 3.3 Endpoint-by-Endpoint Store Assignment

| Endpoint | Limit / Window | Store Tier Mode | Behavior Without Upstash Redis |
| --- | --- | --- | --- |
| `POST /api/auth/forgot-password` (IP & email) | 5 / 15m (IP), 3 / 15m (email) | `sharedStore: "db"` | **Globally enforced via PostgreSQL** across all serverless instances |
| `POST /api/auth/reset-password` | 10 / 15m per IP | `sharedStore: "db"` | **Globally enforced via PostgreSQL** across all serverless instances |
| `GET /api/team/accept-invite` | 20 / 15m per IP | `sharedStore: "db"` | **Globally enforced via PostgreSQL** across all serverless instances |
| `POST /api/team/accept-invite` | 10 / 15m per IP | `sharedStore: "db"` | **Globally enforced via PostgreSQL** across all serverless instances |
| `POST /api/storefront/auth/login` | 15 / 15m per IP | `sharedStore: "db"` | **Globally enforced via PostgreSQL** across all serverless instances |
| `POST /api/storefront/auth/register` | 10 / 60s per IP | `sharedStore: "db"` | **Globally enforced via PostgreSQL** across all serverless instances |
| `POST /api/storefront/orders` | 15 / 60s per IP | `sharedStore: "db"` | **Globally enforced via PostgreSQL** across all serverless instances |
| `POST /api/storefront/orders/status` | 20 / 60s per IP | `sharedStore: "db"` | **Globally enforced via PostgreSQL** across all serverless instances |
| `POST /api/auth/login` | 5 consecutive fails / 15m | Native `AuditLog` (`AUTH_LOGIN_FAILED`) + memory | **Globally enforced via PostgreSQL** |
| `GET /api/storefront/products` | 90 / 60s per IP | `sharedStore: "redis-only"` | **Local memory only** (prevents `AuditLog` bloat from normal catalog browsing) |
| `GET /api/storefront/products/[slug]` | 120 / 60s per IP | `sharedStore: "redis-only"` | **Local memory only** |
| `POST /api/storefront/cart/validate` | 60 / 60s per IP | `sharedStore: "redis-only"` | **Local memory only** |
| `POST /api/storefront/fragrance-finder` | 40 / 60s per IP | `sharedStore: "redis-only"` | **Local memory only** |

### 3.4 `AuditLog` Write Volume & Retention Pruning

- **Write amplification check:** High-frequency catalog reads (`GET /api/storefront/products`, `/products/[slug]`, `/cart/validate`, `/fragrance-finder`) intentionally use `sharedStore: "redis-only"` so ordinary customer browsing writes **zero** `AuditLog` rows.
- Only sensitive/low-to-medium volume endpoints (`auth/*`, `accept-invite`, checkout `POST /api/storefront/orders`, `orders/status`) use `sharedStore: "db"` (`AuditLog`).
- `getAuditLogs()` in `src/lib/services/audit.ts` explicitly excludes `action: { not: "RATE_LIMIT_HIT" }` so admin audit UI logs stay clean.
- **Retention Pruning Implemented:** Updated `cleanupExpiredNotifications()` in [`src/lib/automation/scheduler.ts`](file:///d:/Projects/Avencia%20Project/src/lib/automation/scheduler.ts#L408-L458) to prune `AuditLog` rows where `action = "RATE_LIMIT_HIT"` and `createdAt < now - 24h`, keeping long-term DB table growth bounded. (Requires the existing `/api/automation/cron?task=cleanup` schedule to run daily.)

---

## 4. Isolated Neon Staging Verification (7 / 7 Live Checks Passed)

**Environment Isolation:** Executed against a freshly provisioned, **schema-only** ephemeral Neon branch (`staging-security-gate`, branch ID `br-fancy-feather-b5tg3g83`, host `ep-wild-dream-b59m1yyj.c-7.us-east-2.aws.neon.tech`) running a compiled Next.js `15.5.31` production server (`next start -p 3099`). Confirmed `0` pre-existing users, `0` customers, and `0` orders before seeding synthetic test fixtures. **Production branch (`br-frosty-hall-b5oxw61f`) was untouched.**

| Staging Check | Verified Behavior | Result |
| --- | --- | --- |
| **1. Security Headers & Cookies** | `/shop` returned `Content-Security-Policy` (`default-src 'self'`, `frame-ancestors 'none'`), `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy: camera=(self), microphone=(), geolocation=()`. Staff & customer session cookies set `HttpOnly` + `SameSite=Lax`. | **PASS** |
| **2. Staff Auth & Revocation** | Owner login succeeded (`200`), `/api/auth/me` succeeded (`200`), `POST /api/auth/logout` revoked session in PostgreSQL, and reusing the exact cookie on `/api/auth/me` failed closed with `401`. | **PASS** |
| **3. Worker vs Owner RBAC** | Authenticated `WORKER` received HTTP `403` on all owner-only endpoints (`/api/debt?view=summary`, `/api/data/export?format=json`, `/api/automation/history`, `/api/accounting/overview`, `/api/batches`, `/api/products/image-upload-signature`, `/api/products/image-cleanup`). | **PASS** |
| **4. Customer Isolation & 128-bit Orders** | Customer A placed an order with tampered `unitPrice: 1` -> server generated 128-bit ref `AV-ORD-YYYYMMDD-<32HEX>`, enforced server subtotal `400` (`2 * 200`), left `BatchItem.quantityRemaining = 10` untouched; Customer B could not see Customer A's order on `/api/storefront/auth/me`; public `/api/storefront/orders/status` rejected wrong phone (`404`) and omitted `customerEmail`. | **PASS** |
| **5. Live Postgres Rate Limiter** | Sending 22 sequential requests to `POST /api/storefront/orders/status` enforced the 20/min shared Postgres threshold, returned HTTP `429` + `Retry-After` on request 21, and persisted 20 `RATE_LIMIT_HIT` rows in staging `AuditLog`. | **PASS** |
| **6. Financial & Inventory Integrity (Live Catch + Fix)** | Initially caught `Transaction API error: Transaction not found` in `createSale` -> `recordSalePayments` under Neon remote RTT; fixed in [`payment-ledger-integration.ts`](file:///d:/Projects/Avencia%20Project/src/lib/services/payment-ledger-integration.ts#L108-L111) and [`sales.ts`](file:///d:/Projects/Avencia%20Project/src/lib/services/sales.ts#L622-L625). Re-verified live: Worker `POST /api/sales` overrode tampered `unitPrice: 1` -> `400`, stripped `unitCost`/`profit` in both `POST` and `GET /api/sales`, decremented stock `10 -> 8`; negative quantity rejected (`400`); Owner void (`DELETE /api/sales`) restored `8 -> 10`; Owner sale (`10 -> 8`) + `RESALABLE` partial refund (`POST /api/sales/[id]/refund`) restored `8 -> 9`. | **PASS** |
| **7. Cloudinary Endpoint Guards** | Unauthenticated (`401`) & Worker (`403`) blocked; Owner rejected `image/svg+xml` (`400`) & 6 MB (`400`), generated `avencia/products` signed payload (`200`), refused cross-account URL cleanup (`deleted: false`), and refused cleanup of in-use product asset (`deleted: false`, reason: asset still referenced). *(Used synthetic test Cloudinary config so no real Cloudinary asset was touched.)* | **PASS** |

- **Teardown Verified:** `.tmp/staging_security_verify.mjs` deleted; Neon branch `staging-security-gate` (`br-fancy-feather-b5tg3g83`) deleted; `neon.cmd branches list` confirmed only the 3 original branches remain (`production`, `prod-pre-hardening-backup`, `staging-financial-hardening`).

---

## 5. Final Verification Suite Summary (Post-Final Edit)

| Check / Suite | Command | Outcome | Notes |
| --- | --- | --- | --- |
| **Production Deps Audit** | `npm.cmd audit --omit=dev` | **7** (`0 Crit, 6 High, 1 Mod`) | Reduced from `10` (`9 High, 1 Mod`); `0` exploitable runtime vulnerabilities. |
| **Full Audit** | `npm.cmd audit` | **13** (`0 Crit, 6 High, 7 Mod`) | Reduced from `19` (`1 Crit, 9 High, 9 Mod`). |
| **Security & Phase 2A Regression Suites (7 files)** | `node --test tests/redteam_security_remediation.test.mjs tests/security_gate_verification.test.mjs tests/connect_page_security.test.mjs tests/cloudinary_product_images.test.mjs tests/storefront_hybrid_commerce.test.mjs tests/storefront_lifecycle_verification.test.mjs tests/phase_2a_stabilization.test.mjs` | **73 / 73 PASS** | Includes **18/18** Phase 2A stabilization (test 4.4 properly updated for `getDateWindow` + `windowRange`) and **6/6** Security Gate tests (all 6 rate-limiter conditions). |
| **Financial & Concurrency Suites (7 files)** | `node --test tests/phase_2b_financial_core.test.mjs tests/phase_2b_financial_integrity.test.mjs tests/phase_2b_3_1_api_integration.test.mjs tests/phase_2b_3_2_reversal_alignment.test.mjs tests/phase_2b_3_3_concurrency_hardening.test.mjs tests/phase_2b_sale_payment_active_tx.test.mjs tests/phase_2b_sale_payment_integration.test.mjs` | **47 / 47 PASS** | Confirms transaction, advisory-lock, split-tender, refund, and ledger balance invariants. |
| **TypeScript Typecheck** | `npx.cmd tsc --noEmit` | **PASS (0 errors)** | Clean across all source files after `nodemailer@10.6.7` & transaction hardening. |
| **ESLint** | `npm.cmd run lint` | **PASS (0 errors)** | Only 13 pre-existing `react-hooks/exhaustive-deps` warnings in UI files. |
| **Production Build** | `npm.cmd run build` | **PASS (exit 0, 101/101 routes)** | Compiled cleanly after final `src/` edits. |
| **Interactive Browser E2E (Preview UI)** | N/A | **NOT RUN (Condition)** | HTTP/API security headers, cookies, auth, RBAC, orders, and ledger flows passed on live `next start` + Neon staging; visual Playwright/Chrome DevTools pass with live Cloudinary keys deferred to protected Vercel preview. |

---

## 6. Remaining Blockers & Exact Pre-Deployment Steps

**Blocking Issues Resolved:** No code-level critical or high blockers remain open.  
**Exact Operational Conditions Required Before Routing Live Production Traffic:**

1. **Apply Pending Storefront Schema Migration to Production DB (with Neon Snapshot First):**
   - Take/confirm a Neon backup snapshot of `production` (`br-frosty-hall-b5oxw61f`).
   - Run `prisma migrate deploy` (to apply `prisma/migrations/20261216120000_add_online_storefront_orders_and_accounts`).
2. **Verify Production Secrets in Vercel Environment Settings:**
   - Ensure `SESSION_SECRET` is a strong random secret (64+ hex characters; not default fallback).
   - Ensure `CRON_SECRET` is configured and Vercel Cron sends `Authorization: Bearer <CRON_SECRET>` to `/api/automation/cron` (query `?secret=` has been disabled), including `task=cleanup` daily to prune >24h `RATE_LIMIT_HIT` rows.
   - Ensure `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` (or `CLOUDINARY_URL`) match Avencia's production Cloudinary account.
3. **Optional (Recommended for High-Traffic Protection):**
   - Enable Vercel WAF Rate Limiting on `/shop`, `/api/storefront/products*`, `/api/storefront/cart/validate`, and `/api/storefront/fragrance-finder` (or configure free/existing `UPSTASH_REDIS_REST_URL` + `UPSTASH_REDIS_REST_TOKEN` if already owned) so non-DB endpoints also enforce globally under distributed floods.
4. **Protected Preview Smoke Check Before Production Promotion:**
   - Deploy `feat/hybrid-luxury-storefront` to Vercel Preview first and perform a 5-minute manual browser smoke test of Owner login, real Cloudinary image upload, Storefront checkout, and `/api/automation/cron?task=cleanup` Bearer auth before promoting to Production.
5. **Post-Launch Maintenance Window (Non-Blocking Technical Debt):**
   - Plan major upgrades for `zod` v4 (`GHSA-mrhx-c7xc-m3w5`), `next` 16.x, and `prisma` v7+/v8; consider HTML-escaping `workerName` in [`src/lib/services/email.ts`](file:///d:/Projects/Avencia%20Project/src/lib/services/email.ts#L98) and migrating CSP `'unsafe-inline'` to per-request nonces in `middleware.ts`.
