"use client";

import React, { useEffect, useRef } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";

if (typeof window !== "undefined") {
  gsap.registerPlugin(ScrollTrigger);
}

interface StaggerGridProps {
  children: React.ReactNode;
  className?: string;
}

export function StaggerGrid({ children, className = "" }: StaggerGridProps) {
  const gridRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const grid = gridRef.current;
    if (!grid) return;

    const prefersReduced = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;
    if (prefersReduced) return;

    const items = Array.from(
      grid.querySelectorAll<HTMLElement>(":scope > [data-stagger-item]")
    );
    if (items.length === 0) return;

    const ctx = gsap.context(() => {
      gsap.set(items, { y: 36, opacity: 0 });
      ScrollTrigger.batch(items, {
        start: "top 95%",
        once: true,
        onEnter: (batch) => {
          gsap.to(batch, {
            y: 0,
            opacity: 1,
            duration: 0.85,
            stagger: 0.08,
            ease: "power3.out",
            clearProps: "transform",
          });
        },
      });
      ScrollTrigger.refresh();
    }, gridRef);

    return () => ctx.revert();
  }, [children]);

  return (
    <div ref={gridRef} className={className}>
      {children}
    </div>
  );
}
