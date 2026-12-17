"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { AlertCircle, CalendarClock, Eye, Globe, Save, Send, ShieldCheck } from "lucide-react";
import { Sheet } from "@/components/ui/Sheet";
import { Button } from "@/components/ui/Button";
import { CampaignImageUploader } from "./CampaignImageUploader";
import { CampaignPreview } from "./CampaignPreview";
import {
  APPROVED_INTERNAL_PAGES,
  DEFAULT_CAMPAIGN_PRIORITY,
  MARKETING_CAMPAIGN_TYPES,
  MARKETING_CAMPAIGN_TYPE_LABELS,
  MAX_CAMPAIGN_PRIORITY,
  MIN_CAMPAIGN_PRIORITY,
  toAccraDateTimeInputValue,
  type MarketingCampaignStatusValue,
  type MarketingCampaignTypeValue,
  type MarketingDestinationTypeValue,
  type MarketingPlacementValue,
} from "@/lib/marketing/marketing-core";
import type { OwnerMarketingCampaignView } from "@/lib/marketing/service";

export interface DestinationOptions {
  products: Array<{
    id: string;
    name: string;
    category: string | null;
    fragranceFamily: string | null;
  }>;
  categories: string[];
  families: string[];
}

export interface CampaignEditorSheetProps {
  isOpen: boolean;
  onClose: () => void;
  editingCampaign: OwnerMarketingCampaignView | null;
  defaultMode: "promotion" | "announcement";
  destinationOptions: DestinationOptions;
  onSaved: (message: string) => void;
  onReloadRequest?: () => void;
}

export function CampaignEditorSheet({
  isOpen,
  onClose,
  editingCampaign,
  defaultMode,
  destinationOptions,
  onSaved,
  onReloadRequest,
}: CampaignEditorSheetProps) {
  const tempUploadsRef = useRef<string[]>([]);

  const [activeView, setActiveView] = useState<"edit" | "preview">("edit");
  const [name, setName] = useState("");
  const [type, setType] = useState<MarketingCampaignTypeValue>("SEASONAL_PROMOTION");
  const [placements, setPlacements] = useState<MarketingPlacementValue[]>(["HOMEPAGE_BANNER"]);
  const [headline, setHeadline] = useState("");
  const [message, setMessage] = useState("");
  const [announcementText, setAnnouncementText] = useState("");
  const [imageUrl, setImageUrl] = useState("");
  const [buttonText, setButtonText] = useState("Explore Collection");
  const [destinationType, setDestinationType] =
    useState<MarketingDestinationTypeValue>("SHOP_ALL");
  const [destinationValue, setDestinationValue] = useState("");
  const [priority, setPriority] = useState<number>(DEFAULT_CAMPAIGN_PRIORITY);
  const [startsAt, setStartsAt] = useState("");
  const [endsAt, setEndsAt] = useState("");

  const [isUploading, setIsUploading] = useState(false);
  const [savingMode, setSavingMode] = useState<
    "keep" | "draft" | "schedule" | "publish" | null
  >(null);
  const [error, setError] = useState<string | null>(null);
  const [conflictError, setConflictError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!isOpen) return;
    tempUploadsRef.current = [];
    setActiveView("edit");
    setError(null);
    setConflictError(null);
    setFieldErrors({});
    setSavingMode(null);

    if (editingCampaign) {
      setName(editingCampaign.name || "");
      setType(editingCampaign.type);
      setPlacements(
        editingCampaign.placements?.length
          ? [...editingCampaign.placements]
          : ["HOMEPAGE_BANNER"]
      );
      setHeadline(editingCampaign.headline || "");
      setMessage(editingCampaign.message || "");
      setAnnouncementText(editingCampaign.announcementText || "");
      setImageUrl(editingCampaign.imageUrl || "");
      setButtonText(editingCampaign.buttonText || "Explore Collection");
      setDestinationType(editingCampaign.destinationType || "SHOP_ALL");
      setDestinationValue(editingCampaign.destinationValue || "");
      setPriority(editingCampaign.priority ?? DEFAULT_CAMPAIGN_PRIORITY);
      setStartsAt(toAccraDateTimeInputValue(editingCampaign.startsAt));
      setEndsAt(toAccraDateTimeInputValue(editingCampaign.endsAt));
    } else if (defaultMode === "announcement") {
      setName("");
      setType("GENERAL_ANNOUNCEMENT");
      setPlacements(["ANNOUNCEMENT_BAR"]);
      setHeadline("");
      setMessage("");
      setAnnouncementText("");
      setImageUrl("");
      setButtonText("Shop Now");
      setDestinationType("SHOP_ALL");
      setDestinationValue("");
      setPriority(DEFAULT_CAMPAIGN_PRIORITY);
      setStartsAt("");
      setEndsAt("");
    } else {
      setName("");
      setType("SEASONAL_PROMOTION");
      setPlacements(["HOMEPAGE_BANNER"]);
      setHeadline("");
      setMessage("");
      setAnnouncementText("");
      setImageUrl("");
      setButtonText("Explore Collection");
      setDestinationType("SHOP_ALL");
      setDestinationValue("");
      setPriority(DEFAULT_CAMPAIGN_PRIORITY);
      setStartsAt("");
      setEndsAt("");
    }
  }, [isOpen, editingCampaign, defaultMode]);

  const cleanupTempUploads = async (keepUrl?: string) => {
    const toDelete = tempUploadsRef.current.filter((u) => u && u !== keepUrl);
    tempUploadsRef.current = [];
    await Promise.all(
      toDelete.map((url) =>
        fetch("/api/marketing/image-cleanup", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ imageUrl: url }),
        }).catch(() => null)
      )
    );
  };

  const handleClose = () => {
    if (savingMode || isUploading) return;
    cleanupTempUploads(editingCampaign?.imageUrl || undefined);
    onClose();
  };

  const togglePlacement = (p: MarketingPlacementValue) => {
    setPlacements((prev) => {
      if (prev.includes(p)) {
        return prev.length > 1 ? prev.filter((item) => item !== p) : prev;
      }
      return [...prev, p];
    });
  };

  const collectionChoices = useMemo(() => {
    const list: Array<{ value: string; label: string }> = [];
    for (const fam of destinationOptions.families) {
      list.push({
        value: `family:${fam}`,
        label: `Fragrance Family — ${fam}`,
      });
    }
    for (const cat of destinationOptions.categories) {
      list.push({
        value: `category:${cat}`,
        label: `Category — ${cat}`,
      });
    }
    return list;
  }, [destinationOptions.families, destinationOptions.categories]);

  const hasBanner = placements.includes("HOMEPAGE_BANNER");
  const hasAnnouncement = placements.includes("ANNOUNCEMENT_BAR");

  const handleSubmit = async (
    targetAction: "keep" | "draft" | "schedule" | "publish"
  ) => {
    if (isUploading || savingMode) return;
    setError(null);
    setConflictError(null);
    setFieldErrors({});

    let targetStatus: MarketingCampaignStatusValue = editingCampaign
      ? editingCampaign.status
      : "DRAFT";
    if (targetAction === "publish") targetStatus = "ACTIVE";
    if (targetAction === "schedule") targetStatus = "SCHEDULED";
    if (targetAction === "draft") targetStatus = "DRAFT";

    if (targetAction === "schedule" && !startsAt.trim()) {
      setFieldErrors({ startsAt: "Select a start date & time in Africa/Accra to schedule." });
      setError("A start date & time is required to schedule a campaign.");
      return;
    }

    setSavingMode(targetAction);
    try {
      const payload = {
        name,
        type,
        headline: hasBanner ? headline : headline || null,
        message: hasBanner ? message : message || null,
        announcementText: hasAnnouncement ? announcementText : announcementText || null,
        imageUrl: hasBanner ? imageUrl || null : null,
        buttonText: destinationType === "NONE" ? null : buttonText,
        destinationType,
        destinationValue:
          destinationType === "SHOP_ALL" || destinationType === "NONE"
            ? null
            : destinationValue || null,
        placements,
        priority: Number(priority),
        status: targetStatus,
        startsAt: startsAt.trim() || null,
        endsAt: endsAt.trim() || null,
        publishNow: targetAction === "publish",
        ...(editingCampaign
          ? { expectedUpdatedAt: editingCampaign.updatedAt }
          : {}),
      };

      const url = editingCampaign
        ? `/api/marketing/campaigns/${editingCampaign.id}`
        : "/api/marketing/campaigns";
      const method = editingCampaign ? "PATCH" : "POST";

      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        if (res.status === 409) {
          setConflictError(
            json?.error ||
              "This campaign was modified in another session. Reload to view the latest changes."
          );
          return;
        }
        if (json?.errors && typeof json.errors === "object") {
          setFieldErrors(json.errors);
        }
        throw new Error(json?.error || "Could not save campaign.");
      }

      await cleanupTempUploads(hasBanner ? imageUrl : undefined);
      const verb =
        targetAction === "publish"
          ? "published"
          : targetAction === "schedule"
          ? "scheduled"
          : targetAction === "draft"
          ? "saved as draft"
          : "updated";
      onSaved(`Campaign "${name.trim()}" ${verb}.`);
      onClose();
    } catch (err: any) {
      setError(err?.message || "Failed to save campaign.");
    } finally {
      setSavingMode(null);
    }
  };

  const applyNoticePreset = (preset: {
    name: string;
    announcementText: string;
    destinationType: MarketingDestinationTypeValue;
    destinationValue?: string;
    buttonText?: string;
  }) => {
    setName(preset.name);
    setType("GENERAL_ANNOUNCEMENT");
    setPlacements(["ANNOUNCEMENT_BAR"]);
    setAnnouncementText(preset.announcementText);
    setDestinationType(preset.destinationType);
    setDestinationValue(preset.destinationValue || "");
    setButtonText(preset.buttonText || "Learn More");
  };

  return (
    <Sheet
      isOpen={isOpen}
      onClose={handleClose}
      size="full"
      title={
        editingCampaign
          ? `Edit Campaign — ${editingCampaign.name}`
          : defaultMode === "announcement"
          ? "New Storefront Announcement"
          : "Create Promotional Campaign"
      }
      description="Configure editorial copy, artwork, destination, and display priority. All schedule times use Africa/Accra (GMT)."
      footer={
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 w-full">
          <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
            <ShieldCheck className="w-3.5 h-3.5 text-[#451E2D] dark:text-[#F3EBDD] shrink-0" />
            <span>Display-only: never alters POS prices, inventory, or accounting ledgers.</span>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleClose}
              disabled={Boolean(savingMode) || isUploading}
            >
              Cancel
            </Button>

            {editingCampaign ? (
              <>
                <Button
                  type="button"
                  size="sm"
                  isLoading={savingMode === "keep"}
                  disabled={Boolean(savingMode) || isUploading}
                  onClick={() => handleSubmit("keep")}
                  className="bg-[#451E2D] hover:bg-[#341521] text-[#F3EBDD]"
                >
                  <Save className="w-3.5 h-3.5 mr-1.5" />
                  Save Changes ({editingCampaign.status})
                </Button>

                {editingCampaign.status !== "DRAFT" && (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    isLoading={savingMode === "draft"}
                    disabled={Boolean(savingMode) || isUploading}
                    onClick={() => handleSubmit("draft")}
                  >
                    Move to Draft
                  </Button>
                )}

                {editingCampaign.status !== "ARCHIVED" && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    isLoading={savingMode === "schedule"}
                    disabled={Boolean(savingMode) || isUploading}
                    onClick={() => handleSubmit("schedule")}
                    className="border-[#451E2D]/35 text-[#451E2D] dark:text-[#F3EBDD]"
                  >
                    <CalendarClock className="w-3.5 h-3.5 mr-1.5" />
                    Schedule
                  </Button>
                )}

                {editingCampaign.status !== "ARCHIVED" &&
                  editingCampaign.status !== "ACTIVE" && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      isLoading={savingMode === "publish"}
                      disabled={Boolean(savingMode) || isUploading}
                      onClick={() => handleSubmit("publish")}
                    >
                      <Send className="w-3.5 h-3.5 mr-1.5" />
                      Publish Now
                    </Button>
                  )}
              </>
            ) : (
              <>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  isLoading={savingMode === "draft"}
                  disabled={Boolean(savingMode) || isUploading}
                  onClick={() => handleSubmit("draft")}
                >
                  <Save className="w-3.5 h-3.5 mr-1.5" />
                  Save Draft
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  isLoading={savingMode === "schedule"}
                  disabled={Boolean(savingMode) || isUploading}
                  onClick={() => handleSubmit("schedule")}
                  className="border-[#451E2D]/35 text-[#451E2D] dark:text-[#F3EBDD]"
                >
                  <CalendarClock className="w-3.5 h-3.5 mr-1.5" />
                  Schedule
                </Button>
                <Button
                  type="button"
                  size="sm"
                  isLoading={savingMode === "publish"}
                  disabled={Boolean(savingMode) || isUploading}
                  onClick={() => handleSubmit("publish")}
                  className="bg-[#451E2D] hover:bg-[#341521] text-[#F3EBDD]"
                >
                  <Send className="w-3.5 h-3.5 mr-1.5" />
                  Publish Now
                </Button>
              </>
            )}
          </div>
        </div>
      }
    >
      <div className="space-y-5">
        {/* Top Editor / Preview Switcher */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
          <div className="inline-flex items-center p-0.5 rounded-full bg-secondary border border-border">
            <button
              type="button"
              onClick={() => setActiveView("edit")}
              className={`h-8 px-4 rounded-full text-xs font-semibold transition-colors ${
                activeView === "edit"
                  ? "bg-card text-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              Campaign Details
            </button>
            <button
              type="button"
              onClick={() => setActiveView("preview")}
              className={`h-8 px-4 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 transition-colors ${
                activeView === "preview"
                  ? "bg-card text-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <Eye className="w-3.5 h-3.5" />
              <span>Desktop &amp; Mobile Preview</span>
            </button>
          </div>

          {!editingCampaign && defaultMode === "announcement" && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] text-muted-foreground mr-1">Quick templates:</span>
              {[
                {
                  label: "Holiday Hours",
                  name: "Holiday Boutique Hours",
                  announcementText:
                    "Holiday Hours: Our Accra concierge desk operates 10:00 – 17:00 GMT with same-day dispatch.",
                  destinationType: "INTERNAL_PAGE" as MarketingDestinationTypeValue,
                  destinationValue: "/contact",
                  buttonText: "View Hours",
                },
                {
                  label: "Delivery Notice",
                  name: "Accra Delivery Update",
                  announcementText:
                    "Delivery Update: Complimentary Accra confirmation calls within 30 minutes on all boutique requests.",
                  destinationType: "SHOP_ALL" as MarketingDestinationTypeValue,
                  buttonText: "Shop Fragrances",
                },
                {
                  label: "New Stock",
                  name: "Fresh Restock Notice",
                  announcementText:
                    "Fresh Arrivals in Stock: Reserve newly arrived Extrait & Eau de Parfum bottles while available.",
                  destinationType: "SHOP_ALL" as MarketingDestinationTypeValue,
                  buttonText: "Browse Stock",
                },
              ].map((tpl) => (
                <button
                  key={tpl.label}
                  type="button"
                  onClick={() => applyNoticePreset(tpl)}
                  className="px-2.5 py-1 rounded-full text-[11px] font-medium border border-border bg-secondary/70 hover:border-[#451E2D]/40 transition-colors"
                >
                  {tpl.label}
                </button>
              ))}
            </div>
          )}
        </div>

        {conflictError && (
          <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs text-amber-800 dark:text-amber-300 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{conflictError}</span>
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => {
                onReloadRequest?.();
                onClose();
              }}
            >
              Reload Latest Campaign
            </Button>
          </div>
        )}

        {error && (
          <div className="rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-xs text-destructive flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {activeView === "preview" ? (
          <CampaignPreview
            type={type}
            headline={headline}
            message={message}
            announcementText={announcementText}
            imageUrl={hasBanner ? imageUrl : null}
            buttonText={buttonText}
            destinationType={destinationType}
            placements={placements}
          />
        ) : (
          <div className="space-y-6">
            {/* 1. Campaign Identity & Placement */}
            <section className="rounded-2xl border border-border bg-card/50 p-4 space-y-4">
              <div className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                1. Identity &amp; Display Placement
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-foreground mb-1.5">
                    Internal Campaign Name *
                  </label>
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. Festive Oud Showcase — Dec 2026"
                    maxLength={120}
                    className="w-full h-10 px-3 rounded-xl border border-border bg-background text-xs text-foreground"
                  />
                  {fieldErrors.name && (
                    <p className="text-[11px] text-destructive mt-1">{fieldErrors.name}</p>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-semibold text-foreground mb-1.5">
                    Campaign Type *
                  </label>
                  <select
                    value={type}
                    onChange={(e) => setType(e.target.value as MarketingCampaignTypeValue)}
                    className="w-full h-10 px-3 rounded-xl border border-border bg-background text-xs text-foreground"
                  >
                    {MARKETING_CAMPAIGN_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {MARKETING_CAMPAIGN_TYPE_LABELS[t]}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-foreground mb-1.5">
                  Where should this appear? *
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => togglePlacement("HOMEPAGE_BANNER")}
                    className={`p-3 rounded-xl border text-left transition-colors ${
                      hasBanner
                        ? "border-[#451E2D] bg-[#451E2D]/8 dark:bg-[#451E2D]/25"
                        : "border-border bg-background hover:border-foreground/30"
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-foreground">
                        Homepage Editorial Banner
                      </span>
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                          hasBanner
                            ? "bg-[#451E2D] text-[#F3EBDD]"
                            : "bg-secondary text-muted-foreground"
                        }`}
                      >
                        {hasBanner ? "Selected" : "Off"}
                      </span>
                    </div>
                    <p className="text-[11px] text-muted-foreground mt-1">
                      Only the #1 priority eligible banner renders on the homepage.
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => togglePlacement("ANNOUNCEMENT_BAR")}
                    className={`p-3 rounded-xl border text-left transition-colors ${
                      hasAnnouncement
                        ? "border-[#451E2D] bg-[#451E2D]/8 dark:bg-[#451E2D]/25"
                        : "border-border bg-background hover:border-foreground/30"
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-foreground">
                        Storefront Announcement Bar
                      </span>
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                          hasAnnouncement
                            ? "bg-[#451E2D] text-[#F3EBDD]"
                            : "bg-secondary text-muted-foreground"
                        }`}
                      >
                        {hasAnnouncement ? "Selected" : "Off"}
                      </span>
                    </div>
                    <p className="text-[11px] text-muted-foreground mt-1">
                      Slim Burgundy &amp; Ivory notice ribbon above storefront navigation.
                    </p>
                  </button>
                </div>
                {fieldErrors.placements && (
                  <p className="text-[11px] text-destructive mt-1">{fieldErrors.placements}</p>
                )}
              </div>
            </section>

            {/* 2. Copy & Messaging */}
            <section className="rounded-2xl border border-border bg-card/50 p-4 space-y-4">
              <div className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                2. Customer-Facing Messaging
              </div>

              {hasBanner && (
                <>
                  <div>
                    <div className="flex justify-between mb-1.5">
                      <label className="text-xs font-semibold text-foreground">
                        Public Headline *
                      </label>
                      <span className="text-[11px] text-muted-foreground">
                        {headline.length}/120
                      </span>
                    </div>
                    <input
                      type="text"
                      value={headline}
                      onChange={(e) => setHeadline(e.target.value)}
                      placeholder="e.g. Festive Reserve — 15% Off Signature Extraits"
                      maxLength={120}
                      className="w-full h-10 px-3 rounded-xl border border-border bg-background text-xs text-foreground"
                    />
                    {fieldErrors.headline && (
                      <p className="text-[11px] text-destructive mt-1">{fieldErrors.headline}</p>
                    )}
                  </div>

                  <div>
                    <div className="flex justify-between mb-1.5">
                      <label className="text-xs font-semibold text-foreground">
                        Supporting Editorial Message
                      </label>
                      <span className="text-[11px] text-muted-foreground">
                        {message.length}/360
                      </span>
                    </div>
                    <textarea
                      rows={3}
                      value={message}
                      onChange={(e) => setMessage(e.target.value)}
                      placeholder="Short editorial copy explaining the seasonal showcase, collection focus, or arrival highlight..."
                      maxLength={360}
                      className="w-full p-3 rounded-xl border border-border bg-background text-xs text-foreground"
                    />
                  </div>
                </>
              )}

              {hasAnnouncement && (
                <div>
                  <div className="flex justify-between mb-1.5">
                    <label className="text-xs font-semibold text-foreground">
                      Announcement Bar Notice *
                    </label>
                    <span className="text-[11px] text-muted-foreground">
                      {announcementText.length}/200
                    </span>
                  </div>
                  <input
                    type="text"
                    value={announcementText}
                    onChange={(e) => setAnnouncementText(e.target.value)}
                    placeholder="e.g. Holiday Hours: Accra concierge open 10:00 – 17:00 GMT with same-day dispatch."
                    maxLength={200}
                    className="w-full h-10 px-3 rounded-xl border border-border bg-background text-xs text-foreground"
                  />
                  {fieldErrors.announcementText && (
                    <p className="text-[11px] text-destructive mt-1">
                      {fieldErrors.announcementText}
                    </p>
                  )}
                </div>
              )}
            </section>

            {/* 3. Artwork (Only when Homepage Banner is selected) */}
            {hasBanner && (
              <section className="rounded-2xl border border-border bg-card/50 p-4 space-y-3">
                <div className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  3. Campaign Artwork
                </div>
                <CampaignImageUploader
                  value={imageUrl}
                  onChange={setImageUrl}
                  campaignHint={name || headline}
                  onUploadingChange={setIsUploading}
                  onTempUploadedUrl={(url) => {
                    tempUploadsRef.current.push(url);
                  }}
                />
                {fieldErrors.imageUrl && (
                  <p className="text-[11px] text-destructive">{fieldErrors.imageUrl}</p>
                )}
              </section>
            )}

            {/* 4. CTA Destination */}
            <section className="rounded-2xl border border-border bg-card/50 p-4 space-y-4">
              <div className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                {hasBanner ? "4." : "3."} Call-to-Action &amp; Destination
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-foreground mb-1.5">
                    Destination Target
                  </label>
                  <select
                    value={destinationType}
                    onChange={(e) => {
                      const next = e.target.value as MarketingDestinationTypeValue;
                      setDestinationType(next);
                      setDestinationValue("");
                    }}
                    className="w-full h-10 px-3 rounded-xl border border-border bg-background text-xs text-foreground"
                  >
                    <option value="SHOP_ALL">Shop All Fragrances (/shop)</option>
                    <option value="PRODUCT">Specific Perfume Product</option>
                    <option value="COLLECTION">Collection / Fragrance Family</option>
                    <option value="INTERNAL_PAGE">Approved Storefront Page</option>
                    <option value="NONE">No CTA Link (Information Only)</option>
                  </select>
                </div>

                {destinationType !== "NONE" && (
                  <div>
                    <label className="block text-xs font-semibold text-foreground mb-1.5">
                      CTA Button / Link Text
                    </label>
                    <input
                      type="text"
                      value={buttonText}
                      onChange={(e) => setButtonText(e.target.value)}
                      placeholder="Explore Collection"
                      maxLength={40}
                      className="w-full h-10 px-3 rounded-xl border border-border bg-background text-xs text-foreground"
                    />
                  </div>
                )}
              </div>

              {destinationType === "PRODUCT" && (
                <div>
                  <label className="block text-xs font-semibold text-foreground mb-1.5">
                    Select Active Perfume *
                  </label>
                  <select
                    value={destinationValue}
                    onChange={(e) => setDestinationValue(e.target.value)}
                    className="w-full h-10 px-3 rounded-xl border border-border bg-background text-xs text-foreground"
                  >
                    <option value="">Choose a perfume...</option>
                    {destinationOptions.products.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                        {p.fragranceFamily ? ` (${p.fragranceFamily})` : ""}
                      </option>
                    ))}
                  </select>
                  {fieldErrors.destinationValue && (
                    <p className="text-[11px] text-destructive mt-1">
                      {fieldErrors.destinationValue}
                    </p>
                  )}
                </div>
              )}

              {destinationType === "COLLECTION" && (
                <div>
                  <label className="block text-xs font-semibold text-foreground mb-1.5">
                    Select Fragrance Family or Category *
                  </label>
                  <select
                    value={destinationValue}
                    onChange={(e) => setDestinationValue(e.target.value)}
                    className="w-full h-10 px-3 rounded-xl border border-border bg-background text-xs text-foreground"
                  >
                    <option value="">Choose a collection...</option>
                    {collectionChoices.map((c) => (
                      <option key={c.value} value={c.value}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                  {fieldErrors.destinationValue && (
                    <p className="text-[11px] text-destructive mt-1">
                      {fieldErrors.destinationValue}
                    </p>
                  )}
                </div>
              )}

              {destinationType === "INTERNAL_PAGE" && (
                <div>
                  <label className="block text-xs font-semibold text-foreground mb-1.5">
                    Select Storefront Page *
                  </label>
                  <select
                    value={destinationValue}
                    onChange={(e) => setDestinationValue(e.target.value)}
                    className="w-full h-10 px-3 rounded-xl border border-border bg-background text-xs text-foreground"
                  >
                    <option value="">Choose a storefront page...</option>
                    {APPROVED_INTERNAL_PAGES.map((page) => (
                      <option key={page.path} value={page.path}>
                        {page.label} ({page.path})
                      </option>
                    ))}
                  </select>
                  {fieldErrors.destinationValue && (
                    <p className="text-[11px] text-destructive mt-1">
                      {fieldErrors.destinationValue}
                    </p>
                  )}
                </div>
              )}
            </section>

            {/* 5. Priority & Schedule */}
            <section className="rounded-2xl border border-border bg-card/50 p-4 space-y-4">
              <div className="flex items-center justify-between">
                <div className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  {hasBanner ? "5." : "4."} Display Priority &amp; Schedule
                </div>
                <span className="text-[11px] text-muted-foreground inline-flex items-center gap-1">
                  <Globe className="w-3 h-3" />
                  Africa/Accra (GMT)
                </span>
              </div>

              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                  <label className="text-xs font-semibold text-foreground">
                    Display Priority ({MIN_CAMPAIGN_PRIORITY}–{MAX_CAMPAIGN_PRIORITY}, higher wins)
                  </label>
                  <div className="flex items-center gap-1.5">
                    {[
                      { label: "Top Priority (100)", value: 100 },
                      { label: "Standard (50)", value: 50 },
                      { label: "Fallback (20)", value: 20 },
                    ].map((preset) => (
                      <button
                        key={preset.value}
                        type="button"
                        onClick={() => setPriority(preset.value)}
                        className={`px-2.5 py-1 rounded-full text-[10px] font-semibold border transition-colors ${
                          priority === preset.value
                            ? "bg-[#451E2D] text-[#F3EBDD] border-[#451E2D]"
                            : "bg-secondary/70 text-muted-foreground border-border hover:text-foreground"
                        }`}
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                </div>
                <input
                  type="number"
                  min={MIN_CAMPAIGN_PRIORITY}
                  max={MAX_CAMPAIGN_PRIORITY}
                  value={priority}
                  onChange={(e) => setPriority(Number(e.target.value || DEFAULT_CAMPAIGN_PRIORITY))}
                  className="w-full sm:w-48 h-10 px-3 rounded-xl border border-border bg-background text-xs text-foreground"
                />
                <p className="text-[11px] text-muted-foreground mt-1">
                  When multiple campaigns are active, the highest priority wins. Lower-priority
                  campaigns automatically step in if the winner is paused or expires.
                </p>
                {fieldErrors.priority && (
                  <p className="text-[11px] text-destructive mt-1">{fieldErrors.priority}</p>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-foreground mb-1.5">
                    Start Date &amp; Time (Africa/Accra, Optional)
                  </label>
                  <input
                    type="datetime-local"
                    value={startsAt}
                    onChange={(e) => setStartsAt(e.target.value)}
                    className="w-full h-10 px-3 rounded-xl border border-border bg-background text-xs text-foreground"
                  />
                  {fieldErrors.startsAt && (
                    <p className="text-[11px] text-destructive mt-1">{fieldErrors.startsAt}</p>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-semibold text-foreground mb-1.5">
                    End Date &amp; Time (Africa/Accra, Optional)
                  </label>
                  <input
                    type="datetime-local"
                    value={endsAt}
                    onChange={(e) => setEndsAt(e.target.value)}
                    className="w-full h-10 px-3 rounded-xl border border-border bg-background text-xs text-foreground"
                  />
                  {fieldErrors.endsAt && (
                    <p className="text-[11px] text-destructive mt-1">{fieldErrors.endsAt}</p>
                  )}
                </div>
              </div>
            </section>
          </div>
        )}
      </div>
    </Sheet>
  );
}
