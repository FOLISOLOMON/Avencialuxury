"use client";

import React from "react";
import Link from "next/link";
import { ArrowRight, Minus, Plus, RefreshCw, ShoppingBag, Trash2 } from "lucide-react";
import { useStorefrontCart } from "./StorefrontCartProvider";
import { ProductImage } from "./ProductImage";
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
  } = useStorefrontCart();

  if (entries.length === 0) {
    return (
      <div className="rounded-3xl border border-[#451E2D]/12 bg-[#FAF6EE] px-6 py-20 text-center space-y-5">
        <div className="w-16 h-16 mx-auto rounded-full border border-[#451E2D]/15 flex items-center justify-center text-[#451E2D]/60">
          <ShoppingBag className="w-7 h-7" />
        </div>
        <div className="space-y-2">
          <h2
            className="text-3xl text-[#451E2D]"
            style={{ fontFamily: "var(--font-cormorant), serif" }}
          >
            Your bag is currently empty
          </h2>
          <p className="text-sm text-[#451E2D]/70 max-w-md mx-auto">
            Browse our collection of authentic fragrances to assemble your selection.
          </p>
        </div>
        <Link
          href="/shop"
          className="inline-flex items-center gap-2 px-7 py-3 rounded-full bg-[#451E2D] text-[#F3EBDD] text-xs uppercase tracking-[0.18em] hover:bg-[#321420] transition-colors"
        >
          <span>Explore Shop</span>
          <ArrowRight className="w-3.5 h-3.5" />
        </Link>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
      <div className="lg:col-span-8 space-y-4">
        <div className="flex items-center justify-between">
          <span className="text-xs uppercase tracking-[0.18em] text-[#451E2D]/65">
            {entries.length} Fragrance Line(s)
          </span>
          <button
            type="button"
            onClick={() => revalidateCart()}
            disabled={isValidating}
            className="inline-flex items-center gap-1.5 text-xs uppercase tracking-[0.14em] text-[#451E2D] hover:underline disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isValidating ? "animate-spin" : ""}`} />
            <span>Verify Stock &amp; Prices</span>
          </button>
        </div>

        {validatedCart?.hasIssues && (
          <div className="rounded-2xl border border-[#8A4B18]/25 bg-[#FBF4E6] px-4 py-3 text-xs text-[#6B380D]">
            {validatedCart.issues.join(" ")}
          </div>
        )}

        <div className="rounded-3xl border border-[#451E2D]/12 bg-[#FAF6EE] divide-y divide-[#451E2D]/10">
          {entries.map((entry) => {
            const serverLine = validatedCart?.items.find(
              (i) => i.productId === entry.productId
            );
            const unitPrice =
              serverLine && serverLine.unitPrice > 0
                ? serverLine.unitPrice
                : entry.snapshot.sellingPrice;
            const maxQty = serverLine?.availableQuantity ?? entry.snapshot.availableQuantity;

            return (
              <div key={entry.productId} className="p-5 sm:p-6 flex gap-4 sm:gap-6">
                <Link href={`/shop/${entry.snapshot.slug}`} className="w-24 sm:w-28 shrink-0">
                  <ProductImage
                    src={entry.snapshot.imageUrl}
                    alt={entry.snapshot.name}
                    sizeLabel={entry.snapshot.size}
                    variant="thumb"
                    className="rounded-xl"
                  />
                </Link>

                <div className="flex-1 min-w-0 flex flex-col justify-between gap-3">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <Link
                        href={`/shop/${entry.snapshot.slug}`}
                        className="text-xl text-[#451E2D] hover:underline"
                        style={{ fontFamily: "var(--font-cormorant), serif" }}
                      >
                        {entry.snapshot.name}
                      </Link>
                      <p className="text-xs text-[#451E2D]/65 mt-0.5">
                        {[entry.snapshot.brand, entry.snapshot.size, entry.snapshot.concentration]
                          .filter(Boolean)
                          .join(" · ")}
                      </p>
                      <p className="text-xs text-[#451E2D]/70 mt-1">
                        {formatCurrency(unitPrice)} each
                      </p>
                      {serverLine?.issue && (
                        <p className="text-xs text-[#8A4B18] mt-1">{serverLine.issue}</p>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => removeItem(entry.productId)}
                      aria-label={`Remove ${entry.snapshot.name}`}
                      className="p-2 text-[#451E2D]/45 hover:text-[#8A1C1C]"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="flex items-center justify-between">
                    <div className="inline-flex items-center rounded-full border border-[#451E2D]/20 bg-[#F3EBDD]">
                      <button
                        type="button"
                        onClick={() => updateQuantity(entry.productId, entry.quantity - 1)}
                        className="p-2 text-[#451E2D]"
                        aria-label="Decrease quantity"
                      >
                        <Minus className="w-3.5 h-3.5" />
                      </button>
                      <span className="px-3 text-xs font-medium text-[#451E2D]">
                        {entry.quantity}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          updateQuantity(
                            entry.productId,
                            maxQty > 0 ? Math.min(maxQty, entry.quantity + 1) : entry.quantity + 1
                          )
                        }
                        className="p-2 text-[#451E2D]"
                        aria-label="Increase quantity"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <div className="text-sm font-semibold text-[#451E2D]">
                      {formatCurrency(unitPrice * entry.quantity)}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Summary */}
      <aside className="lg:col-span-4 rounded-3xl border border-[#451E2D]/15 bg-[#FAF6EE] p-6 space-y-5">
        <h2
          className="text-2xl text-[#451E2D]"
          style={{ fontFamily: "var(--font-cormorant), serif" }}
        >
          Order Request Summary
        </h2>

        <div className="space-y-2.5 text-sm border-y border-[#451E2D]/12 py-4">
          <div className="flex justify-between text-[#451E2D]/75">
            <span>Subtotal</span>
            <span className="font-semibold text-[#451E2D]">
              {formatCurrency(estimatedSubtotal)}
            </span>
          </div>
          <div className="flex justify-between text-xs text-[#451E2D]/65">
            <span>Delivery &amp; Payment</span>
            <span>Confirmed by Avencia</span>
          </div>
        </div>

        <p className="text-xs leading-relaxed text-[#451E2D]/70">
          No account is required. Once you submit your order request, Avencia verifies physical
          stock and contacts you with delivery timing and payment instructions.
        </p>

        <Link
          href="/checkout"
          className="w-full h-12 rounded-full bg-[#451E2D] text-[#F3EBDD] hover:bg-[#321420] text-xs uppercase tracking-[0.18em] font-medium inline-flex items-center justify-center gap-2 transition-colors"
        >
          <span>Proceed to Checkout</span>
          <ArrowRight className="w-3.5 h-3.5" />
        </Link>
      </aside>
    </div>
  );
}
