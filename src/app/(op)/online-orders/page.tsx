"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  CheckCircle2,
  ExternalLink,
  Globe,
  MessageCircle,
  PackageCheck,
  RefreshCw,
  Search,
  ShoppingBag,
  XCircle,
} from "lucide-react";
import { PageHeader } from "@/components/ui/PageHeader";
import { formatCurrency } from "@/lib/utils";
import { buildCustomerOrderContactWhatsAppUrl } from "@/lib/storefront/whatsapp";

interface OnlineOrderLineItem {
  id: string;
  productId: string;
  productName: string;
  productSize: string | null;
  concentration: string | null;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
  liveAvailableStock: number;
}

interface OwnerOnlineOrder {
  id: string;
  orderReference: string;
  customerName: string;
  customerPhone: string;
  normalizedPhone: string;
  deliveryLocation: string;
  deliveryNotes: string | null;
  status: string;
  subtotal: number;
  promoCodeApplied?: string | null;
  promoDiscountAmount?: number;
  referralCodeApplied?: string | null;
  referralDiscountAmount?: number;
  discountAmount?: number;
  giftWrapRequested?: boolean;
  giftWrapFee?: number;
  giftMessage?: string | null;
  deliveryZone?: string | null;
  freeDeliveryQualified?: boolean;
  freeDeliveryThresholdApplied?: number | null;
  storeCreditApplied?: number;
  orderTotal?: number;
  currency: string;
  convertedSaleId: string | null;
  convertedSale: {
    id: string;
    status: string;
    paymentStatus: string;
    totalAmount: number;
    amountPaid?: number;
    balanceDue?: number;
  } | null;
  internalNotes: string | null;
  rejectionReason: string | null;
  cancelReason: string | null;
  createdAt: string;
  items: OnlineOrderLineItem[];
}

const STATUS_TABS = [
  { key: "ALL", label: "All" },
  { key: "AWAITING_REVIEW", label: "Awaiting Review" },
  { key: "CONFIRMED", label: "Confirmed" },
  { key: "PROCESSING", label: "Preparing" },
  { key: "READY_FOR_DELIVERY", label: "Ready" },
  { key: "AWAITING_PAYMENT", label: "Payment" },
  { key: "PAID", label: "Paid" },
  { key: "COMPLETED", label: "Completed" },
  { key: "CANCELLED", label: "Cancelled" },
  { key: "REJECTED", label: "Rejected" },
];

const STATUS_STYLE: Record<string, string> = {
  AWAITING_REVIEW: "bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30",
  CONFIRMED: "bg-blue-500/15 text-blue-600 dark:text-blue-400 border-blue-500/30",
  AWAITING_PAYMENT: "bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30",
  PARTIALLY_PAID: "bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30",
  PAID: "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30",
  PROCESSING: "bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 border-indigo-500/30",
  READY_FOR_DELIVERY: "bg-cyan-500/15 text-cyan-600 dark:text-cyan-400 border-cyan-500/30",
  COMPLETED: "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30",
  CANCELLED: "bg-zinc-500/15 text-zinc-500 border-zinc-500/30",
  REJECTED: "bg-rose-500/15 text-rose-600 dark:text-rose-400 border-rose-500/30",
};

export default function OnlineOrdersPage() {
  const [orders, setOrders] = useState<OwnerOnlineOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [search, setSearch] = useState("");
  const [selectedOrder, setSelectedOrder] = useState<OwnerOnlineOrder | null>(null);

  // Action states
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const [internalNotesDraft, setInternalNotesDraft] = useState("");
  const [rejectModalOrder, setRejectModalOrder] = useState<OwnerOnlineOrder | null>(null);
  const [rejectReason, setRejectReason] = useState("");
  const [rejectError, setRejectError] = useState<string | null>(null);
  const [cancelReason, setCancelReason] = useState("");
  const selectedOrderIdRef = useRef<string | null>(null);
  selectedOrderIdRef.current = selectedOrder?.id || null;

  // Convert-to-sale modal state
  const [convertOrder, setConvertOrder] = useState<OwnerOnlineOrder | null>(null);
  const [paymentMethod, setPaymentMethod] = useState("MOBILE_MONEY");
  const [amountPaid, setAmountPaid] = useState("0");
  const [discount, setDiscount] = useState("0");

  // Mark-paid modal state (Payment on Delivery)
  const [markPaidOrder, setMarkPaidOrder] = useState<OwnerOnlineOrder | null>(null);
  const [markPaidMethod, setMarkPaidMethod] = useState("MOBILE_MONEY");
  const [markPaidAmount, setMarkPaidAmount] = useState("0");

  const fetchOrders = useCallback(
    async (opts?: { silent?: boolean }) => {
      if (!opts?.silent) {
        setLoading(true);
        setError(null);
      }
      try {
        const qs = new URLSearchParams();
        if (statusFilter !== "ALL") qs.set("status", statusFilter);
        if (search.trim()) qs.set("search", search.trim());

        const res = await fetch(`/api/online-orders?${qs.toString()}`, {
          cache: "no-store",
        });
        const json = await res.json();
        if (!res.ok || !json.success) {
          throw new Error(json.error || "Failed to load online orders.");
        }
        const rows = (json.data || []) as OwnerOnlineOrder[];
        setOrders(rows);

        const activeId = selectedOrderIdRef.current;
        if (activeId) {
          const refreshed = rows.find((o) => o.id === activeId);
          if (refreshed) {
            setSelectedOrder(refreshed);
            setInternalNotesDraft((prev) =>
              prev === refreshed.internalNotes ? prev : refreshed.internalNotes || ""
            );
          }
        }
      } catch (err: any) {
        if (!opts?.silent) {
          setError(err.message || "Could not load online orders.");
        }
      } finally {
        if (!opts?.silent) {
          setLoading(false);
        }
      }
    },
    [statusFilter, search]
  );

  useEffect(() => {
    fetchOrders();
  }, [fetchOrders]);

  // Live instant reflection when new storefront orders arrive (keeps manual Refresh button too)
  useEffect(() => {
    const handleSilentSync = () => {
      if (typeof document !== "undefined" && document.visibilityState === "visible") {
        fetchOrders({ silent: true });
      }
    };

    window.addEventListener("avencia:sync:online-orders", handleSilentSync);
    window.addEventListener("focus", handleSilentSync);
    document.addEventListener("visibilitychange", handleSilentSync);

    const interval = setInterval(handleSilentSync, 5000);

    return () => {
      window.removeEventListener("avencia:sync:online-orders", handleSilentSync);
      window.removeEventListener("focus", handleSilentSync);
      document.removeEventListener("visibilitychange", handleSilentSync);
      clearInterval(interval);
    };
  }, [fetchOrders]);

  const kpis = useMemo(() => {
    const awaiting = orders.filter((o) => o.status === "AWAITING_REVIEW").length;
    const confirmedActive = orders.filter((o) =>
      ["CONFIRMED", "AWAITING_PAYMENT", "PARTIALLY_PAID", "PAID", "PROCESSING", "READY_FOR_DELIVERY"].includes(
        o.status
      )
    ).length;
    const converted = orders.filter((o) => Boolean(o.convertedSaleId)).length;
    const pendingValue = orders
      .filter((o) => !["CANCELLED", "REJECTED"].includes(o.status) && !o.convertedSaleId)
      .reduce((s, o) => s + (o.orderTotal ?? o.subtotal), 0);
    return { awaiting, confirmedActive, converted, pendingValue };
  }, [orders]);

  const handleStatusUpdate = async (
    order: OwnerOnlineOrder,
    nextStatus: string,
    extra?: { rejectionReason?: string; cancelReason?: string; internalNotes?: string }
  ) => {
    setBusyId(order.id);
    setActionMsg(null);
    setError(null);
    try {
      const res = await fetch(`/api/online-orders/${order.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          status: nextStatus,
          ...extra,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Update failed.");
      }
      setActionMsg(`Order ${order.orderReference} updated to ${nextStatus.replace(/_/g, " ")}.`);
      setRejectReason("");
      setCancelReason("");
      window.dispatchEvent(new CustomEvent("avencia:sync:online-orders"));
      await fetchOrders();
    } catch (err: any) {
      setError(err.message || "Could not update order status.");
    } finally {
      setBusyId(null);
    }
  };

  const handleSaveNotes = async (order: OwnerOnlineOrder) => {
    await handleStatusUpdate(order, order.status, { internalNotes: internalNotesDraft });
  };

  const openConvertModal = (order: OwnerOnlineOrder) => {
    setConvertOrder(order);
    setAmountPaid("0");
    setDiscount("0");
    setPaymentMethod("MOBILE_MONEY");
  };

  const openMarkPaidModal = (order: OwnerOnlineOrder) => {
    const remaining =
      order.convertedSale?.balanceDue ??
      (order.orderTotal ?? order.subtotal);
    setMarkPaidOrder(order);
    setMarkPaidAmount(String(remaining));
    setMarkPaidMethod("MOBILE_MONEY");
  };

  const handleMarkPaid = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!markPaidOrder) return;
    setBusyId(markPaidOrder.id);
    setError(null);
    setActionMsg(null);
    try {
      const res = await fetch(`/api/online-orders/${markPaidOrder.id}/mark-paid`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          paymentMethod: markPaidMethod,
          amountPaid: Number(markPaidAmount || 0),
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Failed to record order payment.");
      }
      setActionMsg(
        json.data?.order?.status === "COMPLETED"
          ? `Order ${markPaidOrder.orderReference} marked Paid and Completed.`
          : `Partial payment recorded for ${markPaidOrder.orderReference}.`
      );
      setMarkPaidOrder(null);
      window.dispatchEvent(new CustomEvent("avencia:sync:sales"));
      window.dispatchEvent(new CustomEvent("avencia:sync:online-orders"));
      await fetchOrders();
    } catch (err: any) {
      setError(err.message || "Failed to mark order as paid.");
    } finally {
      setBusyId(null);
    }
  };

  const handleConvertToSale = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!convertOrder) return;
    setBusyId(convertOrder.id);
    setError(null);
    setActionMsg(null);
    try {
      const res = await fetch(`/api/online-orders/${convertOrder.id}/convert-to-sale`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          paymentMethod,
          amountPaid: Number(amountPaid || 0),
          discount: Number(discount || 0),
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Failed to convert order to sale.");
      }
      setActionMsg(
        json.data?.alreadyConverted
          ? `Order ${convertOrder.orderReference} was already linked to Sale #${json.data.sale?.id?.slice(-6)}.`
          : `Order ${convertOrder.orderReference} converted to Sale #${json.data?.sale?.id?.slice(-6)}.`
      );
      setConvertOrder(null);
      window.dispatchEvent(new CustomEvent("avencia:sync:sales"));
      window.dispatchEvent(new CustomEvent("avencia:sync:online-orders"));
      await fetchOrders();
    } catch (err: any) {
      setError(err.message || "Sale conversion failed.");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Online Orders"
        subtitle="Review customer storefront requests, verify stock, confirm delivery, and convert approved orders into sales."
        icon={Globe}
        actions={
          <div className="flex items-center gap-2">
            <Link
              href="/store"
              target="_blank"
              className="h-9 px-3.5 rounded-xl border border-border bg-card text-xs font-medium text-foreground hover:bg-secondary inline-flex items-center gap-1.5"
            >
              <span>Open Storefront</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </Link>
            <button
              type="button"
              onClick={() => fetchOrders()}
              className="h-9 px-3.5 rounded-xl bg-primary text-primary-foreground text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
              <span>Refresh</span>
            </button>
          </div>
        }
      />

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-2xl border border-border bg-card p-4">
          <div className="text-[11px] font-medium text-muted-foreground">Awaiting Review</div>
          <div className="text-2xl font-bold text-foreground mt-1">{kpis.awaiting}</div>
        </div>
        <div className="rounded-2xl border border-border bg-card p-4">
          <div className="text-[11px] font-medium text-muted-foreground">Active Confirmed</div>
          <div className="text-2xl font-bold text-foreground mt-1">{kpis.confirmedActive}</div>
        </div>
        <div className="rounded-2xl border border-border bg-card p-4">
          <div className="text-[11px] font-medium text-muted-foreground">Converted to Sales</div>
          <div className="text-2xl font-bold text-foreground mt-1">{kpis.converted}</div>
        </div>
        <div className="rounded-2xl border border-border bg-card p-4">
          <div className="text-[11px] font-medium text-muted-foreground">
            Unconverted Request Value
          </div>
          <div className="text-2xl font-bold text-foreground mt-1">
            {formatCurrency(kpis.pendingValue)}
          </div>
          <div className="text-[10px] text-muted-foreground mt-0.5">
            Excluded from revenue until converted
          </div>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-xs text-destructive">
          {error}
        </div>
      )}
      {actionMsg && (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-600 dark:text-emerald-400">
          {actionMsg}
        </div>
      )}

      {/* Filter & Search Bar */}
      <div className="rounded-2xl border border-border bg-card p-4 space-y-3">
        <div className="relative">
          <Search className="w-4 h-4 text-muted-foreground absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by order reference (AV-ORD...), customer name, phone, or location..."
            className="w-full h-10 pl-10 pr-4 rounded-xl border border-border bg-background text-xs text-foreground"
          />
        </div>
        <div className="flex flex-wrap gap-1.5">
          {STATUS_TABS.map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setStatusFilter(tab.key)}
              className={`px-3 py-1.5 rounded-full text-[11px] font-medium border transition-colors ${
                statusFilter === tab.key
                  ? "bg-primary text-primary-foreground border-primary"
                  : "bg-secondary/60 text-muted-foreground border-border hover:text-foreground"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Main Split View: Orders List + Selected Inspector */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <div className="lg:col-span-7 space-y-3">
          {loading ? (
            <div className="rounded-2xl border border-border bg-card p-10 text-center text-xs text-muted-foreground">
              Loading online orders...
            </div>
          ) : orders.length === 0 ? (
            <div className="rounded-2xl border border-border bg-card p-10 text-center space-y-2">
              <ShoppingBag className="w-7 h-7 mx-auto text-muted-foreground/60" />
              <div className="text-sm font-semibold text-foreground">No online orders found</div>
              <p className="text-xs text-muted-foreground">
                Customer requests submitted through `/checkout` will appear here immediately for
                confirmation.
              </p>
            </div>
          ) : (
            orders.map((order) => {
              const isSelected = selectedOrder?.id === order.id;
              return (
                <button
                  key={order.id}
                  type="button"
                  onClick={() => {
                    setSelectedOrder(order);
                    setInternalNotesDraft(order.internalNotes || "");
                  }}
                  className={`w-full text-left rounded-2xl border p-4 transition-all space-y-2.5 ${
                    isSelected
                      ? "bg-card border-primary ring-1 ring-primary/30"
                      : "bg-card border-border hover:border-primary/40"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-xs font-bold text-foreground">
                        {order.orderReference}
                      </div>
                      <div className="text-xs text-muted-foreground mt-0.5">
                        {order.customerName} · {order.customerPhone}
                      </div>
                    </div>
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-[10px] font-semibold border ${
                        STATUS_STYLE[order.status] || "bg-secondary text-foreground border-border"
                      }`}
                    >
                      {order.status.replace(/_/g, " ")}
                    </span>
                  </div>

                  <div className="text-xs text-muted-foreground truncate">
                    {order.items.map((i) => `${i.productName} ×${i.quantity}`).join(", ")}
                  </div>

                  <div className="flex items-center justify-between pt-1 border-t border-border/60 text-xs">
                    <span className="text-muted-foreground">
                      {new Date(order.createdAt).toLocaleString()}
                    </span>
                    <div className="flex items-center gap-2 flex-wrap">
                      {order.giftWrapRequested && (
                        <span className="px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300 text-[10px] font-semibold">
                          Gift Wrap
                        </span>
                      )}
                      {order.freeDeliveryQualified && (
                        <span className="px-2 py-0.5 rounded-full bg-blue-500/15 text-blue-700 dark:text-blue-300 text-[10px] font-semibold">
                          Free Delivery
                        </span>
                      )}
                      {order.convertedSaleId && (
                        <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 text-[10px] font-semibold">
                          Sale Linked
                        </span>
                      )}
                      <span className="font-bold text-foreground">
                        {formatCurrency(order.orderTotal ?? order.subtotal, order.currency)}
                      </span>
                    </div>
                  </div>
                </button>
              );
            })
          )}
        </div>

        {/* Detail Inspector */}
        <div className="lg:col-span-5 rounded-2xl border border-border bg-card p-5 space-y-5 sticky top-6">
          {!selectedOrder ? (
            <div className="py-12 text-center text-xs text-muted-foreground">
              Select an order request on the left to review stock, contact the customer, or
              convert it into a POS sale.
            </div>
          ) : (
            <>
              <div className="flex items-start justify-between gap-2 border-b border-border pb-4">
                <div>
                  <div className="text-xs font-bold text-foreground">
                    {selectedOrder.orderReference}
                  </div>
                  <div className="text-[11px] text-muted-foreground mt-0.5">
                    {new Date(selectedOrder.createdAt).toLocaleString()}
                  </div>
                </div>
                <span
                  className={`px-2.5 py-0.5 rounded-full text-[10px] font-semibold border ${
                    STATUS_STYLE[selectedOrder.status] || ""
                  }`}
                >
                  {selectedOrder.status.replace(/_/g, " ")}
                </span>
              </div>

              {/* Customer & Delivery */}
              <div className="space-y-2 text-xs">
                <div className="flex justify-between gap-2">
                  <span className="text-muted-foreground">Customer</span>
                  <span className="font-semibold text-foreground">
                    {selectedOrder.customerName}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-muted-foreground">Phone</span>
                  <span className="font-medium text-foreground">
                    {selectedOrder.customerPhone}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-muted-foreground">Delivery</span>
                  <span className="font-medium text-foreground text-right">
                    {selectedOrder.deliveryLocation}
                    {selectedOrder.deliveryZone ? ` (${selectedOrder.deliveryZone})` : ""}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-muted-foreground">Free Delivery Qualified</span>
                  <span className="font-semibold text-foreground">
                    {selectedOrder.freeDeliveryQualified ? "YES" : "NO"}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-muted-foreground">Gift Wrapping Requested</span>
                  <span className="font-semibold text-foreground">
                    {selectedOrder.giftWrapRequested ? "YES" : "NO"}
                  </span>
                </div>
                {selectedOrder.giftWrapRequested && (
                  <div className="flex justify-between gap-2">
                    <span className="text-muted-foreground">Gift-Wrapping Fee</span>
                    <span className="font-semibold text-foreground">
                      {formatCurrency(selectedOrder.giftWrapFee ?? 0, selectedOrder.currency)}
                    </span>
                  </div>
                )}
                {selectedOrder.giftMessage && (
                  <div className="rounded-xl bg-secondary/60 p-2.5 text-[11px] text-foreground">
                    <strong>Gift Message:</strong> &ldquo;{selectedOrder.giftMessage}&rdquo;
                  </div>
                )}
                {selectedOrder.deliveryNotes && (
                  <div className="rounded-xl bg-secondary/60 p-2.5 text-[11px] text-muted-foreground">
                    <strong>Customer Note:</strong> {selectedOrder.deliveryNotes}
                  </div>
                )}

                {(() => {
                  const waHref = buildCustomerOrderContactWhatsAppUrl({
                    customerPhone: selectedOrder.customerPhone,
                    customerName: selectedOrder.customerName,
                    orderReference: selectedOrder.orderReference,
                    subtotal: selectedOrder.orderTotal ?? selectedOrder.subtotal,
                    currency: selectedOrder.currency,
                  });
                  return waHref ? (
                    <a
                      href={waHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="mt-2 w-full h-9 rounded-xl border border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:bg-emerald-500/20"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      <span>Message Customer on WhatsApp</span>
                    </a>
                  ) : null;
                })()}
              </div>

              {/* Line Items & Live Stock Check */}
              <div className="space-y-2">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  Requested Items &amp; Live Stock
                </div>
                <div className="divide-y divide-border rounded-xl border border-border">
                  {selectedOrder.items.map((item) => {
                    const enough = item.liveAvailableStock >= item.quantity;
                    return (
                      <div key={item.id} className="p-3 flex items-center justify-between gap-2 text-xs">
                        <div>
                          <div className="font-semibold text-foreground">
                            {item.productName} × {item.quantity}
                          </div>
                          <div
                            className={`text-[10px] mt-0.5 ${
                              enough
                                ? "text-emerald-600 dark:text-emerald-400"
                                : "text-rose-600 dark:text-rose-400 font-semibold"
                            }`}
                          >
                            Live stock: {item.liveAvailableStock} available
                          </div>
                        </div>
                        <div className="font-semibold text-foreground">
                          {formatCurrency(item.lineTotal, selectedOrder.currency)}
                        </div>
                      </div>
                    );
                  })}
                </div>
                <div className="space-y-1 pt-2 border-t border-border/60">
                  <div className="flex justify-between text-xs text-muted-foreground">
                    <span>Merchandise Subtotal</span>
                    <span>{formatCurrency(selectedOrder.subtotal, selectedOrder.currency)}</span>
                  </div>
                  {(selectedOrder.discountAmount ?? 0) > 0 && (
                    <div className="flex justify-between text-xs text-emerald-600 dark:text-emerald-400">
                      <span>
                        {selectedOrder.referralCodeApplied ? "Referral Discount" : "Promo"} (
                        {selectedOrder.promoCodeApplied || selectedOrder.referralCodeApplied})
                      </span>
                      <span>
                        -{formatCurrency(selectedOrder.discountAmount ?? 0, selectedOrder.currency)}
                      </span>
                    </div>
                  )}
                  {selectedOrder.giftWrapRequested && (
                    <div className="flex justify-between text-xs text-muted-foreground">
                      <span>Luxury Gift Wrapping</span>
                      <span>
                        +{formatCurrency(selectedOrder.giftWrapFee ?? 0, selectedOrder.currency)}
                      </span>
                    </div>
                  )}
                  {(selectedOrder.storeCreditApplied ?? 0) > 0 && (
                    <div className="flex justify-between text-xs text-emerald-600 dark:text-emerald-400 font-medium">
                      <span>Store Credit Reserved</span>
                      <span>
                        -{formatCurrency(selectedOrder.storeCreditApplied ?? 0, selectedOrder.currency)}
                      </span>
                    </div>
                  )}
                  <div className="flex justify-between text-sm font-bold pt-1">
                    <span>Order Total</span>
                    <span>
                      {formatCurrency(
                        selectedOrder.orderTotal ?? selectedOrder.subtotal,
                        selectedOrder.currency
                      )}
                    </span>
                  </div>
                </div>
              </div>

              {/* Internal Notes */}
              <div className="space-y-2">
                <label className="block text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  Internal Review Notes
                </label>
                <textarea
                  rows={2}
                  value={internalNotesDraft}
                  onChange={(e) => setInternalNotesDraft(e.target.value)}
                  placeholder="Optional verification or rider notes..."
                  className="w-full p-2.5 rounded-xl border border-border bg-background text-xs"
                />
                <button
                  type="button"
                  disabled={busyId === selectedOrder.id}
                  onClick={() => handleSaveNotes(selectedOrder)}
                  className="px-3 py-1.5 rounded-lg border border-border text-[11px] font-medium hover:bg-secondary"
                >
                  Save Notes
                </button>
              </div>

              {/* Lifecycle & Sale Conversion Controls */}
              <div className="space-y-2.5 pt-2 border-t border-border">
                {selectedOrder.convertedSaleId ? (
                  <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs text-emerald-700 dark:text-emerald-300 space-y-1">
                    <div className="font-semibold flex items-center gap-1.5">
                      <PackageCheck className="w-4 h-4" />
                      <span>Converted to Sale #{selectedOrder.convertedSaleId.slice(-6)}</span>
                    </div>
                    {selectedOrder.convertedSale && (
                      <div className="text-[11px]">
                        Payment: {selectedOrder.convertedSale.paymentStatus} · Total:{" "}
                        {formatCurrency(selectedOrder.convertedSale.totalAmount)}
                      </div>
                    )}
                  </div>
                ) : (
                  <>
                    {selectedOrder.status === "AWAITING_REVIEW" && (
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          disabled={busyId === selectedOrder.id}
                          onClick={() => handleStatusUpdate(selectedOrder, "CONFIRMED")}
                          className="h-9 rounded-xl bg-primary text-primary-foreground text-xs font-semibold inline-flex items-center justify-center gap-1.5"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Confirm Order</span>
                        </button>
                        <button
                          type="button"
                          disabled={busyId === selectedOrder.id}
                          onClick={() => {
                            setRejectModalOrder(selectedOrder);
                            setRejectReason("");
                            setRejectError(null);
                          }}
                          className="h-9 rounded-xl border border-rose-500/35 text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          <span>Reject</span>
                        </button>
                      </div>
                    )}

                    {(!selectedOrder.convertedSaleId &&
                      ["CONFIRMED", "PROCESSING", "READY_FOR_DELIVERY", "AWAITING_PAYMENT", "COMPLETED"].includes(
                        selectedOrder.status
                      )) ||
                    (selectedOrder.convertedSaleId &&
                      ((selectedOrder.convertedSale?.balanceDue ?? 0) > 0 ||
                        ["AWAITING_PAYMENT", "PARTIALLY_PAID"].includes(selectedOrder.status))) ||
                    ["CONFIRMED", "AWAITING_PAYMENT", "PARTIALLY_PAID", "PAID", "PROCESSING", "READY_FOR_DELIVERY"].includes(
                      selectedOrder.status
                    ) ? (
                      <div className="space-y-2">
                        {!selectedOrder.convertedSaleId &&
                          ["CONFIRMED", "PROCESSING", "READY_FOR_DELIVERY", "AWAITING_PAYMENT", "COMPLETED"].includes(
                            selectedOrder.status
                          ) && (
                            <button
                              type="button"
                              disabled={busyId === selectedOrder.id}
                              onClick={() => openConvertModal(selectedOrder)}
                              className="w-full h-10 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5"
                            >
                              <ShoppingBag className="w-3.5 h-3.5" />
                              <span>Convert to Sale &amp; Deduct Stock</span>
                            </button>
                          )}

                        {selectedOrder.convertedSaleId &&
                          ((selectedOrder.convertedSale?.balanceDue ?? 0) > 0 ||
                            ["AWAITING_PAYMENT", "PARTIALLY_PAID"].includes(selectedOrder.status)) && (
                            <button
                              type="button"
                              disabled={busyId === selectedOrder.id}
                              onClick={() => openMarkPaidModal(selectedOrder)}
                              className="w-full h-10 rounded-xl bg-primary hover:bg-primary/90 text-primary-foreground text-xs font-semibold inline-flex items-center justify-center gap-1.5"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>Mark Paid &amp; Complete</span>
                            </button>
                          )}

                        <div className="flex flex-wrap gap-1.5">
                          {[
                            { key: "PROCESSING", label: "Mark Preparing" },
                            { key: "READY_FOR_DELIVERY", label: "Mark Ready for Pickup / Delivery" },
                            { key: "AWAITING_PAYMENT", label: "Mark Awaiting Payment" },
                            { key: "COMPLETED", label: "Mark Completed" },
                          ].map(
                            (st) =>
                              st.key !== selectedOrder.status && (
                                <button
                                  key={st.key}
                                  type="button"
                                  disabled={busyId === selectedOrder.id}
                                  onClick={() => handleStatusUpdate(selectedOrder, st.key)}
                                  className="px-2.5 py-1 rounded-lg border border-border text-[10px] font-medium hover:bg-secondary"
                                >
                                  {st.label}
                                </button>
                              )
                          )}
                        </div>
                      </div>
                    ) : null}

                    {!["COMPLETED", "CANCELLED", "REJECTED"].includes(selectedOrder.status) && (
                      <div className="flex gap-2 pt-1">
                        <input
                          type="text"
                          value={cancelReason}
                          onChange={(e) => setCancelReason(e.target.value)}
                          placeholder="Cancellation note (optional)"
                          className="flex-1 h-8 px-2.5 rounded-lg border border-border bg-background text-[11px]"
                        />
                        <button
                          type="button"
                          disabled={busyId === selectedOrder.id}
                          onClick={() =>
                            handleStatusUpdate(selectedOrder, "CANCELLED", {
                              cancelReason: cancelReason || "Cancelled by owner",
                            })
                          }
                          className="px-3 h-8 rounded-lg border border-border text-[11px] text-muted-foreground hover:text-foreground"
                        >
                          Cancel Order
                        </button>
                      </div>
                    )}
                  </>
                )}
              </div>
            </>
          )}
        </div>
      </div>

      {/* Reject Order Modal */}
      {rejectModalOrder && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!rejectReason.trim()) {
                setRejectError("Please select or enter a reason for rejecting this order.");
                return;
              }
              setRejectError(null);
              await handleStatusUpdate(rejectModalOrder, "REJECTED", {
                rejectionReason: rejectReason.trim(),
              });
              setRejectModalOrder(null);
            }}
            className="w-full max-w-md rounded-2xl border border-border bg-card p-6 space-y-4 shadow-xl"
          >
            <div>
              <h3 className="text-base font-bold text-foreground">
                Reject {rejectModalOrder.orderReference}
              </h3>
              <p className="text-xs text-muted-foreground mt-1">
                Specify why this order request cannot be fulfilled. This reason will be visible on
                the customer&apos;s order tracker.
              </p>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {[
                "Out of stock",
                "Unable to reach customer",
                "Delivery area currently unavailable",
                "Duplicate order request",
              ].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => {
                    setRejectReason(preset);
                    setRejectError(null);
                  }}
                  className={`px-2.5 py-1 rounded-full text-[11px] border transition-colors ${
                    rejectReason === preset
                      ? "bg-rose-600 text-white border-rose-600"
                      : "bg-secondary/70 text-foreground border-border hover:border-rose-500/40"
                  }`}
                >
                  {preset}
                </button>
              ))}
            </div>

            <div>
              <label className="block text-xs font-medium text-foreground mb-1">
                Rejection Reason *
              </label>
              <textarea
                rows={3}
                value={rejectReason}
                onChange={(e) => {
                  setRejectReason(e.target.value);
                  if (rejectError) setRejectError(null);
                }}
                placeholder="Enter reason..."
                className="w-full p-3 rounded-xl border border-border bg-background text-xs"
              />
            </div>

            {rejectError && (
              <div className="rounded-lg bg-rose-500/10 border border-rose-500/30 px-3 py-2 text-xs text-rose-600 dark:text-rose-400">
                {rejectError}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setRejectModalOrder(null)}
                className="h-9 px-4 rounded-xl border border-border text-xs font-medium"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busyId === rejectModalOrder.id}
                className="h-9 px-5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold"
              >
                {busyId === rejectModalOrder.id ? "Rejecting..." : "Confirm Rejection"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Convert to Sale Modal */}
      {convertOrder && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleConvertToSale}
            className="w-full max-w-md rounded-2xl border border-border bg-card p-6 space-y-4 shadow-xl"
          >
            <div>
              <h3 className="text-base font-bold text-foreground">
                Convert {convertOrder.orderReference} to POS Sale
              </h3>
              <p className="text-xs text-muted-foreground mt-1">
                Deducts FIFO stock and creates an Unpaid sale by default for payment on delivery. Once MoMo or Cash is received, tap Mark Paid &amp; Complete.
              </p>
            </div>

            <div className="rounded-xl border border-border bg-secondary/40 p-3 text-xs space-y-1">
              <div className="flex justify-between">
                <span className="text-muted-foreground">Merchandise Subtotal</span>
                <span>{formatCurrency(convertOrder.subtotal, convertOrder.currency)}</span>
              </div>
              {(convertOrder.discountAmount ?? 0) > 0 && (
                <div className="flex justify-between text-emerald-600 dark:text-emerald-400">
                  <span>
                    {convertOrder.referralCodeApplied ? "Referral Discount" : "Promo"} (
                    {convertOrder.promoCodeApplied || convertOrder.referralCodeApplied})
                  </span>
                  <span>
                    -{formatCurrency(convertOrder.discountAmount ?? 0, convertOrder.currency)}
                  </span>
                </div>
              )}
              {convertOrder.giftWrapRequested && (
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Gift Wrapping Fee</span>
                  <span>
                    +{formatCurrency(convertOrder.giftWrapFee ?? 0, convertOrder.currency)}
                  </span>
                </div>
              )}
              <div className="flex justify-between">
                <span className="text-muted-foreground">Additional Discount</span>
                <span>-{formatCurrency(Number(discount || 0), convertOrder.currency)}</span>
              </div>
              <div className="flex justify-between font-bold border-t border-border pt-1">
                <span>Final Sale Total</span>
                <span>
                  {formatCurrency(
                    Math.max(
                      0,
                      convertOrder.subtotal -
                        (convertOrder.discountAmount ?? 0) -
                        Number(discount || 0) +
                        (convertOrder.giftWrapRequested ? convertOrder.giftWrapFee ?? 0 : 0)
                    ),
                    convertOrder.currency
                  )}
                </span>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-foreground mb-1">
                Payment Method
              </label>
              <select
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value)}
                className="w-full h-10 px-3 rounded-xl border border-border bg-background text-xs"
              >
                <option value="MOBILE_MONEY">Mobile Money</option>
                <option value="CASH">Cash</option>
                <option value="BANK_TRANSFER">Bank Transfer</option>
                <option value="CARD">Card</option>
              </select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-foreground mb-1">
                  Amount Paid (GH₵)
                </label>
                <input
                  type="number"
                  step="0.01"
                  min={0}
                  required
                  value={amountPaid}
                  onChange={(e) => setAmountPaid(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl border border-border bg-background text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-foreground mb-1">
                  Additional Discount (GH₵)
                </label>
                <input
                  type="number"
                  step="0.01"
                  min={0}
                  value={discount}
                  onChange={(e) => setDiscount(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl border border-border bg-background text-xs"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConvertOrder(null)}
                className="h-9 px-4 rounded-xl border border-border text-xs font-medium"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busyId === convertOrder.id}
                className="h-9 px-5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
              >
                {busyId === convertOrder.id
                  ? "Creating Sale..."
                  : Number(amountPaid || 0) <= 0
                  ? "Convert to Unpaid Sale"
                  : "Create Authoritative Sale"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Mark Paid & Complete Modal (Payment on Delivery) */}
      {markPaidOrder && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleMarkPaid}
            className="w-full max-w-md rounded-2xl border border-border bg-card p-6 space-y-4 shadow-xl"
          >
            <div>
              <h3 className="text-base font-bold text-foreground">
                Mark {markPaidOrder.orderReference} as Paid
              </h3>
              <p className="text-xs text-muted-foreground mt-1">
                Confirm payment received (MoMo alert or physical cash). Full settlement automatically marks the order Completed.
              </p>
            </div>

            <div className="rounded-xl border border-border bg-secondary/40 p-3 text-xs space-y-1">
              <div className="flex justify-between">
                <span className="text-muted-foreground">Order Total</span>
                <span>
                  {formatCurrency(
                    markPaidOrder.convertedSale?.totalAmount ??
                      markPaidOrder.orderTotal ??
                      markPaidOrder.subtotal,
                    markPaidOrder.currency
                  )}
                </span>
              </div>
              <div className="flex justify-between font-bold">
                <span>Remaining Balance Due</span>
                <span>
                  {formatCurrency(
                    markPaidOrder.convertedSale?.balanceDue ??
                      markPaidOrder.orderTotal ??
                      markPaidOrder.subtotal,
                    markPaidOrder.currency
                  )}
                </span>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-foreground mb-1">
                Payment Method Received
              </label>
              <select
                value={markPaidMethod}
                onChange={(e) => setMarkPaidMethod(e.target.value)}
                className="w-full h-10 px-3 rounded-xl border border-border bg-background text-xs"
              >
                <option value="MOBILE_MONEY">Mobile Money</option>
                <option value="CASH">Cash</option>
                <option value="BANK_TRANSFER">Bank Transfer</option>
                <option value="CARD">Card</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-foreground mb-1">
                Amount Received ({markPaidOrder.currency})
              </label>
              <input
                type="number"
                step="0.01"
                min={0.01}
                required
                value={markPaidAmount}
                onChange={(e) => setMarkPaidAmount(e.target.value)}
                className="w-full h-10 px-3 rounded-xl border border-border bg-background text-xs"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setMarkPaidOrder(null)}
                className="h-9 px-4 rounded-xl border border-border text-xs font-medium"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busyId === markPaidOrder.id}
                className="h-9 px-5 rounded-xl bg-primary hover:bg-primary/90 text-primary-foreground text-xs font-semibold"
              >
                {busyId === markPaidOrder.id ? "Recording Payment..." : "Confirm Paid & Complete"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
