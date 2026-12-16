"use client";

import React, { useState } from "react";
import Link from "next/link";
import { ArrowLeft, MessageCircle, Minus, Plus, ShoppingBag, CheckCircle2 } from "lucide-react";
import type { PublicStorefrontProduct } from "@/lib/storefront/types";
import { formatCurrency } from "@/lib/utils";
import { buildProductWhatsAppUrl } from "@/lib/storefront/whatsapp";
import { ProductImage } from "./ProductImage";
import { useStorefrontCart } from "./StorefrontCartProvider";

export function ProductDetailClient({ product }: { product: PublicStorefrontProduct }) {
  const { addItem } = useStorefrontCart();
  const [quantity, setQuantity] = useState(1);
  const [addedFeedback, setAddedFeedback] = useState(false);

  const isOut = product.availableQuantity <= 0;
  const maxQty = Math.max(1, product.availableQuantity);

  const handleAdd = () => {
    if (isOut) return;
    addItem(product, quantity);
    setAddedFeedback(true);
    setTimeout(() => setAddedFeedback(false), 2000);
  };

  const whatsappUrl = buildProductWhatsAppUrl({
    name: product.name,
    size: product.size,
    concentration: product.concentration,
    sellingPrice: product.sellingPrice,
    currency: product.currency,
    intent: "enquiry",
  });

  return (
    <div className="space-y-8">
      <Link
        href="/shop"
        className="inline-flex items-center gap-2 text-xs uppercase tracking-[0.18em] text-[#451E2D]/70 hover:text-[#451E2D] transition-colors"
      >
        <ArrowLeft className="w-3.5 h-3.5" />
        <span>Back to Fragrances</span>
      </Link>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-start">
        {/* Image Frame */}
        <div className="lg:col-span-6">
          <ProductImage
            src={product.imageUrl}
            alt={product.name}
            sizeLabel={product.size}
            className="rounded-3xl"
            aspectClassName="aspect-[4/4.5]"
            variant="detail"
            priority
          />
        </div>

        {/* Details & Concierge Actions */}
        <div className="lg:col-span-6 space-y-6">
          <div className="space-y-2 border-b border-[#451E2D]/12 pb-6">
            {(product.brand || product.category) && (
              <p className="text-[11px] uppercase tracking-[0.24em] text-[#451E2D]/60">
                {[product.brand, product.category].filter(Boolean).join(" · ")}
              </p>
            )}

            <h1
              className="text-4xl sm:text-5xl font-medium text-[#451E2D] leading-[1.08]"
              style={{ fontFamily: "var(--font-cormorant), serif" }}
            >
              {product.name}
            </h1>

            <div className="flex flex-wrap items-center gap-3 pt-2">
              <span className="text-2xl font-semibold text-[#451E2D]">
                {formatCurrency(product.sellingPrice, product.currency)}
              </span>

              <span
                className={`px-3 py-1 rounded-full text-[10px] uppercase tracking-[0.16em] font-medium ${
                  product.availabilityStatus === "IN_STOCK"
                    ? "bg-[#451E2D]/10 text-[#451E2D]"
                    : product.availabilityStatus === "LOW_STOCK"
                    ? "bg-[#8A4B18]/15 text-[#6B380D]"
                    : "bg-[#8A1C1C]/12 text-[#8A1C1C]"
                }`}
              >
                {product.availabilityStatus === "IN_STOCK"
                  ? `In Stock (${product.availableQuantity} available)`
                  : product.availabilityStatus === "LOW_STOCK"
                  ? `Limited Stock (${product.availableQuantity} remaining)`
                  : "Currently Out of Stock"}
              </span>
            </div>
          </div>

          {/* Genuine Recorded Metadata Specifications */}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            {product.size && (
              <div className="rounded-2xl border border-[#451E2D]/12 bg-[#FAF6EE] p-3.5">
                <div className="text-[10px] uppercase tracking-[0.18em] text-[#451E2D]/55">
                  Bottle Size
                </div>
                <div className="text-sm font-medium text-[#451E2D] mt-1">{product.size}</div>
              </div>
            )}

            {product.concentration && (
              <div className="rounded-2xl border border-[#451E2D]/12 bg-[#FAF6EE] p-3.5">
                <div className="text-[10px] uppercase tracking-[0.18em] text-[#451E2D]/55">
                  Concentration
                </div>
                <div className="text-sm font-medium text-[#451E2D] mt-1">
                  {product.concentration}
                </div>
              </div>
            )}

            {product.fragranceFamily && (
              <div className="rounded-2xl border border-[#451E2D]/12 bg-[#FAF6EE] p-3.5">
                <div className="text-[10px] uppercase tracking-[0.18em] text-[#451E2D]/55">
                  Family
                </div>
                <div className="text-sm font-medium text-[#451E2D] mt-1">
                  {product.fragranceFamily}
                </div>
              </div>
            )}
          </div>

          {product.description && (
            <div className="space-y-1.5">
              <h2 className="text-[11px] uppercase tracking-[0.2em] text-[#451E2D]/60">
                About This Fragrance
              </h2>
              <p className="text-sm leading-relaxed text-[#2A111B]/85">{product.description}</p>
            </div>
          )}

          {product.fragranceNotes.length > 0 && (
            <div className="space-y-2">
              <h2 className="text-[11px] uppercase tracking-[0.2em] text-[#451E2D]/60">
                Recorded Fragrance Notes
              </h2>
              <div className="flex flex-wrap gap-2">
                {product.fragranceNotes.map((note) => (
                  <span
                    key={note}
                    className="px-3 py-1 rounded-full border border-[#451E2D]/20 bg-[#FAF6EE] text-xs text-[#451E2D]"
                  >
                    {note}
                  </span>
                ))}
              </div>
            </div>
          )}

          {product.occasionTags.length > 0 && (
            <div className="space-y-2">
              <h2 className="text-[11px] uppercase tracking-[0.2em] text-[#451E2D]/60">
                Occasions
              </h2>
              <div className="flex flex-wrap gap-2">
                {product.occasionTags.map((tag) => (
                  <span
                    key={tag}
                    className="px-3 py-1 rounded-full bg-[#451E2D]/8 text-xs text-[#451E2D]"
                  >
                    {tag}
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* Quantity & Actions */}
          <div className="pt-4 border-t border-[#451E2D]/12 space-y-4">
            <div className="flex flex-col sm:flex-row gap-3">
              <div className="inline-flex items-center justify-between sm:justify-start rounded-full border border-[#451E2D]/25 bg-[#FAF6EE] px-2 h-12">
                <button
                  type="button"
                  disabled={isOut || quantity <= 1}
                  onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                  aria-label="Decrease quantity"
                  className="p-2 text-[#451E2D] disabled:opacity-35"
                >
                  <Minus className="w-4 h-4" />
                </button>
                <span className="px-4 text-sm font-medium text-[#451E2D]">{quantity}</span>
                <button
                  type="button"
                  disabled={isOut || quantity >= maxQty}
                  onClick={() => setQuantity((q) => Math.min(maxQty, q + 1))}
                  aria-label="Increase quantity"
                  className="p-2 text-[#451E2D] disabled:opacity-35"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>

              <button
                type="button"
                disabled={isOut}
                onClick={handleAdd}
                className="flex-1 h-12 px-6 rounded-full bg-[#451E2D] text-[#F3EBDD] hover:bg-[#321420] disabled:opacity-40 disabled:cursor-not-allowed text-xs uppercase tracking-[0.18em] font-medium inline-flex items-center justify-center gap-2 transition-colors"
              >
                {addedFeedback ? (
                  <>
                    <CheckCircle2 className="w-4 h-4" />
                    <span>Added to Bag</span>
                  </>
                ) : (
                  <>
                    <ShoppingBag className="w-4 h-4" />
                    <span>{isOut ? "Currently Unavailable" : "Add to Bag"}</span>
                  </>
                )}
              </button>
            </div>

            <a
              href={whatsappUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="w-full h-12 px-6 rounded-full border border-[#451E2D]/30 bg-transparent hover:bg-[#451E2D]/8 text-[#451E2D] text-xs uppercase tracking-[0.18em] font-medium inline-flex items-center justify-center gap-2 transition-colors"
            >
              <MessageCircle className="w-4 h-4" />
              <span>Enquire About This Scent on WhatsApp</span>
            </a>

            <p className="text-[11px] text-[#451E2D]/65 leading-relaxed">
              Submit your bag as an order request without creating an account. Avencia verifies
              stock, confirms delivery details, and shares payment instructions personally.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
