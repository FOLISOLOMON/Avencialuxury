"use client";

import React, { useEffect, useRef, useState } from "react";
import gsap from "gsap";
import { MessageCircle, Search } from "lucide-react";
import type { PublicOrderSummary } from "@/lib/storefront/types";
import { formatCurrency } from "@/lib/utils";
import { buildOrderWhatsAppUrl } from "@/lib/storefront/whatsapp";

const STATUS_LABELS: Record<string, string> = {
  AWAITING_REVIEW: "Awaiting Avencia Confirmation",
  CONFIRMED: "Confirmed by Avencia",
  PROCESSING: "Preparing Order",
  READY_FOR_DELIVERY: "Ready for Pickup / Delivery",
  AWAITING_PAYMENT: "Payment on Delivery",
  PARTIALLY_PAID: "Partially Paid",
  PAID: "Paid",
  COMPLETED: "Completed",
  CANCELLED: "Cancelled",
  REJECTED: "Unavailable / Declined",
};

const TIMELINE_STAGES = [
  { key: "REQUESTED", label: "Requested" },
  { key: "CONFIRMED", label: "Confirmed" },
  { key: "PREPARING", label: "Preparing" },
  { key: "READY", label: "Ready" },
  { key: "PAYMENT", label: "Payment" },
  { key: "COMPLETED", label: "Completed" },
] as const;

function getTimelineStageIndex(status: string): number {
  switch (status) {
    case "AWAITING_REVIEW":
      return 0;
    case "CONFIRMED":
      return 1;
    case "PROCESSING":
      return 2;
    case "READY_FOR_DELIVERY":
      return 3;
    case "AWAITING_PAYMENT":
    case "PARTIALLY_PAID":
    case "PAID":
      return 4;
    case "COMPLETED":
      return 5;
    default:
      return -1;
  }
}

export function OrderStatusClient({ initialRef = "" }: { initialRef?: string }) {
  const [orderReference, setOrderReference] = useState(initialRef);
  const [phone, setPhone] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [order, setOrder] = useState<PublicOrderSummary | null>(null);
  const resultRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = resultRef.current;
    if (!el || !order) return;

    const prefersReduced = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;
    if (prefersReduced) return;

    const ctx = gsap.context(() => {
      gsap.fromTo(
        el,
        { y: 20, opacity: 0 },
        { y: 0, opacity: 1, duration: 0.65, ease: "power3.out", clearProps: "transform" }
      );
      const stages = el.querySelectorAll("[data-timeline-stage]");
      if (stages.length > 0) {
        gsap.fromTo(
          stages,
          { y: 10, opacity: 0 },
          {
            y: 0,
            opacity: 1,
            duration: 0.45,
            stagger: 0.06,
            delay: 0.15,
            ease: "power3.out",
            clearProps: "transform",
          }
        );
      }
    }, resultRef);

    return () => ctx.revert();
  }, [order]);

  const handleLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setOrder(null);
    try {
      const res = await fetch("/api/storefront/orders/status", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderReference, phone }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Order not found.");
      }
      setOrder(json.data);
    } catch (err: any) {
      setError(err.message || "Unable to retrieve order status.");
    } finally {
      setLoading(false);
    }
  };

  const stageIdx = order ? getTimelineStageIndex(order.status) : -1;
  const isTerminalNegative =
    order?.status === "CANCELLED" || order?.status === "REJECTED";

  return (
    <div className="space-y-10">
      <form
        onSubmit={handleLookup}
        className="border border-black/15 bg-[#F4F4F4] p-6 sm:p-8 space-y-5"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label
              htmlFor="status-order-ref"
              className="block sf-mono text-[10px] uppercase tracking-[0.2em] text-neutral-600 mb-1.5"
            >
              Order Reference
            </label>
            <input
              id="status-order-ref"
              name="orderReference"
              type="text"
              required
              value={orderReference}
              onChange={(e) => setOrderReference(e.target.value)}
              placeholder="e.g. AV-ORD-20261216-A1B2"
              className="w-full h-11 px-4 border border-black/25 bg-white text-sm text-black uppercase sf-mono focus:outline-none focus:border-black"
            />
          </div>

          <div>
            <label
              htmlFor="status-phone"
              className="block sf-mono text-[10px] uppercase tracking-[0.2em] text-neutral-600 mb-1.5"
            >
              Phone Number Used at Checkout
            </label>
            <input
              id="status-phone"
              name="phone"
              type="tel"
              required
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="e.g. 055 123 4567"
              className="w-full h-11 px-4 border border-black/25 bg-white text-sm text-black focus:outline-none focus:border-black"
            />
          </div>
        </div>

        {error && (
          <div className="border-l-2 border-black bg-white px-4 py-3 text-xs text-black">
            {error}
          </div>
        )}

        <button
          type="submit"
          disabled={loading}
          className="h-11 px-7 bg-black text-white hover:bg-neutral-800 disabled:opacity-60 sf-mono text-[11px] uppercase tracking-[0.2em] font-medium inline-flex items-center gap-2 transition-colors"
        >
          <Search className="w-3.5 h-3.5" />
          <span>{loading ? "Checking..." : "Check Order Request"}</span>
        </button>
      </form>

      {order && (
        <div
          ref={resultRef}
          className="border border-black bg-white p-6 sm:p-8 space-y-7"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-black/15 pb-5">
            <div>
              <span className="sf-mono text-[10px] uppercase tracking-[0.22em] text-neutral-500">
                Order Reference
              </span>
              <h2 className="sf-mono text-lg sm:text-2xl font-semibold text-black mt-0.5 break-all">
                {order.orderReference}
              </h2>
              <p className="sf-mono text-[10px] uppercase tracking-[0.16em] text-neutral-500 mt-1">
                Submitted {new Date(order.createdAt).toLocaleString()}
              </p>
            </div>

            <span className="inline-flex items-center px-4 py-2 bg-black text-white sf-mono text-[10px] uppercase tracking-[0.18em] self-start sm:self-auto">
              {STATUS_LABELS[order.status] || order.status}
            </span>
          </div>

          {/* Architectural Monochrome Timeline Rail */}
          {!isTerminalNegative && stageIdx >= 0 && (
            <div className="grid grid-cols-2 sm:grid-cols-6 gap-2 border border-black/12 bg-[#F4F4F4] p-4">
              {TIMELINE_STAGES.map((stage, idx) => {
                const isDone = idx <= stageIdx;
                const isCurrent = idx === stageIdx;
                return (
                  <div
                    key={stage.key}
                    data-timeline-stage
                    className={`p-2.5 border ${
                      isCurrent
                        ? "bg-black text-white border-black"
                        : isDone
                        ? "bg-white text-black border-black/30"
                        : "bg-transparent text-neutral-400 border-black/10"
                    }`}
                  >
                    <div className="sf-mono text-[9px] uppercase tracking-[0.18em] opacity-70">
                      0{idx + 1}
                    </div>
                    <div className="sf-mono text-[10px] uppercase tracking-[0.14em] font-medium mt-0.5">
                      {stage.label}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {order.rejectionReason && (
            <div className="border-l-2 border-black bg-[#F4F4F4] px-4 py-3 text-xs text-black">
              <strong>Note from Avencia:</strong> {order.rejectionReason}
            </div>
          )}

          {order.cancelReason && (
            <div className="border-l-2 border-black bg-[#F4F4F4] px-4 py-3 text-xs text-black">
              <strong>Cancellation Note:</strong> {order.cancelReason}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 text-xs">
            <div className="border border-black/12 p-4">
              <span className="sf-mono uppercase tracking-[0.18em] text-[10px] text-neutral-500 block">
                Recipient
              </span>
              <span className="font-medium text-sm text-black mt-1 block">
                {order.customerName} · {order.customerPhone}
              </span>
            </div>
            <div className="border border-black/12 p-4">
              <span className="sf-mono uppercase tracking-[0.18em] text-[10px] text-neutral-500 block">
                Delivery Location
              </span>
              <span className="font-medium text-sm text-black mt-1 block">
                {order.deliveryLocation}
              </span>
            </div>
          </div>

          <div className="divide-y divide-black/12 border-y border-black/15">
            {order.items.map((item) => (
              <div
                key={item.id}
                className="py-3.5 flex justify-between items-baseline text-sm gap-3"
              >
                <div>
                  <span className="font-medium text-black">
                    {item.productName}
                  </span>
                  <span className="sf-mono text-xs text-neutral-500 ml-2">
                    × {item.quantity}
                    {item.productSize ? ` (${item.productSize})` : ""}
                  </span>
                </div>
                <span className="sf-mono font-medium text-black">
                  {formatCurrency(item.lineTotal, order.currency)}
                </span>
              </div>
            ))}
          </div>

          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div className="space-y-1.5">
              <div>
                <span className="sf-mono uppercase tracking-[0.18em] text-[10px] text-neutral-500 mr-3">
                  Merchandise Subtotal
                </span>
                <span className="sf-mono text-sm text-black">
                  {formatCurrency(order.subtotal, order.currency)}
                </span>
              </div>
              {(order.discountAmount ?? 0) > 0 && (
                <div>
                  <span className="sf-mono uppercase tracking-[0.18em] text-[10px] text-emerald-700 mr-3">
                    {order.referralCodeApplied ? "Referral Discount" : "Promo"} (
                    {order.promoCodeApplied || order.referralCodeApplied})
                  </span>
                  <span className="sf-mono text-sm text-emerald-700">
                    -{formatCurrency(order.discountAmount ?? 0, order.currency)}
                  </span>
                </div>
              )}
              {order.giftWrapRequested && (order.giftWrapFee ?? 0) > 0 && (
                <div className="space-y-1.5">
                  <div>
                    <span className="sf-mono uppercase tracking-[0.18em] text-[10px] text-neutral-500 mr-3">
                      Luxury Gift Packaging
                    </span>
                    <span className="sf-mono text-sm text-black">
                      +{formatCurrency(order.giftWrapFee ?? 0, order.currency)}
                    </span>
                  </div>
                  {order.giftMessage && (
                    <div className="text-xs text-neutral-700 bg-[#F4F4F4] border-l-2 border-black px-3 py-1.5">
                      Gift Message: &ldquo;{order.giftMessage}&rdquo;
                    </div>
                  )}
                </div>
              )}
              {order.freeDeliveryQualified && (
                <div className="sf-mono text-[10px] uppercase tracking-[0.16em] text-black">
                  Free Delivery Qualified{order.deliveryZone ? ` (${order.deliveryZone})` : ""}
                </div>
              )}
              <div>
                <span className="sf-mono uppercase tracking-[0.18em] text-[10px] text-neutral-500 mr-3">
                  Order Total
                </span>
                <strong className="sf-mono text-xl text-black">
                  {formatCurrency(order.orderTotal ?? order.subtotal, order.currency)}
                </strong>
              </div>
            </div>

            <a
              href={buildOrderWhatsAppUrl({
                orderReference: order.orderReference,
                customerName: order.customerName,
                subtotal: order.subtotal,
                orderTotal: order.orderTotal,
                promoCodeApplied: order.promoCodeApplied,
                referralCodeApplied: order.referralCodeApplied,
                discountAmount: order.discountAmount,
                giftWrapRequested: order.giftWrapRequested,
                giftWrapFee: order.giftWrapFee,
                giftMessage: order.giftMessage,
                deliveryZone: order.deliveryZone,
                freeDeliveryQualified: order.freeDeliveryQualified,
                currency: order.currency,
                itemNames: order.items.map((i) =>
                  i.quantity > 1 ? `${i.productName} × ${i.quantity}` : i.productName
                ),
              })}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-2 px-5 py-3 border border-black sf-mono text-[10px] uppercase tracking-[0.18em] text-black hover:bg-black hover:text-white transition-colors"
            >
              <MessageCircle className="w-3.5 h-3.5" />
              <span>Ask About This Order on WhatsApp</span>
            </a>
          </div>
        </div>
      )}
    </div>
  );
}
