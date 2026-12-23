import { prisma, DEFAULT_BUSINESS_ID, ensureDefaultBusiness } from "@/lib/db/prisma";
import { Prisma } from "@prisma/client";
import { formatGhanaPhoneNumber } from "@/lib/utils";
import { findActiveCustomerByNormalizedPhone } from "@/lib/services/customer-dedupe-core";
import { acquireFailClosedAdvisoryLock } from "@/lib/inventory/locking";
import { createNotification } from "@/lib/services/notifications";
import { logAudit } from "@/lib/services/audit";
import { createSale, normalizePaymentMethod } from "@/lib/services/sales";
import { recordSalePayments } from "@/lib/services/payment-ledger-integration";
import { normalizeGhanaPhone } from "@/lib/connect/contact";
import { getStorefrontProductsByIds } from "./catalog";
import { getStorefrontIncentivesConfig } from "./incentives";
import {
  computeOrderPricingSummary,
  evaluateFreeDeliveryProgress,
  evaluateGiftWrapSelection,
} from "./incentives-core";
import {
  areCustomerNamesCompatible,
  canConvertOrderToSale,
  generateOrderReference,
  isValidOrderStatusTransition,
  validateAndPriceCart,
} from "./order-core";
import {
  evaluatePromoCodeEligibility,
  evaluateReferralEligibility,
  normalizePromoOrReferralCode,
  type PromoCodeSourceTypeValue,
  type PromoDiscountTypeValue,
} from "@/lib/marketing/promotions-core";
import {
  getReferralProgramSettings,
  issueReferralRewardForSale,
} from "@/lib/marketing/referrals";
import {
  getCustomerCreditBalance,
  reserveCustomerCreditInTx,
  releaseOnlineOrderCreditReservationInTx,
  toBigIntPesewas,
  bigIntPesewasToNumber,
} from "@/lib/services/customer-credits";
import crypto from "crypto";
import type {
  CartClientItemInput,
  OnlineOrderStatusType,
  PublicOrderSummary,
} from "./types";

function toPublicOrderSummary(order: any): PublicOrderSummary {
  const subtotal = Number(order.subtotal);
  const promoDiscountAmount = Number(order.promoDiscountAmount || 0);
  const referralDiscountAmount = Number(order.referralDiscountAmount || 0);
  const discountAmount = Number(order.discountAmount || 0);
  const giftWrapFee = Number(order.giftWrapFee || 0);
  const orderTotal =
    order.orderTotal !== null && order.orderTotal !== undefined
      ? Number(order.orderTotal)
      : Math.max(0, Math.round((subtotal - discountAmount + giftWrapFee) * 100) / 100);

  return {
    orderReference: order.orderReference,
    status: order.status,
    customerName: order.customerName,
    customerPhone: order.customerPhone,
    deliveryLocation: order.deliveryLocation,
    deliveryNotes: order.deliveryNotes || null,
    subtotal,
    promoCodeApplied: order.promoCodeApplied || null,
    promoDiscountAmount,
    referralCodeApplied: order.referralCodeApplied || null,
    referralDiscountAmount,
    discountAmount,
    giftWrapRequested: Boolean(order.giftWrapRequested),
    giftWrapFee,
    giftMessage: order.giftMessage || null,
    deliveryZone: order.deliveryZone || null,
    freeDeliveryQualified: Boolean(order.freeDeliveryQualified),
    freeDeliveryThresholdApplied:
      order.freeDeliveryThresholdApplied !== null &&
      order.freeDeliveryThresholdApplied !== undefined
        ? Number(order.freeDeliveryThresholdApplied)
        : null,
    storeCreditApplied: Number(order.storeCreditApplied || 0),
    orderTotal,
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
  deliveryZone?: string | null;
  deliveryNotes?: string | null;
  promoOrReferralCode?: string | null;
  giftWrapRequested?: boolean;
  giftMessage?: string | null;
  applyStoreCredit?: boolean;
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

  // Authoritative server-side Milestone 2 incentive & gift-wrap evaluation
  const incentivesConfig = await getStorefrontIncentivesConfig(businessId);
  const giftWrapEval = evaluateGiftWrapSelection({
    config: incentivesConfig,
    requested: Boolean(input.giftWrapRequested),
    message: input.giftMessage,
  });
  const resolvedDeliveryZone = input.deliveryZone?.trim() || null;
  const requestedCode = input.promoOrReferralCode?.trim()
    ? normalizePromoOrReferralCode(input.promoOrReferralCode)
    : null;
  const productCats = requestedCode
    ? await prisma.product.findMany({
        where: { id: { in: validated.items.map((i) => i.productId) }, businessId },
        select: { id: true, category: true },
      })
    : [];
  const catMap = new Map(productCats.map((p) => [p.id, p.category]));
  const referralProgram = requestedCode ? await getReferralProgramSettings(businessId) : null;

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

    // Authoritative server-side Promo / Referral Code validation & atomic reservation
    let promoCodeId: string | null = null;
    let promoCodeApplied: string | null = null;
    let promoDiscountAmount = 0;
    let referralCodeId: string | null = null;
    let referralCodeApplied: string | null = null;
    let referralDiscountAmount = 0;
    let referralExpectedReward = 0;
    let referrerAccountId: string | null = null;
    let referrerCustomerId: string | null = null;

    if (requestedCode) {
      const promoLookup = await tx.promoCode.findUnique({
        where: { businessId_code: { businessId, code: requestedCode } },
        select: { id: true },
      });
      if (promoLookup) {
        await acquireFailClosedAdvisoryLock(tx, `${businessId}:promo:${promoLookup.id}`);
        const promo = await tx.promoCode.findUnique({
          where: { id: promoLookup.id },
        });
        if (!promo) {
          throw new Error(`PROMO_INVALID: Code "${requestedCode}" is unavailable.`);
        }
        const customerRedemptionCount =
          promo.perCustomerLimit !== null
            ? await tx.promoRedemption.count({
                where: {
                  businessId,
                  promoCodeId: promo.id,
                  status: { in: ["RESERVED", "COMPLETED"] },
                  OR: [
                    { normalizedPhone: normalized.waDigits },
                    ...(resolvedCustomerId ? [{ customerId: resolvedCustomerId }] : []),
                    ...(input.accountId ? [{ accountId: input.accountId }] : []),
                  ],
                },
              })
            : 0;
        const evalPromo = evaluatePromoCodeEligibility({
          promo: {
            id: promo.id,
            code: promo.code,
            name: promo.name,
            sourceType: promo.sourceType as PromoCodeSourceTypeValue,
            discountType: promo.discountType as PromoDiscountTypeValue,
            discountValue: Number(promo.discountValue),
            minOrderAmount: promo.minOrderAmount !== null ? Number(promo.minOrderAmount) : null,
            maxDiscountAmount: promo.maxDiscountAmount !== null ? Number(promo.maxDiscountAmount) : null,
            startsAt: promo.startsAt,
            expiresAt: promo.expiresAt,
            isUnlimitedUses: promo.isUnlimitedUses,
            maxUses: promo.maxUses,
            perCustomerLimit: promo.perCustomerLimit,
            isActive: promo.isActive,
            applicableProductIds: promo.applicableProductIds,
            applicableCategories: promo.applicableCategories,
            currentReservations: promo.currentReservations,
          },
          lines: validated.items.map((pi) => ({
            productId: pi.productId,
            category: catMap.get(pi.productId) || null,
            lineTotal: pi.lineTotal,
          })),
          merchandiseSubtotal: validated.subtotal,
          customerRedemptionCount,
          currency: validated.currency,
        });
        if (!evalPromo.valid) {
          throw new Error(`PROMO_INVALID: ${evalPromo.reason}`);
        }
        promoCodeId = promo.id;
        promoCodeApplied = promo.code;
        promoDiscountAmount = evalPromo.discountAmount;
      } else {
        const refLookup = await tx.referralCode.findUnique({
          where: { businessId_code: { businessId, code: requestedCode } },
          select: { id: true },
        });
        if (!refLookup) {
          throw new Error(`PROMO_INVALID: Code "${requestedCode}" was not recognized.`);
        }
        await acquireFailClosedAdvisoryLock(tx, `${businessId}:referral_buyer:${normalized.waDigits}`);
        await acquireFailClosedAdvisoryLock(tx, `${businessId}:referral:${refLookup.id}`);
        const referral = await tx.referralCode.findUnique({
          where: { id: refLookup.id },
          include: {
            account: { select: { id: true, customerId: true, normalizedPhone: true } },
            customer: { select: { id: true, phone: true } },
          },
        });
        if (!referral) {
          throw new Error(`REFERRAL_INVALID: Referral code "${requestedCode}" is unavailable.`);
        }
        let referrerPhone: string | null = referral.account?.normalizedPhone || null;
        if (!referrerPhone && referral.customer?.phone) {
          try {
            referrerPhone = normalizeGhanaPhone(referral.customer.phone).waDigits;
          } catch {
            referrerPhone = null;
          }
        }
        const [activeUsesCount, priorOnlinePaidCount, priorPosPaidCount, priorReferralsCount, buyerOwnReferral] =
          await Promise.all([
            tx.referralAttribution.count({
              where: {
                businessId,
                referralCodeId: referral.id,
                status: { in: ["PENDING", "REWARDED"] },
              },
            }),
            tx.onlineOrder.count({
              where: {
                businessId,
                status: { in: ["PAID", "COMPLETED"] },
                OR: [
                  { normalizedPhone: normalized.waDigits },
                  ...(resolvedCustomerId ? [{ customerId: resolvedCustomerId }] : []),
                  ...(input.accountId ? [{ accountId: input.accountId }] : []),
                ],
              },
            }),
            tx.sale.count({
              where: {
                businessId,
                status: "COMPLETED",
                paymentStatus: "PAID",
                OR: [
                  ...(resolvedCustomerId ? [{ customerId: resolvedCustomerId }] : []),
                  { customer: { phone: { contains: normalized.waDigits.slice(-9) } } },
                ],
              },
            }),
            tx.referralAttribution.count({
              where: {
                businessId,
                status: { in: ["PENDING", "REWARDED"] },
                OR: [
                  { referredNormalizedPhone: normalized.waDigits },
                  ...(resolvedCustomerId ? [{ referredCustomerId: resolvedCustomerId }] : []),
                  ...(input.accountId ? [{ referredAccountId: input.accountId }] : []),
                ],
              },
            }),
            input.accountId || resolvedCustomerId
              ? tx.referralCode.findFirst({
                  where: {
                    businessId,
                    OR: [
                      ...(input.accountId ? [{ accountId: input.accountId }] : []),
                      ...(resolvedCustomerId ? [{ customerId: resolvedCustomerId }] : []),
                    ],
                  },
                  select: { id: true },
                })
              : Promise.resolve(null),
          ]);
        const priorOrdersCount = priorOnlinePaidCount + priorPosPaidCount;

        let isCycleReferral = false;
        if (buyerOwnReferral && (referral.accountId || referral.customerId || referrerPhone)) {
          const cycleCount = await tx.referralAttribution.count({
            where: {
              businessId,
              referralCodeId: buyerOwnReferral.id,
              status: { in: ["PENDING", "REWARDED"] },
              OR: [
                ...(referrerPhone ? [{ referredNormalizedPhone: referrerPhone }] : []),
                ...(referral.customerId ? [{ referredCustomerId: referral.customerId }] : []),
                ...(referral.accountId ? [{ referredAccountId: referral.accountId }] : []),
              ],
            },
          });
          isCycleReferral = cycleCount > 0;
        }

        const evalRef = evaluateReferralEligibility({
          program: referralProgram,
          codeIsActive: referral.isActive && (referral as any).status === "APPROVED",
          codeUsageCount: activeUsesCount,
          merchandiseSubtotal: validated.subtotal,
          referrer: {
            accountId: referral.accountId,
            customerId: referral.customerId,
            normalizedPhone: referrerPhone,
          },
          buyer: {
            accountId: input.accountId || null,
            customerId: resolvedCustomerId,
            normalizedPhone: normalized.waDigits,
          },
          buyerPriorNonCancelledOrdersCount: priorOrdersCount,
          buyerPriorReferralAttributionsCount: priorReferralsCount,
          isCycleReferral,
          currency: validated.currency,
        });
        if (!evalRef.valid) {
          throw new Error(`REFERRAL_INVALID: ${evalRef.reason}`);
        }
        referralCodeId = referral.id;
        referralCodeApplied = referral.code;
        referralDiscountAmount = evalRef.welcomeDiscountAmount;
        referralExpectedReward = evalRef.expectedRewardAmount;
        referrerAccountId = referral.accountId || null;
        referrerCustomerId = referral.customerId || null;
      }
    }

    const totalDiscountAmount = Math.min(
      validated.subtotal,
      Math.round((promoDiscountAmount + referralDiscountAmount) * 100) / 100
    );
    const freeDeliveryEval = evaluateFreeDeliveryProgress({
      config: incentivesConfig,
      merchandiseSubtotal: validated.subtotal,
      discount: totalDiscountAmount,
      deliveryZone: input.deliveryZone || deliveryLocation,
    });
    const pricingSummary = computeOrderPricingSummary({
      merchandiseSubtotal: validated.subtotal,
      discount: totalDiscountAmount,
      giftWrapFee: giftWrapEval.fee,
    });

    const preOrderId = `ord_${crypto.randomBytes(12).toString("hex")}`;
    let reservedCreditPesewas = BigInt(0);
    let creditReservationExpiresAt: Date | null = null;

    // Authenticated-only online store credit reservation
    // Strict global lock hierarchy: 2. online_order_credit:{preOrderId} -> 3. cust_credit:{customerId}
    if (input.applyStoreCredit && input.accountId && resolvedCustomerId) {
      await acquireFailClosedAdvisoryLock(tx, `${businessId}:online_order_credit:${preOrderId}`);
      await acquireFailClosedAdvisoryLock(tx, `${businessId}:cust_credit:${resolvedCustomerId}`);
      const bal = await getCustomerCreditBalance(businessId, resolvedCustomerId, tx);
      const orderTotalP = toBigIntPesewas(pricingSummary.orderTotal);
      const availP = BigInt(Math.max(0, bal.balancePesewas));
      const reserveP = availP < orderTotalP ? availP : orderTotalP;
      if (reserveP > BigInt(0)) {
        const resOut = await reserveCustomerCreditInTx(tx, {
          businessId,
          customerId: resolvedCustomerId,
          onlineOrderId: preOrderId,
          orderReference,
          requestedPesewas: reserveP,
        });
        reservedCreditPesewas = resOut.reservedPesewas;
        creditReservationExpiresAt = resOut.reservationExpiresAt;
      }
    }

    const created = await tx.onlineOrder.create({
      data: {
        id: preOrderId,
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
        promoCodeId,
        promoCodeApplied,
        promoDiscountAmount: new Prisma.Decimal(promoDiscountAmount.toFixed(2)),
        referralCodeApplied,
        referralDiscountAmount: new Prisma.Decimal(referralDiscountAmount.toFixed(2)),
        discountAmount: new Prisma.Decimal(totalDiscountAmount.toFixed(2)),
        giftWrapRequested: giftWrapEval.requested,
        giftWrapFee: new Prisma.Decimal(giftWrapEval.fee.toFixed(2)),
        giftMessage: giftWrapEval.message,
        deliveryZone: resolvedDeliveryZone,
        freeDeliveryQualified: freeDeliveryEval.qualified,
        freeDeliveryThresholdApplied:
          freeDeliveryEval.active && freeDeliveryEval.threshold !== null
            ? new Prisma.Decimal(freeDeliveryEval.threshold.toFixed(2))
            : null,
        storeCreditApplied: new Prisma.Decimal(bigIntPesewasToNumber(reservedCreditPesewas)),
        creditReservationExpiresAt,
        orderTotal: new Prisma.Decimal(pricingSummary.orderTotal.toFixed(2)),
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

    if (promoCodeId) {
      await tx.promoRedemption.create({
        data: {
          businessId,
          promoCodeId,
          onlineOrderId: created.id,
          customerId: resolvedCustomerId,
          accountId: input.accountId || null,
          customerPhone: normalized.display,
          normalizedPhone: normalized.waDigits,
          status: "RESERVED",
          discountAmount: new Prisma.Decimal(promoDiscountAmount.toFixed(2)),
          orderSubtotal: new Prisma.Decimal(validated.subtotal.toFixed(2)),
        },
      });
      await tx.promoCode.update({
        where: { id: promoCodeId },
        data: { currentReservations: { increment: 1 } },
      });
    }

    if (referralCodeId) {
      await tx.referralAttribution.create({
        data: {
          businessId,
          referralCodeId,
          referrerAccountId,
          referrerCustomerId,
          referredCustomerId: resolvedCustomerId,
          referredAccountId: input.accountId || null,
          referredPhone: normalized.display,
          referredNormalizedPhone: normalized.waDigits,
          onlineOrderId: created.id,
          status: "PENDING",
          welcomeDiscountAmount: new Prisma.Decimal(referralDiscountAmount.toFixed(2)),
          rewardAmount: new Prisma.Decimal(referralExpectedReward.toFixed(2)),
        },
      });
    }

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
        message: `${customerName} (${normalized.display}) requested ${txResult.record.items.length} fragrance line(s) totaling GH₵${Number(txResult.record.orderTotal ?? txResult.record.subtotal).toFixed(2)}.`,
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
        select: {
          id: true,
          status: true,
          paymentStatus: true,
          totalAmount: true,
          amountPaid: true,
          balanceDue: true,
        },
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

  return orders.map((o) => {
    const subtotal = Number(o.subtotal);
    const promoDiscountAmount = Number(o.promoDiscountAmount || 0);
    const referralDiscountAmount = Number(o.referralDiscountAmount || 0);
    const discountAmount = Number(o.discountAmount || 0);
    const giftWrapFee = Number(o.giftWrapFee || 0);
    const orderTotal =
      o.orderTotal !== null && o.orderTotal !== undefined
        ? Number(o.orderTotal)
        : Math.max(0, Math.round((subtotal - discountAmount + giftWrapFee) * 100) / 100);

    return {
      ...o,
      subtotal,
      promoCodeApplied: o.promoCodeApplied || null,
      promoDiscountAmount,
      referralCodeApplied: o.referralCodeApplied || null,
      referralDiscountAmount,
      discountAmount,
      giftWrapRequested: Boolean(o.giftWrapRequested),
      giftWrapFee,
      giftMessage: o.giftMessage || null,
      deliveryZone: o.deliveryZone || null,
      freeDeliveryQualified: Boolean(o.freeDeliveryQualified),
      freeDeliveryThresholdApplied:
        o.freeDeliveryThresholdApplied !== null && o.freeDeliveryThresholdApplied !== undefined
          ? Number(o.freeDeliveryThresholdApplied)
          : null,
      orderTotal,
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
            amountPaid: Number(o.convertedSale.amountPaid),
            balanceDue: Number(o.convertedSale.balanceDue),
          }
        : null,
    };
  });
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

  if (targetStatus === "CANCELLED" || targetStatus === "REJECTED") {
    const promoRedemption = await prisma.promoRedemption.findUnique({
      where: { onlineOrderId: existing.id },
      select: { id: true, promoCodeId: true, status: true },
    });
    if (promoRedemption && promoRedemption.status === "RESERVED") {
      await prisma.$transaction(async (tx) => {
        await acquireFailClosedAdvisoryLock(tx, `${params.businessId}:promo:${promoRedemption.promoCodeId}`);
        const freshPromo = await tx.promoCode.findUnique({
          where: { id: promoRedemption.promoCodeId },
          select: { currentReservations: true },
        });
        await tx.promoRedemption.update({
          where: { id: promoRedemption.id },
          data: { status: "CANCELLED", cancelledAt: now },
        });
        if (freshPromo && freshPromo.currentReservations > 0) {
          await tx.promoCode.update({
            where: { id: promoRedemption.promoCodeId },
            data: { currentReservations: { decrement: 1 } },
          });
        }
      });
    }

    const referralAttr = await prisma.referralAttribution.findUnique({
      where: { onlineOrderId: existing.id },
      select: { id: true, status: true },
    });
    if (referralAttr && referralAttr.status === "PENDING") {
      await prisma.referralAttribution.update({
        where: { id: referralAttr.id },
        data: {
          status: "CANCELLED",
          reversedAt: now,
          reversalReason: `Online order ${targetStatus}`,
        },
      });
    }

    // Release any active store credit reservation (strict order: 2. online_order_credit -> 3. cust_credit)
    if (existing.customerId && Number((existing as any).storeCreditApplied || 0) > 0) {
      await prisma.$transaction(async (tx) => {
        await acquireFailClosedAdvisoryLock(tx, `${params.businessId}:online_order_credit:${existing.id}`);
        await acquireFailClosedAdvisoryLock(tx, `${params.businessId}:cust_credit:${existing.customerId}`);
        await releaseOnlineOrderCreditReservationInTx(tx, {
          businessId: params.businessId,
          customerId: existing.customerId!,
          onlineOrderId: existing.id,
          reason: `Online order ${targetStatus}`,
          actorId: params.actorId,
          terminalEventType: "RELEASE",
        });
      });
    }
  }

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
  deferPostCommit?: (fn: () => Promise<void>) => void;
}) {
  const [, order] = await Promise.all([
    ensureDefaultBusiness(params.businessId),
    prisma.onlineOrder.findFirst({
      where: { id: params.orderId, businessId: params.businessId },
      include: { items: true },
    }),
  ]);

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

  const giftWrapFee = order.giftWrapRequested ? Number(order.giftWrapFee || 0) : 0;
  const orderDiscount = Number(order.discountAmount || 0);
  const additionalDiscount = Math.max(0, Number(params.discount ?? 0));
  const effectiveDiscount = Math.min(Number(order.subtotal), Math.round((orderDiscount + additionalDiscount) * 100) / 100);

  const saleNotes = [
    `Online Order ${order.orderReference}`,
    order.promoCodeApplied
      ? `Promo ${order.promoCodeApplied} (-GH₵${Number(order.promoDiscountAmount || 0).toFixed(2)})`
      : null,
    order.referralCodeApplied
      ? `Referral ${order.referralCodeApplied} (-GH₵${Number(order.referralDiscountAmount || 0).toFixed(2)})`
      : null,
    order.deliveryLocation ? `Delivery: ${order.deliveryLocation}` : null,
    order.deliveryZone ? `Zone: ${order.deliveryZone}` : null,
    order.freeDeliveryQualified ? "Free Delivery Qualified" : null,
    order.giftWrapRequested ? `Gift Wrap (+GH₵${giftWrapFee.toFixed(2)})` : null,
    order.giftMessage ? `Gift Message: "${order.giftMessage}"` : null,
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
  const orderTotalAfterDiscount = Math.max(
    0,
    Number(order.subtotal) - effectiveDiscount + giftWrapFee
  );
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
  const sale = await createSale(
    {
      businessId: params.businessId,
      creatorId: params.actorId,
      customerId: saleCustomerId,
      discount: effectiveDiscount,
      giftWrapFee,
      giftMessage: order.giftWrapRequested ? order.giftMessage || null : null,
      freeDeliveryQualified: Boolean(order.freeDeliveryQualified),
      paymentMethod: params.paymentMethod,
      amountPaid: params.amountPaid,
      onlineOrderId: Number((order as any).storeCreditApplied || 0) > 0 ? order.id : null,
      notes: saleNotes,
      idempotencyKey: `online-order-${order.id}`,
      items: order.items.map((item) => ({
        productId: item.productId,
        quantity: item.quantity,
        unitPrice: Number(item.unitPrice),
      })),
    },
    {
      skipEnsureBusiness: true,
      deferPostCommit: params.deferPostCommit,
    }
  );

  const nextStatus: OnlineOrderStatusType =
    sale.paymentStatus === "PAID"
      ? order.status === "COMPLETED"
        ? "COMPLETED"
        : "PAID"
      : sale.paymentStatus === "PARTIAL"
      ? "PARTIALLY_PAID"
      : "AWAITING_PAYMENT";

  // Run independent post-sale record updates in parallel
  const [, , updatedOrder] = await Promise.all([
    prisma.promoRedemption.updateMany({
      where: { onlineOrderId: order.id, status: "RESERVED" },
      data: {
        saleId: sale.id,
        status: "COMPLETED",
        completedAt: new Date(),
      },
    }),
    prisma.referralAttribution.updateMany({
      where: { onlineOrderId: order.id, saleId: null },
      data: { saleId: sale.id },
    }),
    prisma.onlineOrder.update({
      where: { id: order.id },
      data: {
        customerId: saleCustomerId,
        convertedSaleId: sale.id,
        convertedAt: new Date(),
        status: nextStatus,
        ...(nextStatus === "COMPLETED" && !order.completedAt ? { completedAt: new Date() } : {}),
      },
      include: { items: true },
    }),
  ]);

  // Referral reward issuance must run strictly after ReferralAttribution.saleId is persisted,
  // and audit logging can execute concurrently with it.
  await Promise.all([
    sale.paymentStatus === "PAID"
      ? issueReferralRewardForSale(params.businessId, sale.id, params.actorId).catch((err) => {
          console.error("[StorefrontOrder] Non-blocking referral reward error:", err);
        })
      : Promise.resolve(),
    logAudit({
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
    }),
  ]);

  return { order: updatedOrder, sale, alreadyConverted: false };
}

/**
 * Records cash/MoMo/bank/card payment on delivery for an already-converted (UNPAID/PARTIAL)
 * online order and automatically marks the order COMPLETED once fully paid.
 */
export async function markOnlineOrderPaid(params: {
  orderId: string;
  businessId: string;
  actorId: string;
  paymentMethod: string;
  amountPaid?: number;
  notes?: string | null;
}) {
  await ensureDefaultBusiness(params.businessId);

  const order = await prisma.onlineOrder.findFirst({
    where: { id: params.orderId, businessId: params.businessId },
    include: {
      items: true,
      convertedSale: {
        select: {
          id: true,
          status: true,
          paymentStatus: true,
          totalAmount: true,
          amountPaid: true,
          balanceDue: true,
        },
      },
    },
  });

  if (!order) {
    throw new Error("Online order not found.");
  }
  if (!order.convertedSaleId || !order.convertedSale) {
    throw new Error("Convert this order to a sale first before marking it paid.");
  }
  if (order.convertedSale.status === "VOIDED") {
    throw new Error("Cannot mark a voided sale as paid.");
  }

  const remaining = Math.max(
    0,
    Math.round(Number(order.convertedSale.balanceDue) * 100) / 100
  );

  if (remaining <= 0 || order.convertedSale.paymentStatus === "PAID") {
    const shouldComplete = !["COMPLETED", "CANCELLED", "REJECTED"].includes(order.status);
    const updatedOrder = shouldComplete
      ? await prisma.onlineOrder.update({
          where: { id: order.id },
          data: {
            status: "COMPLETED",
            completedAt: order.completedAt || new Date(),
          },
          include: { items: true },
        })
      : order;
    return { order: updatedOrder, sale: order.convertedSale, alreadyPaid: true };
  }

  const requestedAmount =
    params.amountPaid !== undefined && params.amountPaid !== null
      ? Math.round(Number(params.amountPaid) * 100) / 100
      : remaining;

  if (!Number.isFinite(requestedAmount) || requestedAmount <= 0) {
    throw new Error("Payment amount must be greater than zero.");
  }
  if (requestedAmount > remaining + 0.001) {
    throw new Error(
      `Payment amount (${requestedAmount.toFixed(2)}) exceeds remaining balance (${remaining.toFixed(2)}).`
    );
  }

  const payAmount = Math.min(requestedAmount, remaining);
  const method = normalizePaymentMethod(params.paymentMethod);

  await recordSalePayments({
    businessId: params.businessId,
    saleId: order.convertedSale.id,
    collectorId: params.actorId,
    payments: [
      {
        paymentMethod: method,
        amount: payAmount,
        notes:
          params.notes?.trim() ||
          `Payment on delivery for Online Order ${order.orderReference}`,
      },
    ],
    idempotencyKey: `pod_${order.id}_${Math.round(payAmount * 100)}_${Math.round(remaining * 100)}`,
    notes: `Payment on delivery for Online Order ${order.orderReference}`,
    autoPostLedger: true,
    isCheckoutPayment: false,
  });

  const updatedSale = await prisma.sale.findUnique({
    where: { id: order.convertedSale.id },
  });
  if (!updatedSale) {
    throw new Error("Linked sale record not found after payment.");
  }

  const nextStatus: OnlineOrderStatusType =
    updatedSale.paymentStatus === "PAID" ? "COMPLETED" : "PARTIALLY_PAID";

  const updatedOrder = await prisma.onlineOrder.update({
    where: { id: order.id },
    data: {
      status: nextStatus,
      ...(nextStatus === "COMPLETED" && !order.completedAt
        ? { completedAt: new Date() }
        : {}),
    },
    include: { items: true },
  });

  await Promise.all([
    updatedSale.paymentStatus === "PAID"
      ? issueReferralRewardForSale(params.businessId, updatedSale.id, params.actorId).catch(
          (err) => {
            console.error("[StorefrontOrder] Non-blocking referral reward error:", err);
          }
        )
      : Promise.resolve(),
    logAudit({
      businessId: params.businessId,
      userId: params.actorId,
      action:
        nextStatus === "COMPLETED"
          ? "ONLINE_ORDER_PAID_AND_COMPLETED"
          : "ONLINE_ORDER_PARTIAL_PAYMENT_RECORDED",
      entityType: "ONLINE_ORDER",
      entityId: order.id,
      details: {
        orderReference: order.orderReference,
        saleId: updatedSale.id,
        amountPaid: payAmount,
        paymentMethod: method,
        salePaymentStatus: updatedSale.paymentStatus,
        orderStatus: nextStatus,
      },
    }),
  ]);

  return { order: updatedOrder, sale: updatedSale, alreadyPaid: false };
}
