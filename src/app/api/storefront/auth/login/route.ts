import { NextResponse } from "next/server";
import { z } from "zod";
import {
  authenticateStorefrontCustomer,
  CUSTOMER_SESSION_COOKIE_NAME,
  CUSTOMER_SESSION_MAX_AGE_SECONDS,
} from "@/lib/storefront/customer-auth";
import {
  checkDistributedRateLimit,
  getClientIpAddress,
} from "@/lib/storefront/rate-limit";

const LoginSchema = z.object({
  phone: z.string().trim().min(9, "Valid phone number is required").max(30),
  password: z.string().min(1, "Password is required").max(120),
});

export async function POST(req: Request) {
  try {
    const ip = getClientIpAddress(req);
    const rl = await checkDistributedRateLimit(`sf_login:${ip}`, {
      maxRequests: 15,
      windowMs: 15 * 60_000,
      sharedStore: "db",
      ipAddress: ip,
    });
    if (!rl.allowed) {
      return NextResponse.json(
        { success: false, error: "Too many sign-in attempts. Please wait 15 minutes." },
        { status: 429, headers: { "Retry-After": String(rl.retryAfterSeconds) } }
      );
    }

    const body = await req.json();
    const parsed = LoginSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || "Invalid credentials." },
        { status: 400 }
      );
    }

    const { account, token } = await authenticateStorefrontCustomer({
      phone: parsed.data.phone,
      password: parsed.data.password,
      userAgent: req.headers.get("user-agent"),
      ipAddress: ip,
    });

    const isProduction = process.env.NODE_ENV === "production";
    const isHttps =
      req.url.startsWith("https://") || req.headers.get("x-forwarded-proto") === "https";

    const res = NextResponse.json({ success: true, data: account });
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
      console.error("POST /api/storefront/auth/login P2021 missing tables:", err);
      return NextResponse.json(
        {
          success: false,
          error: "Storefront service is temporarily unavailable. Please try again shortly.",
        },
        { status: 503 }
      );
    }
    const msg = err?.message || "Invalid phone number or password.";
    return NextResponse.json({ success: false, error: msg }, { status: 401 });
  }
}
