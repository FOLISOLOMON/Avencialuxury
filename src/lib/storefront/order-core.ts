import crypto from "crypto";
import type {
  CartClientItemInput,
  OnlineOrderStatusType,
  PublicStorefrontProduct,
  ValidatedCartLineItem,
  ValidatedCartResult,
} from "./types";

export const ALLOWED_ORDER_TRANSITIONS: Record<OnlineOrderStatusType, OnlineOrderStatusType[]> = {
  AWAITING_REVIEW: ["CONFIRMED", "PROCESSING", "READY_FOR_DELIVERY", "AWAITING_PAYMENT", "REJECTED", "CANCELLED"],
  CONFIRMED: ["PROCESSING", "READY_FOR_DELIVERY", "AWAITING_PAYMENT", "PARTIALLY_PAID", "PAID", "COMPLETED", "CANCELLED"],
  PROCESSING: ["READY_FOR_DELIVERY", "AWAITING_PAYMENT", "PARTIALLY_PAID", "PAID", "COMPLETED", "CANCELLED"],
  READY_FOR_DELIVERY: ["AWAITING_PAYMENT", "PARTIALLY_PAID", "PAID", "COMPLETED", "CANCELLED"],
  AWAITING_PAYMENT: ["PARTIALLY_PAID", "PAID", "PROCESSING", "READY_FOR_DELIVERY", "COMPLETED", "CANCELLED"],
  PARTIALLY_PAID: ["PAID", "PROCESSING", "READY_FOR_DELIVERY", "COMPLETED", "CANCELLED"],
  PAID: ["PROCESSING", "READY_FOR_DELIVERY", "COMPLETED", "CANCELLED"],
  COMPLETED: [],
  CANCELLED: [],
  REJECTED: [],
};

export function isValidOrderStatusTransition(
  current: OnlineOrderStatusType,
  next: OnlineOrderStatusType
): boolean {
  if (current === next) return true;
  return (ALLOWED_ORDER_TRANSITIONS[current] || []).includes(next);
}

export function canConvertOrderToSale(order: {
  status: OnlineOrderStatusType;
  convertedSaleId?: string | null;
}): { allowed: boolean; reason?: string } {
  if (order.convertedSaleId) {
    return { allowed: false, reason: "This online order has already been converted to a sale." };
  }
  const convertibleStatuses: OnlineOrderStatusType[] = [
    "CONFIRMED",
    "AWAITING_PAYMENT",
    "PARTIALLY_PAID",
    "PAID",
    "PROCESSING",
    "READY_FOR_DELIVERY",
    "COMPLETED",
  ];
  if (!convertibleStatuses.includes(order.status)) {
    return {
      allowed: false,
      reason: `Order must be confirmed before converting to a sale (current status: ${order.status}).`,
    };
  }
  return { allowed: true };
}

export function generateOrderReference(date = new Date()): string {
  const yyyy = date.getUTCFullYear();
  const mm = String(date.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(date.getUTCDate()).padStart(2, "0");
  const suffix = crypto.randomBytes(16).toString("hex").toUpperCase();
  return `AV-ORD-${yyyy}${mm}${dd}-${suffix}`;
}

/**
 * Checks whether an existing CRM customer name and a guest-submitted name are compatible
 * enough to safely reuse the same Customer record without accidentally merging two people
 * who happen to share or mistype a phone number.
 */
export function areCustomerNamesCompatible(
  existingName: string | null | undefined,
  submittedName: string | null | undefined
): boolean {
  const cleanTokens = (val?: string | null) =>
    String(val || "")
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, " ")
      .split(/\s+/)
      .filter((t) => t.length >= 2);

  const existingTokens = cleanTokens(existingName);
  const submittedTokens = cleanTokens(submittedName);
  if (existingTokens.length === 0 || submittedTokens.length === 0) return false;

  const existingSet = new Set(existingTokens);
  return submittedTokens.some((token) => existingSet.has(token));
}

export function consolidateCartItems(
  rawItems: CartClientItemInput[]
): CartClientItemInput[] {
  const byProduct = new Map<string, number>();
  for (const item of rawItems) {
    const productId = typeof item.productId === "string" ? item.productId.trim() : "";
    if (!productId) continue;
    const qty = Number(item.quantity);
    if (!Number.isInteger(qty) || qty <= 0) {
      throw new Error(`Invalid quantity for product ${productId}`);
    }
    byProduct.set(productId, (byProduct.get(productId) || 0) + qty);
  }
  return Array.from(byProduct.entries()).map(([productId, quantity]) => ({
    productId,
    quantity,
  }));
}

/**
 * Authoritatively validates requested cart items against server catalog products.
 * Never trusts client prices or totals.
 */
export function validateAndPriceCart(
  rawItems: CartClientItemInput[],
  catalogById: Map<string, PublicStorefrontProduct>,
  currency = "GHS"
): ValidatedCartResult {
  const consolidated = consolidateCartItems(rawItems);
  const validatedItems: ValidatedCartLineItem[] = [];
  const issues: string[] = [];
  let subtotal = 0;

  for (const req of consolidated) {
    const product = catalogById.get(req.productId);
    if (!product) {
      issues.push(`A requested product (${req.productId}) is no longer available.`);
      validatedItems.push({
        productId: req.productId,
        slug: req.productId,
        name: "Unavailable Fragrance",
        brand: null,
        size: null,
        concentration: null,
        imageUrl: null,
        requestedQuantity: req.quantity,
        acceptedQuantity: 0,
        unitPrice: 0,
        lineTotal: 0,
        availableQuantity: 0,
        availabilityStatus: "OUT_OF_STOCK",
        issue: "This fragrance is currently unavailable.",
      });
      continue;
    }

    if (product.availableQuantity <= 0) {
      const issue = `${product.name} is currently out of stock.`;
      issues.push(issue);
      validatedItems.push({
        productId: product.id,
        slug: product.slug,
        name: product.name,
        brand: product.brand,
        size: product.size,
        concentration: product.concentration,
        imageUrl: product.imageUrl,
        requestedQuantity: req.quantity,
        acceptedQuantity: 0,
        unitPrice: product.sellingPrice,
        lineTotal: 0,
        availableQuantity: 0,
        availabilityStatus: "OUT_OF_STOCK",
        issue,
      });
      continue;
    }

    const acceptedQuantity = Math.min(req.quantity, product.availableQuantity);
    let issue: string | null = null;
    if (req.quantity > product.availableQuantity) {
      issue = `Only ${product.availableQuantity} unit${product.availableQuantity === 1 ? "" : "s"} of ${product.name} currently in stock.`;
      issues.push(issue);
    }

    const lineTotal = Math.round(product.sellingPrice * acceptedQuantity * 100) / 100;
    subtotal = Math.round((subtotal + lineTotal) * 100) / 100;

    validatedItems.push({
      productId: product.id,
      slug: product.slug,
      name: product.name,
      brand: product.brand,
      size: product.size,
      concentration: product.concentration,
      imageUrl: product.imageUrl,
      requestedQuantity: req.quantity,
      acceptedQuantity,
      unitPrice: product.sellingPrice,
      lineTotal,
      availableQuantity: product.availableQuantity,
      availabilityStatus: product.availabilityStatus,
      issue,
    });
  }

  return {
    items: validatedItems,
    subtotal,
    currency,
    hasIssues: issues.length > 0,
    issues,
  };
}
