"use client";

import React, { useEffect, useRef } from "react";
import Link from "next/link";
import gsap from "gsap";
import {
  ArrowRight,
  CheckCircle2,
  Minus,
  Plus,
  ShoppingBag,
  Trash2,
  X,
} from "lucide-react";
import { useStorefrontCart } from "./StorefrontCartProvider";
import { formatCurrency } from "@/lib/utils";
import { ProductImage } from "./ProductImage";
import { FreeDeliveryProgressBar } from "./FreeDeliveryProgressBar";
import { useDialogA11y } from "@/hooks/useDialogA11y";
import { useStorefrontMotion } from "./motion/StorefrontMotionProvider";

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
    incentives,
    deliveryZone,
  } = useStorefrontCart();

  const panelRef = useRef<HTMLDivElement | null>(null);
  const { pauseScroll, resumeScroll } = useStorefrontMotion();

  useDialogA11y({
    isOpen: isDrawerOpen,
    onClose: closeDrawer,
    containerRef: panelRef,
  });

  useEffect(() => {
    if (isDrawerOpen) {
      pauseScroll();
      return () => resumeScroll();
    }
  }, [isDrawerOpen, pauseScroll, resumeScroll]);

  useEffect(() => {
    const panel = panelRef.current;
    if (!panel || !isDrawerOpen) return;

    const prefersReduced = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;
    if (prefersReduced) return;

    const ctx = gsap.context(() => {
      gsap.fromTo(
        panel,
        { xPercent: 100 },
        { xPercent: 0, duration: 0.45, ease: "power4.out", clearProps: "transform" }
      );
    }, panelRef);

    return () => ctx.revert();
  }, [isDrawerOpen]);

  if (!isDrawerOpen) {
    if (!lastAddedToast) return null;
    return (
      <div
        role="status"
        aria-live="polite"
        className="fixed bottom-20 lg:bottom-6 left-4 right-4 sm:left-auto sm:right-6 z-50 sm:max-w-sm bg-black text-white border border-white/25 px-4 py-3 shadow-2xl flex items-center gap-3"
      >
        <CheckCircle2 className="w-4 h-4 shrink-0 text-white" />
        <div className="min-w-0 flex-1">
          <div className="text-xs font-medium truncate">
            Added {lastAddedToast.productName}
          </div>
          <div className="sf-mono text-[10px] uppercase tracking-[0.16em] text-neutral-400 mt-0.5">
            {lastAddedToast.totalItems} item{lastAddedToast.totalItems === 1 ? "" : "s"} in selection
          </div>
        </div>
        <button
          type="button"
          onClick={openDrawer}
          className="px-3.5 min-h-[38px] bg-white text-black sf-mono text-[10px] uppercase tracking-[0.18em] font-medium hover:bg-neutral-200 shrink-0 transition-colors"
        >
          View Bag
        </button>
        <button
          type="button"
          onClick={dismissAddedToast}
          aria-label="Dismiss notification"
          className="min-w-[44px] min-h-[44px] -mr-2 inline-flex items-center justify-center text-neutral-400 hover:text-white transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    );
  }

  const totalCount = entries.reduce((s, e) => s + e.quantity, 0);

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/65 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Shopping bag"
    >
      <div
        className="fixed inset-0"
        aria-hidden="true"
        onClick={closeDrawer}
      />

      <div
        ref={panelRef}
        tabIndex={-1}
        className="relative z-10 w-full max-w-md bg-white text-black h-full flex flex-col border-l border-black/20"
      >
        {/* Header */}
        <div className="px-6 py-5 border-b border-black/15 flex items-center justify-between">
          <div>
            <h2 className="sf-serif text-3xl font-normal text-black leading-none">
              Your Selection
            </h2>
            <p className="sf-mono text-[10px] uppercase tracking-[0.22em] text-neutral-600 mt-1.5">
              {entries.length === 0 ? "Empty Bag" : `${totalCount} Bottle${totalCount === 1 ? "" : "s"}`}
            </p>
          </div>
          <button
            type="button"
            onClick={closeDrawer}
            aria-label="Close bag"
            className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center border border-black/15 text-black hover:bg-black hover:text-white transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div
          data-lenis-prevent
          className="flex-1 overflow-y-auto px-6 py-5 space-y-5"
        >
          {validatedCart?.hasIssues && validatedCart.issues.length > 0 && (
            <div
              role="alert"
              className="border-l-2 border-black bg-[#F4F4F4] px-4 py-3 text-xs text-black space-y-1"
            >
              {validatedCart.issues.map((issue, idx) => (
                <p key={idx}>{issue}</p>
              ))}
            </div>
          )}

          {entries.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center py-14 space-y-5">
              <div className="w-14 h-14 border border-black/20 flex items-center justify-center text-black/60">
                <ShoppingBag className="w-5 h-5" />
              </div>
              <div className="space-y-1.5">
                <p className="sf-serif text-2xl text-black">
                  Your selection is empty
                </p>
                <p className="text-xs text-neutral-500 max-w-xs">
                  Browse the Avencia archive and select a bottle to assemble your order request.
                </p>
              </div>
              <Link
                href="/shop"
                onClick={closeDrawer}
                className="px-7 py-3 bg-black text-white sf-mono text-[11px] uppercase tracking-[0.2em] hover:bg-neutral-800 transition-colors"
              >
                Explore Catalogue
              </Link>
            </div>
          ) : (
            <div className="divide-y divide-black/12">
              {entries.map((entry) => {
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
                  <div key={entry.productId} className="py-4 first:pt-0 flex gap-4">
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
                      />
                    </Link>

                    <div className="flex-1 min-w-0 flex flex-col justify-between">
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <Link
                            href={`/shop/${entry.snapshot.slug}`}
                            onClick={closeDrawer}
                            className="sf-serif text-lg text-black hover:underline leading-tight"
                          >
                            {entry.snapshot.name}
                          </Link>
                          <button
                            type="button"
                            onClick={() => removeItem(entry.productId)}
                            aria-label={`Remove ${entry.snapshot.name}`}
                            className="text-neutral-600 hover:text-black transition-colors min-w-[44px] min-h-[44px] -mr-2 -mt-2 inline-flex items-center justify-center"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                        <p className="sf-mono text-[10px] uppercase tracking-[0.16em] text-neutral-500 mt-1">
                          {[entry.snapshot.size, entry.snapshot.concentration]
                            .filter(Boolean)
                            .join(" · ") || "Eau de Parfum"}
                        </p>
                        {serverLine?.issue && (
                          <p className="text-[11px] text-black bg-[#F4F4F4] border-l-2 border-black px-2 py-1 mt-1.5">
                            {serverLine.issue}
                          </p>
                        )}
                      </div>

                      <div className="flex items-center justify-between mt-3">
                        <div className="inline-flex items-center border border-black/25 bg-white">
                          <button
                            type="button"
                            onClick={() => updateQuantity(entry.productId, entry.quantity - 1)}
                            aria-label="Decrease quantity"
                            className="min-w-[44px] min-h-[44px] sm:min-w-[36px] sm:min-h-[36px] inline-flex items-center justify-center text-black hover:bg-[#F4F4F4] transition-colors"
                          >
                            <Minus className="w-3.5 h-3.5" />
                          </button>
                          <span className="px-3 sf-mono text-xs font-medium text-black">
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
                            className="min-w-[44px] min-h-[44px] sm:min-w-[36px] sm:min-h-[36px] inline-flex items-center justify-center text-black hover:bg-[#F4F4F4] transition-colors"
                          >
                            <Plus className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        <div className="sf-mono text-xs font-medium text-black">
                          {formatCurrency(unitPrice * entry.quantity)}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Obsidian Summary Footer */}
        {entries.length > 0 && (
          <div className="px-6 py-5 bg-[#0A0A0A] text-white border-t border-white/15 space-y-4">
            <FreeDeliveryProgressBar
              incentives={incentives}
              merchandiseSubtotal={estimatedSubtotal}
              deliveryZone={deliveryZone}
              variant="dark"
            />
            <div className="flex items-center justify-between">
              <span className="sf-mono text-[10px] uppercase tracking-[0.22em] text-neutral-400">
                Estimated Subtotal
              </span>
              <span className="sf-mono text-lg font-medium text-white">
                {formatCurrency(estimatedSubtotal)}
              </span>
            </div>
            <p className="text-[11px] text-neutral-400 leading-relaxed">
              No immediate online charge. Avencia verifies stock and confirms delivery
              with you personally before payment.
            </p>
            <div className="grid grid-cols-2 gap-2.5">
              <Link
                href="/cart"
                onClick={closeDrawer}
                className="py-3 px-4 border border-white/30 text-center sf-mono text-[10px] uppercase tracking-[0.18em] text-white hover:bg-white/10 transition-colors"
              >
                View Bag
              </Link>
              <Link
                href="/checkout"
                onClick={closeDrawer}
                className={`py-3 px-4 text-center sf-mono text-[10px] uppercase tracking-[0.18em] font-medium transition-colors inline-flex items-center justify-center gap-1.5 ${
                  validatedCart?.hasIssues
                    ? "bg-amber-100 text-black border border-amber-300 hover:bg-amber-200"
                    : "bg-white text-black hover:bg-neutral-200"
                }`}
              >
                <span>{validatedCart?.hasIssues ? "Review Issues" : "Checkout"}</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
