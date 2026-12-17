import React from "react";
import { CartPageClient } from "@/components/storefront/CartPageClient";
import { OrderStepBar } from "@/components/storefront/OrderStepBar";
import { ScrollReveal } from "@/components/storefront/motion/ScrollReveal";

export const metadata = {
  title: "Shopping Bag",
  description:
    "Review your selected Avencia fragrances before submitting an order request.",
  robots: { index: false, follow: false },
};

export default function CartPage() {
  return (
    <div className="bg-white text-black max-w-[1440px] mx-auto px-4 sm:px-8 py-10 sm:py-14 space-y-10">
      <OrderStepBar activeStep={1} />

      <ScrollReveal className="space-y-2 border-b border-black pb-6">
        <span className="sf-mono text-[10px] uppercase tracking-[0.26em] text-neutral-500 block">
          Step 01 · Your Selection
        </span>
        <h1 className="sf-serif text-5xl sm:text-6xl font-normal text-black leading-[0.95]">
          Shopping Bag
        </h1>
      </ScrollReveal>

      <CartPageClient />
    </div>
  );
}
