import React from "react";
import { OrderStatusClient } from "@/components/storefront/OrderStatusClient";

export const metadata = {
  title: "Track Order Request",
  description: "Check the confirmation status of your Avencia Luxury order request.",
};

export default async function OrderStatusPage({
  searchParams,
}: {
  searchParams: Promise<{ ref?: string }>;
}) {
  const sp = await searchParams;
  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-12 space-y-8">
      <div className="space-y-2 border-b border-[#451E2D]/12 pb-6">
        <span className="text-[10px] uppercase tracking-[0.24em] text-[#451E2D]/60">
          Order Tracking
        </span>
        <h1
          className="text-4xl sm:text-5xl text-[#451E2D]"
          style={{ fontFamily: "var(--font-cormorant), serif" }}
        >
          Order Request Status
        </h1>
        <p className="text-sm text-[#451E2D]/70">
          Enter your order reference together with the Ghana mobile number used during checkout.
        </p>
      </div>

      <OrderStatusClient initialRef={sp.ref || ""} />
    </div>
  );
}
