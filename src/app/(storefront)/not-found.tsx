import React from "react";
import Link from "next/link";
import { ArrowRight, MessageCircle, Sparkles } from "lucide-react";
import { buildGeneralConciergeWhatsAppUrl } from "@/lib/storefront/whatsapp";

export default function StorefrontNotFound() {
  const whatsAppUrl = buildGeneralConciergeWhatsAppUrl(
    "I was looking for a fragrance or page on your storefront that could not be found."
  );

  return (
    <div className="bg-white text-black min-h-[70vh] flex items-center">
      <div className="max-w-[1440px] mx-auto px-4 sm:px-8 py-20 sm:py-28 w-full">
        <div className="max-w-2xl border border-black bg-[#FDFCFA] p-8 sm:p-12 space-y-6">
          <div className="space-y-3">
            <span className="sf-mono text-[10px] uppercase tracking-[0.26em] text-neutral-500 block">
              404 · Page Unavailable
            </span>
            <h1 className="sf-serif text-4xl sm:text-6xl font-normal text-black leading-[0.98]">
              This Scent Page Cannot Be Found
            </h1>
            <p className="text-sm text-neutral-600 leading-relaxed">
              The bottle, collection, or storefront link you requested may have
              moved or is no longer active. Explore our current curated catalog
              or speak directly with our Accra concierge.
            </p>
          </div>

          <div className="flex flex-wrap gap-3 pt-2">
            <Link
              href="/shop"
              className="sf-btn-ink sf-btn-ink-neutral h-11 px-6 bg-black text-white sf-mono text-[10px] uppercase tracking-[0.2em] inline-flex items-center gap-2 transition-colors"
            >
              <span>Browse Fragrance Catalog</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
            <Link
              href="/store"
              className="h-11 px-6 border border-black/30 hover:border-black text-black sf-mono text-[10px] uppercase tracking-[0.2em] inline-flex items-center gap-2 transition-colors"
            >
              <span>Return to Storefront</span>
            </Link>
            <a
              href={whatsAppUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="h-11 px-6 border border-black/20 hover:border-black text-neutral-700 hover:text-black sf-mono text-[10px] uppercase tracking-[0.2em] inline-flex items-center gap-2 transition-colors"
            >
              <MessageCircle className="w-3.5 h-3.5" />
              <span>Message Concierge</span>
            </a>
          </div>

          <div className="pt-4 border-t border-black/10 flex items-center justify-between gap-4 sf-mono text-[10px] uppercase tracking-[0.18em] text-neutral-500">
            <span className="inline-flex items-center gap-1.5">
              <Sparkles className="w-3 h-3 text-black" />
              <span>Avencia Luxury · Accra</span>
            </span>
            <Link href="/fragrance-finder" className="text-black hover:underline">
              Try Fragrance Finder
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
