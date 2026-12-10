"use client";

import React, { useEffect, useState } from "react";
import {
  Sheet,
  Button,
  Input,
  Textarea,
  Select,
  Badge,
  Card,
} from "@/components/ui";
import { formatCurrency } from "@/lib/utils";
import {
  ShieldCheck,
  Sparkles,
  UserCheck,
  RefreshCw,
  Heart,
  Plus,
  CheckCircle2,
  XCircle,
} from "lucide-react";

interface ProductOption {
  id: string;
  name: string;
  brand?: string | null;
  size?: string | null;
  sellingPrice?: number;
}

export interface CustomerProfileSheetProps {
  customerId: string | null;
  isOpen: boolean;
  onClose: () => void;
  products: ProductOption[];
  onUpdated?: () => void;
}

function splitCsv(value: string): string[] {
  return value
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

function joinCsv(arr?: string[] | null): string {
  return Array.isArray(arr) ? arr.join(", ") : "";
}

export function CustomerProfileSheet({
  customerId,
  isOpen,
  onClose,
  products,
  onUpdated,
}: CustomerProfileSheetProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [profileData, setProfileData] = useState<any>(null);

  // Consent state
  const [generalConsent, setGeneralConsent] = useState(false);
  const [consentNotes, setConsentNotes] = useState("");
  const [savingConsent, setSavingConsent] = useState(false);

  // Manual preferences state
  const [brandsCsv, setBrandsCsv] = useState("");
  const [familiesCsv, setFamiliesCsv] = useState("");
  const [notesCsv, setNotesCsv] = useState("");
  const [categoriesCsv, setCategoriesCsv] = useState("");
  const [concentrationsCsv, setConcentrationsCsv] = useState("");
  const [sizesCsv, setSizesCsv] = useState("");
  const [occasionsCsv, setOccasionsCsv] = useState("");
  const [budgetMin, setBudgetMin] = useState("");
  const [budgetMax, setBudgetMax] = useState("");
  const [staffNotes, setStaffNotes] = useState("");
  const [savingPrefs, setSavingPrefs] = useState(false);

  // Recompute
  const [recomputing, setRecomputing] = useState(false);

  // Add interest form
  const [newInterestProductId, setNewInterestProductId] = useState("");
  const [newInterestPriority, setNewInterestPriority] = useState<"NORMAL" | "HIGH">("NORMAL");
  const [newInterestNotify, setNewInterestNotify] = useState(true);
  const [newInterestNotes, setNewInterestNotes] = useState("");
  const [addingInterest, setAddingInterest] = useState(false);

  const loadProfile = async (id: string) => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/customer-intelligence/profiles/${id}`);
      const json = await res.json();
      if (!json.success) {
        throw new Error(json.error || "Failed to load customer intelligence profile");
      }
      const d = json.data;
      setProfileData(d);
      setGeneralConsent(Boolean(d.consent?.generalNewStockConsent));
      setConsentNotes(d.consent?.generalConsentNotes || "");

      const m = d.manualPreferences || {};
      setBrandsCsv(joinCsv(m.preferredBrands));
      setFamiliesCsv(joinCsv(m.fragranceFamilies));
      setNotesCsv(joinCsv(m.fragranceNotes));
      setCategoriesCsv(joinCsv(m.categories));
      setConcentrationsCsv(joinCsv(m.concentrations));
      setSizesCsv(joinCsv(m.bottleSizes));
      setOccasionsCsv(joinCsv(m.occasions));
      setBudgetMin(m.budgetMin !== null && m.budgetMin !== undefined ? String(m.budgetMin) : "");
      setBudgetMax(m.budgetMax !== null && m.budgetMax !== undefined ? String(m.budgetMax) : "");
      setStaffNotes(m.staffNotes || "");
    } catch (err: any) {
      setError(err.message || "Failed to load profile");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen && customerId) {
      setSuccessMsg(null);
      loadProfile(customerId);
    }
  }, [isOpen, customerId]);

  const notifyParent = () => {
    window.dispatchEvent(new CustomEvent("avencia:sync:customer-intelligence"));
    onUpdated?.();
  };

  const handleSaveConsent = async () => {
    if (!customerId) return;
    setSavingConsent(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const res = await fetch(`/api/customer-intelligence/profiles/${customerId}/consent`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          generalNewStockConsent: generalConsent,
          generalConsentNotes: consentNotes.trim() || null,
        }),
      });
      const json = await res.json();
      if (!json.success) throw new Error(json.error || "Failed to save consent");
      setProfileData(json.data);
      setSuccessMsg("General new-stock alert consent updated.");
      notifyParent();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSavingConsent(false);
    }
  };

  const handleSaveManualPrefs = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customerId) return;
    setSavingPrefs(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const res = await fetch(`/api/customer-intelligence/profiles/${customerId}/preferences`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          manualPreferredBrands: splitCsv(brandsCsv),
          manualFragranceFamilies: splitCsv(familiesCsv),
          manualFragranceNotes: splitCsv(notesCsv),
          manualCategories: splitCsv(categoriesCsv),
          manualConcentrations: splitCsv(concentrationsCsv),
          manualBottleSizes: splitCsv(sizesCsv),
          manualOccasions: splitCsv(occasionsCsv),
          budgetMin: budgetMin.trim() ? Number(budgetMin) : null,
          budgetMax: budgetMax.trim() ? Number(budgetMax) : null,
          staffNotes: staffNotes.trim() || null,
        }),
      });
      const json = await res.json();
      if (!json.success) throw new Error(json.error || "Failed to save manual preferences");
      setProfileData(json.data);
      setSuccessMsg("Manual preferences saved (learned history untouched).");
      notifyParent();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSavingPrefs(false);
    }
  };

  const handleRecompute = async () => {
    if (!customerId) return;
    setRecomputing(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const res = await fetch(`/api/customer-intelligence/profiles/${customerId}/recompute`, {
        method: "POST",
      });
      const json = await res.json();
      if (!json.success) throw new Error(json.error || "Failed to recompute preferences");
      await loadProfile(customerId);
      setSuccessMsg("Purchase-derived preferences refreshed from valid net sales.");
      notifyParent();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setRecomputing(false);
    }
  };

  const handleAddInterest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customerId || !newInterestProductId) return;
    setAddingInterest(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const res = await fetch("/api/customer-intelligence/interests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customerId,
          productId: newInterestProductId,
          priority: newInterestPriority,
          source: "CUSTOMER_REQUEST",
          notifyOnRestock: newInterestNotify,
          notes: newInterestNotes.trim() || null,
        }),
      });
      const json = await res.json();
      if (!json.success) throw new Error(json.error || "Failed to add product interest");
      setNewInterestProductId("");
      setNewInterestNotes("");
      await loadProfile(customerId);
      setSuccessMsg("Interested product / restock request recorded.");
      notifyParent();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setAddingInterest(false);
    }
  };

  const handleUpdateInterestStatus = async (interestId: string, status: "FULFILLED" | "CANCELLED") => {
    if (!customerId) return;
    setError(null);
    try {
      const res = await fetch(`/api/customer-intelligence/interests/${interestId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      const json = await res.json();
      if (!json.success) throw new Error(json.error || "Failed to update request");
      await loadProfile(customerId);
      notifyParent();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const customer = profileData?.customer;
  const derived = profileData?.derivedPreferences;
  const interests: any[] = profileData?.interests || [];

  return (
    <Sheet
      isOpen={isOpen}
      onClose={onClose}
      title={customer ? `${customer.name} — Perfume Intelligence` : "Customer Perfume Profile"}
      description={customer?.phone ? `Phone: ${customer.phone}` : "Manage preferences, consent, and restock requests"}
      size="lg"
    >
      {loading && !profileData ? (
        <div className="py-12 text-center text-sm text-muted-foreground">Loading customer intelligence...</div>
      ) : (
        <div className="space-y-6 pb-8">
          {error && (
            <div className="p-3 rounded-xl bg-destructive/10 border border-destructive/30 text-xs text-destructive font-medium">
              {error}
            </div>
          )}
          {successMsg && (
            <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-700 dark:text-emerald-300 font-medium">
              {successMsg}
            </div>
          )}

          {/* 1. General Consent (Explicit Opt-In, Separate from Product Restock Requests) */}
          <Card className="p-4 space-y-3 border-border">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-primary" />
                <div>
                  <h4 className="text-sm font-semibold text-foreground">General New-Stock Alert Consent</h4>
                  <p className="text-xs text-muted-foreground">
                    Required before matching general preferences or purchase history. Separate from product-specific restock alerts.
                  </p>
                </div>
              </div>
              <Badge variant={generalConsent ? "success" : "secondary"} dot>
                {generalConsent ? "Opted In" : "Not Opted In"}
              </Badge>
            </div>

            <label className="flex items-center gap-2.5 text-xs font-medium text-foreground cursor-pointer pt-1">
              <input
                type="checkbox"
                checked={generalConsent}
                onChange={(e) => setGeneralConsent(e.target.checked)}
                className="w-4 h-4 rounded border-border accent-primary"
              />
              <span>Customer explicitly consented to general new-stock notifications</span>
            </label>

            <div className="flex flex-col sm:flex-row gap-2 items-stretch sm:items-end">
              <div className="flex-1">
                <Input
                  label="Consent Note (Optional)"
                  placeholder="e.g. Opted in at showroom checkout"
                  value={consentNotes}
                  onChange={(e) => setConsentNotes(e.target.value)}
                />
              </div>
              <Button
                size="md"
                variant="outline"
                onClick={handleSaveConsent}
                isLoading={savingConsent}
              >
                Save Consent
              </Button>
            </div>
          </Card>

          {/* 2. Manually Recorded Preferences (Staff Input) */}
          <Card className="p-4 space-y-4 border-border">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <UserCheck className="w-4 h-4 text-primary" />
                <div>
                  <h4 className="text-sm font-semibold text-foreground">Manually Recorded Preferences</h4>
                  <p className="text-xs text-muted-foreground">
                    Staff-recorded profile. Never overwritten by automatic sales learning.
                  </p>
                </div>
              </div>
              <Badge variant="outline">Staff Recorded</Badge>
            </div>

            <form onSubmit={handleSaveManualPrefs} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Input
                  label="Preferred Brands (comma-separated)"
                  placeholder="Dior, Creed, Tom Ford"
                  value={brandsCsv}
                  onChange={(e) => setBrandsCsv(e.target.value)}
                />
                <Input
                  label="Fragrance Families"
                  placeholder="Woody Spicy, Amber Floral"
                  value={familiesCsv}
                  onChange={(e) => setFamiliesCsv(e.target.value)}
                />
                <Input
                  label="Preferred Notes"
                  placeholder="Oud, Vanilla, Bergamot"
                  value={notesCsv}
                  onChange={(e) => setNotesCsv(e.target.value)}
                />
                <Input
                  label="Product Categories"
                  placeholder="Perfumes, Body Oils"
                  value={categoriesCsv}
                  onChange={(e) => setCategoriesCsv(e.target.value)}
                />
                <Input
                  label="Concentrations"
                  placeholder="EDP, Extrait, Elixir"
                  value={concentrationsCsv}
                  onChange={(e) => setConcentrationsCsv(e.target.value)}
                />
                <Input
                  label="Bottle Sizes"
                  placeholder="50ml, 100ml"
                  value={sizesCsv}
                  onChange={(e) => setSizesCsv(e.target.value)}
                />
                <Input
                  label="Occasion Preferences"
                  placeholder="Office, Wedding, Date Night"
                  value={occasionsCsv}
                  onChange={(e) => setOccasionsCsv(e.target.value)}
                />
                <div className="grid grid-cols-2 gap-2">
                  <Input
                    label="Min Budget (GH₵)"
                    type="number"
                    min="0"
                    step="0.01"
                    placeholder="300"
                    value={budgetMin}
                    onChange={(e) => setBudgetMin(e.target.value)}
                  />
                  <Input
                    label="Max Budget (GH₵)"
                    type="number"
                    min="0"
                    step="0.01"
                    placeholder="1500"
                    value={budgetMax}
                    onChange={(e) => setBudgetMax(e.target.value)}
                  />
                </div>
              </div>

              <Textarea
                label="Staff Fragrance Notes"
                placeholder="Notes on sillage, gifting preferences, sensitivities..."
                value={staffNotes}
                onChange={(e) => setStaffNotes(e.target.value)}
              />

              <div className="flex justify-end">
                <Button type="submit" size="md" isLoading={savingPrefs}>
                  Save Manual Preferences
                </Button>
              </div>
            </form>
          </Card>

          {/* 3. Automatically Derived Purchase Intelligence (Read-Only) */}
          <Card className="p-4 space-y-3 border-border bg-muted/20">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-primary" />
                <div>
                  <h4 className="text-sm font-semibold text-foreground">
                    Automatically Learned from Purchase History
                  </h4>
                  <p className="text-xs text-muted-foreground">
                    Computed from net valid sales after refunds, voids, and cancellations.
                  </p>
                </div>
              </div>
              <Button
                size="sm"
                variant="outline"
                onClick={handleRecompute}
                isLoading={recomputing}
                leftIcon={<RefreshCw className="w-3.5 h-3.5" />}
              >
                Recompute
              </Button>
            </div>

            <div className="grid grid-cols-3 gap-2 text-xs">
              <div className="p-2.5 rounded-xl bg-card border border-border">
                <div className="text-muted-foreground">Valid Orders</div>
                <div className="text-base font-bold text-foreground tabular-nums">
                  {derived?.validOrderCount ?? 0}
                </div>
              </div>
              <div className="p-2.5 rounded-xl bg-card border border-border">
                <div className="text-muted-foreground">Net Units</div>
                <div className="text-base font-bold text-foreground tabular-nums">
                  {derived?.netUnitsCount ?? 0}
                </div>
              </div>
              <div className="p-2.5 rounded-xl bg-card border border-border">
                <div className="text-muted-foreground">Avg Spend</div>
                <div className="text-base font-bold text-foreground tabular-nums">
                  {derived?.averageSpend !== null && derived?.averageSpend !== undefined
                    ? formatCurrency(derived.averageSpend)
                    : "—"}
                </div>
              </div>
            </div>

            <div className="space-y-2 text-xs">
              {[
                { label: "Learned Brands", items: derived?.preferredBrands },
                { label: "Learned Families", items: derived?.fragranceFamilies },
                { label: "Learned Notes", items: derived?.fragranceNotes },
                { label: "Learned Concentrations", items: derived?.concentrations },
                { label: "Learned Sizes", items: derived?.bottleSizes },
              ].map((group) =>
                Array.isArray(group.items) && group.items.length > 0 ? (
                  <div key={group.label} className="flex items-center flex-wrap gap-1.5">
                    <span className="text-muted-foreground font-medium mr-1">{group.label}:</span>
                    {group.items.slice(0, 6).map((item: any) => (
                      <Badge key={item.value} variant="info">
                        {item.value} ({item.count})
                      </Badge>
                    ))}
                  </div>
                ) : null
              )}

              {Array.isArray(derived?.purchasedProducts) && derived.purchasedProducts.length > 0 ? (
                <div className="pt-1">
                  <div className="text-muted-foreground font-medium mb-1">Previously Purchased Products:</div>
                  <div className="space-y-1">
                    {derived.purchasedProducts.slice(0, 6).map((p: any) => (
                      <div
                        key={p.productId}
                        className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-card border border-border"
                      >
                        <span className="font-medium text-foreground truncate">
                          {p.name}
                          {p.size ? ` (${p.size})` : ""}
                        </span>
                        <span className="text-muted-foreground tabular-nums ml-2 shrink-0">
                          {p.netQuantity} unit{p.netQuantity === 1 ? "" : "s"}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <p className="text-muted-foreground italic">No net purchase history recorded yet.</p>
              )}
            </div>
          </Card>

          {/* 4. Interested Products & Restock Requests */}
          <Card className="p-4 space-y-3 border-border">
            <div className="flex items-center gap-2">
              <Heart className="w-4 h-4 text-primary" />
              <div>
                <h4 className="text-sm font-semibold text-foreground">
                  Interested Products &amp; Restock Requests
                </h4>
                <p className="text-xs text-muted-foreground">
                  Product-specific restock alerts never subscribe the customer to general marketing.
                </p>
              </div>
            </div>

            <form onSubmit={handleAddInterest} className="p-3 rounded-xl bg-muted/30 border border-border space-y-2.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <Select
                  label="Select Perfume"
                  value={newInterestProductId}
                  onChange={(e) => setNewInterestProductId(e.target.value)}
                  options={[
                    { value: "", label: "Choose a product..." },
                    ...products.map((p) => ({
                      value: p.id,
                      label: `${p.name}${p.size ? ` (${p.size})` : ""}`,
                    })),
                  ]}
                />
                <Select
                  label="Priority"
                  value={newInterestPriority}
                  onChange={(e) => setNewInterestPriority(e.target.value as "NORMAL" | "HIGH")}
                  options={[
                    { value: "NORMAL", label: "Normal Priority" },
                    { value: "HIGH", label: "High Priority" },
                  ]}
                />
              </div>

              <Input
                label="Request Note (Optional)"
                placeholder="e.g. Customer asked to be notified when 100ml restocks"
                value={newInterestNotes}
                onChange={(e) => setNewInterestNotes(e.target.value)}
              />

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-1">
                <label className="flex items-center gap-2 text-xs font-medium text-foreground cursor-pointer">
                  <input
                    type="checkbox"
                    checked={newInterestNotify}
                    onChange={(e) => setNewInterestNotify(e.target.checked)}
                    className="w-4 h-4 rounded border-border accent-primary"
                  />
                  <span>Notify customer when this specific product restocks</span>
                </label>

                <Button
                  type="submit"
                  size="sm"
                  disabled={!newInterestProductId}
                  isLoading={addingInterest}
                  leftIcon={<Plus className="w-3.5 h-3.5" />}
                >
                  Add Request
                </Button>
              </div>
            </form>

            {interests.length === 0 ? (
              <p className="text-xs text-muted-foreground italic">No product interest requests recorded.</p>
            ) : (
              <div className="space-y-2">
                {interests.map((item) => (
                  <div
                    key={item.id}
                    className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-2.5 rounded-xl border border-border bg-card text-xs"
                  >
                    <div className="space-y-0.5 min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-semibold text-foreground">
                          {item.product?.name || "Perfume"}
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
                        {item.notifyOnRestock && (
                          <Badge variant="gold">Restock Alert Consent</Badge>
                        )}
                      </div>
                      {item.notes && <p className="text-muted-foreground">{item.notes}</p>}
                    </div>

                    {item.status === "ACTIVE" && (
                      <div className="flex items-center gap-1.5 shrink-0">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => handleUpdateInterestStatus(item.id, "FULFILLED")}
                          leftIcon={<CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />}
                        >
                          Fulfill
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => handleUpdateInterestStatus(item.id, "CANCELLED")}
                          leftIcon={<XCircle className="w-3.5 h-3.5 text-muted-foreground" />}
                        >
                          Cancel
                        </Button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      )}
    </Sheet>
  );
}
