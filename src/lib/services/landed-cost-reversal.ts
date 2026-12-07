import { prisma, ensureDefaultBusiness } from "@/lib/db/prisma";
import {
  formatPesewasToDecimalString,
  parseDecimalToPesewasStrict,
} from "@/lib/financial/pesewa";
import {
  acquireBatchShipmentReceiptItemLocks,
  acquireBatchShipmentReceiptLocks,
  acquireFailClosedAdvisoryLock,
  acquireInboundShipmentItemLocks,
  acquireInboundShipmentLocks,
  acquireInventoryLocks,
  acquireSupplierInvoiceLineLocks,
  acquireSupplierInvoiceLocks,
  sortDeterministicIds,
} from "@/lib/inventory/locking";
import { checkPostingCutoverEligibility } from "./expenses";
import { createFinancialEvent, createJournalTransaction } from "./financial-core";
import {
  allocateLandedCostInTx,
  LANDED_COST_CLEARING_ACCOUNT,
  LandedCostAllocationDeps,
  MERCHANDISE_INVENTORY_ACCOUNT,
} from "./landed-cost-allocation";
import { Prisma } from "@prisma/client";

/**
 * Stage 4D.5: Landed-Cost Reversal & Correction Engine
 *
 * Implements append-only reversal (POL-4.4) and atomic reverse-and-reallocate
 * correction (POL-4.8) with strict D-4D-02 / D-4D-03 / D-4D-04 enforcement.
 */

export interface ReverseLandedCostInput {
  businessId: string;
  allocationId: string;
  reversedAmountPesewas?: bigint | null;
  reason: string;
  idempotencyKey: string;
  actorId: string;
}

export interface CorrectLandedCostInput {
  businessId: string;
  sourceAllocationId: string;
  targetInvoiceLineId?: string | null;
  requestedAmountPesewas?: bigint | null;
  targetReceiptItemIds?: string[] | null;
  reason: string;
  idempotencyKey: string;
  actorId: string;
}

const DEFAULT_DEPS: LandedCostAllocationDeps = {
  ensureDefaultBusiness,
  checkPostingCutoverEligibility,
  acquireFailClosedAdvisoryLock,
  acquireSupplierInvoiceLocks,
  acquireSupplierInvoiceLineLocks,
  acquireInboundShipmentLocks,
  acquireInboundShipmentItemLocks,
  acquireBatchShipmentReceiptLocks,
  acquireBatchShipmentReceiptItemLocks,
  acquireInventoryLocks,
  sortDeterministicIds,
  createFinancialEvent,
  createJournalTransaction,
};

export async function reverseLandedCostAllocationInTx(
  deps: LandedCostAllocationDeps,
  tx: any,
  input: ReverseLandedCostInput,
  options: { targetAllocationStatus?: "REVERSED" | "CORRECTED_REVERSED" } = {}
) {
  const allocationId = input.allocationId?.trim();
  const reason = input.reason?.trim();
  const idempotencyKey = input.idempotencyKey?.trim();
  const actorId = input.actorId?.trim();
  const targetAllocationStatus = options.targetAllocationStatus ?? "REVERSED";

  if (!allocationId) {
    throw new Error("ERR_ALLOCATION_ID_REQUIRED: allocationId is required.");
  }
  if (!reason) {
    throw new Error("ERR_REVERSAL_REASON_REQUIRED: A non-blank reversal reason is required.");
  }
  if (!idempotencyKey) {
    throw new Error("ERR_IDEMPOTENCY_KEY_REQUIRED: idempotencyKey is required.");
  }
  if (!actorId) {
    throw new Error("ERR_ACTOR_REQUIRED: actorId is required.");
  }
  if (
    input.reversedAmountPesewas !== null &&
    input.reversedAmountPesewas !== undefined &&
    input.reversedAmountPesewas <= 0n
  ) {
    throw new Error("ERR_NON_POSITIVE_REVERSAL: reversedAmountPesewas must be greater than zero.");
  }

  // Tier 0: Idempotency advisory lock
  await deps.acquireFailClosedAdvisoryLock(
    tx,
    `lc_rev_idemp:${input.businessId}:${idempotencyKey}`
  );

  const existingReplay = await tx.landedCostAllocationReversal.findFirst({
    where: { businessId: input.businessId, idempotencyKey },
  });
  if (existingReplay) {
    if (
      existingReplay.allocationId !== allocationId ||
      (input.reversedAmountPesewas !== null &&
        input.reversedAmountPesewas !== undefined &&
        BigInt(existingReplay.reversedAmountPesewas) !== input.reversedAmountPesewas)
    ) {
      throw new Error(
        `ERR_IDEMPOTENCY_CONFLICT: Reversal idempotencyKey "${idempotencyKey}" already used for a different payload.`
      );
    }
    return {
      status: "IDEMPOTENT_REPLAY" as const,
      reversal: existingReplay,
      reversedAmountPesewas: BigInt(existingReplay.reversedAmountPesewas),
    };
  }

  // Fail-closed cutover gate
  const gate = await deps.checkPostingCutoverEligibility(input.businessId, tx);
  if (!gate.eligible) {
    throw new Error(
      gate.reason || "ERR_CUTOVER_NOT_APPROVED: General Ledger cutover date is not approved."
    );
  }

  // Pre-fetch allocation to determine canonical lock IDs
  const preAlloc = await tx.landedCostAllocation.findFirst({
    where: { id: allocationId, businessId: input.businessId },
    include: {
      batchItem: { select: { productId: true } },
    },
  });
  if (!preAlloc) {
    throw new Error("ERR_ALLOCATION_NOT_FOUND: Landed-cost allocation not found for business.");
  }

  // Canonical D-4D-03 Lock Hierarchy: Tier 1 -> Tier 2 -> Tier 3 -> Tier 4
  await deps.acquireFailClosedAdvisoryLock(
    tx,
    `lc_alloc:${input.businessId}:${preAlloc.invoiceLineId}`
  );
  await deps.acquireSupplierInvoiceLocks(tx, [preAlloc.invoiceId]);
  await deps.acquireSupplierInvoiceLineLocks(tx, [preAlloc.invoiceLineId]);
  await deps.acquireInboundShipmentLocks(tx, [preAlloc.shipmentId]);
  await deps.acquireBatchShipmentReceiptLocks(tx, [preAlloc.receiptId]);
  await deps.acquireBatchShipmentReceiptItemLocks(tx, [preAlloc.receiptItemId]);
  await deps.acquireInventoryLocks(tx, {
    productIds: preAlloc.batchItem?.productId ? [preAlloc.batchItem.productId] : [],
    batchIds: [preAlloc.batchId],
    batchItemIds: [preAlloc.batchItemId],
  });

  // Re-read authoritative locked records
  const allocation = await tx.landedCostAllocation.findUniqueOrThrow({
    where: { id: allocationId },
    include: {
      reversal: true,
      batch: true,
      batchItem: true,
    },
  });

  if (allocation.reversal || allocation.status !== "ALLOCATED") {
    throw new Error(
      `ERR_ALREADY_REVERSED: Allocation ${allocationId} already has status ${allocation.status}.`
    );
  }

  // POL-4.4: Reversal strictly blocked once batch has commenced sales or lacks VERIFIED_UNSOLD status
  if (
    allocation.batch.hasCommencedSales === true ||
    allocation.batch.salesHistoryStatus !== "VERIFIED_UNSOLD"
  ) {
    throw new Error(
      `ERR_COMMENCED_BATCH_REVERSAL_BLOCKED: Batch ${allocation.batchId} has commenced sales or unverified history; route to manual review.`
    );
  }

  if (
    allocation.batchItem.totalCostPesewas === null ||
    allocation.batchItem.totalCostPesewas === undefined ||
    allocation.batchItem.remainingCostPesewas === null ||
    allocation.batchItem.remainingCostPesewas === undefined
  ) {
    throw new Error(
      `ERR_UNVERIFIED_LEGACY_BATCH_ITEM: BatchItem ${allocation.batchItemId} lacks Stage 4D pesewa authority.`
    );
  }

  const allocatedPesewas = BigInt(allocation.allocatedAmountPesewas);
  const revAmount =
    input.reversedAmountPesewas !== null && input.reversedAmountPesewas !== undefined
      ? input.reversedAmountPesewas
      : allocatedPesewas;

  if (revAmount <= 0n || revAmount > allocatedPesewas) {
    throw new Error(
      `ERR_REVERSAL_EXCEEDS_ALLOCATION: Requested reversal ${revAmount}p outside 1..${allocatedPesewas}p.`
    );
  }
  if (revAmount !== allocatedPesewas) {
    throw new Error(
      `ERR_PARTIAL_REVERSAL_UNSUPPORTED: Allocation ${allocationId} (${allocatedPesewas}p) must be reversed in full because LandedCostAllocationReversal.allocationId is unique.`
    );
  }

  const prevTotalCostPesewas = BigInt(allocation.batchItem.totalCostPesewas);
  const prevRemainingCostPesewas = BigInt(allocation.batchItem.remainingCostPesewas);
  if (prevRemainingCostPesewas < revAmount || prevTotalCostPesewas < revAmount) {
    throw new Error(
      `ERR_INSUFFICIENT_CARRYING_VALUE: Remaining carrying value (${prevRemainingCostPesewas}p) is insufficient to reverse ${revAmount}p.`
    );
  }

  const prevAddlPesewas = parseDecimalToPesewasStrict(
    String(allocation.batch.additionalCosts ?? "0.00")
  );
  if (prevAddlPesewas < revAmount) {
    throw new Error(
      `ERR_INSUFFICIENT_BATCH_ADDITIONAL_COST: Batch.additionalCosts (${prevAddlPesewas}p) < reversal (${revAmount}p).`
    );
  }

  // Post REVERSAL FinancialEvent & balanced JournalTransaction (DR 1390 / CR 1310)
  const finEvent = await deps.createFinancialEvent(
    {
      businessId: input.businessId,
      eventType: "REVERSAL",
      sourceType: "LANDED_COST_ALLOCATION_REVERSAL",
      sourceId: allocationId,
      idempotencyKey: `lc_rev_fin_${input.businessId}_${idempotencyKey}`,
      metadata: {
        allocationId,
        invoiceLineId: allocation.invoiceLineId,
        reversedAmountPesewas: revAmount.toString(),
        reason,
      },
    },
    tx
  );

  if (finEvent?.isIdempotentReplay) {
    throw new Error("ERR_DUPLICATE_FINANCIAL_EVENT: Reversal FinancialEvent already exists.");
  }

  const clrAcct = await tx.account.findFirst({
    where: { businessId: input.businessId, code: LANDED_COST_CLEARING_ACCOUNT, isActive: true },
  });
  const invAcct = await tx.account.findFirst({
    where: { businessId: input.businessId, code: MERCHANDISE_INVENTORY_ACCOUNT, isActive: true },
  });
  if (!clrAcct || !invAcct) {
    throw new Error("ERR_MISSING_COA_ACCOUNTS: Accounts 1390 and 1310 must be active.");
  }

  const amountNum = Number(formatPesewasToDecimalString(revAmount));
  const reversalJournal = await deps.createJournalTransaction(
    {
      businessId: input.businessId,
      description: `Reversal of landed-cost allocation ${allocationId}: ${reason}`,
      eventId: finEvent.id,
      lines: [
        {
          accountId: clrAcct.id,
          debit: amountNum,
          credit: 0,
          description: `Restore Landed Cost Clearing (1390)`,
        },
        {
          accountId: invAcct.id,
          debit: 0,
          credit: amountNum,
          description: `Reverse capitalized landed cost from Inventory (1310)`,
        },
      ],
    },
    tx
  );

  // Persist append-only reversal record & update allocation status
  const reversal = await tx.landedCostAllocationReversal.create({
    data: {
      businessId: input.businessId,
      allocationId,
      invoiceLineId: allocation.invoiceLineId,
      batchId: allocation.batchId,
      batchItemId: allocation.batchItemId,
      reversedUnits: allocation.allocatedUnits,
      reversedAmountPesewas: revAmount,
      reason,
      financialEventId: finEvent.id,
      journalReversalId: reversalJournal.id,
      idempotencyKey,
      reversedById: actorId,
    },
  });

  await tx.landedCostAllocation.update({
    where: { id: allocationId },
    data: { status: targetAllocationStatus },
  });

  // Restore exact BatchItem & Batch carrying values
  const nextTotalCostPesewas = prevTotalCostPesewas - revAmount;
  const nextRemainingCostPesewas = prevRemainingCostPesewas - revAmount;
  const qtyPurchased = BigInt(allocation.batchItem.quantityPurchased);

  await tx.batchItem.update({
    where: { id: allocation.batchItemId },
    data: {
      totalCostPesewas: nextTotalCostPesewas,
      remainingCostPesewas: nextRemainingCostPesewas,
      totalCost: new Prisma.Decimal(formatPesewasToDecimalString(nextTotalCostPesewas)),
      unitCost: new Prisma.Decimal(
        formatPesewasToDecimalString(nextTotalCostPesewas / qtyPurchased)
      ),
    },
  });

  const prevPurchasePesewas = parseDecimalToPesewasStrict(
    String(allocation.batch.purchaseCost ?? "0.00")
  );
  const nextAddlPesewas = prevAddlPesewas - revAmount;
  const nextTotalInvPesewas = prevPurchasePesewas + nextAddlPesewas;

  await tx.batch.update({
    where: { id: allocation.batchId },
    data: {
      additionalCosts: new Prisma.Decimal(formatPesewasToDecimalString(nextAddlPesewas)),
      totalInvestment: new Prisma.Decimal(formatPesewasToDecimalString(nextTotalInvPesewas)),
    },
  });

  return {
    status: "REVERSED" as const,
    reversal,
    reversedAmountPesewas: revAmount,
    financialEventId: finEvent.id,
    journalTransactionId: reversalJournal.id,
  };
}

export async function reverseLandedCostAllocationCore(
  deps: LandedCostAllocationDeps,
  db: any,
  input: ReverseLandedCostInput
) {
  await deps.ensureDefaultBusiness(input.businessId);
  return await db.$transaction(async (tx: any) => {
    return await reverseLandedCostAllocationInTx(deps, tx, input);
  });
}

export async function correctLandedCostAllocationCore(
  deps: LandedCostAllocationDeps,
  db: any,
  input: CorrectLandedCostInput
) {
  await deps.ensureDefaultBusiness(input.businessId);

  const sourceAllocationId = input.sourceAllocationId?.trim();
  const reason = input.reason?.trim();
  const idempotencyKey = input.idempotencyKey?.trim();
  const actorId = input.actorId?.trim();

  if (!sourceAllocationId) {
    throw new Error("ERR_SOURCE_ALLOCATION_REQUIRED: sourceAllocationId is required.");
  }
  if (!reason) {
    throw new Error("ERR_CORRECTION_REASON_REQUIRED: A non-blank correction reason is required.");
  }
  if (!idempotencyKey) {
    throw new Error("ERR_IDEMPOTENCY_KEY_REQUIRED: idempotencyKey is required.");
  }
  if (!actorId) {
    throw new Error("ERR_ACTOR_REQUIRED: actorId is required.");
  }

  return await db.$transaction(async (tx: any) => {
    // Tier 0: Correction idempotency advisory lock
    await deps.acquireFailClosedAdvisoryLock(
      tx,
      `lc_corr_idemp:${input.businessId}:${idempotencyKey}`
    );

    const existingCorrection = await tx.landedCostAllocationCorrection.findFirst({
      where: { businessId: input.businessId, idempotencyKey },
    });
    if (existingCorrection) {
      if (existingCorrection.sourceAllocationId !== sourceAllocationId) {
        throw new Error(
          `ERR_IDEMPOTENCY_CONFLICT: Correction idempotencyKey "${idempotencyKey}" already used for another allocation.`
        );
      }
      return {
        status: "IDEMPOTENT_REPLAY" as const,
        correction: existingCorrection,
      };
    }

    // 1. Reverse full source allocation atomically
    const revResult = await reverseLandedCostAllocationInTx(
      deps,
      tx,
      {
        businessId: input.businessId,
        allocationId: sourceAllocationId,
        reversedAmountPesewas: null,
        reason: `Correction reversal: ${reason}`,
        idempotencyKey: `corr_rev_${idempotencyKey}`,
        actorId,
      },
      { targetAllocationStatus: "CORRECTED_REVERSED" }
    );

    const targetInvoiceLineId =
      input.targetInvoiceLineId?.trim() || revResult.reversal.invoiceLineId;

    // 2. Allocate replacement atomically via Stage 4D.4 engine
    const allocResult = await allocateLandedCostInTx(deps, tx, {
      businessId: input.businessId,
      invoiceLineId: targetInvoiceLineId,
      idempotencyKey: `corr_alloc_${idempotencyKey}`,
      actorId,
      requestedAmountPesewas: input.requestedAmountPesewas ?? null,
      receiptItemIds: input.targetReceiptItemIds ?? null,
    });

    const replacementIds = (allocResult.allocations || []).map((a: any) => a.id);

    // 3. Persist immutable correction lineage
    const correction = await tx.landedCostAllocationCorrection.create({
      data: {
        businessId: input.businessId,
        sourceAllocationId,
        reversalId: revResult.reversal.id,
        replacementAllocationIdsJson: JSON.stringify(replacementIds),
        reason,
        actorId,
        idempotencyKey,
      },
    });

    return {
      status: "CORRECTED" as const,
      correction,
      reversal: revResult.reversal,
      replacementAllocations: allocResult.allocations,
      reversedAmountPesewas: revResult.reversedAmountPesewas,
      allocatedAmountPesewas: allocResult.allocatedAmountPesewas,
    };
  });
}

export async function reverseLandedCostAllocation(input: ReverseLandedCostInput) {
  return reverseLandedCostAllocationCore(DEFAULT_DEPS, prisma, input);
}

export async function correctLandedCostAllocation(input: CorrectLandedCostInput) {
  return correctLandedCostAllocationCore(DEFAULT_DEPS, prisma, input);
}
