import { prisma, ensureDefaultBusiness } from "@/lib/db/prisma";
import { allocateHareNiemeyerPesewas } from "@/lib/financial/hare-niemeyer";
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
import { ELIGIBLE_LANDED_COST_CATEGORIES } from "./landed-cost-classification";
import { Prisma } from "@prisma/client";

/**
 * Stage 4D.4: Authoritative Landed-Cost Allocation Engine
 *
 * Implements D-4D-01 (cumulative receipt cap), D-4D-02 (exact BigInt pesewa authority),
 * D-4D-03 (canonical 5-tier lock hierarchy), D-4D-04 (1:1 shipment scope),
 * and POL-4.1 through POL-4.12.
 */

export const LANDED_COST_CLEARING_ACCOUNT = "1390";
export const MERCHANDISE_INVENTORY_ACCOUNT = "1310";

export interface LandedCostCapState {
  readonly postedLineAmountPesewas: bigint;
  readonly frozenDenominatorUnits: number;
  readonly cumulativeAcceptedUnits: number;
  readonly capPesewas: bigint;
  readonly grossAllocatedPesewas: bigint;
  readonly reversedAllocatedPesewas: bigint;
  readonly netAllocatedPesewas: bigint;
  readonly remainingAllocatablePesewas: bigint;
  readonly outstanding1390Pesewas: bigint;
}

export interface AllocateLandedCostInput {
  businessId: string;
  invoiceLineId: string;
  idempotencyKey: string;
  actorId: string;
  requestedAmountPesewas?: bigint | null;
  receiptItemIds?: string[] | null;
}

export interface LandedCostAllocationDeps {
  ensureDefaultBusiness: (businessId: string) => Promise<any>;
  checkPostingCutoverEligibility: (
    businessId: string,
    tx?: any
  ) => Promise<{ eligible: boolean; reason?: string }>;
  acquireFailClosedAdvisoryLock: (tx: any, lockKey: string) => Promise<void>;
  acquireSupplierInvoiceLocks: (tx: any, invoiceIds: string[]) => Promise<string[]>;
  acquireSupplierInvoiceLineLocks: (tx: any, invoiceLineIds: string[]) => Promise<string[]>;
  acquireInboundShipmentLocks: (tx: any, shipmentIds: string[]) => Promise<string[]>;
  acquireInboundShipmentItemLocks: (tx: any, shipmentItemIds: string[]) => Promise<string[]>;
  acquireBatchShipmentReceiptLocks: (tx: any, receiptIds: string[]) => Promise<string[]>;
  acquireBatchShipmentReceiptItemLocks: (tx: any, receiptItemIds: string[]) => Promise<string[]>;
  acquireInventoryLocks: (
    tx: any,
    input: { productIds?: string[]; batchIds?: string[]; batchItemIds?: string[] }
  ) => Promise<any>;
  sortDeterministicIds: (ids?: (string | null | undefined)[] | null) => string[];
  createFinancialEvent: (input: any, client?: any) => Promise<any>;
  createJournalTransaction: (input: any, client?: any) => Promise<any>;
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

/**
 * Pure BigInt computation of D-4D-01 cumulative receipt cap and remaining allocatable 1390 balance.
 */
export function computeLandedCostCapState(params: {
  postedLineAmountPesewas: bigint;
  frozenDenominatorUnits: number;
  cumulativeAcceptedUnits: number;
  grossAllocatedPesewas: bigint;
  reversedAllocatedPesewas: bigint;
}): LandedCostCapState {
  const {
    postedLineAmountPesewas: P,
    frozenDenominatorUnits: D,
    cumulativeAcceptedUnits: K,
    grossAllocatedPesewas: G,
    reversedAllocatedPesewas: R,
  } = params;

  if (typeof P !== "bigint" || P <= 0n) {
    throw new Error("ERR_INVALID_POSTED_AMOUNT: Posted landed-cost amount must be positive bigint.");
  }
  if (!Number.isInteger(D) || D <= 0) {
    throw new Error("ERR_INVALID_DENOMINATOR: Frozen shipment denominator must be a positive integer.");
  }
  if (!Number.isInteger(K) || K < 0 || K > D) {
    throw new Error(
      `ERR_INVALID_RECEIPT_UNITS: Cumulative accepted units (${K}) must be within 0..${D}.`
    );
  }
  if (typeof G !== "bigint" || G < 0n || typeof R !== "bigint" || R < 0n || R > G) {
    throw new Error("ERR_INVALID_ALLOCATION_LEDGER_SUMS: Allocation/reversal sums are inconsistent.");
  }

  const capPesewas = (P * BigInt(K)) / BigInt(D);
  const netAllocatedPesewas = G - R;
  const effectiveCap = capPesewas < P ? capPesewas : P;
  const remainingAllocatablePesewas =
    effectiveCap > netAllocatedPesewas ? effectiveCap - netAllocatedPesewas : 0n;
  const outstanding1390Pesewas = P - netAllocatedPesewas;

  return {
    postedLineAmountPesewas: P,
    frozenDenominatorUnits: D,
    cumulativeAcceptedUnits: K,
    capPesewas,
    grossAllocatedPesewas: G,
    reversedAllocatedPesewas: R,
    netAllocatedPesewas,
    remainingAllocatablePesewas,
    outstanding1390Pesewas,
  };
}

export async function allocateLandedCostCore(
  deps: LandedCostAllocationDeps,
  db: any,
  input: AllocateLandedCostInput
) {
  await deps.ensureDefaultBusiness(input.businessId);
  return await db.$transaction(async (tx: any) => {
    return await allocateLandedCostInTx(deps, tx, input);
  });
}

export async function allocateLandedCostInTx(
  deps: LandedCostAllocationDeps,
  tx: any,
  input: AllocateLandedCostInput
) {
  const invoiceLineId = input.invoiceLineId?.trim();
  const idempotencyKey = input.idempotencyKey?.trim();
  const actorId = input.actorId?.trim();

  if (!invoiceLineId) {
    throw new Error("ERR_INVOICE_LINE_REQUIRED: invoiceLineId is required.");
  }
  if (!idempotencyKey) {
    throw new Error("ERR_IDEMPOTENCY_KEY_REQUIRED: idempotencyKey is required.");
  }
  if (!actorId) {
    throw new Error("ERR_ACTOR_REQUIRED: actorId is required.");
  }
  if (
    input.requestedAmountPesewas !== null &&
    input.requestedAmountPesewas !== undefined &&
    input.requestedAmountPesewas <= 0n
  ) {
    throw new Error("ERR_NON_POSITIVE_ALLOCATION: requestedAmountPesewas must be greater than zero.");
  }

  // Tier 0: Idempotency advisory lock
    await deps.acquireFailClosedAdvisoryLock(
      tx,
      `lc_alloc_idemp:${input.businessId}:${idempotencyKey}`
    );

    // Check idempotent replay before mutating anything
    const existingForIdemp = await tx.landedCostAllocation.findMany({
      where: {
        businessId: input.businessId,
        idempotencyKey: { startsWith: `${idempotencyKey}:` },
      },
      orderBy: { id: "asc" },
    });

    if (existingForIdemp.length > 0) {
      const sameLine = existingForIdemp.every((a: any) => a.invoiceLineId === invoiceLineId);
      const existingSum = existingForIdemp.reduce(
        (acc: bigint, a: any) => acc + BigInt(a.allocatedAmountPesewas),
        0n
      );
      if (
        !sameLine ||
        (input.requestedAmountPesewas !== null &&
          input.requestedAmountPesewas !== undefined &&
          existingSum !== input.requestedAmountPesewas)
      ) {
        throw new Error(
          `ERR_IDEMPOTENCY_CONFLICT: Idempotency key "${idempotencyKey}" already used for a different landed-cost allocation payload.`
        );
      }
      return {
        status: "IDEMPOTENT_REPLAY" as const,
        allocations: existingForIdemp,
        allocatedAmountPesewas: existingSum,
      };
    }

    // Fail-closed cutover gate
    const gate = await deps.checkPostingCutoverEligibility(input.businessId, tx);
    if (!gate.eligible) {
      throw new Error(
        gate.reason || "ERR_CUTOVER_NOT_APPROVED: General Ledger cutover date is not approved."
      );
    }

    // Tier 1: Entity advisory lock
    await deps.acquireFailClosedAdvisoryLock(
      tx,
      `lc_alloc:${input.businessId}:${invoiceLineId}`
    );

    // Pre-fetch line to determine invoiceId and targetShipmentId for canonical lock order
    const preLine = await tx.supplierInvoiceLine.findUnique({
      where: { id: invoiceLineId },
      include: {
        invoice: true,
        landedCostClassification: true,
      },
    });
    if (!preLine || preLine.invoice?.businessId !== input.businessId) {
      throw new Error("ERR_INVOICE_LINE_NOT_FOUND: Supplier invoice line not found for business.");
    }

    // Tier 2: SupplierInvoice ASC -> SupplierInvoiceLine ASC
    await deps.acquireSupplierInvoiceLocks(tx, [preLine.invoiceId]);
    await deps.acquireSupplierInvoiceLineLocks(tx, [invoiceLineId]);

    // Re-read authoritative locked invoice line + classification
    const line = await tx.supplierInvoiceLine.findUniqueOrThrow({
      where: { id: invoiceLineId },
      include: {
        invoice: true,
        landedCostClassification: true,
        landedCostAllocations: true,
        landedCostAllocationReversals: true,
      },
    });

    if (line.lineType !== "LANDED_COST") {
      throw new Error(`ERR_INVALID_LINE_TYPE: Line type ${line.lineType} is not LANDED_COST.`);
    }
    if (line.debitAccountCode !== LANDED_COST_CLEARING_ACCOUNT) {
      throw new Error(
        `ERR_INVALID_CLEARING_ACCOUNT: LANDED_COST line must target ${LANDED_COST_CLEARING_ACCOUNT}.`
      );
    }
    if (line.postingStatus !== "LINE_POSTED") {
      throw new Error(
        `ERR_LINE_NOT_POSTED: Line postingStatus is ${line.postingStatus}; must be LINE_POSTED.`
      );
    }

    const cls = line.landedCostClassification;
    if (!cls || cls.status !== "ELIGIBLE_FOR_CAPITALIZATION") {
      throw new Error(
        `ERR_NOT_ELIGIBLE: Classification status is ${cls?.status ?? "MISSING"}, not ELIGIBLE_FOR_CAPITALIZATION.`
      );
    }
    if (!ELIGIBLE_LANDED_COST_CATEGORIES.has(cls.category)) {
      throw new Error(
        `ERR_CATEGORY_NOT_ELIGIBLE: Category ${cls.category} is not in the POL-4.5 eligible whitelist.`
      );
    }
    if (!line.targetShipmentId || line.targetShipmentId !== cls.targetShipmentId) {
      throw new Error("ERR_SHIPMENT_SCOPE_MISMATCH: Missing or inconsistent 1:1 targetShipmentId.");
    }

    const targetShipmentId = line.targetShipmentId;

    // Tier 3: InboundShipment -> InboundShipmentItem -> BatchShipmentReceipt -> BatchShipmentReceiptItem
    await deps.acquireInboundShipmentLocks(tx, [targetShipmentId]);

    const shipment = await tx.inboundShipment.findFirst({
      where: { id: targetShipmentId, businessId: input.businessId },
      include: {
        items: { orderBy: { id: "asc" } },
        receipts: {
          where: { status: "POSTED" },
          orderBy: { id: "asc" },
          include: {
            items: {
              where: { valuationStatus: "POSTED", acceptedUnits: { gt: 0 } },
              orderBy: { id: "asc" },
              include: {
                batch: true,
                batchItem: true,
              },
            },
          },
        },
      },
    });

    if (!shipment) {
      throw new Error("ERR_SHIPMENT_NOT_FOUND: Target shipment not found for business.");
    }
    if (shipment.status === "CANCELLED") {
      throw new Error("ERR_SHIPMENT_CANCELLED: Cannot allocate to a cancelled shipment.");
    }

    const sortedShipmentItemIds = deps.sortDeterministicIds(
      (shipment.items || []).map((i: any) => i.id)
    );
    await deps.acquireInboundShipmentItemLocks(tx, sortedShipmentItemIds);

    const allPostedReceiptItems: any[] = [];
    const receiptIds: string[] = [];
    for (const r of shipment.receipts || []) {
      receiptIds.push(r.id);
      for (const ri of r.items || []) {
        allPostedReceiptItems.push(ri);
      }
    }

    await deps.acquireBatchShipmentReceiptLocks(tx, deps.sortDeterministicIds(receiptIds));
    await deps.acquireBatchShipmentReceiptItemLocks(
      tx,
      deps.sortDeterministicIds(allPostedReceiptItems.map((ri) => ri.id))
    );

    // Tier 4: Product ASC -> Batch ASC -> BatchItem ASC
    const productIds = deps.sortDeterministicIds(
      allPostedReceiptItems.map((ri) => ri.batchItem?.productId)
    );
    const batchIds = deps.sortDeterministicIds(allPostedReceiptItems.map((ri) => ri.batchId));
    const batchItemIds = deps.sortDeterministicIds(
      allPostedReceiptItems.map((ri) => ri.batchItemId)
    );
    await deps.acquireInventoryLocks(tx, { productIds, batchIds, batchItemIds });

    // Re-read Batch and BatchItem rows AFTER acquiring Tier 4 inventory locks
    // to prevent stale pre-lock reads from overwriting concurrent PPV/sale/reversal updates.
    const [freshBatches, freshBatchItems] = await Promise.all([
      batchIds.length > 0
        ? tx.batch.findMany({ where: { id: { in: batchIds } } })
        : Promise.resolve([]),
      batchItemIds.length > 0
        ? tx.batchItem.findMany({ where: { id: { in: batchItemIds } } })
        : Promise.resolve([]),
    ]);
    const freshBatchById = new Map(freshBatches.map((b: any) => [b.id, b]));
    const freshBatchItemById = new Map(freshBatchItems.map((bi: any) => [bi.id, bi]));
    for (const ri of allPostedReceiptItems) {
      if (ri.batchId && freshBatchById.has(ri.batchId)) {
        ri.batch = freshBatchById.get(ri.batchId);
      }
      if (ri.batchItemId && freshBatchItemById.has(ri.batchItemId)) {
        ri.batchItem = freshBatchItemById.get(ri.batchItemId);
      }
    }

    // Calculate cumulative accepted units K across all POSTED receipt items on targetShipmentId
    const cumulativeAcceptedUnits = allPostedReceiptItems.reduce(
      (sum: number, ri: any) => sum + Number(ri.acceptedUnits || 0),
      0
    );

    if (cumulativeAcceptedUnits <= 0) {
      throw new Error("ERR_NO_ACCEPTED_RECEIPTS: Zero posted accepted physical units on shipment.");
    }

    // D-4D-01 cumulative cap state
    const grossAllocatedPesewas = (line.landedCostAllocations || []).reduce(
      (acc: bigint, a: any) => acc + BigInt(a.allocatedAmountPesewas),
      0n
    );
    const reversedAllocatedPesewas = (line.landedCostAllocationReversals || []).reduce(
      (acc: bigint, r: any) => acc + BigInt(r.reversedAmountPesewas),
      0n
    );

    const capState = computeLandedCostCapState({
      postedLineAmountPesewas: BigInt(line.amountPesewas),
      frozenDenominatorUnits: shipment.expectedTotalUnits,
      cumulativeAcceptedUnits,
      grossAllocatedPesewas,
      reversedAllocatedPesewas,
    });

    const waveAmount =
      input.requestedAmountPesewas !== null && input.requestedAmountPesewas !== undefined
        ? input.requestedAmountPesewas
        : capState.remainingAllocatablePesewas;

    if (waveAmount <= 0n || waveAmount > capState.remainingAllocatablePesewas) {
      throw new Error(
        `ERR_ALLOCATION_EXCEEDS_RECEIPT_CAP: Requested ${waveAmount}p exceeds remaining allocatable ${capState.remainingAllocatablePesewas}p (Cap(K)=${capState.capPesewas}p, Net=${capState.netAllocatedPesewas}p).`
      );
    }

    // Filter eligible unallocated receipt items for this invoice line
    const alreadyAllocatedReceiptItemIds = new Set(
      (line.landedCostAllocations || [])
        .filter((a: any) => a.status === "ALLOCATED")
        .map((a: any) => a.receiptItemId)
    );

    const requestedSet =
      Array.isArray(input.receiptItemIds) && input.receiptItemIds.length > 0
        ? new Set(input.receiptItemIds.map((id) => id.trim()))
        : null;

    const targetReceiptItems = allPostedReceiptItems.filter((ri) => {
      if (alreadyAllocatedReceiptItemIds.has(ri.id)) return false;
      if (requestedSet && !requestedSet.has(ri.id)) return false;
      return true;
    });

    if (requestedSet) {
      for (const reqId of requestedSet) {
        if (!targetReceiptItems.some((ri) => ri.id === reqId)) {
          throw new Error(
            `ERR_INVALID_RECEIPT_TARGET: Receipt item "${reqId}" is not eligible or already allocated.`
          );
        }
      }
    }

    if (targetReceiptItems.length === 0) {
      throw new Error("ERR_NO_ELIGIBLE_RECEIPT_TARGETS: No unallocated POSTED receipt items available.");
    }

    // Verify every target Batch & BatchItem
    for (const ri of targetReceiptItems) {
      if (!ri.batch || !ri.batchItem) {
        throw new Error(`ERR_MISSING_BATCH_LINK: Receipt item ${ri.id} lacks Batch/BatchItem.`);
      }
      if (ri.batch.hasCommencedSales === true || ri.batch.salesHistoryStatus !== "VERIFIED_UNSOLD") {
        throw new Error(
          `ERR_COMMENCED_BATCH_ALLOCATION_FORBIDDEN: Batch ${ri.batch.id} has commenced sales or unverified history.`
        );
      }
      if (
        ri.batchItem.totalCostPesewas === null ||
        ri.batchItem.totalCostPesewas === undefined ||
        ri.batchItem.remainingCostPesewas === null ||
        ri.batchItem.remainingCostPesewas === undefined
      ) {
        throw new Error(
          `ERR_UNVERIFIED_LEGACY_BATCH_ITEM: BatchItem ${ri.batchItem.id} lacks Stage 4D pesewa carrying value.`
        );
      }
    }

    // Deterministic Hare-Niemeyer distribution across target receipt items
    const hareResult = allocateHareNiemeyerPesewas(
      waveAmount,
      targetReceiptItems.map((ri) => ({
        id: ri.id,
        weight: BigInt(ri.acceptedUnits),
        hasCommencedSales: ri.batch.hasCommencedSales,
      }))
    );

    // Post FinancialEvent & balanced JournalTransaction (DR 1310 / CR 1390)
    const priorAllocEventCount = await tx.financialEvent.count({
      where: {
        businessId: input.businessId,
        eventType: "LANDED_COST_ALLOCATION",
        sourceType: "LANDED_COST_ALLOCATION",
        sourceId: invoiceLineId,
      },
    });

    const finEvent = await deps.createFinancialEvent(
      {
        businessId: input.businessId,
        eventType: "LANDED_COST_ALLOCATION",
        sourceType: "LANDED_COST_ALLOCATION",
        sourceId: invoiceLineId,
        eventSequence: priorAllocEventCount + 1,
        idempotencyKey: `lc_alloc_fin_${input.businessId}_${idempotencyKey}`,
        metadata: {
          invoiceLineId,
          targetShipmentId,
          waveAmountPesewas: waveAmount.toString(),
          capPesewas: capState.capPesewas.toString(),
          cumulativeAcceptedUnits,
          frozenDenominatorUnits: shipment.expectedTotalUnits,
        },
      },
      tx
    );

    if (finEvent?.isIdempotentReplay) {
      throw new Error("ERR_DUPLICATE_FINANCIAL_EVENT: FinancialEvent already exists for idempotencyKey.");
    }

    const invAcct = await tx.account.findFirst({
      where: { businessId: input.businessId, code: MERCHANDISE_INVENTORY_ACCOUNT, isActive: true },
    });
    const clrAcct = await tx.account.findFirst({
      where: { businessId: input.businessId, code: LANDED_COST_CLEARING_ACCOUNT, isActive: true },
    });
    if (!invAcct || !clrAcct) {
      throw new Error("ERR_MISSING_COA_ACCOUNTS: Accounts 1310 and 1390 must be active.");
    }

    const amountNum = Number(formatPesewasToDecimalString(waveAmount));
    const journalTxn = await deps.createJournalTransaction(
      {
        businessId: input.businessId,
        description: `Landed-cost allocation for InvoiceLine ${invoiceLineId} (Shipment ${shipment.shipmentNumber})`,
        eventId: finEvent.id,
        lines: [
          {
            accountId: invAcct.id,
            debit: amountNum,
            credit: 0,
            description: `Capitalize landed cost to Inventory (1310)`,
          },
          {
            accountId: clrAcct.id,
            debit: 0,
            credit: amountNum,
            description: `Clear Landed Cost Clearing (1390)`,
          },
        ],
      },
      tx
    );

    const allocByReceiptItemId = new Map(
      hareResult.items.map((item) => [item.id, item.allocatedPesewas])
    );

    const createdAllocations: any[] = [];
    let totalCapitalizedPesewas = 0n;

    // Persist allocations & update BatchItem / Batch in deterministic batchItemId ASC order
    const orderedTargets = [...targetReceiptItems].sort((a, b) =>
      a.batchItemId < b.batchItemId ? -1 : a.batchItemId > b.batchItemId ? 1 : 0
    );

    for (const ri of orderedTargets) {
      const deltaPesewas = allocByReceiptItemId.get(ri.id) ?? 0n;
      if (deltaPesewas <= 0n) {
        throw new Error(`ERR_ZERO_TARGET_ALLOCATION: Computed zero allocation for receipt item ${ri.id}.`);
      }

      const allocation = await tx.landedCostAllocation.create({
        data: {
          businessId: input.businessId,
          invoiceId: line.invoiceId,
          invoiceLineId,
          shipmentId: targetShipmentId,
          receiptId: ri.receiptId,
          receiptItemId: ri.id,
          batchId: ri.batchId,
          batchItemId: ri.batchItemId,
          allocatedUnits: ri.acceptedUnits,
          frozenDenominatorUnits: shipment.expectedTotalUnits,
          allocatedAmountPesewas: deltaPesewas,
          status: "ALLOCATED",
          financialEventId: finEvent.id,
          journalTransactionId: journalTxn.id,
          idempotencyKey: `${idempotencyKey}:${ri.id}`,
          allocatedById: actorId,
        },
      });
      createdAllocations.push(allocation);

      const nextTotalCostPesewas = BigInt(ri.batchItem.totalCostPesewas) + deltaPesewas;
      const nextRemainingCostPesewas = BigInt(ri.batchItem.remainingCostPesewas) + deltaPesewas;
      const qtyPurchased = BigInt(ri.batchItem.quantityPurchased);
      const nextUnitCostStr = formatPesewasToDecimalString(nextTotalCostPesewas / qtyPurchased);
      const nextTotalCostStr = formatPesewasToDecimalString(nextTotalCostPesewas);

      await tx.batchItem.update({
        where: { id: ri.batchItemId },
        data: {
          totalCostPesewas: nextTotalCostPesewas,
          remainingCostPesewas: nextRemainingCostPesewas,
          totalCost: new Prisma.Decimal(nextTotalCostStr),
          unitCost: new Prisma.Decimal(nextUnitCostStr),
        },
      });

      const prevAddlPesewas = parseDecimalToPesewasStrict(String(ri.batch.additionalCosts ?? "0.00"));
      const prevPurchasePesewas = parseDecimalToPesewasStrict(String(ri.batch.purchaseCost ?? "0.00"));
      const nextAddlPesewas = prevAddlPesewas + deltaPesewas;
      const nextTotalInvPesewas = prevPurchasePesewas + nextAddlPesewas;

      const nextAddlDecimal = new Prisma.Decimal(formatPesewasToDecimalString(nextAddlPesewas));
      const nextTotalInvDecimal = new Prisma.Decimal(formatPesewasToDecimalString(nextTotalInvPesewas));

      await tx.batch.update({
        where: { id: ri.batchId },
        data: {
          additionalCosts: nextAddlDecimal,
          totalInvestment: nextTotalInvDecimal,
        },
      });
      ri.batch.additionalCosts = nextAddlDecimal;
      ri.batch.totalInvestment = nextTotalInvDecimal;

      totalCapitalizedPesewas += deltaPesewas;
    }

    // In-transaction reconciliation invariant
    if (totalCapitalizedPesewas !== waveAmount) {
      throw new Error(
        `ERR_RECONCILIATION_MISMATCH: Capitalized ${totalCapitalizedPesewas}p != waveAmount ${waveAmount}p.`
      );
    }

    return {
      status: "ALLOCATED" as const,
      allocations: createdAllocations,
      allocatedAmountPesewas: waveAmount,
      financialEventId: finEvent.id,
      journalTransactionId: journalTxn.id,
      capState: computeLandedCostCapState({
        postedLineAmountPesewas: BigInt(line.amountPesewas),
        frozenDenominatorUnits: shipment.expectedTotalUnits,
        cumulativeAcceptedUnits,
        grossAllocatedPesewas: grossAllocatedPesewas + waveAmount,
        reversedAllocatedPesewas,
      }),
    };
}

export async function allocateLandedCost(input: AllocateLandedCostInput) {
  return allocateLandedCostCore(DEFAULT_DEPS, prisma, input);
}
