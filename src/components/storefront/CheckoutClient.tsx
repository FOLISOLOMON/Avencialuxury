"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, CheckCircle2, ShieldCheck } from "lucide-react";
import { useStorefrontCart } from "./StorefrontCartProvider";
import { formatCurrency } from "@/lib/utils";

const CHECKOUT_IDEMP_STORAGE_KEY = "avencia_checkout_idemp_v1";

function makeClientIdempotencyKey(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `sf_${crypto.randomUUID()}`;
  }
  return `sf_${Date.now()}_${Math.random().toString(36).slice(2, 12)}`;
}

function getOrCreateCartIdempotencyKey(entries: Array<{ productId: string; quantity: number }>): string {
  const fingerprint = entries
    .map((e) => `${e.productId}:${e.quantity}`)
    .sort()
    .join("|");
  try {
    const raw = sessionStorage.getItem(CHECKOUT_IDEMP_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && parsed.fingerprint === fingerprint && typeof parsed.key === "string") {
        return parsed.key;
      }
    }
    const newKey = makeClientIdempotencyKey();
    sessionStorage.setItem(
      CHECKOUT_IDEMP_STORAGE_KEY,
      JSON.stringify({ fingerprint, key: newKey })
    );
    return newKey;
  } catch {
    return makeClientIdempotencyKey();
  }
}

export function CheckoutClient() {
  const router = useRouter();
  const { entries, validatedCart, clearCart, revalidateCart } = useStorefrontCart();

  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [deliveryLocation, setDeliveryLocation] = useState("");
  const [deliveryNotes, setDeliveryNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [signedInName, setSignedInName] = useState<string | null>(null);

  const idempotencyKeyRef = useRef<string>("");

  useEffect(() => {
    if (entries.length > 0) {
      idempotencyKeyRef.current = getOrCreateCartIdempotencyKey(entries);
    }
  }, [entries]);

  // Optionally prefill from logged-in customer account (guest checkout never requires this)
  useEffect(() => {
    let active = true;
    fetch("/api/storefront/auth/me", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (!active || !json?.success || !json.data?.profile) return;
        const p = json.data.profile;
        setSignedInName(p.name);
        setCustomerName((prev) => prev || p.name || "");
        setCustomerPhone((prev) => prev || p.phone || "");
        setDeliveryLocation((prev) => prev || p.defaultDeliveryLocation || "");
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (entries.length > 0) {
      revalidateCart();
    }
  }, [entries.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (entries.length === 0 || submitting) return;

    setSubmitting(true);
    setError(null);

    try {
      const activeKey =
        idempotencyKeyRef.current || getOrCreateCartIdempotencyKey(entries);
      idempotencyKeyRef.current = activeKey;

      const res = await fetch("/api/storefront/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customerName,
          customerPhone,
          deliveryLocation,
          deliveryNotes: deliveryNotes || null,
          idempotencyKey: activeKey,
          items: entries.map((item) => ({
            productId: item.productId,
            quantity: item.quantity,
          })),
        }),
      });

      const json = await res.json();
      if (!res.ok || !json.success || !json.data) {
        throw new Error(json.error || "Could not submit your order request.");
      }

      const order = json.data;
      try {
        sessionStorage.setItem("avencia_last_order_confirmation", JSON.stringify(order));
        sessionStorage.removeItem(CHECKOUT_IDEMP_STORAGE_KEY);
      } catch {
        // ignore sessionStorage restrictions
      }

      clearCart();
      router.push(
        `/order-confirmation?ref=${encodeURIComponent(order.orderReference)}`
      );
    } catch (err: any) {
      setError(err.message || "Unable to submit order request.");
      setSubmitting(false);
    }
  };

  if (entries.length === 0) {
    return (
      <div className="rounded-3xl border border-[#451E2D]/12 bg-[#FAF6EE] px-6 py-16 text-center space-y-4">
        <h2
          className="text-3xl text-[#451E2D]"
          style={{ fontFamily: "var(--font-cormorant), serif" }}
        >
          Your bag is empty
        </h2>
        <p className="text-sm text-[#451E2D]/70">
          Add at least one available fragrance before submitting an order request.
        </p>
        <Link
          href="/shop"
          className="inline-block px-7 py-3 rounded-full bg-[#451E2D] text-[#F3EBDD] text-xs uppercase tracking-[0.18em]"
        >
          Browse Fragrances
        </Link>
      </div>
    );
  }

  const displayItems =
    validatedCart && validatedCart.items.length > 0
      ? validatedCart.items
      : entries.map((e) => ({
          productId: e.productId,
          name: e.snapshot.name,
          size: e.snapshot.size,
          concentration: e.snapshot.concentration,
          acceptedQuantity: e.quantity,
          unitPrice: e.snapshot.sellingPrice,
          lineTotal: e.snapshot.sellingPrice * e.quantity,
          issue: null,
        }));

  const displaySubtotal =
    validatedCart && validatedCart.items.length > 0
      ? validatedCart.subtotal
      : entries.reduce((s, e) => s + e.snapshot.sellingPrice * e.quantity, 0);

  return (
    <div className="space-y-6">
      <Link
        href="/cart"
        className="inline-flex items-center gap-2 text-xs uppercase tracking-[0.18em] text-[#451E2D]/70 hover:text-[#451E2D]"
      >
        <ArrowLeft className="w-3.5 h-3.5" />
        <span>Return to Bag</span>
      </Link>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        <form
          onSubmit={handleSubmit}
          className="lg:col-span-7 rounded-3xl border border-[#451E2D]/15 bg-[#FAF6EE] p-6 sm:p-8 space-y-5"
        >
          <div className="space-y-1 border-b border-[#451E2D]/10 pb-4">
            <span className="text-[10px] uppercase tracking-[0.22em] text-[#451E2D]/60">
              Guest Order Request
            </span>
            <h2
              className="text-3xl text-[#451E2D]"
              style={{ fontFamily: "var(--font-cormorant), serif" }}
            >
              Delivery &amp; Contact Details
            </h2>
            {signedInName ? (
              <p className="text-xs text-[#451E2D]/70">
                Signed in as <strong>{signedInName}</strong> — details prefilled for convenience.
              </p>
            ) : (
              <p className="text-xs text-[#451E2D]/70">
                No account required.{" "}
                <Link href="/account" className="underline text-[#451E2D]">
                  Sign in optionally
                </Link>{" "}
                to save orders to your profile.
              </p>
            )}
          </div>

          {error && (
            <div className="rounded-xl border border-[#8A1C1C]/30 bg-[#8A1C1C]/10 px-4 py-3 text-xs text-[#8A1C1C]">
              {error}
            </div>
          )}

          {validatedCart?.hasIssues && (
            <div className="rounded-xl border border-[#8A4B18]/25 bg-[#FBF4E6] px-4 py-3 text-xs text-[#6B380D]">
              {validatedCart.issues.join(" ")} Please adjust your bag before submitting.
            </div>
          )}

          <div className="space-y-4">
            <div>
              <label className="block text-[11px] uppercase tracking-[0.16em] text-[#451E2D]/75 mb-1.5">
                Full Name *
              </label>
              <input
                type="text"
                required
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                placeholder="e.g. Ama Mensah"
                className="w-full h-11 px-4 rounded-xl border border-[#451E2D]/20 bg-[#F3EBDD] text-sm text-[#2A111B] focus:outline-none focus:border-[#451E2D]"
              />
            </div>

            <div>
              <label className="block text-[11px] uppercase tracking-[0.16em] text-[#451E2D]/75 mb-1.5">
                Phone / WhatsApp Number *
              </label>
              <input
                type="tel"
                required
                value={customerPhone}
                onChange={(e) => setCustomerPhone(e.target.value)}
                placeholder="e.g. 055 123 4567"
                className="w-full h-11 px-4 rounded-xl border border-[#451E2D]/20 bg-[#F3EBDD] text-sm text-[#2A111B] focus:outline-none focus:border-[#451E2D]"
              />
              <p className="text-[11px] text-[#451E2D]/55 mt-1">
                Ghana mobile number (02x / 05x or +233...) for confirmation &amp; order tracking.
              </p>
            </div>

            <div>
              <label className="block text-[11px] uppercase tracking-[0.16em] text-[#451E2D]/75 mb-1.5">
                Delivery Location / Landmark *
              </label>
              <input
                type="text"
                required
                value={deliveryLocation}
                onChange={(e) => setDeliveryLocation(e.target.value)}
                placeholder="e.g. East Legon, Accra — near A&C Mall"
                className="w-full h-11 px-4 rounded-xl border border-[#451E2D]/20 bg-[#F3EBDD] text-sm text-[#2A111B] focus:outline-none focus:border-[#451E2D]"
              />
            </div>

            <div>
              <label className="block text-[11px] uppercase tracking-[0.16em] text-[#451E2D]/75 mb-1.5">
                Delivery Instructions (Optional)
              </label>
              <textarea
                rows={3}
                value={deliveryNotes}
                onChange={(e) => setDeliveryNotes(e.target.value)}
                placeholder="Preferred delivery time, gift note, or gate instructions..."
                className="w-full px-4 py-3 rounded-xl border border-[#451E2D]/20 bg-[#F3EBDD] text-sm text-[#2A111B] focus:outline-none focus:border-[#451E2D]"
              />
            </div>
          </div>

          <div className="rounded-2xl border border-[#451E2D]/15 bg-[#EFE4D2]/70 p-4 flex items-start gap-3 text-xs text-[#451E2D]/85">
            <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5 text-[#451E2D]" />
            <div>
              <strong>Order Request &amp; Confirmation:</strong> Submitting this form creates an
              order request awaiting Avencia&apos;s review. You will not be charged here; we verify
              availability and share final delivery &amp; payment instructions directly.
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting || Boolean(validatedCart?.hasIssues)}
            className="w-full h-12 rounded-full bg-[#451E2D] text-[#F3EBDD] hover:bg-[#321420] disabled:opacity-50 disabled:cursor-not-allowed text-xs uppercase tracking-[0.18em] font-medium inline-flex items-center justify-center gap-2 transition-colors"
          >
            <CheckCircle2 className="w-4 h-4" />
            <span>{submitting ? "Submitting Request..." : "Submit Order Request"}</span>
          </button>
        </form>

        {/* Server-Verified Summary */}
        <aside className="lg:col-span-5 rounded-3xl border border-[#451E2D]/15 bg-[#FAF6EE] p-6 sm:p-7 space-y-5">
          <h2
            className="text-2xl text-[#451E2D]"
            style={{ fontFamily: "var(--font-cormorant), serif" }}
          >
            Verified Selection
          </h2>

          <div className="divide-y divide-[#451E2D]/10">
            {displayItems.map((item) => (
              <div key={item.productId} className="py-3 flex items-start justify-between gap-3">
                <div>
                  <div className="text-sm font-medium text-[#451E2D]">{item.name}</div>
                  <div className="text-xs text-[#451E2D]/65">
                    Qty {item.acceptedQuantity}
                    {item.size ? ` · ${item.size}` : ""}
                  </div>
                </div>
                <div className="text-sm font-semibold text-[#451E2D]">
                  {formatCurrency(item.lineTotal)}
                </div>
              </div>
            ))}
          </div>

          <div className="border-t border-[#451E2D]/12 pt-4 flex items-center justify-between">
            <span className="text-xs uppercase tracking-[0.18em] text-[#451E2D]/70">
              Verified Subtotal
            </span>
            <span className="text-xl font-semibold text-[#451E2D]">
              {formatCurrency(displaySubtotal)}
            </span>
          </div>
        </aside>
      </div>
    </div>
  );
}
