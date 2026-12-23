"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  Check,
  Clock,
  Copy,
  CopyPlus,
  ExternalLink,
  Package,
  RefreshCw,
  RotateCcw,
  Search,
  Share2,
  Sparkles,
  Wifi,
  WifiOff,
  X,
} from "lucide-react";
import { cn, formatCurrency } from "@/lib/utils";
import { useToast } from "@/components/ui/ToastProvider";
import {
  QuickPriceProduct,
  copyTextToClipboard,
  formatCopyPrice,
  formatCopyProductAndPrice,
  getAvailabilityDisplay,
  searchQuickPriceIndex,
} from "@/lib/quick-price";
import { useQuickPrice } from "./QuickPriceProvider";
import { WhatsAppStatusShareSheet } from "@/components/products/WhatsAppStatusShareSheet";

export interface QuickPriceViewProps {
  mode: "overlay" | "page";
  onClose?: () => void;
}

export function QuickPriceView({ mode, onClose }: QuickPriceViewProps) {
  const router = useRouter();
  const toast = useToast();
  const {
    products,
    searchIndex,
    userRole,
    isOnline,
    isSyncing,
    isHydrated,
    freshness,
    syncNow,
  } = useQuickPrice();

  const [query, setQuery] = useState("");
  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const [selectedProductId, setSelectedProductId] = useState<string | null>(null);
  const [sharingProduct, setSharingProduct] = useState<QuickPriceProduct | null>(null);
  const [copiedFeedback, setCopiedFeedback] = useState<{
    id: string;
    kind: "price" | "full";
  } | null>(null);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});

  const inputRef = useRef<HTMLInputElement>(null);
  const itemRefs = useRef<Record<string, HTMLDivElement | null>>({});

  const resultLimit = mode === "overlay" ? 20 : 40;

  const results = useMemo(
    () => searchQuickPriceIndex(searchIndex, query, resultLimit),
    [searchIndex, query, resultLimit]
  );

  // Reset highlight index when query or result list changes
  useEffect(() => {
    setHighlightedIndex(0);
    setSelectedProductId(null);
  }, [query]);

  // Focus input immediately when mounted or when triggered via shortcut
  useEffect(() => {
    const focusInput = () => {
      requestAnimationFrame(() => {
        inputRef.current?.focus();
        inputRef.current?.select();
      });
    };

    focusInput();
    window.addEventListener("avencia:quick-price:focus", focusInput);
    return () => window.removeEventListener("avencia:quick-price:focus", focusInput);
  }, []);

  // Scroll highlighted result into view on keyboard navigation
  useEffect(() => {
    const current = results[highlightedIndex];
    if (!current) return;
    const node = itemRefs.current[current.product.id];
    if (node && typeof node.scrollIntoView === "function") {
      node.scrollIntoView({ block: "nearest", behavior: "smooth" });
    }
  }, [highlightedIndex, results]);

  const handleCopyPrice = async (product: QuickPriceProduct) => {
    const formatted = formatCopyPrice(product);
    const ok = await copyTextToClipboard(formatted);
    if (ok) {
      setCopiedFeedback({ id: product.id, kind: "price" });
      toast.success(`Copied ${formatted}`, "Price Copied");
      setTimeout(() => {
        setCopiedFeedback((prev) =>
          prev?.id === product.id && prev.kind === "price" ? null : prev
        );
      }, 1800);
    } else {
      toast.error("Unable to access clipboard on this browser", "Copy Failed");
    }
  };

  const handleCopyProductAndPrice = async (product: QuickPriceProduct) => {
    const text = formatCopyProductAndPrice(product);
    const ok = await copyTextToClipboard(text);
    if (ok) {
      setCopiedFeedback({ id: product.id, kind: "full" });
      toast.success(`Copied "${text}"`, "Product & Price Copied");
      setTimeout(() => {
        setCopiedFeedback((prev) =>
          prev?.id === product.id && prev.kind === "full" ? null : prev
        );
      }, 1800);
    } else {
      toast.error("Unable to access clipboard on this browser", "Copy Failed");
    }
  };

  const handleOpenProductDetails = (product: QuickPriceProduct) => {
    const searchToken = product.sku || product.name;
    const basePath = userRole === "WORKER" ? "/mobile/products" : "/products";
    const targetUrl = `${basePath}?productId=${encodeURIComponent(
      product.id
    )}&search=${encodeURIComponent(searchToken)}`;
    if (onClose) onClose();
    router.push(targetUrl);
  };

  const handleSearchAnother = () => {
    setQuery("");
    setSelectedProductId(null);
    setHighlightedIndex(0);
    inputRef.current?.focus();
  };

  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Escape") {
      e.preventDefault();
      if (mode === "overlay" && onClose) {
        onClose();
      } else if (query) {
        handleSearchAnother();
      }
      return;
    }

    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (results.length > 0) {
        setHighlightedIndex((prev) => Math.min(prev + 1, results.length - 1));
      }
      return;
    }

    if (e.key === "ArrowUp") {
      e.preventDefault();
      if (results.length > 0) {
        setHighlightedIndex((prev) => Math.max(prev - 1, 0));
      }
      return;
    }

    if (e.key === "Enter" && results.length > 0) {
      e.preventDefault();
      const chosen = results[highlightedIndex] || results[0];
      if (chosen) {
        setSelectedProductId(chosen.product.id);
      }
    }
  };

  const freshnessBadgeStyle =
    freshness.tone === "success"
      ? "bg-success/10 text-success border-success/25"
      : freshness.tone === "warning"
      ? "bg-warning/10 text-warning border-warning/30"
      : freshness.tone === "destructive"
      ? "bg-destructive/10 text-destructive border-destructive/30"
      : "bg-secondary text-muted-foreground border-border";

  const FreshnessIcon =
    !isOnline
      ? WifiOff
      : freshness.tone === "destructive" || freshness.status === "sync_failed_cached"
      ? AlertTriangle
      : freshness.status === "syncing"
      ? RefreshCw
      : freshness.status === "synced_recent"
      ? Wifi
      : Clock;

  return (
    <div className="flex flex-col gap-3 w-full">
      {/* Search Input Row */}
      <div className="relative">
        <Search className="w-5 h-5 text-muted-foreground absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          ref={inputRef}
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={handleInputKeyDown}
          placeholder="Search perfume, brand, size (e.g. 100ml), SKU or barcode..."
          aria-label="Quick price product search"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          className={cn(
            "w-full bg-card border border-border text-foreground placeholder:text-muted-foreground rounded-2xl transition-all focus:outline-none focus:ring-2 focus:ring-ring/30 focus:border-foreground/40",
            mode === "page"
              ? "h-14 pl-12 pr-12 text-base font-medium shadow-card"
              : "h-12 pl-12 pr-12 text-sm sm:text-base font-medium"
          )}
        />
        {query && (
          <button
            type="button"
            onClick={handleSearchAnother}
            aria-label="Clear search"
            className="absolute right-3 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-secondary transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Freshness Status & Sync Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-1">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <span
            className={cn(
              "inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold border shrink-0",
              freshnessBadgeStyle
            )}
          >
            <FreshnessIcon className={cn("w-3.5 h-3.5", isSyncing && "animate-spin")} />
            <span>{freshness.label}</span>
          </span>
          <span className="text-[11px] text-muted-foreground truncate hidden sm:inline">
            {freshness.detail}
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span className="text-[11px] text-muted-foreground tabular-nums">
            {products.length} {products.length === 1 ? "item" : "items"}
          </span>
          <button
            type="button"
            onClick={() => syncNow(true)}
            disabled={!isOnline || isSyncing}
            className={cn(
              "inline-flex items-center gap-1.5 h-8 px-3 rounded-full text-xs font-medium border border-border bg-card text-foreground transition-colors",
              !isOnline || isSyncing
                ? "opacity-50 cursor-not-allowed"
                : "hover:bg-secondary active:scale-95"
            )}
            aria-label="Refresh cached prices"
          >
            <RefreshCw className={cn("w-3.5 h-3.5", isSyncing && "animate-spin")} />
            <span>Sync</span>
          </button>
        </div>
      </div>

      {/* Mobile detail caption when offline/stale */}
      <p className="text-[11px] text-muted-foreground px-1 sm:hidden">
        {freshness.detail}
      </p>

      {/* Results Area */}
      <div
        className={cn(
          "space-y-2.5",
          mode === "overlay" && "max-h-[60vh] overflow-y-auto pr-0.5 custom-scrollbar"
        )}
      >
        {!isHydrated && products.length === 0 ? (
          <div className="p-8 rounded-2xl border border-border bg-card text-center space-y-2">
            <RefreshCw className="w-6 h-6 text-muted-foreground animate-spin mx-auto" />
            <p className="text-sm font-semibold text-foreground">Loading perfume price catalog...</p>
            <p className="text-xs text-muted-foreground">
              Preparing local instant lookup index
            </p>
          </div>
        ) : products.length === 0 ? (
          <div className="p-8 rounded-2xl border border-dashed border-border bg-card text-center space-y-3">
            <div className="w-11 h-11 rounded-2xl bg-secondary border border-border flex items-center justify-center mx-auto text-muted-foreground">
              {isOnline ? <Package className="w-5 h-5" /> : <WifiOff className="w-5 h-5 text-warning" />}
            </div>
            <div className="space-y-1 max-w-sm mx-auto">
              <p className="text-sm font-semibold text-foreground">
                {isOnline
                  ? "No active products cached yet"
                  : "Offline — no cached prices available"}
              </p>
              <p className="text-xs text-muted-foreground leading-relaxed">
                {isOnline
                  ? "Tap Sync to load active products from Avencia, or add products in your catalog."
                  : "Connect to the internet once while signed in so Avencia can sync your perfume prices for offline lookup."}
              </p>
            </div>
            {isOnline && (
              <button
                type="button"
                onClick={() => syncNow(true)}
                disabled={isSyncing}
                className="inline-flex items-center gap-1.5 h-10 px-4 rounded-full bg-primary text-primary-foreground text-xs font-semibold hover:opacity-90 active:scale-95 transition-all"
              >
                <RefreshCw className={cn("w-3.5 h-3.5", isSyncing && "animate-spin")} />
                <span>Sync Catalog Now</span>
              </button>
            )}
          </div>
        ) : results.length === 0 ? (
          <div className="p-8 rounded-2xl border border-dashed border-border bg-card text-center space-y-3">
            <Search className="w-7 h-7 text-muted-foreground mx-auto" />
            <div className="space-y-1">
              <p className="text-sm font-semibold text-foreground">
                No matching perfume for &ldquo;{query.trim()}&rdquo;
              </p>
              <p className="text-xs text-muted-foreground">
                Try searching by perfume name, brand, bottle size (e.g. 100ml), SKU, or barcode.
              </p>
            </div>
            <button
              type="button"
              onClick={handleSearchAnother}
              className="inline-flex items-center gap-1.5 h-10 px-4 rounded-full bg-secondary border border-border text-xs font-semibold text-foreground hover:bg-accent transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Search Another Product</span>
            </button>
          </div>
        ) : (
          <>
            {!query.trim() && (
              <div className="flex items-center justify-between px-1 text-[11px] text-muted-foreground">
                <span className="inline-flex items-center gap-1">
                  <Sparkles className="w-3 h-3" />
                  Showing quick catalog ({results.length} of {products.length} active products)
                </span>
                <span className="hidden sm:inline">↑↓ navigate • Enter select • Esc close</span>
              </div>
            )}

            {results.map(({ product }, index) => {
              const availability = getAvailabilityDisplay(product);
              const isHighlighted = index === highlightedIndex;
              const isSelected = selectedProductId === product.id;
              const showImage = Boolean(product.imageUrl) && !failedImages[product.id];
              const initials = product.name
                .split(/\s+/)
                .filter(Boolean)
                .slice(0, 2)
                .map((w) => w[0]?.toUpperCase() || "")
                .join("") || "AV";

              const priceCopied =
                copiedFeedback?.id === product.id && copiedFeedback.kind === "price";
              const fullCopied =
                copiedFeedback?.id === product.id && copiedFeedback.kind === "full";

              const stockPillStyle =
                availability.tone === "destructive"
                  ? "bg-destructive/10 text-destructive border-destructive/25"
                  : availability.tone === "warning"
                  ? "bg-warning/10 text-warning border-warning/25"
                  : "bg-success/10 text-success border-success/25";

              return (
                <div
                  key={product.id}
                  ref={(el) => {
                    itemRefs.current[product.id] = el;
                  }}
                  onMouseEnter={() => setHighlightedIndex(index)}
                  className={cn(
                    "rounded-2xl bg-card border p-3.5 sm:p-4 transition-all",
                    isSelected
                      ? "border-foreground ring-2 ring-ring/25 shadow-card"
                      : isHighlighted
                      ? "border-foreground/45 bg-card-elevated shadow-subtle"
                      : "border-border hover:border-foreground/30"
                  )}
                >
                  <div className="flex items-start gap-3 sm:gap-3.5">
                    {/* 1. Product Image or Monogram Placeholder */}
                    <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-xl bg-secondary border border-border flex items-center justify-center overflow-hidden shrink-0">
                      {showImage ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={product.imageUrl!}
                          alt={product.name}
                          className="w-full h-full object-cover"
                          onError={() =>
                            setFailedImages((prev) => ({ ...prev, [product.id]: true }))
                          }
                        />
                      ) : (
                        <span className="text-sm font-bold tracking-tight text-muted-foreground select-none">
                          {initials}
                        </span>
                      )}
                    </div>

                    {/* 2-7. Name, Brand, Size/Variant, Price, Availability, SKU */}
                    <div className="flex-1 min-w-0">
                      <div className="flex items-start justify-between gap-2.5">
                        <div className="min-w-0">
                          <h3 className="text-sm sm:text-base font-bold text-foreground leading-snug break-words">
                            {product.name}
                          </h3>
                          <div className="flex flex-wrap items-center gap-1.5 mt-1 text-xs text-muted-foreground">
                            {product.brand && (
                              <span className="font-medium text-foreground/85">{product.brand}</span>
                            )}
                            {product.brand && (product.size || product.concentration) && (
                              <span aria-hidden="true">•</span>
                            )}
                            {product.shade && (
                              <span className="px-2 py-0.5 rounded-full bg-secondary border border-border text-[11px] font-semibold text-foreground">
                                {product.shade}
                              </span>
                            )}
                            {product.finish && (
                              <span className="px-2 py-0.5 rounded-full bg-secondary/70 border border-border/70 text-[11px] font-medium text-muted-foreground">
                                {product.finish}
                              </span>
                            )}
                            {product.size && (
                              <span className="px-2 py-0.5 rounded-full bg-secondary border border-border text-[11px] font-semibold text-foreground">
                                {product.size}
                              </span>
                            )}
                            {product.concentration && (
                              <span className="px-2 py-0.5 rounded-full bg-secondary/70 border border-border/70 text-[11px] font-medium text-muted-foreground">
                                {product.concentration}
                              </span>
                            )}
                          </div>
                        </div>

                        {/* Authoritative Selling Price */}
                        <div className="text-right shrink-0">
                          <div className="text-lg sm:text-xl font-bold text-foreground tabular-nums tracking-tight">
                            {formatCurrency(product.sellingPrice, product.currency)}
                          </div>
                          {!freshness.isLiveVerified && (
                            <div className="text-[10px] font-medium text-warning mt-0.5">
                              Cached price
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Availability & SKU / Barcode Metadata */}
                      <div className="flex flex-wrap items-center gap-2 mt-2.5">
                        <span
                          className={cn(
                            "inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border",
                            stockPillStyle
                          )}
                        >
                          <span
                            className={cn(
                              "w-1.5 h-1.5 rounded-full",
                              availability.tone === "destructive"
                                ? "bg-destructive"
                                : availability.tone === "warning"
                                ? "bg-warning"
                                : "bg-success"
                            )}
                          />
                          {availability.label}
                        </span>

                        {product.sku && (
                          <span className="text-[11px] font-mono text-muted-foreground">
                            SKU: {product.sku}
                          </span>
                        )}

                        {product.barcode && (
                          <span className="text-[11px] font-mono text-muted-foreground hidden sm:inline">
                            Barcode: {product.barcode}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Quick Actions (Large mobile touch targets >= 44px on mobile) */}
                  <div className="mt-3 pt-2.5 border-t border-border/70 flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleCopyPrice(product)}
                      className={cn(
                        "inline-flex items-center justify-center gap-1.5 min-h-[44px] sm:min-h-[34px] px-3.5 rounded-full text-xs font-semibold transition-all active:scale-95",
                        priceCopied
                          ? "bg-success/15 text-success border border-success/30"
                          : "bg-primary text-primary-foreground hover:opacity-90"
                      )}
                    >
                      {priceCopied ? (
                        <Check className="w-3.5 h-3.5" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      <span>{priceCopied ? "Copied Price" : "Copy Price"}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleCopyProductAndPrice(product)}
                      className={cn(
                        "inline-flex items-center justify-center gap-1.5 min-h-[44px] sm:min-h-[34px] px-3.5 rounded-full text-xs font-medium border transition-all active:scale-95",
                        fullCopied
                          ? "bg-success/15 text-success border-success/30"
                          : "bg-secondary border-border text-foreground hover:bg-accent"
                      )}
                    >
                      {fullCopied ? (
                        <Check className="w-3.5 h-3.5" />
                      ) : (
                        <CopyPlus className="w-3.5 h-3.5" />
                      )}
                      <span>{fullCopied ? "Copied Name & Price" : "Copy Name & Price"}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setSharingProduct(product)}
                      className="inline-flex items-center justify-center gap-1.5 min-h-[44px] sm:min-h-[34px] px-3 rounded-full text-xs font-medium border border-border bg-card text-foreground hover:bg-secondary transition-all active:scale-95"
                    >
                      <Share2 className="w-3.5 h-3.5" />
                      <span>Status Share</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleOpenProductDetails(product)}
                      className="inline-flex items-center justify-center gap-1.5 min-h-[44px] sm:min-h-[34px] px-3 rounded-full text-xs font-medium border border-border bg-card text-muted-foreground hover:text-foreground hover:bg-secondary transition-all active:scale-95"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span>Product Details</span>
                    </button>

                    {query.trim() && (
                      <button
                        type="button"
                        onClick={handleSearchAnother}
                        className="inline-flex items-center justify-center gap-1.5 min-h-[44px] sm:min-h-[34px] px-3 rounded-full text-xs font-medium text-muted-foreground hover:text-foreground hover:bg-secondary transition-all ml-auto"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>Search Another</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </>
        )}
      </div>

      <WhatsAppStatusShareSheet
        product={sharingProduct}
        isOpen={!!sharingProduct}
        onClose={() => setSharingProduct(null)}
      />
    </div>
  );
}
