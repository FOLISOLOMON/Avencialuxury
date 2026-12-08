import { prisma } from "@/lib/db/prisma";
import { Prisma, RefundMethod, ReturnCondition } from "@prisma/client";
import { syncBatchStatus } from "./batches";
import {
  allocateOrderDiscountPesewas,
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
  if (!params.requestedItems || params.requestedItems.length === 0) {
    throw new Error("At least one item must be selected for refund.");
  }

  const lineMap = new Map(params.saleItems.map((it) => [it.id, it]));
  const allocMap = allocateOrderDiscountPesewas(
    params.orderDiscountPesewas,
    params.saleItems.map((it) => ({
      id: it.id,
      lineRevenuePesewas: toPesewas(it.revenue),
    }))
  );

  const priorByLine = new Map<
    string,
    { qty: number; revP: number; cogsP: number }
  >();
  for (const pri of params.priorRefundItems) {
    const cur = priorByLine.get(pri.saleItemId) || { qty: 0, revP: 0, cogsP: 0 };
    cur.qty += pri.quantity;
    cur.revP += pri.refundAmountPesewas;
    cur.cogsP += pri.reversedCogsPesewas;
    priorByLine.set(pri.saleItemId, cur);
  }

  const seenLines = new Set<string>();
  const computedLines: Array<{
    saleItemId: string;
    productId: string;
    batchId: string;
    quantity: number;
    allocatedNetUnitPrice: number;
    refundAmountPesewas: number;
    returnCondition: ReturnCondition;
    restockedQuantity: number;
    reversedCogsPesewas: number;
  }> = [];

  for (const req of params.requestedItems) {
    const qty = Math.floor(Number(req.quantity));
    if (!Number.isFinite(qty) || qty <= 0) {
      throw new Error("Refund quantity must be a positive integer.");
    }
    if (seenLines.has(req.saleItemId)) {
      throw new Error(`Duplicate saleItemId ${req.saleItemId} in refund request.`);
    }
    seenLines.add(req.saleItemId);

    const saleItem = lineMap.get(req.saleItemId);
    if (!saleItem) {
      throw new Error(`SaleItem ${req.saleItemId} does not belong to this sale.`);
    }

    const prior = priorByLine.get(req.saleItemId) || { qty: 0, revP: 0, cogsP: 0 };
    const remainingQty = saleItem.quantity - prior.qty;
    if (qty > remainingQty) {
      throw new Error(
        `Cannot refund ${qty} unit(s) of item ${req.saleItemId}: only ${remainingQty} refundable remaining.`
      );
    }

    const lineGrossP = toPesewas(saleItem.revenue);
    const lineAllocDiscP = allocMap.get(saleItem.id) || 0;
    const lineNetP = Math.max(0, lineGrossP - lineAllocDiscP);
    const remainingRevP = Math.max(0, lineNetP - prior.revP);

    const refundAmountPesewas =
      qty === remainingQty
        ? remainingRevP
        : Math.min(remainingRevP, Math.round((lineNetP * qty) / saleItem.quantity));

    const lineCostP =
      saleItem.costPesewas !== null && saleItem.costPesewas !== undefined
        ? Number(saleItem.costPesewas)
        : toPesewas(saleItem.cost);

    const isResalable = req.returnCondition === "RESALABLE";
    const remainingCogsP = Math.max(0, lineCostP - prior.cogsP);
    const reversedCogsPesewas = isResalable
      ? qty === remainingQty
        ? remainingCogsP
        : Math.min(remainingCogsP, Math.round((lineCostP * qty) / saleItem.quantity))
      : 0;

    computedLines.push({
      saleItemId: saleItem.id,
      productId: saleItem.productId,
      batchId: saleItem.batchId,
      quantity: qty,
      allocatedNetUnitPrice: fromPesewas(Math.round(lineNetP / saleItem.quantity)),
      refundAmountPesewas,
      returnCondition: req.returnCondition,
      restockedQuantity: isResalable ? qty : 0,
      reversedCogsPesewas,
    });
  }

  return computedLines;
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

  return prisma.$transaction(
    async (tx) => {
      // Fail-closed concurrency lock scoped to (businessId, saleId)
      if (typeof (tx as any).$queryRaw !== "function") {
        throw new Error("Transaction client missing $queryRaw for refund advisory lock.");
      }
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${`${input.businessId}:refund:${input.saleId}`}))`;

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
      const creditAppliedPesewas =
        input.refundMethod === "CUSTOMER_CREDIT"
          ? refundAmountPesewas
          : Math.min(currentBalanceDueP, refundAmountPesewas);
      const cashRefundedPesewas =
        input.refundMethod === "CUSTOMER_CREDIT"
          ? 0
          : Math.max(0, refundAmountPesewas - creditAppliedPesewas);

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

      // Resalable inventory returns restore consumed batch units without altering FIFO unit costs
      const touchedBatchIds = new Set<string>();
      for (const l of computedLines) {
        if (l.returnCondition === "RESALABLE" && l.restockedQuantity > 0) {
          const batchItem = await tx.batchItem.findFirst({
            where: { batchId: l.batchId, productId: l.productId },
            orderBy: { createdAt: "asc" },
          });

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
        await syncBatchStatus(tx, bId);
      }

      // Preserve original Sale financial history (subtotal, discount, totalAmount, totalCost, grossProfit)
      // Update balanceDue / paymentStatus / status if all units have been refunded
      const totalPurchasedUnits = sale.saleItems.reduce((s, it) => s + it.quantity, 0);
      const totalRefundedUnits =
        priorRefundItems.reduce((s, pri) => s + pri.quantity, 0) +
        computedLines.reduce((s, l) => s + l.quantity, 0);

      const balanceReductionP = Math.min(currentBalanceDueP, creditAppliedPesewas);
      const nextBalanceDueP = Math.max(0, currentBalanceDueP - balanceReductionP);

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
}
