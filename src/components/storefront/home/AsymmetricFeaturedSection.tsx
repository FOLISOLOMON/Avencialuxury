"use client";

import React, { useEffect, useRef } from "react";
import Link from "next/link";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { ArrowRight, ArrowUpRight, MessageCircle, ShoppingBag } from "lucide-react";
import type { PublicStorefrontProduct } from "@/lib/storefront/types";
import { formatCurrency } from "@/lib/utils";
import { ProductImage } from "../ProductImage";
import { ProductCard } from "../ProductCard";
import { useStorefrontCart } from "../StorefrontCartProvider";
import { ParallaxPlate } from "../motion/ParallaxPlate";
import { StaggerGrid } from "../motion/StaggerGrid";
import { SplitHeading } from "../motion/SplitHeading";
import { DrawHairline } from "../motion/DrawHairline";
import { AnimatedCounter } from "../motion/AnimatedCounter";

if (typeof window !== "undefined") {
  gsap.registerPlugin(ScrollTrigger);
}

interface AsymmetricFeaturedSectionProps {
  featured: PublicStorefrontProduct[];
  allInStockCount: number;
  whatsappConcierge: string;
}

export function AsymmetricFeaturedSection({
  featured,
  allInStockCount,
  whatsappConcierge,
}: AsymmetricFeaturedSectionProps) {
  const { addItem } = useStorefrontCart();
  const sectionRef = useRef<HTMLElement | null>(null);
  const rightColRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const section = sectionRef.current;
    const rightCol = rightColRef.current;
    if (!section || !rightCol) return;

    const mm = gsap.matchMedia();
    mm.add(
      "(min-width: 1024px) and (prefers-reduced-motion: no-preference)",
      () => {
        gsap.fromTo(
          rightCol,
          { yPercent: 9 },
          {
            yPercent: -9,
            ease: "none",
            scrollTrigger: {
              trigger: section,
              start: "top bottom",
              end: "bottom top",
              scrub: 1,
            },
          }
        );
      }
    );

    return () => mm.revert();
  }, [featured.length]);

  const lead = featured[0];
  const stackedPair = featured.slice(1, 3);
  const bottomStrip = featured.slice(3, 6);

  return (
    <section
      ref={sectionRef}
      className="bg-white text-black max-w-[1440px] mx-auto px-4 sm:px-8 py-14 sm:py-24 space-y-10 sm:space-y-14"
    >
      {/* Editorial Header */}
      <div className="space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-6">
          <div className="space-y-2">
            <span className="sf-mono text-[10px] uppercase tracking-[0.26em] text-neutral-500 block">
              [01] In-Stock Selection
            </span>
            <SplitHeading
              text="The Archive"
              as="h2"
              className="sf-serif text-4xl sm:text-6xl font-normal text-black leading-[0.95]"
            />
          </div>

          <Link
            href="/shop"
            data-cursor="EXPLORE"
            className="sf-mono text-[11px] uppercase tracking-[0.2em] text-black hover:opacity-65 inline-flex items-center gap-2 border-b border-black pb-1 self-start sm:self-auto transition-opacity"
          >
            <span>
              View Full Catalogue (<AnimatedCounter value={allInStockCount} />)
            </span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </Link>
        </div>

        <DrawHairline />
      </div>

      {featured.length === 0 ? (
        <div className="border border-black/20 bg-[#F4F4F4] p-12 sm:p-16 text-center space-y-4">
          <p className="sf-serif text-3xl text-black">
            New arrivals are being curated
          </p>
          <p className="text-xs text-neutral-600 max-w-md mx-auto">
            Reach out directly on WhatsApp for personal sourcing and current boutique availability.
          </p>
          <a
            href={whatsappConcierge}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 px-7 py-3 bg-black text-white sf-mono text-[11px] uppercase tracking-[0.2em] hover:bg-neutral-800 transition-colors"
          >
            <MessageCircle className="w-3.5 h-3.5" />
            <span>Chat on WhatsApp</span>
          </a>
        </div>
      ) : featured.length >= 3 ? (
        <>
          {/* Asymmetric 7/5 Spread */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-start">
            {/* Lead Featured Bottle (7 Columns) */}
            <div className="lg:col-span-7 space-y-6">
              <Link
                href={`/shop/${lead.slug}`}
                data-cursor="INSPECT"
                className="block group relative sf-card-sheen"
              >
                <ParallaxPlate className="aspect-[4/5]" speed={12}>
                  <ProductImage
                    src={lead.imageUrl}
                    alt={lead.name}
                    sizeLabel={lead.size}
                    variant="detail"
                    aspectClassName="h-full w-full"
                    className="border-0"
                    priority
                  />
                </ParallaxPlate>

                <div className="pointer-events-none absolute top-4 left-4 bg-black text-white px-3 py-1 sf-mono text-[10px] uppercase tracking-[0.22em]">
                  Lead Curation · NO. 01
                </div>
              </Link>

              <div className="border-b border-black/15 pb-6 space-y-5">
                <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-2">
                  <div>
                    {(lead.fragranceFamily || lead.concentration || lead.brand) && (
                      <p className="sf-mono text-[10px] uppercase tracking-[0.22em] text-neutral-500">
                        {[lead.brand, lead.fragranceFamily, lead.concentration, lead.size]
                          .filter(Boolean)
                          .join(" · ")}
                      </p>
                    )}
                    <Link href={`/shop/${lead.slug}`}>
                      <h3 className="sf-serif text-3xl sm:text-5xl text-black mt-1 hover:opacity-65 transition-opacity">
                        {lead.name}
                      </h3>
                    </Link>
                  </div>
                  <div className="sf-mono text-xl font-medium text-black">
                    {formatCurrency(lead.sellingPrice, lead.currency)}
                  </div>
                </div>

                {lead.fragranceNotes.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {lead.fragranceNotes.slice(0, 5).map((note) => (
                      <span
                        key={note}
                        className="px-2.5 py-1 border border-black/15 bg-[#F4F4F4] sf-mono text-[10px] uppercase tracking-[0.14em] text-black"
                      >
                        {note}
                      </span>
                    ))}
                  </div>
                )}

                <div className="flex flex-col sm:flex-row gap-3 pt-1">
                  <button
                    type="button"
                    disabled={lead.availableQuantity <= 0}
                    data-cursor="ADD"
                    onClick={() => addItem(lead, 1)}
                    className="sf-btn-ink sf-btn-ink-neutral w-full sm:w-auto min-h-[52px] py-3.5 px-7 bg-black text-white disabled:opacity-40 sf-mono text-xs uppercase tracking-[0.2em] font-semibold inline-flex items-center justify-center gap-2 transition-colors"
                  >
                    <ShoppingBag className="w-3.5 h-3.5" />
                    <span>
                      {lead.availableQuantity <= 0 ? "Unavailable" : "Add to Bag"}
                    </span>
                  </button>
                  <Link
                    href={`/shop/${lead.slug}`}
                    data-cursor="INSPECT"
                    className="sf-btn-ink sf-btn-ink-dark h-12 px-7 border border-black/30 text-black sf-mono text-[11px] uppercase tracking-[0.2em] inline-flex items-center justify-center gap-2 transition-colors"
                  >
                    <span>Inspect Scent</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </Link>
                </div>
              </div>
            </div>

            {/* Counter-Parallax Stacked Right Column (5 Columns) */}
            <div
              ref={rightColRef}
              className="lg:col-span-5 lg:pt-20 space-y-10 will-change-transform"
            >
              {stackedPair.map((item, idx) => (
                <ProductCard
                  key={item.id}
                  product={item}
                  indexLabel={`NO. 0${idx + 2}`}
                />
              ))}
            </div>
          </div>

          {/* Bottom 3-Column Strip */}
          {bottomStrip.length > 0 && (
            <StaggerGrid className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-8 pt-6">
              {bottomStrip.map((item, idx) => (
                <ProductCard
                  key={item.id}
                  product={item}
                  indexLabel={`NO. 0${idx + 4}`}
                />
              ))}
            </StaggerGrid>
          )}
        </>
      ) : (
        <StaggerGrid className="grid grid-cols-1 sm:grid-cols-2 gap-8">
          {featured.map((item, idx) => (
            <ProductCard
              key={item.id}
              product={item}
              indexLabel={`NO. 0${idx + 1}`}
            />
          ))}
        </StaggerGrid>
      )}
    </section>
  );
}
