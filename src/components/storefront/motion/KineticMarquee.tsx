"use client";

import React, { useEffect, useMemo, useRef } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";

if (typeof window !== "undefined") {
  gsap.registerPlugin(ScrollTrigger);
}

interface KineticMarqueeProps {
  items: string[];
  dark?: boolean;
}

export function KineticMarquee({ items, dark = false }: KineticMarqueeProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);

  const safeItems = useMemo(
    () => (items.length > 0 ? items : ["AVENCIA LUXURY", "AUTHENTIC FRAGRANCES"]),
    [items]
  );

  useEffect(() => {
    const container = containerRef.current;
    const track = trackRef.current;
    if (!container || !track) return;

    const isReduced = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;
    if (isReduced) return;

    let inView = true;
    const io =
      typeof IntersectionObserver !== "undefined"
        ? new IntersectionObserver(
            (entries) => {
              inView = Boolean(entries[0]?.isIntersecting);
            },
            { threshold: 0 }
          )
        : null;
    if (io) {
      io.observe(container);
    }

    const ctx = gsap.context(() => {
      const tween = gsap.to(track, {
        xPercent: -50,
        repeat: -1,
        duration: 28,
        ease: "none",
      });
      // Advance into a high iteration so negative timeScale on scroll-up wraps seamlessly
      tween.totalTime(28 * 100);

      ScrollTrigger.create({
        trigger: document.documentElement,
        start: "top top",
        end: "bottom bottom",
        onUpdate: (self) => {
          if (!inView) return;
          const velocity = self.getVelocity();
          const dir = self.direction >= 0 ? 1 : -1;
          const boost = Math.min(3.2, 1 + Math.abs(velocity) / 900);
          gsap.to(tween, {
            timeScale: dir * boost,
            duration: 0.25,
            overwrite: true,
            onComplete: () => {
              gsap.to(tween, {
                timeScale: dir,
                duration: 0.8,
                ease: "power2.out",
                overwrite: true,
              });
            },
          });
        },
      });
    }, containerRef);

    return () => {
      io?.disconnect();
      ctx.revert();
    };
  }, [safeItems]);

  const row = (
    <div className="flex items-center shrink-0">
      {safeItems.map((item, idx) => (
        <span
          key={`${item}-${idx}`}
          className="inline-flex items-center gap-6 pr-6 sf-mono text-[11px] uppercase tracking-[0.26em] whitespace-nowrap"
        >
          <span>{item}</span>
          <span aria-hidden="true" className="text-[9px] opacity-40">
            ◆
          </span>
        </span>
      ))}
    </div>
  );

  return (
    <div
      ref={containerRef}
      className={`w-full overflow-hidden border-y py-3.5 select-none ${
        dark
          ? "bg-black text-white border-white/15"
          : "bg-white text-black border-black/15"
      }`}
    >
      <div ref={trackRef} className="flex w-max will-change-transform">
        {row}
        {row}
        {row}
        {row}
      </div>
    </div>
  );
}
