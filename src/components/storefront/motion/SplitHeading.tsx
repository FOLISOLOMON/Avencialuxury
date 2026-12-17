"use client";

import React, { useEffect, useRef } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";

if (typeof window !== "undefined") {
  gsap.registerPlugin(ScrollTrigger);
}

interface SplitHeadingProps {
  text: string;
  as?: "h1" | "h2" | "h3" | "p";
  className?: string;
  delay?: number;
  immediate?: boolean;
}

export function SplitHeading({
  text,
  as = "h2",
  className = "",
  delay = 0,
  immediate = false,
}: SplitHeadingProps) {
  const headingRef = useRef<HTMLElement | null>(null);
  const words = text.trim().split(/\s+/);

  useEffect(() => {
    const el = headingRef.current;
    if (!el) return;

    const prefersReduced = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;
    if (prefersReduced) return;

    const wordSpans = el.querySelectorAll<HTMLElement>("[data-split-word]");
    if (wordSpans.length === 0) return;

    const ctx = gsap.context(() => {
      const animVars: gsap.TweenVars = {
        yPercent: 0,
        rotate: 0,
        opacity: 1,
        duration: 0.95,
        stagger: 0.05,
        delay,
        ease: "power4.out",
        clearProps: "transform",
      };

      if (!immediate) {
        animVars.scrollTrigger = {
          trigger: el,
          start: "top 90%",
          once: true,
        };
      }

      gsap.fromTo(
        wordSpans,
        { yPercent: 118, rotate: 1.5, opacity: 0.2 },
        animVars
      );
    }, headingRef);

    return () => ctx.revert();
  }, [text, delay, immediate]);

  const Component = as;
  return (
    <Component
      ref={headingRef as any}
      aria-label={text}
      className={className}
    >
      {words.map((word, idx) => (
        <React.Fragment key={`${word}-${idx}`}>
          <span
            aria-hidden="true"
            className="inline-block overflow-hidden align-bottom py-[0.06em] -my-[0.06em]"
          >
            <span
              data-split-word
              className="inline-block will-change-transform"
            >
              {word}
            </span>
          </span>
          {idx < words.length - 1 ? " " : null}
        </React.Fragment>
      ))}
    </Component>
  );
}
