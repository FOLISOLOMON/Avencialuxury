import { NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import {
  CUSTOMER_SESSION_COOKIE_NAME,
  getAuthenticatedStorefrontCustomer,
} from "@/lib/storefront/customer-auth";

export async function POST(req: Request) {
  try {
    const auth = await getAuthenticatedStorefrontCustomer(req).catch(() => null);
    if (auth) {
      await prisma.storefrontCustomerSession.updateMany({
        where: { id: auth.sessionId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }
  } catch {
    // ignore cleanup error
  }

  const res = NextResponse.json({ success: true });
  res.cookies.delete(CUSTOMER_SESSION_COOKIE_NAME);
  return res;
}
