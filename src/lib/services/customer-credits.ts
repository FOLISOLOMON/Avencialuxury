import { prisma, ensureDefaultBusiness } from "@/lib/db/prisma";
import { CustomerCreditEntryType, PaymentStatus, Prisma } from "@prisma/client";
import { fromPesewas, toPesewas } from "@/lib/calculations/reporting-engine";
import { acquireFailClosedAdvisoryLock } from "@/lib/inventory/locking";

export interface RedeemCustomerCreditInput {
  businessId: string;
  customerId: string;
  saleId: string;
  amount: number;
  userId?: string | null;
  reference?: string | null;
  notes?: string | null;
}

export interface PayoutCustomerCreditInput {
  businessId: string;
  customerId: string;
  amount: number;
  userId?: string | null;
  reference?: string | null;
  notes?: string | null;
}

export function computeNetCustomerCreditPesewas(
  entries: Array<{ type: CustomerCreditEntryType | string; amountPesewas?: bigint | number | null; amount?: unknown }>
): number {
  let balanceP = 0;
  for (const e of entries) {
    const amtP =
      e.amountPesewas !== null && e.amountPesewas !== undefined
        ? Number(e.amountPesewas)
        : toPesewas(e.amount as any);
    if (e.type === "REFUND_ISSUANCE" || e.type === "REVERSAL" || e.type === "REFERRAL_REWARD") {
      balanceP += amtP;
    } else if (e.type === "CREDIT_REDEMPTION" || e.type === "CASH_PAYOUT" || e.type === "REFERRAL_REVERSAL") {
      balanceP -= amtP;
    }
  }
  return Math.max(0, balanceP);
}

export async function getCustomerCreditBalance(
  businessId: string,
  customerId: string,
  client?: any
): Promise<{ balancePesewas: number; balance: number }> {
  const db = client || prisma;
  const entries = await db.customerCreditEntry.findMany({
    where: { businessId, customerId },
    select: { type: true, amountPesewas: true, amount: true },
  });
  const balancePesewas = computeNetCustomerCreditPesewas(entries);
  return { balancePesewas, balance: fromPesewas(balancePesewas) };
}

export async function getCustomerCreditHistory(businessId: string, customerId: string) {
  await ensureDefaultBusiness(businessId);
  return prisma.customerCreditEntry.findMany({
    where: { businessId, customerId },
    orderBy: { createdAt: "desc" },
    include: {
      sale: { select: { id: true, saleDate: true, totalAmount: true } },
      saleRefund: { select: { id: true, refundNumber: true, refundDate: true } },
      createdBy: { select: { id: true, name: true } },
    },
  });
}

/**
 * Redeems stored customer credit against an outstanding Sale balanceDue.
 * Does NOT create cash SalePayment records and does NOT inflate cash collected or expenses.
 */
export async function redeemCustomerCredit(input: RedeemCustomerCreditInput) {
  await ensureDefaultBusiness(input.businessId);
  const amountPesewas = toPesewas(input.amount);
  if (amountPesewas <= 0) {
    throw new Error("Credit redemption amount must be greater than zero.");
  }

  const result = await prisma.$transaction(
    async (tx) => {
      await acquireFailClosedAdvisoryLock(tx, `${input.businessId}:cust_credit:${input.customerId}`);

      const entries = await (tx as any).customerCreditEntry.findMany({
        where: { businessId: input.businessId, customerId: input.customerId },
        select: { type: true, amountPesewas: true, amount: true },
      });
      const availableP = computeNetCustomerCreditPesewas(entries);
      if (amountPesewas > availableP) {
        throw new Error(
          `Insufficient customer credit: requested GH₵${fromPesewas(amountPesewas).toFixed(2)} exceeds available credit GH₵${fromPesewas(availableP).toFixed(2)}.`
        );
      }

      const sale = await tx.sale.findFirst({
        where: { id: input.saleId, businessId: input.businessId, customerId: input.customerId },
      });
      if (!sale || sale.status === "VOIDED" || sale.status === "REFUNDED") {
        throw new Error("Target sale not found or cannot receive customer credit redemption.");
      }

      const curBalP = Math.max(0, toPesewas(sale.balanceDue));
      if (curBalP <= 0) {
        throw new Error("Target sale has no remaining balanceDue to settle.");
      }
      if (amountPesewas > curBalP) {
        throw new Error(
          `Credit redemption (GH₵${fromPesewas(amountPesewas).toFixed(2)}) exceeds sale balanceDue (GH₵${fromPesewas(curBalP).toFixed(2)}).`
        );
      }

      const nextBalP = Math.max(0, curBalP - amountPesewas);
      const nextPayStatus = nextBalP === 0 ? PaymentStatus.PAID : PaymentStatus.PARTIAL;
      const nextSaleStatus = nextBalP === 0 ? "COMPLETED" : "PARTIAL";

      await tx.sale.update({
        where: { id: sale.id },
        data: {
          balanceDue: new Prisma.Decimal(fromPesewas(nextBalP)),
          paymentStatus: nextPayStatus,
          status: nextSaleStatus,
        },
      });

      const entry = await (tx as any).customerCreditEntry.create({
        data: {
          businessId: input.businessId,
          customerId: input.customerId,
          saleId: sale.id,
          createdById: input.userId || null,
          type: "CREDIT_REDEMPTION",
          amount: new Prisma.Decimal(fromPesewas(amountPesewas)),
          amountPesewas: BigInt(amountPesewas),
          reference: input.reference || `CRED-${sale.id.slice(-6)}`,
          notes: input.notes || `Store credit applied to Sale #${sale.id.slice(-6)}`,
        },
      });

      return { entry, nextBalanceDue: fromPesewas(nextBalP) };
    },
    { maxWait: 10000, timeout: 20000 }
  );

  if (result.nextBalanceDue === 0) {
    try {
      const { issueReferralRewardForSale } = await import("@/lib/marketing/referrals");
      await issueReferralRewardForSale(input.businessId, input.saleId, input.userId || null);
    } catch (err) {
      console.error("Failed to evaluate referral reward after customer credit settlement:", err);
    }
  }

  return result;
}

/**
 * Settles an existing customer store credit liability via authorized cash payout.
 */
export async function payoutCustomerCredit(input: PayoutCustomerCreditInput) {
  await ensureDefaultBusiness(input.businessId);
  const amountPesewas = toPesewas(input.amount);
  if (amountPesewas <= 0) {
    throw new Error("Credit payout amount must be greater than zero.");
  }

  const result = await prisma.$transaction(
    async (tx) => {
      await acquireFailClosedAdvisoryLock(tx, `${input.businessId}:cust_credit:${input.customerId}`);

      const entries = await (tx as any).customerCreditEntry.findMany({
        where: { businessId: input.businessId, customerId: input.customerId },
        select: { type: true, amountPesewas: true, amount: true },
      });
      const availableP = computeNetCustomerCreditPesewas(entries);
      if (amountPesewas > availableP) {
        throw new Error(
          `Insufficient customer credit: payout GH₵${fromPesewas(amountPesewas).toFixed(2)} exceeds available credit GH₵${fromPesewas(availableP).toFixed(2)}.`
        );
      }

      return (tx as any).customerCreditEntry.create({
        data: {
          businessId: input.businessId,
          customerId: input.customerId,
          createdById: input.userId || null,
          type: "CASH_PAYOUT",
          amount: new Prisma.Decimal(fromPesewas(amountPesewas)),
          amountPesewas: BigInt(amountPesewas),
          reference: input.reference || `CRPAY-${Date.now().toString().slice(-6)}`,
          notes: input.notes || "Authorized cash payout of customer credit balance",
        },
      });
    },
    { maxWait: 10000, timeout: 20000 }
  );
}
