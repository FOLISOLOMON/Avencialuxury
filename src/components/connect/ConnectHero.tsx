import Image from "next/image";
import React from "react";
import { AVENCIA_CONNECT_CONFIG } from "@/lib/connect/config";

export function ConnectHero() {
  return (
    <header className="flex flex-col items-center text-center pt-2 pb-7">
      <div className="relative mb-6">
        <div
          aria-hidden="true"
          className="absolute -inset-6 bg-white/[0.05] blur-2xl pointer-events-none"
        />
        <Image
          src="/logo/avencia-lockup-dark.png"
          alt="Avencia Luxury Fragrances"
          width={2858}
          height={1641}
          priority
          className="relative w-44 sm:w-48 h-auto object-contain select-none brightness-0 invert"
        />
      </div>

      <h1 className="sr-only">
        {AVENCIA_CONNECT_CONFIG.brandName} — {AVENCIA_CONNECT_CONFIG.category}
      </h1>

      <p
        className="text-[10px] sm:text-[11px] font-medium uppercase tracking-[0.28em] text-neutral-400 mb-3"
        style={{ fontFamily: "var(--font-geist-mono), monospace" }}
      >
        {AVENCIA_CONNECT_CONFIG.category}
      </p>

      <p
        className="text-2xl sm:text-[28px] italic font-normal leading-snug text-white tracking-wide"
        style={{ fontFamily: "var(--font-cormorant), Georgia, serif" }}
      >
        {AVENCIA_CONNECT_CONFIG.tagline}
      </p>

      <div
        aria-hidden="true"
        className="mt-7 flex items-center justify-center gap-3 w-full max-w-[220px]"
      >
        <span className="h-px flex-1 bg-gradient-to-r from-transparent to-white/35" />
        <span className="w-1.5 h-1.5 rotate-45 border border-white/60" />
        <span className="h-px flex-1 bg-gradient-to-l from-transparent to-white/35" />
      </div>
    </header>
  );
}
