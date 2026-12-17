"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  Sheet,
  Button,
  Textarea,
  Select,
  Badge,
  Card,
} from "@/components/ui";
import { formatCurrency } from "@/lib/utils";
import {
  buildNewStockMatchWhatsAppMessage,
  getNewStockMatchWhatsAppUrl,
} from "@/lib/mobile/whatsapp";
import {
  Share2,
  ExternalLink,
  Phone,
  Mail,
  AlertCircle,
  CheckCircle2,
  XCircle,
  Package,
} from "lucide-react";

export interface MatchWhatsAppSheetProps {
  match: any | null;
  isOpen: boolean;
  onClose: () => void;
  onUpdated?: () => void;
}

const CONTACT_STATUS_OPTIONS = [
  { value: "NOT_CONTACTED", label: "Not Contacted" },
  { value: "WHATSAPP_OPENED", label: "WhatsApp Opened (Manual Send Pending)" },
  { value: "MARKED_CONTACTED", label: "Marked as Contacted" },
  { value: "CUSTOMER_RESPONDED", label: "Customer Responded" },
  { value: "PURCHASED", label: "Purchased" },
  { value: "NOT_INTERESTED", label: "Not Interested" },
  { value: "DISMISSED", label: "Dismissed" },
];

export function MatchWhatsAppSheet({
  match,
  isOpen,
  onClose,
  onUpdated,
}: MatchWhatsAppSheetProps) {
  const [message, setMessage] = useState("");
  const [selectedStatus, setSelectedStatus] = useState("NOT_CONTACTED");
  const [statusNote, setStatusNote] = useState("");
  const [openingWa, setOpeningWa] = useState(false);
  const [savingStatus, setSavingStatus] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [lastWhatsappUrl, setLastWhatsappUrl] = useState<string | null>(null);

  useEffect(() => {
    if (match && isOpen) {
      const reasons: any[] = Array.isArray(match.matchReasons) ? match.matchReasons : [];
      const topReason = reasons[0]?.label || null;
      const defaultMsg = buildNewStockMatchWhatsAppMessage({
        customerName: match.customer?.name || "Valued Client",
        productId: match.product?.id || null,
        productIsActive: match.product?.isActive ?? true,
        productName: match.product?.name || "Perfume",
        brand: match.product?.brand,
        concentration: match.product?.concentration,
        size: match.product?.size,
        sellingPrice:
          match.product?.sellingPrice !== undefined && match.product?.sellingPrice !== null
            ? Number(match.product.sellingPrice)
            : null,
        imageUrl: match.product?.imageUrl,
        matchReasonSummary: topReason,
      });
      setMessage(defaultMsg);
      setSelectedStatus(match.contactStatus || "NOT_CONTACTED");
      setStatusNote("");
      setError(null);
      setNotice(null);
      setLastWhatsappUrl(null);
    }
  }, [match, isOpen]);

  if (!match) return null;

  const reasons: any[] = Array.isArray(match.matchReasons) ? match.matchReasons : [];

  const handleOpenWhatsApp = async () => {
    setError(null);
    setNotice(null);

    // Build URL and open WhatsApp synchronously within the user click gesture
    // so browser popup blockers do not block it after an async fetch.
    const immediateUrl = getNewStockMatchWhatsAppUrl({
      customerName: match.customer?.name || "Valued Client",
      customerPhone: match.customer?.phone || null,
      productId: match.product?.id || null,
      productIsActive: match.product?.isActive ?? true,
      productName: match.product?.name || "Perfume",
      customMessage: message,
    });
    setLastWhatsappUrl(immediateUrl);
    const openedWin = window.open(immediateUrl, "_blank", "noopener,noreferrer");

    setOpeningWa(true);
    try {
      const res = await fetch(`/api/customer-intelligence/matches/${match.id}/whatsapp-open`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ preparedMessage: message }),
      });
      const json = await res.json();
      if (!json.success) {
        throw new Error(json.error || "Failed to log WhatsApp handoff");
      }

      if (json.data?.whatsappUrl) {
        setLastWhatsappUrl(json.data.whatsappUrl);
      }

      setSelectedStatus(json.data?.match?.contactStatus || "WHATSAPP_OPENED");
      setNotice(
        openedWin
          ? "WhatsApp opened in a new window. Opening WhatsApp does NOT confirm delivery — update the contact status below once you actually send the message."
          : "Your browser may have blocked the popup tab. Use the 'Open WhatsApp Link' button below, then update the contact status after sending."
      );
      window.dispatchEvent(new CustomEvent("avencia:sync:customer-intelligence"));
      onUpdated?.();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setOpeningWa(false);
    }
  };

  const handleUpdateStatus = async (overrideStatus?: string) => {
    const targetStatus = overrideStatus || selectedStatus;
    setSavingStatus(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/customer-intelligence/matches/${match.id}/status`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          status: targetStatus,
          note: statusNote.trim() || null,
          dismissReason: targetStatus === "DISMISSED" ? statusNote.trim() || "Dismissed by owner" : null,
        }),
      });
      const json = await res.json();
      if (!json.success) {
        throw new Error(json.error || "Failed to update contact status");
      }
      setSelectedStatus(targetStatus);
      setNotice(`Contact status updated to ${targetStatus.replace(/_/g, " ")}.`);
      window.dispatchEvent(new CustomEvent("avencia:sync:customer-intelligence"));
      onUpdated?.();
      if (targetStatus === "DISMISSED") {
        onClose();
      }
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSavingStatus(false);
    }
  };

  return (
    <Sheet
      isOpen={isOpen}
      onClose={onClose}
      title="Manual WhatsApp Outreach"
      description="Preview personalized stock alert, open WhatsApp manually, and track real contact outcome"
      size="lg"
    >
      <div className="space-y-5 pb-8">
        {error && (
          <div className="p-3 rounded-xl bg-destructive/10 border border-destructive/30 text-xs text-destructive font-medium">
            {error}
          </div>
        )}
        {notice && (
          <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-800 dark:text-amber-200 font-medium flex items-start justify-between gap-3">
            <div className="flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{notice}</span>
            </div>
            {lastWhatsappUrl && (
              <a
                href={lastWhatsappUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-600 text-white font-semibold hover:bg-emerald-700"
              >
                <span>Open WhatsApp Link</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            )}
          </div>
        )}

        {/* Product & Customer Summary */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Card className="p-3.5 space-y-2 border-border">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                {match.product?.imageUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={match.product.imageUrl}
                    alt={match.product?.name || "Product"}
                    className="w-12 h-12 rounded-xl object-cover border border-border shrink-0"
                  />
                ) : (
                  <div className="w-12 h-12 rounded-xl bg-secondary border border-border flex items-center justify-center shrink-0">
                    <Package className="w-5 h-5 text-muted-foreground" />
                  </div>
                )}
                <div className="min-w-0">
                  <div className="text-xs text-muted-foreground">Restocked Product</div>
                  <div className="text-sm font-semibold text-foreground truncate">
                    {match.product?.name}
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {[match.product?.brand, match.product?.concentration, match.product?.size]
                      .filter(Boolean)
                      .join(" • ") || "Perfume"}
                  </div>
                </div>
              </div>
              <Link
                href={`/products?search=${encodeURIComponent(match.product?.name || "")}`}
                className="text-xs font-medium text-primary hover:underline inline-flex items-center gap-1 shrink-0"
              >
                <span>Open</span>
                <ExternalLink className="w-3 h-3" />
              </Link>
            </div>
            <div className="text-xs font-semibold text-foreground tabular-nums">
              Price:{" "}
              {match.product?.sellingPrice !== undefined && match.product?.sellingPrice !== null
                ? formatCurrency(Number(match.product.sellingPrice))
                : "—"}
            </div>
          </Card>

          <Card className="p-3.5 space-y-1.5 border-border">
            <div className="flex items-center justify-between">
              <span className="text-xs text-muted-foreground">Matched Customer</span>
              <Badge variant={match.priorityTier === 1 ? "gold" : "info"}>
                Tier {match.priorityTier} • Score {match.matchScore}
              </Badge>
            </div>
            <div className="text-sm font-semibold text-foreground">{match.customer?.name}</div>
            <div className="flex flex-wrap gap-3 text-xs text-muted-foreground">
              <span className="inline-flex items-center gap-1">
                <Phone className="w-3 h-3" />
                {match.customer?.phone || "No phone on file"}
              </span>
              {match.customer?.email && (
                <span className="inline-flex items-center gap-1">
                  <Mail className="w-3 h-3" />
                  {match.customer.email}
                </span>
              )}
            </div>
          </Card>
        </div>

        {/* Transparent Match Reasons */}
        <Card className="p-3.5 space-y-2 border-border">
          <div className="text-xs font-semibold text-foreground">Why This Customer Matched</div>
          <div className="flex flex-wrap gap-1.5">
            {reasons.map((r, idx) => (
              <Badge
                key={`${r.code}-${idx}`}
                variant={
                  r.source === "WISHLIST"
                    ? "gold"
                    : r.source === "MANUAL_PREFERENCE"
                    ? "success"
                    : "info"
                }
              >
                {r.label}
              </Badge>
            ))}
          </div>
        </Card>

        {/* Message Preview + Manual WhatsApp Launch */}
        <Card className="p-4 space-y-3 border-border">
          <Textarea
            label="Personalized WhatsApp Message Preview (Editable)"
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            rows={8}
            hint="Uses Avencia's existing wa.me sharing mechanism. The owner sends the message manually inside WhatsApp."
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] text-muted-foreground">
              {match.customer?.phone
                ? `Target number: ${match.customer.phone}`
                : "No customer phone number — WhatsApp will open contact picker."}
            </span>
            <Button
              size="md"
              className="bg-emerald-600 hover:bg-emerald-700 text-white border-transparent"
              onClick={handleOpenWhatsApp}
              isLoading={openingWa}
              leftIcon={<Share2 className="w-4 h-4" />}
            >
              Send via WhatsApp
            </Button>
          </div>
        </Card>

        {/* Contact Status Tracking */}
        <Card className="p-4 space-y-3 border-border">
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-semibold text-foreground uppercase tracking-wider">
              Outreach Outcome Tracking
            </h4>
            <Badge variant="outline">{(match.contactStatus || "NOT_CONTACTED").replace(/_/g, " ")}</Badge>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Select
              label="Contact Status"
              value={selectedStatus}
              onChange={(e) => setSelectedStatus(e.target.value)}
              options={CONTACT_STATUS_OPTIONS}
            />
            <Textarea
              label="Follow-Up / Outcome Note (Optional)"
              placeholder="e.g. Customer asked to hold 1 bottle until Friday"
              value={statusNote}
              onChange={(e) => setStatusNote(e.target.value)}
              className="min-h-[44px]"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <Button
              size="sm"
              variant="ghost"
              onClick={() => handleUpdateStatus("DISMISSED")}
              disabled={savingStatus}
              leftIcon={<XCircle className="w-4 h-4 text-destructive" />}
            >
              Dismiss Match
            </Button>

            <Button
              size="md"
              variant="primary"
              onClick={() => handleUpdateStatus()}
              isLoading={savingStatus}
              leftIcon={<CheckCircle2 className="w-4 h-4" />}
            >
              Save Contact Status
            </Button>
          </div>
        </Card>
      </div>
    </Sheet>
  );
}
