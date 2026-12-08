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
} from "@/components/ui";
import {
  FileText,
  Plus,
  AlertTriangle,
  CheckCircle2,
  CreditCard,
  RotateCcw,
  Trash2,
} from "lucide-react";

interface SupplierOption {
  id: string;
  name: string;
}

interface InvoiceLine {
  id: string;
  lineNumber: number;
  description: string;
  amount: number;
  lineType: string;
  debitAccountCode: string;
  postingStatus: string;
  blockingReason: string | null;
}

interface SupplierInvoice {
  id: string;
  supplierId: string;
  supplier?: SupplierOption;
  invoiceNumber: string;
  invoiceDate: string;
  dueDate: string | null;
  totalAmount: number;
  paidAmount: number;
  creditedAmount: number;
  status: string;
  lines: InvoiceLine[];
}

interface SupplierPayment {
  id: string;
  supplierId: string;
  supplier?: SupplierOption;
  paymentReference: string;
  paymentDate: string;
  totalAmount: number;
  tenderCode: string;
  status: string;
  allocations: Array<{
    id: string;
    invoiceId: string;
    amount: number;
    invoice?: { invoiceNumber: string };
  }>;
}

const INV_BADGE: Record<string, "secondary" | "warning" | "info" | "success" | "destructive"> = {
  DRAFT: "secondary",
  HELD: "warning",
  PARTIALLY_POSTED: "info",
  POSTED: "info",
  PARTIALLY_PAID: "warning",
  PAID: "success",
  REVERSED: "destructive",
  CANCELLED: "destructive",
};

const LINE_TYPE_DEFAULT_ACCT: Record<string, string> = {
  OPERATING_EXPENSE: "6140",
  GOODS_INVENTORY: "2120",
  LANDED_COST: "1390",
  IMPORT_VAT_BLOCKED: "6140",
};

export default function SupplierInvoicesPage() {
  const [tab, setTab] = useState<"invoices" | "payments">("invoices");
  const [invoices, setInvoices] = useState<SupplierInvoice[]>([]);
  const [payments, setPayments] = useState<SupplierPayment[]>([]);
  const [suppliers, setSuppliers] = useState<SupplierOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  // Create Invoice Sheet
  const [invOpen, setInvOpen] = useState(false);
  const [invSupplierId, setInvSupplierId] = useState("");
  const [invNumber, setInvNumber] = useState("");
  const [invDate, setInvDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [invLines, setInvLines] = useState<
    Array<{ description: string; amount: string; lineType: string; debitAccountCode: string }>
  >([{ description: "", amount: "", lineType: "OPERATING_EXPENSE", debitAccountCode: "6140" }]);
  const [invFormError, setInvFormError] = useState<string | null>(null);
  const [invSubmitting, setInvSubmitting] = useState(false);

  // Record Payment Sheet
  const [payOpen, setPayOpen] = useState(false);
  const [paySupplierId, setPaySupplierId] = useState("");
  const [payRef, setPayRef] = useState("");
  const [payTender, setPayTender] = useState("1130");
  const [payInvoiceId, setPayInvoiceId] = useState("");
  const [payAmount, setPayAmount] = useState("");
  const [payFormError, setPayFormError] = useState<string | null>(null);
  const [paySubmitting, setPaySubmitting] = useState(false);

  // Reverse reason Sheet
  const [reverseTarget, setReverseTarget] = useState<{ kind: "invoice" | "payment"; id: string; label: string } | null>(null);
  const [reverseReason, setReverseReason] = useState("");

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [invRes, payRes, supRes] = await Promise.all([
        fetch("/api/supplier-invoices"),
        fetch("/api/supplier-payments"),
        fetch("/api/suppliers"),
      ]);
      const [invJson, payJson, supJson] = await Promise.all([
        invRes.json(),
        payRes.json(),
        supRes.json(),
      ]);
      if (!invRes.ok || !invJson.success) {
        setError(invJson.error || "Failed to load supplier invoices (OWNER access required)");
      } else {
        setInvoices(invJson.data || []);
      }
      if (payJson.success) setPayments(payJson.data || []);
      if (supJson.success) setSuppliers(supJson.data || []);
    } catch (err: any) {
      setError(err.message || "Network error");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleCreateInvoice = async (e: React.FormEvent) => {
    e.preventDefault();
    setInvSubmitting(true);
    setInvFormError(null);
    try {
      const res = await fetch("/api/supplier-invoices", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          supplierId: invSupplierId,
          invoiceNumber: invNumber.trim(),
          invoiceDate: invDate,
          lines: invLines.map((l, idx) => ({
            lineNumber: idx + 1,
            description: l.description.trim(),
            amount: Number(l.amount),
            lineType: l.lineType,
            debitAccountCode: l.debitAccountCode.trim(),
          })),
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setInvFormError(json.error || "Failed to create supplier invoice");
      } else {
        setInvOpen(false);
        setInvNumber("");
        setInvLines([{ description: "", amount: "", lineType: "OPERATING_EXPENSE", debitAccountCode: "6140" }]);
        setMsg("Supplier invoice saved as DRAFT.");
        await loadAll();
      }
    } catch (err: any) {
      setInvFormError(err.message || "Network error");
    } finally {
      setInvSubmitting(false);
    }
  };

  const handlePostInvoice = async (invoiceId: string) => {
    setBusyId(invoiceId);
    setError(null);
    setMsg(null);
    try {
      const res = await fetch(`/api/supplier-invoices/${invoiceId}/post`, { method: "POST" });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setError(json.error || "Failed to post supplier invoice");
      } else {
        setMsg("Supplier invoice posted to Accounts Payable (2110).");
        await loadAll();
      }
    } catch (err: any) {
      setError(err.message || "Network error");
    } finally {
      setBusyId(null);
    }
  };

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    setPaySubmitting(true);
    setPayFormError(null);
    try {
      const amt = Number(payAmount);
      const res = await fetch("/api/supplier-payments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          supplierId: paySupplierId,
          paymentReference: payRef.trim(),
          tenderCode: payTender,
          amount: amt,
          allocations: [{ invoiceId: payInvoiceId, amount: amt }],
          idempotencyKey: `spay_${paySupplierId}_${payRef.trim()}_${Date.now()}`,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setPayFormError(json.error || "Failed to record supplier payment");
      } else {
        setPayOpen(false);
        setPayRef("");
        setPayAmount("");
        setMsg("Supplier payment posted against Accounts Payable (2110).");
        await loadAll();
      }
    } catch (err: any) {
      setPayFormError(err.message || "Network error");
    } finally {
      setPaySubmitting(false);
    }
  };

  const handleConfirmReverse = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reverseTarget) return;
    setBusyId(reverseTarget.id);
    setError(null);
    setMsg(null);
    try {
      const url =
        reverseTarget.kind === "invoice"
          ? `/api/supplier-invoices/${reverseTarget.id}/reverse`
          : `/api/supplier-payments/${reverseTarget.id}/reverse`;
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: reverseReason.trim() }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setError(json.error || "Reversal failed");
      } else {
        setMsg(`${reverseTarget.label} reversed.`);
        setReverseTarget(null);
        setReverseReason("");
        await loadAll();
      }
    } catch (err: any) {
      setError(err.message || "Network error");
    } finally {
      setBusyId(null);
    }
  };

  const payableInvoices = invoices.filter(
    (i) =>
      (!paySupplierId || i.supplierId === paySupplierId) &&
      (i.status === "POSTED" || i.status === "PARTIALLY_PAID" || i.status === "PARTIALLY_POSTED")
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black tracking-tight text-foreground flex items-center gap-2">
            <FileText className="w-6 h-6 text-primary" />
            <span>Supplier Invoices & AP Payments</span>
          </h1>
          <p className="text-xs text-muted-foreground mt-0.5">
            Create mixed AP bills (2110), clear GRNI (2120) / Landed Cost (1390), and settle supplier balances
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button variant="outline" onClick={() => setPayOpen(true)} className="gap-1.5 font-bold">
            <CreditCard className="w-4 h-4" />
            <span>Pay Supplier</span>
          </Button>
          <Button variant="primary" onClick={() => setInvOpen(true)} className="gap-1.5 font-bold">
            <Plus className="w-4 h-4" />
            <span>New Invoice</span>
          </Button>
        </div>
      </div>

      <div className="flex gap-2 border-b border-border pb-2">
        <Button size="sm" variant={tab === "invoices" ? "primary" : "outline"} onClick={() => setTab("invoices")}>
          Invoices ({invoices.length})
        </Button>
        <Button size="sm" variant={tab === "payments" ? "primary" : "outline"} onClick={() => setTab("payments")}>
          Payments ({payments.length})
        </Button>
      </div>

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
        <Card className="p-8 text-center text-xs text-muted-foreground">Loading supplier finance records...</Card>
      ) : tab === "invoices" ? (
        invoices.length === 0 ? (
          <Card className="p-10 text-center text-xs text-muted-foreground">
            No supplier invoices recorded yet.
          </Card>
        ) : (
          <div className="space-y-3">
            {invoices.map((inv) => {
              const balance = Math.max(0, inv.totalAmount - inv.paidAmount - inv.creditedAmount);
              return (
                <Card key={inv.id} className="p-4 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-black text-sm text-foreground">{inv.invoiceNumber}</span>
                        <Badge variant={INV_BADGE[inv.status] || "secondary"}>{inv.status}</Badge>
                      </div>
                      <div className="text-xs text-muted-foreground">
                        {inv.supplier?.name || inv.supplierId} · {new Date(inv.invoiceDate).toLocaleDateString()}
                      </div>
                    </div>
                    <div className="flex items-center gap-3 text-xs">
                      <div className="text-right">
                        <div className="font-black text-foreground">{formatCurrency(inv.totalAmount)}</div>
                        <div className="text-muted-foreground">Balance: {formatCurrency(balance)}</div>
                      </div>
                      {(inv.status === "DRAFT" || inv.status === "HELD") && (
                        <Button
                          size="sm"
                          variant="primary"
                          disabled={busyId === inv.id}
                          onClick={() => handlePostInvoice(inv.id)}
                        >
                          Post Invoice
                        </Button>
                      )}
                      {(inv.status === "POSTED" || inv.status === "PARTIALLY_POSTED") && inv.paidAmount === 0 && (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={busyId === inv.id}
                          onClick={() => setReverseTarget({ kind: "invoice", id: inv.id, label: inv.invoiceNumber })}
                        >
                          <RotateCcw className="w-3.5 h-3.5 mr-1" />
                          Reverse
                        </Button>
                      )}
                    </div>
                  </div>
                  <div className="space-y-1 border-t border-border pt-2">
                    {(inv.lines || []).map((line) => (
                      <div key={line.id} className="flex items-center justify-between text-xs text-muted-foreground">
                        <span>
                          #{line.lineNumber} {line.description} ({line.lineType} · {line.debitAccountCode})
                          {line.blockingReason ? ` — Held: ${line.blockingReason}` : ""}
                        </span>
                        <span className="font-semibold text-foreground">{formatCurrency(line.amount)}</span>
                      </div>
                    ))}
                  </div>
                </Card>
              );
            })}
          </div>
        )
      ) : payments.length === 0 ? (
        <Card className="p-10 text-center text-xs text-muted-foreground">No supplier payments recorded yet.</Card>
      ) : (
        <div className="space-y-3">
          {payments.map((p) => (
            <Card key={p.id} className="p-4 flex items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-black text-sm text-foreground">{p.paymentReference}</span>
                  <Badge variant={p.status === "POSTED" ? "success" : "destructive"}>{p.status}</Badge>
                </div>
                <div className="text-xs text-muted-foreground">
                  {p.supplier?.name || p.supplierId} · Tender {p.tenderCode} ·{" "}
                  {new Date(p.paymentDate).toLocaleDateString()}
                </div>
              </div>
              <div className="flex items-center gap-3">
                <span className="font-black text-sm text-foreground">{formatCurrency(p.totalAmount)}</span>
                {p.status === "POSTED" && (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busyId === p.id}
                    onClick={() => setReverseTarget({ kind: "payment", id: p.id, label: p.paymentReference })}
                  >
                    <RotateCcw className="w-3.5 h-3.5 mr-1" />
                    Reverse
                  </Button>
                )}
              </div>
            </Card>
          ))}
        </div>
      )}

      {/* CREATE INVOICE SHEET */}
      <Sheet
        isOpen={invOpen}
        onClose={() => setInvOpen(false)}
        title="New Supplier Invoice"
        description="Draft a vendor bill for Operating Expenses, Goods (GRNI 2120), or Landed Cost (1390)"
        size="lg"
      >
        <form onSubmit={handleCreateInvoice} className="space-y-4 pt-2">
          {invFormError && (
            <div className="p-3 rounded-xl bg-destructive/10 text-destructive text-xs font-semibold flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{invFormError}</span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Select
              label="Supplier"
              value={invSupplierId}
              onChange={(e) => setInvSupplierId(e.target.value)}
              required
              options={[
                { value: "", label: "-- Select Supplier --" },
                ...suppliers.map((s) => ({ value: s.id, label: s.name })),
              ]}
            />
            <Input label="Invoice Number" value={invNumber} onChange={(e) => setInvNumber(e.target.value)} required />
            <Input label="Invoice Date" type="date" value={invDate} onChange={(e) => setInvDate(e.target.value)} required />
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-foreground">Invoice Lines</span>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() =>
                  setInvLines([
                    ...invLines,
                    { description: "", amount: "", lineType: "OPERATING_EXPENSE", debitAccountCode: "6140" },
                  ])
                }
              >
                + Add Line
              </Button>
            </div>
            {invLines.map((l, idx) => (
              <div key={idx} className="p-3 rounded-xl border border-border bg-muted/20 grid grid-cols-1 sm:grid-cols-12 gap-2 items-end">
                <div className="sm:col-span-4">
                  <Input
                    label="Description"
                    value={l.description}
                    onChange={(e) => {
                      const next = [...invLines];
                      next[idx].description = e.target.value;
                      setInvLines(next);
                    }}
                    required
                  />
                </div>
                <div className="sm:col-span-3">
                  <Select
                    label="Line Type"
                    value={l.lineType}
                    onChange={(e) => {
                      const next = [...invLines];
                      next[idx].lineType = e.target.value;
                      next[idx].debitAccountCode = LINE_TYPE_DEFAULT_ACCT[e.target.value] || "6140";
                      setInvLines(next);
                    }}
                    options={[
                      { value: "OPERATING_EXPENSE", label: "Operating Expense" },
                      { value: "LANDED_COST", label: "Landed Cost (1390)" },
                      { value: "GOODS_INVENTORY", label: "Goods Inventory (2120)" },
                      { value: "IMPORT_VAT_BLOCKED", label: "Import VAT (Blocked)" },
                    ]}
                  />
                </div>
                <div className="sm:col-span-2">
                  <Input
                    label="Acct Code"
                    value={l.debitAccountCode}
                    onChange={(e) => {
                      const next = [...invLines];
                      next[idx].debitAccountCode = e.target.value;
                      setInvLines(next);
                    }}
                    required
                  />
                </div>
                <div className="sm:col-span-2">
                  <Input
                    label="Amount (GHS)"
                    type="number"
                    step="0.01"
                    min="0.01"
                    value={l.amount}
                    onChange={(e) => {
                      const next = [...invLines];
                      next[idx].amount = e.target.value;
                      setInvLines(next);
                    }}
                    required
                  />
                </div>
                <div className="sm:col-span-1 flex justify-end">
                  {invLines.length > 1 && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => setInvLines(invLines.filter((_, i) => i !== idx))}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>

          <div className="flex gap-3 pt-2">
            <Button type="button" variant="outline" className="flex-1" onClick={() => setInvOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" className="flex-1 font-bold" isLoading={invSubmitting}>
              Save Draft Invoice
            </Button>
          </div>
        </form>
      </Sheet>

      {/* RECORD PAYMENT SHEET */}
      <Sheet
        isOpen={payOpen}
        onClose={() => setPayOpen(false)}
        title="Record Supplier Payment"
        description="Settle posted Accounts Payable (2110) invoice balance"
      >
        <form onSubmit={handleRecordPayment} className="space-y-4 pt-2">
          {payFormError && (
            <div className="p-3 rounded-xl bg-destructive/10 text-destructive text-xs font-semibold flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{payFormError}</span>
            </div>
          )}

          <Select
            label="Supplier"
            value={paySupplierId}
            onChange={(e) => {
              setPaySupplierId(e.target.value);
              setPayInvoiceId("");
            }}
            required
            options={[
              { value: "", label: "-- Select Supplier --" },
              ...suppliers.map((s) => ({ value: s.id, label: s.name })),
            ]}
          />

          <Select
            label="Posted Invoice"
            value={payInvoiceId}
            onChange={(e) => setPayInvoiceId(e.target.value)}
            required
            options={[
              { value: "", label: "-- Select Open Invoice --" },
              ...payableInvoices.map((i) => ({
                value: i.id,
                label: `${i.invoiceNumber} (Bal: ${formatCurrency(Math.max(0, i.totalAmount - i.paidAmount - i.creditedAmount))})`,
              })),
            ]}
          />

          <div className="grid grid-cols-2 gap-3">
            <Input
              label="Payment Reference"
              value={payRef}
              onChange={(e) => setPayRef(e.target.value)}
              placeholder="e.g. TXN-BANK-001"
              required
            />
            <Select
              label="Tender Account"
              value={payTender}
              onChange={(e) => setPayTender(e.target.value)}
              options={[
                { value: "1130", label: "1130 Commercial Bank" },
                { value: "1120", label: "1120 Mobile Money" },
                { value: "1110", label: "1110 Cash Drawer" },
              ]}
            />
          </div>

          <Input
            label="Amount (GHS)"
            type="number"
            step="0.01"
            min="0.01"
            value={payAmount}
            onChange={(e) => setPayAmount(e.target.value)}
            required
          />

          <div className="flex gap-3 pt-2">
            <Button type="button" variant="outline" className="flex-1" onClick={() => setPayOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" className="flex-1 font-bold" isLoading={paySubmitting}>
              Post Payment
            </Button>
          </div>
        </form>
      </Sheet>

      {/* REVERSE REASON SHEET */}
      <Sheet
        isOpen={!!reverseTarget}
        onClose={() => setReverseTarget(null)}
        title={`Reverse ${reverseTarget?.label || ""}`}
        description="Provide an audit reason for the compensating reversal journal"
      >
        <form onSubmit={handleConfirmReverse} className="space-y-4 pt-2">
          <Input
            label="Reversal Reason"
            value={reverseReason}
            onChange={(e) => setReverseReason(e.target.value)}
            placeholder="e.g. Entered against wrong invoice / duplicate charge"
            required
          />
          <div className="flex gap-3">
            <Button type="button" variant="outline" className="flex-1" onClick={() => setReverseTarget(null)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" className="flex-1 font-bold" isLoading={!!busyId}>
              Confirm Reversal
            </Button>
          </div>
        </form>
      </Sheet>
    </div>
  );
}
