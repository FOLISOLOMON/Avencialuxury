import React from "react";
import Link from "next/link";
import { MessageCircle, Phone, Download, Sparkles } from "lucide-react";
import { AVENCIA_CONNECT_CONFIG } from "@/lib/connect/config";
import {
  buildGeneralConciergeWhatsAppUrl,
  getAllStorefrontPhoneLines,
} from "@/lib/storefront/whatsapp";

export const metadata = {
  title: "Concierge & Contact",
  description: "Connect directly with Avencia Luxury via WhatsApp, phone, or save our digital contact card.",
};

export default function ContactPage() {
  const lines = getAllStorefrontPhoneLines();

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-12 sm:py-16 space-y-10">
      <div className="space-y-2 border-b border-[#451E2D]/12 pb-6">
        <span className="text-[10px] uppercase tracking-[0.24em] text-[#451E2D]/60">
          Personal Assistance
        </span>
        <h1
          className="text-4xl sm:text-5xl text-[#451E2D]"
          style={{ fontFamily: "var(--font-cormorant), serif" }}
        >
          Avencia Fragrance Concierge
        </h1>
        <p className="text-sm text-[#451E2D]/70 max-w-2xl">
          Speak directly with Avencia for fragrance advice, bottle availability checks, gifting
          requests, or delivery coordination.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {lines.map((line) => (
          <div
            key={line.id}
            className="rounded-3xl border border-[#451E2D]/15 bg-[#FAF6EE] p-7 space-y-5"
          >
            <div>
              <span className="text-[10px] uppercase tracking-[0.22em] text-[#451E2D]/55">
                {line.label}
              </span>
              <div
                className="text-3xl text-[#451E2D] mt-1"
                style={{ fontFamily: "var(--font-cormorant), serif" }}
              >
                {line.localNumber}
              </div>
            </div>

            <div className="flex flex-wrap gap-3">
              <a
                href={line.whatsAppHref}
                target="_blank"
                rel="noopener noreferrer"
                className="flex-1 h-11 px-5 rounded-full bg-[#451E2D] text-[#F3EBDD] hover:bg-[#321420] text-xs uppercase tracking-[0.16em] inline-flex items-center justify-center gap-2 transition-colors"
              >
                <MessageCircle className="w-3.5 h-3.5" />
                <span>WhatsApp</span>
              </a>
              <a
                href={line.telHref}
                className="h-11 px-5 rounded-full border border-[#451E2D]/25 text-[#451E2D] hover:bg-[#451E2D]/8 text-xs uppercase tracking-[0.16em] inline-flex items-center justify-center gap-2 transition-colors"
              >
                <Phone className="w-3.5 h-3.5" />
                <span>Call</span>
              </a>
            </div>
          </div>
        ))}
      </div>

      <div className="rounded-3xl bg-[#451E2D] text-[#F3EBDD] p-8 sm:p-10 grid grid-cols-1 md:grid-cols-2 gap-6 items-center">
        <div className="space-y-2">
          <span className="text-[10px] uppercase tracking-[0.24em] text-[#F3EBDD]/65">
            Quick Concierge Topics
          </span>
          <h2
            className="text-3xl"
            style={{ fontFamily: "var(--font-cormorant), serif" }}
          >
            {AVENCIA_CONNECT_CONFIG.tagline}
          </h2>
          <p className="text-xs text-[#F3EBDD]/75 leading-relaxed">
            Choose a topic to open WhatsApp with a pre-filled note, or save Avencia directly to
            your phone contacts.
          </p>
        </div>

        <div className="flex flex-wrap gap-2.5">
          <a
            href={buildGeneralConciergeWhatsAppUrl("Could you recommend a perfume for gifting?")}
            target="_blank"
            rel="noopener noreferrer"
            className="px-4 py-2.5 rounded-full bg-[#F3EBDD]/15 hover:bg-[#F3EBDD] hover:text-[#451E2D] text-xs transition-colors"
          >
            Gifting Advice
          </a>
          <a
            href={buildGeneralConciergeWhatsAppUrl("Could you share delivery options and timelines?")}
            target="_blank"
            rel="noopener noreferrer"
            className="px-4 py-2.5 rounded-full bg-[#F3EBDD]/15 hover:bg-[#F3EBDD] hover:text-[#451E2D] text-xs transition-colors"
          >
            Delivery Enquiry
          </a>
          <Link
            href="/fragrance-finder"
            className="px-4 py-2.5 rounded-full bg-[#F3EBDD]/15 hover:bg-[#F3EBDD] hover:text-[#451E2D] text-xs inline-flex items-center gap-1.5 transition-colors"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Fragrance Finder</span>
          </Link>
          <a
            href="/connect/vcard"
            className="px-4 py-2.5 rounded-full border border-[#F3EBDD]/35 hover:bg-[#F3EBDD] hover:text-[#451E2D] text-xs inline-flex items-center gap-1.5 transition-colors"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Save Contact Card</span>
          </a>
        </div>
      </div>
    </div>
  );
}
