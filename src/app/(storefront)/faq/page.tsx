import React from "react";
import Link from "next/link";
import type { Metadata } from "next";
import { getStorefrontBaseUrl } from "@/lib/storefront/urls";

export const metadata: Metadata = {
  title: "Frequently Asked Questions",
  description:
    "Answers about bottle authenticity, Accra delivery, order confirmation, payment methods, and scent recommendations at Avencia Luxury.",
  alternates: {
    canonical: `${getStorefrontBaseUrl()}/faq`,
  },
};

const FAQ_ITEMS = [
  {
    question: "Are all Avencia fragrances 100% authentic?",
    answer:
      "Yes. Every bottle we carry—including designer Eau de Parfum, niche Extraits, and luxury Arabian houses—is sourced through vetted distributors and verified for batch authenticity before entering our Accra inventory.",
  },
  {
    question: "Why does checkout submit an Order Request instead of charging my card?",
    answer:
      "Because our boutique inventory moves quickly between walk-in clients and online requests, our concierge confirms exact bottle stock first and locks in your Accra delivery rider window before you pay via MTN MoMo, Telecel Cash, Bank Transfer, or Cash on Delivery.",
  },
  {
    question: "Where do you deliver and what are your operating hours?",
    answer:
      "We currently deliver across Accra only. Our concierge and dispatch desk operates Monday to Sunday, 8:00 AM – 7:00 PM GMT.",
  },
  {
    question: "What payment methods are accepted?",
    answer:
      "We accept MTN MoMo, Telecel Cash, Bank Transfer, and Cash on Delivery within Accra once availability is confirmed.",
  },
  {
    question: "Can I return or exchange a perfume if I change my mind?",
    answer:
      "Unopened, factory-sealed bottles in original packaging (or bottles damaged during transit) may be returned or exchanged within 48 hours of delivery. Opened or sprayed perfumes cannot be returned for hygiene reasons.",
  },
  {
    question: "How does the Fragrance Finder work?",
    answer:
      "Select who the fragrance is for, your preferred scent vibe, occasion, concentration, and budget. Our Fragrance Finder filters live catalog inventory by your exact criteria—or connects you directly to our WhatsApp concierge if no exact bottle matches.",
  },
];

export default function FaqPage() {
  return (
    <div className="bg-white text-black">
      <section className="relative overflow-hidden bg-black text-white border-b border-white/15">
        <div aria-hidden="true" className="absolute inset-0 sf-grain" />
        <div className="relative z-10 max-w-[1440px] mx-auto px-4 sm:px-8 py-14 sm:py-20 space-y-3">
          <span className="sf-mono text-[10px] uppercase tracking-[0.26em] text-neutral-400 block">
            Client Assistance
          </span>
          <h1 className="sf-serif text-4xl sm:text-6xl font-normal text-white leading-[0.98]">
            Frequently Asked Questions
          </h1>
          <p className="text-sm text-neutral-400 max-w-2xl leading-relaxed">
            Everything you need to know about ordering, authenticity, payments,
            and delivery with Avencia Luxury Fragrances.
          </p>
        </div>
      </section>

      <div className="max-w-[1440px] mx-auto px-4 sm:px-8 py-12 sm:py-16 space-y-10">
        <div className="max-w-3xl divide-y divide-black/15 border-y border-black/15">
          {FAQ_ITEMS.map((item, idx) => (
            <div key={item.question} className="py-7 space-y-2.5">
              <div className="sf-mono text-[10px] uppercase tracking-[0.22em] text-neutral-400">
                0{idx + 1}
              </div>
              <h2 className="sf-serif text-2xl text-black font-normal">
                {item.question}
              </h2>
              <p className="text-sm text-neutral-600 leading-relaxed">
                {item.answer}
              </p>
            </div>
          ))}
        </div>

        <div className="flex flex-wrap gap-3">
          <Link
            href="/contact"
            className="sf-btn-ink sf-btn-ink-neutral h-11 px-6 bg-black text-white sf-mono text-[10px] uppercase tracking-[0.2em] inline-flex items-center justify-center transition-colors"
          >
            Contact Concierge
          </Link>
          <Link
            href="/fragrance-finder"
            className="h-11 px-6 border border-black/30 hover:border-black text-black sf-mono text-[10px] uppercase tracking-[0.2em] inline-flex items-center justify-center transition-colors"
          >
            Open Fragrance Finder
          </Link>
        </div>
      </div>
    </div>
  );
}
