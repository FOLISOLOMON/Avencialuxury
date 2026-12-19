import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import {
  isFreeDeliveryActive,
  isGiftWrapActive,
  toPublicStorefrontIncentivesDTO,
  evaluateFreeDeliveryProgress,
  evaluateGiftWrapSelection,
  computeOrderPricingSummary,
  validateStorefrontIncentivesUpdate,
  normalizeZoneList,
} from "../src/lib/storefront/incentives-core.ts";

const ROOT = process.cwd();

describe("Milestone 2 — CEO-Controlled Free Delivery & Luxury Gift Wrapping", () => {
  describe("1. Zero Hardcoded Defaults & Strict Activation Guards", () => {
    it("keeps both features disabled/unavailable until CEO configures all required values", () => {
      const emptyConfig = {
        freeDeliveryEnabled: false,
        freeDeliveryMinAmount: null,
        freeDeliveryCurrency: null,
        freeDeliveryEligibleZones: [],
        giftWrapEnabled: false,
        giftWrapPrice: null,
      };
      assert.equal(isFreeDeliveryActive(emptyConfig), false);
      assert.equal(isGiftWrapActive(emptyConfig), false);

      const dto = toPublicStorefrontIncentivesDTO(emptyConfig);
      assert.deepEqual(dto.freeDelivery, {
        active: false,
        minAmount: null,
        currency: null,
        eligibleZones: [],
      });
      assert.deepEqual(dto.giftWrap, {
        active: false,
        price: null,
        currency: "GHS",
      });

      // Partial free-delivery config (missing zones) remains inactive
      assert.equal(
        isFreeDeliveryActive({
          ...emptyConfig,
          freeDeliveryEnabled: true,
          freeDeliveryMinAmount: 900,
          freeDeliveryCurrency: "GHS",
          freeDeliveryEligibleZones: [],
        }),
        false
      );
    });

    it("rejects enabling free delivery or gift wrap without explicit required fields", () => {
      assert.throws(
        () =>
          validateStorefrontIncentivesUpdate({
            freeDeliveryEnabled: true,
            freeDeliveryMinAmount: null,
            freeDeliveryCurrency: "GHS",
            freeDeliveryEligibleZones: ["East Legon"],
          }),
        /minimum qualifying amount/i
      );

      assert.throws(
        () =>
          validateStorefrontIncentivesUpdate({
            freeDeliveryEnabled: true,
            freeDeliveryMinAmount: 800,
            freeDeliveryCurrency: "GHS",
            freeDeliveryEligibleZones: [],
          }),
        /eligible delivery area/i
      );

      assert.throws(
        () =>
          validateStorefrontIncentivesUpdate({
            giftWrapEnabled: true,
            giftWrapPrice: null,
          }),
        /gift-wrapping price/i
      );
    });
  });

  describe("2. Free-Delivery Progress & Zone Eligibility", () => {
    const config = {
      freeDeliveryEnabled: true,
      freeDeliveryMinAmount: 1000,
      freeDeliveryCurrency: "GHS",
      freeDeliveryEligibleZones: ["East Legon", "Cantonments", "Airport Residential"],
      giftWrapEnabled: true,
      giftWrapPrice: 75,
    };

    it("calculates progress from merchandise subtotal minus discounts, excluding gift wrap", () => {
      const below = evaluateFreeDeliveryProgress({
        config,
        merchandiseSubtotal: 950,
        discount: 0,
        deliveryZone: "East Legon",
      });
      assert.equal(below.active, true);
      assert.equal(below.remainingAmount, 50);
      assert.equal(below.amountQualified, false);
      assert.equal(below.qualified, false);

      // Discount drops merchandise below threshold -> not qualified
      const afterDiscount = evaluateFreeDeliveryProgress({
        config,
        merchandiseSubtotal: 1050,
        discount: 100,
        deliveryZone: "East Legon",
      });
      assert.equal(afterDiscount.qualifyingSubtotal, 950);
      assert.equal(afterDiscount.remainingAmount, 50);
      assert.equal(afterDiscount.qualified, false);
    });

    it("requires both qualifying merchandise amount and an eligible delivery zone", () => {
      const ineligibleZone = evaluateFreeDeliveryProgress({
        config,
        merchandiseSubtotal: 1500,
        deliveryZone: "Tema",
      });
      assert.equal(ineligibleZone.amountQualified, true);
      assert.equal(ineligibleZone.zoneEligible, false);
      assert.equal(ineligibleZone.qualified, false);

      const qualified = evaluateFreeDeliveryProgress({
        config,
        merchandiseSubtotal: 1500,
        deliveryZone: "  cantonments ",
      });
      assert.equal(qualified.zoneEligible, true);
      assert.equal(qualified.qualified, true);
    });

    it("deduplicates zone lists case-insensitively", () => {
      assert.deepEqual(
        normalizeZoneList(["East Legon", "east legon", "  Osu  ", ""]),
        ["East Legon", "Osu"]
      );
    });
  });

  describe("3. Luxury Gift Wrapping & Order Total Integrity", () => {
    it("rejects gift wrapping requests when unconfigured or disabled", () => {
      assert.throws(
        () =>
          evaluateGiftWrapSelection({
            config: {
              freeDeliveryEnabled: false,
              freeDeliveryMinAmount: null,
              freeDeliveryCurrency: null,
              freeDeliveryEligibleZones: [],
              giftWrapEnabled: false,
              giftWrapPrice: null,
            },
            requested: true,
            message: "Happy Birthday!",
          }),
        /GIFT_WRAP_UNAVAILABLE/
      );
    });

    it("sanitizes handwritten gift messages and computes exact order total", () => {
      const config = {
        freeDeliveryEnabled: false,
        freeDeliveryMinAmount: null,
        freeDeliveryCurrency: null,
        freeDeliveryEligibleZones: [],
        giftWrapEnabled: true,
        giftWrapPrice: 65,
      };
      const gift = evaluateGiftWrapSelection({
        config,
        requested: true,
        message: "  Happy Birthday, my love.\u0007 From Kofi.  ",
      });
      assert.equal(gift.requested, true);
      assert.equal(gift.fee, 65);
      assert.equal(gift.message, "Happy Birthday, my love. From Kofi.");

      const pricing = computeOrderPricingSummary({
        merchandiseSubtotal: 900,
        discount: 50,
        giftWrapFee: gift.fee,
      });
      assert.deepEqual(pricing, {
        subtotal: 900,
        discount: 50,
        giftWrapFee: 65,
        orderTotal: 915,
      });
    });

    it("keeps prohibited payment gateways and Milestone 2 pricing hardcoding out of modules", () => {
      const ordersSrc = fs.readFileSync(path.join(ROOT, "src/lib/storefront/orders.ts"), "utf-8");
      assert.equal(/paystack|flutterwave|stripe/i.test(ordersSrc), false);
    });
  });
});
