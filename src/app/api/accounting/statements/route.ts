import { NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { requireAuth } from "@/lib/auth/session";
import { serializePlainObject } from "@/lib/utils";

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export async function GET(request: Request) {
  try {
    const { auth, errorResponse } = await requireAuth(request, { allowedRoles: ["OWNER"] });
    if (errorResponse) return errorResponse;

    const businessId = auth!.businessId;
    const { searchParams } = new URL(request.url);
    const fromParam = searchParams.get("from")?.trim() || null;
    const toParam = searchParams.get("to")?.trim() || null;

    const fromDate = fromParam ? new Date(`${fromParam}T00:00:00.000Z`) : null;
    const toDate = toParam ? new Date(`${toParam}T23:59:59.999Z`) : null;

    if ((fromDate && isNaN(fromDate.getTime())) || (toDate && isNaN(toDate.getTime()))) {
      return NextResponse.json(
        { success: false, error: "Invalid date filter. Use YYYY-MM-DD." },
        { status: 400 }
      );
    }

    const periodTxnDateFilter: { gte?: Date; lte?: Date } = {};
    if (fromDate) periodTxnDateFilter.gte = fromDate;
    if (toDate) periodTxnDateFilter.lte = toDate;

    const asOfTxnDateFilter: { lte?: Date } = {};
    if (toDate) asOfTxnDateFilter.lte = toDate;

    const [accounts, periodAggs, asOfAggs] = await Promise.all([
      prisma.account.findMany({
        where: { businessId },
        orderBy: { code: "asc" },
      }),
      prisma.journalEntry.groupBy({
        by: ["accountId"],
        where: {
          businessId,
          transaction: {
            status: "POSTED",
            ...(Object.keys(periodTxnDateFilter).length > 0 ? { transactionDate: periodTxnDateFilter } : {}),
          },
        },
        _sum: { debit: true, credit: true },
      }),
      prisma.journalEntry.groupBy({
        by: ["accountId"],
        where: {
          businessId,
          transaction: {
            status: "POSTED",
            ...(Object.keys(asOfTxnDateFilter).length > 0 ? { transactionDate: asOfTxnDateFilter } : {}),
          },
        },
        _sum: { debit: true, credit: true },
      }),
    ]);

    const periodMap = new Map(
      periodAggs.map((a) => [
        a.accountId,
        { debit: Number(a._sum.debit || 0), credit: Number(a._sum.credit || 0) },
      ])
    );
    const asOfMap = new Map(
      asOfAggs.map((a) => [
        a.accountId,
        { debit: Number(a._sum.debit || 0), credit: Number(a._sum.credit || 0) },
      ])
    );

    const revenueLines: Array<{ code: string; name: string; amount: number }> = [];
    const cogsLines: Array<{ code: string; name: string; amount: number }> = [];
    const operatingExpenseLines: Array<{ code: string; name: string; amount: number }> = [];

    const assetLines: Array<{ code: string; name: string; amount: number }> = [];
    const liabilityLines: Array<{ code: string; name: string; amount: number }> = [];
    const equityLines: Array<{ code: string; name: string; amount: number }> = [];

    let cumulativeRevenue = 0;
    let cumulativeExpenseAndCogs = 0;

    for (const acct of accounts) {
      const pSum = periodMap.get(acct.id) || { debit: 0, credit: 0 };
      const aSum = asOfMap.get(acct.id) || { debit: 0, credit: 0 };

      if (acct.category === "REVENUE") {
        const periodAmt = round2(pSum.credit - pSum.debit);
        revenueLines.push({ code: acct.code, name: acct.name, amount: periodAmt });
        cumulativeRevenue = round2(cumulativeRevenue + (aSum.credit - aSum.debit));
      } else if (acct.category === "EXPENSE") {
        const periodAmt = round2(pSum.debit - pSum.credit);
        if (acct.code.startsWith("5")) {
          cogsLines.push({ code: acct.code, name: acct.name, amount: periodAmt });
        } else {
          operatingExpenseLines.push({ code: acct.code, name: acct.name, amount: periodAmt });
        }
        cumulativeExpenseAndCogs = round2(cumulativeExpenseAndCogs + (aSum.debit - aSum.credit));
      } else if (acct.category === "ASSET") {
        assetLines.push({
          code: acct.code,
          name: acct.name,
          amount: round2(aSum.debit - aSum.credit),
        });
      } else if (acct.category === "LIABILITY") {
        liabilityLines.push({
          code: acct.code,
          name: acct.name,
          amount: round2(aSum.credit - aSum.debit),
        });
      } else if (acct.category === "EQUITY") {
        equityLines.push({
          code: acct.code,
          name: acct.name,
          amount: round2(aSum.credit - aSum.debit),
        });
      }
    }

    const totalRevenue = round2(revenueLines.reduce((s, l) => s + l.amount, 0));
    const totalCogs = round2(cogsLines.reduce((s, l) => s + l.amount, 0));
    const grossProfit = round2(totalRevenue - totalCogs);
    const totalOperatingExpenses = round2(operatingExpenseLines.reduce((s, l) => s + l.amount, 0));
    const netIncome = round2(grossProfit - totalOperatingExpenses);

    const cumulativeNetIncome = round2(cumulativeRevenue - cumulativeExpenseAndCogs);
    const totalAssets = round2(assetLines.reduce((s, l) => s + l.amount, 0));
    const totalLiabilities = round2(liabilityLines.reduce((s, l) => s + l.amount, 0));
    const totalContributedEquity = round2(equityLines.reduce((s, l) => s + l.amount, 0));
    const totalEquity = round2(totalContributedEquity + cumulativeNetIncome);
    const totalLiabilitiesAndEquity = round2(totalLiabilities + totalEquity);
    const variance = round2(totalAssets - totalLiabilitiesAndEquity);

    return NextResponse.json({
      success: true,
      data: serializePlainObject({
        filters: { from: fromParam, to: toParam },
        incomeStatement: {
          revenueLines,
          totalRevenue,
          cogsLines,
          totalCogs,
          grossProfit,
          operatingExpenseLines,
          totalOperatingExpenses,
          netIncome,
        },
        balanceSheet: {
          assetLines,
          totalAssets,
          liabilityLines,
          totalLiabilities,
          equityLines,
          cumulativeNetIncome,
          totalEquity,
          totalLiabilitiesAndEquity,
          variance,
          isBalanced: Math.abs(variance) < 0.01,
        },
      }),
    });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: error?.message || "Failed to generate financial statements" },
      { status: 400 }
    );
  }
}
