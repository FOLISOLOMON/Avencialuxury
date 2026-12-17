/**
 * WhatsApp Integration & Storefront Link Utilities
 * Generates properly formatted, UTF-8 encoded wa.me click-to-chat deep links
 * using staff-initiated manual handoff (never automated bulk sending).
 */

const DEFAULT_STOREFRONT_ORIGIN = "https://avencialuxury.vercel.app";

function resolveSafeStorefrontOrigin(rawUrl?: string | null): string {
  const trimmed = typeof rawUrl === "string" ? rawUrl.trim() : "";
  if (!trimmed) return DEFAULT_STOREFRONT_ORIGIN;

  try {
    const parsed = new URL(trimmed);
    if (parsed.username || parsed.password) return DEFAULT_STOREFRONT_ORIGIN;
    const isProd = process.env.NODE_ENV === "production";
    const isHttps = parsed.protocol === "https:";
    const isLocalHttp =
      !isProd &&
      parsed.protocol === "http:" &&
      (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1");

    if (!isHttps && !isLocalHttp) return DEFAULT_STOREFRONT_ORIGIN;
    return parsed.origin.replace(/\/+$/, "");
  } catch {
    return DEFAULT_STOREFRONT_ORIGIN;
  }
}

function getConfiguredStoreHomeUrl(storeUrl?: string | null): string {
  if (storeUrl?.trim()) {
    try {
      const parsed = new URL(storeUrl.trim());
      if (parsed.protocol === "https:" || parsed.protocol === "http:") {
        return storeUrl.trim().replace(/\/+$/, "");
      }
    } catch {
      // fall through to env-based origin
    }
  }
  const configured =
    process.env.NEXT_PUBLIC_STORE_URL || process.env.STORE_URL || null;
  return `${resolveSafeStorefrontOrigin(configured)}/store`;
}

function buildEligibleProductPdpUrl(product: {
  id?: string | null;
  name?: string | null;
  isActive?: boolean | null;
  sellingPrice?: number | string | null;
}): string | null {
  const id = typeof product.id === "string" ? product.id.trim() : "";
  if (!id || product.isActive === false) return null;

  if (product.sellingPrice !== undefined && product.sellingPrice !== null) {
    const price = Number(product.sellingPrice);
    if (!Number.isFinite(price) || price <= 0) return null;
  }

  const slugBase =
    (product.name || "fragrance")
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "fragrance";

  const configured =
    process.env.NEXT_PUBLIC_STORE_URL || process.env.STORE_URL || null;
  const origin = resolveSafeStorefrontOrigin(configured);
  return `${origin}/shop/${slugBase}--${id}`;
}

function buildWaUrl(phone: string, text: string): string {
  const encoded = encodeURIComponent(text);
  return phone ? `https://wa.me/${phone}?text=${encoded}` : `https://wa.me/?text=${encoded}`;
}

/**
 * Normalizes a Ghana or international phone number to digits-only wa.me format (e.g. 233554663443).
 * Handles 055..., +23355..., 23355..., malformed 233055..., and rejects invalid numbers (< 9 digits).
 */
export function cleanPhoneForWhatsApp(phone?: string | null): string {
  if (!phone) return "";
  const trimmed = phone.trim();
  if (!trimmed) return "";

  const hasLeadingPlus = trimmed.startsWith("+");
  const digits = trimmed.replace(/[^0-9]/g, "");
  if (digits.length < 9) return "";

  // Starts with 233: strip any erroneous 0s right after 233
  if (digits.startsWith("233")) {
    const rest = digits.slice(3).replace(/^0+/, "");
    return rest.length >= 9 ? `233${rest}` : "";
  }

  // Explicit non-233 international prefix (+44..., +1...)
  if (hasLeadingPlus) {
    return digits;
  }

  // Local Ghana 0XX... format
  if (digits.startsWith("0")) {
    const rest = digits.replace(/^0+/, "");
    return rest.length >= 9 ? `233${rest}` : "";
  }

  // 9-digit local Ghana number without leading zero
  if (digits.length === 9) {
    return `233${digits}`;
  }

  return `233${digits}`;
}

/**
 * Builds a friendly payment reminder message for a customer with outstanding debt.
 * Intentionally keeps debt collection strictly transactional (no promotional links).
 */
export function getDebtReminderWhatsAppUrl(customer: {
  name: string;
  phone?: string | null;
  totalDebt?: number;
}): string {
  const phone = cleanPhoneForWhatsApp(customer.phone);
  const debt = (customer.totalDebt || 0).toFixed(2);
  const name = customer.name.trim();

  const message =
    `Hello ${name}! 👋\n\n` +
    `This is a gentle payment reminder from *Avencia Luxury* regarding your account balance.\n\n` +
    `📌 *Account Summary*:\n` +
    `• Customer: ${name}\n` +
    `• Outstanding Balance: GH₵ ${debt}\n\n` +
    `Kindly let us know when you would like to settle or make a partial payment. Thank you for choosing Avencia Luxury! 🙏✨`;

  return buildWaUrl(phone, message);
}

/**
 * Builds a warm, personal 1-to-1 appreciation & online store introduction for an existing customer.
 */
export function getCustomerGreetingWhatsAppUrl(customer: {
  name: string;
  phone?: string | null;
  storeUrl?: string | null;
}): string {
  const phone = cleanPhoneForWhatsApp(customer.phone);
  const name = customer.name.trim();
  const storeHomeUrl = getConfiguredStoreHomeUrl(customer.storeUrl);

  const message =
    `Hello ${name}! 👋\n\n` +
    `Thank you for choosing *Avencia Luxury*. We truly appreciate your support and hope you are enjoying your signature scents! ✨\n\n` +
    `You can also browse available perfumes and request bottles anytime on our online store:\n${storeHomeUrl}\n\n` +
    `_Avencia Luxury — A Scent Worth Remembering._`;

  return buildWaUrl(phone, message);
}

/**
 * Builds a reusable 1-to-1 online store introduction message for an existing customer.
 */
export function getStoreIntroductionWhatsAppUrl(customer: {
  name?: string | null;
  phone?: string | null;
  storeUrl?: string | null;
}): string {
  const phone = cleanPhoneForWhatsApp(customer.phone);
  const name = customer.name?.trim();
  const greeting = name ? `Hello ${name}! ✨` : `Hello! ✨`;
  const storeHomeUrl = getConfiguredStoreHomeUrl(customer.storeUrl);

  const message =
    `${greeting}\n\n` +
    `We are delighted to share our *Avencia Luxury* online storefront, where you can explore our curated perfume collection, check live boutique availability, and request your next bottle anytime:\n${storeHomeUrl}\n\n` +
    `Feel free to reply here anytime for personal scent recommendations.\n` +
    `_Avencia Luxury — A Scent Worth Remembering._`;

  return buildWaUrl(phone, message);
}

/**
 * Opens WhatsApp contact picker with a refined store introduction so staff can share the store quickly.
 */
export function getShareStoreWhatsAppUrl(storeUrl?: string | null): string {
  const storeHomeUrl = getConfiguredStoreHomeUrl(storeUrl);
  const message =
    `Discover *Avencia Luxury* — A Scent Worth Remembering.\n\n` +
    `Explore our curated original fragrances, view live boutique stock, and submit an order request online:\n${storeHomeUrl}`;

  return buildWaUrl("", message);
}

/**
 * Builds an itemized sale receipt message for manual WhatsApp sharing.
 * Supports actual historical `saleDate` and optional online store footer link.
 */
export function getSaleReceiptWhatsAppUrl(params: {
  receiptNo?: string;
  customerName?: string;
  customerPhone?: string | null;
  saleDate?: string | Date | null;
  items: Array<{ name: string; quantity: number; unitPrice: number }>;
  subtotal?: number;
  discount?: number;
  totalAmount: number;
  amountPaid: number;
  balanceDue: number;
  paymentMethod?: string;
  includeStoreLink?: boolean;
  storeUrl?: string | null;
}): string {
  const phone = cleanPhoneForWhatsApp(params.customerPhone);
  const name = params.customerName?.trim() || "Valued Client";
  const receiptNo = params.receiptNo || "AVENCIA";

  const parsedDate = params.saleDate ? new Date(params.saleDate) : new Date();
  const validDate = Number.isNaN(parsedDate.getTime()) ? new Date() : parsedDate;
  const dateStr = validDate.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });

  let text = `*AVENCIA LUXURY RECEIPT*\n`;
  text += `Receipt No: #${receiptNo}\n`;
  text += `Date: ${dateStr}\n`;
  text += `Customer: ${name}\n`;
  text += `----------------------------------------\n`;

  if (params.items && params.items.length > 0) {
    params.items.forEach((item) => {
      const lineTotal = (item.quantity * item.unitPrice).toFixed(2);
      text += `• ${item.name}\n  ${item.quantity} x GH₵${item.unitPrice.toFixed(2)} = GH₵${lineTotal}\n`;
    });
  }

  text += `----------------------------------------\n`;
  if (params.discount && params.discount > 0) {
    const subtotal =
      typeof params.subtotal === "number" && Number.isFinite(params.subtotal)
        ? params.subtotal
        : params.totalAmount + params.discount;
    text += `Subtotal: GH₵ ${subtotal.toFixed(2)}\n`;
    text += `Discount: -GH₵ ${params.discount.toFixed(2)}\n`;
  }
  text += `*Total Amount:* GH₵ ${params.totalAmount.toFixed(2)}\n`;
  text += `*Amount Paid:* GH₵ ${params.amountPaid.toFixed(2)}\n`;

  if (params.balanceDue > 0) {
    text += `*BALANCE DUE:* GH₵ ${params.balanceDue.toFixed(2)}\n`;
    text += `*Status:* PARTIAL CREDIT\n`;
  } else {
    text += `*Status:* FULLY PAID\n`;
  }

  text += `*Payment Channel:* ${params.paymentMethod || "CASH"}\n\n`;
  text += `Thank you for shopping with *Avencia Luxury* — A Scent Worth Remembering.`;

  if (params.includeStoreLink !== false) {
    const storeHomeUrl = getConfiguredStoreHomeUrl(params.storeUrl);
    text += `\n\nExplore our collection anytime: ${storeHomeUrl}`;
  }

  return buildWaUrl(phone, text);
}

/**
 * Builds a payment receipt message for recorded debt settlements.
 */
export function getPaymentReceiptWhatsAppUrl(params: {
  customerName: string;
  customerPhone?: string | null;
  amountPaid: number;
  remainingDebt: number;
  paymentMethod?: string;
}): string {
  const phone = cleanPhoneForWhatsApp(params.customerPhone);
  const name = params.customerName.trim();
  const dateStr = new Date().toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });

  let text = `*AVENCIA LUXURY PAYMENT RECEIPT*\n`;
  text += `Date: ${dateStr}\n`;
  text += `Customer: ${name}\n`;
  text += `----------------------------------------\n`;
  text += `*Payment Received:* GH₵ ${params.amountPaid.toFixed(2)}\n`;
  text += `*Payment Method:* ${params.paymentMethod || "CASH"}\n`;

  if (params.remainingDebt > 0) {
    text += `*Remaining Balance:* GH₵ ${params.remainingDebt.toFixed(2)}\n`;
    text += `*Status:* PARTIAL SETTLEMENT\n`;
  } else {
    text += `*Remaining Balance:* GH₵ 0.00\n`;
    text += `*Status:* DEBT FULLY SETTLED 🎉\n`;
  }

  text += `----------------------------------------\n`;
  text += `Thank you for your prompt payment! 🙏✨\n`;
  text += `*Avencia Luxury* — A Scent Worth Remembering.`;

  return buildWaUrl(phone, text);
}

/**
 * Builds an invoice-specific payment reminder message (strictly settlement-focused).
 */
export function getInvoiceDebtReminderWhatsAppUrl(params: {
  customerName: string;
  customerPhone?: string | null;
  saleId: string;
  totalAmount: number;
  amountPaid: number;
  balanceDue: number;
  dueDate?: string | null;
}): string {
  const phone = cleanPhoneForWhatsApp(params.customerPhone);
  const name = params.customerName.trim();
  const dueStr = params.dueDate
    ? new Date(params.dueDate).toLocaleDateString("en-GB", {
        day: "numeric",
        month: "short",
        year: "numeric",
      })
    : "as agreed";

  let text = `Hello ${name}! 👋\n\n`;
  text += `This is a friendly payment reminder from *Avencia Luxury* regarding your purchase.\n\n`;
  text += `📌 *Invoice Details*:\n`;
  text += `• Invoice Ref: #${params.saleId.slice(0, 8).toUpperCase()}\n`;
  text += `• Total Amount: GH₵ ${params.totalAmount.toFixed(2)}\n`;
  text += `• Amount Paid: GH₵ ${params.amountPaid.toFixed(2)}\n`;
  text += `• *Remaining Balance*: *GH₵ ${params.balanceDue.toFixed(2)}*\n`;
  text += `• *Payment Due Date*: *${dueStr}*\n\n`;
  text += `Kindly arrange payment or let us know if you need our MoMo details. Thank you! 🙏✨`;

  return buildWaUrl(phone, text);
}

/**
 * Builds a personalized new-stock notification message for manual WhatsApp outreach.
 * Includes direct storefront product page URL when the product is eligible (active + priced);
 * otherwise falls back cleanly to store homepage or preserves raw photo only when no productId was supplied.
 */
export function buildNewStockMatchWhatsAppMessage(params: {
  customerName: string;
  productId?: string | null;
  productIsActive?: boolean | null;
  productUrl?: string | null;
  productName: string;
  brand?: string | null;
  concentration?: string | null;
  size?: string | null;
  sellingPrice?: number | null;
  imageUrl?: string | null;
  matchReasonSummary?: string | null;
  businessName?: string | null;
}): string {
  const name = params.customerName?.trim() || "Valued Client";
  const bizName = params.businessName?.trim() || "Avencia Luxury";
  const details: string[] = [];

  if (params.brand?.trim()) details.push(`Brand: ${params.brand.trim()}`);
  if (params.concentration?.trim()) details.push(`Concentration: ${params.concentration.trim()}`);
  if (params.size?.trim()) details.push(`Size: ${params.size.trim()}`);
  if (
    params.sellingPrice !== null &&
    params.sellingPrice !== undefined &&
    Number.isFinite(Number(params.sellingPrice))
  ) {
    details.push(`Price: GH₵ ${Number(params.sellingPrice).toFixed(2)}`);
  }

  const eligiblePdpUrl =
    params.productUrl?.trim() ||
    buildEligibleProductPdpUrl({
      id: params.productId,
      name: params.productName,
      isActive: params.productIsActive,
      sellingPrice: params.sellingPrice,
    });

  let text = `Hello ${name}! ✨\n\n`;
  text += `Good news from *${bizName}* — *${params.productName.trim()}* is now freshly in stock!\n\n`;
  if (details.length > 0) {
    text += details.map((d) => `• ${d}`).join("\n") + "\n\n";
  }
  if (params.matchReasonSummary?.trim()) {
    text += `Why we thought of you: ${params.matchReasonSummary.trim()}\n\n`;
  }

  if (eligiblePdpUrl) {
    text += `View & Reserve: ${eligiblePdpUrl}\n\n`;
  } else if (params.productId?.trim()) {
    text += `Explore our collection: ${getConfiguredStoreHomeUrl()}\n\n`;
  } else if (params.imageUrl?.trim()) {
    text += `Product Photo: ${params.imageUrl.trim()}\n\n`;
  }

  text += `Reply here if you would like us to reserve a bottle for you. Thank you! 🛍️`;
  return text;
}

/**
 * Builds a wa.me deep link for manual new-stock outreach using the same click-to-chat mechanism.
 */
export function getNewStockMatchWhatsAppUrl(params: {
  customerName: string;
  customerPhone?: string | null;
  productId?: string | null;
  productIsActive?: boolean | null;
  productUrl?: string | null;
  productName: string;
  brand?: string | null;
  concentration?: string | null;
  size?: string | null;
  sellingPrice?: number | null;
  imageUrl?: string | null;
  matchReasonSummary?: string | null;
  businessName?: string | null;
  customMessage?: string | null;
}): string {
  const phone = cleanPhoneForWhatsApp(params.customerPhone);
  const text = params.customMessage?.trim()
    ? params.customMessage.trim()
    : buildNewStockMatchWhatsAppMessage(params);

  return buildWaUrl(phone, text);
}
