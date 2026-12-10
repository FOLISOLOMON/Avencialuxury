import Image from "next/image";
import React from "react";
import { AVENCIA_CONNECT_CONFIG } from "@/lib/connect/config";

export function ConnectHero() {
  return (
    <header className="flex flex-col items-center text-center pt-2 pb-7">
      <div className="relative mb-6">
        <div
          aria-hidden="true"
          className="absolute -inset-6 rounded-full bg-[#F3EBDD]/[0.06] blur-2xl pointer-events-none"
        />
        <Image
          src="/logo/avencia-lockup-light.png"
          alt="Avencia Luxury Fragrances"
          width={2858}
          height={1641}
          priority
          className="relative w-44 sm:w-48 h-auto object-contain select-none"
        />
      </div>

      <h1 className="sr-only">
        {AVENCIA_CONNECT_CONFIG.brandName} — {AVENCIA_CONNECT_CONFIG.category}
      </h1>

      <p className="text-[10px] sm:text-[11px] font-medium uppercase tracking-[0.28em] text-[#F3EBDD]/80 mb-3">
        {AVENCIA_CONNECT_CONFIG.category}
      </p>

      <p
        className="text-2xl sm:text-[26px] italic font-normal leading-snug text-[#F3EBDD] tracking-wide"
        style={{ fontFamily: "var(--font-cormorant), Georgia, serif" }}
      >
        {AVENCIA_CONNECT_CONFIG.tagline}
      </p>

      <div
        aria-hidden="true"
        className="mt-7 flex items-center justify-center gap-3 w-full max-w-[220px]"
      >
        <span className="h-px flex-1 bg-gradient-to-r from-transparent to-[#F3EBDD]/30" />
        <span className="w-1.5 h-1.5 rotate-45 border border-[#F3EBDD]/45" />
        <span className="h-px flex-1 bg-gradient-to-l from-transparent to-[#F3EBDD]/30" />
      </div>
    </header>
  );
}
