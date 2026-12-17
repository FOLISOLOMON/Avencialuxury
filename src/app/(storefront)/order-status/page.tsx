import React from "react";
import { OrderStatusClient } from "@/components/storefront/OrderStatusClient";
import { ScrollReveal } from "@/components/storefront/motion/ScrollReveal";

export const metadata = {
  title: "Track Order Request",
  description:
    "Check the confirmation status of your Avencia Luxury order request.",
  robots: { index: false, follow: false },
};

export default async function OrderStatusPage({
  searchParams,
}: {
  searchParams: Promise<{ ref?: string }>;
}) {
  const sp = await searchParams;
  return (
    <div className="bg-white text-black max-w-5xl mx-auto px-4 sm:px-8 py-10 sm:py-16 space-y-10">
      <ScrollReveal className="space-y-2 border-b border-black pb-6">
        <span className="sf-mono text-[10px] uppercase tracking-[0.26em] text-neutral-500 block">
          Order Tracking Console
        </span>
        <h1 className="sf-serif text-5xl sm:text-6xl font-normal text-black leading-[0.95]">
          Order Request Status
        </h1>
        <p className="text-sm text-neutral-600 max-w-xl pt-1">
          Enter your order reference together with the Ghana mobile number used
          during checkout.
        </p>
      </ScrollReveal>

      <OrderStatusClient initialRef={sp.ref || ""} />
    </div>
  );
}
