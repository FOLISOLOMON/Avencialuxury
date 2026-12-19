import { Prisma } from "@prisma/client";
import { prisma, ensureDefaultBusiness } from "@/lib/db/prisma";
import { acquireFailClosedAdvisoryLock } from "@/lib/inventory/locking";
import { fromPesewas, toPesewas } from "@/lib/calculations/reporting-engine";
import { logAudit } from "@/lib/services/audit";
import { getCustomerCreditBalance } from "@/lib/services/customer-credits";
import { normalizeGhanaPhone, buildWhatsAppHref } from "@/lib/connect/contact";
import { buildStorefrontHomeUrl } from "@/lib/storefront/urls";
import {
  generateReferralCodeCandidate,
  isReferralProgramConfigured,
  isSaleCostUnverified,
  normalizePromoOrReferralCode,
  roundCurrency,
  validateReferralProgramConfig,
  type ReferralDiscountTypeValue,
  type ReferralEligibilityRuleValue,
  type ReferralProgramConfigInput,
  type ReferralRewardTypeValue,
} from "./promotions-core";

export interface ReferralProgramDTO extends ReferralProgramConfigInput {
  configured: boolean;
}

export function toReferralProgramDTO(row: any | null): ReferralProgramDTO {
  const cfg: ReferralProgramConfigInput = row
    ? {
        isActive: Boolean(row.isActive),
        rewardType: (row.rewardType as ReferralRewardTypeValue) || null,
        referrerRewardAmount:
          row.referrerRewardAmount !== null && row.referrerRewardAmount !== undefined
            ? Number(row.referrerRewardAmount)
            : null,
        friendDiscountType: (row.friendDiscountType as ReferralDiscountTypeValue) || null,
        friendDiscountAmount:
          row.friendDiscountAmount !== null && row.friendDiscountAmount !== undefined
            ? Number(row.friendDiscountAmount)
            : null,
        eligibilityRule: (row.eligibilityRule as ReferralEligibilityRuleValue) || "FIRST_PAID_ORDER",
        isUnlimitedUsesPerCode: Boolean(row.isUnlimitedUsesPerCode),
        maxUsesPerCode:
          row.maxUsesPerCode !== null && row.maxUsesPerCode !== undefined
            ? Number(row.maxUsesPerCode)
            : null,
        minOrderAmount:
          row.minOrderAmount !== null && row.minOrderAmount !== undefined
            ? Number(row.minOrderAmount)
            : null,
        rewardExpiryDays:
          row.rewardExpiryDays !== null && row.rewardExpiryDays !== undefined
            ? Number(row.rewardExpiryDays)
            : null,
      }
    : {
        isActive: false,
        rewardType: null,
        referrerRewardAmount: null,
        friendDiscountType: null,
        friendDiscountAmount: null,
        eligibilityRule: "FIRST_PAID_ORDER",
        isUnlimitedUsesPerCode: false,
        maxUsesPerCode: null,
        minOrderAmount: null,
        rewardExpiryDays: null,
      };

  return {
    ...cfg,
    configured: isReferralProgramConfigured(cfg),
  };
}

export async function getReferralProgramSettings(businessId: string): Promise<ReferralProgramDTO> {
  await ensureDefaultBusiness(businessId);
  try {
    const row = await prisma.referralProgramSetting.findUnique({
      where: { businessId },
    });
    return toReferralProgramDTO(row);
  } catch (err: any) {
    if (err?.code === "P2021" || err?.code === "P2022") {
      return toReferralProgramDTO(null);
    }
    throw err;
  }
}

export async function updateReferralProgramSettings(
  businessId: string,
  actorId: string,
  input: ReferralProgramConfigInput
): Promise<ReferralProgramDTO> {
  await ensureDefaultBusiness(businessId);
  const check = validateReferralProgramConfig(input);
  if (!check.ok) {
    throw new Error(check.error || "Invalid referral configuration.");
  }

  const saved = await prisma.referralProgramSetting.upsert({
    where: { businessId },
    create: {
      businessId,
      isActive: Boolean(input.isActive),
      rewardType: input.rewardType || null,
      referrerRewardAmount:
        input.referrerRewardAmount !== null && input.referrerRewardAmount !== undefined
          ? new Prisma.Decimal(input.referrerRewardAmount)
          : null,
      friendDiscountType: input.friendDiscountType || null,
      friendDiscountAmount:
        input.friendDiscountAmount !== null && input.friendDiscountAmount !== undefined
          ? new Prisma.Decimal(input.friendDiscountAmount)
          : null,
      eligibilityRule: input.eligibilityRule || "FIRST_PAID_ORDER",
      isUnlimitedUsesPerCode: Boolean(input.isUnlimitedUsesPerCode),
      maxUsesPerCode: input.isUnlimitedUsesPerCode ? null : input.maxUsesPerCode ?? null,
      minOrderAmount:
        input.minOrderAmount !== null && input.minOrderAmount !== undefined
          ? new Prisma.Decimal(input.minOrderAmount)
          : null,
      rewardExpiryDays: input.rewardExpiryDays ?? null,
      updatedById: actorId,
    },
    update: {
      isActive: Boolean(input.isActive),
      rewardType: input.rewardType || null,
      referrerRewardAmount:
        input.referrerRewardAmount !== null && input.referrerRewardAmount !== undefined
          ? new Prisma.Decimal(input.referrerRewardAmount)
          : null,
      friendDiscountType: input.friendDiscountType || null,
      friendDiscountAmount:
        input.friendDiscountAmount !== null && input.friendDiscountAmount !== undefined
          ? new Prisma.Decimal(input.friendDiscountAmount)
          : null,
      eligibilityRule: input.eligibilityRule || "FIRST_PAID_ORDER",
      isUnlimitedUsesPerCode: Boolean(input.isUnlimitedUsesPerCode),
      maxUsesPerCode: input.isUnlimitedUsesPerCode ? null : input.maxUsesPerCode ?? null,
      minOrderAmount:
        input.minOrderAmount !== null && input.minOrderAmount !== undefined
          ? new Prisma.Decimal(input.minOrderAmount)
          : null,
      rewardExpiryDays: input.rewardExpiryDays ?? null,
      updatedById: actorId,
    },
  });

  await logAudit({
    businessId,
    userId: actorId,
    action: "REFERRAL_PROGRAM_UPDATED",
    entityType: "REFERRAL_PROGRAM",
    entityId: saved.id,
    details: {
      isActive: saved.isActive,
      rewardType: saved.rewardType,
      friendDiscountType: saved.friendDiscountType,
      isUnlimitedUsesPerCode: saved.isUnlimitedUsesPerCode,
      maxUsesPerCode: saved.maxUsesPerCode,
    },
  });

  return toReferralProgramDTO(saved);
}

export async function getOrCreateCustomerReferralCode(params: {
  businessId: string;
  accountId?: string | null;
  customerId?: string | null;
  customerName: string;
}) {
  const existing = await prisma.referralCode.findFirst({
    where: {
      businessId: params.businessId,
      OR: [
        ...(params.accountId ? [{ accountId: params.accountId }] : []),
        ...(params.customerId ? [{ customerId: params.customerId }] : []),
      ],
    },
  });
  if (existing) return existing;

  const baseCode = generateReferralCodeCandidate(params.customerName);
  for (let attempt = 0; attempt < 6; attempt++) {
    const candidate =
      attempt === 0
        ? baseCode
        : generateReferralCodeCandidate(
            params.customerName,
            Math.random().toString(36).slice(2, 6).toUpperCase()
          );
    try {
      return await prisma.referralCode.create({
        data: {
          businessId: params.businessId,
          accountId: params.accountId || null,
          customerId: params.customerId || null,
          code: normalizePromoOrReferralCode(candidate),
          isActive: true,
        },
      });
    } catch (err: any) {
      if (err?.code === "P2002") {
        // Check if concurrent request already created for this account/customer
        const race = await prisma.referralCode.findFirst({
          where: {
            businessId: params.businessId,
            OR: [
              ...(params.accountId ? [{ accountId: params.accountId }] : []),
              ...(params.customerId ? [{ customerId: params.customerId }] : []),
            ],
          },
        });
        if (race) return race;
        continue;
      }
      throw err;
    }
  }
  throw new Error("Could not allocate a unique referral code.");
}

export async function getCustomerScentCircleSummary(params: {
  businessId: string;
  accountId: string;
  customerId?: string | null;
  customerName: string;
}) {
  const program = await getReferralProgramSettings(params.businessId);
  let codeRecord = await prisma.referralCode.findFirst({
    where: {
      businessId: params.businessId,
      OR: [
        { accountId: params.accountId },
        ...(params.customerId ? [{ customerId: params.customerId }] : []),
      ],
    },
    include: {
      attributions: {
        orderBy: { createdAt: "desc" },
        take: 30,
        include: {
          onlineOrder: { select: { orderReference: true, status: true, createdAt: true } },
        },
      },
    },
  });

  if (!codeRecord && program.configured) {
    const created = await getOrCreateCustomerReferralCode({
      businessId: params.businessId,
      accountId: params.accountId,
      customerId: params.customerId,
      customerName: params.customerName,
    });
    codeRecord = { ...created, attributions: [] };
  }

  let availableStoreCredit = 0;
  if (params.customerId) {
    const bal = await getCustomerCreditBalance(params.businessId, params.customerId);
    availableStoreCredit = bal.balance;
  }

  const attributions = codeRecord?.attributions || [];
  const successfulReferrals = attributions.filter((a) => a.status === "REWARDED").length;
  const pendingRewardsAmount = roundCurrency(
    attributions
      .filter((a) => a.status === "PENDING")
      .reduce((s, a) => s + Number(a.rewardAmount || 0), 0)
  );
  const totalRewardsEarned = roundCurrency(
    attributions
      .filter((a) => a.status === "REWARDED")
      .reduce((s, a) => s + Number(a.rewardAmount || 0), 0)
  );

  const shareText = codeRecord?.code
    ? `Enjoy a bespoke fragrance experience with Avencia Luxury. Use my Scent Circle referral code ${codeRecord.code} at checkout on ${buildStorefrontHomeUrl()} for a welcome privilege on your order.`
    : "";
  const shareWhatsAppUrl = shareText
    ? `https://wa.me/?text=${encodeURIComponent(shareText)}`
    : null;

  return {
    programActive: program.configured,
    programRule: {
      rewardType: program.rewardType,
      referrerRewardAmount: program.referrerRewardAmount,
      friendDiscountType: program.friendDiscountType,
      friendDiscountAmount: program.friendDiscountAmount,
      minOrderAmount: program.minOrderAmount,
      maxUsesPerCode: program.isUnlimitedUsesPerCode ? null : program.maxUsesPerCode,
      isUnlimitedUsesPerCode: program.isUnlimitedUsesPerCode,
    },
    referralCode: codeRecord?.code || null,
    shareWhatsAppUrl,
    successfulReferrals,
    pendingRewardsCount: attributions.filter((a) => a.status === "PENDING").length,
    pendingRewardsAmount,
    totalRewardsEarned,
    availableStoreCredit,
    history: attributions.map((a) => ({
      id: a.id,
      status: a.status,
      orderReference: a.onlineOrder?.orderReference || null,
      welcomeDiscountAmount: Number(a.welcomeDiscountAmount),
      rewardAmount: Number(a.rewardAmount),
      createdAt: a.createdAt.toISOString(),
      rewardIssuedAt: a.rewardIssuedAt ? a.rewardIssuedAt.toISOString() : null,
      reversedAt: a.reversedAt ? a.reversedAt.toISOString() : null,
    })),
  };
}

/**
 * Idempotently issues the referrer's store credit into CustomerCreditEntry once the referred
 * customer's Sale reaches PAID + COMPLETED with zero refunds.
 */
export async function issueReferralRewardForSale(
  businessId: string,
  saleId: string,
  actorId?: string | null
) {
  return prisma.$transaction(
    async (tx) => {
      await acquireFailClosedAdvisoryLock(tx, `${businessId}:referral_reward:${saleId}`);

      const attribution = await tx.referralAttribution.findFirst({
        where: { businessId, saleId },
        include: { referralCode: true },
      });
      if (!attribution || attribution.status !== "PENDING") {
        return { issued: false, reason: attribution ? `Status is ${attribution.status}` : "No attribution" };
      }

      const sale = await tx.sale.findFirst({
        where: { id: saleId, businessId },
        include: { refunds: true },
      });
      if (
        !sale ||
        sale.paymentStatus !== "PAID" ||
        sale.status !== "COMPLETED" ||
        sale.refunds.length > 0
      ) {
        return { issued: false, reason: "Sale is not yet qualifying (must be PAID & COMPLETED without refunds)." };
      }

      const rewardAmount = roundCurrency(Number(attribution.rewardAmount || 0));
      if (rewardAmount <= 0) {
        return { issued: false, reason: "Reward amount is zero." };
      }

      // Resolve or create referrer CRM Customer so credit lives in the unified CustomerCreditEntry ledger
      let referrerCustomerId = attribution.referrerCustomerId || attribution.referralCode.customerId || null;
      if (!referrerCustomerId && (attribution.referrerAccountId || attribution.referralCode.accountId)) {
        const acctId = attribution.referrerAccountId || attribution.referralCode.accountId!;
        const acct = await tx.storefrontCustomerAccount.findUnique({ where: { id: acctId } });
        if (acct) {
          if (acct.customerId) {
            referrerCustomerId = acct.customerId;
          } else {
            const norm = normalizeGhanaPhone(acct.normalizedPhone || acct.phone).waDigits;
            const allCustomers = await tx.customer.findMany({
              where: { businessId, isActive: true, phone: { not: null } },
              select: { id: true, name: true, phone: true },
            });
            const matched = allCustomers.find((c) => {
              if (!c.phone) return false;
              try {
                return (
                  normalizeGhanaPhone(c.phone).waDigits === norm &&
                  c.name.trim().toLowerCase() === acct.name.trim().toLowerCase()
                );
              } catch {
                return false;
              }
            });
            if (matched) {
              referrerCustomerId = matched.id;
            } else {
              const createdCustomer = await tx.customer.create({
                data: {
                  businessId,
                  name: acct.name,
                  phone: acct.phone,
                  email: acct.email || null,
                  notes: "Auto-created for Avencia Scent Circle referral credit ledger.",
                },
                select: { id: true },
              });
              referrerCustomerId = createdCustomer.id;
            }
            await tx.storefrontCustomerAccount.update({
              where: { id: acct.id },
              data: { customerId: referrerCustomerId },
            });
            await tx.referralCode.update({
              where: { id: attribution.referralCodeId },
              data: { customerId: referrerCustomerId },
            });
          }
        }
      }

      if (!referrerCustomerId) {
        return { issued: false, reason: "Could not resolve referrer CRM customer for credit ledger." };
      }

      // Prevent duplicate credit issuance
      const existingEntry = await tx.customerCreditEntry.findFirst({
        where: {
          referralAttributionId: attribution.id,
          type: "REFERRAL_REWARD",
        },
      });
      if (existingEntry) {
        await tx.referralAttribution.update({
          where: { id: attribution.id },
          data: { status: "REWARDED", rewardIssuedAt: existingEntry.createdAt, referrerCustomerId },
        });
        return { issued: false, alreadyIssued: true, entryId: existingEntry.id };
      }

      const pesewas = toPesewas(rewardAmount);
      const entry = await tx.customerCreditEntry.create({
        data: {
          businessId,
          customerId: referrerCustomerId,
          saleId: sale.id,
          referralAttributionId: attribution.id,
          createdById: actorId || null,
          type: "REFERRAL_REWARD",
          amount: new Prisma.Decimal(fromPesewas(pesewas)),
          amountPesewas: BigInt(pesewas),
          reference: `REF-${sale.id.slice(-6)}`,
          notes: `Scent Circle referral reward for code ${attribution.referralCode.code} (Sale #${sale.id.slice(-6)})`,
        },
      });

      await tx.referralAttribution.update({
        where: { id: attribution.id },
        data: {
          referrerCustomerId,
          status: "REWARDED",
          rewardIssuedAt: new Date(),
        },
      });

      await tx.referralCode.update({
        where: { id: attribution.referralCodeId },
        data: { successfulUses: { increment: 1 } },
      });

      await logAudit({
        businessId,
        userId: actorId || undefined,
        action: "REFERRAL_REWARD_ISSUED",
        entityType: "REFERRAL_ATTRIBUTION",
        entityId: attribution.id,
        details: {
          referralCode: attribution.referralCode.code,
          saleId: sale.id,
          referrerCustomerId,
          rewardAmount,
          creditEntryId: entry.id,
        },
      });

      return { issued: true, entryId: entry.id, rewardAmount };
    },
    { maxWait: 10000, timeout: 20000 }
  );
}

/**
 * Reverses a pending or issued referral reward when a qualifying Sale is refunded or voided.
 * Writes a compensating REFERRAL_REVERSAL debit entry into CustomerCreditEntry idempotently.
 */
export async function reverseReferralRewardForSale(
  businessId: string,
  saleId: string,
  reason: string,
  actorId?: string | null
) {
  return prisma.$transaction(
    async (tx) => {
      await acquireFailClosedAdvisoryLock(tx, `${businessId}:referral_reward:${saleId}`);

      const attribution = await tx.referralAttribution.findFirst({
        where: { businessId, saleId },
        include: { referralCode: true },
      });
      if (!attribution) {
        return { reversed: false, reason: "No attribution for sale." };
      }
      if (attribution.status === "CANCELLED" || attribution.status === "REVERSED") {
        return { reversed: false, reason: `Already ${attribution.status}` };
      }

      if (attribution.status === "PENDING") {
        await tx.referralAttribution.update({
          where: { id: attribution.id },
          data: {
            status: "CANCELLED",
            reversedAt: new Date(),
            reversalReason: reason,
          },
        });
        return { reversed: true, previousStatus: "PENDING", nextStatus: "CANCELLED" };
      }

      // Status is REWARDED: write compensating REFERRAL_REVERSAL ledger entry idempotently
      const existingRev = await tx.customerCreditEntry.findFirst({
        where: {
          referralAttributionId: attribution.id,
          type: "REFERRAL_REVERSAL",
        },
      });
      if (existingRev) {
        await tx.referralAttribution.update({
          where: { id: attribution.id },
          data: { status: "REVERSED", reversedAt: existingRev.createdAt, reversalReason: reason },
        });
        return { reversed: false, alreadyReversed: true, entryId: existingRev.id };
      }

      const referrerCustomerId = attribution.referrerCustomerId || attribution.referralCode.customerId;
      const revAmount = roundCurrency(Number(attribution.rewardAmount || 0));
      let revEntryId: string | null = null;
      if (referrerCustomerId && revAmount > 0) {
        const pesewas = toPesewas(revAmount);
        const revEntry = await tx.customerCreditEntry.create({
          data: {
            businessId,
            customerId: referrerCustomerId,
            saleId,
            referralAttributionId: attribution.id,
            createdById: actorId || null,
            type: "REFERRAL_REVERSAL",
            amount: new Prisma.Decimal(fromPesewas(pesewas)),
            amountPesewas: BigInt(pesewas),
            reference: `REVREF-${saleId.slice(-6)}`,
            notes: `Referral reward reversed (${reason}) for Sale #${saleId.slice(-6)}`,
          },
        });
        revEntryId = revEntry.id;
      }

      await tx.referralAttribution.update({
        where: { id: attribution.id },
        data: {
          status: "REVERSED",
          reversedAt: new Date(),
          reversalReason: reason,
        },
      });

      if (attribution.referralCode.successfulUses > 0) {
        await tx.referralCode.update({
          where: { id: attribution.referralCodeId },
          data: { successfulUses: { decrement: 1 } },
        });
      }

      await logAudit({
        businessId,
        userId: actorId || undefined,
        action: "REFERRAL_REWARD_REVERSED",
        entityType: "REFERRAL_ATTRIBUTION",
        entityId: attribution.id,
        details: {
          saleId,
          reason,
          reversedAmount: revAmount,
          creditEntryId: revEntryId,
        },
      });

      return { reversed: true, previousStatus: "REWARDED", nextStatus: "REVERSED", entryId: revEntryId };
    },
    { maxWait: 10000, timeout: 20000 }
  );
}

export async function getReferralProgramReport(businessId: string) {
  await ensureDefaultBusiness(businessId);
  const [config, codes, attributions, allRedemptions] = await Promise.all([
    getReferralProgramSettings(businessId),
    prisma.referralCode.findMany({
      where: { businessId },
      include: {
        account: { select: { name: true, phone: true } },
        customer: { select: { name: true, phone: true } },
      },
      orderBy: { createdAt: "desc" },
    }),
    prisma.referralAttribution.findMany({
      where: { businessId },
      include: {
        referralCode: { select: { code: true } },
        onlineOrder: { select: { orderReference: true, status: true, customerName: true } },
        sale: {
          select: {
            id: true,
            status: true,
            paymentStatus: true,
            totalAmount: true,
            totalCost: true,
            saleItems: {
              select: {
                cost: true,
                revenue: true,
                isZeroCostConfirmed: true,
              },
            },
            refunds: { select: { refundAmount: true, returnedCogs: true } },
          },
        },
        creditEntries: { select: { id: true, type: true, amount: true, customerId: true } },
      },
      orderBy: { createdAt: "desc" },
    }),
    prisma.customerCreditEntry.findMany({
      where: { businessId, type: { in: ["CREDIT_REDEMPTION", "REFERRAL_REWARD", "REFERRAL_REVERSAL"] } },
      select: { customerId: true, type: true, amount: true },
    }),
  ]);

  let completedQualifyingPurchases = 0;
  let totalWelcomeDiscounts = 0;
  let referralRewardsIssued = 0;
  let revenueGenerated = 0;
  let refundsTotal = 0;
  let profitContribution: number | null = 0;
  let hasUnreliableCost = false;

  const referrerCustomerIdsWithRewards = new Set<string>();

  for (const attr of attributions) {
    for (const ce of attr.creditEntries) {
      if (ce.type === "REFERRAL_REWARD") {
        referrerCustomerIdsWithRewards.add(ce.customerId);
        referralRewardsIssued = roundCurrency(referralRewardsIssued + Number(ce.amount));
      } else if (ce.type === "REFERRAL_REVERSAL") {
        referralRewardsIssued = Math.max(0, roundCurrency(referralRewardsIssued - Number(ce.amount)));
      }
    }

    if (attr.sale && attr.sale.status !== "VOIDED") {
      const rev = Number(attr.sale.totalAmount);
      const ref = attr.sale.refunds.reduce((s, r) => s + Number(r.refundAmount), 0);
      const returnedCost = attr.sale.refunds.reduce((s, r) => s + Number(r.returnedCogs), 0);
      const saleCost = Number(attr.sale.totalCost);

      totalWelcomeDiscounts = roundCurrency(totalWelcomeDiscounts + Number(attr.welcomeDiscountAmount));
      revenueGenerated = roundCurrency(revenueGenerated + rev);
      refundsTotal = roundCurrency(refundsTotal + ref);

      if (attr.sale.status !== "REFUNDED" && attr.sale.paymentStatus === "PAID") {
        completedQualifyingPurchases += 1;
      }

      const unverified = isSaleCostUnverified({
        totalAmount: rev,
        totalCost: saleCost,
        saleItems: attr.sale.saleItems.map((si) => ({
          cost: Number(si.cost),
          revenue: Number(si.revenue),
          isZeroCostConfirmed: si.isZeroCostConfirmed,
        })),
      });
      if (unverified) {
        hasUnreliableCost = true;
      } else if (profitContribution !== null) {
        profitContribution = roundCurrency(profitContribution + ((rev - ref) - Math.max(0, saleCost - returnedCost)));
      }
    }
  }

  // Referral credit redeemed across customers who have earned referral rewards
  const referralCreditRedeemed = roundCurrency(
    allRedemptions
      .filter((e) => e.type === "CREDIT_REDEMPTION" && referrerCustomerIdsWithRewards.has(e.customerId))
      .reduce((s, e) => s + Number(e.amount), 0)
  );

  return {
    config,
    summary: {
      totalReferralCodes: codes.length,
      totalReferrals: attributions.length,
      ordersAttributed: attributions.length,
      completedQualifyingPurchases,
      totalWelcomeDiscounts,
      referralRewardsIssued,
      referralCreditRedeemed,
      revenueGenerated,
      netAttributableRevenue: Math.max(0, roundCurrency(revenueGenerated - refundsTotal)),
      profitContribution: hasUnreliableCost ? null : profitContribution,
    },
    codes: codes.map((c) => ({
      id: c.id,
      code: c.code,
      ownerName: c.account?.name || c.customer?.name || "Customer",
      ownerPhone: c.account?.phone || c.customer?.phone || null,
      isActive: c.isActive,
      successfulUses: c.successfulUses,
      createdAt: c.createdAt.toISOString(),
    })),
    attributions: attributions.map((a) => ({
      id: a.id,
      code: a.referralCode.code,
      orderReference: a.onlineOrder?.orderReference || null,
      orderStatus: a.onlineOrder?.status || null,
      referredName: a.onlineOrder?.customerName || "Customer",
      status: a.status,
      welcomeDiscountAmount: Number(a.welcomeDiscountAmount),
      rewardAmount: Number(a.rewardAmount),
      saleId: a.saleId,
      saleTotalAmount: a.sale ? Number(a.sale.totalAmount) : null,
      rewardIssuedAt: a.rewardIssuedAt ? a.rewardIssuedAt.toISOString() : null,
      reversedAt: a.reversedAt ? a.reversedAt.toISOString() : null,
      reversalReason: a.reversalReason,
      createdAt: a.createdAt.toISOString(),
    })),
  };
}
