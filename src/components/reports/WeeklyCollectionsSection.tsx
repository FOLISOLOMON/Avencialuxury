"use client";

import { useState, useEffect, useCallback, useMemo } from "react";
import { formatCurrency } from "@/lib/utils";
import {
  Button,
  Card,
  Badge,
  Money,
  DateRangeBar,
  QuickDateRange,
  DateRangePreset,
  Sheet,
  Input,
  Select,
} from "@/components/ui";
import {
  Landmark,
  Plus,
  RefreshCw,
  Calendar,
  CheckCircle2,
  Clock,
  Receipt,
  Smartphone,
  Banknote,
  AlertCircle,
  HelpCircle,
  Layers,
  Download,
  X,
} from "lucide-react";
import {
  BatchCollectionSummary,
  CollectionsReportResult,
  UNASSIGNED_BATCH_KEY,
} from "@/lib/calculations/collections";

const COLLECTIONS_PRESETS: DateRangePreset[] = [
  { id: "THIS_WEEK", label: "This Week" },
  { id: "LAST_WEEK", label: "Last Week" },
  { id: "THIS_MONTH", label: "This Month" },
  { id: "CUSTOM", label: "Custom Range" },
];

type BatchFilterTab = "ALL" | "AWAITING" | "RECONCILED";

function escapeCsvCell(value: unknown): string {
  const str = String(value ?? "");
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function downloadCsvFile(filename: string, headers: string[], rows: Array<Array<unknown>>) {
  const csvContent = [
    headers.map(escapeCsvCell).join(","),
    ...rows.map((r) => r.map(escapeCsvCell).join(",")),
  ].join("\r\n");

  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.setAttribute("download", filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function WeeklyCollectionsSection() {
  const [dateRange, setDateRange] = useState<QuickDateRange>("THIS_WEEK");
  const [customStart, setCustomStart] = useState("");
  const [customEnd, setCustomEnd] = useState("");
  const [selectedBatchFilter, setSelectedBatchFilter] = useState<string>("ALL");
  const [batchTab, setBatchTab] = useState<BatchFilterTab>("ALL");

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<CollectionsReportResult | null>(null);

  // Deposit modal state (one batch at a time)
  const [isDepositModalOpen, setIsDepositModalOpen] = useState(false);
  const [depositBatchKey, setDepositBatchKey] = useState<string>("");
  const [depositAmount, setDepositAmount] = useState("");
  const [depositDate, setDepositDate] = useState(() => {
    const today = new Date();
    return today.toISOString().split("T")[0];
  });
  const [depositReference, setDepositReference] = useState("");
  const [depositNotes, setDepositNotes] = useState("");
  const [isSubmittingDeposit, setIsSubmittingDeposit] = useState(false);
  const [depositError, setDepositError] = useState<string | null>(null);
  const [depositSuccessMsg, setDepositSuccessMsg] = useState<string | null>(null);

  const fetchCollectionsData = useCallback(async () => {
    setLoading(true);
    setError(null);

    try {
      const params = new URLSearchParams();
      if (dateRange === "CUSTOM") {
        if (customStart) params.append("startDate", customStart);
        if (customEnd) params.append("endDate", customEnd);
      } else {
        params.append("quickRange", dateRange);
      }
      if (selectedBatchFilter && selectedBatchFilter !== "ALL") {
        params.append("batchId", selectedBatchFilter);
      }

      const res = await fetch(`/api/reports/collections?${params.toString()}`);
      const json = await res.json();

      if (!res.ok || !json.success) {
        throw new Error(json.error || "Failed to load collections report.");
      }

      setReport(json.data);
    } catch (err: any) {
      setError(err.message || "Failed to retrieve collections data.");
    } finally {
      setLoading(false);
    }
  }, [dateRange, customStart, customEnd, selectedBatchFilter]);

  useEffect(() => {
    fetchCollectionsData();
  }, [fetchCollectionsData]);

  const batchList = useMemo(() => report?.batchBreakdown || [], [report?.batchBreakdown]);

  const selectedBatchSummary: BatchCollectionSummary | null = useMemo(() => {
    if (!depositBatchKey) return null;
    return batchList.find((b) => b.batchKey === depositBatchKey) || null;
  }, [batchList, depositBatchKey]);

  const activeScopeBatch: BatchCollectionSummary | null = useMemo(() => {
    if (selectedBatchFilter === "ALL") return null;
    return batchList.find((b) => b.batchKey === selectedBatchFilter) || null;
  }, [batchList, selectedBatchFilter]);

  const filteredBatchRows = useMemo(() => {
    if (batchTab === "AWAITING") {
      return batchList.filter((b) => b.allTimeAwaitingDeposit > 0);
    }
    if (batchTab === "RECONCILED") {
      return batchList.filter((b) => b.reconciliationStatus === "RECONCILED");
    }
    return batchList;
  }, [batchList, batchTab]);

  const batchTotals = useMemo(() => {
    return batchList.reduce(
      (acc, b) => ({
        totalInvestment: Math.round((acc.totalInvestment + b.totalInvestment) * 100) / 100,
        periodCollected: Math.round((acc.periodCollected + b.periodCollected) * 100) / 100,
        allTimeCollected: Math.round((acc.allTimeCollected + b.allTimeCollected) * 100) / 100,
        allTimeDeposited: Math.round((acc.allTimeDeposited + b.allTimeDeposited) * 100) / 100,
        allTimeAwaitingDeposit:
          Math.round((acc.allTimeAwaitingDeposit + b.allTimeAwaitingDeposit) * 100) / 100,
        outstandingDebt: Math.round((acc.outstandingDebt + b.outstandingDebt) * 100) / 100,
      }),
      {
        totalInvestment: 0,
        periodCollected: 0,
        allTimeCollected: 0,
        allTimeDeposited: 0,
        allTimeAwaitingDeposit: 0,
        outstandingDebt: 0,
      }
    );
  }, [batchList]);

  const openDepositModalForBatch = (preferredBatchKey?: string) => {
    setDepositError(null);
    let initialKey = preferredBatchKey || "";
    if (!initialKey && selectedBatchFilter !== "ALL") {
      initialKey = selectedBatchFilter;
    }
    if (!initialKey || !batchList.some((b) => b.batchKey === initialKey)) {
      const firstAwaiting = batchList.find((b) => b.allTimeAwaitingDeposit > 0);
      initialKey = firstAwaiting?.batchKey || batchList[0]?.batchKey || "";
    }
    setDepositBatchKey(initialKey);
    setDepositAmount("");
    setIsDepositModalOpen(true);
  };

  // Eligible deposit pool: strictly scoped to the selected batch when batches exist
  const selectedBatchPool =
    batchList.length > 0
      ? selectedBatchSummary?.allTimeAwaitingDeposit ?? 0
      : report?.metrics.allTimeUnallocatedPool ?? 0;

  // Handle deposit submission
  const handleRecordDeposit = async (e: React.FormEvent) => {
    e.preventDefault();
    setDepositError(null);
    setDepositSuccessMsg(null);

    if (batchList.length > 0 && !depositBatchKey) {
      setDepositError("Please select the batch for this bank deposit.");
      return;
    }

    const amountNum = parseFloat(depositAmount);
    if (isNaN(amountNum) || amountNum <= 0) {
      setDepositError("Please enter a valid deposit amount greater than GH₵0.00.");
      return;
    }

    if (amountNum > selectedBatchPool) {
      const targetName = selectedBatchSummary
        ? selectedBatchSummary.batchKey === UNASSIGNED_BATCH_KEY
          ? "General / Unassigned"
          : `Batch #${selectedBatchSummary.batchReference}`
        : "eligible collections";
      setDepositError(
        `Deposit amount (GH₵${amountNum.toFixed(
          2
        )}) cannot exceed ${targetName}'s awaiting deposit balance of GH₵${selectedBatchPool.toFixed(2)}.`
      );
      return;
    }

    setIsSubmittingDeposit(true);

    try {
      const idempotencyKey = `DEP_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;

      const res = await fetch("/api/deposits", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          batchId: depositBatchKey || undefined,
          amount: amountNum,
          depositDate: depositDate || new Date().toISOString(),
          reference: depositReference.trim() || undefined,
          notes: depositNotes.trim() || undefined,
          idempotencyKey,
        }),
      });

      const json = await res.json();

      if (!res.ok || !json.success) {
        throw new Error(json.error || "Failed to record bank deposit.");
      }

      const batchLabel = selectedBatchSummary
        ? selectedBatchSummary.batchKey === UNASSIGNED_BATCH_KEY
          ? "General / Unassigned"
          : `Batch #${selectedBatchSummary.batchReference}`
        : "collections";

      setDepositSuccessMsg(
        `Bank deposit of GH₵${amountNum.toFixed(2)} recorded for ${batchLabel}.`
      );
      setDepositAmount("");
      setDepositReference("");
      setDepositNotes("");
      setIsDepositModalOpen(false);

      await fetchCollectionsData();
    } catch (err: any) {
      setDepositError(err.message || "An unexpected error occurred while recording the deposit.");
    } finally {
      setIsSubmittingDeposit(false);
    }
  };

  const handleExportBatchCsv = () => {
    if (!batchList.length) return;
    const todayStr = new Date().toISOString().split("T")[0];
    downloadCsvFile(
      `avencia-batch-collections-${todayStr}.csv`,
      [
        "Batch Reference",
        "Status",
        "Purchase Date",
        "Total Investment (GHS)",
        "Period Collected (GHS)",
        "All-Time Collected (GHS)",
        "All-Time Deposited (GHS)",
        "Awaiting Deposit (GHS)",
        "Outstanding Debt (GHS)",
        "Investment Recovered (GHS)",
        "Recovery (%)",
        "Reconciliation Status",
      ],
      batchList.map((b) => [
        b.batchReference,
        b.batchStatus,
        b.purchaseDate ? new Date(b.purchaseDate).toISOString().split("T")[0] : "",
        b.totalInvestment.toFixed(2),
        b.periodCollected.toFixed(2),
        b.allTimeCollected.toFixed(2),
        b.allTimeDeposited.toFixed(2),
        b.allTimeAwaitingDeposit.toFixed(2),
        b.outstandingDebt.toFixed(2),
        b.investmentRecoveredAmount.toFixed(2),
        b.investmentRecoveryPct.toFixed(1),
        b.reconciliationStatus,
      ])
    );
  };

  const handleExportDepositsCsv = () => {
    if (!report?.depositHistory.length) return;
    const todayStr = new Date().toISOString().split("T")[0];
    downloadCsvFile(
      `avencia-bank-deposits-${todayStr}.csv`,
      [
        "Deposit Date",
        "Batch",
        "Amount (GHS)",
        "Bank Slip / Reference",
        "Notes",
        "Recorded By",
      ],
      report.depositHistory.map((d) => [
        new Date(d.depositDate).toISOString().split("T")[0],
        d.batchReference || "General (Pre-Batch)",
        d.amount.toFixed(2),
        d.reference || "",
        d.notes || "",
        d.createdByName || "Owner",
      ])
    );
  };

  const renderStatusBadge = (b: BatchCollectionSummary) => {
    if (b.reconciliationStatus === "AWAITING_DEPOSIT") {
      return (
        <Badge variant="warning" className="text-[10px] whitespace-nowrap">
          {b.batchStatus === "COMPLETED" ? "Sold Out • Awaiting Deposit" : "Awaiting Deposit"}
        </Badge>
      );
    }
    if (b.reconciliationStatus === "OPEN_DEBT") {
      return (
        <Badge variant="outline" className="text-[10px] text-amber-600 border-amber-500/30 whitespace-nowrap">
          Open Customer Debt
        </Badge>
      );
    }
    if (b.reconciliationStatus === "RECONCILED") {
      return (
        <Badge variant="outline" className="text-[10px] text-emerald-600 border-emerald-500/30 whitespace-nowrap">
          Reconciled
        </Badge>
      );
    }
    return (
      <Badge variant="outline" className="text-[10px] text-muted-foreground whitespace-nowrap">
        No Sales Yet
      </Badge>
    );
  };

  return (
    <div className="space-y-6">
      {/* Action Header & Date Filter Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-foreground flex items-center gap-2">
            <Landmark className="w-5 h-5 text-primary" />
            Weekly Collections & Bank Deposits
          </h2>
          <p className="text-xs text-muted-foreground mt-0.5">
            Track customer collections, allocate bank deposits per batch, and reconcile batch investments
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => fetchCollectionsData()}
            disabled={loading}
            className="gap-1.5 text-xs font-semibold"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </Button>

          <Button
            variant="primary"
            size="sm"
            onClick={() => openDepositModalForBatch()}
            className="gap-1.5 text-xs font-bold"
          >
            <Plus className="w-4 h-4" />
            Record Bank Deposit
          </Button>
        </div>
      </div>

      {depositSuccessMsg && (
        <div className="p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/20 text-emerald-600 dark:text-emerald-400 text-xs flex items-center justify-between">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{depositSuccessMsg}</span>
          </div>
          <button
            onClick={() => setDepositSuccessMsg(null)}
            className="text-xs font-medium underline hover:text-emerald-300"
          >
            Dismiss
          </button>
        </div>
      )}

      {error && (
        <div className="p-4 rounded-lg bg-destructive/10 border border-destructive/20 text-destructive text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Date Range & Batch Scope Selector */}
      <Card className="p-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <DateRangeBar
            value={dateRange}
            onChange={setDateRange}
            startDate={customStart}
            endDate={customEnd}
            onCustomDateChange={(start, end) => {
              setCustomStart(start);
              setCustomEnd(end);
            }}
            presets={COLLECTIONS_PRESETS}
          />

          <div className="flex items-center gap-2 min-w-0 sm:min-w-[260px]">
            <Layers className="w-4 h-4 text-muted-foreground shrink-0" />
            <Select
              aria-label="Filter collections by batch"
              value={selectedBatchFilter}
              onChange={(e) => setSelectedBatchFilter(e.target.value)}
              className="h-9 min-h-[36px] text-xs"
            >
              <option value="ALL">All Batches (Combined View)</option>
              {batchList.map((b) => (
                <option key={b.batchKey} value={b.batchKey}>
                  {b.batchKey === UNASSIGNED_BATCH_KEY
                    ? `General / Unassigned (${formatCurrency(b.allTimeAwaitingDeposit)} awaiting)`
                    : `${b.batchReference} (${formatCurrency(b.allTimeAwaitingDeposit)} awaiting)`}
                </option>
              ))}
            </Select>
            {selectedBatchFilter !== "ALL" && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setSelectedBatchFilter("ALL")}
                className="h-9 px-2 text-xs shrink-0"
                title="Clear batch filter"
              >
                <X className="w-3.5 h-3.5" />
              </Button>
            )}
          </div>
        </div>

        {activeScopeBatch && (
          <div className="mt-2.5 pt-2.5 border-t border-border/60 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2">
              <Badge variant="outline" className="text-[11px] font-semibold">
                Filtered to {activeScopeBatch.batchReference}
              </Badge>
              <span className="text-muted-foreground">
                Showing daily, weekly, monthly, and deposit records strictly for this batch.
              </span>
            </div>
            <button
              type="button"
              onClick={() => openDepositModalForBatch(activeScopeBatch.batchKey)}
              className="text-primary font-semibold hover:underline"
            >
              Deposit for this batch ({formatCurrency(activeScopeBatch.allTimeAwaitingDeposit)} awaiting)
            </button>
          </div>
        )}
      </Card>

      {/* Primary KPI Metrics */}
      <Card className="p-0 overflow-hidden shadow-xs">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-border">
          {/* 1. Total Collected */}
          <div className="p-4 sm:p-5">
            <span className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider block">
              {activeScopeBatch ? `${activeScopeBatch.batchReference} Collected` : "Total Collected"}
            </span>
            <div className="text-xl sm:text-2xl font-semibold text-foreground mt-1 tracking-tight">
              <Money amount={report?.metrics.totalCollected ?? 0} />
            </div>
            <div className="text-xs text-muted-foreground mt-1.5 flex flex-wrap gap-2 items-center">
              <span className="inline-flex items-center gap-1 text-[11px] bg-muted/40 px-1.5 py-0.5 rounded">
                <Banknote className="w-3 h-3 text-emerald-500" />
                Cash: {formatCurrency(report?.paymentMethodBreakdown.cash ?? 0)}
              </span>
              <span className="inline-flex items-center gap-1 text-[11px] bg-muted/40 px-2 py-0.5 rounded-full">
                <Smartphone className="w-3 h-3 text-foreground" />
                MoMo: {formatCurrency(report?.paymentMethodBreakdown.mobileMoney ?? 0)}
              </span>
            </div>
          </div>

          {/* 2. Total Deposited */}
          <div className="p-4 sm:p-5">
            <span className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider block">
              Total Deposited
            </span>
            <div className="text-xl sm:text-2xl font-semibold text-primary mt-1 tracking-tight">
              <Money
                amount={Math.max(
                  report?.metrics.totalDeposited ?? 0,
                  report?.metrics.periodDepositsMade ?? 0
                )}
              />
            </div>
            <div className="text-xs text-muted-foreground mt-1.5">
              {(report?.metrics.periodDepositsMade ?? 0) > (report?.metrics.totalDeposited ?? 0) ? (
                (report?.metrics.totalDeposited ?? 0) === 0 ? (
                  <span>
                    Deposited this period • Allocated to oldest prior collections (FIFO)
                  </span>
                ) : (
                  <span>
                    {formatCurrency(report?.metrics.totalDeposited ?? 0)} to this period •{" "}
                    {formatCurrency(report?.metrics.allocatedToPriorPeriods ?? 0)} to prior collections
                  </span>
                )
              ) : (report?.metrics.totalDeposited ?? 0) === 0 &&
                (report?.metrics.allTimeDeposited ?? 0) > 0 ? (
                <span>
                  Deposits allocated to this period&apos;s collections (All-time:{" "}
                  {formatCurrency(report?.metrics.allTimeDeposited ?? 0)})
                </span>
              ) : (
                <span>Deposits allocated to this period&apos;s collections</span>
              )}
            </div>
          </div>

          {/* 3. Awaiting Deposit */}
          <div className="p-4 sm:p-5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider block">
                Awaiting Deposit
              </span>
              {(report?.metrics.awaitingDeposit ?? 0) === 0 ? (
                <Badge variant="outline" className="text-[10px] text-emerald-600 border-emerald-500/30">
                  Fully Deposited
                </Badge>
              ) : (
                <Badge variant="warning" className="text-[10px]">
                  Pending Deposit
                </Badge>
              )}
            </div>
            <div
              className={`text-xl sm:text-2xl font-semibold mt-1 tracking-tight ${
                (report?.metrics.awaitingDeposit ?? 0) > 0 ? "text-warning" : "text-foreground"
              }`}
            >
              <Money amount={report?.metrics.awaitingDeposit ?? 0} />
            </div>
            <div className="text-xs text-muted-foreground mt-1.5">
              Unaccounted collections from this selected period
            </div>
          </div>

          {/* 4. All-Time Unallocated Pool */}
          <div className="p-4 sm:p-5 bg-muted/20">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-foreground uppercase tracking-wider block">
                {activeScopeBatch ? "Batch Undeposited" : "All-Time Undeposited"}
              </span>
              <div title="Total collected funds across all history in this scope that have not yet been marked as deposited.">
                <HelpCircle className="w-3.5 h-3.5 text-muted-foreground" />
              </div>
            </div>
            <div className="text-xl sm:text-2xl font-semibold text-foreground mt-1 tracking-tight">
              <Money amount={report?.metrics.allTimeUnallocatedPool ?? 0} />
            </div>
            <div className="text-xs text-muted-foreground mt-1.5">
              {(report?.metrics.allTimeDeposited ?? 0) > 0 ? (
                <span>
                  All-time deposited: {formatCurrency(report?.metrics.allTimeDeposited ?? 0)} of{" "}
                  {formatCurrency(report?.metrics.allTimeCollected ?? 0)}
                </span>
              ) : (
                <span>Max available for bank deposit right now</span>
              )}
            </div>
          </div>
        </div>
      </Card>

      {/* Collections & Bank Deposits by Batch */}
      <Card className="p-5 space-y-4 shadow-xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-border">
          <div>
            <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
              <Layers className="w-4 h-4 text-primary" />
              Collections &amp; Bank Deposits by Batch
            </h3>
            <p className="text-xs text-muted-foreground">
              Per-batch collected cash, bank deposits, awaiting balance, open debt, and investment recovery
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-full bg-muted/60 p-0.5 border border-border text-[11px]">
              {(
                [
                  { id: "ALL", label: `All (${batchList.length})` },
                  {
                    id: "AWAITING",
                    label: `Awaiting (${batchList.filter((b) => b.allTimeAwaitingDeposit > 0).length})`,
                  },
                  {
                    id: "RECONCILED",
                    label: `Reconciled (${
                      batchList.filter((b) => b.reconciliationStatus === "RECONCILED").length
                    })`,
                  },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setBatchTab(tab.id)}
                  className={`px-3 py-1 rounded-full font-semibold transition-colors ${
                    batchTab === tab.id
                      ? "bg-card text-foreground shadow-xs"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {batchList.length > 0 && (
              <Button
                variant="outline"
                size="sm"
                onClick={handleExportBatchCsv}
                className="gap-1.5 text-xs"
              >
                <Download className="w-3.5 h-3.5" />
                Export Batch CSV
              </Button>
            )}
          </div>
        </div>

        {filteredBatchRows.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead>
                <tr className="border-b border-border text-muted-foreground uppercase text-[10px] tracking-wider">
                  <th className="py-2.5 px-3 font-semibold">Batch</th>
                  <th className="py-2.5 px-3 font-semibold">Investment &amp; Recovery</th>
                  <th className="py-2.5 px-3 font-semibold text-right">Period Collected</th>
                  <th className="py-2.5 px-3 font-semibold text-right">All-Time Deposited</th>
                  <th className="py-2.5 px-3 font-semibold text-right">Awaiting Deposit</th>
                  <th className="py-2.5 px-3 font-semibold text-right">Open Debt</th>
                  <th className="py-2.5 px-3 font-semibold">Status</th>
                  <th className="py-2.5 px-3 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {filteredBatchRows.map((b) => {
                  const isFilteredRow = selectedBatchFilter === b.batchKey;
                  return (
                    <tr
                      key={b.batchKey}
                      className={`hover:bg-muted/20 transition-colors ${
                        isFilteredRow ? "bg-primary/5" : ""
                      }`}
                    >
                      <td className="py-3 px-3 whitespace-nowrap">
                        <div className="font-semibold text-foreground">{b.batchReference}</div>
                        <div className="text-[11px] text-muted-foreground mt-0.5 flex items-center gap-1.5">
                          <span className="uppercase">{b.batchStatus}</span>
                          {b.purchaseDate && (
                            <span>
                              •{" "}
                              {new Date(b.purchaseDate).toLocaleDateString("en-US", {
                                month: "short",
                                day: "numeric",
                                year: "numeric",
                              })}
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="py-3 px-3 min-w-[170px]">
                        {b.totalInvestment > 0 ? (
                          <div className="space-y-1">
                            <div className="flex items-center justify-between text-[11px]">
                              <span className="font-medium text-foreground tabular-nums">
                                {formatCurrency(b.totalInvestment)}
                              </span>
                              <span className="font-semibold text-primary tabular-nums">
                                {b.investmentRecoveryPct.toFixed(0)}%
                              </span>
                            </div>
                            <div className="h-1.5 w-full rounded-full bg-secondary overflow-hidden">
                              <div
                                className="h-full bg-primary rounded-full transition-all"
                                style={{ width: `${Math.min(100, b.investmentRecoveryPct)}%` }}
                              />
                            </div>
                            <div className="text-[10px] text-muted-foreground tabular-nums">
                              {b.remainingToRecover > 0
                                ? `${formatCurrency(b.remainingToRecover)} left to recover`
                                : "Capital fully recovered"}
                            </div>
                          </div>
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </td>

                      <td className="py-3 px-3 text-right whitespace-nowrap">
                        <div className="font-bold text-foreground tabular-nums">
                          <Money amount={b.periodCollected} />
                        </div>
                        <div className="text-[10px] text-muted-foreground tabular-nums">
                          All-time: {formatCurrency(b.allTimeCollected)}
                        </div>
                      </td>

                      <td className="py-3 px-3 text-right font-medium text-primary whitespace-nowrap tabular-nums">
                        <Money amount={b.allTimeDeposited} />
                      </td>

                      <td className="py-3 px-3 text-right font-bold whitespace-nowrap tabular-nums">
                        {b.allTimeAwaitingDeposit > 0 ? (
                          <span className="text-warning">
                            <Money amount={b.allTimeAwaitingDeposit} />
                          </span>
                        ) : (
                          <span className="text-emerald-500 font-normal">GH₵0.00</span>
                        )}
                      </td>

                      <td className="py-3 px-3 text-right whitespace-nowrap tabular-nums">
                        {b.outstandingDebt > 0 ? (
                          <span className="font-medium text-foreground">
                            {formatCurrency(b.outstandingDebt)}
                          </span>
                        ) : (
                          <span className="text-muted-foreground">GH₵0.00</span>
                        )}
                      </td>

                      <td className="py-3 px-3">{renderStatusBadge(b)}</td>

                      <td className="py-3 px-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() =>
                              setSelectedBatchFilter(isFilteredRow ? "ALL" : b.batchKey)
                            }
                            className="h-7 px-2.5 text-[11px]"
                          >
                            {isFilteredRow ? "Show All" : "Filter"}
                          </Button>
                          <Button
                            variant={b.allTimeAwaitingDeposit > 0 ? "primary" : "ghost"}
                            size="sm"
                            disabled={b.allTimeAwaitingDeposit <= 0}
                            onClick={() => openDepositModalForBatch(b.batchKey)}
                            className="h-7 px-2.5 text-[11px]"
                          >
                            Deposit
                          </Button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              {batchList.length > 0 && (
                <tfoot>
                  <tr className="border-t-2 border-border bg-muted/30 font-semibold text-foreground">
                    <td className="py-2.5 px-3">Sum of All Batches ({batchList.length})</td>
                    <td className="py-2.5 px-3 tabular-nums">
                      {formatCurrency(batchTotals.totalInvestment)}
                    </td>
                    <td className="py-2.5 px-3 text-right tabular-nums">
                      <div>{formatCurrency(batchTotals.periodCollected)}</div>
                      <div className="text-[10px] font-normal text-muted-foreground">
                        All-time: {formatCurrency(batchTotals.allTimeCollected)}
                      </div>
                    </td>
                    <td className="py-2.5 px-3 text-right text-primary tabular-nums">
                      {formatCurrency(batchTotals.allTimeDeposited)}
                    </td>
                    <td className="py-2.5 px-3 text-right text-warning tabular-nums">
                      {formatCurrency(batchTotals.allTimeAwaitingDeposit)}
                    </td>
                    <td className="py-2.5 px-3 text-right tabular-nums">
                      {formatCurrency(batchTotals.outstandingDebt)}
                    </td>
                    <td colSpan={2} />
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        ) : (
          <div className="py-10 text-center text-muted-foreground">
            <Layers className="w-8 h-8 mx-auto mb-2 opacity-40" />
            <p className="text-xs font-medium">No batches match this filter.</p>
          </div>
        )}
      </Card>

      {/* Daily Breakdown Table */}
      <Card className="p-5 space-y-4 shadow-xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-border">
          <div>
            <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
              <Calendar className="w-4 h-4 text-primary" />
              Daily Collection &amp; Deposit Breakdown
              {activeScopeBatch ? ` • ${activeScopeBatch.batchReference}` : ""}
            </h3>
            <p className="text-xs text-muted-foreground">
              Day-by-day cash &amp; mobile money collections and allocation status
            </p>
          </div>
          <Badge variant="outline" className="text-xs self-start sm:self-auto">
            {report?.dailyBreakdown.length ?? 0} active days in period
          </Badge>
        </div>

        {report && report.dailyBreakdown.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead>
                <tr className="border-b border-border text-muted-foreground uppercase text-[10px] tracking-wider">
                  <th className="py-2.5 px-3 font-semibold">Date</th>
                  <th className="py-2.5 px-3 font-semibold text-right">Collected</th>
                  <th className="py-2.5 px-3 font-semibold text-right">Deposited</th>
                  <th className="py-2.5 px-3 font-semibold text-right">Awaiting</th>
                  <th className="py-2.5 px-3 font-semibold">Payment Methods</th>
                  <th className="py-2.5 px-3 font-semibold text-center">Txns</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {report.dailyBreakdown.map((row) => (
                  <tr key={row.dateKey} className="hover:bg-muted/20 transition-colors">
                    <td className="py-3 px-3 font-medium text-foreground whitespace-nowrap">
                      {row.dayLabel}
                    </td>
                    <td className="py-3 px-3 text-right font-bold text-foreground">
                      <Money amount={row.totalCollected} />
                    </td>
                    <td className="py-3 px-3 text-right font-medium text-primary">
                      <Money amount={row.totalDeposited} />
                    </td>
                    <td className="py-3 px-3 text-right font-bold">
                      {row.awaitingDeposit > 0 ? (
                        <span className="text-warning">
                          <Money amount={row.awaitingDeposit} />
                        </span>
                      ) : (
                        <span className="text-emerald-500 font-normal">GH₵0.00</span>
                      )}
                    </td>
                    <td className="py-3 px-3">
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                        {row.cashAmount > 0 && (
                          <span className="px-1.5 py-0.5 rounded bg-muted text-muted-foreground">
                            Cash: {formatCurrency(row.cashAmount)}
                          </span>
                        )}
                        {row.momoAmount > 0 && (
                          <span className="px-2 py-0.5 rounded-full bg-secondary text-foreground font-medium">
                            MoMo: {formatCurrency(row.momoAmount)}
                          </span>
                        )}
                        {row.otherAmount > 0 && (
                          <span className="px-1.5 py-0.5 rounded bg-muted text-muted-foreground">
                            Other: {formatCurrency(row.otherAmount)}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-3 px-3 text-center text-muted-foreground">
                      {row.transactionCount}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="py-12 text-center text-muted-foreground">
            <Clock className="w-8 h-8 mx-auto mb-2 opacity-40" />
            <p className="text-xs font-medium">No collections recorded during this period.</p>
            <p className="text-[11px] text-muted-foreground mt-0.5">
              Customer payments and sales will appear here automatically.
            </p>
          </div>
        )}
      </Card>

      {/* Summaries: Weekly & Monthly */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Weekly Summaries */}
        <Card className="p-5 space-y-3 shadow-xs">
          <div className="flex items-center justify-between pb-2 border-b border-border">
            <h3 className="text-sm font-bold text-foreground">Weekly Summaries</h3>
            <Badge variant="outline" className="text-[10px]">Calendar Weeks</Badge>
          </div>

          <div className="divide-y divide-border/60">
            {report?.weeklySummaries.map((w) => (
              <div key={w.periodKey} className="py-2.5 flex items-center justify-between text-xs">
                <div>
                  <div className="font-semibold text-foreground">{w.label}</div>
                  <div className="text-[11px] text-muted-foreground mt-0.5">
                    {(w.depositsMadeInPeriod ?? 0) > w.totalDeposited ? (
                      w.totalDeposited === 0 ? (
                        <span>
                          Deposited: {formatCurrency(w.depositsMadeInPeriod)} (allocated to prior weeks)
                        </span>
                      ) : (
                        <span>
                          Deposited: {formatCurrency(w.depositsMadeInPeriod)} ({formatCurrency(w.totalDeposited)} this week)
                        </span>
                      )
                    ) : (
                      <span>Deposited: {formatCurrency(w.totalDeposited)}</span>
                    )}
                  </div>
                </div>
                <div className="text-right">
                  <div className="font-bold text-foreground">
                    <Money amount={w.totalCollected} />
                  </div>
                  <div className="text-[11px] mt-0.5">
                    {w.awaitingDeposit > 0 ? (
                      <span className="text-warning font-medium">
                        {formatCurrency(w.awaitingDeposit)} awaiting
                      </span>
                    ) : (
                      <span className="text-emerald-500 font-normal">Fully deposited</span>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </Card>

        {/* Monthly Summaries */}
        <Card className="p-5 space-y-3 shadow-xs">
          <div className="flex items-center justify-between pb-2 border-b border-border">
            <h3 className="text-sm font-bold text-foreground">Monthly Summaries</h3>
            <Badge variant="outline" className="text-[10px]">Calendar Months</Badge>
          </div>

          <div className="divide-y divide-border/60">
            {report?.monthlySummaries.map((m) => (
              <div key={m.periodKey} className="py-2.5 flex items-center justify-between text-xs">
                <div>
                  <div className="font-semibold text-foreground">{m.label}</div>
                  <div className="text-[11px] text-muted-foreground mt-0.5">
                    {(m.depositsMadeInPeriod ?? 0) > m.totalDeposited ? (
                      m.totalDeposited === 0 ? (
                        <span>
                          Deposited: {formatCurrency(m.depositsMadeInPeriod)} (allocated to prior months)
                        </span>
                      ) : (
                        <span>
                          Deposited: {formatCurrency(m.depositsMadeInPeriod)} ({formatCurrency(m.totalDeposited)} this month)
                        </span>
                      )
                    ) : (
                      <span>Deposited: {formatCurrency(m.totalDeposited)}</span>
                    )}
                  </div>
                </div>
                <div className="text-right">
                  <div className="font-bold text-foreground">
                    <Money amount={m.totalCollected} />
                  </div>
                  <div className="text-[11px] mt-0.5">
                    {m.awaitingDeposit > 0 ? (
                      <span className="text-warning font-medium">
                        {formatCurrency(m.awaitingDeposit)} awaiting
                      </span>
                    ) : (
                      <span className="text-emerald-500 font-normal">Fully deposited</span>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </Card>
      </div>

      {/* Deposit History */}
      <Card className="p-5 space-y-4 shadow-xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-border">
          <div>
            <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
              <Receipt className="w-4 h-4 text-primary" />
              Bank Deposit History
              {activeScopeBatch ? ` • ${activeScopeBatch.batchReference}` : ""}
            </h3>
            <p className="text-xs text-muted-foreground">
              Official records of funds transferred from batch collections to business bank accounts
            </p>
          </div>
          <div className="flex items-center gap-2 self-start sm:self-auto">
            <Badge variant="outline" className="text-xs">
              {report?.depositHistory.length ?? 0} deposits recorded
            </Badge>
            {report && report.depositHistory.length > 0 && (
              <Button
                variant="outline"
                size="sm"
                onClick={handleExportDepositsCsv}
                className="gap-1.5 text-xs"
              >
                <Download className="w-3.5 h-3.5" />
                Export Deposits CSV
              </Button>
            )}
          </div>
        </div>

        {report && report.depositHistory.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead>
                <tr className="border-b border-border text-muted-foreground uppercase text-[10px] tracking-wider">
                  <th className="py-2.5 px-3 font-semibold">Deposit Date</th>
                  <th className="py-2.5 px-3 font-semibold">Batch</th>
                  <th className="py-2.5 px-3 font-semibold text-right">Amount</th>
                  <th className="py-2.5 px-3 font-semibold">Reference / Slip</th>
                  <th className="py-2.5 px-3 font-semibold">Notes</th>
                  <th className="py-2.5 px-3 font-semibold">Recorded By</th>
                  <th className="py-2.5 px-3 font-semibold text-center">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {report.depositHistory.map((d) => (
                  <tr key={d.id} className="hover:bg-muted/20 transition-colors">
                    <td className="py-3 px-3 font-medium text-foreground whitespace-nowrap">
                      {new Date(d.depositDate).toLocaleDateString("en-US", {
                        year: "numeric",
                        month: "short",
                        day: "numeric",
                      })}
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      {d.batchReference ? (
                        <Badge variant="outline" className="text-[10px] font-semibold">
                          {d.batchReference}
                        </Badge>
                      ) : (
                        <span className="text-[11px] text-muted-foreground">General (Pre-Batch)</span>
                      )}
                    </td>
                    <td className="py-3 px-3 text-right font-bold text-foreground">
                      <Money amount={d.amount} />
                    </td>
                    <td className="py-3 px-3 text-muted-foreground">
                      {d.reference ? (
                        <span className="font-mono text-[11px] bg-muted/60 px-1.5 py-0.5 rounded">
                          {d.reference}
                        </span>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className="py-3 px-3 text-muted-foreground max-w-xs truncate">
                      {d.notes || "—"}
                    </td>
                    <td className="py-3 px-3 text-muted-foreground">
                      {d.createdByName || "Owner"}
                    </td>
                    <td className="py-3 px-3 text-center">
                      <Badge variant="outline" className="text-[10px] text-emerald-600 border-emerald-500/30">
                        Allocated
                      </Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="py-12 text-center text-muted-foreground">
            <Landmark className="w-8 h-8 mx-auto mb-2 opacity-40" />
            <p className="text-xs font-medium">No bank deposits recorded yet.</p>
            <p className="text-[11px] text-muted-foreground mt-0.5">
              Click &quot;Record Bank Deposit&quot; after depositing batch funds into your bank account.
            </p>
          </div>
        )}
      </Card>

      {/* Record Bank Deposit Modal (One Batch at a Time) */}
      <Sheet
        isOpen={isDepositModalOpen}
        onClose={() => {
          if (!isSubmittingDeposit) {
            setIsDepositModalOpen(false);
            setDepositError(null);
          }
        }}
        size="sm"
        title={
          <div className="flex items-center gap-2">
            <div className="p-1.5 rounded bg-primary/10 text-primary">
              <Landmark className="w-4 h-4" />
            </div>
            <span className="font-bold text-base">Record Bank Deposit</span>
          </div>
        }
        description="Deposit money into the business bank account for one batch at a time."
        footer={
          <div className="flex items-center justify-end gap-2 w-full">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setIsDepositModalOpen(false)}
              disabled={isSubmittingDeposit}
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={handleRecordDeposit}
              disabled={
                isSubmittingDeposit ||
                selectedBatchPool <= 0 ||
                (batchList.length > 0 && !depositBatchKey)
              }
              className="gap-1.5 font-bold"
            >
              {isSubmittingDeposit ? (
                <>
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  Recording...
                </>
              ) : (
                "Confirm Deposit"
              )}
            </Button>
          </div>
        }
      >
        <form onSubmit={handleRecordDeposit} className="space-y-4 pt-2">
          {depositError && (
            <div className="p-3 rounded-lg bg-destructive/10 border border-destructive/20 text-destructive text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{depositError}</span>
            </div>
          )}

          {/* Target Batch Selector */}
          {batchList.length > 0 && (
            <Select
              label="Target Batch"
              required
              value={depositBatchKey}
              onChange={(e) => {
                setDepositBatchKey(e.target.value);
                setDepositAmount("");
                setDepositError(null);
              }}
              disabled={isSubmittingDeposit}
            >
              {batchList.map((b) => (
                <option key={b.batchKey} value={b.batchKey}>
                  {b.batchReference} — {formatCurrency(b.allTimeAwaitingDeposit)} awaiting
                </option>
              ))}
            </Select>
          )}

          {/* Batch Financial Summary & Available Pool Helper */}
          <div className="p-3 rounded-lg bg-muted/30 border border-border space-y-2">
            {selectedBatchSummary && (
              <div className="grid grid-cols-2 gap-2 pb-2 border-b border-border/60 text-[11px]">
                <div>
                  <span className="text-muted-foreground block">Batch Collected</span>
                  <span className="font-semibold text-foreground tabular-nums">
                    {formatCurrency(selectedBatchSummary.allTimeCollected)}
                  </span>
                </div>
                <div>
                  <span className="text-muted-foreground block">Already Deposited</span>
                  <span className="font-semibold text-primary tabular-nums">
                    {formatCurrency(selectedBatchSummary.allTimeDeposited)}
                  </span>
                </div>
                {selectedBatchSummary.totalInvestment > 0 && (
                  <div className="col-span-2">
                    <span className="text-muted-foreground">
                      Investment: {formatCurrency(selectedBatchSummary.totalInvestment)} (
                      {selectedBatchSummary.investmentRecoveryPct.toFixed(0)}% recovered)
                    </span>
                  </div>
                )}
              </div>
            )}

            <div className="flex items-center justify-between text-xs">
              <span className="text-muted-foreground font-medium">
                {selectedBatchSummary
                  ? `Awaiting Deposit (${selectedBatchSummary.batchReference}):`
                  : "Eligible Collections to Deposit:"}
              </span>
              <span className="font-bold text-foreground tabular-nums">
                {formatCurrency(selectedBatchPool)}
              </span>
            </div>

            {selectedBatchPool > 0 ? (
              <button
                type="button"
                onClick={() => setDepositAmount(selectedBatchPool.toFixed(2))}
                className="text-[11px] text-primary hover:underline font-semibold block"
              >
                Deposit Full Batch Balance ({formatCurrency(selectedBatchPool)})
              </button>
            ) : (
              <p className="text-[11px] text-warning">
                {selectedBatchSummary
                  ? `${selectedBatchSummary.batchReference} has no unallocated funds awaiting deposit.`
                  : "All collections are currently deposited. No unallocated funds available."}
              </p>
            )}
          </div>

          {/* Deposit Amount */}
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-foreground block">
              Deposit Amount (GH₵) <span className="text-destructive">*</span>
            </label>
            <Input
              type="number"
              step="0.01"
              min="0.01"
              max={selectedBatchPool}
              value={depositAmount}
              onChange={(e) => setDepositAmount(e.target.value)}
              placeholder="e.g. 500.00"
              required
              disabled={isSubmittingDeposit || selectedBatchPool <= 0}
              className="font-medium"
            />
          </div>

          {/* Actual Deposit Date */}
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-foreground block">
              Actual Deposit Date <span className="text-destructive">*</span>
            </label>
            <Input
              type="date"
              value={depositDate}
              onChange={(e) => setDepositDate(e.target.value)}
              required
              disabled={isSubmittingDeposit}
            />
          </div>

          {/* Reference / Bank Slip # */}
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-foreground block">
              Bank Slip # / Reference <span className="text-muted-foreground font-normal">(Recommended)</span>
            </label>
            <Input
              type="text"
              value={depositReference}
              onChange={(e) => setDepositReference(e.target.value)}
              placeholder="e.g. GCB-SLIP-84920"
              disabled={isSubmittingDeposit}
            />
            <p className="text-[10px] text-muted-foreground">
              Enter your bank pay-in slip or transfer ID to reconcile against your bank statement.
            </p>
          </div>

          {/* Notes */}
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-foreground block">
              Internal Notes <span className="text-muted-foreground font-normal">(Optional)</span>
            </label>
            <Input
              type="text"
              value={depositNotes}
              onChange={(e) => setDepositNotes(e.target.value)}
              placeholder="e.g. Batch deposit at Ridge branch"
              disabled={isSubmittingDeposit}
            />
          </div>
        </form>
      </Sheet>
    </div>
  );
}
