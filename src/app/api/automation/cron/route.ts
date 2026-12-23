import { NextRequest, NextResponse } from "next/server";
import crypto from "node:crypto";
import {
  runDailySummary,
  runWeeklySummary,
  scanDormantCustomers,
  cleanupExpiredNotifications,
  runDebtReminders,
  runStockMatchingRecovery,
  runCustomerCreditExpiryAndReservationSweeps,
} from "@/lib/automation/scheduler";

export const dynamic = "force-dynamic";

function safeCompareSecret(candidate: string, expected: string): boolean {
  const candidateBuf = Buffer.from(candidate, "utf-8");
  const expectedBuf = Buffer.from(expected, "utf-8");
  if (candidateBuf.length !== expectedBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(candidateBuf, expectedBuf);
}

/**
 * Validate incoming request authorization against CRON_SECRET.
 * Fails closed when CRON_SECRET is missing and never trusts spoofable headers.
 */
function verifyCronAuth(req: NextRequest): boolean {
  const cronSecret = process.env.CRON_SECRET?.trim();
  if (!cronSecret) {
    return false;
  }

  const authHeader = req.headers.get("authorization");
  if (authHeader && /^Bearer\s+/i.test(authHeader)) {
    const token = authHeader.replace(/^Bearer\s+/i, "").trim();
    if (token && safeCompareSecret(token, cronSecret)) return true;
  }

  return false;
}

async function handleCronExecution(req: NextRequest) {
  if (!verifyCronAuth(req)) {
    return NextResponse.json(
      { success: false, error: "Unauthorized: Invalid or missing cron secret authorization" },
      { status: 401 }
    );
  }

  const { searchParams } = new URL(req.url);
  const taskParam = (searchParams.get("task") || "all").toLowerCase();
  const businessId = searchParams.get("businessId") || undefined;

  const validTasks = ["daily", "weekly", "dormancy", "cleanup", "debts", "stock_matching", "credit_sweeps", "all"];
  if (!validTasks.includes(taskParam)) {
    return NextResponse.json(
      {
        success: false,
        error: `Invalid task '${taskParam}'. Valid tasks are: ${validTasks.join(", ")}`,
      },
      { status: 400 }
    );
  }

  const results: Record<string, any> = {};

  if (taskParam === "debts" || taskParam === "all") {
    results.debts = await runDebtReminders(businessId);
  }

  if (taskParam === "daily" || taskParam === "all") {
    results.daily = await runDailySummary(businessId);
  }

  if (taskParam === "weekly" || taskParam === "all") {
    results.weekly = await runWeeklySummary(businessId);
  }

  if (taskParam === "dormancy" || taskParam === "all") {
    results.dormancy = await scanDormantCustomers(businessId);
  }

  if (taskParam === "cleanup" || taskParam === "all") {
    results.cleanup = await cleanupExpiredNotifications(businessId);
  }

  if (taskParam === "stock_matching" || taskParam === "all") {
    results.stockMatching = await runStockMatchingRecovery(businessId);
  }

  if (taskParam === "credit_sweeps" || taskParam === "all") {
    results.creditSweeps = await runCustomerCreditExpiryAndReservationSweeps(businessId);
  }

  return NextResponse.json({
    success: true,
    task: taskParam,
    businessId: businessId || "all",
    executedAt: new Date().toISOString(),
    results,
  });
}

export async function GET(req: NextRequest) {
  try {
    return await handleCronExecution(req);
  } catch (error: any) {
    console.error("GET /api/automation/cron error:", error);
    return NextResponse.json(
      {
        success: false,
        error: error.message || "Failed to execute scheduled automation task",
      },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    return await handleCronExecution(req);
  } catch (error: any) {
    console.error("POST /api/automation/cron error:", error);
    return NextResponse.json(
      {
        success: false,
        error: error.message || "Failed to execute scheduled automation task",
      },
      { status: 500 }
    );
  }
}
