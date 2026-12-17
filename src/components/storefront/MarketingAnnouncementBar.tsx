"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { X } from "lucide-react";
import {
  addDismissedAnnouncementId,
  ANNOUNCEMENT_DISMISS_STORAGE_KEY,
  isAnnouncementDismissed,
  parseDismissedAnnouncementIds,
  type PublicAnnouncementDto,
} from "@/lib/marketing/marketing-core";

export function trackMarketingCtaClick(campaignId: string) {
  if (!campaignId) return;
  try {
    const payload = JSON.stringify({ campaignId });
    if (typeof navigator !== "undefined" && typeof navigator.sendBeacon === "function") {
      const blob = new Blob([payload], { type: "application/json" });
      const sent = navigator.sendBeacon("/api/storefront/marketing/click", blob);
      if (sent) return;
    }
    fetch("/api/storefront/marketing/click", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: payload,
      keepalive: true,
    }).catch(() => null);
  } catch {
    // Non-blocking telemetry
  }
}

export function MarketingAnnouncementBar({
  announcement,
}: {
  announcement?: PublicAnnouncementDto | null;
}) {
  const [dismissedIds, setDismissedIds] = useState<string[]>([]);
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(ANNOUNCEMENT_DISMISS_STORAGE_KEY);
      setDismissedIds(parseDismissedAnnouncementIds(raw));
    } catch {
      setDismissedIds([]);
    } finally {
      setHydrated(true);
    }
  }, []);

  if (!announcement || !announcement.announcementText) {
    return null;
  }

  if (hydrated && isAnnouncementDismissed(announcement.id, dismissedIds)) {
    return null;
  }

  const handleDismiss = () => {
    const next = addDismissedAnnouncementId(announcement.id, dismissedIds);
    setDismissedIds(next);
    try {
      window.localStorage.setItem(
        ANNOUNCEMENT_DISMISS_STORAGE_KEY,
        JSON.stringify(next)
      );
    } catch {
      // Ignore storage quota / privacy mode errors
    }
  };

  return (
    <div
      role="region"
      aria-label="Storefront announcement"
      data-campaign-id={announcement.id}
      className="w-full bg-black text-white border-b border-white/15 px-3 sm:px-6 py-2 transition-opacity duration-200 motion-reduce:transition-none"
    >
      <div className="max-w-[1440px] mx-auto flex items-center justify-between gap-2 sm:gap-4">
        <span className="hidden sm:block w-7 shrink-0" aria-hidden="true" />

        <div className="flex-1 min-w-0 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-center">
          <p className="text-[11px] sm:text-xs font-medium tracking-[0.02em] leading-snug text-white break-words">
            {announcement.announcementText}
          </p>

          {announcement.ctaHref && (
            <Link
              href={announcement.ctaHref}
              onClick={() => trackMarketingCtaClick(announcement.id)}
              className="sf-mono text-[10px] uppercase tracking-[0.18em] text-white underline underline-offset-4 hover:text-neutral-300 shrink-0 font-semibold"
            >
              {announcement.buttonText || "Explore"}
            </Link>
          )}
        </div>

        <button
          type="button"
          onClick={handleDismiss}
          aria-label="Dismiss announcement"
          className="min-w-[44px] min-h-[44px] sm:min-w-0 sm:min-h-0 sm:w-8 sm:h-8 rounded-full inline-flex items-center justify-center text-white/75 hover:text-white hover:bg-white/15 transition-colors motion-reduce:transition-none shrink-0"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}
