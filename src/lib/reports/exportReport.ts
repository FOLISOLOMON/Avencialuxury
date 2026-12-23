import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";

export interface ExecutiveReportPayload {
  periodLabel: string;
  scopeLabel?: string;
  generatedAt: Date;
  currency?: string;
  summary: {
    totalRevenue: number;
    grossSales?: number;
    totalDiscounts?: number;
    totalRefunds?: number;
    totalCogs: number;
    totalGrossProfit: number;
    grossMarginPercent: number;
    totalExpenses: number;
    netProfit: number;
    validSalesCount: number;
    avgOrderValue: number;
    cashCollected?: number;
    legacyUnrecordedUpfront?: number;
    cashRefunded?: number;
    netCashCollected?: number;
    outstandingBalances?: number;
    orderCounts?: {
      activeTotal: number;
      completed: number;
      partial: number;
      unpaid: number;
      refunded: number;
      voided: number;
    };
    reconciliationStatus?: {
      allPassed: boolean;
      discrepancies: string[];
    };
  };
  paymentBreakdown: Array<{
    method: string;
    count: number;
    orderCount?: number;
    amount: number;
    sharePercent: number;
  }>;
  topProducts: Array<{
    name: string;
    sku: string;
    unitsSold: number;
    revenue: number;
    cost: number;
    profit: number;
    marginPercent: number;
  }>;
  expenseCategories: Array<{
    category: string;
    count: number;
    amount: number;
    sharePercent: number;
  }>;
  expenseItems: Array<{
    date: string;
    category: string;
    description: string;
    amount: number;
  }>;
  inventory: {
    totalUnits: number;
    skuCount: number;
    costValuation: number;
    retailValue: number;
    unrealizedMargin: number;
    lowStockCount: number;
    outOfStockCount: number;
    watchlist: Array<{
      name: string;
      category: string;
      remainingStock: number;
      costValue: number;
    }>;
  };
  batchComparison?: Array<{
    reference: string;
    status: string;
    purchasedUnits: number;
    remainingUnits: number;
    soldUnits?: number;
    sellThroughPct: number;
    totalInvestment: number;
    grossSales?: number;
    discounts?: number;
    refunds?: number;
    revenue: number;
    profit: number;
    marginPercent: number;
    linkedExpenses: number;
    netProfit: number;
  }>;
}

function fmtMoney(amount: number, currency = "GHS"): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  const formatted = Math.abs(safe).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `${safe < 0 ? "-" : ""}${currency} ${formatted}`;
}

function getFileDateStamp(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function exportExecutiveReportPdf(payload: ExecutiveReportPayload): void {
  const currency = payload.currency || "GHS";
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 14;

  // 1. Clean Obsidian Executive Header Banner (White sheet, zero UI chrome)
  doc.setFillColor(17, 17, 20);
  doc.rect(0, 0, pageWidth, 34, "F");

  doc.setTextColor(250, 250, 250);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(16);
  doc.text("AVENCIA", margin, 14);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  doc.setTextColor(209, 209, 217);
  doc.text("Executive Financial & Sales Report", margin, 21);

  doc.setFontSize(8.5);
  doc.setTextColor(180, 180, 190);
  doc.text(`Period: ${payload.periodLabel}`, pageWidth - margin, 11, { align: "right" });
  doc.text(`Scope: ${payload.scopeLabel || "All Batches (Company-Wide)"}`, pageWidth - margin, 17, { align: "right" });
  doc.text(
    `Generated: ${payload.generatedAt.toLocaleString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    })}`,
    pageWidth - margin,
    23,
    { align: "right" }
  );
  doc.text(`Reporting Currency: ${currency}`, pageWidth - margin, 29, { align: "right" });

  let cursorY = 42;

  const drawSectionHeading = (title: string) => {
    if (cursorY > pageHeight - 36) {
      doc.addPage();
      cursorY = 18;
    }
    doc.setFont("helvetica", "bold");
    doc.setFontSize(11);
    doc.setTextColor(17, 17, 20);
    doc.text(title, margin, cursorY);
    cursorY += 3;
  };

  // Section 1: Financial Summary
  drawSectionHeading("1. Financial Summary");
  const s = payload.summary;
  const grossSales = s.grossSales ?? s.totalRevenue;
  const totalDiscounts = s.totalDiscounts ?? 0;
  const totalRefunds = s.totalRefunds ?? 0;
  const countsLabel = s.orderCounts
    ? `${s.orderCounts.activeTotal} orders (${s.orderCounts.completed} paid, ${s.orderCounts.partial} partial, ${s.orderCounts.unpaid} unpaid)`
    : `${s.validSalesCount} active orders`;

  const financialRows: Array<[string, string, string]> = [
    ["Gross Sales", fmtMoney(grossSales, currency), countsLabel],
    ["Discounts Deducted", `- ${fmtMoney(totalDiscounts, currency)}`, grossSales > 0 ? `${Math.round((totalDiscounts / grossSales) * 100)}% discount rate` : "0%"],
    ["Refunds Reversed", `- ${fmtMoney(totalRefunds, currency)}`, s.orderCounts ? `${s.orderCounts.refunded} refunded orders` : "Linked sale reversals"],
    ["Net Sales Revenue", fmtMoney(s.totalRevenue, currency), "Gross Sales - Discounts - Refunds"],
    ["FIFO COGS", fmtMoney(s.totalCogs, currency), s.totalRevenue > 0 ? `${Math.round((s.totalCogs / s.totalRevenue) * 100)}% of net sales` : "0% of net sales"],
    ["Gross Profit", fmtMoney(s.totalGrossProfit, currency), `${s.grossMarginPercent}% gross margin`],
    ["Operating Expenses", fmtMoney(s.totalExpenses, currency), s.totalRevenue > 0 ? `${Math.round((s.totalExpenses / s.totalRevenue) * 100)}% overhead ratio` : "0% overhead"],
    ["Net Profit", fmtMoney(s.netProfit, currency), "Gross profit minus operating expenses"],
    ["Average Order Value", fmtMoney(s.avgOrderValue, currency), "Per active order"],
  ];

  autoTable(doc, {
    startY: cursorY,
    margin: { left: margin, right: margin },
    theme: "grid",
    head: [["Metric", "Figure", "Notes / Ratio"]],
    body: financialRows,
    headStyles: { fillColor: [17, 17, 20], textColor: [250, 250, 250], fontSize: 8.5, fontStyle: "bold" },
    bodyStyles: { fontSize: 8.5, textColor: [24, 24, 27] },
    alternateRowStyles: { fillColor: [248, 248, 250] },
    columnStyles: {
      1: { halign: "right", fontStyle: "bold" },
      2: { halign: "right", textColor: [82, 82, 91] },
    },
  });
  cursorY = ((doc as any).lastAutoTable?.finalY ?? cursorY) + 9;

  // Section 2: Payment & Reconciliation Summary
  drawSectionHeading("2. Payment Summary");
  const paymentRows: Array<[string, string, string]> = [
    ["Total Actual Cash Collected", fmtMoney(s.cashCollected ?? 0, currency), "Sum of valid recorded payment transactions"],
    ["Actual Cash Refunded", fmtMoney(s.cashRefunded ?? 0, currency), "Outflow on recorded cash/mobile refunds"],
    ["Net Cash Flow", fmtMoney(s.netCashCollected ?? (s.cashCollected ?? 0) - (s.cashRefunded ?? 0), currency), "Actual cash collected minus cash refunded"],
    ["Outstanding Customer Balances", fmtMoney(s.outstandingBalances ?? 0, currency), "Unpaid & partial order receivables"],
  ];
  if (s.legacyUnrecordedUpfront && s.legacyUnrecordedUpfront > 0) {
    paymentRows.push([
      "Legacy Pre-Ledger Upfront Cash",
      fmtMoney(s.legacyUnrecordedUpfront, currency),
      "Historical checkout receipts prior to payment table",
    ]);
  }
  if (s.reconciliationStatus) {
    paymentRows.push([
      "Financial Reconciliation Check",
      s.reconciliationStatus.allPassed ? "RECONCILED" : "VARIANCE DETECTED",
      s.reconciliationStatus.allPassed
        ? "Sales = Products = Batches = Payments (pesewas)"
        : s.reconciliationStatus.discrepancies.slice(0, 2).join("; "),
    ]);
  }

  autoTable(doc, {
    startY: cursorY,
    margin: { left: margin, right: margin },
    theme: "grid",
    head: [["Cash & Receivables Metric", "Amount / Status", "Notes"]],
    body: paymentRows,
    headStyles: { fillColor: [17, 17, 20], textColor: [250, 250, 250], fontSize: 8.5, fontStyle: "bold" },
    bodyStyles: { fontSize: 8.5, textColor: [24, 24, 27] },
    alternateRowStyles: { fillColor: [248, 248, 250] },
    columnStyles: {
      1: { halign: "right", fontStyle: "bold" },
      2: { halign: "right", textColor: [82, 82, 91] },
    },
  });
  cursorY = ((doc as any).lastAutoTable?.finalY ?? cursorY) + 9;

  // Section 3: Payment Method Breakdown (Actual Payments Received)
  drawSectionHeading("3. Payment Method Breakdown");
  autoTable(doc, {
    startY: cursorY,
    margin: { left: margin, right: margin },
    theme: "grid",
    head: [["Payment Method", "Transactions", "Orders", "Amount Collected", "Share (%)"]],
    body:
      payload.paymentBreakdown.length > 0
        ? payload.paymentBreakdown.map((p) => [
            p.method,
            String(p.count),
            String(p.orderCount ?? p.count),
            fmtMoney(p.amount, currency),
            `${p.sharePercent}%`,
          ])
        : [["No recorded payment transactions in this period", "0", "0", fmtMoney(0, currency), "0%"]],
    headStyles: { fillColor: [17, 17, 20], textColor: [250, 250, 250], fontSize: 8.5, fontStyle: "bold" },
    bodyStyles: { fontSize: 8.5, textColor: [24, 24, 27] },
    alternateRowStyles: { fillColor: [248, 248, 250] },
    columnStyles: {
      1: { halign: "right" },
      2: { halign: "right" },
      3: { halign: "right", fontStyle: "bold" },
      4: { halign: "right" },
    },
  });
  cursorY = ((doc as any).lastAutoTable?.finalY ?? cursorY) + 9;

  // Section 4: Top-Selling Fragrances
  drawSectionHeading("4. Top-Selling Product Performance");
  autoTable(doc, {
    startY: cursorY,
    margin: { left: margin, right: margin },
    theme: "grid",
    head: [["Product", "SKU", "Units", "Revenue", "FIFO Cost", "Profit", "Margin"]],
    body:
      payload.topProducts.length > 0
        ? payload.topProducts.slice(0, 25).map((item) => [
            item.name,
            item.sku || "-",
            String(item.unitsSold),
            fmtMoney(item.revenue, currency),
            fmtMoney(item.cost, currency),
            fmtMoney(item.profit, currency),
            `${item.marginPercent}%`,
          ])
        : [["No product sales recorded in this period", "-", "0", fmtMoney(0, currency), fmtMoney(0, currency), fmtMoney(0, currency), "0%"]],
    headStyles: { fillColor: [17, 17, 20], textColor: [250, 250, 250], fontSize: 8, fontStyle: "bold" },
    bodyStyles: { fontSize: 8, textColor: [24, 24, 27] },
    alternateRowStyles: { fillColor: [248, 248, 250] },
    columnStyles: {
      2: { halign: "right" },
      3: { halign: "right", fontStyle: "bold" },
      4: { halign: "right" },
      5: { halign: "right", fontStyle: "bold" },
      6: { halign: "right" },
    },
  });
  cursorY = ((doc as any).lastAutoTable?.finalY ?? cursorY) + 9;

  // Section 5: Operating Expenses Schedule
  drawSectionHeading("5. Operating Expenses Schedule");
  autoTable(doc, {
    startY: cursorY,
    margin: { left: margin, right: margin },
    theme: "grid",
    head: [["Date", "Category", "Description", "Amount"]],
    body:
      payload.expenseItems.length > 0
        ? payload.expenseItems.slice(0, 30).map((e) => [
            e.date,
            e.category,
            e.description,
            fmtMoney(e.amount, currency),
          ])
        : [["-", "-", "No operating expenses recorded in period", fmtMoney(0, currency)]],
    headStyles: { fillColor: [17, 17, 20], textColor: [250, 250, 250], fontSize: 8.5, fontStyle: "bold" },
    bodyStyles: { fontSize: 8.5, textColor: [24, 24, 27] },
    alternateRowStyles: { fillColor: [248, 248, 250] },
    columnStyles: {
      3: { halign: "right", fontStyle: "bold" },
    },
  });
  cursorY = ((doc as any).lastAutoTable?.finalY ?? cursorY) + 9;

  // Section 6: Inventory Valuation & Low-Stock Watchlist
  const inv = payload.inventory;
  drawSectionHeading("6. Inventory Valuation & Stock Health");
  autoTable(doc, {
    startY: cursorY,
    margin: { left: margin, right: margin },
    theme: "grid",
    head: [["Inventory Metric", "Value", "Stock Status Summary"]],
    body: [
      ["Total Physical Inventory", `${inv.totalUnits} units`, `Across ${inv.skuCount} product lines`],
      ["FIFO Cost Valuation", fmtMoney(inv.costValuation, currency), "Active stock book value"],
      ["Potential Retail Value", fmtMoney(inv.retailValue, currency), "At current selling prices"],
      ["Unrealized Gross Margin Potential", fmtMoney(inv.unrealizedMargin, currency), `${inv.lowStockCount} low stock · ${inv.outOfStockCount} out of stock`],
    ],
    headStyles: { fillColor: [17, 17, 20], textColor: [250, 250, 250], fontSize: 8.5, fontStyle: "bold" },
    bodyStyles: { fontSize: 8.5, textColor: [24, 24, 27] },
    alternateRowStyles: { fillColor: [248, 248, 250] },
    columnStyles: {
      1: { halign: "right", fontStyle: "bold" },
      2: { halign: "right", textColor: [82, 82, 91] },
    },
  });
  cursorY = ((doc as any).lastAutoTable?.finalY ?? cursorY) + 8;

  if (inv.watchlist.length > 0) {
    drawSectionHeading("Restock Watchlist (Low & Out of Stock)");
    autoTable(doc, {
      startY: cursorY,
      margin: { left: margin, right: margin },
      theme: "grid",
      head: [["Product", "Category", "Remaining Stock", "Cost Value"]],
      body: inv.watchlist.slice(0, 25).map((w) => [
        w.name,
        w.category || "Uncategorized",
        `${w.remainingStock} units`,
        fmtMoney(w.costValue, currency),
      ]),
      headStyles: { fillColor: [39, 39, 42], textColor: [250, 250, 250], fontSize: 8, fontStyle: "bold" },
      bodyStyles: { fontSize: 8, textColor: [24, 24, 27] },
      alternateRowStyles: { fillColor: [248, 248, 250] },
      columnStyles: {
        2: { halign: "right" },
        3: { halign: "right", fontStyle: "bold" },
      },
    });
    cursorY = ((doc as any).lastAutoTable?.finalY ?? cursorY) + 9;
  }

  // Section 7: Batch-by-Batch Performance Comparison (when company-wide)
  if (payload.batchComparison && payload.batchComparison.length > 0) {
    drawSectionHeading("7. Batch Performance");
    autoTable(doc, {
      startY: cursorY,
      margin: { left: margin, right: margin },
      theme: "grid",
      head: [
        [
          "Batch",
          "Status",
          "Units (Sold/Rem)",
          "Sell-Thru",
          "Invest",
          "Gross Sales",
          "Disc",
          "Ref",
          "Net Sales",
          "Gross Prof",
          "Net Prof",
        ],
      ],
      body: payload.batchComparison.map((b) => {
        const sold = b.soldUnits ?? Math.max(0, b.purchasedUnits - b.remainingUnits);
        return [
          b.reference,
          b.status,
          `${sold}/${b.purchasedUnits} (${b.remainingUnits} rem)`,
          `${b.sellThroughPct}%`,
          fmtMoney(b.totalInvestment, currency),
          fmtMoney(b.grossSales ?? b.revenue + (b.discounts ?? 0) + (b.refunds ?? 0), currency),
          fmtMoney(b.discounts ?? 0, currency),
          fmtMoney(b.refunds ?? 0, currency),
          fmtMoney(b.revenue, currency),
          fmtMoney(b.profit, currency),
          fmtMoney(b.netProfit, currency),
        ];
      }),
      headStyles: { fillColor: [17, 17, 20], textColor: [250, 250, 250], fontSize: 6.5, fontStyle: "bold" },
      bodyStyles: { fontSize: 6.5, textColor: [24, 24, 27] },
      alternateRowStyles: { fillColor: [248, 248, 250] },
      columnStyles: {
        2: { halign: "right" },
        3: { halign: "right" },
        4: { halign: "right" },
        5: { halign: "right" },
        6: { halign: "right" },
        7: { halign: "right" },
        8: { halign: "right", fontStyle: "bold" },
        9: { halign: "right" },
        10: { halign: "right", fontStyle: "bold" },
      },
    });
  }

  // Document Footers across all pages
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setDrawColor(228, 228, 233);
    doc.line(margin, pageHeight - 12, pageWidth - margin, pageHeight - 12);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(113, 113, 122);
    doc.text("Avencia Business OS · Confidential Financial Report", margin, pageHeight - 7);
    doc.text(`Page ${p} of ${totalPages}`, pageWidth - margin, pageHeight - 7, { align: "right" });
  }

  doc.save(`Avencia-Executive-Report-${getFileDateStamp(payload.generatedAt)}.pdf`);
}

function escapeCsv(val: string | number): string {
  const s = String(val ?? "");
  if (/[",\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function exportExecutiveReportCsv(payload: ExecutiveReportPayload): void {
  const currency = payload.currency || "GHS";
  const rows: string[][] = [
    [
      "AVENCIA EXECUTIVE REPORT",
      payload.periodLabel,
      payload.scopeLabel || "All Batches (Company-Wide)",
      `Generated ${payload.generatedAt.toISOString()}`,
    ],
    [],
    ["EXECUTIVE P&L SUMMARY", "Amount", "Notes"],
    ["Gross Sales (Original Subtotal)", fmtMoney(payload.summary.grossSales ?? payload.summary.totalRevenue, currency), `${payload.summary.validSalesCount} active orders`],
    ["Discounts Deducted", fmtMoney(-(payload.summary.totalDiscounts ?? 0), currency), "Allocated proportionally across items"],
    ["Refunds Reversed", fmtMoney(-(payload.summary.totalRefunds ?? 0), currency), "Non-destructive reversal records"],
    ["Net Sales Revenue", fmtMoney(payload.summary.totalRevenue, currency), "Gross Sales - Discounts - Refunds"],
    ["FIFO COGS (Net)", fmtMoney(payload.summary.totalCogs, currency), ""],
    ["Gross Profit", fmtMoney(payload.summary.totalGrossProfit, currency), `${payload.summary.grossMarginPercent}% gross margin`],
    ["Operating Expenses", fmtMoney(payload.summary.totalExpenses, currency), ""],
    ["Net Realized Profit", fmtMoney(payload.summary.netProfit, currency), ""],
    ["Average Order Value", fmtMoney(payload.summary.avgOrderValue, currency), ""],
    ...(payload.summary.cashCollected !== undefined
      ? [
          ["Actual Cash Collected", fmtMoney(payload.summary.cashCollected, currency), "Recorded payment transactions"],
          ["Actual Cash Refunded", fmtMoney(payload.summary.cashRefunded ?? 0, currency), ""],
          ["Net Cash Flow", fmtMoney(payload.summary.netCashCollected ?? payload.summary.cashCollected, currency), ""],
          ["Outstanding Balances", fmtMoney(payload.summary.outstandingBalances ?? 0, currency), ""],
          ...(payload.summary.legacyUnrecordedUpfront && payload.summary.legacyUnrecordedUpfront > 0
            ? [["Legacy Pre-Ledger Upfront Cash", fmtMoney(payload.summary.legacyUnrecordedUpfront, currency), "Informational historical receipts"]]
            : []),
        ]
      : []),
    ...(payload.summary.reconciliationStatus
      ? [
          [
            "Reconciliation Check",
            payload.summary.reconciliationStatus.allPassed ? "RECONCILED" : "VARIANCE",
            payload.summary.reconciliationStatus.discrepancies.join("; ") || "Sales = Products = Batches = Payments",
          ],
        ]
      : []),
    [],
    ["PAYMENT METHOD BREAKDOWN", "Transactions", "Orders", "Amount Collected", "Share (%)"],
    ...payload.paymentBreakdown.map((p) => [
      p.method,
      String(p.count),
      String(p.orderCount ?? p.count),
      fmtMoney(p.amount, currency),
      `${p.sharePercent}%`,
    ]),
    [],
    ["TOP SELLING PRODUCTS", "SKU", "Units Sold", "Revenue", "Cost", "Profit", "Margin (%)"],
    ...payload.topProducts.map((p) => [
      p.name,
      p.sku || "-",
      String(p.unitsSold),
      fmtMoney(p.revenue, currency),
      fmtMoney(p.cost, currency),
      fmtMoney(p.profit, currency),
      `${p.marginPercent}%`,
    ]),
    [],
    ["OPERATING EXPENSES", "Category", "Description", "Amount"],
    ...(payload.expenseItems.length > 0
      ? payload.expenseItems.map((e) => [e.date, e.category, e.description, fmtMoney(e.amount, currency)])
      : [["-", "-", "No expenses recorded in period", fmtMoney(0, currency)]]),
    ...(payload.batchComparison && payload.batchComparison.length > 0
      ? [
          [],
          ["BATCH PERFORMANCE", "Status", "Purchased", "Sold", "Remaining", "Sell-Through", "Investment", "Gross Sales", "Discounts", "Refunds", "Net Sales", "Gross Profit", "Net Profit"],
          ...payload.batchComparison.map((b) => {
            const sold = b.soldUnits ?? Math.max(0, b.purchasedUnits - b.remainingUnits);
            return [
              b.reference,
              b.status,
              String(b.purchasedUnits),
              String(sold),
              String(b.remainingUnits),
              `${b.sellThroughPct}%`,
              fmtMoney(b.totalInvestment, currency),
              fmtMoney(b.grossSales ?? b.revenue + (b.discounts ?? 0) + (b.refunds ?? 0), currency),
              fmtMoney(b.discounts ?? 0, currency),
              fmtMoney(b.refunds ?? 0, currency),
              fmtMoney(b.revenue, currency),
              fmtMoney(b.profit, currency),
              fmtMoney(b.netProfit, currency),
            ];
          }),
        ]
      : []),
  ];

  const csvContent =
    "\uFEFF" + rows.map((r) => r.map((c) => escapeCsv(c)).join(",")).join("\r\n");
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.setAttribute("download", `Avencia-Executive-Report-${getFileDateStamp(payload.generatedAt)}.csv`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
