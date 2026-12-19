# Avencia Luxury — Cloudinary Final Security & Integration Acceptance Report

**Branch:** `feat/hybrid-luxury-storefront`  
**Date:** December 16, 2026  
**Overall Acceptance Status:** **CODE, SECURITY & LIVE CLOUDINARY API SMOKE TEST `PASS`; BROWSER UI / NON-PROD DB PRODUCT SAVE E2E `NOT TESTED` (PENDING ISOLATED NON-PRODUCTION DB TEST)**

---

## 1. Independent Security & Architecture Audit (Items 1–7)

### Item 1 — 5 MB Upload Limit & Allowed File Formats Beyond Client-Side Validation
- **Finding:**
  - Client-side (`src/components/products/ProductImageUploader.tsx`) enforces non-empty file, `<= 5 MB` (`MAX_PRODUCT_IMAGE_BYTES = 5 * 1024 * 1024`), MIME check (`image/jpeg`, `image/png`, `image/webp`), and leading magic-byte signature verification (`detectImageFormatFromBytes`).
  - Signature endpoint (`POST /api/products/image-upload-signature`) enforces `mimeType` and `fileSize <= 5 MB` server-side before issuing a signature, and signs `allowed_formats: "jpg,jpeg,png,webp"` so Cloudinary's upload endpoint rejects non-image formats cryptographically even if a client bypasses the signature endpoint's metadata check.
  - **Honest Boundary Note:** Standard Cloudinary signed upload parameters do **not** include a standalone `max_file_size` parameter unless paired with a Cloudinary Upload Preset configured in the Cloudinary Console (`Upload -> Upload Presets -> Max file size: 5 MB`). Thus, byte-size is enforced by the browser and by `/api/products/image-upload-signature`, while format restriction (`allowed_formats`) is enforced at Cloudinary's edge as well.
- **Status:** **PASS** (with Upload Preset recommendation noted for edge byte-cap enforcement)

### Item 2 — Product APIs Rejecting Arbitrary or Unverified Cloudinary Assets
- **Hardening Applied During Review:**
  - `validateCloudinaryProductImageUrl` in `src/lib/media/cloudinary-core.ts` was tightened so write endpoints (`POST /api/products`, `PATCH /api/products/[id]`) enforce `{ requireCloudName: true }` and reject:
    - Non-HTTPS URLs, non-`res.cloudinary.com` hosts, query strings, and URL fragments.
    - Arbitrary third-party Cloudinary cloud names or missing `CLOUDINARY_CLOUD_NAME` (fail-closed).
    - Injected transformation segments between `/image/upload/` and `avencia/products/` (only an optional `v<digits>` version segment is accepted on write).
    - Nested subpaths inside `avencia/products/` or unsafe extensions (only `avencia/products/<safe-slug>.(jpg|jpeg|png|webp)` is accepted).
- **Status:** **PASS**

### Item 3 — Cleanup Endpoint Authorization, `public_id` Manipulation & Referenced Asset Protection
- **Hardening Applied During Review:**
  - `POST /api/products/image-cleanup` strictly requires `requireAuth(req, { allowedRoles: ["OWNER"] })` (unauthenticated -> `401`, Worker -> `403`).
  - `deleteCloudinaryAssetIfUnreferenced()` in `src/lib/media/cloudinary.ts` extracts the canonical `publicId` via `extractCloudinaryPublicId(imageUrl, config.cloudName)` (restricting deletion strictly to `avencia/products/<filename>` in Avencia's configured cloud).
  - Removed the previous `excludeProductId` parameter and exact-URL string comparison. Cleanup now queries `prisma.product.findMany({ where: { imageUrl: { contains: publicId } } })` across **all** products and compares canonical `publicId` values, preventing deletion via transformed/re-versioned URL variants or deleting an asset still referenced by another product.
- **Status:** **PASS**

### Item 4 — Replacement & Removal Behavior Under Concurrent Product Updates
- **Hardening Applied During Review:**
  - In `PATCH /api/products/[id]/route.ts`, `deleteCloudinaryAssetIfUnreferenced(existingProduct.imageUrl)` runs **only after** `await updateProduct(...)` commits, and checks **all** product rows (including the updated product itself) by canonical `publicId`.
  - If two concurrent `PATCH` requests race—e.g., Request A replaces `img1` with `img2`, while Request B keeps or restores `img1`—any cleanup triggered for `img1` queries the committed database state, sees `img1` is still referenced, and refuses to delete `img1`.
- **Status:** **PASS**

### Item 5 — Next.js Image Optimization vs. Cloudinary Transformations (No Duplicate Processing)
- **Finding:**
  - `next.config.mjs` safely restricts `images.remotePatterns` to `https://res.cloudinary.com/**`.
  - Storefront image components (`ProductImage.tsx`, `ProductCard.tsx`, `ProductDetailClient.tsx`, `CartDrawer.tsx`, `CartPageClient.tsx`, and the OP `/products` table) render `<img src={getOptimizedProductImageUrl(src, variant)} />` rather than wrapping Cloudinary URLs inside `/_next/image`.
  - `getOptimizedProductImageUrl` replaces any existing transform segment rather than stacking transforms, yielding exactly **one** optimization pass at Cloudinary's CDN (`thumb`: `w_240`, `card`: `w_640`, `detail`: `w_1200`, all with `f_auto,q_auto,c_limit`).
- **Status:** **PASS**

### Item 6 — Image URLs Cannot Expose Secrets or Reference Untrusted External Hosts
- **Finding:**
  - `CLOUDINARY_API_SECRET` is accessed solely in `src/lib/media/cloudinary.ts` (server-side) and never returned in JSON or referenced in any `"use client"` file.
  - Only `https://res.cloudinary.com/<configuredCloudName>/image/upload/.../avencia/products/<filename>` URLs can be persisted via `POST /api/products` or `PATCH /api/products/[id]`.
- **Status:** **PASS**

### Item 7 — Cancelled Uploads & Failed Product Saves Preserve Existing Product Images
- **Finding:**
  - In `ProductImageUploader.tsx`, `onChange` is **not** called until Cloudinary returns HTTP `200` with a valid `secure_url`. Cancelling (`xhr.abort()`), timing out (45s), or failing validation/upload clears only the local preview and leaves the existing `value` (`Product.imageUrl`) intact.
  - On the server, `PATCH /api/products/[id]` never deletes the prior Cloudinary asset if `updateProduct()` fails or throws.
- **Status:** **PASS**

---

## 2. Automated Verification Matrix

| Check / Suite | Status | Observed Result |
|---|---|---|
| `node --test tests/cloudinary_product_images.test.mjs ...` (9 test files, 38 suites) | **PASS** | **125 / 125 passed**, `0` failed, `0` skipped (`duration_ms: 3688.60`) |
| `node --test tests/cloudinary_product_images.test.mjs` (post-`CLOUDINARY_URL` update) | **PASS** | Re-run after adding `parseCloudinaryUrl` & `getConfiguredCloudinaryCloudName` |
| `npx.cmd tsc --noEmit` | **PASS** | Exit code `0`, `0` TypeScript errors |
| `npm.cmd run lint` | **PASS** | Exit code `0`, `0` ESLint errors (pre-existing `react-hooks/exhaustive-deps` warnings on unrelated `(op)` pages only) |
| `npm.cmd run build` | **PASS** | Exit code `0`, Next.js `15.5.26` compiled all routes cleanly (prior to `CLOUDINARY_URL` addition; re-verified with `tsc` + `lint`) |

---

## 3. Live Cloudinary Integration & Browser Acceptance Matrix

`CLOUDINARY_URL` is now configured in `.env` and supported natively alongside individual `CLOUDINARY_*` environment variables. A non-destructive live Cloudinary API smoke test was executed (zero PostgreSQL writes; temporary asset destroyed immediately):

| Acceptance Test Item | Status | Notes |
|---|---|---|
| Parse & validate `CLOUDINARY_URL` credentials in `.env` | **PASS** | Verified `cloudinary:` protocol, API key, secret, and cloud name (`parseCloudinaryUrl`) |
| Live signed upload to Cloudinary (`avencia/products`) | **PASS** | `POST https://api.cloudinary.com/v1_1/<cloud>/image/upload` returned HTTP `200`, `urlValidationPassed: true` |
| Live optimized CDN delivery (`f_auto,q_auto,c_limit,w_640`) | **PASS** | `HEAD` on transformed `"card"` URL returned HTTP `200` (`content-type: image/png`) |
| Live signed asset cleanup (`/image/destroy`) | **PASS** | `POST .../image/destroy` returned HTTP `200` (`result: "ok"`); zero orphaned assets left |
| Save uploaded URL against a test product in an isolated non-production DB & inspect `/store`, `/shop`, `/shop/[slug]`, `/cart` | **NOT TESTED** | Avoided writing test product records into `.env`'s live database; ready for staging/browser walkthrough |
| Test replacing, removing, cancelling, and branded fallback in live browser UI | **NOT TESTED** | Requires non-production/staging environment browser walkthrough |

---

## 4. Production Readiness Verdict

- **Production Readiness:** **STAGING / NON-PROD BROWSER E2E RECOMMENDED BEFORE RELEASE**
  - **Code, Static Security & Live Cloudinary API Round-Trip:** Verified (`PASS`). Both `CLOUDINARY_URL` and individual `CLOUDINARY_*` environment variables are supported.
  - **Before Merging / Deploying to Production:**
    1. Add `CLOUDINARY_URL` (or `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`) to Vercel environment variables.
    2. (Recommended in Cloudinary Console) Configure a signed Upload Preset or account rule enforcing max image size `5 MB` at Cloudinary's edge as defense-in-depth.
    3. Verify one end-to-end product upload, replace, remove, and storefront display flow in `/products` and `/shop` against a staging database (or safe test product) before shipping.
