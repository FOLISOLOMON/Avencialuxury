import React from "react";
import { AccountClient } from "@/components/storefront/AccountClient";

export const metadata = {
  title: "Customer Account",
  description: "Optional Avencia Luxury customer account for viewing order requests, purchase history, and scent preferences.",
};

export default function AccountPage() {
  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-12 space-y-8">
      <div className="space-y-2 border-b border-[#451E2D]/12 pb-6">
        <span className="text-[10px] uppercase tracking-[0.24em] text-[#451E2D]/60">
          Personal Profile
        </span>
        <h1
          className="text-4xl sm:text-5xl text-[#451E2D]"
          style={{ fontFamily: "var(--font-cormorant), serif" }}
        >
          Your Avencia Account
        </h1>
      </div>

      <AccountClient />
    </div>
  );
}
