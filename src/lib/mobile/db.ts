import { MobileProduct, MobileCustomer, PendingSale, PendingCustomer, PendingDebtPayment } from "./types";

const DB_NAME = "avencia_mobile_db";
const DB_VERSION = 2;

interface AvenciaDB {
  products: MobileProduct;
  customers: MobileCustomer;
  pendingSales: PendingSale;
  pendingCustomers: PendingCustomer;
  pendingDebtPayments: PendingDebtPayment;
  metadata: { key: string; value: any };
}

let dbInstance: IDBDatabase | null = null;

export async function getDB(): Promise<IDBDatabase> {
  if (typeof window === "undefined") {
    throw new Error("IndexedDB is only accessible in the browser environment");
  }

  if (dbInstance) {
    return dbInstance;
  }

  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = (event) => {
      const db = (event.target as IDBOpenDBRequest).result;

      if (!db.objectStoreNames.contains("products")) {
        db.createObjectStore("products", { keyPath: "id" });
      }

      if (!db.objectStoreNames.contains("customers")) {
        db.createObjectStore("customers", { keyPath: "id" });
      }

      if (!db.objectStoreNames.contains("pendingSales")) {
        const saleStore = db.createObjectStore("pendingSales", { keyPath: "offlineId" });
        saleStore.createIndex("status", "status", { unique: false });
        saleStore.createIndex("createdAt", "createdAt", { unique: false });
      }

      if (!db.objectStoreNames.contains("pendingCustomers")) {
        const custStore = db.createObjectStore("pendingCustomers", { keyPath: "offlineId" });
        custStore.createIndex("status", "status", { unique: false });
        custStore.createIndex("createdAt", "createdAt", { unique: false });
      }

      if (!db.objectStoreNames.contains("pendingDebtPayments")) {
        const debtStore = db.createObjectStore("pendingDebtPayments", { keyPath: "offlineId" });
        debtStore.createIndex("status", "status", { unique: false });
        debtStore.createIndex("createdAt", "createdAt", { unique: false });
      }

      if (!db.objectStoreNames.contains("metadata")) {
        db.createObjectStore("metadata", { keyPath: "key" });
      }
    };

    request.onsuccess = (event) => {
      dbInstance = (event.target as IDBOpenDBRequest).result;
      resolve(dbInstance);
    };

    request.onerror = (event) => {
      console.error("IndexedDB open error:", (event.target as IDBOpenDBRequest).error);
      reject((event.target as IDBOpenDBRequest).error);
    };
  });
}

// ==========================================
// PRODUCTS
// ==========================================
export async function cacheProducts(products: MobileProduct[]): Promise<void> {
  try {
    const db = await getDB();
    const tx = db.transaction("products", "readwrite");
    const store = tx.objectStore("products");

    await new Promise<void>((resolve, reject) => {
      const clearReq = store.clear();
      clearReq.onsuccess = () => {
        for (const p of products) {
          store.put(p);
        }
      };
      clearReq.onerror = () => reject(clearReq.error);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch (err) {
    console.error("cacheProducts error:", err);
  }
}

export async function getCachedProducts(): Promise<MobileProduct[]> {
  try {
    const db = await getDB();
    const tx = db.transaction("products", "readonly");
    const store = tx.objectStore("products");

    return new Promise((resolve, reject) => {
      const req = store.getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });
  } catch (err) {
    console.warn("getCachedProducts fallback:", err);
    return [];
  }
}

// ==========================================
// CUSTOMERS
// ==========================================
export async function cacheCustomers(customers: MobileCustomer[]): Promise<void> {
  try {
    const db = await getDB();
    const tx = db.transaction("customers", "readwrite");
    const store = tx.objectStore("customers");

    await new Promise<void>((resolve, reject) => {
      const clearReq = store.clear();
      clearReq.onsuccess = () => {
        for (const c of customers) {
          store.put(c);
        }
      };
      clearReq.onerror = () => reject(clearReq.error);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch (err) {
    console.error("cacheCustomers error:", err);
  }
}

export async function putCachedCustomer(customer: MobileCustomer): Promise<void> {
  try {
    const db = await getDB();
    const tx = db.transaction("customers", "readwrite");
    tx.objectStore("customers").put(customer);
  } catch (err) {
    console.error("putCachedCustomer error:", err);
  }
}

export async function getCachedCustomers(): Promise<MobileCustomer[]> {
  try {
    const db = await getDB();
    const tx = db.transaction("customers", "readonly");
    const store = tx.objectStore("customers");

    return new Promise((resolve, reject) => {
      const req = store.getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });
  } catch (err) {
    console.warn("getCachedCustomers fallback:", err);
    return [];
  }
}

// ==========================================
// PENDING CUSTOMERS QUEUE
// ==========================================
export async function addPendingCustomer(customer: Omit<PendingCustomer, "status" | "retryCount" | "createdAt">): Promise<PendingCustomer> {
  const db = await getDB();
  const tx = db.transaction("pendingCustomers", "readwrite");
  const store = tx.objectStore("pendingCustomers");

  const record: PendingCustomer = {
    ...customer,
    status: "pending",
    retryCount: 0,
    createdAt: new Date().toISOString(),
  };

  return new Promise((resolve, reject) => {
    const req = store.add(record);
    req.onsuccess = () => resolve(record);
    req.onerror = () => reject(req.error);
  });
}

export async function getPendingCustomers(): Promise<PendingCustomer[]> {
  try {
    const db = await getDB();
    const tx = db.transaction("pendingCustomers", "readonly");
    const store = tx.objectStore("pendingCustomers");

    return new Promise((resolve, reject) => {
      const req = store.getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });
  } catch (err) {
    return [];
  }
}

export async function removePendingCustomer(offlineId: string): Promise<void> {
  const db = await getDB();
  const tx = db.transaction("pendingCustomers", "readwrite");
  tx.objectStore("pendingCustomers").delete(offlineId);
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

// ==========================================
// PENDING SALES QUEUE
// ==========================================
export async function addPendingSale(sale: Omit<PendingSale, "status" | "retryCount" | "createdAt">): Promise<PendingSale> {
  const db = await getDB();
  const tx = db.transaction("pendingSales", "readwrite");
  const store = tx.objectStore("pendingSales");

  const record: PendingSale = {
    ...sale,
    status: "pending",
    retryCount: 0,
    createdAt: new Date().toISOString(),
  };

  return new Promise((resolve, reject) => {
    const req = store.add(record);
    req.onsuccess = () => resolve(record);
    req.onerror = () => reject(req.error);
  });
}

export async function getPendingSales(): Promise<PendingSale[]> {
  try {
    const db = await getDB();
    const tx = db.transaction("pendingSales", "readonly");
    const store = tx.objectStore("pendingSales");

    return new Promise((resolve, reject) => {
      const req = store.getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });
  } catch (err) {
    return [];
  }
}

export async function updatePendingSale(sale: PendingSale): Promise<void> {
  const db = await getDB();
  const tx = db.transaction("pendingSales", "readwrite");
  tx.objectStore("pendingSales").put(sale);
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function removePendingSale(offlineId: string): Promise<void> {
  const db = await getDB();
  const tx = db.transaction("pendingSales", "readwrite");
  tx.objectStore("pendingSales").delete(offlineId);
}

// ==========================================
// PENDING DEBT PAYMENTS QUEUE
// ==========================================
export async function addPendingDebtPayment(payment: Omit<PendingDebtPayment, "status" | "retryCount" | "createdAt">): Promise<PendingDebtPayment> {
  const db = await getDB();
  const tx = db.transaction("pendingDebtPayments", "readwrite");
  const store = tx.objectStore("pendingDebtPayments");

  const record: PendingDebtPayment = {
    ...payment,
    status: "pending",
    retryCount: 0,
    createdAt: new Date().toISOString(),
  };

  return new Promise((resolve, reject) => {
    const req = store.add(record);
    req.onsuccess = () => resolve(record);
    req.onerror = () => reject(req.error);
  });
}

export async function getPendingDebtPayments(): Promise<PendingDebtPayment[]> {
  try {
    const db = await getDB();
    const tx = db.transaction("pendingDebtPayments", "readonly");
    const store = tx.objectStore("pendingDebtPayments");

    return new Promise((resolve, reject) => {
      const req = store.getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });
  } catch (err) {
    return [];
  }
}

export async function updatePendingDebtPayment(payment: PendingDebtPayment): Promise<void> {
  const db = await getDB();
  const tx = db.transaction("pendingDebtPayments", "readwrite");
  tx.objectStore("pendingDebtPayments").put(payment);
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function removePendingDebtPayment(offlineId: string): Promise<void> {
  const db = await getDB();
  const tx = db.transaction("pendingDebtPayments", "readwrite");
  tx.objectStore("pendingDebtPayments").delete(offlineId);
}

// ==========================================
// METADATA
// ==========================================
export async function setMeta(key: string, value: any): Promise<void> {
  try {
    const db = await getDB();
    const tx = db.transaction("metadata", "readwrite");
    tx.objectStore("metadata").put({ key, value });
  } catch (err) {
    console.error("setMeta error:", err);
  }
}

export async function getMeta<T = any>(key: string): Promise<T | null> {
  try {
    const db = await getDB();
    const tx = db.transaction("metadata", "readonly");
    const store = tx.objectStore("metadata");

    return new Promise((resolve) => {
      const req = store.get(key);
      req.onsuccess = () => resolve(req.result ? req.result.value : null);
      req.onerror = () => resolve(null);
    });
  } catch (err) {
    return null;
  }
}

// ==========================================
// PURGE OFFLINE DATA ON SESSION TERMINATION
// ==========================================
export async function clearAllOfflineData(): Promise<void> {
  if (typeof window === "undefined") return;
  try {
    const db = await getDB();
    const stores: (keyof AvenciaDB)[] = [
      "products",
      "customers",
      "pendingSales",
      "pendingCustomers",
      "pendingDebtPayments",
      "metadata",
    ];
    const tx = db.transaction(stores, "readwrite");
    stores.forEach((storeName) => {
      try {
        tx.objectStore(storeName).clear();
      } catch (e) {
        // Ignore store errors if store is empty
      }
    });

    return new Promise((resolve) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch (err) {
    console.warn("Failed to clear offline data:", err);
  }
}

