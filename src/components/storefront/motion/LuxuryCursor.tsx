"use client";

import React, { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import gsap from "gsap";

export function LuxuryCursor() {
  const pathname = usePathname();
  const dotRef = useRef<HTMLDivElement | null>(null);
  const ringRef = useRef<HTMLDivElement | null>(null);
  const labelRef = useRef<HTMLSpanElement | null>(null);
  const resetTagRef = useRef<() => void>(() => {});
  const [enabled, setEnabled] = useState(false);

  useEffect(() => {
    const syncAvailability = () => {
      const isDesktop = window.matchMedia("(min-width: 1024px)").matches;
      const isReduced = window.matchMedia(
        "(prefers-reduced-motion: reduce)"
      ).matches;
      if (!isDesktop || isReduced) {
        setEnabled(false);
        return;
      }
      if (window.matchMedia("(any-pointer: fine)").matches) {
        setEnabled(true);
      }
    };

    syncAvailability();
    window.addEventListener("resize", syncAvailability, { passive: true });

    // Fallback for hybrid touch laptops: enable on first real mouse pointermove
    const onFirstMouse = (e: PointerEvent) => {
      if (
        e.pointerType === "mouse" &&
        window.matchMedia("(min-width: 1024px)").matches &&
        !window.matchMedia("(prefers-reduced-motion: reduce)").matches
      ) {
        setEnabled(true);
        window.removeEventListener("pointermove", onFirstMouse);
      }
    };
    window.addEventListener("pointermove", onFirstMouse, { passive: true });
    return () => {
      window.removeEventListener("resize", syncAvailability);
      window.removeEventListener("pointermove", onFirstMouse);
    };
  }, []);

  useEffect(() => {
    if (!enabled) return;
    const dot = dotRef.current;
    const ring = ringRef.current;
    const labelEl = labelRef.current;
    if (!dot || !ring || !labelEl) return;

    gsap.set([dot, ring], { xPercent: -50, yPercent: -50, opacity: 0 });

    const dotX = gsap.quickTo(dot, "x", { duration: 0.14, ease: "power3.out" });
    const dotY = gsap.quickTo(dot, "y", { duration: 0.14, ease: "power3.out" });
    const ringX = gsap.quickTo(ring, "x", { duration: 0.42, ease: "power3.out" });
    const ringY = gsap.quickTo(ring, "y", { duration: 0.42, ease: "power3.out" });

    let visible = false;
    let activeCursorTag = "";

    const resetTag = () => {
      if (!activeCursorTag) return;
      activeCursorTag = "";
      labelEl.textContent = "";
      gsap.to(ring, {
        width: 34,
        height: 34,
        backgroundColor: "transparent",
        borderColor: "rgba(255,255,255,0.65)",
        duration: 0.25,
        ease: "power3.out",
      });
      gsap.to(labelEl, { opacity: 0, duration: 0.12 });
      gsap.to(dot, { scale: 1, duration: 0.18 });
    };
    resetTagRef.current = resetTag;

    const onMove = (e: PointerEvent) => {
      if (e.pointerType === "touch") {
        if (visible) {
          visible = false;
          gsap.to([dot, ring], { opacity: 0, duration: 0.15 });
        }
        return;
      }

      if (!visible) {
        visible = true;
        gsap.to([dot, ring], { opacity: 1, duration: 0.25 });
      }
      dotX(e.clientX);
      dotY(e.clientY);
      ringX(e.clientX);
      ringY(e.clientY);

      const cursorTarget =
        e.target instanceof Element
          ? e.target.closest<HTMLElement>("[data-cursor]")
          : null;
      const nextTag = cursorTarget?.getAttribute("data-cursor") || "";

      if (nextTag !== activeCursorTag) {
        activeCursorTag = nextTag;
        if (nextTag) {
          labelEl.textContent = nextTag;
          gsap.to(ring, {
            width: 72,
            height: 72,
            backgroundColor: "#FFFFFF",
            borderColor: "#FFFFFF",
            duration: 0.3,
            ease: "power3.out",
          });
          gsap.to(labelEl, { opacity: 1, duration: 0.2 });
          gsap.to(dot, { scale: 0, duration: 0.2 });
        } else {
          labelEl.textContent = "";
          gsap.to(ring, {
            width: 34,
            height: 34,
            backgroundColor: "transparent",
            borderColor: "rgba(255,255,255,0.65)",
            duration: 0.3,
            ease: "power3.out",
          });
          gsap.to(labelEl, { opacity: 0, duration: 0.15 });
          gsap.to(dot, { scale: 1, duration: 0.2 });
        }
      }
    };

    const onLeave = () => {
      visible = false;
      resetTag();
      gsap.to([dot, ring], { opacity: 0, duration: 0.2 });
    };

    window.addEventListener("pointermove", onMove, { passive: true });
    window.addEventListener("pointerdown", resetTag, { passive: true });
    window.addEventListener("scroll", resetTag, { passive: true });
    document.addEventListener("mouseleave", onLeave);

    return () => {
      resetTagRef.current = () => {};
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerdown", resetTag);
      window.removeEventListener("scroll", resetTag);
      document.removeEventListener("mouseleave", onLeave);
    };
  }, [enabled]);

  useEffect(() => {
    resetTagRef.current();
  }, [pathname]);

  if (!enabled) return null;

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-[70] hidden lg:block mix-blend-difference"
    >
      <div
        ref={dotRef}
        className="fixed top-0 left-0 w-2 h-2 rounded-full bg-white will-change-transform"
      />
      <div
        ref={ringRef}
        className="fixed top-0 left-0 w-[34px] h-[34px] rounded-full border border-white/65 flex items-center justify-center will-change-transform"
      >
        <span
          ref={labelRef}
          className="sf-mono text-[9px] uppercase tracking-[0.18em] text-black font-semibold opacity-0 select-none"
        />
      </div>
    </div>
  );
}
