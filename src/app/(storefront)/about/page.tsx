import React from "react";
import Link from "next/link";
import type { Metadata } from "next";
import { ArrowRight, Sparkles } from "lucide-react";
import { getStorefrontBaseUrl } from "@/lib/storefront/urls";

export const metadata: Metadata = {
  title: "Our House",
  description:
    "Discover Avencia Luxury Fragrances in Accra — curated authentic Eau de Parfum, niche Extraits, and personal concierge fragrance advisory.",
  alternates: {
    canonical: `${getStorefrontBaseUrl()}/about`,
  },
};

export default function AboutPage() {
  return (
    <div className="bg-white text-black">
      <section className="relative overflow-hidden bg-black text-white border-b border-white/15">
        <div aria-hidden="true" className="absolute inset-0 sf-grain" />
        <div className="relative z-10 max-w-[1440px] mx-auto px-4 sm:px-8 py-14 sm:py-24 space-y-4">
          <span className="sf-mono text-[10px] uppercase tracking-[0.26em] text-neutral-400 block">
            Accra · Fine Perfumery House
          </span>
          <h1 className="sf-serif text-4xl sm:text-7xl font-normal text-white leading-[0.95] max-w-3xl">
            A Scent Worth Remembering.
          </h1>
          <p className="text-sm sm:text-base text-neutral-400 max-w-2xl leading-relaxed">
            Avencia Luxury Fragrances is an Accra-based perfumery dedicated to
            authentic designer icons, modern Arabian compositions, and long-wear
            Extraits tailored for West African warmth and evening occasions.
          </p>
        </div>
      </section>

      <div className="max-w-[1440px] mx-auto px-4 sm:px-8 py-12 sm:py-20 space-y-14">
        <div className="grid grid-cols-1 md:grid-cols-3 border border-black/15">
          <div className="p-8 border-b md:border-b-0 md:border-r border-black/15 space-y-3">
            <div className="sf-mono text-[10px] uppercase tracking-[0.22em] text-neutral-500">
              01 · Authenticity
            </div>
            <h2 className="sf-serif text-2xl text-black">
              Verified Provenance
            </h2>
            <p className="text-sm text-neutral-600 leading-relaxed">
              Every bottle stocked in our Accra boutique is inspected and backed
              by transparent batch verification before dispatch.
            </p>
          </div>

          <div className="p-8 border-b md:border-b-0 md:border-r border-black/15 space-y-3">
            <div className="sf-mono text-[10px] uppercase tracking-[0.22em] text-neutral-500">
              02 · Longevity
            </div>
            <h2 className="sf-serif text-2xl text-black">
              Curated for Our Climate
            </h2>
            <p className="text-sm text-neutral-600 leading-relaxed">
              From crisp daytime citrus and clean musks to resinous oud, amber,
              and gourmand vanillas that project beautifully into the night.
            </p>
          </div>

          <div className="p-8 space-y-3">
            <div className="sf-mono text-[10px] uppercase tracking-[0.22em] text-neutral-500">
              03 · Concierge
            </div>
            <h2 className="sf-serif text-2xl text-black">
              Personal Selection
            </h2>
            <p className="text-sm text-neutral-600 leading-relaxed">
              Open seven days a week (Mon–Sun, 8:00 AM – 7:00 PM GMT) for
              scent pairing, gifting consultations, and Accra-wide delivery.
            </p>
          </div>
        </div>

        <div className="border border-black bg-[#FDFCFA] p-8 sm:p-12 flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="space-y-2 max-w-xl">
            <span className="inline-flex items-center gap-1.5 sf-mono text-[10px] uppercase tracking-[0.22em] text-neutral-500">
              <Sparkles className="w-3.5 h-3.5 text-black" />
              <span>Find Your Signature</span>
            </span>
            <h2 className="sf-serif text-3xl text-black">
              Explore Live Boutique Stock
            </h2>
            <p className="text-sm text-neutral-600 leading-relaxed">
              Browse every perfume with clear gender profile, concentration,
              longevity, and live availability in Accra.
            </p>
          </div>
          <div className="flex flex-wrap gap-3">
            <Link
              href="/shop"
              className="sf-btn-ink sf-btn-ink-neutral h-11 px-6 bg-black text-white sf-mono text-[10px] uppercase tracking-[0.2em] inline-flex items-center gap-2 transition-colors"
            >
              <span>Shop Catalog</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
            <Link
              href="/fragrance-finder"
              className="h-11 px-6 border border-black/30 hover:border-black text-black sf-mono text-[10px] uppercase tracking-[0.2em] inline-flex items-center justify-center transition-colors"
            >
              Fragrance Finder
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
