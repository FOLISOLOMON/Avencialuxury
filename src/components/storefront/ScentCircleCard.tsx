"use client";

import React, { useEffect, useState } from "react";
import { Check, Copy, Gift, Share2 } from "lucide-react";
import { formatCurrency } from "@/lib/utils";

interface ScentCircleSummary {
  programActive: boolean;
  programRule: {
    rewardType: string | null;
    referrerRewardAmount: number | null;
    friendDiscountType: string | null;
    friendDiscountAmount: number | null;
    minOrderAmount: number | null;
  };
  referralCode: string | null;
  shareWhatsAppUrl: string | null;
  successfulReferrals: number;
  pendingRewardsCount: number;
  pendingRewardsAmount: number;
  totalRewardsEarned: number;
  availableStoreCredit: number;
  history: Array<{
    id: string;
    status: string;
    orderReference: string | null;
    welcomeDiscountAmount: number;
    rewardAmount: number;
    createdAt: string;
  }>;
}

export function ScentCircleCard() {
  const [summary, setSummary] = useState<ScentCircleSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let active = true;
    fetch("/api/storefront/account/referrals", { cache: "no-store" })
      .then((res) => res.json())
      .then((json) => {
        if (active && json?.success && json.data) {
          setSummary(json.data);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  if (loading || !summary || !summary.programActive) {
    return null;
  }

  const handleCopy = () => {
    if (!summary.referralCode) return;
    navigator.clipboard?.writeText(summary.referralCode);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="border border-black bg-[#0A0A0A] text-white p-6 sm:p-8 space-y-5">
      <div className="flex items-start justify-between gap-4 border-b border-white/15 pb-4">
        <div className="space-y-1">
          <div className="inline-flex items-center gap-2 sf-mono text-[10px] uppercase tracking-[0.22em] text-neutral-400">
            <Gift className="w-3.5 h-3.5" />
            <span>Avencia Scent Circle</span>
          </div>
          <h3 className="sf-serif text-3xl text-white">Share &amp; Earn Credit</h3>
          <p className="text-xs text-neutral-400 leading-relaxed">
            Invite friends with your personal code. Once their order is confirmed and completed,
            your store credit posts automatically.
          </p>
        </div>
      </div>

      {summary.referralCode && (
        <div className="border border-white/20 bg-white/5 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="sf-mono text-[9px] uppercase tracking-[0.2em] text-neutral-400">
              Your Referral Code
            </div>
            <div className="sf-mono text-xl font-semibold tracking-wider text-white mt-0.5">
              {summary.referralCode}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleCopy}
              className="h-9 px-4 border border-white/30 bg-transparent text-white hover:bg-white hover:text-black sf-mono text-[10px] uppercase tracking-[0.18em] inline-flex items-center gap-1.5 transition-colors"
            >
              {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? "Copied" : "Copy"}</span>
            </button>
            {summary.shareWhatsAppUrl && (
              <a
                href={summary.shareWhatsAppUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="h-9 px-4 bg-white text-black hover:bg-neutral-200 sf-mono text-[10px] uppercase tracking-[0.18em] font-medium inline-flex items-center gap-1.5 transition-colors"
              >
                <Share2 className="w-3.5 h-3.5" />
                <span>Share on WhatsApp</span>
              </a>
            )}
          </div>
        </div>
      )}

      <div className="grid grid-cols-3 gap-3">
        <div className="border border-white/15 p-3">
          <div className="sf-mono text-[9px] uppercase tracking-[0.16em] text-neutral-400">
            Successful
          </div>
          <div className="sf-mono text-xl font-semibold mt-1">{summary.successfulReferrals}</div>
        </div>
        <div className="border border-white/15 p-3">
          <div className="sf-mono text-[9px] uppercase tracking-[0.16em] text-neutral-400">
            Pending
          </div>
          <div className="sf-mono text-xl font-semibold mt-1">
            {formatCurrency(summary.pendingRewardsAmount)}
          </div>
        </div>
        <div className="border border-white/15 p-3">
          <div className="sf-mono text-[9px] uppercase tracking-[0.16em] text-neutral-400">
            Store Credit
          </div>
          <div className="sf-mono text-xl font-semibold mt-1">
            {formatCurrency(summary.availableStoreCredit)}
          </div>
        </div>
      </div>

      {summary.history.length > 0 && (
        <div className="border-t border-white/15 pt-4 space-y-2">
          <div className="sf-mono text-[10px] uppercase tracking-[0.2em] text-neutral-400">
            Referral Activity
          </div>
          <div className="divide-y divide-white/10">
            {summary.history.slice(0, 5).map((item) => (
              <div key={item.id} className="py-2 flex items-center justify-between text-xs">
                <div>
                  <span className="sf-mono text-neutral-200">{item.orderReference || "Order"}</span>
                  <span className="sf-mono text-[10px] text-neutral-400 ml-2">
                    ({item.status})
                  </span>
                </div>
                <span className="sf-mono text-white">
                  {item.status === "REVERSED" || item.status === "CANCELLED"
                    ? "Cancelled"
                    : `+${formatCurrency(item.rewardAmount)}`}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
