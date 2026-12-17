"use client";

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef } from "react";
import { usePathname } from "next/navigation";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import Lenis from "lenis";
import { ScrollProgressHairline } from "./ScrollProgressHairline";
import { LuxuryCursor } from "./LuxuryCursor";

if (typeof window !== "undefined") {
  gsap.registerPlugin(ScrollTrigger);
}

interface StorefrontMotionContextValue {
  pauseScroll: () => void;
  resumeScroll: () => void;
}

const StorefrontMotionContext = createContext<StorefrontMotionContextValue>({
  pauseScroll: () => {},
  resumeScroll: () => {},
});

export function useStorefrontMotion() {
  return useContext(StorefrontMotionContext);
}

export function StorefrontMotionProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const lenisRef = useRef<Lenis | null>(null);

  useEffect(() => {
    const isReduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const isDesktop = window.matchMedia("(min-width: 1024px)").matches;

    if (isReduced || !isDesktop) {
      return;
    }

    const htmlEl = document.documentElement;
    const prevScrollBehavior = htmlEl.style.scrollBehavior;
    htmlEl.style.scrollBehavior = "auto";

    const lenis = new Lenis({
      duration: 1.15,
      easing: (t) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
      smoothWheel: true,
      wheelMultiplier: 0.95,
    });
    lenisRef.current = lenis;

    const handleScroll = () => ScrollTrigger.update();
    lenis.on("scroll", handleScroll);

    const tick = (time: number) => {
      lenis.raf(time * 1000);
    };
    gsap.ticker.add(tick);
    gsap.ticker.lagSmoothing(0);

    return () => {
      gsap.ticker.remove(tick);
      lenis.off("scroll", handleScroll);
      lenis.destroy();
      lenisRef.current = null;
      htmlEl.style.scrollBehavior = prevScrollBehavior;
    };
  }, []);

  useEffect(() => {
    if (lenisRef.current) {
      lenisRef.current.scrollTo(0, { immediate: true });
    } else if (typeof window !== "undefined") {
      window.scrollTo(0, 0);
    }

    const timer1 = window.setTimeout(() => {
      ScrollTrigger.refresh();
    }, 120);
    const timer2 = window.setTimeout(() => {
      ScrollTrigger.refresh();
    }, 450);

    return () => {
      window.clearTimeout(timer1);
      window.clearTimeout(timer2);
    };
  }, [pathname]);

  const pauseScroll = useCallback(() => {
    lenisRef.current?.stop();
  }, []);

  const resumeScroll = useCallback(() => {
    lenisRef.current?.start();
  }, []);

  const contextValue = useMemo(
    () => ({ pauseScroll, resumeScroll }),
    [pauseScroll, resumeScroll]
  );

  return (
    <StorefrontMotionContext.Provider value={contextValue}>
      <ScrollProgressHairline />
      <LuxuryCursor />
      {children}
    </StorefrontMotionContext.Provider>
  );
}
