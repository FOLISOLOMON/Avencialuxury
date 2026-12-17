"use client";

import React, { useEffect, useRef } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";

if (typeof window !== "undefined") {
  gsap.registerPlugin(ScrollTrigger);
}

interface DrawHairlineProps {
  className?: string;
  dark?: boolean;
  delay?: number;
}

export function DrawHairline({
  className = "",
  dark = false,
  delay = 0,
}: DrawHairlineProps) {
  const lineRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = lineRef.current;
    if (!el) return;

    const prefersReduced = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;
    if (prefersReduced) return;

    const ctx = gsap.context(() => {
      gsap.fromTo(
        el,
        { scaleX: 0 },
        {
          scaleX: 1,
          duration: 0.95,
          delay,
          ease: "power3.inOut",
          clearProps: "transform",
          scrollTrigger: {
            trigger: el,
            start: "top 97%",
            once: true,
          },
        }
      );
    }, lineRef);

    return () => ctx.revert();
  }, [delay]);

  return (
    <div
      ref={lineRef}
      data-draw-line
      aria-hidden="true"
      className={`h-px w-full origin-left ${
        dark ? "bg-white/20" : "bg-black/20"
      } ${className}`}
    />
  );
}
