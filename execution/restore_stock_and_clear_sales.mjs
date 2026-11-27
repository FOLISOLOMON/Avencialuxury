/**
 * restore_stock_and_clear_sales.mjs
 *
 * QUARANTINED MAINTENANCE UTILITY (Condition 5 / DEF-05 Remediation)
 *
 * This script is retired from routine execution and is hard-blocked against
 * production or cloud Neon PostgreSQL databases (`neon.tech`, `aws.neon.tech`,
 * `pooler`, `ep-`, or any non-local host).
 *
 * Key safety invariants:
 * 1. Never instantiates PrismaClient at module import time.
 * 2. Requires explicit quarantine override, `--confirm`, `--business-id=<id>`,
 *    and `--target-host=<hostname>` verification.
 * 3. Unconditionally rejects Neon cloud hosts unless `ALLOW_NEON_DESTRUCTIVE_MAINTENANCE`
 *    matches the exact target hostname and maintenance phrase.
 * 4. Scopes all queries strictly to `businessId` and cleans up associated
 *    `DepositAllocation` and multi-sale `DebtPayment` records to prevent data corruption.
 */

export const QUARANTINE_OVERRIDE_PHRASE = "I_AUTHORIZE_DESTRUCTIVE_MAINTENANCE_RESET";

export function parseDatabaseHost(databaseUrl) {
  if (!databaseUrl || typeof databaseUrl !== "string") {
    return null;
  }
  try {
    const parsed = new URL(databaseUrl.trim());
    return (parsed.hostname || "").toLowerCase();
  } catch {
    return null;
  }
}

export function isProductionOrCloudHost(hostname) {
  if (!hostname) return true;
  const h = hostname.toLowerCase();
  if (
    h.includes("neon.tech") ||
    h.includes("supabase.") ||
    h.includes("amazonaws.com") ||
    h.includes("render.com") ||
    h.includes("railway.app") ||
    h.startsWith("ep-")
  ) {
    return true;
  }
  const isLocal = h === "localhost" || h === "127.0.0.1" || h === "::1";
  return !isLocal;
}

/**
 * Pure, deterministic safety gate for the restoration script.
 * Throws an Error if any safety requirement is not satisfied.
 */
export function validateRestorationTarget(options = {}) {
  const {
    databaseUrl = process.env.DATABASE_URL,
    confirm = false,
    businessId = null,
    targetHost = null,
    quarantineOverride = process.env.AVENCIA_QUARANTINE_OVERRIDE || null,
    neonMaintenanceToken = process.env.ALLOW_NEON_DESTRUCTIVE_MAINTENANCE || null,
  } = options;

  if (quarantineOverride !== QUARANTINE_OVERRIDE_PHRASE) {
    throw new Error(
      `[QUARANTINED] restore_stock_and_clear_sales.mjs is quarantined and disabled for routine use. ` +
        `Ordinary invocation (even with --confirm) is blocked to protect live sales, debt payments, and bank deposit allocations.`
    );
  }

  if (!confirm) {
    throw new Error(
      `[SAFETY BLOCK] Missing --confirm flag. Destructive stock restoration requires explicit confirmation.`
    );
  }

  if (!databaseUrl || typeof databaseUrl !== "string") {
    throw new Error(`[SAFETY BLOCK] DATABASE_URL is not configured.`);
  }

  const actualHost = parseDatabaseHost(databaseUrl);
  if (!actualHost) {
    throw new Error(`[SAFETY BLOCK] Could not parse database hostname from DATABASE_URL.`);
  }

  if (!targetHost || targetHost.toLowerCase().trim() !== actualHost) {
    throw new Error(
      `[SAFETY BLOCK] Explicit --target-host verification failed. Expected --target-host=${actualHost}, received: ${targetHost || "(none)"}.`
    );
  }

  if (!businessId || typeof businessId !== "string" || !businessId.trim()) {
    throw new Error(
      `[SAFETY BLOCK] Missing --business-id=<id>. Unscoped deletion across all businesses is prohibited.`
    );
  }

  if (isProductionOrCloudHost(actualHost)) {
    const expectedNeonToken = `ALLOW_DESTRUCTIVE_RESET_ON_${actualHost}:${businessId.trim()}`;
    if (neonMaintenanceToken !== expectedNeonToken) {
      throw new Error(
        `[PRODUCTION BLOCK] Target database host "${actualHost}" is a cloud/production database (Neon/remote). ` +
          `Execution against production is strictly forbidden.`
      );
    }
  }

  return {
    authorized: true,
    hostname: actualHost,
    businessId: businessId.trim(),
  };
}

function getCliArgValue(prefix) {
  const arg = process.argv.find((a) => a.startsWith(prefix));
  return arg ? arg.slice(prefix.length).trim() : null;
}

export async function runQuarantinedRestoration() {
  const confirm = process.argv.includes("--confirm");
  const businessId = getCliArgValue("--business-id=");
  const targetHost = getCliArgValue("--target-host=");

  const verified = validateRestorationTarget({
    databaseUrl: process.env.DATABASE_URL,
    confirm,
    businessId,
    targetHost,
    quarantineOverride: process.env.AVENCIA_QUARANTINE_OVERRIDE,
    neonMaintenanceToken: process.env.ALLOW_NEON_DESTRUCTIVE_MAINTENANCE,
  });

  const { PrismaClient } = await import("@prisma/client");
  const prisma = new PrismaClient();

  try {
    const scopedBusinessId = verified.businessId;
    const sales = await prisma.sale.findMany({
      where: { businessId: scopedBusinessId },
      include: {
        saleItems: true,
        cancellationRequest: true,
        debtPayments: true,
      },
    });

    const saleIds = sales.map((s) => s.id);
    const batchStockToRestore = new Map();
    const affectedBatchIds = new Set();

    for (const sale of sales) {
      if (sale.status !== "VOIDED" && sale.status !== "REFUNDED") {
        for (const item of sale.saleItems) {
          const key = `${item.batchId}:${item.productId}`;
          batchStockToRestore.set(key, (batchStockToRestore.get(key) || 0) + item.quantity);
          affectedBatchIds.add(item.batchId);
        }
      }
    }

    await prisma.$transaction(
      async (tx) => {
        for (const [key, qty] of batchStockToRestore.entries()) {
          const [batchId, productId] = key.split(":");
          const batchItem = await tx.batchItem.findFirst({
            where: { batchId, productId, batch: { businessId: scopedBusinessId } },
          });
          if (batchItem) {
            await tx.batchItem.update({
              where: { id: batchItem.id },
              data: { quantityRemaining: batchItem.quantityRemaining + qty },
            });
          }
        }

        for (const batchId of affectedBatchIds) {
          const remainingItems = await tx.batchItem.findMany({
            where: { batchId },
            select: { quantityRemaining: true },
          });
          const totalRemaining = remainingItems.reduce((acc, i) => acc + i.quantityRemaining, 0);
          if (totalRemaining > 0) {
            await tx.batch.update({
              where: { id: batchId },
              data: { status: "ACTIVE" },
            });
          }
        }

        // Clean up DepositAllocations & BankDeposits for this business so no allocations are orphaned
        try {
          await tx.depositAllocation.deleteMany({
            where: { businessId: scopedBusinessId },
          });
          await tx.bankDeposit.deleteMany({
            where: { businessId: scopedBusinessId },
          });
        } catch {
          // Ignore if deposit tables do not exist in disposable test schema
        }

        await tx.saleCancellationRequest.deleteMany({
          where: { businessId: scopedBusinessId, saleId: { in: saleIds } },
        });

        // Delete all debt payments for this business (including multi-sale FIFO payments where saleId is null)
        await tx.debtPayment.deleteMany({
          where: { businessId: scopedBusinessId },
        });

        await tx.saleItem.deleteMany({
          where: { saleId: { in: saleIds } },
        });

        await tx.inventoryTransaction.deleteMany({
          where: {
            businessId: scopedBusinessId,
            OR: [{ referenceId: { in: saleIds } }, { type: "SALE" }],
          },
        });

        await tx.sale.deleteMany({
          where: { businessId: scopedBusinessId, id: { in: saleIds } },
        });
      },
      { maxWait: 15000, timeout: 30000 }
    );
  } finally {
    await prisma.$disconnect();
  }
}

// Only execute if invoked directly from the command line
const isDirectExecution =
  typeof process !== "undefined" &&
  Array.isArray(process.argv) &&
  process.argv[1] &&
  process.argv[1].replace(/\\/g, "/").endsWith("execution/restore_stock_and_clear_sales.mjs");

if (isDirectExecution) {
  runQuarantinedRestoration().catch((e) => {
    console.error(e.message || e);
    process.exit(1);
  });
}
