import React from "react";
import { OrderConfirmationClient } from "@/components/storefront/OrderConfirmationClient";

export const metadata = {
  title: "Order Request Submitted",
  description: "Your Avencia Luxury order request reference and next confirmation steps.",
};

export default async function OrderConfirmationPage({
  searchParams,
}: {
  searchParams: Promise<{ ref?: string }>;
}) {
  const sp = await searchParams;
  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14 sm:py-20">
      <OrderConfirmationClient orderRefFromQuery={sp.ref} />
    </div>
  );
}
