import { Prisma } from "@prisma/client";

export type RankedPreferenceItem = {
  value: string;
  count: number;
  lastPurchasedAt: string;
};

export type DerivedPurchasedProductItem = {
  productId: string;
  name: string;
  brand: string | null;
  category: string | null;
  size: string | null;
  netQuantity: number;
  netSpend: number;
  lastPurchasedAt: string;
};

export type DerivedPreferencesSummary = {
  derivedPreferredBrands: RankedPreferenceItem[];
  derivedFragranceFamilies: RankedPreferenceItem[];
  derivedFragranceNotes: RankedPreferenceItem[];
  derivedCategories: RankedPreferenceItem[];
  derivedConcentrations: RankedPreferenceItem[];
  derivedBottleSizes: RankedPreferenceItem[];
  derivedPurchasedProducts: DerivedPurchasedProductItem[];
  derivedAverageSpend: number | null;
  derivedLastPurchaseAt: Date | null;
  derivedValidOrderCount: number;
  derivedNetUnitsCount: number;
};

export interface SaleHistoryInput {
  id: string;
  status: string;
  saleDate: Date | string;
  totalAmount?: any;
  saleItems: Array<{
    id: string;
    productId: string;
    quantity: number;
    revenue: any;
    product?: {
      id: string;
      name: string;
      brand?: string | null;
      category?: string | null;
      size?: string | null;
      fragranceFamily?: string | null;
      fragranceNotes?: string[] | null;
      concentration?: string | null;
    } | null;
    refundItems?: Array<{
      quantity: number;
      refundAmount?: any;
      refundAmountPesewas?: bigint | number | null;
    }>;
  }>;
}

const VALID_PURCHASE_SALE_STATUSES = new Set(["COMPLETED", "PARTIAL", "UNPAID"]);

/**
 * Normalizes a list of string tags/attributes by trimming whitespace,
 * dropping blanks, and deduplicating case-insensitively (first casing wins).
 */
export function normalizeStringList(values?: Array<string | null | undefined> | null): string[] {
  if (!Array.isArray(values)) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of values) {
    if (typeof raw !== "string") continue;
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(trimmed);
  }
  return result;
}

function toNumeric(val: any): number {
  if (val === null || val === undefined) return 0;
  if (typeof val === "number") return Number.isFinite(val) ? val : 0;
  if (typeof val === "bigint") return Number(val);
  if (typeof val?.toNumber === "function") return val.toNumber();
  const parsed = Number(val);
  return Number.isFinite(parsed) ? parsed : 0;
}

function addFrequency(
  map: Map<string, { value: string; count: number; lastPurchasedAt: string }>,
  rawValue: string | null | undefined,
  weight: number,
  saleDateIso: string
) {
  if (!rawValue || typeof rawValue !== "string") return;
  const trimmed = rawValue.trim();
  if (!trimmed || weight <= 0) return;
  const key = trimmed.toLowerCase();
  const existing = map.get(key);
  if (existing) {
    existing.count += weight;
    if (saleDateIso > existing.lastPurchasedAt) {
      existing.lastPurchasedAt = saleDateIso;
    }
  } else {
    map.set(key, {
      value: trimmed,
      count: weight,
      lastPurchasedAt: saleDateIso,
    });
  }
}

function sortRankedMap(
  map: Map<string, { value: string; count: number; lastPurchasedAt: string }>
): RankedPreferenceItem[] {
  return Array.from(map.values()).sort((a, b) => {
    if (b.count !== a.count) return b.count - a.count;
    if (b.lastPurchasedAt !== a.lastPurchasedAt) {
      return b.lastPurchasedAt > a.lastPurchasedAt ? 1 : -1;
    }
    return a.value.localeCompare(b.value);
  });
}

/**
 * Pure, deterministic computation of purchase-derived preferences from sales history.
 * - Includes only COMPLETED, PARTIAL, and UNPAID sales (excludes VOIDED and REFUNDED).
 * - Deducts per-line refunded quantities and revenue from SaleRefundItem records.
 * - Never fabricates missing product attributes.
 */
export function computeDerivedPreferencesFromSales(
  sales: SaleHistoryInput[]
): DerivedPreferencesSummary {
  const brandMap = new Map<string, RankedPreferenceItem>();
  const familyMap = new Map<string, RankedPreferenceItem>();
  const notesMap = new Map<string, RankedPreferenceItem>();
  const categoryMap = new Map<string, RankedPreferenceItem>();
  const concentrationMap = new Map<string, RankedPreferenceItem>();
  const sizeMap = new Map<string, RankedPreferenceItem>();
  const productMap = new Map<string, DerivedPurchasedProductItem>();

  let validOrderCount = 0;
  let netUnitsCount = 0;
  let totalNetSpend = 0;
  let latestPurchaseDate: Date | null = null;

  for (const sale of sales || []) {
    if (!VALID_PURCHASE_SALE_STATUSES.has(sale.status)) {
      continue;
    }

    const saleDateObj = sale.saleDate instanceof Date ? sale.saleDate : new Date(sale.saleDate);
    const saleDateIso = Number.isNaN(saleDateObj.getTime())
      ? new Date(0).toISOString()
      : saleDateObj.toISOString();

    let saleNetUnits = 0;
    let saleNetSpend = 0;

    for (const item of sale.saleItems || []) {
      const originalQty = Math.max(0, Number(item.quantity || 0));
      if (originalQty <= 0) continue;

      const refundItems = item.refundItems || [];
      const refundedQty = refundItems.reduce(
        (sum, ri) => sum + Math.max(0, Number(ri.quantity || 0)),
        0
      );
      const netQty = Math.max(0, originalQty - refundedQty);
      if (netQty <= 0) continue;

      const grossRevenue = Math.max(0, toNumeric(item.revenue));
      const explicitRefundRevenue = refundItems.reduce((sum, ri) => {
        if (ri.refundAmountPesewas !== null && ri.refundAmountPesewas !== undefined) {
          return sum + Math.max(0, toNumeric(ri.refundAmountPesewas) / 100);
        }
        return sum + Math.max(0, toNumeric(ri.refundAmount));
      }, 0);

      const netRevenue =
        refundedQty > 0 && explicitRefundRevenue > 0
          ? Math.max(0, Math.round((grossRevenue - explicitRefundRevenue) * 100) / 100)
          : Math.max(0, Math.round(grossRevenue * (netQty / originalQty) * 100) / 100);

      saleNetUnits += netQty;
      saleNetSpend += netRevenue;

      const product = item.product;
      if (product) {
        addFrequency(brandMap, product.brand, netQty, saleDateIso);
        addFrequency(familyMap, product.fragranceFamily, netQty, saleDateIso);
        addFrequency(categoryMap, product.category, netQty, saleDateIso);
        addFrequency(concentrationMap, product.concentration, netQty, saleDateIso);
        addFrequency(sizeMap, product.size, netQty, saleDateIso);

        for (const note of normalizeStringList(product.fragranceNotes)) {
          addFrequency(notesMap, note, netQty, saleDateIso);
        }

        const existingProd = productMap.get(product.id);
        if (existingProd) {
          existingProd.netQuantity += netQty;
          existingProd.netSpend = Math.round((existingProd.netSpend + netRevenue) * 100) / 100;
          if (saleDateIso > existingProd.lastPurchasedAt) {
            existingProd.lastPurchasedAt = saleDateIso;
          }
        } else {
          productMap.set(product.id, {
            productId: product.id,
            name: product.name,
            brand: product.brand ?? null,
            category: product.category ?? null,
            size: product.size ?? null,
            netQuantity: netQty,
            netSpend: netRevenue,
            lastPurchasedAt: saleDateIso,
          });
        }
      }
    }

    if (saleNetUnits > 0) {
      validOrderCount += 1;
      netUnitsCount += saleNetUnits;
      totalNetSpend = Math.round((totalNetSpend + saleNetSpend) * 100) / 100;
      if (!Number.isNaN(saleDateObj.getTime())) {
        if (!latestPurchaseDate || saleDateObj > latestPurchaseDate) {
          latestPurchaseDate = saleDateObj;
        }
      }
    }
  }

  const derivedPurchasedProducts = Array.from(productMap.values()).sort((a, b) => {
    if (b.netQuantity !== a.netQuantity) return b.netQuantity - a.netQuantity;
    if (b.lastPurchasedAt !== a.lastPurchasedAt) {
      return b.lastPurchasedAt > a.lastPurchasedAt ? 1 : -1;
    }
    return a.name.localeCompare(b.name);
  });

  const derivedAverageSpend =
    validOrderCount > 0 ? Math.round((totalNetSpend / validOrderCount) * 100) / 100 : null;

  return {
    derivedPreferredBrands: sortRankedMap(brandMap),
    derivedFragranceFamilies: sortRankedMap(familyMap),
    derivedFragranceNotes: sortRankedMap(notesMap),
    derivedCategories: sortRankedMap(categoryMap),
    derivedConcentrations: sortRankedMap(concentrationMap),
    derivedBottleSizes: sortRankedMap(sizeMap),
    derivedPurchasedProducts,
    derivedAverageSpend,
    derivedLastPurchaseAt: latestPurchaseDate,
    derivedValidOrderCount: validOrderCount,
    derivedNetUnitsCount: netUnitsCount,
  };
}

export interface UpsertManualPreferencesInput {
  businessId: string;
  customerId: string;
  actorId?: string | null;
  manualPreferredBrands?: string[];
  manualFragranceFamilies?: string[];
  manualFragranceNotes?: string[];
  manualCategories?: string[];
  manualConcentrations?: string[];
  manualBottleSizes?: string[];
  manualOccasions?: string[];
  budgetMin?: number | null;
  budgetMax?: number | null;
  staffNotes?: string | null;
}

export interface UpdateGeneralConsentInput {
  businessId: string;
  customerId: string;
  actorId?: string | null;
  generalNewStockConsent: boolean;
  generalConsentNotes?: string | null;
}

export interface AddCustomerInterestInput {
  businessId: string;
  customerId: string;
  productId: string;
  actorId?: string | null;
  priority?: "NORMAL" | "HIGH";
  source?: "STAFF_RECORDED" | "CUSTOMER_REQUEST";
  notifyOnRestock?: boolean;
  notes?: string | null;
}

export interface UpdateCustomerInterestInput {
  id: string;
  businessId: string;
  actorId?: string | null;
  status?: "ACTIVE" | "FULFILLED" | "CANCELLED";
  priority?: "NORMAL" | "HIGH";
  notifyOnRestock?: boolean;
  notes?: string | null;
  cancelReason?: string | null;
  fulfilledBySaleId?: string | null;
}

export interface CustomerIntelligenceDeps {
  db: any;
  ensureBusiness?: (businessId: string) => Promise<any>;
  audit?: (params: {
    businessId: string;
    userId?: string | null;
    action: string;
    entityType: string;
    entityId?: string | null;
    details?: Record<string, any> | null;
  }) => Promise<void>;
}

export function createCustomerIntelligenceService(deps: CustomerIntelligenceDeps) {
  const db = deps.db;
  const ensureBiz = deps.ensureBusiness || (async () => {});
  const auditFn = deps.audit || (async () => {});

  async function requireTenantCustomer(businessId: string, customerId: string) {
    const customer = await db.customer.findFirst({
      where: { id: customerId, businessId },
    });
    if (!customer) {
      throw new Error("CUSTOMER_NOT_FOUND: Customer not found or belongs to another business.");
    }
    return customer;
  }

  async function requireTenantProduct(businessId: string, productId: string) {
    const product = await db.product.findFirst({
      where: { id: productId, businessId },
    });
    if (!product) {
      throw new Error("PRODUCT_NOT_FOUND: Product not found or belongs to another business.");
    }
    return product;
  }

  function formatProfileResponse(customer: any, profile: any, interests: any[]) {
    return {
      customer: {
        id: customer.id,
        businessId: customer.businessId,
        name: customer.name,
        phone: customer.phone,
        email: customer.email,
        notes: customer.notes,
        isActive: customer.isActive,
      },
      consent: {
        generalNewStockConsent: profile?.generalNewStockConsent ?? false,
        generalConsentUpdatedAt: profile?.generalConsentUpdatedAt ?? null,
        generalConsentUpdatedById: profile?.generalConsentUpdatedById ?? null,
        generalConsentNotes: profile?.generalConsentNotes ?? null,
      },
      manualPreferences: {
        preferredBrands: profile?.manualPreferredBrands ?? [],
        fragranceFamilies: profile?.manualFragranceFamilies ?? [],
        fragranceNotes: profile?.manualFragranceNotes ?? [],
        categories: profile?.manualCategories ?? [],
        concentrations: profile?.manualConcentrations ?? [],
        bottleSizes: profile?.manualBottleSizes ?? [],
        occasions: profile?.manualOccasions ?? [],
        budgetMin: profile?.budgetMin !== null && profile?.budgetMin !== undefined ? toNumeric(profile.budgetMin) : null,
        budgetMax: profile?.budgetMax !== null && profile?.budgetMax !== undefined ? toNumeric(profile.budgetMax) : null,
        staffNotes: profile?.staffNotes ?? null,
        updatedAt: profile?.manualUpdatedAt ?? null,
        updatedById: profile?.manualUpdatedById ?? null,
      },
      derivedPreferences: {
        preferredBrands: Array.isArray(profile?.derivedPreferredBrands) ? profile.derivedPreferredBrands : [],
        fragranceFamilies: Array.isArray(profile?.derivedFragranceFamilies) ? profile.derivedFragranceFamilies : [],
        fragranceNotes: Array.isArray(profile?.derivedFragranceNotes) ? profile.derivedFragranceNotes : [],
        categories: Array.isArray(profile?.derivedCategories) ? profile.derivedCategories : [],
        concentrations: Array.isArray(profile?.derivedConcentrations) ? profile.derivedConcentrations : [],
        bottleSizes: Array.isArray(profile?.derivedBottleSizes) ? profile.derivedBottleSizes : [],
        purchasedProducts: Array.isArray(profile?.derivedPurchasedProducts) ? profile.derivedPurchasedProducts : [],
        averageSpend:
          profile?.derivedAverageSpend !== null && profile?.derivedAverageSpend !== undefined
            ? toNumeric(profile.derivedAverageSpend)
            : null,
        lastPurchaseAt: profile?.derivedLastPurchaseAt ?? null,
        validOrderCount: profile?.derivedValidOrderCount ?? 0,
        netUnitsCount: profile?.derivedNetUnitsCount ?? 0,
        updatedAt: profile?.derivedUpdatedAt ?? null,
      },
      interests,
    };
  }

  async function getCustomerIntelligenceProfile(businessId: string, customerId: string) {
    await ensureBiz(businessId);
    const customer = await requireTenantCustomer(businessId, customerId);

    const [profile, interests] = await Promise.all([
      db.customerPreferenceProfile.findFirst({
        where: { businessId, customerId },
      }),
      db.customerInterestedProduct.findMany({
        where: { businessId, customerId },
        orderBy: { createdAt: "desc" },
        include: {
          product: {
            select: {
              id: true,
              name: true,
              brand: true,
              category: true,
              size: true,
              concentration: true,
              fragranceFamily: true,
              sellingPrice: true,
              imageUrl: true,
              isActive: true,
            },
          },
        },
      }),
    ]);

    return formatProfileResponse(customer, profile, interests);
  }

  async function listCustomerIntelligenceProfiles(
    businessId: string,
    filters?: {
      search?: string;
      consent?: "ALL" | "OPTED_IN" | "NOT_OPTED_IN";
      hasInterests?: boolean;
    }
  ) {
    await ensureBiz(businessId);

    const where: any = {
      businessId,
      isActive: true,
    };

    if (filters?.search && filters.search.trim()) {
      const q = filters.search.trim();
      where.OR = [
        { name: { contains: q, mode: "insensitive" } },
        { phone: { contains: q, mode: "insensitive" } },
        { email: { contains: q, mode: "insensitive" } },
      ];
    }

    const customers = await db.customer.findMany({
      where,
      orderBy: { createdAt: "desc" },
      include: {
        preferenceProfile: true,
        interestedProducts: {
          where: { status: "ACTIVE" },
          include: {
            product: {
              select: {
                id: true,
                name: true,
                brand: true,
                size: true,
                sellingPrice: true,
              },
            },
          },
        },
      },
    });

    const mapped = customers.map((c: any) =>
      formatProfileResponse(c, c.preferenceProfile, c.interestedProducts || [])
    );

    return mapped.filter((row: any) => {
      if (filters?.consent === "OPTED_IN" && !row.consent.generalNewStockConsent) return false;
      if (filters?.consent === "NOT_OPTED_IN" && row.consent.generalNewStockConsent) return false;
      if (filters?.hasInterests && row.interests.length === 0) return false;
      return true;
    });
  }

  async function upsertManualPreferences(input: UpsertManualPreferencesInput) {
    await ensureBiz(input.businessId);
    await requireTenantCustomer(input.businessId, input.customerId);

    if (
      input.budgetMin !== undefined &&
      input.budgetMin !== null &&
      (!Number.isFinite(input.budgetMin) || input.budgetMin < 0)
    ) {
      throw new Error("INVALID_BUDGET: budgetMin must be a non-negative number.");
    }
    if (
      input.budgetMax !== undefined &&
      input.budgetMax !== null &&
      (!Number.isFinite(input.budgetMax) || input.budgetMax < 0)
    ) {
      throw new Error("INVALID_BUDGET: budgetMax must be a non-negative number.");
    }
    if (
      input.budgetMin !== undefined &&
      input.budgetMin !== null &&
      input.budgetMax !== undefined &&
      input.budgetMax !== null &&
      input.budgetMin > input.budgetMax
    ) {
      throw new Error("INVALID_BUDGET_RANGE: budgetMin cannot exceed budgetMax.");
    }

    const now = new Date();
    const manualData: Record<string, any> = {
      manualUpdatedAt: now,
      manualUpdatedById: input.actorId || null,
    };

    if (input.manualPreferredBrands !== undefined) {
      manualData.manualPreferredBrands = normalizeStringList(input.manualPreferredBrands);
    }
    if (input.manualFragranceFamilies !== undefined) {
      manualData.manualFragranceFamilies = normalizeStringList(input.manualFragranceFamilies);
    }
    if (input.manualFragranceNotes !== undefined) {
      manualData.manualFragranceNotes = normalizeStringList(input.manualFragranceNotes);
    }
    if (input.manualCategories !== undefined) {
      manualData.manualCategories = normalizeStringList(input.manualCategories);
    }
    if (input.manualConcentrations !== undefined) {
      manualData.manualConcentrations = normalizeStringList(input.manualConcentrations);
    }
    if (input.manualBottleSizes !== undefined) {
      manualData.manualBottleSizes = normalizeStringList(input.manualBottleSizes);
    }
    if (input.manualOccasions !== undefined) {
      manualData.manualOccasions = normalizeStringList(input.manualOccasions);
    }
    if (input.budgetMin !== undefined) {
      manualData.budgetMin =
        input.budgetMin === null ? null : new Prisma.Decimal(Math.round(input.budgetMin * 100) / 100);
    }
    if (input.budgetMax !== undefined) {
      manualData.budgetMax =
        input.budgetMax === null ? null : new Prisma.Decimal(Math.round(input.budgetMax * 100) / 100);
    }
    if (input.staffNotes !== undefined) {
      manualData.staffNotes = input.staffNotes?.trim() || null;
    }

    const existing = await db.customerPreferenceProfile.findFirst({
      where: { businessId: input.businessId, customerId: input.customerId },
    });

    const saved = existing
      ? await db.customerPreferenceProfile.update({
          where: { id: existing.id },
          data: manualData,
        })
      : await db.customerPreferenceProfile.create({
          data: {
            businessId: input.businessId,
            customerId: input.customerId,
            generalNewStockConsent: false,
            ...manualData,
          },
        });

    await auditFn({
      businessId: input.businessId,
      userId: input.actorId || null,
      action: "CUSTOMER_MANUAL_PREFERENCES_UPDATED",
      entityType: "CUSTOMER",
      entityId: input.customerId,
      details: {
        profileId: saved.id,
        updatedFields: Object.keys(manualData),
      },
    });

    return getCustomerIntelligenceProfile(input.businessId, input.customerId);
  }

  async function updateGeneralConsent(input: UpdateGeneralConsentInput) {
    await ensureBiz(input.businessId);
    await requireTenantCustomer(input.businessId, input.customerId);

    const now = new Date();
    const consentData = {
      generalNewStockConsent: Boolean(input.generalNewStockConsent),
      generalConsentUpdatedAt: now,
      generalConsentUpdatedById: input.actorId || null,
      generalConsentNotes:
        input.generalConsentNotes !== undefined
          ? input.generalConsentNotes?.trim() || null
          : undefined,
    };

    const existing = await db.customerPreferenceProfile.findFirst({
      where: { businessId: input.businessId, customerId: input.customerId },
    });

    const saved = existing
      ? await db.customerPreferenceProfile.update({
          where: { id: existing.id },
          data: consentData,
        })
      : await db.customerPreferenceProfile.create({
          data: {
            businessId: input.businessId,
            customerId: input.customerId,
            generalNewStockConsent: consentData.generalNewStockConsent,
            generalConsentUpdatedAt: consentData.generalConsentUpdatedAt,
            generalConsentUpdatedById: consentData.generalConsentUpdatedById,
            generalConsentNotes: consentData.generalConsentNotes ?? null,
          },
        });

    await auditFn({
      businessId: input.businessId,
      userId: input.actorId || null,
      action: "CUSTOMER_GENERAL_CONSENT_UPDATED",
      entityType: "CUSTOMER",
      entityId: input.customerId,
      details: {
        profileId: saved.id,
        generalNewStockConsent: saved.generalNewStockConsent,
      },
    });

    return getCustomerIntelligenceProfile(input.businessId, input.customerId);
  }

  /**
   * Recomputes automatically derived preferences from valid net purchase history.
   * NEVER touches manually recorded preferences or generalNewStockConsent.
   */
  async function recomputeCustomerDerivedPreferences(businessId: string, customerId: string) {
    await ensureBiz(businessId);
    await requireTenantCustomer(businessId, customerId);

    const sales = await db.sale.findMany({
      where: {
        businessId,
        customerId,
      },
      orderBy: { saleDate: "desc" },
      include: {
        saleItems: {
          include: {
            product: {
              select: {
                id: true,
                name: true,
                brand: true,
                category: true,
                size: true,
                fragranceFamily: true,
                fragranceNotes: true,
                concentration: true,
              },
            },
            refundItems: {
              select: {
                quantity: true,
                refundAmount: true,
                refundAmountPesewas: true,
              },
            },
          },
        },
      },
    });

    const computed = computeDerivedPreferencesFromSales(sales);
    const now = new Date();

    const derivedOnlyData = {
      derivedPreferredBrands: computed.derivedPreferredBrands,
      derivedFragranceFamilies: computed.derivedFragranceFamilies,
      derivedFragranceNotes: computed.derivedFragranceNotes,
      derivedCategories: computed.derivedCategories,
      derivedConcentrations: computed.derivedConcentrations,
      derivedBottleSizes: computed.derivedBottleSizes,
      derivedPurchasedProducts: computed.derivedPurchasedProducts,
      derivedAverageSpend:
        computed.derivedAverageSpend !== null
          ? new Prisma.Decimal(computed.derivedAverageSpend)
          : null,
      derivedLastPurchaseAt: computed.derivedLastPurchaseAt,
      derivedValidOrderCount: computed.derivedValidOrderCount,
      derivedNetUnitsCount: computed.derivedNetUnitsCount,
      derivedUpdatedAt: now,
    };

    const existing = await db.customerPreferenceProfile.findFirst({
      where: { businessId, customerId },
    });

    if (existing) {
      await db.customerPreferenceProfile.update({
        where: { id: existing.id },
        data: derivedOnlyData,
      });
    } else {
      await db.customerPreferenceProfile.create({
        data: {
          businessId,
          customerId,
          generalNewStockConsent: false,
          ...derivedOnlyData,
        },
      });
    }

    return computed;
  }

  /**
   * Records a product-specific interest / wishlist / restock request.
   * - Allows repeat requests after prior requests were FULFILLED or CANCELLED.
   * - Rejects duplicate ACTIVE requests for the same (businessId, customerId, productId).
   * - Product-specific notifyOnRestock NEVER auto-enables generalNewStockConsent.
   */
  async function addCustomerInterest(input: AddCustomerInterestInput) {
    await ensureBiz(input.businessId);
    await requireTenantCustomer(input.businessId, input.customerId);
    await requireTenantProduct(input.businessId, input.productId);

    const existingActive = await db.customerInterestedProduct.findFirst({
      where: {
        businessId: input.businessId,
        customerId: input.customerId,
        productId: input.productId,
        status: "ACTIVE",
      },
    });

    if (existingActive) {
      throw new Error(
        "ACTIVE_INTEREST_EXISTS: This customer already has an active interest request for this product."
      );
    }

    const notifyOnRestock = Boolean(input.notifyOnRestock);
    const now = new Date();

    const created = await db.customerInterestedProduct.create({
      data: {
        businessId: input.businessId,
        customerId: input.customerId,
        productId: input.productId,
        status: "ACTIVE",
        priority: input.priority || "NORMAL",
        source: input.source || "STAFF_RECORDED",
        notifyOnRestock,
        notifyConsentRecordedAt: notifyOnRestock ? now : null,
        notifyConsentRecordedById: notifyOnRestock ? input.actorId || null : null,
        notes: input.notes?.trim() || null,
        recordedById: input.actorId || null,
      },
      include: {
        customer: { select: { id: true, name: true, phone: true } },
        product: { select: { id: true, name: true, brand: true, size: true, sellingPrice: true } },
      },
    });

    await auditFn({
      businessId: input.businessId,
      userId: input.actorId || null,
      action: "CUSTOMER_INTEREST_RECORDED",
      entityType: "CUSTOMER_INTEREST",
      entityId: created.id,
      details: {
        customerId: input.customerId,
        productId: input.productId,
        priority: created.priority,
        source: created.source,
        notifyOnRestock: created.notifyOnRestock,
      },
    });

    return created;
  }

  async function updateCustomerInterest(input: UpdateCustomerInterestInput) {
    await ensureBiz(input.businessId);

    const existing = await db.customerInterestedProduct.findFirst({
      where: { id: input.id, businessId: input.businessId },
    });

    if (!existing) {
      throw new Error("INTEREST_NOT_FOUND: Interested product record not found.");
    }

    if (input.status === "ACTIVE" && existing.status !== "ACTIVE") {
      const conflictingActive = await db.customerInterestedProduct.findFirst({
        where: {
          businessId: input.businessId,
          customerId: existing.customerId,
          productId: existing.productId,
          status: "ACTIVE",
          id: { not: existing.id },
        },
      });
      if (conflictingActive) {
        throw new Error(
          "ACTIVE_INTEREST_EXISTS: Another active request for this customer and product already exists."
        );
      }
    }

    const now = new Date();
    const updateData: Record<string, any> = {};

    if (input.status !== undefined) {
      updateData.status = input.status;
      if (input.status === "FULFILLED") {
        updateData.fulfilledAt = now;
        updateData.fulfilledBySaleId = input.fulfilledBySaleId?.trim() || null;
      } else if (input.status === "CANCELLED") {
        updateData.cancelledAt = now;
        updateData.cancelReason = input.cancelReason?.trim() || null;
      }
    }

    if (input.priority !== undefined) {
      updateData.priority = input.priority;
    }

    if (input.notifyOnRestock !== undefined) {
      updateData.notifyOnRestock = Boolean(input.notifyOnRestock);
      if (input.notifyOnRestock) {
        updateData.notifyConsentRecordedAt = now;
        updateData.notifyConsentRecordedById = input.actorId || null;
      }
    }

    if (input.notes !== undefined) {
      updateData.notes = input.notes?.trim() || null;
    }

    const updated = await db.customerInterestedProduct.update({
      where: { id: existing.id },
      data: updateData,
      include: {
        customer: { select: { id: true, name: true, phone: true } },
        product: { select: { id: true, name: true, brand: true, size: true, sellingPrice: true } },
      },
    });

    await auditFn({
      businessId: input.businessId,
      userId: input.actorId || null,
      action: "CUSTOMER_INTEREST_UPDATED",
      entityType: "CUSTOMER_INTEREST",
      entityId: updated.id,
      details: {
        previousStatus: existing.status,
        newStatus: updated.status,
        notifyOnRestock: updated.notifyOnRestock,
      },
    });

    return updated;
  }

  async function listCustomerInterests(
    businessId: string,
    filters?: {
      customerId?: string;
      productId?: string;
      status?: "ACTIVE" | "FULFILLED" | "CANCELLED" | "ALL";
    }
  ) {
    await ensureBiz(businessId);

    const where: any = { businessId };
    if (filters?.customerId) where.customerId = filters.customerId;
    if (filters?.productId) where.productId = filters.productId;
    if (filters?.status && filters.status !== "ALL") {
      where.status = filters.status;
    }

    return db.customerInterestedProduct.findMany({
      where,
      orderBy: { createdAt: "desc" },
      include: {
        customer: { select: { id: true, name: true, phone: true, email: true, isActive: true } },
        product: {
          select: {
            id: true,
            name: true,
            brand: true,
            category: true,
            size: true,
            concentration: true,
            fragranceFamily: true,
            sellingPrice: true,
            imageUrl: true,
            isActive: true,
          },
        },
      },
    });
  }

  return {
    getCustomerIntelligenceProfile,
    listCustomerIntelligenceProfiles,
    upsertManualPreferences,
    updateGeneralConsent,
    recomputeCustomerDerivedPreferences,
    addCustomerInterest,
    updateCustomerInterest,
    listCustomerInterests,
  };
}

/**
 * Redact customer financial spend metrics for WORKER sessions across
 * profile reads and preference/consent mutations.
 */
export function sanitizeCustomerIntelligenceProfileForRole<T>(profile: T, role: string): T {
  if (role !== "WORKER" || !profile || typeof profile !== "object") {
    return profile;
  }

  const p: any = profile;
  if (!p.derivedPreferences) {
    return profile;
  }

  return {
    ...p,
    derivedPreferences: {
      ...p.derivedPreferences,
      averageSpend: null,
      purchasedProducts: Array.isArray(p.derivedPreferences.purchasedProducts)
        ? p.derivedPreferences.purchasedProducts.map((prod: any) => ({
            productId: prod.productId,
            name: prod.name,
            brand: prod.brand,
            category: prod.category,
            size: prod.size,
            netQuantity: prod.netQuantity,
            lastPurchasedAt: prod.lastPurchasedAt,
          }))
        : [],
    },
  };
}
