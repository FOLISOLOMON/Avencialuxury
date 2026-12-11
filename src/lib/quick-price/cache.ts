import {
  QuickPriceCacheAdapter,
  QuickPriceProduct,
  QuickPriceSyncMeta,
  createMemoryQuickPriceCache,
} from "./core";

const QP_DB_NAME = "avencia_quick_price_db";
const QP_DB_VERSION = 1;
const PRODUCTS_STORE = "products";
const META_STORE = "syncMeta";

interface StoredQuickPriceProduct extends QuickPriceProduct {
  cacheKey: string;
  skuLower: string;
  barcodeLower: string;
}

let dbPromise: Promise<IDBDatabase> | null = null;
const memoryFallback = createMemoryQuickPriceCache();

function isIndexedDbAvailable(): boolean {
  return typeof window !== "undefined" && typeof indexedDB !== "undefined";
}

function openQuickPriceDB(): Promise<IDBDatabase> {
  if (!isIndexedDbAvailable()) {
    return Promise.reject(new Error("IndexedDB unavailable"));
  }

  if (dbPromise) {
    return dbPromise;
  }

  dbPromise = new Promise((resolve, reject) => {
    try {
      const request = indexedDB.open(QP_DB_NAME, QP_DB_VERSION);

      request.onupgradeneeded = (event) => {
        const db = (event.target as IDBOpenDBRequest).result;

        if (!db.objectStoreNames.contains(PRODUCTS_STORE)) {
          const store = db.createObjectStore(PRODUCTS_STORE, { keyPath: "cacheKey" });
          store.createIndex("by_businessId", "businessId", { unique: false });
          store.createIndex("by_business_sku", ["businessId", "skuLower"], { unique: false });
          store.createIndex("by_business_barcode", ["businessId", "barcodeLower"], { unique: false });
        }

        if (!db.objectStoreNames.contains(META_STORE)) {
          db.createObjectStore(META_STORE, { keyPath: "businessId" });
        }
      };

      request.onsuccess = (event) => {
        const db = (event.target as IDBOpenDBRequest).result;
        db.onversionchange = () => {
          db.close();
          dbPromise = null;
        };
        resolve(db);
      };

      request.onerror = () => {
        dbPromise = null;
        reject(request.error || new Error("Failed to open Quick Price IndexedDB"));
      };
    } catch (err) {
      dbPromise = null;
      reject(err);
    }
  });

  return dbPromise;
}

function toStoredRecord(businessId: string, product: QuickPriceProduct): StoredQuickPriceProduct {
  return {
    ...product,
    businessId,
    cacheKey: `${businessId}::${product.id}`,
    skuLower: (product.sku || "").trim().toLowerCase(),
    barcodeLower: (product.barcode || "").trim().toLowerCase(),
  };
}

function stripStorageKeys(record: StoredQuickPriceProduct): QuickPriceProduct {
  const { cacheKey: _ck, skuLower: _sl, barcodeLower: _bl, ...clean } = record;
  return clean;
}

export const quickPriceIdbAdapter: QuickPriceCacheAdapter = {
  async getBusinessProducts(businessId: string): Promise<QuickPriceProduct[]> {
    if (!isIndexedDbAvailable()) {
      return memoryFallback.getBusinessProducts(businessId);
    }

    try {
      const db = await openQuickPriceDB();
      return await new Promise<QuickPriceProduct[]>((resolve, reject) => {
        const tx = db.transaction(PRODUCTS_STORE, "readonly");
        const store = tx.objectStore(PRODUCTS_STORE);
        const index = store.index("by_businessId");
        const req = index.getAll(IDBKeyRange.only(businessId));

        req.onsuccess = () => {
          const rows = (req.result || []) as StoredQuickPriceProduct[];
          resolve(rows.map(stripStorageKeys));
        };
        req.onerror = () => reject(req.error);
      });
    } catch (err) {
      console.warn("[QuickPriceCache] IDB read fallback:", err);
      return memoryFallback.getBusinessProducts(businessId);
    }
  },

  async getSyncMeta(businessId: string): Promise<QuickPriceSyncMeta | null> {
    if (!isIndexedDbAvailable()) {
      return memoryFallback.getSyncMeta(businessId);
    }

    try {
      const db = await openQuickPriceDB();
      return await new Promise<QuickPriceSyncMeta | null>((resolve, reject) => {
        const tx = db.transaction(META_STORE, "readonly");
        const req = tx.objectStore(META_STORE).get(businessId);

        req.onsuccess = () => resolve((req.result as QuickPriceSyncMeta | undefined) || null);
        req.onerror = () => reject(req.error);
      });
    } catch (err) {
      console.warn("[QuickPriceCache] IDB meta read fallback:", err);
      return memoryFallback.getSyncMeta(businessId);
    }
  },

  async replaceBusinessSnapshot(
    businessId: string,
    products: QuickPriceProduct[],
    meta: QuickPriceSyncMeta
  ): Promise<void> {
    await memoryFallback.replaceBusinessSnapshot(businessId, products, meta);
    if (!isIndexedDbAvailable()) return;

    try {
      const db = await openQuickPriceDB();
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction([PRODUCTS_STORE, META_STORE], "readwrite");
        const prodStore = tx.objectStore(PRODUCTS_STORE);
        const metaStore = tx.objectStore(META_STORE);
        const bizIndex = prodStore.index("by_businessId");

        const cursorReq = bizIndex.openCursor(IDBKeyRange.only(businessId));
        cursorReq.onsuccess = (event) => {
          const cursor = (event.target as IDBRequest<IDBCursorWithValue | null>).result;
          if (cursor) {
            cursor.delete();
            cursor.continue();
          } else {
            const deduped = new Map<string, QuickPriceProduct>();
            for (const p of products) {
              if (p.businessId === businessId && p.isActive !== false) {
                deduped.set(p.id, p);
              }
            }
            for (const p of deduped.values()) {
              prodStore.put(toStoredRecord(businessId, p));
            }
            metaStore.put({ ...meta, businessId });
          }
        };
        cursorReq.onerror = () => reject(cursorReq.error);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } catch (err) {
      console.warn("[QuickPriceCache] IDB snapshot write error:", err);
    }
  },

  async updateSyncFailure(
    businessId: string,
    errorMessage: string,
    attemptAt: string
  ): Promise<QuickPriceSyncMeta> {
    const fallbackMeta = await memoryFallback.updateSyncFailure(businessId, errorMessage, attemptAt);
    if (!isIndexedDbAvailable()) return fallbackMeta;

    try {
      const db = await openQuickPriceDB();
      return await new Promise<QuickPriceSyncMeta>((resolve, reject) => {
        const tx = db.transaction(META_STORE, "readwrite");
        const store = tx.objectStore(META_STORE);
        const getReq = store.get(businessId);

        let updatedMeta: QuickPriceSyncMeta = fallbackMeta;
        getReq.onsuccess = () => {
          const existing = getReq.result as QuickPriceSyncMeta | undefined;
          updatedMeta = existing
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
          store.put(updatedMeta);
        };
        getReq.onerror = () => reject(getReq.error);
        tx.oncomplete = () => resolve(updatedMeta);
        tx.onerror = () => reject(tx.error);
      });
    } catch (err) {
      console.warn("[QuickPriceCache] IDB meta failure update error:", err);
      return fallbackMeta;
    }
  },

  async clearBusiness(businessId: string): Promise<void> {
    await memoryFallback.clearBusiness(businessId);
    if (!isIndexedDbAvailable()) return;

    try {
      const db = await openQuickPriceDB();
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction([PRODUCTS_STORE, META_STORE], "readwrite");
        const prodStore = tx.objectStore(PRODUCTS_STORE);
        const metaStore = tx.objectStore(META_STORE);
        const bizIndex = prodStore.index("by_businessId");

        const cursorReq = bizIndex.openCursor(IDBKeyRange.only(businessId));
        cursorReq.onsuccess = (event) => {
          const cursor = (event.target as IDBRequest<IDBCursorWithValue | null>).result;
          if (cursor) {
            cursor.delete();
            cursor.continue();
          } else {
            metaStore.delete(businessId);
          }
        };
        cursorReq.onerror = () => reject(cursorReq.error);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } catch (err) {
      console.warn("[QuickPriceCache] IDB clearBusiness error:", err);
    }
  },

  async clearAll(): Promise<void> {
    await memoryFallback.clearAll();
    if (!isIndexedDbAvailable()) return;

    try {
      const db = await openQuickPriceDB();
      await new Promise<void>((resolve) => {
        const tx = db.transaction([PRODUCTS_STORE, META_STORE], "readwrite");
        tx.objectStore(PRODUCTS_STORE).clear();
        tx.objectStore(META_STORE).clear();
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      });
    } catch (err) {
      console.warn("[QuickPriceCache] IDB clearAll error:", err);
    }
  },
};

/**
 * Defensively deletes any cached records belonging to another business on shared devices.
 */
export async function purgeOtherBusinessesFromCache(activeBusinessId: string): Promise<void> {
  if (!isIndexedDbAvailable() || !activeBusinessId) return;

  try {
    const db = await openQuickPriceDB();
    await new Promise<void>((resolve) => {
      const tx = db.transaction([PRODUCTS_STORE, META_STORE], "readwrite");
      const prodStore = tx.objectStore(PRODUCTS_STORE);
      const metaStore = tx.objectStore(META_STORE);

      const prodCursor = prodStore.openCursor();
      prodCursor.onsuccess = (event) => {
        const cursor = (event.target as IDBRequest<IDBCursorWithValue | null>).result;
        if (cursor) {
          const val = cursor.value as StoredQuickPriceProduct;
          if (val.businessId !== activeBusinessId) {
            cursor.delete();
          }
          cursor.continue();
        }
      };

      const metaCursor = metaStore.openCursor();
      metaCursor.onsuccess = (event) => {
        const cursor = (event.target as IDBRequest<IDBCursorWithValue | null>).result;
        if (cursor) {
          const val = cursor.value as QuickPriceSyncMeta;
          if (val.businessId !== activeBusinessId) {
            cursor.delete();
          }
          cursor.continue();
        }
      };

      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch (err) {
    console.warn("[QuickPriceCache] purgeOtherBusinessesFromCache warning:", err);
  }
}

const QP_SCOPE_STORAGE_KEY = "avencia_qp_scope";

export interface StoredQuickPriceScope {
  businessId: string;
  role: "OWNER" | "WORKER";
}

export function readStoredQuickPriceScope(): StoredQuickPriceScope | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(QP_SCOPE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (
      parsed &&
      typeof parsed.businessId === "string" &&
      parsed.businessId.trim() &&
      (parsed.role === "OWNER" || parsed.role === "WORKER")
    ) {
      return { businessId: parsed.businessId, role: parsed.role };
    }
    return null;
  } catch {
    return null;
  }
}

export function writeStoredQuickPriceScope(scope: StoredQuickPriceScope): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(QP_SCOPE_STORAGE_KEY, JSON.stringify(scope));
  } catch {
    // Ignore storage quota / private mode errors
  }
}

export function clearStoredQuickPriceScope(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(QP_SCOPE_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

/**
 * Purges all Quick Price offline caches & scope pointers (used on logout or session termination).
 */
export async function clearQuickPriceCache(): Promise<void> {
  clearStoredQuickPriceScope();
  await quickPriceIdbAdapter.clearAll();
}
