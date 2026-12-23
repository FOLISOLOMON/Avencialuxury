import React from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { getStorefrontBaseUrl } from "@/lib/storefront/urls";
import {
  ArrowUpRight,
  Download,
  MessageCircle,
  Phone,
  Sparkles,
} from "lucide-react";
import { AVENCIA_CONNECT_CONFIG } from "@/lib/connect/config";
import {
  buildGeneralConciergeWhatsAppUrl,
  getAllStorefrontPhoneLines,
} from "@/lib/storefront/whatsapp";
import { ScentMistCanvas } from "@/components/storefront/motion/ScentMistCanvas";
import { SplitHeading } from "@/components/storefront/motion/SplitHeading";

export const metadata: Metadata = {
  title: "Concierge & Contact",
  description:
    "Connect directly with Avencia Luxury via WhatsApp, phone, or save our digital contact card.",
  alternates: {
    canonical: `${getStorefrontBaseUrl()}/contact`,
  },
};

export default function ContactPage() {
  const lines = getAllStorefrontPhoneLines();

  return (
    <div className="bg-white text-black">
      {/* Obsidian Concierge Masthead */}
      <section className="relative overflow-hidden bg-black text-white border-b border-white/15">
        <div aria-hidden="true" className="absolute inset-0 sf-grain" />
        <ScentMistCanvas density={16} className="absolute inset-0 z-[1]" />

        <div className="relative z-10 max-w-[1440px] mx-auto px-4 sm:px-8 py-14 sm:py-20 space-y-3">
          <span className="sf-mono text-[10px] uppercase tracking-[0.26em] text-neutral-400 block">
            Personal Assistance · Accra
          </span>
          <SplitHeading
            text="Avencia Fragrance Concierge"
            as="h1"
            immediate
            className="sf-serif text-5xl sm:text-7xl font-normal text-white leading-[0.95]"
          />
          <p className="text-sm text-neutral-400 max-w-2xl leading-relaxed">
            Speak directly with Avencia for fragrance advice, bottle
            availability checks, bespoke gifting requests, or delivery
            coordination.
          </p>
        </div>
      </section>

      <div className="max-w-[1440px] mx-auto px-4 sm:px-8 py-12 sm:py-16 space-y-12">
        {/* Architectural Hotline Frames */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {lines.map((line, idx) => (
            <div
              key={line.id}
              className="border border-black bg-white p-7 sm:p-9 space-y-6"
            >
              <div className="flex items-start justify-between gap-4">
                <div>
                  <span className="sf-mono text-[10px] uppercase tracking-[0.22em] text-neutral-500">
                    0{idx + 1} · {line.label}
                  </span>
                  <div className="sf-serif text-4xl sm:text-5xl text-black mt-2 tabular-nums">
                    {line.localNumber}
                  </div>
                </div>
                <span className="sf-mono text-[9px] uppercase tracking-[0.2em] border border-black/25 px-2.5 py-1">
                  Direct
                </span>
              </div>

              <div className="flex flex-col sm:flex-row gap-3">
                <a
                  href={line.whatsAppHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="sf-btn-ink sf-btn-ink-neutral w-full sm:w-auto sm:flex-1 h-12 min-h-[48px] px-5 py-3 bg-black text-white sf-mono text-[11px] uppercase tracking-[0.18em] font-medium inline-flex items-center justify-center gap-2 transition-colors"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  <span>WhatsApp</span>
                </a>
                <a
                  href={line.telHref}
                  className="sf-btn-ink sf-btn-ink-dark w-full sm:w-auto h-12 min-h-[48px] px-6 py-3 border border-black/30 text-black sf-mono text-[11px] uppercase tracking-[0.18em] font-medium inline-flex items-center justify-center gap-2 transition-colors"
                >
                  <Phone className="w-3.5 h-3.5" />
                  <span>Call</span>
                </a>
              </div>
            </div>
          ))}
        </div>

        {/* Quick Concierge Topic Matrix */}
        <div className="bg-[#0A0A0A] text-white border border-black p-8 sm:p-12 space-y-8">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-white/15 pb-6">
            <div className="space-y-2">
              <span className="sf-mono text-[10px] uppercase tracking-[0.24em] text-neutral-400 block">
                Quick Concierge Topics
              </span>
              <h2 className="sf-serif text-3xl sm:text-4xl text-white">
                {AVENCIA_CONNECT_CONFIG.tagline}
              </h2>
            </div>
            <p className="text-xs text-neutral-400 max-w-sm leading-relaxed">
              Select a topic below to open WhatsApp with a pre-filled note, or
              save Avencia directly to your phone contacts.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <a
              href={buildGeneralConciergeWhatsAppUrl(
                "Could you recommend a perfume for gifting?"
              )}
              target="_blank"
              rel="noopener noreferrer"
              className="sf-btn-ink sf-btn-ink-light p-4 border border-white/25 sf-mono text-[11px] uppercase tracking-[0.16em] flex items-center justify-between transition-colors"
            >
              <span>Gifting Advice</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </a>

            <a
              href={buildGeneralConciergeWhatsAppUrl(
                "Could you share delivery options and timelines?"
              )}
              target="_blank"
              rel="noopener noreferrer"
              className="sf-btn-ink sf-btn-ink-light p-4 border border-white/25 sf-mono text-[11px] uppercase tracking-[0.16em] flex items-center justify-between transition-colors"
            >
              <span>Delivery Enquiry</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </a>

            <Link
              href="/fragrance-finder"
              className="sf-btn-ink sf-btn-ink-light p-4 border border-white/25 sf-mono text-[11px] uppercase tracking-[0.16em] flex items-center justify-between transition-colors"
            >
              <span className="inline-flex items-center gap-2">
                <Sparkles className="w-3.5 h-3.5" />
                <span>Fragrance Finder</span>
              </span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </Link>

            <a
              href="/connect/vcard"
              className="p-4 bg-white text-black hover:bg-neutral-200 sf-mono text-[11px] uppercase tracking-[0.16em] font-medium flex items-center justify-between transition-colors"
            >
              <span className="inline-flex items-center gap-2">
                <Download className="w-3.5 h-3.5" />
                <span>Save Contact (.vcf)</span>
              </span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}
