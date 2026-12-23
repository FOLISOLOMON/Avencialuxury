import { Prisma } from "@prisma/client";
import { prisma, ensureDefaultBusiness } from "@/lib/db/prisma";
import { acquireFailClosedAdvisoryLock } from "@/lib/inventory/locking";
import { fromPesewas, toPesewas } from "@/lib/calculations/reporting-engine";
import { logAudit } from "@/lib/services/audit";
import { createNotification } from "@/lib/services/notifications";
import { getCustomerCreditBalance, postCreditJournalIfCutoverActive, releaseOnlineOrderCreditReservationInTx } from "@/lib/services/customer-credits";
import { FinancialEventTypeEnum } from "@/lib/services/financial-core";
import { sortDeterministicIds } from "@/lib/inventory/locking";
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
          status: "PENDING_APPROVAL",
          isActive: false,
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
    referralCode: codeRecord?.isActive && (codeRecord as any).status === "APPROVED" ? codeRecord.code : null,
    referralStatus: (codeRecord as any)?.status || null,
    shareWhatsAppUrl: codeRecord?.isActive && (codeRecord as any).status === "APPROVED" ? shareWhatsAppUrl : null,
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

export async function searchCustomersForReferrerApproval(
  businessId: string,
  query: string
) {
  await ensureDefaultBusiness(businessId);
  const q = query.trim();
  const customers = await prisma.customer.findMany({
    where: {
      businessId,
      isActive: true,
      ...(q
        ? {
            OR: [
              { name: { contains: q, mode: "insensitive" } },
              { phone: { contains: q, mode: "insensitive" } },
              { email: { contains: q, mode: "insensitive" } },
            ],
          }
        : {}),
    },
    take: 25,
    orderBy: { name: "asc" },
    select: {
      id: true,
      name: true,
      phone: true,
      email: true,
      referralCode: {
        select: { id: true, code: true, status: true, isActive: true },
      },
      storefrontAccount: {
        select: { id: true },
      },
    },
  });
  return customers;
}

export async function approveCustomerAsReferrer(params: {
  businessId: string;
  actorId: string;
  customerId: string;
  customCode?: string | null;
  reason?: string | null;
}) {
  await ensureDefaultBusiness(params.businessId);
  const customer = await prisma.customer.findFirst({
    where: { id: params.customerId, businessId: params.businessId, isActive: true },
    include: {
      referralCode: true,
      storefrontAccount: { select: { id: true, referralCode: true } },
    },
  });
  if (!customer) {
    throw new Error("Customer not found or inactive.");
  }

  const desiredCode = params.customCode?.trim()
    ? normalizePromoOrReferralCode(params.customCode)
    : null;
  if (desiredCode && !/^[A-Z0-9_-]{3,40}$/.test(desiredCode)) {
    throw new Error("Referral code must be 3–40 characters (letters, numbers, hyphens, underscores).");
  }

  const existing = customer.referralCode || customer.storefrontAccount?.referralCode || null;
  const now = new Date();

  if (existing) {
    if (desiredCode && desiredCode !== existing.code) {
      const taken = await prisma.referralCode.findUnique({
        where: { businessId_code: { businessId: params.businessId, code: desiredCode } },
      });
      if (taken && taken.id !== existing.id) {
        throw new Error(`Referral code "${desiredCode}" is already assigned to another customer.`);
      }
    }

    const updated = await prisma.referralCode.update({
      where: { id: existing.id },
      data: {
        customerId: customer.id,
        accountId: existing.accountId || customer.storefrontAccount?.id || null,
        code: desiredCode || existing.code,
        status: "APPROVED",
        isActive: true,
        approvedById: params.actorId,
        approvedAt: existing.approvedAt || now,
        suspendedAt: null,
        revokedAt: null,
        statusReason: params.reason?.trim() || "Approved by owner",
      },
    });

    await logAudit({
      businessId: params.businessId,
      userId: params.actorId,
      action: "REFERRER_APPROVED",
      entityType: "REFERRAL_CODE",
      entityId: updated.id,
      details: { customerId: customer.id, code: updated.code, reason: params.reason || null },
    });
    return updated;
  }

  // Create new APPROVED ReferralCode linked to existing CRM Customer (zero duplicates)
  const baseCode = desiredCode || generateReferralCodeCandidate(customer.name);
  let created = null;
  for (let attempt = 0; attempt < 6; attempt++) {
    const candidate =
      desiredCode ||
      (attempt === 0
        ? baseCode
        : generateReferralCodeCandidate(
            customer.name,
            Math.random().toString(36).slice(2, 6).toUpperCase()
          ));
    try {
      created = await prisma.referralCode.create({
        data: {
          businessId: params.businessId,
          customerId: customer.id,
          accountId: customer.storefrontAccount?.id || null,
          code: normalizePromoOrReferralCode(candidate),
          status: "APPROVED",
          isActive: true,
          approvedById: params.actorId,
          approvedAt: now,
          statusReason: params.reason?.trim() || "Approved by owner",
        },
      });
      break;
    } catch (err: any) {
      if (err?.code === "P2002") {
        if (desiredCode) {
          throw new Error(`Referral code "${desiredCode}" is already taken.`);
        }
        continue;
      }
      throw err;
    }
  }
  if (!created) throw new Error("Could not allocate a unique referral code.");

  await logAudit({
    businessId: params.businessId,
    userId: params.actorId,
    action: "REFERRER_APPROVED",
    entityType: "REFERRAL_CODE",
    entityId: created.id,
    details: { customerId: customer.id, code: created.code, reason: params.reason || null },
  });
  return created;
}

export async function updateReferralCodeStatus(params: {
  businessId: string;
  actorId: string;
  referralCodeId: string;
  status: "APPROVED" | "SUSPENDED" | "REVOKED";
  reason?: string | null;
}) {
  await ensureDefaultBusiness(params.businessId);
  const existing = await prisma.referralCode.findFirst({
    where: { id: params.referralCodeId, businessId: params.businessId },
  });
  if (!existing) throw new Error("Referral code not found.");

  const now = new Date();
  const updated = await prisma.referralCode.update({
    where: { id: existing.id },
    data: {
      status: params.status,
      isActive: params.status === "APPROVED",
      ...(params.status === "APPROVED" ? { approvedById: params.actorId, approvedAt: existing.approvedAt || now, suspendedAt: null } : {}),
      ...(params.status === "SUSPENDED" ? { suspendedAt: now } : {}),
      ...(params.status === "REVOKED" ? { revokedAt: now } : {}),
      statusReason: params.reason?.trim() || null,
    },
  });

  if (params.status === "REVOKED") {
    await prisma.referralAttribution.updateMany({
      where: {
        businessId: params.businessId,
        referralCodeId: existing.id,
        status: "PENDING",
      },
      data: {
        status: "CANCELLED",
        reversedAt: now,
        reversalReason: params.reason?.trim() || "Referrer participation revoked by owner.",
      },
    });
  }

  await logAudit({
    businessId: params.businessId,
    userId: params.actorId,
    action: `REFERRER_${params.status}`,
    entityType: "REFERRAL_CODE",
    entityId: updated.id,
    details: { code: updated.code, previousStatus: existing.status, newStatus: params.status, reason: params.reason || null },
  });
  return updated;
}

/**
 * Idempotently issues the referrer's store credit into CustomerCreditEntry once the referred
 * customer's Sale reaches PAID + COMPLETED with zero refunds.
 * Lock order: 3. cust_credit:{referrerCustomerId} -> 7. referral_reward:{saleId}.
 */
export async function issueReferralRewardForSale(
  businessId: string,
  saleId: string,
  actorId?: string | null
) {
  // Pre-resolve referrerCustomerId outside lock so we strictly lock 3 -> 7
  const preAttr = await prisma.referralAttribution.findFirst({
    where: { businessId, saleId },
    include: { referralCode: true },
  });
  if (!preAttr || preAttr.status !== "PENDING") {
    return { issued: false, reason: preAttr ? `Status is ${preAttr.status}` : "No attribution" };
  }

  let preReferrerCustomerId = preAttr.referrerCustomerId || preAttr.referralCode.customerId || null;
  if (!preReferrerCustomerId && (preAttr.referrerAccountId || preAttr.referralCode.accountId)) {
    const acctId = preAttr.referrerAccountId || preAttr.referralCode.accountId!;
    const acct = await prisma.storefrontCustomerAccount.findUnique({ where: { id: acctId } });
    if (acct) {
      if (acct.customerId) {
        preReferrerCustomerId = acct.customerId;
      } else {
        const norm = normalizeGhanaPhone(acct.normalizedPhone || acct.phone).waDigits;
        const allCustomers = await prisma.customer.findMany({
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
          preReferrerCustomerId = matched.id;
        } else {
          const createdCustomer = await prisma.customer.create({
            data: {
              businessId,
              name: acct.name,
              phone: acct.phone,
              email: acct.email || null,
              notes: "Auto-created for Avencia Scent Circle referral credit ledger.",
            },
            select: { id: true },
          });
          preReferrerCustomerId = createdCustomer.id;
        }
        await prisma.storefrontCustomerAccount.update({
          where: { id: acct.id },
          data: { customerId: preReferrerCustomerId },
        });
        await prisma.referralCode.update({
          where: { id: preAttr.referralCodeId },
          data: { customerId: preReferrerCustomerId },
        });
      }
    }
  }

  if (!preReferrerCustomerId) {
    return { issued: false, reason: "Could not resolve referrer CRM customer for credit ledger." };
  }

  const program = await getReferralProgramSettings(businessId);

  return prisma.$transaction(
    async (tx) => {
      // Strict global lock hierarchy: 3. cust_credit -> 7. referral_reward
      await acquireFailClosedAdvisoryLock(tx, `${businessId}:cust_credit:${preReferrerCustomerId}`);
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

      const existingEntry = await tx.customerCreditEntry.findFirst({
        where: {
          referralAttributionId: attribution.id,
          type: "REFERRAL_REWARD",
        },
      });
      if (existingEntry) {
        await tx.referralAttribution.update({
          where: { id: attribution.id },
          data: { status: "REWARDED", rewardIssuedAt: existingEntry.createdAt, referrerCustomerId: preReferrerCustomerId },
        });
        return { issued: false, alreadyIssued: true, entryId: existingEntry.id };
      }

      const now = new Date();
      const expiresAt =
        program.rewardExpiryDays && program.rewardExpiryDays > 0
          ? new Date(now.getTime() + program.rewardExpiryDays * 24 * 60 * 60 * 1000)
          : null;

      const pesewas = BigInt(toPesewas(rewardAmount));
      const entry = await tx.customerCreditEntry.create({
        data: {
          businessId,
          customerId: preReferrerCustomerId,
          saleId: sale.id,
          referralAttributionId: attribution.id,
          createdById: actorId || null,
          type: "REFERRAL_REWARD",
          amount: new Prisma.Decimal(fromPesewas(Number(pesewas))),
          amountPesewas: pesewas,
          remainingPesewas: pesewas,
          expiresAt,
          rootOrigin: "REFERRAL_REWARD",
          migrationStatus: "MIGRATED",
          reference: `REF-${sale.id.slice(-6)}`,
          notes: `Scent Circle referral reward for code ${attribution.referralCode.code} (Sale #${sale.id.slice(-6)})`,
        },
      });

      const feId = await postCreditJournalIfCutoverActive(tx, {
        businessId,
        eventType: FinancialEventTypeEnum.REFERRAL_REWARD,
        sourceType: "REFERRAL_ATTRIBUTION",
        sourceId: attribution.id,
        idempotencyKey: `fe_ref_issue_${attribution.id}`,
        description: `Scent Circle referral reward issued (${attribution.referralCode.code})`,
        debitAccountCode: "6130",
        creditAccountCode: "2230",
        amountPesewas: pesewas,
        actorId: actorId || null,
        metadata: { saleId: sale.id, referrerCustomerId: preReferrerCustomerId },
      });

      await tx.customerCreditEntry.update({
        where: { id: entry.id },
        data: { rootSourceEntryId: entry.id, ...(feId ? { financialEventId: feId } : {}) },
      });

      await tx.referralAttribution.update({
        where: { id: attribution.id },
        data: {
          referrerCustomerId: preReferrerCustomerId,
          status: "REWARDED",
          rewardIssuedAt: now,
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
          referrerCustomerId: preReferrerCustomerId,
          rewardAmount,
          creditEntryId: entry.id,
          expiresAt: expiresAt ? expiresAt.toISOString() : null,
        },
      });

      return { issued: true, entryId: entry.id, rewardAmount };
    },
    { maxWait: 10000, timeout: 20000 }
  );
}

class RetryWithOrderLocksError extends Error {
  orderIds: string[];
  constructor(orderIds: string[]) {
    super("RETRY_WITH_ORDER_LOCKS");
    this.orderIds = orderIds;
  }
}

/**
 * Reverses a pending or issued referral reward when a qualifying Sale is refunded or voided.
 * Strict global lock order: 2. online_order_credit (ASC) -> 3. cust_credit -> 7. referral_reward.
 * Only reverses the specific source REFERRAL_REWARD lot (never touches unrelated rewards).
 * Unrecovered spent portion is absorbed and logged to AuditLog (no negative balances).
 */
export async function reverseReferralRewardForSale(
  businessId: string,
  saleId: string,
  reason: string,
  actorId?: string | null
) {
  let lockedOrderIds: string[] = [];

  for (let attempt = 0; attempt < 3; attempt++) {
    const preAttr = await prisma.referralAttribution.findFirst({
      where: { businessId, saleId },
      include: { referralCode: true },
    });
    if (!preAttr) return { reversed: false, reason: "No attribution for sale." };
    if (preAttr.status === "CANCELLED" || preAttr.status === "REVERSED") {
      return { reversed: false, reason: `Already ${preAttr.status}` };
    }

    const referrerCustomerId = preAttr.referrerCustomerId || preAttr.referralCode.customerId || null;
    if (attempt === 0 && referrerCustomerId) {
      const rewardEntry = await prisma.customerCreditEntry.findFirst({
        where: { referralAttributionId: preAttr.id, type: "REFERRAL_REWARD" },
        select: { id: true },
      });
      if (rewardEntry) {
        const resAllocs = await prisma.customerCreditAllocation.findMany({
          where: {
            businessId,
            sourceEntryId: rewardEntry.id,
            eventType: "RESERVE",
            childAllocations: { none: { eventType: { in: ["RELEASE", "REDEEM", "REVERSE", "EXPIRE"] } } },
          },
          select: { onlineOrderId: true },
        });
        lockedOrderIds = sortDeterministicIds(resAllocs.map((a) => a.onlineOrderId));
      }
    }

    try {
      return await prisma.$transaction(
        async (tx) => {
          // Strict global lock hierarchy: 2. online_order_credit (ASC) -> 3. cust_credit -> 7. referral_reward
          for (const oid of lockedOrderIds) {
            await acquireFailClosedAdvisoryLock(tx, `${businessId}:online_order_credit:${oid}`);
          }
          if (referrerCustomerId) {
            await acquireFailClosedAdvisoryLock(tx, `${businessId}:cust_credit:${referrerCustomerId}`);
          }
          await acquireFailClosedAdvisoryLock(tx, `${businessId}:referral_reward:${saleId}`);

          const attribution = await tx.referralAttribution.findFirst({
            where: { businessId, saleId },
            include: { referralCode: true },
          });
          if (!attribution) return { reversed: false, reason: "No attribution for sale." };
          if (attribution.status === "CANCELLED" || attribution.status === "REVERSED") {
            return { reversed: false, reason: `Already ${attribution.status}` };
          }

          if (attribution.status === "PENDING") {
            await tx.referralAttribution.update({
              where: { id: attribution.id },
              data: { status: "CANCELLED", reversedAt: new Date(), reversalReason: reason },
            });
            return { reversed: true, previousStatus: "PENDING", nextStatus: "CANCELLED" };
          }

          const existingRev = await tx.customerCreditEntry.findFirst({
            where: { referralAttributionId: attribution.id, type: "REFERRAL_REVERSAL" },
          });
          if (existingRev) {
            await tx.referralAttribution.update({
              where: { id: attribution.id },
              data: { status: "REVERSED", reversedAt: existingRev.createdAt, reversalReason: reason },
            });
            return { reversed: false, alreadyReversed: true, entryId: existingRev.id };
          }

          const sourceReward = await tx.customerCreditEntry.findFirst({
            where: { referralAttributionId: attribution.id, type: "REFERRAL_REWARD" },
          });

          let reversedPesewas = BigInt(0);
          let unrecoveredPesewas = BigInt(0);
          let revEntryId: string | null = null;

          if (sourceReward && referrerCustomerId) {
            // Check for any unterminated RESERVE rows referencing this exact source reward lot
            const activeReserves = await tx.customerCreditAllocation.findMany({
              where: {
                businessId,
                sourceEntryId: sourceReward.id,
                eventType: "RESERVE",
                childAllocations: {
                  none: { eventType: { in: ["RELEASE", "REDEEM", "REVERSE", "EXPIRE"] } },
                },
              },
              select: { id: true, onlineOrderId: true, amountPesewas: true },
            });

            const discoveredOrderIds = sortDeterministicIds(activeReserves.map((r) => r.onlineOrderId));
            const lockedSet = new Set(lockedOrderIds);
            const missingOrderIds = discoveredOrderIds.filter((id) => !lockedSet.has(id));
            if (missingOrderIds.length > 0) {
              throw new RetryWithOrderLocksError(
                sortDeterministicIds([...lockedOrderIds, ...missingOrderIds])
              );
            }

            // Invalidate any unconverted reservations tied to this reward lot
            let invalidatedReservePesewas = BigInt(0);
            for (const oid of discoveredOrderIds) {
              const res = activeReserves.filter((r) => r.onlineOrderId === oid);
              await releaseOnlineOrderCreditReservationInTx(tx, {
                businessId,
                customerId: referrerCustomerId,
                onlineOrderId: oid,
                reason: `Reserved credit invalidated due to referral reversal (${reason})`,
                actorId: actorId || null,
                terminalEventType: "REVERSE",
              });
              for (const r of res) invalidatedReservePesewas += BigInt(r.amountPesewas);
            }

            const unspentAvailableP = BigInt(sourceReward.remainingPesewas || 0);
            reversedPesewas = unspentAvailableP + invalidatedReservePesewas;
            const origP = BigInt(sourceReward.amountPesewas || 0);
            unrecoveredPesewas = origP > reversedPesewas ? origP - reversedPesewas : BigInt(0);

            if (unspentAvailableP > BigInt(0)) {
              await tx.customerCreditEntry.update({
                where: { id: sourceReward.id },
                data: { remainingPesewas: BigInt(0) },
              });
            }

            const revEntry = await tx.customerCreditEntry.create({
              data: {
                businessId,
                customerId: referrerCustomerId,
                saleId,
                referralAttributionId: attribution.id,
                createdById: actorId || null,
                type: "REFERRAL_REVERSAL",
                amount: new Prisma.Decimal(fromPesewas(Number(reversedPesewas))),
                amountPesewas: reversedPesewas,
                remainingPesewas: BigInt(0),
                rootSourceEntryId: sourceReward.rootSourceEntryId || sourceReward.id,
                rootOrigin: "REFERRAL_REWARD",
                migrationStatus: "MIGRATED",
                reference: `REVREF-${saleId.slice(-6)}`,
                notes:
                  unrecoveredPesewas > BigInt(0)
                    ? `Referral reward reversed (${reason}). Unrecovered spent portion absorbed: GH₵${fromPesewas(Number(unrecoveredPesewas)).toFixed(2)}`
                    : `Referral reward reversed (${reason}) for Sale #${saleId.slice(-6)}`,
              },
            });
            revEntryId = revEntry.id;

            if (unspentAvailableP > BigInt(0)) {
              await tx.customerCreditAllocation.create({
                data: {
                  businessId,
                  customerId: referrerCustomerId,
                  sourceEntryId: sourceReward.id,
                  eventType: "REVERSE",
                  triggerEntryId: revEntry.id,
                  saleId,
                  amountPesewas: unspentAvailableP,
                  idempotencyKey: `alloc:reverse:${attribution.id}:${sourceReward.id}`,
                },
              });
            }

            if (reversedPesewas > BigInt(0)) {
              const feId = await postCreditJournalIfCutoverActive(tx, {
                businessId,
                eventType: FinancialEventTypeEnum.REFERRAL_REVERSAL,
                sourceType: "REFERRAL_ATTRIBUTION",
                sourceId: attribution.id,
                idempotencyKey: `fe_ref_rev_${attribution.id}`,
                description: `Referral reward reversed (${reason})`,
                debitAccountCode: "2230",
                creditAccountCode: "6130",
                amountPesewas: reversedPesewas,
                actorId: actorId || null,
                metadata: { saleId, unrecoveredPromoCostPesewas: Number(unrecoveredPesewas) },
              });
              if (feId) {
                await tx.customerCreditEntry.update({ where: { id: revEntry.id }, data: { financialEventId: feId } });
              }
            }
          }

          await tx.referralAttribution.update({
            where: { id: attribution.id },
            data: {
              status: "REVERSED",
              reversedAt: new Date(),
              reversalReason:
                unrecoveredPesewas > BigInt(0)
                  ? `${reason} (absorbed spent reward: GH₵${fromPesewas(Number(unrecoveredPesewas)).toFixed(2)})`
                  : reason,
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
              reversedAmount: fromPesewas(Number(reversedPesewas)),
              unrecoveredPromoCostPesewas: Number(unrecoveredPesewas),
              creditEntryId: revEntryId,
            },
          });

          return {
            reversed: true,
            previousStatus: "REWARDED",
            nextStatus: "REVERSED",
            entryId: revEntryId,
            unrecoveredPromoCostPesewas: Number(unrecoveredPesewas),
          };
        },
        { maxWait: 10000, timeout: 20000 }
      );
    } catch (err: any) {
      if (err instanceof RetryWithOrderLocksError && attempt < 2) {
        lockedOrderIds = err.orderIds;
        continue;
      }
      throw err;
    }
  }
  throw new Error("Could not acquire consistent referral reservation locks after retries.");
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
    codes: await Promise.all(
      codes.map(async (c) => {
        const availableStoreCredit = c.customerId
          ? (await getCustomerCreditBalance(businessId, c.customerId)).balance
          : 0;
        return {
          id: c.id,
          code: c.code,
          customerId: c.customerId,
          ownerName: c.account?.name || c.customer?.name || "Customer",
          ownerPhone: c.account?.phone || c.customer?.phone || null,
          status: (c as any).status || (c.isActive ? "APPROVED" : "PENDING_APPROVAL"),
          isActive: c.isActive,
          approvedAt: (c as any).approvedAt ? new Date((c as any).approvedAt).toISOString() : null,
          successfulUses: c.successfulUses,
          availableStoreCredit,
          createdAt: c.createdAt.toISOString(),
        };
      })
    ),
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

/**
 * Durable recovery sweep for any referral attributions still PENDING or REWARDED
 * whose linked Sale has already transitioned to VOIDED or REFUNDED (e.g. after a
 * transient post-commit failure in voidSale or createSaleRefund), as well as any
 * PENDING attribution whose linked OnlineOrder is CANCELLED or REJECTED.
 */
export async function reconcilePendingReferralReversals(businessId: string): Promise<{
  businessId: string;
  checkedCount: number;
  recoveredCount: number;
  cancelledPendingOrdersCount: number;
  errors: Array<{ attributionId: string; saleId: string; message: string }>;
}> {
  await ensureDefaultBusiness(businessId);
  const candidates = await prisma.referralAttribution.findMany({
    where: {
      businessId,
      status: { in: ["PENDING", "REWARDED"] },
      saleId: { not: null },
      sale: {
        status: { in: ["VOIDED", "REFUNDED"] },
      },
    },
    select: { id: true, saleId: true },
  });

  let recoveredCount = 0;
  const errors: Array<{ attributionId: string; saleId: string; message: string }> = [];

  for (const attr of candidates) {
    if (!attr.saleId) continue;
    try {
      const res = await reverseReferralRewardForSale(
        businessId,
        attr.saleId,
        "Scheduled recovery for voided/refunded sale",
        null
      );
      if (res.reversed) recoveredCount += 1;
    } catch (err: any) {
      errors.push({
        attributionId: attr.id,
        saleId: attr.saleId,
        message: err?.message || String(err),
      });
    }
  }

  let cancelledPendingOrdersCount = 0;
  const staleOrderAttributions = await prisma.referralAttribution.findMany({
    where: {
      businessId,
      status: "PENDING",
      onlineOrder: {
        status: { in: ["CANCELLED", "REJECTED"] },
      },
    },
    select: { id: true },
  });

  if (staleOrderAttributions.length > 0) {
    const cancelRes = await prisma.referralAttribution.updateMany({
      where: {
        id: { in: staleOrderAttributions.map((a) => a.id) },
        businessId,
        status: "PENDING",
      },
      data: {
        status: "CANCELLED",
        reversedAt: new Date(),
        reversalReason: "Scheduled recovery for cancelled/rejected online order",
      },
    });
    cancelledPendingOrdersCount = cancelRes.count;
  }

  if (errors.length > 0) {
    try {
      await prisma.auditLog.create({
        data: {
          businessId,
          action: "REFERRAL_REVERSAL_RECOVERY_FAILED",
          entityType: "ReferralAttribution",
          entityId: businessId,
          details: { errorCount: errors.length, errors },
        },
      });
    } catch (auditErr) {
      console.warn("[Referrals] Failed to write recovery failure audit log:", auditErr);
    }

    try {
      const dayKey = new Date().toISOString().slice(0, 10);
      await createNotification({
        businessId,
        type: "REFERRAL_REVERSAL_RECOVERY_FAILED",
        category: "FINANCE",
        severity: "WARNING",
        title: "Referral Reversal Recovery Attention Required",
        message: `${errors.length} referral reversal(s) could not be reconciled automatically for voided or refunded sales. Review marketing referral history.`,
        actionLabel: "Review Referrals",
        actionUrl: "/marketing",
        entityType: "ReferralAttribution",
        entityId: businessId,
        metadata: { errorCount: errors.length, errors },
        dedupeKey: `REFERRAL_REVERSAL_RECOVERY:${businessId}:${dayKey}`,
      });
    } catch (notifErr) {
      console.warn("[Referrals] Failed to emit recovery failure notification:", notifErr);
    }
  }

  return {
    businessId,
    checkedCount: candidates.length,
    recoveredCount,
    cancelledPendingOrdersCount,
    errors,
  };
}
