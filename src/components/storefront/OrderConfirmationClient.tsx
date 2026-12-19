"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import gsap from "gsap";
import {
  ArrowRight,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  MessageCircle,
} from "lucide-react";
import type { PublicOrderSummary } from "@/lib/storefront/types";
import { formatCurrency } from "@/lib/utils";
import { buildOrderWhatsAppUrl } from "@/lib/storefront/whatsapp";

export function OrderConfirmationClient({
  orderRefFromQuery,
}: {
  orderRefFromQuery?: string;
}) {
  const [order, setOrder] = useState<PublicOrderSummary | null>(null);
  const [copied, setCopied] = useState(false);
  const receiptRef = useRef<HTMLDivElement | null>(null);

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

  useEffect(() => {
    const el = receiptRef.current;
    if (!el) return;
    const prefersReduced = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;
    if (prefersReduced) return;

    const ctx = gsap.context(() => {
      gsap.fromTo(
        el,
        { y: 24, opacity: 0 },
        { y: 0, opacity: 1, duration: 0.75, ease: "power3.out", clearProps: "transform" }
      );
      const blocks = el.querySelectorAll("[data-receipt-stagger]");
      if (blocks.length > 0) {
        gsap.fromTo(
          blocks,
          { y: 14, opacity: 0 },
          {
            y: 0,
            opacity: 1,
            duration: 0.55,
            stagger: 0.07,
            delay: 0.15,
            ease: "power3.out",
            clearProps: "transform",
          }
        );
      }
    }, receiptRef);

    return () => ctx.revert();
  }, []);

  const refCode = order?.orderReference || orderRefFromQuery || "AV-ORD";
  const whatsappUrl = buildOrderWhatsAppUrl({
    orderReference: refCode,
    customerName: order?.customerName,
    subtotal: order?.subtotal,
    orderTotal: order?.orderTotal,
    promoCodeApplied: order?.promoCodeApplied,
    referralCodeApplied: order?.referralCodeApplied,
    discountAmount: order?.discountAmount,
    giftWrapRequested: order?.giftWrapRequested,
    giftWrapFee: order?.giftWrapFee,
    giftMessage: order?.giftMessage,
    deliveryZone: order?.deliveryZone,
    freeDeliveryQualified: order?.freeDeliveryQualified,
    currency: order?.currency,
    itemNames: order?.items.map((i) =>
      i.quantity > 1 ? `${i.productName} × ${i.quantity}` : i.productName
    ),
  });

  const handleCopyRef = async () => {
    try {
      await navigator.clipboard.writeText(refCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore clipboard restrictions
    }
  };

  return (
    <div
      ref={receiptRef}
      className="max-w-2xl mx-auto border border-black bg-white text-black shadow-[0_24px_60px_-24px_rgba(0,0,0,0.2)]"
    >
      {/* Solid Black Top Seal */}
      <div className="bg-black text-white px-6 py-4 flex items-center justify-between gap-4">
        <div className="inline-flex items-center gap-2 sf-mono text-[10px] uppercase tracking-[0.22em]">
          <CheckCircle2 className="w-4 h-4" />
          <span>Order Request Received</span>
        </div>
        <span className="sf-mono text-[10px] uppercase tracking-[0.2em] text-neutral-400">
          Avencia Dossier
        </span>
      </div>

      <div className="p-7 sm:p-10 space-y-8">
        <div data-receipt-stagger className="text-center space-y-3">
          <h1 className="sf-serif text-4xl sm:text-5xl text-black">
            Thank You{order?.customerName ? `, ${order.customerName}` : ""}
          </h1>
          <p className="text-sm text-neutral-600 max-w-md mx-auto leading-relaxed">
            Your order request has been submitted and is currently{" "}
            <strong className="text-black">awaiting Avencia&apos;s confirmation</strong>.
            No payment has been taken yet.
          </p>
        </div>

        {/* Monospace Order Reference Stamp */}
        <div
          data-receipt-stagger
          className="border border-black/25 bg-[#F4F4F4] p-6 text-center space-y-3"
        >
          <div className="sf-mono text-[10px] uppercase tracking-[0.24em] text-neutral-500">
            Your Order Reference
          </div>
          <div className="flex items-center justify-center gap-3 flex-wrap max-w-full">
            <span className="sf-mono text-base sm:text-2xl font-semibold tracking-wider text-black break-all max-w-full">
              {refCode}
            </span>
            <button
              type="button"
              onClick={handleCopyRef}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-black/25 bg-white hover:bg-black hover:text-white sf-mono text-[10px] uppercase tracking-[0.16em] transition-colors"
            >
              {copied ? (
                <>
                  <Check className="w-3 h-3" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy className="w-3 h-3" />
                  <span>Copy</span>
                </>
              )}
            </button>
          </div>
          <div className="inline-flex items-center gap-1.5 sf-mono text-[10px] uppercase tracking-[0.16em] text-neutral-600 pt-1">
            <Clock className="w-3.5 h-3.5" />
            <span>Status: Awaiting Review &amp; Stock Verification</span>
          </div>
        </div>

        {order && (
          <div className="border border-black/15 p-5 space-y-4">
            <div className="flex justify-between gap-4 text-xs">
              <span className="sf-mono text-[10px] uppercase tracking-[0.18em] text-neutral-500">
                Delivery Location
              </span>
              <strong className="text-black text-right">
                {order.deliveryZone
                  ? `${order.deliveryLocation} (${order.deliveryZone})`
                  : order.deliveryLocation}
              </strong>
            </div>

            <div className="divide-y divide-black/10 border-y border-black/15">
              {order.items.map((item) => (
                <div
                  key={item.id}
                  className="py-3 flex justify-between items-baseline text-xs gap-3"
                >
                  <span className="text-black">
                    {item.productName}{" "}
                    <span className="sf-mono text-neutral-500">
                      × {item.quantity}
                    </span>
                  </span>
                  <span className="sf-mono font-medium text-black">
                    {formatCurrency(item.lineTotal, order.currency)}
                  </span>
                </div>
              ))}
            </div>

            <div className="space-y-2">
              <div className="flex justify-between items-baseline text-xs">
                <span className="sf-mono text-[10px] uppercase tracking-[0.2em] text-neutral-500">
                  Merchandise Subtotal
                </span>
                <span className="sf-mono text-sm text-black">
                  {formatCurrency(order.subtotal, order.currency)}
                </span>
              </div>
              {(order.discountAmount ?? 0) > 0 && (
                <div className="flex justify-between items-baseline text-xs">
                  <span className="sf-mono text-[10px] uppercase tracking-[0.2em] text-emerald-700">
                    {order.referralCodeApplied ? "Referral Discount" : "Promo"} (
                    {order.promoCodeApplied || order.referralCodeApplied})
                  </span>
                  <span className="sf-mono text-sm text-emerald-700">
                    -{formatCurrency(order.discountAmount ?? 0, order.currency)}
                  </span>
                </div>
              )}
              {order.giftWrapRequested && (order.giftWrapFee ?? 0) > 0 && (
                <div className="space-y-1">
                  <div className="flex justify-between items-baseline text-xs">
                    <span className="sf-mono text-[10px] uppercase tracking-[0.2em] text-neutral-500">
                      Luxury Gift Packaging
                    </span>
                    <span className="sf-mono text-sm text-black">
                      +{formatCurrency(order.giftWrapFee ?? 0, order.currency)}
                    </span>
                  </div>
                  {order.giftMessage && (
                    <div className="text-xs text-neutral-600 bg-[#F4F4F4] border-l-2 border-black px-3 py-1.5">
                      Gift Message: &ldquo;{order.giftMessage}&rdquo;
                    </div>
                  )}
                </div>
              )}
              {order.freeDeliveryQualified && (
                <div className="flex justify-between items-baseline text-xs">
                  <span className="sf-mono text-[10px] uppercase tracking-[0.2em] text-neutral-500">
                    Delivery
                  </span>
                  <span className="sf-mono text-[10px] uppercase tracking-[0.18em] text-black font-medium">
                    Free Delivery Qualified
                  </span>
                </div>
              )}
              <div className="flex justify-between items-baseline pt-2 border-t border-black/15">
                <span className="sf-mono text-[10px] uppercase tracking-[0.2em] text-black">
                  Order Total
                </span>
                <span className="sf-mono text-lg font-medium text-black">
                  {formatCurrency(order.orderTotal ?? order.subtotal, order.currency)}
                </span>
              </div>
            </div>
          </div>
        )}

        <div className="space-y-3 pt-1">
          <a
            href={whatsappUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="w-full h-12 px-6 bg-black text-white hover:bg-neutral-800 sf-mono text-[11px] uppercase tracking-[0.2em] font-medium inline-flex items-center justify-center gap-2 transition-colors"
          >
            <MessageCircle className="w-4 h-4" />
            <span>Confirm or Chat on WhatsApp</span>
          </a>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Link
              href={`/order-status?ref=${encodeURIComponent(refCode)}`}
              className="h-11 px-5 border border-black/30 sf-mono text-[10px] uppercase tracking-[0.18em] text-black hover:bg-black hover:text-white inline-flex items-center justify-center transition-colors"
            >
              Track Order Status
            </Link>
            <Link
              href="/shop"
              className="h-11 px-5 border border-black/30 sf-mono text-[10px] uppercase tracking-[0.18em] text-black hover:bg-black hover:text-white inline-flex items-center justify-center gap-1.5 transition-colors"
            >
              <span>Continue Browsing</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
