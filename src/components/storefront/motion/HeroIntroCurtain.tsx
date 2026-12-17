"use client";

import React, { useEffect, useRef } from "react";
import gsap from "gsap";

export type HeroIntroCurtainState = "pending" | "play" | "done";

export function HeroIntroCurtain({
  state,
  onComplete,
}: {
  state: HeroIntroCurtainState;
  onComplete?: () => void;
}) {
  const topHalfRef = useRef<HTMLDivElement | null>(null);
  const bottomHalfRef = useRef<HTMLDivElement | null>(null);
  const centerContentRef = useRef<HTMLDivElement | null>(null);
  const lineRef = useRef<HTMLDivElement | null>(null);
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  useEffect(() => {
    if (state !== "play") return;

    const ctx = gsap.context(() => {
      const tl = gsap.timeline({
        onComplete: () => {
          document.documentElement.classList.add("sf-intro-seen");
          onCompleteRef.current?.();
        },
      });

      if (lineRef.current) {
        tl.fromTo(
          lineRef.current,
          { scaleX: 0 },
          { scaleX: 1, duration: 0.85, ease: "power2.inOut" },
          0.15
        );
      }

      if (centerContentRef.current) {
        tl.fromTo(
          centerContentRef.current,
          { opacity: 0, y: 12 },
          { opacity: 1, y: 0, duration: 0.65, ease: "power3.out" },
          0.08
        );
        tl.to(
          centerContentRef.current,
          { opacity: 0, y: -6, duration: 0.35, ease: "power2.inOut" },
          1.05
        );
      }

      if (topHalfRef.current && bottomHalfRef.current) {
        tl.to(
          topHalfRef.current,
          { yPercent: -100, duration: 1.05, ease: "expo.inOut" },
          1.2
        );
        tl.to(
          bottomHalfRef.current,
          { yPercent: 100, duration: 1.05, ease: "expo.inOut" },
          1.2
        );
      }
    });

    return () => ctx.revert();
  }, [state]);

  if (state === "done") return null;

  return (
    <div
      aria-hidden="true"
      className="sf-intro-curtain fixed inset-0 z-[80] pointer-events-none flex flex-col"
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
        className="opacity-0 absolute inset-0 flex flex-col items-center justify-center gap-4"
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/logo/avencia-mark-dark.png"
          alt=""
          className="w-7 h-auto brightness-0 invert"
        />
        <div
          ref={lineRef}
          className="scale-x-0 w-36 h-px bg-white/70 origin-center"
        />
        <span className="sf-mono text-[10px] uppercase tracking-[0.34em] text-white/75">
          Maison Avencia
        </span>
      </div>
    </div>
  );
}
