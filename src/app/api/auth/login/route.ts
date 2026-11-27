import { NextResponse } from "next/server";
import { prisma, DEFAULT_BUSINESS_ID } from "@/lib/db/prisma";
import { verifyPassword } from "@/lib/auth/password";
import { createDatabaseSession, SESSION_COOKIE_NAME, SESSION_MAX_AGE_SECONDS } from "@/lib/auth/session";
import { logAudit } from "@/lib/services/audit";

const LOGIN_WINDOW_MS = 15 * 60 * 1000; // 15 minutes
const MAX_FAILED_ATTEMPTS = 5;

// Secondary in-memory fallback map if DB audit query ever errors
const memoryLoginAttempts = new Map<string, { count: number; windowStart: number }>();

function checkMemoryRateLimit(key: string): boolean {
  const now = Date.now();
  const entry = memoryLoginAttempts.get(key);
  if (!entry || now - entry.windowStart > LOGIN_WINDOW_MS) {
    return false;
  }
  return entry.count >= MAX_FAILED_ATTEMPTS;
}

function recordMemoryFailure(key: string): void {
  const now = Date.now();
  const entry = memoryLoginAttempts.get(key);
  if (!entry || now - entry.windowStart > LOGIN_WINDOW_MS) {
    memoryLoginAttempts.set(key, { count: 1, windowStart: now });
  } else {
    entry.count += 1;
  }
}

function clearMemoryFailures(key: string): void {
  memoryLoginAttempts.delete(key);
}

/**
 * Deployment-compatible rate limiter backed by PostgreSQL AuditLog
 * with in-memory fallback. Counts consecutive failed logins within the 15-minute window.
 */
async function isLoginRateLimited(email: string, ipAddress?: string, userId?: string): Promise<boolean> {
  if (checkMemoryRateLimit(`email:${email}`) || (ipAddress && checkMemoryRateLimit(`ip:${ipAddress}`))) {
    return true;
  }

  try {
    const windowStart = new Date(Date.now() - LOGIN_WINDOW_MS);

    // Find most recent successful login for this user within the window to reset consecutive counter
    let countSince = windowStart;
    if (userId) {
      const lastSuccess = await prisma.auditLog.findFirst({
        where: {
          action: "AUTH_LOGIN_SUCCESS",
          entityId: userId,
          createdAt: { gte: windowStart },
        },
        orderBy: { createdAt: "desc" },
        select: { createdAt: true },
      });
      if (lastSuccess && lastSuccess.createdAt > countSince) {
        countSince = lastSuccess.createdAt;
      }
    }

    const identityFilters: any[] = [{ entityId: email }];
    if (userId) identityFilters.push({ entityId: userId });

    const emailFailures = await prisma.auditLog.count({
      where: {
        action: "AUTH_LOGIN_FAILED",
        createdAt: { gt: countSince },
        OR: identityFilters,
      },
    });

    if (emailFailures >= MAX_FAILED_ATTEMPTS) {
      return true;
    }

    if (ipAddress && ipAddress !== "unknown") {
      const ipFailures = await prisma.auditLog.count({
        where: {
          action: "AUTH_LOGIN_FAILED",
          ipAddress,
          createdAt: { gt: windowStart },
        },
      });
      if (ipFailures >= MAX_FAILED_ATTEMPTS * 2) {
        return true;
      }
    }

    return false;
  } catch (err) {
    console.warn("[Auth] Rate-limit DB check warning, using memory fallback:", err);
    return false;
  }
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const { email, password } = body || {};

    if (!email || typeof email !== "string" || !password || typeof password !== "string") {
      return NextResponse.json(
        { success: false, error: "Email and password are required" },
        { status: 400 }
      );
    }

    const normalizedEmail = email.trim().toLowerCase();
    const clientIp =
      request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      request.headers.get("x-real-ip")?.trim() ||
      undefined;
    const userAgent = request.headers.get("user-agent") || undefined;

    const user = await prisma.user.findUnique({
      where: { email: normalizedEmail },
    });

    // Enforce rate limit before verifying password
    const rateLimited = await isLoginRateLimited(normalizedEmail, clientIp, user?.id);
    if (rateLimited) {
      return NextResponse.json(
        {
          success: false,
          error: "Too many failed sign-in attempts. Please wait 15 minutes before trying again.",
        },
        {
          status: 429,
          headers: { "Retry-After": "900" },
        }
      );
    }

    if (!user) {
      recordMemoryFailure(`email:${normalizedEmail}`);
      if (clientIp) recordMemoryFailure(`ip:${clientIp}`);

      await logAudit({
        businessId: DEFAULT_BUSINESS_ID,
        userId: null,
        action: "AUTH_LOGIN_FAILED",
        entityType: "USER",
        entityId: normalizedEmail,
        details: { email: normalizedEmail, reason: "Account not found" },
        ipAddress: clientIp,
        userAgent,
      });

      // Delay response slightly to prevent timing attacks
      await new Promise((r) => setTimeout(r, 200));
      return NextResponse.json(
        { success: false, error: "Invalid email or password" },
        { status: 401 }
      );
    }

    if (!user.isActive) {
      return NextResponse.json(
        { success: false, error: "Your account has been deactivated. Please contact the owner." },
        { status: 403 }
      );
    }

    const passwordValid = await verifyPassword(password, user.passwordHash);
    if (!passwordValid) {
      recordMemoryFailure(`email:${normalizedEmail}`);
      if (clientIp) recordMemoryFailure(`ip:${clientIp}`);

      await logAudit({
        businessId: user.businessId || DEFAULT_BUSINESS_ID,
        userId: user.id,
        action: "AUTH_LOGIN_FAILED",
        entityType: "USER",
        entityId: user.id,
        details: { email: normalizedEmail, reason: "Invalid credentials" },
        ipAddress: clientIp,
        userAgent,
      });

      return NextResponse.json(
        { success: false, error: "Invalid email or password" },
        { status: 401 }
      );
    }

    clearMemoryFailures(`email:${normalizedEmail}`);
    if (clientIp) clearMemoryFailures(`ip:${clientIp}`);

    const effectiveBusinessId = user.businessId || DEFAULT_BUSINESS_ID;
    const { token, sessionId } = await createDatabaseSession({
      userId: user.id,
      email: user.email,
      role: user.role,
      businessId: effectiveBusinessId,
      userAgent: request.headers.get("user-agent"),
      ipAddress: request.headers.get("x-forwarded-for"),
    });

    await logAudit({
      businessId: effectiveBusinessId,
      userId: user.id,
      action: "AUTH_LOGIN_SUCCESS",
      entityType: "USER",
      entityId: user.id,
      details: { role: user.role, email: user.email },
      ipAddress: request.headers.get("x-forwarded-for") || undefined,
      userAgent: request.headers.get("user-agent") || undefined,
    });

    const response = NextResponse.json({
      success: true,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        businessId: effectiveBusinessId,
      },
      data: {
        user: {
          id: user.id,
          name: user.name,
          email: user.email,
          role: user.role,
          businessId: effectiveBusinessId,
        },
        token,
      },
      token,
    });

    // Set secure HTTP-only cookie
    const isProduction = process.env.NODE_ENV === "production";
    const isHttps = request.url.startsWith("https://") || request.headers.get("x-forwarded-proto") === "https";
    response.cookies.set({
      name: SESSION_COOKIE_NAME,
      value: token,
      httpOnly: true,
      secure: isProduction && isHttps,
      sameSite: "lax",
      maxAge: SESSION_MAX_AGE_SECONDS,
      path: "/",
    });

    return response;
  } catch (error: any) {
    console.error("POST /api/auth/login error:", error);
    return NextResponse.json(
      { success: false, error: "Sign in failed. Please try again." },
      { status: 500 }
    );
  }
}
