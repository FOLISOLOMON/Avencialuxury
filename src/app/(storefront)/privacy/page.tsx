import React from "react";
import Link from "next/link";
import type { Metadata } from "next";
import { getStorefrontBaseUrl } from "@/lib/storefront/urls";
import { getAllStorefrontPhoneLines } from "@/lib/storefront/whatsapp";

export const metadata: Metadata = {
  title: "Privacy Policy",
  description:
    "How Avencia Luxury Fragrances collects, uses, and protects your order inquiry, delivery, and customer account details in Accra.",
  alternates: {
    canonical: `${getStorefrontBaseUrl()}/privacy`,
  },
};

export default function PrivacyPolicyPage() {
  const primaryLine = getAllStorefrontPhoneLines()[0];

  return (
    <div className="bg-white text-black">
      <section className="relative overflow-hidden bg-black text-white border-b border-white/15">
        <div aria-hidden="true" className="absolute inset-0 sf-grain" />
        <div className="relative z-10 max-w-[1440px] mx-auto px-4 sm:px-8 py-14 sm:py-20 space-y-3">
          <span className="sf-mono text-[10px] uppercase tracking-[0.26em] text-neutral-400 block">
            Client Care &amp; Governance · Last Updated December 2026
          </span>
          <h1 className="sf-serif text-4xl sm:text-6xl font-normal text-white leading-[0.98]">
            Privacy Policy
          </h1>
          <p className="text-sm text-neutral-400 max-w-2xl leading-relaxed">
            Avencia Luxury Fragrances respects your privacy and collects only the
            details necessary to confirm fragrance availability, coordinate Accra
            delivery, and support your boutique purchases.
          </p>
        </div>
      </section>

      <div className="max-w-[1440px] mx-auto px-4 sm:px-8 py-12 sm:py-16">
        <div className="max-w-3xl space-y-10 text-sm text-neutral-700 leading-relaxed">
          <section className="space-y-3 border-b border-black/15 pb-8">
            <h2 className="sf-serif text-2xl text-black">
              1. Information We Collect
            </h2>
            <p>
              When you browse the Avencia storefront, build a bag, submit an
              order request, or create a client account, we may collect:
            </p>
            <ul className="list-disc pl-5 space-y-1.5 text-neutral-600">
              <li>
                Contact details you provide directly, including your name, phone
                number, WhatsApp contact number, and optional email address.
              </li>
              <li>
                Delivery location details and order instructions within Accra.
              </li>
              <li>
                Requested fragrances, quantities, and order-request reference
                records.
              </li>
              <li>
                Optional client account login credentials (your phone number and
                securely hashed password) when you register for order tracking.
              </li>
            </ul>
          </section>

          <section className="space-y-3 border-b border-black/15 pb-8">
            <h2 className="sf-serif text-2xl text-black">
              2. How We Use Your Information
            </h2>
            <ul className="list-disc pl-5 space-y-1.5 text-neutral-600">
              <li>
                Verify real-time bottle stock before payment is arranged.
              </li>
              <li>
                Share payment instructions and dispatch updates via WhatsApp or
                direct phone call during concierge hours (Mon–Sun, 8:00 AM –
                7:00 PM GMT).
              </li>
              <li>
                Maintain accurate boutique sales receipts, return eligibility,
                and customer order status lookups.
              </li>
            </ul>
          </section>

          <section className="space-y-3 border-b border-black/15 pb-8">
            <h2 className="sf-serif text-2xl text-black">
              3. Cookies &amp; Local Storage
            </h2>
            <p>
              We use essential browser storage and HTTP-only session cookies to
              preserve your shopping bag, announcement dismissals, and client
              account authentication. We do not sell customer data or share
              personal contact lists with third-party advertising brokers.
            </p>
          </section>

          <section className="space-y-3 border-b border-black/15 pb-8">
            <h2 className="sf-serif text-2xl text-black">
              4. Data Retention &amp; Your Rights
            </h2>
            <p>
              Order request and receipt records are retained for boutique
              accounting, authenticity verification, and client support. You may
              request correction or removal of your optional storefront account
              information at any time by contacting our concierge.
            </p>
          </section>

          <section className="space-y-4 border border-black/15 bg-[#FDFCFA] p-6 sm:p-8">
            <div className="sf-mono text-[10px] uppercase tracking-[0.2em] text-neutral-500">
              Privacy Enquiries
            </div>
            <p className="text-sm text-neutral-700">
              For questions about your data or an existing order record, contact
              Avencia Luxury Fragrances in Accra on{" "}
              <span className="font-medium text-black">
                {primaryLine?.localNumber}
              </span>{" "}
              (Mon–Sun, 8:00 AM – 7:00 PM GMT) or visit our{" "}
              <Link href="/contact" className="text-black underline">
                Concierge page
              </Link>
              .
            </p>
          </section>
        </div>
      </div>
    </div>
  );
}
