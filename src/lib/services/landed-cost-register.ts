import { prisma, ensureDefaultBusiness } from "@/lib/db/prisma";
import { parseDecimalToPesewasStrict } from "@/lib/financial/pesewa";
import {
  computeLandedCostCapState,
  LANDED_COST_CLEARING_ACCOUNT,
} from "./landed-cost-allocation";
import {
  ELIGIBLE_LANDED_COST_CATEGORIES,
  LandedCostCategory,
  LandedCostClassificationStatus,
} from "./landed-cost-classification";

/**
 * Stage 4D.6: Authoritative Landed-Cost Clearing Register & Reconciliation (Account 1390)
 *
 * Strictly read-only: never mutates allocations, reversals, corrections, journals, or inventory.
 * Reuses computeLandedCostCapState from Stage 4D.4 (zero duplicate financial math).
 */

export type LandedCostReconciliationStatus =
  | "RECONCILED"
  | "OUTSTANDING_CLEARING"
  | "BLOCKED_OR_MANUAL_REVIEW"
  | "RECONCILIATION_EXCEPTION";

export interface LandedCostClearingRegisterFilter {
  businessId: string;
  supplierId?: string | null;
  invoiceId?: string | null;
  targetShipmentId?: string | null;
  classificationStatus?: LandedCostClassificationStatus | null;
  reconciliationStatus?: LandedCostReconciliationStatus | null;
  hasOutstandingClearing?: boolean | null;
  onlyAllocated?: boolean | null;
  onlyReversed?: boolean | null;
  onlyManualReview?: boolean | null;
  page?: number;
  pageSize?: number;
}

export interface ClearingRegisterEntry {
  invoiceId: string;
  invoiceNumber: string;
  invoiceStatus: string;
  invoiceLineId: string;
  lineNumber: number;
  lineType: string;
  postingStatus: string;
  businessId: string;
  supplierId: string;
  supplierName: string | null;
  category: LandedCostCategory | null;
  classificationStatus: LandedCostClassificationStatus | null;
  eligibleForCapitalization: boolean;
  targetShipmentId: string | null;
  targetShipmentNumber: string | null;
  originalAmountPesewas: bigint;
  postedAmountPesewas: bigint;
  grossAllocatedPesewas: bigint;
  reversedAllocatedPesewas: bigint;
  netAllocatedPesewas: bigint;
  outstanding1390Pesewas: bigint;
  receiptCapPesewas: bigint;
  remainingAllocatablePesewas: bigint;
  receiptProgress: {
    acceptedUnits: number;
    expectedTotalUnits: number;
  };
  allocationCount: number;
  reversalCount: number;
  correctionCount: number;
  financialEventIds: string[];
  journalTransactionIds: string[];
  reconciliationStatus: LandedCostReconciliationStatus;
  reconciliationExceptions: string[];
}

export interface LandedCostRegisterDeps {
  ensureDefaultBusiness: (businessId: string) => Promise<any>;
}

const DEFAULT_DEPS: LandedCostRegisterDeps = {
  ensureDefaultBusiness,
};

/**
 * Pure reconciliation & register entry builder for a single landed-cost / Import VAT invoice line.
 */
export function buildClearingRegisterEntry(params: {
  line: any;
  journalsById: Map<string, any>;
}): ClearingRegisterEntry {
  const { line, journalsById } = params;
  const invoice = line.invoice;
  const cls = line.landedCostClassification ?? null;
  const shipment = cls?.targetShipment ?? line.targetShipment ?? null;
  const allocations: any[] = line.landedCostAllocations ?? [];
  const reversals: any[] = line.landedCostAllocationReversals ?? [];
  const corrections: any[] = [];
  for (const a of allocations) {
    if (Array.isArray(a.sourceCorrections)) {
      corrections.push(...a.sourceCorrections);
    }
  }

  const exceptions: string[] = [];
  const originalAmountPesewas = BigInt(line.amountPesewas ?? 0);
  const isPosted1390 =
    line.lineType === "LANDED_COST" &&
    line.postingStatus === "LINE_POSTED" &&
    line.debitAccountCode === LANDED_COST_CLEARING_ACCOUNT;
  const postedAmountPesewas = isPosted1390 ? originalAmountPesewas : 0n;

  const grossAllocatedPesewas: bigint = allocations.reduce(
    (acc: bigint, a: any) => acc + BigInt(a.allocatedAmountPesewas ?? 0),
    0n
  );
  const reversedAllocatedPesewas: bigint = reversals.reduce(
    (acc: bigint, r: any) => acc + BigInt(r.reversedAmountPesewas ?? 0),
    0n
  );
  const netAllocatedPesewas: bigint = grossAllocatedPesewas - reversedAllocatedPesewas;

  if (netAllocatedPesewas < 0n) {
    exceptions.push("NEGATIVE_NET_ALLOCATION");
  }
  if (netAllocatedPesewas > postedAmountPesewas && (grossAllocatedPesewas > 0n || isPosted1390)) {
    exceptions.push("ALLOCATION_EXCEEDS_POSTED_AMOUNT");
  }

  // Receipt progress from POSTED receipt items on target shipment
  let acceptedUnits = 0;
  const expectedTotalUnits = Number(shipment?.expectedTotalUnits ?? 0);
  if (shipment && Array.isArray(shipment.receipts)) {
    for (const r of shipment.receipts) {
      if (r.status === "POSTED" && Array.isArray(r.items)) {
        for (const ri of r.items) {
          if (ri.valuationStatus === "POSTED") {
            acceptedUnits += Number(ri.acceptedUnits ?? 0);
          }
        }
      }
    }
  }

  let receiptCapPesewas = 0n;
  let remainingAllocatablePesewas = 0n;

  if (isPosted1390 && expectedTotalUnits > 0 && acceptedUnits <= expectedTotalUnits) {
    try {
      const capState = computeLandedCostCapState({
        postedLineAmountPesewas: postedAmountPesewas,
        frozenDenominatorUnits: expectedTotalUnits,
        cumulativeAcceptedUnits: acceptedUnits,
        grossAllocatedPesewas,
        reversedAllocatedPesewas:
          reversedAllocatedPesewas <= grossAllocatedPesewas ? reversedAllocatedPesewas : grossAllocatedPesewas,
      });
      receiptCapPesewas = capState.capPesewas;
      remainingAllocatablePesewas = capState.remainingAllocatablePesewas;
    } catch {
      exceptions.push("CAP_STATE_CALCULATION_ERROR");
    }
  } else if (acceptedUnits > expectedTotalUnits && expectedTotalUnits > 0) {
    exceptions.push("ACCEPTED_UNITS_EXCEED_FROZEN_DENOMINATOR");
  }

  if (expectedTotalUnits > 0 && netAllocatedPesewas > receiptCapPesewas && netAllocatedPesewas > 0n) {
    exceptions.push("ALLOCATION_EXCEEDS_RECEIPT_CAP");
  }

  const financialEventIds = new Set<string>();
  const journalTransactionIds = new Set<string>();
  const allocatedSumByJournalId = new Map<string, bigint>();

  // Validate allocation provenance, scope, inventory, and journal linkage
  for (const a of allocations) {
    if (line.targetShipmentId && a.shipmentId !== line.targetShipmentId) {
      exceptions.push(`ALLOCATION_OUTSIDE_SHIPMENT_SCOPE:${a.id}`);
    }
    if (!a.financialEventId) {
      exceptions.push(`MISSING_ALLOCATION_FINANCIAL_EVENT:${a.id}`);
    } else {
      financialEventIds.add(a.financialEventId);
    }
    if (!a.journalTransactionId) {
      exceptions.push(`MISSING_ALLOCATION_JOURNAL:${a.id}`);
    } else {
      journalTransactionIds.add(a.journalTransactionId);
      allocatedSumByJournalId.set(
        a.journalTransactionId,
        (allocatedSumByJournalId.get(a.journalTransactionId) ?? 0n) +
          BigInt(a.allocatedAmountPesewas ?? 0)
      );
      const j = journalsById.get(a.journalTransactionId);
      if (!j) {
        exceptions.push(`JOURNAL_NOT_FOUND:${a.journalTransactionId}`);
      } else {
        if (j.status !== "POSTED") {
          exceptions.push(`UNPOSTED_JOURNAL:${j.id}`);
        }
        const debitSum = (j.entries || []).reduce(
          (s: bigint, e: any) => s + parseDecimalToPesewasStrict(String(e.debit ?? "0")),
          0n
        );
        const creditSum = (j.entries || []).reduce(
          (s: bigint, e: any) => s + parseDecimalToPesewasStrict(String(e.credit ?? "0")),
          0n
        );
        if (debitSum !== creditSum || debitSum <= 0n) {
          exceptions.push(`UNBALANCED_JOURNAL:${j.id}`);
        }
      }
    }
    if (
      !a.batchItem ||
      a.batchItem.totalCostPesewas === null ||
      a.batchItem.totalCostPesewas === undefined
    ) {
      exceptions.push(`UNVERIFIED_LEGACY_BATCH_ITEM:${a.batchItemId}`);
    }
    if (!a.receiptItem || a.receiptItem.valuationStatus !== "POSTED") {
      exceptions.push(`MISSING_POSTED_RECEIPT_PROVENANCE:${a.receiptItemId}`);
    }
  }

  for (const [jId, allocSum] of allocatedSumByJournalId.entries()) {
    const j = journalsById.get(jId);
    if (j) {
      const debitSum = (j.entries || []).reduce(
        (s: bigint, e: any) => s + parseDecimalToPesewasStrict(String(e.debit ?? "0")),
        0n
      );
      if (allocSum > debitSum) {
        exceptions.push(`JOURNAL_AMOUNT_UNDERSTATED:${jId}`);
      }
    }
  }

  // Validate reversal linkage & bounds
  const allocMap = new Map(allocations.map((a) => [a.id, a]));
  for (const r of reversals) {
    const orig = allocMap.get(r.allocationId);
    if (!orig) {
      exceptions.push(`ORPHAN_REVERSAL:${r.id}`);
    } else if (BigInt(r.reversedAmountPesewas) > BigInt(orig.allocatedAmountPesewas)) {
      exceptions.push(`REVERSAL_EXCEEDS_ALLOCATION:${r.id}`);
    }
    if (!r.financialEventId) {
      exceptions.push(`MISSING_REVERSAL_FINANCIAL_EVENT:${r.id}`);
    } else {
      financialEventIds.add(r.financialEventId);
    }
    if (!r.journalReversalId) {
      exceptions.push(`MISSING_REVERSAL_JOURNAL:${r.id}`);
    } else {
      journalTransactionIds.add(r.journalReversalId);
      const j = journalsById.get(r.journalReversalId);
      if (!j || j.status !== "POSTED") {
        exceptions.push(`MISSING_OR_UNPOSTED_REVERSAL_JOURNAL:${r.journalReversalId}`);
      }
    }
  }

  const outstanding1390Pesewas = postedAmountPesewas - netAllocatedPesewas;
  const eligibleForCapitalization =
    line.lineType === "LANDED_COST" &&
    cls?.status === "ELIGIBLE_FOR_CAPITALIZATION" &&
    ELIGIBLE_LANDED_COST_CATEGORIES.has(cls.category);

  let reconciliationStatus: LandedCostReconciliationStatus;
  if (exceptions.length > 0) {
    reconciliationStatus = "RECONCILIATION_EXCEPTION";
  } else if (line.postingStatus === "LINE_REVERSED" && netAllocatedPesewas === 0n) {
    reconciliationStatus = "RECONCILED";
  } else if (
    line.lineType === "IMPORT_VAT_BLOCKED" ||
    line.postingStatus === "LINE_BLOCKED" ||
    line.postingStatus === "LINE_DRAFT" ||
    (cls &&
      [
        "PENDING_CLASSIFICATION",
        "BLOCKED_NON_CAPITALIZABLE",
        "BLOCKED_IMPORT_VAT",
        "MANUAL_REVIEW_REQUIRED",
      ].includes(cls.status)) ||
    !cls
  ) {
    reconciliationStatus = "BLOCKED_OR_MANUAL_REVIEW";
  } else if (isPosted1390 && outstanding1390Pesewas === 0n) {
    reconciliationStatus = "RECONCILED";
  } else {
    reconciliationStatus = "OUTSTANDING_CLEARING";
  }

  return {
    invoiceId: invoice.id,
    invoiceNumber: invoice.invoiceNumber,
    invoiceStatus: invoice.status,
    invoiceLineId: line.id,
    lineNumber: line.lineNumber,
    lineType: line.lineType,
    postingStatus: line.postingStatus,
    businessId: invoice.businessId,
    supplierId: invoice.supplierId,
    supplierName: invoice.supplier?.name ?? null,
    category: cls?.category ?? null,
    classificationStatus: cls?.status ?? null,
    eligibleForCapitalization,
    targetShipmentId: cls?.targetShipmentId ?? line.targetShipmentId ?? null,
    targetShipmentNumber: shipment?.shipmentNumber ?? null,
    originalAmountPesewas,
    postedAmountPesewas,
    grossAllocatedPesewas,
    reversedAllocatedPesewas,
    netAllocatedPesewas,
    outstanding1390Pesewas,
    receiptCapPesewas,
    remainingAllocatablePesewas,
    receiptProgress: {
      acceptedUnits,
      expectedTotalUnits,
    },
    allocationCount: allocations.length,
    reversalCount: reversals.length,
    correctionCount: corrections.length,
    financialEventIds: Array.from(financialEventIds),
    journalTransactionIds: Array.from(journalTransactionIds),
    reconciliationStatus,
    reconciliationExceptions: exceptions,
  };
}

export async function getLandedCostClearingRegisterCore(
  deps: LandedCostRegisterDeps,
  db: any,
  filter: LandedCostClearingRegisterFilter
) {
  await deps.ensureDefaultBusiness(filter.businessId);

  const page = Math.max(1, Math.floor(filter.page ?? 1));
  const pageSize = Math.min(100, Math.max(1, Math.floor(filter.pageSize ?? 25)));

  const where: any = {
    lineType: { in: ["LANDED_COST", "IMPORT_VAT_BLOCKED"] },
    invoice: {
      businessId: filter.businessId,
      ...(filter.supplierId ? { supplierId: filter.supplierId.trim() } : {}),
      ...(filter.invoiceId ? { id: filter.invoiceId.trim() } : {}),
    },
    ...(filter.targetShipmentId ? { targetShipmentId: filter.targetShipmentId.trim() } : {}),
    ...(filter.classificationStatus
      ? { landedCostClassification: { status: filter.classificationStatus } }
      : {}),
    ...(filter.onlyManualReview
      ? { landedCostClassification: { status: "MANUAL_REVIEW_REQUIRED" } }
      : {}),
  };

  const lines = await db.supplierInvoiceLine.findMany({
    where,
    orderBy: [{ invoice: { invoiceDate: "desc" } }, { id: "asc" }],
    include: {
      invoice: {
        include: {
          supplier: { select: { id: true, name: true } },
        },
      },
      targetShipment: {
        include: {
          receipts: {
            where: { status: "POSTED" },
            include: { items: true },
          },
        },
      },
      landedCostClassification: {
        include: {
          targetShipment: {
            include: {
              receipts: {
                where: { status: "POSTED" },
                include: { items: true },
              },
            },
          },
        },
      },
      landedCostAllocations: {
        orderBy: { id: "asc" },
        include: {
          batchItem: { select: { id: true, totalCostPesewas: true, remainingCostPesewas: true } },
          receiptItem: { select: { id: true, valuationStatus: true } },
          sourceCorrections: { select: { id: true } },
        },
      },
      landedCostAllocationReversals: {
        orderBy: { id: "asc" },
      },
    },
  });

  // Batch-load all linked JournalTransactions in one query
  const allJournalIds = new Set<string>();
  for (const l of lines) {
    for (const a of l.landedCostAllocations || []) {
      if (a.journalTransactionId) allJournalIds.add(a.journalTransactionId);
    }
    for (const r of l.landedCostAllocationReversals || []) {
      if (r.journalReversalId) allJournalIds.add(r.journalReversalId);
    }
  }

  const journalsById = new Map<string, any>();
  if (allJournalIds.size > 0) {
    const journals = await db.journalTransaction.findMany({
      where: {
        businessId: filter.businessId,
        id: { in: Array.from(allJournalIds) },
      },
      include: { entries: true },
    });
    for (const j of journals) {
      journalsById.set(j.id, j);
    }
  }

  let entries = lines.map((line: any) => buildClearingRegisterEntry({ line, journalsById }));

  if (filter.reconciliationStatus) {
    entries = entries.filter(
      (e: ClearingRegisterEntry) => e.reconciliationStatus === filter.reconciliationStatus
    );
  }
  if (filter.hasOutstandingClearing) {
    entries = entries.filter((e: ClearingRegisterEntry) => e.outstanding1390Pesewas > 0n);
  }
  if (filter.onlyAllocated) {
    entries = entries.filter((e: ClearingRegisterEntry) => e.netAllocatedPesewas > 0n);
  }
  if (filter.onlyReversed) {
    entries = entries.filter((e: ClearingRegisterEntry) => e.reversedAllocatedPesewas > 0n);
  }

  const totalCount = entries.length;
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
  const pagedEntries = entries.slice((page - 1) * pageSize, page * pageSize);

  const summary = entries.reduce(
    (acc: any, e: ClearingRegisterEntry) => {
      acc.totalOriginalPesewas += e.originalAmountPesewas;
      acc.totalPosted1390Pesewas += e.postedAmountPesewas;
      acc.totalGrossAllocatedPesewas += e.grossAllocatedPesewas;
      acc.totalReversedPesewas += e.reversedAllocatedPesewas;
      acc.totalNetAllocatedPesewas += e.netAllocatedPesewas;
      acc.totalOutstanding1390Pesewas += e.outstanding1390Pesewas;
      if (e.reconciliationStatus === "RECONCILIATION_EXCEPTION") {
        acc.exceptionCount += 1;
      }
      return acc;
    },
    {
      totalOriginalPesewas: 0n,
      totalPosted1390Pesewas: 0n,
      totalGrossAllocatedPesewas: 0n,
      totalReversedPesewas: 0n,
      totalNetAllocatedPesewas: 0n,
      totalOutstanding1390Pesewas: 0n,
      exceptionCount: 0,
    }
  );

  return {
    entries: pagedEntries,
    pagination: {
      page,
      pageSize,
      totalCount,
      totalPages,
    },
    summary,
  };
}

export async function getLandedCostClearingRegister(
  filter: LandedCostClearingRegisterFilter
) {
  return getLandedCostClearingRegisterCore(DEFAULT_DEPS, prisma, filter);
}
