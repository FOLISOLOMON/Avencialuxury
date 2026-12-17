import React from "react";
import Link from "next/link";
import type { Metadata } from "next";
import { getStorefrontBaseUrl } from "@/lib/storefront/urls";

export const metadata: Metadata = {
  title: "Terms of Service",
  description:
    "Terms governing order requests, stock confirmation, accepted Ghana payment methods, and Accra delivery at Avencia Luxury Fragrances.",
  alternates: {
    canonical: `${getStorefrontBaseUrl()}/terms`,
  },
};

export default function TermsPage() {
  return (
    <div className="bg-white text-black">
      <section className="relative overflow-hidden bg-black text-white border-b border-white/15">
        <div aria-hidden="true" className="absolute inset-0 sf-grain" />
        <div className="relative z-10 max-w-[1440px] mx-auto px-4 sm:px-8 py-14 sm:py-20 space-y-3">
          <span className="sf-mono text-[10px] uppercase tracking-[0.26em] text-neutral-400 block">
            Client Care &amp; Governance · Last Updated December 2026
          </span>
          <h1 className="sf-serif text-4xl sm:text-6xl font-normal text-white leading-[0.98]">
            Terms of Service
          </h1>
          <p className="text-sm text-neutral-400 max-w-2xl leading-relaxed">
            Clear terms governing online order requests, manual stock
            confirmation, accepted payment methods, and delivery across Accra.
          </p>
        </div>
      </section>

      <div className="max-w-[1440px] mx-auto px-4 sm:px-8 py-12 sm:py-16">
        <div className="max-w-3xl space-y-10 text-sm text-neutral-700 leading-relaxed">
          <section className="space-y-3 border-b border-black/15 pb-8">
            <h2 className="sf-serif text-2xl text-black">
              1. Order Requests &amp; Stock Confirmation
            </h2>
            <p>
              Submitting checkout on the Avencia storefront places a formal{" "}
              <strong className="text-black">order request</strong>. It does not
              automatically charge your card or wallet. Our team inspects active
              boutique inventory in Accra, confirms availability, and shares
              final delivery timing and payment details before fulfillment.
            </p>
          </section>

          <section className="space-y-3 border-b border-black/15 pb-8">
            <h2 className="sf-serif text-2xl text-black">
              2. Pricing, Promotions &amp; Availability
            </h2>
            <p>
              Prices are stated in Ghana Cedis (GH₵) and reflect current boutique
              pricing at the time of submission. Promotional banners and curated
              highlights showcase current offers or collections; final confirmed
              totals appear on your official boutique order summary. Inventory
              quantities may change rapidly due to concurrent in-boutique sales.
            </p>
          </section>

          <section className="space-y-3 border-b border-black/15 pb-8">
            <h2 className="sf-serif text-2xl text-black">
              3. Accepted Payment Methods
            </h2>
            <p>
              Once your order request is confirmed by Avencia concierge (Mon–Sun,
              8:00 AM – 7:00 PM GMT), payment may be completed via:
            </p>
            <ul className="list-disc pl-5 space-y-1.5 text-neutral-600">
              <li>MTN Mobile Money (MTN MoMo)</li>
              <li>Telecel Cash</li>
              <li>Bank Transfer</li>
              <li>Cash on Delivery (within Accra)</li>
            </ul>
          </section>

          <section className="space-y-3 border-b border-black/15 pb-8">
            <h2 className="sf-serif text-2xl text-black">
              4. Delivery &amp; Returns
            </h2>
            <p>
              Delivery is currently offered across Accra only. Unopened bottles in
              their original sealed packaging, or items damaged in transit, are
              eligible for review within 48 hours of delivery. Full rules are
              detailed on our{" "}
              <Link href="/shipping-returns" className="text-black underline">
                Delivery &amp; Returns
              </Link>{" "}
              page.
            </p>
          </section>

          <section className="space-y-3 border border-black/15 bg-[#FDFCFA] p-6 sm:p-8">
            <h2 className="sf-serif text-2xl text-black">5. Authenticity</h2>
            <p className="text-neutral-700">
              Avencia Luxury Fragrances supplies 100% authentic designer, niche,
              and Arabian Eau de Parfum, Extrait de Parfum, and body oils sourced
              through vetted suppliers.
            </p>
          </section>
        </div>
      </div>
    </div>
  );
}
