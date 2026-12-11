"use client";

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import {
  QuickPriceFreshness,
  QuickPriceProduct,
  QuickPriceSearchEntry,
  QuickPriceSyncMeta,
  buildQuickPriceSearchIndex,
  computeFreshness,
  shouldTriggerQuickPriceShortcut,
  syncQuickPriceCatalog,
} from "@/lib/quick-price/core";
import {
  purgeOtherBusinessesFromCache,
  quickPriceIdbAdapter,
  readStoredQuickPriceScope,
  writeStoredQuickPriceScope,
} from "@/lib/quick-price/cache";
import { QuickPriceOverlay } from "./QuickPriceOverlay";

const PUBLIC_PREFIXES = [
  "/login",
  "/setup",
  "/forgot-password",
  "/reset-password",
  "/invite",
  "/connect",
];

export interface QuickPriceContextValue {
  isOpen: boolean;
  open: () => void;
  close: () => void;
  toggle: () => void;
  products: QuickPriceProduct[];
  searchIndex: QuickPriceSearchEntry[];
  meta: QuickPriceSyncMeta | null;
  businessId: string | null;
  userRole: "OWNER" | "WORKER";
  isOnline: boolean;
  isSyncing: boolean;
  isHydrated: boolean;
  freshness: QuickPriceFreshness;
  syncNow: (forceFull?: boolean) => Promise<void>;
}

const QuickPriceContext = createContext<QuickPriceContextValue | undefined>(undefined);

export function QuickPriceProvider({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const isPublicRoute =
    !pathname ||
    PUBLIC_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));

  const [isOpen, setIsOpen] = useState(false);
  const [products, setProducts] = useState<QuickPriceProduct[]>([]);
  const [meta, setMeta] = useState<QuickPriceSyncMeta | null>(null);
  const [businessId, setBusinessId] = useState<string | null>(null);
  const [userRole, setUserRole] = useState<"OWNER" | "WORKER">("OWNER");
  const [isOnline, setIsOnline] = useState<boolean>(true);
  const [isSyncing, setIsSyncing] = useState(false);
  const [isHydrated, setIsHydrated] = useState(false);

  const isSyncingRef = useRef(false);
  const businessIdRef = useRef<string | null>(null);
  businessIdRef.current = businessId;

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

  const hydrateFromCache = useCallback(async (targetBusinessId: string) => {
    const [cachedProducts, cachedMeta] = await Promise.all([
      quickPriceIdbAdapter.getBusinessProducts(targetBusinessId),
      quickPriceIdbAdapter.getSyncMeta(targetBusinessId),
    ]);
    setProducts(cachedProducts);
    setMeta(cachedMeta);
    setIsHydrated(true);
  }, []);

  const resolveScope = useCallback(async (): Promise<{
    businessId: string;
    role: "OWNER" | "WORKER";
  } | null> => {
    const stored = readStoredQuickPriceScope();

    if (typeof window !== "undefined" && !navigator.onLine) {
      if (stored) {
        setBusinessId(stored.businessId);
        setUserRole(stored.role);
        return stored;
      }
      return null;
    }

    try {
      const res = await fetch("/api/auth/me", {
        method: "GET",
        cache: "no-store",
        headers: { Accept: "application/json" },
      });

      if (res.ok) {
        const json = await res.json();
        const u = json?.user || json?.data?.user;
        if (json?.success && u?.businessId) {
          const role: "OWNER" | "WORKER" = u.role === "WORKER" ? "WORKER" : "OWNER";
          const scope = { businessId: String(u.businessId), role };
          setBusinessId(scope.businessId);
          setUserRole(scope.role);
          writeStoredQuickPriceScope(scope);
          await purgeOtherBusinessesFromCache(scope.businessId);
          return scope;
        }
      }
    } catch {
      // Network failure — fall back to stored scope if available
    }

    if (stored) {
      setBusinessId(stored.businessId);
      setUserRole(stored.role);
      return stored;
    }
    return null;
  }, []);

  const syncNow = useCallback(
    async (forceFull = false) => {
      if (isPublicRoute || isSyncingRef.current) return;

      let activeBusinessId = businessIdRef.current;
      if (!activeBusinessId) {
        const scope = await resolveScope();
        activeBusinessId = scope?.businessId || null;
      }
      if (!activeBusinessId) {
        setIsHydrated(true);
        return;
      }

      if (typeof window !== "undefined" && !navigator.onLine) {
        await hydrateFromCache(activeBusinessId);
        return;
      }

      isSyncingRef.current = true;
      setIsSyncing(true);

      try {
        const result = await syncQuickPriceCatalog({
          businessId: activeBusinessId,
          adapter: quickPriceIdbAdapter,
          isOnline: typeof navigator !== "undefined" ? navigator.onLine : true,
          forceFull,
          fetcher: async ({ sinceVersion, sinceCount }) => {
            const params = new URLSearchParams({ mode: "quick-price" });
            if (sinceVersion !== undefined) params.set("sinceVersion", String(sinceVersion));
            if (sinceCount !== undefined) params.set("sinceCount", String(sinceCount));

            const res = await fetch(`/api/products?${params.toString()}`, {
              method: "GET",
              cache: "no-store",
              headers: { Accept: "application/json" },
            });
            const json = await res.json();
            if (!res.ok) {
              return {
                success: false,
                error: json?.error || `HTTP ${res.status}`,
              };
            }
            return json;
          },
        });

        setProducts(result.products);
        setMeta(result.meta);
        setIsHydrated(true);
      } catch (err) {
        console.warn("[QuickPrice] syncNow warning:", err);
      } finally {
        isSyncingRef.current = false;
        setIsSyncing(false);
      }
    },
    [hydrateFromCache, isPublicRoute, resolveScope]
  );

  // Initial hydration & background sync on authenticated routes
  useEffect(() => {
    if (isPublicRoute) return;

    let cancelled = false;
    (async () => {
      const stored = readStoredQuickPriceScope();
      if (stored && !cancelled) {
        setBusinessId(stored.businessId);
        setUserRole(stored.role);
        await hydrateFromCache(stored.businessId);
      }

      const scope = await resolveScope();
      if (cancelled) return;
      if (scope) {
        await hydrateFromCache(scope.businessId);
        if (navigator.onLine) {
          await syncNow(false);
        }
      } else {
        setIsHydrated(true);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [hydrateFromCache, isPublicRoute, resolveScope, syncNow]);

  // Listen for live catalog/inventory updates & connection restoration
  useEffect(() => {
    if (isPublicRoute) return;

    const handleCatalogUpdate = () => {
      syncNow(false);
    };
    const handleOnline = () => {
      syncNow(false);
    };

    window.addEventListener("avencia:sync:products", handleCatalogUpdate);
    window.addEventListener("avencia:sync:inventory", handleCatalogUpdate);
    window.addEventListener("avencia:sync:batches", handleCatalogUpdate);
    window.addEventListener("avencia:sync:sales", handleCatalogUpdate);
    window.addEventListener("online", handleOnline);

    return () => {
      window.removeEventListener("avencia:sync:products", handleCatalogUpdate);
      window.removeEventListener("avencia:sync:inventory", handleCatalogUpdate);
      window.removeEventListener("avencia:sync:batches", handleCatalogUpdate);
      window.removeEventListener("avencia:sync:sales", handleCatalogUpdate);
      window.removeEventListener("online", handleOnline);
    };
  }, [isPublicRoute, syncNow]);

  const open = useCallback(() => {
    setIsOpen(true);
    if (typeof navigator !== "undefined" && navigator.onLine) {
      syncNow(false);
    }
  }, [syncNow]);

  const close = useCallback(() => {
    setIsOpen(false);
  }, []);

  const toggle = useCallback(() => {
    setIsOpen((prev) => {
      const next = !prev;
      if (next && typeof navigator !== "undefined" && navigator.onLine) {
        syncNow(false);
      }
      return next;
    });
  }, [syncNow]);

  // Global Ctrl + K / Cmd + K shortcut (disabled inside inputs/textareas/contenteditable)
  useEffect(() => {
    if (isPublicRoute) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (!shouldTriggerQuickPriceShortcut(event)) return;
      event.preventDefault();

      if (pathname === "/quick-price") {
        window.dispatchEvent(new CustomEvent("avencia:quick-price:focus"));
        return;
      }

      toggle();
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isPublicRoute, pathname, toggle]);

  // Close overlay automatically if navigating away to another route
  useEffect(() => {
    setIsOpen(false);
  }, [pathname]);

  const searchIndex = useMemo(() => buildQuickPriceSearchIndex(products), [products]);

  const freshness = useMemo(
    () =>
      computeFreshness({
        isOnline,
        isSyncing,
        lastSyncedAt: meta?.lastSyncedAt || null,
        lastError: meta?.lastError || null,
        productCount: products.length,
      }),
    [isOnline, isSyncing, meta, products.length]
  );

  const value = useMemo<QuickPriceContextValue>(
    () => ({
      isOpen,
      open,
      close,
      toggle,
      products,
      searchIndex,
      meta,
      businessId,
      userRole,
      isOnline,
      isSyncing,
      isHydrated,
      freshness,
      syncNow,
    }),
    [
      isOpen,
      open,
      close,
      toggle,
      products,
      searchIndex,
      meta,
      businessId,
      userRole,
      isOnline,
      isSyncing,
      isHydrated,
      freshness,
      syncNow,
    ]
  );

  return (
    <QuickPriceContext.Provider value={value}>
      {children}
      {!isPublicRoute && <QuickPriceOverlay />}
    </QuickPriceContext.Provider>
  );
}

export function useQuickPrice(): QuickPriceContextValue {
  const ctx = useContext(QuickPriceContext);
  if (!ctx) {
    throw new Error("useQuickPrice must be used within a QuickPriceProvider");
  }
  return ctx;
}
