"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Archive,
  BarChart3,
  BellRing,
  Check,
  CheckCircle2,
  Copy,
  Edit3,
  ExternalLink,
  Eye,
  Gift,
  Megaphone,
  MousePointerClick,
  Pause,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  Share2,
  Sparkles,
  Tag,
  Trash2,
  X,
} from "lucide-react";
import { getShareStoreWhatsAppUrl } from "@/lib/mobile/whatsapp";
import { buildStorefrontHomeUrl } from "@/lib/storefront/urls";
import { PageHeader } from "@/components/ui/PageHeader";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Sheet } from "@/components/ui/Sheet";
import { getOptimizedMarketingImageUrl } from "@/lib/media/cloudinary-core";
import {
  formatAccraDateTime,
  MARKETING_CAMPAIGN_STATUS_LABELS,
  MARKETING_CAMPAIGN_TYPE_LABELS,
  type MarketingCampaignStatusValue,
} from "@/lib/marketing/marketing-core";
import type {
  MarketingCampaignActionType,
  OwnerMarketingCampaignView,
} from "@/lib/marketing/service";
import {
  CampaignEditorSheet,
  type DestinationOptions,
} from "@/components/marketing/CampaignEditorSheet";
import { CampaignPreview } from "@/components/marketing/CampaignPreview";
import { PromoCodesTab } from "@/components/marketing/PromoCodesTab";
import { ReferralsTab } from "@/components/marketing/ReferralsTab";

interface MarketingStudioResponse {
  campaigns: OwnerMarketingCampaignView[];
  liveSummary: {
    homepageWinnerId: string | null;
    homepageWinnerName: string | null;
    homepageFallbackCount: number;
    announcementWinnerId: string | null;
    announcementWinnerName: string | null;
    announcementFallbackCount: number;
  };
  kpis: {
    totalCount: number;
    activeCount: number;
    scheduledCount: number;
    pausedCount: number;
    draftCount: number;
    expiredCount: number;
    archivedCount: number;
    totalClicks: number;
  };
  destinationOptions: DestinationOptions;
}

const STATUS_BADGE_STYLES: Record<MarketingCampaignStatusValue, string> = {
  ACTIVE: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30",
  SCHEDULED: "bg-blue-500/15 text-blue-700 dark:text-blue-400 border-blue-500/30",
  DRAFT: "bg-zinc-500/15 text-zinc-700 dark:text-zinc-300 border-zinc-500/30",
  PAUSED: "bg-amber-500/15 text-amber-700 dark:text-amber-400 border-amber-500/30",
  EXPIRED: "bg-rose-500/15 text-rose-700 dark:text-rose-400 border-rose-500/30",
  ARCHIVED: "bg-neutral-500/10 text-neutral-500 border-neutral-500/25",
};

const EMPTY_DESTINATIONS: DestinationOptions = {
  products: [],
  categories: [],
  families: [],
};

export default function MarketingStudioPage() {
  const [activeTab, setActiveTab] = useState<
    "promotions" | "announcements" | "performance" | "promo_codes" | "referrals"
  >("promotions");
  const [data, setData] = useState<MarketingStudioResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"ALL" | MarketingCampaignStatusValue>("ALL");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [copiedStoreLink, setCopiedStoreLink] = useState(false);

  const handleCopyStoreLink = async () => {
    const storeUrl = buildStorefrontHomeUrl();
    try {
      await navigator.clipboard.writeText(storeUrl);
      setCopiedStoreLink(true);
      window.setTimeout(() => setCopiedStoreLink(false), 2000);
    } catch {
      setFeedback(`Online storefront URL: ${storeUrl}`);
    }
  };

  // Editor & preview sheets
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingCampaign, setEditingCampaign] = useState<OwnerMarketingCampaignView | null>(
    null
  );
  const [editorDefaultMode, setEditorDefaultMode] = useState<"promotion" | "announcement">(
    "promotion"
  );
  const [previewCampaign, setPreviewCampaign] = useState<OwnerMarketingCampaignView | null>(
    null
  );

  // Confirmation dialogs
  const [confirmState, setConfirmState] = useState<{
    type: "archive" | "delete";
    campaign: OwnerMarketingCampaignView;
  } | null>(null);

  const loadCampaigns = useCallback(async (opts?: { silent?: boolean }) => {
    if (!opts?.silent) {
      setLoading(true);
      setError(null);
    }
    try {
      const res = await fetch("/api/marketing/campaigns", { cache: "no-store" });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        throw new Error(json?.error || "Failed to load Avencia Marketing Studio.");
      }
      setData(json.data as MarketingStudioResponse);
    } catch (err: any) {
      setError(err?.message || "Could not load marketing campaigns.");
    } finally {
      if (!opts?.silent) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    loadCampaigns();
  }, [loadCampaigns]);

  const handleQuickAction = async (
    campaign: OwnerMarketingCampaignView,
    action: MarketingCampaignActionType
  ) => {
    setBusyId(campaign.id);
    setError(null);
    setFeedback(null);
    try {
      const res = await fetch(`/api/marketing/campaigns/${campaign.id}/actions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          expectedUpdatedAt: campaign.updatedAt,
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        if (res.status === 409) {
          await loadCampaigns({ silent: true });
        }
        throw new Error(json?.error || `Failed to ${action} campaign.`);
      }
      const actionLabels: Record<MarketingCampaignActionType, string> = {
        publish: "published immediately",
        schedule: "scheduled",
        pause: "paused",
        resume: "resumed",
        archive: "archived",
        restore: "restored to Draft",
        duplicate: "duplicated as Draft",
      };
      setFeedback(`"${campaign.name}" ${actionLabels[action]}.`);
      await loadCampaigns({ silent: true });
    } catch (err: any) {
      setError(err?.message || "Action failed.");
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirmDestructive = async () => {
    if (!confirmState) return;
    const { type, campaign } = confirmState;
    setBusyId(campaign.id);
    setError(null);
    setFeedback(null);

    try {
      if (type === "archive") {
        await handleQuickAction(campaign, "archive");
      } else {
        const res = await fetch(`/api/marketing/campaigns/${campaign.id}`, {
          method: "DELETE",
          headers: {
            "x-expected-updated-at": String(campaign.updatedAt),
          },
        });
        const json = await res.json().catch(() => null);
        if (!res.ok || !json?.success) {
          if (res.status === 409) {
            await loadCampaigns({ silent: true });
          }
          throw new Error(json?.error || "Could not delete campaign.");
        }
        setFeedback(`"${campaign.name}" permanently deleted.`);
        await loadCampaigns({ silent: true });
      }
      setConfirmState(null);
    } catch (err: any) {
      setError(err?.message || "Operation failed.");
    } finally {
      setBusyId(null);
    }
  };

  const allCampaigns = useMemo(() => data?.campaigns || [], [data]);

  const filteredCampaigns = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allCampaigns.filter((c) => {
      if (activeTab === "announcements") {
        const isNotice =
          c.placements.includes("ANNOUNCEMENT_BAR") ||
          c.type === "GENERAL_ANNOUNCEMENT";
        if (!isNotice) return false;
      }

      if (statusFilter !== "ALL" && c.effectiveStatus !== statusFilter) {
        return false;
      }

      if (q) {
        const hay = [
          c.name,
          c.headline,
          c.message,
          c.announcementText,
          MARKETING_CAMPAIGN_TYPE_LABELS[c.type],
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }

      return true;
    });
  }, [allCampaigns, activeTab, statusFilter, search]);

  const openCreatePromotion = () => {
    setEditingCampaign(null);
    setEditorDefaultMode("promotion");
    setEditorOpen(true);
  };

  const openCreateAnnouncement = () => {
    setEditingCampaign(null);
    setEditorDefaultMode("announcement");
    setEditorOpen(true);
  };

  const openEdit = (campaign: OwnerMarketingCampaignView) => {
    setEditingCampaign(campaign);
    setEditorDefaultMode(
      campaign.placements.includes("HOMEPAGE_BANNER") ? "promotion" : "announcement"
    );
    setEditorOpen(true);
  };

  const liveSummary = data?.liveSummary;
  const kpis = data?.kpis;

  return (
    <div className="space-y-6">
      <PageHeader
        subtitle="Curate storefront promotions, announcements, artwork, and priority display rules — A Scent Worth Remembering."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/store"
              target="_blank"
              className="h-9 px-3.5 rounded-xl border border-border bg-card text-xs font-medium text-foreground hover:bg-secondary inline-flex items-center gap-1.5"
            >
              <span>View Storefront</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </Link>
            <a
              href={getShareStoreWhatsAppUrl(buildStorefrontHomeUrl())}
              target="_blank"
              rel="noopener noreferrer"
              className="h-9 px-3.5 rounded-xl border border-border bg-card text-xs font-medium text-foreground hover:bg-secondary inline-flex items-center gap-1.5"
            >
              <Share2 className="w-3.5 h-3.5" />
              <span>Share Store</span>
            </a>
            <button
              type="button"
              onClick={handleCopyStoreLink}
              className="h-9 px-3.5 rounded-xl border border-border bg-card text-xs font-medium text-foreground hover:bg-secondary inline-flex items-center gap-1.5"
            >
              {copiedStoreLink ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  <span>Copied Link</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copy Link</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => loadCampaigns()}
              className="h-9 px-3.5 rounded-xl border border-border bg-card text-xs font-medium text-foreground hover:bg-secondary inline-flex items-center gap-1.5"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
              <span>Refresh</span>
            </button>
            {(activeTab === "promotions" || activeTab === "announcements" || activeTab === "performance") && (
              <button
                type="button"
                onClick={
                  activeTab === "announcements" ? openCreateAnnouncement : openCreatePromotion
                }
                className="h-9 px-4 rounded-xl bg-primary hover:bg-primary/90 text-primary-foreground text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>
                  {activeTab === "announcements" ? "New Announcement" : "New Campaign"}
                </span>
              </button>
            )}
          </div>
        }
      />

      {/* Live Storefront Priority Overview */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
        <div className="rounded-2xl border border-border bg-card p-4 flex items-start justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <div className="flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
              <span className="text-[11px] font-bold uppercase tracking-wider text-foreground">
                Live Homepage Banner (#1 Priority)
              </span>
            </div>
            <div className="text-sm font-bold text-foreground truncate">
              {liveSummary?.homepageWinnerName || "No active homepage banner"}
            </div>
            <div className="text-[11px] text-muted-foreground">
              {liveSummary?.homepageWinnerId
                ? `${liveSummary.homepageFallbackCount} eligible fallback ${
                    liveSummary.homepageFallbackCount === 1 ? "campaign" : "campaigns"
                  } queued automatically`
                : "Storefront displays clean editorial layout without a banner."}
            </div>
          </div>

          {liveSummary?.homepageWinnerId && (
            <button
              type="button"
              onClick={() => {
                const winner = allCampaigns.find(
                  (c) => c.id === liveSummary.homepageWinnerId
                );
                if (winner) setPreviewCampaign(winner);
              }}
              className="h-8 px-3 rounded-xl border border-border bg-secondary text-[11px] font-semibold text-foreground hover:bg-secondary/80 inline-flex items-center gap-1.5 shrink-0"
            >
              <Eye className="w-3.5 h-3.5" />
              <span>Preview</span>
            </button>
          )}
        </div>

        <div className="rounded-2xl border border-border bg-card p-4 flex items-start justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <div className="flex items-center gap-2">
              <BellRing className="w-3.5 h-3.5 text-foreground shrink-0" />
              <span className="text-[11px] font-bold uppercase tracking-wider text-foreground">
                Live Announcement Bar (#1 Priority)
              </span>
            </div>
            <div className="text-sm font-bold text-foreground truncate">
              {liveSummary?.announcementWinnerName || "No active announcement notice"}
            </div>
            <div className="text-[11px] text-muted-foreground">
              {liveSummary?.announcementWinnerId
                ? `${liveSummary.announcementFallbackCount} fallback ${
                    liveSummary.announcementFallbackCount === 1 ? "notice" : "notices"
                  } ready if paused or expired`
                : "Top announcement ribbon is hidden until an eligible notice is published."}
            </div>
          </div>

          {liveSummary?.announcementWinnerId && (
            <button
              type="button"
              onClick={() => {
                const winner = allCampaigns.find(
                  (c) => c.id === liveSummary.announcementWinnerId
                );
                if (winner) setPreviewCampaign(winner);
              }}
              className="h-9 sm:h-8 px-3 rounded-xl border border-border bg-secondary text-[11px] font-semibold text-foreground hover:bg-secondary/80 inline-flex items-center gap-1.5 shrink-0"
            >
              <Eye className="w-3.5 h-3.5" />
              <span>Preview</span>
            </button>
          )}
        </div>
      </div>

      {/* Studio Navigation Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
        <div
          role="tablist"
          aria-label="Marketing Studio sections"
          className="inline-flex items-center p-1 rounded-2xl bg-card border border-border"
        >
          {[
            {
              key: "promotions" as const,
              label: "Promotions",
              icon: Sparkles,
              count: kpis?.totalCount,
            },
            {
              key: "announcements" as const,
              label: "Announcements",
              icon: BellRing,
              count: allCampaigns.filter(
                (c) =>
                  c.placements.includes("ANNOUNCEMENT_BAR") ||
                  c.type === "GENERAL_ANNOUNCEMENT"
              ).length,
            },
            {
              key: "performance" as const,
              label: "Performance",
              icon: BarChart3,
              count: kpis?.totalClicks,
            },
            {
              key: "promo_codes" as const,
              label: "Promo Codes & Influencers",
              icon: Tag,
              count: undefined,
            },
            {
              key: "referrals" as const,
              label: "Scent Circle Referrals",
              icon: Gift,
              count: undefined,
            },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveTab(tab.key)}
                className={`h-9 px-4 rounded-xl text-xs font-semibold inline-flex items-center gap-2 transition-colors ${
                  active
                    ? "bg-primary text-primary-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{tab.label}</span>
                {typeof tab.count === "number" && (
                  <span
                    className={`text-[10px] px-1.5 py-0.5 rounded-full ${
                      active
                        ? "bg-primary-foreground/15 text-primary-foreground"
                        : "bg-secondary text-muted-foreground"
                    }`}
                  >
                    {tab.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <div className="text-[11px] text-muted-foreground">
          Priority rule: Highest Priority → Latest Publication → Deterministic ID
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-xs text-destructive flex items-center justify-between gap-2"
        >
          <div className="flex items-center gap-2 min-w-0">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={() => setError(null)}
            aria-label="Dismiss message"
            className="p-1.5 rounded-lg hover:bg-destructive/15 transition-colors shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {feedback && (
        <div
          role="status"
          className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-700 dark:text-emerald-400 flex items-center justify-between gap-2"
        >
          <div className="flex items-center gap-2 min-w-0">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{feedback}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            aria-label="Dismiss message"
            className="p-1.5 rounded-lg hover:bg-emerald-500/15 transition-colors shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Promo Codes / Referrals / Performance / Campaigns Switcher */}
      {activeTab === "promo_codes" ? (
        <PromoCodesTab />
      ) : activeTab === "referrals" ? (
        <ReferralsTab />
      ) : activeTab === "performance" ? (
        <div className="space-y-5">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="rounded-2xl border border-border bg-card p-4">
              <div className="text-[11px] font-medium text-muted-foreground">Total CTA Clicks</div>
              <div className="text-2xl font-bold text-foreground mt-1">
                {kpis?.totalClicks ?? 0}
              </div>
              <div className="text-[10px] text-muted-foreground mt-0.5">
                Verified storefront clicks
              </div>
            </div>
            <div className="rounded-2xl border border-border bg-card p-4">
              <div className="text-[11px] font-medium text-muted-foreground">Active Campaigns</div>
              <div className="text-2xl font-bold text-foreground mt-1">
                {kpis?.activeCount ?? 0}
              </div>
              <div className="text-[10px] text-muted-foreground mt-0.5">
                Eligible for storefront display
              </div>
            </div>
            <div className="rounded-2xl border border-border bg-card p-4">
              <div className="text-[11px] font-medium text-muted-foreground">Scheduled</div>
              <div className="text-2xl font-bold text-foreground mt-1">
                {kpis?.scheduledCount ?? 0}
              </div>
              <div className="text-[10px] text-muted-foreground mt-0.5">
                Queued by start time (GMT)
              </div>
            </div>
            <div className="rounded-2xl border border-border bg-card p-4">
              <div className="text-[11px] font-medium text-muted-foreground">Paused / Expired</div>
              <div className="text-2xl font-bold text-foreground mt-1">
                {(kpis?.pausedCount ?? 0) + (kpis?.expiredCount ?? 0)}
              </div>
              <div className="text-[10px] text-muted-foreground mt-0.5">
                Excluded from public display
              </div>
            </div>
          </div>

          <div className="rounded-2xl border border-border bg-card overflow-hidden">
            <div className="px-4 py-3 border-b border-border flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-foreground">Campaign Click Performance</h3>
                <p className="text-[11px] text-muted-foreground">
                  Reliable server-recorded CTA clicks per campaign. Impression &amp; CTR telemetry is
                  scoped as a future enhancement to keep storefront pages ultra-fast.
                </p>
              </div>
            </div>

            {allCampaigns.length === 0 ? (
              <div className="p-10 text-center text-xs text-muted-foreground">
                No campaigns created yet. Create a promotion or announcement to track CTA clicks.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-secondary/60 text-muted-foreground text-[11px] uppercase tracking-wider">
                    <tr>
                      <th className="px-4 py-3 font-semibold">Campaign</th>
                      <th className="px-4 py-3 font-semibold">Status</th>
                      <th className="px-4 py-3 font-semibold">Priority</th>
                      <th className="px-4 py-3 font-semibold">Schedule Window (Accra)</th>
                      <th className="px-4 py-3 font-semibold text-right">CTA Clicks</th>
                      <th className="px-4 py-3 font-semibold">Last Click</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {allCampaigns.map((c) => (
                      <tr key={c.id} className="hover:bg-secondary/30">
                        <td className="px-4 py-3">
                          <div className="font-semibold text-foreground">{c.name}</div>
                          <div className="text-[11px] text-muted-foreground">
                            {MARKETING_CAMPAIGN_TYPE_LABELS[c.type]}
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                              STATUS_BADGE_STYLES[c.effectiveStatus]
                            }`}
                          >
                            {MARKETING_CAMPAIGN_STATUS_LABELS[c.effectiveStatus]}
                          </span>
                        </td>
                        <td className="px-4 py-3 font-mono font-semibold">{c.priority}</td>
                        <td className="px-4 py-3 text-[11px] text-muted-foreground">
                          <div>Start: {formatAccraDateTime(c.startsAt)}</div>
                          <div>End: {formatAccraDateTime(c.endsAt)}</div>
                        </td>
                        <td className="px-4 py-3 text-right font-bold text-foreground">
                          <span className="inline-flex items-center gap-1">
                            <MousePointerClick className="w-3.5 h-3.5 text-muted-foreground" />
                            {c.ctaClicks ?? 0}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-[11px] text-muted-foreground">
                          {formatAccraDateTime(c.lastClickedAt)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      ) : (
        /* Promotions & Announcements Workspace */
        <div className="space-y-4">
          {/* Search & Status Filters */}
          <div className="rounded-2xl border border-border bg-card p-4 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-muted-foreground absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={
                    activeTab === "announcements"
                      ? "Search announcements..."
                      : "Search campaigns by name, headline, message, or type..."
                  }
                  className="w-full h-10 pl-10 pr-4 rounded-xl border border-border bg-background text-xs text-foreground"
                />
              </div>

              {activeTab === "announcements" && (
                <button
                  type="button"
                  onClick={openCreateAnnouncement}
                  className="h-10 px-4 rounded-xl border border-border bg-secondary text-foreground text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:bg-secondary/80"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Quick Notice (No Artwork Needed)</span>
                </button>
              )}
            </div>

            <div className="flex flex-wrap gap-1.5">
              {(["ALL", "ACTIVE", "SCHEDULED", "DRAFT", "PAUSED", "EXPIRED", "ARCHIVED"] as const).map(
                (st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setStatusFilter(st)}
                    className={`px-3 py-1.5 rounded-full text-[11px] font-medium border transition-colors ${
                      statusFilter === st
                        ? "bg-primary text-primary-foreground border-primary"
                        : "bg-secondary/60 text-muted-foreground border-border hover:text-foreground"
                    }`}
                  >
                    {st === "ALL" ? "All Statuses" : MARKETING_CAMPAIGN_STATUS_LABELS[st]}
                  </button>
                )
              )}
            </div>
          </div>

          {/* Campaign List */}
          {loading ? (
            <div className="space-y-3">
              {[1, 2, 3].map((idx) => (
                <div
                  key={idx}
                  className="h-32 rounded-2xl border border-border bg-card animate-pulse"
                />
              ))}
            </div>
          ) : filteredCampaigns.length === 0 ? (
            <div className="rounded-2xl border border-border bg-card p-12 text-center space-y-3">
              <Megaphone className="w-8 h-8 mx-auto text-muted-foreground/60" />
              <div className="text-sm font-bold text-foreground">
                {activeTab === "announcements"
                  ? "No announcements match your filter"
                  : "No marketing campaigns yet"}
              </div>
              <p className="text-xs text-muted-foreground max-w-md mx-auto">
                {activeTab === "announcements"
                  ? "Publish concise notices for holiday hours, Accra delivery updates, or new perfume arrivals without designing banner artwork."
                  : "Create your first seasonal promotion, new arrival highlight, or discount spotlight to engage storefront visitors."}
              </p>
              <div className="pt-1">
                <button
                  type="button"
                  onClick={
                    activeTab === "announcements"
                      ? openCreateAnnouncement
                      : openCreatePromotion
                  }
                  className="h-9 px-4 rounded-xl bg-primary text-primary-foreground text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-primary/90"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>
                    {activeTab === "announcements"
                      ? "Create Announcement"
                      : "Create First Campaign"}
                  </span>
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              {filteredCampaigns.map((campaign) => {
                const thumbSrc = campaign.imageUrl
                  ? getOptimizedMarketingImageUrl(campaign.imageUrl, "thumb") ||
                    campaign.imageUrl
                  : null;
                const isBusy = busyId === campaign.id;

                return (
                  <div
                    key={campaign.id}
                    className={`rounded-2xl border bg-card p-4 transition-all ${
                      campaign.isLiveHomepageWinner || campaign.isLiveAnnouncementWinner
                        ? "border-primary/50 ring-1 ring-primary/20"
                        : "border-border"
                    }`}
                  >
                    <div className="flex flex-col md:flex-row gap-4 justify-between">
                      {/* Left: Optional Artwork + Campaign Metadata */}
                      <div className="flex items-start gap-3.5 min-w-0 flex-1">
                        {campaign.placements.includes("HOMEPAGE_BANNER") && (
                          <div className="w-20 h-20 rounded-xl overflow-hidden border border-border bg-secondary shrink-0 flex items-center justify-center">
                            {thumbSrc ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                src={thumbSrc}
                                alt={campaign.name}
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <span className="text-[9px] font-semibold uppercase tracking-wider text-muted-foreground text-center px-1">
                                Editorial
                              </span>
                            )}
                          </div>
                        )}

                        <div className="min-w-0 flex-1 space-y-1.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${
                                STATUS_BADGE_STYLES[campaign.effectiveStatus]
                              }`}
                            >
                              {MARKETING_CAMPAIGN_STATUS_LABELS[campaign.effectiveStatus]}
                            </span>

                            <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-secondary text-foreground border border-border">
                              Priority {campaign.priority}
                            </span>

                            {campaign.isLiveHomepageWinner && (
                              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-primary text-primary-foreground">
                                #1 LIVE ON HOMEPAGE
                              </span>
                            )}

                            {!campaign.isLiveHomepageWinner &&
                              campaign.homepageRank &&
                              campaign.homepageRank > 1 && (
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-blue-500/10 text-blue-700 dark:text-blue-400 border border-blue-500/25">
                                  Homepage Fallback #{campaign.homepageRank}
                                </span>
                              )}

                            {campaign.isLiveAnnouncementWinner && (
                              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-600 text-white">
                                #1 LIVE ANNOUNCEMENT
                              </span>
                            )}

                            {!campaign.isLiveAnnouncementWinner &&
                              campaign.announcementRank &&
                              campaign.announcementRank > 1 && (
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-blue-500/10 text-blue-700 dark:text-blue-400 border border-blue-500/25">
                                  Notice Fallback #{campaign.announcementRank}
                                </span>
                              )}
                          </div>

                          <div>
                            <h3 className="text-sm font-bold text-foreground truncate">
                              {campaign.name}
                            </h3>
                            <div className="text-xs text-muted-foreground mt-0.5 line-clamp-1">
                              {campaign.headline || campaign.announcementText || "No public copy"}
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-muted-foreground">
                            <span>{MARKETING_CAMPAIGN_TYPE_LABELS[campaign.type]}</span>
                            <span>
                              Placements:{" "}
                              {campaign.placements
                                .map((p) =>
                                  p === "HOMEPAGE_BANNER" ? "Homepage Banner" : "Announcement Bar"
                                )
                                .join(" + ")}
                            </span>
                            <span>
                              CTA: {campaign.resolvedHref ? campaign.resolvedHref : "No link"}
                            </span>
                            <span>Clicks: {campaign.ctaClicks ?? 0}</span>
                          </div>

                          {(campaign.startsAt || campaign.endsAt) && (
                            <div className="text-[11px] text-muted-foreground">
                              Schedule: {formatAccraDateTime(campaign.startsAt)} →{" "}
                              {formatAccraDateTime(campaign.endsAt)}
                            </div>
                          )}

                          {campaign.destinationWarning && (
                            <div className="text-[11px] text-amber-600 dark:text-amber-400 flex items-center gap-1.5 pt-0.5">
                              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                              <span>{campaign.destinationWarning}</span>
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Right: Quick Controls */}
                      <div className="flex flex-wrap md:flex-col items-start md:items-end justify-between gap-2 shrink-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setPreviewCampaign(campaign)}
                            className="min-h-[40px] sm:min-h-0 sm:h-8 px-3 sm:px-2.5 rounded-lg border border-border text-[11px] font-medium hover:bg-secondary inline-flex items-center gap-1"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>Preview</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => openEdit(campaign)}
                            className="min-h-[40px] sm:min-h-0 sm:h-8 px-3 sm:px-2.5 rounded-lg border border-border text-[11px] font-medium hover:bg-secondary inline-flex items-center gap-1"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            <span>Edit</span>
                          </button>

                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleQuickAction(campaign, "duplicate")}
                            className="min-h-[40px] sm:min-h-0 sm:h-8 px-3 sm:px-2.5 rounded-lg border border-border text-[11px] font-medium hover:bg-secondary inline-flex items-center gap-1"
                            title="Duplicate campaign"
                          >
                            <Copy className="w-3.5 h-3.5" />
                            <span className="hidden sm:inline">Duplicate</span>
                          </button>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          {(campaign.effectiveStatus === "DRAFT" ||
                            campaign.effectiveStatus === "SCHEDULED") && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleQuickAction(campaign, "publish")}
                              className="min-h-[40px] sm:min-h-0 sm:h-8 px-3 rounded-lg bg-primary text-primary-foreground hover:bg-primary/90 text-[11px] font-semibold inline-flex items-center gap-1"
                            >
                              <Send className="w-3.5 h-3.5" />
                              <span>Publish Now</span>
                            </button>
                          )}

                          {(campaign.effectiveStatus === "ACTIVE" ||
                            campaign.effectiveStatus === "SCHEDULED") && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleQuickAction(campaign, "pause")}
                              className="min-h-[40px] sm:min-h-0 sm:h-8 px-3 rounded-lg border border-amber-500/35 text-amber-700 dark:text-amber-400 hover:bg-amber-500/10 text-[11px] font-semibold inline-flex items-center gap-1"
                            >
                              <Pause className="w-3.5 h-3.5" />
                              <span>Pause</span>
                            </button>
                          )}

                          {campaign.effectiveStatus === "PAUSED" && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleQuickAction(campaign, "resume")}
                              className="min-h-[40px] sm:min-h-0 sm:h-8 px-3 rounded-lg bg-emerald-600 text-white hover:bg-emerald-700 text-[11px] font-semibold inline-flex items-center gap-1"
                            >
                              <Play className="w-3.5 h-3.5" />
                              <span>Resume</span>
                            </button>
                          )}

                          {campaign.effectiveStatus === "ARCHIVED" ? (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleQuickAction(campaign, "restore")}
                              className="min-h-[40px] sm:min-h-0 sm:h-8 px-3 sm:px-2.5 rounded-lg border border-border text-[11px] font-medium hover:bg-secondary inline-flex items-center gap-1"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                              <span>Restore</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => setConfirmState({ type: "archive", campaign })}
                              className="min-h-[40px] sm:min-h-0 sm:h-8 px-3 sm:px-2.5 rounded-lg border border-border text-[11px] font-medium text-muted-foreground hover:text-foreground hover:bg-secondary inline-flex items-center gap-1"
                            >
                              <Archive className="w-3.5 h-3.5" />
                              <span>Archive</span>
                            </button>
                          )}

                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => setConfirmState({ type: "delete", campaign })}
                            className="min-h-[40px] min-w-[40px] sm:min-h-0 sm:min-w-0 sm:h-8 px-2.5 rounded-lg border border-destructive/30 text-destructive hover:bg-destructive/10 text-[11px] font-medium inline-flex items-center justify-center gap-1"
                            aria-label={`Delete ${campaign.name}`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Create / Edit Campaign Sheet */}
      <CampaignEditorSheet
        isOpen={editorOpen}
        onClose={() => setEditorOpen(false)}
        editingCampaign={editingCampaign}
        defaultMode={editorDefaultMode}
        destinationOptions={data?.destinationOptions || EMPTY_DESTINATIONS}
        onSaved={(msg) => {
          setFeedback(msg);
          loadCampaigns({ silent: true });
        }}
        onReloadRequest={() => loadCampaigns({ silent: true })}
      />

      {/* Quick Preview Sheet */}
      <Sheet
        isOpen={Boolean(previewCampaign)}
        onClose={() => setPreviewCampaign(null)}
        size="full"
        title={previewCampaign ? `Preview — ${previewCampaign.name}` : "Campaign Preview"}
        description="Check desktop and mobile rendering before or after publishing."
      >
        {previewCampaign && (
          <CampaignPreview
            type={previewCampaign.type}
            headline={previewCampaign.headline}
            message={previewCampaign.message}
            announcementText={previewCampaign.announcementText}
            imageUrl={previewCampaign.imageUrl}
            buttonText={previewCampaign.buttonText}
            destinationType={previewCampaign.destinationType}
            placements={previewCampaign.placements}
          />
        )}
      </Sheet>

      {/* Destructive Action Confirmation */}
      <ConfirmDialog
        isOpen={Boolean(confirmState)}
        onClose={() => setConfirmState(null)}
        onConfirm={handleConfirmDestructive}
        isLoading={Boolean(confirmState && busyId === confirmState.campaign.id)}
        variant={confirmState?.type === "delete" ? "destructive" : "warning"}
        title={
          confirmState?.type === "delete"
            ? `Delete "${confirmState.campaign.name}"?`
            : `Archive "${confirmState?.campaign.name}"?`
        }
        message={
          confirmState?.type === "delete"
            ? "This permanently deletes the campaign record and removes its artwork from Cloudinary if no other campaign references it."
            : "Archiving removes this campaign from public display while keeping it for historical reference."
        }
        confirmLabel={confirmState?.type === "delete" ? "Delete Permanently" : "Archive Campaign"}
      />
    </div>
  );
}
