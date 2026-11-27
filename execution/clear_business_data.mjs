/**
 * clear_business_data.mjs
 *
 * QUARANTINED MAINTENANCE UTILITY
 * Wipes transactional business data while KEEPING core tenant metadata.
 *
 * Safeguards:
 * - Lazy PrismaClient instantiation (only created after safety gate passes).
 * - Hard-blocks against cloud/Neon/remote databases.
 * - Requires explicit --confirm, --target-host=<hostname>, and quarantine override.
 */
import { validateScriptDatabaseTarget, parseDatabaseHost } from "./db-safety.mjs";

export const CLEAR_DATA_OVERRIDE_PHRASE = "I_AUTHORIZE_CLEAR_BUSINESS_DATA";

export function validateClearDataTarget(options = {}) {
  const {
    databaseUrl = process.env.DATABASE_URL,
    confirm = false,
    targetHost = null,
    quarantineOverride = process.env.AVENCIA_QUARANTINE_OVERRIDE,
  } = options;

  return validateScriptDatabaseTarget({
    scriptName: "clear_business_data.mjs",
    databaseUrl,
    confirm,
    requireLocalOnly: true,
    quarantineOverride,
    expectedQuarantinePhrase: CLEAR_DATA_OVERRIDE_PHRASE,
    targetHost,
  });
}

const TABLES = [
  "saleCancellationRequest",
  "debtPayment",
  "saleItem",
  "sale",
  "inventoryTransaction",
  "batchItem",
  "expense",
  "batch",
  "product",
  "supplier",
  "whatsAppLog",
  "customer",
  "profitAllocation",
  "savingsTransaction",
  "notification",
  "automationExecution",
  "pushDeliveryLog",
  "auditLog",
];

function getCliArgValue(prefix) {
  const arg = process.argv.find((a) => a.startsWith(prefix));
  return arg ? arg.slice(prefix.length).trim() : null;
}

export async function runQuarantinedClearData() {
  const confirm = process.argv.includes("--confirm");
  const targetHost = getCliArgValue("--target-host=");

  validateClearDataTarget({
    databaseUrl: process.env.DATABASE_URL,
    confirm,
    targetHost,
    quarantineOverride: process.env.AVENCIA_QUARANTINE_OVERRIDE,
  });

  const { PrismaClient } = await import("@prisma/client");
  const prisma = new PrismaClient();

  try {
    console.log("DELETING local business data...");
    const results = await prisma.$transaction(TABLES.map((t) => prisma[t].deleteMany({})));
    TABLES.forEach((t, i) => console.log(`${t.padEnd(26)} deleted ${results[i].count}`));
    console.log("Done. Users:", await prisma.user.count(), "| Businesses:", await prisma.business.count());
  } finally {
    await prisma.$disconnect();
  }
}

const isDirectExecution =
  typeof process !== "undefined" &&
  Array.isArray(process.argv) &&
  process.argv[1] &&
  process.argv[1].replace(/\\/g, "/").endsWith("execution/clear_business_data.mjs");

if (isDirectExecution) {
  runQuarantinedClearData().catch((e) => {
    console.error(e.message || e);
    process.exit(1);
  });
}
