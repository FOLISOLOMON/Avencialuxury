import React from "react";
import { AccountClient } from "@/components/storefront/AccountClient";
import { ScrollReveal } from "@/components/storefront/motion/ScrollReveal";

export const metadata = {
  title: "Customer Account",
  description:
    "Optional Avencia Luxury customer account for viewing order requests, purchase history, and scent preferences.",
  robots: { index: false, follow: false },
};

export default function AccountPage() {
  return (
    <div className="bg-white text-black max-w-[1440px] mx-auto px-4 sm:px-8 py-10 sm:py-16 space-y-10">
      <ScrollReveal className="space-y-2 border-b border-black pb-6">
        <span className="sf-mono text-[10px] uppercase tracking-[0.26em] text-neutral-500 block">
          Personal Profile
        </span>
        <h1 className="sf-serif text-5xl sm:text-6xl font-normal text-black leading-[0.95]">
          Your Avencia Account
        </h1>
      </ScrollReveal>

      <AccountClient />
    </div>
  );
}
