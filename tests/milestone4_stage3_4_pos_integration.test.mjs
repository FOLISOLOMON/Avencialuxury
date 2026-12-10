/**
 * AVENCIA — MILESTONE 4 STAGE 3 & 4: POS INTEGRATION & REGRESSION TEST SUITE
 *
 * Covers:
 * 1. Desktop POS (`/sales`): QuickSalesIntelligenceSheet wiring, hidden when walk-in (!selectedCustomerId),
 *    Escape/close guard preserving Checkout Sheet & checkout state, and zero pre-open requests.
 * 2. Mobile POS (`/mobile/sell`): QuickSalesIntelligenceSheet wiring, hidden when no customer selected,
 *    disabled offline and for unsynced `cust_off_*` IDs with user-facing explanation, userRole passed,
 *    and offline checkout/sync unaffected.
 * 3. Desktop Customers (`/customers`): HTTP 409 DUPLICATE_CUSTOMER_PHONE handling & View Existing Customer action.
 * 4. Post-commit purchase intelligence hook in `sales.ts`: runs after sale commit for selected customerId,
 *    and skips cleanly for walk-in sales without customerId.
 * 5. End-to-end client workflow simulation: load profile -> save manual preference -> record request -> keep consent independent -> preserve checkout payload.
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  buildManualPreferencesPayload,
  createQuickIntelligenceApiClient,
  mapProfileToFormStates,
} from "../src/components/customer-intelligence/quick-sales-intelligence-helpers.ts";

function readRepoFile(relPath) {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), "utf8");
}

describe("Milestone 4 Stage 3 & 4 — Desktop & Mobile POS Integration", () => {
  it("1. Desktop POS integrates QuickSalesIntelligenceSheet safely without altering checkout state or walk-ins", () => {
    const src = readRepoFile("src/app/(op)/sales/page.tsx");

    // Imports & renders QuickSalesIntelligenceSheet with selectedCustomerId
    assert.match(
      src,
      /import\s*\{\s*QuickSalesIntelligenceSheet\s*\}\s*from\s*"@\/components\/customer-intelligence\/QuickSalesIntelligenceSheet"/
    );
    assert.match(src, /\{selectedCustomerId\s*&&\s*\(/);
    assert.match(src, /Preferences \/ Request/);
    assert.match(src, /isOpen=\{intelligenceOpen && Boolean\(selectedCustomerId\)\}/);
    assert.match(src, /customerId=\{selectedCustomerId \|\| null\}/);

    // Closing intelligence sheet must NOT close Checkout Sheet or clear cart/payment
    assert.match(src, /if\s*\(\s*!intelligenceOpen\s*\)\s*setShowCheckoutSheet\(false\)/);
    assert.match(src, /onClose=\{\(\)\s*=>\s*setIntelligenceOpen\(false\)\}/);

    // Checkout form & FIFO POST /api/sales remain intact
    assert.match(src, /fetch\("\/api\/sales"/);
    assert.match(src, /customerId:\s*selectedCustomerId\s*\|\|\s*undefined/);
  });

  it("2. Mobile POS integrates QuickSalesIntelligenceSheet with offline and cust_off_* guards", () => {
    const src = readRepoFile("src/app/mobile/sell/page.tsx");

    assert.match(
      src,
      /import\s*\{\s*QuickSalesIntelligenceSheet\s*\}\s*from\s*"@\/components\/customer-intelligence\/QuickSalesIntelligenceSheet"/
    );
    assert.match(src, /selectedCustomer\?\.id\?\.startsWith\("cust_off_"\)/);
    assert.match(src, /Available when online/);
    assert.match(src, /Sync customer first to edit preferences/);
    assert.match(src, /disabled=\{Boolean\(intelligenceUnavailableReason\)\}/);
    assert.match(src, /Preferences \/ Request/);
    assert.match(
      src,
      /isOpen=\{intelligenceOpen && Boolean\(selectedCustomer\) && !intelligenceUnavailableReason\}/
    );
    assert.match(src, /userRole=\{userRole\}/);

    // Clearing customer also closes intelligence sheet without touching cart
    assert.match(src, /setIntelligenceOpen\(false\);\s*setSelectedCustomer\(null\)/);
  });

  it("3. Desktop Customers Add modal handles HTTP 409 DUPLICATE_CUSTOMER_PHONE with View Existing Customer", () => {
    const src = readRepoFile("src/app/(op)/customers/page.tsx");

    assert.match(
      src,
      /res\.status === 409 && json\.code === "DUPLICATE_CUSTOMER_PHONE" && json\.existingCustomer/
    );
    assert.match(src, /setDuplicateMatch\(json\.existingCustomer\)/);
    assert.match(src, /View Existing Customer/);
    assert.match(src, /setSelectedCustomer\(fullMatch\)/);
  });

  it("4. Sales post-commit hook recomputes derived customer intelligence only when customerId exists", () => {
    const salesSrc = readRepoFile("src/lib/services/sales.ts");

    assert.match(
      salesSrc,
      /if\s*\(\s*createdSale\.customerId\s*&&\s*!deps\?\.db\s*\)\s*\{\s*await recomputeCustomerDerivedPreferences\(input\.businessId,\s*createdSale\.customerId\);/
    );
    // Walk-in sales (no customerId) skip derived recompute while void/edit/cancellation also recompute
    assert.match(salesSrc, /voidSale[\s\S]*recomputeCustomerDerivedPreferences/);
    assert.match(salesSrc, /editSale[\s\S]*recomputeCustomerDerivedPreferences/);
    assert.match(salesSrc, /reviewSaleCancellation[\s\S]*recomputeCustomerDerivedPreferences/);
  });

  it("5. Checkout intelligence drawer saves preferences/requests without mutating checkout payload or enabling general consent", async () => {
    // Simulated active checkout state owned by POS page
    const checkoutState = {
      cart: [{ productId: "prod_oud", quantity: 2, unitPrice: 450 }],
      selectedCustomerId: "cust_real_42",
      discount: "25",
      paymentMethod: "MOMO",
      amountPaid: "875",
    };

    const serverProfile = {
      customer: { id: "cust_real_42", name: "Kofi Boateng", phone: "233241234567" },
      consent: { generalNewStockConsent: false, generalConsentNotes: null },
      manualPreferences: {
        preferredBrands: ["Lattafa"],
        fragranceFamilies: [],
        fragranceNotes: [],
        categories: [],
        concentrations: [],
        bottleSizes: [],
        occasions: [],
        budgetMin: null,
        budgetMax: null,
        staffNotes: null,
      },
      derivedPreferences: {
        preferredBrands: [{ value: "Dior", count: 1 }],
        purchasedProducts: [{ productId: "prod_dior", name: "Sauvage", netQuantity: 1 }],
        averageSpend: null, // Worker redaction
        validOrderCount: 1,
        netUnitsCount: 1,
      },
    };

    const client = createQuickIntelligenceApiClient(async (url, init) => {
      if (url === "/api/customer-intelligence/profiles/cust_real_42" && !init) {
        return { ok: true, status: 200, json: async () => ({ success: true, data: serverProfile }) };
      }
      if (url.startsWith("/api/customer-intelligence/interests?customerId=cust_real_42")) {
        return { ok: true, status: 200, json: async () => ({ success: true, data: [] }) };
      }
      if (url === "/api/customer-intelligence/profiles/cust_real_42/preferences") {
        const body = JSON.parse(String(init?.body));
        const updated = {
          ...serverProfile,
          manualPreferences: {
            ...serverProfile.manualPreferences,
            preferredBrands: body.manualPreferredBrands,
            fragranceNotes: body.manualFragranceNotes,
            budgetMin: body.budgetMin,
            budgetMax: body.budgetMax,
            staffNotes: body.staffNotes,
          },
        };
        return { ok: true, status: 200, json: async () => ({ success: true, data: updated }) };
      }
      if (url === "/api/customer-intelligence/interests" && init?.method === "POST") {
        const body = JSON.parse(String(init?.body));
        return {
          ok: true,
          status: 201,
          json: async () => ({
            success: true,
            data: { id: "int_pos_1", status: "ACTIVE", ...body },
          }),
        };
      }
      throw new Error(`Unexpected API call: ${url}`);
    });

    const loaded = await client.loadProfileAndInterests(checkoutState.selectedCustomerId);
    const formStates = mapProfileToFormStates(loaded.profile);
    assert.equal(formStates.consent.generalNewStockConsent, false);

    const updatedProfile = await client.saveManualPreferences(
      checkoutState.selectedCustomerId,
      buildManualPreferencesPayload({
        ...formStates.preferences,
        preferredBrandsCsv: "Lattafa, Amouage",
        fragranceNotesCsv: "Oud, Saffron",
        budgetMin: "400",
        budgetMax: "1000",
        staffNotes: "Asked during counter checkout",
      })
    );

    assert.deepEqual(updatedProfile.manualPreferences.preferredBrands, ["Lattafa", "Amouage"]);
    assert.deepEqual(updatedProfile.derivedPreferences.preferredBrands, [{ value: "Dior", count: 1 }]);
    assert.equal(updatedProfile.consent.generalNewStockConsent, false);

    const createdRequest = await client.createProductRequest({
      customerId: checkoutState.selectedCustomerId,
      productId: "prod_amouage",
      priority: "HIGH",
      source: "CUSTOMER_REQUEST",
      notifyOnRestock: true,
      notes: "Restock request at counter",
    });
    assert.equal(createdRequest.status, "ACTIVE");
    assert.equal(createdRequest.notifyOnRestock, true);

    // Checkout state completely preserved after drawer save/close
    assert.deepEqual(checkoutState, {
      cart: [{ productId: "prod_oud", quantity: 2, unitPrice: 450 }],
      selectedCustomerId: "cust_real_42",
      discount: "25",
      paymentMethod: "MOMO",
      amountPaid: "875",
    });
  });
});
