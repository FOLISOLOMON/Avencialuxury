/**
 * Avencia Quick Price — Pure Core Engine
 *
 * Zero external or relative `.ts` runtime imports so this module can run
 * directly in Node.js (`node --test`), browser bundles, and React components.
 */

export interface QuickPriceProduct {
  id: string;
  businessId: string;
  name: string;
  brand: string | null;
  size: string | null;
  concentration: string | null;
  shade?: string | null;
  finish?: string | null;
  category: string | null;
  sku: string | null;
  barcode: string | null;
  imageUrl: string | null;
  sellingPrice: number;
  currency: string;
  remainingStock: number;
  lowStockThreshold: number;
  isLowStock: boolean;
  isActive: boolean;
  updatedAt: string;
  syncedAt: string;
}

export interface QuickPriceSyncMeta {
  businessId: string;
  currency: string;
  catalogVersion: number;
  productCount: number;
  lastSyncedAt: string | null;
  lastAttemptAt: string | null;
  lastError: string | null;
}

export interface QuickPriceCacheAdapter {
  getBusinessProducts(businessId: string): Promise<QuickPriceProduct[]>;
  getSyncMeta(businessId: string): Promise<QuickPriceSyncMeta | null>;
  replaceBusinessSnapshot(
    businessId: string,
    products: QuickPriceProduct[],
    meta: QuickPriceSyncMeta
  ): Promise<void>;
  updateSyncFailure(
    businessId: string,
    errorMessage: string,
    attemptAt: string
  ): Promise<QuickPriceSyncMeta>;
  clearBusiness(businessId: string): Promise<void>;
  clearAll(): Promise<void>;
}

export interface QuickPriceSearchEntry {
  product: QuickPriceProduct;
  nameLower: string;
  brandLower: string;
  sizeLower: string;
  sizeCompact: string;
  concentrationLower: string;
  shadeLower: string;
  finishLower: string;
  skuLower: string;
  barcodeLower: string;
  categoryLower: string;
  fullNameLower: string;
  fullNameCompact: string;
  combinedLower: string;
  combinedCompact: string;
  words: string[];
}

export interface QuickPriceSearchResult {
  product: QuickPriceProduct;
  score: number;
  matchReason: "exact" | "prefix" | "word" | "partial" | "browse";
}

export interface QuickPriceFreshness {
  status:
    | "synced_recent"
    | "synced"
    | "syncing"
    | "offline_cached"
    | "offline_empty"
    | "sync_failed_cached"
    | "sync_failed_empty"
    | "empty";
  label: string;
  detail: string;
  tone: "success" | "info" | "warning" | "destructive";
  isLiveVerified: boolean;
}

export interface QuickPriceAvailability {
  status: "in_stock" | "low_stock" | "out_of_stock";
  label: string;
  shortLabel: string;
  tone: "success" | "warning" | "destructive";
}

export interface QuickPriceApiResponse {
  success: boolean;
  notModified?: boolean;
  data?: unknown[];
  meta?: {
    businessId: string;
    currency: string;
    catalogVersion: number;
    activeCount: number;
    syncedAt: string;
  };
  error?: string;
}

export interface SyncQuickPriceResult {
  status: "updated" | "not_modified" | "stale_ignored" | "offline" | "error";
  products: QuickPriceProduct[];
  meta: QuickPriceSyncMeta | null;
  error?: string;
}

const RECENT_SYNC_WINDOW_MS = 5 * 60 * 1000;
const LIVE_VERIFIED_WINDOW_MS = 60 * 60 * 1000;
const STALE_SYNC_WINDOW_MS = 24 * 60 * 60 * 1000;

/**
 * Formats an amount using the same currency rules as `formatCurrency` in `src/lib/utils.ts`.
 */
export function formatQuickPriceCurrency(amount: number, currency = "GHS"): string {
  const safeNum = Number.isFinite(amount) ? amount : 0;
  const formatted = safeNum.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

  if (!currency || currency === "GHS") {
    return `GH₵${formatted}`;
  }
  return `${currency} ${formatted}`;
}

/**
 * Builds a clean product display title without duplicating brand when already in name.
 */
export function getProductDisplayTitle(product: Pick<QuickPriceProduct, "name" | "brand">): string {
  const name = product.name.trim();
  const brand = product.brand?.trim();
  if (!brand) return name;

  const lowerName = name.toLowerCase();
  const lowerBrand = brand.toLowerCase();
  if (lowerName.startsWith(lowerBrand) || lowerName.includes(lowerBrand)) {
    return name;
  }
  return `${brand} ${name}`;
}

/**
 * Formats the exact selling price string for single-tap clipboard copy.
 */
export function formatCopyPrice(
  product: Pick<QuickPriceProduct, "sellingPrice" | "currency">
): string {
  return formatQuickPriceCurrency(product.sellingPrice, product.currency);
}

/**
 * Formats "Product Name (Size) — Price" for customer messaging.
 */
export function formatCopyProductAndPrice(
  product: Pick<QuickPriceProduct, "name" | "brand" | "size" | "concentration" | "sellingPrice" | "currency">
): string {
  const title = getProductDisplayTitle(product);
  const price = formatQuickPriceCurrency(product.sellingPrice, product.currency);
  const details: string[] = [];

  if (product.concentration && !title.toLowerCase().includes(product.concentration.toLowerCase())) {
    details.push(product.concentration.trim());
  }
  if (product.size && !title.toLowerCase().includes(product.size.toLowerCase())) {
    details.push(product.size.trim());
  }

  const descriptor = details.length > 0 ? ` (${details.join(" • ")})` : "";
  return `${title}${descriptor} — ${price}`;
}

/**
 * Formats availability status using existing stock & low-stock threshold semantics.
 */
export function getAvailabilityDisplay(
  product: Pick<QuickPriceProduct, "remainingStock" | "lowStockThreshold">
): QuickPriceAvailability {
  const stock = Number.isFinite(product.remainingStock) ? product.remainingStock : 0;
  const threshold = Number.isFinite(product.lowStockThreshold) ? product.lowStockThreshold : 3;

  if (stock <= 0) {
    return {
      status: "out_of_stock",
      label: "Out of stock",
      shortLabel: "Out of stock",
      tone: "destructive",
    };
  }

  if (stock <= threshold) {
    return {
      status: "low_stock",
      label: `Low stock (${stock} left)`,
      shortLabel: `${stock} left`,
      tone: "warning",
    };
  }

  return {
    status: "in_stock",
    label: `In stock (${stock})`,
    shortLabel: `${stock} in stock`,
    tone: "success",
  };
}

function formatSyncTimestamp(isoTimestamp: string): string {
  const parsed = new Date(isoTimestamp);
  if (isNaN(parsed.getTime())) return isoTimestamp;

  const now = new Date();
  const sameDay =
    parsed.getFullYear() === now.getFullYear() &&
    parsed.getMonth() === now.getMonth() &&
    parsed.getDate() === now.getDate();

  if (sameDay) {
    return parsed.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  }
  return parsed.toLocaleString([], {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/**
 * Computes transparent freshness status so stale/offline prices are never misrepresented as live.
 */
export function computeFreshness(params: {
  isOnline: boolean;
  isSyncing: boolean;
  lastSyncedAt: string | null;
  lastError: string | null;
  productCount: number;
  nowMs?: number;
}): QuickPriceFreshness {
  const nowMs = params.nowMs ?? Date.now();
  const hasCache = params.productCount > 0;
  const formattedTime = params.lastSyncedAt ? formatSyncTimestamp(params.lastSyncedAt) : null;

  if (!params.isOnline) {
    if (hasCache) {
      return {
        status: "offline_cached",
        label: "Offline — showing cached prices",
        detail: formattedTime
          ? `Last synced at ${formattedTime} • Cached prices may have changed`
          : "Showing cached prices • Reconnect to verify latest prices",
        tone: "warning",
        isLiveVerified: false,
      };
    }
    return {
      status: "offline_empty",
      label: "Offline — no cached prices",
      detail: "Connect to the internet once to sync your perfume catalog for offline lookup.",
      tone: "destructive",
      isLiveVerified: false,
    };
  }

  if (params.isSyncing) {
    return {
      status: "syncing",
      label: "Syncing prices...",
      detail: formattedTime ? `Showing cache from ${formattedTime}` : "Fetching latest catalog...",
      tone: "info",
      isLiveVerified: false,
    };
  }

  if (params.lastError) {
    if (hasCache) {
      return {
        status: "sync_failed_cached",
        label: "Synchronization failed — showing cached prices",
        detail: formattedTime
          ? `Last synced at ${formattedTime} (${params.lastError})`
          : params.lastError,
        tone: "warning",
        isLiveVerified: false,
      };
    }
    return {
      status: "sync_failed_empty",
      label: "Synchronization failed",
      detail: params.lastError,
      tone: "destructive",
      isLiveVerified: false,
    };
  }

  if (!params.lastSyncedAt || !hasCache) {
    return {
      status: "empty",
      label: hasCache ? "Cached prices ready" : "Catalog not yet synced",
      detail: hasCache ? "Tap Sync to check for updates" : "Syncing catalog...",
      tone: "info",
      isLiveVerified: false,
    };
  }

  const syncMs = new Date(params.lastSyncedAt).getTime();
  const ageMs = Number.isFinite(syncMs) ? Math.max(0, nowMs - syncMs) : Infinity;

  if (ageMs <= RECENT_SYNC_WINDOW_MS) {
    return {
      status: "synced_recent",
      label: "Synced recently",
      detail: `Last synced at ${formattedTime}`,
      tone: "success",
      isLiveVerified: true,
    };
  }

  if (ageMs <= STALE_SYNC_WINDOW_MS) {
    return {
      status: "synced",
      label: `Last synced at ${formattedTime}`,
      detail:
        ageMs <= LIVE_VERIFIED_WINDOW_MS
          ? `${params.productCount} products verified`
          : `${params.productCount} cached products — tap Sync to refresh`,
      tone: ageMs <= LIVE_VERIFIED_WINDOW_MS ? "info" : "warning",
      isLiveVerified: ageMs <= LIVE_VERIFIED_WINDOW_MS,
    };
  }

  return {
    status: "synced",
    label: `Last synced at ${formattedTime}`,
    detail: "Cached prices may be outdated — tap Sync to refresh",
    tone: "warning",
    isLiveVerified: false,
  };
}

/**
 * Normalizes query/field text for fast case-insensitive matching.
 */
export function normalizeSearchText(input: string): string {
  return input.trim().toLowerCase().replace(/\s+/g, " ");
}

function compactSearchText(input: string): string {
  return input.toLowerCase().replace(/\s+/g, "");
}

/**
 * Builds a precomputed search index once per catalog sync for sub-millisecond keystroke lookup.
 */
export function buildQuickPriceSearchIndex(
  products: QuickPriceProduct[]
): QuickPriceSearchEntry[] {
  const entries: QuickPriceSearchEntry[] = [];

  for (const product of products) {
    if (product.isActive === false) continue;

    const nameLower = normalizeSearchText(product.name || "");
    const brandLower = normalizeSearchText(product.brand || "");
    const sizeLower = normalizeSearchText(product.size || "");
    const concentrationLower = normalizeSearchText(product.concentration || "");
    const shadeLower = normalizeSearchText(product.shade || "");
    const finishLower = normalizeSearchText(product.finish || "");
    const skuLower = normalizeSearchText(product.sku || "");
    const barcodeLower = normalizeSearchText(product.barcode || "");
    const categoryLower = normalizeSearchText(product.category || "");

    const fullNameParts = [brandLower, nameLower, shadeLower, sizeLower, concentrationLower].filter(Boolean);
    const fullNameLower = normalizeSearchText(fullNameParts.join(" "));
    const combinedLower = normalizeSearchText(
      [
        nameLower,
        brandLower,
        sizeLower,
        concentrationLower,
        shadeLower,
        finishLower,
        skuLower,
        barcodeLower,
        categoryLower,
      ]
        .filter(Boolean)
        .join(" ")
    );

    const words = Array.from(
      new Set(
        combinedLower
          .split(/[\s\-_/.,()]+/)
          .map((w) => w.trim())
          .filter(Boolean)
      )
    );

    entries.push({
      product,
      nameLower,
      brandLower,
      sizeLower,
      sizeCompact: compactSearchText(sizeLower),
      concentrationLower,
      shadeLower,
      finishLower,
      skuLower,
      barcodeLower,
      categoryLower,
      fullNameLower,
      fullNameCompact: compactSearchText(fullNameLower),
      combinedLower,
      combinedCompact: compactSearchText(combinedLower),
      words,
    });
  }

  return entries;
}

/**
 * Searches the precomputed index with prioritized ranking:
 * exact > prefix > word-start > multi-token > partial substring.
 */
export function searchQuickPriceIndex(
  index: QuickPriceSearchEntry[],
  query: string,
  limit = 50
): QuickPriceSearchResult[] {
  const normQuery = normalizeSearchText(query);

  if (!normQuery) {
    const browse = index
      .slice()
      .sort((a, b) => {
        const aStock = a.product.remainingStock > 0 ? 1 : 0;
        const bStock = b.product.remainingStock > 0 ? 1 : 0;
        if (aStock !== bStock) return bStock - aStock;
        const nameCmp = a.nameLower.localeCompare(b.nameLower);
        if (nameCmp !== 0) return nameCmp;
        return a.sizeLower.localeCompare(b.sizeLower);
      })
      .slice(0, limit)
      .map((entry) => ({
        product: entry.product,
        score: entry.product.remainingStock > 0 ? 10 : 0,
        matchReason: "browse" as const,
      }));
    return browse;
  }

  const compactQuery = compactSearchText(normQuery);
  const tokens = normQuery.split(" ").filter(Boolean);
  const results: QuickPriceSearchResult[] = [];

  for (const entry of index) {
    let score = 0;
    let matchReason: QuickPriceSearchResult["matchReason"] | null = null;

    // 1. Exact matches (highest priority)
    if (entry.barcodeLower && entry.barcodeLower === compactQuery) {
      score = 1200;
      matchReason = "exact";
    } else if (entry.skuLower && entry.skuLower === normQuery) {
      score = 1150;
      matchReason = "exact";
    } else if (entry.nameLower === normQuery) {
      score = 1100;
      matchReason = "exact";
    } else if (
      entry.fullNameLower === normQuery ||
      entry.fullNameCompact === compactQuery ||
      `${entry.brandLower} ${entry.nameLower}`.trim() === normQuery
    ) {
      score = 1050;
      matchReason = "exact";
    }
    // 2. Prefix matches
    else if (entry.nameLower.startsWith(normQuery)) {
      score = 850;
      matchReason = "prefix";
    } else if (entry.fullNameLower.startsWith(normQuery)) {
      score = 820;
      matchReason = "prefix";
    } else if (entry.skuLower && entry.skuLower.startsWith(normQuery)) {
      score = 780;
      matchReason = "prefix";
    } else if (entry.barcodeLower && entry.barcodeLower.startsWith(compactQuery)) {
      score = 760;
      matchReason = "prefix";
    } else if (entry.brandLower && entry.brandLower.startsWith(normQuery)) {
      score = 720;
      matchReason = "prefix";
    }
    // 3. Word-start prefix match for single or multi-word prefix
    else if (entry.words.some((w) => w.startsWith(normQuery))) {
      score = 620;
      matchReason = "word";
    }
    // 4. Multi-token AND match across fields (supports "Dior Sauvage 100 ml" or "Sauvage EDP")
    else if (tokens.length > 1) {
      let allMatch = true;
      let tokenBonus = 0;
      for (const token of tokens) {
        const tokenCompact = compactSearchText(token);
        if (entry.words.includes(token) || entry.sizeCompact === tokenCompact) {
          tokenBonus += 45;
        } else if (entry.words.some((w) => w.startsWith(token))) {
          tokenBonus += 30;
        } else if (
          entry.combinedLower.includes(token) ||
          entry.combinedCompact.includes(tokenCompact)
        ) {
          tokenBonus += 15;
        } else {
          allMatch = false;
          break;
        }
      }
      if (allMatch) {
        score = 420 + Math.min(tokenBonus, 160);
        matchReason = "word";
      }
    }

    // 5. Partial substring match across any identifier
    if (matchReason === null) {
      if (entry.nameLower.includes(normQuery)) {
        score = 260;
        matchReason = "partial";
      } else if (entry.brandLower.includes(normQuery)) {
        score = 230;
        matchReason = "partial";
      } else if (entry.skuLower.includes(normQuery)) {
        score = 220;
        matchReason = "partial";
      } else if (entry.barcodeLower.includes(compactQuery)) {
        score = 210;
        matchReason = "partial";
      } else if (
        entry.sizeLower.includes(normQuery) ||
        entry.sizeCompact.includes(compactQuery) ||
        entry.concentrationLower.includes(normQuery) ||
        (entry.shadeLower && entry.shadeLower.includes(normQuery)) ||
        (entry.finishLower && entry.finishLower.includes(normQuery))
      ) {
        score = 190;
        matchReason = "partial";
      } else if (
        entry.combinedLower.includes(normQuery) ||
        entry.combinedCompact.includes(compactQuery)
      ) {
        score = 160;
        matchReason = "partial";
      }
    }

    if (matchReason !== null) {
      const stockTieBreaker = entry.product.remainingStock > 0 ? 15 : 0;
      results.push({
        product: entry.product,
        score: score + stockTieBreaker,
        matchReason,
      });
    }
  }

  results.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    const nameCmp = a.product.name.localeCompare(b.product.name);
    if (nameCmp !== 0) return nameCmp;
    return (a.product.size || "").localeCompare(b.product.size || "");
  });

  return results.slice(0, limit);
}

/**
 * Convenience single-call search helper.
 */
export function searchQuickPriceProducts(
  products: QuickPriceProduct[],
  query: string,
  limit = 50
): QuickPriceSearchResult[] {
  return searchQuickPriceIndex(buildQuickPriceSearchIndex(products), query, limit);
}

/**
 * Returns true if the keyboard event target is an editable field where Ctrl+K should not hijack typing.
 */
export function isEditableTarget(target: unknown): boolean {
  if (!target || typeof target !== "object") return false;
  const el = target as {
    tagName?: string;
    isContentEditable?: boolean;
    contentEditable?: string;
    getAttribute?: (name: string) => string | null;
    closest?: (selector: string) => unknown;
  };

  const tag = typeof el.tagName === "string" ? el.tagName.toUpperCase() : "";
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") {
    return true;
  }

  if (el.isContentEditable === true || el.contentEditable === "true") {
    return true;
  }

  if (typeof el.getAttribute === "function") {
    const attr = el.getAttribute("contenteditable");
    if (attr === "" || attr === "true") {
      return true;
    }
  }

  if (typeof el.closest === "function" && el.closest('[contenteditable="true"]')) {
    return true;
  }

  return false;
}

/**
 * Determines whether a global keydown event should trigger the Quick Price overlay.
 */
export function shouldTriggerQuickPriceShortcut(event: {
  key?: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  shiftKey?: boolean;
  target?: unknown;
}): boolean {
  if (!event || typeof event.key !== "string") return false;
  if (event.altKey || event.shiftKey) return false;
  if (!(event.ctrlKey || event.metaKey)) return false;
  if (event.key.toLowerCase() !== "k") return false;
  return !isEditableTarget(event.target);
}

/**
 * Strictly sanitizes raw product payloads so confidential fields (cost, margin, etc.) are never cached.
 */
export function sanitizeQuickPriceProduct(
  raw: Record<string, any>,
  businessId: string,
  defaultCurrency = "GHS",
  syncedAt = new Date().toISOString()
): QuickPriceProduct | null {
  if (!raw || typeof raw !== "object") return null;
  if (typeof raw.id !== "string" || !raw.id.trim()) return null;
  if (typeof raw.name !== "string" || !raw.name.trim()) return null;
  if (raw.businessId && raw.businessId !== businessId) return null;
  if (raw.isActive === false) return null;

  const rawPrice = Number(raw.sellingPrice ?? raw.sellingPriceNum ?? 0);
  const sellingPrice = Number.isFinite(rawPrice) && rawPrice >= 0 ? rawPrice : 0;
  const rawStock = Number(raw.remainingStock ?? raw.stockLevel ?? raw.stock ?? 0);
  const remainingStock = Number.isFinite(rawStock) ? Math.max(0, Math.floor(rawStock)) : 0;
  const rawThreshold = Number(raw.lowStockThreshold ?? raw.lowStockAlert ?? 3);
  const lowStockThreshold = Number.isFinite(rawThreshold) ? Math.max(0, Math.floor(rawThreshold)) : 3;

  return {
    id: raw.id,
    businessId,
    name: raw.name.trim(),
    brand: typeof raw.brand === "string" && raw.brand.trim() ? raw.brand.trim() : null,
    size: typeof raw.size === "string" && raw.size.trim() ? raw.size.trim() : null,
    concentration:
      typeof raw.concentration === "string" && raw.concentration.trim()
        ? raw.concentration.trim()
        : null,
    shade: typeof raw.shade === "string" && raw.shade.trim() ? raw.shade.trim() : null,
    finish: typeof raw.finish === "string" && raw.finish.trim() ? raw.finish.trim() : null,
    category: typeof raw.category === "string" && raw.category.trim() ? raw.category.trim() : null,
    sku: typeof raw.sku === "string" && raw.sku.trim() ? raw.sku.trim() : null,
    barcode: typeof raw.barcode === "string" && raw.barcode.trim() ? raw.barcode.trim() : null,
    imageUrl: typeof raw.imageUrl === "string" && raw.imageUrl.trim() ? raw.imageUrl.trim() : null,
    sellingPrice,
    currency:
      typeof raw.currency === "string" && raw.currency.trim()
        ? raw.currency.trim()
        : defaultCurrency || "GHS",
    remainingStock,
    lowStockThreshold,
    isLowStock:
      typeof raw.isLowStock === "boolean"
        ? raw.isLowStock
        : remainingStock <= lowStockThreshold,
    isActive: true,
    updatedAt:
      typeof raw.updatedAt === "string" && raw.updatedAt
        ? raw.updatedAt
        : syncedAt,
    syncedAt,
  };
}

/**
 * In-memory cache adapter useful for unit tests, benchmarks, and non-IDB fallback.
 */
export function createMemoryQuickPriceCache(): QuickPriceCacheAdapter {
  const productsByBusiness = new Map<string, QuickPriceProduct[]>();
  const metaByBusiness = new Map<string, QuickPriceSyncMeta>();

  return {
    async getBusinessProducts(businessId: string) {
      return (productsByBusiness.get(businessId) || []).map((p) => ({ ...p }));
    },
    async getSyncMeta(businessId: string) {
      const m = metaByBusiness.get(businessId);
      return m ? { ...m } : null;
    },
    async replaceBusinessSnapshot(businessId, products, meta) {
      const deduped = new Map<string, QuickPriceProduct>();
      for (const p of products) {
        if (p.businessId === businessId && p.isActive !== false) {
          deduped.set(p.id, { ...p });
        }
      }
      productsByBusiness.set(businessId, Array.from(deduped.values()));
      metaByBusiness.set(businessId, { ...meta, businessId });
    },
    async updateSyncFailure(businessId, errorMessage, attemptAt) {
      const existing = metaByBusiness.get(businessId);
      const updated: QuickPriceSyncMeta = existing
        ? { ...existing, lastAttemptAt: attemptAt, lastError: errorMessage }
        : {
            businessId,
            currency: "GHS",
            catalogVersion: 0,
            productCount: 0,
            lastSyncedAt: null,
            lastAttemptAt: attemptAt,
            lastError: errorMessage,
          };
      metaByBusiness.set(businessId, updated);
      return { ...updated };
    },
    async clearBusiness(businessId: string) {
      productsByBusiness.delete(businessId);
      metaByBusiness.delete(businessId);
    },
    async clearAll() {
      productsByBusiness.clear();
      metaByBusiness.clear();
    },
  };
}

/**
 * Synchronizes Quick Price cache for a specific business:
 * - Preserves existing cache on offline or network/API failure
 * - Rejects cross-business responses
 * - Guards against stale out-of-order responses using catalogVersion & syncedAt
 * - Deduplicates records and removes archived/deleted/inactive products
 */
export async function syncQuickPriceCatalog(params: {
  businessId: string;
  adapter: QuickPriceCacheAdapter;
  fetcher: (query: { sinceVersion?: number; sinceCount?: number }) => Promise<QuickPriceApiResponse>;
  isOnline: boolean;
  forceFull?: boolean;
  now?: () => string;
}): Promise<SyncQuickPriceResult> {
  const { businessId, adapter, fetcher, isOnline, forceFull = false } = params;
  const nowIso = params.now ? params.now() : new Date().toISOString();

  const [existingProducts, existingMeta] = await Promise.all([
    adapter.getBusinessProducts(businessId),
    adapter.getSyncMeta(businessId),
  ]);

  if (!isOnline) {
    return {
      status: "offline",
      products: existingProducts,
      meta: existingMeta,
    };
  }

  try {
    const query =
      !forceFull && existingMeta && existingMeta.lastSyncedAt && existingProducts.length > 0
        ? {
            sinceVersion: existingMeta.catalogVersion,
            sinceCount: existingMeta.productCount,
          }
        : {};

    const response = await fetcher(query);
    if (!response || !response.success || !response.meta) {
      const errMsg = response?.error || "Synchronization failed";
      const updatedMeta = await adapter.updateSyncFailure(businessId, errMsg, nowIso);
      return {
        status: "error",
        products: existingProducts,
        meta: updatedMeta,
        error: errMsg,
      };
    }

    if (response.meta.businessId !== businessId) {
      const errMsg = "Cross-business catalog mismatch rejected";
      const updatedMeta = await adapter.updateSyncFailure(businessId, errMsg, nowIso);
      return {
        status: "error",
        products: existingProducts,
        meta: updatedMeta,
        error: errMsg,
      };
    }

    const incomingVersion = Number(response.meta.catalogVersion || 0);
    const incomingSyncedAt = response.meta.syncedAt || nowIso;

    // Guard against stale responses overwriting newer local cache
    if (existingMeta && existingMeta.lastSyncedAt) {
      if (incomingVersion < existingMeta.catalogVersion) {
        return {
          status: "stale_ignored",
          products: existingProducts,
          meta: existingMeta,
        };
      }
      if (
        incomingVersion === existingMeta.catalogVersion &&
        incomingSyncedAt < existingMeta.lastSyncedAt
      ) {
        return {
          status: "stale_ignored",
          products: existingProducts,
          meta: existingMeta,
        };
      }
    }

    if (response.notModified) {
      const refreshedMeta: QuickPriceSyncMeta = {
        businessId,
        currency: response.meta.currency || existingMeta?.currency || "GHS",
        catalogVersion: incomingVersion,
        productCount: existingProducts.length,
        lastSyncedAt: incomingSyncedAt,
        lastAttemptAt: nowIso,
        lastError: null,
      };
      await adapter.replaceBusinessSnapshot(businessId, existingProducts, refreshedMeta);
      return {
        status: "not_modified",
        products: existingProducts,
        meta: refreshedMeta,
      };
    }

    const rawList = Array.isArray(response.data) ? response.data : [];
    const deduped = new Map<string, QuickPriceProduct>();
    for (const rawItem of rawList) {
      const clean = sanitizeQuickPriceProduct(
        rawItem as Record<string, any>,
        businessId,
        response.meta.currency || "GHS",
        incomingSyncedAt
      );
      if (clean) {
        deduped.set(clean.id, clean);
      }
    }

    const sanitizedProducts = Array.from(deduped.values());
    const nextMeta: QuickPriceSyncMeta = {
      businessId,
      currency: response.meta.currency || "GHS",
      catalogVersion: incomingVersion,
      productCount: sanitizedProducts.length,
      lastSyncedAt: incomingSyncedAt,
      lastAttemptAt: nowIso,
      lastError: null,
    };

    await adapter.replaceBusinessSnapshot(businessId, sanitizedProducts, nextMeta);

    return {
      status: "updated",
      products: sanitizedProducts,
      meta: nextMeta,
    };
  } catch (err: any) {
    const errMsg = err?.message || "Network error during price synchronization";
    const updatedMeta = await adapter.updateSyncFailure(businessId, errMsg, nowIso);
    return {
      status: "error",
      products: existingProducts,
      meta: updatedMeta,
      error: errMsg,
    };
  }
}
