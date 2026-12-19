export type MatchReasonSource = "WISHLIST" | "PURCHASE_HISTORY" | "MANUAL_PREFERENCE";

export interface MatchReason {
  code: string;
  label: string;
  source: MatchReasonSource;
}

export interface EvaluatedCustomerMatch {
  customerId: string;
  priorityTier: 1 | 2 | 3 | 4;
  matchScore: number;
  matchReasons: MatchReason[];
}

export interface MatchProductInput {
  id: string;
  businessId: string;
  name: string;
  brand?: string | null;
  category?: string | null;
  size?: string | null;
  fragranceFamily?: string | null;
  fragranceNotes?: string[] | null;
  concentration?: string | null;
  occasionTags?: string[] | null;
  sellingPrice?: any;
  isActive: boolean;
}

export interface MatchCustomerInput {
  id: string;
  businessId: string;
  name: string;
  isActive: boolean;
}

export interface MatchProfileInput {
  generalNewStockConsent?: boolean;
  manualPreferredBrands?: string[] | null;
  manualFragranceFamilies?: string[] | null;
  manualFragranceNotes?: string[] | null;
  manualCategories?: string[] | null;
  manualConcentrations?: string[] | null;
  manualBottleSizes?: string[] | null;
  manualOccasions?: string[] | null;
  budgetMin?: any;
  budgetMax?: any;
  derivedPreferredBrands?: Array<{ value: string; count: number }> | null;
  derivedFragranceFamilies?: Array<{ value: string; count: number }> | null;
  derivedFragranceNotes?: Array<{ value: string; count: number }> | null;
  derivedCategories?: Array<{ value: string; count: number }> | null;
  derivedConcentrations?: Array<{ value: string; count: number }> | null;
  derivedBottleSizes?: Array<{ value: string; count: number }> | null;
  derivedPurchasedProducts?: Array<{ productId: string; netQuantity: number }> | null;
  derivedUpdatedAt?: Date | string | null;
}

export interface MatchInterestInput {
  id: string;
  productId: string;
  status: string;
  priority?: string;
  notifyOnRestock?: boolean;
}

export type StockArrivalSourceTypeValue =
  | "SHIPMENT_RECEIPT"
  | "BATCH_CREATE"
  | "BATCH_ITEM_ADD"
  | "PRODUCT_INITIAL_STOCK";

export interface RecordStockArrivalInput {
  businessId: string;
  sourceType: StockArrivalSourceTypeValue;
  sourceId: string;
  productId: string;
  batchId?: string | null;
  quantityReceived: number;
  idempotencyKey: string;
}

function toNum(val: any): number | null {
  if (val === null || val === undefined) return null;
  if (typeof val === "number") return Number.isFinite(val) ? val : null;
  if (typeof val?.toNumber === "function") return val.toNumber();
  const parsed = Number(val);
  return Number.isFinite(parsed) ? parsed : null;
}

function normStr(val?: string | null): string | null {
  if (!val || typeof val !== "string") return null;
  const trimmed = val.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function toLowerSet(values?: Array<string | null | undefined> | null): Set<string> {
  const out = new Set<string>();
  if (!Array.isArray(values)) return out;
  for (const v of values) {
    const clean = normStr(v);
    if (clean) out.add(clean.toLowerCase());
  }
  return out;
}

function toDerivedLowerSet(items?: Array<{ value?: string; count?: number }> | null): Set<string> {
  const out = new Set<string>();
  if (!Array.isArray(items)) return out;
  for (const item of items) {
    const clean = normStr(item?.value);
    if (clean && Number(item?.count || 0) > 0) {
      out.add(clean.toLowerCase());
    }
  }
  return out;
}

export function buildStockArrivalIdempotencyKey(
  sourceType: StockArrivalSourceTypeValue,
  sourceId: string,
  productId: string,
  qualifier?: string | null
): string {
  const base = `${sourceType}:${sourceId}:${productId}`;
  return qualifier ? `${base}:${qualifier}` : base;
}

export function computeNextRetryAt(attemptCount: number, now: Date = new Date()): Date {
  const delayMinutes = Math.min(60, Math.pow(2, Math.max(0, attemptCount)));
  return new Date(now.getTime() + delayMinutes * 60 * 1000);
}

export function isBatchQuantityCorrectionTransaction(note?: string | null): boolean {
  if (!note) return false;
  const trimmed = note.trim();
  if (trimmed.startsWith("Batch quantity corrected")) return true;
  if (/\(qty\s+\d+\s*->\s*\d+\)/i.test(trimmed)) return true;
  return false;
}

/**
 * Pure, deterministic evaluator for matching an active customer to an active product arrival.
 * - Enforces consent strictly:
 *   - `notifyOnRestock` applies ONLY to the exact requested product.
 *   - General preferences (Tier 3) and purchase history (Tiers 2 & 4) require `generalNewStockConsent === true`.
 * - Never invents missing product attributes.
 */
export function evaluateCustomerProductMatch(params: {
  product: MatchProductInput;
  customer: MatchCustomerInput;
  profile?: MatchProfileInput | null;
  activeInterest?: MatchInterestInput | null;
  derivedFallback?: Partial<MatchProfileInput> | null;
}): EvaluatedCustomerMatch | null {
  const { product, customer, profile, activeInterest, derivedFallback } = params;

  if (!product?.isActive || !customer?.isActive) {
    return null;
  }
  if (product.businessId !== customer.businessId) {
    return null;
  }

  const generalConsent = Boolean(profile?.generalNewStockConsent);
  const hasExactActiveRequest = Boolean(
    activeInterest &&
      activeInterest.status === "ACTIVE" &&
      activeInterest.productId === product.id
  );
  const hasExactRestockPermission =
    hasExactActiveRequest && (Boolean(activeInterest?.notifyOnRestock) || generalConsent);

  if (!hasExactRestockPermission && !generalConsent) {
    return null;
  }

  const reasons: MatchReason[] = [];
  const matchedTiers: Array<1 | 2 | 3 | 4> = [];
  let score = 0;

  // Tier 1: Active exact-product restock request with explicit consent
  if (hasExactRestockPermission) {
    matchedTiers.push(1);
    const isHigh = activeInterest?.priority === "HIGH";
    score += isHigh ? 110 : 100;
    reasons.push({
      code: "EXACT_PRODUCT_REQUEST",
      label: isHigh
        ? "High-priority customer restock request for this exact product"
        : "Customer requested a restock alert for this exact product",
      source: "WISHLIST",
    });
  }

  // Tiers 2, 3, 4 strictly require generalNewStockConsent === true
  if (generalConsent) {
    const derivedSource = profile?.derivedUpdatedAt ? profile : { ...profile, ...derivedFallback };

    // Tier 2: Previous verified purchaser of this exact product
    const purchasedProducts = Array.isArray(derivedSource?.derivedPurchasedProducts)
      ? derivedSource!.derivedPurchasedProducts
      : [];
    const priorExact = purchasedProducts.find(
      (p) => p.productId === product.id && Number(p.netQuantity || 0) > 0
    );
    if (priorExact) {
      matchedTiers.push(2);
      score += 75;
      reasons.push({
        code: "PREVIOUS_PURCHASER",
        label: `Previously purchased this product (${priorExact.netQuantity} net unit${
          priorExact.netQuantity === 1 ? "" : "s"
        })`,
        source: "PURCHASE_HISTORY",
      });
    }

    // Extract verified non-null attributes from product (never guess missing fields)
    const prodBrand = normStr(product.brand);
    const prodFamily = normStr(product.fragranceFamily);
    const prodCategory = normStr(product.category);
    const prodConcentration = normStr(product.concentration);
    const prodSize = normStr(product.size);
    const prodNotes = Array.isArray(product.fragranceNotes)
      ? product.fragranceNotes.map((n) => normStr(n)).filter((n): n is string => Boolean(n))
      : [];
    const prodOccasions = Array.isArray(product.occasionTags)
      ? product.occasionTags.map((o) => normStr(o)).filter((o): o is string => Boolean(o))
      : [];

    // Tier 3: Manually recorded preferences
    let tier3Matched = false;
    if (prodBrand && toLowerSet(profile?.manualPreferredBrands).has(prodBrand.toLowerCase())) {
      tier3Matched = true;
      score += 30;
      reasons.push({
        code: "MANUAL_BRAND_MATCH",
        label: `Matches preferred brand: ${prodBrand}`,
        source: "MANUAL_PREFERENCE",
      });
    }
    if (prodFamily && toLowerSet(profile?.manualFragranceFamilies).has(prodFamily.toLowerCase())) {
      tier3Matched = true;
      score += 25;
      reasons.push({
        code: "MANUAL_FAMILY_MATCH",
        label: `Matches preferred fragrance family: ${prodFamily}`,
        source: "MANUAL_PREFERENCE",
      });
    }
    if (prodNotes.length > 0) {
      const manualNotesSet = toLowerSet(profile?.manualFragranceNotes);
      const matchedNotes = prodNotes.filter((n) => manualNotesSet.has(n.toLowerCase()));
      if (matchedNotes.length > 0) {
        tier3Matched = true;
        score += Math.min(30, matchedNotes.length * 15);
        reasons.push({
          code: "MANUAL_NOTES_MATCH",
          label: `Matches preferred fragrance note${matchedNotes.length > 1 ? "s" : ""}: ${matchedNotes.join(", ")}`,
          source: "MANUAL_PREFERENCE",
        });
      }
    }
    if (prodCategory && toLowerSet(profile?.manualCategories).has(prodCategory.toLowerCase())) {
      tier3Matched = true;
      score += 10;
      reasons.push({
        code: "MANUAL_CATEGORY_MATCH",
        label: `Matches preferred category: ${prodCategory}`,
        source: "MANUAL_PREFERENCE",
      });
    }
    if (
      prodConcentration &&
      toLowerSet(profile?.manualConcentrations).has(prodConcentration.toLowerCase())
    ) {
      tier3Matched = true;
      score += 15;
      reasons.push({
        code: "MANUAL_CONCENTRATION_MATCH",
        label: `Matches preferred concentration: ${prodConcentration}`,
        source: "MANUAL_PREFERENCE",
      });
    }
    if (prodSize && toLowerSet(profile?.manualBottleSizes).has(prodSize.toLowerCase())) {
      tier3Matched = true;
      score += 10;
      reasons.push({
        code: "MANUAL_SIZE_MATCH",
        label: `Matches preferred bottle size: ${prodSize}`,
        source: "MANUAL_PREFERENCE",
      });
    }
    if (prodOccasions.length > 0) {
      const manualOccasionsSet = toLowerSet(profile?.manualOccasions);
      const matchedOccasions = prodOccasions.filter((o) => manualOccasionsSet.has(o.toLowerCase()));
      if (matchedOccasions.length > 0) {
        tier3Matched = true;
        score += 15;
        reasons.push({
          code: "MANUAL_OCCASION_MATCH",
          label: `Matches occasion preference: ${matchedOccasions.join(", ")}`,
          source: "MANUAL_PREFERENCE",
        });
      }
    }

    // Budget is supporting evidence only when at least one preference attribute matched
    if (tier3Matched) {
      matchedTiers.push(3);
      const price = toNum(product.sellingPrice);
      const bMin = toNum(profile?.budgetMin);
      const bMax = toNum(profile?.budgetMax);
      if (price !== null && (bMin !== null || bMax !== null)) {
        const minOk = bMin === null || price >= bMin;
        const maxOk = bMax === null || price <= bMax;
        if (minOk && maxOk) {
          score += 5;
          reasons.push({
            code: "BUDGET_FIT",
            label: "Price fits customer's recorded budget range",
            source: "MANUAL_PREFERENCE",
          });
        }
      }
    }

    // Tier 4: Verified related purchase history
    let tier4Matched = false;
    if (prodBrand && toDerivedLowerSet(derivedSource?.derivedPreferredBrands).has(prodBrand.toLowerCase())) {
      tier4Matched = true;
      score += 20;
      reasons.push({
        code: "HISTORY_BRAND_MATCH",
        label: `Previously bought ${prodBrand} fragrances`,
        source: "PURCHASE_HISTORY",
      });
    }
    if (
      prodFamily &&
      toDerivedLowerSet(derivedSource?.derivedFragranceFamilies).has(prodFamily.toLowerCase())
    ) {
      tier4Matched = true;
      score += 18;
      reasons.push({
        code: "HISTORY_FAMILY_MATCH",
        label: `Purchase history shows affinity for ${prodFamily}`,
        source: "PURCHASE_HISTORY",
      });
    }
    if (prodNotes.length > 0) {
      const derivedNotesSet = toDerivedLowerSet(derivedSource?.derivedFragranceNotes);
      const matchedNotes = prodNotes.filter((n) => derivedNotesSet.has(n.toLowerCase()));
      if (matchedNotes.length > 0) {
        tier4Matched = true;
        score += Math.min(20, matchedNotes.length * 10);
        reasons.push({
          code: "HISTORY_NOTES_MATCH",
          label: `Purchase history includes note${matchedNotes.length > 1 ? "s" : ""}: ${matchedNotes.join(", ")}`,
          source: "PURCHASE_HISTORY",
        });
      }
    }
    if (prodCategory && toDerivedLowerSet(derivedSource?.derivedCategories).has(prodCategory.toLowerCase())) {
      tier4Matched = true;
      score += 8;
      reasons.push({
        code: "HISTORY_CATEGORY_MATCH",
        label: `Previously bought from category: ${prodCategory}`,
        source: "PURCHASE_HISTORY",
      });
    }
    if (
      prodConcentration &&
      toDerivedLowerSet(derivedSource?.derivedConcentrations).has(prodConcentration.toLowerCase())
    ) {
      tier4Matched = true;
      score += 10;
      reasons.push({
        code: "HISTORY_CONCENTRATION_MATCH",
        label: `Previously bought ${prodConcentration} concentration`,
        source: "PURCHASE_HISTORY",
      });
    }
    if (prodSize && toDerivedLowerSet(derivedSource?.derivedBottleSizes).has(prodSize.toLowerCase())) {
      tier4Matched = true;
      score += 8;
      reasons.push({
        code: "HISTORY_SIZE_MATCH",
        label: `Previously bought ${prodSize} bottle size`,
        source: "PURCHASE_HISTORY",
      });
    }
    if (tier4Matched) {
      matchedTiers.push(4);
    }
  }

  if (reasons.length === 0 || matchedTiers.length === 0) {
    return null;
  }

  const priorityTier = Math.min(...matchedTiers) as 1 | 2 | 3 | 4;

  return {
    customerId: customer.id,
    priorityTier,
    matchScore: score,
    matchReasons: reasons,
  };
}

export interface StockMatchingDeps {
  db: any;
  ensureBusiness?: (businessId: string) => Promise<any>;
  notify?: (params: any) => Promise<any>;
  recomputeDerived?: (businessId: string, customerId: string) => Promise<any>;
  cleanPhone?: (phone?: string | null) => string;
  buildMatchWhatsAppUrl?: (params: {
    customerName: string;
    customerPhone?: string | null;
    productName: string;
    customMessage?: string | null;
  }) => string;
  audit?: (params: {
    businessId: string;
    userId?: string | null;
    action: string;
    entityType: string;
    entityId?: string | null;
    details?: Record<string, any> | null;
  }) => Promise<void>;
}

export function createStockMatchingService(deps: StockMatchingDeps) {
  const db = deps.db;
  const ensureBiz = deps.ensureBusiness || (async () => {});
  const notifyFn = deps.notify || (async () => null);
  const recomputeFn = deps.recomputeDerived || (async () => null);
  const cleanPhoneFn =
    deps.cleanPhone ||
    ((phone?: string | null) => {
      if (!phone) return "";
      const trimmed = phone.trim();
      if (!trimmed) return "";
      const hasPlus = trimmed.startsWith("+");
      const digits = trimmed.replace(/[^0-9]/g, "");
      if (digits.length < 9) return "";
      if (digits.startsWith("233")) {
        const rest = digits.slice(3).replace(/^0+/, "");
        return rest.length >= 9 ? `233${rest}` : "";
      }
      if (hasPlus) return digits;
      if (digits.startsWith("0")) {
        const rest = digits.replace(/^0+/, "");
        return rest.length >= 9 ? `233${rest}` : "";
      }
      return digits.length === 9 ? `233${digits}` : `233${digits}`;
    });
  const buildWhatsAppUrlFn =
    deps.buildMatchWhatsAppUrl ||
    ((params: {
      customerName: string;
      customerPhone?: string | null;
      productId?: string | null;
      productIsActive?: boolean | null;
      productName: string;
      customMessage?: string | null;
    }) => {
      const cleaned = cleanPhoneFn(params.customerPhone);
      const text = params.customMessage?.trim() || `Hello ${params.customerName}, ${params.productName} is in stock.`;
      return cleaned
        ? `https://wa.me/${cleaned}?text=${encodeURIComponent(text)}`
        : `https://wa.me/?text=${encodeURIComponent(text)}`;
    });
  const auditFn = deps.audit || (async () => {});

  async function recordStockArrivalEvent(input: RecordStockArrivalInput) {
    await ensureBiz(input.businessId);

    if (!input.businessId?.trim()) throw new Error("BUSINESS_ID_REQUIRED");
    if (!input.productId?.trim()) throw new Error("PRODUCT_ID_REQUIRED");
    if (!input.sourceId?.trim()) throw new Error("SOURCE_ID_REQUIRED");
    if (!input.idempotencyKey?.trim()) throw new Error("IDEMPOTENCY_KEY_REQUIRED");
    if (!Number.isInteger(input.quantityReceived) || input.quantityReceived <= 0) {
      throw new Error("INVALID_QUANTITY_RECEIVED: quantityReceived must be a positive integer.");
    }

    const existing = await db.stockArrivalEvent.findFirst({
      where: {
        businessId: input.businessId,
        idempotencyKey: input.idempotencyKey.trim(),
      },
    });
    if (existing) {
      return { event: existing, idempotentReplay: true };
    }

    try {
      const created = await db.stockArrivalEvent.create({
        data: {
          businessId: input.businessId,
          sourceType: input.sourceType,
          sourceId: input.sourceId.trim(),
          productId: input.productId.trim(),
          batchId: input.batchId?.trim() || null,
          quantityReceived: input.quantityReceived,
          idempotencyKey: input.idempotencyKey.trim(),
          status: "PENDING",
        },
      });
      return { event: created, idempotentReplay: false };
    } catch (err: any) {
      if (err?.code === "P2002") {
        const raced = await db.stockArrivalEvent.findFirst({
          where: {
            businessId: input.businessId,
            idempotencyKey: input.idempotencyKey.trim(),
          },
        });
        if (raced) {
          return { event: raced, idempotentReplay: true };
        }
      }
      throw err;
    }
  }

  async function processStockArrivalEvent(businessId: string, eventId: string) {
    await ensureBiz(businessId);

    const event = await db.stockArrivalEvent.findFirst({
      where: { id: eventId, businessId },
    });
    if (!event) {
      throw new Error("ARRIVAL_EVENT_NOT_FOUND: Stock arrival event not found.");
    }

    if (event.status === "PROCESSED" || event.status === "SKIPPED") {
      return {
        event,
        matchCount: event.matchCount,
        idempotentReplay: true,
        skipped: event.status === "SKIPPED",
      };
    }

    const nextAttempt = (event.attemptCount || 0) + 1;
    await db.stockArrivalEvent.update({
      where: { id: event.id },
      data: {
        status: "PROCESSING",
        attemptCount: nextAttempt,
      },
    });

    try {
      const product = await db.product.findFirst({
        where: { id: event.productId, businessId },
        include: {
          batchItems: {
            where: {
              quantityRemaining: { gt: 0 },
              batch: { status: "ACTIVE" },
            },
            select: { quantityRemaining: true },
          },
        },
      });

      const availableStock = product
        ? (product.batchItems || []).reduce(
            (sum: number, bi: any) => sum + Number(bi.quantityRemaining || 0),
            0
          )
        : 0;

      if (!product || !product.isActive || availableStock <= 0) {
        const skippedEvent = await db.stockArrivalEvent.update({
          where: { id: event.id },
          data: {
            status: "SKIPPED",
            matchCount: 0,
            lastError: "PRODUCT_INACTIVE_OR_NO_STOCK",
            nextRetryAt: null,
            processedAt: new Date(),
          },
        });
        return {
          event: skippedEvent,
          matchCount: 0,
          idempotentReplay: false,
          skipped: true,
        };
      }

      const customers = await db.customer.findMany({
        where: { businessId, isActive: true },
        include: {
          preferenceProfile: true,
          interestedProducts: {
            where: {
              businessId,
              productId: product.id,
              status: "ACTIVE",
            },
          },
        },
      });

      const evaluatedMatches: EvaluatedCustomerMatch[] = [];

      for (const customer of customers) {
        let profile = customer.preferenceProfile || null;
        let derivedFallback: any = null;

        // Safely backfill derived preferences for opted-in customers lacking precomputed derived data
        if (profile?.generalNewStockConsent && !profile.derivedUpdatedAt) {
          try {
            derivedFallback = await recomputeFn(businessId, customer.id);
          } catch (err) {
            console.warn(
              `[StockMatching] Lazy preference recompute failed for customer ${customer.id}:`,
              err
            );
          }
        }

        const activeInterest =
          Array.isArray(customer.interestedProducts) && customer.interestedProducts.length > 0
            ? customer.interestedProducts[0]
            : null;

        const match = evaluateCustomerProductMatch({
          product,
          customer,
          profile,
          activeInterest,
          derivedFallback,
        });

        if (match) {
          evaluatedMatches.push(match);
        }
      }

      evaluatedMatches.sort((a, b) => {
        if (a.priorityTier !== b.priorityTier) return a.priorityTier - b.priorityTier;
        return b.matchScore - a.matchScore;
      });

      const now = new Date();
      let persistedCount = 0;

      for (const m of evaluatedMatches) {
        const existingInEvent = await db.customerStockMatch.findFirst({
          where: {
            arrivalEventId: event.id,
            customerId: m.customerId,
          },
        });
        if (existingInEvent) {
          persistedCount += 1;
          continue;
        }

        const priorCount = await db.customerStockMatch.count({
          where: {
            businessId,
            productId: product.id,
            customerId: m.customerId,
          },
        });

        const createdMatch = await db.customerStockMatch.create({
          data: {
            businessId,
            arrivalEventId: event.id,
            productId: product.id,
            customerId: m.customerId,
            priorityTier: m.priorityTier,
            matchScore: m.matchScore,
            matchReasons: m.matchReasons,
            contactStatus: "NOT_CONTACTED",
            arrivalSequence: priorCount + 1,
          },
        });
        persistedCount += 1;

        // Supersede any stale uncontacted opportunities for this customer+product while preserving history
        await db.customerStockMatch.updateMany({
          where: {
            businessId,
            productId: product.id,
            customerId: m.customerId,
            id: { not: createdMatch.id },
            contactStatus: "NOT_CONTACTED",
            supersededByMatchId: null,
          },
          data: {
            supersededByMatchId: createdMatch.id,
            refreshedAt: now,
          },
        });
      }

      const processedEvent = await db.stockArrivalEvent.update({
        where: { id: event.id },
        data: {
          status: "PROCESSED",
          matchCount: persistedCount,
          lastError: null,
          nextRetryAt: null,
          processedAt: now,
        },
      });

      if (persistedCount > 0) {
        const notifSetting = db.notificationSetting?.findUnique
          ? await db.notificationSetting.findUnique({ where: { businessId } })
          : null;
        const enabled = notifSetting?.newStockMatchEnabled ?? true;

        if (enabled) {
          try {
            await notifyFn({
              businessId,
              type: "NEW_STOCK_MATCHES",
              category: "CUSTOMERS",
              severity: "SUCCESS",
              title: "New Stock Customer Matches Found",
              message: `${product.name} restocked (${event.quantityReceived} unit${
                event.quantityReceived === 1 ? "" : "s"
              }) — ${persistedCount} matching customer${persistedCount === 1 ? "" : "s"} identified.`,
              actionLabel: "Review Matches",
              actionUrl: `/customer-intelligence?tab=matches&eventId=${event.id}`,
              entityType: "PRODUCT",
              entityId: product.id,
              dedupeKey: `NEW_STOCK_MATCHES:${event.id}`,
              metadata: {
                arrivalEventId: event.id,
                productId: product.id,
                productName: product.name,
                matchCount: persistedCount,
                quantityReceived: event.quantityReceived,
              },
            });
          } catch (err) {
            console.warn("[StockMatching] Failed to create notification:", err);
          }
        }
      }

      await auditFn({
        businessId,
        action: "STOCK_ARRIVAL_MATCHED",
        entityType: "STOCK_ARRIVAL_EVENT",
        entityId: event.id,
        details: {
          productId: product.id,
          sourceType: event.sourceType,
          sourceId: event.sourceId,
          quantityReceived: event.quantityReceived,
          matchCount: persistedCount,
        },
      });

      return {
        event: processedEvent,
        matchCount: persistedCount,
        idempotentReplay: false,
        skipped: false,
      };
    } catch (err: any) {
      const errorMessage = err?.message || String(err);
      const maxAttempts = event.maxAttempts || 5;
      const canRetry = nextAttempt < maxAttempts;

      const failedEvent = await db.stockArrivalEvent.update({
        where: { id: event.id },
        data: {
          status: "FAILED",
          lastError: errorMessage.slice(0, 1000),
          nextRetryAt: canRetry ? computeNextRetryAt(nextAttempt) : null,
        },
      });

      return {
        event: failedEvent,
        matchCount: 0,
        idempotentReplay: false,
        skipped: false,
        error: errorMessage,
      };
    }
  }

  /**
   * Non-blocking entry point for post-commit inventory hooks.
   * Never throws into inventory, FIFO, or accounting callers.
   */
  async function recordAndProcessStockArrival(input: RecordStockArrivalInput) {
    try {
      const { event, idempotentReplay } = await recordStockArrivalEvent(input);
      if (event.status === "PROCESSED" || event.status === "SKIPPED") {
        return { event, idempotentReplay, processed: true };
      }
      const res = await processStockArrivalEvent(input.businessId, event.id);
      return {
        event: res.event,
        idempotentReplay: idempotentReplay || res.idempotentReplay,
        processed: !res.error,
        matchCount: res.matchCount,
        error: res.error,
      };
    } catch (err: any) {
      console.error("[StockMatching] Post-commit recordAndProcessStockArrival failed:", err);
      return {
        event: null,
        idempotentReplay: false,
        processed: false,
        error: err?.message || String(err),
      };
    }
  }

  async function retryFailedStockArrivalEvents(
    businessId: string,
    options?: { limit?: number; ignoreBackoff?: boolean }
  ) {
    await ensureBiz(businessId);
    const now = new Date();
    const limit = Math.min(100, Math.max(1, options?.limit ?? 50));

    const candidates = await db.stockArrivalEvent.findMany({
      where: {
        businessId,
        status: { in: ["PENDING", "FAILED"] },
        ...(options?.ignoreBackoff
          ? {}
          : {
              OR: [{ nextRetryAt: null }, { nextRetryAt: { lte: now } }],
            }),
      },
      orderBy: { createdAt: "asc" },
      take: limit,
    });

    const eligible = candidates.filter(
      (ev: any) => (ev.attemptCount || 0) < (ev.maxAttempts || 5)
    );

    let processed = 0;
    let skipped = 0;
    let failed = 0;

    for (const ev of eligible) {
      const res = await processStockArrivalEvent(businessId, ev.id);
      if (res.error) failed += 1;
      else if (res.skipped) skipped += 1;
      else processed += 1;
    }

    return {
      attempted: eligible.length,
      processed,
      skipped,
      failed,
    };
  }

  async function reconcileMissingStockArrivalEvents(
    businessId: string,
    options?: { lookbackHours?: number; limit?: number }
  ) {
    await ensureBiz(businessId);
    const lookbackHours = Math.max(1, options?.lookbackHours ?? 72);
    const limit = Math.min(200, Math.max(1, options?.limit ?? 100));
    const since = new Date(Date.now() - lookbackHours * 60 * 60 * 1000);

    const purchaseTxns = await db.inventoryTransaction.findMany({
      where: {
        businessId,
        type: "PURCHASE",
        quantity: { gt: 0 },
        createdAt: { gte: since },
      },
      orderBy: { createdAt: "asc" },
      take: limit,
    });

    const existingEvents = await db.stockArrivalEvent.findMany({
      where: {
        businessId,
        createdAt: { gte: new Date(since.getTime() - 24 * 60 * 60 * 1000) },
      },
      select: {
        id: true,
        sourceType: true,
        sourceId: true,
        productId: true,
        batchId: true,
        idempotencyKey: true,
      },
    });

    let createdEvents = 0;
    let processedEvents = 0;
    let skippedExisting = 0;

    for (const txn of purchaseTxns) {
      if (isBatchQuantityCorrectionTransaction(txn.note)) {
        skippedExisting += 1;
        continue;
      }

      let sourceType: StockArrivalSourceTypeValue = "BATCH_CREATE";
      if (txn.note?.startsWith("Goods receipt")) sourceType = "SHIPMENT_RECEIPT";
      else if (txn.note?.startsWith("Added to batch")) sourceType = "BATCH_ITEM_ADD";
      else if (txn.note?.startsWith("Initial stock")) sourceType = "PRODUCT_INITIAL_STOCK";

      const reconciledKey = `RECONCILED_PURCHASE:${txn.id}`;
      const alreadyCovered = existingEvents.some((ev: any) => {
        if (ev.idempotencyKey === reconciledKey) return true;
        if (ev.productId !== txn.productId) return false;
        if (ev.idempotencyKey.endsWith(`:${txn.id}`)) return true;
        if (sourceType === "SHIPMENT_RECEIPT") {
          return ev.sourceType === "SHIPMENT_RECEIPT" && Boolean(txn.referenceId) && ev.sourceId === txn.referenceId;
        }
        if (sourceType === "BATCH_CREATE") {
          return ev.sourceType === "BATCH_CREATE" && Boolean(txn.referenceId) && ev.sourceId === txn.referenceId;
        }
        if (sourceType === "PRODUCT_INITIAL_STOCK") {
          return (
            ev.sourceType === "PRODUCT_INITIAL_STOCK" &&
            ev.sourceId === txn.productId &&
            (!txn.batchId || ev.batchId === txn.batchId)
          );
        }
        return false;
      });

      if (alreadyCovered) {
        skippedExisting += 1;
        continue;
      }

      const result = await recordAndProcessStockArrival({
        businessId,
        sourceType,
        sourceId: txn.referenceId || txn.batchId || txn.id,
        productId: txn.productId,
        batchId: txn.batchId || null,
        quantityReceived: txn.quantity,
        idempotencyKey: reconciledKey,
      });

      if (!result.idempotentReplay && result.event) {
        createdEvents += 1;
        existingEvents.push({
          id: result.event.id,
          sourceType,
          sourceId: result.event.sourceId,
          productId: result.event.productId,
          batchId: result.event.batchId,
          idempotencyKey: reconciledKey,
        });
      }
      if (result.processed) {
        processedEvents += 1;
      }
    }

    return {
      scannedTransactions: purchaseTxns.length,
      createdEvents,
      processedEvents,
      skippedExisting,
    };
  }

  async function listStockArrivalEvents(
    businessId: string,
    filters?: { status?: string; productId?: string; limit?: number }
  ) {
    await ensureBiz(businessId);
    const limit = Math.min(100, Math.max(1, filters?.limit ?? 50));
    const where: any = { businessId };
    if (filters?.status && filters.status !== "ALL") where.status = filters.status;
    if (filters?.productId) where.productId = filters.productId;

    return db.stockArrivalEvent.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take: limit,
      include: {
        product: {
          select: {
            id: true,
            name: true,
            brand: true,
            size: true,
            category: true,
            sellingPrice: true,
          },
        },
        batch: {
          select: {
            id: true,
            reference: true,
          },
        },
      },
    });
  }

  async function listCustomerStockMatches(
    businessId: string,
    filters?: {
      eventId?: string;
      productId?: string;
      customerId?: string;
      contactStatus?: string;
      includeSuperseded?: boolean;
      limit?: number;
    }
  ) {
    await ensureBiz(businessId);
    const limit = Math.min(200, Math.max(1, filters?.limit ?? 100));
    const where: any = { businessId };
    if (filters?.eventId) where.arrivalEventId = filters.eventId;
    if (filters?.productId) where.productId = filters.productId;
    if (filters?.customerId) where.customerId = filters.customerId;
    if (filters?.contactStatus && filters.contactStatus !== "ALL") {
      where.contactStatus = filters.contactStatus;
    }
    if (!filters?.includeSuperseded) {
      where.supersededByMatchId = null;
    }

    return db.customerStockMatch.findMany({
      where,
      orderBy: [{ priorityTier: "asc" }, { matchScore: "desc" }, { createdAt: "desc" }],
      take: limit,
      include: {
        customer: {
          select: { id: true, name: true, phone: true, email: true, isActive: true },
        },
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
        arrivalEvent: {
          select: {
            id: true,
            sourceType: true,
            sourceId: true,
            quantityReceived: true,
            createdAt: true,
          },
        },
      },
    });
  }

  const VALID_CONTACT_STATUSES = new Set([
    "NOT_CONTACTED",
    "WHATSAPP_OPENED",
    "MARKED_CONTACTED",
    "CUSTOMER_RESPONDED",
    "PURCHASED",
    "NOT_INTERESTED",
    "DISMISSED",
  ]);

  async function recordMatchWhatsAppOpen(input: {
    businessId: string;
    matchId: string;
    actorId?: string | null;
    preparedMessage: string;
  }) {
    await ensureBiz(input.businessId);
    const preparedMessage = input.preparedMessage?.trim();
    if (!preparedMessage) {
      throw new Error("PREPARED_MESSAGE_REQUIRED: preparedMessage is required.");
    }

    const match = await db.customerStockMatch.findFirst({
      where: { id: input.matchId, businessId: input.businessId },
      include: {
        customer: {
          select: { id: true, name: true, phone: true, email: true },
        },
        product: {
          select: {
            id: true,
            name: true,
            brand: true,
            concentration: true,
            size: true,
            sellingPrice: true,
            imageUrl: true,
            isActive: true,
          },
        },
      },
    });
    if (!match) {
      throw new Error("MATCH_NOT_FOUND: Customer stock match not found.");
    }

    const now = new Date();
    let targetPhone = match.customer?.phone || null;
    if (!targetPhone && db.customerInterestedProduct?.findFirst) {
      const interestFallback = await db.customerInterestedProduct.findFirst({
        where: {
          businessId: input.businessId,
          customerId: match.customerId,
          productId: match.productId,
          status: "ACTIVE",
          requestedPhone: { not: null },
        },
        select: { requestedPhone: true },
      });
      targetPhone = interestFallback?.requestedPhone || null;
    }

    const cleanedPhone = cleanPhoneFn(targetPhone);
    const loggedPhone = cleanedPhone || targetPhone?.trim() || "UNSPECIFIED";

    const waLog = await db.whatsAppLog.create({
      data: {
        businessId: input.businessId,
        customerId: match.customerId,
        messageType: "NEW_STOCK_MATCH",
        phone: loggedPhone,
        message: preparedMessage,
        status: "QUEUED",
        dedupeKey: `MATCH_WA_OPEN:${match.id}:${now.getTime()}`,
      },
    });

    const nextStatus =
      match.contactStatus === "NOT_CONTACTED" ? "WHATSAPP_OPENED" : match.contactStatus;

    const updatedMatch = await db.customerStockMatch.update({
      where: { id: match.id },
      data: {
        contactStatus: nextStatus,
        whatsappOpenedAt: now,
        lastUpdatedById: input.actorId || null,
      },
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

    const contactLog = await db.customerMatchContactLog.create({
      data: {
        businessId: input.businessId,
        matchId: match.id,
        customerId: match.customerId,
        productId: match.productId,
        previousStatus: match.contactStatus,
        newStatus: nextStatus,
        whatsAppLogId: waLog.id,
        preparedMessage,
        note: "WhatsApp opened manually by owner (delivery not auto-claimed)",
        actorId: input.actorId || null,
      },
    });

    const whatsappUrl = buildWhatsAppUrlFn({
      customerName: match.customer?.name || "Valued Client",
      customerPhone: targetPhone,
      productId: match.product?.id || null,
      productIsActive: match.product?.isActive ?? true,
      productName: match.product?.name || "Perfume",
      customMessage: preparedMessage,
    });

    await auditFn({
      businessId: input.businessId,
      userId: input.actorId || null,
      action: "MATCH_WHATSAPP_OPENED",
      entityType: "CUSTOMER_STOCK_MATCH",
      entityId: match.id,
      details: {
        customerId: match.customerId,
        productId: match.productId,
        whatsAppLogId: waLog.id,
        previousStatus: match.contactStatus,
        newStatus: nextStatus,
      },
    });

    return {
      match: updatedMatch,
      contactLog,
      whatsAppLog: waLog,
      whatsappUrl,
    };
  }

  async function updateMatchContactStatus(input: {
    businessId: string;
    matchId: string;
    status: string;
    note?: string | null;
    dismissReason?: string | null;
    actorId?: string | null;
  }) {
    await ensureBiz(input.businessId);
    if (!VALID_CONTACT_STATUSES.has(input.status)) {
      throw new Error(`INVALID_CONTACT_STATUS: Unsupported status "${input.status}".`);
    }

    const existing = await db.customerStockMatch.findFirst({
      where: { id: input.matchId, businessId: input.businessId },
    });
    if (!existing) {
      throw new Error("MATCH_NOT_FOUND: Customer stock match not found.");
    }

    const now = new Date();
    const updateData: Record<string, any> = {
      contactStatus: input.status,
      lastUpdatedById: input.actorId || null,
    };

    if (input.status === "WHATSAPP_OPENED" && !existing.whatsappOpenedAt) {
      updateData.whatsappOpenedAt = now;
    } else if (input.status === "MARKED_CONTACTED") {
      updateData.contactedAt = now;
    } else if (input.status === "CUSTOMER_RESPONDED" || input.status === "PURCHASED") {
      updateData.respondedAt = now;
      if (!existing.contactedAt) updateData.contactedAt = now;
    } else if (input.status === "DISMISSED") {
      updateData.dismissedAt = now;
      updateData.dismissReason = input.dismissReason?.trim() || input.note?.trim() || null;
    }

    const updatedMatch = await db.customerStockMatch.update({
      where: { id: existing.id },
      data: updateData,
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

    const contactLog = await db.customerMatchContactLog.create({
      data: {
        businessId: input.businessId,
        matchId: existing.id,
        customerId: existing.customerId,
        productId: existing.productId,
        previousStatus: existing.contactStatus,
        newStatus: input.status,
        note: input.note?.trim() || input.dismissReason?.trim() || null,
        actorId: input.actorId || null,
      },
    });

    await auditFn({
      businessId: input.businessId,
      userId: input.actorId || null,
      action: "MATCH_CONTACT_STATUS_UPDATED",
      entityType: "CUSTOMER_STOCK_MATCH",
      entityId: existing.id,
      details: {
        previousStatus: existing.contactStatus,
        newStatus: input.status,
        note: input.note?.trim() || null,
        dismissReason: input.dismissReason?.trim() || null,
      },
    });

    return { match: updatedMatch, contactLog };
  }

  async function listMatchContactHistory(
    businessId: string,
    filters?: {
      matchId?: string;
      customerId?: string;
      productId?: string;
      limit?: number;
    }
  ) {
    await ensureBiz(businessId);
    const limit = Math.min(200, Math.max(1, filters?.limit ?? 100));
    const where: any = { businessId };
    if (filters?.matchId) where.matchId = filters.matchId;
    if (filters?.customerId) where.customerId = filters.customerId;
    if (filters?.productId) where.productId = filters.productId;

    return db.customerMatchContactLog.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take: limit,
      include: {
        customer: { select: { id: true, name: true, phone: true } },
        product: { select: { id: true, name: true, brand: true, size: true } },
        match: { select: { id: true, priorityTier: true, contactStatus: true, arrivalSequence: true } },
        whatsAppLog: { select: { id: true, status: true, phone: true, createdAt: true } },
      },
    });
  }

  async function getCustomerIntelligenceOverview(businessId: string) {
    await ensureBiz(businessId);

    const [
      pendingMatchesCount,
      whatsappOpenedCount,
      contactedCount,
      purchasedCount,
      optedInCustomersCount,
      activeInterestsCount,
      failedArrivalEventsCount,
      recentArrivalEvents,
      recentMatches,
    ] = await Promise.all([
      db.customerStockMatch.count({
        where: { businessId, contactStatus: "NOT_CONTACTED", supersededByMatchId: null },
      }),
      db.customerStockMatch.count({
        where: { businessId, contactStatus: "WHATSAPP_OPENED", supersededByMatchId: null },
      }),
      db.customerStockMatch.count({
        where: {
          businessId,
          contactStatus: { in: ["MARKED_CONTACTED", "CUSTOMER_RESPONDED", "PURCHASED"] },
          supersededByMatchId: null,
        },
      }),
      db.customerStockMatch.count({
        where: { businessId, contactStatus: "PURCHASED", supersededByMatchId: null },
      }),
      db.customerPreferenceProfile.count({
        where: { businessId, generalNewStockConsent: true },
      }),
      db.customerInterestedProduct.count({
        where: { businessId, status: "ACTIVE" },
      }),
      db.stockArrivalEvent.count({
        where: { businessId, status: "FAILED" },
      }),
      listStockArrivalEvents(businessId, { limit: 8 }),
      listCustomerStockMatches(businessId, { limit: 8, includeSuperseded: false }),
    ]);

    return {
      kpis: {
        pendingMatchesCount,
        whatsappOpenedCount,
        contactedCount,
        purchasedCount,
        optedInCustomersCount,
        activeInterestsCount,
        failedArrivalEventsCount,
      },
      recentArrivalEvents,
      recentMatches,
    };
  }

  return {
    recordStockArrivalEvent,
    processStockArrivalEvent,
    recordAndProcessStockArrival,
    retryFailedStockArrivalEvents,
    reconcileMissingStockArrivalEvents,
    listStockArrivalEvents,
    listCustomerStockMatches,
    recordMatchWhatsAppOpen,
    updateMatchContactStatus,
    listMatchContactHistory,
    getCustomerIntelligenceOverview,
  };
}
