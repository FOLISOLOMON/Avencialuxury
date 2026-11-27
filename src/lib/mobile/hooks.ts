"use client";

import { useState, useEffect, useCallback } from "react";
import { syncManager } from "./sync";
import {
  getCachedProducts,
  getCachedCustomers,
  cacheCustomers,
  getPendingSales,
  getPendingCustomers,
  getPendingDebtPayments,
  removePendingSale,
  removePendingCustomer,
  removePendingDebtPayment,
  updatePendingSale,
  updatePendingDebtPayment,
} from "./db";
import {
  MobileProduct,
  MobileCustomer,
  PendingSale,
  PendingCustomer,
  PendingDebtPayment,
  SyncStatus,
} from "./types";

export function useOnlineStatus() {
  const [isOnline, setIsOnline] = useState<boolean>(true);

  useEffect(() => {
    if (typeof window === "undefined") return;
    setIsOnline(navigator.onLine);

    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);

    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, []);

  return isOnline;
}

export function useSyncStatus() {
  const [status, setStatus] = useState<{
    state: SyncStatus;
    pendingCount: number;
    lastSyncedAt: string | null;
    message?: string;
  }>({
    state: "synced",
    pendingCount: 0,
    lastSyncedAt: null,
  });

  useEffect(() => {
    const unsubscribe = syncManager.subscribe((newStatus) => {
      setStatus(newStatus);
    });
    return () => unsubscribe();
  }, []);

  const triggerSync = useCallback(() => {
    return syncManager.syncNow("user_tap");
  }, []);

  return { ...status, triggerSync };
}

export function useMobileProducts() {
  const [products, setProducts] = useState<MobileProduct[]>([]);
  const [loading, setLoading] = useState(true);

  const reloadProducts = useCallback(async () => {
    setLoading(true);
    try {
      // 1. First get cached items from IndexedDB instantly
      const cached = await getCachedProducts();
      if (cached && cached.length > 0) {
        setProducts(cached);
        setLoading(false);
      }

      // 2. If online, fetch fresh products in background
      if (navigator.onLine) {
        await syncManager.refreshCacheFromServer();
        const fresh = await getCachedProducts();
        setProducts(fresh);
      }
    } catch (e) {
      console.warn("Failed to load mobile products:", e);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    reloadProducts();

    const handleSync = () => {
      reloadProducts();
    };
    window.addEventListener("avencia:sync:products", handleSync);
    window.addEventListener("avencia:sync:inventory", handleSync);
    window.addEventListener("avencia:sync:batches", handleSync);
    window.addEventListener("avencia:sync:sales", handleSync);
    return () => {
      window.removeEventListener("avencia:sync:products", handleSync);
      window.removeEventListener("avencia:sync:inventory", handleSync);
      window.removeEventListener("avencia:sync:batches", handleSync);
      window.removeEventListener("avencia:sync:sales", handleSync);
    };
  }, [reloadProducts]);

  return { products, loading, refetch: reloadProducts };
}

export function useMobileCustomers() {
  const [customers, setCustomers] = useState<MobileCustomer[]>([]);
  const [loading, setLoading] = useState(true);

  const reloadCustomers = useCallback(async () => {
    setLoading(true);
    try {
      // 1. First get cached customers for instant UI display
      const cached = await getCachedCustomers();
      if (cached && cached.length > 0) {
        setCustomers(cached);
        setLoading(false);
      }

      // 2. If online, fetch directly from server without stale cache
      if (typeof window !== "undefined" && navigator.onLine) {
        try {
          const res = await fetch("/api/customers", { cache: "no-store" });
          if (res.ok) {
            const json = await res.json();
            if (json.success && Array.isArray(json.data)) {
              const mapped: MobileCustomer[] = json.data.map((c: any) => ({
                id: c.id,
                name: c.name,
                phone: c.phone,
                email: c.email,
                notes: c.notes,
                totalDebt: Number(c.totalDebt ?? c.totalOutstandingDebt ?? 0),
                totalSpent: Number(c.totalSpent ?? c.totalSpend ?? 0),
                lastPurchaseDate: c.lastPurchaseDate,
                sales: c.sales || [],
              }));
              setCustomers(mapped);
              setLoading(false);
              cacheCustomers(mapped).catch(() => {});
              return;
            }
          }
        } catch (fetchErr) {
          console.warn("Direct fetch /api/customers error:", fetchErr);
        }

        // Fallback to syncManager refresh if direct fetch failed
        await syncManager.refreshCacheFromServer();
        const fresh = await getCachedCustomers();
        if (fresh && fresh.length > 0) {
          setCustomers(fresh);
        }
      }
    } catch (e) {
      console.warn("Failed to load mobile customers:", e);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    reloadCustomers();

    const handleSync = () => {
      reloadCustomers();
    };
    window.addEventListener("avencia:sync:customers", handleSync);
    window.addEventListener("avencia:sync:sales", handleSync);
    return () => {
      window.removeEventListener("avencia:sync:customers", handleSync);
      window.removeEventListener("avencia:sync:sales", handleSync);
    };
  }, [reloadCustomers]);

  return { customers, loading, refetch: reloadCustomers };
}

export function usePendingQueue() {
  const [pendingSales, setPendingSales] = useState<PendingSale[]>([]);
  const [pendingCusts, setPendingCusts] = useState<PendingCustomer[]>([]);
  const [pendingDebts, setPendingDebts] = useState<PendingDebtPayment[]>([]);
  const [loading, setLoading] = useState(true);

  const reloadQueue = useCallback(async () => {
    setLoading(true);
    try {
      const [sales, custs, debts] = await Promise.all([
        getPendingSales(),
        getPendingCustomers(),
        getPendingDebtPayments(),
      ]);
      setPendingSales(sales);
      setPendingCusts(custs);
      setPendingDebts(debts);
    } finally {
      setLoading(false);
    }
  }, []);

  const retryFailedSale = useCallback(async (sale: PendingSale) => {
    await updatePendingSale({
      ...sale,
      status: "pending",
      retryCount: 0,
      errorMessage: undefined,
    });
    await syncManager.syncNow("manual_retry");
  }, []);

  const discardPendingSale = useCallback(async (offlineId: string) => {
    await removePendingSale(offlineId);
    await reloadQueue();
  }, [reloadQueue]);

  const retryFailedDebt = useCallback(async (debt: PendingDebtPayment) => {
    await updatePendingDebtPayment({
      ...debt,
      status: "pending",
      retryCount: 0,
      errorMessage: undefined,
    });
    await syncManager.syncNow("manual_retry");
  }, []);

  const discardPendingDebt = useCallback(async (offlineId: string) => {
    await removePendingDebtPayment(offlineId);
    await reloadQueue();
  }, [reloadQueue]);

  const discardPendingCustomer = useCallback(async (offlineId: string) => {
    await removePendingCustomer(offlineId);
    await reloadQueue();
  }, [reloadQueue]);

  useEffect(() => {
    reloadQueue();
    const unsubscribe = syncManager.subscribe(() => {
      reloadQueue();
    });
    return () => unsubscribe();
  }, [reloadQueue]);

  return {
    pendingSales,
    pendingCustomers: pendingCusts,
    pendingDebtPayments: pendingDebts,
    totalPending: pendingSales.length + pendingCusts.length + pendingDebts.length,
    loading,
    reloadQueue,
    retryFailedSale,
    discardPendingSale,
    retryFailedDebt,
    discardPendingDebt,
    discardPendingCustomer,
  };
}

export { usePwaInstall } from "@/lib/hooks/usePwaInstall";

