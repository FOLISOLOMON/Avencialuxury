"use client";

import React, { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  PageHeader,
  StatGrid,
  MetricCard,
  Card,
  Badge,
  Button,
  SearchField,
  FilterChips,
  Select,
  Input,
  EmptyState,
  StatGridSkeleton,
  Pagination,
  usePagination,
} from "@/components/ui";
import { formatCurrency } from "@/lib/utils";
import { CustomerProfileSheet } from "@/components/customer-intelligence/CustomerProfileSheet";
import { MatchWhatsAppSheet } from "@/components/customer-intelligence/MatchWhatsAppSheet";
import {
  HeartHandshake,
  Users,
  Sparkles,
  Heart,
  BellRing,
  History,
  RefreshCw,
  Share2,
  ExternalLink,
  XCircle,
  ShieldCheck,
  SlidersHorizontal,
  Plus,
} from "lucide-react";

type TabId = "overview" | "customers" | "preferences" | "interests" | "matches" | "history";

const TABS: Array<{ id: TabId; label: string; icon: React.ReactNode }> = [
  { id: "overview", label: "Overview", icon: <Sparkles className="w-3.5 h-3.5" /> },
  { id: "customers", label: "Customers", icon: <Users className="w-3.5 h-3.5" /> },
  { id: "preferences", label: "Preferences", icon: <SlidersHorizontal className="w-3.5 h-3.5" /> },
  { id: "interests", label: "Interested Products", icon: <Heart className="w-3.5 h-3.5" /> },
  { id: "matches", label: "New Stock Matches", icon: <BellRing className="w-3.5 h-3.5" /> },
  { id: "history", label: "Contact History", icon: <History className="w-3.5 h-3.5" /> },
];

function matchStatusBadgeVariant(status: string): "warning" | "info" | "success" | "gold" | "secondary" | "destructive" {
  switch (status) {
    case "NOT_CONTACTED":
      return "warning";
    case "WHATSAPP_OPENED":
      return "gold";
    case "MARKED_CONTACTED":
    case "CUSTOMER_RESPONDED":
      return "info";
    case "PURCHASED":
      return "success";
    case "NOT_INTERESTED":
    case "DISMISSED":
      return "secondary";
    default:
      return "secondary";
  }
}

function CustomerIntelligenceContent() {
  const searchParams = useSearchParams();
  const urlTab = (searchParams.get("tab") as TabId) || "overview";
  const urlEventId = searchParams.get("eventId") || "";
  const urlCustomerId = searchParams.get("customerId") || "";

  const [activeTab, setActiveTab] = useState<TabId>(
    TABS.some((t) => t.id === urlTab) ? urlTab : "overview"
  );
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [reconciling, setReconciling] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [bannerMsg, setBannerMsg] = useState<string | null>(null);

  // Data states
  const [overview, setOverview] = useState<any>(null);
  const [profiles, setProfiles] = useState<any[]>([]);
  const [interests, setInterests] = useState<any[]>([]);
  const [waitlistGroups, setWaitlistGroups] = useState<any[]>([]);
  const [waitlistViewMode, setWaitlistViewMode] = useState<"GROUPED" | "LIST">("GROUPED");
  const [expandedWaitlistProductId, setExpandedWaitlistProductId] = useState<string | null>(null);
  const [matches, setMatches] = useState<any[]>([]);
  const [contactHistory, setContactHistory] = useState<any[]>([]);
  const [products, setProducts] = useState<any[]>([]);

  // Filters
  const [consentFilter, setConsentFilter] = useState<"ALL" | "OPTED_IN" | "NOT_OPTED_IN">("ALL");
  const [interestStatusFilter, setInterestStatusFilter] = useState<"ALL" | "ACTIVE" | "FULFILLED" | "CANCELLED">("ALL");
  const [matchStatusFilter, setMatchStatusFilter] = useState<string>("ALL");
  const [eventIdFilter, setEventIdFilter] = useState<string>(urlEventId);

  // Quick Add Interest form on Interested Products tab
  const [quickCustId, setQuickCustId] = useState("");
  const [quickProdId, setQuickProdId] = useState("");
  const [quickPriority, setQuickPriority] = useState<"NORMAL" | "HIGH">("NORMAL");
  const [quickNotify, setQuickNotify] = useState(true);
  const [quickNotes, setQuickNotes] = useState("");
  const [addingQuickInterest, setAddingQuickInterest] = useState(false);

  // Sheets
  const [selectedCustomerId, setSelectedCustomerId] = useState<string | null>(urlCustomerId || null);
  const [profileSheetOpen, setProfileSheetOpen] = useState(Boolean(urlCustomerId));
  const [selectedMatch, setSelectedMatch] = useState<any | null>(null);
  const [matchSheetOpen, setMatchSheetOpen] = useState(false);

  useEffect(() => {
    if (urlTab && TABS.some((t) => t.id === urlTab)) {
      setActiveTab(urlTab);
    }
    if (urlEventId) setEventIdFilter(urlEventId);
    if (urlCustomerId) {
      setSelectedCustomerId(urlCustomerId);
      setProfileSheetOpen(true);
    }
  }, [urlTab, urlEventId, urlCustomerId]);

  const fetchAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const matchParams = new URLSearchParams();
      if (eventIdFilter) matchParams.set("eventId", eventIdFilter);
      if (matchStatusFilter !== "ALL") matchParams.set("contactStatus", matchStatusFilter);

      const [ovRes, profRes, intRes, waitlistRes, matchRes, histRes, prodRes] = await Promise.all([
        fetch("/api/customer-intelligence/overview"),
        fetch("/api/customer-intelligence/profiles"),
        fetch(`/api/customer-intelligence/interests?status=${interestStatusFilter}`),
        fetch(`/api/customer-intelligence/waitlist?status=${interestStatusFilter}`),
        fetch(`/api/customer-intelligence/matches?${matchParams.toString()}`),
        fetch("/api/customer-intelligence/contact-history"),
        fetch("/api/products"),
      ]);

      const [ovJson, profJson, intJson, waitlistJson, matchJson, histJson, prodJson] = await Promise.all([
        ovRes.json(),
        profRes.json(),
        intRes.json(),
        waitlistRes.json(),
        matchRes.json(),
        histRes.json(),
        prodRes.json(),
      ]);

      if (ovJson.success) setOverview(ovJson.data);
      if (profJson.success) setProfiles(profJson.data || []);
      if (intJson.success) setInterests(intJson.data || []);
      if (waitlistJson.success) setWaitlistGroups(waitlistJson.data || []);
      if (matchJson.success) setMatches(matchJson.data || []);
      if (histJson.success) setContactHistory(histJson.data || []);
      if (prodJson.success) setProducts(prodJson.data || []);
    } catch (err: any) {
      setError(err.message || "Failed to load Customer Intelligence data");
    } finally {
      setLoading(false);
    }
  }, [eventIdFilter, matchStatusFilter, interestStatusFilter]);

  useEffect(() => {
    fetchAll();
  }, [fetchAll]);

  const handleReconcile = async () => {
    setReconciling(true);
    setBannerMsg(null);
    setError(null);
    try {
      const res = await fetch("/api/customer-intelligence/arrival-events/reconcile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ignoreBackoff: true }),
      });
      const json = await res.json();
      if (!json.success) throw new Error(json.error || "Reconciliation failed");
      const { retries, reconciliation } = json.data;
      setBannerMsg(
        `Recovery complete: retried ${retries.attempted} event(s) (${retries.processed} processed), scanned ${reconciliation.scannedTransactions} purchase txn(s), created ${reconciliation.createdEvents} missing arrival event(s).`
      );
      window.dispatchEvent(new CustomEvent("avencia:sync:customer-intelligence"));
      await fetchAll();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setReconciling(false);
    }
  };

  const handleQuickDismiss = async (matchId: string) => {
    try {
      const res = await fetch(`/api/customer-intelligence/matches/${matchId}/status`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "DISMISSED", dismissReason: "Dismissed from match queue" }),
      });
      const json = await res.json();
      if (!json.success) throw new Error(json.error || "Failed to dismiss match");
      window.dispatchEvent(new CustomEvent("avencia:sync:customer-intelligence"));
      await fetchAll();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleQuickAddInterest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickCustId || !quickProdId) return;
    setAddingQuickInterest(true);
    setError(null);
    try {
      const res = await fetch("/api/customer-intelligence/interests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customerId: quickCustId,
          productId: quickProdId,
          priority: quickPriority,
          source: "CUSTOMER_REQUEST",
          notifyOnRestock: quickNotify,
          notes: quickNotes.trim() || null,
        }),
      });
      const json = await res.json();
      if (!json.success) throw new Error(json.error || "Failed to add request");
      setQuickProdId("");
      setQuickNotes("");
      await fetchAll();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setAddingQuickInterest(false);
    }
  };

  const q = search.trim().toLowerCase();

  const filteredProfiles = useMemo(() => {
    return profiles.filter((p) => {
      if (consentFilter === "OPTED_IN" && !p.consent?.generalNewStockConsent) return false;
      if (consentFilter === "NOT_OPTED_IN" && p.consent?.generalNewStockConsent) return false;
      if (!q) return true;
      const hay = [
        p.customer?.name,
        p.customer?.phone,
        p.customer?.email,
        ...(p.manualPreferences?.preferredBrands || []),
        ...(p.manualPreferences?.fragranceFamilies || []),
        ...(p.manualPreferences?.fragranceNotes || []),
        ...(p.derivedPreferences?.preferredBrands || []).map((x: any) => x.value),
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });
  }, [profiles, consentFilter, q]);

  const filteredInterests = useMemo(() => {
    return interests.filter((i) => {
      if (!q) return true;
      return `${i.customer?.name || ""} ${i.product?.name || ""} ${i.product?.brand || ""} ${i.notes || ""}`
        .toLowerCase()
        .includes(q);
    });
  }, [interests, q]);

  const filteredMatches = useMemo(() => {
    return matches.filter((m) => {
      if (!q) return true;
      return `${m.customer?.name || ""} ${m.customer?.phone || ""} ${m.product?.name || ""} ${m.product?.brand || ""}`
        .toLowerCase()
        .includes(q);
    });
  }, [matches, q]);

  const filteredHistory = useMemo(() => {
    return contactHistory.filter((h) => {
      if (!q) return true;
      return `${h.customer?.name || ""} ${h.product?.name || ""} ${h.newStatus || ""} ${h.note || ""}`
        .toLowerCase()
        .includes(q);
    });
  }, [contactHistory, q]);

  const profilesPg = usePagination(filteredProfiles, 12);
  const matchesPg = usePagination(filteredMatches, 12);

  const kpis = overview?.kpis || {};

  return (
    <div className="space-y-6 pb-10">
      <PageHeader
        title="Customer Intelligence"
        subtitle="Perfume preference profiles, restock wishlists, new-stock matching, and manual WhatsApp outreach"
        icon={HeartHandshake}
        actions={
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              onClick={handleReconcile}
              isLoading={reconciling}
              leftIcon={<RefreshCw className="w-3.5 h-3.5" />}
            >
              Sync &amp; Reconcile
            </Button>
          </div>
        }
      />

      {error && (
        <div className="p-3 rounded-xl bg-destructive/10 border border-destructive/30 text-xs text-destructive font-medium">
          {error}
        </div>
      )}
      {bannerMsg && (
        <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-700 dark:text-emerald-300 font-medium">
          {bannerMsg}
        </div>
      )}

      {/* Navigation Tabs + Search */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <FilterChips
          options={TABS.map((t) => ({
            id: t.id,
            label: t.label,
            icon: t.icon,
            count:
              t.id === "matches"
                ? kpis.pendingMatchesCount
                : t.id === "interests"
                ? kpis.activeInterestsCount
                : undefined,
          }))}
          selected={activeTab}
          onChange={(id) => setActiveTab(id as TabId)}
        />
        <div className="w-full lg:w-72">
          <SearchField
            value={search}
            onChange={setSearch}
            placeholder="Search customer, perfume, brand, note..."
          />
        </div>
      </div>

      {loading && !overview ? (
        <StatGridSkeleton count={4} />
      ) : (
        <>
          {/* TAB 1: OVERVIEW */}
          {activeTab === "overview" && (
            <div className="space-y-6">
              <StatGrid columns={4}>
                <MetricCard
                  variant="hero"
                  label="Pending New-Stock Matches"
                  value={kpis.pendingMatchesCount ?? 0}
                  icon={BellRing}
                  description="Ready for owner review"
                  onClick={() => setActiveTab("matches")}
                />
                <MetricCard
                  label="Opted-In Customers"
                  value={kpis.optedInCustomersCount ?? 0}
                  icon={ShieldCheck}
                  description="General new-stock alert consent"
                  onClick={() => {
                    setConsentFilter("OPTED_IN");
                    setActiveTab("preferences");
                  }}
                />
                <MetricCard
                  label="Active Restock Requests"
                  value={kpis.activeInterestsCount ?? 0}
                  icon={Heart}
                  description="Exact perfume wishlists"
                  onClick={() => setActiveTab("interests")}
                />
                <MetricCard
                  label="Contacted / Purchased"
                  value={`${kpis.contactedCount ?? 0} / ${kpis.purchasedCount ?? 0}`}
                  icon={Share2}
                  description={`${kpis.whatsappOpenedCount ?? 0} WhatsApp opened`}
                  onClick={() => setActiveTab("history")}
                />
              </StatGrid>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                <Card className="p-4 space-y-3 border-border">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-semibold text-foreground">Top Pending Stock Matches</h3>
                    <Button size="sm" variant="ghost" onClick={() => setActiveTab("matches")}>
                      View All
                    </Button>
                  </div>
                  {(overview?.recentMatches || []).length === 0 ? (
                    <EmptyState
                      title="No stock matches yet"
                      description="When genuine new stock arrives via shipments or batches, matching customers will appear here."
                    />
                  ) : (
                    <div className="space-y-2">
                      {(overview?.recentMatches || []).slice(0, 5).map((m: any) => (
                        <div
                          key={m.id}
                          className="flex items-center justify-between gap-3 p-3 rounded-xl border border-border bg-card"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="text-sm font-semibold text-foreground truncate">
                                {m.customer?.name}
                              </span>
                              <Badge variant={m.priorityTier === 1 ? "gold" : "info"}>
                                Tier {m.priorityTier}
                              </Badge>
                              <Badge variant={matchStatusBadgeVariant(m.contactStatus)}>
                                {m.contactStatus.replace(/_/g, " ")}
                              </Badge>
                            </div>
                            <div className="text-xs text-muted-foreground truncate mt-0.5">
                              {m.product?.name} — {(m.matchReasons?.[0]?.label) || "Matched profile"}
                            </div>
                          </div>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              setSelectedMatch(m);
                              setMatchSheetOpen(true);
                            }}
                          >
                            Review
                          </Button>
                        </div>
                      ))}
                    </div>
                  )}
                </Card>

                <Card className="p-4 space-y-3 border-border">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-semibold text-foreground">Recent Stock Arrival Events</h3>
                    {kpis.failedArrivalEventsCount > 0 && (
                      <Badge variant="destructive">{kpis.failedArrivalEventsCount} Failed</Badge>
                    )}
                  </div>
                  {(overview?.recentArrivalEvents || []).length === 0 ? (
                    <EmptyState
                      title="No stock arrival events recorded"
                      description="Stock arrivals from shipments, batch creation, and batch receiving are logged here."
                    />
                  ) : (
                    <div className="space-y-2">
                      {(overview?.recentArrivalEvents || []).map((ev: any) => (
                        <div
                          key={ev.id}
                          className="flex items-center justify-between gap-3 p-3 rounded-xl border border-border bg-card text-xs"
                        >
                          <div className="min-w-0">
                            <div className="font-semibold text-foreground truncate">
                              {ev.product?.name || "Product"} (+{ev.quantityReceived} units)
                            </div>
                            <div className="text-muted-foreground">
                              {ev.sourceType} • {new Date(ev.createdAt).toLocaleString()}
                            </div>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <Badge variant={ev.status === "PROCESSED" ? "success" : ev.status === "FAILED" ? "destructive" : "secondary"}>
                              {ev.status} ({ev.matchCount})
                            </Badge>
                            {ev.matchCount > 0 && (
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => {
                                  setEventIdFilter(ev.id);
                                  setActiveTab("matches");
                                }}
                              >
                                Open
                              </Button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </Card>
              </div>
            </div>
          )}

          {/* TAB 2 & 3: CUSTOMERS & PREFERENCES */}
          {(activeTab === "customers" || activeTab === "preferences") && (
            <div className="space-y-4">
              {activeTab === "preferences" && (
                <FilterChips
                  options={[
                    { id: "ALL", label: "All Customers", count: profiles.length },
                    {
                      id: "OPTED_IN",
                      label: "Opted In (New Stock Alerts)",
                      count: profiles.filter((p) => p.consent?.generalNewStockConsent).length,
                    },
                    {
                      id: "NOT_OPTED_IN",
                      label: "Not Opted In",
                      count: profiles.filter((p) => !p.consent?.generalNewStockConsent).length,
                    },
                  ]}
                  selected={consentFilter}
                  onChange={(v) => setConsentFilter(v as any)}
                />
              )}

              {profilesPg.paginatedItems.length === 0 ? (
                <EmptyState
                  title="No matching customer profiles"
                  description="Try adjusting your search or consent filter."
                />
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {profilesPg.paginatedItems.map((p) => {
                    const m = p.manualPreferences || {};
                    const d = p.derivedPreferences || {};
                    return (
                      <Card key={p.customer.id} className="p-4 space-y-3 border-border">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <h4 className="text-sm font-semibold text-foreground truncate">
                                {p.customer.name}
                              </h4>
                              <Badge variant={p.consent?.generalNewStockConsent ? "success" : "secondary"} dot>
                                {p.consent?.generalNewStockConsent ? "Opted In" : "No General Consent"}
                              </Badge>
                            </div>
                            <p className="text-xs text-muted-foreground mt-0.5">
                              {p.customer.phone || "No phone"} {p.customer.email ? `• ${p.customer.email}` : ""}
                            </p>
                          </div>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              setSelectedCustomerId(p.customer.id);
                              setProfileSheetOpen(true);
                            }}
                          >
                            Edit Profile
                          </Button>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                          <div className="p-2.5 rounded-xl bg-muted/30 border border-border space-y-1">
                            <div className="font-semibold text-foreground">Manual Preferences</div>
                            <div className="text-muted-foreground">
                              Brands: {(m.preferredBrands || []).join(", ") || "—"}
                            </div>
                            <div className="text-muted-foreground">
                              Families: {(m.fragranceFamilies || []).join(", ") || "—"}
                            </div>
                            <div className="text-muted-foreground">
                              Notes: {(m.fragranceNotes || []).join(", ") || "—"}
                            </div>
                            {(m.budgetMin !== null || m.budgetMax !== null) && (
                              <div className="text-muted-foreground">
                                Budget: {m.budgetMin ?? 0} – {m.budgetMax ?? "∞"}
                              </div>
                            )}
                          </div>

                          <div className="p-2.5 rounded-xl bg-muted/20 border border-border space-y-1">
                            <div className="font-semibold text-foreground">
                              Learned ({d.validOrderCount ?? 0} orders / {d.netUnitsCount ?? 0} units)
                            </div>
                            <div className="text-muted-foreground">
                              Brands: {(d.preferredBrands || []).slice(0, 3).map((x: any) => x.value).join(", ") || "—"}
                            </div>
                            <div className="text-muted-foreground">
                              Families: {(d.fragranceFamilies || []).slice(0, 3).map((x: any) => x.value).join(", ") || "—"}
                            </div>
                            <div className="text-muted-foreground">
                              Avg Spend: {d.averageSpend !== null && d.averageSpend !== undefined ? formatCurrency(d.averageSpend) : "—"}
                            </div>
                          </div>
                        </div>

                        {(p.interests || []).length > 0 && (
                          <div className="flex items-center flex-wrap gap-1.5 text-xs">
                            <span className="text-muted-foreground font-medium">Active Requests:</span>
                            {p.interests.map((int: any) => (
                              <Badge key={int.id} variant="gold">
                                {int.product?.name}
                              </Badge>
                            ))}
                          </div>
                        )}
                      </Card>
                    );
                  })}
                </div>
              )}

              {profilesPg.totalPages > 1 && (
                <Pagination
                  page={profilesPg.page}
                  pageSize={profilesPg.pageSize}
                  totalItems={profilesPg.totalItems}
                  onPageChange={profilesPg.setPage}
                  onPageSizeChange={profilesPg.setPageSize}
                  itemLabel="profiles"
                />
              )}
            </div>
          )}

          {/* TAB 4: INTERESTED PRODUCTS */}
          {activeTab === "interests" && (
            <div className="space-y-4">
              <Card className="p-4 border-border space-y-3">
                <div className="text-xs font-semibold text-foreground uppercase tracking-wider">
                  Record New Interested Product / Restock Request
                </div>
                <form onSubmit={handleQuickAddInterest} className="grid grid-cols-1 md:grid-cols-5 gap-2.5 items-end">
                  <Select
                    label="Customer"
                    value={quickCustId}
                    onChange={(e) => setQuickCustId(e.target.value)}
                    options={[
                      { value: "", label: "Select customer..." },
                      ...profiles.map((p) => ({ value: p.customer.id, label: p.customer.name })),
                    ]}
                  />
                  <Select
                    label="Product"
                    value={quickProdId}
                    onChange={(e) => setQuickProdId(e.target.value)}
                    options={[
                      { value: "", label: "Select product..." },
                      ...products.map((p) => ({
                        value: p.id,
                        label: `${p.name}${p.size ? ` (${p.size})` : ""}`,
                      })),
                    ]}
                  />
                  <Select
                    label="Priority"
                    value={quickPriority}
                    onChange={(e) => setQuickPriority(e.target.value as "NORMAL" | "HIGH")}
                    options={[
                      { value: "NORMAL", label: "Normal" },
                      { value: "HIGH", label: "High" },
                    ]}
                  />
                  <Input
                    label="Note"
                    placeholder="Optional request note"
                    value={quickNotes}
                    onChange={(e) => setQuickNotes(e.target.value)}
                  />
                  <div className="flex flex-col gap-1.5">
                    <label className="flex items-center gap-1.5 text-[11px] font-medium text-foreground cursor-pointer">
                      <input
                        type="checkbox"
                        checked={quickNotify}
                        onChange={(e) => setQuickNotify(e.target.checked)}
                        className="w-3.5 h-3.5 accent-primary"
                      />
                      <span>Notify on restock</span>
                    </label>
                    <Button
                      type="submit"
                      size="md"
                      disabled={!quickCustId || !quickProdId}
                      isLoading={addingQuickInterest}
                      leftIcon={<Plus className="w-4 h-4" />}
                    >
                      Save Request
                    </Button>
                  </div>
                </form>
              </Card>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <FilterChips
                  options={[
                    { id: "ALL", label: "All Statuses" },
                    { id: "ACTIVE", label: "Active" },
                    { id: "FULFILLED", label: "Fulfilled" },
                    { id: "CANCELLED", label: "Cancelled" },
                  ]}
                  selected={interestStatusFilter}
                  onChange={(v) => setInterestStatusFilter(v as any)}
                />
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setWaitlistViewMode("GROUPED")}
                    className={`px-2.5 py-1 rounded text-xs font-medium border ${
                      waitlistViewMode === "GROUPED"
                        ? "bg-primary text-primary-foreground border-primary"
                        : "bg-card text-muted-foreground border-border"
                    }`}
                  >
                    By Product ({waitlistGroups.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setWaitlistViewMode("LIST")}
                    className={`px-2.5 py-1 rounded text-xs font-medium border ${
                      waitlistViewMode === "LIST"
                        ? "bg-primary text-primary-foreground border-primary"
                        : "bg-card text-muted-foreground border-border"
                    }`}
                  >
                    All Requests ({filteredInterests.length})
                  </button>
                </div>
              </div>

              {waitlistViewMode === "GROUPED" ? (
                waitlistGroups.length === 0 ? (
                  <EmptyState
                    title="No waitlist demand yet"
                    description="Storefront Notify-Me requests and staff-recorded restock interests appear grouped by product here."
                  />
                ) : (
                  <div className="space-y-3">
                    {waitlistGroups.map((group) => {
                      const isExpanded =
                        expandedWaitlistProductId === group.productId ||
                        waitlistGroups.length <= 3;
                      return (
                        <Card key={group.productId} className="p-4 border-border space-y-3">
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                            <div className="flex items-center gap-3 min-w-0">
                              <div className="w-12 h-14 rounded border border-border bg-secondary/40 overflow-hidden shrink-0 flex items-center justify-center">
                                {group.productImageUrl ? (
                                  // eslint-disable-next-line @next/next/no-img-element
                                  <img
                                    src={group.productImageUrl}
                                    alt={group.productName}
                                    className="w-full h-full object-cover"
                                  />
                                ) : (
                                  <Heart className="w-4 h-4 text-muted-foreground" />
                                )}
                              </div>
                              <div className="min-w-0 space-y-1">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <span className="text-sm font-semibold text-foreground">
                                    {group.productName}
                                    {group.productSize ? ` (${group.productSize})` : ""}
                                  </span>
                                  <Badge variant={group.isInStock ? "success" : "secondary"}>
                                    {group.isInStock
                                      ? `In Stock (${group.availableQuantity})`
                                      : "Out of Stock"}
                                  </Badge>
                                  <Badge variant="gold">
                                    {group.interestedCount} Interested
                                  </Badge>
                                  {group.readyToNotifyCount > 0 && (
                                    <Badge variant="warning">
                                      {group.readyToNotifyCount} Ready to Notify
                                    </Badge>
                                  )}
                                </div>
                                <div className="text-xs text-muted-foreground">
                                  {group.productBrand || "Avencia"} • {group.contactedCount} contacted
                                </div>
                              </div>
                            </div>

                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() =>
                                setExpandedWaitlistProductId(
                                  isExpanded && waitlistGroups.length > 3
                                    ? null
                                    : group.productId
                                )
                              }
                            >
                              {isExpanded ? "Hide Customers" : `View Customers (${group.customers.length})`}
                            </Button>
                          </div>

                          {isExpanded && (
                            <div className="divide-y divide-border border-t border-border pt-2">
                              {group.customers.map((c: any) => {
                                const linkedMatch = c.matchId
                                  ? matches.find((m) => m.id === c.matchId) || null
                                  : null;
                                return (
                                  <div
                                    key={c.interestId}
                                    className="py-2.5 flex flex-col md:flex-row md:items-center justify-between gap-2.5"
                                  >
                                    <div className="space-y-1 min-w-0">
                                      <div className="flex items-center gap-2 flex-wrap">
                                        <span className="text-xs font-semibold text-foreground">
                                          {c.customerName}
                                        </span>
                                        <span className="text-xs text-muted-foreground">
                                          {c.whatsappNumber || "No phone"}
                                        </span>
                                        <Badge variant="outline">
                                          {c.source === "CUSTOMER_REQUEST" ? "Storefront" : "Staff"}
                                        </Badge>
                                        <Badge
                                          variant={
                                            c.contactStatus === "NOT_CONTACTED"
                                              ? "secondary"
                                              : "info"
                                          }
                                        >
                                          {String(c.contactStatus).replace(/_/g, " ")}
                                        </Badge>
                                        {c.identityConflictNote && (
                                          <Badge variant="warning">Identity Review</Badge>
                                        )}
                                      </div>
                                      <div className="text-[11px] text-muted-foreground">
                                        Requested {new Date(c.requestedAt).toLocaleDateString()}
                                        {c.whatsappOpenedAt
                                          ? ` • WhatsApp opened ${new Date(c.whatsappOpenedAt).toLocaleDateString()}`
                                          : ""}
                                        {c.contactedAt
                                          ? ` • Marked contacted ${new Date(c.contactedAt).toLocaleDateString()}`
                                          : ""}
                                      </div>
                                      {c.identityConflictNote && (
                                        <div className="text-[11px] text-amber-600 dark:text-amber-400">
                                          {c.identityConflictNote}
                                        </div>
                                      )}
                                    </div>

                                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                                      {group.isInStock && linkedMatch ? (
                                        <>
                                          <Button
                                            size="sm"
                                            className="bg-emerald-600 hover:bg-emerald-700 text-white border-transparent"
                                            leftIcon={<Share2 className="w-3.5 h-3.5" />}
                                            onClick={() => {
                                              setSelectedMatch(linkedMatch);
                                              setMatchSheetOpen(true);
                                            }}
                                          >
                                            Notify on WhatsApp
                                          </Button>
                                          {c.contactStatus !== "MARKED_CONTACTED" && (
                                            <Button
                                              size="sm"
                                              variant="outline"
                                              onClick={async () => {
                                                await fetch(
                                                  `/api/customer-intelligence/matches/${linkedMatch.id}/status`,
                                                  {
                                                    method: "PATCH",
                                                    headers: { "Content-Type": "application/json" },
                                                    body: JSON.stringify({
                                                      status: "MARKED_CONTACTED",
                                                      note: "Marked contacted from product waitlist",
                                                    }),
                                                  }
                                                );
                                                await fetchAll();
                                              }}
                                            >
                                              Mark Sent
                                            </Button>
                                          )}
                                        </>
                                      ) : group.isInStock && c.manualWhatsAppUrl ? (
                                        <a
                                          href={c.manualWhatsAppUrl}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-medium"
                                        >
                                          <Share2 className="w-3.5 h-3.5" />
                                          <span>WhatsApp</span>
                                        </a>
                                      ) : (
                                        <span className="text-[11px] text-muted-foreground">
                                          Awaiting Stock
                                        </span>
                                      )}
                                      <Button
                                        size="sm"
                                        variant="ghost"
                                        onClick={() => {
                                          setSelectedCustomerId(c.customerId);
                                          setProfileSheetOpen(true);
                                        }}
                                      >
                                        Profile
                                      </Button>
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </Card>
                      );
                    })}
                  </div>
                )
              ) : filteredInterests.length === 0 ? (
                <EmptyState
                  title="No interested product records"
                  description="Record customer restock requests here or from any customer profile."
                />
              ) : (
                <div className="space-y-2.5">
                  {filteredInterests.map((item) => (
                    <Card key={item.id} className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-border">
                      <div className="space-y-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-sm font-semibold text-foreground">
                            {item.customer?.name}
                          </span>
                          <span className="text-xs text-muted-foreground">wants</span>
                          <span className="text-sm font-semibold text-primary">
                            {item.product?.name}
                          </span>
                          <Badge
                            variant={
                              item.status === "ACTIVE"
                                ? "success"
                                : item.status === "FULFILLED"
                                ? "info"
                                : "secondary"
                            }
                          >
                            {item.status}
                          </Badge>
                          {item.priority === "HIGH" && <Badge variant="warning">HIGH</Badge>}
                          {item.notifyOnRestock && <Badge variant="gold">Restock Alert</Badge>}
                        </div>
                        <div className="text-xs text-muted-foreground">
                          {item.requestedPhone || item.customer?.phone || "No phone"} • Recorded {new Date(item.createdAt).toLocaleDateString()}
                          {item.notes ? ` • ${item.notes}` : ""}
                        </div>
                      </div>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setSelectedCustomerId(item.customerId);
                          setProfileSheetOpen(true);
                        }}
                      >
                        Manage
                      </Button>
                    </Card>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* TAB 5: NEW STOCK MATCHES */}
          {activeTab === "matches" && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <FilterChips
                  options={[
                    { id: "ALL", label: "All Active Matches" },
                    { id: "NOT_CONTACTED", label: "Not Contacted" },
                    { id: "WHATSAPP_OPENED", label: "WhatsApp Opened" },
                    { id: "MARKED_CONTACTED", label: "Contacted" },
                    { id: "CUSTOMER_RESPONDED", label: "Responded" },
                    { id: "PURCHASED", label: "Purchased" },
                    { id: "NOT_INTERESTED", label: "Not Interested" },
                    { id: "DISMISSED", label: "Dismissed" },
                  ]}
                  selected={matchStatusFilter}
                  onChange={setMatchStatusFilter}
                />

                {eventIdFilter && (
                  <Button size="sm" variant="ghost" onClick={() => setEventIdFilter("")}>
                    Clear Arrival Filter ({eventIdFilter.slice(-6)})
                  </Button>
                )}
              </div>

              {matchesPg.paginatedItems.length === 0 ? (
                <EmptyState
                  title="No stock matches in this view"
                  description="New stock matches appear automatically when genuine stock arrives for products matching customer requests or opted-in preferences."
                />
              ) : (
                <div className="space-y-3">
                  {matchesPg.paginatedItems.map((m) => (
                    <Card key={m.id} className="p-4 border-border flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                      <div className="space-y-2 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <Badge variant={m.priorityTier === 1 ? "gold" : "info"}>
                            Tier {m.priorityTier}
                          </Badge>
                          <span className="text-sm font-semibold text-foreground">
                            {m.product?.name}
                          </span>
                          {m.product?.sellingPrice !== undefined && (
                            <span className="text-xs font-semibold text-muted-foreground tabular-nums">
                              ({formatCurrency(Number(m.product.sellingPrice))})
                            </span>
                          )}
                          <Badge variant={matchStatusBadgeVariant(m.contactStatus)}>
                            {m.contactStatus.replace(/_/g, " ")}
                          </Badge>
                          {m.arrivalSequence > 1 && (
                            <Badge variant="outline">Arrival #{m.arrivalSequence}</Badge>
                          )}
                        </div>

                        <div className="text-xs text-foreground">
                          <span className="font-semibold">Customer:</span> {m.customer?.name}{" "}
                          <span className="text-muted-foreground">
                            ({m.customer?.phone || "No phone"})
                          </span>
                        </div>

                        <div className="flex flex-wrap gap-1.5">
                          {(Array.isArray(m.matchReasons) ? m.matchReasons : []).map(
                            (r: any, idx: number) => (
                              <Badge key={`${r.code}-${idx}`} variant="secondary">
                                {r.label}
                              </Badge>
                            )
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <Link
                          href={`/products?search=${encodeURIComponent(m.product?.name || "")}`}
                          className="inline-flex items-center gap-1 h-8 px-3 rounded-full border border-border bg-card hover:bg-secondary text-xs font-medium text-foreground"
                        >
                          <span>Open Product</span>
                          <ExternalLink className="w-3 h-3" />
                        </Link>
                        <Button
                          size="sm"
                          className="bg-emerald-600 hover:bg-emerald-700 text-white border-transparent"
                          leftIcon={<Share2 className="w-3.5 h-3.5" />}
                          onClick={() => {
                            setSelectedMatch(m);
                            setMatchSheetOpen(true);
                          }}
                        >
                          Send via WhatsApp
                        </Button>
                        {m.contactStatus !== "DISMISSED" && (
                          <Button
                            size="sm"
                            variant="ghost"
                            leftIcon={<XCircle className="w-3.5 h-3.5 text-muted-foreground" />}
                            onClick={() => handleQuickDismiss(m.id)}
                          >
                            Dismiss
                          </Button>
                        )}
                      </div>
                    </Card>
                  ))}
                </div>
              )}

              {matchesPg.totalPages > 1 && (
                <Pagination
                  page={matchesPg.page}
                  pageSize={matchesPg.pageSize}
                  totalItems={matchesPg.totalItems}
                  onPageChange={matchesPg.setPage}
                  onPageSizeChange={matchesPg.setPageSize}
                  itemLabel="matches"
                />
              )}
            </div>
          )}

          {/* TAB 6: CONTACT HISTORY */}
          {activeTab === "history" && (
            <div className="space-y-3">
              {filteredHistory.length === 0 ? (
                <EmptyState
                  title="No outreach history yet"
                  description="Every manual WhatsApp open and contact status update is recorded here for auditability."
                />
              ) : (
                filteredHistory.map((log) => (
                  <Card key={log.id} className="p-3.5 border-border space-y-1.5 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-semibold text-sm text-foreground">
                          {log.customer?.name}
                        </span>
                        <span className="text-muted-foreground">•</span>
                        <span className="font-medium text-foreground">{log.product?.name}</span>
                        {log.previousStatus && (
                          <span className="text-muted-foreground">
                            {log.previousStatus.replace(/_/g, " ")} →
                          </span>
                        )}
                        <Badge variant={matchStatusBadgeVariant(log.newStatus)}>
                          {log.newStatus.replace(/_/g, " ")}
                        </Badge>
                        {log.whatsAppLog && (
                          <Badge variant="outline">
                            WhatsAppLog: {log.whatsAppLog.status}
                          </Badge>
                        )}
                      </div>
                      <span className="text-muted-foreground">
                        {new Date(log.createdAt).toLocaleString()}
                      </span>
                    </div>
                    {log.note && <div className="text-muted-foreground">{log.note}</div>}
                    {log.preparedMessage && (
                      <div className="p-2 rounded-lg bg-muted/30 border border-border text-muted-foreground line-clamp-2 whitespace-pre-wrap">
                        {log.preparedMessage}
                      </div>
                    )}
                  </Card>
                ))
              )}
            </div>
          )}
        </>
      )}

      <CustomerProfileSheet
        customerId={selectedCustomerId}
        isOpen={profileSheetOpen}
        onClose={() => setProfileSheetOpen(false)}
        products={products}
        onUpdated={fetchAll}
      />

      <MatchWhatsAppSheet
        match={selectedMatch}
        isOpen={matchSheetOpen}
        onClose={() => setMatchSheetOpen(false)}
        onUpdated={fetchAll}
      />
    </div>
  );
}

export default function CustomerIntelligencePage() {
  return (
    <Suspense fallback={<StatGridSkeleton count={4} />}>
      <CustomerIntelligenceContent />
    </Suspense>
  );
}
