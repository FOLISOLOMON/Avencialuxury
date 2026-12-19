"use client";

import React, { useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, Gift, Plus, Truck, X } from "lucide-react";
import { Badge, Button, Input } from "@/components/ui";
import { isFreeDeliveryActive, isGiftWrapActive } from "@/lib/storefront/incentives-core";

export function StorefrontIncentivesCard() {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [freeDeliveryEnabled, setFreeDeliveryEnabled] = useState(false);
  const [freeDeliveryMinAmount, setFreeDeliveryMinAmount] = useState("");
  const [freeDeliveryCurrency, setFreeDeliveryCurrency] = useState("");
  const [eligibleZones, setEligibleZones] = useState<string[]>([]);
  const [zoneDraft, setZoneDraft] = useState("");

  const [giftWrapEnabled, setGiftWrapEnabled] = useState(false);
  const [giftWrapPrice, setGiftWrapPrice] = useState("");

  useEffect(() => {
    let active = true;
    fetch("/api/settings")
      .then((res) => res.json())
      .then((json) => {
        if (!active || !json?.success || !json.data) return;
        const d = json.data;
        setFreeDeliveryEnabled(Boolean(d.freeDeliveryEnabled));
        setFreeDeliveryMinAmount(
          d.freeDeliveryMinAmount !== null && d.freeDeliveryMinAmount !== undefined
            ? String(d.freeDeliveryMinAmount)
            : ""
        );
        setFreeDeliveryCurrency(d.freeDeliveryCurrency || "");
        setEligibleZones(
          Array.isArray(d.freeDeliveryEligibleZones)
            ? d.freeDeliveryEligibleZones
            : []
        );
        setGiftWrapEnabled(Boolean(d.giftWrapEnabled));
        setGiftWrapPrice(
          d.giftWrapPrice !== null && d.giftWrapPrice !== undefined
            ? String(d.giftWrapPrice)
            : ""
        );
      })
      .catch((err) => {
        if (active) setError(err?.message || "Failed to load storefront incentives.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const addZone = () => {
    const clean = zoneDraft.trim().replace(/\s+/g, " ");
    if (!clean) return;
    if (!eligibleZones.some((z) => z.toLowerCase() === clean.toLowerCase())) {
      setEligibleZones((prev) => [...prev, clean]);
    }
    setZoneDraft("");
  };

  const removeZone = (zone: string) => {
    setEligibleZones((prev) => prev.filter((z) => z !== zone));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setSuccess(null);

    try {
      const parsedMin = freeDeliveryMinAmount.trim()
        ? Number(freeDeliveryMinAmount)
        : null;
      const parsedGift = giftWrapPrice.trim() ? Number(giftWrapPrice) : null;

      const res = await fetch("/api/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          freeDeliveryEnabled,
          freeDeliveryMinAmount: parsedMin,
          freeDeliveryCurrency: freeDeliveryCurrency.trim() || null,
          freeDeliveryEligibleZones: eligibleZones,
          giftWrapEnabled,
          giftWrapPrice: parsedGift,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json?.error || "Failed to save storefront incentives.");
      }

      const d = json.data;
      setFreeDeliveryEnabled(Boolean(d.freeDeliveryEnabled));
      setFreeDeliveryMinAmount(
        d.freeDeliveryMinAmount !== null && d.freeDeliveryMinAmount !== undefined
          ? String(d.freeDeliveryMinAmount)
          : ""
      );
      setFreeDeliveryCurrency(d.freeDeliveryCurrency || "");
      setEligibleZones(
        Array.isArray(d.freeDeliveryEligibleZones) ? d.freeDeliveryEligibleZones : []
      );
      setGiftWrapEnabled(Boolean(d.giftWrapEnabled));
      setGiftWrapPrice(
        d.giftWrapPrice !== null && d.giftWrapPrice !== undefined
          ? String(d.giftWrapPrice)
          : ""
      );
      setSuccess("Storefront incentives saved and applied.");
    } catch (err: any) {
      setError(err?.message || "Failed to save storefront incentives.");
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return <div className="h-44 bg-muted/30 rounded-lg animate-pulse" />;
  }

  const freeActive = isFreeDeliveryActive({
    freeDeliveryEnabled,
    freeDeliveryMinAmount: freeDeliveryMinAmount.trim()
      ? Number(freeDeliveryMinAmount)
      : null,
    freeDeliveryCurrency: freeDeliveryCurrency.trim() || null,
    freeDeliveryEligibleZones: eligibleZones,
    giftWrapEnabled: false,
    giftWrapPrice: null,
  });

  const giftActive = isGiftWrapActive({
    freeDeliveryEnabled: false,
    freeDeliveryMinAmount: null,
    freeDeliveryCurrency: null,
    freeDeliveryEligibleZones: [],
    giftWrapEnabled,
    giftWrapPrice: giftWrapPrice.trim() ? Number(giftWrapPrice) : null,
  });

  return (
    <form onSubmit={handleSave} className="space-y-5">
      <div>
        <h3 className="text-sm font-bold text-foreground">
          Storefront AOV Incentives (CEO Controlled)
        </h3>
        <p className="text-xs text-muted-foreground">
          Configure free-delivery progress thresholds and luxury gift wrapping. Features remain
          inactive on the storefront until all required fields are entered and enabled.
        </p>
      </div>

      {error && (
        <div className="p-3 rounded-md bg-destructive/10 text-destructive text-xs font-semibold flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {success && (
        <div className="p-3 rounded-md bg-success/10 text-success text-xs font-semibold flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{success}</span>
        </div>
      )}

      <div className="divide-y divide-border border border-border rounded-lg bg-card overflow-hidden">
        {/* Free Delivery Incentive */}
        <div className="p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Truck className="w-4 h-4 text-primary" />
              <h4 className="text-sm font-semibold text-foreground">
                Free-Delivery Progress Incentive
              </h4>
              <Badge variant={freeActive ? "success" : "secondary"}>
                {freeActive ? "Active on Storefront" : "Inactive"}
              </Badge>
            </div>
            <label className="flex items-center gap-2 text-xs font-medium text-foreground cursor-pointer">
              <input
                type="checkbox"
                checked={freeDeliveryEnabled}
                onChange={(e) => setFreeDeliveryEnabled(e.target.checked)}
                className="w-4 h-4 accent-primary"
              />
              <span>Enable Free Delivery Promotion</span>
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-foreground mb-1">
                Minimum Qualifying Merchandise Subtotal
              </label>
              <Input
                type="number"
                step="0.01"
                min="0.01"
                value={freeDeliveryMinAmount}
                onChange={(e) => setFreeDeliveryMinAmount(e.target.value)}
                placeholder="Enter minimum amount (e.g. 1200)"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-foreground mb-1">
                Currency Code
              </label>
              <Input
                type="text"
                maxLength={10}
                value={freeDeliveryCurrency}
                onChange={(e) => setFreeDeliveryCurrency(e.target.value.toUpperCase())}
                placeholder="Enter currency (e.g. GHS)"
              />
            </div>
          </div>

          <div className="space-y-2">
            <label className="block text-xs font-medium text-foreground">
              Eligible Delivery Areas / Zones
            </label>
            <div className="flex gap-2">
              <Input
                type="text"
                value={zoneDraft}
                onChange={(e) => setZoneDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    addZone();
                  }
                }}
                placeholder="Type area (e.g. East Legon, Cantonments, Airport Residential)..."
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={addZone}
                leftIcon={<Plus className="w-3.5 h-3.5" />}
              >
                Add Zone
              </Button>
            </div>
            {eligibleZones.length > 0 ? (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {eligibleZones.map((zone) => (
                  <span
                    key={zone}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-border bg-secondary text-xs text-foreground"
                  >
                    <span>{zone}</span>
                    <button
                      type="button"
                      onClick={() => removeZone(zone)}
                      aria-label={`Remove ${zone}`}
                      className="text-muted-foreground hover:text-foreground"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                ))}
              </div>
            ) : (
              <p className="text-[11px] text-muted-foreground">
                No eligible delivery zones configured yet.
              </p>
            )}
          </div>
        </div>

        {/* Luxury Gift Wrapping */}
        <div className="p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Gift className="w-4 h-4 text-primary" />
              <h4 className="text-sm font-semibold text-foreground">
                Luxury Gift Wrapping &amp; Handwritten Message
              </h4>
              <Badge variant={giftActive ? "success" : "secondary"}>
                {giftActive ? "Available on Storefront" : "Unavailable"}
              </Badge>
            </div>
            <label className="flex items-center gap-2 text-xs font-medium text-foreground cursor-pointer">
              <input
                type="checkbox"
                checked={giftWrapEnabled}
                onChange={(e) => setGiftWrapEnabled(e.target.checked)}
                className="w-4 h-4 accent-primary"
              />
              <span>Enable Gift Wrapping</span>
            </label>
          </div>

          <div className="max-w-xs">
            <label className="block text-xs font-medium text-foreground mb-1">
              Gift-Wrapping Price
            </label>
            <Input
              type="number"
              step="0.01"
              min="0.01"
              value={giftWrapPrice}
              onChange={(e) => setGiftWrapPrice(e.target.value)}
              placeholder="Enter gift wrap fee (e.g. 50)"
            />
          </div>
        </div>
      </div>

      <div className="flex justify-end">
        <Button type="submit" variant="primary" size="sm" isLoading={saving}>
          Save Storefront Incentives
        </Button>
      </div>
    </form>
  );
}
