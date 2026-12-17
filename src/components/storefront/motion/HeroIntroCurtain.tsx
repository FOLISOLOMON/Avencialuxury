"use client";

import React, { useEffect, useRef, useState } from "react";
import gsap from "gsap";

const INTRO_STORAGE_KEY = "avencia_intro_seen_v1";

export function HeroIntroCurtain() {
  const [active, setActive] = useState(false);
  const topHalfRef = useRef<HTMLDivElement | null>(null);
  const bottomHalfRef = useRef<HTMLDivElement | null>(null);
  const centerContentRef = useRef<HTMLDivElement | null>(null);
  const lineRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const prefersReduced = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;
    if (prefersReduced) return;

    try {
      if (sessionStorage.getItem(INTRO_STORAGE_KEY) === "1") {
        return;
      }
      sessionStorage.setItem(INTRO_STORAGE_KEY, "1");
    } catch {
      return;
    }

    setActive(true);
  }, []);

  useEffect(() => {
    if (!active) return;

    const ctx = gsap.context(() => {
      const tl = gsap.timeline({
        onComplete: () => setActive(false),
      });

      if (lineRef.current) {
        tl.fromTo(
          lineRef.current,
          { scaleX: 0 },
          { scaleX: 1, duration: 0.42, ease: "power3.inOut" },
          0
        );
      }

      if (centerContentRef.current) {
        tl.fromTo(
          centerContentRef.current,
          { opacity: 0, y: 10 },
          { opacity: 1, y: 0, duration: 0.35, ease: "power3.out" },
          0.06
        );
        tl.to(
          centerContentRef.current,
          { opacity: 0, duration: 0.2 },
          0.46
        );
      }

      if (topHalfRef.current && bottomHalfRef.current) {
        tl.to(
          topHalfRef.current,
          { yPercent: -100, duration: 0.65, ease: "power4.inOut" },
          0.52
        );
        tl.to(
          bottomHalfRef.current,
          { yPercent: 100, duration: 0.65, ease: "power4.inOut" },
          0.52
        );
      }
    });

    return () => ctx.revert();
  }, [active]);

  if (!active) return null;

  return (
    <div
      aria-hidden="true"
      className="fixed inset-0 z-[80] pointer-events-none flex flex-col"
    >
      <div
        ref={topHalfRef}
        className="w-full h-1/2 bg-black border-b border-white/15 will-change-transform"
      />
      <div
        ref={bottomHalfRef}
        className="w-full h-1/2 bg-black border-t border-white/15 will-change-transform"
      />
      <div
        ref={centerContentRef}
        className="absolute inset-0 flex flex-col items-center justify-center gap-4"
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/logo/avencia-mark-dark.png"
          alt=""
          className="w-7 h-auto brightness-0 invert"
        />
        <div
          ref={lineRef}
          className="w-36 h-px bg-white/70 origin-center"
        />
        <span className="sf-mono text-[9px] uppercase tracking-[0.34em] text-white/70">
          Maison Avencia
        </span>
      </div>
    </div>
  );
}
