"use client";

import React, { useEffect, useRef } from "react";
import Link from "next/link";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { ArrowRight } from "lucide-react";
import type { PublicStorefrontProduct } from "@/lib/storefront/types";
import { ProductCard } from "./ProductCard";
import { StaggerGrid } from "./motion/StaggerGrid";
import { ScentMistCanvas } from "./motion/ScentMistCanvas";
import { SplitHeading } from "./motion/SplitHeading";
import { DrawHairline } from "./motion/DrawHairline";

if (typeof window !== "undefined") {
  gsap.registerPlugin(ScrollTrigger);
}

export interface CollectionGroup {
  title: string;
  subtitle?: string;
  unitSingular?: string;
  unitPlural?: string;
  filterHref?: string;
  items: PublicStorefrontProduct[];
}

export function CollectionsLookbookClient({
  groups,
}: {
  groups: CollectionGroup[];
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const mm = gsap.matchMedia();
    mm.add(
      "(min-width: 768px) and (prefers-reduced-motion: no-preference)",
      () => {
        const numerals = container.querySelectorAll<HTMLElement>(
          "[data-chapter-numeral]"
        );
        numerals.forEach((num) => {
          gsap.fromTo(
            num,
            { yPercent: 18 },
            {
              yPercent: -18,
              ease: "none",
              scrollTrigger: {
                trigger: num.parentElement,
                start: "top bottom",
                end: "bottom top",
                scrub: 1,
              },
            }
          );
        });
      }
    );

    return () => mm.revert();
  }, [groups.length]);

  return (
    <div ref={containerRef} className="bg-white text-black">
      {/* Obsidian Masthead */}
      <section className="relative overflow-hidden bg-black text-white border-b border-white/15">
        <div aria-hidden="true" className="absolute inset-0 sf-grain" />
        <ScentMistCanvas density={20} className="absolute inset-0 z-[1]" />

        <div className="relative z-10 max-w-[1440px] mx-auto px-4 sm:px-8 py-16 sm:py-24 space-y-8">
          <div className="space-y-3">
            <span className="sf-mono text-[10px] uppercase tracking-[0.26em] text-neutral-400 block">
              Curated Edit · Live Archive
            </span>
            <SplitHeading
              text="Boutique Collections"
              as="h1"
              immediate
              className="sf-serif text-5xl sm:text-7xl font-normal text-white leading-[0.94]"
            />
            <p className="text-sm text-neutral-400 max-w-2xl leading-relaxed">
              Organized dynamically from Avencia&apos;s authentic active catalogue across
              fragrances, deodorants, lip gloss, lip liner, and curated beauty edits.
            </p>
          </div>

          {groups.length > 0 && (
            <div className="flex flex-wrap gap-2 pt-2">
              {groups.map((grp, idx) => {
                const code = String(idx + 1).padStart(2, "0");
                return (
                  <a
                    key={grp.title}
                    href={`#chapter-${code}`}
                    data-cursor="EXPLORE"
                    className="sf-btn-ink sf-btn-ink-light px-3.5 py-2 border border-white/25 text-white sf-mono text-[10px] uppercase tracking-[0.2em] transition-colors"
                  >
                    {code} · {grp.title}
                  </a>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {/* Editorial Chapters */}
      {groups.length === 0 ? (
        <div className="max-w-[1440px] mx-auto px-4 sm:px-8 py-20">
          <div className="border border-black/20 bg-[#F4F4F4] p-14 text-center space-y-5">
            <p className="sf-serif text-3xl text-black">
              Collections are currently being refreshed
            </p>
            <Link
              href="/shop"
              className="inline-block px-7 py-3 bg-black text-white sf-mono text-[11px] uppercase tracking-[0.2em]"
            >
              Visit Shop
            </Link>
          </div>
        </div>
      ) : (
        groups.map((group, idx) => {
          const code = String(idx + 1).padStart(2, "0");
          const isTinted = idx % 2 === 1;
          return (
            <section
              key={group.title}
              id={`chapter-${code}`}
              className={`relative overflow-hidden border-b border-black/15 py-16 sm:py-24 ${
                isTinted ? "bg-[#F4F4F4]" : "bg-white"
              }`}
            >
              {/* Subtle Parallax Ghost Chapter Numeral */}
              <div
                data-chapter-numeral
                aria-hidden="true"
                className="pointer-events-none select-none absolute top-4 right-4 sm:right-12 sf-serif text-[8rem] sm:text-[14rem] leading-none font-light text-black/[0.04]"
              >
                {code}
              </div>

              <div className="relative z-10 max-w-[1440px] mx-auto px-4 sm:px-8 space-y-10">
                <div className="space-y-5">
                  <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
                    <div className="space-y-1">
                      <span className="sf-mono text-[10px] uppercase tracking-[0.24em] text-neutral-500 block">
                        Chapter {code}
                        {group.subtitle ? ` · ${group.subtitle}` : ""} ·{" "}
                        {group.items.length}{" "}
                        {group.items.length === 1
                          ? group.unitSingular || "Item"
                          : group.unitPlural || "Items"}
                      </span>
                      <SplitHeading
                        text={group.title}
                        as="h2"
                        className="sf-serif text-4xl sm:text-5xl font-normal text-black"
                      />
                    </div>

                    <Link
                      href={
                        group.filterHref ||
                        `/shop?search=${encodeURIComponent(
                          group.title === "Signature Selection" ? "" : group.title
                        )}`
                      }
                      data-cursor="EXPLORE"
                      className="sf-mono text-[11px] uppercase tracking-[0.2em] text-black hover:opacity-65 inline-flex items-center gap-1.5 border-b border-black pb-1 self-start sm:self-auto"
                    >
                      <span>Filter in Shop</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </Link>
                  </div>
                  <DrawHairline />
                </div>

                <StaggerGrid className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-8">
                  {group.items.slice(0, 6).map((p, itemIdx) => (
                    <ProductCard
                      key={`${group.title}-${p.id}`}
                      product={p}
                      indexLabel={`${code}.${itemIdx + 1}`}
                    />
                  ))}
                </StaggerGrid>
              </div>
            </section>
          );
        })
      )}
    </div>
  );
}
