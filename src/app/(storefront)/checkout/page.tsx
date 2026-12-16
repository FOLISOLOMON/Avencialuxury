import React from "react";
import { CheckoutClient } from "@/components/storefront/CheckoutClient";

export const metadata = {
  title: "Order Request Checkout",
  description: "Submit an Avencia Luxury order request as a guest or signed-in customer.",
};

export default function CheckoutPage() {
  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 space-y-8">
      <div className="space-y-2 border-b border-[#451E2D]/12 pb-6">
        <span className="text-[10px] uppercase tracking-[0.24em] text-[#451E2D]/60">
          Step 2 · Request Confirmation
        </span>
        <h1
          className="text-4xl sm:text-5xl text-[#451E2D]"
          style={{ fontFamily: "var(--font-cormorant), serif" }}
        >
          Submit Order Request
        </h1>
      </div>

      <CheckoutClient />
    </div>
  );
}
