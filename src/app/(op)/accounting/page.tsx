"use client";

import { useState, useEffect, useCallback } from "react";
import { formatCurrency } from "@/lib/utils";
import {
  Button,
  Input,
  Sheet,
  Card,
  Badge,
  Pagination,
  usePagination,
} from "@/components/ui";
import {
  BookOpen,
  ShieldCheck,
  AlertTriangle,
  CheckCircle2,
  RefreshCw,
} from "lucide-react";

interface AccountRow {
  id: string;
  code: string;
  name: string;
  category: string;
  normalBalance: string;
  isActive: boolean;
  totalDebit: number;
  totalCredit: number;
  netBalance: number;
}

interface JournalRow {
  id: string;
  transactionNumber: string;
  transactionDate: string;
  description: string;
  status: string;
  entries: Array<{
    id: string;
    lineNumber: number;
    debit: number;
    credit: number;
    description: string | null;
    account: { code: string; name: string };
  }>;
}

interface OverviewData {
  cutoverStatus: {
    cutoverActivatedAt: string | null;
    isActivated: boolean;
    currency: string;
    coaReady: boolean;
    missingRequiredCodes: string[];
  };
  accounts: AccountRow[];
  recentJournals: JournalRow[];
  legacyInventoryAudit: {
    totalBatches: number;
    unverifiedLegacyCount: number;
    verifiedUnsoldCount: number;
    commencedCount: number;
    nullPesewaBatchItemCount: number;
    gl1390Balance: number;
    batches: Array<{
      id: string;
      reference: string;
      status: string;
      salesHistoryStatus: string;
      hasCommencedSales: boolean;
      purchaseCost: number;
      additionalCosts: number;
      totalInvestment: number;
      shipmentItemId: string | null;
    }>;
  };
}

interface StatementLine {
  code: string;
  name: string;
  amount: number;
}

interface StatementsData {
  filters: { from: string | null; to: string | null };
  incomeStatement: {
    revenueLines: StatementLine[];
    totalRevenue: number;
    cogsLines: StatementLine[];
    totalCogs: number;
    grossProfit: number;
    operatingExpenseLines: StatementLine[];
    totalOperatingExpenses: number;
    netIncome: number;
  };
  balanceSheet: {
    assetLines: StatementLine[];
    totalAssets: number;
    liabilityLines: StatementLine[];
    totalLiabilities: number;
    equityLines: StatementLine[];
    cumulativeNetIncome: number;
    totalEquity: number;
    totalLiabilitiesAndEquity: number;
    variance: number;
    isBalanced: boolean;
  };
}

export default function AccountingPage() {
  const [data, setData] = useState<OverviewData | null>(null);
  const [statements, setStatements] = useState<StatementsData | null>(null);
  const [stmtFrom, setStmtFrom] = useState("");
  const [stmtTo, setStmtTo] = useState("");
  const [stmtLoading, setStmtLoading] = useState(false);
  const [tab, setTab] = useState<"coa" | "statements" | "journals" | "d4">("coa");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const accountsPg = usePagination(data?.accounts ?? [], 12);
  const journalsPg = usePagination(data?.recentJournals ?? [], 10);
  const batchesPg = usePagination(data?.legacyInventoryAudit?.batches ?? [], 10);
  const [busy, setBusy] = useState(false);

  const [cutoverOpen, setCutoverOpen] = useState(false);
  const [signOffNote, setSignOffNote] = useState("");

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/accounting/overview");
      const json = await res.json();
      if (!res.ok || !json.success) {
        setError(json.error || "Failed to load accounting overview (OWNER access required)");
      } else {
        setData(json.data);
      }
    } catch (err: any) {
      setError(err.message || "Network error");
    } finally {
      setLoading(false);
    }
  }, []);

  const loadStatements = useCallback(async (fromVal?: string, toVal?: string) => {
    setStmtLoading(true);
    try {
      const qs = new URLSearchParams();
      if (fromVal) qs.set("from", fromVal);
      if (toVal) qs.set("to", toVal);
      const q = qs.toString();
      const res = await fetch(`/api/accounting/statements${q ? `?${q}` : ""}`);
      const json = await res.json();
      if (res.ok && json.success) {
        setStatements(json.data);
      }
    } finally {
      setStmtLoading(false);
    }
  }, []);

  useEffect(() => {
    loadOverview();
    loadStatements();
  }, [loadOverview, loadStatements]);

  const handleInitCoa = async () => {
    setBusy(true);
    setError(null);
    setMsg(null);
    try {
      const res = await fetch("/api/accounting/coa/initialize", { method: "POST" });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setError(json.error || "Failed to initialize COA");
      } else {
        setMsg(`Chart of Accounts verified (${json.data.createdCount} newly created, ${json.data.totalAccounts} total).`);
        await loadOverview();
      }
    } catch (err: any) {
      setError(err.message || "Network error");
    } finally {
      setBusy(false);
    }
  };

  const handleActivateCutover = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setMsg(null);
    try {
      const res = await fetch("/api/accounting/cutover", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          confirmCutover: true,
          signOffNote: signOffNote.trim(),
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setError(json.error || "Cutover activation failed");
      } else {
        setCutoverOpen(false);
        setSignOffNote("");
        setMsg("Financial cutover activated cleanly.");
        await loadOverview();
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
            <BookOpen className="w-6 h-6 text-primary" />
            <span>Accounting, GL & Cutover</span>
          </h1>
          <p className="text-xs text-muted-foreground mt-0.5">
            Chart of Accounts, Trial Balance, Double-Entry Journals, D-4 Legacy Audit & Financial Cutover Gate
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button size="sm" variant="outline" onClick={handleInitCoa} disabled={busy} className="gap-1.5">
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Seed / Verify COA</span>
          </Button>
          {data && !data.cutoverStatus.isActivated && (
            <Button
              size="sm"
              variant="primary"
              onClick={() => setCutoverOpen(true)}
              disabled={!data.cutoverStatus.coaReady}
              className="gap-1.5 font-bold"
            >
              <ShieldCheck className="w-4 h-4" />
              <span>Activate Cutover</span>
            </Button>
          )}
        </div>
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

      {loading || !data ? (
        <Card className="p-8 text-center text-xs text-muted-foreground">Loading General Ledger...</Card>
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <Card variant="hero" className="p-4">
              <div className="text-[11px] text-zinc-400 font-semibold uppercase tracking-wider">Financial Cutover Gate</div>
              <div className="mt-1.5 flex items-center gap-2">
                <Badge variant={data.cutoverStatus.isActivated ? "success" : "warning"}>
                  {data.cutoverStatus.isActivated ? "ACTIVE" : "OFF (FAIL-CLOSED)"}
                </Badge>
              </div>
              {data.cutoverStatus.cutoverActivatedAt && (
                <div className="text-[11px] text-zinc-400 mt-1.5">
                  {new Date(data.cutoverStatus.cutoverActivatedAt).toLocaleString()}
                </div>
              )}
            </Card>
            <Card className="p-4">
              <div className="text-[11px] text-muted-foreground font-semibold uppercase tracking-wider">Chart of Accounts</div>
              <div className="text-xl font-bold text-foreground mt-1">
                {data.accounts.length} accounts
              </div>
              <div className="text-[11px] text-muted-foreground mt-0.5">
                {data.cutoverStatus.coaReady ? "All required accounts active" : `Missing: ${data.cutoverStatus.missingRequiredCodes.join(", ")}`}
              </div>
            </Card>
            <Card className="p-4">
              <div className="text-[11px] text-muted-foreground font-semibold uppercase tracking-wider">GL 1390 Clearing Balance</div>
              <div className="text-xl font-bold text-foreground mt-1">
                {formatCurrency(data.legacyInventoryAudit.gl1390Balance)}
              </div>
            </Card>
            <Card className="p-4">
              <div className="text-[11px] text-muted-foreground font-semibold uppercase tracking-wider">D-4 Legacy BatchItems</div>
              <div className="text-xl font-bold text-foreground mt-1">
                {data.legacyInventoryAudit.unverifiedLegacyCount} legacy batches
              </div>
              <div className="text-[11px] text-muted-foreground mt-0.5">
                {data.legacyInventoryAudit.nullPesewaBatchItemCount} BatchItems with null pesewas
              </div>
            </Card>
          </div>

          <div className="flex gap-2 border-b border-border pb-2 flex-wrap">
            <Button size="sm" variant={tab === "coa" ? "primary" : "outline"} onClick={() => setTab("coa")}>
              Trial Balance ({data.accounts.length})
            </Button>
            <Button size="sm" variant={tab === "statements" ? "primary" : "outline"} onClick={() => setTab("statements")}>
              Financial Statements
            </Button>
            <Button size="sm" variant={tab === "journals" ? "primary" : "outline"} onClick={() => setTab("journals")}>
              Journals ({data.recentJournals.length})
            </Button>
            <Button size="sm" variant={tab === "d4" ? "primary" : "outline"} onClick={() => setTab("d4")}>
              D-4 Batch Audit ({data.legacyInventoryAudit.totalBatches})
            </Button>
          </div>

          {tab === "coa" && (
            <Card className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-muted/40 border-b border-border text-left">
                  <tr>
                    <th className="p-3 font-bold">Code</th>
                    <th className="p-3 font-bold">Account Name</th>
                    <th className="p-3 font-bold">Category</th>
                    <th className="p-3 font-bold text-right">Debits</th>
                    <th className="p-3 font-bold text-right">Credits</th>
                    <th className="p-3 font-bold text-right">Net Balance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {accountsPg.paginatedItems.map((a) => (
                    <tr key={a.id} className="hover:bg-muted/20">
                      <td className="p-3 font-mono font-bold">{a.code}</td>
                      <td className="p-3 font-medium text-foreground">{a.name}</td>
                      <td className="p-3 text-muted-foreground">{a.category}</td>
                      <td className="p-3 text-right">{formatCurrency(a.totalDebit)}</td>
                      <td className="p-3 text-right">{formatCurrency(a.totalCredit)}</td>
                      <td className="p-3 text-right font-semibold">{formatCurrency(a.netBalance)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <Pagination
                page={accountsPg.page}
                pageSize={accountsPg.pageSize}
                totalItems={accountsPg.totalItems}
                onPageChange={accountsPg.setPage}
                onPageSizeChange={accountsPg.setPageSize}
                itemLabel="accounts"
                className="px-4 pb-4"
              />
            </Card>
          )}

          {tab === "statements" && (
            <div className="space-y-4">
              <Card className="p-3.5 flex flex-wrap items-end gap-3">
                <div className="w-44">
                  <Input
                    label="P&L From"
                    type="date"
                    value={stmtFrom}
                    onChange={(e) => setStmtFrom(e.target.value)}
                  />
                </div>
                <div className="w-44">
                  <Input
                    label="P&L / Balance Sheet As Of"
                    type="date"
                    value={stmtTo}
                    onChange={(e) => setStmtTo(e.target.value)}
                  />
                </div>
                <Button
                  size="sm"
                  variant="primary"
                  isLoading={stmtLoading}
                  onClick={() => loadStatements(stmtFrom, stmtTo)}
                >
                  Apply Date Filter
                </Button>
              </Card>

              {!statements ? (
                <Card className="p-8 text-center text-xs text-muted-foreground">Loading statements...</Card>
              ) : (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
                  {/* INCOME STATEMENT (P&L) */}
                  <Card className="p-4 space-y-3">
                    <div className="flex items-center justify-between border-b border-border pb-2">
                      <h3 className="font-semibold text-sm text-foreground">Income Statement (P&amp;L)</h3>
                      <Badge variant={statements.incomeStatement.netIncome >= 0 ? "success" : "destructive"}>
                        Net Income: {formatCurrency(statements.incomeStatement.netIncome)}
                      </Badge>
                    </div>
                    <div className="space-y-1">
                      <div className="font-bold text-foreground">Revenue</div>
                      {statements.incomeStatement.revenueLines.map((l) => (
                        <div key={l.code} className="flex justify-between text-muted-foreground">
                          <span>{l.code} {l.name}</span>
                          <span className="font-mono">{formatCurrency(l.amount)}</span>
                        </div>
                      ))}
                      <div className="flex justify-between font-bold text-foreground pt-1 border-t border-border">
                        <span>Total Revenue</span>
                        <span>{formatCurrency(statements.incomeStatement.totalRevenue)}</span>
                      </div>
                    </div>
                    <div className="space-y-1">
                      <div className="font-bold text-foreground">Cost of Goods Sold (COGS)</div>
                      {statements.incomeStatement.cogsLines.map((l) => (
                        <div key={l.code} className="flex justify-between text-muted-foreground">
                          <span>{l.code} {l.name}</span>
                          <span className="font-mono">{formatCurrency(l.amount)}</span>
                        </div>
                      ))}
                      <div className="flex justify-between font-bold text-foreground pt-1 border-t border-border">
                        <span>Gross Profit</span>
                        <span>{formatCurrency(statements.incomeStatement.grossProfit)}</span>
                      </div>
                    </div>
                    <div className="space-y-1">
                      <div className="font-bold text-foreground">Operating Expenses</div>
                      {statements.incomeStatement.operatingExpenseLines.map((l) => (
                        <div key={l.code} className="flex justify-between text-muted-foreground">
                          <span>{l.code} {l.name}</span>
                          <span className="font-mono">{formatCurrency(l.amount)}</span>
                        </div>
                      ))}
                      <div className="flex justify-between font-semibold text-sm text-foreground pt-2 border-t border-border">
                        <span>Net Income</span>
                        <span>{formatCurrency(statements.incomeStatement.netIncome)}</span>
                      </div>
                    </div>
                  </Card>

                  {/* BALANCE SHEET */}
                  <Card className="p-4 space-y-3">
                    <div className="flex items-center justify-between border-b border-border pb-2">
                      <h3 className="font-semibold text-sm text-foreground">Balance Sheet</h3>
                      <Badge variant={statements.balanceSheet.isBalanced ? "success" : "destructive"}>
                        {statements.balanceSheet.isBalanced
                          ? "BALANCED"
                          : `VARIANCE: ${formatCurrency(statements.balanceSheet.variance)}`}
                      </Badge>
                    </div>
                    <div className="space-y-1">
                      <div className="font-bold text-foreground">Assets</div>
                      {statements.balanceSheet.assetLines.map((l) => (
                        <div key={l.code} className="flex justify-between text-muted-foreground">
                          <span>{l.code} {l.name}</span>
                          <span className="font-mono">{formatCurrency(l.amount)}</span>
                        </div>
                      ))}
                      <div className="flex justify-between font-bold text-foreground pt-1 border-t border-border">
                        <span>Total Assets</span>
                        <span>{formatCurrency(statements.balanceSheet.totalAssets)}</span>
                      </div>
                    </div>
                    <div className="space-y-1">
                      <div className="font-bold text-foreground">Liabilities</div>
                      {statements.balanceSheet.liabilityLines.map((l) => (
                        <div key={l.code} className="flex justify-between text-muted-foreground">
                          <span>{l.code} {l.name}</span>
                          <span className="font-mono">{formatCurrency(l.amount)}</span>
                        </div>
                      ))}
                      <div className="flex justify-between font-bold text-foreground pt-1 border-t border-border">
                        <span>Total Liabilities</span>
                        <span>{formatCurrency(statements.balanceSheet.totalLiabilities)}</span>
                      </div>
                    </div>
                    <div className="space-y-1">
                      <div className="font-bold text-foreground">Equity</div>
                      {statements.balanceSheet.equityLines.map((l) => (
                        <div key={l.code} className="flex justify-between text-muted-foreground">
                          <span>{l.code} {l.name}</span>
                          <span className="font-mono">{formatCurrency(l.amount)}</span>
                        </div>
                      ))}
                      <div className="flex justify-between text-muted-foreground">
                        <span>Current &amp; Retained Net Income</span>
                        <span className="font-mono">{formatCurrency(statements.balanceSheet.cumulativeNetIncome)}</span>
                      </div>
                      <div className="flex justify-between font-semibold text-sm text-foreground pt-2 border-t border-border">
                        <span>Total Liabilities &amp; Equity</span>
                        <span>{formatCurrency(statements.balanceSheet.totalLiabilitiesAndEquity)}</span>
                      </div>
                    </div>
                  </Card>
                </div>
              )}
            </div>
          )}

          {tab === "journals" && (
            <div className="space-y-3">
              {data.recentJournals.length === 0 ? (
                <Card className="p-8 text-center text-xs text-muted-foreground">No journal transactions posted yet.</Card>
              ) : (
                <>
                  {journalsPg.paginatedItems.map((j) => (
                    <Card key={j.id} className="p-4 space-y-2 text-xs">
                      <div className="flex items-center justify-between">
                        <div>
                          <span className="font-semibold text-foreground">{j.transactionNumber}</span>
                          {" · "}
                          <span className="text-muted-foreground">{j.description}</span>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="text-muted-foreground">{new Date(j.transactionDate).toLocaleString()}</span>
                          <Badge variant={j.status === "POSTED" ? "success" : "secondary"}>{j.status}</Badge>
                        </div>
                      </div>
                      <div className="border-t border-border pt-2 space-y-1">
                        {j.entries.map((e) => (
                          <div key={e.id} className="flex justify-between text-muted-foreground">
                            <span>
                              {e.account.code} {e.account.name} {e.description ? `— ${e.description}` : ""}
                            </span>
                            <span className="font-mono text-foreground">
                              {e.debit > 0 ? `DR ${formatCurrency(e.debit)}` : `CR ${formatCurrency(e.credit)}`}
                            </span>
                          </div>
                        ))}
                      </div>
                    </Card>
                  ))}
                  <Pagination
                    page={journalsPg.page}
                    pageSize={journalsPg.pageSize}
                    totalItems={journalsPg.totalItems}
                    onPageChange={journalsPg.setPage}
                    onPageSizeChange={journalsPg.setPageSize}
                    itemLabel="journal entries"
                  />
                </>
              )}
            </div>
          )}

          {tab === "d4" && (
            <div className="space-y-2">
              {batchesPg.paginatedItems.map((b) => (
                <Card key={b.id} className="p-3.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div>
                    <div className="font-bold text-foreground">{b.reference}</div>
                    <div className="text-muted-foreground">
                      Status: {b.status} · History: {b.salesHistoryStatus} · Shipment Linked: {b.shipmentItemId ? "Yes" : "No (Legacy)"}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="font-semibold text-foreground">{formatCurrency(b.totalInvestment)}</div>
                    <div className="text-muted-foreground">
                      Purchase: {formatCurrency(b.purchaseCost)} · Addl: {formatCurrency(b.additionalCosts)}
                    </div>
                  </div>
                </Card>
              ))}
              <Pagination
                page={batchesPg.page}
                pageSize={batchesPg.pageSize}
                totalItems={batchesPg.totalItems}
                onPageChange={batchesPg.setPage}
                onPageSizeChange={batchesPg.setPageSize}
                itemLabel="batches"
              />
            </div>
          )}
        </>
      )}

      {/* ACTIVATE CUTOVER SHEET */}
      <Sheet
        isOpen={cutoverOpen}
        onClose={() => setCutoverOpen(false)}
        title="Activate Financial Cutover"
        description="Enables live GL posting for supplier invoices, receipts, expenses, and landed cost (irreversible)"
      >
        <form onSubmit={handleActivateCutover} className="space-y-4 pt-2 text-xs">
          <div className="p-3 rounded-xl bg-warning/10 text-warning font-semibold">
            Confirm that COA is verified, GL 1390 opening balance is reconciled ({formatCurrency(data?.legacyInventoryAudit.gl1390Balance || 0)}), and legacy inventory batches have been reviewed.
          </div>
          <Input
            label="Product Owner / Accountant Sign-Off Note"
            value={signOffNote}
            onChange={(e) => setSignOffNote(e.target.value)}
            placeholder="e.g. COA verified, D-4 legacy batches sold out (0 remaining), GL 1390 = 0.00"
            required
          />
          <div className="flex gap-3">
            <Button type="button" variant="outline" className="flex-1" onClick={() => setCutoverOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" className="flex-1 font-bold" isLoading={busy}>
              Confirm Cutover Activation
            </Button>
          </div>
        </form>
      </Sheet>
    </div>
  );
}
