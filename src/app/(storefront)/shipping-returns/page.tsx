import React from "react";
import Link from "next/link";
import type { Metadata } from "next";
import { Clock, MapPin, ShieldCheck, Truck } from "lucide-react";
import { getStorefrontBaseUrl } from "@/lib/storefront/urls";
import { buildGeneralConciergeWhatsAppUrl } from "@/lib/storefront/whatsapp";

export const metadata: Metadata = {
  title: "Delivery & Returns",
  description:
    "Accra-only fragrance delivery schedule, accepted payment methods (MTN MoMo, Telecel Cash, Bank Transfer, Cash on Delivery), and 48-hour sealed-bottle return policy.",
  alternates: {
    canonical: `${getStorefrontBaseUrl()}/shipping-returns`,
  },
};

export default function ShippingReturnsPage() {
  const whatsAppHref = buildGeneralConciergeWhatsAppUrl(
    "Hello Avencia, I have a question about Accra delivery or returns."
  );

  return (
    <div className="bg-white text-black">
      <section className="relative overflow-hidden bg-black text-white border-b border-white/15">
        <div aria-hidden="true" className="absolute inset-0 sf-grain" />
        <div className="relative z-10 max-w-[1440px] mx-auto px-4 sm:px-8 py-14 sm:py-20 space-y-3">
          <span className="sf-mono text-[10px] uppercase tracking-[0.26em] text-neutral-400 block">
            Accra Boutique Fulfillment
          </span>
          <h1 className="sf-serif text-4xl sm:text-6xl font-normal text-white leading-[0.98]">
            Delivery &amp; Returns
          </h1>
          <p className="text-sm text-neutral-400 max-w-2xl leading-relaxed">
            Personal stock verification, dedicated Accra courier coordination,
            flexible local payment options, and clear inspection standards.
          </p>
        </div>
      </section>

      <div className="max-w-[1440px] mx-auto px-4 sm:px-8 py-12 sm:py-16 space-y-12">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 border border-black/15">
          <div className="p-6 border-b md:border-b-0 md:border-r border-black/15 space-y-2">
            <MapPin className="w-4 h-4 text-black" />
            <div className="sf-mono text-[10px] uppercase tracking-[0.2em] text-neutral-500">
              Delivery Coverage
            </div>
            <div className="sf-serif text-2xl text-black">Accra Only</div>
            <p className="text-xs text-neutral-600 leading-relaxed">
              Doorstep courier dispatch across Greater Accra neighborhoods after
              order confirmation.
            </p>
          </div>
          <div className="p-6 border-b lg:border-b-0 lg:border-r border-black/15 space-y-2">
            <Clock className="w-4 h-4 text-black" />
            <div className="sf-mono text-[10px] uppercase tracking-[0.2em] text-neutral-500">
              Concierge Hours
            </div>
            <div className="sf-serif text-2xl text-black">
              Mon–Sun · 8am–7pm
            </div>
            <p className="text-xs text-neutral-600 leading-relaxed">
              All times GMT. Order requests submitted outside hours are
              confirmed first thing the next morning.
            </p>
          </div>
          <div className="p-6 border-b md:border-b-0 md:border-r border-black/15 space-y-2">
            <Truck className="w-4 h-4 text-black" />
            <div className="sf-mono text-[10px] uppercase tracking-[0.2em] text-neutral-500">
              Payment Options
            </div>
            <div className="sf-serif text-2xl text-black">4 Local Methods</div>
            <p className="text-xs text-neutral-600 leading-relaxed">
              MTN MoMo, Telecel Cash, Bank Transfer, or Cash on Delivery upon
              rider arrival.
            </p>
          </div>
          <div className="p-6 space-y-2">
            <ShieldCheck className="w-4 h-4 text-black" />
            <div className="sf-mono text-[10px] uppercase tracking-[0.2em] text-neutral-500">
              Return Window
            </div>
            <div className="sf-serif text-2xl text-black">48 Hours</div>
            <p className="text-xs text-neutral-600 leading-relaxed">
              Applies strictly to unopened, factory-sealed bottles or items
              damaged on delivery.
            </p>
          </div>
        </div>

        <div className="max-w-3xl space-y-10 text-sm text-neutral-700 leading-relaxed">
          <section className="space-y-3 border-b border-black/15 pb-8">
            <h2 className="sf-serif text-2xl text-black">
              How Order Confirmation &amp; Dispatch Works
            </h2>
            <ol className="list-decimal pl-5 space-y-2 text-neutral-600">
              <li>
                Submit your cart as an Order Request without entering card
                details online.
              </li>
              <li>
                Our concierge verifies physical stock at our Accra boutique and
                contacts you on WhatsApp or phone (Mon–Sun, 8:00 AM – 7:00 PM
                GMT) to confirm your total and delivery rider fee.
              </li>
              <li>
                Choose MTN MoMo, Telecel Cash, Bank Transfer, or Cash on
                Delivery before your rider sets off.
              </li>
            </ol>
          </section>

          <section className="space-y-3 border-b border-black/15 pb-8">
            <h2 className="sf-serif text-2xl text-black">
              Returns &amp; Exchanges Policy
            </h2>
            <p>
              Due to the personal nature of fine perfumery and hygiene
              standards, only{" "}
              <strong className="text-black">
                unopened, sealed bottles in original packaging
              </strong>{" "}
              or{" "}
              <strong className="text-black">
                bottles verified as damaged in transit
              </strong>{" "}
              are eligible for return or exchange within{" "}
              <strong className="text-black">48 hours of delivery</strong>.
            </p>
            <p className="text-neutral-600">
              Opened, sprayed, or unsealed fragrances cannot be returned or
              exchanged. If your bottle arrives damaged or incorrect, photograph
              the outer parcel and bottle seal immediately and reach our
              concierge via WhatsApp within 48 hours so we can inspect and
              resolve it promptly.
            </p>
          </section>

          <div className="flex flex-wrap gap-3">
            <a
              href={whatsAppHref}
              target="_blank"
              rel="noopener noreferrer"
              className="sf-btn-ink sf-btn-ink-neutral h-11 px-6 bg-black text-white sf-mono text-[10px] uppercase tracking-[0.2em] inline-flex items-center justify-center transition-colors"
            >
              Message Accra Concierge
            </a>
            <Link
              href="/shop"
              className="h-11 px-6 border border-black/30 hover:border-black text-black sf-mono text-[10px] uppercase tracking-[0.2em] inline-flex items-center justify-center transition-colors"
            >
              Explore All Perfumes
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
