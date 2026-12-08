"use client";

import { useState, useEffect, useCallback } from "react";
import { formatCurrency } from "@/lib/utils";
import {
  Button,
  Input,
  Select,
  Sheet,
  Card,
  MetricCard,
  Badge,
  Pagination,
  usePagination,
} from "@/components/ui";
import {
  Scale,
  AlertTriangle,
  CheckCircle2,
  Tag,
  Layers,
  RotateCcw,
} from "lucide-react";

interface RegisterEntry {
  invoiceId: string;
  invoiceNumber: string;
  invoiceStatus: string;
  invoiceLineId: string;
  lineNumber: number;
  lineType: string;
  postingStatus: string;
  supplierName: string | null;
  category: string | null;
  classificationStatus: string | null;
  eligibleForCapitalization: boolean;
  targetShipmentId: string | null;
  targetShipmentNumber: string | null;
  originalAmountPesewas: number;
  postedAmountPesewas: number;
  grossAllocatedPesewas: number;
  reversedAllocatedPesewas: number;
  netAllocatedPesewas: number;
  outstanding1390Pesewas: number;
  receiptCapPesewas: number;
  remainingAllocatablePesewas: number;
  receiptProgress: { acceptedUnits: number; expectedTotalUnits: number };
  allocationCount: number;
  reversalCount: number;
  reconciliationStatus: string;
  reconciliationExceptions: string[];
}

interface RegisterSummary {
  totalOriginalPesewas: number;
  totalPosted1390Pesewas: number;
  totalGrossAllocatedPesewas: number;
  totalReversedPesewas: number;
  totalNetAllocatedPesewas: number;
  totalOutstanding1390Pesewas: number;
  exceptionCount: number;
}

interface ShipmentOption {
  id: string;
  shipmentNumber: string;
  status: string;
}

const RECON_BADGE: Record<string, "success" | "warning" | "info" | "destructive"> = {
  RECONCILED: "success",
  OUTSTANDING_CLEARING: "info",
  BLOCKED_OR_MANUAL_REVIEW: "warning",
  RECONCILIATION_EXCEPTION: "destructive",
};

const LANDED_COST_CATEGORIES = [
  "FREIGHT_INTL",
  "INBOUND_WAREHOUSE_TRANSPORT",
  "IMPORT_CUSTOMS_DUTY",
  "CUSTOMS_BROKERAGE_CLEARANCE",
  "PORT_TERMINAL_HANDLING",
  "CARGO_INSURANCE",
  "MANDATORY_IMPORT_INSPECTION",
  "IMPORT_VAT",
  "DEMURRAGE_PENALTY_STORAGE",
  "WAREHOUSE_RENT_UTILITIES",
  "CUSTOMER_DELIVERY",
  "MARKETING_PROMO",
  "RETAIL_PACKAGING",
  "GENERAL_OPEX",
  "UNCLASSIFIED",
];

function fmtPesewas(pesewas: number) {
  return formatCurrency((Number(pesewas) || 0) / 100);
}

export default function LandedCostPage() {
  const [entries, setEntries] = useState<RegisterEntry[]>([]);
  const entriesPg = usePagination(entries, 10);
  const [summary, setSummary] = useState<RegisterSummary | null>(null);
  const [shipments, setShipments] = useState<ShipmentOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [reconFilter, setReconFilter] = useState("");
  const [onlyOutstanding, setOnlyOutstanding] = useState(false);

  // Classify Sheet
  const [classifyEntry, setClassifyEntry] = useState<RegisterEntry | null>(null);
  const [clsShipmentId, setClsShipmentId] = useState("");
  const [clsCategory, setClsCategory] = useState("FREIGHT_INTL");
  const [clsRationale, setClsRationale] = useState("");
  const [busy, setBusy] = useState(false);

  // Allocate Sheet
  const [allocEntry, setAllocEntry] = useState<RegisterEntry | null>(null);
  const [allocAmountGhs, setAllocAmountGhs] = useState("");

  // Reverse / Correct Sheet
  const [revMode, setRevMode] = useState<"reverse" | "correct" | null>(null);
  const [revAllocationId, setRevAllocationId] = useState("");
  const [revReason, setRevReason] = useState("");
  const [revInvoiceAllocations, setRevInvoiceAllocations] = useState<Array<{ id: string; amountPesewas: number; status: string }>>([]);

  const loadRegister = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (reconFilter) params.set("reconciliationStatus", reconFilter);
      if (onlyOutstanding) params.set("hasOutstandingClearing", "true");
      const [regRes, shpRes] = await Promise.all([
        fetch(`/api/landed-cost/register?${params.toString()}`),
        fetch("/api/shipments"),
      ]);
      const [regJson, shpJson] = await Promise.all([regRes.json(), shpRes.json()]);
      if (!regRes.ok || !regJson.success) {
        setError(regJson.error || "Failed to load landed-cost register (OWNER access required)");
      } else {
        setEntries(regJson.data?.entries || []);
        setSummary(regJson.data?.summary || null);
      }
      if (shpJson.success) setShipments(shpJson.data || []);
    } catch (err: any) {
      setError(err.message || "Network error");
    } finally {
      setLoading(false);
    }
  }, [reconFilter, onlyOutstanding]);

  useEffect(() => {
    loadRegister();
  }, [loadRegister]);

  const handleClassify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!classifyEntry) return;
    setBusy(true);
    setError(null);
    setMsg(null);
    try {
      const res = await fetch("/api/landed-cost/classify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          invoiceLineId: classifyEntry.invoiceLineId,
          targetShipmentId: clsShipmentId,
          category: clsCategory,
          rationale: clsRationale.trim() || null,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setError(json.error || "Classification failed");
      } else {
        setMsg("Landed-cost line classified.");
        setClassifyEntry(null);
        await loadRegister();
      }
    } catch (err: any) {
      setError(err.message || "Network error");
    } finally {
      setBusy(false);
    }
  };

  const handleAllocate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!allocEntry) return;
    setBusy(true);
    setError(null);
    setMsg(null);
    try {
      const requestedPesewas = allocAmountGhs.trim()
        ? String(Math.round(Number(allocAmountGhs) * 100))
        : null;
      const res = await fetch("/api/landed-cost/allocate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          invoiceLineId: allocEntry.invoiceLineId,
          idempotencyKey: `ui_alloc_${allocEntry.invoiceLineId}_${Date.now()}`,
          requestedAmountPesewas: requestedPesewas,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setError(json.error || "Allocation failed");
      } else {
        setMsg("Landed cost allocated to Inventory (DR 1310 / CR 1390).");
        setAllocEntry(null);
        await loadRegister();
      }
    } catch (err: any) {
      setError(err.message || "Network error");
    } finally {
      setBusy(false);
    }
  };

  const openReverseOrCorrect = async (entry: RegisterEntry, mode: "reverse" | "correct") => {
    setError(null);
    setRevMode(mode);
    setRevAllocationId("");
    setRevReason("");
    try {
      const res = await fetch(`/api/supplier-invoices?supplierId=`);
      const json = await res.json();
      const inv = (json.data || []).find((i: any) => i.id === entry.invoiceId);
      const line = inv?.lines?.find((l: any) => l.id === entry.invoiceLineId);
      const activeAllocs = (line?.landedCostAllocations || [])
        .filter((a: any) => a.status === "ALLOCATED" && !a.reversal)
        .map((a: any) => ({
          id: a.id,
          amountPesewas: Number(a.allocatedAmountPesewas || 0),
          status: a.status,
        }));
      setRevInvoiceAllocations(activeAllocs);
      if (activeAllocs[0]) setRevAllocationId(activeAllocs[0].id);
    } catch {
      setRevInvoiceAllocations([]);
    }
  };

  const handleSubmitRevOrCorrect = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!revMode || !revAllocationId) return;
    setBusy(true);
    setError(null);
    setMsg(null);
    try {
      const isCorrect = revMode === "correct";
      const url = isCorrect ? "/api/landed-cost/correct" : "/api/landed-cost/reverse";
      const payload = isCorrect
        ? {
            sourceAllocationId: revAllocationId,
            reason: revReason.trim(),
            idempotencyKey: `ui_corr_${revAllocationId}_${Date.now()}`,
          }
        : {
            allocationId: revAllocationId,
            reason: revReason.trim(),
            idempotencyKey: `ui_rev_${revAllocationId}_${Date.now()}`,
          };
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setError(json.error || `Failed to ${revMode} allocation`);
      } else {
        setMsg(isCorrect ? "Atomic correction posted." : "Allocation reversed (DR 1390 / CR 1310).");
        setRevMode(null);
        await loadRegister();
      }
    } catch (err: any) {
      setError(err.message || "Network error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-foreground flex items-center gap-2">
            <Scale className="w-6 h-6 text-primary" />
            <span>Landed-Cost Clearing Register (1390)</span>
          </h1>
          <p className="text-xs text-muted-foreground mt-0.5">
            Classify freight & customs, allocate against posted shipment receipts, and reconcile account 1390
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Select
            value={reconFilter}
            onChange={(e) => setReconFilter(e.target.value)}
            options={[
              { value: "", label: "All Reconciliation Statuses" },
              { value: "OUTSTANDING_CLEARING", label: "OUTSTANDING_CLEARING" },
              { value: "RECONCILED", label: "RECONCILED" },
              { value: "BLOCKED_OR_MANUAL_REVIEW", label: "BLOCKED_OR_MANUAL_REVIEW" },
              { value: "RECONCILIATION_EXCEPTION", label: "RECONCILIATION_EXCEPTION" },
            ]}
            className="w-56"
          />
          <Button
            size="sm"
            variant={onlyOutstanding ? "primary" : "outline"}
            onClick={() => setOnlyOutstanding(!onlyOutstanding)}
          >
            Outstanding Only
          </Button>
        </div>
      </div>

      {summary && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <MetricCard
            variant="hero"
            label="Posted to 1390"
            value={fmtPesewas(summary.totalPosted1390Pesewas)}
            description="Gross clearing debits"
            icon={Scale}
          />
          <MetricCard
            label="Net Capitalized (1310)"
            value={fmtPesewas(summary.totalNetAllocatedPesewas)}
            description="Allocated to inventory"
            icon={CheckCircle2}
          />
          <MetricCard
            label="Outstanding Clearing (1390)"
            value={fmtPesewas(summary.totalOutstanding1390Pesewas)}
            description="Pending capitalization"
            icon={Layers}
          />
          <MetricCard
            label="Exceptions"
            value={summary.exceptionCount}
            description="Requires review"
            icon={AlertTriangle}
            variant={summary.exceptionCount > 0 ? "amber" : "default"}
          />
        </div>
      )}

      {error && (
        <div className="p-3 rounded-xl bg-destructive/10 text-destructive text-xs font-semibold flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {msg && (
        <div className="p-3 rounded-xl bg-success/10 text-success text-xs font-semibold flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{msg}</span>
        </div>
      )}

      {loading ? (
        <Card className="p-8 text-center text-xs text-muted-foreground">Loading landed-cost clearing register...</Card>
      ) : entries.length === 0 ? (
        <Card className="p-10 text-center text-xs text-muted-foreground">
          No landed-cost lines found matching filters. Create & post a supplier invoice with a `LANDED_COST` (1390) line first.
        </Card>
      ) : (
        <div className="space-y-3">
          {entriesPg.paginatedItems.map((entry) => (
            <Card key={entry.invoiceLineId} className="p-4 space-y-2.5 text-xs">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-semibold text-sm text-foreground">
                      {entry.invoiceNumber} · Line #{entry.lineNumber}
                    </span>
                    <Badge variant={RECON_BADGE[entry.reconciliationStatus] || "info"}>
                      {entry.reconciliationStatus}
                    </Badge>
                    {entry.classificationStatus && (
                      <Badge variant="outline">{entry.classificationStatus}</Badge>
                    )}
                  </div>
                  <div className="text-muted-foreground mt-0.5">
                    {entry.supplierName || "Supplier"} · Category:{" "}
                    <span className="font-semibold text-foreground">{entry.category || "UNCLASSIFIED"}</span>
                    {" · Shipment: "}
                    <span className="font-semibold text-foreground">{entry.targetShipmentNumber || "Unlinked"}</span>
                    {` (${entry.receiptProgress.acceptedUnits}/${entry.receiptProgress.expectedTotalUnits} units)`}
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setClassifyEntry(entry);
                      setClsShipmentId(entry.targetShipmentId || "");
                      setClsCategory(entry.category || "FREIGHT_INTL");
                      setClsRationale("");
                    }}
                  >
                    <Tag className="w-3.5 h-3.5 mr-1" />
                    Classify
                  </Button>
                  {entry.eligibleForCapitalization && entry.remainingAllocatablePesewas > 0 && (
                    <Button
                      size="sm"
                      variant="primary"
                      onClick={() => {
                        setAllocEntry(entry);
                        setAllocAmountGhs((entry.remainingAllocatablePesewas / 100).toFixed(2));
                      }}
                    >
                      <Layers className="w-3.5 h-3.5 mr-1" />
                      Allocate
                    </Button>
                  )}
                  {entry.netAllocatedPesewas > 0 && (
                    <>
                      <Button size="sm" variant="outline" onClick={() => openReverseOrCorrect(entry, "reverse")}>
                        <RotateCcw className="w-3.5 h-3.5 mr-1" />
                        Reverse
                      </Button>
                      <Button size="sm" variant="outline" onClick={() => openReverseOrCorrect(entry, "correct")}>
                        Correct
                      </Button>
                    </>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 pt-2 border-t border-border">
                <div>
                  <span className="text-muted-foreground">Posted 1390: </span>
                  <span className="font-bold">{fmtPesewas(entry.postedAmountPesewas)}</span>
                </div>
                <div>
                  <span className="text-muted-foreground">Cap(K): </span>
                  <span className="font-bold">{fmtPesewas(entry.receiptCapPesewas)}</span>
                </div>
                <div>
                  <span className="text-muted-foreground">Net Allocated: </span>
                  <span className="font-bold">{fmtPesewas(entry.netAllocatedPesewas)}</span>
                </div>
                <div>
                  <span className="text-muted-foreground">Avail Cap: </span>
                  <span className="font-bold">{fmtPesewas(entry.remainingAllocatablePesewas)}</span>
                </div>
                <div>
                  <span className="text-muted-foreground">Outstanding 1390: </span>
                  <span className="font-bold">{fmtPesewas(entry.outstanding1390Pesewas)}</span>
                </div>
              </div>
              {entry.reconciliationExceptions.length > 0 && (
                <div className="text-destructive font-semibold">
                  Exceptions: {entry.reconciliationExceptions.join(", ")}
                </div>
              )}
            </Card>
          ))}
          <Pagination
            page={entriesPg.page}
            pageSize={entriesPg.pageSize}
            totalItems={entriesPg.totalItems}
            onPageChange={entriesPg.setPage}
            onPageSizeChange={entriesPg.setPageSize}
            itemLabel="clearing entries"
          />
        </div>
      )}

      {/* CLASSIFY SHEET */}
      <Sheet
        isOpen={!!classifyEntry}
        onClose={() => setClassifyEntry(null)}
        title="Classify Landed-Cost Invoice Line"
        description={classifyEntry ? `${classifyEntry.invoiceNumber} Line #${classifyEntry.lineNumber}` : ""}
      >
        <form onSubmit={handleClassify} className="space-y-4 pt-2">
          <Select
            label="Target Shipment (1:1 Scope)"
            value={clsShipmentId}
            onChange={(e) => setClsShipmentId(e.target.value)}
            required
            options={[
              { value: "", label: "-- Select Shipment --" },
              ...shipments.map((s) => ({ value: s.id, label: `${s.shipmentNumber} (${s.status})` })),
            ]}
          />
          <Select
            label="Landed-Cost Category"
            value={clsCategory}
            onChange={(e) => setClsCategory(e.target.value)}
            required
            options={LANDED_COST_CATEGORIES.map((c) => ({ value: c, label: c }))}
          />
          <Input
            label="Classification Rationale"
            value={clsRationale}
            onChange={(e) => setClsRationale(e.target.value)}
            placeholder="Optional classification note"
          />
          <div className="flex gap-3">
            <Button type="button" variant="outline" className="flex-1" onClick={() => setClassifyEntry(null)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" className="flex-1 font-bold" isLoading={busy}>
              Save Classification
            </Button>
          </div>
        </form>
      </Sheet>

      {/* ALLOCATE SHEET */}
      <Sheet
        isOpen={!!allocEntry}
        onClose={() => setAllocEntry(null)}
        title="Allocate Landed Cost to Inventory (1310)"
        description={
          allocEntry
            ? `Remaining receipt-capped allocatable: ${fmtPesewas(allocEntry.remainingAllocatablePesewas)}`
            : ""
        }
      >
        <form onSubmit={handleAllocate} className="space-y-4 pt-2">
          <Input
            label="Allocation Wave Amount (GHS)"
            type="number"
            step="0.01"
            min="0.01"
            value={allocAmountGhs}
            onChange={(e) => setAllocAmountGhs(e.target.value)}
            required
          />
          <div className="flex gap-3">
            <Button type="button" variant="outline" className="flex-1" onClick={() => setAllocEntry(null)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" className="flex-1 font-bold" isLoading={busy}>
              Allocate & Capitalize
            </Button>
          </div>
        </form>
      </Sheet>

      {/* REVERSE / CORRECT SHEET */}
      <Sheet
        isOpen={!!revMode}
        onClose={() => setRevMode(null)}
        title={revMode === "correct" ? "Atomic Reverse & Reallocate Correction" : "Reverse Landed-Cost Allocation"}
        description="Only allocations on unsold batches (zero FIFO consumption) can be reversed"
      >
        <form onSubmit={handleSubmitRevOrCorrect} className="space-y-4 pt-2">
          <Select
            label="Allocation Record"
            value={revAllocationId}
            onChange={(e) => setRevAllocationId(e.target.value)}
            required
            options={
              revInvoiceAllocations.length === 0
                ? [{ value: "", label: "No active allocations found" }]
                : revInvoiceAllocations.map((a) => ({
                    value: a.id,
                    label: `${a.id.slice(-8)} (${fmtPesewas(a.amountPesewas)})`,
                  }))
            }
          />
          <Input
            label="Audit Reason"
            value={revReason}
            onChange={(e) => setRevReason(e.target.value)}
            placeholder="Reason for reversal / correction"
            required
          />
          <div className="flex gap-3">
            <Button type="button" variant="outline" className="flex-1" onClick={() => setRevMode(null)}>
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              className="flex-1 font-bold"
              isLoading={busy}
              disabled={!revAllocationId}
            >
              Confirm {revMode === "correct" ? "Correction" : "Reversal"}
            </Button>
          </div>
        </form>
      </Sheet>
    </div>
  );
}
