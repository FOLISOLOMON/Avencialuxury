"use client";

import React, { useEffect, useRef } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";

if (typeof window !== "undefined") {
  gsap.registerPlugin(ScrollTrigger);
}

export function FooterWatermark() {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const textRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const container = containerRef.current;
    const text = textRef.current;
    if (!container || !text) return;

    const mm = gsap.matchMedia();
    mm.add(
      "(min-width: 768px) and (prefers-reduced-motion: no-preference)",
      () => {
        gsap.fromTo(
          text,
          { yPercent: 28, opacity: 0.04 },
          {
            yPercent: 0,
            opacity: 0.1,
            ease: "none",
            scrollTrigger: {
              trigger: container,
              start: "top bottom",
              end: "bottom bottom",
              scrub: 1,
            },
          }
        );
      }
    );

    return () => mm.revert();
  }, []);

  return (
    <div
      ref={containerRef}
      aria-hidden="true"
      className="overflow-hidden border-t border-white/10 pt-4 sm:pt-8 select-none"
    >
      <div
        ref={textRef}
        className="sf-serif text-[18vw] leading-[0.8] font-light uppercase tracking-[-0.04em] text-center text-white/[0.08] whitespace-nowrap"
      >
        AVENCIA
      </div>
    </div>
  );
}
