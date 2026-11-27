/**
 * remove_workers.mjs
 *
 * QUARANTINED MAINTENANCE UTILITY
 * Removes non-owner workers and invitations from local testing databases.
 *
 * Safeguards:
 * - Lazy PrismaClient instantiation (only created after safety gate passes).
 * - Hard-blocks against cloud/Neon/remote databases.
 * - Requires explicit --confirm, --target-host=<hostname>, and quarantine override.
 */
import { validateScriptDatabaseTarget } from "./db-safety.mjs";

export const REMOVE_WORKERS_OVERRIDE_PHRASE = "I_AUTHORIZE_REMOVE_WORKERS";

export function validateRemoveWorkersTarget(options = {}) {
  const {
    databaseUrl = process.env.DATABASE_URL,
    confirm = false,
    targetHost = null,
    quarantineOverride = process.env.AVENCIA_QUARANTINE_OVERRIDE,
  } = options;

  return validateScriptDatabaseTarget({
    scriptName: "remove_workers.mjs",
    databaseUrl,
    confirm,
    requireLocalOnly: true,
    quarantineOverride,
    expectedQuarantinePhrase: REMOVE_WORKERS_OVERRIDE_PHRASE,
    targetHost,
  });
}

function getCliArgValue(prefix) {
  const arg = process.argv.find((a) => a.startsWith(prefix));
  return arg ? arg.slice(prefix.length).trim() : null;
}

export async function runQuarantinedRemoveWorkers() {
  const confirm = process.argv.includes("--confirm");
  const targetHost = getCliArgValue("--target-host=");

  validateRemoveWorkersTarget({
    databaseUrl: process.env.DATABASE_URL,
    confirm,
    targetHost,
    quarantineOverride: process.env.AVENCIA_QUARANTINE_OVERRIDE,
  });

  const { PrismaClient } = await import("@prisma/client");
  const prisma = new PrismaClient();

  try {
    const users = await prisma.user.findMany({
      select: { id: true, name: true, email: true, role: true, businessId: true },
    });

    const workers = users.filter((u) => u.role !== "OWNER");
    console.log(`Found ${workers.length} non-owner worker(s).`);

    const delInvites = await prisma.workerInvitation.deleteMany({});
    console.log(`Deleted ${delInvites.count} worker invitation(s).`);

    const workerIds = workers.map((w) => w.id);
    if (workerIds.length > 0) {
      const delSessions = await prisma.session.deleteMany({
        where: { userId: { in: workerIds } },
      });
      console.log(`Deleted ${delSessions.count} session(s) belonging to workers.`);

      const delPush = await prisma.pushSubscription.deleteMany({
        where: { userId: { in: workerIds } },
      });
      console.log(`Deleted ${delPush.count} push subscription(s) belonging to workers.`);

      const delWorkers = await prisma.user.deleteMany({
        where: { id: { in: workerIds } },
      });
      console.log(`Deleted ${delWorkers.count} worker user(s).`);
    }
  } finally {
    await prisma.$disconnect();
  }
}

const isDirectExecution =
  typeof process !== "undefined" &&
  Array.isArray(process.argv) &&
  process.argv[1] &&
  process.argv[1].replace(/\\/g, "/").endsWith("execution/remove_workers.mjs");

if (isDirectExecution) {
  runQuarantinedRemoveWorkers().catch((e) => {
    console.error(e.message || e);
    process.exit(1);
  });
}
