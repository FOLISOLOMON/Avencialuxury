"use client";

import React, { useEffect } from "react";
import Link from "next/link";
import { MessageCircle, RotateCcw } from "lucide-react";
import { buildGeneralConciergeWhatsAppUrl } from "@/lib/storefront/whatsapp";

export default function StorefrontError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("Storefront route error:", error);
  }, [error]);

  const whatsAppUrl = buildGeneralConciergeWhatsAppUrl(
    "I encountered an error while browsing the Avencia Luxury online storefront."
  );

  return (
    <div className="bg-white text-black min-h-[70vh] flex items-center">
      <div className="max-w-[1440px] mx-auto px-4 sm:px-8 py-20 sm:py-28 w-full">
        <div className="max-w-2xl border border-black bg-[#FDFCFA] p-8 sm:p-12 space-y-6">
          <div className="space-y-3">
            <span className="sf-mono text-[10px] uppercase tracking-[0.26em] text-neutral-500 block">
              Temporary Storefront Interruption
            </span>
            <h1 className="sf-serif text-4xl sm:text-5xl font-normal text-black leading-[1.02]">
              We Could Not Load This Page
            </h1>
            <p className="text-sm text-neutral-600 leading-relaxed">
              A temporary issue prevented this view from loading cleanly. Please
              try again, return to the storefront, or reach our Accra concierge
              directly via WhatsApp.
            </p>
          </div>

          <div className="flex flex-wrap gap-3 pt-2">
            <button
              type="button"
              onClick={reset}
              className="sf-btn-ink sf-btn-ink-neutral h-11 px-6 bg-black text-white sf-mono text-[10px] uppercase tracking-[0.2em] inline-flex items-center gap-2 transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Try Again</span>
            </button>
            <Link
              href="/store"
              className="h-11 px-6 border border-black/30 hover:border-black text-black sf-mono text-[10px] uppercase tracking-[0.2em] inline-flex items-center gap-2 transition-colors"
            >
              <span>Return to Storefront</span>
            </Link>
            <a
              href={whatsAppUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="h-11 px-6 border border-black/20 hover:border-black text-neutral-700 hover:text-black sf-mono text-[10px] uppercase tracking-[0.2em] inline-flex items-center gap-2 transition-colors"
            >
              <MessageCircle className="w-3.5 h-3.5" />
              <span>WhatsApp Concierge</span>
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}
