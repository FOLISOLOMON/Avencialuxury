"use client";

import React, { useEffect, useRef } from "react";
import gsap from "gsap";

export function ConnectMotionWrapper({
  children,
}: {
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    const prefersReduced = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;
    if (prefersReduced) return;

    const ctx = gsap.context(() => {
      gsap.fromTo(
        el,
        { y: 22, opacity: 0 },
        { y: 0, opacity: 1, duration: 0.85, ease: "power3.out", clearProps: "transform" }
      );
      gsap.fromTo(
        el.querySelectorAll("[data-connect-stagger]"),
        { y: 14, opacity: 0 },
        {
          y: 0,
          opacity: 1,
          duration: 0.65,
          stagger: 0.08,
          delay: 0.15,
          ease: "power3.out",
          clearProps: "transform",
        }
      );
    }, ref);

    return () => ctx.revert();
  }, []);

  return <div ref={ref}>{children}</div>;
}
