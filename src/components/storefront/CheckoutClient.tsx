"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, CheckCircle2, ShieldCheck } from "lucide-react";
import { useStorefrontCart } from "./StorefrontCartProvider";
import { FreeDeliveryProgressBar } from "./FreeDeliveryProgressBar";
import { GiftWrapSelector } from "./GiftWrapSelector";
import { evaluateFreeDeliveryProgress } from "@/lib/storefront/incentives-core";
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
  const {
    entries,
    validatedCart,
    clearCart,
    revalidateCart,
    openDrawer,
    incentives,
    giftWrapRequested,
    setGiftWrapRequested,
    giftMessage,
    setGiftMessage,
    deliveryZone,
    setDeliveryZone,
  } = useStorefrontCart();

  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [deliveryLocation, setDeliveryLocation] = useState("");
  const [deliveryNotes, setDeliveryNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [signedInName, setSignedInName] = useState<string | null>(null);
  const [availableStoreCredit, setAvailableStoreCredit] = useState(0);
  const [applyStoreCredit, setApplyStoreCredit] = useState(false);

  // Milestone 3: Promo & Referral Code state
  const [codeDraft, setCodeDraft] = useState("");
  const [codeValidating, setCodeValidating] = useState(false);
  const [codeError, setCodeError] = useState<string | null>(null);
  const [appliedCode, setAppliedCode] = useState<{
    code: string;
    kind: "PROMO" | "REFERRAL";
    label: string;
    discountAmount: number;
  } | null>(null);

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
        // Fetch available store credit for authenticated customer
        fetch("/api/storefront/account/referrals", { cache: "no-store" })
          .then((r) => (r.ok ? r.json() : null))
          .then((rj) => {
            if (active && rj?.success && rj.data) {
              setAvailableStoreCredit(Number(rj.data.availableStoreCredit || 0));
            }
          })
          .catch(() => {});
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

  const handleApplyCode = async (overrideCode?: string) => {
    const candidate = (overrideCode ?? codeDraft).trim();
    if (!candidate || entries.length === 0) return;
    setCodeValidating(true);
    setCodeError(null);
    try {
      const res = await fetch("/api/storefront/promos/validate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          code: candidate,
          customerPhone: customerPhone.trim() || null,
          deliveryZone: deliveryZone || deliveryLocation || null,
          items: entries.map((e) => ({ productId: e.productId, quantity: e.quantity })),
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success || !json.data) {
        setAppliedCode(null);
        setCodeError(json.error || "Code could not be applied.");
        return;
      }
      setAppliedCode({
        code: json.data.code,
        kind: json.data.kind,
        label: json.data.label,
        discountAmount: Number(json.data.discountAmount || 0),
      });
      setCodeDraft(json.data.code);
    } catch {
      setCodeError("Could not validate code right now.");
    } finally {
      setCodeValidating(false);
    }
  };

  useEffect(() => {
    if (appliedCode && entries.length > 0) {
      handleApplyCode(appliedCode.code);
    }
  }, [cartSignature, customerPhone]); // eslint-disable-line react-hooks/exhaustive-deps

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
          deliveryZone: deliveryZone || null,
          deliveryNotes: deliveryNotes || null,
          promoOrReferralCode: appliedCode?.code || null,
          giftWrapRequested: Boolean(incentives?.giftWrap.active && giftWrapRequested),
          giftMessage:
            incentives?.giftWrap.active && giftWrapRequested
              ? giftMessage.trim() || null
              : null,
          applyStoreCredit: Boolean(signedInName && applyStoreCredit && availableStoreCredit > 0),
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

  const activeDiscount = appliedCode ? Math.min(displaySubtotal, appliedCode.discountAmount) : 0;
  const activeGiftWrapFee =
    incentives?.giftWrap.active && giftWrapRequested && incentives.giftWrap.price
      ? incentives.giftWrap.price
      : 0;
  const displayOrderTotal = Math.max(
    0,
    Math.round((displaySubtotal - activeDiscount + activeGiftWrapFee) * 100) / 100
  );
  const freeDeliveryEval = incentives?.freeDelivery.active
    ? evaluateFreeDeliveryProgress({
        config: {
          freeDeliveryEnabled: incentives.freeDelivery.active,
          freeDeliveryMinAmount: incentives.freeDelivery.minAmount,
          freeDeliveryCurrency: incentives.freeDelivery.currency,
          freeDeliveryEligibleZones: incentives.freeDelivery.eligibleZones,
          giftWrapEnabled: false,
          giftWrapPrice: null,
        },
        merchandiseSubtotal: displaySubtotal,
        discount: activeDiscount,
        deliveryZone: deliveryZone || deliveryLocation,
      })
    : null;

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

            {incentives?.freeDelivery.active &&
              incentives.freeDelivery.eligibleZones.length > 0 && (
                <div>
                  <label
                    htmlFor="checkout-delivery-zone"
                    className="block sf-mono text-[10px] uppercase tracking-[0.2em] text-neutral-600 mb-1.5"
                  >
                    Delivery Area / Zone
                  </label>
                  <select
                    id="checkout-delivery-zone"
                    value={deliveryZone}
                    onChange={(e) => setDeliveryZone(e.target.value)}
                    className="w-full h-11 px-4 border border-black/25 bg-white text-sm text-black focus:border-black transition-colors"
                  >
                    <option value="">Select delivery area (for free-delivery check)...</option>
                    {incentives.freeDelivery.eligibleZones.map((zone) => (
                      <option key={zone} value={zone}>
                        {zone} (Free Delivery Eligible)
                      </option>
                    ))}
                    <option value="Other Area">Other Accra Area</option>
                  </select>
                </div>
              )}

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
                placeholder="Preferred delivery time or gate instructions..."
                className="w-full px-4 py-3 border border-black/25 bg-white text-sm text-black focus:border-black transition-colors"
              />
            </div>

            <GiftWrapSelector
              incentives={incentives}
              giftWrapRequested={giftWrapRequested}
              onToggleGiftWrap={setGiftWrapRequested}
              giftMessage={giftMessage}
              onChangeGiftMessage={setGiftMessage}
            />

            {/* Promotional or Referral Code */}
            <div className="border border-black/15 bg-[#F9F9F9] p-4 space-y-2.5">
              <label
                htmlFor="checkout-promo-code"
                className="block sf-mono text-[10px] uppercase tracking-[0.2em] text-neutral-700"
              >
                Have a promotional or referral code?
              </label>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  id="checkout-promo-code"
                  type="text"
                  value={codeDraft}
                  onChange={(e) => {
                    setCodeDraft(e.target.value.toUpperCase());
                    if (codeError) setCodeError(null);
                  }}
                  placeholder="Enter code (e.g. EFYA50 or AMA-AVENCIA)"
                  className="w-full sm:w-auto sm:flex-1 h-11 min-h-[44px] px-3.5 border border-black/25 bg-white sf-mono text-xs uppercase text-black focus:border-black"
                />
                {appliedCode ? (
                  <button
                    type="button"
                    onClick={() => {
                      setAppliedCode(null);
                      setCodeDraft("");
                      setCodeError(null);
                    }}
                    className="h-10 px-5 border border-black bg-white text-black hover:bg-black hover:text-white sf-mono text-[10px] uppercase tracking-[0.18em] transition-colors shrink-0"
                  >
                    Remove
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={codeValidating || !codeDraft.trim()}
                    onClick={() => handleApplyCode()}
                    className="h-10 px-5 bg-black text-white hover:bg-neutral-800 disabled:opacity-40 sf-mono text-[10px] uppercase tracking-[0.18em] transition-colors shrink-0"
                  >
                    {codeValidating ? "Checking..." : "Apply"}
                  </button>
                )}
              </div>
              {codeError && (
                <p role="alert" className="text-xs text-rose-700 font-medium">
                  {codeError}
                </p>
              )}
              {appliedCode && (
                <p className="text-xs text-emerald-800 font-medium">
                  Applied {appliedCode.code} ({appliedCode.label}): -
                  {formatCurrency(appliedCode.discountAmount)}
                </p>
              )}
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

          <FreeDeliveryProgressBar
            incentives={incentives}
            merchandiseSubtotal={displaySubtotal}
            discount={activeDiscount}
            deliveryZone={deliveryZone || deliveryLocation}
            variant="dark"
          />

          <div className="space-y-2.5 pt-1">
            <div className="flex items-center justify-between">
              <span className="sf-mono text-[10px] uppercase tracking-[0.22em] text-neutral-400">
                Merchandise Subtotal
              </span>
              <span className="sf-mono text-sm font-medium text-white">
                {formatCurrency(displaySubtotal)}
              </span>
            </div>
            {appliedCode && activeDiscount > 0 && (
              <div className="flex items-center justify-between">
                <span className="sf-mono text-[10px] uppercase tracking-[0.2em] text-emerald-300">
                  {appliedCode.kind === "REFERRAL" ? "Referral Discount" : "Promo"} ({appliedCode.code})
                </span>
                <span className="sf-mono text-sm font-medium text-emerald-300">
                  -{formatCurrency(activeDiscount)}
                </span>
              </div>
            )}
            {activeGiftWrapFee > 0 && (
              <div className="flex items-center justify-between">
                <span className="sf-mono text-[10px] uppercase tracking-[0.2em] text-neutral-400">
                  Luxury Gift Packaging
                </span>
                <span className="sf-mono text-sm font-medium text-white">
                  +{formatCurrency(activeGiftWrapFee)}
                </span>
              </div>
            )}
            {freeDeliveryEval?.active && (
              <div className="flex items-center justify-between">
                <span className="sf-mono text-[10px] uppercase tracking-[0.2em] text-neutral-400">
                  Delivery
                </span>
                <span className="sf-mono text-[11px] uppercase tracking-[0.16em] text-white">
                  {freeDeliveryEval.qualified ? "FREE" : "Confirmed by Avencia"}
                </span>
              </div>
            )}
            {signedInName && availableStoreCredit > 0 && (
              <div className="pt-2 border-t border-white/15 space-y-2">
                <label className="flex items-start gap-2.5 cursor-pointer text-xs text-neutral-200">
                  <input
                    type="checkbox"
                    checked={applyStoreCredit}
                    onChange={(e) => setApplyStoreCredit(e.target.checked)}
                    className="mt-0.5 h-4 w-4 accent-white"
                  />
                  <span>
                    Apply Store Credit ({formatCurrency(availableStoreCredit)} available)
                  </span>
                </label>
                {applyStoreCredit && (
                  <div className="flex items-center justify-between text-xs text-emerald-300">
                    <span className="sf-mono text-[10px] uppercase tracking-[0.2em]">
                      Credit Reserved
                    </span>
                    <span className="sf-mono font-medium">
                      -{formatCurrency(Math.min(availableStoreCredit, displayOrderTotal))}
                    </span>
                  </div>
                )}
              </div>
            )}
            <div className="flex items-center justify-between pt-2 border-t border-white/15">
              <span className="sf-mono text-[10px] uppercase tracking-[0.22em] text-neutral-300">
                {signedInName && applyStoreCredit && availableStoreCredit > 0
                  ? "Balance Due on Delivery"
                  : "Verified Total"}
              </span>
              <span className="sf-mono text-xl font-medium text-white">
                {formatCurrency(
                  Math.max(
                    0,
                    displayOrderTotal -
                      (signedInName && applyStoreCredit
                        ? Math.min(availableStoreCredit, displayOrderTotal)
                        : 0)
                  )
                )}
              </span>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
