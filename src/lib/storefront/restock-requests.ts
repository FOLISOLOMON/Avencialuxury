import { prisma, DEFAULT_BUSINESS_ID, ensureDefaultBusiness } from "@/lib/db/prisma";
import { formatGhanaPhoneNumber } from "@/lib/utils";
import { findActiveCustomerByNormalizedPhone } from "@/lib/services/customer-dedupe-core";
import { acquireFailClosedAdvisoryLock } from "@/lib/inventory/locking";
import { createNotification } from "@/lib/services/notifications";
import { logAudit } from "@/lib/services/audit";
import { getNewStockMatchWhatsAppUrl, cleanPhoneForWhatsApp } from "@/lib/mobile/whatsapp";
import { normalizeGhanaPhone } from "@/lib/connect/contact";
import { areCustomerNamesCompatible } from "./order-core";
import {
  RESTOCK_WAITLIST_CONSENT_TEXT,
  resolveWaitlistCustomerStrategy,
  validateRestockRegistrationInput,
} from "./restock-requests-core";

export * from "./restock-requests-core";

export async function registerPublicRestockInterest(input: {
  businessId?: string;
  productId: string;
  customerName: string;
  customerPhone: string;
  consentAccepted: boolean;
  accountId?: string | null;
}) {
  const businessId = input.businessId || DEFAULT_BUSINESS_ID;
  await ensureDefaultBusiness(businessId);

  const validated = validateRestockRegistrationInput(
    {
      productId: input.productId,
      customerName: input.customerName,
      customerPhone: input.customerPhone,
      consentAccepted: input.consentAccepted,
    },
    normalizeGhanaPhone
  );

  // Verify active storefront-eligible product and confirm it is genuinely OUT_OF_STOCK
  const product = await prisma.product.findFirst({
    where: {
      id: validated.productId,
      businessId,
      isActive: true,
    },
    select: {
      id: true,
      name: true,
      brand: true,
      size: true,
      sellingPrice: true,
      batchItems: {
        where: {
          quantityRemaining: { gt: 0 },
          batch: { businessId, status: "ACTIVE" },
        },
        select: { quantityRemaining: true },
      },
    },
  });

  if (!product || Number(product.sellingPrice) <= 0) {
    throw new Error("PRODUCT_NOT_FOUND: This fragrance is not available on the storefront.");
  }

  const availableQty = product.batchItems.reduce(
    (sum, bi) => sum + Number(bi.quantityRemaining || 0),
    0
  );
  if (availableQty > 0) {
    throw new Error(
      "PRODUCT_IN_STOCK: Good news — this fragrance is currently in stock and ready to add to your bag."
    );
  }

  const customerLookupPhone =
    formatGhanaPhoneNumber(validated.normalizedPhone.e164) || validated.normalizedPhone.waDigits;

  const outcome = await prisma.$transaction(
    async (tx) => {
      await acquireFailClosedAdvisoryLock(
        tx,
        `restock_waitlist:${businessId}:${product.id}:${validated.normalizedPhone.waDigits}`
      );
      await acquireFailClosedAdvisoryLock(
        tx,
        `customer_phone:${businessId}:${customerLookupPhone}`
      );

      // Check existing active registration for same phone + product
      const existingByPhone = await tx.customerInterestedProduct.findFirst({
        where: {
          businessId,
          productId: product.id,
          status: "ACTIVE",
          normalizedPhone: validated.normalizedPhone.waDigits,
        },
        select: { id: true, notifyOnRestock: true },
      });

      if (existingByPhone) {
        if (!existingByPhone.notifyOnRestock) {
          await tx.customerInterestedProduct.update({
            where: { id: existingByPhone.id },
            data: {
              notifyOnRestock: true,
              notifyConsentRecordedAt: new Date(),
            },
          });
        }
        return {
          alreadyRegistered: true,
          interestId: existingByPhone.id,
          productName: product.name,
          customerId: null as string | null,
        };
      }

      // Check authenticated storefront customer account link first
      let matchedCustomer: { id: string; name: string } | null = null;
      if (input.accountId) {
        const account = await tx.storefrontCustomerAccount.findFirst({
          where: { id: input.accountId, businessId },
          include: { customer: { select: { id: true, name: true, isActive: true } } },
        });
        if (account?.customer?.isActive && account.normalizedPhone === validated.normalizedPhone.waDigits) {
          matchedCustomer = { id: account.customer.id, name: account.customer.name };
        }
      }

      if (!matchedCustomer) {
        const existingCustomers = await tx.customer.findMany({
          where: { businessId, isActive: true, phone: { not: null } },
          select: { id: true, businessId: true, name: true, phone: true, isActive: true },
          orderBy: { createdAt: "asc" },
        });

        const phoneMatched = findActiveCustomerByNormalizedPhone(
          existingCustomers,
          validated.normalizedPhone.e164,
          formatGhanaPhoneNumber,
          businessId
        );
        if (phoneMatched) {
          matchedCustomer = { id: phoneMatched.id, name: phoneMatched.name };
        }
      }

      const strategy = resolveWaitlistCustomerStrategy({
        matchedCustomer,
        submittedName: validated.customerName,
        formattedPhone: validated.normalizedPhone.display,
        namesCompatibleFn: areCustomerNamesCompatible,
      });

      let resolvedCustomerId: string;
      if (strategy.action === "USE_EXISTING") {
        resolvedCustomerId = strategy.customerId;
      } else if (strategy.action === "CREATE_NEW") {
        const created = await tx.customer.create({
          data: {
            businessId,
            name: validated.customerName,
            phone: customerLookupPhone,
            notes: "Created from Avencia Storefront Notify-Me restock waitlist.",
          },
          select: { id: true },
        });
        resolvedCustomerId = created.id;
      } else {
        // Conflict-safe isolation: NEVER merge mismatched phone/name customers
        const isolated = await tx.customer.create({
          data: {
            businessId,
            name: validated.customerName,
            phone: null,
            notes: `Storefront Notify-Me waitlist lead (entered ${validated.normalizedPhone.display}, which matched another CRM profile; kept separate).`,
          },
          select: { id: true },
        });
        resolvedCustomerId = isolated.id;
      }

      // Check existing active interest for resolvedCustomerId + productId (e.g., recorded earlier by staff)
      const existingByCustomer = await tx.customerInterestedProduct.findFirst({
        where: {
          businessId,
          customerId: resolvedCustomerId,
          productId: product.id,
          status: "ACTIVE",
        },
        select: { id: true },
      });

      if (existingByCustomer) {
        await tx.customerInterestedProduct.update({
          where: { id: existingByCustomer.id },
          data: {
            notifyOnRestock: true,
            notifyConsentRecordedAt: new Date(),
            requestedName: validated.customerName,
            requestedPhone: validated.normalizedPhone.display,
            normalizedPhone: validated.normalizedPhone.waDigits,
          },
        });
        return {
          alreadyRegistered: true,
          interestId: existingByCustomer.id,
          productName: product.name,
          customerId: resolvedCustomerId,
        };
      }

      const createdInterest = await tx.customerInterestedProduct.create({
        data: {
          businessId,
          customerId: resolvedCustomerId,
          productId: product.id,
          status: "ACTIVE",
          priority: "NORMAL",
          source: "CUSTOMER_REQUEST",
          notifyOnRestock: true,
          notifyConsentRecordedAt: new Date(),
          notes: `Storefront Back-in-Stock Waitlist (${RESTOCK_WAITLIST_CONSENT_TEXT})`,
          requestedName: validated.customerName,
          requestedPhone: validated.normalizedPhone.display,
          normalizedPhone: validated.normalizedPhone.waDigits,
          identityConflictNote: strategy.identityConflictNote,
        },
        select: { id: true },
      });

      return {
        alreadyRegistered: false,
        interestId: createdInterest.id,
        productName: product.name,
        customerId: resolvedCustomerId,
      };
    },
    { maxWait: 10000, timeout: 20000 }
  );

  if (!outcome.alreadyRegistered) {
    await createNotification({
      businessId,
      type: "RESTOCK_WAITLIST_REQUEST",
      category: "CUSTOMERS",
      severity: "INFO",
      title: "New Back-in-Stock Request",
      message: `${validated.customerName} requested a restock notification for ${product.name}.`,
      entityType: "CUSTOMER_INTERESTED_PRODUCT",
      entityId: outcome.interestId,
      actionUrl: "/customer-intelligence?tab=interests",
      actionLabel: "View Waitlist",
      dedupeKey: `RESTOCK_WAITLIST:${outcome.interestId}`,
      metadata: { productId: product.id },
    }).catch(() => {});

    await logAudit({
      businessId,
      action: "STOREFRONT_RESTOCK_WAITLIST_REGISTERED",
      entityType: "CUSTOMER_INTERESTED_PRODUCT",
      entityId: outcome.interestId,
      details: {
        productId: product.id,
        productName: product.name,
        customerId: outcome.customerId,
      },
    }).catch(() => {});
  }

  return {
    registered: true,
    alreadyRegistered: outcome.alreadyRegistered,
    productName: outcome.productName,
  };
}

/**
 * Returns waitlist interests grouped by product with live sellable stock,
 * latest CustomerStockMatch status, contact history, and manual WhatsApp link.
 */
export async function getProductGroupedWaitlist(
  businessId: string,
  options?: { status?: "ALL" | "ACTIVE" | "FULFILLED" | "CANCELLED" }
) {
  await ensureDefaultBusiness(businessId);

  const statusFilter =
    options?.status && options.status !== "ALL" ? options.status : undefined;

  const [interests, activeBatchItems, matches] = await Promise.all([
    prisma.customerInterestedProduct.findMany({
      where: {
        businessId,
        ...(statusFilter ? { status: statusFilter } : {}),
      },
      orderBy: [{ createdAt: "desc" }],
      include: {
        customer: {
          select: { id: true, name: true, phone: true, isActive: true },
        },
        product: {
          select: {
            id: true,
            name: true,
            brand: true,
            size: true,
            concentration: true,
            sellingPrice: true,
            imageUrl: true,
            isActive: true,
          },
        },
      },
    }),
    prisma.batchItem.findMany({
      where: {
        quantityRemaining: { gt: 0 },
        batch: { businessId, status: "ACTIVE" },
      },
      select: { productId: true, quantityRemaining: true },
    }),
    prisma.customerStockMatch.findMany({
      where: { businessId, supersededByMatchId: null },
      orderBy: { createdAt: "desc" },
      include: {
        contactLogs: {
          orderBy: { createdAt: "desc" },
          take: 5,
        },
      },
    }),
  ]);

  const stockByProduct = new Map<string, number>();
  for (const bi of activeBatchItems) {
    stockByProduct.set(
      bi.productId,
      (stockByProduct.get(bi.productId) || 0) + Number(bi.quantityRemaining || 0)
    );
  }

  const latestMatchByPair = new Map<string, (typeof matches)[number]>();
  for (const m of matches) {
    const key = `${m.productId}:${m.customerId}`;
    if (!latestMatchByPair.has(key)) {
      latestMatchByPair.set(key, m);
    }
  }

  const productGroups = new Map<
    string,
    {
      productId: string;
      productName: string;
      productBrand: string | null;
      productSize: string | null;
      productImageUrl: string | null;
      sellingPrice: number;
      availableQuantity: number;
      isInStock: boolean;
      interestedCount: number;
      contactedCount: number;
      readyToNotifyCount: number;
      customers: Array<{
        interestId: string;
        customerId: string;
        customerName: string;
        whatsappNumber: string | null;
        source: string;
        status: string;
        priority: string;
        notifyOnRestock: boolean;
        requestedAt: string;
        identityConflictNote: string | null;
        notes: string | null;
        matchId: string | null;
        contactStatus: string;
        whatsappOpenedAt: string | null;
        contactedAt: string | null;
        contactLogs: Array<{
          id: string;
          newStatus: string;
          note: string | null;
          createdAt: string;
        }>;
        manualWhatsAppUrl: string | null;
      }>;
    }
  >();

  for (const item of interests) {
    if (!item.product || !item.customer) continue;
    const pid = item.product.id;
    const availableQuantity = stockByProduct.get(pid) || 0;
    const isInStock = item.product.isActive && availableQuantity > 0;

    if (!productGroups.has(pid)) {
      productGroups.set(pid, {
        productId: pid,
        productName: item.product.name,
        productBrand: item.product.brand || null,
        productSize: item.product.size || null,
        productImageUrl: item.product.imageUrl || null,
        sellingPrice: Number(item.product.sellingPrice || 0),
        availableQuantity,
        isInStock,
        interestedCount: 0,
        contactedCount: 0,
        readyToNotifyCount: 0,
        customers: [],
      });
    }

    const group = productGroups.get(pid)!;
    const pairMatch = latestMatchByPair.get(`${pid}:${item.customerId}`) || null;
    const contactStatus = pairMatch?.contactStatus || "NOT_CONTACTED";
    const displayName = item.requestedName || item.customer.name;
    const whatsappNumber = item.requestedPhone || item.customer.phone || null;
    const cleaned = cleanPhoneForWhatsApp(whatsappNumber);

    const manualWhatsAppUrl =
      isInStock && cleaned
        ? getNewStockMatchWhatsAppUrl({
            customerName: displayName,
            customerPhone: whatsappNumber,
            productId: pid,
            productIsActive: item.product.isActive,
            productName: item.product.name,
            brand: item.product.brand,
            concentration: item.product.concentration,
            size: item.product.size,
            sellingPrice: Number(item.product.sellingPrice || 0),
            imageUrl: item.product.imageUrl,
            matchReasonSummary: "You requested to be notified when this fragrance returned in stock.",
          })
        : null;

    group.interestedCount++;
    if (["WHATSAPP_OPENED", "MARKED_CONTACTED", "CUSTOMER_RESPONDED", "PURCHASED"].includes(contactStatus)) {
      group.contactedCount++;
    }
    if (isInStock && item.status === "ACTIVE" && contactStatus === "NOT_CONTACTED" && item.notifyOnRestock) {
      group.readyToNotifyCount++;
    }

    group.customers.push({
      interestId: item.id,
      customerId: item.customerId,
      customerName: displayName,
      whatsappNumber,
      source: item.source,
      status: item.status,
      priority: item.priority,
      notifyOnRestock: item.notifyOnRestock,
      requestedAt: item.createdAt.toISOString(),
      identityConflictNote: item.identityConflictNote || null,
      notes: item.notes || null,
      matchId: pairMatch?.id || null,
      contactStatus,
      whatsappOpenedAt: pairMatch?.whatsappOpenedAt ? pairMatch.whatsappOpenedAt.toISOString() : null,
      contactedAt: pairMatch?.contactedAt ? pairMatch.contactedAt.toISOString() : null,
      contactLogs: (pairMatch?.contactLogs || []).map((cl) => ({
        id: cl.id,
        newStatus: cl.newStatus,
        note: cl.note || null,
        createdAt: cl.createdAt.toISOString(),
      })),
      manualWhatsAppUrl,
    });
  }

  return Array.from(productGroups.values()).sort((a, b) => {
    if (a.readyToNotifyCount !== b.readyToNotifyCount) {
      return b.readyToNotifyCount - a.readyToNotifyCount;
    }
    return b.interestedCount - a.interestedCount;
  });
}
