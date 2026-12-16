"use client";

import React from "react";
import Link from "next/link";
import { ShoppingBag } from "lucide-react";
import type { PublicStorefrontProduct } from "@/lib/storefront/types";
import { formatCurrency } from "@/lib/utils";
import { ProductImage } from "./ProductImage";
import { useStorefrontCart } from "./StorefrontCartProvider";

export function ProductCard({ product }: { product: PublicStorefrontProduct }) {
  const { addItem } = useStorefrontCart();
  const isOut = product.availableQuantity <= 0;

  return (
    <article className="group flex flex-col bg-[#FAF6EE] rounded-2xl border border-[#451E2D]/10 overflow-hidden transition-all duration-300 hover:border-[#451E2D]/28 hover:shadow-[0_18px_40px_-20px_rgba(69,30,45,0.28)]">
      <Link href={`/shop/${product.slug}`} className="block relative">
        <ProductImage
          src={product.imageUrl}
          alt={product.name}
          sizeLabel={product.size}
          variant="card"
        />

        {/* Subtle availability pill */}
        <div className="absolute top-3 left-3">
          {product.availabilityStatus === "LOW_STOCK" ? (
            <span className="inline-block px-2.5 py-1 rounded-full bg-[#451E2D]/90 text-[#F3EBDD] text-[10px] uppercase tracking-[0.16em]">
              Limited · {product.availableQuantity} left
            </span>
          ) : product.availabilityStatus === "OUT_OF_STOCK" ? (
            <span className="inline-block px-2.5 py-1 rounded-full bg-[#2A111B]/80 text-[#F3EBDD] text-[10px] uppercase tracking-[0.16em]">
              Currently Unavailable
            </span>
          ) : null}
        </div>
      </Link>

      <div className="p-4 sm:p-5 flex-1 flex flex-col justify-between gap-4">
        <div className="space-y-1.5">
          {(product.fragranceFamily || product.category) && (
            <p className="text-[10px] uppercase tracking-[0.22em] text-[#451E2D]/60">
              {[product.fragranceFamily, product.concentration || product.category]
                .filter(Boolean)
                .join(" · ")}
            </p>
          )}
          <Link href={`/shop/${product.slug}`} className="block">
            <h3
              className="text-xl font-medium text-[#451E2D] leading-snug group-hover:underline underline-offset-4"
              style={{ fontFamily: "var(--font-cormorant), serif" }}
            >
              {product.name}
            </h3>
          </Link>
          {product.brand || product.size ? (
            <p className="text-xs text-[#451E2D]/65">
              {[product.brand, product.size].filter(Boolean).join(" · ")}
            </p>
          ) : null}
        </div>

        <div className="pt-2 border-t border-[#451E2D]/10 flex items-center justify-between gap-2">
          <div className="text-sm font-semibold text-[#451E2D]">
            {formatCurrency(product.sellingPrice, product.currency)}
          </div>

          <button
            type="button"
            disabled={isOut}
            onClick={() => addItem(product, 1)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[#451E2D] text-[#F3EBDD] hover:bg-[#321420] disabled:opacity-40 disabled:cursor-not-allowed text-[11px] uppercase tracking-[0.14em] transition-colors"
          >
            <ShoppingBag className="w-3.5 h-3.5" />
            <span>{isOut ? "Sold Out" : "Add"}</span>
          </button>
        </div>
      </div>
    </article>
  );
}
