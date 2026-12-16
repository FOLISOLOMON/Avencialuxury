import React from "react";
import { CartPageClient } from "@/components/storefront/CartPageClient";

export const metadata = {
  title: "Shopping Bag",
  description: "Review your selected Avencia fragrances before submitting an order request.",
};

export default function CartPage() {
  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 space-y-8">
      <div className="space-y-2 border-b border-[#451E2D]/12 pb-6">
        <span className="text-[10px] uppercase tracking-[0.24em] text-[#451E2D]/60">
          Your Selection
        </span>
        <h1
          className="text-4xl sm:text-5xl text-[#451E2D]"
          style={{ fontFamily: "var(--font-cormorant), serif" }}
        >
          Shopping Bag
        </h1>
      </div>

      <CartPageClient />
    </div>
  );
}
