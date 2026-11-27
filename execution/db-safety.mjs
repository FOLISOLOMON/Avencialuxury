/**
 * db-safety.mjs
 *
 * Shared safety gates for operational CLI scripts and maintenance tasks.
 * Prevents accidental execution against production, cloud, or Neon databases.
 */

export const SAFE_LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "::1"]);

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
  return !SAFE_LOCAL_HOSTS.has(h);
}

/**
 * Validates target database before executing destructive or maintenance operations.
 * Throws an Error if validation fails.
 */
export function validateScriptDatabaseTarget(options = {}) {
  const {
    scriptName = "CLI Script",
    databaseUrl = process.env.DATABASE_URL,
    confirm = false,
    requireLocalOnly = true,
    quarantineOverride = null,
    expectedQuarantinePhrase = null,
    targetHost = null,
    businessId = null,
  } = options;

  if (expectedQuarantinePhrase && quarantineOverride !== expectedQuarantinePhrase) {
    throw new Error(
      `[QUARANTINED] ${scriptName} is quarantined. Explicit override authorization phrase required.`
    );
  }

  if (!confirm) {
    throw new Error(
      `[SAFETY BLOCK] ${scriptName} requires explicit --confirm flag to execute destructive actions.`
    );
  }

  if (!databaseUrl || typeof databaseUrl !== "string") {
    throw new Error(`[SAFETY BLOCK] DATABASE_URL is not configured.`);
  }

  const actualHost = parseDatabaseHost(databaseUrl);
  if (!actualHost) {
    throw new Error(`[SAFETY BLOCK] Could not parse valid database hostname from DATABASE_URL.`);
  }

  if (targetHost && targetHost.toLowerCase().trim() !== actualHost) {
    throw new Error(
      `[SAFETY BLOCK] Target host mismatch. Expected ${actualHost}, received ${targetHost}.`
    );
  }

  if (businessId !== null && (!businessId || !businessId.trim())) {
    throw new Error(
      `[SAFETY BLOCK] ${scriptName} requires explicit --business-id=<id> to prevent unscoped modifications.`
    );
  }

  if (requireLocalOnly && isProductionOrCloudHost(actualHost)) {
    throw new Error(
      `[PRODUCTION BLOCK] Refusing to run ${scriptName} against non-local/cloud target "${actualHost}". Destructive operations are strictly prohibited on production/remote databases.`
    );
  }

  return {
    authorized: true,
    hostname: actualHost,
  };
}
