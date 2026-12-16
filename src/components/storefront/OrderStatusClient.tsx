"use client";

import React, { useState } from "react";
import { MessageCircle, Search } from "lucide-react";
import type { PublicOrderSummary } from "@/lib/storefront/types";
import { formatCurrency } from "@/lib/utils";
import { buildOrderWhatsAppUrl } from "@/lib/storefront/whatsapp";

const STATUS_LABELS: Record<string, string> = {
  AWAITING_REVIEW: "Awaiting Avencia Confirmation",
  CONFIRMED: "Confirmed by Avencia",
  AWAITING_PAYMENT: "Awaiting Payment",
  PARTIALLY_PAID: "Partially Paid",
  PAID: "Paid",
  PROCESSING: "Preparing Order",
  READY_FOR_DELIVERY: "Ready for Delivery",
  COMPLETED: "Completed",
  CANCELLED: "Cancelled",
  REJECTED: "Unavailable / Declined",
};

export function OrderStatusClient({ initialRef = "" }: { initialRef?: string }) {
  const [orderReference, setOrderReference] = useState(initialRef);
  const [phone, setPhone] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [order, setOrder] = useState<PublicOrderSummary | null>(null);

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

  return (
    <div className="space-y-8">
      <form
        onSubmit={handleLookup}
        className="rounded-3xl border border-[#451E2D]/15 bg-[#FAF6EE] p-6 sm:p-8 space-y-4"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-[11px] uppercase tracking-[0.16em] text-[#451E2D]/75 mb-1.5">
              Order Reference
            </label>
            <input
              type="text"
              required
              value={orderReference}
              onChange={(e) => setOrderReference(e.target.value)}
              placeholder="e.g. AV-ORD-20261216-A1B2"
              className="w-full h-11 px-4 rounded-xl border border-[#451E2D]/20 bg-[#F3EBDD] text-sm text-[#2A111B] uppercase"
            />
          </div>

          <div>
            <label className="block text-[11px] uppercase tracking-[0.16em] text-[#451E2D]/75 mb-1.5">
              Phone Number Used at Checkout
            </label>
            <input
              type="tel"
              required
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="e.g. 055 123 4567"
              className="w-full h-11 px-4 rounded-xl border border-[#451E2D]/20 bg-[#F3EBDD] text-sm text-[#2A111B]"
            />
          </div>
        </div>

        {error && (
          <div className="rounded-xl border border-[#8A1C1C]/30 bg-[#8A1C1C]/10 px-4 py-3 text-xs text-[#8A1C1C]">
            {error}
          </div>
        )}

        <button
          type="submit"
          disabled={loading}
          className="h-11 px-7 rounded-full bg-[#451E2D] text-[#F3EBDD] hover:bg-[#321420] disabled:opacity-60 text-xs uppercase tracking-[0.18em] font-medium inline-flex items-center gap-2 transition-colors"
        >
          <Search className="w-3.5 h-3.5" />
          <span>{loading ? "Checking..." : "Check Order Request"}</span>
        </button>
      </form>

      {order && (
        <div className="rounded-3xl border border-[#451E2D]/15 bg-[#FAF6EE] p-6 sm:p-8 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#451E2D]/12 pb-5">
            <div>
              <span className="text-[10px] uppercase tracking-[0.22em] text-[#451E2D]/60">
                Reference
              </span>
              <h2
                className="text-3xl text-[#451E2D]"
                style={{ fontFamily: "var(--font-cormorant), serif" }}
              >
                {order.orderReference}
              </h2>
              <p className="text-xs text-[#451E2D]/65 mt-0.5">
                Submitted {new Date(order.createdAt).toLocaleString()}
              </p>
            </div>

            <span className="inline-flex items-center px-4 py-1.5 rounded-full bg-[#451E2D] text-[#F3EBDD] text-xs uppercase tracking-[0.14em]">
              {STATUS_LABELS[order.status] || order.status}
            </span>
          </div>

          {order.rejectionReason && (
            <div className="rounded-xl border border-[#8A1C1C]/25 bg-[#8A1C1C]/10 px-4 py-3 text-xs text-[#8A1C1C]">
              <strong>Note from Avencia:</strong> {order.rejectionReason}
            </div>
          )}

          {order.cancelReason && (
            <div className="rounded-xl border border-[#451E2D]/20 bg-[#F3EBDD] px-4 py-3 text-xs text-[#451E2D]">
              <strong>Cancellation Note:</strong> {order.cancelReason}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs text-[#451E2D]/80">
            <div>
              <span className="uppercase tracking-[0.16em] text-[10px] text-[#451E2D]/55 block">
                Recipient
              </span>
              <span className="font-medium text-sm text-[#451E2D]">
                {order.customerName} · {order.customerPhone}
              </span>
            </div>
            <div>
              <span className="uppercase tracking-[0.16em] text-[10px] text-[#451E2D]/55 block">
                Delivery Location
              </span>
              <span className="font-medium text-sm text-[#451E2D]">
                {order.deliveryLocation}
              </span>
            </div>
          </div>

          <div className="divide-y divide-[#451E2D]/10 border-y border-[#451E2D]/12">
            {order.items.map((item) => (
              <div key={item.id} className="py-3 flex justify-between text-sm">
                <div>
                  <span className="font-medium text-[#451E2D]">{item.productName}</span>
                  <span className="text-xs text-[#451E2D]/65 ml-2">
                    × {item.quantity}
                    {item.productSize ? ` (${item.productSize})` : ""}
                  </span>
                </div>
                <span className="font-semibold text-[#451E2D]">
                  {formatCurrency(item.lineTotal, order.currency)}
                </span>
              </div>
            ))}
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="text-sm">
              <span className="uppercase tracking-[0.16em] text-[11px] text-[#451E2D]/65 mr-2">
                Order Subtotal:
              </span>
              <strong className="text-lg text-[#451E2D]">
                {formatCurrency(order.subtotal, order.currency)}
              </strong>
            </div>

            <a
              href={buildOrderWhatsAppUrl({
                orderReference: order.orderReference,
                customerName: order.customerName,
                subtotal: order.subtotal,
                currency: order.currency,
                itemNames: order.items.map((i) => i.productName),
              })}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-full border border-[#451E2D]/30 text-xs uppercase tracking-[0.16em] text-[#451E2D] hover:bg-[#451E2D] hover:text-[#F3EBDD] transition-colors"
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
