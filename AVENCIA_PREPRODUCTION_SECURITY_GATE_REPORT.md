# AVENCIA LUXURY — FINAL PRE-PRODUCTION SECURITY GATE REPORT

**Gate Date:** December 16, 2026  
**Branch:** `feat/hybrid-luxury-storefront`  
**Framework / Runtime:** Next.js `15.5.31`, React `19.3.0`, Prisma `6.19.3`, Node.js `v24.21.0`

---

## Final Verdict

**VERDICT: `SAFE TO PROCEED WITH CONDITIONS`**

All four code/configuration security gates from this exercise (**Task 1: 128-bit Order Reference Entropy**, **Task 2: Distributed Fail-Safe Rate Limiting**, **Task 3: Non-Breaking Dependency Remediation & `npm audit`**, and **Task 4: Bearer-Only Cron Authentication**) plus **Task 5 (CSP Assessment)** and **Task 6 (`AVN-SEC-001`..`AVN-SEC-018` Mapping + Stabilization Failure Audit)** are complete and verified.

Production promotion remains conditional on the **live isolated staging verification pass (`BLOCKED` in this environment — see Section 9)**, configuring Vercel WAF / optional Upstash Redis for high-volume catalog edge throttling, and scheduling breaking-change major dependency upgrades (`nodemailer` 10.x, `zod` 4.x, `prisma` 7.x) in a dedicated sprint.

---

## 1. Remaining Vulnerabilities

1. **Unpatched Production Advisories Requiring Breaking Major Upgrades (0 Critical, 9 High, 1 Moderate in `--omit=dev`):**
   - `nodemailer@8.0.11` (High/Moderate — upgrade to `10.x` is SemVer major). *Mitigated in Avencia:* only invoked server-side for owner-initiated worker invites (`team.ts`) and password resets (`forgot-password`) with validated email strings and no user-supplied attachments/HTML raw MIME parts.
   - `zod@3.25.76` (High `1243066`: memory exhaustion on oversized constrained collections — upgrade to `4.6.7` is SemVer major). *Mitigated in Avencia:* schema arrays are bounded (e.g. `.max(50)` on storefront items, `.max(6)`/`.max(8)` on profile tags) and strings have explicit `.max(...)` caps on public routes.
   - `postcss@<=8.5.22` / `next` (Moderate/High CSS/sourceMappingURL advisories — fixed only in `next@16.5.2` major upgrade). *Mitigated:* Avencia does not process untrusted user-supplied CSS at runtime.
   - `prisma` (`6.19.3` -> `@prisma/config` -> `deepmerge-ts`, `effect`), `source-map-js`, `ws`: CLI/tooling transitive advisories; not exposed to unauthenticated HTTP requests in Next.js server routes.
2. **Content Security Policy `'unsafe-inline'` (Task 5):** `script-src 'self' 'unsafe-inline'` and `style-src 'self' 'unsafe-inline'` remain in [next.config.mjs](file:///d:/Projects/Avencia%20Project/next.config.mjs) because Next.js 15 static pages (`101/101`) and offline PWA shell caching (`public/sw.js`) cannot receive per-request dynamic nonces without breaking SSG and offline Worker PWA functionality.
3. **Live Staging End-to-End Verification (`BLOCKED`):** No isolated local or staging PostgreSQL database was available in this environment (`127.0.0.1:5432` closed; `.env` points to cloud Neon DB which was strictly protected from test mutations).

---

## 2. Fixes Implemented in This Gate

| Task | Change Summary | Files Modified |
|---|---|---|
| **Task 1** | Upgraded order reference entropy from 32-bit (8 hex chars) to **128-bit CSPRNG** (`crypto.randomBytes(16)` -> `AV-ORD-YYYYMMDD-<32HEX>`), widened lookup schema `.max(64)` for legacy + 128-bit compatibility | [order-core.ts](file:///d:/Projects/Avencia%20Project/src/lib/storefront/order-core.ts), [orders/status/route.ts](file:///d:/Projects/Avencia%20Project/src/app/api/storefront/orders/status/route.ts) |
| **Task 2** | Implemented 3-tier fail-safe `checkDistributedRateLimit` (Upstash Redis REST -> Shared PostgreSQL `AuditLog` -> In-Memory fallback); filtered `RATE_LIMIT_HIT` out of `getAuditLogs`; wired across all 11 public auth/storefront endpoints | [rate-limit.ts](file:///d:/Projects/Avencia%20Project/src/lib/storefront/rate-limit.ts), [audit.ts](file:///d:/Projects/Avencia%20Project/src/lib/services/audit.ts), 11 route handlers |
| **Task 3** | Uninstalled unused `next-auth` & `@auth/prisma-adapter`; patched `next` and `eslint-config-next` from `15.5.26` to `15.5.31` (non-breaking patch); regenerated Prisma client (`6.19.3`) | [package.json](file:///d:/Projects/Avencia%20Project/package.json), `package-lock.json` |
| **Task 4** | Removed `?secret=` query-string fallback from `/api/automation/cron`; enforced `Authorization: Bearer <CRON_SECRET>` exclusively with `crypto.timingSafeEqual` and fail-closed checks | [cron/route.ts](file:///d:/Projects/Avencia%20Project/src/app/api/automation/cron/route.ts) |
| **Task 6** | Added behavioral & unit regression suite covering Tasks 1, 2, and 4; updated 128-bit regex in existing storefront/red-team tests | [security_gate_verification.test.mjs](file:///d:/Projects/Avencia%20Project/tests/security_gate_verification.test.mjs), [storefront_hybrid_commerce.test.mjs](file:///d:/Projects/Avencia%20Project/tests/storefront_hybrid_commerce.test.mjs), [redteam_security_remediation.test.mjs](file:///d:/Projects/Avencia%20Project/tests/redteam_security_remediation.test.mjs) |

---

## 3. Dependency Audit Results (`npm audit`)

### Before vs. After Remediation Summary

| Audit Scope | Before (`next@15.5.26` + `next-auth`) | After (`next@15.5.31`, unused auth removed) |
|---|---|---|
| **All Dependencies** | **23** total (2 Critical, 13 High, 8 Moderate, 0 Low) | **19** total (1 Critical, 9 High, 9 Moderate, 0 Low) |
| **Production (`--omit=dev`)** | **15** total (1 Critical, 13 High, 1 Moderate, 0 Low) | **10** total (0 Critical, 9 High, 1 Moderate, 0 Low) |

### Key Package Findings & Production Impact

- **`next` (`15.5.26` -> `15.5.31`):** **Patched.** Eliminated Critical Image Optimization SVG RCE (`1242817`), High Server Actions DoS (`1242819`), Edge `HttpOnly` cookie exposure (`1248081`), SVG bypass (`1248079`), and SSG/ISR cache poisoning (`1241491`, `1241494`, `1248082`), plus `sharp` (`<0.35.5`). Remaining moderate advisory is transitive `postcss` (build-time CSS only; fix requires Next 16 major upgrade).
- **`next-auth` & `@auth/prisma-adapter`:** **Removed.** Verified zero imports in `src/` and `tests/`. Eliminated 3 High advisories (`next-auth`, `@auth/core`, `@auth/prisma-adapter`).
- **`jspdf` (`4.2.1`):** **0 vulnerabilities** reported.
- **`nodemailer` (`8.0.11`):** **High/Moderate advisories remain** (addressparser/DKIM/SMTP/file-access bypasses; fix requires SemVer major `10.6.7`). Low runtime exposure in Avencia because recipients are owner-invited staff emails or validated DB user emails without untrusted attachments/headers. Schedule major upgrade + SMTP smoke test post-gate.
- **`zod` (`3.25.76`):** **1 High advisory** (`1243066`: oversized constrained collections; fix requires SemVer major `4.6.7`). Mitigated by tight array/string `.max()` limits on all public schemas.
- **`prisma` (`6.19.3`):** **High transitive advisories** via `@prisma/config` -> `deepmerge-ts` / `effect` (build/CLI config tooling; fix requires Prisma 7+ major upgrade). No unauthenticated runtime exposure in Next.js API routes.
- **Dev-Only Transitives (`cross-spawn` Critical, `@typescript-eslint/*`, `minimatch`, `semver`):** Impact local/CI lint & build tooling only; not shipped in Next.js production runtime (`--omit=dev` Critical = **0**).

---

## 4. Order Reference Security Result (Task 1)

1. **Inspection:** Previously `generateOrderReference()` in [order-core.ts](file:///d:/Projects/Avencia%20Project/src/lib/storefront/order-core.ts) used `crypto.randomBytes(4)` (32 bits / 8 hex chars).
2. **Authorization Model:** Order lookup (`POST /api/storefront/orders/status`) requires **both** `orderReference` and exact matching normalized Ghanaian `phone` (`lookupOnlineOrderByReferenceAndPhone` in [orders.ts](file:///d:/Projects/Avencia%20Project/src/lib/storefront/orders.ts)). The reference alone does **not** grant access to customer data, and public lookups return only `PublicOrderSummary` (excluding `internalNotes` and CRM IDs).
3. **Hardening Implemented:** Upgraded `generateOrderReference()` to `crypto.randomBytes(16).toString("hex").toUpperCase()` (**128 bits** / 32 hex chars: `AV-ORD-YYYYMMDD-<32HEX>`). Preserved the `@@unique([orderReference])` DB constraint and 4-attempt collision retry loop in `createOnlineOrder`.
4. **Backward Compatibility:** Updated `LookupSchema.orderReference` in [orders/status/route.ts](file:///d:/Projects/Avencia%20Project/src/app/api/storefront/orders/status/route.ts) to `.max(64)` so both legacy references (`AV-ORD-YYYYMMDD-XXXX` / `XXXXXXXX`) and 128-bit references (`length = 48`) work seamlessly.
5. **Verification:** Verified in [security_gate_verification.test.mjs](file:///d:/Projects/Avencia%20Project/tests/security_gate_verification.test.mjs) (1,000 generated references unique + matching 32-hex format; legacy & 128-bit lookup succeed with matching phone and return `null` on wrong phone).

---

## 5. Rate-Limiting Architecture & Status (Task 2)

Implemented `checkDistributedRateLimit()` in [rate-limit.ts](file:///d:/Projects/Avencia%20Project/src/lib/storefront/rate-limit.ts) with a **3-tier, zero-paid-dependency, fail-safe design**:

1. **Tier 1 — Upstash Redis REST (`UPSTASH_REDIS_REST_URL` + `UPSTASH_REDIS_REST_TOKEN`):** Optional zero-SDK HTTP pipeline (`INCR`, `PEXPIRE NX`, `PTTL`) with 1500ms timeout. Used automatically whenever env vars are configured.
2. **Tier 2 — Shared PostgreSQL Sliding Window (`sharedStore: "db"`):** Uses existing `AuditLog` table (`action = "RATE_LIMIT_HIT"`, `entityId = key`) — zero schema migrations and shared across all Vercel serverless instances out of the box. Filtered out of `getAuditLogs()` in [audit.ts](file:///d:/Projects/Avencia%20Project/src/lib/services/audit.ts) so owner audit views stay clean.
3. **Tier 3 — Per-Instance In-Memory Sliding Window:** Fail-safe fallback if Redis/DB errors or times out, ensuring legitimate customers are never locked out by a rate-limiter backend outage.

### Endpoint Inventory & Status

| Endpoint | Limit / Window | Shared Mode | Status |
|---|---|---|---|
| `POST /api/auth/login` | 5 email / 10 IP per 15m | PostgreSQL (`AuditLog`) + Memory | **PASS (Shared DB)** |
| `POST /api/auth/forgot-password` | 5 IP, 3 email per 15m | `sharedStore: "db"` (Tier 1/2/3) | **PASS (Shared DB)** |
| `POST /api/auth/reset-password` | 10 IP per 15m | `sharedStore: "db"` (Tier 1/2/3) | **PASS (Shared DB)** |
| `GET/POST /api/team/accept-invite` | 20 GET / 10 POST IP per 15m | `sharedStore: "db"` (Tier 1/2/3) | **PASS (Shared DB)** |
| `POST /api/storefront/auth/login` | 15 IP per 15m | `sharedStore: "db"` (Tier 1/2/3) | **PASS (Shared DB)** |
| `POST /api/storefront/auth/register` | 10 IP per 1m | `sharedStore: "db"` (Tier 1/2/3) | **PASS (Shared DB)** |
| `POST /api/storefront/orders` | 15 IP per 1m | `sharedStore: "db"` (Tier 1/2/3) | **PASS (Shared DB)** |
| `POST /api/storefront/orders/status` | 20 IP per 1m | `sharedStore: "db"` (Tier 1/2/3) | **PASS (Shared DB)** |
| `GET /api/storefront/products` | 90 IP per 1m | `sharedStore: "redis-only"` | **CONDITIONAL (Memory until Upstash/WAF)** |
| `GET /api/storefront/products/[slug]` | 120 IP per 1m | `sharedStore: "redis-only"` | **CONDITIONAL (Memory until Upstash/WAF)** |
| `POST /api/storefront/cart/validate` | 60 IP per 1m | `sharedStore: "redis-only"` | **CONDITIONAL (Memory until Upstash/WAF)** |
| `POST /api/storefront/fragrance-finder` | 40 IP per 1m | `sharedStore: "redis-only"` | **CONDITIONAL (Memory until Upstash/WAF)** |
| `POST /api/ai/chat` | 15 per userId per 1m | In-memory (authenticated) | **PASS (Per-User Authenticated)** |
| `POST /api/products/image-{upload-signature,cleanup}` | 30 per userId per 1m | In-memory (OWNER-only) | **PASS (OWNER-Only)** |

*Recommendation:* Configure Vercel WAF Rate Limiting rules on `/api/storefront/*` and `/api/auth/*` (or attach free-tier Upstash Redis env vars) so catalog read endpoints also share counters at the edge.

---

## 6. Cron Security Result (Task 4)

- Inspected [cron/route.ts](file:///d:/Projects/Avencia%20Project/src/app/api/automation/cron/route.ts):
  - **Removed** `?secret=` query-string fallback so secrets never appear in URLs, proxy logs, or referrer headers.
  - **Enforced** `Authorization: Bearer <CRON_SECRET>` exclusively, compared via `crypto.timingSafeEqual` on UTF-8 buffers.
  - **Verified** fail-closed `401` when `CRON_SECRET` is unset, and zero secret echo in logs or JSON error payloads.
  - **Note:** No `vercel.json` exists in the repo; any external scheduler (e.g., Vercel Cron, GitHub Actions, or cron-job.org) must send `Authorization: Bearer <CRON_SECRET>`.
  - **Behavioral Test:** Verified via `cronRoute.GET` / `cronRoute.POST` in [security_gate_verification.test.mjs](file:///d:/Projects/Avencia%20Project/tests/security_gate_verification.test.mjs).

---

## 7. Content Security Policy Assessment (Task 5)

Current CSP in [next.config.mjs](file:///d:/Projects/Avencia%20Project/next.config.mjs):
```text
default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https://res.cloudinary.com; font-src 'self' data: https://fonts.gstatic.com; connect-src 'self' https://api.cloudinary.com https://res.cloudinary.com; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'
```

**Why strict nonce-only CSP cannot safely drop `'unsafe-inline'` right now without breaking existing functionality:**
1. **Static Generation (`101/101` pages in `next build`):** Per-request `nonce` headers in `middleware.ts` force dynamic SSR on every route (`force-dynamic`), eliminating static prerendering for storefront & operational pages.
2. **Offline Worker PWA (`public/sw.js`):** `sw.js` precaches `/quick-price`, `/mobile`, `/mobile/sell`, etc., in `SHELL_ASSETS` and serves cached HTML offline via Stale-While-Revalidate. Cached HTML embeds the inline script/nonce from when it was cached; a rotating nonce header on cached/revalidated responses or offline fallback breaks hydration.
3. **Inline Theme Script & Inline `style={{ ... }}`:** `src/app/layout.tsx` uses a static inline dark-mode script (`themeScript`), and storefront/charts use React inline `style` props (`style={{ fontFamily: ... }}`, gradient/SVG styles).

**Risk & Recommended Safe Migration Path:**
- *Risk:* `'unsafe-inline'` in `script-src` weakens defense-in-depth against HTML-injection XSS if a future component introduces `dangerouslySetInnerHTML`. Currently, the only `dangerouslySetInnerHTML` sink in `src/` is the static constant `themeScript` in `src/app/layout.tsx`, and all redirects/URLs/CSVs are sanitized.
- *Recommendation:* Replace `themeScript` with a static external file (`/theme-init.js`) or a deterministic SHA-256 hash (`'sha256-...'`) in `script-src`, allowing removal of `'unsafe-inline'` from `script-src` **without** breaking Next.js SSG or offline PWA `sw.js` caching!

---

## 8. Complete `AVN-SEC-001` through `AVN-SEC-018` Finding-to-Test Mapping (Task 6)

| ID | Original Vulnerability | Exploit / Test Method | Affected Code | Fix Implemented | Regression Test & Type | Result |
|---|---|---|---|---|---|---|
| `AVN-SEC-001` | Storefront registration auto-linked CRM `Customer` by phone & `/me` leaked POS sales | Registered with VIP phone; verified `customerId: null` + `/me` query scope | `customer-auth.ts`, `storefront/auth/me/route.ts`, `orders.ts` | Removed unverified CRM lookup/link; scoped `/me` to `accountId` & `convertedFromOnlineOrder.accountId` | `redteam_security_remediation.test.mjs` (**Behavioral** + Static check on `/me`) | **PASS** |
| `AVN-SEC-002` | Split-tender checkout overpayment & `isCheckoutPayment` validation bypass | Passed split tenders > `totalAmount`, mismatched `amountPaid`, negative discount | `sales.ts`, `payment-ledger-integration.ts`, `api/sales/route.ts` | Enforced split-tender total `<= totalAmount`, `== amountPaid`, positive tenders | `redteam_security_remediation.test.mjs` (**Behavioral**) | **PASS** |
| `AVN-SEC-003` | `createSaleAction` trusted worker `unitPrice`, allowed backdating & leaked cost/profit | Called `createSaleAction` as WORKER with `unitPrice: 1` on 300 GHS item | `sale-actions.ts`, `sale-sanitizer.ts` | Server-side price lock from DB, `saleDate = new Date()`, `sanitizeSaleForWorker` | `redteam_security_remediation.test.mjs` (**Behavioral**) | **PASS** |
| `AVN-SEC-004` | Open Redirect & DOM XSS (`javascript:alert(1)`) via `returnUrl` | Tested `javascript:`, `https://evil.com`, `//evil.com`, `\r\n`, WORKER paths | `login/page.tsx`, `middleware.ts`, `redirect.ts` | Added `sanitizeReturnUrl` and wired into middleware & login | `redteam_security_remediation.test.mjs` (**Behavioral** + Static wiring check) | **PASS** |
| `AVN-SEC-005` | Notification & Push endpoints lacked `OWNER` role restriction | Inspected & asserted `allowedRoles: ["OWNER"]` across all 8 routes | `api/notifications/**`, `api/push/{subscribe,unsubscribe,vapid-public-key}` | Added `{ allowedRoles: ["OWNER"] }` & `userId` binding | `redteam_security_remediation.test.mjs` (**Static Contract Check**) | **PASS** |
| `AVN-SEC-006` | Guest order `idempotencyKey` replay leaked victim order summary | Submitted second order with same `idempotencyKey` & different phone | `orders.ts`, `api/storefront/orders/route.ts` | Enforced `normalizedPhone` + `accountId` match -> `409 IDEMPOTENCY_KEY_CONFLICT` | `redteam_security_remediation.test.mjs` (**Behavioral**) | **PASS** |
| `AVN-SEC-007` | Debt payment race condition (no customer advisory lock, `$executeRaw` swallow) | Executed `recordDebtPayment`; inspected `$queryRaw` lock calls & cross-biz replay | `debt.ts`, `sales.ts` (`voidSale`) | Added customer-scoped `pg_advisory_xact_lock` via `$queryRaw` & `businessId` check | `redteam_security_remediation.test.mjs` (**Behavioral**) | **PASS** |
| `AVN-SEC-008` | Worker escalation in `customer-actions.ts`, `sales` APIs & `debt` summary/`PATCH` | Called `updateCustomerAction`, `getCustomersAction`, `getCustomerByIdAction` as WORKER | `customer-actions.ts`, `api/sales/**`, `api/debt/route.ts` | Locked `updateCustomerAction` & `PATCH /api/debt` to OWNER; sanitized worker responses | `redteam_security_remediation.test.mjs` (**Behavioral** + Static check) | **PASS** |
| `AVN-SEC-009` | JWT missing `exp`/`alg`, inactivity timeout gap, raw token in JSON, `Math.random()` | Verified token lacking `exp` & stale `lastActiveAt` session in `requireAuth` | `token.ts`, `session.ts`, `auth/me`, `auth/login`, `customer-auth.ts` | Required `alg=HS256`, finite future `exp`, `userId` match, inactivity check, `randomBytes` | `redteam_security_remediation.test.mjs` (**Behavioral** + Static check) | **PASS** |
| `AVN-SEC-010` | Missing HTTP security headers (CSP, `X-Frame-Options`, HSTS, `nosniff`) | Inspected `next.config.mjs` `headers()` output | `next.config.mjs` | Configured all 6 security headers globally for `/(.*)` | `redteam_security_remediation.test.mjs` (**Static Contract Check**) | **PASS** |
| `AVN-SEC-011` | Missing rate limits & non-atomic token claim on reset/invite/Cloudinary | Checked route rate limits & transactional `updateMany` claims | `forgot-password`, `reset-password`, `accept-invite`, `team.ts`, `image-*` | Added distributed rate limits (reset/invite), user rate limits (Cloudinary), atomic claims | `redteam_security_remediation.test.mjs` (**Static Contract Check**) | **PASS** |
| `AVN-SEC-012` | CSV formula injection & missing `nosniff` on `/api/data/export` | Checked `escapeCSV` formula prefixing & response headers | `api/data/export/route.ts` | Prefixed `'` on `=,+,-,@,\t,\r` non-numeric values + `nosniff` / `no-store` | `redteam_security_remediation.test.mjs` (**Static Contract Check**) | **PASS** |
| `AVN-SEC-013` | Unvalidated barcode path injection & unbounded cache | Checked regex allowlist, `encodeURIComponent`, cache cap | `api/products/barcode/route.ts` | Added `SAFE_BARCODE_REGEX`, `encodeURIComponent`, `MAX_BARCODE_CACHE_ENTRIES` | `redteam_security_remediation.test.mjs` (**Static Contract Check**) | **PASS** |
| `AVN-SEC-014` | Duplicate `productId` lines used stale DB stock & unvalidated `customerId` | Added in-tx remaining stock/cost map & `customerId` business check | `sales.ts` (`createSale`) | Tracked running remaining qty/cost per `BatchItem` & validated `customerId` | `redteam_security_remediation.test.mjs` + `storefront_lifecycle_verification.test.mjs` (**Behavioral**) | **PASS** |
| `AVN-SEC-015` | 16-bit/32-bit order ref entropy, spoofable IP header, `P2021` CLI message leak | Generated 1,000 refs & tested legacy + wrong-phone lookup | `order-core.ts`, `rate-limit.ts`, `api/storefront/**` | Upgraded to 128-bit CSPRNG, trusted proxy headers, generic `P2021` errors | `security_gate_verification.test.mjs` (**Behavioral**) + `redteam_security_remediation.test.mjs` | **PASS** |
| `AVN-SEC-016` | AI chat accepted `"system"` role & tools exposed customer spend/revenue to workers | Checked role clamping & worker redactions in `ai/chat` + `tools.ts` | `api/ai/chat/route.ts`, `lib/ai/tools.ts` | Clamped client roles to `user`/`assistant`; hid spend/revenue/cross-worker sales | `redteam_security_remediation.test.mjs` (**Static Contract Check**) | **PASS** |
| `AVN-SEC-017` | Product Server Actions lacked Cloudinary check & `getOptimizedProductImageUrl` passed `javascript:` | Passed `javascript:alert(1)` & relative path to `getOptimizedProductImageUrl` | `product-actions.ts`, `cloudinary-core.ts` | Validated Cloudinary URLs in actions; blocked unsafe non-relative fallback URLs | `redteam_security_remediation.test.mjs` (**Behavioral**) | **PASS** |
| `AVN-SEC-018` | Middleware `pathname.includes(".")` bypass & `Math.random()` Cloudinary public ID | Checked middleware extension regex excluding `/api/` & `crypto.getRandomValues` | `middleware.ts`, `cloudinary-core.ts` | Restricted static asset bypass to asset extensions outside `/api/`; CSPRNG suffix | `redteam_security_remediation.test.mjs` (**Static Contract Check**) | **PASS** |

### Investigation of `tests/phase_2a_stabilization.test.mjs` Failure (17/18)
- **Root Cause:** Test `4.4 Executive reports page filters both sales and expenses on CUSTOM date range` (`phase_2a_stabilization.test.mjs:391-398`) runs a static regex `/if \(dateRange === "CUSTOM" && customStart && customEnd\)/g` expecting `>= 2` matches in `src/app/(op)/reports/page.tsx`.
- **Actual Code Behavior:** `reports/page.tsx` was refactored to centralize all date-range calculations in `getDateWindow(range, customStart, customEnd)` (lines 310–323 handle `if (range === "CUSTOM" && customStart && customEnd)`), and both `windowSalesAll` (lines 561–568) and `windowExpensesAll` (lines 570–575) filter against `windowRange.start` and `windowRange.end`.
- **Conclusion:** Confirmed **100% unrelated** to any security remediation; functional `CUSTOM` date filtering for both sales and expenses is intact.

---

## 9. Staging Verification Results (Task 7)

- **Environment Check:** Local PostgreSQL (`127.0.0.1:5432`) is unreachable/not running, and `.env` points to cloud Neon (`ep-broad-sky-b5z12jtq-pooler.c-7.us-east-2.aws.neon.tech/neondb`).
- **Status:** **`BLOCKED`** (per strict restrictions: no writes, migrations, or destructive/attack testing against the cloud Neon DB).
- **Automated Non-DB Verification Completed After Final Edits:**
  - `node --test tests/redteam_security_remediation.test.mjs tests/security_gate_verification.test.mjs tests/storefront_hybrid_commerce.test.mjs tests/storefront_lifecycle_verification.test.mjs tests/cloudinary_product_images.test.mjs tests/connect_page_security.test.mjs tests/phase_2a_release_security.test.mjs tests/qa_authorization_security.test.js tests/qa_ai_assistant.test.js tests/qa_business_logic.test.js` -> **123/123 PASS** (37 suites, 0 failed).
  - `node --test tests/phase_2b_sale_payment_integration.test.mjs tests/phase_2b_3_1_api_integration.test.mjs tests/phase_2b_3_2_reversal_alignment.test.mjs tests/phase_2b_3_3_concurrency_hardening.test.mjs tests/phase_2b_4_stage_1_core_foundation.test.mjs tests/phase_2b_4_stage_4a_foundation.test.mjs` -> **51/51 PASS** (11 suites, 0 failed).
  - `node --test tests/phase_2a_stabilization.test.mjs` -> **17/18 PASS** (all Stage 1 security 1.1–1.8, Stage 2, Stage 3, and Stage 4.1–4.3 pass; 4.4 is the pre-existing stale regex test noted in Section 8).
  - `npx.cmd tsc --noEmit` -> **PASS** (0 errors).
  - `npm.cmd run lint` -> **PASS** (0 errors; 13 pre-existing `react-hooks/exhaustive-deps` warnings).
  - `npm.cmd run build` (`Next.js 15.5.31`) -> **PASS** (compiled, linted, typechecked, 101/101 pages generated).

---

## 10. Remaining Production Blockers & Conditions

1. **Execute Isolated Staging Verification (`BLOCKED` in this environment):** Provision a dedicated staging Neon branch / local PostgreSQL instance, run `npx prisma migrate deploy`, and execute live end-to-end verification across staff login/revocation, RBAC, customer isolation, 128-bit order lookup, order idempotency, Cloudinary upload/cleanup, sales/refunds, browser security headers/cookies, and distributed rate limiting.
2. **Enable Edge / Redis Protection for Catalog Reads:** Configure Vercel WAF rate-limiting rules or free-tier Upstash Redis (`UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`) so `/api/storefront/products*`, `/cart/validate`, and `/fragrance-finder` share counters across serverless instances.
3. **Update External Cron Scheduler:** Ensure the cron caller passes `Authorization: Bearer $CRON_SECRET` (query-string `?secret=` is now rejected with `401`).
4. **Post-Gate Dependency Maintenance:** Plan SemVer major upgrades + regression testing for `nodemailer@10.x`, `zod@4.x`, `prisma@7.x`, and `next@16.x`, and replace the inline theme script with an external file or SHA-256 hash so `'unsafe-inline'` can be removed from `script-src`.
