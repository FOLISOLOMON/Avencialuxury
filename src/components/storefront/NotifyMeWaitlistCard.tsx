"use client";

import React, { useEffect, useState } from "react";
import { Bell, CheckCircle2 } from "lucide-react";
import { RESTOCK_WAITLIST_CONSENT_TEXT } from "@/lib/storefront/restock-requests-core";

interface NotifyMeWaitlistCardProps {
  productId: string;
  productName: string;
}

export function NotifyMeWaitlistCard({
  productId,
  productName,
}: NotifyMeWaitlistCardProps) {
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [consentAccepted, setConsentAccepted] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [submittedInfo, setSubmittedInfo] = useState<{
    alreadyRegistered: boolean;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetch("/api/storefront/auth/me", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (!active || !json?.success || !json.data?.profile) return;
        const p = json.data.profile;
        setCustomerName((prev) => prev || p.name || "");
        setCustomerPhone((prev) => prev || p.phone || "");
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setError(null);

    try {
      const res = await fetch("/api/storefront/restock-requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          productId,
          customerName,
          customerPhone,
          consentAccepted,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json?.error || "Unable to save your restock notification request.");
      }
      setSubmittedInfo({
        alreadyRegistered: Boolean(json.data?.alreadyRegistered),
      });
    } catch (err: any) {
      setError(err?.message || "Unable to save your restock notification request.");
    } finally {
      setSubmitting(false);
    }
  };

  if (submittedInfo) {
    return (
      <div className="border border-black bg-[#F4F4F4] p-5 space-y-2.5">
        <div className="flex items-center gap-2 sf-mono text-[10px] uppercase tracking-[0.2em] text-black">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>
            {submittedInfo.alreadyRegistered
              ? "Already Registered on Waitlist"
              : "Restock Notification Registered"}
          </span>
        </div>
        <p className="text-xs text-neutral-700 leading-relaxed">
          {submittedInfo.alreadyRegistered
            ? `Your WhatsApp number is already registered for ${productName}. We will contact you as soon as genuine stock arrives.`
            : `Thank you. You are on the priority waitlist for ${productName}. Avencia will notify you personally on WhatsApp once new bottles arrive.`}
        </p>
      </div>
    );
  }

  return (
    <div className="border border-black bg-[#F4F4F4] p-5 sm:p-6 space-y-4">
      <div className="space-y-1">
        <div className="inline-flex items-center gap-2 sf-mono text-[10px] uppercase tracking-[0.22em] text-black">
          <Bell className="w-3.5 h-3.5" />
          <span>Currently Out of Stock</span>
        </div>
        <h3 className="sf-serif text-2xl text-black font-normal">
          Be the first to know when this fragrance returns.
        </h3>
      </div>

      <form onSubmit={handleSubmit} className="space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label
              htmlFor="waitlist-name"
              className="block sf-mono text-[9px] uppercase tracking-[0.2em] text-neutral-600 mb-1"
            >
              Your Name *
            </label>
            <input
              id="waitlist-name"
              name="customerName"
              type="text"
              required
              minLength={2}
              maxLength={120}
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
              placeholder="e.g. Ama Mensah"
              className="w-full h-10 px-3 border border-black/25 bg-white text-xs text-black placeholder:text-neutral-400 focus:outline-none focus:border-black"
            />
          </div>
          <div>
            <label
              htmlFor="waitlist-phone"
              className="block sf-mono text-[9px] uppercase tracking-[0.2em] text-neutral-600 mb-1"
            >
              WhatsApp Number *
            </label>
            <input
              id="waitlist-phone"
              name="customerPhone"
              type="tel"
              required
              value={customerPhone}
              onChange={(e) => setCustomerPhone(e.target.value)}
              placeholder="e.g. 055 123 4567"
              className="w-full h-10 px-3 border border-black/25 bg-white text-xs text-black placeholder:text-neutral-400 focus:outline-none focus:border-black"
            />
          </div>
        </div>

        <label className="flex items-start gap-2.5 text-xs text-neutral-700 cursor-pointer">
          <input
            type="checkbox"
            checked={consentAccepted}
            onChange={(e) => setConsentAccepted(e.target.checked)}
            required
            className="mt-0.5 w-3.5 h-3.5 accent-black"
          />
          <span>{RESTOCK_WAITLIST_CONSENT_TEXT}</span>
        </label>

        {error && (
          <div className="p-2.5 border border-black bg-white text-xs text-black">
            {error}
          </div>
        )}

        <button
          type="submit"
          disabled={submitting}
          className="sf-btn-ink sf-btn-ink-neutral w-full h-11 bg-black text-white sf-mono text-[10px] uppercase tracking-[0.2em] font-medium disabled:opacity-50"
        >
          {submitting ? "Registering..." : "Notify Me"}
        </button>
      </form>
    </div>
  );
}
