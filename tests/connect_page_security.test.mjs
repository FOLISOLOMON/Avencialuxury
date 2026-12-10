import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import {
  normalizeGhanaPhone,
  buildWhatsAppHref,
  buildTelHref,
  sanitizeExternalHttpsUrl,
  escapeVCardValue,
  buildAvenciaVCard,
  getConfiguredDiscoveryLinks,
} from "../src/lib/connect/contact.ts";
import { AVENCIA_CONNECT_CONFIG } from "../src/lib/connect/config.ts";

const ROOT = process.cwd();

function readProjectFile(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), "utf-8");
}

function collectFiles(relDir) {
  const fullDir = path.join(ROOT, relDir);
  if (!fs.existsSync(fullDir)) return [];
  const entries = fs.readdirSync(fullDir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const childRel = path.join(relDir, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectFiles(childRel));
    } else if (entry.isFile()) {
      files.push(childRel);
    }
  }
  return files;
}

describe("Avencia /connect Digital Contact Page & Security Contracts", () => {
  describe("1. Ghana Phone Normalization & Contact Links", () => {
    it("normalizes both verified Avencia numbers accurately", () => {
      const line1 = normalizeGhanaPhone("0556703281");
      assert.deepEqual(line1, {
        raw: "0556703281",
        display: "055 670 3281",
        e164: "+233556703281",
        waDigits: "233556703281",
      });

      const line2 = normalizeGhanaPhone("0557513558");
      assert.deepEqual(line2, {
        raw: "0557513558",
        display: "055 751 3558",
        e164: "+233557513558",
        waDigits: "233557513558",
      });
    });

    it("supports formatted local and international +233 Ghana mobile inputs", () => {
      assert.deepEqual(normalizeGhanaPhone("055 670 3281"), {
        raw: "055 670 3281",
        display: "055 670 3281",
        e164: "+233556703281",
        waDigits: "233556703281",
      });

      assert.deepEqual(normalizeGhanaPhone("+233556703281"), {
        raw: "+233556703281",
        display: "055 670 3281",
        e164: "+233556703281",
        waDigits: "233556703281",
      });

      assert.deepEqual(normalizeGhanaPhone("+233 55 751 3558"), {
        raw: "+233 55 751 3558",
        display: "055 751 3558",
        e164: "+233557513558",
        waDigits: "233557513558",
      });

      assert.deepEqual(normalizeGhanaPhone("233241234567"), {
        raw: "233241234567",
        display: "024 123 4567",
        e164: "+233241234567",
        waDigits: "233241234567",
      });
    });

    it("explicitly rejects invalid lengths, invalid prefixes, and malformed numbers", () => {
      const invalidInputs = [
        "",
        "   ",
        "05567032",
        "055670328199",
        "556703281",
        "0116703281",
        "0302123456",
        "0996703281",
        "+15551234567",
        "+2330556703281",
        "055670328a",
        "javascript:alert(1)",
        "+233+556703281",
      ];

      for (const bad of invalidInputs) {
        assert.throws(
          () => normalizeGhanaPhone(bad),
          /Invalid Ghana mobile phone number/,
          `normalizeGhanaPhone should reject ${JSON.stringify(bad)}`
        );
        assert.throws(
          () => buildWhatsAppHref(bad, "Hello"),
          /Invalid Ghana mobile phone number/,
          `buildWhatsAppHref should reject ${JSON.stringify(bad)}`
        );
        assert.throws(
          () => buildTelHref(bad),
          /Invalid Ghana mobile phone number/,
          `buildTelHref should reject ${JSON.stringify(bad)}`
        );
        assert.throws(
          () =>
            buildAvenciaVCard({
              displayName: "Avencia",
              organization: "Avencia",
              title: "Luxury Fragrances",
              note: "A Scent Worth Remembering.",
              phones: [{ localNumber: bad }],
            }),
          /Invalid Ghana mobile phone number/,
          `buildAvenciaVCard should reject ${JSON.stringify(bad)}`
        );
      }
    });

    it("builds valid WhatsApp wa.me and tel: links with the approved greeting", () => {
      const expectedMsg =
        "Hello Avencia! I discovered your brand and would love to explore your fragrances.";
      assert.equal(AVENCIA_CONNECT_CONFIG.defaultWhatsAppMessage, expectedMsg);
      assert.equal(
        buildWhatsAppHref("0556703281", expectedMsg),
        `https://wa.me/233556703281?text=${encodeURIComponent(expectedMsg)}`
      );
      assert.equal(
        buildWhatsAppHref("0557513558", expectedMsg),
        `https://wa.me/233557513558?text=${encodeURIComponent(expectedMsg)}`
      );
      assert.equal(buildTelHref("0556703281"), "tel:+233556703281");
      assert.equal(buildTelHref("0557513558"), "tel:+233557513558");
    });

    it("uses neutral contact labels and canonical metadataBase", () => {
      for (const line of AVENCIA_CONNECT_CONFIG.phoneLines) {
        assert.equal(line.label, "CONTACT NUMBER");
        assert.equal(/concierge/i.test(line.label), false);
      }
      const layoutSrc = readProjectFile("src/app/connect/layout.tsx");
      assert.match(
        layoutSrc,
        /metadataBase:\s*new URL\("https:\/\/avencialuxury\.vercel\.app"\)/
      );
    });
  });

  describe("2. External Discovery URL Sanitization", () => {
    it("accepts valid https:// URLs and rejects unsafe or empty values", () => {
      assert.equal(
        sanitizeExternalHttpsUrl("https://instagram.com/avencia"),
        "https://instagram.com/avencia"
      );
      assert.equal(sanitizeExternalHttpsUrl("http://instagram.com/avencia"), null);
      assert.equal(sanitizeExternalHttpsUrl("javascript:alert(1)"), null);
      assert.equal(sanitizeExternalHttpsUrl("data:text/html,<script>"), null);
      assert.equal(sanitizeExternalHttpsUrl("   "), null);
      assert.equal(sanitizeExternalHttpsUrl(undefined), null);
      assert.equal(sanitizeExternalHttpsUrl(null), null);
    });

    it("returns null for unconfigured Instagram and Fragrance Catalogue env vars", () => {
      const prevIg = process.env.NEXT_PUBLIC_AVENCIA_INSTAGRAM_URL;
      const prevCat = process.env.NEXT_PUBLIC_AVENCIA_CATALOGUE_URL;
      delete process.env.NEXT_PUBLIC_AVENCIA_INSTAGRAM_URL;
      delete process.env.NEXT_PUBLIC_AVENCIA_CATALOGUE_URL;

      try {
        const links = getConfiguredDiscoveryLinks();
        assert.deepEqual(links, { instagramUrl: null, catalogueUrl: null });
      } finally {
        if (prevIg !== undefined) process.env.NEXT_PUBLIC_AVENCIA_INSTAGRAM_URL = prevIg;
        if (prevCat !== undefined) process.env.NEXT_PUBLIC_AVENCIA_CATALOGUE_URL = prevCat;
      }
    });
  });

  describe("3. RFC 6350 / vCard 3.0 Payload Integrity", () => {
    it("escapes vCard special characters safely", () => {
      assert.equal(escapeVCardValue("A;B,C\\D\nE"), "A\\;B\\,C\\\\D\\nE");
    });

    it("generates CRLF vCard 3.0 with verified numbers and no invented fields", () => {
      const vcard = buildAvenciaVCard({
        displayName: AVENCIA_CONNECT_CONFIG.displayName,
        organization: AVENCIA_CONNECT_CONFIG.displayName,
        title: AVENCIA_CONNECT_CONFIG.category,
        note: AVENCIA_CONNECT_CONFIG.tagline,
        phones: [...AVENCIA_CONNECT_CONFIG.phoneLines],
      });

      assert.ok(vcard.endsWith("\r\n"));
      const lines = vcard.split("\r\n").filter(Boolean);
      assert.deepEqual(lines, [
        "BEGIN:VCARD",
        "VERSION:3.0",
        "N:;Avencia;;;",
        "FN:Avencia",
        "ORG:Avencia",
        "TITLE:Luxury Fragrances",
        "TEL;TYPE=CELL,VOICE:+233556703281",
        "TEL;TYPE=CELL,VOICE:+233557513558",
        "NOTE:A Scent Worth Remembering.",
        "END:VCARD",
      ]);

      // Ensure no invented email, physical address, or social handles
      assert.equal(vcard.includes("EMAIL"), false);
      assert.equal(vcard.includes("ADR"), false);
    });
  });

  describe("4. Middleware, Provider & Service Worker Isolation Contracts", () => {
    it("middleware allowlists exact /connect and /connect/vcard paths without weakening /api/*", () => {
      const middlewareSrc = readProjectFile("src/middleware.ts");
      assert.match(middlewareSrc, /PUBLIC_PATHS\s*=\s*\[[\s\S]*"\/connect"[\s\S]*"\/connect\/vcard"/);
      assert.equal(middlewareSrc.includes("/api/connect"), false);
      assert.match(middlewareSrc, /PUBLIC_PATHS\.includes\(pathname\)/);
    });

    it("SessionMonitor, LiveSyncProvider, ServiceWorkerRegister, and sw.js isolate /connect", () => {
      const sessionMonitorSrc = readProjectFile("src/components/providers/SessionMonitor.tsx");
      assert.match(sessionMonitorSrc, /PUBLIC_PREFIXES\s*=\s*\[[\s\S]*"\/connect"/);

      const liveSyncSrc = readProjectFile("src/components/providers/LiveSyncProvider.tsx");
      assert.match(liveSyncSrc, /usePathname/);
      assert.match(liveSyncSrc, /"\/connect"/);
      assert.match(liveSyncSrc, /if\s*\([^)]*isPublicRoute/);

      const swRegisterSrc = readProjectFile("src/components/providers/ServiceWorkerRegister.tsx");
      assert.match(swRegisterSrc, /usePathname/);
      assert.match(swRegisterSrc, /"\/connect"/);

      const swSrc = readProjectFile("public/sw.js");
      assert.match(swSrc, /url\.pathname === "\/connect"/);
      assert.match(swSrc, /url\.pathname\.startsWith\("\/connect\/"\)/);
    });

    it("/connect modules have zero DB/auth dependencies and zero links to internal routes", () => {
      const connectFiles = [
        ...collectFiles("src/app/connect"),
        ...collectFiles("src/components/connect"),
        ...collectFiles("src/lib/connect"),
      ];

      assert.ok(connectFiles.length >= 9, "Expected all /connect files to exist");

      for (const relFile of connectFiles) {
        const src = readProjectFile(relFile);
        assert.equal(
          /@prisma|prisma\/|requireAuth|getAuthenticatedUser|cookies\(\)|headers\(\)/.test(src),
          false,
          `${relFile} must not reference Prisma, auth guards, or request cookies/headers`
        );
        assert.equal(
          /href=["']\/(login|mobile|setup|sales|inventory|products|settings)?["']/.test(src),
          false,
          `${relFile} must not link to internal operational or auth routes`
        );
      }
    });
  });
});
