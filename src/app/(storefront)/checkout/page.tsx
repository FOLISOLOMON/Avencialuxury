import React from "react";
import { CheckoutClient } from "@/components/storefront/CheckoutClient";
import { OrderStepBar } from "@/components/storefront/OrderStepBar";
import { ScrollReveal } from "@/components/storefront/motion/ScrollReveal";

export const metadata = {
  title: "Order Request Checkout",
  description:
    "Submit an Avencia Luxury order request as a guest or signed-in customer.",
  robots: { index: false, follow: false },
};

export default function CheckoutPage() {
  return (
    <div className="bg-white text-black max-w-[1440px] mx-auto px-4 sm:px-8 py-10 sm:py-14 space-y-10">
      <OrderStepBar activeStep={2} />

      <ScrollReveal className="space-y-2 border-b border-black pb-6">
        <span className="sf-mono text-[10px] uppercase tracking-[0.26em] text-neutral-500 block">
          Step 02 · Request Confirmation
        </span>
        <h1 className="sf-serif text-5xl sm:text-6xl font-normal text-black leading-[0.95]">
          Submit Order Request
        </h1>
      </ScrollReveal>

      <CheckoutClient />
    </div>
  );
}
