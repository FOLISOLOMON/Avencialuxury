"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import gsap from "gsap";
import { Search, ShoppingBag, User, X, ArrowUpRight } from "lucide-react";
import { useStorefrontCart } from "./StorefrontCartProvider";
import { MarketingAnnouncementBar } from "./MarketingAnnouncementBar";
import type { PublicAnnouncementDto } from "@/lib/marketing/marketing-core";
import { useDialogA11y } from "@/hooks/useDialogA11y";
import { useStorefrontMotion } from "./motion/StorefrontMotionProvider";

const LEFT_LINKS = [
  { href: "/shop", label: "Shop All" },
  { href: "/shop?department=fragrances", label: "Fragrances" },
  { href: "/shop?department=beauty", label: "Lip & Beauty" },
];

const RIGHT_LINKS = [
  { href: "/collections", label: "Collections" },
  { href: "/fragrance-finder", label: "Finder" },
  { href: "/contact", label: "Concierge" },
];

const MOBILE_LINKS = [
  { code: "01", href: "/store", label: "Maison" },
  { code: "02", href: "/shop", label: "Shop All" },
  { code: "03", href: "/shop?department=fragrances", label: "Fragrances & Deos" },
  { code: "04", href: "/shop?department=beauty", label: "Lip Gloss & Beauty" },
  { code: "05", href: "/collections", label: "Collections" },
  { code: "06", href: "/fragrance-finder", label: "Fragrance Finder" },
  { code: "07", href: "/order-status", label: "Track Order" },
  { code: "08", href: "/contact", label: "Concierge" },
  { code: "09", href: "/account", label: "Client Account" },
];

export function StorefrontHeader({
  announcement,
}: {
  announcement?: PublicAnnouncementDto | null;
}) {
  const pathname = usePathname();
  const { totalItems, openDrawer } = useStorefrontCart();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const headerWrapperRef = useRef<HTMLDivElement | null>(null);
  const mobileOverlayRef = useRef<HTMLDivElement | null>(null);
  const bagBadgeRef = useRef<HTMLSpanElement | null>(null);
  const prevItemsRef = useRef<number>(totalItems);
  const { pauseScroll, resumeScroll } = useStorefrontMotion();

  const isStoreHome = pathname === "/store";

  useEffect(() => {
    const onScroll = () => {
      setScrolled(window.scrollY > 72);
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [pathname]);

  useEffect(() => {
    setMobileMenuOpen(false);
  }, [pathname]);

  useEffect(() => {
    const el = headerWrapperRef.current;
    if (!el || typeof document === "undefined") return;

    const updateHeight = () => {
      const h = Math.ceil(el.getBoundingClientRect().height);
      if (h > 0) {
        document.documentElement.style.setProperty("--sf-header-height", `${h}px`);
      }
    };

    updateHeight();

    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", updateHeight);
      return () => {
        window.removeEventListener("resize", updateHeight);
        document.documentElement.style.removeProperty("--sf-header-height");
      };
    }

    const observer = new ResizeObserver(updateHeight);
    observer.observe(el);
    return () => {
      observer.disconnect();
      document.documentElement.style.removeProperty("--sf-header-height");
    };
  }, []);

  useDialogA11y({
    isOpen: mobileMenuOpen,
    onClose: () => setMobileMenuOpen(false),
    containerRef: mobileOverlayRef,
  });

  useEffect(() => {
    if (mobileMenuOpen) {
      pauseScroll();
      return () => resumeScroll();
    }
  }, [mobileMenuOpen, pauseScroll, resumeScroll]);

  // Elastic pop on bag badge whenever totalItems changes
  useEffect(() => {
    if (prevItemsRef.current === totalItems) return;
    prevItemsRef.current = totalItems;

    const badge = bagBadgeRef.current;
    if (!badge) return;
    const prefersReduced = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;
    if (prefersReduced) return;

    gsap.fromTo(
      badge,
      { scale: 1.5 },
      { scale: 1, duration: 0.55, ease: "elastic.out(1, 0.45)", overwrite: true }
    );
  }, [totalItems]);

  useEffect(() => {
    const overlay = mobileOverlayRef.current;
    if (!overlay || !mobileMenuOpen) return;

    const prefersReduced = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;
    if (prefersReduced) return;

    const ctx = gsap.context(() => {
      gsap.fromTo(
        overlay,
        { clipPath: "inset(0% 0% 100% 0%)" },
        {
          clipPath: "inset(0% 0% 0% 0%)",
          duration: 0.55,
          ease: "power4.out",
        }
      );
      gsap.fromTo(
        overlay.querySelectorAll("[data-mobile-link]"),
        { y: 26, opacity: 0 },
        {
          y: 0,
          opacity: 1,
          duration: 0.6,
          stagger: 0.045,
          delay: 0.14,
          ease: "power3.out",
        }
      );
    }, mobileOverlayRef);

    return () => ctx.revert();
  }, [mobileMenuOpen]);

  const overDarkHero = isStoreHome && !scrolled && !mobileMenuOpen;

  const isActive = (href: string) => {
    if (href.includes("?")) return false;
    return pathname === href || (href !== "/store" && pathname?.startsWith(`${href}/`));
  };

  const renderDesktopLink = (link: { href: string; label: string }) => {
    const active = isActive(link.href);
    return (
      <Link
        key={link.href}
        href={link.href}
        className={`relative sf-mono text-[11px] uppercase tracking-[0.2em] pb-1 transition-colors after:content-[''] after:absolute after:left-0 after:bottom-0 after:h-px after:w-full after:origin-left after:transition-transform after:duration-300 ${
          overDarkHero ? "after:bg-white" : "after:bg-black"
        } ${
          active
            ? `${overDarkHero ? "text-white" : "text-black font-medium"} after:scale-x-100`
            : `${
                overDarkHero
                  ? "text-white/75 hover:text-white"
                  : "text-neutral-600 hover:text-black"
              } after:scale-x-0 hover:after:scale-x-100`
        }`}
      >
        {link.label}
      </Link>
    );
  };

  return (
    <>
      <div
        ref={headerWrapperRef}
        className={`${
          isStoreHome ? "fixed top-0 inset-x-0" : "sticky top-0"
        } z-40`}
      >
        <MarketingAnnouncementBar announcement={announcement} />
        <header
          className={`relative transition-colors duration-300 border-b ${
            overDarkHero
              ? "bg-transparent border-transparent md:bg-black/25 md:backdrop-blur-sm text-white md:border-white/15"
              : "bg-white/95 backdrop-blur-md text-black border-black/12"
          }`}
        >
        <div className="max-w-[1440px] mx-auto px-5 sm:px-8 h-16 sm:h-20 flex items-center justify-between lg:grid lg:grid-cols-3">
          {/* Desktop Left Discovery Links */}
          <div className="hidden lg:flex lg:order-1 items-center justify-start gap-6">
            <nav
              aria-label="Primary storefront links"
              className="flex items-center gap-7"
            >
              {LEFT_LINKS.map(renderDesktopLink)}
            </nav>
          </div>

          {/* Left on Mobile / Center on Desktop: Pure Monochrome Brand Lockup */}
          <div className="order-1 lg:order-2 flex items-center justify-start lg:justify-center">
            <Link
              href="/store"
              data-cursor="EXPLORE"
              aria-label="Avencia Maison Home"
              className="inline-flex items-center justify-center py-1 transition-transform duration-300 hover:scale-[1.03]"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/logo/avencia-lockup-dark.png"
                alt="Avencia Luxury"
                className={`h-7 sm:h-9 w-auto object-contain transition-all duration-300 ${
                  overDarkHero ? "brightness-0 invert" : "brightness-0"
                }`}
              />
            </Link>
          </div>

          {/* Right Zone: Utility Links, Search, Account, Bag & Mobile Menu */}
          <div className="order-2 lg:order-3 flex items-center justify-end gap-0.5 sm:gap-5">
            <nav
              aria-label="Secondary storefront links"
              className="hidden lg:flex items-center gap-7 mr-1"
            >
              {RIGHT_LINKS.map(renderDesktopLink)}
            </nav>

            <Link
              href="/shop"
              aria-label="Search fragrances"
              className={`inline-flex min-w-[44px] min-h-[44px] items-center justify-center transition-opacity hover:opacity-65 ${
                overDarkHero ? "text-white" : "text-black"
              }`}
            >
              <Search className="w-[18px] h-[18px] sm:w-4 sm:h-4" />
            </Link>

            <Link
              href="/account"
              aria-label="Customer account"
              className={`hidden sm:inline-flex min-w-[44px] min-h-[44px] items-center justify-center transition-opacity hover:opacity-65 ${
                overDarkHero ? "text-white" : "text-black"
              }`}
            >
              <User className="w-4 h-4" />
            </Link>

            <button
              type="button"
              onClick={openDrawer}
              data-cursor="VIEW"
              aria-label={`Open shopping bag (${totalItems} items)`}
              className={`relative inline-flex items-center justify-center sm:gap-2 min-w-[44px] min-h-[44px] sm:min-w-0 sm:min-h-0 sm:border sm:px-3 sm:py-1.5 sf-mono text-[11px] uppercase tracking-[0.18em] transition-colors ${
                overDarkHero
                  ? "text-white sm:border-white/35 sm:bg-white/10 sm:hover:bg-white sm:hover:text-black"
                  : "text-black sm:border-black sm:bg-black sm:text-white sm:hover:bg-neutral-800"
              }`}
            >
              <ShoppingBag className="w-[18px] h-[18px] sm:w-3.5 sm:h-3.5" />
              <span className="hidden sm:inline">Bag</span>
              <span
                ref={bagBadgeRef}
                className={`inline-flex items-center justify-center rounded-full sm:rounded-none absolute top-1.5 right-1 sm:static min-w-[16px] h-[16px] sm:min-w-[18px] sm:h-[18px] px-1 text-[9px] sm:text-[10px] font-medium will-change-transform ${
                  overDarkHero
                    ? "bg-white text-black"
                    : "bg-black text-white sm:bg-white sm:text-black"
                }`}
              >
                {totalItems}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label={mobileMenuOpen ? "Close menu" : "Open menu"}
              aria-expanded={mobileMenuOpen}
              className={`lg:hidden inline-flex items-center justify-center min-w-[44px] min-h-[44px] -mr-1.5 transition-opacity hover:opacity-70 ${
                overDarkHero ? "text-white" : "text-black"
              }`}
            >
              {mobileMenuOpen ? (
                <X className="w-5 h-5" />
              ) : (
                <span className="flex flex-col items-end gap-[5px]" aria-hidden="true">
                  <span className="block w-5 h-[1.5px] bg-current" />
                  <span className="block w-3.5 h-[1.5px] bg-current" />
                </span>
              )}
            </button>
          </div>
        </div>
        </header>
      </div>

      {/* Full-Screen Obsidian Mobile Navigation Takeover */}
      {mobileMenuOpen && (
        <div
          ref={mobileOverlayRef}
          role="dialog"
          aria-modal="true"
          aria-label="Mobile navigation"
          tabIndex={-1}
          data-lenis-prevent
          className="fixed inset-0 z-50 bg-black text-white flex flex-col justify-between px-6 py-6 lg:hidden overflow-y-auto"
        >
          <div className="flex items-center justify-between border-b border-white/15 pb-4">
            <span className="sf-mono text-[10px] uppercase tracking-[0.26em] text-neutral-400">
              Maison Navigation
            </span>
            <button
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              aria-label="Close navigation"
              className="inline-flex items-center gap-1.5 sf-mono text-[11px] uppercase tracking-[0.2em] border border-white/25 px-3.5 min-h-[44px] text-white"
            >
              <X className="w-3.5 h-3.5" />
              <span>Close</span>
            </button>
          </div>

          <nav className="py-8 flex-1 flex flex-col justify-center divide-y divide-white/10">
            {MOBILE_LINKS.map((item) => {
              const active = isActive(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  data-mobile-link
                  onClick={() => setMobileMenuOpen(false)}
                  className="group flex items-baseline justify-between py-3.5"
                >
                  <span className="flex items-baseline gap-4">
                    <span className="sf-mono text-[11px] text-neutral-400">
                      {item.code}
                    </span>
                    <span
                      className={`sf-serif text-3xl sm:text-4xl tracking-tight transition-transform duration-300 group-hover:translate-x-2 ${
                        active ? "italic text-white" : "text-white/85"
                      }`}
                    >
                      {item.label}
                    </span>
                  </span>
                  <ArrowUpRight className="w-4 h-4 text-neutral-400 group-hover:text-white transition-colors" />
                </Link>
              );
            })}
          </nav>

          <div className="border-t border-white/15 pt-5 flex items-center justify-between gap-4">
            <Link
              href="/connect"
              onClick={() => setMobileMenuOpen(false)}
              className="sf-mono text-[10px] uppercase tracking-[0.22em] text-neutral-400 hover:text-white underline underline-offset-4"
            >
              Digital Contact Card
            </Link>
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                openDrawer();
              }}
              className="sf-mono text-[11px] uppercase tracking-[0.2em] bg-white text-black px-4 py-2"
            >
              Bag [{totalItems}]
            </button>
          </div>
        </div>
      )}
    </>
  );
}
