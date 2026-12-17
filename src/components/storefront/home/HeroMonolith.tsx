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

function ObsidianPedestal({
  className = "",
  shadowRef,
}: {
  className?: string;
  shadowRef?: React.Ref<HTMLDivElement>;
}) {
  const uid = React.useId().replace(/:/g, "");

  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none select-none relative flex flex-col items-center ${className}`}
    >
      {/* Dynamic levitation contact shadow */}
      <div
        ref={shadowRef}
        className="relative z-20 w-[56%] h-4 rounded-full bg-black/95 blur-[7px] -mb-3 will-change-transform"
      />

      {/* Sculpted dark basalt / obsidian platform */}
      <svg
        viewBox="0 0 360 118"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="relative z-10 w-full h-auto drop-shadow-[0_18px_36px_rgba(0,0,0,0.95)]"
      >
        <defs>
          <linearGradient id={`${uid}-stoneTop`} x1="40" y1="8" x2="320" y2="85" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#4A4743" />
            <stop offset="48%" stopColor="#2E2C29" />
            <stop offset="100%" stopColor="#161514" />
          </linearGradient>
          <linearGradient id={`${uid}-stoneCore`} x1="180" y1="16" x2="180" y2="92" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#35322E" />
            <stop offset="55%" stopColor="#1C1B19" />
            <stop offset="100%" stopColor="#090909" />
          </linearGradient>
          <linearGradient id={`${uid}-mound`} x1="180" y1="54" x2="180" y2="118" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#2E2B27" stopOpacity="0.95" />
            <stop offset="48%" stopColor="#161514" stopOpacity="0.98" />
            <stop offset="100%" stopColor="#000000" stopOpacity="1" />
          </linearGradient>
          <linearGradient id={`${uid}-rimGlow`} x1="30" y1="18" x2="330" y2="44" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.48" />
            <stop offset="45%" stopColor="#E4DFD8" stopOpacity="0.22" />
            <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0.06" />
          </linearGradient>
        </defs>

        {/* Rising sculpted dune / base plinth fading into hero floor */}
        <path
          d="M0 118C48 92 126 56 180 56C234 56 312 92 360 118H0Z"
          fill={`url(#${uid}-mound)`}
        />

        {/* Sculpted basalt / driftwood monolith platform */}
        <path
          d="M34 33L74 22L122 28L180 23L236 27L294 14L332 23L314 48L268 72L216 86L176 90L128 83L78 62L42 46L34 33Z"
          fill={`url(#${uid}-stoneCore)`}
        />

        {/* Faceted upper obsidian plane */}
        <path
          d="M34 33L74 22L122 28L180 23L236 27L294 14L332 23L292 40L228 45L168 48L108 42L56 39L34 33Z"
          fill={`url(#${uid}-stoneTop)`}
        />

        {/* Chiseled stone grain facets */}
        <path
          d="M78 62L134 50L188 55L248 47L302 36L268 72L216 86L176 90L128 83L78 62Z"
          fill="#0B0B0B"
          fillOpacity="0.6"
        />
        <path
          d="M116 32L178 27L244 31L218 42L152 44L116 32Z"
          fill="#FFFFFF"
          fillOpacity="0.06"
        />

        {/* Studio rim catchlight */}
        <path
          d="M36 33L74 22.5L122 28.5L180 23.5L236 27.5L294 14.5L330 22.5"
          stroke={`url(#${uid}-rimGlow)`}
          strokeWidth="1.25"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </div>
  );
}

export function HeroMonolith({ tagline }: HeroMonolithProps) {
  const heroRef = useRef<HTMLElement | null>(null);
  const topLineRef = useRef<HTMLSpanElement | null>(null);
  const bottomLineRef = useRef<HTMLSpanElement | null>(null);
  const bottleParallaxRef = useRef<HTMLDivElement | null>(null);
  const bottleTiltRef = useRef<HTMLDivElement | null>(null);
  const bottleFloatRef = useRef<HTMLDivElement | null>(null);
  const mobileBottleFloatRef = useRef<HTMLDivElement | null>(null);
  const desktopShadowRef = useRef<HTMLDivElement | null>(null);
  const mobileShadowRef = useRef<HTMLDivElement | null>(null);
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
        gsap.fromTo(
          bottleFloatRef.current,
          { y: 0, rotation: -7 },
          {
            y: -14,
            rotation: -10,
            duration: 3.8,
            repeat: -1,
            yoyo: true,
            ease: "sine.inOut",
            delay: 0.4,
          }
        );
      }

      if (desktopShadowRef.current) {
        gsap.fromTo(
          desktopShadowRef.current,
          { scaleX: 1, scaleY: 1, opacity: 0.85 },
          {
            scaleX: 0.76,
            scaleY: 0.8,
            opacity: 0.4,
            duration: 3.8,
            repeat: -1,
            yoyo: true,
            ease: "sine.inOut",
            delay: 0.4,
          }
        );
      }

      if (mobileBottleFloatRef.current) {
        gsap.fromTo(
          mobileBottleFloatRef.current,
          { y: 0, rotation: -7 },
          {
            y: -12,
            rotation: -10,
            duration: 3.8,
            repeat: -1,
            yoyo: true,
            ease: "sine.inOut",
          }
        );
      }

      if (mobileShadowRef.current) {
        gsap.fromTo(
          mobileShadowRef.current,
          { scaleX: 1, scaleY: 1, opacity: 0.85 },
          {
            scaleX: 0.76,
            scaleY: 0.8,
            opacity: 0.4,
            duration: 3.8,
            repeat: -1,
            yoyo: true,
            ease: "sine.inOut",
          }
        );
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
        className="relative min-h-[100svh] w-full bg-black text-white overflow-hidden flex flex-col justify-between md:pt-[calc(var(--sf-header-height,80px)+1rem)] md:pb-8 border-b border-white/15"
      >
        {/* Architectural Background Layers (Desktop) */}
        <div
          ref={gridRef}
          aria-hidden="true"
          className="hidden md:block absolute inset-0 sf-hairline-grid"
        />
        <div aria-hidden="true" className="absolute inset-0 sf-grain" />
        <ScentMistCanvas density={30} className="hidden md:block absolute inset-0 z-[2]" />

        <div
          aria-hidden="true"
          className="hidden md:block pointer-events-none absolute inset-0"
          style={{
            background:
              "radial-gradient(circle at 50% 48%, rgba(255,255,255,0.12) 0%, rgba(255,255,255,0.03) 26%, rgba(0,0,0,0) 56%)",
          }}
        />

        {/* MOBILE HERO LAYOUT (< md): Unobscured Levitating Stage + Left-Aligned Editorial Copy */}
        <div className="relative z-20 flex md:hidden flex-col justify-between min-h-[100svh] w-full pt-[calc(var(--sf-header-height,64px)+0.75rem)] pb-[max(1.75rem,env(safe-area-inset-bottom))] px-6">
          {/* Clear Upper Visual Stage: Floating Bottle & Obsidian Platform */}
          <div
            aria-hidden="true"
            className="flex-1 flex flex-col items-center justify-center relative py-2"
          >
            <div
              className="pointer-events-none absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[280px] h-[320px] rounded-full blur-3xl opacity-45"
              style={{
                background:
                  "radial-gradient(circle, rgba(255,255,255,0.5) 0%, rgba(255,255,255,0) 70%)",
              }}
            />
            <div
              ref={mobileBottleFloatRef}
              className="relative z-20 will-change-transform -rotate-[7deg]"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/hero/avencia-bottle.png"
                alt="Avencia Signature Extrait de Parfum Bottle"
                loading="eager"
                fetchPriority="high"
                decoding="async"
                className="h-[225px] w-auto object-contain select-none drop-shadow-[0_24px_38px_rgba(0,0,0,0.95)]"
              />
            </div>
            <ObsidianPedestal
              shadowRef={mobileShadowRef}
              className="w-[240px] -mt-3 relative z-10"
            />
          </div>

          {/* Lower-Left Editorial Typography Stack */}
          <div className="relative z-20 w-full text-left pt-2">
            <h2 className="sf-serif font-light not-italic text-[clamp(2.15rem,9.2vw,2.75rem)] leading-[0.98] tracking-[-0.015em] text-white">
              <span className="block">A Scent</span>
              <span className="block">worth remembering.</span>
            </h2>

            <p className="mt-2.5 text-[13px] font-light leading-[1.45] text-neutral-300/90 max-w-[30ch]">
              Curated authentic perfumes in Accra, selected for lasting
              impression.
            </p>

            <div className="mt-5">
              <Link
                href="/shop"
                data-cursor="EXPLORE"
                className="w-full max-w-[270px] h-12 px-5 border border-white/35 bg-black/40 text-white hover:bg-white hover:text-black sf-mono text-[10.5px] uppercase tracking-[0.2em] inline-flex items-center justify-between transition-colors"
              >
                <span>SHOP THE COLLECTION</span>
                <ArrowRight className="w-4 h-4 shrink-0" />
              </Link>
            </div>

            <div className="mt-3">
              <Link
                href="/fragrance-finder"
                className="inline-flex items-center gap-1.5 sf-mono text-[10px] uppercase tracking-[0.2em] text-white/60 hover:text-white transition-colors"
              >
                <span>Try Fragrance Finder</span>
              </Link>
            </div>
          </div>
        </div>

        {/* DESKTOP HERO LAYOUT (md+): Preserved Monumental Split Composition */}
        <div className="hidden md:flex flex-col justify-between flex-1">
          {/* Center Layered Z-Depth Monumental Composition */}
          <div className="relative z-10 max-w-[1440px] w-full mx-auto px-8 my-auto py-8">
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
              <div className="relative z-[15] flex flex-col items-center">
                <div
                  ref={bottleParallaxRef}
                  data-sf-hero-anim
                  className="relative flex flex-col items-center will-change-transform"
                >
                  {/* Tracking studio aura behind floating flacon */}
                  <div
                    ref={spotlightRef}
                    aria-hidden="true"
                    className="pointer-events-none absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[360px] h-[460px] rounded-full blur-3xl opacity-35 will-change-transform"
                    style={{
                      background:
                        "radial-gradient(circle, rgba(255,255,255,0.5) 0%, rgba(255,255,255,0) 70%)",
                    }}
                  />

                  <div ref={bottleTiltRef} className="will-change-transform relative z-20">
                    <div
                      ref={bottleFloatRef}
                      className="relative will-change-transform -rotate-[7deg]"
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src="/hero/avencia-bottle.png"
                        alt="Avencia Signature Extrait de Parfum Bottle"
                        loading="eager"
                        fetchPriority="high"
                        decoding="async"
                        className="relative z-10 h-[390px] lg:h-[440px] w-auto object-contain select-none drop-shadow-[0_32px_48px_rgba(0,0,0,0.95)]"
                      />
                    </div>
                  </div>

                  <ObsidianPedestal
                    shadowRef={desktopShadowRef}
                    className="w-[320px] lg:w-[370px] -mt-4 relative z-10"
                  />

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
          <div className="relative z-20 max-w-[1440px] w-full mx-auto px-8 flex flex-row items-end justify-between gap-6">
            <div ref={setHudRef(0)} className="space-y-4 max-w-md">
              <p className="text-sm text-neutral-400 leading-relaxed">
                Curated original perfumes with transparent pricing and live boutique
                availability. Request your bottle online or consult directly with our
                concierge.
              </p>

              <div className="flex flex-row items-center gap-3">
                <MagneticButton>
                  <Link
                    href="/shop"
                    data-cursor="EXPLORE"
                    className="sf-btn-ink sf-btn-ink-neutral h-12 px-7 bg-white text-black hover:text-white sf-mono text-[11px] uppercase tracking-[0.2em] font-medium inline-flex items-center justify-center gap-2.5 whitespace-nowrap transition-colors"
                  >
                    <span>Explore Catalogue</span>
                    <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                  </Link>
                </MagneticButton>

                <MagneticButton>
                  <Link
                    href="/fragrance-finder"
                    data-cursor="EXPLORE"
                    className="sf-btn-ink sf-btn-ink-light h-12 px-6 border border-white/35 text-white sf-mono text-[11px] uppercase tracking-[0.2em] inline-flex items-center justify-center gap-2 whitespace-nowrap transition-colors"
                  >
                    <Sparkles className="w-3.5 h-3.5 shrink-0" />
                    <span>Scent Finder</span>
                  </Link>
                </MagneticButton>
              </div>
            </div>

            <div
              ref={setHudRef(1)}
              className="flex flex-col items-end gap-2.5 sf-mono text-[10px] uppercase tracking-[0.24em] text-neutral-400"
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
        </div>
      </section>
    </>
  );
}
