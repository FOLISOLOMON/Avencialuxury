import React from "react";
import Link from "next/link";
import { MessageCircle, Phone } from "lucide-react";
import { AVENCIA_CONNECT_CONFIG } from "@/lib/connect/config";
import {
  buildGeneralConciergeWhatsAppUrl,
  getAllStorefrontPhoneLines,
} from "@/lib/storefront/whatsapp";

export function StorefrontFooter() {
  const lines = getAllStorefrontPhoneLines();
  const whatsappGeneral = buildGeneralConciergeWhatsAppUrl();

  return (
    <footer className="bg-[#451E2D] text-[#F3EBDD] border-t border-[#F3EBDD]/10">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-10">
          {/* Brand Column */}
          <div className="md:col-span-5 space-y-4">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/logo/avencia-lockup-light.png"
              alt="Avencia"
              className="h-8 w-auto object-contain"
            />
            <p
              className="text-xl italic text-[#F3EBDD]/90"
              style={{ fontFamily: "var(--font-cormorant), serif" }}
            >
              {AVENCIA_CONNECT_CONFIG.tagline}
            </p>
            <p className="text-xs leading-relaxed text-[#F3EBDD]/70 max-w-sm">
              Curated luxury fragrances presented with personal service. Submit an online order
              request directly through the boutique, or reach our fragrance concierge on WhatsApp.
            </p>
            <div className="pt-2">
              <a
                href={whatsappGeneral}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-full border border-[#F3EBDD]/30 bg-[#F3EBDD]/10 hover:bg-[#F3EBDD] hover:text-[#451E2D] text-xs uppercase tracking-[0.16em] transition-colors"
              >
                <MessageCircle className="w-3.5 h-3.5" />
                <span>WhatsApp Concierge</span>
              </a>
            </div>
          </div>

          {/* Explore Links */}
          <div className="md:col-span-3 space-y-3">
            <h3 className="text-[11px] uppercase tracking-[0.22em] text-[#F3EBDD]/55 font-medium">
              Boutique
            </h3>
            <ul className="space-y-2 text-xs text-[#F3EBDD]/85">
              <li>
                <Link href="/shop" className="hover:text-white transition-colors">
                  All Fragrances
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
                  Track an Order Request
                </Link>
              </li>
              <li>
                <Link href="/account" className="hover:text-white transition-colors">
                  Customer Account
                </Link>
              </li>
            </ul>
          </div>

          {/* Direct Contact */}
          <div className="md:col-span-4 space-y-3">
            <h3 className="text-[11px] uppercase tracking-[0.22em] text-[#F3EBDD]/55 font-medium">
              Direct Concierge
            </h3>
            <div className="space-y-2.5">
              {lines.map((line) => (
                <div
                  key={line.id}
                  className="flex items-center justify-between gap-3 rounded-xl border border-[#F3EBDD]/15 bg-[#361622]/60 px-3.5 py-2.5"
                >
                  <div>
                    <div className="text-[10px] uppercase tracking-[0.18em] text-[#F3EBDD]/55">
                      {line.label}
                    </div>
                    <a
                      href={line.telHref}
                      className="text-xs font-medium text-[#F3EBDD] hover:underline flex items-center gap-1.5 mt-0.5"
                    >
                      <Phone className="w-3 h-3 opacity-70" />
                      <span>{line.localNumber}</span>
                    </a>
                  </div>
                  <a
                    href={line.whatsAppHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-[10px] uppercase tracking-[0.16em] px-2.5 py-1 rounded-full border border-[#F3EBDD]/25 hover:bg-[#F3EBDD] hover:text-[#451E2D] transition-colors"
                  >
                    WhatsApp
                  </a>
                </div>
              ))}
            </div>
            <Link
              href="/connect"
              className="inline-block text-[11px] uppercase tracking-[0.18em] text-[#F3EBDD]/70 hover:text-[#F3EBDD] underline underline-offset-4 pt-1"
            >
              Save Digital Contact Card
            </Link>
          </div>
        </div>

        <div className="mt-12 pt-6 border-t border-[#F3EBDD]/12 flex flex-col sm:flex-row items-center justify-between gap-3 text-[11px] text-[#F3EBDD]/55">
          <div className="flex items-center gap-2">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/logo/avencia-mark-light.png"
              alt=""
              aria-hidden="true"
              className="w-3.5 h-auto opacity-75"
            />
            <span>Avencia Luxury Fragrances</span>
          </div>
          <div>Order requests are confirmed personally by Avencia before payment.</div>
        </div>
      </div>
    </footer>
  );
}
