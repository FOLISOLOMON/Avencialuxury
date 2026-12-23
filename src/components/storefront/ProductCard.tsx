"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { ArrowUpRight, Check, Plus, ShoppingBag } from "lucide-react";
import type { PublicStorefrontProduct } from "@/lib/storefront/types";
import { formatGenderLabel } from "@/lib/storefront/fragrance-taxonomy";
import { getDepartmentForCategory } from "@/lib/catalog/product-taxonomy";
import { formatCurrency } from "@/lib/utils";
import { ProductImage } from "./ProductImage";
import { useStorefrontCart } from "./StorefrontCartProvider";

if (typeof window !== "undefined") {
  gsap.registerPlugin(ScrollTrigger);
}

export function ProductCard({
  product,
  indexLabel,
}: {
  product: PublicStorefrontProduct;
  indexLabel?: string;
}) {
  const { addItem } = useStorefrontCart();
  const [justAdded, setJustAdded] = useState(false);
  const curtainRef = useRef<HTMLDivElement | null>(null);
  const addedTimerRef = useRef<number | null>(null);
  const isOut = product.availableQuantity <= 0;
  const department = product.department || getDepartmentForCategory(product.category);
  const isBeauty = department === "BEAUTY";
  const genderLabel = !isBeauty ? formatGenderLabel(product.gender) : null;
  const summaryText =
    product.description?.trim() ||
    (product.fragranceNotes.length > 0
      ? product.fragranceNotes.slice(0, 3).join(" · ")
      : null);

  useEffect(() => {
    const el = curtainRef.current;
    if (!el) return;

    const prefersReduced = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;
    if (prefersReduced) return;

    const ctx = gsap.context(() => {
      gsap.fromTo(
        el,
        { clipPath: "inset(100% 0% 0% 0%)", scale: 1.1 },
        {
          clipPath: "inset(0% 0% 0% 0%)",
          scale: 1,
          duration: 0.9,
          ease: "power3.out",
          clearProps: "clipPath,transform",
          scrollTrigger: {
            trigger: el,
            start: "top 92%",
            once: true,
          },
        }
      );
    }, curtainRef);

    return () => ctx.revert();
  }, []);

  useEffect(() => {
    return () => {
      if (addedTimerRef.current !== null) {
        window.clearTimeout(addedTimerRef.current);
      }
    };
  }, []);

  const handleQuickAdd = () => {
    if (isOut) return;
    addItem(product, 1);
    setJustAdded(true);
    if (addedTimerRef.current !== null) {
      window.clearTimeout(addedTimerRef.current);
    }
    addedTimerRef.current = window.setTimeout(() => {
      setJustAdded(false);
      addedTimerRef.current = null;
    }, 1100);
  };

  return (
    <article
      data-stagger-item
      className="group flex flex-col bg-white border-b border-black/15 pb-4"
    >
      <div className="relative overflow-hidden sf-card-sheen">
        <div
          ref={curtainRef}
          data-curtain-img
          className="will-change-transform"
        >
          <Link
            href={`/shop/${product.slug}`}
            data-cursor="INSPECT"
            className="block relative"
          >
            <ProductImage
              src={product.imageUrl}
              alt={product.name}
              sizeLabel={product.size}
              fallbackLabel={product.category}
              variant="card"
            />
          </Link>
        </div>

        {/* Top-left Monochrome Availability Tag */}
        <div className="pointer-events-none absolute top-3 left-3 flex flex-col gap-1.5">
          {product.availabilityStatus === "LOW_STOCK" ? (
            <span className="inline-block px-2.5 py-1 bg-black text-white sf-mono text-[10px] uppercase tracking-[0.2em]">
              Limited · {product.availableQuantity} Left
            </span>
          ) : product.availabilityStatus === "OUT_OF_STOCK" ? (
            <span className="inline-block px-2.5 py-1 bg-white/95 text-black border border-black/25 sf-mono text-[10px] uppercase tracking-[0.2em]">
              Unavailable
            </span>
          ) : null}
        </div>

        {/* Top-right Catalogue Index */}
        {indexLabel && (
          <div className="pointer-events-none absolute top-3 right-3 bg-white/90 text-black px-2 py-0.5 border border-black/15 sf-mono text-[10px] uppercase tracking-[0.2em]">
            {indexLabel}
          </div>
        )}

        {/* Desktop Hover / Focus Action Curtain */}
        <div className="sf-quick-add-bar hidden lg:flex items-center justify-between gap-2 absolute inset-x-0 bottom-0 bg-black text-white translate-y-full group-hover:translate-y-0 group-focus-within:translate-y-0 transition-transform duration-300 ease-out border-t border-white/15">
          <button
            type="button"
            disabled={isOut}
            data-cursor="ADD"
            onClick={handleQuickAdd}
            className="flex-1 h-11 px-4 inline-flex items-center justify-center gap-2 sf-mono text-[10px] uppercase tracking-[0.2em] hover:bg-neutral-900 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
          >
            {justAdded ? (
              <>
                <Check className="w-3.5 h-3.5" />
                <span>Added ✓</span>
              </>
            ) : (
              <>
                <ShoppingBag className="w-3.5 h-3.5" />
                <span>{isOut ? "Sold Out" : "Add to Bag"}</span>
              </>
            )}
          </button>
          <Link
            href={`/shop/${product.slug}`}
            data-cursor="INSPECT"
            aria-label={`Inspect ${product.name}`}
            className="h-11 px-3.5 border-l border-white/20 inline-flex items-center justify-center hover:bg-white hover:text-black transition-colors"
          >
            <ArrowUpRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      </div>

      {/* Typography & Pricing Below Image */}
      <div className="pt-4 flex-1 flex flex-col justify-between gap-3">
        <div className="space-y-1.5">
          {isBeauty ? (
            (product.category || product.shade || product.finish) && (
              <div className="flex items-center gap-2 min-w-0">
                {product.category && (
                  <span className="shrink-0 inline-block px-2 py-0.5 bg-black text-white sf-mono text-[9px] uppercase tracking-[0.18em]">
                    {product.category}
                  </span>
                )}
                {(product.shade || product.finish) && (
                  <span className="truncate sf-mono text-[10px] uppercase tracking-[0.16em] text-neutral-600">
                    {[product.shade, product.finish].filter(Boolean).join(" · ")}
                  </span>
                )}
              </div>
            )
          ) : (
            (genderLabel || product.fragranceFamily || product.concentration || product.category) && (
              <div className="flex items-center gap-2 min-w-0">
                {genderLabel && (
                  <span className="shrink-0 inline-block px-2 py-0.5 bg-black text-white sf-mono text-[9px] uppercase tracking-[0.18em]">
                    {genderLabel}
                  </span>
                )}
                {(product.fragranceFamily || product.concentration || product.category) && (
                  <span className="truncate sf-mono text-[10px] uppercase tracking-[0.16em] text-neutral-600">
                    {[product.fragranceFamily, product.concentration || product.category]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                )}
              </div>
            )
          )}

          <Link href={`/shop/${product.slug}`} className="block">
            <h3 className="sf-serif text-xl sm:text-2xl font-normal text-black leading-[1.15] group-hover:opacity-65 transition-opacity">
              {product.name}
            </h3>
          </Link>

          {!isBeauty && product.longevity && (
            <div className="sf-mono text-[9px] uppercase tracking-[0.16em] text-neutral-500">
              Wear · {product.longevity}
            </div>
          )}

          {summaryText && (
            <p className="text-xs text-neutral-600 leading-relaxed line-clamp-2">
              {summaryText}
            </p>
          )}
        </div>

        <div className="flex items-end justify-between gap-3 pt-1">
          <div className="space-y-0.5">
            {(product.brand || product.size) && (
              <p className="sf-mono text-[10px] uppercase tracking-[0.16em] text-neutral-600">
                {[product.brand, product.size].filter(Boolean).join(" · ")}
              </p>
            )}
            <div className="sf-mono text-sm font-medium text-black">
              {formatCurrency(product.sellingPrice, product.currency)}
            </div>
          </div>

          {/* Always-accessible quick add on mobile/tablet */}
          <button
            type="button"
            disabled={isOut}
            onClick={handleQuickAdd}
            aria-label={isOut ? `${product.name} sold out` : `Add ${product.name} to bag`}
            className="lg:hidden inline-flex items-center gap-1.5 px-4 min-h-[44px] border border-black bg-black text-white disabled:opacity-35 disabled:cursor-not-allowed sf-mono text-[11px] uppercase tracking-[0.16em] font-semibold active:scale-[0.98]"
          >
            {justAdded ? (
              <>
                <Check className="w-3 h-3" />
                <span>Added</span>
              </>
            ) : (
              <>
                <Plus className="w-3 h-3" />
                <span>{isOut ? "Out" : "Add"}</span>
              </>
            )}
          </button>
        </div>
      </div>
    </article>
  );
}
