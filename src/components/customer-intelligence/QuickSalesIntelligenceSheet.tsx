"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
  AlertCircle,
  Bell,
  BellOff,
  CheckCircle2,
  Heart,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  Tag,
  UserCheck,
  XCircle,
} from "lucide-react";
import {
  INITIAL_REQUEST_FORM_STATE,
  QuickConsentFormState,
  QuickIntelligenceProductOption,
  QuickIntelligenceTab,
  QuickPreferencesFormState,
  QuickRequestFormState,
  buildManualPreferencesPayload,
  createQuickIntelligenceApiClient,
  extractProductMetadataSuggestions,
  filterProductsForRequestSearch,
  hasActiveInterestForProduct,
  mapProfileToFormStates,
  splitCsvTokens,
  toggleCsvToken,
} from "./quick-sales-intelligence-helpers";

export interface QuickSalesIntelligenceSheetProps {
  isOpen: boolean;
  onClose: () => void;
  customerId: string | null;
  customerName?: string | null;
  customerPhone?: string | null;
  products?: QuickIntelligenceProductOption[];
  userRole?: string;
  initialTab?: QuickIntelligenceTab;
  onUpdated?: () => void;
}

const EMPTY_PREFS_FORM: QuickPreferencesFormState = {
  preferredBrandsCsv: "",
  fragranceFamiliesCsv: "",
  fragranceNotesCsv: "",
  concentrationsCsv: "",
  bottleSizesCsv: "",
  occasionsCsv: "",
  budgetMin: "",
  budgetMax: "",
  staffNotes: "",
};

const EMPTY_CONSENT_FORM: QuickConsentFormState = {
  generalNewStockConsent: false,
  generalConsentNotes: "",
};

const TABS: { id: QuickIntelligenceTab; label: string }[] = [
  { id: "overview", label: "Overview" },
  { id: "preferences", label: "Preferences" },
  { id: "requests", label: "Perfume Requests" },
  { id: "consent", label: "Consent" },
];

export function QuickSalesIntelligenceSheet({
  isOpen,
  onClose,
  customerId,
  customerName,
  customerPhone,
  products: providedProducts,
  userRole,
  initialTab = "overview",
  onUpdated,
}: QuickSalesIntelligenceSheetProps) {
  const api = useMemo(
    () => createQuickIntelligenceApiClient((url, init) => fetch(url, init)),
    []
  );

  const [activeTab, setActiveTab] = useState<QuickIntelligenceTab>(initialTab);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const [profileData, setProfileData] = useState<any>(null);
  const [interests, setInterests] = useState<any[]>([]);
  const [fetchedProducts, setFetchedProducts] = useState<QuickIntelligenceProductOption[]>([]);

  const [prefsForm, setPrefsForm] = useState<QuickPreferencesFormState>(EMPTY_PREFS_FORM);
  const [requestForm, setRequestForm] = useState<QuickRequestFormState>(
    INITIAL_REQUEST_FORM_STATE
  );
  const [consentForm, setConsentForm] = useState<QuickConsentFormState>(EMPTY_CONSENT_FORM);

  const [savingPrefs, setSavingPrefs] = useState(false);
  const [addingRequest, setAddingRequest] = useState(false);
  const [updatingInterestId, setUpdatingInterestId] = useState<string | null>(null);
  const [savingConsent, setSavingConsent] = useState(false);

  const loadSeqRef = useRef(0);
  const submitLockRef = useRef({
    prefs: false,
    request: false,
    consent: false,
  });

  const resolvedProducts = useMemo(() => {
    if (Array.isArray(providedProducts) && providedProducts.length > 0) {
      return providedProducts;
    }
    return fetchedProducts;
  }, [providedProducts, fetchedProducts]);

  const metadataSuggestions = useMemo(
    () => extractProductMetadataSuggestions(resolvedProducts),
    [resolvedProducts]
  );

  const filteredProducts = useMemo(
    () => filterProductsForRequestSearch(resolvedProducts, requestForm.searchQuery),
    [resolvedProducts, requestForm.searchQuery]
  );

  const activeRequests = useMemo(
    () => interests.filter((item) => item?.status === "ACTIVE"),
    [interests]
  );

  const duplicateActiveProductSelected = useMemo(
    () => hasActiveInterestForProduct(interests, requestForm.productId),
    [interests, requestForm.productId]
  );

  const canViewFinancialMetrics = useMemo(() => {
    if (userRole === "WORKER") return false;
    const avg = profileData?.derivedPreferences?.averageSpend;
    return avg !== null && avg !== undefined;
  }, [userRole, profileData]);

  const loadCustomerIntelligence = useCallback(
    async (targetCustomerId: string) => {
      const seq = ++loadSeqRef.current;
      setLoading(true);
      setLoadError(null);
      setActionError(null);

      try {
        const needsProducts = !providedProducts || providedProducts.length === 0;
        const [{ profile, interests: loadedInterests }, catalogProducts] = await Promise.all([
          api.loadProfileAndInterests(targetCustomerId),
          needsProducts ? api.loadProducts() : Promise.resolve(null),
        ]);

        if (seq !== loadSeqRef.current) return;

        setProfileData(profile);
        setInterests(loadedInterests);
        if (catalogProducts) {
          setFetchedProducts(catalogProducts);
        }

        const mapped = mapProfileToFormStates(profile);
        setPrefsForm(mapped.preferences);
        setConsentForm(mapped.consent);
        setRequestForm(INITIAL_REQUEST_FORM_STATE);
      } catch (err: any) {
        if (seq !== loadSeqRef.current) return;
        setLoadError(err?.message || "Failed to load customer intelligence");
      } finally {
        if (seq === loadSeqRef.current) {
          setLoading(false);
        }
      }
    },
    [api, providedProducts]
  );

  useEffect(() => {
    if (isOpen && customerId) {
      setActiveTab(initialTab);
      setSuccessMsg(null);
      loadCustomerIntelligence(customerId);
    }
  }, [isOpen, customerId, initialTab, loadCustomerIntelligence]);

  const notifySyncListeners = useCallback(() => {
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("avencia:sync:customer-intelligence"));
    }
    onUpdated?.();
  }, [onUpdated]);

  const handleTabChange = (nextTab: QuickIntelligenceTab) => {
    setActiveTab(nextTab);
    setActionError(null);
  };

  const handleSaveManualPreferences = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customerId || submitLockRef.current.prefs) return;

    let payload;
    try {
      payload = buildManualPreferencesPayload(prefsForm);
    } catch (validationErr: any) {
      setActionError(validationErr?.message || "Please check preference values.");
      return;
    }

    submitLockRef.current.prefs = true;
    setSavingPrefs(true);
    setActionError(null);
    setSuccessMsg(null);

    try {
      const updatedProfile = await api.saveManualPreferences(customerId, payload);
      setProfileData(updatedProfile);
      const mapped = mapProfileToFormStates(updatedProfile);
      // Sync preferences section from saved response while keeping unsaved request/consent drafts intact
      setPrefsForm(mapped.preferences);
      setSuccessMsg("Fragrance preferences saved. Purchase history remains untouched.");
      notifySyncListeners();
    } catch (err: any) {
      setActionError(err?.message || "Failed to save fragrance preferences");
    } finally {
      submitLockRef.current.prefs = false;
      setSavingPrefs(false);
    }
  };

  const handleCreateProductRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customerId || submitLockRef.current.request) return;
    if (!requestForm.productId) {
      setActionError("Please select a perfume first.");
      return;
    }
    if (duplicateActiveProductSelected) {
      setActionError("This customer already has an active request for the selected perfume.");
      return;
    }

    submitLockRef.current.request = true;
    setAddingRequest(true);
    setActionError(null);
    setSuccessMsg(null);

    try {
      const created = await api.createProductRequest({
        customerId,
        productId: requestForm.productId,
        priority: requestForm.priority,
        source: "CUSTOMER_REQUEST",
        notifyOnRestock: requestForm.notifyOnRestock,
        notes: requestForm.notes.trim() || null,
      });

      setInterests((prev) => [created, ...prev.filter((i) => i.id !== created.id)]);
      setRequestForm(INITIAL_REQUEST_FORM_STATE);
      setSuccessMsg(
        requestForm.notifyOnRestock
          ? "Perfume request recorded with restock alert enabled for this item only."
          : "Perfume request recorded without restock notification."
      );
      notifySyncListeners();
    } catch (err: any) {
      setActionError(err?.message || "Failed to record perfume request");
    } finally {
      submitLockRef.current.request = false;
      setAddingRequest(false);
    }
  };

  const handleUpdateInterest = async (
    interestId: string,
    payload: {
      status?: "ACTIVE" | "FULFILLED" | "CANCELLED";
      notifyOnRestock?: boolean;
    },
    confirmationText: string
  ) => {
    if (!customerId || updatingInterestId) return;
    setUpdatingInterestId(interestId);
    setActionError(null);
    setSuccessMsg(null);

    try {
      const updated = await api.updateProductRequest(interestId, payload);
      setInterests((prev) => prev.map((item) => (item.id === interestId ? updated : item)));
      setSuccessMsg(confirmationText);
      notifySyncListeners();
    } catch (err: any) {
      setActionError(err?.message || "Failed to update perfume request");
    } finally {
      setUpdatingInterestId(null);
    }
  };

  const handleSaveConsent = async () => {
    if (!customerId || submitLockRef.current.consent) return;

    submitLockRef.current.consent = true;
    setSavingConsent(true);
    setActionError(null);
    setSuccessMsg(null);

    try {
      const updatedProfile = await api.saveGeneralConsent(customerId, {
        generalNewStockConsent: Boolean(consentForm.generalNewStockConsent),
        generalConsentNotes: consentForm.generalConsentNotes.trim() || null,
      });
      setProfileData(updatedProfile);
      const mapped = mapProfileToFormStates(updatedProfile);
      // Sync consent section from saved response while keeping unsaved preference/request drafts intact
      setConsentForm(mapped.consent);
      setSuccessMsg(
        mapped.consent.generalNewStockConsent
          ? "General new-stock matching consent enabled."
          : "General new-stock matching consent disabled."
      );
      notifySyncListeners();
    } catch (err: any) {
      setActionError(err?.message || "Failed to update general consent");
    } finally {
      submitLockRef.current.consent = false;
      setSavingConsent(false);
    }
  };

  const displayName = profileData?.customer?.name || customerName || "Customer";
  const displayPhone = profileData?.customer?.phone ?? customerPhone ?? null;
  const manual = profileData?.manualPreferences || {};
  const derived = profileData?.derivedPreferences || {};
  const savedConsent = Boolean(profileData?.consent?.generalNewStockConsent);

  const hasAnyManualPrefs =
    (manual.preferredBrands?.length || 0) > 0 ||
    (manual.fragranceFamilies?.length || 0) > 0 ||
    (manual.fragranceNotes?.length || 0) > 0 ||
    (manual.concentrations?.length || 0) > 0 ||
    (manual.bottleSizes?.length || 0) > 0 ||
    (manual.occasions?.length || 0) > 0 ||
    manual.budgetMin !== null && manual.budgetMin !== undefined ||
    manual.budgetMax !== null && manual.budgetMax !== undefined ||
    Boolean(manual.staffNotes);

  const selectedProductObj = resolvedProducts.find((p) => p.id === requestForm.productId);

  return (
    <Sheet
      isOpen={isOpen}
      onClose={onClose}
      size="lg"
      title={
        <div className="flex items-center gap-2 flex-wrap">
          <span>{displayName}</span>
          <Badge variant="gold">Quick Intelligence</Badge>
        </div>
      }
      description={
        displayPhone
          ? `Phone: ${displayPhone} • Capture fragrance profile & requests without leaving sales`
          : "Capture fragrance preferences, requests & consent without leaving sales"
      }
      footer={
        <div className="flex items-center justify-between gap-3">
          <span className="text-[11px] text-muted-foreground">
            Saved directly to existing customer profile
          </span>
          <Button type="button" variant="outline" size="sm" onClick={onClose}>
            Done
          </Button>
        </div>
      }
    >
      {!customerId ? (
        <div className="py-10 text-center text-sm text-muted-foreground">
          Select a customer first to view or update fragrance intelligence.
        </div>
      ) : loading && !profileData ? (
        <div className="py-12 flex flex-col items-center justify-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="w-5 h-5 animate-spin text-primary" />
          <span>Loading customer intelligence...</span>
        </div>
      ) : loadError && !profileData ? (
        <Card className="p-4 border-destructive/30 bg-destructive/10 space-y-3">
          <div className="flex items-start gap-2 text-xs text-destructive">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{loadError}</span>
          </div>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => loadCustomerIntelligence(customerId)}
            leftIcon={<RefreshCw className="w-3.5 h-3.5" />}
          >
            Retry
          </Button>
        </Card>
      ) : (
        <div className="space-y-4">
          {/* Quick Section Navigation */}
          <div
            role="tablist"
            aria-label="Customer Intelligence Sections"
            className="flex items-center gap-1.5 overflow-x-auto pb-1 border-b border-border"
          >
            {TABS.map((tab) => {
              const isSelected = activeTab === tab.id;
              const badgeCount =
                tab.id === "requests" && activeRequests.length > 0
                  ? activeRequests.length
                  : null;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  onClick={() => handleTabChange(tab.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors flex items-center gap-1.5 cursor-pointer ${
                    isSelected
                      ? "bg-primary text-primary-foreground shadow-xs"
                      : "text-muted-foreground hover:text-foreground hover:bg-muted"
                  }`}
                >
                  <span>{tab.label}</span>
                  {badgeCount !== null && (
                    <span
                      className={`px-1.5 py-0.2 rounded-full text-[10px] font-semibold ${
                        isSelected
                          ? "bg-primary-foreground/20 text-primary-foreground"
                          : "bg-secondary text-foreground"
                      }`}
                    >
                      {badgeCount}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {/* Feedback Banners */}
          {(actionError || loadError) && (
            <div className="p-3 rounded-xl bg-destructive/10 border border-destructive/30 text-xs text-destructive font-medium flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{actionError || loadError}</span>
            </div>
          )}

          {successMsg && (
            <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-700 dark:text-emerald-300 font-medium flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{successMsg}</span>
            </div>
          )}

          {/* TAB A: OVERVIEW */}
          {activeTab === "overview" && (
            <div className="space-y-4">
              {/* Summary Strip */}
              <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl bg-muted/30 border border-border">
                <div className="text-xs space-y-0.5">
                  <div className="font-semibold text-foreground">{displayName}</div>
                  <div className="text-muted-foreground">
                    {displayPhone || "No phone number recorded"}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <Badge variant={savedConsent ? "success" : "secondary"} dot>
                    {savedConsent ? "General Stock Alerts: On" : "General Stock Alerts: Off"}
                  </Badge>
                  <Badge variant={activeRequests.length > 0 ? "info" : "outline"}>
                    {activeRequests.length} Active Request{activeRequests.length === 1 ? "" : "s"}
                  </Badge>
                </div>
              </div>

              {/* Manual Preferences Summary */}
              <Card className="p-3.5 space-y-2.5 border-border">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <UserCheck className="w-4 h-4 text-primary" />
                    <h4 className="text-xs font-semibold uppercase tracking-wide text-foreground">
                      Manually Recorded Preferences
                    </h4>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Badge variant="outline">Staff Recorded</Badge>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => handleTabChange("preferences")}
                    >
                      Edit
                    </Button>
                  </div>
                </div>

                {!hasAnyManualPrefs ? (
                  <p className="text-xs text-muted-foreground italic">
                    No staff preferences recorded yet. Use the Preferences tab to capture preferred scents or budget.
                  </p>
                ) : (
                  <div className="space-y-1.5 text-xs">
                    {[
                      { label: "Brands", items: manual.preferredBrands },
                      { label: "Families", items: manual.fragranceFamilies },
                      { label: "Notes", items: manual.fragranceNotes },
                      { label: "Concentrations", items: manual.concentrations },
                      { label: "Sizes", items: manual.bottleSizes },
                      { label: "Occasions", items: manual.occasions },
                    ].map((group) =>
                      Array.isArray(group.items) && group.items.length > 0 ? (
                        <div key={group.label} className="flex flex-wrap items-center gap-1">
                          <span className="text-muted-foreground font-medium mr-1">
                            {group.label}:
                          </span>
                          {group.items.map((val: string) => (
                            <Badge key={val} variant="default">
                              {val}
                            </Badge>
                          ))}
                        </div>
                      ) : null
                    )}

                    {(manual.budgetMin !== null && manual.budgetMin !== undefined) ||
                    (manual.budgetMax !== null && manual.budgetMax !== undefined) ? (
                      <div className="text-xs text-muted-foreground">
                        <span className="font-medium text-foreground">Budget:</span>{" "}
                        {manual.budgetMin !== null && manual.budgetMin !== undefined
                          ? formatCurrency(manual.budgetMin)
                          : "Any"}{" "}
                        —{" "}
                        {manual.budgetMax !== null && manual.budgetMax !== undefined
                          ? formatCurrency(manual.budgetMax)
                          : "Any"}
                      </div>
                    ) : null}

                    {manual.staffNotes && (
                      <div className="p-2 rounded-lg bg-muted/40 text-xs text-foreground">
                        <span className="font-medium text-muted-foreground">Staff Notes: </span>
                        {manual.staffNotes}
                      </div>
                    )}
                  </div>
                )}
              </Card>

              {/* Learned Purchase Preferences Summary (Read-Only) */}
              <Card className="p-3.5 space-y-2.5 border-border bg-muted/20">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-primary" />
                    <h4 className="text-xs font-semibold uppercase tracking-wide text-foreground">
                      Learned from Purchase History
                    </h4>
                  </div>
                  <Badge variant="info">Auto-Learned</Badge>
                </div>

                <div
                  className={`grid gap-2 text-xs ${
                    canViewFinancialMetrics ? "grid-cols-3" : "grid-cols-2"
                  }`}
                >
                  <div className="p-2 rounded-lg bg-card border border-border">
                    <div className="text-[11px] text-muted-foreground">Valid Orders</div>
                    <div className="text-sm font-bold text-foreground tabular-nums">
                      {derived?.validOrderCount ?? 0}
                    </div>
                  </div>
                  <div className="p-2 rounded-lg bg-card border border-border">
                    <div className="text-[11px] text-muted-foreground">Net Units</div>
                    <div className="text-sm font-bold text-foreground tabular-nums">
                      {derived?.netUnitsCount ?? 0}
                    </div>
                  </div>
                  {canViewFinancialMetrics && (
                    <div className="p-2 rounded-lg bg-card border border-border">
                      <div className="text-[11px] text-muted-foreground">Avg Spend</div>
                      <div className="text-sm font-bold text-foreground tabular-nums">
                        {formatCurrency(derived.averageSpend)}
                      </div>
                    </div>
                  )}
                </div>

                {[
                  { label: "Brands", items: derived?.preferredBrands },
                  { label: "Families", items: derived?.fragranceFamilies },
                  { label: "Notes", items: derived?.fragranceNotes },
                  { label: "Concentrations", items: derived?.concentrations },
                  { label: "Sizes", items: derived?.bottleSizes },
                ].map((group) =>
                  Array.isArray(group.items) && group.items.length > 0 ? (
                    <div key={group.label} className="flex flex-wrap items-center gap-1 text-xs">
                      <span className="text-muted-foreground font-medium mr-1">
                        {group.label}:
                      </span>
                      {group.items.slice(0, 5).map((item: any) => (
                        <Badge key={item.value} variant="secondary">
                          {item.value} ({item.count})
                        </Badge>
                      ))}
                    </div>
                  ) : null
                )}

                {Array.isArray(derived?.purchasedProducts) &&
                derived.purchasedProducts.length > 0 ? (
                  <div className="space-y-1">
                    <div className="text-[11px] font-medium text-muted-foreground">
                      Purchased Products (net of refunds &amp; cancellations):
                    </div>
                    {derived.purchasedProducts.slice(0, 4).map((p: any) => (
                      <div
                        key={p.productId}
                        className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-card border border-border text-xs"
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
                ) : (
                  <p className="text-xs text-muted-foreground italic">
                    No valid purchase history recorded yet.
                  </p>
                )}
              </Card>

              {/* Active Requests Snapshot */}
              <Card className="p-3.5 space-y-2.5 border-border">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Heart className="w-4 h-4 text-primary" />
                    <h4 className="text-xs font-semibold uppercase tracking-wide text-foreground">
                      Active Perfume Requests
                    </h4>
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => handleTabChange("requests")}
                  >
                    Manage ({interests.length})
                  </Button>
                </div>

                {activeRequests.length === 0 ? (
                  <p className="text-xs text-muted-foreground italic">
                    No active perfume requests for this customer.
                  </p>
                ) : (
                  <div className="space-y-1.5">
                    {activeRequests.map((req) => (
                      <div
                        key={req.id}
                        className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg bg-muted/30 border border-border text-xs"
                      >
                        <div className="min-w-0">
                          <div className="font-medium text-foreground truncate">
                            {req.product?.name || "Perfume"}
                            {req.product?.size ? ` (${req.product.size})` : ""}
                          </div>
                          {req.notes && (
                            <div className="text-[11px] text-muted-foreground truncate">
                              {req.notes}
                            </div>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {req.priority === "HIGH" && <Badge variant="warning">High</Badge>}
                          <Badge variant={req.notifyOnRestock ? "success" : "secondary"}>
                            {req.notifyOnRestock ? "Restock Alert" : "Saved Only"}
                          </Badge>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </Card>
            </div>
          )}

          {/* TAB B: MANUAL FRAGRANCE PREFERENCES */}
          {activeTab === "preferences" && (
            <form onSubmit={handleSaveManualPreferences} className="space-y-3.5">
              <div className="p-2.5 rounded-xl bg-muted/40 border border-border text-xs text-muted-foreground">
                Record what the customer tells you (comma-separated). Saving updates{" "}
                <span className="font-medium text-foreground">manual preferences only</span>{" "}
                and never overwrites learned sales history or changes consent.
              </div>

              {(
                [
                  {
                    key: "preferredBrandsCsv",
                    label: "Preferred Perfume Brands",
                    placeholder: "e.g. Dior, Creed, Lattafa",
                    suggestions: metadataSuggestions.brands,
                  },
                  {
                    key: "fragranceFamiliesCsv",
                    label: "Fragrance Families",
                    placeholder: "e.g. Woody Spicy, Amber Floral, Fresh Citrus",
                    suggestions: metadataSuggestions.fragranceFamilies,
                  },
                  {
                    key: "fragranceNotesCsv",
                    label: "Preferred Fragrance Notes",
                    placeholder: "e.g. Oud, Vanilla, Bergamot, Musk",
                    suggestions: metadataSuggestions.fragranceNotes,
                  },
                  {
                    key: "concentrationsCsv",
                    label: "Concentrations",
                    placeholder: "e.g. EDP, Parfum, Extrait, Oil",
                    suggestions: metadataSuggestions.concentrations,
                  },
                  {
                    key: "bottleSizesCsv",
                    label: "Bottle Sizes",
                    placeholder: "e.g. 50ml, 100ml",
                    suggestions: metadataSuggestions.bottleSizes,
                  },
                  {
                    key: "occasionsCsv",
                    label: "Occasions",
                    placeholder: "e.g. Office, Wedding, Evening, Daily",
                    suggestions: metadataSuggestions.occasions,
                  },
                ] as const
              ).map((field) => {
                const selectedTokens = splitCsvTokens(prefsForm[field.key]).map((t) =>
                  t.toLowerCase()
                );
                return (
                  <div key={field.key} className="space-y-1.5">
                    <Input
                      label={field.label}
                      placeholder={field.placeholder}
                      value={prefsForm[field.key]}
                      onChange={(e) =>
                        setPrefsForm((prev) => ({
                          ...prev,
                          [field.key]: e.target.value,
                        }))
                      }
                    />
                    {field.suggestions.length > 0 && (
                      <div className="flex flex-wrap gap-1">
                        {field.suggestions.slice(0, 8).map((chip) => {
                          const active = selectedTokens.includes(chip.toLowerCase());
                          return (
                            <button
                              key={chip}
                              type="button"
                              onClick={() =>
                                setPrefsForm((prev) => ({
                                  ...prev,
                                  [field.key]: toggleCsvToken(prev[field.key], chip),
                                }))
                              }
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] border transition-colors cursor-pointer ${
                                active
                                  ? "bg-primary/15 border-primary text-foreground font-medium"
                                  : "bg-card border-border text-muted-foreground hover:text-foreground"
                              }`}
                            >
                              <Tag className="w-2.5 h-2.5" />
                              <span>{chip}</span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}

              <div className="grid grid-cols-2 gap-3">
                <Input
                  label="Min Budget (GH₵)"
                  type="number"
                  min="0"
                  step="0.01"
                  placeholder="e.g. 250"
                  value={prefsForm.budgetMin}
                  onChange={(e) =>
                    setPrefsForm((prev) => ({ ...prev, budgetMin: e.target.value }))
                  }
                />
                <Input
                  label="Max Budget (GH₵)"
                  type="number"
                  min="0"
                  step="0.01"
                  placeholder="e.g. 1200"
                  value={prefsForm.budgetMax}
                  onChange={(e) =>
                    setPrefsForm((prev) => ({ ...prev, budgetMax: e.target.value }))
                  }
                />
              </div>

              <Textarea
                label="Staff Fragrance Notes"
                placeholder="Gift buyer preferences, sensitivity to strong oud, preferred longevity..."
                value={prefsForm.staffNotes}
                onChange={(e) =>
                  setPrefsForm((prev) => ({ ...prev, staffNotes: e.target.value }))
                }
                rows={2}
              />

              <div className="flex justify-end pt-1">
                <Button type="submit" size="md" isLoading={savingPrefs}>
                  Save Preferences
                </Button>
              </div>
            </form>
          )}

          {/* TAB C: SPECIFIC PERFUME REQUESTS */}
          {activeTab === "requests" && (
            <div className="space-y-4">
              <form
                onSubmit={handleCreateProductRequest}
                className="p-3.5 rounded-xl bg-muted/30 border border-border space-y-3"
              >
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-foreground">
                    Search Existing Perfumes
                  </label>
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={requestForm.searchQuery}
                      onChange={(e) =>
                        setRequestForm((prev) => ({ ...prev, searchQuery: e.target.value }))
                      }
                      placeholder="Filter by perfume name, brand, size, or family..."
                      className="w-full h-9 pl-8 pr-3 rounded-lg bg-card border border-border text-xs text-foreground placeholder:text-muted-foreground focus:outline-hidden focus:ring-2 focus:ring-primary/30"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div className="sm:col-span-2">
                    <Select
                      label="Select Perfume"
                      value={requestForm.productId}
                      onChange={(e) =>
                        setRequestForm((prev) => ({ ...prev, productId: e.target.value }))
                      }
                      options={[
                        {
                          value: "",
                          label:
                            filteredProducts.length > 0
                              ? `Choose a perfume (${filteredProducts.length} matches)...`
                              : "No matching products found",
                        },
                        ...filteredProducts.map((p) => ({
                          value: p.id,
                          label: `${p.name}${p.brand ? ` — ${p.brand}` : ""}${
                            p.size ? ` (${p.size})` : ""
                          }`,
                        })),
                      ]}
                    />
                  </div>

                  <Select
                    label="Request Priority"
                    value={requestForm.priority}
                    onChange={(e) =>
                      setRequestForm((prev) => ({
                        ...prev,
                        priority: e.target.value as "NORMAL" | "HIGH",
                      }))
                    }
                    options={[
                      { value: "NORMAL", label: "Normal Priority" },
                      { value: "HIGH", label: "High Priority" },
                    ]}
                  />
                </div>

                {selectedProductObj && (
                  <div className="text-[11px] text-muted-foreground flex flex-wrap gap-2 px-2.5 py-1.5 rounded-lg bg-card border border-border">
                    {selectedProductObj.concentration && (
                      <span>Concentration: {selectedProductObj.concentration}</span>
                    )}
                    {selectedProductObj.fragranceFamily && (
                      <span>Family: {selectedProductObj.fragranceFamily}</span>
                    )}
                    {selectedProductObj.remainingStock !== undefined &&
                      selectedProductObj.remainingStock !== null && (
                        <span>Current Stock: {selectedProductObj.remainingStock}</span>
                      )}
                  </div>
                )}

                {duplicateActiveProductSelected && (
                  <div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-xs text-amber-700 dark:text-amber-300 flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>
                      An active request for this perfume already exists below. Update that
                      request instead of creating a duplicate.
                    </span>
                  </div>
                )}

                <Input
                  label="Request Note (Optional)"
                  placeholder="e.g. Wants 2 bottles when shipment lands"
                  value={requestForm.notes}
                  onChange={(e) =>
                    setRequestForm((prev) => ({ ...prev, notes: e.target.value }))
                  }
                />

                <div className="space-y-1.5">
                  <label className="flex items-start gap-2.5 text-xs font-medium text-foreground cursor-pointer">
                    <input
                      type="checkbox"
                      checked={requestForm.notifyOnRestock}
                      onChange={(e) =>
                        setRequestForm((prev) => ({
                          ...prev,
                          notifyOnRestock: e.target.checked,
                        }))
                      }
                      className="w-4 h-4 mt-0.5 rounded border-border accent-primary"
                    />
                    <span>
                      Notify on restock for this perfume
                      <span className="block text-[11px] font-normal text-muted-foreground">
                        Applies only when this specific perfume is restocked. Never subscribes
                        the customer to general marketing.
                      </span>
                    </span>
                  </label>
                </div>

                <div className="flex justify-end">
                  <Button
                    type="submit"
                    size="sm"
                    disabled={!requestForm.productId || duplicateActiveProductSelected}
                    isLoading={addingRequest}
                    leftIcon={<Plus className="w-3.5 h-3.5" />}
                  >
                    Add Perfume Request
                  </Button>
                </div>
              </form>

              {/* Existing Requests List */}
              <div className="space-y-2">
                <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Existing Requests &amp; History ({interests.length})
                </h4>

                {interests.length === 0 ? (
                  <p className="text-xs text-muted-foreground italic py-3">
                    No perfume requests recorded for this customer yet.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {interests.map((item) => {
                      const isRowBusy = updatingInterestId === item.id;
                      const statusVariant =
                        item.status === "ACTIVE"
                          ? "info"
                          : item.status === "FULFILLED"
                          ? "success"
                          : "secondary";

                      return (
                        <div
                          key={item.id}
                          className="p-3 rounded-xl bg-card border border-border flex flex-col gap-2"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="text-xs font-semibold text-foreground truncate">
                                {item.product?.name || "Perfume"}
                                {item.product?.size ? ` (${item.product.size})` : ""}
                              </div>
                              <div className="text-[11px] text-muted-foreground">
                                {item.product?.brand ? `${item.product.brand} • ` : ""}
                                Priority: {item.priority}
                              </div>
                              {item.notes && (
                                <p className="text-[11px] text-muted-foreground mt-0.5">
                                  {item.notes}
                                </p>
                              )}
                            </div>

                            <div className="flex items-center gap-1.5 shrink-0 flex-wrap justify-end">
                              <Badge variant={statusVariant}>{item.status}</Badge>
                              <Badge variant={item.notifyOnRestock ? "success" : "outline"}>
                                {item.notifyOnRestock ? "Notify On" : "Notify Off"}
                              </Badge>
                            </div>
                          </div>

                          {item.status === "ACTIVE" && (
                            <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-border/60">
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                disabled={isRowBusy}
                                onClick={() =>
                                  handleUpdateInterest(
                                    item.id,
                                    { notifyOnRestock: !item.notifyOnRestock },
                                    !item.notifyOnRestock
                                      ? "Restock alert enabled for this request."
                                      : "Restock alert disabled for this request."
                                  )
                                }
                                leftIcon={
                                  item.notifyOnRestock ? (
                                    <BellOff className="w-3 h-3" />
                                  ) : (
                                    <Bell className="w-3 h-3" />
                                  )
                                }
                              >
                                {item.notifyOnRestock ? "Mute Restock Alert" : "Enable Restock Alert"}
                              </Button>

                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                disabled={isRowBusy}
                                onClick={() =>
                                  handleUpdateInterest(
                                    item.id,
                                    { status: "FULFILLED" },
                                    "Request marked as fulfilled."
                                  )
                                }
                                leftIcon={<CheckCircle2 className="w-3 h-3" />}
                              >
                                Mark Fulfilled
                              </Button>

                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                disabled={isRowBusy}
                                onClick={() =>
                                  handleUpdateInterest(
                                    item.id,
                                    { status: "CANCELLED" },
                                    "Request cancelled."
                                  )
                                }
                                leftIcon={<XCircle className="w-3 h-3" />}
                              >
                                Cancel
                              </Button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB D: GENERAL NEW-STOCK CONSENT */}
          {activeTab === "consent" && (
            <Card className="p-4 space-y-4 border-border">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  <ShieldCheck className="w-5 h-5 text-primary shrink-0 mt-0.5" />
                  <div>
                    <h4 className="text-sm font-semibold text-foreground">
                      General New-Stock Matching Consent
                    </h4>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      Allows Avencia to include this customer in general new-stock matches based
                      on recorded fragrance preferences or purchase history.
                    </p>
                  </div>
                </div>
                <Badge variant={consentForm.generalNewStockConsent ? "success" : "secondary"} dot>
                  {consentForm.generalNewStockConsent ? "Opted In" : "Not Opted In"}
                </Badge>
              </div>

              <div className="p-3 rounded-xl bg-muted/40 border border-border text-xs text-muted-foreground space-y-1">
                <p>
                  • Completely separate from <strong className="text-foreground">specific perfume restock requests</strong>.
                </p>
                <p>
                  • Having a phone number, making a purchase, or recording staff preferences{" "}
                  <strong className="text-foreground">never</strong> enables this consent automatically.
                </p>
              </div>

              <label className="flex items-start gap-2.5 text-xs font-medium text-foreground cursor-pointer">
                <input
                  type="checkbox"
                  checked={consentForm.generalNewStockConsent}
                  onChange={(e) =>
                    setConsentForm((prev) => ({
                      ...prev,
                      generalNewStockConsent: e.target.checked,
                    }))
                  }
                  className="w-4 h-4 mt-0.5 rounded border-border accent-primary"
                />
                <span>
                  Customer explicitly consented to general new-stock recommendations and arrival matches
                </span>
              </label>

              <Input
                label="Consent Notes (Optional)"
                placeholder="e.g. Customer asked in-store to hear about new woody fragrances"
                value={consentForm.generalConsentNotes}
                onChange={(e) =>
                  setConsentForm((prev) => ({
                    ...prev,
                    generalConsentNotes: e.target.value,
                  }))
                }
              />

              <div className="flex justify-end">
                <Button
                  type="button"
                  size="md"
                  onClick={handleSaveConsent}
                  isLoading={savingConsent}
                >
                  Save Consent Setting
                </Button>
              </div>
            </Card>
          )}
        </div>
      )}
    </Sheet>
  );
}
