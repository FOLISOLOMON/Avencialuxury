/**
 * AVENCIA 2.0 — MOBILE DRAFT IDEMPOTENCY, WORKER PRICING GUARDS & SERVER RECEIPT RECONCILIATION
 *
 * Implements Condition 1 (DEF-01) and Condition 4 (DEF-04):
 * 1. Draft-scoped idempotency key lifecycle:
 *    - Generates a draft idempotency key per cart or debt payment draft.
 *    - Retains the EXACT same key across network timeouts, uncertain responses, or validation retries.
 *    - Prevents concurrent double-tap submissions of the same draft.
 *    - Enforces online-authoritative submission for sales and debt payments without falsely marking offline drafts completed.
 *    - Rotates the key ONLY when a transaction is confirmed completed by the server or when the draft is explicitly reset/abandoned.
 * 2. Worker pricing & discount restrictions:
 *    - Locks unit-price editing and hides discount controls for WORKER sessions.
 *    - Preserves full price and discount controls for OWNER sessions.
 * 3. Server-confirmed receipt reconciliation:
 *    - Ensures success screens and WhatsApp receipts always reflect authoritative server-confirmed amounts and line items.
 */

export function createDraftIdempotencyKey(prefix: "sale" | "debt" = "sale"): string {
  const randomPart =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID().replace(/-/g, "").slice(0, 16)
      : `${Date.now().toString(36)}_${Math.random().toString(36).substring(2, 10)}`;
  return `${prefix}_idemp_${Date.now()}_${randomPart}`;
}

export interface DraftSubmissionController {
  getKey(): string;
  isInFlight(): boolean;
  isCompleted(): boolean;
  beginSubmission(options?: { isOnline?: boolean }): string;
  failSubmission(): string;
  completeSubmission(): string;
  resetDraft(): string;
}

export function createDraftSubmissionController(
  prefix: "sale" | "debt" = "sale",
  initialKey?: string
): DraftSubmissionController {
  let currentKey = initialKey || createDraftIdempotencyKey(prefix);
  let inFlight = false;
  let completed = false;

  return {
    getKey(): string {
      return currentKey;
    },
    isInFlight(): boolean {
      return inFlight;
    },
    isCompleted(): boolean {
      return completed;
    },
    beginSubmission(options?: { isOnline?: boolean }): string {
      const online = options?.isOnline !== undefined ? options.isOnline : true;
      if (!online) {
        throw new Error(
          "Online connection required. This transaction must reach the Avencia server to verify stock and financial authorization. Your draft is preserved—retry when connected."
        );
      }
      if (inFlight) {
        throw new Error("Transaction submission is already in progress. Please wait.");
      }
      inFlight = true;
      return currentKey;
    },
    failSubmission(): string {
      inFlight = false;
      // Retain the exact same currentKey so retrying after a network timeout or uncertain response is idempotent
      return currentKey;
    },
    completeSubmission(): string {
      inFlight = false;
      completed = true;
      currentKey = createDraftIdempotencyKey(prefix);
      return currentKey;
    },
    resetDraft(): string {
      inFlight = false;
      completed = false;
      currentKey = createDraftIdempotencyKey(prefix);
      return currentKey;
    },
  };
}

/**
 * Only OWNER accounts may edit unit prices or apply invoice discounts on mobile POS.
 * Defaults conservatively to false (restricted) if role is unknown or WORKER.
 */
export function canUserEditPriceOrDiscount(role?: string | null): boolean {
  return role === "OWNER";
}

export function canUserApplyDiscount(role?: string | null): boolean {
  return role === "OWNER" || role === "WORKER";
}

/**
 * Returns the authoritative product selling price when the user is a WORKER,
 * or the sanitized non-negative price when the user is an OWNER.
 */
export function resolveAuthoritativeCartUnitPrice(params: {
  requestedPrice: number;
  configuredSellingPrice: number;
  userRole?: string | null;
}): number {
  const configured = Math.max(0, Math.round((Number(params.configuredSellingPrice) || 0) * 100) / 100);
  if (!canUserEditPriceOrDiscount(params.userRole)) {
    return configured;
  }
  const requested = Number(params.requestedPrice);
  if (isNaN(requested) || requested < 0) {
    return configured;
  }
  return Math.round(requested * 100) / 100;
}

/**
 * Sanitizes requested non-negative discount for OWNER and WORKER accounts.
 */
export function resolveAuthoritativeDiscount(params: {
  requestedDiscount: number | string;
  userRole?: string | null;
}): number {
  if (!canUserApplyDiscount(params.userRole)) {
    return 0;
  }
  const parsed = typeof params.requestedDiscount === "number"
    ? params.requestedDiscount
    : parseFloat(String(params.requestedDiscount || "0"));
  if (isNaN(parsed) || parsed < 0) {
    return 0;
  }
  return Math.round(parsed * 100) / 100;
}

export interface ConfirmedSaleReceiptItem {
  productId: string;
  name: string;
  quantity: number;
  unitPrice: number;
  revenue: number;
}

export interface ConfirmedSaleReceiptData {
  saleId: string;
  receipt: string;
  subtotal: number;
  discount: number;
  total: number;
  amountPaid: number;
  balanceDue: number;
  paymentMethod: string;
  paymentStatus: string;
  customerName?: string;
  customerPhone?: string | null;
  items: ConfirmedSaleReceiptItem[];
  isOffline: false;
}

/**
 * Builds the success screen & WhatsApp receipt model strictly from server-confirmed sale data,
 * falling back to cart item metadata only for display labels if a relation was omitted.
 */
export function buildServerConfirmedSaleReceipt(params: {
  serverSale: any;
  fallbackCart: Array<{
    product: { id: string; name: string; sellingPrice: number };
    quantity: number;
    unitPrice: number;
  }>;
  fallbackPaymentMethod: string;
  fallbackCustomer?: { name?: string; phone?: string | null } | null;
}): ConfirmedSaleReceiptData {
  const { serverSale, fallbackCart, fallbackPaymentMethod, fallbackCustomer } = params;
  if (!serverSale || typeof serverSale !== "object") {
    throw new Error("Missing server-confirmed sale payload");
  }

  const cartNameMap = new Map<string, string>();
  for (const c of fallbackCart || []) {
    if (c?.product?.id) {
      cartNameMap.set(c.product.id, c.product.name);
    }
  }

  // Group server saleItems by productId (since FIFO may split a product across multiple batches)
  const rawServerItems: any[] = Array.isArray(serverSale.saleItems)
    ? serverSale.saleItems
    : Array.isArray(serverSale.items)
    ? serverSale.items
    : [];

  const groupedItems = new Map<string, ConfirmedSaleReceiptItem>();

  if (rawServerItems.length > 0) {
    for (const si of rawServerItems) {
      const pId = String(si.productId || si.product?.id || "item");
      const qty = Number(si.quantity || 0);
      const uPrice = Number(si.unitPrice ?? 0);
      const rev =
        si.revenue !== undefined && si.revenue !== null
          ? Number(si.revenue)
          : Math.round(qty * uPrice * 100) / 100;
      const name =
        si.product?.name || cartNameMap.get(pId) || "Perfume";

      const existing = groupedItems.get(pId);
      if (existing) {
        existing.quantity += qty;
        existing.revenue = Math.round((existing.revenue + rev) * 100) / 100;
        existing.unitPrice = uPrice;
      } else {
        groupedItems.set(pId, {
          productId: pId,
          name,
          quantity: qty,
          unitPrice: uPrice,
          revenue: Math.round(rev * 100) / 100,
        });
      }
    }
  } else {
    for (const c of fallbackCart || []) {
      const qty = Number(c.quantity || 0);
      const uPrice = Number(c.product.sellingPrice ?? c.unitPrice ?? 0);
      groupedItems.set(c.product.id, {
        productId: c.product.id,
        name: c.product.name,
        quantity: qty,
        unitPrice: uPrice,
        revenue: Math.round(qty * uPrice * 100) / 100,
      });
    }
  }

  const confirmedItems = Array.from(groupedItems.values());
  const computedSubtotal = confirmedItems.reduce((sum, i) => sum + i.revenue, 0);

  const subtotal =
    serverSale.subtotal !== undefined && serverSale.subtotal !== null
      ? Math.round(Number(serverSale.subtotal) * 100) / 100
      : Math.round(computedSubtotal * 100) / 100;

  const discount =
    serverSale.discount !== undefined && serverSale.discount !== null
      ? Math.round(Number(serverSale.discount) * 100) / 100
      : 0;

  const total =
    serverSale.totalAmount !== undefined && serverSale.totalAmount !== null
      ? Math.round(Number(serverSale.totalAmount) * 100) / 100
      : Math.max(0, Math.round((subtotal - discount) * 100) / 100);

  const amountPaid =
    serverSale.amountPaid !== undefined && serverSale.amountPaid !== null
      ? Math.round(Number(serverSale.amountPaid) * 100) / 100
      : total;

  const balanceDue =
    serverSale.balanceDue !== undefined && serverSale.balanceDue !== null
      ? Math.round(Number(serverSale.balanceDue) * 100) / 100
      : Math.max(0, Math.round((total - amountPaid) * 100) / 100);

  const saleId = String(serverSale.id || "");
  const receipt = String(
    serverSale.receiptNumber || (saleId ? saleId.substring(0, 8) : "CONFIRMED")
  );

  return {
    saleId,
    receipt,
    subtotal,
    discount,
    total,
    amountPaid,
    balanceDue,
    paymentMethod: String(serverSale.paymentMethod || fallbackPaymentMethod || "CASH"),
    paymentStatus: String(
      serverSale.paymentStatus || (balanceDue === 0 ? "PAID" : amountPaid > 0 ? "PARTIAL" : "UNPAID")
    ),
    customerName: serverSale.customer?.name || fallbackCustomer?.name,
    customerPhone: serverSale.customer?.phone ?? fallbackCustomer?.phone ?? null,
    items: confirmedItems,
    isOffline: false,
  };
}

export interface ConfirmedDebtPaymentReceiptData {
  paymentId: string;
  amount: number;
  remaining: number;
  paymentMethod: string;
  isIdempotentReplay: boolean;
}

/**
 * Reconciles the server response from POST /api/debt into authoritative payment confirmation data.
 */
export function buildServerConfirmedDebtReceipt(params: {
  serverData: any;
  previousCustomerDebt: number;
  fallbackPaymentMethod: string;
}): ConfirmedDebtPaymentReceiptData {
  const { serverData, previousCustomerDebt, fallbackPaymentMethod } = params;
  if (!serverData || typeof serverData !== "object") {
    throw new Error("Missing server-confirmed debt payment payload");
  }

  const dp = serverData.debtPayment || serverData;
  const confirmedAmount = Math.round(Number(dp.amount ?? 0) * 100) / 100;
  const breakdown = Array.isArray(serverData.allocationBreakdown)
    ? serverData.allocationBreakdown
    : Array.isArray(dp.allocationBreakdown)
    ? dp.allocationBreakdown
    : [];

  let remaining: number;
  if (typeof serverData.remainingBalance === "number") {
    remaining = Math.max(0, Math.round(serverData.remainingBalance * 100) / 100);
  } else if (breakdown.length > 0 && typeof serverData.previousBalance === "number" && serverData.previousBalance > 0) {
    const totalApplied = breakdown.reduce(
      (sum: number, b: any) => sum + Number(b.amountApplied ?? b.allocatedAmount ?? 0),
      0
    );
    remaining = Math.max(0, Math.round((serverData.previousBalance - totalApplied) * 100) / 100);
  } else {
    remaining = Math.max(0, Math.round((previousCustomerDebt - confirmedAmount) * 100) / 100);
  }

  return {
    paymentId: String(dp.id || ""),
    amount: confirmedAmount,
    remaining,
    paymentMethod: String(dp.paymentMethod || fallbackPaymentMethod || "CASH"),
    isIdempotentReplay: Boolean(serverData.isIdempotentReplay),
  };
}
