"use client";

import React, { useCallback, useEffect, useState } from "react";
import { CheckCircle2, RefreshCw, Sparkles, Users } from "lucide-react";
import { formatCurrency } from "@/lib/utils";
import { Badge, Button, Input } from "@/components/ui";

interface ReferralReportResponse {
  config: {
    isActive: boolean;
    configured: boolean;
    rewardType: "FIXED_CREDIT" | "PERCENTAGE_CREDIT" | null;
    referrerRewardAmount: number | null;
    friendDiscountType: "PERCENTAGE" | "FIXED_AMOUNT" | null;
    friendDiscountAmount: number | null;
    eligibilityRule: "FIRST_PAID_ORDER" | "ANY_PAID_ORDER";
    isUnlimitedUsesPerCode: boolean;
    maxUsesPerCode: number | null;
    minOrderAmount: number | null;
    rewardExpiryDays: number | null;
  };
  summary: {
    totalReferralCodes: number;
    totalReferrals: number;
    ordersAttributed: number;
    completedQualifyingPurchases: number;
    totalWelcomeDiscounts: number;
    referralRewardsIssued: number;
    referralCreditRedeemed: number;
    revenueGenerated: number;
    netAttributableRevenue: number;
    profitContribution: number | null;
  };
  codes: Array<{
    id: string;
    code: string;
    customerId: string | null;
    ownerName: string;
    ownerPhone: string | null;
    status: "PENDING_APPROVAL" | "APPROVED" | "SUSPENDED" | "REVOKED";
    isActive: boolean;
    approvedAt: string | null;
    successfulUses: number;
    availableStoreCredit: number;
    createdAt: string;
  }>;
  attributions: Array<{
    id: string;
    code: string;
    orderReference: string | null;
    orderStatus: string | null;
    referredName: string;
    status: string;
    welcomeDiscountAmount: number;
    rewardAmount: number;
    saleTotalAmount: number | null;
    rewardIssuedAt: string | null;
    reversedAt: string | null;
    reversalReason: string | null;
    createdAt: string;
  }>;
}

export function ReferralsTab() {
  const [data, setData] = useState<ReferralReportResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const [isActive, setIsActive] = useState(false);
  const [rewardType, setRewardType] = useState<"FIXED_CREDIT" | "PERCENTAGE_CREDIT" | "">("");
  const [referrerRewardAmount, setReferrerRewardAmount] = useState("");
  const [friendDiscountType, setFriendDiscountType] = useState<"PERCENTAGE" | "FIXED_AMOUNT" | "">("");
  const [friendDiscountAmount, setFriendDiscountAmount] = useState("");
  const [eligibilityRule, setEligibilityRule] = useState<"FIRST_PAID_ORDER" | "ANY_PAID_ORDER">(
    "FIRST_PAID_ORDER"
  );
  const [isUnlimitedUsesPerCode, setIsUnlimitedUsesPerCode] = useState(false);
  const [maxUsesPerCode, setMaxUsesPerCode] = useState("");
  const [minOrderAmount, setMinOrderAmount] = useState("");
  const [rewardExpiryDays, setRewardExpiryDays] = useState("");

  // CEO Referrer Approval state
  const [custQuery, setCustQuery] = useState("");
  const [custResults, setCustResults] = useState<
    Array<{
      id: string;
      name: string;
      phone: string | null;
      referralCode: { id: string; code: string; status: string } | null;
    }>
  >([]);
  const [searchingCust, setSearchingCust] = useState(false);
  const [customCodeInput, setCustomCodeInput] = useState("");
  const [approvingId, setApprovingId] = useState<string | null>(null);
  const [updatingCodeId, setUpdatingCodeId] = useState<string | null>(null);

  const handleSearchCustomers = async () => {
    setSearchingCust(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/marketing/referrals/customers?q=${encodeURIComponent(custQuery)}`,
        { cache: "no-store" }
      );
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error || "Failed to search customers.");
      setCustResults(json.data || []);
    } catch (err: any) {
      setError(err?.message || "Failed to search customers.");
    } finally {
      setSearchingCust(false);
    }
  };

  const handleApproveCustomer = async (customerId: string) => {
    setApprovingId(customerId);
    setError(null);
    setMsg(null);
    try {
      const res = await fetch("/api/marketing/referrals/codes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customerId,
          customCode: customCodeInput.trim() || null,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error || "Failed to approve referrer.");
      setMsg(`Referrer approved with code ${json.data.code}.`);
      setCustomCodeInput("");
      await Promise.all([loadReport(), handleSearchCustomers()]);
    } catch (err: any) {
      setError(err?.message || "Failed to approve referrer.");
    } finally {
      setApprovingId(null);
    }
  };

  const handleCodeStatusChange = async (
    codeId: string,
    status: "APPROVED" | "SUSPENDED" | "REVOKED"
  ) => {
    setUpdatingCodeId(codeId);
    setError(null);
    setMsg(null);
    try {
      const res = await fetch(`/api/marketing/referrals/codes/${codeId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error || "Failed to update referrer status.");
      setMsg(`Referral code ${json.data.code} marked ${status}.`);
      await loadReport();
    } catch (err: any) {
      setError(err?.message || "Failed to update referrer status.");
    } finally {
      setUpdatingCodeId(null);
    }
  };

  const loadReport = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/marketing/referrals", { cache: "no-store" });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error || "Failed to load referrals.");
      const d = json.data as ReferralReportResponse;
      setData(d);
      setIsActive(Boolean(d.config.isActive));
      setRewardType(d.config.rewardType || "");
      setReferrerRewardAmount(
        d.config.referrerRewardAmount !== null ? String(d.config.referrerRewardAmount) : ""
      );
      setFriendDiscountType(d.config.friendDiscountType || "");
      setFriendDiscountAmount(
        d.config.friendDiscountAmount !== null ? String(d.config.friendDiscountAmount) : ""
      );
      setEligibilityRule(d.config.eligibilityRule || "FIRST_PAID_ORDER");
      setIsUnlimitedUsesPerCode(Boolean(d.config.isUnlimitedUsesPerCode));
      setMaxUsesPerCode(d.config.maxUsesPerCode !== null ? String(d.config.maxUsesPerCode) : "");
      setMinOrderAmount(d.config.minOrderAmount !== null ? String(d.config.minOrderAmount) : "");
      setRewardExpiryDays(d.config.rewardExpiryDays !== null ? String(d.config.rewardExpiryDays) : "");
    } catch (err: any) {
      setError(err?.message || "Failed to load referral report.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadReport();
  }, [loadReport]);

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setMsg(null);
    try {
      const res = await fetch("/api/marketing/referrals", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          isActive,
          rewardType: rewardType || null,
          referrerRewardAmount:
            referrerRewardAmount.trim() !== "" ? Number(referrerRewardAmount) : null,
          friendDiscountType: friendDiscountType || null,
          friendDiscountAmount:
            friendDiscountAmount.trim() !== "" ? Number(friendDiscountAmount) : null,
          eligibilityRule,
          isUnlimitedUsesPerCode,
          maxUsesPerCode:
            isUnlimitedUsesPerCode || maxUsesPerCode.trim() === ""
              ? null
              : Number(maxUsesPerCode),
          minOrderAmount: minOrderAmount.trim() !== "" ? Number(minOrderAmount) : null,
          rewardExpiryDays: rewardExpiryDays.trim() !== "" ? Number(rewardExpiryDays) : null,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Could not save referral configuration.");
      }
      setMsg("Avencia Scent Circle referral configuration saved.");
      await loadReport();
    } catch (err: any) {
      setError(err?.message || "Failed to save referral settings.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-foreground">Avencia Scent Circle — Customer Referrals</h2>
          <p className="text-xs text-muted-foreground">
            Referral rewards post to the unified Customer Credit Ledger ONLY after the referred friend&apos;s order converts into a fully PAID sale.
          </p>
        </div>
        <Button variant="secondary" size="sm" onClick={loadReport} disabled={loading}>
          <RefreshCw className={`w-3.5 h-3.5 mr-1.5 ${loading ? "animate-spin" : ""}`} />
          Refresh
        </Button>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-700 dark:text-rose-400">
          {error}
        </div>
      )}
      {msg && (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-700 dark:text-emerald-400 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{msg}</span>
        </div>
      )}

      {/* CEO Configuration Form */}
      <form
        onSubmit={handleSaveConfig}
        className="rounded-2xl border border-border bg-card p-5 space-y-4"
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-primary" />
            <h3 className="text-sm font-bold text-foreground">Referral Program Rules (CEO Controlled)</h3>
          </div>
          <Badge variant={data?.config.configured ? "default" : "outline"}>
            {data?.config.configured ? "Active on Storefront" : "Disabled Until Configured"}
          </Badge>
        </div>

        <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
          <input
            type="checkbox"
            checked={isActive}
            onChange={(e) => setIsActive(e.target.checked)}
            className="w-4 h-4 rounded"
          />
          <span>Activate Avencia Scent Circle Referral Program</span>
        </label>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
          <div>
            <label className="block text-xs font-medium mb-1">Referrer Reward Type</label>
            <select
              value={rewardType}
              onChange={(e) => setRewardType(e.target.value as any)}
              className="w-full h-10 px-3 rounded-xl border border-border bg-background text-xs"
            >
              <option value="">Select type...</option>
              <option value="FIXED_CREDIT">Fixed Store Credit (GH₵)</option>
              <option value="PERCENTAGE_CREDIT">% of Paid Order as Credit</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Referrer Reward Amount</label>
            <Input
              type="number"
              step="0.01"
              min={0.01}
              value={referrerRewardAmount}
              onChange={(e) => setReferrerRewardAmount(e.target.value)}
              placeholder="Enter reward"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Friend Welcome Discount Type</label>
            <select
              value={friendDiscountType}
              onChange={(e) => setFriendDiscountType(e.target.value as any)}
              className="w-full h-10 px-3 rounded-xl border border-border bg-background text-xs"
            >
              <option value="">Select type...</option>
              <option value="PERCENTAGE">Percentage (%)</option>
              <option value="FIXED_AMOUNT">Fixed Amount (GH₵)</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Friend Discount Value</label>
            <Input
              type="number"
              step="0.01"
              min={0.01}
              value={friendDiscountAmount}
              onChange={(e) => setFriendDiscountAmount(e.target.value)}
              placeholder="Enter friend discount"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
          <div>
            <label className="block text-xs font-medium mb-1">Eligibility Rule</label>
            <select
              value={eligibilityRule}
              onChange={(e) => setEligibilityRule(e.target.value as any)}
              className="w-full h-10 px-3 rounded-xl border border-border bg-background text-xs"
            >
              <option value="FIRST_PAID_ORDER">First-Time Buyers Only</option>
              <option value="ANY_PAID_ORDER">Any Paid Order</option>
            </select>
          </div>
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-xs font-medium">Max Uses / Code</label>
              <label className="flex items-center gap-1 text-[11px] cursor-pointer">
                <input
                  type="checkbox"
                  checked={isUnlimitedUsesPerCode}
                  onChange={(e) => setIsUnlimitedUsesPerCode(e.target.checked)}
                />
                <span>Unlimited</span>
              </label>
            </div>
            <Input
              type="number"
              min={1}
              step={1}
              disabled={isUnlimitedUsesPerCode}
              value={isUnlimitedUsesPerCode ? "" : maxUsesPerCode}
              onChange={(e) => setMaxUsesPerCode(e.target.value)}
              placeholder={isUnlimitedUsesPerCode ? "Unlimited" : "Enter max uses"}
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Min Order Amount (Optional)</label>
            <Input
              type="number"
              step="0.01"
              min={0}
              value={minOrderAmount}
              onChange={(e) => setMinOrderAmount(e.target.value)}
              placeholder="Optional min order"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Reward Expiry Days (Opt.)</label>
            <Input
              type="number"
              step={1}
              min={1}
              value={rewardExpiryDays}
              onChange={(e) => setRewardExpiryDays(e.target.value)}
              placeholder="Optional days"
            />
          </div>
        </div>

        <div className="flex justify-end">
          <Button type="submit" disabled={saving}>
            {saving ? "Saving..." : "Save Referral Rules"}
          </Button>
        </div>
      </form>

      {/* Referral KPI Dashboard */}
      {data && (
        <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
          <div className="rounded-2xl border border-border bg-card p-4">
            <div className="text-[11px] text-muted-foreground">Referral Codes / Referrals</div>
            <div className="text-xl font-bold mt-1">
              {data.summary.totalReferralCodes} / {data.summary.totalReferrals}
            </div>
            <div className="text-[10px] text-muted-foreground mt-0.5">
              {data.summary.completedQualifyingPurchases} paid qualifying
            </div>
          </div>
          <div className="rounded-2xl border border-border bg-card p-4">
            <div className="text-[11px] text-muted-foreground">Welcome Discounts</div>
            <div className="text-xl font-bold mt-1">{formatCurrency(data.summary.totalWelcomeDiscounts)}</div>
          </div>
          <div className="rounded-2xl border border-border bg-card p-4">
            <div className="text-[11px] text-muted-foreground">Rewards Issued</div>
            <div className="text-xl font-bold mt-1">{formatCurrency(data.summary.referralRewardsIssued)}</div>
            <div className="text-[10px] text-muted-foreground mt-0.5">
              Redeemed: {formatCurrency(data.summary.referralCreditRedeemed)}
            </div>
          </div>
          <div className="rounded-2xl border border-border bg-card p-4">
            <div className="text-[11px] text-muted-foreground">Net Attributable Revenue</div>
            <div className="text-xl font-bold mt-1">{formatCurrency(data.summary.netAttributableRevenue)}</div>
          </div>
          <div className="rounded-2xl border border-border bg-card p-4">
            <div className="text-[11px] text-muted-foreground">Profit Contribution</div>
            <div className="text-xl font-bold mt-1">
              {data.summary.profitContribution !== null
                ? formatCurrency(data.summary.profitContribution)
                : "—"}
            </div>
          </div>
        </div>
      )}

      {/* CEO Referrer Approval & Directory */}
      <div className="rounded-2xl border border-border bg-card overflow-hidden">
        <div className="px-4 py-3 border-b border-border flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Users className="w-4 h-4 text-muted-foreground" />
            <h3 className="text-sm font-bold">Referrer Approval &amp; Directory ({data?.codes?.length || 0})</h3>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={custQuery}
              onChange={(e) => setCustQuery(e.target.value)}
              placeholder="Search CRM customer name/phone..."
              className="h-8 rounded-lg border border-border bg-background px-2.5 text-xs"
            />
            <input
              type="text"
              value={customCodeInput}
              onChange={(e) => setCustomCodeInput(e.target.value.toUpperCase())}
              placeholder="Optional custom code"
              className="h-8 w-40 rounded-lg border border-border bg-background px-2.5 text-xs font-mono"
            />
            <Button size="sm" variant="outline" onClick={handleSearchCustomers} disabled={searchingCust}>
              {searchingCust ? "Searching..." : "Find Customer"}
            </Button>
          </div>
        </div>

        {custResults.length > 0 && (
          <div className="p-3 bg-muted/30 border-b border-border space-y-1.5">
            <div className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">
              Search Results — Click Approve to Issue Code
            </div>
            <div className="divide-y divide-border rounded-xl border border-border bg-card">
              {custResults.map((c) => (
                <div key={c.id} className="px-3 py-2 flex items-center justify-between gap-2 text-xs">
                  <div>
                    <span className="font-semibold">{c.name}</span>
                    {c.phone && <span className="text-muted-foreground ml-2">{c.phone}</span>}
                    {c.referralCode && (
                      <span className="ml-2 font-mono text-[10px] text-muted-foreground">
                        ({c.referralCode.code} · {c.referralCode.status})
                      </span>
                    )}
                  </div>
                  <Button
                    size="sm"
                    variant={c.referralCode?.status === "APPROVED" ? "outline" : "primary"}
                    disabled={approvingId === c.id || c.referralCode?.status === "APPROVED"}
                    onClick={() => handleApproveCustomer(c.id)}
                  >
                    {c.referralCode?.status === "APPROVED"
                      ? "Approved"
                      : approvingId === c.id
                      ? "Approving..."
                      : "Approve Referrer"}
                  </Button>
                </div>
              ))}
            </div>
          </div>
        )}

        {!data || !data.codes || data.codes.length === 0 ? (
          <div className="p-6 text-center text-xs text-muted-foreground">
            No referral codes registered yet. Search a CRM customer above to approve your first referrer.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-secondary/60 text-muted-foreground text-[11px] uppercase tracking-wider">
                <tr>
                  <th className="px-4 py-3">Customer</th>
                  <th className="px-4 py-3">Code</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Successful Uses</th>
                  <th className="px-4 py-3 text-right">Available Credit</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {data.codes.map((c) => (
                  <tr key={c.id}>
                    <td className="px-4 py-3">
                      <div className="font-semibold">{c.ownerName}</div>
                      {c.ownerPhone && (
                        <div className="text-[10px] text-muted-foreground">{c.ownerPhone}</div>
                      )}
                    </td>
                    <td className="px-4 py-3 font-mono font-bold">{c.code}</td>
                    <td className="px-4 py-3">
                      <Badge variant="outline">{c.status}</Badge>
                    </td>
                    <td className="px-4 py-3 text-right">{c.successfulUses}</td>
                    <td className="px-4 py-3 text-right font-semibold">
                      {formatCurrency(c.availableStoreCredit)}
                    </td>
                    <td className="px-4 py-3 text-right space-x-1.5 whitespace-nowrap">
                      {c.status !== "APPROVED" && (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={updatingCodeId === c.id}
                          onClick={() => handleCodeStatusChange(c.id, "APPROVED")}
                        >
                          {c.status === "SUSPENDED" ? "Reactivate" : "Approve"}
                        </Button>
                      )}
                      {c.status === "APPROVED" && (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={updatingCodeId === c.id}
                          onClick={() => handleCodeStatusChange(c.id, "SUSPENDED")}
                        >
                          Suspend
                        </Button>
                      )}
                      {c.status !== "REVOKED" && (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={updatingCodeId === c.id}
                          onClick={() => handleCodeStatusChange(c.id, "REVOKED")}
                        >
                          Revoke
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Attribution Ledger Table */}
      <div className="rounded-2xl border border-border bg-card overflow-hidden">
        <div className="px-4 py-3 border-b border-border flex items-center gap-2">
          <Users className="w-4 h-4 text-muted-foreground" />
          <h3 className="text-sm font-bold">Referral Attributions ({data?.attributions.length || 0})</h3>
        </div>
        {!data || data.attributions.length === 0 ? (
          <div className="p-8 text-center text-xs text-muted-foreground">
            No referral attributions recorded yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-secondary/60 text-muted-foreground text-[11px] uppercase tracking-wider">
                <tr>
                  <th className="px-4 py-3">Referral Code</th>
                  <th className="px-4 py-3">Order Ref</th>
                  <th className="px-4 py-3">Friend</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Welcome Disc.</th>
                  <th className="px-4 py-3 text-right">Reward Credit</th>
                  <th className="px-4 py-3 text-right">Sale Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {data.attributions.map((a) => (
                  <tr key={a.id}>
                    <td className="px-4 py-3 font-mono font-bold">{a.code}</td>
                    <td className="px-4 py-3 font-mono text-[11px]">{a.orderReference || "—"}</td>
                    <td className="px-4 py-3">{a.referredName}</td>
                    <td className="px-4 py-3">
                      <Badge variant="outline">{a.status}</Badge>
                      {a.reversalReason && (
                        <div className="text-[10px] text-rose-600 mt-0.5">{a.reversalReason}</div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right">{formatCurrency(a.welcomeDiscountAmount)}</td>
                    <td className="px-4 py-3 text-right font-semibold">{formatCurrency(a.rewardAmount)}</td>
                    <td className="px-4 py-3 text-right">
                      {a.saleTotalAmount !== null ? formatCurrency(a.saleTotalAmount) : "Pending Sale"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
