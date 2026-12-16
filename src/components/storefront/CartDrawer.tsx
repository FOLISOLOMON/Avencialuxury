"use client";

import React from "react";
import Link from "next/link";
import { CheckCircle2, Minus, Plus, ShoppingBag, Trash2, X, ArrowRight } from "lucide-react";
import { useStorefrontCart } from "./StorefrontCartProvider";
import { formatCurrency } from "@/lib/utils";
import { ProductImage } from "./ProductImage";

export function CartDrawer() {
  const {
    entries,
    validatedCart,
    isDrawerOpen,
    lastAddedToast,
    dismissAddedToast,
    openDrawer,
    closeDrawer,
    updateQuantity,
    removeItem,
    estimatedSubtotal,
  } = useStorefrontCart();

  if (!isDrawerOpen) {
    if (!lastAddedToast) return null;
    return (
      <div
        role="status"
        aria-live="polite"
        className="fixed bottom-5 right-4 sm:right-6 z-50 max-w-sm rounded-2xl border border-[#F3EBDD]/20 bg-[#451E2D] text-[#F3EBDD] px-4 py-3 shadow-[0_18px_40px_-12px_rgba(29,11,18,0.65)] flex items-center gap-3"
      >
        <CheckCircle2 className="w-4 h-4 shrink-0 text-[#F3EBDD]" />
        <div className="min-w-0 flex-1">
          <div className="text-xs font-medium truncate">
            Added {lastAddedToast.productName}
          </div>
          <div className="text-[11px] text-[#F3EBDD]/70">
            {lastAddedToast.totalItems} item{lastAddedToast.totalItems === 1 ? "" : "s"} in your selection
          </div>
        </div>
        <button
          type="button"
          onClick={openDrawer}
          className="px-3 py-1.5 rounded-full bg-[#F3EBDD] text-[#451E2D] text-[10px] uppercase tracking-[0.16em] font-semibold hover:bg-white shrink-0"
        >
          View Bag
        </button>
        <button
          type="button"
          onClick={dismissAddedToast}
          aria-label="Dismiss notification"
          className="p-1 text-[#F3EBDD]/60 hover:text-[#F3EBDD]"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    );
  }

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-[#1D0B12]/55 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Shopping bag"
    >
      <div className="fixed inset-0" onClick={closeDrawer} />

      <div className="relative z-10 w-full max-w-md bg-[#F3EBDD] text-[#2A111B] h-full flex flex-col shadow-2xl border-l border-[#451E2D]/15">
        <div className="px-6 py-5 border-b border-[#451E2D]/12 flex items-center justify-between">
          <div>
            <h2
              className="text-2xl font-medium text-[#451E2D]"
              style={{ fontFamily: "var(--font-cormorant), serif" }}
            >
              Your Selection
            </h2>
            <p className="text-[11px] uppercase tracking-[0.18em] text-[#451E2D]/60">
              {entries.length === 0
                ? "Empty Bag"
                : `${entries.reduce((s, e) => s + e.quantity, 0)} Item(s)`}
            </p>
          </div>
          <button
            type="button"
            onClick={closeDrawer}
            aria-label="Close bag"
            className="p-2 rounded-full text-[#451E2D]/70 hover:text-[#451E2D] hover:bg-[#451E2D]/10 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-4">
          {validatedCart?.hasIssues && (
            <div className="rounded-xl border border-[#8A4B18]/25 bg-[#FBF4E6] px-4 py-3 text-xs text-[#6B380D]">
              {validatedCart.issues[0]}
            </div>
          )}

          {entries.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center py-12 space-y-4">
              <div className="w-14 h-14 rounded-full border border-[#451E2D]/15 flex items-center justify-center text-[#451E2D]/50">
                <ShoppingBag className="w-6 h-6" />
              </div>
              <div className="space-y-1">
                <p
                  className="text-xl text-[#451E2D]"
                  style={{ fontFamily: "var(--font-cormorant), serif" }}
                >
                  Your fragrance bag is empty
                </p>
                <p className="text-xs text-[#451E2D]/65 max-w-xs">
                  Explore our curated scents and select a bottle to begin your order request.
                </p>
              </div>
              <Link
                href="/shop"
                onClick={closeDrawer}
                className="px-6 py-2.5 rounded-full bg-[#451E2D] text-[#F3EBDD] text-xs uppercase tracking-[0.18em] hover:bg-[#341521] transition-colors"
              >
                Explore Shop
              </Link>
            </div>
          ) : (
            entries.map((entry) => {
              const serverLine = validatedCart?.items.find(
                (i) => i.productId === entry.productId
              );
              const unitPrice =
                serverLine && serverLine.unitPrice > 0
                  ? serverLine.unitPrice
                  : entry.snapshot.sellingPrice;
              const maxAvailable =
                serverLine?.availableQuantity ?? entry.snapshot.availableQuantity;

              return (
                <div
                  key={entry.productId}
                  className="flex gap-4 pb-4 border-b border-[#451E2D]/10"
                >
                  <Link
                    href={`/shop/${entry.snapshot.slug}`}
                    onClick={closeDrawer}
                    className="w-20 shrink-0"
                  >
                    <ProductImage
                      src={entry.snapshot.imageUrl}
                      alt={entry.snapshot.name}
                      sizeLabel={entry.snapshot.size}
                      variant="thumb"
                      className="rounded-lg"
                    />
                  </Link>

                  <div className="flex-1 min-w-0 flex flex-col justify-between">
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <Link
                          href={`/shop/${entry.snapshot.slug}`}
                          onClick={closeDrawer}
                          className="text-sm font-medium text-[#451E2D] hover:underline leading-snug"
                        >
                          {entry.snapshot.name}
                        </Link>
                        <button
                          type="button"
                          onClick={() => removeItem(entry.productId)}
                          aria-label={`Remove ${entry.snapshot.name}`}
                          className="text-[#451E2D]/45 hover:text-[#8A1C1C] transition-colors p-1"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <p className="text-[11px] text-[#451E2D]/60 mt-0.5">
                        {[entry.snapshot.size, entry.snapshot.concentration]
                          .filter(Boolean)
                          .join(" · ") || "Eau de Parfum"}
                      </p>
                      {serverLine?.issue && (
                        <p className="text-[11px] text-[#8A4B18] mt-1">{serverLine.issue}</p>
                      )}
                    </div>

                    <div className="flex items-center justify-between mt-3">
                      <div className="inline-flex items-center rounded-full border border-[#451E2D]/20 bg-[#FAF6EE]">
                        <button
                          type="button"
                          onClick={() => updateQuantity(entry.productId, entry.quantity - 1)}
                          aria-label="Decrease quantity"
                          className="p-1.5 text-[#451E2D] hover:bg-[#451E2D]/8 rounded-l-full"
                        >
                          <Minus className="w-3 h-3" />
                        </button>
                        <span className="px-2.5 text-xs font-medium text-[#451E2D]">
                          {entry.quantity}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            updateQuantity(
                              entry.productId,
                              maxAvailable > 0
                                ? Math.min(maxAvailable, entry.quantity + 1)
                                : entry.quantity + 1
                            )
                          }
                          aria-label="Increase quantity"
                          className="p-1.5 text-[#451E2D] hover:bg-[#451E2D]/8 rounded-r-full"
                        >
                          <Plus className="w-3 h-3" />
                        </button>
                      </div>

                      <div className="text-xs font-semibold text-[#451E2D]">
                        {formatCurrency(unitPrice * entry.quantity)}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {entries.length > 0 && (
          <div className="px-6 py-5 border-t border-[#451E2D]/15 bg-[#EFE4D2]/70 space-y-4">
            <div className="flex items-center justify-between text-sm">
              <span className="uppercase tracking-[0.18em] text-[11px] text-[#451E2D]/70">
                Estimated Subtotal
              </span>
              <span className="text-base font-semibold text-[#451E2D]">
                {formatCurrency(estimatedSubtotal)}
              </span>
            </div>
            <p className="text-[11px] text-[#451E2D]/65 leading-relaxed">
              No immediate online charge. Avencia reviews availability and confirms delivery
              with you before payment.
            </p>
            <div className="grid grid-cols-2 gap-2.5">
              <Link
                href="/cart"
                onClick={closeDrawer}
                className="py-3 px-4 rounded-full border border-[#451E2D]/30 text-center text-xs uppercase tracking-[0.15em] text-[#451E2D] hover:bg-[#451E2D]/8 transition-colors"
              >
                View Bag
              </Link>
              <Link
                href="/checkout"
                onClick={closeDrawer}
                className="py-3 px-4 rounded-full bg-[#451E2D] text-[#F3EBDD] text-center text-xs uppercase tracking-[0.15em] hover:bg-[#341521] transition-colors inline-flex items-center justify-center gap-1.5"
              >
                <span>Checkout</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
