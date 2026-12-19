import { AVENCIA_CONNECT_CONFIG } from "@/lib/connect/config";
import { buildTelHref, buildWhatsAppHref } from "@/lib/connect/contact";

export function getPrimaryStorefrontPhone(): string {
  return AVENCIA_CONNECT_CONFIG.phoneLines[0].localNumber;
}

export function getAllStorefrontPhoneLines() {
  return AVENCIA_CONNECT_CONFIG.phoneLines.map((line) => ({
    ...line,
    telHref: buildTelHref(line.localNumber),
    whatsAppHref: buildWhatsAppHref(
      line.localNumber,
      AVENCIA_CONNECT_CONFIG.defaultWhatsAppMessage
    ),
  }));
}

export function buildGeneralConciergeWhatsAppUrl(customTopic?: string): string {
  const message = customTopic?.trim()
    ? `Hello Avencia! ${customTopic.trim()}`
    : AVENCIA_CONNECT_CONFIG.defaultWhatsAppMessage;
  return buildWhatsAppHref(getPrimaryStorefrontPhone(), message);
}

export function buildProductWhatsAppUrl(params: {
  name: string;
  size?: string | null;
  concentration?: string | null;
  sellingPrice?: number;
  currency?: string;
  availabilityLabel?: string;
  intent?: "enquiry" | "availability" | "delivery";
}): string {
  const descriptor = [params.name, params.size, params.concentration]
    .filter(Boolean)
    .join(" · ");
  const priceText =
    typeof params.sellingPrice === "number"
      ? ` (${params.currency === "GHS" || !params.currency ? "GH₵" : params.currency}${params.sellingPrice.toFixed(2)})`
      : "";

  let message: string;
  if (params.intent === "availability") {
    message = `Hello Avencia! Could you please confirm current availability for ${descriptor}${priceText}?`;
  } else if (params.intent === "delivery") {
    message = `Hello Avencia! I would like to ask about delivery options and timing for ${descriptor}${priceText}.`;
  } else {
    message = `Hello Avencia! I would like to enquire about ${descriptor}${priceText}.`;
  }

  return buildWhatsAppHref(getPrimaryStorefrontPhone(), message);
}

export function buildOrderWhatsAppUrl(params: {
  orderReference: string;
  customerName?: string;
  subtotal?: number;
  orderTotal?: number;
  promoCodeApplied?: string | null;
  referralCodeApplied?: string | null;
  discountAmount?: number;
  giftWrapRequested?: boolean;
  giftWrapFee?: number;
  giftMessage?: string | null;
  deliveryZone?: string | null;
  freeDeliveryQualified?: boolean;
  currency?: string;
  itemNames?: string[];
}): string {
  const curr = params.currency === "GHS" || !params.currency ? "GH₵" : params.currency;
  const effectiveTotal =
    typeof params.orderTotal === "number" ? params.orderTotal : params.subtotal;
  const appliedCode = params.promoCodeApplied || params.referralCodeApplied;
  const discPart =
    appliedCode && typeof params.discountAmount === "number" && params.discountAmount > 0
      ? ` Code ${appliedCode} (-${curr}${params.discountAmount.toFixed(2)}).`
      : "";
  const totalPart =
    typeof effectiveTotal === "number" ? ` Total: ${curr}${effectiveTotal.toFixed(2)}.` : "";
  const giftMsgPart =
    params.giftWrapRequested && params.giftMessage?.trim()
      ? ` Gift Message: "${params.giftMessage.trim()}".`
      : "";
  const giftPart =
    params.giftWrapRequested && typeof params.giftWrapFee === "number"
      ? ` Luxury Gift Wrap included (+${curr}${params.giftWrapFee.toFixed(2)}).${giftMsgPart}`
      : "";
  const zonePart = params.deliveryZone?.trim() ? ` Zone: ${params.deliveryZone.trim()}.` : "";
  const freeDelPart = params.freeDeliveryQualified ? " Free Delivery Qualified." : "";
  const itemsPart =
    params.itemNames && params.itemNames.length > 0
      ? ` Items: ${params.itemNames.slice(0, 4).join(", ")}${params.itemNames.length > 4 ? "..." : ""}.`
      : "";
  const namePart = params.customerName ? ` Name: ${params.customerName}.` : "";

  const message = `Hello Avencia! I have submitted Order Request ${params.orderReference}.${namePart}${itemsPart}${zonePart}${discPart}${giftPart}${freeDelPart}${totalPart} Please let me know once availability and delivery are confirmed.`;
  return buildWhatsAppHref(getPrimaryStorefrontPhone(), message);
}

export function buildCustomerOrderContactWhatsAppUrl(params: {
  customerPhone: string;
  customerName: string;
  orderReference: string;
  subtotal: number;
  currency?: string;
}): string | null {
  try {
    const curr = params.currency === "GHS" || !params.currency ? "GH₵" : params.currency;
    const msg = `Hello ${params.customerName}, this is Avencia Luxury regarding your order request ${params.orderReference} (${curr}${params.subtotal.toFixed(2)}).`;
    return buildWhatsAppHref(params.customerPhone, msg);
  } catch {
    return null;
  }
}

export function buildFinderWhatsAppUrl(summary: {
  vibes?: string[];
  occasions?: string[];
  budgetMax?: number | null;
  topMatchName?: string | null;
}): string {
  const parts: string[] = ["Hello Avencia! I used your Fragrance Finder"];
  if (summary.vibes && summary.vibes.length > 0) {
    parts.push(`and I'm drawn to ${summary.vibes.join(", ")} scents`);
  }
  if (summary.occasions && summary.occasions.length > 0) {
    parts.push(`for ${summary.occasions.join(", ")}`);
  }
  if (summary.budgetMax && summary.budgetMax > 0) {
    parts.push(`within a budget around GH₵${summary.budgetMax}`);
  }
  if (summary.topMatchName) {
    parts.push(`— I noticed ${summary.topMatchName} as a match`);
  }
  return buildWhatsAppHref(
    getPrimaryStorefrontPhone(),
    `${parts.join(" ")}. Could you share a personal recommendation?`
  );
}
