import { describe, it } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import {
  ALLOWED_IMAGE_MIME_TYPES,
  CLOUDINARY_PRODUCT_FOLDER,
  MAX_PRODUCT_IMAGE_BYTES,
  buildProductImagePublicId,
  detectImageFormatFromBytes,
  extractCloudinaryPublicId,
  getOptimizedProductImageUrl,
  isAllowedImageMimeType,
  parseCloudinaryUrl,
  signCloudinaryParams,
  validateCloudinaryProductImageUrl,
} from "../src/lib/media/cloudinary-core.ts";

const ROOT = process.cwd();

function readProjectFile(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), "utf-8");
}

describe("Avencia Cloudinary Product Image Upload & Delivery", () => {
  describe("1. Cloudinary SHA-1 Signature & Public ID Strategy", () => {
    it("generates exact SHA-1 signatures matching Cloudinary's specification", async () => {
      const secret = "abcd_test_secret_1234";
      const params = {
        timestamp: 1700000000,
        folder: "avencia/products",
        public_id: "after-12-abc",
        allowed_formats: "jpg,jpeg,png,webp",
      };

      const sig = await signCloudinaryParams(params, secret);
      const expectedCanonical =
        "allowed_formats=jpg,jpeg,png,webp&folder=avencia/products&public_id=after-12-abc&timestamp=1700000000" +
        secret;
      const expectedHex = crypto.createHash("sha1").update(expectedCanonical).digest("hex");

      assert.equal(sig, expectedHex);
      assert.equal(sig.length, 40);
    });

    it("rejects signing when API secret is missing", async () => {
      await assert.rejects(() => signCloudinaryParams({ timestamp: 123 }, ""));
    });

    it("parses valid CLOUDINARY_URL and rejects malformed values", () => {
      assert.deepEqual(
        parseCloudinaryUrl("cloudinary://123456:sec%3Aret@avencia-cloud"),
        {
          apiKey: "123456",
          apiSecret: "sec:ret",
          cloudName: "avencia-cloud",
        }
      );
      assert.equal(parseCloudinaryUrl("https://123:sec@avencia-cloud"), null);
      assert.equal(parseCloudinaryUrl("cloudinary://123@avencia-cloud"), null);
      assert.equal(parseCloudinaryUrl(""), null);
    });

    it("builds collision-resistant sanitized public IDs", () => {
      const id1 = buildProductImagePublicId("Berrys Weekend Violet (100ml)");
      const id2 = buildProductImagePublicId("Berrys Weekend Violet (100ml)");
      assert.match(id1, /^berrys-weekend-violet-100ml-[a-z0-9]+-[a-z0-9]+$/);
      assert.notEqual(id1, id2);
    });
  });

  describe("2. Magic-Byte & MIME Validation", () => {
    it("accepts genuine JPEG, PNG, and WebP file signatures", () => {
      const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]);
      const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
      const webp = new Uint8Array([
        0x52, 0x49, 0x46, 0x46, 0x24, 0, 0, 0, 0x57, 0x45, 0x42, 0x50,
      ]);

      assert.equal(detectImageFormatFromBytes(jpeg), "image/jpeg");
      assert.equal(detectImageFormatFromBytes(png), "image/png");
      assert.equal(detectImageFormatFromBytes(webp), "image/webp");
    });

    it("rejects spoofed text, SVG, or PDF bytes regardless of extension", () => {
      const svg = new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg'></svg>");
      const pdf = new TextEncoder().encode("%PDF-1.7\n1 0 obj");
      const tiny = new Uint8Array([0xff, 0xd8, 0xff]);

      assert.equal(detectImageFormatFromBytes(svg), null);
      assert.equal(detectImageFormatFromBytes(pdf), null);
      assert.equal(detectImageFormatFromBytes(tiny), null);
      assert.equal(isAllowedImageMimeType("image/svg+xml"), false);
      assert.equal(isAllowedImageMimeType("image/webp"), true);
      assert.equal(MAX_PRODUCT_IMAGE_BYTES, 5 * 1024 * 1024);
      assert.deepEqual([...ALLOWED_IMAGE_MIME_TYPES], [
        "image/jpeg",
        "image/png",
        "image/webp",
      ]);
    });
  });

  describe("3. Cloudinary URL Origin, Folder & Transformation Safety", () => {
    it("accepts valid HTTPS Cloudinary product URLs and rejects untrusted URLs", () => {
      const valid =
        "https://res.cloudinary.com/avencia-demo/image/upload/v1765000000/avencia/products/after-12-abc.webp";
      const res = validateCloudinaryProductImageUrl(valid, "avencia-demo");
      assert.equal(res.valid, true);
      assert.equal(res.publicId, "avencia/products/after-12-abc");
      assert.equal(
        extractCloudinaryPublicId(valid, "avencia-demo"),
        "avencia/products/after-12-abc"
      );

      // Reject wrong cloud name
      assert.equal(validateCloudinaryProductImageUrl(valid, "other-cloud").valid, false);

      // Reject wrong folder
      assert.equal(
        validateCloudinaryProductImageUrl(
          "https://res.cloudinary.com/avencia-demo/image/upload/v1/other/folder/pic.jpg",
          "avencia-demo"
        ).valid,
        false
      );

      // Reject untrusted hosts, http, javascript, query strings, nested folders, or injected transforms on write
      for (const bad of [
        "http://res.cloudinary.com/avencia-demo/image/upload/v1/avencia/products/a.jpg",
        "https://evil.example.com/avencia/products/a.jpg",
        "javascript:alert(1)",
        "data:image/png;base64,AAAA",
        "https://res.cloudinary.com/avencia-demo/image/upload/v1/avencia/products/a.jpg?x=1",
        "https://res.cloudinary.com/avencia-demo/image/upload/v1/avencia/products/nested/a.jpg",
        "https://res.cloudinary.com/avencia-demo/image/upload/l_text:Arial_40:Fake/v1/avencia/products/a.jpg",
        "https://res.cloudinary.com/avencia-demo/image/upload/v1/avencia/products/a.svg",
      ]) {
        assert.equal(validateCloudinaryProductImageUrl(bad, "avencia-demo").valid, false);
      }

      // Fail closed when cloudName is required on write endpoints and unset
      assert.equal(
        validateCloudinaryProductImageUrl(valid, "", { requireCloudName: true }).valid,
        false
      );

      // Canonical publicId extraction works across transformed variants so cleanup checks all variants
      const transformedVariant =
        "https://res.cloudinary.com/avencia-demo/image/upload/f_auto,q_auto,c_limit,w_640/v1765000000/avencia/products/after-12-abc.webp";
      assert.equal(
        extractCloudinaryPublicId(transformedVariant, "avencia-demo"),
        "avencia/products/after-12-abc"
      );
    });

    it("generates optimized f_auto,q_auto responsive URLs without duplicating transforms", () => {
      const base =
        "https://res.cloudinary.com/avencia-demo/image/upload/v1765000000/avencia/products/oud-1.jpg";
      const card = getOptimizedProductImageUrl(base, "card");
      const detail = getOptimizedProductImageUrl(base, "detail");
      const thumb = getOptimizedProductImageUrl(base, "thumb");

      assert.equal(
        card,
        "https://res.cloudinary.com/avencia-demo/image/upload/f_auto,q_auto,c_limit,w_640/v1765000000/avencia/products/oud-1.jpg"
      );
      assert.equal(
        detail,
        "https://res.cloudinary.com/avencia-demo/image/upload/f_auto,q_auto,c_limit,w_1200/v1765000000/avencia/products/oud-1.jpg"
      );
      assert.equal(
        thumb,
        "https://res.cloudinary.com/avencia-demo/image/upload/f_auto,q_auto,c_limit,w_240/v1765000000/avencia/products/oud-1.jpg"
      );

      // Re-optimizing an already transformed URL replaces rather than duplicates
      assert.equal(getOptimizedProductImageUrl(card, "detail"), detail);
      assert.equal(getOptimizedProductImageUrl(null, "card"), null);
    });
  });

  describe("4. Security & Route Integration Contracts", () => {
    it("protects upload-signature and image-cleanup routes strictly with OWNER role and never leaks API secret", () => {
      const sigRoute = readProjectFile("src/app/api/products/image-upload-signature/route.ts");
      const cleanupRoute = readProjectFile("src/app/api/products/image-cleanup/route.ts");
      const uploaderSrc = readProjectFile("src/components/products/ProductImageUploader.tsx");
      const nextConfigSrc = readProjectFile("next.config.mjs");

      assert.ok(sigRoute.includes('allowedRoles: ["OWNER"]'));
      assert.ok(cleanupRoute.includes('allowedRoles: ["OWNER"]'));
      assert.equal(sigRoute.includes("apiSecret"), false);
      assert.equal(uploaderSrc.includes("CLOUDINARY_API_SECRET"), false);
      assert.ok(nextConfigSrc.includes("res.cloudinary.com"));
      assert.equal(CLOUDINARY_PRODUCT_FOLDER, "avencia/products");
    });

    it("enforces server-side Cloudinary URL validation on product create and edit routes and cleans up only after save", () => {
      const createRoute = readProjectFile("src/app/api/products/route.ts");
      const patchRoute = readProjectFile("src/app/api/products/[id]/route.ts");
      const cloudinarySrv = readProjectFile("src/lib/media/cloudinary.ts");

      assert.ok(createRoute.includes("getConfiguredCloudinaryCloudName"));
      assert.ok(createRoute.includes("requireCloudName: true"));
      assert.ok(patchRoute.includes("getConfiguredCloudinaryCloudName"));
      assert.ok(patchRoute.includes("requireCloudName: true"));
      assert.ok(patchRoute.includes("deleteCloudinaryAssetIfUnreferenced"));
      assert.ok(
        patchRoute.indexOf("await updateProduct") <
          patchRoute.lastIndexOf("deleteCloudinaryAssetIfUnreferenced("),
        "Previous asset cleanup must happen only AFTER updateProduct succeeds"
      );
      assert.ok(cloudinarySrv.includes("extractCloudinaryPublicId(p.imageUrl, config.cloudName) === publicId"));
      assert.equal(cloudinarySrv.includes("excludeProductId"), false);
    });
  });
});
