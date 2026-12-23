"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  CheckCircle2,
  ExternalLink,
  MessageSquare,
  RefreshCw,
  Search,
  ShieldCheck,
  ShieldOff,
  Star,
  XCircle,
} from "lucide-react";
import { Badge, Button, Card, EmptyState } from "@/components/ui";
import { formatCurrency } from "@/lib/utils";
import { triggerClientSync } from "@/lib/sync/client-sync";
import {
  REVIEW_LONGEVITY_OPTIONS,
  REVIEW_PROJECTION_OPTIONS,
  type ReviewLongevityType,
  type ReviewProjectionType,
  type VerifiedReviewStatusType,
} from "@/lib/services/verified-reviews-core";

const LONGEVITY_LABELS = new Map<ReviewLongevityType, string>(
  REVIEW_LONGEVITY_OPTIONS.map((o) => [o.value, o.label])
);
const PROJECTION_LABELS = new Map<ReviewProjectionType, string>(
  REVIEW_PROJECTION_OPTIONS.map((o) => [o.value, o.label])
);

interface ReviewMetrics {
  requestsSent: number;
  submitted: number;
  awaitingApproval: number;
  approved: number;
  rejected: number;
  averageApprovedRating: number | null;
}

export function VerifiedReviewsPanel() {
  const [subTab, setSubTab] = useState<"MODERATION" | "ELIGIBLE">("MODERATION");
  const [moderationStatus, setModerationStatus] = useState<
    "ALL" | "SUBMITTED" | "APPROVED" | "REJECTED" | "REQUESTED"
  >("ALL");
  const [eligibleStatus, setEligibleStatus] = useState<
    "ALL" | VerifiedReviewStatusType
  >("ALL");
  const [search, setSearch] = useState("");

  const [metrics, setMetrics] = useState<ReviewMetrics>({
    requestsSent: 0,
    submitted: 0,
    awaitingApproval: 0,
    approved: 0,
    rejected: 0,
    averageApprovedRating: null,
  });
  const [moderationRows, setModerationRows] = useState<any[]>([]);
  const [eligibleRows, setEligibleRows] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmedDeliveryMap, setConfirmedDeliveryMap] = useState<
    Record<string, boolean>
  >({});
  const [banner, setBanner] = useState<{
    type: "success" | "error";
    text: string;
    whatsappUrl?: string;
    reviewUrl?: string;
  } | null>(null);

  const fetchData = useCallback(async (opts?: { silent?: boolean }) => {
    if (!opts?.silent) {
      setLoading(true);
    }
    try {
      const [metricsRes, eligibleRes] = await Promise.all([
        fetch(`/api/feedback/verified-reviews/metrics?status=${moderationStatus}`, {
          cache: "no-store",
        }),
        fetch(
          `/api/feedback/verified-reviews/eligible?reviewStatus=${eligibleStatus}&search=${encodeURIComponent(
            search
          )}`,
          { cache: "no-store" }
        ),
      ]);
      const [metricsJson, eligibleJson] = await Promise.all([
        metricsRes.json(),
        eligibleRes.json(),
      ]);

      if (metricsJson.success && metricsJson.data) {
        setMetrics(metricsJson.data.metrics);
        setModerationRows(metricsJson.data.reviews || []);
      }
      if (eligibleJson.success && Array.isArray(eligibleJson.data)) {
        setEligibleRows(eligibleJson.data);
      }
    } catch (err: any) {
      if (!opts?.silent) {
        setBanner({
          type: "error",
          text: err?.message || "Failed to load verified reviews.",
        });
      }
    } finally {
      if (!opts?.silent) {
        setLoading(false);
      }
    }
  }, [moderationStatus, eligibleStatus, search]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  // Live instant reflection when customers submit reviews or sales complete (same pattern as Online Orders)
  useEffect(() => {
    const handleSilentSync = () => {
      if (typeof document !== "undefined" && document.visibilityState === "visible") {
        fetchData({ silent: true });
      }
    };

    window.addEventListener("avencia:sync:feedback", handleSilentSync);
    window.addEventListener("avencia:sync:sales", handleSilentSync);
    window.addEventListener("focus", handleSilentSync);
    document.addEventListener("visibilitychange", handleSilentSync);

    const interval = setInterval(handleSilentSync, 5000);

    return () => {
      window.removeEventListener("avencia:sync:feedback", handleSilentSync);
      window.removeEventListener("avencia:sync:sales", handleSilentSync);
      window.removeEventListener("focus", handleSilentSync);
      document.removeEventListener("visibilitychange", handleSilentSync);
      clearInterval(interval);
    };
  }, [fetchData]);

  const handleRequestReview = async (saleItemId: string) => {
    if (!confirmedDeliveryMap[saleItemId]) {
      setBanner({
        type: "error",
        text: "Please tick the confirmation box verifying the customer has received or collected this perfume first.",
      });
      return;
    }

    setBusyId(saleItemId);
    setBanner(null);
    try {
      const res = await fetch("/api/feedback/verified-reviews/request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          saleItemId,
          confirmDeliveryReceived: true,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json?.error || "Failed to prepare review request.");
      }
      const { whatsappUrl, reviewUrl } = json.data;
      setBanner({
        type: "success",
        text: "Review invitation link generated (expires in 30 days). Click below to send manually via WhatsApp.",
        whatsappUrl,
        reviewUrl,
      });
      if (whatsappUrl) {
        window.open(whatsappUrl, "_blank", "noopener,noreferrer");
      }
      triggerClientSync("feedback");
      await fetchData({ silent: true });
    } catch (err: any) {
      setBanner({
        type: "error",
        text: err?.message || "Failed to prepare review request.",
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleReissue = async (feedbackId: string) => {
    setBusyId(feedbackId);
    setBanner(null);
    try {
      const res = await fetch(
        `/api/feedback/verified-reviews/${feedbackId}/reissue`,
        { method: "POST" }
      );
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json?.error || "Failed to reissue review link.");
      }
      const { whatsappUrl, reviewUrl } = json.data;
      setBanner({
        type: "success",
        text: "New 30-day review link issued. Previous link is now invalid.",
        whatsappUrl,
        reviewUrl,
      });
      if (whatsappUrl) {
        window.open(whatsappUrl, "_blank", "noopener,noreferrer");
      }
      triggerClientSync("feedback");
      await fetchData({ silent: true });
    } catch (err: any) {
      setBanner({
        type: "error",
        text: err?.message || "Failed to reissue review link.",
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleRevoke = async (feedbackId: string) => {
    setBusyId(feedbackId);
    setBanner(null);
    try {
      const res = await fetch(
        `/api/feedback/verified-reviews/${feedbackId}/revoke`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ reason: "Revoked by business owner" }),
        }
      );
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json?.error || "Failed to revoke review link.");
      }
      setBanner({
        type: "success",
        text: "Review invitation link has been revoked.",
      });
      triggerClientSync("feedback");
      await fetchData({ silent: true });
    } catch (err: any) {
      setBanner({
        type: "error",
        text: err?.message || "Failed to revoke review link.",
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleModerate = async (
    feedbackId: string,
    decision: "APPROVE" | "REJECT"
  ) => {
    setBusyId(feedbackId);
    setBanner(null);
    try {
      const res = await fetch(
        `/api/feedback/verified-reviews/${feedbackId}/moderate`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ decision }),
        }
      );
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json?.error || "Failed to moderate review.");
      }
      setBanner({
        type: "success",
        text:
          decision === "APPROVE"
            ? "Review approved and published to the storefront product page."
            : "Review rejected and hidden from public display.",
      });
      triggerClientSync("feedback");
      await fetchData({ silent: true });
    } catch (err: any) {
      setBanner({
        type: "error",
        text: err?.message || "Failed to moderate review.",
      });
    } finally {
      setBusyId(null);
    }
  };

  const statusBadgeVariant = (status: string) => {
    switch (status) {
      case "APPROVED":
        return "success";
      case "SUBMITTED":
        return "warning";
      case "REQUESTED":
        return "info";
      case "REJECTED":
        return "destructive";
      default:
        return "secondary";
    }
  };

  return (
    <div className="space-y-5">
      {/* KPI Metrics Row */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
        <Card className="p-3.5 border-border">
          <div className="text-[11px] text-muted-foreground uppercase tracking-wider">
            Requests Sent
          </div>
          <div className="text-2xl font-bold text-foreground mt-1">
            {metrics.requestsSent}
          </div>
        </Card>
        <Card className="p-3.5 border-border">
          <div className="text-[11px] text-muted-foreground uppercase tracking-wider">
            Submitted
          </div>
          <div className="text-2xl font-bold text-foreground mt-1">
            {metrics.submitted}
          </div>
        </Card>
        <Card className="p-3.5 border-border">
          <div className="text-[11px] text-muted-foreground uppercase tracking-wider">
            Awaiting Approval
          </div>
          <div className="text-2xl font-bold text-amber-600 dark:text-amber-400 mt-1">
            {metrics.awaitingApproval}
          </div>
        </Card>
        <Card className="p-3.5 border-border">
          <div className="text-[11px] text-muted-foreground uppercase tracking-wider">
            Approved
          </div>
          <div className="text-2xl font-bold text-emerald-600 dark:text-emerald-400 mt-1">
            {metrics.approved}
          </div>
        </Card>
        <Card className="p-3.5 border-border">
          <div className="text-[11px] text-muted-foreground uppercase tracking-wider">
            Rejected
          </div>
          <div className="text-2xl font-bold text-rose-600 dark:text-rose-400 mt-1">
            {metrics.rejected}
          </div>
        </Card>
        <Card className="p-3.5 border-border">
          <div className="text-[11px] text-muted-foreground uppercase tracking-wider">
            Avg Approved Rating
          </div>
          <div className="text-2xl font-bold text-foreground mt-1 flex items-center gap-1.5">
            <span>
              {metrics.averageApprovedRating !== null
                ? metrics.averageApprovedRating.toFixed(1)
                : "—"}
            </span>
            <Star className="w-4 h-4 fill-current text-amber-500" />
          </div>
        </Card>
      </div>

      {/* Status Banner */}
      {banner && (
        <div
          className={`p-3.5 rounded-lg border text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
            banner.type === "error"
              ? "bg-destructive/10 border-destructive/30 text-destructive"
              : "bg-emerald-500/10 border-emerald-500/30 text-foreground"
          }`}
        >
          <span>{banner.text}</span>
          <div className="flex items-center gap-2 shrink-0">
            {banner.whatsappUrl && (
              <a
                href={banner.whatsappUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-primary text-primary-foreground text-[11px] font-medium"
              >
                <MessageSquare className="w-3.5 h-3.5" />
                Open WhatsApp
                <ExternalLink className="w-3 h-3" />
              </a>
            )}
          </div>
        </div>
      )}

      {/* Sub-navigation */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setSubTab("MODERATION")}
            className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors ${
              subTab === "MODERATION"
                ? "bg-primary text-primary-foreground"
                : "bg-secondary/60 text-muted-foreground hover:text-foreground"
            }`}
          >
            Moderation Queue ({moderationRows.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab("ELIGIBLE")}
            className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors ${
              subTab === "ELIGIBLE"
                ? "bg-primary text-primary-foreground"
                : "bg-secondary/60 text-muted-foreground hover:text-foreground"
            }`}
          >
            Eligible Completed Purchases ({eligibleRows.length})
          </button>
        </div>

        <Button
          size="sm"
          variant="outline"
          onClick={() => fetchData()}
          leftIcon={<RefreshCw className="w-3.5 h-3.5" />}
        >
          Refresh
        </Button>
      </div>

      {subTab === "MODERATION" ? (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-1.5">
            {(["ALL", "SUBMITTED", "APPROVED", "REJECTED", "REQUESTED"] as const).map(
              (st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setModerationStatus(st)}
                  className={`px-2.5 py-1 rounded text-[11px] font-medium border transition-colors ${
                    moderationStatus === st
                      ? "bg-primary text-primary-foreground border-primary"
                      : "bg-card text-muted-foreground border-border hover:text-foreground"
                  }`}
                >
                  {st.replace("_", " ")}
                </button>
              )
            )}
          </div>

          {loading ? (
            <div className="py-10 text-center text-xs text-muted-foreground">
              Loading verified reviews...
            </div>
          ) : moderationRows.length === 0 ? (
            <EmptyState
              title="No verified reviews in this view"
              description="Send review invitations from the Eligible Completed Purchases tab once customers have received their perfumes."
            />
          ) : (
            <div className="space-y-3">
              {moderationRows.map((row) => (
                <Card key={row.id} className="p-4 border-border space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-semibold text-foreground">
                          {row.productName}
                        </span>
                        <Badge variant={statusBadgeVariant(row.reviewStatus) as any}>
                          {row.reviewStatus}
                        </Badge>
                        {row.reviewTokenRevokedAt && (
                          <Badge variant="destructive">LINK REVOKED</Badge>
                        )}
                      </div>
                      <div className="text-xs text-muted-foreground">
                        Buyer: <strong className="text-foreground">{row.customerName}</strong>{" "}
                        ({row.reviewerDisplayName})
                        {row.customerPhone ? ` • ${row.customerPhone}` : ""}
                        {row.saleDate
                          ? ` • Purchased ${new Date(row.saleDate).toLocaleDateString()}`
                          : ""}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {["SUBMITTED", "REJECTED"].includes(row.reviewStatus) && (
                        <Button
                          size="sm"
                          isLoading={busyId === row.id}
                          onClick={() => handleModerate(row.id, "APPROVE")}
                          leftIcon={<CheckCircle2 className="w-3.5 h-3.5" />}
                        >
                          Approve & Publish
                        </Button>
                      )}
                      {["SUBMITTED", "APPROVED"].includes(row.reviewStatus) && (
                        <Button
                          size="sm"
                          variant="outline"
                          isLoading={busyId === row.id}
                          onClick={() => handleModerate(row.id, "REJECT")}
                          leftIcon={<XCircle className="w-3.5 h-3.5" />}
                        >
                          {row.reviewStatus === "APPROVED" ? "Hide Review" : "Reject"}
                        </Button>
                      )}
                      {row.reviewStatus === "REQUESTED" && (
                        <>
                          <Button
                            size="sm"
                            variant="outline"
                            isLoading={busyId === row.id}
                            onClick={() => handleReissue(row.id)}
                            leftIcon={<RefreshCw className="w-3.5 h-3.5" />}
                          >
                            Reissue Link
                          </Button>
                          {!row.reviewTokenRevokedAt && (
                            <Button
                              size="sm"
                              variant="outline"
                              isLoading={busyId === row.id}
                              onClick={() => handleRevoke(row.id)}
                              leftIcon={<ShieldOff className="w-3.5 h-3.5" />}
                            >
                              Revoke
                            </Button>
                          )}
                        </>
                      )}
                    </div>
                  </div>

                  {row.rating && (
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-foreground">
                        <Star className="w-3.5 h-3.5 fill-amber-500 text-amber-500" />
                        {row.rating} / 5
                      </span>
                      {row.longevity && (
                        <Badge variant="secondary">
                          Longevity: {LONGEVITY_LABELS.get(row.longevity) || row.longevity}
                        </Badge>
                      )}
                      {row.projection && (
                        <Badge variant="secondary">
                          Projection: {PROJECTION_LABELS.get(row.projection) || row.projection}
                        </Badge>
                      )}
                    </div>
                  )}

                  {row.comments && (
                    <p className="text-sm text-foreground/90 bg-secondary/40 p-3 rounded-md border border-border">
                      &ldquo;{row.comments}&rdquo;
                    </p>
                  )}
                </Card>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
            <div className="relative flex-1 max-w-sm">
              <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search customer, phone, or perfume..."
                className="w-full h-9 pl-9 pr-3 rounded-md border border-border bg-background text-xs"
              />
            </div>

            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  "ALL",
                  "NOT_REQUESTED",
                  "REQUESTED",
                  "SUBMITTED",
                  "APPROVED",
                  "REJECTED",
                ] as const
              ).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setEligibleStatus(st)}
                  className={`px-2.5 py-1 rounded text-[11px] font-medium border transition-colors ${
                    eligibleStatus === st
                      ? "bg-primary text-primary-foreground border-primary"
                      : "bg-card text-muted-foreground border-border hover:text-foreground"
                  }`}
                >
                  {st.replace("_", " ")}
                </button>
              ))}
            </div>
          </div>

          <div className="p-3 rounded-lg border border-border bg-secondary/40 text-xs text-muted-foreground flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-primary shrink-0" />
            <span>
              Only completed, fully paid, non-voided, unrefunded purchases qualify.
              Confirm the customer has physically received or collected their perfume
              before sending a review request.
            </span>
          </div>

          {loading ? (
            <div className="py-10 text-center text-xs text-muted-foreground">
              Loading eligible purchases...
            </div>
          ) : eligibleRows.length === 0 ? (
            <EmptyState
              title="No eligible completed purchases found"
              description="Completed and fully paid customer sales appear here for verified review invitations."
            />
          ) : (
            <div className="space-y-2.5">
              {eligibleRows.map((item) => {
                const isRequested = item.reviewStatus === "REQUESTED";
                const isDone = ["SUBMITTED", "APPROVED", "REJECTED"].includes(
                  item.reviewStatus
                );
                return (
                  <Card
                    key={item.saleItemId}
                    className="p-4 border-border flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-semibold text-foreground">
                          {item.customerName}
                        </span>
                        <span className="text-xs text-muted-foreground">purchased</span>
                        <span className="text-sm font-semibold text-primary">
                          {item.productName}
                          {item.productSize ? ` (${item.productSize})` : ""}
                        </span>
                        <Badge variant={statusBadgeVariant(item.reviewStatus) as any}>
                          {item.reviewStatus.replace("_", " ")}
                        </Badge>
                        {item.reviewTokenRevokedAt && (
                          <Badge variant="destructive">REVOKED</Badge>
                        )}
                      </div>
                      <div className="text-xs text-muted-foreground">
                        {item.customerPhone || "No phone"} • Qty: {item.netQuantity} •
                        Sale Total: {formatCurrency(item.saleTotal)} •{" "}
                        {new Date(item.saleDate).toLocaleDateString()}
                        {item.deliveryConfirmedAt
                          ? ` • Delivery confirmed ${new Date(
                              item.deliveryConfirmedAt
                            ).toLocaleDateString()}`
                          : ""}
                      </div>
                    </div>

                    <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 shrink-0">
                      {!isDone && !isRequested && (
                        <>
                          <label className="flex items-center gap-2 text-xs text-foreground cursor-pointer select-none">
                            <input
                              type="checkbox"
                              checked={Boolean(confirmedDeliveryMap[item.saleItemId])}
                              onChange={(e) =>
                                setConfirmedDeliveryMap((prev) => ({
                                  ...prev,
                                  [item.saleItemId]: e.target.checked,
                                }))
                              }
                              className="w-3.5 h-3.5 accent-primary"
                            />
                            <span>Customer received / collected perfume</span>
                          </label>
                          <Button
                            size="sm"
                            isLoading={busyId === item.saleItemId}
                            disabled={!confirmedDeliveryMap[item.saleItemId]}
                            onClick={() => handleRequestReview(item.saleItemId)}
                            leftIcon={<MessageSquare className="w-3.5 h-3.5" />}
                          >
                            Request Review on WhatsApp
                          </Button>
                        </>
                      )}

                      {isRequested && item.feedbackId && (
                        <div className="flex items-center gap-2">
                          <Button
                            size="sm"
                            variant="outline"
                            isLoading={busyId === item.feedbackId}
                            onClick={() => handleReissue(item.feedbackId)}
                            leftIcon={<RefreshCw className="w-3.5 h-3.5" />}
                          >
                            Reissue Link
                          </Button>
                          {!item.reviewTokenRevokedAt && (
                            <Button
                              size="sm"
                              variant="outline"
                              isLoading={busyId === item.feedbackId}
                              onClick={() => handleRevoke(item.feedbackId)}
                              leftIcon={<ShieldOff className="w-3.5 h-3.5" />}
                            >
                              Revoke
                            </Button>
                          )}
                        </div>
                      )}

                      {isDone && (
                        <span className="text-xs font-medium text-muted-foreground">
                          {item.rating ? `${item.rating}/5 ★` : "Submitted"}
                        </span>
                      )}
                    </div>
                  </Card>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
