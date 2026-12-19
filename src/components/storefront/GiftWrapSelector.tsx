"use client";

import React from "react";
import { Check, Gift } from "lucide-react";
import { formatCurrency } from "@/lib/utils";
import {
  MAX_GIFT_MESSAGE_LENGTH,
  type PublicStorefrontIncentivesDTO,
} from "@/lib/storefront/incentives-core";

interface GiftWrapSelectorProps {
  incentives: PublicStorefrontIncentivesDTO | null;
  giftWrapRequested: boolean;
  onToggleGiftWrap: (next: boolean) => void;
  giftMessage: string;
  onChangeGiftMessage: (msg: string) => void;
}

export function GiftWrapSelector({
  incentives,
  giftWrapRequested,
  onToggleGiftWrap,
  giftMessage,
  onChangeGiftMessage,
}: GiftWrapSelectorProps) {
  if (!incentives?.giftWrap.active || !incentives.giftWrap.price) {
    return null;
  }

  const price = incentives.giftWrap.price;
  const currency = incentives.giftWrap.currency || "GHS";

  return (
    <div className="border border-black/20 bg-[#F4F4F4] p-4 sm:p-5 space-y-3.5">
      <div className="flex items-start justify-between gap-3">
        <label className="flex items-start gap-3 cursor-pointer select-none flex-1">
          <input
            type="checkbox"
            checked={giftWrapRequested}
            onChange={(e) => onToggleGiftWrap(e.target.checked)}
            className="sr-only peer"
          />
          <span
            aria-hidden="true"
            className="mt-0.5 w-4 h-4 shrink-0 border border-black flex items-center justify-center bg-white text-transparent peer-checked:bg-black peer-checked:text-white peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-black transition-colors"
          >
            <Check className="w-3 h-3" />
          </span>
          <div className="space-y-0.5">
            <div className="flex items-center gap-2">
              <Gift className="w-3.5 h-3.5 text-black" />
              <span className="sf-mono text-[10px] uppercase tracking-[0.2em] font-semibold text-black">
                Make It a Gift
              </span>
            </div>
            <p className="text-xs text-neutral-700 leading-relaxed">
              Add Avencia Luxury Gift Packaging (+{formatCurrency(price, currency)}).
            </p>
          </div>
        </label>

        <span className="sf-mono text-xs font-semibold text-black shrink-0">
          +{formatCurrency(price, currency)}
        </span>
      </div>

      {giftWrapRequested && (
        <div className="pt-2 border-t border-black/15 space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="storefront-gift-message"
              className="sf-mono text-[10px] uppercase tracking-[0.18em] text-neutral-600"
            >
              Handwritten Gift Message (Optional)
            </label>
            <button
              type="button"
              onClick={() => {
                onChangeGiftMessage("");
                onToggleGiftWrap(false);
              }}
              className="sf-mono text-[10px] uppercase tracking-[0.16em] text-neutral-500 hover:text-black underline"
            >
              Remove
            </button>
          </div>
          <textarea
            id="storefront-gift-message"
            rows={2}
            maxLength={MAX_GIFT_MESSAGE_LENGTH}
            value={giftMessage}
            onChange={(e) => onChangeGiftMessage(e.target.value)}
            placeholder="e.g. Happy Birthday, my love. From Kofi."
            className="w-full px-3.5 py-2.5 border border-black/25 bg-white text-xs text-black placeholder:text-neutral-400 focus:outline-none focus:border-black"
          />
          <div className="sf-mono text-[10px] text-neutral-500 text-right">
            {giftMessage.length} / {MAX_GIFT_MESSAGE_LENGTH}
          </div>
        </div>
      )}
    </div>
  );
}
