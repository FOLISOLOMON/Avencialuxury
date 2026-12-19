"use client";

import React, { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import {
  CheckCircle2,
  Copy,
  Edit3,
  Plus,
  RefreshCw,
  Tag,
  Trash2,
  Users,
  X,
} from "lucide-react";
import { formatCurrency } from "@/lib/utils";
import { Badge, Button, Input } from "@/components/ui";

interface PromoRow {
  id: string;
  name: string;
  code: string;
  description: string | null;
  sourceType: "GENERAL" | "INFLUENCER";
  influencerName: string | null;
  influencerHandle: string | null;
  discountType: "PERCENTAGE" | "FIXED_AMOUNT";
  discountValue: number;
  minOrderAmount: number | null;
  maxDiscountAmount: number | null;
  startsAt: string | null;
  expiresAt: string | null;
  isUnlimitedUses: boolean;
  maxUses: number | null;
  perCustomerLimit: number | null;
  isActive: boolean;
  applicableProductIds: string[];
  applicableCategories: string[];
  currentReservations: number;
  metrics: {
    codeApplications: number;
    submittedOrders: number;
    completedQualifyingOrders: number;
    cancelledOrders: number;
    refundedOrders: number;
    totalSalesRevenue: number;
    discountsGranted: number;
    refundsTotal: number;
    netAttributableRevenue: number;
    profitContribution: number | null;
  };
}

interface PromosResponse {
  promos: PromoRow[];
  influencerSummary: {
    totalInfluencerCodes: number;
    codeApplications: number;
    submittedOrders: number;
    completedQualifyingOrders: number;
    totalSalesRevenue: number;
    discountsGranted: number;
    refundsTotal: number;
    netAttributableRevenue: number;
  };
  scopeOptions: {
    products: Array<{ id: string; name: string; category: string | null }>;
    categories: string[];
  };
}

export function PromoCodesTab() {
  const [data, setData] = useState<PromosResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Form state (zero hardcoded defaults for prices/limits)
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [description, setDescription] = useState("");
  const [sourceType, setSourceType] = useState<"GENERAL" | "INFLUENCER">("GENERAL");
  const [influencerName, setInfluencerName] = useState("");
  const [influencerHandle, setInfluencerHandle] = useState("");
  const [discountType, setDiscountType] = useState<"PERCENTAGE" | "FIXED_AMOUNT">("PERCENTAGE");
  const [discountValue, setDiscountValue] = useState("");
  const [minOrderAmount, setMinOrderAmount] = useState("");
  const [maxDiscountAmount, setMaxDiscountAmount] = useState("");
  const [startsAt, setStartsAt] = useState("");
  const [expiresAt, setExpiresAt] = useState("");
  const [isUnlimitedUses, setIsUnlimitedUses] = useState(false);
  const [maxUses, setMaxUses] = useState("");
  const [perCustomerLimit, setPerCustomerLimit] = useState("");
  const [isActive, setIsActive] = useState(true);
  const [applicableCategories, setApplicableCategories] = useState<string[]>([]);
  const [applicableProductIds, setApplicableProductIds] = useState<string[]>([]);

  const loadPromos = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/marketing/promos", { cache: "no-store" });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error || "Failed to load promo codes.");
      setData(json.data);
    } catch (err: any) {
      setError(err?.message || "Failed to load promo codes.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadPromos();
  }, [loadPromos]);

  const openCreate = (kind: "GENERAL" | "INFLUENCER") => {
    setEditingId(null);
    setName("");
    setCode("");
    setDescription("");
    setSourceType(kind);
    setInfluencerName("");
    setInfluencerHandle("");
    setDiscountType("PERCENTAGE");
    setDiscountValue("");
    setMinOrderAmount("");
    setMaxDiscountAmount("");
    setStartsAt("");
    setExpiresAt("");
    setIsUnlimitedUses(false);
    setMaxUses("");
    setPerCustomerLimit("");
    setIsActive(true);
    setApplicableCategories([]);
    setApplicableProductIds([]);
    setModalOpen(true);
  };

  const openEdit = (p: PromoRow) => {
    setEditingId(p.id);
    setName(p.name);
    setCode(p.code);
    setDescription(p.description || "");
    setSourceType(p.sourceType);
    setInfluencerName(p.influencerName || "");
    setInfluencerHandle(p.influencerHandle || "");
    setDiscountType(p.discountType);
    setDiscountValue(String(p.discountValue));
    setMinOrderAmount(p.minOrderAmount !== null ? String(p.minOrderAmount) : "");
    setMaxDiscountAmount(p.maxDiscountAmount !== null ? String(p.maxDiscountAmount) : "");
    setStartsAt(p.startsAt ? p.startsAt.slice(0, 16) : "");
    setExpiresAt(p.expiresAt ? p.expiresAt.slice(0, 16) : "");
    setIsUnlimitedUses(p.isUnlimitedUses);
    setMaxUses(p.maxUses !== null ? String(p.maxUses) : "");
    setPerCustomerLimit(p.perCustomerLimit !== null ? String(p.perCustomerLimit) : "");
    setIsActive(p.isActive);
    setApplicableCategories(p.applicableCategories || []);
    setApplicableProductIds(p.applicableProductIds || []);
    setModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setMsg(null);
    try {
      const payload = {
        name,
        code,
        description: description.trim() || null,
        sourceType,
        influencerName: sourceType === "INFLUENCER" ? influencerName : null,
        influencerHandle: sourceType === "INFLUENCER" ? influencerHandle : null,
        discountType,
        discountValue: Number(discountValue),
        minOrderAmount: minOrderAmount.trim() !== "" ? Number(minOrderAmount) : null,
        maxDiscountAmount: maxDiscountAmount.trim() !== "" ? Number(maxDiscountAmount) : null,
        startsAt: startsAt ? new Date(startsAt).toISOString() : null,
        expiresAt: expiresAt ? new Date(expiresAt).toISOString() : null,
        isUnlimitedUses,
        maxUses: isUnlimitedUses || maxUses.trim() === "" ? null : Number(maxUses),
        perCustomerLimit: perCustomerLimit.trim() !== "" ? Number(perCustomerLimit) : null,
        isActive,
        applicableCategories,
        applicableProductIds,
      };
      const url = editingId ? `/api/marketing/promos/${editingId}` : "/api/marketing/promos";
      const method = editingId ? "PATCH" : "POST";
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error || "Could not save promotional code.");

      setModalOpen(false);
      setMsg(editingId ? `Updated promotional code ${code.toUpperCase()}.` : `Created promotional code ${json.data?.code}.`);
      await loadPromos();
    } catch (err: any) {
      setError(err?.message || "Failed to save promotional code.");
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (p: PromoRow) => {
    setError(null);
    try {
      const res = await fetch(`/api/marketing/promos/${p.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isActive: !p.isActive }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error || "Update failed.");
      await loadPromos();
    } catch (err: any) {
      setError(err?.message || "Failed to update promo status.");
    }
  };

  const handleDelete = async (p: PromoRow) => {
    setError(null);
    try {
      const res = await fetch(`/api/marketing/promos/${p.id}`, { method: "DELETE" });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error || "Delete failed.");
      setMsg(
        json.deactivatedOnly
          ? `Code ${p.code} has existing orders and was deactivated instead of deleted.`
          : `Deleted promotional code ${p.code}.`
      );
      await loadPromos();
    } catch (err: any) {
      setError(err?.message || "Could not delete promo code.");
    }
  };

  const promos = data?.promos || [];
  const influencerPromos = promos.filter((p) => p.sourceType === "INFLUENCER");

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-foreground">Promotional Codes &amp; Influencer Attribution</h2>
          <p className="text-xs text-muted-foreground">
            Every discount, expiry date, and usage limit is explicitly configured by the CEO — never auto-assumed.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" size="sm" onClick={loadPromos} disabled={loading}>
            <RefreshCw className={`w-3.5 h-3.5 mr-1.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </Button>
          <Button variant="secondary" size="sm" onClick={() => openCreate("INFLUENCER")}>
            <Users className="w-3.5 h-3.5 mr-1.5" />
            New Influencer Code
          </Button>
          <Button size="sm" onClick={() => openCreate("GENERAL")}>
            <Plus className="w-3.5 h-3.5 mr-1.5" />
            New Promo Code
          </Button>
        </div>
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

      {/* Influencer Attribution KPI Strip */}
      {data && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <div className="rounded-2xl border border-border bg-card p-4">
            <div className="text-[11px] font-medium text-muted-foreground">Influencer Codes</div>
            <div className="text-2xl font-bold mt-1">{data.influencerSummary.totalInfluencerCodes}</div>
            <div className="text-[10px] text-muted-foreground mt-0.5">
              {data.influencerSummary.codeApplications} checkout validations
            </div>
          </div>
          <div className="rounded-2xl border border-border bg-card p-4">
            <div className="text-[11px] font-medium text-muted-foreground">Submitted vs Qualifying</div>
            <div className="text-2xl font-bold mt-1">
              {data.influencerSummary.completedQualifyingOrders}{" "}
              <span className="text-sm font-normal text-muted-foreground">
                / {data.influencerSummary.submittedOrders}
              </span>
            </div>
            <div className="text-[10px] text-muted-foreground mt-0.5">Paid completed sales / requests</div>
          </div>
          <div className="rounded-2xl border border-border bg-card p-4">
            <div className="text-[11px] font-medium text-muted-foreground">Net Attributable Revenue</div>
            <div className="text-2xl font-bold mt-1">
              {formatCurrency(data.influencerSummary.netAttributableRevenue)}
            </div>
            <div className="text-[10px] text-muted-foreground mt-0.5">
              Discounts: {formatCurrency(data.influencerSummary.discountsGranted)}
            </div>
          </div>
          <div className="rounded-2xl border border-border bg-card p-4">
            <div className="text-[11px] font-medium text-muted-foreground">Refunds Reversed</div>
            <div className="text-2xl font-bold mt-1">
              {formatCurrency(data.influencerSummary.refundsTotal)}
            </div>
            <div className="text-[10px] text-muted-foreground mt-0.5">Deducted from net revenue</div>
          </div>
        </div>
      )}

      {/* Promo & Influencer Table */}
      <div className="rounded-2xl border border-border bg-card overflow-hidden">
        <div className="px-4 py-3 border-b border-border flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Tag className="w-4 h-4 text-muted-foreground" />
            <h3 className="text-sm font-bold text-foreground">All Promotional &amp; Influencer Codes ({promos.length})</h3>
          </div>
        </div>
        {promos.length === 0 ? (
          <div className="p-8 text-center text-xs text-muted-foreground">
            No promotional codes configured yet. Create a promotional or influencer code to get started.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-secondary/60 text-muted-foreground text-[11px] uppercase tracking-wider">
                <tr>
                  <th className="px-4 py-3">Code / Promotion</th>
                  <th className="px-4 py-3">Source</th>
                  <th className="px-4 py-3">Discount &amp; Rules</th>
                  <th className="px-4 py-3">Usage Limit</th>
                  <th className="px-4 py-3 text-right">Requests / Paid / Cancel / Ref</th>
                  <th className="px-4 py-3 text-right">Net Revenue</th>
                  <th className="px-4 py-3 text-right">Profit Contrib.</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {promos.map((p) => (
                  <tr key={p.id} className="hover:bg-secondary/20">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono font-bold text-foreground">{p.code}</span>
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard?.writeText(p.code);
                            setCopiedCode(p.code);
                            setTimeout(() => setCopiedCode(null), 1500);
                          }}
                          className="text-muted-foreground hover:text-foreground"
                          title="Copy code"
                        >
                          {copiedCode === p.code ? (
                            <CheckCircle2 className="w-3 h-3 text-emerald-500" />
                          ) : (
                            <Copy className="w-3 h-3" />
                          )}
                        </button>
                      </div>
                      <div className="text-[11px] text-muted-foreground">{p.name}</div>
                    </td>
                    <td className="px-4 py-3">
                      {p.sourceType === "INFLUENCER" ? (
                        <div>
                          <Badge className="bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border-indigo-500/30">
                            Influencer
                          </Badge>
                          <div className="text-[11px] font-medium mt-1">{p.influencerName}</div>
                        </div>
                      ) : (
                        <Badge variant="outline">General</Badge>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-semibold">
                        {p.discountType === "PERCENTAGE"
                          ? `${p.discountValue}% off`
                          : `${formatCurrency(p.discountValue)} off`}
                      </div>
                      {p.minOrderAmount !== null && (
                        <div className="text-[10px] text-muted-foreground">
                          Min order: {formatCurrency(p.minOrderAmount)}
                        </div>
                      )}
                      {p.expiresAt && (
                        <div className="text-[10px] text-muted-foreground">
                          Exp: {new Date(p.expiresAt).toLocaleDateString()}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 font-mono">
                      {p.isUnlimitedUses
                        ? `${p.currentReservations} / Unlimited`
                        : `${p.currentReservations} / ${p.maxUses}`}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-[11px]">
                      <div>Apps: {p.metrics.codeApplications}</div>
                      <div>
                        {p.metrics.submittedOrders} / {p.metrics.completedQualifyingOrders} /{" "}
                        {p.metrics.cancelledOrders} / {p.metrics.refundedOrders}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right font-semibold">
                      <div>{formatCurrency(p.metrics.netAttributableRevenue)}</div>
                      {p.metrics.discountsGranted > 0 && (
                        <div className="text-[10px] text-muted-foreground font-normal">
                          Disc: -{formatCurrency(p.metrics.discountsGranted)}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right font-semibold">
                      {p.metrics.profitContribution !== null
                        ? formatCurrency(p.metrics.profitContribution)
                        : "—"}
                    </td>
                    <td className="px-4 py-3">
                      <button
                        type="button"
                        onClick={() => handleToggleActive(p)}
                        className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                          p.isActive
                            ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30"
                            : "bg-zinc-500/15 text-zinc-500 border-zinc-500/30"
                        }`}
                      >
                        {p.isActive ? "Active" : "Inactive"}
                      </button>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openEdit(p)}
                          className="p-1.5 rounded-lg border border-border hover:bg-secondary"
                          title="Edit"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(p)}
                          className="p-1.5 rounded-lg border border-border hover:bg-rose-500/10 text-rose-600"
                          title="Delete / Deactivate"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Dedicated Influencer Attribution Breakdown */}
      {influencerPromos.length > 0 && (
        <div className="rounded-2xl border border-border bg-card p-4 space-y-2">
          <h3 className="text-sm font-bold text-foreground">Influencer Performance Summary</h3>
          <p className="text-[11px] text-muted-foreground">
            Profit contribution uses authoritative POS sale revenue minus net FIFO/landed cost (never gross order value).
          </p>
        </div>
      )}

      {/* Create / Edit Promo Modal */}
      {modalOpen &&
        typeof document !== "undefined" &&
        createPortal(
          <div className="fixed inset-0 !mt-0 z-50 bg-black/60 backdrop-blur-xs flex items-start justify-center p-4 sm:p-6 overflow-y-auto">
            <form
              onSubmit={handleSubmit}
              className="w-full max-w-lg rounded-2xl border border-border bg-card p-6 space-y-4 shadow-xl my-auto max-h-[calc(100dvh-2rem)] overflow-y-auto"
            >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-foreground">
                {editingId
                  ? "Edit Promotional Code"
                  : sourceType === "INFLUENCER"
                  ? "Create Influencer Code"
                  : "Create Promotional Code"}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1.5 rounded-lg hover:bg-secondary"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1">Promotion Name *</label>
                <Input
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Harmattan Luxe Edit"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Code *</label>
                <Input
                  required
                  value={code}
                  onChange={(e) => setCode(e.target.value.toUpperCase())}
                  placeholder="e.g. LUXE15"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1">Source Type</label>
                <select
                  value={sourceType}
                  onChange={(e) => setSourceType(e.target.value as "GENERAL" | "INFLUENCER")}
                  className="w-full h-10 px-3 rounded-xl border border-border bg-background text-xs"
                >
                  <option value="GENERAL">General Promotion</option>
                  <option value="INFLUENCER">Influencer Attribution</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Status</label>
                <select
                  value={isActive ? "ACTIVE" : "INACTIVE"}
                  onChange={(e) => setIsActive(e.target.value === "ACTIVE")}
                  className="w-full h-10 px-3 rounded-xl border border-border bg-background text-xs"
                >
                  <option value="ACTIVE">Active</option>
                  <option value="INACTIVE">Inactive</option>
                </select>
              </div>
            </div>

            {sourceType === "INFLUENCER" && (
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">Influencer Name *</label>
                  <Input
                    required
                    value={influencerName}
                    onChange={(e) => setInfluencerName(e.target.value)}
                    placeholder="e.g. Efya"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Social Handle</label>
                  <Input
                    value={influencerHandle}
                    onChange={(e) => setInfluencerHandle(e.target.value)}
                    placeholder="e.g. @efya_nokturnal"
                  />
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1">Discount Type *</label>
                <select
                  value={discountType}
                  onChange={(e) => setDiscountType(e.target.value as "PERCENTAGE" | "FIXED_AMOUNT")}
                  className="w-full h-10 px-3 rounded-xl border border-border bg-background text-xs"
                >
                  <option value="PERCENTAGE">Percentage (%)</option>
                  <option value="FIXED_AMOUNT">Fixed Amount (GH₵)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Discount Value *</label>
                <Input
                  type="number"
                  step="0.01"
                  min={0.01}
                  required
                  value={discountValue}
                  onChange={(e) => setDiscountValue(e.target.value)}
                  placeholder="Enter discount value"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1">Min Order Amount (Optional)</label>
                <Input
                  type="number"
                  step="0.01"
                  min={0}
                  value={minOrderAmount}
                  onChange={(e) => setMinOrderAmount(e.target.value)}
                  placeholder="Leave blank if none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Max Discount Cap (Optional)</label>
                <Input
                  type="number"
                  step="0.01"
                  min={0.01}
                  value={maxDiscountAmount}
                  onChange={(e) => setMaxDiscountAmount(e.target.value)}
                  placeholder="Optional cap for %"
                />
              </div>
            </div>

            <div className="rounded-xl border border-border bg-secondary/40 p-3 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold">Usage Limit (CEO Controlled)</span>
                <label className="flex items-center gap-2 text-xs cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isUnlimitedUses}
                    onChange={(e) => setIsUnlimitedUses(e.target.checked)}
                    className="w-4 h-4 rounded"
                  />
                  <span>Explicitly Unlimited Uses</span>
                </label>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">
                    Max Total Uses {isUnlimitedUses ? "" : "*"}
                  </label>
                  <Input
                    type="number"
                    min={1}
                    step={1}
                    required={!isUnlimitedUses}
                    disabled={isUnlimitedUses}
                    value={isUnlimitedUses ? "" : maxUses}
                    onChange={(e) => setMaxUses(e.target.value)}
                    placeholder={isUnlimitedUses ? "Unlimited" : "Enter max uses"}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Per-Customer Limit (Opt.)</label>
                  <Input
                    type="number"
                    min={1}
                    step={1}
                    value={perCustomerLimit}
                    onChange={(e) => setPerCustomerLimit(e.target.value)}
                    placeholder="Optional limit"
                  />
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1">Starts At (Optional)</label>
                <Input
                  type="datetime-local"
                  value={startsAt}
                  onChange={(e) => setStartsAt(e.target.value)}
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Expires At (Optional)</label>
                <Input
                  type="datetime-local"
                  value={expiresAt}
                  onChange={(e) => setExpiresAt(e.target.value)}
                />
              </div>
            </div>

            {data && data.scopeOptions.categories.length > 0 && (
              <div>
                <label className="block text-xs font-medium mb-1">
                  Applicable Categories (leave unchecked for all fragrances)
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {data.scopeOptions.categories.map((cat) => {
                    const selected = applicableCategories.includes(cat);
                    return (
                      <button
                        key={cat}
                        type="button"
                        onClick={() =>
                          setApplicableCategories((prev) =>
                            selected ? prev.filter((x) => x !== cat) : [...prev, cat]
                          )
                        }
                        className={`px-2.5 py-1 rounded-full text-[11px] border ${
                          selected
                            ? "bg-primary text-primary-foreground border-primary"
                            : "border-border bg-background"
                        }`}
                      >
                        {cat}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="secondary" onClick={() => setModalOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={saving}>
                {saving ? "Saving..." : editingId ? "Save Changes" : "Create Code"}
              </Button>
            </div>
          </form>
        </div>,
          document.body
        )}
    </div>
  );
}
