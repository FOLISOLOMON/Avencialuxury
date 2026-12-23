import React from "react";
import Link from "next/link";
import { ArrowUpRight, MessageCircle, Phone } from "lucide-react";
import { AVENCIA_CONNECT_CONFIG } from "@/lib/connect/config";
import { getConfiguredDiscoveryLinks } from "@/lib/connect/contact";
import {
  buildGeneralConciergeWhatsAppUrl,
  getAllStorefrontPhoneLines,
} from "@/lib/storefront/whatsapp";
import { FooterWatermark } from "./FooterWatermark";

const STANDARD_PILLARS = [
  {
    code: "01",
    title: "Authentic Sourcing",
    detail: "Curated original bottles verified prior to dispatch.",
  },
  {
    code: "02",
    title: "Live Boutique Stock",
    detail: "Real-time availability synchronized directly from Avencia inventory.",
  },
  {
    code: "03",
    title: "Personal Confirmation",
    detail: "Zero blind online payment — we confirm stock & delivery personally first.",
  },
];

export function StorefrontFooter() {
  const lines = getAllStorefrontPhoneLines();
  const discoveryLinks = getConfiguredDiscoveryLinks();
  const whatsappGeneral = buildGeneralConciergeWhatsAppUrl();

  return (
    <footer className="bg-black text-white border-t border-white/15">
      {/* Top 3-Column Avencia Standard Strip */}
      <div className="border-b border-white/15">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-8 grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-white/15">
          {STANDARD_PILLARS.map((pillar) => (
            <div key={pillar.code} className="py-6 md:px-8 first:md:pl-0 last:md:pr-0 space-y-1.5">
              <div className="sf-mono text-[10px] uppercase tracking-[0.24em] text-neutral-500">
                {pillar.code} / Protocol
              </div>
              <div className="sf-serif text-xl text-white tracking-wide">
                {pillar.title}
              </div>
              <p className="text-xs text-neutral-400 leading-relaxed">
                {pillar.detail}
              </p>
            </div>
          ))}
        </div>
      </div>

      {/* Main 12-Column Directory */}
      <div className="max-w-[1440px] mx-auto px-4 sm:px-8 py-14 sm:py-16">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-10 lg:gap-12">
          {/* Brand Column */}
          <div className="md:col-span-5 space-y-5">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/logo/avencia-lockup-dark.png"
              alt="Avencia Luxury"
              className="h-9 w-auto object-contain brightness-0 invert"
            />
            <p className="sf-serif text-2xl italic text-white/90">
              {AVENCIA_CONNECT_CONFIG.tagline}
            </p>
            <p className="text-xs leading-relaxed text-neutral-400 max-w-sm">
              Haute parfumerie presented with bespoke Accra concierge service. Submit an
              order request through the archive or consult directly via WhatsApp.
            </p>
            <div className="pt-1">
              <a
                href={whatsappGeneral}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2.5 px-5 py-3 border border-white/30 bg-white text-black hover:bg-neutral-200 sf-mono text-[11px] uppercase tracking-[0.2em] font-medium transition-colors"
              >
                <MessageCircle className="w-3.5 h-3.5" />
                <span>WhatsApp Concierge</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </a>
            </div>
          </div>

          {/* Boutique Index */}
          <div className="md:col-span-2 space-y-4">
            <h3 className="sf-mono text-[10px] uppercase tracking-[0.26em] text-neutral-500">
              Boutique Index
            </h3>
            <ul className="space-y-2.5 sf-mono text-xs uppercase tracking-[0.14em] text-neutral-300">
              <li>
                <Link href="/store" className="hover:text-white transition-colors">
                  Maison Home
                </Link>
              </li>
              <li>
                <Link href="/shop" className="hover:text-white transition-colors">
                  Shop All
                </Link>
              </li>
              <li>
                <Link href="/shop?department=fragrances" className="hover:text-white transition-colors">
                  Fragrances &amp; Deos
                </Link>
              </li>
              <li>
                <Link href="/shop?department=beauty" className="hover:text-white transition-colors">
                  Lip Gloss &amp; Beauty
                </Link>
              </li>
              <li>
                <Link href="/collections" className="hover:text-white transition-colors">
                  Collections
                </Link>
              </li>
              <li>
                <Link href="/fragrance-finder" className="hover:text-white transition-colors">
                  Fragrance Finder
                </Link>
              </li>
              <li>
                <Link href="/order-status" className="hover:text-white transition-colors">
                  Track Order Request
                </Link>
              </li>
              <li>
                <Link href="/account" className="hover:text-white transition-colors">
                  Customer Account
                </Link>
              </li>
            </ul>
          </div>

          {/* Client Care & Legal */}
          <div className="md:col-span-2 space-y-4">
            <h3 className="sf-mono text-[10px] uppercase tracking-[0.26em] text-neutral-500">
              Client Care
            </h3>
            <ul className="space-y-2.5 sf-mono text-xs uppercase tracking-[0.14em] text-neutral-300">
              <li>
                <Link href="/about" className="hover:text-white transition-colors">
                  Our House
                </Link>
              </li>
              <li>
                <Link href="/shipping-returns" className="hover:text-white transition-colors">
                  Delivery &amp; Returns
                </Link>
              </li>
              <li>
                <Link href="/faq" className="hover:text-white transition-colors">
                  FAQ
                </Link>
              </li>
              <li>
                <Link href="/contact" className="hover:text-white transition-colors">
                  Concierge
                </Link>
              </li>
              <li>
                <Link href="/privacy" className="hover:text-white transition-colors">
                  Privacy Policy
                </Link>
              </li>
              <li>
                <Link href="/terms" className="hover:text-white transition-colors">
                  Terms of Service
                </Link>
              </li>
              {discoveryLinks.instagramUrl && (
                <li>
                  <a
                    href={discoveryLinks.instagramUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="hover:text-white transition-colors inline-flex items-center gap-1"
                  >
                    <span>Instagram</span>
                    <ArrowUpRight className="w-3 h-3" />
                  </a>
                </li>
              )}
            </ul>
          </div>

          {/* Direct Concierge */}
          <div className="md:col-span-4 space-y-4">
            <h3 className="sf-mono text-[10px] uppercase tracking-[0.26em] text-neutral-500">
              Direct Concierge
            </h3>
            <div className="divide-y divide-white/15 border border-white/15 bg-[#0A0A0A]">
              {lines.map((line) => (
                <div
                  key={line.id}
                  className="flex items-center justify-between gap-3 px-4 py-3"
                >
                  <div>
                    <div className="sf-mono text-[10px] uppercase tracking-[0.2em] text-neutral-500">
                      {line.label}
                    </div>
                    <a
                      href={line.telHref}
                      className="sf-mono text-xs text-white hover:underline inline-flex items-center gap-1.5 mt-1"
                    >
                      <Phone className="w-3 h-3 text-neutral-400" />
                      <span>{line.localNumber}</span>
                    </a>
                  </div>
                  <a
                    href={line.whatsAppHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="sf-mono text-[10px] uppercase tracking-[0.18em] px-3 py-1.5 border border-white/25 text-white hover:bg-white hover:text-black transition-colors"
                  >
                    WhatsApp
                  </a>
                </div>
              ))}
            </div>

            <div className="border border-white/15 bg-[#0A0A0A] px-4 py-3 space-y-1.5">
              <div className="sf-mono text-[10px] uppercase tracking-[0.18em] text-neutral-400">
                Mon–Sun · 8:00 AM – 7:00 PM GMT · Accra Delivery Only
              </div>
              <div className="sf-mono text-[10px] uppercase tracking-[0.14em] text-neutral-500">
                MTN MoMo · Telecel Cash · Bank Transfer · Cash on Delivery
              </div>
            </div>

            <Link
              href="/connect"
              className="inline-flex items-center gap-1.5 sf-mono text-[10px] uppercase tracking-[0.22em] text-neutral-400 hover:text-white underline underline-offset-4 pt-1"
            >
              <span>Save Digital Contact Card</span>
              <ArrowUpRight className="w-3 h-3" />
            </Link>
          </div>
        </div>

        {/* Legal / Protocol Bar */}
        <div className="mt-14 pt-6 border-t border-white/15 flex flex-col sm:flex-row items-center justify-between gap-3 sf-mono text-[10px] uppercase tracking-[0.18em] text-neutral-500">
          <div className="flex items-center gap-2.5">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/logo/avencia-mark-dark.png"
              alt=""
              aria-hidden="true"
              className="w-3.5 h-auto brightness-0 invert opacity-75"
            />
            <span>© 2026 Avencia Luxury Fragrances · Accra</span>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-4">
            <Link href="/privacy" className="hover:text-white transition-colors">
              Privacy
            </Link>
            <Link href="/terms" className="hover:text-white transition-colors">
              Terms
            </Link>
            <Link href="/shipping-returns" className="hover:text-white transition-colors">
              48h Sealed Returns
            </Link>
          </div>
        </div>
      </div>

      {/* Monumental Full-Bleed Watermark */}
      <FooterWatermark />
    </footer>
  );
}
