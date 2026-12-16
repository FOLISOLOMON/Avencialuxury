"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { CheckCircle2, Clock, MessageCircle, ArrowRight } from "lucide-react";
import type { PublicOrderSummary } from "@/lib/storefront/types";
import { formatCurrency } from "@/lib/utils";
import { buildOrderWhatsAppUrl } from "@/lib/storefront/whatsapp";

export function OrderConfirmationClient({
  orderRefFromQuery,
}: {
  orderRefFromQuery?: string;
}) {
  const [order, setOrder] = useState<PublicOrderSummary | null>(null);

  useEffect(() => {
    try {
      const raw = sessionStorage.getItem("avencia_last_order_confirmation");
      if (raw) {
        const parsed = JSON.parse(raw) as PublicOrderSummary;
        if (!orderRefFromQuery || parsed.orderReference === orderRefFromQuery) {
          setOrder(parsed);
        }
      }
    } catch {
      // ignore
    }
  }, [orderRefFromQuery]);

  const refCode = order?.orderReference || orderRefFromQuery || "AV-ORD";
  const whatsappUrl = buildOrderWhatsAppUrl({
    orderReference: refCode,
    customerName: order?.customerName,
    subtotal: order?.subtotal,
    currency: order?.currency,
    itemNames: order?.items.map((i) => i.productName),
  });

  return (
    <div className="max-w-2xl mx-auto rounded-3xl border border-[#451E2D]/15 bg-[#FAF6EE] p-7 sm:p-10 space-y-7 text-center">
      <div className="w-16 h-16 mx-auto rounded-full bg-[#451E2D] text-[#F3EBDD] flex items-center justify-center">
        <CheckCircle2 className="w-8 h-8" />
      </div>

      <div className="space-y-2">
        <span className="text-[10px] uppercase tracking-[0.24em] text-[#451E2D]/60">
          Order Request Received
        </span>
        <h1
          className="text-4xl sm:text-5xl text-[#451E2D]"
          style={{ fontFamily: "var(--font-cormorant), serif" }}
        >
          Thank You{order?.customerName ? `, ${order.customerName}` : ""}
        </h1>
        <p className="text-sm text-[#451E2D]/75 max-w-md mx-auto leading-relaxed">
          Your order request has been submitted and is currently{" "}
          <strong>awaiting Avencia&apos;s confirmation</strong>. No payment has been taken yet.
        </p>
      </div>

      <div className="rounded-2xl border border-[#451E2D]/18 bg-[#F3EBDD] p-5 space-y-1">
        <div className="text-[10px] uppercase tracking-[0.22em] text-[#451E2D]/60">
          Your Order Reference
        </div>
        <div className="text-2xl font-semibold tracking-wider text-[#451E2D]">
          {refCode}
        </div>
        <div className="inline-flex items-center gap-1.5 text-xs text-[#451E2D]/70 pt-1">
          <Clock className="w-3.5 h-3.5" />
          <span>Status: Awaiting Review &amp; Stock Verification</span>
        </div>
      </div>

      {order && (
        <div className="text-left rounded-2xl border border-[#451E2D]/12 bg-[#F3EBDD]/60 p-5 space-y-3">
          <div className="flex justify-between text-xs text-[#451E2D]/75">
            <span>Delivery Location</span>
            <strong className="text-[#451E2D]">{order.deliveryLocation}</strong>
          </div>
          <div className="divide-y divide-[#451E2D]/10 border-y border-[#451E2D]/10">
            {order.items.map((item) => (
              <div key={item.id} className="py-2.5 flex justify-between text-xs">
                <span className="text-[#451E2D]">
                  {item.productName} × {item.quantity}
                </span>
                <span className="font-semibold text-[#451E2D]">
                  {formatCurrency(item.lineTotal, order.currency)}
                </span>
              </div>
            ))}
          </div>
          <div className="flex justify-between text-sm font-semibold text-[#451E2D]">
            <span>Requested Subtotal</span>
            <span>{formatCurrency(order.subtotal, order.currency)}</span>
          </div>
        </div>
      )}

      <div className="space-y-3 pt-2">
        <a
          href={whatsappUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="w-full h-12 px-6 rounded-full bg-[#451E2D] text-[#F3EBDD] hover:bg-[#321420] text-xs uppercase tracking-[0.18em] font-medium inline-flex items-center justify-center gap-2 transition-colors"
        >
          <MessageCircle className="w-4 h-4" />
          <span>Confirm or Chat on WhatsApp</span>
        </a>

        <div className="flex flex-col sm:flex-row gap-3 justify-center pt-1">
          <Link
            href={`/order-status?ref=${encodeURIComponent(refCode)}`}
            className="px-6 py-2.5 rounded-full border border-[#451E2D]/25 text-xs uppercase tracking-[0.16em] text-[#451E2D] hover:bg-[#451E2D]/8 transition-colors"
          >
            Track Order Status
          </Link>
          <Link
            href="/shop"
            className="px-6 py-2.5 rounded-full border border-[#451E2D]/25 text-xs uppercase tracking-[0.16em] text-[#451E2D] hover:bg-[#451E2D]/8 transition-colors inline-flex items-center justify-center gap-1.5"
          >
            <span>Continue Browsing</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      </div>
    </div>
  );
}
