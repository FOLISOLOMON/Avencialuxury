"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { ArrowRight, ArrowUpRight } from "lucide-react";
import type { PublicStorefrontProduct } from "@/lib/storefront/types";
import { ProductImage } from "../ProductImage";
import { ScentMistCanvas } from "../motion/ScentMistCanvas";
import { SplitHeading } from "../motion/SplitHeading";
import { DrawHairline } from "../motion/DrawHairline";

if (typeof window !== "undefined") {
  gsap.registerPlugin(ScrollTrigger);
}

export interface OlfactoryChapter {
  title: string;
  subtitle: string;
  href: string;
  count: number;
  unitSingular?: string;
  unitPlural?: string;
  previewProduct?: PublicStorefrontProduct | null;
}

export function OlfactoryChaptersShowcase({
  chapters,
}: {
  chapters: OlfactoryChapter[];
}) {
  const [activeIndex, setActiveIndex] = useState(0);
  const sectionRef = useRef<HTMLElement | null>(null);
  const previewFrameRef = useRef<HTMLDivElement | null>(null);
  const previewImgWrapRef = useRef<HTMLDivElement | null>(null);

  const activeChapter = chapters[activeIndex] || chapters[0];

  // Scroll-driven active chapter highlighting on desktop
  useEffect(() => {
    const section = sectionRef.current;
    if (!section || chapters.length === 0) return;

    const mm = gsap.matchMedia();
    mm.add(
      "(min-width: 1024px) and (prefers-reduced-motion: no-preference)",
      () => {
        const rows = section.querySelectorAll<HTMLElement>("[data-chapter-row]");
        rows.forEach((row, idx) => {
          ScrollTrigger.create({
            trigger: row,
            start: "top 58%",
            end: "bottom 42%",
            onEnter: () => setActiveIndex(idx),
            onEnterBack: () => setActiveIndex(idx),
          });
        });
      }
    );

    return () => mm.revert();
  }, [chapters.length]);

  useEffect(() => {
    const frame = previewFrameRef.current;
    const imgWrap = previewImgWrapRef.current;
    if (!frame) return;

    const prefersReduced = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;
    if (prefersReduced) return;

    const ctx = gsap.context(() => {
      gsap.fromTo(
        frame,
        { clipPath: "inset(0% 0% 100% 0%)", opacity: 0.6 },
        {
          clipPath: "inset(0% 0% 0% 0%)",
          opacity: 1,
          duration: 0.65,
          ease: "power3.out",
          clearProps: "clipPath",
        }
      );
      if (imgWrap) {
        gsap.fromTo(
          imgWrap,
          { scale: 1.12 },
          { scale: 1, duration: 0.8, ease: "power3.out", clearProps: "transform" }
        );
      }
    }, previewFrameRef);

    return () => ctx.revert();
  }, [activeIndex]);

  if (chapters.length === 0) return null;

  return (
    <section
      ref={sectionRef}
      className="bg-black text-white border-y border-white/15 py-20 sm:py-28 relative overflow-hidden"
    >
      <div aria-hidden="true" className="absolute inset-0 sf-grain" />
      <ScentMistCanvas density={20} className="absolute inset-0 z-[1]" />

      <div className="relative z-10 max-w-[1440px] mx-auto px-4 sm:px-8 space-y-12">
        <div className="space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div className="space-y-2">
              <span className="sf-mono text-[10px] uppercase tracking-[0.26em] text-neutral-400 block">
                [02] Boutique Departments
              </span>
              <SplitHeading
                text="Curated Collections"
                as="h2"
                className="sf-serif text-4xl sm:text-6xl font-normal text-white leading-[0.95]"
              />
            </div>

            <Link
              href="/collections"
              data-cursor="EXPLORE"
              className="sf-mono text-[11px] uppercase tracking-[0.2em] text-white hover:opacity-70 inline-flex items-center gap-2 border-b border-white pb-1 self-start sm:self-auto transition-opacity"
            >
              <span>All Collections</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          <DrawHairline dark />
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-start">
          {/* Left: Numbered Interactive Chapter Index */}
          <div className="lg:col-span-7 divide-y divide-white/15 border-b border-white/15">
            {chapters.map((chapter, idx) => {
              const isActive = idx === activeIndex;
              const code = `0${idx + 1}`;
              return (
                <Link
                  key={`${chapter.subtitle}-${chapter.title}`}
                  href={chapter.href}
                  data-chapter-row
                  data-cursor="EXPLORE"
                  onMouseEnter={() => setActiveIndex(idx)}
                  onFocus={() => setActiveIndex(idx)}
                  className="group flex items-center justify-between gap-4 py-8 sm:py-10 transition-colors"
                >
                  <div className="flex items-baseline gap-5 sm:gap-8">
                    <span
                      className={`sf-mono text-xs uppercase tracking-[0.2em] transition-colors ${
                        isActive ? "text-white" : "text-neutral-500"
                      }`}
                    >
                      {code} /
                    </span>
                    <div>
                      <div className="sf-mono text-[10px] uppercase tracking-[0.22em] text-neutral-500 mb-1">
                        {chapter.subtitle}
                      </div>
                      <h3
                        className={`sf-serif text-3xl sm:text-5xl font-normal transition-all duration-300 ${
                          isActive
                            ? "text-white italic translate-x-2"
                            : "text-white/75 group-hover:text-white group-hover:translate-x-2"
                        }`}
                      >
                        {chapter.title}
                      </h3>
                    </div>
                  </div>

                  <div className="flex items-center gap-4 shrink-0">
                    <span className="hidden sm:inline sf-mono text-[11px] uppercase tracking-[0.18em] text-neutral-400">
                      {chapter.count}{" "}
                      {chapter.count === 1
                        ? chapter.unitSingular || "Item"
                        : chapter.unitPlural || "Items"}
                    </span>
                    <span
                      className={`w-10 h-10 border flex items-center justify-center transition-colors ${
                        isActive
                          ? "bg-white text-black border-white"
                          : "border-white/25 text-white group-hover:border-white"
                      }`}
                    >
                      <ArrowRight className="w-4 h-4" />
                    </span>
                  </div>
                </Link>
              );
            })}
          </div>

          {/* Right: Pinned Shutter-Wipe Preview Frame */}
          <div className="hidden lg:block lg:col-span-5 lg:sticky lg:top-28">
            <div
              ref={previewFrameRef}
              className="border border-white/20 bg-[#0D0D0D] p-5 space-y-5"
            >
              <div className="flex items-center justify-between sf-mono text-[10px] uppercase tracking-[0.22em] text-neutral-400">
                <span>Chapter 0{activeIndex + 1}</span>
                <span>{activeChapter.count} Available</span>
              </div>

              <Link
                href={activeChapter.href}
                data-cursor="EXPLORE"
                className="block group overflow-hidden"
              >
                <div ref={previewImgWrapRef} className="will-change-transform">
                  <ProductImage
                    src={activeChapter.previewProduct?.imageUrl}
                    alt={activeChapter.previewProduct?.name || activeChapter.title}
                    sizeLabel={
                      activeChapter.previewProduct?.size || activeChapter.subtitle
                    }
                    variant="detail"
                    aspectClassName="aspect-[4/5]"
                    darkSurface
                  />
                </div>
              </Link>

              <div className="flex items-center justify-between gap-4 pt-1">
                <div className="min-w-0">
                  <div className="sf-serif text-2xl text-white truncate">
                    {activeChapter.title}
                  </div>
                  {activeChapter.previewProduct && (
                    <div className="sf-mono text-[10px] uppercase tracking-[0.16em] text-neutral-400 truncate">
                      Featuring {activeChapter.previewProduct.name}
                    </div>
                  )}
                </div>

                <Link
                  href={activeChapter.href}
                  className="sf-btn-ink sf-btn-ink-neutral shrink-0 px-4 py-2.5 bg-white text-black hover:text-white sf-mono text-[10px] uppercase tracking-[0.2em] transition-colors inline-flex items-center gap-1.5"
                >
                  <span>Explore</span>
                  <ArrowRight className="w-3 h-3" />
                </Link>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
