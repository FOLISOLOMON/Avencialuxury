import { NextResponse } from "next/server";
import { z } from "zod";
import {
  CUSTOMER_SESSION_COOKIE_NAME,
  CUSTOMER_SESSION_MAX_AGE_SECONDS,
  registerStorefrontCustomer,
} from "@/lib/storefront/customer-auth";
import {
  checkDistributedRateLimit,
  getClientIpAddress,
} from "@/lib/storefront/rate-limit";

const RegisterSchema = z.object({
  name: z.string().trim().min(2, "Full name is required").max(120),
  phone: z.string().trim().min(9, "Valid phone number is required").max(30),
  email: z.string().trim().email("Valid email address required").optional().or(z.literal("")).nullable(),
  password: z.string().min(6, "Password must be at least 6 characters").max(120),
  defaultDeliveryLocation: z.string().trim().max(300).optional().nullable(),
});

export async function POST(req: Request) {
  try {
    const ip = getClientIpAddress(req);
    const rl = await checkDistributedRateLimit(`sf_register:${ip}`, {
      maxRequests: 10,
      windowMs: 60_000,
      sharedStore: "db",
      ipAddress: ip,
    });
    if (!rl.allowed) {
      return NextResponse.json(
        { success: false, error: "Too many registration attempts. Please wait a moment." },
        { status: 429, headers: { "Retry-After": String(rl.retryAfterSeconds) } }
      );
    }

    const body = await req.json();
    const parsed = RegisterSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || "Invalid registration details." },
        { status: 400 }
      );
    }

    const { account, token } = await registerStorefrontCustomer({
      name: parsed.data.name,
      phone: parsed.data.phone,
      email: parsed.data.email || null,
      password: parsed.data.password,
      defaultDeliveryLocation: parsed.data.defaultDeliveryLocation || null,
      userAgent: req.headers.get("user-agent"),
      ipAddress: ip,
    });

    const isProduction = process.env.NODE_ENV === "production";
    const isHttps =
      req.url.startsWith("https://") || req.headers.get("x-forwarded-proto") === "https";

    const res = NextResponse.json({ success: true, data: account }, { status: 201 });
    res.cookies.set({
      name: CUSTOMER_SESSION_COOKIE_NAME,
      value: token,
      httpOnly: true,
      secure: isProduction && isHttps,
      sameSite: "lax",
      maxAge: CUSTOMER_SESSION_MAX_AGE_SECONDS,
      path: "/",
    });
    return res;
  } catch (err: any) {
    if (err?.code === "P2021") {
      console.error("POST /api/storefront/auth/register P2021 missing tables:", err);
      return NextResponse.json(
        {
          success: false,
          error: "Storefront service is temporarily unavailable. Please try again shortly.",
        },
        { status: 503 }
      );
    }
    const msg = err?.message || "Unable to create account.";
    const isClient =
      msg.includes("Invalid Ghana") ||
      msg.includes("already exists") ||
      msg.includes("Password") ||
      msg.includes("name");
    if (!isClient) console.error("POST /api/storefront/auth/register error:", err);
    return NextResponse.json(
      { success: false, error: isClient ? msg : "Registration failed. Please try again." },
      { status: isClient ? 400 : 500 }
    );
  }
}
