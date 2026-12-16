import { NextResponse } from "next/server";
import { prisma, DEFAULT_BUSINESS_ID } from "@/lib/db/prisma";
import { hashToken } from "@/lib/auth/token";
import { hashPassword } from "@/lib/auth/password";
import { revokeAllUserSessions } from "@/lib/auth/session";
import { logAudit } from "@/lib/services/audit";
import { checkDistributedRateLimit, getClientIpAddress } from "@/lib/storefront/rate-limit";

export async function POST(request: Request) {
  try {
    const ip = getClientIpAddress(request);
    const ipRl = await checkDistributedRateLimit(`staff_reset_ip:${ip}`, {
      maxRequests: 10,
      windowMs: 15 * 60_000,
      sharedStore: "db",
      ipAddress: ip,
    });
    if (!ipRl.allowed) {
      return NextResponse.json(
        { success: false, error: "Too many password reset attempts. Please wait before trying again." },
        { status: 429, headers: { "Retry-After": String(ipRl.retryAfterSeconds) } }
      );
    }

    const body = await request.json();
    const { token, newPassword } = body || {};

    if (!token || typeof token !== "string") {
      return NextResponse.json({ success: false, error: "Invalid or missing reset token" }, { status: 400 });
    }
    if (!newPassword || typeof newPassword !== "string" || newPassword.length < 8) {
      return NextResponse.json({ success: false, error: "New password must be at least 8 characters long" }, { status: 400 });
    }

    const tokenHash = await hashToken(token.trim());

    const resetRecord = await prisma.passwordResetToken.findUnique({
      where: { tokenHash },
    });

    if (!resetRecord || resetRecord.usedAt !== null || resetRecord.expiresAt < new Date()) {
      return NextResponse.json({
        success: false,
        error: "This password reset link is invalid or has expired. Please request a new one.",
      }, { status: 400 });
    }

    const user = await prisma.user.findUnique({
      where: { email: resetRecord.email },
    });

    if (!user || !user.isActive) {
      return NextResponse.json({
        success: false,
        error: "The account associated with this link is not active.",
      }, { status: 400 });
    }

    const newPasswordHash = await hashPassword(newPassword);

    await prisma.$transaction(async (tx) => {
      // 1. Atomically claim the token so concurrent replays cannot reuse it
      const claimed = await tx.passwordResetToken.updateMany({
        where: {
          id: resetRecord.id,
          usedAt: null,
          expiresAt: { gt: new Date() },
        },
        data: { usedAt: new Date() },
      });
      if (claimed.count !== 1) {
        throw new Error("TOKEN_ALREADY_USED");
      }

      // 2. Update user password
      await tx.user.update({
        where: { id: user.id },
        data: { passwordHash: newPasswordHash },
      });
    });

    // 3. Immediately revoke all existing sessions
    await revokeAllUserSessions(user.id);

    await logAudit({
      businessId: user.businessId || DEFAULT_BUSINESS_ID,
      userId: user.id,
      action: "PASSWORD_RESET_COMPLETED",
      entityType: "USER",
      entityId: user.id,
      details: { email: user.email },
    });

    return NextResponse.json({
      success: true,
      message: "Password has been reset successfully. Please sign in with your new password.",
    });
  } catch (error: any) {
    if (error?.message === "TOKEN_ALREADY_USED") {
      return NextResponse.json(
        {
          success: false,
          error: "This password reset link is invalid or has expired. Please request a new one.",
        },
        { status: 400 }
      );
    }
    console.error("POST /api/auth/reset-password error:", error);
    return NextResponse.json({ success: false, error: "Failed to reset password" }, { status: 500 });
  }
}
