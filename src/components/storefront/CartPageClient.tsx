"use client";

import React from "react";
import Link from "next/link";
import {
  ArrowRight,
  Minus,
  Plus,
  RefreshCw,
  ShoppingBag,
  Trash2,
} from "lucide-react";
import { useStorefrontCart } from "./StorefrontCartProvider";
import { ProductImage } from "./ProductImage";
import { FreeDeliveryProgressBar } from "./FreeDeliveryProgressBar";
import { GiftWrapSelector } from "./GiftWrapSelector";
import { formatCurrency } from "@/lib/utils";

export function CartPageClient() {
  const {
    entries,
    validatedCart,
    isValidating,
    updateQuantity,
    removeItem,
    estimatedSubtotal,
    revalidateCart,
    incentives,
    giftWrapRequested,
    setGiftWrapRequested,
    giftMessage,
    setGiftMessage,
    deliveryZone,
  } = useStorefrontCart();

  const activeGiftWrapFee =
    incentives?.giftWrap.active && giftWrapRequested && incentives.giftWrap.price
      ? incentives.giftWrap.price
      : 0;
  const estimatedOrderTotal = Math.round((estimatedSubtotal + activeGiftWrapFee) * 100) / 100;

  if (entries.length === 0) {
    return (
      <div className="border border-black/20 bg-[#F4F4F4] px-6 py-20 text-center space-y-5">
        <div className="w-16 h-16 mx-auto border border-black/25 bg-white flex items-center justify-center text-black/60">
          <ShoppingBag className="w-6 h-6" />
        </div>
        <div className="space-y-2">
          <h2 className="sf-serif text-3xl sm:text-4xl text-black">
            Your bag is currently empty
          </h2>
          <p className="text-sm text-neutral-600 max-w-md mx-auto">
            Browse our collection of authentic fragrances to assemble your
            selection.
          </p>
        </div>
        <Link
          href="/shop"
          className="inline-flex items-center gap-2.5 px-7 py-3.5 bg-black text-white sf-mono text-[11px] uppercase tracking-[0.2em] hover:bg-neutral-800 transition-colors"
        >
          <span>Explore Shop</span>
          <ArrowRight className="w-3.5 h-3.5" />
        </Link>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
      <div className="lg:col-span-8 space-y-4">
        <div className="flex items-center justify-between border-b border-black/15 pb-3">
          <span className="sf-mono text-[10px] uppercase tracking-[0.22em] text-neutral-500">
            {entries.length} Fragrance Line{entries.length === 1 ? "" : "s"}
          </span>
          <button
            type="button"
            onClick={() => revalidateCart()}
            disabled={isValidating}
            className="inline-flex items-center gap-1.5 sf-mono text-[10px] uppercase tracking-[0.18em] text-black hover:underline disabled:opacity-50"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${isValidating ? "animate-spin" : ""}`}
            />
            <span>Verify Stock &amp; Prices</span>
          </button>
        </div>

        {validatedCart?.hasIssues && (
          <div className="border-l-2 border-black bg-[#F4F4F4] px-4 py-3 text-xs text-black">
            {validatedCart.issues.join(" ")}
          </div>
        )}

        <div className="border border-black/15 bg-white divide-y divide-black/12">
          {entries.map((entry) => {
            const serverLine = validatedCart?.items.find(
              (i) => i.productId === entry.productId
            );
            const unitPrice =
              serverLine && serverLine.unitPrice > 0
                ? serverLine.unitPrice
                : entry.snapshot.sellingPrice;
            const maxQty =
              serverLine?.availableQuantity ?? entry.snapshot.availableQuantity;

            return (
              <div
                key={entry.productId}
                className="p-5 sm:p-6 flex gap-4 sm:gap-6"
              >
                <Link
                  href={`/shop/${entry.snapshot.slug}`}
                  className="w-24 sm:w-28 shrink-0"
                >
                  <ProductImage
                    src={entry.snapshot.imageUrl}
                    alt={entry.snapshot.name}
                    sizeLabel={entry.snapshot.size}
                    variant="thumb"
                  />
                </Link>

                <div className="flex-1 min-w-0 flex flex-col justify-between gap-4">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <Link
                        href={`/shop/${entry.snapshot.slug}`}
                        className="sf-serif text-2xl text-black hover:underline leading-tight"
                      >
                        {entry.snapshot.name}
                      </Link>
                      <p className="sf-mono text-[10px] uppercase tracking-[0.18em] text-neutral-500 mt-1">
                        {[
                          entry.snapshot.brand,
                          entry.snapshot.size,
                          entry.snapshot.concentration,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </p>
                      <p className="sf-mono text-xs text-neutral-600 mt-1.5">
                        {formatCurrency(unitPrice)} each
                      </p>
                      {serverLine?.issue && (
                        <p className="text-xs bg-[#F4F4F4] border-l-2 border-black px-2.5 py-1 text-black mt-2">
                          {serverLine.issue}
                        </p>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => removeItem(entry.productId)}
                      aria-label={`Remove ${entry.snapshot.name}`}
                      className="p-2 text-neutral-400 hover:text-black transition-colors"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="flex items-center justify-between">
                    <div className="inline-flex items-center border border-black/25 bg-white">
                      <button
                        type="button"
                        onClick={() =>
                          updateQuantity(entry.productId, entry.quantity - 1)
                        }
                        className="p-2.5 text-black hover:bg-[#F4F4F4] transition-colors"
                        aria-label="Decrease quantity"
                      >
                        <Minus className="w-3.5 h-3.5" />
                      </button>
                      <span className="px-4 sf-mono text-xs font-medium text-black">
                        {entry.quantity}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          updateQuantity(
                            entry.productId,
                            maxQty > 0
                              ? Math.min(maxQty, entry.quantity + 1)
                              : entry.quantity + 1
                          )
                        }
                        className="p-2.5 text-black hover:bg-[#F4F4F4] transition-colors"
                        aria-label="Increase quantity"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <div className="sf-mono text-sm font-medium text-black">
                      {formatCurrency(unitPrice * entry.quantity)}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        <GiftWrapSelector
          incentives={incentives}
          giftWrapRequested={giftWrapRequested}
          onToggleGiftWrap={setGiftWrapRequested}
          giftMessage={giftMessage}
          onChangeGiftMessage={setGiftMessage}
        />
      </div>

      {/* Obsidian Sticky Order Summary Ledger */}
      <aside className="lg:col-span-4 lg:sticky lg:top-28 bg-[#0A0A0A] text-white border border-black p-6 sm:p-8 space-y-6">
        <div className="space-y-1">
          <span className="sf-mono text-[10px] uppercase tracking-[0.22em] text-neutral-400 block">
            Boutique Ledger
          </span>
          <h2 className="sf-serif text-3xl text-white">
            Order Request Summary
          </h2>
        </div>

        <FreeDeliveryProgressBar
          incentives={incentives}
          merchandiseSubtotal={estimatedSubtotal}
          deliveryZone={deliveryZone}
          variant="dark"
        />

        <div className="space-y-3 border-y border-white/15 py-5">
          <div className="flex justify-between items-baseline">
            <span className="sf-mono text-[11px] uppercase tracking-[0.18em] text-neutral-400">
              Merchandise Subtotal
            </span>
            <span className="sf-mono text-base font-medium text-white">
              {formatCurrency(estimatedSubtotal)}
            </span>
          </div>
          {activeGiftWrapFee > 0 && (
            <div className="flex justify-between items-baseline">
              <span className="sf-mono text-[10px] uppercase tracking-[0.16em] text-neutral-400">
                Luxury Gift Packaging
              </span>
              <span className="sf-mono text-sm text-white">
                +{formatCurrency(activeGiftWrapFee)}
              </span>
            </div>
          )}
          <div className="flex justify-between items-baseline pt-1 border-t border-white/10">
            <span className="sf-mono text-[11px] uppercase tracking-[0.18em] text-neutral-300">
              Estimated Total
            </span>
            <span className="sf-mono text-xl font-medium text-white">
              {formatCurrency(estimatedOrderTotal)}
            </span>
          </div>
          <div className="flex justify-between sf-mono text-[10px] uppercase tracking-[0.16em] text-neutral-400">
            <span>Delivery &amp; Payment</span>
            <span>Confirmed by Avencia</span>
          </div>
        </div>

        <p className="text-xs leading-relaxed text-neutral-400">
          No account is required. Once you submit your order request, Avencia
          verifies physical stock and contacts you with delivery timing and
          payment instructions.
        </p>

        <Link
          href="/checkout"
          className="w-full h-12 bg-white text-black hover:bg-neutral-200 sf-mono text-[11px] uppercase tracking-[0.2em] font-medium inline-flex items-center justify-center gap-2 transition-colors"
        >
          <span>Proceed to Checkout</span>
          <ArrowRight className="w-3.5 h-3.5" />
        </Link>
      </aside>
    </div>
  );
}
