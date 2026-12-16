import { prisma, DEFAULT_BUSINESS_ID, ensureDefaultBusiness } from "@/lib/db/prisma";
import { Prisma } from "@prisma/client";
import { formatGhanaPhoneNumber } from "@/lib/utils";
import { findActiveCustomerByNormalizedPhone } from "@/lib/services/customer-dedupe-core";
import { acquireFailClosedAdvisoryLock } from "@/lib/inventory/locking";
import { createNotification } from "@/lib/services/notifications";
import { logAudit } from "@/lib/services/audit";
import { createSale } from "@/lib/services/sales";
import { normalizeGhanaPhone } from "@/lib/connect/contact";
import { getStorefrontProductsByIds } from "./catalog";
import {
  areCustomerNamesCompatible,
  canConvertOrderToSale,
  generateOrderReference,
  isValidOrderStatusTransition,
  validateAndPriceCart,
} from "./order-core";
import type {
  CartClientItemInput,
  OnlineOrderStatusType,
  PublicOrderSummary,
} from "./types";

function toPublicOrderSummary(order: any): PublicOrderSummary {
  return {
    orderReference: order.orderReference,
    status: order.status,
    customerName: order.customerName,
    customerPhone: order.customerPhone,
    deliveryLocation: order.deliveryLocation,
    deliveryNotes: order.deliveryNotes || null,
    subtotal: Number(order.subtotal),
    currency: order.currency || "GHS",
    createdAt:
      order.createdAt instanceof Date
        ? order.createdAt.toISOString()
        : String(order.createdAt),
    confirmedAt: order.confirmedAt ? new Date(order.confirmedAt).toISOString() : null,
    completedAt: order.completedAt ? new Date(order.completedAt).toISOString() : null,
    cancelledAt: order.cancelledAt ? new Date(order.cancelledAt).toISOString() : null,
    rejectedAt: order.rejectedAt ? new Date(order.rejectedAt).toISOString() : null,
    rejectionReason: order.rejectionReason || null,
    cancelReason: order.cancelReason || null,
    items: (order.items || []).map((item: any) => ({
      id: item.id,
      productId: item.productId,
      productName: item.productName,
      productSize: item.productSize || null,
      concentration: item.concentration || null,
      quantity: item.quantity,
      unitPrice: Number(item.unitPrice),
      lineTotal: Number(item.lineTotal),
    })),
  };
}

export interface CreateOnlineOrderInput {
  businessId?: string;
  accountId?: string | null;
  customerName: string;
  customerPhone: string;
  deliveryLocation: string;
  deliveryNotes?: string | null;
  idempotencyKey: string;
  items: CartClientItemInput[];
}

/**
 * Transactionally and idempotently persists a customer OnlineOrder request.
 * Does NOT create a Sale, Payment, or inventory deduction.
 */
export async function createOnlineOrder(input: CreateOnlineOrderInput): Promise<{
  order: PublicOrderSummary;
  idempotentReplay: boolean;
}> {
  const businessId = input.businessId || DEFAULT_BUSINESS_ID;
  await ensureDefaultBusiness(businessId);

  const customerName = input.customerName?.trim();
  const deliveryLocation = input.deliveryLocation?.trim();
  const idempotencyKey = input.idempotencyKey?.trim();

  if (!customerName || customerName.length < 2) {
    throw new Error("Please enter your full name.");
  }
  if (!deliveryLocation || deliveryLocation.length < 3) {
    throw new Error("Please enter your delivery location or area.");
  }
  if (!idempotencyKey || idempotencyKey.length < 8) {
    throw new Error("Invalid submission reference. Please refresh and try again.");
  }
  if (!input.items || input.items.length === 0) {
    throw new Error("Your bag is empty.");
  }

  const normalized = normalizeGhanaPhone(input.customerPhone);
  const customerLookupPhone = formatGhanaPhoneNumber(normalized.e164) || normalized.waDigits;

  // Pre-transaction idempotency replay check
  const existingReplay = await prisma.onlineOrder.findUnique({
    where: {
      businessId_idempotencyKey: {
        businessId,
        idempotencyKey,
      },
    },
    include: { items: true },
  });

  if (existingReplay) {
    if (
      existingReplay.normalizedPhone !== normalized.waDigits ||
      (existingReplay.accountId && existingReplay.accountId !== (input.accountId || null))
    ) {
      throw new Error(
        "IDEMPOTENCY_KEY_CONFLICT: This submission reference is already in use. Please refresh and try again."
      );
    }
    return {
      order: toPublicOrderSummary(existingReplay),
      idempotentReplay: true,
    };
  }

  // Authoritative server-side catalog lookup & price/stock validation
  const catalogById = await getStorefrontProductsByIds(
    input.items.map((i) => i.productId),
    businessId
  );

  const validated = validateAndPriceCart(input.items, catalogById);
  if (validated.hasIssues) {
    throw new Error(validated.issues[0] || "Some items in your bag are unavailable.");
  }
  if (validated.items.length === 0 || validated.subtotal <= 0) {
    throw new Error("No valid available fragrances found in your order.");
  }

  const txResult = await prisma.$transaction(
    async (tx) => {
      await acquireFailClosedAdvisoryLock(tx, `online_order_idemp:${businessId}:${idempotencyKey}`);

      const replayInTx = await tx.onlineOrder.findUnique({
        where: {
          businessId_idempotencyKey: {
            businessId,
            idempotencyKey,
          },
        },
        include: { items: true },
      });
      if (replayInTx) {
        if (
          replayInTx.normalizedPhone !== normalized.waDigits ||
          (replayInTx.accountId && replayInTx.accountId !== (input.accountId || null))
        ) {
          throw new Error(
            "IDEMPOTENCY_KEY_CONFLICT: This submission reference is already in use. Please refresh and try again."
          );
        }
        return { record: replayInTx, idempotentReplay: true };
      }

      // Re-check live batch stock inside transaction in one batched query
      const activeItems = await tx.batchItem.findMany({
        where: {
          productId: { in: validated.items.map((l) => l.productId) },
          quantityRemaining: { gt: 0 },
          batch: { businessId, status: "ACTIVE" },
        },
        select: { productId: true, quantityRemaining: true },
      });
      const liveStockByProduct = new Map<string, number>();
      for (const bi of activeItems) {
        liveStockByProduct.set(
          bi.productId,
          (liveStockByProduct.get(bi.productId) || 0) + bi.quantityRemaining
        );
      }
      for (const line of validated.items) {
        const liveQty = liveStockByProduct.get(line.productId) || 0;
        if (liveQty < line.acceptedQuantity) {
          throw new Error(
            `Only ${liveQty} unit${liveQty === 1 ? "" : "s"} of ${line.name} remaining in stock.`
          );
        }
      }

    // Safe customer deduplication using normalized Ghanaian phone
    await acquireFailClosedAdvisoryLock(tx, `customer_phone:${businessId}:${customerLookupPhone}`);
    const existingCustomers = await tx.customer.findMany({
      where: {
        businessId,
        isActive: true,
        phone: { not: null },
      },
      select: {
        id: true,
        businessId: true,
        name: true,
        phone: true,
        isActive: true,
      },
      orderBy: { createdAt: "asc" },
    });

    let matchedCustomer = findActiveCustomerByNormalizedPhone(
      existingCustomers,
      normalized.e164,
      formatGhanaPhoneNumber,
      businessId
    );

    let resolvedCustomerId: string | null = null;
    let internalReviewNote: string | null = null;

    if (!matchedCustomer) {
      const createdCustomer = await tx.customer.create({
        data: {
          businessId,
          name: customerName,
          phone: customerLookupPhone,
          notes: "Created automatically from Avencia Luxury Online Storefront order request.",
        },
        select: {
          id: true,
        },
      });
      resolvedCustomerId = createdCustomer.id;
    } else if (areCustomerNamesCompatible(matchedCustomer.name, customerName)) {
      resolvedCustomerId = matchedCustomer.id;
    } else {
      // Do NOT merge two different customers who share or mistyped a phone number
      resolvedCustomerId = null;
      internalReviewNote = `Review required: Checkout phone matches existing CRM customer "${matchedCustomer.name}", but order was placed under "${customerName}".`;
    }

    // Generate unique order reference
    let orderReference = generateOrderReference();
    for (let attempt = 0; attempt < 4; attempt++) {
      const conflict = await tx.onlineOrder.findUnique({
        where: { orderReference },
        select: { id: true },
      });
      if (!conflict) break;
      orderReference = generateOrderReference();
    }

    const created = await tx.onlineOrder.create({
      data: {
        orderReference,
        businessId,
        customerId: resolvedCustomerId,
        accountId: input.accountId || null,
        customerName,
        customerPhone: normalized.display,
        normalizedPhone: normalized.waDigits,
        deliveryLocation,
        deliveryNotes: input.deliveryNotes?.trim() || null,
        internalNotes: internalReviewNote,
        status: "AWAITING_REVIEW",
        subtotal: new Prisma.Decimal(validated.subtotal.toFixed(2)),
        currency: validated.currency,
        idempotencyKey,
        items: {
          create: validated.items.map((line) => ({
            productId: line.productId,
            productName: line.name,
            productSize: line.size,
            concentration: line.concentration,
            quantity: line.acceptedQuantity,
            unitPrice: new Prisma.Decimal(line.unitPrice.toFixed(2)),
            lineTotal: new Prisma.Decimal(line.lineTotal.toFixed(2)),
          })),
        },
      },
      include: { items: true },
    });

      return { record: created, idempotentReplay: false };
    },
    { maxWait: 10000, timeout: 20000 }
  );

  if (!txResult.idempotentReplay) {
    try {
      await createNotification({
        businessId,
        type: "ONLINE_ORDER_REQUEST",
        category: "SALES",
        severity: "INFO",
        title: `New Online Order Request (${txResult.record.orderReference})`,
        message: `${customerName} (${normalized.display}) requested ${txResult.record.items.length} fragrance line(s) totaling GH₵${Number(txResult.record.subtotal).toFixed(2)}.`,
        actionLabel: "Review Order",
        actionUrl: "/online-orders",
        entityType: "ONLINE_ORDER",
        entityId: txResult.record.id,
        dedupeKey: `ONLINE_ORDER:${txResult.record.id}`,
      });
    } catch (err) {
      console.warn("[StorefrontOrder] Non-blocking notification error:", err);
    }
  }

  return {
    order: toPublicOrderSummary(txResult.record),
    idempotentReplay: txResult.idempotentReplay,
  };
}

export async function lookupOnlineOrderByReferenceAndPhone(params: {
  orderReference: string;
  phone: string;
  businessId?: string;
}): Promise<PublicOrderSummary | null> {
  const businessId = params.businessId || DEFAULT_BUSINESS_ID;
  const ref = params.orderReference.trim().toUpperCase();
  if (!ref) return null;

  const normalized = normalizeGhanaPhone(params.phone);

  const order = await prisma.onlineOrder.findFirst({
    where: {
      businessId,
      orderReference: ref,
      normalizedPhone: normalized.waDigits,
    },
    include: { items: true },
  });

  return order ? toPublicOrderSummary(order) : null;
}

export async function listOnlineOrdersForOwner(params: {
  businessId: string;
  status?: OnlineOrderStatusType | "ALL";
  search?: string;
}) {
  const where: Prisma.OnlineOrderWhereInput = {
    businessId: params.businessId,
  };

  if (params.status && params.status !== "ALL") {
    where.status = params.status;
  }

  if (params.search && params.search.trim().length > 0) {
    const q = params.search.trim();
    where.OR = [
      { orderReference: { contains: q, mode: "insensitive" } },
      { customerName: { contains: q, mode: "insensitive" } },
      { customerPhone: { contains: q, mode: "insensitive" } },
      { deliveryLocation: { contains: q, mode: "insensitive" } },
    ];
  }

  const orders = await prisma.onlineOrder.findMany({
    where,
    include: {
      items: true,
      customer: {
        select: { id: true, name: true, phone: true, email: true },
      },
      convertedSale: {
        select: { id: true, status: true, paymentStatus: true, totalAmount: true },
      },
    },
    orderBy: { createdAt: "desc" },
    take: 150,
  });

  // Fetch live active stock for all referenced products so the owner sees real availability
  const productIds = Array.from(
    new Set(orders.flatMap((o) => o.items.map((i) => i.productId)))
  );
  const liveBatchItems = productIds.length
    ? await prisma.batchItem.findMany({
        where: {
          productId: { in: productIds },
          quantityRemaining: { gt: 0 },
          batch: { businessId: params.businessId, status: "ACTIVE" },
        },
        select: { productId: true, quantityRemaining: true },
      })
    : [];

  const stockMap = new Map<string, number>();
  for (const bi of liveBatchItems) {
    stockMap.set(bi.productId, (stockMap.get(bi.productId) || 0) + bi.quantityRemaining);
  }

  return orders.map((o) => ({
    ...o,
    subtotal: Number(o.subtotal),
    items: o.items.map((i) => ({
      ...i,
      unitPrice: Number(i.unitPrice),
      lineTotal: Number(i.lineTotal),
      liveAvailableStock: stockMap.get(i.productId) || 0,
    })),
    convertedSale: o.convertedSale
      ? {
          ...o.convertedSale,
          totalAmount: Number(o.convertedSale.totalAmount),
        }
      : null,
  }));
}

export async function updateOnlineOrderStatus(params: {
  orderId: string;
  businessId: string;
  actorId: string;
  nextStatus?: OnlineOrderStatusType;
  internalNotes?: string | null;
  rejectionReason?: string | null;
  cancelReason?: string | null;
}) {
  const existing = await prisma.onlineOrder.findFirst({
    where: { id: params.orderId, businessId: params.businessId },
    include: { items: true },
  });

  if (!existing) {
    throw new Error("Online order not found.");
  }

  const targetStatus = params.nextStatus || (existing.status as OnlineOrderStatusType);
  if (!isValidOrderStatusTransition(existing.status as OnlineOrderStatusType, targetStatus)) {
    throw new Error(
      `Invalid status transition from ${existing.status} to ${targetStatus}.`
    );
  }

  if (targetStatus === "REJECTED" && !params.rejectionReason?.trim()) {
    throw new Error("Please provide a rejection reason.");
  }

  const now = new Date();
  const data: Prisma.OnlineOrderUpdateInput = {
    status: targetStatus,
    ...(params.internalNotes !== undefined
      ? { internalNotes: params.internalNotes?.trim() || null }
      : {}),
    ...(params.rejectionReason !== undefined
      ? { rejectionReason: params.rejectionReason?.trim() || null }
      : {}),
    ...(params.cancelReason !== undefined
      ? { cancelReason: params.cancelReason?.trim() || null }
      : {}),
  };

  if (targetStatus === "CONFIRMED" && !existing.confirmedAt) data.confirmedAt = now;
  if (targetStatus === "REJECTED" && !existing.rejectedAt) data.rejectedAt = now;
  if (targetStatus === "CANCELLED" && !existing.cancelledAt) data.cancelledAt = now;
  if (targetStatus === "COMPLETED" && !existing.completedAt) data.completedAt = now;

  const updated = await prisma.onlineOrder.update({
    where: { id: existing.id },
    data,
    include: { items: true },
  });

  await logAudit({
    businessId: params.businessId,
    userId: params.actorId,
    action: "ONLINE_ORDER_UPDATED",
    entityType: "ONLINE_ORDER",
    entityId: updated.id,
    details: {
      orderReference: updated.orderReference,
      previousStatus: existing.status,
      newStatus: updated.status,
    },
  });

  return updated;
}

/**
 * Converts a confirmed OnlineOrder into an authoritative POS Sale using the existing createSale() service.
 * Prevents duplicate conversions via convertedSaleId + deterministic idempotencyKey.
 */
export async function convertOnlineOrderToSale(params: {
  orderId: string;
  businessId: string;
  actorId: string;
  paymentMethod: string;
  amountPaid: number;
  discount?: number;
  notes?: string | null;
}) {
  const order = await prisma.onlineOrder.findFirst({
    where: { id: params.orderId, businessId: params.businessId },
    include: { items: true },
  });

  if (!order) {
    throw new Error("Online order not found.");
  }

  const guard = canConvertOrderToSale({
    status: order.status as OnlineOrderStatusType,
    convertedSaleId: order.convertedSaleId,
  });

  if (!guard.allowed) {
    if (order.convertedSaleId) {
      const existingSale = await prisma.sale.findUnique({
        where: { id: order.convertedSaleId },
      });
      return { order, sale: existingSale, alreadyConverted: true };
    }
    throw new Error(guard.reason || "Order cannot be converted to a sale.");
  }

  const saleNotes = [
    `Online Order ${order.orderReference}`,
    order.deliveryLocation ? `Delivery: ${order.deliveryLocation}` : null,
    params.notes?.trim() || null,
  ]
    .filter(Boolean)
    .join(" · ");

  // Guard against duplicate separate customer creation on concurrent conversion replay
  const existingConvertedSale = await prisma.sale.findFirst({
    where: {
      businessId: params.businessId,
      notes: { contains: `[idemp:online-order-${order.id}]` },
    },
  });
  if (existingConvertedSale) {
    return { order, sale: existingConvertedSale, alreadyConverted: true };
  }

  // If customerId was intentionally left unlinked due to a phone-name mismatch, create an isolated
  // customer record when needed (e.g. partial payment / credit sale) without merging into the other profile.
  let saleCustomerId = order.customerId;
  const orderTotalAfterDiscount = Math.max(0, Number(order.subtotal) - (params.discount ?? 0));
  if (!saleCustomerId && params.amountPaid < orderTotalAfterDiscount) {
    const separateCustomer = await prisma.customer.create({
      data: {
        businessId: params.businessId,
        name: order.customerName,
        phone: null,
        notes: `Created from Online Order ${order.orderReference} (contact phone ${order.customerPhone} matched another CRM customer).`,
      },
      select: { id: true },
    });
    saleCustomerId = separateCustomer.id;
  }

  // Delegate to authoritative POS sales engine (FIFO stock, ledger, payments, notifications)
  const sale = await createSale({
    businessId: params.businessId,
    creatorId: params.actorId,
    customerId: saleCustomerId,
    discount: params.discount ?? 0,
    paymentMethod: params.paymentMethod,
    amountPaid: params.amountPaid,
    notes: saleNotes,
    idempotencyKey: `online-order-${order.id}`,
    items: order.items.map((item) => ({
      productId: item.productId,
      quantity: item.quantity,
      unitPrice: Number(item.unitPrice),
    })),
  });

  const nextStatus: OnlineOrderStatusType =
    sale.paymentStatus === "PAID"
      ? order.status === "COMPLETED"
        ? "COMPLETED"
        : "PAID"
      : sale.paymentStatus === "PARTIAL"
      ? "PARTIALLY_PAID"
      : "AWAITING_PAYMENT";

  const updatedOrder = await prisma.onlineOrder.update({
    where: { id: order.id },
    data: {
      customerId: saleCustomerId,
      convertedSaleId: sale.id,
      convertedAt: new Date(),
      status: nextStatus,
      ...(nextStatus === "COMPLETED" && !order.completedAt ? { completedAt: new Date() } : {}),
    },
    include: { items: true },
  });

  await logAudit({
    businessId: params.businessId,
    userId: params.actorId,
    action: "ONLINE_ORDER_CONVERTED_TO_SALE",
    entityType: "ONLINE_ORDER",
    entityId: order.id,
    details: {
      orderReference: order.orderReference,
      saleId: sale.id,
      totalAmount: Number(sale.totalAmount),
      paymentStatus: sale.paymentStatus,
    },
  });

  return { order: updatedOrder, sale, alreadyConverted: false };
}
