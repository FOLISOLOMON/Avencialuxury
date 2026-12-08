import { NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { requireAuth } from "@/lib/auth/session";
import { serializePlainObject } from "@/lib/utils";

const REQUIRED_COA_CODES = [
  "1110",
  "1120",
  "1130",
  "1210",
  "1310",
  "1390",
  "2110",
  "2120",
  "4110",
  "5110",
];

export async function GET(request: Request) {
  try {
    const { auth, errorResponse } = await requireAuth(request, { allowedRoles: ["OWNER"] });
    if (errorResponse) return errorResponse;

    const businessId = auth!.businessId;

    const [setting, accounts, entryAggs, recentJournals, batches, nullPesewaCount] = await Promise.all([
      prisma.setting.findUnique({
        where: { businessId },
        select: { businessId: true, cutoverActivatedAt: true, currency: true },
      }),
      prisma.account.findMany({
        where: { businessId },
        orderBy: { code: "asc" },
      }),
      prisma.journalEntry.groupBy({
        by: ["accountId"],
        where: {
          businessId,
          transaction: { status: "POSTED" },
        },
        _sum: { debit: true, credit: true },
      }),
      prisma.journalTransaction.findMany({
        where: { businessId },
        orderBy: { transactionDate: "desc" },
        take: 30,
        include: {
          entries: {
            orderBy: { lineNumber: "asc" },
            include: {
              account: { select: { code: true, name: true } },
            },
          },
        },
      }),
      prisma.batch.findMany({
        where: { businessId },
        select: {
          id: true,
          reference: true,
          status: true,
          salesHistoryStatus: true,
          hasCommencedSales: true,
          purchaseCost: true,
          additionalCosts: true,
          totalInvestment: true,
          shipmentItemId: true,
        },
      }),
      prisma.batchItem.count({
        where: {
          batch: { businessId },
          totalCostPesewas: null,
        },
      }),
    ]);

    const aggByAcctId = new Map(
      entryAggs.map((e) => [
        e.accountId,
        {
          totalDebit: Number(e._sum.debit || 0),
          totalCredit: Number(e._sum.credit || 0),
        },
      ])
    );

    const enrichedAccounts = accounts.map((acct) => {
      const sums = aggByAcctId.get(acct.id) || { totalDebit: 0, totalCredit: 0 };
      const netBalance =
        acct.normalBalance === "DEBIT"
          ? Math.round((sums.totalDebit - sums.totalCredit) * 100) / 100
          : Math.round((sums.totalCredit - sums.totalDebit) * 100) / 100;
      return {
        ...acct,
        totalDebit: sums.totalDebit,
        totalCredit: sums.totalCredit,
        netBalance,
      };
    });

    const activeCodes = new Set(accounts.filter((a) => a.isActive).map((a) => a.code));
    const missingRequiredCodes = REQUIRED_COA_CODES.filter((c) => !activeCodes.has(c));
    const acct1390 = enrichedAccounts.find((a) => a.code === "1390");

    const unverifiedLegacyCount = batches.filter(
      (b) => b.salesHistoryStatus === "UNVERIFIED_LEGACY"
    ).length;
    const verifiedUnsoldCount = batches.filter(
      (b) => b.salesHistoryStatus === "VERIFIED_UNSOLD"
    ).length;
    const commencedCount = batches.filter(
      (b) => b.salesHistoryStatus === "COMMENCED"
    ).length;

    return NextResponse.json({
      success: true,
      data: serializePlainObject({
        cutoverStatus: {
          cutoverActivatedAt: setting?.cutoverActivatedAt ?? null,
          isActivated: Boolean(setting?.cutoverActivatedAt),
          currency: setting?.currency ?? "GHS",
          coaReady: missingRequiredCodes.length === 0,
          missingRequiredCodes,
        },
        accounts: enrichedAccounts,
        recentJournals,
        legacyInventoryAudit: {
          totalBatches: batches.length,
          unverifiedLegacyCount,
          verifiedUnsoldCount,
          commencedCount,
          nullPesewaBatchItemCount: nullPesewaCount,
          gl1390Balance: acct1390 ? Math.round((acct1390.totalDebit - acct1390.totalCredit) * 100) / 100 : 0,
          batches,
        },
      }),
    });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: error?.message || "Failed to load accounting overview" },
      { status: 400 }
    );
  }
}
