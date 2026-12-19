export const MAX_GIFT_MESSAGE_LENGTH = 300;

export interface StorefrontIncentivesConfig {
  freeDeliveryEnabled: boolean;
  freeDeliveryMinAmount: number | null;
  freeDeliveryCurrency: string | null;
  freeDeliveryEligibleZones: string[];
  giftWrapEnabled: boolean;
  giftWrapPrice: number | null;
  businessCurrency?: string | null;
}

export interface PublicStorefrontIncentivesDTO {
  freeDelivery: {
    active: boolean;
    minAmount: number | null;
    currency: string | null;
    eligibleZones: string[];
  };
  giftWrap: {
    active: boolean;
    price: number | null;
    currency: string;
  };
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function normalizeZoneList(zones?: string[] | null): string[] {
  if (!Array.isArray(zones)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of zones) {
    if (typeof raw !== "string") continue;
    const trimmed = raw.trim().replace(/\s+/g, " ");
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(trimmed);
  }
  return out;
}

export function isFreeDeliveryActive(config: StorefrontIncentivesConfig): boolean {
  if (config.freeDeliveryEnabled !== true) return false;
  if (
    typeof config.freeDeliveryMinAmount !== "number" ||
    !Number.isFinite(config.freeDeliveryMinAmount) ||
    config.freeDeliveryMinAmount <= 0
  ) {
    return false;
  }
  if (!config.freeDeliveryCurrency || !config.freeDeliveryCurrency.trim()) {
    return false;
  }
  if (normalizeZoneList(config.freeDeliveryEligibleZones).length === 0) {
    return false;
  }
  return true;
}

export function isGiftWrapActive(config: StorefrontIncentivesConfig): boolean {
  if (config.giftWrapEnabled !== true) return false;
  if (
    typeof config.giftWrapPrice !== "number" ||
    !Number.isFinite(config.giftWrapPrice) ||
    config.giftWrapPrice <= 0
  ) {
    return false;
  }
  return true;
}

export function toPublicStorefrontIncentivesDTO(
  config: StorefrontIncentivesConfig
): PublicStorefrontIncentivesDTO {
  const freeActive = isFreeDeliveryActive(config);
  const giftActive = isGiftWrapActive(config);
  const cleanZones = normalizeZoneList(config.freeDeliveryEligibleZones);

  return {
    freeDelivery: {
      active: freeActive,
      minAmount: freeActive ? round2(config.freeDeliveryMinAmount!) : null,
      currency: freeActive ? config.freeDeliveryCurrency!.trim() : null,
      eligibleZones: freeActive ? cleanZones : [],
    },
    giftWrap: {
      active: giftActive,
      price: giftActive ? round2(config.giftWrapPrice!) : null,
      currency: (config.businessCurrency || config.freeDeliveryCurrency || "GHS").trim(),
    },
  };
}

export function isDeliveryZoneEligible(
  zone: string | null | undefined,
  eligibleZones: string[]
): boolean {
  const cleanZone = (zone || "").trim().toLowerCase();
  if (!cleanZone) return false;
  return normalizeZoneList(eligibleZones).some((z) => z.toLowerCase() === cleanZone);
}

export interface FreeDeliveryEvaluation {
  active: boolean;
  threshold: number | null;
  currency: string | null;
  qualifyingSubtotal: number;
  remainingAmount: number;
  progressPercent: number;
  amountQualified: boolean;
  zoneSelected: string | null;
  zoneEligible: boolean;
  qualified: boolean;
  eligibleZones: string[];
}

/**
 * Evaluates free-delivery qualification strictly from eligible merchandise subtotal
 * (subtotal minus discounts). Gift wrapping charges NEVER count toward the threshold.
 */
export function evaluateFreeDeliveryProgress(params: {
  config: StorefrontIncentivesConfig;
  merchandiseSubtotal: number;
  discount?: number;
  deliveryZone?: string | null;
}): FreeDeliveryEvaluation {
  const active = isFreeDeliveryActive(params.config);
  const cleanZones = normalizeZoneList(params.config.freeDeliveryEligibleZones);
  const cleanSubtotal = Math.max(
    0,
    round2((Number(params.merchandiseSubtotal) || 0) - Math.max(0, Number(params.discount) || 0))
  );
  const zoneSelected = params.deliveryZone?.trim() || null;

  if (!active) {
    return {
      active: false,
      threshold: null,
      currency: null,
      qualifyingSubtotal: cleanSubtotal,
      remainingAmount: 0,
      progressPercent: 0,
      amountQualified: false,
      zoneSelected,
      zoneEligible: false,
      qualified: false,
      eligibleZones: [],
    };
  }

  const threshold = round2(params.config.freeDeliveryMinAmount!);
  const currency = params.config.freeDeliveryCurrency!.trim();
  const remainingAmount = Math.max(0, round2(threshold - cleanSubtotal));
  const amountQualified = cleanSubtotal >= threshold;
  const progressPercent =
    threshold > 0 ? Math.min(100, Math.round((cleanSubtotal / threshold) * 100)) : 0;
  const zoneEligible = isDeliveryZoneEligible(zoneSelected, cleanZones);

  return {
    active: true,
    threshold,
    currency,
    qualifyingSubtotal: cleanSubtotal,
    remainingAmount,
    progressPercent,
    amountQualified,
    zoneSelected,
    zoneEligible,
    qualified: amountQualified && zoneEligible,
    eligibleZones: cleanZones,
  };
}

export function sanitizeGiftMessage(raw?: string | null): string | null {
  if (typeof raw !== "string") return null;
  const cleaned = raw
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .trim();
  if (!cleaned) return null;
  if (cleaned.length > MAX_GIFT_MESSAGE_LENGTH) {
    throw new Error(
      `Gift message cannot exceed ${MAX_GIFT_MESSAGE_LENGTH} characters.`
    );
  }
  return cleaned;
}

export function evaluateGiftWrapSelection(params: {
  config: StorefrontIncentivesConfig;
  requested?: boolean;
  message?: string | null;
}): { requested: boolean; fee: number; message: string | null } {
  if (!params.requested) {
    return { requested: false, fee: 0, message: null };
  }

  if (!isGiftWrapActive(params.config)) {
    throw new Error(
      "GIFT_WRAP_UNAVAILABLE: Luxury gift wrapping is currently unavailable."
    );
  }

  return {
    requested: true,
    fee: round2(params.config.giftWrapPrice!),
    message: sanitizeGiftMessage(params.message),
  };
}

export function computeOrderPricingSummary(params: {
  merchandiseSubtotal: number;
  discount?: number;
  giftWrapFee?: number;
}): {
  subtotal: number;
  discount: number;
  giftWrapFee: number;
  orderTotal: number;
} {
  const subtotal = Math.max(0, round2(Number(params.merchandiseSubtotal) || 0));
  const discount = Math.min(subtotal, Math.max(0, round2(Number(params.discount) || 0)));
  const giftWrapFee = Math.max(0, round2(Number(params.giftWrapFee) || 0));
  const orderTotal = Math.max(0, round2(subtotal - discount + giftWrapFee));
  return { subtotal, discount, giftWrapFee, orderTotal };
}

/**
 * Validates CEO storefront incentive configuration updates without inventing defaults.
 * Enabling either promotion requires all its financial/zone parameters to be explicitly configured.
 */
export function validateStorefrontIncentivesUpdate(input: {
  freeDeliveryEnabled?: boolean;
  freeDeliveryMinAmount?: number | null;
  freeDeliveryCurrency?: string | null;
  freeDeliveryEligibleZones?: string[];
  giftWrapEnabled?: boolean;
  giftWrapPrice?: number | null;
}): StorefrontIncentivesConfig {
  const freeDeliveryEnabled = Boolean(input.freeDeliveryEnabled);
  const freeDeliveryMinAmount =
    input.freeDeliveryMinAmount !== undefined &&
    input.freeDeliveryMinAmount !== null &&
    String(input.freeDeliveryMinAmount).trim() !== ""
      ? round2(Number(input.freeDeliveryMinAmount))
      : null;
  const freeDeliveryCurrency = input.freeDeliveryCurrency?.trim() || null;
  const freeDeliveryEligibleZones = normalizeZoneList(input.freeDeliveryEligibleZones);

  if (freeDeliveryMinAmount !== null && (!Number.isFinite(freeDeliveryMinAmount) || freeDeliveryMinAmount <= 0)) {
    throw new Error("Free-delivery minimum qualifying amount must be greater than zero.");
  }

  if (freeDeliveryEnabled) {
    if (freeDeliveryMinAmount === null || freeDeliveryMinAmount <= 0) {
      throw new Error(
        "Please enter a valid positive minimum qualifying amount before activating free delivery."
      );
    }
    if (!freeDeliveryCurrency) {
      throw new Error("Please select or enter a currency before activating free delivery.");
    }
    if (freeDeliveryEligibleZones.length === 0) {
      throw new Error(
        "Please enter at least one eligible delivery area or zone before activating free delivery."
      );
    }
  }

  const giftWrapEnabled = Boolean(input.giftWrapEnabled);
  const giftWrapPrice =
    input.giftWrapPrice !== undefined &&
    input.giftWrapPrice !== null &&
    String(input.giftWrapPrice).trim() !== ""
      ? round2(Number(input.giftWrapPrice))
      : null;

  if (giftWrapPrice !== null && (!Number.isFinite(giftWrapPrice) || giftWrapPrice <= 0)) {
    throw new Error("Gift-wrapping price must be greater than zero.");
  }

  if (giftWrapEnabled && (giftWrapPrice === null || giftWrapPrice <= 0)) {
    throw new Error(
      "Please enter a valid positive gift-wrapping price before enabling gift wrapping."
    );
  }

  return {
    freeDeliveryEnabled,
    freeDeliveryMinAmount,
    freeDeliveryCurrency,
    freeDeliveryEligibleZones,
    giftWrapEnabled,
    giftWrapPrice,
  };
}
