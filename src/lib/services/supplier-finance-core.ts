import type {
  ComputePriceVarianceInput,
  PriceVarianceResult,
} from "../financial/price-variance";

export const ACCOUNTS_PAYABLE_CODE = "2110";
export const GRNI_CLEARING_CODE = "2120";
export const MERCHANDISE_INVENTORY_CODE = "1310";
export const LANDED_COST_CLEARING_CODE = "1390";
export const COGS_ACCOUNT_CODE = "5110";

export const PERMITTED_OPERATING_EXPENSE_CODES = new Set([
  "6110",
  "6120",
  "6130",
  "6140",
]);

export const PERMITTED_PAYMENT_TENDER_CODES = new Set([
  "1110", // Cash Drawer (Store Till)
  "1120", // Mobile Money Wallet (Merchant)
  "1130", // Commercial Bank (Operating)
]);

export function validateSupplierPaymentTenderCodeCore(code: string): string {
  const clean = code.trim();
  if (!PERMITTED_PAYMENT_TENDER_CODES.has(clean)) {
    throw new Error(
      `Tender Account Error: '${clean}' is not a valid liquid settlement account. Permitted tenders: 1110 (Cash), 1120 (MoMo), 1130 (Bank).`
    );
  }
  return clean;
}

export type LinePostingStatus =
  | "LINE_DRAFT"
  | "LINE_BLOCKED"
  | "LINE_POSTED"
  | "LINE_REVERSED";

export type PostingEventType = "POST" | "REVERSE";

export interface PostingEventLike {
  eventType: PostingEventType | string;
  postedAmountPesewas: bigint | number | string;
}

export interface InvoiceLineLike {
  id: string;
  lineNumber: number;
  description: string;
  amountPesewas: bigint | number | string;
  lineType: string;
  debitAccountCode: string;
  postingStatus?: string | null;
  blockingReason?: string | null;
  matchedReceiptItemId?: string | null;
  matchedUnits?: number | null;
}

/**
 * Q4 Option A: Authoritative Recognized AP = SUM(POST) - SUM(REVERSE).
 * Never derived from SupplierInvoice.totalAmount.
 */
export function computeRecognizedApFromEvents(events: PostingEventLike[]): bigint {
  let recognized = BigInt(0);
  for (const ev of events) {
    const amt = BigInt(ev.postedAmountPesewas ?? 0);
    if (ev.eventType === "POST") {
      recognized += amt;
    } else if (ev.eventType === "REVERSE") {
      recognized -= amt;
    }
  }
  return recognized < BigInt(0) ? BigInt(0) : recognized;
}

/**
 * Computes the remaining payable cap on a SupplierInvoice from its recognized AP
 * minus paid and credited amounts.
 *
 * For legacy Stage 3 invoices (no posting events, postedAmountPesewas == 0,
 * status in POSTED/PARTIALLY_PAID/PAID), falls back to totalAmountPesewas.
 */
export function computeInvoiceRemainingPayablePesewas(
  invoice: {
    status: string;
    totalAmountPesewas: bigint | number | string;
    postedAmountPesewas?: bigint | number | string | null;
    paidAmountPesewas: bigint | number | string;
    creditedAmountPesewas: bigint | number | string;
  },
  events?: PostingEventLike[]
): { recognizedApPesewas: bigint; remainingPayablePesewas: bigint } {
  let recognizedApPesewas: bigint;

  if (events && events.length > 0) {
    recognizedApPesewas = computeRecognizedApFromEvents(events);
  } else {
    const explicitPosted = BigInt(invoice.postedAmountPesewas ?? 0);
    const isLegacyPosted =
      explicitPosted === BigInt(0) &&
      (invoice.status === "POSTED" ||
        invoice.status === "PARTIALLY_PAID" ||
        invoice.status === "PAID");
    recognizedApPesewas = isLegacyPosted
      ? BigInt(invoice.totalAmountPesewas ?? 0)
      : explicitPosted;
  }

  const paid = BigInt(invoice.paidAmountPesewas ?? 0);
  const credited = BigInt(invoice.creditedAmountPesewas ?? 0);
  const remaining = recognizedApPesewas - paid - credited;

  return {
    recognizedApPesewas,
    remainingPayablePesewas: remaining > BigInt(0) ? remaining : BigInt(0),
  };
}

export function deriveInvoiceStatusFromState(params: {
  lines: Array<{ postingStatus?: string | null }>;
  recognizedApPesewas: bigint;
  heldAmountPesewas: bigint;
  paidAmountPesewas: bigint;
  creditedAmountPesewas: bigint;
  hasReversalEvent: boolean;
}): string {
  const statuses = params.lines.map((l) => l.postingStatus || "LINE_DRAFT");
  const allDraft = statuses.length > 0 && statuses.every((s) => s === "LINE_DRAFT");
  if (allDraft && params.recognizedApPesewas === BigInt(0) && !params.hasReversalEvent) {
    return "DRAFT";
  }

  if (params.recognizedApPesewas === BigInt(0)) {
    if (statuses.some((s) => s === "LINE_BLOCKED")) {
      return "HELD";
    }
    if (params.hasReversalEvent || statuses.every((s) => s === "LINE_REVERSED")) {
      return "REVERSED";
    }
    return "DRAFT";
  }

  const settled = params.paidAmountPesewas + params.creditedAmountPesewas;
  if (settled >= params.recognizedApPesewas) {
    return params.heldAmountPesewas > BigInt(0) ? "PARTIALLY_PAID" : "PAID";
  }
  if (settled > BigInt(0)) {
    return "PARTIALLY_PAID";
  }
  if (params.heldAmountPesewas > BigInt(0)) {
    return "PARTIALLY_POSTED";
  }
  return "POSTED";
}

export interface SupplierFinanceDeps {
  ensureDefaultBusiness: (businessId: string) => Promise<any>;
  checkPostingCutoverEligibility: (
    businessId: string,
    client?: any
  ) => Promise<{ eligible: boolean; reason?: string }>;
  acquireFailClosedAdvisoryLock: (tx: any, lockKey: string) => Promise<void>;
  acquireSupplierInvoiceLocks: (
    tx: any,
    invoiceIds?: (string | null | undefined)[] | null
  ) => Promise<string[]>;
  acquireSupplierPaymentLocks?: (
    tx: any,
    paymentIds?: (string | null | undefined)[] | null
  ) => Promise<string[]>;
  acquireInventoryLocks: (
    tx: any,
    input: {
      productIds?: string[] | null;
      batchIds?: string[] | null;
      batchItemIds?: string[] | null;
    }
  ) => Promise<any>;
  sortDeterministicIds: (ids?: (string | null | undefined)[] | null) => string[];
  createFinancialEvent: (input: any, client?: any) => Promise<any>;
  createJournalTransaction: (input: any, client?: any) => Promise<any>;
  reverseJournalTransaction: (input: any, client?: any) => Promise<any>;
  computePurchasePriceVariance: (input: ComputePriceVarianceInput) => PriceVarianceResult;
  formatPesewasToDecimalString: (pesewas: bigint) => string;
  parseDecimalToPesewasStrict: (input: string | { toString(): string }) => bigint;
}

export interface PostSupplierInvoiceCoreInput {
  businessId: string;
  invoiceId: string;
  userId: string;
}

function getAuthoritativeRemainingCostPesewas(
  deps: SupplierFinanceDeps,
  batchItem: {
    unitCost: { toString(): string } | string | number;
    totalCost: { toString(): string } | string | number;
    quantityPurchased: number;
    quantityRemaining: number;
  }
): bigint {
  if (batchItem.quantityPurchased <= 0 || batchItem.quantityRemaining <= 0) {
    return BigInt(0);
  }
  const unitPesewas = deps.parseDecimalToPesewasStrict(String(batchItem.unitCost));
  return unitPesewas * BigInt(batchItem.quantityRemaining);
}

/**
 * Stage 4C D-2 + D-1.3 Mixed Supplier Invoice Posting.
 *
 * - Evaluates each eligible line (LINE_DRAFT or LINE_BLOCKED).
 * - Posts eligible OPERATING_EXPENSE, LANDED_COST (1390), and matched GOODS_INVENTORY lines.
 * - Blocks unverified/unmatched/partial/blocked-VAT lines as LINE_BLOCKED without blocking valid lines.
 * - Posts one balanced Q1-D journal per matched GOODS_INVENTORY receipt-line allocation.
 * - Records an immutable SupplierInvoicePostingEvent (Q4 Option A).
 */
export async function postSupplierInvoiceCore(
  deps: SupplierFinanceDeps,
  db: any,
  input: PostSupplierInvoiceCoreInput
) {
  await deps.ensureDefaultBusiness(input.businessId);

  return await db.$transaction(async (tx: any) => {
    const invId = input.invoiceId.trim();
    await deps.acquireFailClosedAdvisoryLock(tx, `sup_inv:${input.businessId}:${invId}`);
    await deps.acquireSupplierInvoiceLocks(tx, [invId]);

    const invoice = await tx.supplierInvoice.findFirst({
      where: { id: invId, businessId: input.businessId },
      include: {
        lines: {
          include: {
            receiptMatches: true,
            landedCostClassification: true,
          },
          orderBy: { lineNumber: "asc" },
        },
        supplier: true,
        postingEvents: { orderBy: { createdAt: "asc" } },
      },
    });

    if (!invoice) {
      throw new Error("Supplier invoice not found");
    }

    if (invoice.status === "REVERSED" || invoice.status === "CANCELLED") {
      throw new Error(
        `Cannot post invoice with status ${invoice.status}.`
      );
    }

    const candidateLines = (invoice.lines || []).filter(
      (l: any) => !l.postingStatus || l.postingStatus === "LINE_DRAFT" || l.postingStatus === "LINE_BLOCKED"
    );

    if (
      candidateLines.length === 0 &&
      (invoice.status === "POSTED" || invoice.status === "PARTIALLY_PAID" || invoice.status === "PAID")
    ) {
      return { invoice, idempotentReplay: true };
    }

    const gate = await deps.checkPostingCutoverEligibility(input.businessId, tx);
    if (!gate.eligible) {
      throw new Error(
        gate.reason ||
        "ERR_CUTOVER_NOT_APPROVED: General Ledger cutover date has not been formally approved."
      );
    }

    // Pre-fetch matched receipt items for GOODS_INVENTORY candidate lines (supports 1 line -> many receipt lines)
    const rawReceiptItemIds: string[] = [];
    for (const l of candidateLines) {
      if (l.lineType === "GOODS_INVENTORY") {
        if (Array.isArray(l.receiptMatches) && l.receiptMatches.length > 0) {
          for (const rm of l.receiptMatches) {
            if (rm.receiptItemId) rawReceiptItemIds.push(rm.receiptItemId);
          }
        } else if (l.matchedReceiptItemId) {
          rawReceiptItemIds.push(l.matchedReceiptItemId);
        }
      }
    }
    const receiptItemIds = deps.sortDeterministicIds(rawReceiptItemIds);

    const receiptItemsById = new Map<string, any>();
    if (receiptItemIds.length > 0) {
      const receiptItems = await tx.batchShipmentReceiptItem.findMany({
        where: { id: { in: receiptItemIds } },
        include: {
          receipt: true,
          batchItem: true,
        },
      });

      const productIdsToLock: string[] = [];
      const batchIdsToLock: string[] = [];
      const batchItemIdsToLock: string[] = [];
      for (const ri of receiptItems) {
        receiptItemsById.set(ri.id, ri);
        if (ri.batchItem?.productId) productIdsToLock.push(ri.batchItem.productId);
        if (ri.batchId) batchIdsToLock.push(ri.batchId);
        if (ri.batchItemId) batchItemIdsToLock.push(ri.batchItemId);
      }

      if (productIdsToLock.length > 0 || batchIdsToLock.length > 0 || batchItemIdsToLock.length > 0) {
        await deps.acquireInventoryLocks(tx, {
          productIds: productIdsToLock,
          batchIds: batchIdsToLock,
          batchItemIds: batchItemIdsToLock,
        });
      }
    }

    // Load AP account (2110)
    const apAccount = await tx.account.findFirst({
      where: { businessId: input.businessId, code: ACCOUNTS_PAYABLE_CODE, isActive: true },
    });
    if (!apAccount) {
      throw new Error(
        `Posting Accounts Error: Accounts Payable account (${ACCOUNTS_PAYABLE_CODE}) not found or inactive.`
      );
    }

    const accountCache = new Map<string, any>();
    accountCache.set(ACCOUNTS_PAYABLE_CODE, apAccount);

    async function getActiveAccount(code: string) {
      if (accountCache.has(code)) return accountCache.get(code);
      const acc = await tx.account.findFirst({
        where: { businessId: input.businessId, code, isActive: true },
      });
      if (!acc) {
        throw new Error(`Posting Accounts Error: Account (${code}) not found or inactive.`);
      }
      accountCache.set(code, acc);
      return acc;
    }

    const blockedUpdates: Array<{ id: string; reason: string }> = [];
    const standardLinesToPost: any[] = [];
    const goodsLinesToPost: Array<{
      line: any;
      allocations: Array<{
        receiptItem: any;
        batchItem: any;
        matchedUnits: number;
        actualInvoicePesewas: bigint;
      }>;
    }> = [];

    // Track receiptItemIds matched within this same transaction to prevent intra-invoice double matching
    const matchedInThisPass = new Set<string>();

    for (const line of candidateLines) {
      const lineType = line.lineType || "OPERATING_EXPENSE";

      if (lineType === "IMPORT_VAT_BLOCKED") {
        blockedUpdates.push({
          id: line.id,
          reason: "IMPORT_VAT_BLOCKED: Import VAT lines are held pending customs/VAT classification.",
        });
        continue;
      }

      if (lineType === "OPERATING_EXPENSE") {
        if (!PERMITTED_OPERATING_EXPENSE_CODES.has(line.debitAccountCode)) {
          blockedUpdates.push({
            id: line.id,
            reason: `INVALID_EXPENSE_ACCOUNT: Account ${line.debitAccountCode} is not permitted for OPERATING_EXPENSE.`,
          });
          continue;
        }
        standardLinesToPost.push(line);
        continue;
      }

      if (lineType === "LANDED_COST") {
        // Stage 4D.4: Release LANDED_COST lines to 1390 only when explicitly classified ELIGIBLE_FOR_CAPITALIZATION
        const cls = line.landedCostClassification;
        if (
          line.debitAccountCode === "1390" &&
          cls &&
          cls.status === "ELIGIBLE_FOR_CAPITALIZATION" &&
          line.targetShipmentId &&
          line.targetShipmentId === cls.targetShipmentId
        ) {
          standardLinesToPost.push(line);
        } else {
          blockedUpdates.push({
            id: line.id,
            reason:
              "LANDED_COST_ELIGIBILITY_REQUIRED: Landed cost line (1390) requires ELIGIBLE_FOR_CAPITALIZATION classification and 1:1 targetShipmentId.",
          });
        }
        continue;
      }

      if (lineType === "GOODS_INVENTORY") {
        const rawTargets: Array<{
          receiptItemId: string;
          matchedUnits: number | null;
          allocatedAmountPesewas: bigint | null;
        }> =
          Array.isArray(line.receiptMatches) && line.receiptMatches.length > 0
            ? line.receiptMatches.map((rm: any) => ({
              receiptItemId: rm.receiptItemId,
              matchedUnits: rm.matchedUnits ?? null,
              allocatedAmountPesewas:
                rm.allocatedAmountPesewas !== null && rm.allocatedAmountPesewas !== undefined
                  ? BigInt(rm.allocatedAmountPesewas)
                  : null,
            }))
            : line.matchedReceiptItemId
              ? [
                {
                  receiptItemId: line.matchedReceiptItemId,
                  matchedUnits: line.matchedUnits ?? null,
                  allocatedAmountPesewas: BigInt(line.amountPesewas),
                },
              ]
              : [];

        if (rawTargets.length === 0) {
          blockedUpdates.push({
            id: line.id,
            reason:
              "UNMATCHED_GOODS_LINE: Goods inventory line has no matched physical receipt item.",
          });
          continue;
        }

        let lineBlockedReason: string | null = null;
        const lineTargets: Array<{
          receiptItem: any;
          batchItem: any;
          matchedUnits: number;
          explicitAmountPesewas: bigint | null;
        }> = [];
        const seenInLine = new Set<string>();

        for (const target of rawTargets) {
          if (seenInLine.has(target.receiptItemId) || matchedInThisPass.has(target.receiptItemId)) {
            lineBlockedReason = `DUPLICATE_RECEIPT_MATCH_HELD: Receipt item ${target.receiptItemId} matched multiple times.`;
            break;
          }
          seenInLine.add(target.receiptItemId);

          const receiptItem = receiptItemsById.get(target.receiptItemId);
          if (
            !receiptItem ||
            !receiptItem.receipt ||
            receiptItem.receipt.businessId !== input.businessId
          ) {
            lineBlockedReason = "RECEIPT_ITEM_NOT_FOUND: Matched receipt item not found for this business.";
            break;
          }

          if (receiptItem.receipt.status === "REVERSED") {
            lineBlockedReason = "RECEIPT_REVERSED: Matched physical receipt has been reversed.";
            break;
          }

          if (receiptItem.valuationStatus !== "POSTED") {
            lineBlockedReason = `RECEIPT_VALUATION_NOT_POSTED: Matched receipt line valuationStatus is ${receiptItem.valuationStatus}.`;
            break;
          }

          if (!receiptItem.batchItemId || !receiptItem.batchItem) {
            lineBlockedReason = "MISSING_BATCH_ITEM: Matched receipt line has no linked FIFO BatchItem.";
            break;
          }

          const requestedUnits = target.matchedUnits ?? receiptItem.acceptedUnits;
          if (
            !Number.isInteger(requestedUnits) ||
            requestedUnits <= 0 ||
            requestedUnits > receiptItem.acceptedUnits
          ) {
            lineBlockedReason = `INVALID_MATCHED_UNITS: Requested ${requestedUnits} units outside accepted range 1..${receiptItem.acceptedUnits}.`;
            break;
          }

          // Keep unsupported partial variance posting blocked until its allocation method is approved.
          if (requestedUnits !== receiptItem.acceptedUnits) {
            lineBlockedReason = `PARTIAL_RECEIPT_MATCH_HELD: Matched units (${requestedUnits}) != accepted units (${receiptItem.acceptedUnits}); partial receipt-line GRNI clearing and variance held.`;
            break;
          }

          const existingMatch = await tx.purchasePriceVarianceRecord.findFirst({
            where: {
              receiptItemId: receiptItem.id,
              isReversed: false,
            },
          });
          if (existingMatch) {
            lineBlockedReason = `DUPLICATE_RECEIPT_MATCH_HELD: Receipt item ${receiptItem.id} is already matched by posted invoice ${existingMatch.invoiceId}.`;
            break;
          }

          lineTargets.push({
            receiptItem,
            batchItem: receiptItem.batchItem,
            matchedUnits: requestedUnits,
            explicitAmountPesewas: target.allocatedAmountPesewas,
          });
        }

        if (lineBlockedReason) {
          blockedUpdates.push({ id: line.id, reason: lineBlockedReason });
          continue;
        }

        // Determine actualInvoicePesewas per matched receipt allocation (exact BigInt sum = line.amountPesewas)
        const totalLinePesewas = BigInt(line.amountPesewas);
        const allExplicit = lineTargets.every((t) => t.explicitAmountPesewas !== null);
        const allocations: Array<{
          receiptItem: any;
          batchItem: any;
          matchedUnits: number;
          actualInvoicePesewas: bigint;
        }> = [];

        if (allExplicit) {
          let sumExplicit = BigInt(0);
          for (const t of lineTargets) {
            if ((t.explicitAmountPesewas ?? BigInt(0)) <= BigInt(0)) {
              lineBlockedReason = "INVALID_ALLOCATION_AMOUNT: Allocated amount must be positive.";
              break;
            }
            sumExplicit += t.explicitAmountPesewas!;
            allocations.push({
              receiptItem: t.receiptItem,
              batchItem: t.batchItem,
              matchedUnits: t.matchedUnits,
              actualInvoicePesewas: t.explicitAmountPesewas!,
            });
          }
          if (!lineBlockedReason && sumExplicit !== totalLinePesewas) {
            lineBlockedReason = `INVALID_ALLOCATION_SUM: Sum of receipt allocations (${sumExplicit}) != line amount (${totalLinePesewas}).`;
          }
        } else {
          const weights = lineTargets.map((t) => {
            const est = BigInt(t.receiptItem.totalCostPesewas ?? 0);
            return est > BigInt(0) ? est : BigInt(t.matchedUnits);
          });
          const totalWeight = weights.reduce((a, b) => a + b, BigInt(0));
          let allocatedSoFar = BigInt(0);
          for (let i = 0; i < lineTargets.length; i++) {
            const t = lineTargets[i];
            const share =
              i === lineTargets.length - 1
                ? totalLinePesewas - allocatedSoFar
                : (totalLinePesewas * weights[i]) / totalWeight;
            allocatedSoFar += share;
            allocations.push({
              receiptItem: t.receiptItem,
              batchItem: t.batchItem,
              matchedUnits: t.matchedUnits,
              actualInvoicePesewas: share,
            });
          }
        }

        if (lineBlockedReason) {
          blockedUpdates.push({ id: line.id, reason: lineBlockedReason });
          continue;
        }

        for (const a of allocations) {
          matchedInThisPass.add(a.receiptItem.id);
        }
        goodsLinesToPost.push({ line, allocations });
        continue;
      }

      blockedUpdates.push({
        id: line.id,
        reason: `UNSUPPORTED_LINE_TYPE: Unsupported line type ${lineType}.`,
      });
    }

    // Persist blocked status updates
    for (const blk of blockedUpdates) {
      await tx.supplierInvoiceLine.update({
        where: { id: blk.id },
        data: {
          postingStatus: "LINE_BLOCKED",
          blockingReason: blk.reason,
        },
      });
    }

    const postedLineIds: string[] = [];
    let batchPostedPesewas = BigInt(0);
    let primaryJournalId: string | null = invoice.journalEntryId || null;
    let primaryEventId: string | null = null;

    // Post standard (OPERATING_EXPENSE / LANDED_COST) lines in one balanced journal
    if (standardLinesToPost.length > 0) {
      const stdJournalLines: any[] = [];
      let stdTotalPesewas = BigInt(0);

      for (const line of standardLinesToPost) {
        const debitAccount = await getActiveAccount(line.debitAccountCode);
        const amtPesewas = BigInt(line.amountPesewas);
        stdTotalPesewas += amtPesewas;
        stdJournalLines.push({
          accountId: debitAccount.id,
          debit: Number(deps.formatPesewasToDecimalString(amtPesewas)),
          credit: 0,
          description: line.description,
        });
        postedLineIds.push(line.id);
      }

      stdJournalLines.push({
        accountId: apAccount.id,
        debit: 0,
        credit: Number(deps.formatPesewasToDecimalString(stdTotalPesewas)),
        description: `Accounts Payable: ${invoice.supplier.name} Inv #${invoice.invoiceNumber}`,
      });

      const maxStdEvent = await tx.financialEvent?.findFirst?.({
        where: {
          businessId: input.businessId,
          sourceType: "SUPPLIER_INVOICE",
          sourceId: invoice.id,
          eventType: "EXPENSE_ACCRUAL",
        },
        orderBy: { eventSequence: "desc" },
        select: { eventSequence: true },
      });
      const nextStdSeq = (maxStdEvent?.eventSequence ?? 0) + 1;
      const stdEvent = await deps.createFinancialEvent(
        {
          businessId: input.businessId,
          eventType: "EXPENSE_ACCRUAL",
          sourceType: "SUPPLIER_INVOICE",
          sourceId: invoice.id,
          eventSequence: nextStdSeq,
          idempotencyKey: `sup_inv_post_${invoice.id}_ev_${nextStdSeq}`,
          metadata: {
            invoiceId: invoice.id,
            invoiceNumber: invoice.invoiceNumber,
            supplierId: invoice.supplierId,
            postedAmountPesewas: stdTotalPesewas.toString(),
          },
        },
        tx
      );

      const stdJournal = await deps.createJournalTransaction(
        {
          businessId: input.businessId,
          description: `Supplier Invoice: ${invoice.supplier.name} (#${invoice.invoiceNumber})`,
          transactionDate: invoice.invoiceDate,
          eventId: stdEvent.id,
          postedById: input.userId,
          lines: stdJournalLines,
        },
        tx
      );

      primaryEventId = stdEvent.id;
      if (!primaryJournalId) primaryJournalId = stdJournal.id;
      batchPostedPesewas += stdTotalPesewas;
    }

    // Post each matched GOODS_INVENTORY line allocation with its own single balanced Q1-D journal
    const remainingUnitPoolByBatchItem = new Map<string, number>();

    for (const group of goodsLinesToPost) {
      const { line, allocations } = group;
      for (let allocIndex = 0; allocIndex < allocations.length; allocIndex++) {
        const alloc = allocations[allocIndex];
        const { receiptItem, matchedUnits, actualInvoicePesewas } = alloc;
        const freshBatchItem =
          (await tx.batchItem.findFirst({ where: { id: alloc.batchItem.id } })) || alloc.batchItem;

        if (!remainingUnitPoolByBatchItem.has(freshBatchItem.id)) {
          remainingUnitPoolByBatchItem.set(
            freshBatchItem.id,
            Math.max(0, freshBatchItem.quantityRemaining)
          );
        }
        const pool = remainingUnitPoolByBatchItem.get(freshBatchItem.id)!;
        const remainingUnitsAtMatch = Math.max(0, Math.min(pool, receiptItem.acceptedUnits));
        remainingUnitPoolByBatchItem.set(freshBatchItem.id, pool - remainingUnitsAtMatch);

        const currentRemainingCostPesewas = getAuthoritativeRemainingCostPesewas(
          deps,
          freshBatchItem
        );
        const receiptEstimatePesewas = BigInt(receiptItem.totalCostPesewas ?? 0);

        const variance = deps.computePurchasePriceVariance({
          receiptEstimatePesewas,
          actualInvoicePesewas,
          acceptedUnits: receiptItem.acceptedUnits,
          remainingUnitsAtMatch,
          currentRemainingCostPesewas,
        });

        const journalLines: any[] = [];
        for (const spec of variance.journalLines) {
          const acc = await getActiveAccount(spec.accountCode);
          journalLines.push({
            accountId: acc.id,
            debit: spec.debit,
            credit: spec.credit,
            description: `${line.description} — ${spec.descriptionTag} (#${invoice.invoiceNumber})`,
          });
        }

        const grniEvent = await deps.createFinancialEvent(
          {
            businessId: input.businessId,
            eventType: "INVENTORY_PURCHASE",
            sourceType: "SUPPLIER_INVOICE_LINE",
            sourceId: line.id,
            eventSequence: allocIndex + 1,
            idempotencyKey: `sup_inv_grni_${invoice.id}_line_${line.id}_ri_${receiptItem.id}`,
            metadata: {
              invoiceId: invoice.id,
              invoiceLineId: line.id,
              receiptItemId: receiptItem.id,
              batchItemId: freshBatchItem.id,
              receiptEstimatePesewas: variance.receiptEstimatePesewas.toString(),
              actualInvoicePesewas: variance.actualInvoicePesewas.toString(),
              totalVariancePesewas: variance.totalVariancePesewas.toString(),
              inventoryVariancePesewas: variance.inventoryVariancePesewas.toString(),
              cogsVariancePesewas: variance.cogsVariancePesewas.toString(),
            },
          },
          tx
        );

        const grniJournal = await deps.createJournalTransaction(
          {
            businessId: input.businessId,
            description: `GRNI Clearing & Price Variance: ${invoice.supplier.name} (#${invoice.invoiceNumber} Line ${line.lineNumber})`,
            transactionDate: invoice.invoiceDate,
            eventId: grniEvent.id,
            postedById: input.userId,
            lines: journalLines,
          },
          tx
        );

        // POL-4.11: Update authoritative BatchItem.totalCost, pesewa authorities, FIFO unitCost, Batch.purchaseCost, and Batch.totalInvestment
        if (variance.inventoryVariancePesewas !== BigInt(0)) {
          const prevTotalPesewas =
            freshBatchItem.totalCostPesewas !== null && freshBatchItem.totalCostPesewas !== undefined
              ? BigInt(freshBatchItem.totalCostPesewas)
              : deps.parseDecimalToPesewasStrict(String(freshBatchItem.totalCost));
          const nextTotalPesewas = prevTotalPesewas + variance.inventoryVariancePesewas;
          if (nextTotalPesewas < BigInt(0)) {
            throw new Error(
              "POL-4.11 Valuation Violation: BatchItem.totalCost cannot become negative."
            );
          }
          const nextUnitPesewas =
            freshBatchItem.quantityRemaining > 0
              ? variance.newRemainingCostPesewas / BigInt(freshBatchItem.quantityRemaining)
              : deps.parseDecimalToPesewasStrict(String(freshBatchItem.unitCost));

          const ppvBatchItemData: any = {
            totalCost: deps.formatPesewasToDecimalString(nextTotalPesewas),
            unitCost: deps.formatPesewasToDecimalString(nextUnitPesewas),
          };
          if (
            freshBatchItem.totalCostPesewas !== null &&
            freshBatchItem.totalCostPesewas !== undefined &&
            freshBatchItem.remainingCostPesewas !== null &&
            freshBatchItem.remainingCostPesewas !== undefined
          ) {
            ppvBatchItemData.totalCostPesewas = nextTotalPesewas;
            ppvBatchItemData.remainingCostPesewas = variance.newRemainingCostPesewas;
          }

          await tx.batchItem.update({
            where: { id: freshBatchItem.id },
            data: ppvBatchItemData,
          });

          const freshBatch = await tx.batch.findFirst({ where: { id: freshBatchItem.batchId } });
          if (freshBatch) {
            const prevPurchasePesewas = deps.parseDecimalToPesewasStrict(
              String(freshBatch.purchaseCost)
            );
            const prevAddlPesewas = deps.parseDecimalToPesewasStrict(
              String(freshBatch.additionalCosts ?? "0.00")
            );
            const nextPurchasePesewas = prevPurchasePesewas + variance.inventoryVariancePesewas;
            const nextInvestmentPesewas = nextPurchasePesewas + prevAddlPesewas;
            await tx.batch.update({
              where: { id: freshBatch.id },
              data: {
                purchaseCost: deps.formatPesewasToDecimalString(nextPurchasePesewas),
                totalInvestment: deps.formatPesewasToDecimalString(nextInvestmentPesewas),
              },
            });
          }
        }

        await tx.purchasePriceVarianceRecord.create({
          data: {
            businessId: input.businessId,
            invoiceId: invoice.id,
            invoiceLineId: line.id,
            receiptItemId: receiptItem.id,
            batchItemId: freshBatchItem.id,
            matchedUnits,
            acceptedUnits: receiptItem.acceptedUnits,
            remainingUnitsAtMatch,
            receiptEstimatePesewas: variance.receiptEstimatePesewas,
            actualInvoicePesewas: variance.actualInvoicePesewas,
            totalVariancePesewas: variance.totalVariancePesewas,
            inventoryVariancePesewas: variance.inventoryVariancePesewas,
            cogsVariancePesewas: variance.cogsVariancePesewas,
            clampedExcessToCogsPesewas: variance.clampedExcessToCogsPesewas,
            journalTransactionId: grniJournal.id,
          },
        });

        if (!primaryEventId) primaryEventId = grniEvent.id;
        if (!primaryJournalId) primaryJournalId = grniJournal.id;
        batchPostedPesewas += variance.actualInvoicePesewas;
      }
      postedLineIds.push(line.id);
    }

    // Create immutable SupplierInvoicePostingEvent (Q4 Option A) if any lines posted
    if (postedLineIds.length > 0 && batchPostedPesewas > BigInt(0)) {
      const postingEvent = await tx.supplierInvoicePostingEvent.create({
        data: {
          businessId: input.businessId,
          invoiceId: invoice.id,
          eventType: "POST",
          postedAmountPesewas: batchPostedPesewas,
          financialEventId: primaryEventId,
          journalTransactionId: primaryJournalId,
          actorId: input.userId,
          lineIdsJson: JSON.stringify(postedLineIds),
        },
      });

      await tx.supplierInvoiceLine.updateMany({
        where: { id: { in: postedLineIds } },
        data: {
          postingStatus: "LINE_POSTED",
          blockingReason: null,
          postingEventId: postingEvent.id,
        },
      });
    }

    // Re-read lines & events to compute authoritative totals and status
    const refreshedLines = await tx.supplierInvoiceLine.findMany({
      where: { invoiceId: invoice.id },
      orderBy: { lineNumber: "asc" },
    });
    const refreshedEvents = await tx.supplierInvoicePostingEvent.findMany({
      where: { invoiceId: invoice.id },
      orderBy: { createdAt: "asc" },
    });

    const recognizedApPesewas = computeRecognizedApFromEvents(refreshedEvents);
    let heldAmountPesewas = BigInt(0);
    for (const l of refreshedLines) {
      if (l.postingStatus === "LINE_BLOCKED") {
        heldAmountPesewas += BigInt(l.amountPesewas);
      }
    }

    const nextStatus = deriveInvoiceStatusFromState({
      lines: refreshedLines,
      recognizedApPesewas,
      heldAmountPesewas,
      paidAmountPesewas: BigInt(invoice.paidAmountPesewas),
      creditedAmountPesewas: BigInt(invoice.creditedAmountPesewas),
      hasReversalEvent: refreshedEvents.some((e: any) => e.eventType === "REVERSE"),
    });

    const updatedInvoice = await tx.supplierInvoice.update({
      where: { id: invoice.id },
      data: {
        status: nextStatus,
        postedAmountPesewas: recognizedApPesewas,
        heldAmountPesewas,
        postedAt: recognizedApPesewas > BigInt(0) ? invoice.postedAt || new Date() : invoice.postedAt,
        postedById: recognizedApPesewas > BigInt(0) ? invoice.postedById || input.userId : invoice.postedById,
        journalEntryId: primaryJournalId,
      },
      include: {
        lines: { orderBy: { lineNumber: "asc" } },
        supplier: true,
        postingEvents: { orderBy: { createdAt: "asc" } },
        varianceRecords: true,
      },
    });

    return { invoice: updatedInvoice, idempotentReplay: false };
  });
}

export interface ReverseSupplierInvoiceCoreInput {
  businessId: string;
  invoiceId: string;
  userId: string;
  reason: string;
}

/**
 * Reverses a posted or partially-posted SupplierInvoice (and any D-1.3 variance records).
 * Records an immutable REVERSE SupplierInvoicePostingEvent (Q4 Option A).
 */
export async function reverseSupplierInvoiceCore(
  deps: SupplierFinanceDeps,
  db: any,
  input: ReverseSupplierInvoiceCoreInput
) {
  await deps.ensureDefaultBusiness(input.businessId);

  if (!input.reason || input.reason.trim() === "") {
    throw new Error("A reversal reason is required for financial accountability");
  }

  return await db.$transaction(async (tx: any) => {
    const invId = input.invoiceId.trim();
    await deps.acquireFailClosedAdvisoryLock(tx, `sup_inv:${input.businessId}:${invId}`);
    await deps.acquireSupplierInvoiceLocks(tx, [invId]);

    const original = await tx.supplierInvoice.findFirst({
      where: { id: invId, businessId: input.businessId },
      include: {
        lines: {
          orderBy: { lineNumber: "asc" },
          include: {
            landedCostAllocations: {
              where: { status: "ALLOCATED" },
              select: { id: true },
            },
          },
        },
        postingEvents: { orderBy: { createdAt: "asc" } },
        varianceRecords: {
          where: { isReversed: false },
          include: {
            batchItem: {
              select: { id: true, batchId: true, productId: true },
            },
          },
        },
      },
    });

    if (!original) {
      throw new Error("Supplier invoice not found");
    }

    if (original.status === "REVERSED") {
      throw new Error("Duplicate Reversal Error: This supplier invoice has already been reversed");
    }

    if (
      original.status !== "POSTED" &&
      original.status !== "PARTIALLY_POSTED"
    ) {
      throw new Error(
        `Financial Integrity Error: Cannot reverse invoice with status ${original.status}. Invoices with payments or credits must reverse payment/credit allocations first.`
      );
    }

    if (
      BigInt(original.paidAmountPesewas) > BigInt(0) ||
      BigInt(original.creditedAmountPesewas) > BigInt(0)
    ) {
      throw new Error(
        "Financial Integrity Error: Cannot reverse invoice with applied payments or credits. Reverse allocations first."
      );
    }

    const activeLandedCostAllocations = (original.lines || []).flatMap(
      (l: any) => l.landedCostAllocations || []
    );
    if (activeLandedCostAllocations.length > 0) {
      throw new Error(
        "ERR_UNREVERSED_LANDED_COST_ALLOCATIONS: Cannot reverse supplier invoice with active landed-cost allocations; reverse allocations first."
      );
    }

    // Lock Product -> Batch -> BatchItem in canonical Tier 4 order for unreversed PurchasePriceVarianceRecords
    const productIdsToLock = deps.sortDeterministicIds(
      (original.varianceRecords || []).map((v: any) => v.batchItem?.productId)
    );
    const batchIdsToLock = deps.sortDeterministicIds(
      (original.varianceRecords || []).map((v: any) => v.batchItem?.batchId)
    );
    const batchItemIdsToLock = deps.sortDeterministicIds(
      (original.varianceRecords || []).map((v: any) => v.batchItemId)
    );
    if (productIdsToLock.length > 0 || batchIdsToLock.length > 0 || batchItemIdsToLock.length > 0) {
      await deps.acquireInventoryLocks(tx, {
        productIds: productIdsToLock,
        batchIds: batchIdsToLock,
        batchItemIds: batchItemIdsToLock,
      });
    }

    const { recognizedApPesewas } = computeInvoiceRemainingPayablePesewas(
      original,
      original.postingEvents
    );

    const reversedJournalIds: string[] = [];

    // Reverse standard journal if present
    if (original.journalEntryId) {
      const varianceJournalIds = new Set(
        (original.varianceRecords || []).map((v: any) => v.journalTransactionId)
      );
      if (!varianceJournalIds.has(original.journalEntryId)) {
        const rev = await deps.reverseJournalTransaction(
          {
            businessId: input.businessId,
            transactionId: original.journalEntryId,
            reason: input.reason.trim(),
            reversedById: input.userId,
          },
          tx
        );
        reversedJournalIds.push(rev.id);
      }
    }

    // Reverse each PurchasePriceVarianceRecord and restore authoritative BatchItem & Batch valuation
    const nextRevSeqByLineId = new Map<string, number>();
    for (const vr of original.varianceRecords || []) {
      const invVar = BigInt(vr.inventoryVariancePesewas);
      const cogsVar = BigInt(vr.cogsVariancePesewas);
      const batchItem = await tx.batchItem.findFirst({ where: { id: vr.batchItemId } });

      const remainingAtMatch = Number(vr.remainingUnitsAtMatch ?? 0);
      const currentRemainingUnits = batchItem
        ? Math.max(0, Math.min(batchItem.quantityRemaining, remainingAtMatch))
        : 0;

      // Determine how much of invVar is still held in remaining inventory vs already consumed via FIFO
      const invPortionRemaining =
        invVar === BigInt(0) || remainingAtMatch <= 0
          ? BigInt(0)
          : currentRemainingUnits >= remainingAtMatch
            ? invVar
            : (invVar * BigInt(currentRemainingUnits)) / BigInt(remainingAtMatch);
      const invPortionConsumedViaFifo = invVar - invPortionRemaining;

      let revJournalId: string;

      if (invPortionConsumedViaFifo === BigInt(0)) {
        // No subsequent FIFO consumption of adjusted stock: standard exact journal inversion
        const rev = await deps.reverseJournalTransaction(
          {
            businessId: input.businessId,
            transactionId: vr.journalTransactionId,
            reason: input.reason.trim(),
            reversedById: input.userId,
          },
          tx
        );
        revJournalId = rev.id;
      } else {
        // Subsequent FIFO sales consumed part of the adjusted stock:
        // Separate remaining-inventory reversal (1310) from FIFO-consumed COGS reversal (5110)
        const totalCogsReversal = cogsVar + invPortionConsumedViaFifo;
        const receiptEst = BigInt(vr.receiptEstimatePesewas);
        const actualInv = BigInt(vr.actualInvoicePesewas);

        const getAcc = async (code: string) => {
          const acc = await tx.account.findFirst({
            where: { businessId: input.businessId, code, isActive: true },
          });
          if (!acc) {
            throw new Error(`Posting Accounts Error: Account (${code}) not found or inactive.`);
          }
          return acc;
        };

        const compLines: any[] = [];
        // Reverse CR 2110 -> DR 2110
        const apAcc = await getAcc(ACCOUNTS_PAYABLE_CODE);
        compLines.push({
          accountId: apAcc.id,
          debit: Number(deps.formatPesewasToDecimalString(actualInv)),
          credit: 0,
          description: `Reverse AP for Inv #${original.invoiceNumber} (${input.reason.trim()})`,
        });

        // Reverse DR 2120 -> CR 2120
        if (receiptEst > BigInt(0)) {
          const grniAcc = await getAcc(GRNI_CLEARING_CODE);
          compLines.push({
            accountId: grniAcc.id,
            debit: 0,
            credit: Number(deps.formatPesewasToDecimalString(receiptEst)),
            description: `Restore GRNI estimate for Inv #${original.invoiceNumber}`,
          });
        }

        // Reverse remaining 1310 inventory portion
        if (invPortionRemaining > BigInt(0)) {
          const invAcc = await getAcc(MERCHANDISE_INVENTORY_CODE);
          compLines.push({
            accountId: invAcc.id,
            debit: 0,
            credit: Number(deps.formatPesewasToDecimalString(invPortionRemaining)),
            description: `Reverse remaining inventory variance (${currentRemainingUnits} units)`,
          });
        } else if (invPortionRemaining < BigInt(0)) {
          const invAcc = await getAcc(MERCHANDISE_INVENTORY_CODE);
          compLines.push({
            accountId: invAcc.id,
            debit: Number(deps.formatPesewasToDecimalString(-invPortionRemaining)),
            credit: 0,
            description: `Reverse favorable remaining inventory variance (${currentRemainingUnits} units)`,
          });
        }

        // Reverse COGS portion (original 5110 variance + FIFO-consumed inventory variance)
        if (totalCogsReversal > BigInt(0)) {
          const cogsAcc = await getAcc(COGS_ACCOUNT_CODE);
          compLines.push({
            accountId: cogsAcc.id,
            debit: 0,
            credit: Number(deps.formatPesewasToDecimalString(totalCogsReversal)),
            description: `Reverse COGS & FIFO-consumed price variance`,
          });
        } else if (totalCogsReversal < BigInt(0)) {
          const cogsAcc = await getAcc(COGS_ACCOUNT_CODE);
          compLines.push({
            accountId: cogsAcc.id,
            debit: Number(deps.formatPesewasToDecimalString(-totalCogsReversal)),
            credit: 0,
            description: `Reverse favorable COGS & FIFO-consumed price variance`,
          });
        }

        if (!nextRevSeqByLineId.has(vr.invoiceLineId)) {
          const maxRevEvent = await tx.financialEvent?.findFirst?.({
            where: {
              businessId: input.businessId,
              sourceType: "SUPPLIER_INVOICE_LINE",
              sourceId: vr.invoiceLineId,
              eventType: "REVERSAL",
            },
            orderBy: { eventSequence: "desc" },
            select: { eventSequence: true },
          });
          nextRevSeqByLineId.set(vr.invoiceLineId, (maxRevEvent?.eventSequence ?? 0) + 1);
        }
        const revSeq = nextRevSeqByLineId.get(vr.invoiceLineId)!;
        nextRevSeqByLineId.set(vr.invoiceLineId, revSeq + 1);

        const revEvent = await deps.createFinancialEvent(
          {
            businessId: input.businessId,
            eventType: "REVERSAL",
            sourceType: "SUPPLIER_INVOICE_LINE",
            sourceId: vr.invoiceLineId,
            eventSequence: revSeq,
            idempotencyKey: `sup_inv_grni_rev_${original.id}_vr_${vr.id}`,
            metadata: {
              invoiceId: original.id,
              varianceRecordId: vr.id,
              originalJournalId: vr.journalTransactionId,
              invPortionRemaining: invPortionRemaining.toString(),
              invPortionConsumedViaFifo: invPortionConsumedViaFifo.toString(),
              totalCogsReversal: totalCogsReversal.toString(),
            },
          },
          tx
        );

        const compJournal = await deps.createJournalTransaction(
          {
            businessId: input.businessId,
            description: `Reversal (with FIFO split) Inv #${original.invoiceNumber}: ${input.reason.trim()}`,
            transactionDate: new Date(),
            eventId: revEvent.id,
            postedById: input.userId,
            lines: compLines,
          },
          tx
        );
        revJournalId = compJournal.id;
      }

      reversedJournalIds.push(revJournalId);

      if (invPortionRemaining !== BigInt(0) && batchItem) {
        const prevTotalPesewas =
          batchItem.totalCostPesewas !== null && batchItem.totalCostPesewas !== undefined
            ? BigInt(batchItem.totalCostPesewas)
            : deps.parseDecimalToPesewasStrict(String(batchItem.totalCost));
        const restoredTotalPesewas = prevTotalPesewas - invPortionRemaining;
        const clampedTotal = restoredTotalPesewas < BigInt(0) ? BigInt(0) : restoredTotalPesewas;
        const prevRemainingPesewas =
          batchItem.remainingCostPesewas !== null && batchItem.remainingCostPesewas !== undefined
            ? BigInt(batchItem.remainingCostPesewas)
            : getAuthoritativeRemainingCostPesewas(deps, batchItem);
        const restoredRemainingPesewas = prevRemainingPesewas - invPortionRemaining;
        const clampedRemaining =
          restoredRemainingPesewas < BigInt(0) ? BigInt(0) : restoredRemainingPesewas;
        const restoredUnitPesewas =
          batchItem.quantityRemaining > 0
            ? clampedRemaining / BigInt(batchItem.quantityRemaining)
            : batchItem.quantityPurchased > 0
              ? clampedTotal / BigInt(batchItem.quantityPurchased)
              : BigInt(0);

        const revBatchItemData: any = {
          totalCost: deps.formatPesewasToDecimalString(clampedTotal),
          unitCost: deps.formatPesewasToDecimalString(restoredUnitPesewas),
        };
        if (
          batchItem.totalCostPesewas !== null &&
          batchItem.totalCostPesewas !== undefined &&
          batchItem.remainingCostPesewas !== null &&
          batchItem.remainingCostPesewas !== undefined
        ) {
          revBatchItemData.totalCostPesewas = clampedTotal;
          revBatchItemData.remainingCostPesewas = clampedRemaining;
        }

        await tx.batchItem.update({
          where: { id: batchItem.id },
          data: revBatchItemData,
        });

        const batch = await tx.batch.findFirst({ where: { id: batchItem.batchId } });
        if (batch) {
          const prevPurchasePesewas = deps.parseDecimalToPesewasStrict(
            String(batch.purchaseCost)
          );
          const prevAddlPesewas = deps.parseDecimalToPesewasStrict(
            String(batch.additionalCosts ?? "0.00")
          );
          const restoredPurchase = prevPurchasePesewas - invPortionRemaining;
          const clampedPurchase = restoredPurchase < BigInt(0) ? BigInt(0) : restoredPurchase;
          const restoredInvestment = clampedPurchase + prevAddlPesewas;
          await tx.batch.update({
            where: { id: batch.id },
            data: {
              purchaseCost: deps.formatPesewasToDecimalString(clampedPurchase),
              totalInvestment: deps.formatPesewasToDecimalString(restoredInvestment),
            },
          });
        }
      }

      await tx.purchasePriceVarianceRecord.update({
        where: { id: vr.id },
        data: {
          isReversed: true,
          reversalJournalId: revJournalId,
          reversedAt: new Date(),
        },
      });
    }

    const postedLines = (original.lines || []).filter(
      (l: any) => l.postingStatus === "LINE_POSTED"
    );

    if (recognizedApPesewas > BigInt(0)) {
      const reversalEvent = await tx.supplierInvoicePostingEvent.create({
        data: {
          businessId: input.businessId,
          invoiceId: original.id,
          eventType: "REVERSE",
          postedAmountPesewas: recognizedApPesewas,
          journalTransactionId: reversedJournalIds[0] || null,
          actorId: input.userId,
          reason: input.reason.trim(),
          lineIdsJson: JSON.stringify(postedLines.map((l: any) => l.id)),
        },
      });

      if (postedLines.length > 0) {
        await tx.supplierInvoiceLine.updateMany({
          where: { id: { in: postedLines.map((l: any) => l.id) } },
          data: {
            postingStatus: "LINE_REVERSED",
            reversalEventId: reversalEvent.id,
          },
        });
      }
    }

    const primaryReversalJournalId = reversedJournalIds[0] || null;

    const compensating = await tx.supplierInvoice.create({
      data: {
        businessId: input.businessId,
        supplierId: original.supplierId,
        invoiceNumber: `[REV] ${original.invoiceNumber}-${Date.now().toString().slice(-4)}`,
        invoiceDate: new Date(),
        totalAmount: 0,
        totalAmountPesewas: BigInt(0),
        postedAmountPesewas: BigInt(0),
        heldAmountPesewas: BigInt(0),
        status: "REVERSED",
        createdById: input.userId,
        notes: `Compensating audit trace reference for Invoice #${original.id}. Reason: ${input.reason.trim()}`,
        reversalReason: input.reason.trim(),
        reversedAt: new Date(),
        reversedById: input.userId,
        reversalJournalId: primaryReversalJournalId,
      },
    });

    const updatedOriginal = await tx.supplierInvoice.update({
      where: { id: original.id },
      data: {
        status: "REVERSED",
        postedAmountPesewas: BigInt(0),
        reversalReason: input.reason.trim(),
        reversedAt: new Date(),
        reversedById: input.userId,
        reversalJournalId: primaryReversalJournalId,
        compensatingInvoiceId: compensating.id,
      },
    });

    return { original: updatedOriginal, compensating };
  });
}

export interface SupplierPaymentAllocationCoreItem {
  invoiceId: string;
  amount: number;
}

export interface RecordSupplierPaymentCoreInput {
  businessId: string;
  supplierId: string;
  paymentReference: string;
  paymentDate?: Date | string;
  tenderCode: string;
  amount: number;
  allocations: SupplierPaymentAllocationCoreItem[];
  notes?: string | null;
  idempotencyKey?: string | null;
  userId?: string | null;
}

export async function recordSupplierPaymentCore(
  deps: SupplierFinanceDeps,
  db: any,
  input: RecordSupplierPaymentCoreInput
) {
  await deps.ensureDefaultBusiness(input.businessId);

  const cleanRef = input.paymentReference.trim();
  if (!cleanRef) {
    throw new Error("Payment reference is required");
  }
  if (input.amount <= 0) {
    throw new Error("Payment amount must be greater than zero");
  }

  const validatedTenderCode = validateSupplierPaymentTenderCodeCore(input.tenderCode);
  const paymentPesewas = deps.parseDecimalToPesewasStrict(Number(input.amount).toFixed(2));

  if (!input.allocations || input.allocations.length === 0) {
    throw new Error(
      "Unapplied Payment Policy Violation: Unapplied supplier payments are blocked pending approval. Each supplier payment must allocate to specific posted invoices."
    );
  }

  if (input.idempotencyKey && input.idempotencyKey.trim()) {
    const existing = await db.supplierPayment.findFirst({
      where: { idempotencyKey: input.idempotencyKey.trim(), businessId: input.businessId },
      include: { allocations: true },
    });
    if (existing) {
      return { payment: existing, idempotentReplay: true };
    }
  }

  return await db.$transaction(async (tx: any) => {
    const lockKey = `sup_pay:${input.businessId}:${input.supplierId.trim()}`;
    await deps.acquireFailClosedAdvisoryLock(tx, lockKey);

    const sortedInvoiceIds = deps.sortDeterministicIds(input.allocations.map((a) => a.invoiceId));
    for (const invId of sortedInvoiceIds) {
      await deps.acquireFailClosedAdvisoryLock(tx, `sup_inv:${input.businessId}:${invId}`);
    }
    await deps.acquireSupplierInvoiceLocks(tx, sortedInvoiceIds);

    const supplier = await tx.supplier.findFirst({
      where: { id: input.supplierId, businessId: input.businessId },
    });
    if (!supplier) {
      throw new Error("Supplier not found or belongs to another business tenant");
    }

    const gate = await deps.checkPostingCutoverEligibility(input.businessId, tx);
    if (!gate.eligible) {
      throw new Error(
        gate.reason ||
        "ERR_CUTOVER_NOT_APPROVED: General Ledger cutover date has not been formally approved."
      );
    }

    const tenderAccount = await tx.account.findFirst({
      where: { businessId: input.businessId, code: validatedTenderCode, isActive: true },
    });
    if (!tenderAccount) {
      throw new Error(
        `Settlement Account Error: Tender account (${validatedTenderCode}) not found or inactive.`
      );
    }

    const apAccount = await tx.account.findFirst({
      where: { businessId: input.businessId, code: ACCOUNTS_PAYABLE_CODE, isActive: true },
    });
    if (!apAccount) {
      throw new Error(
        `Posting Accounts Error: Accounts Payable account (${ACCOUNTS_PAYABLE_CODE}) not found or inactive.`
      );
    }

    let totalAllocatedPesewas = BigInt(0);
    const validatedAllocations: Array<{
      invoice: any;
      allocPesewas: bigint;
      recognizedApPesewas: bigint;
    }> = [];

    for (const alloc of input.allocations) {
      if (alloc.amount <= 0) {
        throw new Error(`Allocation to invoice ${alloc.invoiceId} must be positive`);
      }
      const allocPesewas = deps.parseDecimalToPesewasStrict(Number(alloc.amount).toFixed(2));
      totalAllocatedPesewas += allocPesewas;

      const invoice = await tx.supplierInvoice.findFirst({
        where: { id: alloc.invoiceId, businessId: input.businessId },
        include: { postingEvents: { orderBy: { createdAt: "asc" } } },
      });
      if (!invoice) {
        throw new Error(`Supplier invoice ${alloc.invoiceId} not found`);
      }
      if (invoice.supplierId !== input.supplierId) {
        throw new Error(
          `Cross-Supplier Error: Invoice ${invoice.invoiceNumber} does not belong to supplier ${supplier.name}`
        );
      }
      if (
        invoice.status !== "POSTED" &&
        invoice.status !== "PARTIALLY_PAID" &&
        invoice.status !== "PARTIALLY_POSTED"
      ) {
        throw new Error(
          `Cannot pay invoice ${invoice.invoiceNumber} with status ${invoice.status}`
        );
      }

      const { recognizedApPesewas, remainingPayablePesewas } =
        computeInvoiceRemainingPayablePesewas(invoice, invoice.postingEvents);
      if (allocPesewas > remainingPayablePesewas) {
        throw new Error(
          `Overpayment Violation: Allocation of GH₵${Number(allocPesewas) / 100} exceeds remaining balance of GH₵${Number(remainingPayablePesewas) / 100} for invoice ${invoice.invoiceNumber}.`
        );
      }

      validatedAllocations.push({ invoice, allocPesewas, recognizedApPesewas });
    }

    if (totalAllocatedPesewas !== paymentPesewas) {
      throw new Error(
        `Allocation Mismatch Violation: Total allocated (GH₵${Number(totalAllocatedPesewas) / 100}) must exactly equal payment amount (GH₵${Number(paymentPesewas) / 100}). Unapplied balances are prohibited.`
      );
    }

    const paymentAmountNum = Number(deps.formatPesewasToDecimalString(paymentPesewas));

    const event = await deps.createFinancialEvent(
      {
        businessId: input.businessId,
        eventType: "EXPENSE_PAYMENT",
        sourceType: "SUPPLIER_PAYMENT",
        sourceId: cleanRef,
        idempotencyKey: input.idempotencyKey?.trim() || `sup_pay_${Date.now()}`,
        metadata: {
          supplierId: input.supplierId,
          paymentReference: cleanRef,
          totalAmountPesewas: paymentPesewas.toString(),
          tenderCode: validatedTenderCode,
        },
      },
      tx
    );

    const journal = await deps.createJournalTransaction(
      {
        businessId: input.businessId,
        description: `Supplier Payment: ${supplier.name} (Ref #${cleanRef})`,
        transactionDate: input.paymentDate ? new Date(input.paymentDate) : new Date(),
        eventId: event.id,
        postedById: input.userId || undefined,
        lines: [
          {
            accountId: apAccount.id,
            debit: paymentAmountNum,
            credit: 0,
            description: `Clear AP: ${supplier.name}`,
          },
          {
            accountId: tenderAccount.id,
            debit: 0,
            credit: paymentAmountNum,
            description: `Payment via Tender ${validatedTenderCode}`,
          },
        ],
      },
      tx
    );

    const paymentRecord = await tx.supplierPayment.create({
      data: {
        businessId: input.businessId,
        supplierId: input.supplierId,
        paymentReference: cleanRef,
        paymentDate: input.paymentDate ? new Date(input.paymentDate) : new Date(),
        totalAmount: paymentAmountNum,
        totalAmountPesewas: paymentPesewas,
        tenderCode: validatedTenderCode,
        status: "POSTED",
        notes: input.notes?.trim() || null,
        idempotencyKey: input.idempotencyKey?.trim() || null,
        createdById: input.userId || null,
        journalEntryId: journal.id,
      },
    });

    for (const { invoice, allocPesewas, recognizedApPesewas } of validatedAllocations) {
      await tx.supplierInvoicePayment.create({
        data: {
          businessId: input.businessId,
          paymentId: paymentRecord.id,
          invoiceId: invoice.id,
          amount: Number(deps.formatPesewasToDecimalString(allocPesewas)),
          amountPesewas: allocPesewas,
        },
      });

      const newPaidPesewas = BigInt(invoice.paidAmountPesewas) + allocPesewas;
      const isFullySettled =
        newPaidPesewas + BigInt(invoice.creditedAmountPesewas) >= recognizedApPesewas;
      const hasHeld = BigInt(invoice.heldAmountPesewas ?? 0) > BigInt(0);

      await tx.supplierInvoice.update({
        where: { id: invoice.id },
        data: {
          paidAmount: Number(deps.formatPesewasToDecimalString(newPaidPesewas)),
          paidAmountPesewas: newPaidPesewas,
          status: isFullySettled && !hasHeld ? "PAID" : "PARTIALLY_PAID",
        },
      });
    }

    return { payment: paymentRecord, idempotentReplay: false };
  });
}

export interface ReverseSupplierPaymentCoreInput {
  businessId: string;
  paymentId: string;
  userId: string;
  reason: string;
}

export async function reverseSupplierPaymentCore(
  deps: SupplierFinanceDeps,
  db: any,
  input: ReverseSupplierPaymentCoreInput
) {
  await deps.ensureDefaultBusiness(input.businessId);

  if (!input.reason || input.reason.trim() === "") {
    throw new Error("A reversal reason is required for financial accountability");
  }

  return await db.$transaction(async (tx: any) => {
    const paymentId = input.paymentId.trim();
    const lockKey = `sup_pay_rev:${input.businessId}:${paymentId}`;
    await deps.acquireFailClosedAdvisoryLock(tx, lockKey);
    if (deps.acquireSupplierPaymentLocks) {
      await deps.acquireSupplierPaymentLocks(tx, [paymentId]);
    }

    const originalPayment = await tx.supplierPayment.findFirst({
      where: { id: paymentId, businessId: input.businessId },
      include: { allocations: true },
    });

    if (!originalPayment) {
      throw new Error("Supplier payment record not found");
    }

    if (originalPayment.status === "REVERSED") {
      throw new Error("Duplicate Reversal Error: This supplier payment has already been reversed");
    }

    await deps.acquireFailClosedAdvisoryLock(
      tx,
      `sup_pay:${input.businessId}:${originalPayment.supplierId}`
    );
    const sortedInvoiceIds = deps.sortDeterministicIds(
      originalPayment.allocations.map((a: any) => a.invoiceId)
    );
    for (const invId of sortedInvoiceIds) {
      await deps.acquireFailClosedAdvisoryLock(tx, `sup_inv:${input.businessId}:${invId}`);
    }
    await deps.acquireSupplierInvoiceLocks(tx, sortedInvoiceIds);

    const allocAmountByInvoice = new Map<string, bigint>();
    for (const alloc of originalPayment.allocations) {
      allocAmountByInvoice.set(
        alloc.invoiceId,
        (allocAmountByInvoice.get(alloc.invoiceId) ?? BigInt(0)) + BigInt(alloc.amountPesewas)
      );
    }

    for (const invId of sortedInvoiceIds) {
      const allocAmt = allocAmountByInvoice.get(invId) ?? BigInt(0);
      const invoice = await tx.supplierInvoice.findUniqueOrThrow({
        where: { id: invId },
      });

      const updatedPaidPesewas = BigInt(invoice.paidAmountPesewas) - allocAmt;
      let updatedStatus =
        BigInt(invoice.heldAmountPesewas ?? 0) > BigInt(0) ? "PARTIALLY_POSTED" : "POSTED";
      if (updatedPaidPesewas > BigInt(0) || BigInt(invoice.creditedAmountPesewas) > BigInt(0)) {
        updatedStatus = "PARTIALLY_PAID";
      }

      await tx.supplierInvoice.update({
        where: { id: invoice.id },
        data: {
          paidAmount: Number(deps.formatPesewasToDecimalString(updatedPaidPesewas)),
          paidAmountPesewas: updatedPaidPesewas,
          status: updatedStatus,
        },
      });
    }

    let reversalJournalId: string | null = null;
    if (originalPayment.journalEntryId) {
      const reversedJournal = await deps.reverseJournalTransaction(
        {
          businessId: input.businessId,
          transactionId: originalPayment.journalEntryId,
          reason: input.reason.trim(),
          reversedById: input.userId,
        },
        tx
      );
      reversalJournalId = reversedJournal.id;
    }

    const compensating = await tx.supplierPayment.create({
      data: {
        businessId: input.businessId,
        supplierId: originalPayment.supplierId,
        paymentReference: `[REV] ${originalPayment.paymentReference}`,
        paymentDate: new Date(),
        totalAmount: 0,
        totalAmountPesewas: BigInt(0),
        tenderCode: originalPayment.tenderCode,
        status: "REVERSED",
        notes: `Compensating audit trace reference for Payment #${originalPayment.id}. Reason: ${input.reason.trim()}`,
        createdById: input.userId,
        reversalReason: input.reason.trim(),
        reversedAt: new Date(),
        reversedById: input.userId,
        reversalJournalId,
      },
    });

    const updatedOriginal = await tx.supplierPayment.update({
      where: { id: originalPayment.id },
      data: {
        status: "REVERSED",
        reversalReason: input.reason.trim(),
        reversedAt: new Date(),
        reversedById: input.userId,
        reversalJournalId,
        compensatingPaymentId: compensating.id,
      },
    });

    return { original: updatedOriginal, compensating };
  });
}
