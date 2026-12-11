"use client";

import React from "react";
import { QuickPriceView } from "@/components/quick-price/QuickPriceView";

export default function QuickPricePage() {
  return (
    <div className="space-y-4">
      <div className="space-y-1 px-0.5">
        <p className="text-xs text-muted-foreground">
          Instant perfume price &amp; availability lookup — works online and offline after sync.
        </p>
      </div>

      <QuickPriceView mode="page" />
    </div>
  );
}
