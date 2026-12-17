import React from "react";
import { OrderConfirmationClient } from "@/components/storefront/OrderConfirmationClient";
import { OrderStepBar } from "@/components/storefront/OrderStepBar";

export const metadata = {
  title: "Order Request Submitted",
  description:
    "Your Avencia Luxury order request reference and next confirmation steps.",
  robots: { index: false, follow: false },
};

export default async function OrderConfirmationPage({
  searchParams,
}: {
  searchParams: Promise<{ ref?: string }>;
}) {
  const sp = await searchParams;
  return (
    <div className="bg-[#F4F4F4] text-black min-h-[75vh]">
      <div className="max-w-[1440px] mx-auto px-4 sm:px-8 py-10 sm:py-14 space-y-10">
        <OrderStepBar activeStep={3} />
        <OrderConfirmationClient orderRefFromQuery={sp.ref} />
      </div>
    </div>
  );
}
