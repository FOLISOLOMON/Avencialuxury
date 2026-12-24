"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Badge,
  Button,
  Card,
} from "@/components/ui";
import { formatCurrency } from "@/lib/utils";
import {
  AlertTriangle,
  BellRing,
  CheckCircle2,
  MessageSquare,
  Package,
  RefreshCw,
  XCircle,
} from "lucide-react";

interface WaitlistCustomer {
  interestId: string;
  customerId: string;
  customerName: string;
  whatsappNumber: string | null;
  source: string;
  status: string;
  priority: string;
  notifyOnRestock: boolean;
  requestedAt: string;
  identityConflictNote: string | null;
  notes: string | null;
  matchId: string | null;
  contactStatus: string;
  manualWhatsAppUrl: string | null;
}

interface WaitlistGroup {
  productId: string;
  productName: string;
  productBrand: string | null;
  productSize: string | null;
  productImageUrl: string | null;
  sellingPrice: number;
  availableQuantity: number;
  isInStock: boolean;
  interestedCount: number;
  contactedCount: number;
  readyToNotifyCount: number;
  customers: WaitlistCustomer[];
}

export interface RestockWaitlistPanelProps {
  search: string;
  onCountChange?: (count: number) => void;
}

export function RestockWaitlistPanel({
  search,
  onCountChange,
}: RestockWaitlistPanelProps) {
  const [groups, setGroups] = useState<WaitlistGroup[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  const fetchWaitlist = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/customer-intelligence/waitlist?status=ACTIVE");
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Failed to load restock waitlist");
      }
      const data: WaitlistGroup[] = Array.isArray(json.data) ? json.data : [];
      setGroups(data);
      const totalWaiting = data.reduce(
        (sum, g) => sum + (Array.isArray(g.customers) ? g.customers.length : 0),
        0
      );
      onCountChange?.(totalWaiting);
    } catch (err: any) {
      setError(err?.message || "Failed to load restock waitlist");
    } finally {
      setLoading(false);
    }
  }, [onCountChange]);

  useEffect(() => {
    fetchWaitlist();
  }, [fetchWaitlist]);

  const handleUpdateInterest = async (
    interestId: string,
    payload: { status: "FULFILLED" | "CANCELLED"; cancelReason?: string }
  ) => {
    setUpdatingId(interestId);
    setError(null);
    try {
      const res = await fetch(`/api/customer-intelligence/interests/${interestId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Failed to update waitlist request");
      }
      await fetchWaitlist();
    } catch (err: any) {
      setError(err?.message || "Failed to update waitlist request");
    } finally {
      setUpdatingId(null);
    }
  };

  const filteredGroups = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return groups;

    return groups
      .map((group) => {
        const productMatches =
          group.productName.toLowerCase().includes(q) ||
          (group.productBrand || "").toLowerCase().includes(q);

        if (productMatches) return group;

        const matchingCustomers = group.customers.filter(
          (c) =>
            c.customerName.toLowerCase().includes(q) ||
            (c.whatsappNumber || "").toLowerCase().includes(q)
        );

        if (matchingCustomers.length === 0) return null;
        return { ...group, customers: matchingCustomers };
      })
      .filter((g): g is WaitlistGroup => g !== null);
  }, [groups, search]);

  const totalReadyCount = useMemo(
    () => groups.reduce((sum, g) => sum + g.readyToNotifyCount, 0),
    [groups]
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <BellRing className="w-4 h-4 text-primary" />
          <span>
            Storefront &ldquo;Notify Me&rdquo; requests grouped by fragrance.
          </span>
          {totalReadyCount > 0 && (
            <Badge variant="success">{totalReadyCount} ready to notify</Badge>
          )}
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={fetchWaitlist}
          disabled={loading}
        >
          <RefreshCw className={`w-3.5 h-3.5 mr-1.5 ${loading ? "animate-spin" : ""}`} />
          Refresh
        </Button>
      </div>

      {error && (
        <div className="p-3 rounded-lg bg-destructive/10 border border-destructive/30 text-destructive text-xs font-medium flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {loading && groups.length === 0 ? (
        <div className="rounded-lg border border-border bg-card p-10 text-center text-xs text-muted-foreground">
          <RefreshCw className="w-5 h-5 mx-auto mb-2 animate-spin text-muted-foreground/70" />
          Loading restock waitlist...
        </div>
      ) : filteredGroups.length === 0 ? (
        <div className="rounded-lg border border-border bg-card p-12 text-center text-muted-foreground">
          <BellRing className="w-6 h-6 mx-auto mb-2 text-muted-foreground/50" />
          <p className="text-sm font-medium">No active restock waitlist requests</p>
          <p className="text-xs mt-1 text-muted-foreground/80">
            {search.trim()
              ? "Try clearing your search filter to see all waiting customers."
              : "When customers tap \"Notify Me\" on sold-out fragrances, they will appear here."}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredGroups.map((group) => (
            <Card key={group.productId} className="overflow-hidden border-border">
              <div className="p-4 bg-secondary/40 border-b border-border flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-start gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-lg bg-card border border-border flex items-center justify-center shrink-0">
                    <Package className="w-4 h-4 text-muted-foreground" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-sm font-semibold text-foreground truncate">
                        {group.productName}
                      </h3>
                      {group.isInStock ? (
                        <Badge variant="success">
                          In Stock ({group.availableQuantity})
                        </Badge>
                      ) : (
                        <Badge variant="secondary">Out of Stock</Badge>
                      )}
                      {group.readyToNotifyCount > 0 && (
                        <Badge variant="warning">
                          Ready to Notify ({group.readyToNotifyCount})
                        </Badge>
                      )}
                    </div>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      {[group.productBrand, group.productSize].filter(Boolean).join(" • ") ||
                        "Fragrance"}{" "}
                      • {formatCurrency(group.sellingPrice)} •{" "}
                      {group.customers.length} waiting
                    </p>
                  </div>
                </div>
              </div>

              <div className="divide-y divide-border">
                {group.customers.map((c) => {
                  const isBusy = updatingId === c.interestId;
                  return (
                    <div
                      key={c.interestId}
                      className="p-4 flex flex-col md:flex-row md:items-center justify-between gap-3 hover:bg-secondary/20 transition-colors"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-xs font-semibold text-foreground">
                            {c.customerName}
                          </span>
                          <Badge variant="outline" className="text-[10px]">
                            {c.source.replace(/_/g, " ")}
                          </Badge>
                          {c.priority === "HIGH" && (
                            <Badge variant="warning" className="text-[10px]">
                              High Priority
                            </Badge>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-muted-foreground">
                          <span className="tabular-nums">
                            {c.whatsappNumber || "No WhatsApp number"}
                          </span>
                          <span>
                            Requested{" "}
                            {new Date(c.requestedAt).toLocaleDateString(undefined, {
                              month: "short",
                              day: "numeric",
                              year: "numeric",
                            })}
                          </span>
                        </div>
                        {c.notes && (
                          <p className="text-[11px] text-muted-foreground italic">
                            {c.notes}
                          </p>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {c.manualWhatsAppUrl && (
                          <a
                            href={c.manualWhatsAppUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center justify-center h-8 px-3 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-medium transition-colors"
                          >
                            <MessageSquare className="w-3.5 h-3.5 mr-1.5" />
                            Notify on WhatsApp
                          </a>
                        )}
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={isBusy}
                          onClick={() =>
                            handleUpdateInterest(c.interestId, { status: "FULFILLED" })
                          }
                        >
                          <CheckCircle2 className="w-3.5 h-3.5 mr-1" />
                          Mark Fulfilled
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          disabled={isBusy}
                          onClick={() =>
                            handleUpdateInterest(c.interestId, {
                              status: "CANCELLED",
                              cancelReason: "Dismissed from Customers Waitlist",
                            })
                          }
                        >
                          <XCircle className="w-3.5 h-3.5 mr-1" />
                          Dismiss
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
