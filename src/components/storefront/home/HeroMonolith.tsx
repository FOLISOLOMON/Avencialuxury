"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { ArrowDown, ArrowRight, Sparkles } from "lucide-react";
import { MagneticButton } from "../motion/MagneticButton";
import { ScentMistCanvas } from "../motion/ScentMistCanvas";
import { HeroIntroCurtain, type HeroIntroCurtainState } from "../motion/HeroIntroCurtain";

if (typeof window !== "undefined") {
  gsap.registerPlugin(ScrollTrigger);
}

interface HeroMonolithProps {
  tagline: string;
}

export function HeroMonolith({ tagline }: HeroMonolithProps) {
  const heroRef = useRef<HTMLElement | null>(null);
  const topLineRef = useRef<HTMLSpanElement | null>(null);
  const bottomLineRef = useRef<HTMLSpanElement | null>(null);
  const bottleParallaxRef = useRef<HTMLDivElement | null>(null);
  const bottleTiltRef = useRef<HTMLDivElement | null>(null);
  const bottleFloatRef = useRef<HTMLDivElement | null>(null);
  const spotlightRef = useRef<HTMLDivElement | null>(null);
  const gridRef = useRef<HTMLDivElement | null>(null);
  const hudRefs = useRef<Array<HTMLElement | null>>([]);

  const [curtainState, setCurtainState] = useState<HeroIntroCurtainState>("pending");

  useEffect(() => {
    const hero = heroRef.current;
    if (!hero) return;

    const prefersReduced = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;
    if (prefersReduced) {
      document.documentElement.classList.add("sf-intro-seen");
      setCurtainState("done");
      return;
    }

    let introDelay = 0;
    try {
      if (sessionStorage.getItem("avencia_intro_seen_v1") !== "1") {
        sessionStorage.setItem("avencia_intro_seen_v1", "1");
        introDelay = 1.18;
        setCurtainState("play");
      } else {
        document.documentElement.classList.add("sf-intro-seen");
        setCurtainState("done");
      }
    } catch {
      setCurtainState("done");
    }

    const ctx = gsap.context(() => {
      const tl = gsap.timeline({
        delay: introDelay,
        defaults: { ease: "power4.out" },
      });

      if (gridRef.current) {
        tl.fromTo(
          gridRef.current,
          { opacity: 0 },
          { opacity: 1, duration: 0.9 },
          0
        );
      }

      if (topLineRef.current && bottomLineRef.current) {
        tl.fromTo(
          [topLineRef.current, bottomLineRef.current],
          { yPercent: 115, opacity: 0.15 },
          {
            yPercent: 0,
            opacity: 1,
            duration: 1.15,
            stagger: 0.12,
          },
          0.1
        );
      }

      if (bottleParallaxRef.current) {
        tl.fromTo(
          bottleParallaxRef.current,
          { y: 48, scale: 0.9, opacity: 0 },
          {
            y: 0,
            scale: 1,
            opacity: 1,
            duration: 1.25,
            ease: "power4.out",
          },
          0.16
        );
      }

      if (bottleFloatRef.current) {
        gsap.to(bottleFloatRef.current, {
          y: -12,
          rotation: 0.8,
          duration: 3.6,
          repeat: -1,
          yoyo: true,
          ease: "sine.inOut",
          delay: 1.0,
        });
      }

      const validHuds = hudRefs.current.filter(Boolean);
      if (validHuds.length > 0) {
        tl.fromTo(
          validHuds,
          { y: 16, opacity: 0 },
          {
            y: 0,
            opacity: 1,
            duration: 0.75,
            stagger: 0.08,
            ease: "power3.out",
          },
          0.55
        );
      }

      // Scroll-linked multi-plane parallax
      const mm = gsap.matchMedia();
      mm.add("(min-width: 768px)", () => {
        if (topLineRef.current) {
          gsap.to(topLineRef.current, {
            xPercent: -9,
            ease: "none",
            scrollTrigger: {
              trigger: hero,
              start: "top top",
              end: "bottom top",
              scrub: 1.1,
            },
          });
        }
        if (bottomLineRef.current) {
          gsap.to(bottomLineRef.current, {
            xPercent: 9,
            ease: "none",
            scrollTrigger: {
              trigger: hero,
              start: "top top",
              end: "bottom top",
              scrub: 1.1,
            },
          });
        }
        if (bottleParallaxRef.current) {
          gsap.to(bottleParallaxRef.current, {
            yPercent: -14,
            scale: 1.08,
            rotate: -2,
            ease: "none",
            scrollTrigger: {
              trigger: hero,
              start: "top top",
              end: "bottom top",
              scrub: 1.1,
            },
          });
        }
      });
    }, heroRef);

    return () => ctx.revert();
  }, []);

  // Interactive 3D Pointer Tilt + Studio Spotlight Tracking (desktop fine pointer)
  useEffect(() => {
    const hero = heroRef.current;
    const tiltEl = bottleTiltRef.current;
    const spotEl = spotlightRef.current;
    if (!hero || !tiltEl) return;

    const isDesktop = window.matchMedia("(min-width: 1024px)").matches;
    const isReduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!isDesktop || isReduced) return;

    const rotXTo = gsap.quickTo(tiltEl, "rotationX", { duration: 0.65, ease: "power3.out" });
    const rotYTo = gsap.quickTo(tiltEl, "rotationY", { duration: 0.65, ease: "power3.out" });
    const spotXTo = spotEl
      ? gsap.quickTo(spotEl, "x", { duration: 0.7, ease: "power3.out" })
      : null;
    const spotYTo = spotEl
      ? gsap.quickTo(spotEl, "y", { duration: 0.7, ease: "power3.out" })
      : null;

    gsap.set(tiltEl, { transformPerspective: 1100, transformStyle: "preserve-3d" });

    const onMove = (e: MouseEvent) => {
      const rect = hero.getBoundingClientRect();
      const nx = (e.clientX - rect.left) / rect.width - 0.5;
      const ny = (e.clientY - rect.top) / rect.height - 0.5;
      rotYTo(nx * 16);
      rotXTo(-ny * 11);
      spotXTo?.(nx * 90);
      spotYTo?.(ny * 70);
    };

    const onLeave = () => {
      rotXTo(0);
      rotYTo(0);
      spotXTo?.(0);
      spotYTo?.(0);
    };

    hero.addEventListener("mousemove", onMove, { passive: true });
    hero.addEventListener("mouseleave", onLeave);

    return () => {
      hero.removeEventListener("mousemove", onMove);
      hero.removeEventListener("mouseleave", onLeave);
    };
  }, []);

  const setHudRef = (index: number) => (el: HTMLElement | null) => {
    hudRefs.current[index] = el;
  };

  const upperDisplay = tagline.toLowerCase().startsWith("a scent")
    ? "A SCENT"
    : "AVENCIA";
  const lowerDisplay = tagline.toLowerCase().startsWith("a scent")
    ? "Worth Remembering."
    : tagline;

  return (
    <>
      <HeroIntroCurtain
        state={curtainState}
        onComplete={() => setCurtainState("done")}
      />

      <section
        ref={heroRef}
        className="relative min-h-[100svh] w-full bg-black text-white overflow-hidden flex flex-col justify-between pt-[calc(var(--sf-header-height,80px)+1rem)] pb-6 sm:pb-8 border-b border-white/15"
      >
        {/* Architectural Background Layers */}
        <div
          ref={gridRef}
          aria-hidden="true"
          className="absolute inset-0 sf-hairline-grid"
        />
        <div aria-hidden="true" className="absolute inset-0 sf-grain" />
        <ScentMistCanvas density={30} className="absolute inset-0 z-[2]" />

        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              "radial-gradient(circle at 50% 48%, rgba(255,255,255,0.12) 0%, rgba(255,255,255,0.03) 26%, rgba(0,0,0,0) 56%)",
          }}
        />

        {/* Center Layered Z-Depth Monumental Composition */}
        <div className="relative z-10 max-w-[1440px] w-full mx-auto px-4 sm:px-8 my-auto py-6 sm:py-8">
          <h1 className="sr-only">
            Avencia Luxury Fragrances — {tagline}
          </h1>

          <div className="relative flex flex-col items-center justify-center">
            {/* Upper Monumental Display Line */}
            <div aria-hidden="true" className="w-full overflow-hidden relative z-10 md:mb-[-4.5vw] pointer-events-none">
              <span
                ref={topLineRef}
                data-sf-hero-anim
                className="block sf-serif font-light uppercase tracking-[-0.04em] leading-[0.86] text-[clamp(3.3rem,11vw,9.75rem)] text-white text-left"
              >
                {upperDisplay}
              </span>
            </div>

            {/* Borderless Floating Signature Avencia Bottle PNG with 3D Pointer Tilt */}
            <div className="relative z-[15] my-2 md:my-0 flex flex-col items-center">
              <div
                ref={bottleParallaxRef}
                data-sf-hero-anim
                className="relative flex flex-col items-center will-change-transform"
              >
                {/* Tracking studio aura behind floating flacon */}
                <div
                  ref={spotlightRef}
                  aria-hidden="true"
                  className="pointer-events-none absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[280px] sm:w-[360px] h-[360px] sm:h-[460px] rounded-full blur-3xl opacity-35 will-change-transform"
                  style={{
                    background:
                      "radial-gradient(circle, rgba(255,255,255,0.5) 0%, rgba(255,255,255,0) 70%)",
                  }}
                />

                <div ref={bottleTiltRef} className="will-change-transform">
                  <div ref={bottleFloatRef} className="relative will-change-transform">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src="/hero/avencia-bottle.png"
                      alt="Avencia Signature Extrait de Parfum Bottle"
                      loading="eager"
                      fetchPriority="high"
                      decoding="async"
                      className="relative z-10 h-[280px] sm:h-[360px] md:h-[430px] lg:h-[490px] w-auto object-contain select-none drop-shadow-[0_32px_48px_rgba(0,0,0,0.95)]"
                    />
                  </div>
                </div>

                <span className="mt-2 sf-mono text-[10px] uppercase tracking-[0.3em] text-neutral-400">
                  Maison Avencia · Signature Flacon
                </span>
              </div>
            </div>

            {/* Lower Monumental Italic Display Line */}
            <div aria-hidden="true" className="w-full overflow-hidden relative z-20 md:mt-[-4.8vw] pointer-events-none">
              <span
                ref={bottomLineRef}
                data-sf-hero-anim
                className="block sf-serif italic font-light tracking-[-0.03em] leading-[0.9] text-[clamp(2.65rem,9.2vw,8.6rem)] text-white text-right md:mix-blend-difference"
              >
                {lowerDisplay}
              </span>
            </div>
          </div>
        </div>

        {/* Bottom Swiss HUD & Magnetic CTAs */}
        <div className="relative z-20 max-w-[1440px] w-full mx-auto px-4 sm:px-8 flex flex-col md:flex-row md:items-end justify-between gap-6">
          <div ref={setHudRef(0)} className="space-y-4 max-w-md">
            <p className="text-xs sm:text-sm text-neutral-400 leading-relaxed">
              Curated original perfumes with transparent pricing and live boutique
              availability. Request your bottle online or consult directly with our
              concierge.
            </p>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
              <MagneticButton>
                <Link
                  href="/shop"
                  data-cursor="EXPLORE"
                  className="sf-btn-ink sf-btn-ink-neutral h-12 px-7 bg-white text-black hover:text-white sf-mono text-[11px] uppercase tracking-[0.2em] font-medium inline-flex items-center justify-center gap-2.5 transition-colors"
                >
                  <span>Explore Catalogue</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              </MagneticButton>

              <MagneticButton>
                <Link
                  href="/fragrance-finder"
                  data-cursor="EXPLORE"
                  className="sf-btn-ink sf-btn-ink-light h-12 px-6 border border-white/35 text-white sf-mono text-[11px] uppercase tracking-[0.2em] inline-flex items-center justify-center gap-2 transition-colors"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Scent Finder</span>
                </Link>
              </MagneticButton>
            </div>
          </div>

          <div
            ref={setHudRef(1)}
            className="hidden md:flex flex-col items-end gap-2.5 sf-mono text-[10px] uppercase tracking-[0.24em] text-neutral-400"
          >
            <span className="inline-flex items-center gap-2">
              <span>Scroll to Enter</span>
              <ArrowDown className="w-3.5 h-3.5" />
            </span>
            <span
              aria-hidden="true"
              className="w-px h-9 bg-white/70 sf-scroll-line block"
            />
          </div>
        </div>
      </section>
    </>
  );
}
