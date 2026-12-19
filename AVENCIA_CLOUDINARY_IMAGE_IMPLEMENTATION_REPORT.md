# Avencia Luxury — Cloudinary Product Image Implementation Report

**Branch:** `feat/hybrid-luxury-storefront`  
**Date:** December 16, 2026

---

## 1. Initial Infrastructure Audit

Before implementation, the repository and live database schema were inspected:
- **Existing Schema:** `Product.imageUrl` (`String?`) already exists in `prisma/schema.prisma`. Out of 37 existing products in the database, `0` currently had `imageUrl` populated.
- **Existing Product UI:** `src/app/(op)/products/page.tsx` previously rendered plain `<Input label="Product Image URL (Optional)" />` text fields in both the Add Product and Edit Product sheets.
- **Existing Storefront UI:** `src/components/storefront/ProductImage.tsx` already provided consistent aspect-ratio containers and an Avencia monogram bottle fallback for missing/broken images.
- **Next.js Config & Env:** No `next.config.*` existed, and `.env` / `.env.example` did not yet contain Cloudinary credentials.
- **Conclusion:** Cloudinary could be integrated cleanly using `Product.imageUrl` with **zero database migrations**, **zero extra npm dependencies**, and **zero modifications to financial/POS/inventory logic**.

---

## 2. Architecture & Integration Decisions

1. **Direct Signed Browser-to-Cloudinary Upload:**
   - The browser never handles `CLOUDINARY_API_SECRET`.
   - Instead, an authenticated `OWNER` requests short-lived signed upload parameters from `POST /api/products/image-upload-signature`, uploads the file directly to `https://api.cloudinary.com/v1_1/<cloudName>/image/upload` via XHR (giving real progress percentage, timeout handling, and cancellation), and saves the resulting HTTPS `secure_url` onto the product via `POST /api/products` or `PATCH /api/products/[id]`.
2. **Server-Side URL & Origin Validation:**
   - `POST /api/products` and `PATCH /api/products/[id]` never blindly trust a submitted URL; both call `validateCloudinaryProductImageUrl()` to verify `https://`, hostname `res.cloudinary.com`, expected `CLOUDINARY_CLOUD_NAME` (when configured), `/image/upload/` path, and `avencia/products/` folder.
3. **Orphan Prevention & Safe Replacement:**
   - Existing valid product images are preserved if a new upload fails, times out, or is cancelled.
   - During product creation/editing, intermediate unsaved uploads are cleaned up via `POST /api/products/image-cleanup` if the modal is cancelled or replaced before saving.
   - When a product's image is replaced or removed via `PATCH /api/products/[id]`, `deleteCloudinaryAssetIfUnreferenced()` runs **only after** `updateProduct()` succeeds, and checks `prisma.product.count` so shared URLs are never deleted.

---

## 3. Files Created & Modified

### Created
- [next.config.mjs](file:///d:/Projects/Avencia%20Project/next.config.mjs) — Restricts `images.remotePatterns` to `https://res.cloudinary.com/**`.
- [src/lib/media/cloudinary-core.ts](file:///d:/Projects/Avencia%20Project/src/lib/media/cloudinary-core.ts) — Pure constants, SHA-1 signing (`signCloudinaryParams`), magic-byte image inspection (`detectImageFormatFromBytes`), URL/origin/folder validator (`validateCloudinaryProductImageUrl`), and responsive URL transformer (`getOptimizedProductImageUrl`).
- [src/lib/media/cloudinary.ts](file:///d:/Projects/Avencia%20Project/src/lib/media/cloudinary.ts) — Server-only Cloudinary credential loader, signed upload payload builder, and reference-checked asset deletion (`deleteCloudinaryAssetIfUnreferenced`).
- [src/app/api/products/image-upload-signature/route.ts](file:///d:/Projects/Avencia%20Project/src/app/api/products/image-upload-signature/route.ts) — `OWNER`-guarded `POST` endpoint returning signed upload parameters.
- [src/app/api/products/image-cleanup/route.ts](file:///d:/Projects/Avencia%20Project/src/app/api/products/image-cleanup/route.ts) — `OWNER`-guarded `POST` endpoint for safe cleanup of cancelled/abandoned uploads.
- [src/components/products/ProductImageUploader.tsx](file:///d:/Projects/Avencia%20Project/src/components/products/ProductImageUploader.tsx) — Reusable Quiet Luxury-accented upload/preview/replace/remove component for desktop & mobile.
- [tests/cloudinary_product_images.test.mjs](file:///d:/Projects/Avencia%20Project/tests/cloudinary_product_images.test.mjs) — Automated unit and security contract test suite.

### Modified
- [.env.example](file:///d:/Projects/Avencia%20Project/.env.example) — Added `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` placeholders.
- [src/app/api/products/route.ts](file:///d:/Projects/Avencia%20Project/src/app/api/products/route.ts) — Enforced `validateCloudinaryProductImageUrl` on `POST`.
- [src/app/api/products/[id]/route.ts](file:///d:/Projects/Avencia%20Project/src/app/api/products/[id]/route.ts) — Enforced `validateCloudinaryProductImageUrl` on `PATCH` and post-save cleanup of replaced/removed assets.
- [src/app/(op)/products/page.tsx](file:///d:/Projects/Avencia%20Project/src/app/(op)/products/page.tsx) — Integrated `ProductImageUploader` into Add & Edit Product modals, added orphan cleanup on modal dismiss, and added optimized `"thumb"` previews in the products table.
- [src/components/storefront/ProductImage.tsx](file:///d:/Projects/Avencia%20Project/src/components/storefront/ProductImage.tsx) — Added `variant` (`thumb` / `card` / `detail`), `priority` loading support, and `getOptimizedProductImageUrl`.
- [src/components/storefront/ProductCard.tsx](file:///d:/Projects/Avencia%20Project/src/components/storefront/ProductCard.tsx), [ProductDetailClient.tsx](file:///d:/Projects/Avencia%20Project/src/components/storefront/ProductDetailClient.tsx), [CartDrawer.tsx](file:///d:/Projects/Avencia%20Project/src/components/storefront/CartDrawer.tsx), [CartPageClient.tsx](file:///d:/Projects/Avencia%20Project/src/components/storefront/CartPageClient.tsx) — Passed appropriate `variant` (`card`, `detail` + `priority`, `thumb`).

---

## 4. Cloudinary Configuration Requirements

Required **server-side** environment variables (never prefixed with `NEXT_PUBLIC_`):
- `CLOUDINARY_CLOUD_NAME`
- `CLOUDINARY_API_KEY`
- `CLOUDINARY_API_SECRET`

Current workspace `.env` status: **Not yet configured** (endpoint returns HTTP `503` with a clear configuration message until these variables are added locally and in Vercel).

---

## 5. Product Image Upload Workflow

1. Owner opens **Add New Perfume** or **Edit Product** in `/products`.
2. Owner selects a JPEG, PNG, or WebP photograph (<= 5 MB).
3. Client validates file size, MIME type, and leading magic bytes (`FF D8 FF`, `89 50 4E 47`, or `RIFF...WEBP`), then renders a local `ObjectURL` preview.
4. Client requests signed upload params from `POST /api/products/image-upload-signature` (`OWNER` session required).
5. Browser uploads directly to Cloudinary inside folder `avencia/products` with a collision-resistant `public_id` (`<slug>-<timestamp>-<rand>`), displaying live percentage progress and allowing cancellation (`xhr.abort()`) or 45s timeout recovery.
6. Saving the product stores the verified `https://res.cloudinary.com/...` URL in `Product.imageUrl`.

---

## 6. Security Controls

- **Role Authorization:** `image-upload-signature` and `image-cleanup` strictly enforce `requireAuth(req, { allowedRoles: ["OWNER"] })`. Workers and unauthenticated users receive `401` / `403`.
- **Secret Protection:** `CLOUDINARY_API_SECRET` is read only on the server and never returned in JSON or bundled into client code.
- **Upload Signing:** Signed with official Cloudinary SHA-1 parameter sorting (`allowed_formats`, `folder`, `public_id`, `timestamp`).
- **Magic-Byte & Size Checks:** Rejects empty files, > 5 MB files, non-JPEG/PNG/WebP MIME types, and spoofed extensions (e.g., SVG/PDF/text renamed `.jpg`).
- **Anti-Injection URL Validation:** `POST /api/products` and `PATCH /api/products/[id]` reject non-HTTPS URLs, non-`res.cloudinary.com` hosts, wrong cloud names, and paths outside `avencia/products/`.

---

## 7. Image Optimization Strategy

`getOptimizedProductImageUrl()` in `src/lib/media/cloudinary-core.ts` injects a single deterministic transformation segment without duplicating transforms:
- **Thumbnails** (`variant="thumb"` — Cart Drawer, Cart Page, OP Products table): `f_auto,q_auto,c_limit,w_240`
- **Catalogue Cards** (`variant="card"` — `/store`, `/shop`, `/collections`, `/fragrance-finder`): `f_auto,q_auto,c_limit,w_640` with `loading="lazy"` and `decoding="async"`
- **Product Detail Hero** (`variant="detail"` + `priority` — `/shop/[slug]`): `f_auto,q_auto,c_limit,w_1200` with `loading="eager"` and `fetchPriority="high"`
- **Layout Stability:** All storefront containers preserve `aspect-[4/5]` or `aspect-[4/4.5]` with `object-cover` to prevent layout shift (`CLS = 0`).
- **Missing / Failed Images:** Keep products visible and render the Quiet Luxury Avencia monogram fallback without broken image icons.

---

## 8. Database Changes

- **None.** Reused existing `Product.imageUrl` (`String?`). No Prisma schema edits, no migrations created, and no production database writes performed.

---

## 9. Cloudinary Free-Plan Cost & Usage Considerations

Per Cloudinary's official pricing documentation (`cloudinary.com/pricing`):
- **Unified Credit System:** Cloudinary's Free plan provides **25 monthly credits** ($0/month, commercial use allowed, no credit card required).
- **1 Credit Equals:** `1,000 transformations` **OR** `1 GB managed storage` **OR** `1 GB CDN image bandwidth`.
- **Expected Footprint for Avencia:** With a small perfume catalogue (~37 products), storing ~50–100 product photos under 5 MB consumes well under 0.5 GB storage (~0.5 credit), and requesting only 3 deterministic derived widths (`w_240`, `w_640`, `w_1200`) with `f_auto,q_auto` avoids redundant transformation generation.
- **Over-Limit Behavior:** Cloudinary's Free plan does not guarantee unlimited capacity. If monthly usage exceeds 25 credits, Cloudinary issues warnings and may temporarily restrict/pause delivery or require upgrading to a paid tier (Plus / Advanced). Monitoring the Cloudinary Console Usage tab is recommended once storefront traffic grows.

---

## 10. Test Commands & Actual Verification Results

| Check / Verification Item | Status | Actual Result |
|---|---|---|
| `node --test tests/cloudinary_product_images.test.mjs ...` (9 test suites total, 38 sub-suites) | **PASS** | **125 / 125 tests passed**, `0` failed, `0` skipped (`duration_ms: 3505.29`) — includes 9/9 new tests in `cloudinary_product_images.test.mjs` and 116/116 across storefront, lifecycle, `/connect`, quick-price, customer dedupe, security, and business logic suites |
| `npx.cmd tsc --noEmit` | **PASS** | Exit code `0`, `0` TypeScript errors |
| `npm.cmd run lint` | **PASS** | Exit code `0`, `0` ESLint errors (pre-existing `react-hooks/exhaustive-deps` warnings on unrelated `(op)` pages only) |
| `npm.cmd run build` | **PASS** | Exit code `0`, Next.js `15.5.26` production build compiled all routes including `/api/products/image-upload-signature` and `/api/products/image-cleanup` |
| Live Cloudinary Upload, Replacement & Cleanup Integration Test | **BLOCKED** | Blocked because `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, and `CLOUDINARY_API_SECRET` are not yet set in `.env` |
| Live Browser E2E Upload & Storefront Visual Walkthrough | **NOT TESTED** | Pending Cloudinary credentials + staging/browser walkthrough |

---

## 11. Known Limitations

1. **Single Primary Image Per Product:** Intentionally supports one primary `imageUrl` per product (`Product.imageUrl`) rather than a multi-photo gallery.
2. **Orphan Cleanup on Abrupt Tab Close:** If an owner uploads an image in Add/Edit Product and forcefully closes the browser tab without clicking Cancel or Save, the `onClose` cleanup request will not fire; periodic review in Cloudinary Media Library (`avencia/products`) can clean up rare unreferenced uploads.
3. **Live Cloudinary API Execution Blocked Locally:** Signature math and URL parsing are verified via unit tests, while actual Cloudinary HTTP upload/destroy execution awaits credentials.

---

## 12. Remaining Manual Configuration Steps

1. Create or log into your Cloudinary account (`https://cloudinary.com`).
2. Copy **Cloud Name**, **API Key**, and **API Secret** from the Cloudinary Dashboard.
3. Add them to local `.env.local` (for local testing) and **Vercel Project Environment Variables** (Production & Preview):
   - `CLOUDINARY_CLOUD_NAME`
   - `CLOUDINARY_API_KEY`
   - `CLOUDINARY_API_SECRET`
4. Restart the dev server / redeploy Preview and test creating a product with a photo, replacing it, removing it, and viewing it on `/store`, `/shop`, and `/shop/[slug]`.

---

## 13. Production Readiness Assessment

- **Code, Security & Build Readiness:** **READY** (all static checks, security contracts, URL validations, and 125 automated tests pass with zero regressions to POS, inventory, batches, financial reports, Customer Intelligence, or Worker PWA).
- **Operational Go-Live Readiness:** **READY UPON CREDENTIAL CONFIGURATION** — requires adding `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, and `CLOUDINARY_API_SECRET` to environment variables and completing one live upload + storefront verification test before merging/deploying to production.
