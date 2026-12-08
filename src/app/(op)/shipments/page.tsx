"use client";

import { useState, useEffect, useCallback } from "react";
import { formatCurrency } from "@/lib/utils";
import {
  Button,
  Input,
  Select,
  Sheet,
  Card,
  Badge,
  Pagination,
  usePagination,
} from "@/components/ui";
import {
  Ship,
  Plus,
  AlertTriangle,
  CheckCircle2,
  PackageCheck,
  ArrowRight,
  Trash2,
} from "lucide-react";

interface SupplierOption {
  id: string;
  name: string;
}

interface ProductOption {
  id: string;
  name: string;
  sku?: string | null;
}

interface ShipmentItem {
  id: string;
  lineNumber: number;
  productId: string;
  product?: ProductOption;
  expectedUnits: number;
  physicallyReceivedUnits: number;
  inventoryPostedUnits: number;
  rejectedUnits: number;
  agreedPoUnitCostPesewas: number | null;
  valuationStatus: string;
}

interface ReceiptItem {
  id: string;
  shipmentItemId: string;
  acceptedUnits: number;
  rejectedUnits: number;
  valuationStatus: string;
}

interface ShipmentReceipt {
  id: string;
  receiptNumber: string;
  receiptDate: string;
  status: string;
  notes: string | null;
  items: ReceiptItem[];
}

interface Shipment {
  id: string;
  shipmentNumber: string;
  supplierId: string | null;
  supplier?: { id: string; name: string } | null;
  status: string;
  expectedTotalUnits: number;
  physicallyReceivedUnits: number;
  inventoryPostedUnits: number;
  isScopeFrozen: boolean;
  notes: string | null;
  createdAt: string;
  items: ShipmentItem[];
  receipts?: ShipmentReceipt[];
}

const STATUS_BADGE: Record<string, "secondary" | "info" | "warning" | "success" | "destructive"> = {
  DRAFT: "secondary",
  IN_TRANSIT: "info",
  PARTIALLY_RECEIVED: "warning",
  FULLY_RECEIVED: "success",
  CANCELLED: "destructive",
};

export default function ShipmentsPage() {
  const [shipments, setShipments] = useState<Shipment[]>([]);
  const [suppliers, setSuppliers] = useState<SupplierOption[]>([]);
  const [products, setProducts] = useState<ProductOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState("");
  const shipmentsPg = usePagination(shipments, 10);

  // Create Shipment Sheet
  const [createOpen, setCreateOpen] = useState(false);
  const [shipmentNumber, setShipmentNumber] = useState("");
  const [supplierId, setSupplierId] = useState("");
  const [initialStatus, setInitialStatus] = useState<"DRAFT" | "IN_TRANSIT">("IN_TRANSIT");
  const [notes, setNotes] = useState("");
  const [draftLines, setDraftLines] = useState<
    Array<{ productId: string; expectedUnits: string; agreedPoUnitCost: string }>
  >([{ productId: "", expectedUnits: "1", agreedPoUnitCost: "" }]);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Detail Sheet
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<Shipment | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const [actionBusy, setActionBusy] = useState(false);

  // Record Receipt state inside Detail Sheet
  const [receiptNumber, setReceiptNumber] = useState("");
  const [receiptQtyByItem, setReceiptQtyByItem] = useState<
    Record<string, { accepted: string; rejected: string }>
  >({});

  // Approve PO price inline state
  const [poPriceByItem, setPoPriceByItem] = useState<Record<string, { cost: string; reason: string }>>({});

  const loadList = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = statusFilter ? `?status=${encodeURIComponent(statusFilter)}` : "";
      const [sRes, supRes, prodRes] = await Promise.all([
        fetch(`/api/shipments${qs}`),
        fetch("/api/suppliers"),
        fetch("/api/products"),
      ]);
      const [sJson, supJson, prodJson] = await Promise.all([
        sRes.json(),
        supRes.json(),
        prodRes.json(),
      ]);
      if (!sRes.ok || !sJson.success) {
        setError(sJson.error || "Failed to load shipments (OWNER access required)");
      } else {
        setShipments(sJson.data || []);
      }
      if (supJson.success) setSuppliers(supJson.data || []);
      if (prodJson.success) setProducts(prodJson.data || []);
    } catch (err: any) {
      setError(err.message || "Network error");
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  const loadDetail = useCallback(async (id: string) => {
    setDetailLoading(true);
    setActionError(null);
    try {
      const res = await fetch(`/api/shipments/${id}`);
      const json = await res.json();
      if (!res.ok || !json.success) {
        setActionError(json.error || "Failed to load shipment detail");
      } else {
        const shp: Shipment = json.data;
        setDetail(shp);
        const qMap: Record<string, { accepted: string; rejected: string }> = {};
        const pMap: Record<string, { cost: string; reason: string }> = {};
        for (const item of shp.items || []) {
          const remaining = Math.max(0, item.expectedUnits - item.physicallyReceivedUnits);
          qMap[item.id] = { accepted: String(remaining), rejected: "0" };
          pMap[item.id] = { cost: "", reason: "PO price verified against supplier confirmation" };
        }
        setReceiptQtyByItem(qMap);
        setPoPriceByItem(pMap);
        setReceiptNumber(`RCPT-${shp.shipmentNumber}-${(shp.receipts?.length || 0) + 1}`);
      }
    } catch (err: any) {
      setActionError(err.message || "Network error");
    } finally {
      setDetailLoading(false);
    }
  }, []);

  useEffect(() => {
    loadList();
  }, [loadList]);

  useEffect(() => {
    if (selectedId) {
      loadDetail(selectedId);
    } else {
      setDetail(null);
      setActionMsg(null);
      setActionError(null);
    }
  }, [selectedId, loadDetail]);

  const handleCreateShipment = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setFormError(null);
    try {
      const items = draftLines.map((l, idx) => ({
        lineNumber: idx + 1,
        productId: l.productId,
        expectedUnits: Number(l.expectedUnits),
        agreedPoUnitCost: l.agreedPoUnitCost.trim() || null,
      }));
      const res = await fetch("/api/shipments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          shipmentNumber: shipmentNumber.trim(),
          supplierId: supplierId || null,
          status: initialStatus,
          notes: notes.trim() || null,
          items,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setFormError(json.error || "Failed to create shipment");
      } else {
        setCreateOpen(false);
        setShipmentNumber("");
        setSupplierId("");
        setNotes("");
        setDraftLines([{ productId: "", expectedUnits: "1", agreedPoUnitCost: "" }]);
        await loadList();
      }
    } catch (err: any) {
      setFormError(err.message || "Network error");
    } finally {
      setSubmitting(false);
    }
  };

  const handleTransition = async (targetStatus: "IN_TRANSIT" | "CANCELLED") => {
    if (!detail) return;
    setActionBusy(true);
    setActionError(null);
    setActionMsg(null);
    try {
      const res = await fetch(`/api/shipments/${detail.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ targetStatus }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setActionError(json.error || "Status update failed");
      } else {
        setActionMsg(`Shipment transitioned to ${targetStatus}.`);
        await Promise.all([loadDetail(detail.id), loadList()]);
      }
    } catch (err: any) {
      setActionError(err.message || "Network error");
    } finally {
      setActionBusy(false);
    }
  };

  const handleRecordReceipt = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail) return;
    setActionBusy(true);
    setActionError(null);
    setActionMsg(null);
    try {
      const lines = (detail.items || [])
        .map((item) => {
          const q = receiptQtyByItem[item.id] || { accepted: "0", rejected: "0" };
          return {
            shipmentItemId: item.id,
            acceptedUnits: Number(q.accepted || 0),
            rejectedUnits: Number(q.rejected || 0),
          };
        })
        .filter((l) => l.acceptedUnits + l.rejectedUnits > 0);

      if (lines.length === 0) {
        setActionError("Enter at least one accepted or rejected unit.");
        setActionBusy(false);
        return;
      }

      const idempKey = `rcpt_${detail.id}_${receiptNumber.trim()}_${Date.now()}`;
      const res = await fetch(`/api/shipments/${detail.id}/receipts`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          receiptNumber: receiptNumber.trim(),
          idempotencyKey: idempKey,
          lines,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setActionError(json.error || "Failed to record physical receipt");
      } else {
        setActionMsg(`Physical receipt ${receiptNumber} recorded.`);
        await Promise.all([loadDetail(detail.id), loadList()]);
      }
    } catch (err: any) {
      setActionError(err.message || "Network error");
    } finally {
      setActionBusy(false);
    }
  };

  const handleApprovePoPrice = async (itemId: string) => {
    if (!detail) return;
    const entry = poPriceByItem[itemId];
    if (!entry?.cost.trim()) {
      setActionError("Enter a positive PO unit cost.");
      return;
    }
    setActionBusy(true);
    setActionError(null);
    setActionMsg(null);
    try {
      const res = await fetch(`/api/shipments/items/${itemId}/approve-po-price`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          agreedPoUnitCost: entry.cost.trim(),
          reviewReason: entry.reason.trim() || "Owner PO price verification",
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setActionError(json.error || "Failed to approve PO unit price");
      } else {
        setActionMsg("PO unit price approved for posting.");
        await loadDetail(detail.id);
      }
    } catch (err: any) {
      setActionError(err.message || "Network error");
    } finally {
      setActionBusy(false);
    }
  };

  const handlePostReceipt = async (receiptId: string) => {
    if (!detail) return;
    setActionBusy(true);
    setActionError(null);
    setActionMsg(null);
    try {
      const res = await fetch(`/api/shipments/receipts/${receiptId}/post`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idempotencyKey: `post_${receiptId}` }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setActionError(json.error || "Failed to post receipt to inventory & GRNI (2120)");
      } else {
        setActionMsg("Receipt posted to Inventory (1310) & GRNI (2120) with exact BigInt pesewa valuation.");
        await Promise.all([loadDetail(detail.id), loadList()]);
      }
    } catch (err: any) {
      setActionError(err.message || "Network error");
    } finally {
      setActionBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-foreground flex items-center gap-2">
            <Ship className="w-6 h-6 text-primary" />
            <span>Inbound Shipments & Receipts</span>
          </h1>
          <p className="text-xs text-muted-foreground mt-0.5">
            Track consignments, record physical deliveries, approve PO prices, and post Stock + GRNI (2120)
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            options={[
              { value: "", label: "All Statuses" },
              { value: "DRAFT", label: "DRAFT" },
              { value: "IN_TRANSIT", label: "IN_TRANSIT" },
              { value: "PARTIALLY_RECEIVED", label: "PARTIALLY_RECEIVED" },
              { value: "FULLY_RECEIVED", label: "FULLY_RECEIVED" },
              { value: "CANCELLED", label: "CANCELLED" },
            ]}
            className="w-44"
          />
          <Button
            variant="primary"
            onClick={() => {
              setShipmentNumber(`SHP-${new Date().toISOString().slice(0, 10).replace(/-/g, "")}-${shipments.length + 1}`);
              setCreateOpen(true);
            }}
            className="gap-1.5 font-bold shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>New Shipment</span>
          </Button>
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-destructive/10 text-destructive text-xs font-semibold flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {loading ? (
        <Card className="p-8 text-center text-xs text-muted-foreground">Loading shipments...</Card>
      ) : shipments.length === 0 ? (
        <Card className="p-10 text-center space-y-2">
          <Ship className="w-8 h-8 text-muted-foreground mx-auto" />
          <div className="text-sm font-bold text-foreground">No inbound shipments yet</div>
          <p className="text-xs text-muted-foreground">
            Create a shipment to begin receiving physical inventory with GRNI & landed-cost tracking.
          </p>
        </Card>
      ) : (
        <div className="grid gap-3">
          {shipmentsPg.paginatedItems.map((s) => (
            <Card
              key={s.id}
              onClick={() => setSelectedId(s.id)}
              className="p-4 cursor-pointer hover:border-primary/50 transition-colors"
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-foreground text-sm">{s.shipmentNumber}</span>
                    <Badge variant={STATUS_BADGE[s.status] || "secondary"}>{s.status}</Badge>
                  </div>
                  <div className="text-xs text-muted-foreground">
                    Supplier: <span className="font-semibold text-foreground">{s.supplier?.name || "Unassigned"}</span>
                    {" · "}
                    Lines: <span className="font-semibold text-foreground">{s.items?.length || 0}</span>
                  </div>
                </div>
                <div className="flex items-center gap-6 text-xs">
                  <div>
                    <div className="text-muted-foreground">Received</div>
                    <div className="font-bold text-foreground">
                      {s.physicallyReceivedUnits} / {s.expectedTotalUnits} units
                    </div>
                  </div>
                  <div>
                    <div className="text-muted-foreground">Inventory Posted</div>
                    <div className="font-bold text-foreground">{s.inventoryPostedUnits} units</div>
                  </div>
                  <ArrowRight className="w-4 h-4 text-muted-foreground" />
                </div>
              </div>
            </Card>
          ))}
          <Pagination
            page={shipmentsPg.page}
            pageSize={shipmentsPg.pageSize}
            totalItems={shipmentsPg.totalItems}
            onPageChange={shipmentsPg.setPage}
            onPageSizeChange={shipmentsPg.setPageSize}
            itemLabel="shipments"
          />
        </div>
      )}

      {/* CREATE SHIPMENT SHEET */}
      <Sheet
        isOpen={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Create Inbound Shipment"
        description="Define expected SKU lines and agreed PO unit prices"
        size="lg"
      >
        <form onSubmit={handleCreateShipment} className="space-y-4 pt-2">
          {formError && (
            <div className="p-3 rounded-xl bg-destructive/10 text-destructive text-xs font-semibold flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{formError}</span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              label="Shipment Number"
              value={shipmentNumber}
              onChange={(e) => setShipmentNumber(e.target.value)}
              required
            />
            <Select
              label="Supplier"
              value={supplierId}
              onChange={(e) => setSupplierId(e.target.value)}
              options={[
                { value: "", label: "-- Select Supplier (optional) --" },
                ...suppliers.map((s) => ({ value: s.id, label: s.name })),
              ]}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Select
              label="Initial Status"
              value={initialStatus}
              onChange={(e) => setInitialStatus(e.target.value as "DRAFT" | "IN_TRANSIT")}
              options={[
                { value: "IN_TRANSIT", label: "IN_TRANSIT (Ready for Receipt)" },
                { value: "DRAFT", label: "DRAFT" },
              ]}
            />
            <Input
              label="Notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Airway bill / container reference"
            />
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-foreground">Shipment Product Lines</span>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() =>
                  setDraftLines([...draftLines, { productId: "", expectedUnits: "1", agreedPoUnitCost: "" }])
                }
              >
                + Add Line
              </Button>
            </div>
            {draftLines.map((line, idx) => (
              <div key={idx} className="p-3 rounded-xl border border-border bg-muted/20 grid grid-cols-1 sm:grid-cols-12 gap-2 items-end">
                <div className="sm:col-span-5">
                  <Select
                    label={`Line #${idx + 1} Product`}
                    value={line.productId}
                    onChange={(e) => {
                      const next = [...draftLines];
                      next[idx].productId = e.target.value;
                      setDraftLines(next);
                    }}
                    required
                    options={[
                      { value: "", label: "-- Select Product --" },
                      ...products.map((p) => ({
                        value: p.id,
                        label: p.sku ? `${p.name} (${p.sku})` : p.name,
                      })),
                    ]}
                  />
                </div>
                <div className="sm:col-span-3">
                  <Input
                    label="Expected Qty"
                    type="number"
                    min="1"
                    value={line.expectedUnits}
                    onChange={(e) => {
                      const next = [...draftLines];
                      next[idx].expectedUnits = e.target.value;
                      setDraftLines(next);
                    }}
                    required
                  />
                </div>
                <div className="sm:col-span-3">
                  <Input
                    label="PO Unit Cost (GHS)"
                    value={line.agreedPoUnitCost}
                    placeholder="Optional"
                    onChange={(e) => {
                      const next = [...draftLines];
                      next[idx].agreedPoUnitCost = e.target.value;
                      setDraftLines(next);
                    }}
                  />
                </div>
                <div className="sm:col-span-1 flex justify-end">
                  {draftLines.length > 1 && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setDraftLines(draftLines.filter((_, i) => i !== idx))}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>

          <div className="flex gap-3 pt-2">
            <Button type="button" variant="outline" className="flex-1" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" className="flex-1 font-bold" isLoading={submitting}>
              Create Shipment
            </Button>
          </div>
        </form>
      </Sheet>

      {/* SHIPMENT DETAIL & RECEIPTS SHEET */}
      <Sheet
        isOpen={!!selectedId}
        onClose={() => setSelectedId(null)}
        title={detail ? `Shipment ${detail.shipmentNumber}` : "Shipment Detail"}
        description={detail?.supplier?.name || "Consignment receiving & GRNI posting"}
        size="lg"
      >
        {detailLoading || !detail ? (
          <div className="py-8 text-center text-xs text-muted-foreground">Loading shipment details...</div>
        ) : (
          <div className="space-y-5 pt-2 text-xs">
            {actionError && (
              <div className="p-3 rounded-xl bg-destructive/10 text-destructive font-semibold flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{actionError}</span>
              </div>
            )}
            {actionMsg && (
              <div className="p-3 rounded-xl bg-success/10 text-success font-semibold flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{actionMsg}</span>
              </div>
            )}

            <div className="p-3 rounded-xl bg-muted/40 border border-border flex flex-wrap items-center justify-between gap-2">
              <div className="space-y-0.5">
                <div className="flex items-center gap-2">
                  <Badge variant={STATUS_BADGE[detail.status] || "secondary"}>{detail.status}</Badge>
                  <span className="text-muted-foreground">
                    Received {detail.physicallyReceivedUnits}/{detail.expectedTotalUnits} · Posted {detail.inventoryPostedUnits}
                  </span>
                </div>
              </div>
              <div className="flex gap-2">
                {detail.status === "DRAFT" && (
                  <Button size="sm" variant="primary" disabled={actionBusy} onClick={() => handleTransition("IN_TRANSIT")}>
                    Mark In Transit
                  </Button>
                )}
                {(detail.status === "DRAFT" || detail.status === "IN_TRANSIT") && detail.physicallyReceivedUnits === 0 && (
                  <Button size="sm" variant="outline" disabled={actionBusy} onClick={() => handleTransition("CANCELLED")}>
                    Cancel
                  </Button>
                )}
              </div>
            </div>

            {/* Shipment Items & PO Price Approval */}
            <div className="space-y-2">
              <h4 className="font-bold text-foreground">Shipment Lines</h4>
              {(detail.items || []).map((item) => (
                <div key={item.id} className="p-3 rounded-xl border border-border space-y-2">
                  <div className="flex items-center justify-between">
                    <div>
                      <div className="font-bold text-foreground">
                        #{item.lineNumber} · {item.product?.name || item.productId}
                      </div>
                      <div className="text-muted-foreground">
                        Expected: {item.expectedUnits} · Received: {item.physicallyReceivedUnits} · Posted: {item.inventoryPostedUnits}
                        {item.agreedPoUnitCostPesewas !== null
                          ? ` · PO Cost: ${formatCurrency(Number(item.agreedPoUnitCostPesewas) / 100)}`
                          : " · Missing PO Cost"}
                      </div>
                    </div>
                    <Badge variant={item.valuationStatus === "MISSING_PO_PRICE" ? "warning" : "success"}>
                      {item.valuationStatus}
                    </Badge>
                  </div>
                  {item.valuationStatus === "MISSING_PO_PRICE" && (
                    <div className="pt-2 border-t border-border flex flex-wrap gap-2 items-end">
                      <div className="w-36">
                        <Input
                          label="PO Cost (GHS)"
                          value={poPriceByItem[item.id]?.cost || ""}
                          onChange={(e) =>
                            setPoPriceByItem({
                              ...poPriceByItem,
                              [item.id]: {
                                cost: e.target.value,
                                reason: poPriceByItem[item.id]?.reason || "",
                              },
                            })
                          }
                        />
                      </div>
                      <div className="flex-1 min-w-[160px]">
                        <Input
                          label="Approval Reason"
                          value={poPriceByItem[item.id]?.reason || ""}
                          onChange={(e) =>
                            setPoPriceByItem({
                              ...poPriceByItem,
                              [item.id]: {
                                cost: poPriceByItem[item.id]?.cost || "",
                                reason: e.target.value,
                              },
                            })
                          }
                        />
                      </div>
                      <Button size="sm" variant="primary" disabled={actionBusy} onClick={() => handleApprovePoPrice(item.id)}>
                        Approve Price
                      </Button>
                    </div>
                  )}
                </div>
              ))}
            </div>

            {/* Record Physical Receipt Form */}
            {(detail.status === "IN_TRANSIT" || detail.status === "PARTIALLY_RECEIVED") && (
              <form onSubmit={handleRecordReceipt} className="p-3 rounded-xl border border-border bg-muted/20 space-y-3">
                <div className="font-bold text-foreground flex items-center gap-1.5">
                  <PackageCheck className="w-4 h-4 text-primary" />
                  <span>Record Physical Receipt</span>
                </div>
                <Input
                  label="Receipt Number"
                  value={receiptNumber}
                  onChange={(e) => setReceiptNumber(e.target.value)}
                  required
                />
                <div className="space-y-2">
                  {(detail.items || []).map((item) => (
                    <div key={item.id} className="grid grid-cols-12 gap-2 items-center">
                      <div className="col-span-6 truncate font-medium">
                        #{item.lineNumber} {item.product?.name || item.productId}
                      </div>
                      <div className="col-span-3">
                        <Input
                          label="Accepted"
                          type="number"
                          min="0"
                          value={receiptQtyByItem[item.id]?.accepted || "0"}
                          onChange={(e) =>
                            setReceiptQtyByItem({
                              ...receiptQtyByItem,
                              [item.id]: {
                                accepted: e.target.value,
                                rejected: receiptQtyByItem[item.id]?.rejected || "0",
                              },
                            })
                          }
                        />
                      </div>
                      <div className="col-span-3">
                        <Input
                          label="Rejected"
                          type="number"
                          min="0"
                          value={receiptQtyByItem[item.id]?.rejected || "0"}
                          onChange={(e) =>
                            setReceiptQtyByItem({
                              ...receiptQtyByItem,
                              [item.id]: {
                                accepted: receiptQtyByItem[item.id]?.accepted || "0",
                                rejected: e.target.value,
                              },
                            })
                          }
                        />
                      </div>
                    </div>
                  ))}
                </div>
                <Button type="submit" variant="primary" size="sm" isLoading={actionBusy} className="w-full font-bold">
                  Record Physical Receipt
                </Button>
              </form>
            )}

            {/* Existing Receipts */}
            <div className="space-y-2">
              <h4 className="font-bold text-foreground">Physical Receipts ({detail.receipts?.length || 0})</h4>
              {(detail.receipts || []).length === 0 ? (
                <p className="text-muted-foreground italic">No receipts recorded yet.</p>
              ) : (
                (detail.receipts || []).map((r) => (
                  <div key={r.id} className="p-3 rounded-xl border border-border flex items-center justify-between gap-2">
                    <div>
                      <div className="font-bold text-foreground">{r.receiptNumber}</div>
                      <div className="text-muted-foreground">
                        {new Date(r.receiptDate).toLocaleString()} · Lines: {r.items?.length || 0}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge variant={r.status === "POSTED" ? "success" : "warning"}>{r.status}</Badge>
                      {r.status !== "POSTED" && r.status !== "REVERSED" && (
                        <Button size="sm" variant="primary" disabled={actionBusy} onClick={() => handlePostReceipt(r.id)}>
                          Post Stock & GRNI
                        </Button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </Sheet>
    </div>
  );
}
