import { NextResponse } from "next/server";
import { prisma, DEFAULT_BUSINESS_ID } from "@/lib/db/prisma";
import { hashToken } from "@/lib/auth/token";
import { logAudit } from "@/lib/services/audit";
import { sendPasswordResetEmail } from "@/lib/services/email";
import { checkDistributedRateLimit, getClientIpAddress } from "@/lib/storefront/rate-limit";
import crypto from "crypto";

export async function POST(request: Request) {
  try {
    const ip = getClientIpAddress(request);
    const ipRl = await checkDistributedRateLimit(`staff_forgot_ip:${ip}`, {
      maxRequests: 5,
      windowMs: 15 * 60_000,
      sharedStore: "db",
      ipAddress: ip,
    });
    if (!ipRl.allowed) {
      return NextResponse.json(
        { success: false, error: "Too many password reset requests. Please wait before trying again." },
        { status: 429, headers: { "Retry-After": String(ipRl.retryAfterSeconds) } }
      );
    }

    const body = await request.json();
    const { email } = body || {};

    if (!email || typeof email !== "string" || !email.includes("@")) {
      return NextResponse.json({
        success: false,
        error: "A valid email address is required",
      }, { status: 400 });
    }

    const normalizedEmail = email.trim().toLowerCase();
    const emailRl = await checkDistributedRateLimit(`staff_forgot_email:${normalizedEmail}`, {
      maxRequests: 3,
      windowMs: 15 * 60_000,
      sharedStore: "db",
      ipAddress: ip,
    });
    if (!emailRl.allowed) {
      return NextResponse.json(
        { success: false, error: "Too many password reset requests. Please wait before trying again." },
        { status: 429, headers: { "Retry-After": String(emailRl.retryAfterSeconds) } }
      );
    }

    // Do NOT reveal whether account exists (timing attack & email enumeration protection)
    const user = await prisma.user.findUnique({
      where: { email: normalizedEmail },
    });

    if (user && user.isActive) {
      // Invalidate existing tokens for this email
      await prisma.passwordResetToken.deleteMany({
        where: { email: normalizedEmail },
      });

      // Generate 32-byte high entropy token
      const rawToken = crypto.randomBytes(32).toString("hex");
      const tokenHash = await hashToken(rawToken);
      const expiresAt = new Date(Date.now() + 60 * 60 * 1000); // 1 hour expiry

      await prisma.passwordResetToken.create({
        data: {
          email: normalizedEmail,
          tokenHash,
          expiresAt,
        },
      });

      await logAudit({
        businessId: user.businessId || DEFAULT_BUSINESS_ID,
        userId: user.id,
        action: "PASSWORD_RESET_REQUESTED",
        entityType: "USER",
        entityId: user.id,
        details: { email: normalizedEmail },
      });

      const appBaseUrl = process.env.NEXTAUTH_URL || "http://localhost:3000";
      const resetUrl = `${appBaseUrl}/reset-password/${rawToken}`;

      await sendPasswordResetEmail({
        to: normalizedEmail,
        resetUrl,
        expiresAt,
      });
    }

    // Always return uniform neutral response
    return NextResponse.json({
      success: true,
      message: "If an active account exists for that email, password recovery instructions have been processed.",
    });
  } catch (error: any) {
    console.error("POST /api/auth/forgot-password error:", error);
    return NextResponse.json({
      success: true,
      message: "If an active account exists for that email, password recovery instructions have been processed.",
    });
  }
}
