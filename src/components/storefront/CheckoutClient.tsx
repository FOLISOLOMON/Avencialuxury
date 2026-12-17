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

function getOrCreateCartIdempotencyKey(
  entries: Array<{ productId: string; quantity: number }>
): string {
  const fingerprint = entries
    .map((e) => `${e.productId}:${e.quantity}`)
    .sort()
    .join("|");
  try {
    const raw = sessionStorage.getItem(CHECKOUT_IDEMP_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (
        parsed &&
        parsed.fingerprint === fingerprint &&
        typeof parsed.key === "string"
      ) {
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
  const { entries, validatedCart, clearCart, revalidateCart, openDrawer } =
    useStorefrontCart();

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
        setDeliveryLocation(
          (prev) => prev || p.defaultDeliveryLocation || ""
        );
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const cartSignature = entries
    .map((e) => `${e.productId}:${e.quantity}`)
    .join("|");

  useEffect(() => {
    if (entries.length > 0) {
      revalidateCart();
    }
  }, [cartSignature, entries.length]); // eslint-disable-line react-hooks/exhaustive-deps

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
        sessionStorage.setItem(
          "avencia_last_order_confirmation",
          JSON.stringify(order)
        );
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
      <div className="border border-black/20 bg-[#F4F4F4] px-6 py-16 text-center space-y-4">
        <h2 className="sf-serif text-3xl text-black">Your bag is empty</h2>
        <p className="text-sm text-neutral-600">
          Add at least one available fragrance before submitting an order
          request.
        </p>
        <Link
          href="/shop"
          className="inline-block px-7 py-3 bg-black text-white sf-mono text-[11px] uppercase tracking-[0.2em]"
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
      : entries.reduce(
          (s, e) => s + e.snapshot.sellingPrice * e.quantity,
          0
        );

  return (
    <div className="space-y-8">
      <Link
        href="/cart"
        className="inline-flex items-center gap-2 sf-mono text-[10px] uppercase tracking-[0.2em] text-neutral-500 hover:text-black transition-colors"
      >
        <ArrowLeft className="w-3.5 h-3.5" />
        <span>Return to Bag</span>
      </Link>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
        <form
          onSubmit={handleSubmit}
          className="lg:col-span-7 border border-black/15 bg-white p-6 sm:p-10 space-y-6"
        >
          <div className="space-y-1.5 border-b border-black/12 pb-5">
            <span className="sf-mono text-[10px] uppercase tracking-[0.24em] text-neutral-500 block">
              Guest Order Request
            </span>
            <h2 className="sf-serif text-3xl sm:text-4xl text-black">
              Delivery &amp; Contact Details
            </h2>
            {signedInName ? (
              <p className="text-xs text-neutral-600">
                Signed in as <strong className="text-black">{signedInName}</strong> —
                details prefilled for convenience.
              </p>
            ) : (
              <p className="text-xs text-neutral-600">
                No account required.{" "}
                <Link
                  href="/account"
                  className="underline text-black underline-offset-4"
                >
                  Sign in optionally
                </Link>{" "}
                to save orders to your profile.
              </p>
            )}
          </div>

          {error && (
            <div
              role="alert"
              className="border-l-2 border-black bg-[#F4F4F4] px-4 py-3 text-xs text-black"
            >
              {error}
            </div>
          )}

          {validatedCart?.hasIssues && (
            <div
              role="alert"
              className="border-l-2 border-black bg-[#F4F4F4] px-4 py-3 text-xs text-black flex flex-col sm:flex-row sm:items-center justify-between gap-2"
            >
              <span>
                {validatedCart.issues.join(" ")} Please adjust your bag before
                submitting.
              </span>
              <button
                type="button"
                onClick={openDrawer}
                className="self-start sm:self-auto shrink-0 px-3 min-h-[36px] border border-black bg-white text-black hover:bg-black hover:text-white sf-mono text-[10px] uppercase tracking-[0.18em] transition-colors"
              >
                Adjust Bag
              </button>
            </div>
          )}

          <div className="space-y-5">
            <div>
              <label
                htmlFor="checkout-customer-name"
                className="block sf-mono text-[10px] uppercase tracking-[0.2em] text-neutral-600 mb-1.5"
              >
                Full Name *
              </label>
              <input
                id="checkout-customer-name"
                type="text"
                required
                autoComplete="name"
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                placeholder="e.g. Ama Mensah"
                className="w-full h-11 px-4 border border-black/25 bg-white text-sm text-black focus:border-black transition-colors"
              />
            </div>

            <div>
              <label
                htmlFor="checkout-customer-phone"
                className="block sf-mono text-[10px] uppercase tracking-[0.2em] text-neutral-600 mb-1.5"
              >
                Phone / WhatsApp Number *
              </label>
              <input
                id="checkout-customer-phone"
                type="tel"
                inputMode="tel"
                required
                autoComplete="tel"
                value={customerPhone}
                onChange={(e) => setCustomerPhone(e.target.value)}
                placeholder="e.g. 055 123 4567"
                className="w-full h-11 px-4 border border-black/25 bg-white text-sm text-black focus:border-black transition-colors"
              />
              <p className="sf-mono text-[10px] text-neutral-600 mt-1.5">
                Ghana mobile number (02x / 05x or +233...) for confirmation &amp;
                order tracking.
              </p>
            </div>

            <div>
              <label
                htmlFor="checkout-delivery-location"
                className="block sf-mono text-[10px] uppercase tracking-[0.2em] text-neutral-600 mb-1.5"
              >
                Delivery Location / Landmark *
              </label>
              <input
                id="checkout-delivery-location"
                type="text"
                required
                autoComplete="street-address"
                value={deliveryLocation}
                onChange={(e) => setDeliveryLocation(e.target.value)}
                placeholder="e.g. East Legon, Accra — near A&C Mall"
                className="w-full h-11 px-4 border border-black/25 bg-white text-sm text-black focus:border-black transition-colors"
              />
            </div>

            <div>
              <label
                htmlFor="checkout-delivery-notes"
                className="block sf-mono text-[10px] uppercase tracking-[0.2em] text-neutral-600 mb-1.5"
              >
                Delivery Instructions (Optional)
              </label>
              <textarea
                id="checkout-delivery-notes"
                rows={3}
                value={deliveryNotes}
                onChange={(e) => setDeliveryNotes(e.target.value)}
                placeholder="Preferred delivery time, gift note, or gate instructions..."
                className="w-full px-4 py-3 border border-black/25 bg-white text-sm text-black focus:border-black transition-colors"
              />
            </div>
          </div>

          <div className="border-l-2 border-black bg-[#F4F4F4] p-4 flex items-start gap-3 text-xs text-neutral-700 leading-relaxed">
            <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5 text-black" />
            <div className="space-y-1.5">
              <div>
                <strong className="text-black">
                  Order Request &amp; Confirmation:
                </strong>{" "}
                Submitting this form creates an order request awaiting Avencia&apos;s
                review. You will not be charged here; we verify availability and
                share final delivery &amp; payment instructions directly (Mon–Sun,
                8:00 AM – 7:00 PM GMT).
              </div>
              <div className="text-[11px] text-neutral-600">
                <strong className="text-black">Accra Delivery Only</strong> ·
                Accepted after confirmation: MTN MoMo, Telecel Cash, Bank
                Transfer, or Cash on Delivery. Unopened or damaged bottles may
                be returned within 48 hours of delivery.
              </div>
            </div>
          </div>

          <p className="text-[11px] text-neutral-500 leading-relaxed">
            By submitting this order request, you acknowledge our{" "}
            <Link href="/terms" className="text-black underline">
              Terms of Service
            </Link>
            ,{" "}
            <Link href="/shipping-returns" className="text-black underline">
              Delivery &amp; Returns Policy
            </Link>
            , and{" "}
            <Link href="/privacy" className="text-black underline">
              Privacy Policy
            </Link>
            .
          </p>

          <button
            type="submit"
            disabled={submitting || Boolean(validatedCart?.hasIssues)}
            className="w-full h-12 bg-black text-white hover:bg-neutral-800 disabled:opacity-50 disabled:cursor-not-allowed sf-mono text-[11px] uppercase tracking-[0.2em] font-medium inline-flex items-center justify-center gap-2 transition-colors"
          >
            <CheckCircle2 className="w-4 h-4" />
            <span>
              {submitting ? "Submitting Request..." : "Submit Order Request"}
            </span>
          </button>
        </form>

        {/* Server-Verified Sticky Obsidian Summary */}
        <aside className="lg:col-span-5 lg:sticky lg:top-[calc(var(--sf-header-height,80px)+1.5rem)] bg-[#0A0A0A] text-white border border-black p-6 sm:p-8 space-y-6">
          <div className="space-y-1">
            <span className="sf-mono text-[10px] uppercase tracking-[0.22em] text-neutral-400 block">
              Server-Verified Ledger
            </span>
            <h2 className="sf-serif text-3xl text-white">
              Verified Selection
            </h2>
          </div>

          <div className="divide-y divide-white/15 border-y border-white/15">
            {displayItems.map((item) => (
              <div
                key={item.productId}
                className="py-3.5 flex items-start justify-between gap-3"
              >
                <div>
                  <div className="text-sm font-medium text-white">
                    {item.name}
                  </div>
                  <div className="sf-mono text-[10px] uppercase tracking-[0.16em] text-neutral-400 mt-0.5">
                    Qty {item.acceptedQuantity}
                    {item.size ? ` · ${item.size}` : ""}
                  </div>
                </div>
                <div className="sf-mono text-sm font-medium text-white">
                  {formatCurrency(item.lineTotal)}
                </div>
              </div>
            ))}
          </div>

          <div className="flex items-center justify-between pt-1">
            <span className="sf-mono text-[10px] uppercase tracking-[0.22em] text-neutral-400">
              Verified Subtotal
            </span>
            <span className="sf-mono text-xl font-medium text-white">
              {formatCurrency(displaySubtotal)}
            </span>
          </div>
        </aside>
      </div>
    </div>
  );
}
