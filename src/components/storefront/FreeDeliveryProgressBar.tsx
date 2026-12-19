"use client";

import React from "react";
import { CheckCircle2, Truck } from "lucide-react";
import { formatCurrency } from "@/lib/utils";
import {
  evaluateFreeDeliveryProgress,
  type PublicStorefrontIncentivesDTO,
} from "@/lib/storefront/incentives-core";

interface FreeDeliveryProgressBarProps {
  incentives: PublicStorefrontIncentivesDTO | null;
  merchandiseSubtotal: number;
  discount?: number;
  deliveryZone?: string | null;
  variant?: "light" | "dark";
}

export function FreeDeliveryProgressBar({
  incentives,
  merchandiseSubtotal,
  discount = 0,
  deliveryZone,
  variant = "light",
}: FreeDeliveryProgressBarProps) {
  if (!incentives?.freeDelivery.active || !incentives.freeDelivery.minAmount) {
    return null;
  }

  const evaluation = evaluateFreeDeliveryProgress({
    config: {
      freeDeliveryEnabled: incentives.freeDelivery.active,
      freeDeliveryMinAmount: incentives.freeDelivery.minAmount,
      freeDeliveryCurrency: incentives.freeDelivery.currency,
      freeDeliveryEligibleZones: incentives.freeDelivery.eligibleZones,
      giftWrapEnabled: false,
      giftWrapPrice: null,
    },
    merchandiseSubtotal,
    discount,
    deliveryZone,
  });

  if (!evaluation.active || evaluation.threshold === null) {
    return null;
  }

  const currency = evaluation.currency || "GHS";
  const isDark = variant === "dark";
  const hasZoneSelected = Boolean(evaluation.zoneSelected);
  const zoneIneligible =
    evaluation.amountQualified && hasZoneSelected && !evaluation.zoneEligible;

  return (
    <div
      className={`border p-3.5 space-y-2 ${
        isDark
          ? "border-white/20 bg-white/[0.04] text-white"
          : "border-black/20 bg-[#F4F4F4] text-black"
      }`}
    >
      <div className="flex items-start justify-between gap-2 text-xs">
        <div className="flex items-start gap-2">
          {evaluation.amountQualified && !zoneIneligible ? (
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
          ) : (
            <Truck className="w-4 h-4 shrink-0 mt-0.5" />
          )}
          <span className="leading-snug">
            {zoneIneligible ? (
              <>
                Threshold reached, but{" "}
                <strong>{evaluation.zoneSelected}</strong> is outside free-delivery
                zones.
              </>
            ) : evaluation.amountQualified ? (
              <strong>You&apos;ve unlocked FREE delivery!</strong>
            ) : (
              <>
                Add{" "}
                <strong>
                  {formatCurrency(evaluation.remainingAmount, currency)}
                </strong>{" "}
                more to unlock <strong>FREE delivery</strong>.
              </>
            )}
          </span>
        </div>
        <span
          className={`sf-mono text-[10px] shrink-0 ${
            isDark ? "text-neutral-400" : "text-neutral-600"
          }`}
        >
          {evaluation.progressPercent}%
        </span>
      </div>

      <div
        className={`h-1 w-full overflow-hidden ${
          isDark ? "bg-white/15" : "bg-black/15"
        }`}
      >
        <div
          className={`h-full transition-all duration-300 ${
            isDark ? "bg-white" : "bg-black"
          }`}
          style={{ width: `${evaluation.progressPercent}%` }}
        />
      </div>

      {evaluation.eligibleZones.length > 0 && (
        <div
          className={`sf-mono text-[9px] uppercase tracking-[0.14em] ${
            isDark ? "text-neutral-400" : "text-neutral-600"
          }`}
        >
          Eligible Areas: {evaluation.eligibleZones.join(" · ")}
        </div>
      )}
    </div>
  );
}
