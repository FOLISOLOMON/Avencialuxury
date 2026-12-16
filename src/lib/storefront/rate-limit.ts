interface RateLimitBucket {
  timestamps: number[];
}

const buckets = new Map<string, RateLimitBucket>();

export function checkSlidingWindowRateLimit(
  key: string,
  options: { maxRequests: number; windowMs: number; store?: Map<string, RateLimitBucket> }
): { allowed: boolean; retryAfterSeconds: number; remaining: number } {
  const targetBuckets = options.store || buckets;
  const now = Date.now();
  const windowStart = now - options.windowMs;
  const existing = targetBuckets.get(key) || { timestamps: [] };
  existing.timestamps = existing.timestamps.filter((ts) => ts > windowStart);

  if (existing.timestamps.length >= options.maxRequests) {
    const oldest = existing.timestamps[0];
    const retryAfterMs = Math.max(1000, oldest + options.windowMs - now);
    targetBuckets.set(key, existing);
    return {
      allowed: false,
      retryAfterSeconds: Math.ceil(retryAfterMs / 1000),
      remaining: 0,
    };
  }

  existing.timestamps.push(now);
  targetBuckets.set(key, existing);

  // Periodic lightweight cleanup to keep memory bounded
  if (targetBuckets.size > 5000) {
    for (const [k, v] of targetBuckets.entries()) {
      if (v.timestamps.length === 0 || v.timestamps[v.timestamps.length - 1] <= windowStart) {
        targetBuckets.delete(k);
      }
    }
  }

  return {
    allowed: true,
    retryAfterSeconds: 0,
    remaining: Math.max(0, options.maxRequests - existing.timestamps.length),
  };
}

export interface DistributedRateLimitDeps {
  fetchImpl?: typeof fetch;
  prismaClient?: {
    auditLog: {
      count: (args: any) => Promise<number>;
      create: (args: any) => Promise<any>;
    };
  };
  businessId?: string;
  memoryStore?: Map<string, RateLimitBucket>;
}

export interface DistributedRateLimitOptions {
  maxRequests: number;
  windowMs: number;
  sharedStore?: "db" | "redis-only";
  ipAddress?: string | null;
  _deps?: DistributedRateLimitDeps;
}

export interface DistributedRateLimitResult {
  allowed: boolean;
  retryAfterSeconds: number;
  remaining: number;
  backend: "upstash_redis" | "postgres" | "memory";
}

/**
 * 3-tier fail-safe distributed rate limiter:
 * 1. Upstash Redis REST pipeline (if UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN configured)
 * 2. Shared PostgreSQL sliding window via AuditLog (when sharedStore === "db")
 * 3. Per-instance sliding-window in-memory fallback (never fails closed on store outage)
 */
export async function checkDistributedRateLimit(
  key: string,
  options: DistributedRateLimitOptions
): Promise<DistributedRateLimitResult> {
  const retryWindowSeconds = Math.max(1, Math.ceil(options.windowMs / 1000));

  // Tier 1: Optional Upstash Redis REST API
  const upstashUrl = process.env.UPSTASH_REDIS_REST_URL?.trim().replace(/\/+$/, "");
  const upstashToken = process.env.UPSTASH_REDIS_REST_TOKEN?.trim();

  if (upstashUrl && upstashToken) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 1500);
      const redisKey = `avencia:rl:${key}`;
      const fetchImpl = options._deps?.fetchImpl || fetch;
      const res = await fetchImpl(`${upstashUrl}/pipeline`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${upstashToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify([
          ["INCR", redisKey],
          ["PEXPIRE", redisKey, options.windowMs, "NX"],
          ["PTTL", redisKey],
        ]),
        signal: controller.signal,
      }).finally(() => clearTimeout(timer));

      if (res.ok) {
        const results = (await res.json()) as Array<{ result?: number }>;
        const count = Number(results?.[0]?.result ?? 0);
        const pttl = Number(results?.[2]?.result ?? options.windowMs);
        if (Number.isFinite(count) && count > 0) {
          const allowed = count <= options.maxRequests;
          return {
            allowed,
            retryAfterSeconds: allowed
              ? 0
              : Math.max(1, Math.ceil((pttl > 0 ? pttl : options.windowMs) / 1000)),
            remaining: Math.max(0, options.maxRequests - count),
            backend: "upstash_redis",
          };
        }
      }
    } catch (err) {
      console.warn("[RateLimit] Upstash Redis unavailable, falling back:", err);
    }
  }

  // Tier 2: Zero-config shared PostgreSQL sliding window for low/medium-volume sensitive endpoints
  if (options.sharedStore === "db") {
    try {
      let prismaClient = options._deps?.prismaClient;
      let businessId = options._deps?.businessId;
      if (!prismaClient || !businessId) {
        const db = await import("@/lib/db/prisma");
        prismaClient = prismaClient || db.prisma;
        businessId = businessId || db.DEFAULT_BUSINESS_ID;
      }
      const windowStart = new Date(Date.now() - options.windowMs);

      const count = await prismaClient.auditLog.count({
        where: {
          action: "RATE_LIMIT_HIT",
          entityId: key,
          createdAt: { gte: windowStart },
        },
      });

      if (count >= options.maxRequests) {
        return {
          allowed: false,
          retryAfterSeconds: retryWindowSeconds,
          remaining: 0,
          backend: "postgres",
        };
      }

      await prismaClient.auditLog.create({
        data: {
          businessId,
          userId: null,
          action: "RATE_LIMIT_HIT",
          entityType: "RATE_LIMIT",
          entityId: key,
          ipAddress: options.ipAddress || null,
        },
      });

      return {
        allowed: true,
        retryAfterSeconds: 0,
        remaining: Math.max(0, options.maxRequests - count - 1),
        backend: "postgres",
      };
    } catch (err) {
      console.warn("[RateLimit] PostgreSQL shared limiter unavailable, falling back to memory:", err);
    }
  }

  // Tier 3: Per-instance in-memory fallback
  const mem = checkSlidingWindowRateLimit(key, {
    maxRequests: options.maxRequests,
    windowMs: options.windowMs,
    store: options._deps?.memoryStore,
  });
  return {
    ...mem,
    backend: "memory",
  };
}

export function getClientIpAddress(req: Request): string {
  const vercelIp = req.headers.get("x-vercel-forwarded-for");
  if (vercelIp) {
    const first = vercelIp.split(",")[0]?.trim();
    if (first) return first;
  }
  const cfIp = req.headers.get("cf-connecting-ip")?.trim();
  if (cfIp) return cfIp;

  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  const realIp = req.headers.get("x-real-ip")?.trim();
  return realIp || "unknown";
}
