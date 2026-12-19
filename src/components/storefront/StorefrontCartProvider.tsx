"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type {
  PublicStorefrontProduct,
  ValidatedCartLineItem,
  ValidatedCartResult,
} from "@/lib/storefront/types";
import type { PublicStorefrontIncentivesDTO } from "@/lib/storefront/incentives-core";

const CART_STORAGE_KEY = "avencia_luxury_cart_v1";
const CART_OPTIONS_STORAGE_KEY = "avencia_luxury_cart_options_v1";
const DRAWER_AUTO_OPENED_KEY = "avencia_drawer_auto_opened_v1";

export interface CartAddedToast {
  productName: string;
  quantity: number;
  totalItems: number;
}

export interface StoredCartEntry {
  productId: string;
  quantity: number;
  // Snapshot used purely for optimistic UI while server revalidates
  snapshot: {
    slug: string;
    name: string;
    brand: string | null;
    size: string | null;
    concentration: string | null;
    imageUrl: string | null;
    sellingPrice: number;
    availableQuantity: number;
  };
}

interface StorefrontCartContextValue {
  entries: StoredCartEntry[];
  validatedCart: ValidatedCartResult | null;
  isValidating: boolean;
  isDrawerOpen: boolean;
  lastAddedToast: CartAddedToast | null;
  dismissAddedToast: () => void;
  totalItems: number;
  estimatedSubtotal: number;
  incentives: PublicStorefrontIncentivesDTO | null;
  giftWrapRequested: boolean;
  setGiftWrapRequested: (next: boolean) => void;
  giftMessage: string;
  setGiftMessage: (msg: string) => void;
  deliveryZone: string;
  setDeliveryZone: (zone: string) => void;
  openDrawer: () => void;
  closeDrawer: () => void;
  addItem: (product: PublicStorefrontProduct, quantity?: number) => void;
  updateQuantity: (productId: string, quantity: number) => void;
  removeItem: (productId: string) => void;
  clearCart: () => void;
  revalidateCart: () => Promise<ValidatedCartResult | null>;
}

const StorefrontCartContext = createContext<StorefrontCartContextValue | undefined>(
  undefined
);

export function StorefrontCartProvider({ children }: { children: React.ReactNode }) {
  const [entries, setEntries] = useState<StoredCartEntry[]>([]);
  const [hydrated, setHydrated] = useState(false);
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [validatedCart, setValidatedCart] = useState<ValidatedCartResult | null>(null);
  const [isValidating, setIsValidating] = useState(false);
  const [hasAutoOpenedDrawer, setHasAutoOpenedDrawer] = useState(false);
  const [lastAddedToast, setLastAddedToast] = useState<CartAddedToast | null>(null);
  const [incentives, setIncentives] = useState<PublicStorefrontIncentivesDTO | null>(null);
  const [giftWrapRequested, setGiftWrapRequested] = useState(false);
  const [giftMessage, setGiftMessage] = useState("");
  const [deliveryZone, setDeliveryZone] = useState("");
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    let active = true;
    fetch("/api/storefront/incentives", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => {
        if (active && json?.success && json.data) {
          setIncentives(json.data);
          if (!json.data.giftWrap?.active) {
            setGiftWrapRequested(false);
          }
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  // Hydrate from localStorage & sessionStorage on mount
  useEffect(() => {
    try {
      const raw = localStorage.getItem(CART_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          const safe = parsed.filter(
            (e) =>
              e &&
              typeof e.productId === "string" &&
              typeof e.quantity === "number" &&
              e.quantity > 0 &&
              e.snapshot
          );
          setEntries(safe);
          if (safe.length > 0 && sessionStorage.getItem(DRAWER_AUTO_OPENED_KEY) === "1") {
            setHasAutoOpenedDrawer(true);
          }
        }
      }
      const rawOpts = localStorage.getItem(CART_OPTIONS_STORAGE_KEY);
      if (rawOpts) {
        const parsedOpts = JSON.parse(rawOpts);
        if (parsedOpts && typeof parsedOpts === "object") {
          setGiftWrapRequested(Boolean(parsedOpts.giftWrapRequested));
          setGiftMessage(typeof parsedOpts.giftMessage === "string" ? parsedOpts.giftMessage : "");
          setDeliveryZone(typeof parsedOpts.deliveryZone === "string" ? parsedOpts.deliveryZone : "");
        }
      }
    } catch {
      // ignore malformed storage
    } finally {
      setHydrated(true);
    }
  }, []);

  // Persist changes to localStorage
  useEffect(() => {
    if (!hydrated) return;
    try {
      localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(entries));
      localStorage.setItem(
        CART_OPTIONS_STORAGE_KEY,
        JSON.stringify({ giftWrapRequested, giftMessage, deliveryZone })
      );
    } catch {
      // ignore storage quota errors
    }
  }, [entries, giftWrapRequested, giftMessage, deliveryZone, hydrated]);

  const revalidateCart = useCallback(async (): Promise<ValidatedCartResult | null> => {
    if (entries.length === 0) {
      const empty: ValidatedCartResult = {
        items: [],
        subtotal: 0,
        currency: "GHS",
        hasIssues: false,
        issues: [],
      };
      setValidatedCart(empty);
      return empty;
    }

    setIsValidating(true);
    try {
      const res = await fetch("/api/storefront/cart/validate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        cache: "no-store",
        body: JSON.stringify({
          items: entries.map((e) => ({
            productId: e.productId,
            quantity: e.quantity,
          })),
        }),
      });
      const json = await res.json();
      if (res.ok && json.success && json.data) {
        const result = json.data as ValidatedCartResult;
        setValidatedCart(result);

        // Sync snapshot prices/availability quietly from server truth
        setEntries((prev) =>
          prev.map((entry) => {
            const match = result.items.find(
              (vi: ValidatedCartLineItem) => vi.productId === entry.productId
            );
            if (!match) return entry;
            return {
              ...entry,
              snapshot: {
                ...entry.snapshot,
                slug: match.slug,
                name: match.name,
                brand: match.brand,
                size: match.size,
                concentration: match.concentration,
                imageUrl: match.imageUrl,
                sellingPrice: match.unitPrice > 0 ? match.unitPrice : entry.snapshot.sellingPrice,
                availableQuantity: match.availableQuantity,
              },
            };
          })
        );

        return result;
      }
      return null;
    } catch {
      return null;
    } finally {
      setIsValidating(false);
    }
  }, [entries]);

  const cartSignature = useMemo(
    () => entries.map((e) => `${e.productId}:${e.quantity}`).join("|"),
    [entries]
  );
  const prevLenRef = useRef<number | null>(null);

  useEffect(() => {
    if (!hydrated) return;
    const isInitialOrCountChange =
      prevLenRef.current === null || prevLenRef.current !== entries.length;
    prevLenRef.current = entries.length;

    if (isInitialOrCountChange) {
      revalidateCart();
      return;
    }

    const timer = window.setTimeout(() => {
      revalidateCart();
    }, 250);

    return () => window.clearTimeout(timer);
  }, [hydrated, cartSignature, entries.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const dismissAddedToast = useCallback(() => {
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
    setLastAddedToast(null);
  }, []);

  const addItem = useCallback(
    (product: PublicStorefrontProduct, quantity = 1) => {
      const qtyToAdd = Math.max(1, Math.floor(quantity));
      let nextTotalCount = qtyToAdd;

      setEntries((prev) => {
        const existing = prev.find((e) => e.productId === product.id);
        let nextEntries: StoredCartEntry[];
        if (existing) {
          const capped = Math.min(
            product.availableQuantity > 0 ? product.availableQuantity : existing.quantity + qtyToAdd,
            existing.quantity + qtyToAdd
          );
          nextEntries = prev.map((e) =>
            e.productId === product.id
              ? {
                  ...e,
                  quantity: capped,
                  snapshot: {
                    slug: product.slug,
                    name: product.name,
                    brand: product.brand,
                    size: product.size,
                    concentration: product.concentration,
                    imageUrl: product.imageUrl,
                    sellingPrice: product.sellingPrice,
                    availableQuantity: product.availableQuantity,
                  },
                }
              : e
          );
        } else {
          nextEntries = [
            ...prev,
            {
              productId: product.id,
              quantity: Math.min(
                product.availableQuantity > 0 ? product.availableQuantity : qtyToAdd,
                qtyToAdd
              ),
              snapshot: {
                slug: product.slug,
                name: product.name,
                brand: product.brand,
                size: product.size,
                concentration: product.concentration,
                imageUrl: product.imageUrl,
                sellingPrice: product.sellingPrice,
                availableQuantity: product.availableQuantity,
              },
            },
          ];
        }
        nextTotalCount = nextEntries.reduce((sum, item) => sum + item.quantity, 0);
        return nextEntries;
      });

      if (!hasAutoOpenedDrawer) {
        setHasAutoOpenedDrawer(true);
        try {
          sessionStorage.setItem(DRAWER_AUTO_OPENED_KEY, "1");
        } catch {
          // ignore
        }
        setIsDrawerOpen(true);
        dismissAddedToast();
      } else {
        if (toastTimerRef.current) {
          clearTimeout(toastTimerRef.current);
        }
        setLastAddedToast({
          productName: product.name,
          quantity: qtyToAdd,
          totalItems: nextTotalCount,
        });
        toastTimerRef.current = setTimeout(() => {
          setLastAddedToast(null);
          toastTimerRef.current = null;
        }, 3500);
      }
    },
    [hasAutoOpenedDrawer, dismissAddedToast]
  );

  const updateQuantity = useCallback((productId: string, quantity: number) => {
    const cleanQty = Math.floor(quantity);
    if (cleanQty <= 0) {
      setEntries((prev) => prev.filter((e) => e.productId !== productId));
      return;
    }
    setEntries((prev) =>
      prev.map((e) => (e.productId === productId ? { ...e, quantity: cleanQty } : e))
    );
  }, []);

  const removeItem = useCallback((productId: string) => {
    setEntries((prev) => prev.filter((e) => e.productId !== productId));
  }, []);

  const clearCart = useCallback(() => {
    setEntries([]);
    setGiftWrapRequested(false);
    setGiftMessage("");
    setDeliveryZone("");
    setHasAutoOpenedDrawer(false);
    dismissAddedToast();
    try {
      sessionStorage.removeItem(DRAWER_AUTO_OPENED_KEY);
      localStorage.removeItem(CART_OPTIONS_STORAGE_KEY);
    } catch {
      // ignore
    }
    setValidatedCart({
      items: [],
      subtotal: 0,
      currency: "GHS",
      hasIssues: false,
      issues: [],
    });
  }, [dismissAddedToast]);

  const totalItems = useMemo(
    () => entries.reduce((sum, e) => sum + e.quantity, 0),
    [entries]
  );

  const estimatedSubtotal = useMemo(() => {
    const validatedPriceMap = new Map(
      (validatedCart?.items ?? []).map((item) => [item.productId, item.unitPrice])
    );
    return (
      Math.round(
        entries.reduce((sum, e) => {
          const validatedPrice = validatedPriceMap.get(e.productId);
          const unitPrice =
            typeof validatedPrice === "number" && validatedPrice > 0
              ? validatedPrice
              : e.snapshot.sellingPrice;
          return sum + unitPrice * e.quantity;
        }, 0) * 100
      ) / 100
    );
  }, [entries, validatedCart]);

  const value: StorefrontCartContextValue = {
    entries,
    validatedCart,
    isValidating,
    isDrawerOpen,
    lastAddedToast,
    dismissAddedToast,
    totalItems,
    estimatedSubtotal,
    incentives,
    giftWrapRequested,
    setGiftWrapRequested,
    giftMessage,
    setGiftMessage,
    deliveryZone,
    setDeliveryZone,
    openDrawer: () => {
      dismissAddedToast();
      setIsDrawerOpen(true);
    },
    closeDrawer: () => setIsDrawerOpen(false),
    addItem,
    updateQuantity,
    removeItem,
    clearCart,
    revalidateCart,
  };

  return (
    <StorefrontCartContext.Provider value={value}>
      {children}
    </StorefrontCartContext.Provider>
  );
}

export function useStorefrontCart() {
  const ctx = useContext(StorefrontCartContext);
  if (!ctx) {
    throw new Error("useStorefrontCart must be used within StorefrontCartProvider");
  }
  return ctx;
}
