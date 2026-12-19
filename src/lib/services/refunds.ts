import { prisma } from "@/lib/db/prisma";
import { Prisma, RefundMethod, ReturnCondition } from "@prisma/client";
import { syncBatchStatus } from "./batches";
import { acquireInventoryLocks, sortDeterministicIds } from "@/lib/inventory/locking";
import { recomputeCustomerDerivedPreferences } from "./customer-intelligence";
import {
  computeRefundLinesValidation,
  fromPesewas,
  toPesewas,
} from "@/lib/calculations/reporting-engine";

export interface RefundLineRequest {
  saleItemId: string;
  quantity: number;
  returnCondition: ReturnCondition;
}

export interface CreateSaleRefundInput {
  businessId: string;
  saleId: string;
  userId?: string | null;
  reason: string;
  refundMethod: RefundMethod;
  notes?: string | null;
  items: RefundLineRequest[];
}

export function validateRefundItemsAgainstHistory(params: {
  orderDiscountPesewas: number;
  saleItems: Array<{
    id: string;
    productId: string;
    batchId: string;
    quantity: number;
    revenue: number;
    cost: number;
    costPesewas?: number | null;
  }>;
  priorRefundItems: Array<{
    saleItemId: string;
    quantity: number;
    refundAmountPesewas: number;
    reversedCogsPesewas: number;
  }>;
  requestedItems: RefundLineRequest[];
}) {
  return computeRefundLinesValidation(params);
}

export async function getSaleRefunds(businessId: string, saleId?: string) {
  return prisma.saleRefund.findMany({
    where: {
      businessId,
      ...(saleId ? { saleId } : {}),
    },
    orderBy: { refundDate: "desc" },
    include: {
      customer: { select: { id: true, name: true } },
      createdBy: { select: { id: true, name: true, email: true } },
      items: {
        include: {
          product: { select: { id: true, name: true, sku: true } },
          batch: { select: { id: true, reference: true } },
        },
      },
    },
  });
}

export async function createSaleRefund(input: CreateSaleRefundInput) {
  const reason = (input.reason || "").trim();
  if (!reason) {
    throw new Error("A reason is required to record a refund.");
  }

  const createdRefund = await prisma.$transaction(
    async (tx) => {
      // Fail-closed concurrency lock scoped to (businessId, saleId)
      if (typeof (tx as any).$queryRaw !== "function") {
        throw new Error("Transaction client missing $queryRaw for refund advisory lock.");
      }
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${`${input.businessId}:refund:${input.saleId}`}))::text`;

      const sale = await tx.sale.findFirst({
        where: { id: input.saleId, businessId: input.businessId },
        include: {
          saleItems: true,
          refunds: { include: { items: true } },
        },
      });

      if (!sale) {
        throw new Error("Sale not found or does not belong to this business.");
      }
      if (sale.status === "VOIDED") {
        throw new Error("Cannot refund a voided sale.");
      }

      const priorRefundItems = sale.refunds.flatMap((r) =>
        r.items.map((it) => ({
          saleItemId: it.saleItemId,
          quantity: it.quantity,
          refundAmountPesewas: Number(it.refundAmountPesewas || toPesewas(it.refundAmount)),
          reversedCogsPesewas: Number(it.reversedCogsPesewas || toPesewas(it.reversedCogs)),
        }))
      );

      const computedLines = validateRefundItemsAgainstHistory({
        orderDiscountPesewas: toPesewas(sale.discount),
        saleItems: sale.saleItems.map((it) => ({
          id: it.id,
          productId: it.productId,
          batchId: it.batchId,
          quantity: it.quantity,
          revenue: it.revenue.toNumber(),
          cost: it.cost.toNumber(),
          costPesewas: it.costPesewas !== null ? Number(it.costPesewas) : null,
        })),
        priorRefundItems,
        requestedItems: input.items,
      });

      const refundAmountPesewas = computedLines.reduce((s, l) => s + l.refundAmountPesewas, 0);
      const returnedCogsPesewas = computedLines.reduce((s, l) => s + l.reversedCogsPesewas, 0);

      const saleNetTotalP = toPesewas(sale.totalAmount);
      const priorTotalRefundedP = sale.refunds.reduce(
        (s, r) => s + Number(r.refundAmountPesewas || toPesewas(r.refundAmount)),
        0
      );
      if (priorTotalRefundedP + refundAmountPesewas > saleNetTotalP) {
        throw new Error("Cumulative refund amount cannot exceed net sale amount.");
      }

      const currentBalanceDueP = Math.max(0, toPesewas(sale.balanceDue));
      const balanceReductionP = Math.min(currentBalanceDueP, refundAmountPesewas);
      const excessCustomerCreditP =
        input.refundMethod === "CUSTOMER_CREDIT"
          ? Math.max(0, refundAmountPesewas - balanceReductionP)
          : 0;

      if (excessCustomerCreditP > 0 && !sale.customerId) {
        throw new Error(
          "A linked Customer account is required to issue store credit exceeding the order balance."
        );
      }

      const creditAppliedPesewas =
        input.refundMethod === "CUSTOMER_CREDIT"
          ? refundAmountPesewas
          : balanceReductionP;
      const cashRefundedPesewas =
        input.refundMethod === "CUSTOMER_CREDIT"
          ? 0
          : Math.max(0, refundAmountPesewas - balanceReductionP);

      // Canonical Inventory Concurrency Locks (Product ASC -> Batch ASC -> BatchItem ASC)
      // Acquire BEFORE modifying any BatchItem or reopening Batch so concurrent sales/adjustments serialize safely.
      const resalableLines = computedLines.filter(
        (l) => l.returnCondition === "RESALABLE" && l.restockedQuantity > 0
      );
      const lockedBatchItemByKey = new Map<
        string,
        { id: string; remainingCostPesewas: bigint | null }
      >();
      if (resalableLines.length > 0) {
        const lockProductIds = sortDeterministicIds(resalableLines.map((l) => l.productId));
        const lockBatchIds = sortDeterministicIds(resalableLines.map((l) => l.batchId));
        const candidateBatchItems = await tx.batchItem.findMany({
          where: {
            batchId: { in: lockBatchIds },
            productId: { in: lockProductIds },
          },
          select: { id: true, batchId: true, productId: true, remainingCostPesewas: true },
          orderBy: { createdAt: "asc" },
        });
        const lockBatchItemIds = sortDeterministicIds(candidateBatchItems.map((bi) => bi.id));
        await acquireInventoryLocks(tx, {
          productIds: lockProductIds,
          batchIds: lockBatchIds,
          batchItemIds: lockBatchItemIds,
        });
        for (const bi of candidateBatchItems) {
          const key = `${bi.batchId}:${bi.productId}`;
          if (!lockedBatchItemByKey.has(key)) {
            lockedBatchItemByKey.set(key, {
              id: bi.id,
              remainingCostPesewas: bi.remainingCostPesewas,
            });
          }
        }
      }

      const refundNumber = `REF-${Date.now().toString().slice(-6)}-${Math.floor(Math.random() * 90 + 10)}`;

      const refund = await tx.saleRefund.create({
        data: {
          businessId: input.businessId,
          saleId: sale.id,
          customerId: sale.customerId,
          createdById: input.userId || null,
          refundNumber,
          reason,
          refundMethod: input.refundMethod,
          refundAmount: new Prisma.Decimal(fromPesewas(refundAmountPesewas)),
          refundAmountPesewas: BigInt(refundAmountPesewas),
          cashRefunded: new Prisma.Decimal(fromPesewas(cashRefundedPesewas)),
          cashRefundedPesewas: BigInt(cashRefundedPesewas),
          creditApplied: new Prisma.Decimal(fromPesewas(creditAppliedPesewas)),
          creditAppliedPesewas: BigInt(creditAppliedPesewas),
          returnedCogs: new Prisma.Decimal(fromPesewas(returnedCogsPesewas)),
          returnedCogsPesewas: BigInt(returnedCogsPesewas),
          notes: input.notes ? input.notes.trim() : null,
          items: {
            create: computedLines.map((l) => ({
              saleItemId: l.saleItemId,
              productId: l.productId,
              batchId: l.batchId,
              quantity: l.quantity,
              allocatedNetUnitPrice: new Prisma.Decimal(l.allocatedNetUnitPrice),
              refundAmount: new Prisma.Decimal(fromPesewas(l.refundAmountPesewas)),
              refundAmountPesewas: BigInt(l.refundAmountPesewas),
              returnCondition: l.returnCondition,
              restockedQuantity: l.restockedQuantity,
              reversedCogs: new Prisma.Decimal(fromPesewas(l.reversedCogsPesewas)),
              reversedCogsPesewas: BigInt(l.reversedCogsPesewas),
            })),
          },
        },
        include: {
          items: {
            include: {
              product: { select: { id: true, name: true, sku: true } },
              batch: { select: { id: true, reference: true } },
            },
          },
        },
      });

      // Persist excess customer credit liability cleanly (never discard or treat as cash/expense)
      if (excessCustomerCreditP > 0 && sale.customerId) {
        await (tx as any).customerCreditEntry.create({
          data: {
            businessId: input.businessId,
            customerId: sale.customerId,
            saleRefundId: refund.id,
            saleId: sale.id,
            createdById: input.userId || null,
            type: "REFUND_ISSUANCE",
            amount: new Prisma.Decimal(fromPesewas(excessCustomerCreditP)),
            amountPesewas: BigInt(excessCustomerCreditP),
            reference: refundNumber,
            notes: `Excess store credit from Refund ${refundNumber}: ${reason}`,
          },
        });
      }

      // Resalable inventory returns restore consumed batch units without altering FIFO unit costs
      const touchedBatchIds = new Set<string>();
      for (const l of computedLines) {
        if (l.returnCondition === "RESALABLE" && l.restockedQuantity > 0) {
          const batchItem =
            lockedBatchItemByKey.get(`${l.batchId}:${l.productId}`) ||
            (await tx.batchItem.findFirst({
              where: { batchId: l.batchId, productId: l.productId },
              orderBy: { createdAt: "asc" },
            }));

          if (batchItem) {
            await tx.batchItem.update({
              where: { id: batchItem.id },
              data: {
                quantityRemaining: { increment: l.restockedQuantity },
                ...(batchItem.remainingCostPesewas !== null
                  ? { remainingCostPesewas: { increment: BigInt(l.reversedCogsPesewas) } }
                  : {}),
              },
            });
          }

          await tx.inventoryTransaction.create({
            data: {
              businessId: input.businessId,
              productId: l.productId,
              batchId: l.batchId,
              type: "RETURN",
              quantity: l.restockedQuantity,
              referenceId: refund.id,
              note: `Resalable refund ${refundNumber} on Sale #${sale.id.slice(-6)} — ${reason}`,
            },
          });

          touchedBatchIds.add(l.batchId);
        }
      }

      for (const bId of touchedBatchIds) {
        await syncBatchStatus(tx, bId, {
          allowReopen: true,
          reopenReason: `Resalable refund ${refundNumber} restocked on Sale #${sale.id.slice(-6)}`,
          actorId: input.userId || null,
        });
      }

      // Preserve original Sale financial history (subtotal, discount, totalAmount, totalCost, grossProfit)
      // Update balanceDue / paymentStatus / status if all units have been refunded
      const totalPurchasedUnits = sale.saleItems.reduce((s, it) => s + it.quantity, 0);
      const totalRefundedUnits =
        priorRefundItems.reduce((s, pri) => s + pri.quantity, 0) +
        computedLines.reduce((s, l) => s + l.quantity, 0);

      const balanceReductionSaleP = Math.min(currentBalanceDueP, balanceReductionP);
      const nextBalanceDueP = Math.max(0, currentBalanceDueP - balanceReductionSaleP);

      const saleUpdateData: Prisma.SaleUpdateInput = {
        balanceDue: new Prisma.Decimal(fromPesewas(nextBalanceDueP)),
      };
      if (totalRefundedUnits >= totalPurchasedUnits) {
        saleUpdateData.status = "REFUNDED";
        saleUpdateData.balanceDue = new Prisma.Decimal(0);
        if (toPesewas(sale.amountPaid) > 0) {
          saleUpdateData.paymentStatus = "PAID";
        }
      } else if (nextBalanceDueP <= 0 && sale.paymentStatus !== "PAID") {
        saleUpdateData.paymentStatus = "PAID";
        if (sale.status === "PARTIAL" || sale.status === "UNPAID") {
          saleUpdateData.status = "COMPLETED";
        }
      }

      await tx.sale.update({
        where: { id: sale.id },
        data: saleUpdateData,
      });

      return refund;
    },
    { maxWait: 10000, timeout: 20000 }
  );

  try {
    const postSale = await prisma.sale.findUnique({
      where: { id: input.saleId },
      select: { id: true, status: true, subtotal: true, discount: true },
    });
    if (postSale && postSale.status === "REFUNDED") {
      await prisma.promoRedemption.updateMany({
        where: { businessId: input.businessId, saleId: postSale.id, status: "COMPLETED" },
        data: { status: "REFUNDED", refundedAt: new Date() },
      });
      const { reverseReferralRewardForSale } = await import("@/lib/marketing/referrals");
      await reverseReferralRewardForSale(
        input.businessId,
        postSale.id,
        `Sale refunded (${createdRefund.refundNumber})`,
        input.userId || null
      );
    }
  } catch (err) {
    console.error("Failed to sync promo/referral reversal after sale refund:", err);
  }

  if (createdRefund.customerId) {
    try {
      await recomputeCustomerDerivedPreferences(input.businessId, createdRefund.customerId);
    } catch (err) {
      console.error("Failed to recompute customer preferences after refund:", err);
    }
  }

  return createdRefund;
}
