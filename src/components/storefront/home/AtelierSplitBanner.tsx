"use client";

import React, { useEffect, useRef } from "react";
import Link from "next/link";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { ArrowRight, ArrowUpRight, MessageCircle, Sparkles } from "lucide-react";
import { MagneticButton } from "../motion/MagneticButton";
import { ScentMistCanvas } from "../motion/ScentMistCanvas";
import { SplitHeading } from "../motion/SplitHeading";

if (typeof window !== "undefined") {
  gsap.registerPlugin(ScrollTrigger);
}

export function AtelierSplitBanner({
  whatsappConcierge,
}: {
  whatsappConcierge: string;
}) {
  const containerRef = useRef<HTMLElement | null>(null);
  const ghostLeftRef = useRef<HTMLDivElement | null>(null);
  const ghostRightRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const container = containerRef.current;
    const ghostLeft = ghostLeftRef.current;
    const ghostRight = ghostRightRef.current;
    if (!container) return;

    const mm = gsap.matchMedia();
    mm.add(
      "(min-width: 1024px) and (prefers-reduced-motion: no-preference)",
      () => {
        if (ghostLeft) {
          gsap.fromTo(
            ghostLeft,
            { xPercent: -12 },
            {
              xPercent: 12,
              ease: "none",
              scrollTrigger: {
                trigger: container,
                start: "top bottom",
                end: "bottom top",
                scrub: 1,
              },
            }
          );
        }
        if (ghostRight) {
          gsap.fromTo(
            ghostRight,
            { xPercent: 12 },
            {
              xPercent: -12,
              ease: "none",
              scrollTrigger: {
                trigger: container,
                start: "top bottom",
                end: "bottom top",
                scrub: 1,
              },
            }
          );
        }
      }
    );

    return () => mm.revert();
  }, []);

  return (
    <section ref={containerRef} className="border-t border-black">
      <div className="grid grid-cols-1 lg:grid-cols-2">
        {/* Left: Pure Black Guided Discovery Panel */}
        <div className="relative overflow-hidden bg-black text-white px-6 py-16 sm:p-14 lg:p-20 flex flex-col justify-between gap-10 border-b lg:border-b-0 lg:border-r border-white/15">
          <div aria-hidden="true" className="absolute inset-0 sf-grain" />
          <ScentMistCanvas density={18} className="absolute inset-0 z-[1]" />
          <div
            ref={ghostLeftRef}
            aria-hidden="true"
            className="pointer-events-none select-none absolute -bottom-8 left-0 sf-serif text-[8rem] sm:text-[11rem] leading-none font-light uppercase tracking-tighter text-white/[0.04] whitespace-nowrap"
          >
            ATELIER
          </div>

          <div className="relative z-10 space-y-4">
            <span className="sf-mono text-[10px] uppercase tracking-[0.26em] text-neutral-400 block">
              [05] Guided Discovery
            </span>
            <SplitHeading
              text="Find Your Signature Scent"
              as="h2"
              className="sf-serif text-4xl sm:text-5xl font-normal text-white leading-[1.02]"
            />
            <p className="text-sm text-neutral-400 leading-relaxed max-w-md">
              Select the atmosphere, occasion, and target budget you have in mind.
              Our Fragrance Finder matches you transparently against authentic bottles
              currently in stock.
            </p>
          </div>

          <div className="relative z-10">
            <MagneticButton>
              <Link
                href="/fragrance-finder"
                data-cursor="EXPLORE"
                className="sf-btn-ink sf-btn-ink-neutral h-12 px-7 bg-white text-black hover:text-white sf-mono text-[11px] uppercase tracking-[0.2em] font-medium inline-flex items-center gap-2.5 transition-colors"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Start Fragrance Finder</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </MagneticButton>
          </div>
        </div>

        {/* Right: Alabaster Personal Confirmation Panel */}
        <div className="relative overflow-hidden bg-[#F4F4F4] text-black px-6 py-16 sm:p-14 lg:p-20 flex flex-col justify-between gap-10">
          <div
            ref={ghostRightRef}
            aria-hidden="true"
            className="pointer-events-none select-none absolute -bottom-8 right-0 sf-serif text-[7.5rem] sm:text-[10rem] leading-none font-light uppercase tracking-tighter text-black/[0.04] whitespace-nowrap"
          >
            CONCIERGE
          </div>

          <div className="relative z-10 space-y-4">
            <span className="sf-mono text-[10px] uppercase tracking-[0.26em] text-neutral-500 block">
              [06] The Avencia Standard
            </span>
            <SplitHeading
              text="Thoughtful Curation, Personal Confirmation"
              as="h2"
              className="sf-serif text-4xl sm:text-5xl font-normal text-black leading-[1.02]"
            />
            <p className="text-sm text-neutral-600 leading-relaxed max-w-md">
              Whether you submit an online order request or ask for gifting advice on
              WhatsApp, every request is personally reviewed by Avencia to confirm
              availability and arrange seamless Accra delivery.
            </p>
          </div>

          <div className="relative z-10 flex flex-col sm:flex-row flex-wrap gap-3">
            <MagneticButton>
              <a
                href={whatsappConcierge}
                target="_blank"
                rel="noopener noreferrer"
                data-cursor="EXPLORE"
                className="sf-btn-ink sf-btn-ink-neutral h-12 px-7 bg-black text-white sf-mono text-[11px] uppercase tracking-[0.2em] inline-flex items-center justify-center gap-2.5 transition-colors"
              >
                <MessageCircle className="w-3.5 h-3.5" />
                <span>Message on WhatsApp</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </a>
            </MagneticButton>

            <Link
              href="/contact"
              data-cursor="VIEW"
              className="sf-btn-ink sf-btn-ink-dark h-12 px-7 border border-black/30 text-black sf-mono text-[11px] uppercase tracking-[0.2em] inline-flex items-center justify-center transition-colors"
            >
              Contact Details
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}
