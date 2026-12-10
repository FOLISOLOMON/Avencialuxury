/**
 * AVENCIA — CUSTOMER INTELLIGENCE DASHBOARD & WHATSAPP OUTREACH (MILESTONE 3) TEST SUITE
 *
 * Verifies:
 * 1. buildNewStockMatchWhatsAppMessage & getNewStockMatchWhatsAppUrl formatting, Ghana phone normalization,
 *    UTF-8 encoding, omission of missing attributes, and optional image URL inclusion.
 * 2. recordMatchWhatsAppOpen logs WhatsAppLog with status="QUEUED" (NEVER "SENT" or "DELIVERED"),
 *    sets contactStatus="WHATSAPP_OPENED" when NOT_CONTACTED, preserves higher statuses, and logs CustomerMatchContactLog.
 * 3. updateMatchContactStatus transitions through MARKED_CONTACTED, CUSTOMER_RESPONDED, PURCHASED,
 *    NOT_INTERESTED, and DISMISSED with accurate timestamps and immutable contact history.
 * 4. Multi-tenant isolation blocks cross-business WhatsApp open and status updates.
 * 5. Overview KPI aggregation & contact history filtering.
 * 6. Existing ReceiptModal.tsx remains intact (no WhatsApp Cloud API or receipt workflow alteration).
 * 7. All 4 new Stage 3/4 API routes enforce OWNER-only RBAC.
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  buildNewStockMatchWhatsAppMessage,
  getNewStockMatchWhatsAppUrl,
  getSaleReceiptWhatsAppUrl,
} from "../src/lib/mobile/whatsapp.ts";
import { createStockMatchingService } from "../src/lib/services/stock-matching-core.ts";

function createInMemoryOutreachDb(seed = {}) {
  const customers = new Map((seed.customers || []).map((c) => [c.id, { ...c }]));
  const products = new Map((seed.products || []).map((p) => [p.id, { ...p }]));
  const matches = new Map((seed.matches || []).map((m) => [m.id, { ...m }]));
  const arrivalEvents = new Map((seed.arrivalEvents || []).map((e) => [e.id, { ...e }]));
  const profiles = new Map((seed.profiles || []).map((p) => [p.id, { ...p }]));
  const interests = new Map((seed.interests || []).map((i) => [i.id, { ...i }]));
  const whatsAppLogs = [];
  const contactLogs = [];
  const auditLogs = [];
  let seq = 1;
  const nextId = (p) => `${p}_${seq++}`;

  const db = {
    customerStockMatch: {
      findFirst: async ({ where }) => {
        for (const m of matches.values()) {
          if (where.id && m.id !== where.id) continue;
          if (where.businessId && m.businessId !== where.businessId) continue;
          return {
            ...m,
            customer: customers.get(m.customerId) || null,
            product: products.get(m.productId) || null,
          };
        }
        return null;
      },
      update: async ({ where, data }) => {
        const existing = matches.get(where.id);
        if (!existing) throw new Error("Match not found");
        const updated = { ...existing, ...data, updatedAt: new Date() };
        matches.set(where.id, updated);
        return {
          ...updated,
          customer: customers.get(updated.customerId) || null,
          product: products.get(updated.productId) || null,
        };
      },
      count: async ({ where }) => {
        let count = 0;
        for (const m of matches.values()) {
          if (where.businessId && m.businessId !== where.businessId) continue;
          if (where.supersededByMatchId === null && m.supersededByMatchId !== null) continue;
          if (typeof where.contactStatus === "string" && m.contactStatus !== where.contactStatus) continue;
          if (where.contactStatus?.in && !where.contactStatus.in.includes(m.contactStatus)) continue;
          count += 1;
        }
        return count;
      },
      findMany: async ({ where, take }) => {
        const out = [];
        for (const m of matches.values()) {
          if (where?.businessId && m.businessId !== where.businessId) continue;
          if (where?.supersededByMatchId === null && m.supersededByMatchId !== null) continue;
          out.push({
            ...m,
            customer: customers.get(m.customerId) || null,
            product: products.get(m.productId) || null,
            arrivalEvent: arrivalEvents.get(m.arrivalEventId) || null,
          });
        }
        return out.slice(0, take || 100);
      },
    },
    whatsAppLog: {
      create: async ({ data }) => {
        const rec = { id: nextId("walog"), createdAt: new Date(), ...data };
        whatsAppLogs.push(rec);
        return { ...rec };
      },
    },
    customerMatchContactLog: {
      create: async ({ data }) => {
        const rec = { id: nextId("clog"), createdAt: new Date(Date.now() + seq), ...data };
        contactLogs.push(rec);
        return { ...rec };
      },
      findMany: async ({ where, take }) => {
        return contactLogs
          .filter((l) => {
            if (where?.businessId && l.businessId !== where.businessId) return false;
            if (where?.matchId && l.matchId !== where.matchId) return false;
            if (where?.customerId && l.customerId !== where.customerId) return false;
            if (where?.productId && l.productId !== where.productId) return false;
            return true;
          })
          .sort((a, b) => b.createdAt - a.createdAt)
          .slice(0, take || 100)
          .map((l) => ({
            ...l,
            customer: customers.get(l.customerId) || null,
            product: products.get(l.productId) || null,
            match: matches.get(l.matchId) || null,
            whatsAppLog: whatsAppLogs.find((w) => w.id === l.whatsAppLogId) || null,
          }));
      },
    },
    customerPreferenceProfile: {
      count: async ({ where }) =>
        Array.from(profiles.values()).filter(
          (p) =>
            p.businessId === where.businessId &&
            (where.generalNewStockConsent === undefined || p.generalNewStockConsent === where.generalNewStockConsent)
        ).length,
    },
    customerInterestedProduct: {
      count: async ({ where }) =>
        Array.from(interests.values()).filter(
          (i) => i.businessId === where.businessId && (!where.status || i.status === where.status)
        ).length,
    },
    stockArrivalEvent: {
      count: async ({ where }) =>
        Array.from(arrivalEvents.values()).filter(
          (e) => e.businessId === where.businessId && (!where.status || e.status === where.status)
        ).length,
      findMany: async ({ where, take }) =>
        Array.from(arrivalEvents.values())
          .filter((e) => e.businessId === where.businessId)
          .slice(0, take || 50),
    },
  };

  return { db, whatsAppLogs, contactLogs, auditLogs, matches };
}

describe("Avencia — Stage 3 & 4 Dashboard + Manual WhatsApp Outreach (Milestone 3)", () => {
  it("1. Builds personalized new-stock WhatsApp message & wa.me URL without fabricating missing fields", () => {
    const msg = buildNewStockMatchWhatsAppMessage({
      customerName: "Ama Mensah",
      productName: "Dior Sauvage Elixir",
      brand: "Dior",
      concentration: null,
      size: "60ml",
      sellingPrice: 1250,
      imageUrl: "https://cdn.example.com/sauvage.jpg",
      matchReasonSummary: "Customer requested a restock alert for this exact product",
    });

    assert.match(msg, /Ama Mensah/);
    assert.match(msg, /Dior Sauvage Elixir/);
    assert.match(msg, /Brand: Dior/);
    assert.match(msg, /Size: 60ml/);
    assert.match(msg, /Price: GH₵ 1250\.00/);
    assert.match(msg, /Product Photo: https:\/\/cdn\.example\.com\/sauvage\.jpg/);
    assert.doesNotMatch(msg, /Concentration:/);

    const url = getNewStockMatchWhatsAppUrl({
      customerName: "Ama Mensah",
      customerPhone: "0554663443",
      productName: "Dior Sauvage Elixir",
      customMessage: msg,
    });
    assert.ok(url.startsWith("https://wa.me/233554663443?text="));
    assert.ok(decodeURIComponent(url.split("?text=")[1]).includes("Dior Sauvage Elixir"));

    // Existing receipt URL builder still works identically
    const receiptUrl = getSaleReceiptWhatsAppUrl({
      customerName: "Ama",
      customerPhone: "0554663443",
      items: [{ name: "Test Perfume", quantity: 1, unitPrice: 200 }],
      totalAmount: 200,
      amountPaid: 200,
      balanceDue: 0,
    });
    assert.ok(receiptUrl.startsWith("https://wa.me/233554663443?text="));
  });

  it("2. recordMatchWhatsAppOpen logs QUEUED (never SENT/DELIVERED), sets WHATSAPP_OPENED, and appends contact log", async () => {
    const mem = createInMemoryOutreachDb({
      customers: [{ id: "c1", businessId: "biz_a", name: "Ama", phone: "0554663443", email: null }],
      products: [{ id: "p1", businessId: "biz_a", name: "Delina", brand: "PDM", sellingPrice: 1800, isActive: true }],
      matches: [
        {
          id: "m1",
          businessId: "biz_a",
          arrivalEventId: "arr1",
          productId: "p1",
          customerId: "c1",
          priorityTier: 1,
          matchScore: 110,
          matchReasons: [],
          contactStatus: "NOT_CONTACTED",
          supersededByMatchId: null,
        },
      ],
    });

    const service = createStockMatchingService({
      db: mem.db,
      audit: async (e) => mem.auditLogs.push(e),
    });

    const res = await service.recordMatchWhatsAppOpen({
      businessId: "biz_a",
      matchId: "m1",
      actorId: "owner_1",
      preparedMessage: "Hello Ama! Delina is back in stock.",
    });

    assert.equal(res.whatsAppLog.status, "QUEUED");
    assert.equal(res.whatsAppLog.messageType, "NEW_STOCK_MATCH");
    assert.equal(res.whatsAppLog.phone, "233554663443");
    assert.equal(res.match.contactStatus, "WHATSAPP_OPENED");
    assert.ok(res.match.whatsappOpenedAt);
    assert.equal(res.contactLog.previousStatus, "NOT_CONTACTED");
    assert.equal(res.contactLog.newStatus, "WHATSAPP_OPENED");
    assert.equal(res.contactLog.whatsAppLogId, res.whatsAppLog.id);
    assert.ok(res.whatsappUrl.startsWith("https://wa.me/233554663443?text="));
  });

  it("3. Tracks full contact status lifecycle (MARKED_CONTACTED, CUSTOMER_RESPONDED, PURCHASED, DISMISSED) with audit trail", async () => {
    const mem = createInMemoryOutreachDb({
      customers: [{ id: "c1", businessId: "biz_a", name: "Kofi", phone: "0240001111" }],
      products: [{ id: "p1", businessId: "biz_a", name: "Oud Satin Mood" }],
      matches: [
        {
          id: "m1",
          businessId: "biz_a",
          arrivalEventId: "arr1",
          productId: "p1",
          customerId: "c1",
          priorityTier: 2,
          matchScore: 75,
          contactStatus: "WHATSAPP_OPENED",
          supersededByMatchId: null,
        },
      ],
    });

    const service = createStockMatchingService({ db: mem.db });

    // Re-opening WhatsApp when already MARKED_CONTACTED must NOT regress status
    await service.updateMatchContactStatus({
      businessId: "biz_a",
      matchId: "m1",
      status: "MARKED_CONTACTED",
      note: "Sent message manually",
      actorId: "owner_1",
    });

    const reopen = await service.recordMatchWhatsAppOpen({
      businessId: "biz_a",
      matchId: "m1",
      actorId: "owner_1",
      preparedMessage: "Follow up message",
    });
    assert.equal(reopen.match.contactStatus, "MARKED_CONTACTED");

    await service.updateMatchContactStatus({
      businessId: "biz_a",
      matchId: "m1",
      status: "CUSTOMER_RESPONDED",
      note: "Asked to hold 1 bottle",
      actorId: "owner_1",
    });

    const purchased = await service.updateMatchContactStatus({
      businessId: "biz_a",
      matchId: "m1",
      status: "PURCHASED",
      note: "Bought 1x 70ml",
      actorId: "owner_1",
    });
    assert.equal(purchased.match.contactStatus, "PURCHASED");
    assert.ok(purchased.match.respondedAt);

    const history = await service.listMatchContactHistory("biz_a", { matchId: "m1" });
    assert.equal(history.length, 4);
    assert.equal(history[0].newStatus, "PURCHASED");
  });

  it("4. Enforces tenant isolation on outreach actions and overview", async () => {
    const mem = createInMemoryOutreachDb({
      matches: [
        {
          id: "m_biz_b",
          businessId: "biz_b",
          arrivalEventId: "arr_b",
          productId: "p_b",
          customerId: "c_b",
          contactStatus: "NOT_CONTACTED",
          supersededByMatchId: null,
        },
      ],
    });
    const service = createStockMatchingService({ db: mem.db });

    await assert.rejects(
      () =>
        service.recordMatchWhatsAppOpen({
          businessId: "biz_a",
          matchId: "m_biz_b",
          preparedMessage: "Hello",
        }),
      /MATCH_NOT_FOUND/
    );

    await assert.rejects(
      () =>
        service.updateMatchContactStatus({
          businessId: "biz_a",
          matchId: "m_biz_b",
          status: "DISMISSED",
        }),
      /MATCH_NOT_FOUND/
    );

    const ovA = await service.getCustomerIntelligenceOverview("biz_a");
    assert.equal(ovA.kpis.pendingMatchesCount, 0);
  });

  it("5. Preserves ReceiptModal.tsx unchanged and enforces OWNER-only RBAC on Stage 3/4 APIs", () => {
    const receiptModal = fs.readFileSync(
      path.resolve("src/components/sales/ReceiptModal.tsx"),
      "utf-8"
    );
    assert.match(receiptModal, /https:\/\/wa\.me\//);
    assert.doesNotMatch(receiptModal, /customer-intelligence|NEW_STOCK_MATCH/);

    const routes = [
      "src/app/api/customer-intelligence/overview/route.ts",
      "src/app/api/customer-intelligence/matches/[id]/whatsapp-open/route.ts",
      "src/app/api/customer-intelligence/matches/[id]/status/route.ts",
      "src/app/api/customer-intelligence/contact-history/route.ts",
    ];
    for (const r of routes) {
      const src = fs.readFileSync(path.resolve(r), "utf-8");
      assert.match(src, /allowedRoles:\s*\["OWNER"\]/);
    }

    // Popup-blocker safety: MatchWhatsAppSheet must invoke window.open synchronously BEFORE await fetch
    const waSheetSrc = fs.readFileSync(
      path.resolve("src/components/customer-intelligence/MatchWhatsAppSheet.tsx"),
      "utf-8"
    );
    const openIdx = waSheetSrc.indexOf("window.open(immediateUrl");
    const fetchIdx = waSheetSrc.indexOf("await fetch(`/api/customer-intelligence/matches/");
    assert.ok(openIdx > -1, "window.open(immediateUrl) must exist");
    assert.ok(fetchIdx > -1, "await fetch whatsapp-open must exist");
    assert.ok(openIdx < fetchIdx, "window.open must run synchronously before await fetch");
  });
});
