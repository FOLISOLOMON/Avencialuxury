"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { ArrowUpRight, Plus } from "lucide-react";
import type { PublicStorefrontProduct } from "@/lib/storefront/types";
import { formatCurrency } from "@/lib/utils";
import { ProductCard } from "../ProductCard";
import { ProductImage } from "../ProductImage";
import { useStorefrontCart } from "../StorefrontCartProvider";
import { StaggerGrid } from "../motion/StaggerGrid";
import { SplitHeading } from "../motion/SplitHeading";
import { DrawHairline } from "../motion/DrawHairline";

if (typeof window !== "undefined") {
  gsap.registerPlugin(ScrollTrigger);
}

interface MostRequestedIndexProps {
  newArrivals: PublicStorefrontProduct[];
  bestSellers: PublicStorefrontProduct[];
}

export function MostRequestedIndex({
  newArrivals,
  bestSellers,
}: MostRequestedIndexProps) {
  const { addItem } = useStorefrontCart();
  const [hoveredBest, setHoveredBest] = useState<PublicStorefrontProduct | null>(
    bestSellers[0] || null
  );
  const rowsRef = useRef<HTMLDivElement | null>(null);
  const previewPlateRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const rowsEl = rowsRef.current;
    if (!rowsEl || bestSellers.length === 0) return;

    const prefersReduced = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;
    if (prefersReduced) return;

    const ctx = gsap.context(() => {
      const items = rowsEl.querySelectorAll<HTMLElement>("[data-best-row]");
      gsap.fromTo(
        items,
        { x: -22, opacity: 0 },
        {
          x: 0,
          opacity: 1,
          duration: 0.75,
          stagger: 0.08,
          ease: "power3.out",
          clearProps: "transform",
          scrollTrigger: {
            trigger: rowsEl,
            start: "top 88%",
            once: true,
          },
        }
      );
    }, rowsRef);

    return () => ctx.revert();
  }, [bestSellers.length]);

  useEffect(() => {
    const plate = previewPlateRef.current;
    if (!plate || !hoveredBest) return;

    const prefersReduced = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;
    if (prefersReduced) return;

    gsap.fromTo(
      plate,
      { opacity: 0.4, scale: 1.05 },
      { opacity: 1, scale: 1, duration: 0.45, ease: "power3.out", overwrite: true }
    );
  }, [hoveredBest]);

  if (newArrivals.length === 0 && bestSellers.length === 0) return null;

  return (
    <section className="bg-white text-black max-w-[1440px] mx-auto px-4 sm:px-8 py-14 sm:py-24 space-y-16 sm:space-y-24">
      {/* New Arrivals 3-Column Strip */}
      {newArrivals.length > 0 && (
        <div className="space-y-10">
          <div className="space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
              <div className="space-y-1.5">
                <span className="sf-mono text-[10px] uppercase tracking-[0.26em] text-neutral-500 block">
                  [03] Recently Curated
                </span>
                <SplitHeading
                  text="New Arrivals"
                  as="h2"
                  className="sf-serif text-4xl sm:text-5xl font-normal text-black"
                />
              </div>

              <Link
                href="/shop"
                data-cursor="EXPLORE"
                className="sf-mono text-[11px] uppercase tracking-[0.2em] text-black hover:opacity-65 inline-flex items-center gap-1.5 border-b border-black pb-1 self-start sm:self-auto"
              >
                <span>Browse All</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </Link>
            </div>
            <DrawHairline />
          </div>

          <StaggerGrid className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-8">
            {newArrivals.map((p, idx) => (
              <ProductCard
                key={`new-${p.id}`}
                product={p}
                indexLabel={`NEW / 0${idx + 1}`}
              />
            ))}
          </StaggerGrid>
        </div>
      )}

      {/* Most Requested Editorial Index */}
      {bestSellers.length > 0 && (
        <div className="space-y-10">
          <div className="space-y-5">
            <div className="space-y-1.5">
              <span className="sf-mono text-[10px] uppercase tracking-[0.26em] text-neutral-500 block">
                [04] Client Favorites
              </span>
              <SplitHeading
                text="Most Requested"
                as="h2"
                className="sf-serif text-4xl sm:text-5xl font-normal text-black"
              />
            </div>
            <DrawHairline />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
            <div
              ref={rowsRef}
              className="lg:col-span-7 divide-y divide-black/15 border-b border-black/15"
            >
              {bestSellers.map((p, idx) => {
                const isActive = hoveredBest?.id === p.id;
                const isOut = p.availableQuantity <= 0;
                return (
                  <div
                    key={`best-${p.id}`}
                    data-best-row
                    onMouseEnter={() => setHoveredBest(p)}
                    className={`py-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 transition-colors duration-300 ${
                      isActive ? "bg-[#F4F4F4] px-4 -mx-4" : ""
                    }`}
                  >
                    <div className="flex items-baseline gap-5 min-w-0">
                      <span className="sf-mono text-xs text-neutral-400 shrink-0">
                        0{idx + 1}
                      </span>
                      <div className="min-w-0">
                        <Link
                          href={`/shop/${p.slug}`}
                          data-cursor="INSPECT"
                          className="sf-serif text-2xl sm:text-3xl text-black hover:underline underline-offset-4 block truncate"
                        >
                          {p.name}
                        </Link>
                        <p className="sf-mono text-[10px] uppercase tracking-[0.18em] text-neutral-500 mt-1">
                          {[p.brand, p.shade || p.size, p.finish || p.concentration || p.category]
                            .filter(Boolean)
                            .join(" · ")}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center justify-between sm:justify-end gap-4 shrink-0 pl-8 sm:pl-0">
                      <span className="sf-mono text-sm font-medium text-black">
                        {formatCurrency(p.sellingPrice, p.currency)}
                      </span>
                      <button
                        type="button"
                        disabled={isOut}
                        data-cursor="ADD"
                        onClick={() => addItem(p, 1)}
                        className="sf-btn-ink sf-btn-ink-neutral h-9 px-3.5 bg-black text-white disabled:opacity-35 sf-mono text-[10px] uppercase tracking-[0.18em] inline-flex items-center gap-1.5 transition-colors"
                      >
                        <Plus className="w-3 h-3" />
                        <span>{isOut ? "Out" : "Add"}</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            {hoveredBest && (
              <div className="hidden lg:block lg:col-span-5">
                <Link
                  href={`/shop/${hoveredBest.slug}`}
                  data-cursor="INSPECT"
                  className="block group border border-black/15 p-4 bg-[#F4F4F4] overflow-hidden"
                >
                  <div ref={previewPlateRef} className="will-change-transform">
                    <ProductImage
                      src={hoveredBest.imageUrl}
                      alt={hoveredBest.name}
                      sizeLabel={hoveredBest.size}
                      variant="detail"
                      aspectClassName="aspect-[4/4.5]"
                    />
                  </div>
                  <div className="pt-3 flex items-center justify-between sf-mono text-[10px] uppercase tracking-[0.2em] text-black">
                    <span className="truncate">{hoveredBest.name}</span>
                    <span className="inline-flex items-center gap-1 shrink-0">
                      <span>Inspect</span>
                      <ArrowUpRight className="w-3 h-3" />
                    </span>
                  </div>
                </Link>
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
