import { prisma, ensureDefaultBusiness } from "@/lib/db/prisma";
import { getBusinessDayBounds } from "@/lib/utils";
import { logAudit } from "./audit";
import {
  UNASSIGNED_BATCH_KEY,
  extractCollectionItems,
  calculateDepositAllocations,
  buildCollectionsReport,
  roundToTwoDecimals,
  CollectionsReportResult,
  RawSaleRecord,
  RawDebtPaymentRecord,
  RawBatchRecord,
  ExistingAllocationRecord,
  BankDepositRecord,
} from "@/lib/calculations/collections";
import { Prisma } from "@prisma/client";
import { computeFinancialSummary } from "@/lib/calculations/reporting-engine";

export interface GetCollectionsFilter {
  quickRange?: string;
  startDate?: Date | string;
  endDate?: Date | string;
  batchId?: string;
}

export interface RecordBankDepositInput {
  businessId: string;
  userId?: string | null;
  batchId?: string | null;
  amount: number;
  depositDate?: Date | string | null;
  reference?: string | null;
  notes?: string | null;
  idempotencyKey?: string | null;
}

async function fetchCollectionsDataset(
  db: Prisma.TransactionClient | typeof prisma,
  businessId: string
) {
  const [sales, debtPayments, batches] = await Promise.all([
    db.sale.findMany({
      where: { businessId },
      select: {
        id: true,
        saleDate: true,
        totalAmount: true,
        discount: true,
        amountPaid: true,
        balanceDue: true,
        paymentMethod: true,
        status: true,
        customer: {
          select: { id: true, name: true },
        },
        saleItems: {
          select: {
            id: true,
            batchId: true,
            quantity: true,
            revenue: true,
            batch: {
              select: { reference: true },
            },
          },
        },
        salePayments: {
          where: { isVoided: false },
          select: {
            id: true,
            amount: true,
            paymentMethod: true,
            paymentDate: true,
            paymentRef: true,
            debtPaymentId: true,
            notes: true,
            isVoided: true,
          },
        },
        refunds: {
          select: {
            id: true,
            refundDate: true,
            cashRefunded: true,
            items: {
              select: {
                saleItemId: true,
                batchId: true,
                refundAmount: true,
              },
            },
          },
        },
        debtPayments: {
          select: {
            id: true,
            amount: true,
            paymentDate: true,
            paymentMethod: true,
            allocationBreakdown: true,
            saleId: true,
          },
        },
      },
      orderBy: { saleDate: "asc" },
    }),
    db.debtPayment.findMany({
      where: { businessId },
      select: {
        id: true,
        amount: true,
        paymentDate: true,
        paymentMethod: true,
        saleId: true,
        allocationBreakdown: true,
        notes: true,
        customer: {
          select: { id: true, name: true },
        },
        sale: {
          select: { id: true, status: true },
        },
      },
      orderBy: { paymentDate: "asc" },
    }),
    db.batch.findMany({
      where: { businessId },
      select: {
        id: true,
        reference: true,
        status: true,
        purchaseDate: true,
        totalInvestment: true,
        notes: true,
      },
      orderBy: { purchaseDate: "desc" },
    }),
  ]);

  const rawSales: RawSaleRecord[] = sales.map((s) => ({
    id: s.id,
    saleDate: s.saleDate,
    totalAmount: s.totalAmount.toNumber(),
    discount: s.discount.toNumber(),
    amountPaid: s.amountPaid.toNumber(),
    balanceDue: s.balanceDue.toNumber(),
    paymentMethod: s.paymentMethod,
    status: s.status,
    customer: s.customer,
    saleItems: s.saleItems.map((si) => ({
      id: si.id,
      batchId: si.batchId,
      batchReference: si.batch?.reference || null,
      quantity: si.quantity,
      revenue: si.revenue.toNumber(),
    })),
    salePayments: s.salePayments.map((sp) => ({
      id: sp.id,
      amount: sp.amount.toNumber(),
      paymentMethod: sp.paymentMethod,
      paymentDate: sp.paymentDate,
      paymentRef: sp.paymentRef,
      debtPaymentId: sp.debtPaymentId,
      notes: sp.notes,
      isVoided: sp.isVoided,
    })),
    refunds: s.refunds.map((r) => ({
      id: r.id,
      refundDate: r.refundDate,
      cashRefunded: r.cashRefunded.toNumber(),
      items: (r.items || []).map((ri) => ({
        saleItemId: ri.saleItemId,
        batchId: ri.batchId,
        refundAmount: ri.refundAmount.toNumber(),
      })),
    })),
    debtPayments: s.debtPayments.map((dp) => ({
      id: dp.id,
      amount: dp.amount.toNumber(),
      paymentDate: dp.paymentDate,
      paymentMethod: dp.paymentMethod,
      allocationBreakdown: dp.allocationBreakdown,
      saleId: dp.saleId,
    })),
  }));

  const rawDebtPayments: RawDebtPaymentRecord[] = debtPayments.map((dp) => ({
    id: dp.id,
    amount: dp.amount.toNumber(),
    paymentDate: dp.paymentDate,
    paymentMethod: dp.paymentMethod,
    saleId: dp.saleId,
    notes: dp.notes,
    customer: dp.customer,
    sale: dp.sale,
    allocationBreakdown: Array.isArray(dp.allocationBreakdown)
      ? (dp.allocationBreakdown as any)
      : null,
  }));

  const rawBatches: RawBatchRecord[] = batches.map((b) => ({
    id: b.id,
    reference: b.reference,
    status: b.status,
    purchaseDate: b.purchaseDate,
    totalInvestment: b.totalInvestment.toNumber(),
    notes: b.notes,
  }));

  let existingAllocations: ExistingAllocationRecord[] = [];
  let existingDeposits: BankDepositRecord[] = [];

  try {
    const [allocations, deposits] = await Promise.all([
      (db as any).depositAllocation.findMany({
        where: { businessId },
        select: {
          id: true,
          depositId: true,
          batchId: true,
          amount: true,
          collectionType: true,
          collectionId: true,
          collectionDate: true,
        },
      }),
      (db as any).bankDeposit.findMany({
        where: { businessId },
        include: {
          batch: {
            select: { id: true, reference: true },
          },
          createdBy: {
            select: { id: true, name: true, email: true },
          },
        },
        orderBy: { depositDate: "desc" },
      }),
    ]);

    existingAllocations = allocations.map((a: any) => ({
      id: a.id,
      depositId: a.depositId,
      batchId: a.batchId || null,
      amount: a.amount.toNumber(),
      collectionType: a.collectionType,
      collectionId: a.collectionId,
      collectionDate: a.collectionDate,
    }));

    existingDeposits = deposits.map((d: any) => ({
      id: d.id,
      batchId: d.batchId || null,
      batchReference: d.batch?.reference || null,
      amount: d.amount.toNumber(),
      depositDate: d.depositDate,
      reference: d.reference,
      notes: d.notes,
      createdById: d.createdById,
      createdByName: d.createdBy?.name || null,
      createdAt: d.createdAt,
    }));
  } catch (err: any) {
    console.warn(
      "[Collections] BankDeposit/DepositAllocation tables not reachable or unmigrated:",
      err?.message || err
    );
  }

  return {
    sales,
    rawSales,
    rawDebtPayments,
    rawBatches,
    existingAllocations,
    existingDeposits,
  };
}

/**
 * Generates the authoritative Weekly Collections & Bank Deposits report for the authenticated business.
 */
export async function getWeeklyCollectionsReport(
  businessId: string,
  filter?: GetCollectionsFilter
): Promise<CollectionsReportResult> {
  await ensureDefaultBusiness(businessId);

  const { startDate, endDate } = getBusinessDayBounds(
    filter?.quickRange,
    filter?.startDate,
    filter?.endDate
  );

  const {
    sales,
    rawSales,
    rawDebtPayments,
    rawBatches,
    existingAllocations,
    existingDeposits,
  } = await fetchCollectionsDataset(prisma, businessId);

  const collectionItems = extractCollectionItems(rawSales, rawDebtPayments);
  const refundOutflows = sales.flatMap((s) =>
    (s.refunds || [])
      .filter((r) => r.cashRefunded.toNumber() > 0)
      .map((r) => ({
        date: r.refundDate,
        amount: r.cashRefunded.toNumber(),
      }))
  );

  const engineCollectionsCheck = computeFinancialSummary({
    sales: sales
      .filter((s) => s.status !== "VOIDED")
      .map((s) => ({
        id: s.id,
        status: s.status,
        paymentMethod: s.paymentMethod,
        totalAmount: s.totalAmount,
        amountPaid: s.amountPaid,
        balanceDue: s.balanceDue,
        salePayments: s.salePayments,
        debtPayments: rawDebtPayments,
      })),
  });

  return buildCollectionsReport({
    collectionItems,
    allocations: existingAllocations,
    deposits: existingDeposits,
    batches: rawBatches,
    sales: rawSales,
    filterBatchId: filter?.batchId || null,
    refundOutflows,
    legacyUpfrontReceipts: engineCollectionsCheck.legacyUnrecordedUpfront,
    startDate,
    endDate,
    quickRange: filter?.quickRange,
  });
}

/**
 * Records a new bank deposit and atomically allocates it to the oldest outstanding collections.
 * When `input.batchId` is provided, restricts allocation strictly to that batch's unallocated collections.
 */
export async function recordBankDeposit(input: RecordBankDepositInput) {
  await ensureDefaultBusiness(input.businessId);

  const cleanAmount = roundToTwoDecimals(Number(input.amount) || 0);
  if (cleanAmount <= 0) {
    throw new Error("Deposit amount must be greater than zero.");
  }

  const cleanBatchId =
    typeof input.batchId === "string" && input.batchId.trim() ? input.batchId.trim() : null;

  // 1. Idempotency Check: if idempotencyKey was already processed, return existing deposit safely
  if (input.idempotencyKey) {
    try {
      const existing = await (prisma as any).bankDeposit.findUnique({
        where: { idempotencyKey: input.idempotencyKey },
        include: {
          batch: { select: { id: true, reference: true } },
          createdBy: { select: { id: true, name: true, email: true } },
          allocations: true,
        },
      });
      if (existing) {
        return {
          deposit: {
            id: existing.id,
            batchId: existing.batchId || null,
            batchReference: existing.batch?.reference || null,
            amount: existing.amount.toNumber(),
            depositDate: existing.depositDate,
            reference: existing.reference,
            notes: existing.notes,
            createdById: existing.createdById,
            createdByName: existing.createdBy?.name || null,
            createdAt: existing.createdAt,
          },
          allocationsCount: existing.allocations.length,
          isReplay: true,
        };
      }
    } catch {
      // Table check fallback
    }
  }

  // 2. Interactive Database Transaction with Concurrency Control
  const result = await prisma.$transaction(
    async (tx) => {
      try {
        const lockKey = `bank_deposit:${input.businessId}`;
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`;
      } catch {
        // Ignore if running on non-PostgreSQL mock adapter
      }

      let targetBatch: { id: string; reference: string } | null = null;
      if (cleanBatchId && cleanBatchId !== UNASSIGNED_BATCH_KEY) {
        targetBatch = await tx.batch.findFirst({
          where: { id: cleanBatchId, businessId: input.businessId },
          select: { id: true, reference: true },
        });
        if (!targetBatch) {
          throw new Error("Selected batch was not found for this business.");
        }
      }

      const { rawSales, rawDebtPayments, existingAllocations } = await fetchCollectionsDataset(
        tx,
        input.businessId
      );

      const collectionItems = extractCollectionItems(rawSales, rawDebtPayments);

      const allocationResult = calculateDepositAllocations(
        collectionItems,
        existingAllocations,
        cleanAmount,
        cleanBatchId
          ? {
              batchId: cleanBatchId,
              batchLabel: targetBatch
                ? `Batch #${targetBatch.reference}`
                : "General / Unassigned Collections",
            }
          : undefined
      );

      if (!allocationResult.success) {
        throw new Error(allocationResult.error || "Failed to allocate deposit to collections.");
      }

      const depositDate = input.depositDate ? new Date(input.depositDate) : new Date();

      const createdDeposit = await (tx as any).bankDeposit.create({
        data: {
          businessId: input.businessId,
          batchId: targetBatch?.id || null,
          createdById: input.userId || null,
          amount: new Prisma.Decimal(cleanAmount),
          depositDate,
          reference: input.reference?.trim() || null,
          notes: input.notes?.trim() || null,
          idempotencyKey: input.idempotencyKey || null,
          allocations: {
            create: allocationResult.newAllocations.map((na) => ({
              businessId: input.businessId,
              batchId: na.batchId || null,
              amount: new Prisma.Decimal(na.amount),
              collectionType: na.collectionType,
              collectionId: na.collectionId,
              collectionDate: na.collectionDate,
            })),
          },
        },
        include: {
          batch: { select: { id: true, reference: true } },
          createdBy: { select: { id: true, name: true, email: true } },
          allocations: true,
        },
      });

      return {
        deposit: {
          id: createdDeposit.id,
          batchId: createdDeposit.batchId || null,
          batchReference: createdDeposit.batch?.reference || null,
          amount: createdDeposit.amount.toNumber(),
          depositDate: createdDeposit.depositDate,
          reference: createdDeposit.reference,
          notes: createdDeposit.notes,
          createdById: createdDeposit.createdById,
          createdByName: createdDeposit.createdBy?.name || null,
          createdAt: createdDeposit.createdAt,
        },
        allocationsCount: createdDeposit.allocations.length,
        remainingPool: roundToTwoDecimals(allocationResult.availablePool - cleanAmount),
      };
    },
    { maxWait: 10000, timeout: 20000 }
  );

  // 3. Log Audit Entry
  await logAudit({
    businessId: input.businessId,
    userId: input.userId || null,
    action: "BANK_DEPOSIT_RECORDED",
    entityType: "BANK_DEPOSIT",
    entityId: result.deposit.id,
    details: {
      batchId: result.deposit.batchId,
      batchReference: result.deposit.batchReference,
      amount: cleanAmount,
      depositDate: result.deposit.depositDate,
      reference: result.deposit.reference,
      allocationsCount: result.allocationsCount,
      remainingPool: result.remainingPool,
      idempotencyKey: input.idempotencyKey,
    },
  });

  return result;
}

/**
 * Lists bank deposits for the authenticated business, optionally scoped to a batch.
 */
export async function getBankDeposits(
  businessId: string,
  batchId?: string
): Promise<BankDepositRecord[]> {
  await ensureDefaultBusiness(businessId);

  try {
    const cleanBatchId = batchId?.trim();
    const where: Record<string, any> = { businessId };
    if (cleanBatchId === UNASSIGNED_BATCH_KEY) {
      where.batchId = null;
    } else if (cleanBatchId) {
      where.batchId = cleanBatchId;
    }

    const deposits = await (prisma as any).bankDeposit.findMany({
      where,
      include: {
        batch: { select: { id: true, reference: true } },
        createdBy: { select: { id: true, name: true, email: true } },
      },
      orderBy: { depositDate: "desc" },
    });

    return deposits.map((d: any) => ({
      id: d.id,
      batchId: d.batchId || null,
      batchReference: d.batch?.reference || null,
      amount: d.amount.toNumber(),
      depositDate: d.depositDate,
      reference: d.reference,
      notes: d.notes,
      createdById: d.createdById,
      createdByName: d.createdBy?.name || null,
      createdAt: d.createdAt,
    }));
  } catch (err: any) {
    console.warn("[Collections] Failed to fetch bank deposits:", err?.message || err);
    return [];
  }
}
