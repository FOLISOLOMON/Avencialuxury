import { prisma, ensureDefaultBusiness } from "@/lib/db/prisma";
import {
  allocateStockFIFO,
  AvailableBatchStock,
  consumeBatchItemCostPesewas,
} from "@/lib/inventory/fifo";
import { formatPesewasToDecimalString } from "@/lib/financial/pesewa";
import { acquireFailClosedAdvisoryLock, acquireInventoryLocks, sortDeterministicIds } from "@/lib/inventory/locking";
import {
  redeemCustomerCreditInTx,
  convertReservedCreditToRedemptionInTx,
  restoreRedeemedCreditForRefundInTx,
  toBigIntPesewas,
  bigIntPesewasToNumber,
} from "./customer-credits";
import { syncBatchStatus } from "./batches";
import {
  fromPesewas,
  isDebtPaymentRecordReversed,
  mergeRecordedSalePayments,
} from "@/lib/calculations/reporting-engine";
import { PaymentMethod, Prisma, CancellationStatus, Role } from "@prisma/client";
import { createNotification, evaluateInventoryTransitions } from "./notifications";
import { automationEngine } from "@/lib/automation/engine";
import { BusinessEventType } from "@/lib/automation/events";
import { logAudit } from "./audit";
import { recomputeCustomerDerivedPreferences } from "./customer-intelligence";
import {
  recordSalePayments,
  SplitTenderItem,
} from "./payment-ledger-integration";
import {
  createFinancialEvent,
  createJournalTransaction,
  reverseJournalTransaction,
  FinancialEventTypeEnum,
} from "./financial-core";
import { checkPostingCutoverEligibility } from "./expenses";
import {
  buildIdempotencyMarker,
  extractIdempotencyMarker,
  stripIdempotencyMarker,
  mergeNotesPreservingIdempotencyMarker,
  hasActiveDebtPaymentsForSale,
  validateSaleEditAuthorization,
  validateSaleCancellationRequestAuthorization,
} from "./sales-idempotency-auth";
import {
  runDeferredPostCommitTasks,
  type DeferredPostCommitLogger,
  type DeferredPostCommitTask,
} from "./sales-post-commit";

export {
  buildIdempotencyMarker,
  extractIdempotencyMarker,
  stripIdempotencyMarker,
  mergeNotesPreservingIdempotencyMarker,
  hasActiveDebtPaymentsForSale,
  validateSaleEditAuthorization,
  validateSaleCancellationRequestAuthorization,
  runDeferredPostCommitTasks,
};

export interface SaleProductInput {
  productId: string;
  quantity: number;
  unitPrice: number;
}

export function normalizePaymentMethod(method?: string | null): PaymentMethod {
  if (!method) return PaymentMethod.CASH;
  const upper = String(method).toUpperCase().trim();
  if (upper === "MOBILE_MONEY" || upper === "MOMO" || upper === "MTN" || upper === "VODAFONE" || upper === "AIRTELTIGO") {
    return PaymentMethod.MOBILE_MONEY;
  }
  if (upper === "BANK_TRANSFER" || upper === "BANK" || upper === "TRANSFER") {
    return PaymentMethod.BANK_TRANSFER;
  }
  if (upper === "CARD" || upper === "POS" || upper === "VISA" || upper === "MASTERCARD") {
    return PaymentMethod.CARD;
  }
  if (upper === "OTHER") {
    return PaymentMethod.OTHER;
  }
  return PaymentMethod.CASH;
}

export interface CreateSaleInput {
  businessId: string;
  creatorId?: string | null;
  customerId?: string | null;
  saleDate?: Date | null;
  dueDate?: Date | string | null;
  discount?: number | null;
  giftWrapFee?: number | null;
  giftMessage?: string | null;
  freeDeliveryQualified?: boolean;
  paymentMethod?: PaymentMethod | string | null;
  amountPaid?: number | null;
  storeCreditAmount?: number | null;
  onlineOrderId?: string | null;
  payments?: SplitTenderItem[] | null;
  notes?: string | null;
  idempotencyKey?: string | null;
  items: SaleProductInput[];
}

export interface SalesServiceDeps {
  db?: any;
  audit?: typeof logAudit;
  notify?: typeof createNotification;
  emitEvent?: (event: any) => void;
  evalInventory?: typeof evaluateInventoryTransitions;
  ensureBiz?: typeof ensureDefaultBusiness;
  skipEnsureBusiness?: boolean;
  deferPostCommit?: (fn: () => Promise<void>) => void;
  deferredLogger?: DeferredPostCommitLogger;
}

export async function createSale(input: CreateSaleInput, deps?: SalesServiceDeps) {
  const db = deps?.db || prisma;
  const auditFn = deps?.audit || logAudit;
  const notifyFn = deps?.notify || createNotification;
  const emitFn = deps?.emitEvent || ((e: any) => automationEngine.emit(e));
  const evalInvFn = deps?.evalInventory || evaluateInventoryTransitions;
  const ensureBizFn = deps?.ensureBiz || ensureDefaultBusiness;

  if (!deps?.skipEnsureBusiness) {
    await ensureBizFn(input.businessId);
  }

  if (!input.items || input.items.length === 0) {
    throw new Error("A sale must contain at least one item");
  }

  const idempMarker = buildIdempotencyMarker(input.idempotencyKey);

  // Fast pre-transaction idempotency check
  if (idempMarker) {
    const existingSale = await db.sale.findFirst({
      where: {
        businessId: input.businessId,
        notes: { contains: idempMarker },
      },
      include: {
        customer: true,
        creator: { select: { id: true, name: true, email: true } },
        saleItems: { include: { product: true, batch: true } },
      },
    });
    if (existingSale) {
      return Object.assign(existingSale, { idempotentReplay: true });
    }
  }

  // Interactive transaction with extended 20-second timeout for cloud database resilience
  const txOutcome = await db.$transaction(
    async (tx: any) => {
      // Concurrency-safe idempotency check inside transaction
      if (idempMarker) {
        const lockKey = `sale_idemp:${input.businessId}:${idempMarker}`;
        if (typeof tx.$queryRaw === "function") {
          try {
            await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))::text`;
          } catch (lockErr: any) {
            throw new Error(`Sale Advisory Lock Error: ${lockErr?.message || lockErr}`);
          }
        } else {
          throw new Error(
            "Transaction client does not support raw queries required for advisory locking"
          );
        }

        const existingInTx = await tx.sale.findFirst({
          where: {
            businessId: input.businessId,
            notes: { contains: idempMarker },
          },
          include: {
            customer: true,
            creator: { select: { id: true, name: true, email: true } },
            saleItems: { include: { product: true, batch: true } },
          },
        });
        if (existingInTx) {
          return { sale: existingInTx, isIdempotentReplay: true };
        }
      }

      // Strict global lock hierarchy: 2. online_order_credit -> 3. cust_credit -> 5. inventory -> 6. sale_balance_lock
      const requestedStoreCreditP =
        input.storeCreditAmount && input.storeCreditAmount > 0
          ? toBigIntPesewas(input.storeCreditAmount)
          : BigInt(0);
      if (requestedStoreCreditP > BigInt(0) && !input.customerId) {
        throw new Error("A Customer must be selected to redeem store credit.");
      }
      if (input.onlineOrderId && input.customerId && typeof tx.$queryRaw === "function") {
        await acquireFailClosedAdvisoryLock(
          tx,
          `${input.businessId}:online_order_credit:${input.onlineOrderId}`
        );
      }
      if (input.customerId && (requestedStoreCreditP > BigInt(0) || input.onlineOrderId) && typeof tx.$queryRaw === "function") {
        await acquireFailClosedAdvisoryLock(
          tx,
          `${input.businessId}:cust_credit:${input.customerId}`
        );
      }

      // Concurrency hardening (Phase 2B.4 Stage 1): Deterministic Two-Phase Inventory Lock Hierarchy
      // Product rows ascending by ID -> Batch rows ascending by ID
      // If the tx client supports raw queries (PostgreSQL), acquire pessimistic row locks (FOR UPDATE)
      // to serialize concurrent transactions touching overlapping products/batches without deadlocks.
      const candidateProductIds = sortDeterministicIds(input.items.map((i) => i.productId));
      if (typeof tx.$queryRaw === "function" && candidateProductIds.length > 0) {
        // First acquire Product row locks ascending by ID
        await acquireInventoryLocks(tx, { productIds: candidateProductIds });

        // Discover active batch IDs for these products to lock them deterministically ascending
        const candidateBatches = await tx.batch.findMany({
          where: {
            businessId: input.businessId,
            status: "ACTIVE",
            batchItems: {
              some: {
                productId: { in: candidateProductIds },
                quantityRemaining: { gt: 0 },
              },
            },
          },
          select: { id: true },
          orderBy: { id: "asc" },
        });

        const candidateBatchIds = sortDeterministicIds(candidateBatches.map((b: any) => b.id));
        if (candidateBatchIds.length > 0) {
          await acquireInventoryLocks(tx, { batchIds: candidateBatchIds });

          const candidateBatchItems = await tx.batchItem.findMany({
            where: {
              batchId: { in: candidateBatchIds },
              productId: { in: candidateProductIds },
              quantityRemaining: { gt: 0 },
            },
            select: { id: true },
            orderBy: { id: "asc" },
          });
          const candidateBatchItemIds = sortDeterministicIds(candidateBatchItems.map((bi: any) => bi.id));
          if (candidateBatchItemIds.length > 0) {
            await acquireInventoryLocks(tx, { batchItemIds: candidateBatchItemIds });
          }
        }
      }

      if (input.customerId) {
        if (typeof tx.customer?.findFirst === "function") {
          const validCustomer = await tx.customer.findFirst({
            where: { id: input.customerId, businessId: input.businessId },
            select: { id: true },
          });
          if (!validCustomer) {
            throw new Error("Customer not found in this business");
          }
        } else if (typeof tx.customer?.findMany === "function") {
          const customers = await tx.customer.findMany({
            where: { businessId: input.businessId },
            select: { id: true },
          });
          if (!customers.some((c: any) => c.id === input.customerId)) {
            throw new Error("Customer not found in this business");
          }
        }
      }

      const saleItemAllocations: Array<{
        productId: string;
        batchId: string;
        quantity: number;
        unitPrice: number;
        unitCost: number;
        revenue: number;
        cost: number;
        costPesewas: bigint | null;
        isZeroCostConfirmed: boolean;
        profit: number;
      }> = [];

      const batchDeductions: Array<{
        batchItemId: string;
        deductQuantity: number;
        consumedCostPesewas: bigint | null;
        batchId: string;
      }> = [];
      const inventoryTxns: Array<{ productId: string; batchId: string; quantity: number }> = [];

      // Track running in-transaction remaining quantities & pesewa costs per BatchItem
      // so duplicate productId lines in the same sale cannot allocate from stale DB snapshots.
      const remainingQtyByBatchItemId = new Map<string, number>();
      const remainingCostByBatchItemId = new Map<string, bigint>();

      let grandTotalRevenue = 0;
      let grandTotalCost = 0;

      for (const item of input.items) {
        if (!Number.isInteger(item.quantity) || item.quantity <= 0) {
          throw new Error("Sale item quantity must be a positive integer greater than zero");
        }
        if (!Number.isFinite(item.unitPrice) || item.unitPrice < 0) {
          throw new Error("Unit price cannot be negative");
        }

        const activeBatchItems = await tx.batchItem.findMany({
          where: {
            productId: item.productId,
            quantityRemaining: { gt: 0 },
            batch: {
              businessId: input.businessId,
              status: "ACTIVE",
            },
          },
          include: {
            batch: {
              select: {
                reference: true,
                purchaseDate: true,
              },
            },
          },
          orderBy: {
            batch: {
              purchaseDate: "asc",
            },
          },
        });

        const fifoBatches: AvailableBatchStock[] = activeBatchItems
          .map((bi: any) => {
            const effectiveQty = remainingQtyByBatchItemId.has(bi.id)
              ? remainingQtyByBatchItemId.get(bi.id)!
              : bi.quantityRemaining;
            return {
              batchId: bi.batchId,
              batchReference: bi.batch.reference,
              unitCost: bi.unitCost.toNumber(),
              quantityRemaining: effectiveQty,
              purchaseDate: bi.batch.purchaseDate,
            };
          })
          .filter((b: AvailableBatchStock) => b.quantityRemaining > 0);

        const fifoResult = allocateStockFIFO(fifoBatches, item.quantity);

        if (!fifoResult.isFullyAllocated) {
          const product = await tx.product.findUnique({
            where: { id: item.productId },
            select: { name: true },
          });
          const productName = product?.name || item.productId;
          throw new Error(
            `Insufficient stock for "${productName}". Available: ${fifoResult.totalQuantityAllocated}, Requested: ${item.quantity}.`
          );
        }

        for (const alloc of fifoResult.allocations) {
          const matchingBatchItem = activeBatchItems.find((bi: any) => bi.batchId === alloc.batchId);
          if (matchingBatchItem) {
            const currentQtyRemaining = remainingQtyByBatchItemId.has(matchingBatchItem.id)
              ? remainingQtyByBatchItemId.get(matchingBatchItem.id)!
              : matchingBatchItem.quantityRemaining;
            const revenue = Math.round(alloc.quantity * item.unitPrice * 100) / 100;

            let costPesewas: bigint | null = null;
            let cost: number;

            if (
              matchingBatchItem.totalCostPesewas !== null &&
              matchingBatchItem.totalCostPesewas !== undefined &&
              matchingBatchItem.remainingCostPesewas !== null &&
              matchingBatchItem.remainingCostPesewas !== undefined
            ) {
              const currentCostRemaining = remainingCostByBatchItemId.has(matchingBatchItem.id)
                ? remainingCostByBatchItemId.get(matchingBatchItem.id)!
                : BigInt(matchingBatchItem.remainingCostPesewas);
              const pesewaResult = consumeBatchItemCostPesewas({
                quantityRemaining: currentQtyRemaining,
                remainingCostPesewas: currentCostRemaining,
                deductQuantity: alloc.quantity,
              });
              costPesewas = pesewaResult.consumedCostPesewas;
              cost = Number(formatPesewasToDecimalString(costPesewas));
              remainingCostByBatchItemId.set(
                matchingBatchItem.id,
                currentCostRemaining - pesewaResult.consumedCostPesewas
              );
            } else {
              cost = Math.round(alloc.quantity * alloc.unitCost * 100) / 100;
            }

            remainingQtyByBatchItemId.set(
              matchingBatchItem.id,
              currentQtyRemaining - alloc.quantity
            );

            const profit = Math.round((revenue - cost) * 100) / 100;

            grandTotalRevenue += revenue;
            grandTotalCost += cost;

            saleItemAllocations.push({
              productId: item.productId,
              batchId: alloc.batchId,
              quantity: alloc.quantity,
              unitPrice: item.unitPrice,
              unitCost: alloc.unitCost,
              revenue,
              cost,
              costPesewas,
              isZeroCostConfirmed: Boolean(matchingBatchItem.isZeroCostConfirmed),
              profit,
            });

            batchDeductions.push({
              batchItemId: matchingBatchItem.id,
              deductQuantity: alloc.quantity,
              consumedCostPesewas: costPesewas,
              batchId: alloc.batchId,
            });

            inventoryTxns.push({
              productId: item.productId,
              batchId: alloc.batchId,
              quantity: alloc.quantity,
            });
          }
        }
      }

      const rawGiftWrapFee = input.giftWrapFee ?? 0;
      if (
        typeof rawGiftWrapFee !== "number" ||
        !Number.isFinite(rawGiftWrapFee) ||
        rawGiftWrapFee < 0
      ) {
        throw new Error("Gift-wrapping fee must be a valid non-negative number");
      }
      const giftWrapFee = Math.round(rawGiftWrapFee * 100) / 100;
      const giftMessage = input.giftMessage?.trim() || null;
      const freeDeliveryQualified = Boolean(input.freeDeliveryQualified);

      const rawDiscount = input.discount ?? 0;
      if (typeof rawDiscount !== "number" || !Number.isFinite(rawDiscount) || rawDiscount < 0) {
        throw new Error("Discount must be a valid non-negative number");
      }
      const discount = Math.round(rawDiscount * 100) / 100;
      const subtotal = Math.round(grandTotalRevenue * 100) / 100;

      if (discount > subtotal) {
        throw new Error("Discount cannot exceed subtotal");
      }

      const totalAmount = Math.max(0, Math.round((subtotal - discount + giftWrapFee) * 100) / 100);
      const totalCost = Math.round(grandTotalCost * 100) / 100;
      const grossProfit = Math.round((totalAmount - totalCost) * 100) / 100;

      // Validate split-tender payments BEFORE creating Sale
      let splitTotal: number | null = null;
      if (input.payments && input.payments.length > 0) {
        let sum = 0;
        for (let i = 0; i < input.payments.length; i++) {
          const p = input.payments[i];
          const amt = Math.round(Number(p.amount) * 100) / 100;
          if (!Number.isFinite(amt) || amt <= 0) {
            throw new Error(`Split payment tender #${i + 1} must have a positive amount.`);
          }
          sum = Math.round((sum + amt) * 100) / 100;
        }
        if (sum > totalAmount) {
          throw new Error(
            `Split payment total (GH₵${sum.toFixed(2)}) cannot exceed sale total amount (GH₵${totalAmount.toFixed(2)}).`
          );
        }
        if (input.amountPaid !== undefined && input.amountPaid !== null) {
          const cleanReqPaid = Math.round(input.amountPaid * 100) / 100;
          if (Math.abs(sum - cleanReqPaid) > 0.01) {
            throw new Error(
              `Split payments total (GH₵${sum.toFixed(2)}) must match amountPaid (GH₵${cleanReqPaid.toFixed(2)}).`
            );
          }
        }
        splitTotal = sum;
      }

      // Calculate Payment Status & Balance Due (store credit settled separately after Sale creation so Sale.amountPaid strictly excludes store credit)
      const totalAmountP = toBigIntPesewas(totalAmount);
      if (requestedStoreCreditP > totalAmountP) {
        throw new Error("Store credit amount cannot exceed total sale amount.");
      }
      const amountPaid =
        splitTotal !== null
          ? splitTotal
          : input.amountPaid !== undefined && input.amountPaid !== null
          ? Math.min(totalAmount, Math.max(0, Math.round(input.amountPaid * 100) / 100))
          : Math.max(0, bigIntPesewasToNumber(totalAmountP - requestedStoreCreditP));

      const balanceDue = Math.max(0, Math.round((totalAmount - amountPaid) * 100) / 100);
      const projectedRemainingBalanceP = toBigIntPesewas(balanceDue) - requestedStoreCreditP;

      if (projectedRemainingBalanceP > BigInt(0) && !input.customerId) {
        throw new Error("A Customer must be selected when selling on credit or partial payment.");
      }

      let paymentStatus: "PAID" | "PARTIAL" | "UNPAID" = "PAID";
      let saleStatus: "COMPLETED" | "PARTIAL" | "UNPAID" = "COMPLETED";
      if (balanceDue > 0) {
        paymentStatus = amountPaid > 0 ? "PARTIAL" : "UNPAID";
        saleStatus = amountPaid > 0 ? "PARTIAL" : "UNPAID";
      }

      const baseNote = stripIdempotencyMarker(input.notes) || "";
      const finalNote = idempMarker
        ? `${baseNote} ${idempMarker}`.trim()
        : baseNote || null;

      // 1. Create Sale Record
      const sale = await tx.sale.create({
        data: {
          businessId: input.businessId,
          creatorId: input.creatorId || null,
          customerId: input.customerId || null,
          saleDate: input.saleDate || new Date(),
          dueDate: input.dueDate ? new Date(input.dueDate) : null,
          subtotal: new Prisma.Decimal(subtotal),
          discount: new Prisma.Decimal(discount),
          giftWrapFee: new Prisma.Decimal(giftWrapFee),
          giftMessage,
          freeDeliveryQualified,
          totalAmount: new Prisma.Decimal(totalAmount),
          totalCost: new Prisma.Decimal(totalCost),
          grossProfit: new Prisma.Decimal(grossProfit),
          paymentMethod: normalizePaymentMethod(input.paymentMethod),
          paymentStatus,
          status: saleStatus,
          amountPaid: new Prisma.Decimal(amountPaid),
          balanceDue: new Prisma.Decimal(balanceDue),
          notes: finalNote,
          saleItems: {
            create: saleItemAllocations.map((sa) => ({
              productId: sa.productId,
              batchId: sa.batchId,
              quantity: sa.quantity,
              unitPrice: new Prisma.Decimal(sa.unitPrice),
              unitCost: new Prisma.Decimal(sa.unitCost),
              revenue: new Prisma.Decimal(sa.revenue),
              cost: new Prisma.Decimal(sa.cost),
              costPesewas: sa.costPesewas,
              isZeroCostConfirmed: sa.isZeroCostConfirmed,
              profit: new Prisma.Decimal(sa.profit),
            })),
          },
        },
        include: {
          customer: true,
          creator: {
            select: { id: true, name: true, email: true },
          },
          saleItems: {
            include: {
              product: true,
              batch: true,
            },
          },
        },
      });

      // 2. Perform Atomic Batch Deductions in deterministic BatchItem ID ASC order
      const sortedDeductions = [...batchDeductions].sort((a, b) =>
        a.batchItemId < b.batchItemId ? -1 : a.batchItemId > b.batchItemId ? 1 : 0
      );
      for (const d of sortedDeductions) {
        const whereClause: any = {
          id: d.batchItemId,
          quantityRemaining: {
            gte: d.deductQuantity,
          },
        };
        const dataClause: any = {
          quantityRemaining: {
            decrement: d.deductQuantity,
          },
        };

        if (d.consumedCostPesewas !== null) {
          whereClause.remainingCostPesewas = {
            gte: d.consumedCostPesewas,
          };
          dataClause.remainingCostPesewas = {
            decrement: d.consumedCostPesewas,
          };
        }

        const updated = await tx.batchItem.updateMany({
          where: whereClause,
          data: dataClause,
        });

        if (updated.count === 0) {
          throw new Error(
            "Concurrent stock conflict: Available stock changed during checkout. Please review cart quantities and try again."
          );
        }
      }

      // 3. Log Inventory Transactions Concurrently
      await Promise.all(
        inventoryTxns.map((txn) =>
          tx.inventoryTransaction.create({
            data: {
              businessId: input.businessId,
              productId: txn.productId,
              batchId: txn.batchId,
              type: "SALE",
              quantity: txn.quantity,
              referenceId: sale.id,
              note: `Sale #${sale.id.slice(-6)}`,
            },
          })
        )
      );

      // 4. Phase 2B.4 Stage 1: Batch First-Sale Tracking
      // Permanently identify when sales have commenced from a batch.
      // Update hasCommencedSales, salesHistoryStatus, and firstSaleAt for batches that haven't commenced sales yet.
      // Defensible Timestamp Semantics:
      // firstSaleAt captures the actual inventory-consumption event time (new Date()),
      // ensuring that backdated or forward-dated effective sale dates (input.saleDate)
      // cannot distort the physical inventory-consumption cutoff time.
      // Never overwrite existing firstSaleAt timestamp.
      const uniqueBatchIds: string[] = Array.from(new Set(batchDeductions.map((b) => b.batchId)));
      const actualEventTimestamp = new Date();
      for (const bId of uniqueBatchIds) {
        await tx.batch.updateMany({
          where: {
            id: bId,
            hasCommencedSales: false,
          },
          data: {
            hasCommencedSales: true,
            salesHistoryStatus: "COMMENCED",
            firstSaleAt: actualEventTimestamp,
          },
        });
      }

      // 5. Sync batch status via centralized lifecycle engine (auto-close if depleted; do not reopen)
      await Promise.all(
        uniqueBatchIds.map((bId: string) =>
          syncBatchStatus(tx, bId, { allowReopen: false, actorId: input.creatorId || null })
        )
      );

      // 5b. Cutover-gated SALE_CHECKOUT journal (Dr 1210 AR / Dr 4120 Disc / Cr 4110 Gross Sales; Dr 5110 COGS / Cr 1310 Inv)
      if (
        typeof tx?.account?.findUnique === "function" &&
        typeof tx?.financialEvent?.create === "function"
      ) {
        const coGate = await checkPostingCutoverEligibility(input.businessId, tx);
        if (coGate.eligible) {
          const grossSales = Math.round((subtotal + giftWrapFee) * 100) / 100;
          const reqCodes = ["1210", "4110"];
          if (discount > 0) reqCodes.push("4120");
          if (totalCost > 0) reqCodes.push("5110", "1310");

          const acctRows = await tx.account.findMany({
            where: { businessId: input.businessId, code: { in: reqCodes } },
          });
          const acctMap = new Map<string, any>(acctRows.map((a: any) => [a.code, a]));
          const allPresent = reqCodes.every((c) => acctMap.has(c));

          if (allPresent && grossSales > 0) {
            const coEvent = await createFinancialEvent(
              {
                businessId: input.businessId,
                eventType: FinancialEventTypeEnum.SALE_CHECKOUT,
                sourceType: "SALE",
                sourceId: sale.id,
                idempotencyKey: `fe_sale_co_${sale.id}`,
                metadata: {
                  saleId: sale.id,
                  subtotal,
                  discount,
                  giftWrapFee,
                  totalAmount,
                  totalCost,
                },
              },
              tx
            );
            if (!(coEvent as any).isIdempotentReplay) {
              const lines: Array<{ accountId: string; debit: number; credit: number; description: string }> = [];
              if (totalAmount > 0) {
                lines.push({
                  accountId: acctMap.get("1210").id,
                  debit: totalAmount,
                  credit: 0,
                  description: `Sale receivable #${sale.id.slice(-6)}`,
                });
              }
              if (discount > 0) {
                lines.push({
                  accountId: acctMap.get("4120").id,
                  debit: discount,
                  credit: 0,
                  description: `Sales discount allowed #${sale.id.slice(-6)}`,
                });
              }
              lines.push({
                accountId: acctMap.get("4110").id,
                debit: 0,
                credit: grossSales,
                description: `Gross merchandise sales #${sale.id.slice(-6)}`,
              });
              if (totalCost > 0) {
                lines.push({
                  accountId: acctMap.get("5110").id,
                  debit: totalCost,
                  credit: 0,
                  description: `COGS FIFO deduction #${sale.id.slice(-6)}`,
                });
                lines.push({
                  accountId: acctMap.get("1310").id,
                  debit: 0,
                  credit: totalCost,
                  description: `Inventory reduction #${sale.id.slice(-6)}`,
                });
              }
              await createJournalTransaction(
                {
                  businessId: input.businessId,
                  eventId: coEvent.id,
                  description: `Sale Checkout Recognition - Sale #${sale.id.slice(-6)}`,
                  transactionDate: sale.saleDate || new Date(),
                  postedById: input.creatorId || undefined,
                  autoPost: true,
                  lines,
                },
                tx
              );
            }
          }
        }
      }

      // 6. Phase 2B.3.1: Record authoritative SalePayment and Double-Entry Ledger Postings
      if (amountPaid > 0) {
        try {
          const splitPayments: SplitTenderItem[] =
            input.payments && input.payments.length > 0
              ? input.payments
              : [
                  {
                    paymentMethod: normalizePaymentMethod(input.paymentMethod),
                    amount: amountPaid,
                    notes: `Upfront checkout payment for Sale #${sale.id.slice(-6)}`,
                  },
                ];

          await recordSalePayments(
            {
              businessId: input.businessId,
              saleId: sale.id,
              collectorId: input.creatorId || null,
              payments: splitPayments,
              idempotencyKey: idempMarker ? `sp_${idempMarker}` : undefined,
              notes: `Checkout payment for Sale #${sale.id.slice(-6)}`,
              autoPostLedger: true,
              isCheckoutPayment: true,
            },
            tx
          );
        } catch (payErr: any) {
          // If ledger posting fails, throw to rollback the entire sale transaction
          throw new Error(`Sale Payment Ledger Integration Error: ${payErr?.message || payErr}`);
        }
      }

      // 6b. Scent Circle & Customer Credit: Atomically redeem store credit or convert online reservation
      let finalSale = sale;
      if (input.onlineOrderId && input.customerId) {
        const convRes = await convertReservedCreditToRedemptionInTx(tx, {
          businessId: input.businessId,
          customerId: input.customerId,
          onlineOrderId: input.onlineOrderId,
          saleId: sale.id,
          actorId: input.creatorId || null,
        });
        if (convRes.redeemedPesewas > BigInt(0)) {
          finalSale = await tx.sale.findUniqueOrThrow({
            where: { id: sale.id },
            include: {
              customer: true,
              creator: { select: { id: true, name: true, email: true } },
              saleItems: { include: { product: true, batch: true } },
            },
          });
        }
      } else if (requestedStoreCreditP > BigInt(0) && input.customerId) {
        await redeemCustomerCreditInTx(tx, {
          businessId: input.businessId,
          customerId: input.customerId,
          saleId: sale.id,
          amountPesewas: requestedStoreCreditP,
          userId: input.creatorId || null,
          notes: `POS checkout credit redemption on Sale #${sale.id.slice(-6)}`,
        });
        finalSale = await tx.sale.findUniqueOrThrow({
          where: { id: sale.id },
          include: {
            customer: true,
            creator: { select: { id: true, name: true, email: true } },
            saleItems: { include: { product: true, batch: true } },
          },
        });
      }

      return { sale: finalSale, isIdempotentReplay: false };
    },
    { maxWait: 15000, timeout: 45000 }
  );

  const createdSale = txOutcome.sale;
  if (txOutcome.isIdempotentReplay) {
    // Concurrent idempotent replay: return existing sale without emitting duplicate notifications, events, or SALE_CREATED audit logs
    return Object.assign(createdSale, { idempotentReplay: true });
  }

  // 5. Trigger Synchronous Business Events & Audit Log, plus Notifications / Inventory Checks / Preference Recomputation
  try {
    const isPartial = createdSale.paymentStatus === "PARTIAL";
    const isUnpaid = createdSale.paymentStatus === "UNPAID";

    const eventType = isPartial
      ? BusinessEventType.SALE_PARTIAL_PAYMENT
      : isUnpaid
      ? BusinessEventType.SALE_UNPAID
      : BusinessEventType.SALE_COMPLETED;

    const notificationPayload = isPartial
      ? {
          businessId: input.businessId,
          type: "PARTIAL_PAYMENT",
          category: "SALES" as const,
          severity: "WARNING" as const,
          title: "Partial Payment Received",
          message: `Sale #${createdSale.id.slice(-6)} received GH₵${Number(createdSale.amountPaid).toFixed(2)}. GH₵${Number(createdSale.balanceDue).toFixed(2)} remains outstanding.`,
          actionLabel: "View Sales",
          actionUrl: "/sales",
          entityType: "SALE",
          entityId: createdSale.id,
          dedupeKey: `SALE:${createdSale.id}`,
        }
      : isUnpaid
      ? {
          businessId: input.businessId,
          type: "UNPAID_SALE",
          category: "SALES" as const,
          severity: "WARNING" as const,
          title: "Unpaid Sale Recorded",
          message: `Sale #${createdSale.id.slice(-6)} has an outstanding balance of GH₵${Number(createdSale.totalAmount).toFixed(2)}.`,
          actionLabel: "View Sales",
          actionUrl: "/sales",
          entityType: "SALE",
          entityId: createdSale.id,
          dedupeKey: `SALE:${createdSale.id}`,
        }
      : {
          businessId: input.businessId,
          type: "SALE_COMPLETED",
          category: "SALES" as const,
          severity: "SUCCESS" as const,
          title: "Sale Completed",
          message: `Sale #${createdSale.id.slice(-6)} for GH₵${Number(createdSale.totalAmount).toFixed(2)} was completed successfully.`,
          actionLabel: "View Sales",
          actionUrl: "/sales",
          entityType: "SALE",
          entityId: createdSale.id,
          dedupeKey: `SALE:${createdSale.id}`,
        };

    emitFn({
      eventType,
      businessId: input.businessId,
      entityType: "SALE",
      entityId: createdSale.id,
      dedupeKey: `SALE:${createdSale.id}:${eventType}`,
      metadata: {
        saleId: createdSale.id,
        totalAmount: Number(createdSale.totalAmount),
        amountPaid: Number(createdSale.amountPaid),
        balanceDue: Number(createdSale.balanceDue),
        paymentStatus: createdSale.paymentStatus,
        customerId: createdSale.customerId,
      },
    });

    if (createdSale.customerId && Number(createdSale.balanceDue) > 0) {
      emitFn({
        eventType: BusinessEventType.CUSTOMER_DEBT_CREATED,
        businessId: input.businessId,
        entityType: "CUSTOMER",
        entityId: createdSale.customerId,
        dedupeKey: `CUSTOMER_DEBT_CREATED:${createdSale.id}`,
        metadata: {
          saleId: createdSale.id,
          customerId: createdSale.customerId,
          balanceDue: Number(createdSale.balanceDue),
          totalAmount: Number(createdSale.totalAmount),
        },
      });
    }

    const soldProductIds = Array.from(new Set(input.items.map((i) => i.productId)));

    const runDeferredPostCommitWork = async () => {
      const tasks: DeferredPostCommitTask[] = [
        {
          taskName: "sale_notification",
          businessId: input.businessId,
          saleId: createdSale.id,
          run: () => notifyFn(notificationPayload),
        },
        ...soldProductIds.map(
          (pId): DeferredPostCommitTask => ({
            taskName: "inventory_transition",
            businessId: input.businessId,
            saleId: createdSale.id,
            productId: pId,
            run: () => evalInvFn(pId, input.businessId),
          })
        ),
        {
          taskName: "customer_preferences_recompute",
          businessId: input.businessId,
          saleId: createdSale.id,
          run: async () => {
            if (createdSale.customerId && !deps?.db) {
              await recomputeCustomerDerivedPreferences(input.businessId, createdSale.customerId);
            }
          },
        },
      ];

      await runDeferredPostCommitTasks(tasks, deps?.deferredLogger);
    };

    const auditPromise = auditFn({
      businessId: input.businessId,
      userId: input.creatorId,
      action: "SALE_CREATED",
      entityType: "SALE",
      entityId: createdSale.id,
      details: {
        totalAmount: Number(createdSale.totalAmount),
        amountPaid: Number(createdSale.amountPaid),
        balanceDue: Number(createdSale.balanceDue),
        itemsCount: input.items.length,
        paymentStatus: createdSale.paymentStatus,
      },
    });

    if (deps?.deferPostCommit) {
      await auditPromise;
      deps.deferPostCommit(runDeferredPostCommitWork);
    } else {
      await Promise.all([auditPromise, runDeferredPostCommitWork()]);
    }
  } catch (err) {
    console.error("Failed to trigger sale notification/automation event:", err);
  }

  return createdSale;
}

export async function voidSale(saleId: string, reason?: string, businessId?: string) {
  const sale = await prisma.sale.findFirst({
    where: {
      id: saleId,
      ...(businessId ? { businessId } : {}),
    },
    include: {
      saleItems: true,
      refunds: { select: { id: true } },
    },
  });

  if (!sale) {
    throw new Error("Sale record not found");
  }
  if (sale.status === "VOIDED") {
    throw new Error("This sale is already voided");
  }
  if (Array.isArray((sale as any).refunds) && (sale as any).refunds.length > 0) {
    throw new Error(
      `Cannot void Sale #${sale.id.slice(-6)} because refund record(s) already exist for this sale. Complete cancellation through the refund workflow instead.`
    );
  }

  const hasActiveDebts = await hasActiveDebtPaymentsForSale(
    prisma,
    sale.businessId,
    sale.id,
    sale.customerId
  );
  if (hasActiveDebts) {
    throw new Error(
      `Cannot void Sale #${sale.id.slice(-6)} because customer debt payment(s) have been collected against it. Reverse the associated debt payment(s) first to preserve cash and customer balance integrity.`
    );
  }

  const updatedSale = await prisma.$transaction(
    async (tx: any) => {
      // Strict global lock hierarchy: 3. cust_credit -> 5. inventory -> 6. debt_customer
      const saleCreditAppliedP = toBigIntPesewas((sale as any).creditAppliedPesewas ?? (sale as any).creditApplied ?? 0);
      if (sale.customerId && saleCreditAppliedP > BigInt(0) && typeof tx.$queryRaw === "function") {
        await acquireFailClosedAdvisoryLock(tx, `${sale.businessId}:cust_credit:${sale.customerId}`);
      }

      // Stage 4A: Deterministic inventory lock acquisition (Product ASC -> Batch ASC -> BatchItem ASC)
      const lockProductIds = sortDeterministicIds(sale.saleItems.map((i) => i.productId));
      const lockBatchIds = sortDeterministicIds(sale.saleItems.map((i) => i.batchId));
      await acquireInventoryLocks(tx, { productIds: lockProductIds, batchIds: lockBatchIds });

      const resolvedBatchItems = await tx.batchItem.findMany({
        where: {
          OR: sale.saleItems.map((i) => ({ batchId: i.batchId, productId: i.productId })),
        },
        select: { id: true, batchId: true, productId: true, remainingCostPesewas: true },
        orderBy: { id: "asc" },
      });
      const lockBatchItemIds = sortDeterministicIds(resolvedBatchItems.map((bi: any) => bi.id));
      await acquireInventoryLocks(tx, { batchItemIds: lockBatchItemIds });

      // Re-verify Sale status & active debt payments inside transaction after acquiring locks
      if (sale.customerId && typeof tx.$queryRaw === "function") {
        const custLockKey = `debt_customer:${sale.businessId}:${sale.customerId}`;
        await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${custLockKey}))::text`;
      }
      const hasActiveDebtsInTx = await hasActiveDebtPaymentsForSale(
        tx,
        sale.businessId,
        sale.id,
        sale.customerId
      );
      if (hasActiveDebtsInTx) {
        throw new Error(
          `Cannot void Sale #${sale.id.slice(-6)} because customer debt payment(s) have been collected against it. Reverse the associated debt payment(s) first to preserve cash and customer balance integrity.`
        );
      }

      const lockedSale = await tx.sale.findUniqueOrThrow({
        where: { id: saleId },
      });
      if (lockedSale.status === "VOIDED") {
        throw new Error("This sale is already voided");
      }

      // 1. Mark Sale as VOIDED and clear open balanceDue
      const updatedSale = await tx.sale.update({
        where: { id: saleId },
        data: {
          status: "VOIDED",
          balanceDue: new Prisma.Decimal(0),
          notes: reason ? `[VOIDED: ${reason}] ${lockedSale.notes || ""}`.trim() : lockedSale.notes,
        },
      });

      // 1b. Restore any redeemed store credit atomically
      if (sale.customerId && saleCreditAppliedP > BigInt(0)) {
        await restoreRedeemedCreditForRefundInTx(tx, {
          businessId: sale.businessId,
          customerId: sale.customerId,
          saleId: sale.id,
          restoreAmountPesewas: saleCreditAppliedP,
          reason: `Voided Sale #${sale.id.slice(-6)}${reason ? `: ${reason}` : ""}`,
        });
      }

      // 1c. Re-verify no refunds exist inside transaction
      if (typeof tx.saleRefund?.count === "function") {
        const refundCount = await tx.saleRefund.count({
          where: { businessId: sale.businessId, saleId: sale.id },
        });
        if (refundCount > 0) {
          throw new Error(
            `Cannot void Sale #${sale.id.slice(-6)} because refund record(s) already exist.`
          );
        }
      }

      // 1d. Mark associated SalePayment rows as voided (defensive if mocked)
      let voidedPaymentIds: string[] = [];
      if (typeof tx.salePayment?.findMany === "function") {
        const activeSp = await tx.salePayment.findMany({
          where: { businessId: sale.businessId, saleId: sale.id, isVoided: false },
          select: { id: true },
        });
        voidedPaymentIds = activeSp.map((p: any) => p.id);
      }
      if (typeof tx.salePayment?.updateMany === "function") {
        await tx.salePayment.updateMany({
          where: { businessId: sale.businessId, saleId: sale.id, isVoided: false },
          data: { isVoided: true, voidReason: reason || "Sale voided" },
        });
      }

      // 1e. Reverse any posted GL journals for SALE_CHECKOUT, SALE_PAYMENT, and CREDIT_REDEMPTION
      if (
        typeof tx.journalTransaction?.findMany === "function" &&
        typeof tx.financialEvent?.findMany === "function"
      ) {
        const redemptionIds =
          typeof tx.customerCreditEntry?.findMany === "function"
            ? (
                await tx.customerCreditEntry.findMany({
                  where: { businessId: sale.businessId, saleId: sale.id, type: "CREDIT_REDEMPTION" },
                  select: { id: true },
                })
              ).map((e: any) => e.id)
            : [];

        const eventsToReverse = await tx.financialEvent.findMany({
          where: {
            businessId: sale.businessId,
            OR: [
              { sourceType: "SALE", sourceId: sale.id, eventType: "SALE_CHECKOUT" },
              ...(voidedPaymentIds.length > 0
                ? [{ sourceType: "SALE_PAYMENT", sourceId: { in: voidedPaymentIds }, eventType: "SALE_PAYMENT" }]
                : []),
              ...(redemptionIds.length > 0
                ? [{ sourceType: "CUSTOMER_CREDIT", sourceId: { in: redemptionIds }, eventType: "CREDIT_REDEMPTION" }]
                : []),
            ],
          },
          select: { id: true, eventType: true, sourceType: true, sourceId: true },
        });

        const hasSaleCheckoutEvent = eventsToReverse.some(
          (e: any) => e.eventType === "SALE_CHECKOUT" && e.sourceType === "SALE" && e.sourceId === sale.id
        );

        let reversedSettlementArDebit = 0;
        if (eventsToReverse.length > 0) {
          const eventIds = eventsToReverse.map((e: any) => e.id);
          const postedJournals = await tx.journalTransaction.findMany({
            where: {
              businessId: sale.businessId,
              eventId: { in: eventIds },
              status: "POSTED",
            },
            include: {
              reversalOrigin: true,
              lines: { include: { account: { select: { code: true } } } },
            },
          });
          for (const jt of postedJournals) {
            if (!jt.reversalOrigin) {
              const jtLines = Array.isArray((jt as any).lines) ? (jt as any).lines : [];
              for (const line of jtLines) {
                if (line?.account?.code === "1210") {
                  reversedSettlementArDebit += Number(line.credit || 0) - Number(line.debit || 0);
                }
              }
              await reverseJournalTransaction(
                {
                  businessId: sale.businessId,
                  transactionId: jt.id,
                  reason: `Sale #${sale.id.slice(-6)} voided${reason ? `: ${reason}` : ""}`,
                },
                tx
              );
            }
          }
        }

        // Pre-cutover sale voided post-cutover: post balanced compensating REVERSAL journal
        // so opening-balance AR (1210) and Inventory (1310) stay reconciled across the cutover boundary.
        if (!hasSaleCheckoutEvent && typeof tx.account?.findMany === "function") {
          const voidGate = await checkPostingCutoverEligibility(sale.businessId, tx);
          if (voidGate.eligible) {
            const openBal = Math.max(0, Math.round(Number(lockedSale.balanceDue || 0) * 100) / 100);
            const arClearance = Math.max(
              0,
              Math.round((openBal + reversedSettlementArDebit) * 100) / 100
            );
            const saleCost = Math.max(0, Math.round(Number(lockedSale.totalCost || 0) * 100) / 100);
            const neededCodes: string[] = [];
            if (arClearance > 0) neededCodes.push("4130", "1210");
            if (saleCost > 0) neededCodes.push("1310", "5110");

            if (neededCodes.length > 0) {
              const acctRows = await tx.account.findMany({
                where: { businessId: sale.businessId, code: { in: neededCodes } },
              });
              const acctMap = new Map<string, any>(acctRows.map((a: any) => [a.code, a]));
              if (neededCodes.every((c) => acctMap.has(c))) {
                const preEvent = await createFinancialEvent(
                  {
                    businessId: sale.businessId,
                    eventType: FinancialEventTypeEnum.REVERSAL,
                    sourceType: "SALE",
                    sourceId: sale.id,
                    idempotencyKey: `fe_void_precutover_${sale.id}`,
                    metadata: {
                      preCutoverVoid: true,
                      openBal,
                      reversedSettlementArDebit: Math.round(reversedSettlementArDebit * 100) / 100,
                      arClearance,
                      saleCost,
                      reason: reason || null,
                    },
                  },
                  tx
                );
                if (!(preEvent as any).isIdempotentReplay) {
                  const lines: Array<{ accountId: string; debit: number; credit: number; description: string }> = [];
                  if (arClearance > 0) {
                    lines.push({
                      accountId: acctMap.get("4130").id,
                      debit: arClearance,
                      credit: 0,
                      description: `Pre-cutover voided sale allowance #${sale.id.slice(-6)}`,
                    });
                    lines.push({
                      accountId: acctMap.get("1210").id,
                      debit: 0,
                      credit: arClearance,
                      description: `Pre-cutover voided AR clearance #${sale.id.slice(-6)}`,
                    });
                  }
                  if (saleCost > 0) {
                    lines.push({
                      accountId: acctMap.get("1310").id,
                      debit: saleCost,
                      credit: 0,
                      description: `Pre-cutover voided inventory restored #${sale.id.slice(-6)}`,
                    });
                    lines.push({
                      accountId: acctMap.get("5110").id,
                      debit: 0,
                      credit: saleCost,
                      description: `Pre-cutover voided COGS reversed #${sale.id.slice(-6)}`,
                    });
                  }
                  await createJournalTransaction(
                    {
                      businessId: sale.businessId,
                      eventId: preEvent.id,
                      description: `Pre-Cutover Sale Void Reconciliation - Sale #${sale.id.slice(-6)}`,
                      transactionDate: new Date(),
                      autoPost: true,
                      lines,
                    },
                    tx
                  );
                }
              }
            }
          }
        }
      }

      // 2. Restore BatchItem quantities & log RETURN inventory transactions in deterministic BatchItem ID ASC order
      const restoredBatchIds = new Set<string>();
      const batchItemMap = new Map<string, { id: string; remainingCostPesewas: bigint | null }>();
      for (const bi of resolvedBatchItems) {
        batchItemMap.set(`${bi.batchId}:${bi.productId}`, {
          id: bi.id,
          remainingCostPesewas: bi.remainingCostPesewas ?? null,
        });
      }
      const orderedSaleItems = [...sale.saleItems].sort((a, b) => {
        const idA = batchItemMap.get(`${a.batchId}:${a.productId}`)?.id || "";
        const idB = batchItemMap.get(`${b.batchId}:${b.productId}`)?.id || "";
        return idA < idB ? -1 : idA > idB ? 1 : 0;
      });

      for (const item of orderedSaleItems) {
        restoredBatchIds.add(item.batchId);
        const itemCostPesewas = (item as any).costPesewas;

        const targetBatchItem = batchItemMap.get(`${item.batchId}:${item.productId}`);
        if (targetBatchItem) {
          const restoreData: any = {
            quantityRemaining: {
              increment: item.quantity,
            },
          };
          if (
            itemCostPesewas !== null &&
            itemCostPesewas !== undefined &&
            targetBatchItem.remainingCostPesewas !== null
          ) {
            restoreData.remainingCostPesewas = {
              increment: BigInt(itemCostPesewas),
            };
          }
          await tx.batchItem.update({
            where: { id: targetBatchItem.id },
            data: restoreData,
          });
        }

        await tx.inventoryTransaction.create({
          data: {
            businessId: sale.businessId,
            productId: item.productId,
            batchId: item.batchId,
            type: "RETURN",
            quantity: item.quantity,
            referenceId: sale.id,
            note: `Voided Sale #${sale.id.slice(-6)}${reason ? `: ${reason}` : ""}`,
          },
        });
      }

      // 3. Sync batch status under explicit void-reopen policy
      await Promise.all(
        Array.from(restoredBatchIds).map((bId) =>
          syncBatchStatus(tx, bId, {
            allowReopen: true,
            reopenReason: `Sale #${sale.id.slice(-6)} voided${reason ? `: ${reason}` : ""}`,
          })
        )
      );

      return updatedSale;
    },
    { maxWait: 10000, timeout: 20000 }
  );

  // Reverse any referral reward generated by this voided sale (durable idempotent call)
  try {
    const { reverseReferralRewardForSale } = await import("@/lib/marketing/referrals");
    await reverseReferralRewardForSale(
      updatedSale.businessId,
      updatedSale.id,
      `Sale voided${reason ? `: ${reason}` : ""}`,
      null
    );
  } catch (refErr) {
    console.error("Failed to reverse referral reward on voidSale:", refErr);
  }

  try {
    automationEngine.emit({
      eventType: BusinessEventType.SALE_VOIDED,
      businessId: updatedSale.businessId,
      entityType: "SALE",
      entityId: updatedSale.id,
      dedupeKey: `SALE_VOIDED:${updatedSale.id}`,
      metadata: {
        saleId: updatedSale.id,
        reason,
        totalAmount: Number(updatedSale.totalAmount),
      },
    });

    if (updatedSale.customerId) {
      await recomputeCustomerDerivedPreferences(updatedSale.businessId, updatedSale.customerId);
    }
  } catch (err) {
    console.error("Failed to emit sale voided automation event:", err);
  }

  return updatedSale;
}

export async function getSales(businessId: string, filter?: { creatorId?: string }) {
  await ensureDefaultBusiness(businessId);

  const where: any = { businessId };
  if (filter?.creatorId) {
    where.creatorId = filter.creatorId;
  }

  const [salesList, rawDebtPayments] = await Promise.all([
    prisma.sale.findMany({
      where,
      orderBy: { saleDate: "desc" },
      include: {
        customer: true,
        creator: {
          select: { id: true, name: true, email: true },
        },
        lastEditor: {
          select: { id: true, name: true, email: true },
        },
        cancellationRequest: {
          include: {
            requester: {
              select: { id: true, name: true, email: true },
            },
            reviewer: {
              select: { id: true, name: true, email: true },
            },
          },
        },
        saleItems: {
          include: {
            product: true,
            batch: true,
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
          orderBy: { refundDate: "desc" },
          include: {
            items: true,
          },
        },
      },
    }),
    prisma.debtPayment.findMany({
      where: { businessId },
      select: {
        id: true,
        saleId: true,
        amount: true,
        paymentMethod: true,
        paymentDate: true,
        notes: true,
        allocationBreakdown: true,
      },
    }),
  ]);

  const activeDebtPayments = rawDebtPayments.filter(
    (dp) => !isDebtPaymentRecordReversed(dp)
  );

  return salesList.map((s) => {
    const merged = mergeRecordedSalePayments({
      saleId: s.id,
      salePayments: s.salePayments,
      debtPayments: activeDebtPayments,
    });
    return {
      ...s,
      salePayments: merged.map((rp) => ({
        id: rp.id,
        amount: fromPesewas(rp.amountPesewas),
        paymentMethod: rp.paymentMethod,
        paymentDate: rp.paymentDate,
        isVoided: false,
        source: rp.source,
      })),
    };
  });
}

/**
 * 30-Minute Safe Sale Editing Engine.
 * Workers may edit their own sales strictly within 30 minutes of creation.
 * Server timestamp authoritative deadline: now - createdAt <= 30 mins.
 */
export async function editSale(
  params: {
    saleId: string;
    businessId?: string;
    editor: { id: string; role: Role };
    notes?: string | null;
    dueDate?: Date | string | null;
    customerId?: string | null;
  },
  deps?: SalesServiceDeps
) {
  const db = deps?.db || prisma;
  const auditFn = deps?.audit || logAudit;

  const sale = await db.sale.findUnique({
    where: { id: params.saleId },
    include: {
      debtPayments: true,
      cancellationRequest: true,
    },
  });

  await validateSaleEditAuthorization({
    db,
    sale,
    businessId: params.businessId,
    editor: params.editor,
    newCustomerId: params.customerId,
  });

  // Preserve edit history snapshot (storing clean user-facing previous notes)
  const previousValues = {
    notes: stripIdempotencyMarker(sale.notes),
    dueDate: sale.dueDate,
    customerId: sale.customerId,
    editedAt: new Date().toISOString(),
    editorId: params.editor.id,
    editorRole: params.editor.role,
  };

  const existingHistory = Array.isArray(sale.editHistory) ? (sale.editHistory as any[]) : [];
  const updatedHistory = [...existingHistory, previousValues];

  const updateData: Prisma.SaleUpdateInput = {
    lastEditor: { connect: { id: params.editor.id } },
    lastEditedAt: new Date(),
    editHistory: updatedHistory,
  };

  // Preserve `[idemp:<key>]` marker when editing notes
  if (params.notes !== undefined) {
    updateData.notes = mergeNotesPreservingIdempotencyMarker(sale.notes, params.notes);
  }
  if (params.dueDate !== undefined) updateData.dueDate = params.dueDate ? new Date(params.dueDate) : null;
  if (params.customerId !== undefined) {
    updateData.customer = params.customerId ? { connect: { id: params.customerId } } : { disconnect: true };
  }

  const updatedSale = await db.sale.update({
    where: { id: params.saleId },
    data: updateData,
    include: {
      customer: true,
      creator: { select: { id: true, name: true, email: true } },
      lastEditor: { select: { id: true, name: true, email: true } },
      saleItems: { include: { product: true } },
    },
  });

  await auditFn({
    businessId: sale.businessId,
    userId: params.editor.id,
    action: "SALE_EDITED",
    entityType: "SALE",
    entityId: sale.id,
    details: {
      editorRole: params.editor.role,
      changes: {
        notes: stripIdempotencyMarker(params.notes),
        dueDate: params.dueDate,
        customerId: params.customerId,
      },
    },
  });

  if (!deps?.db) {
    const affectedCustomerIds = Array.from(
      new Set([sale.customerId, updatedSale.customerId].filter((id): id is string => Boolean(id)))
    );
    for (const cId of affectedCustomerIds) {
      try {
        await recomputeCustomerDerivedPreferences(sale.businessId, cId);
      } catch (err) {
        console.error("Failed to recompute customer preferences after sale edit:", err);
      }
    }
  }

  return updatedSale;
}

/**
 * Worker submits cancellation request.
 * Sale remains active until reviewed by Owner.
 */
export async function requestSaleCancellation(
  params: {
    saleId: string;
    businessId?: string;
    requester: { id: string; role: Role };
    reason: string;
  },
  deps?: SalesServiceDeps
) {
  const db = deps?.db || prisma;
  const auditFn = deps?.audit || logAudit;
  const notifyFn = deps?.notify || createNotification;

  if (!params.reason || !params.reason.trim()) {
    throw new Error("A clear cancellation reason is required.");
  }

  const sale = await db.sale.findUnique({
    where: { id: params.saleId },
    include: {
      cancellationRequest: true,
    },
  });

  validateSaleCancellationRequestAuthorization({
    sale,
    businessId: params.businessId,
    requester: params.requester,
    reason: params.reason,
  });

  const cancellationRequest = await db.saleCancellationRequest.upsert({
    where: { saleId: params.saleId },
    create: {
      businessId: sale.businessId,
      saleId: sale.id,
      requesterId: params.requester.id,
      reason: params.reason.trim(),
      status: "PENDING",
    },
    update: {
      requesterId: params.requester.id,
      reason: params.reason.trim(),
      status: "PENDING",
      reviewerId: null,
      reviewedAt: null,
      rejectionReason: null,
    },
    include: {
      requester: { select: { id: true, name: true, email: true } },
      sale: true,
    },
  });

  // Touch the sale so that incremental sync, caches and list ordering detect the change immediately
  await db.sale.update({
    where: { id: sale.id },
    data: { updatedAt: new Date() },
  });

  // Notify the owner
  const requesterName = cancellationRequest.requester?.name || "Worker";
  await notifyFn({
    businessId: sale.businessId,
    type: "CANCELLATION_REQUESTED",
    category: "SALES",
    severity: "WARNING",
    title: "Sale Cancellation Requested",
    message: `${requesterName} requested cancellation of Sale #${sale.id.slice(-6)}: "${params.reason.trim()}".`,
    actionLabel: "Review Queue",
    actionUrl: "/sales?tab=cancellations",
    entityType: "SALE",
    entityId: sale.id,
    dedupeKey: `CANCELLATION_REQ:${sale.id}`,
  });

  await auditFn({
    businessId: sale.businessId,
    userId: params.requester.id,
    action: "CANCELLATION_REQUESTED",
    entityType: "SALE",
    entityId: sale.id,
    details: { reason: params.reason.trim() },
  });

  return cancellationRequest;
}

/**
 * Owner reviews pending cancellation request.
 * Approves (atomically reverses stock & reconciles debt) or Rejects.
 */
export async function reviewSaleCancellation(
  params: {
    requestId: string;
    businessId?: string;
    reviewerId: string;
    decision: "APPROVE" | "REJECT";
    rejectionReason?: string | null;
  },
  deps?: SalesServiceDeps
) {
  const db = deps?.db || prisma;
  const auditFn = deps?.audit || logAudit;

  const request = await db.saleCancellationRequest.findUnique({
    where: { id: params.requestId },
    include: {
      sale: {
        include: {
          saleItems: true,
          debtPayments: true,
        },
      },
      requester: { select: { id: true, name: true, email: true } },
    },
  });

  if (!request || (params.businessId && request.businessId !== params.businessId)) {
    throw new Error("Cancellation request not found.");
  }
  if (request.status !== "PENDING") {
    throw new Error(`This request has already been ${request.status.toLowerCase()}.`);
  }

  if (params.decision === "REJECT") {
    const updatedRequest = await db.saleCancellationRequest.update({
      where: { id: params.requestId },
      data: {
        status: "REJECTED",
        reviewerId: params.reviewerId,
        reviewedAt: new Date(),
        rejectionReason: params.rejectionReason?.trim() || "Rejected by owner",
      },
    });

    await auditFn({
      businessId: request.businessId,
      userId: params.reviewerId,
      action: "CANCELLATION_REJECTED",
      entityType: "SALE_CANCELLATION_REQUEST",
      entityId: request.id,
      details: {
        saleId: request.saleId,
        rejectionReason: params.rejectionReason,
      },
    });

    return { request: updatedRequest, sale: request.sale };
  }

  // APPROVE: Atomically mark sale VOIDED, restore inventory exactly once, update request
  const sale = request.sale;
  if (sale.status === "VOIDED") {
    throw new Error("The associated sale is already voided.");
  }

  const hasActiveDebts = await hasActiveDebtPaymentsForSale(
    db,
    sale.businessId,
    sale.id,
    sale.customerId
  );
  if (hasActiveDebts) {
    throw new Error(
      `Cannot approve cancellation for Sale #${sale.id.slice(-6)} while active customer debt payment(s) are allocated to it. Reverse the debt payment(s) first before approving cancellation.`
    );
  }

  const result = await db.$transaction(
    async (tx: any) => {
      // Stage 4A: Deterministic inventory lock acquisition (Product ASC -> Batch ASC -> BatchItem ASC)
      const lockProductIds = sortDeterministicIds(sale.saleItems.map((i: any) => i.productId));
      const lockBatchIds = sortDeterministicIds(sale.saleItems.map((i: any) => i.batchId));
      await acquireInventoryLocks(tx, { productIds: lockProductIds, batchIds: lockBatchIds });

      const resolvedBatchItems = await tx.batchItem.findMany({
        where: {
          OR: sale.saleItems.map((i: any) => ({ batchId: i.batchId, productId: i.productId })),
        },
        select: { id: true, batchId: true, productId: true, remainingCostPesewas: true },
        orderBy: { id: "asc" },
      });
      const lockBatchItemIds = sortDeterministicIds(resolvedBatchItems.map((bi: any) => bi.id));
      await acquireInventoryLocks(tx, { batchItemIds: lockBatchItemIds });

      // Re-verify request and sale status inside transaction after acquiring locks
      const lockedRequest = await tx.saleCancellationRequest.findUniqueOrThrow({
        where: { id: params.requestId },
        include: { sale: true },
      });
      if (lockedRequest.status !== "PENDING") {
        throw new Error(`This request has already been ${lockedRequest.status.toLowerCase()}.`);
      }
      if (lockedRequest.sale.status === "VOIDED") {
        throw new Error("The associated sale is already voided.");
      }

      // 1. Mark cancellation request as APPROVED
      const approvedRequest = await tx.saleCancellationRequest.update({
        where: { id: params.requestId },
        data: {
          status: "APPROVED",
          reviewerId: params.reviewerId,
          reviewedAt: new Date(),
        },
      });

      // 2. Mark Sale as VOIDED with note
      const voidedSale = await tx.sale.update({
        where: { id: sale.id },
        data: {
          status: "VOIDED",
          notes: `[CANCELLED by Owner: ${request.reason}] ${sale.notes || ""}`.trim(),
        },
      });

      // 3. Restore BatchItem stock & log RETURN inventory transactions in deterministic BatchItem ID ASC order
      const restoredBatchIds = new Set<string>();
      const batchItemMap = new Map<string, { id: string; remainingCostPesewas: bigint | null }>();
      for (const bi of resolvedBatchItems) {
        batchItemMap.set(`${bi.batchId}:${bi.productId}`, {
          id: bi.id,
          remainingCostPesewas: bi.remainingCostPesewas ?? null,
        });
      }
      const orderedSaleItems = [...sale.saleItems].sort((a: any, b: any) => {
        const idA = batchItemMap.get(`${a.batchId}:${a.productId}`)?.id || "";
        const idB = batchItemMap.get(`${b.batchId}:${b.productId}`)?.id || "";
        return idA < idB ? -1 : idA > idB ? 1 : 0;
      });

      for (const item of orderedSaleItems) {
        restoredBatchIds.add(item.batchId);
        const itemCostPesewas = (item as any).costPesewas;

        const targetBatchItem = batchItemMap.get(`${item.batchId}:${item.productId}`);
        if (targetBatchItem) {
          const restoreData: any = {
            quantityRemaining: {
              increment: item.quantity,
            },
          };
          if (
            itemCostPesewas !== null &&
            itemCostPesewas !== undefined &&
            targetBatchItem.remainingCostPesewas !== null
          ) {
            restoreData.remainingCostPesewas = {
              increment: BigInt(itemCostPesewas),
            };
          }
          await tx.batchItem.update({
            where: { id: targetBatchItem.id },
            data: restoreData,
          });
        }

        await tx.inventoryTransaction.create({
          data: {
            businessId: sale.businessId,
            productId: item.productId,
            batchId: item.batchId,
            type: "RETURN",
            quantity: item.quantity,
            referenceId: sale.id,
            note: `Approved Cancellation: Sale #${sale.id.slice(-6)} (${request.reason})`,
          },
        });
      }

      // 4. Reactivate batches under explicit cancellation-approval reopen policy
      for (const bId of restoredBatchIds) {
        await syncBatchStatus(tx, bId, {
          allowReopen: true,
          reopenReason: `Cancellation approved for Sale #${sale.id.slice(-6)}: ${request.reason}`,
          actorId: params.reviewerId,
        });
      }

      return { request: approvedRequest, sale: voidedSale };
    },
    { maxWait: 10000, timeout: 20000 }
  );

  await logAudit({
    businessId: request.businessId,
    userId: params.reviewerId,
    action: "CANCELLATION_APPROVED",
    entityType: "SALE",
    entityId: sale.id,
    details: {
      requesterId: request.requesterId,
      reason: request.reason,
      totalAmount: Number(sale.totalAmount),
    },
  });

  try {
    await prisma.promoRedemption.updateMany({
      where: { businessId: request.businessId, saleId: sale.id, status: { in: ["RESERVED", "COMPLETED"] } },
      data: { status: "CANCELLED", cancelledAt: new Date() },
    });
    const { reverseReferralRewardForSale } = await import("@/lib/marketing/referrals");
    await reverseReferralRewardForSale(
      request.businessId,
      sale.id,
      `Sale voided: ${request.reason}`,
      params.reviewerId
    );
  } catch (err) {
    console.error("Failed to sync promo/referral reversal after sale void:", err);
  }

  if (sale.customerId) {
    try {
      await recomputeCustomerDerivedPreferences(request.businessId, sale.customerId);
    } catch (err) {
      console.error("Failed to recompute customer preferences after cancellation approval:", err);
    }
  }

  return result;
}

export async function getCancellationRequests(businessId: string, status?: CancellationStatus) {
  await ensureDefaultBusiness(businessId);

  const where: any = { businessId };
  if (status) where.status = status;

  return await prisma.saleCancellationRequest.findMany({
    where,
    orderBy: { createdAt: "desc" },
    include: {
      requester: { select: { id: true, name: true, email: true } },
      reviewer: { select: { id: true, name: true, email: true } },
      sale: {
        include: {
          customer: true,
          saleItems: { include: { product: true } },
        },
      },
    },
  });
}
