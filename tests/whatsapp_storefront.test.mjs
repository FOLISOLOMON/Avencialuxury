import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import {
  buildStorefrontHomeUrl,
  buildStorefrontProductUrl,
  buildStorefrontShopUrl,
  DEFAULT_STOREFRONT_ORIGIN,
  resolveStorefrontOrigin,
} from "../src/lib/storefront/urls.ts";
import {
  buildNewStockMatchWhatsAppMessage,
  cleanPhoneForWhatsApp,
  getCustomerGreetingWhatsAppUrl,
  getDebtReminderWhatsAppUrl,
  getInvoiceDebtReminderWhatsAppUrl,
  getNewStockMatchWhatsAppUrl,
  getSaleReceiptWhatsAppUrl,
  getShareStoreWhatsAppUrl,
  getStoreIntroductionWhatsAppUrl,
} from "../src/lib/mobile/whatsapp.ts";
import { formatGhanaPhoneNumber } from "../src/lib/utils.ts";
import {
  DuplicateCustomerError,
  updateCustomerWithDedupe,
} from "../src/lib/services/customer-dedupe-core.ts";

function decodeWaText(url) {
  const idx = url.indexOf("?text=");
  assert.ok(idx > -1, `Expected ?text= in URL: ${url}`);
  return decodeURIComponent(url.slice(idx + 6));
}

describe("Avencia WhatsApp & Storefront Link Integration", () => {
  it("1. Validates and normalizes NEXT_PUBLIC_STORE_URL origins safely", () => {
    assert.equal(resolveStorefrontOrigin(null), DEFAULT_STOREFRONT_ORIGIN);
    assert.equal(resolveStorefrontOrigin(""), DEFAULT_STOREFRONT_ORIGIN);
    assert.equal(
      resolveStorefrontOrigin("https://avencialuxury.com/store/extra"),
      "https://avencialuxury.com"
    );
    assert.equal(
      resolveStorefrontOrigin("javascript:alert(1)"),
      DEFAULT_STOREFRONT_ORIGIN
    );
    assert.equal(
      resolveStorefrontOrigin("https://user:pass@evil.example"),
      DEFAULT_STOREFRONT_ORIGIN
    );
    assert.equal(
      resolveStorefrontOrigin("http://avencialuxury.com", { isProduction: true }),
      DEFAULT_STOREFRONT_ORIGIN
    );
    assert.equal(
      resolveStorefrontOrigin("http://localhost:3000", { isProduction: false }),
      "http://localhost:3000"
    );
    assert.equal(
      resolveStorefrontOrigin("http://localhost:3000", { isProduction: true }),
      DEFAULT_STOREFRONT_ORIGIN
    );
  });

  it("2. Builds canonical store/shop/product URLs and enforces product eligibility", () => {
    assert.equal(
      buildStorefrontHomeUrl("https://avencialuxury.com/"),
      "https://avencialuxury.com/store"
    );
    assert.equal(
      buildStorefrontShopUrl({ family: "Oud & Amber" }, "https://avencialuxury.com"),
      "https://avencialuxury.com/shop?family=Oud+%26+Amber"
    );
    assert.equal(
      buildStorefrontProductUrl(
        { id: "prod_123", name: "Royal Oud Intense 100ml", isActive: true, sellingPrice: 450 },
        "https://avencialuxury.com"
      ),
      "https://avencialuxury.com/shop/royal-oud-intense-100ml--prod_123"
    );

    // Ineligible products must NEVER generate a broken 404 PDP URL
    assert.equal(
      buildStorefrontProductUrl({ id: "prod_1", name: "Old", isActive: false, sellingPrice: 200 }),
      null
    );
    assert.equal(
      buildStorefrontProductUrl({ id: "prod_2", name: "Unpriced", isActive: true, sellingPrice: 0 }),
      null
    );
    assert.equal(
      buildStorefrontProductUrl({ id: "", name: "Missing ID", isActive: true, sellingPrice: 200 }),
      null
    );
  });

  it("3. Unifies Ghana and international phone normalization without bogus 2330 prefixes", () => {
    const cases = [
      ["0554663443", "233554663443"],
      ["+233554663443", "233554663443"],
      ["233554663443", "233554663443"],
      ["+2330554663443", "233554663443"],
      ["2330554663443", "233554663443"],
      ["554663443", "233554663443"],
      ["055 466-3443", "233554663443"],
      ["+447911123456", "447911123456"],
    ];

    for (const [input, expected] of cases) {
      assert.equal(cleanPhoneForWhatsApp(input), expected, `cleanPhone failed for ${input}`);
      assert.equal(formatGhanaPhoneNumber(input), expected, `formatGhanaPhoneNumber failed for ${input}`);
    }

    assert.equal(cleanPhoneForWhatsApp("1234"), "");
    assert.equal(cleanPhoneForWhatsApp("233000"), "");
    assert.equal(formatGhanaPhoneNumber("1234"), null);
    assert.equal(formatGhanaPhoneNumber("233000"), null);
  });

  it("4. Enforces phone normalization and active duplicate protection on customer updates", async () => {
    const customers = [
      { id: "c1", businessId: "biz1", name: "Ama", phone: "233551112222", email: null, notes: null, isActive: true },
      { id: "c2", businessId: "biz1", name: "Kojo", phone: "233249998888", email: null, notes: null, isActive: true },
    ];
    const locks = [];

    const mockPrisma = {
      $transaction: async (fn) =>
        fn({
          customer: {
            findFirst: async ({ where }) =>
              customers.find((c) => c.id === where.id && c.businessId === where.businessId) || null,
            findMany: async ({ where }) =>
              customers.filter((c) => c.businessId === where.businessId && c.isActive && c.phone !== null),
            update: async ({ where, data }) => {
              const target = customers.find((c) => c.id === where.id);
              Object.assign(target, data);
              return target;
            },
          },
        }),
    };

    // Updating c1's own phone to local format normalizes cleanly without self-conflict
    const updatedSelf = await updateCustomerWithDedupe(
      { id: "c1", businessId: "biz1", phone: "+233055 111-2222" },
      {
        ensureDefaultBusiness: async () => {},
        formatPhone: formatGhanaPhoneNumber,
        acquireLock: async (_tx, key) => {
          locks.push(key);
        },
        prisma: mockPrisma,
      }
    );
    assert.equal(updatedSelf.phone, "233551112222");
    assert.ok(locks.includes("customer_phone:biz1:233551112222"));

    // Updating c1 to c2's phone must reject with DuplicateCustomerError
    await assert.rejects(
      () =>
        updateCustomerWithDedupe(
          { id: "c1", businessId: "biz1", phone: "0249998888" },
          {
            ensureDefaultBusiness: async () => {},
            formatPhone: formatGhanaPhoneNumber,
            acquireLock: async () => {},
            prisma: mockPrisma,
          }
        ),
      (err) => err instanceof DuplicateCustomerError && err.existingCustomer.id === "c2"
    );
  });

  it("5. Sale receipt preserves actual saleDate, normalizes phone, and supports store link toggle", () => {
    const withStore = getSaleReceiptWhatsAppUrl({
      receiptNo: "A1B2C3",
      customerName: "Abena",
      customerPhone: "0556703281",
      saleDate: "2026-10-15T14:20:00.000Z",
      items: [{ name: "Amber Silk 100ml", quantity: 1, unitPrice: 320 }],
      totalAmount: 320,
      amountPaid: 320,
      balanceDue: 0,
      includeStoreLink: true,
      storeUrl: "https://avencialuxury.vercel.app/store",
    });

    assert.ok(withStore.startsWith("https://wa.me/233556703281?text="));
    const textWith = decodeWaText(withStore);
    assert.match(textWith, /15 Oct 2026/);
    assert.match(textWith, /Avencia Luxury/);
    assert.match(textWith, /https:\/\/avencialuxury\.vercel\.app\/store/);
    assert.doesNotMatch(textWith, /Abena.*https/);

    const withoutStore = getSaleReceiptWhatsAppUrl({
      receiptNo: "A1B2C3",
      customerName: "Abena",
      customerPhone: "0556703281",
      saleDate: "2026-10-15T14:20:00.000Z",
      items: [{ name: "Amber Silk 100ml", quantity: 1, unitPrice: 320 }],
      totalAmount: 320,
      amountPaid: 320,
      balanceDue: 0,
      includeStoreLink: false,
      storeUrl: "https://avencialuxury.vercel.app/store",
    });
    assert.doesNotMatch(decodeWaText(withoutStore), /https:\/\/avencialuxury\.vercel\.app\/store/);
  });

  it("6. Stock arrival uses direct PDP link for active priced items and falls back cleanly for ineligible items", () => {
    const activeMsg = buildNewStockMatchWhatsAppMessage({
      customerName: "Kofi",
      productId: "cmxg123",
      productIsActive: true,
      productName: "Velvet Oud Extrait",
      sellingPrice: 680,
      imageUrl: "https://res.cloudinary.com/demo/image/upload/v1/oud.jpg",
    });
    assert.match(activeMsg, /View & Reserve: https:\/\/.*\/shop\/velvet-oud-extrait--cmxg123/);
    assert.doesNotMatch(activeMsg, /Product Photo:/);

    const inactiveMsg = buildNewStockMatchWhatsAppMessage({
      customerName: "Kofi",
      productId: "cmxg999",
      productIsActive: false,
      productName: "Archived Scent",
      sellingPrice: 400,
    });
    assert.doesNotMatch(inactiveMsg, /\/shop\/archived-scent/);
    assert.match(inactiveMsg, /Explore our collection: https:\/\/.*\/store/);

    const waUrl = getNewStockMatchWhatsAppUrl({
      customerName: "Kofi",
      customerPhone: "2330241112233",
      productId: "cmxg123",
      productIsActive: true,
      productName: "Velvet Oud Extrait",
      sellingPrice: 680,
    });
    assert.ok(waUrl.startsWith("https://wa.me/233241112233?text="));
  });

  it("7. Store intro / greeting / share store include store URL while debt reminders stay strictly transactional", () => {
    const greeting = decodeWaText(
      getCustomerGreetingWhatsAppUrl({
        name: "Efua",
        phone: "0550001111",
        storeUrl: "https://avencialuxury.vercel.app/store",
      })
    );
    assert.match(greeting, /Efua/);
    assert.match(greeting, /https:\/\/avencialuxury\.vercel\.app\/store/);
    assert.match(greeting, /A Scent Worth Remembering\./);

    const intro = decodeWaText(
      getStoreIntroductionWhatsAppUrl({
        name: "Nana",
        phone: "0550001111",
        storeUrl: "https://avencialuxury.vercel.app/store",
      })
    );
    assert.match(intro, /Nana/);
    assert.match(intro, /https:\/\/avencialuxury\.vercel\.app\/store/);

    const shareUrl = getShareStoreWhatsAppUrl("https://avencialuxury.vercel.app/store");
    assert.ok(shareUrl.startsWith("https://wa.me/?text="));
    assert.match(decodeWaText(shareUrl), /https:\/\/avencialuxury\.vercel\.app\/store/);

    // Debt reminders must stay clean and free of promotional store links
    const debtMsg = decodeWaText(
      getDebtReminderWhatsAppUrl({ name: "Kwame", phone: "0551112222", totalDebt: 250 })
    );
    const invoiceDebtMsg = decodeWaText(
      getInvoiceDebtReminderWhatsAppUrl({
        customerName: "Kwame",
        customerPhone: "0551112222",
        saleId: "sale123456",
        totalAmount: 500,
        amountPaid: 250,
        balanceDue: 250,
      })
    );
    assert.doesNotMatch(debtMsg, /\/store/);
    assert.doesNotMatch(invoiceDebtMsg, /\/store/);
  });

  it("8. Server WhatsApp logger never claims SENT on click-to-chat URL generation", () => {
    const waServiceSrc = fs.readFileSync(
      path.resolve("src/lib/services/whatsapp.ts"),
      "utf-8"
    );
    assert.doesNotMatch(waServiceSrc, /status:\s*["']SENT["']/);
    assert.match(waServiceSrc, /status:\s*["']QUEUED["']/);
    assert.match(waServiceSrc, /sentAt:\s*null/);
  });
});
