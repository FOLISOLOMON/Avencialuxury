import { NextResponse } from "next/server";
import { getAuthenticatedStorefrontCustomer } from "@/lib/storefront/customer-auth";
import { getCustomerScentCircleSummary } from "@/lib/marketing/referrals";

export async function GET(req: Request) {
  try {
    const auth = await getAuthenticatedStorefrontCustomer(req);
    if (!auth) {
      return NextResponse.json(
        { success: false, error: "Authentication required." },
        { status: 401 }
      );
    }

    const summary = await getCustomerScentCircleSummary({
      businessId: auth.account.businessId,
      accountId: auth.account.id,
      customerId: auth.account.customerId || null,
      customerName: auth.account.name,
    });

    return NextResponse.json(
      { success: true, data: summary },
      { headers: { "Cache-Control": "no-store, must-revalidate" } }
    );
  } catch (err: any) {
    console.error("GET /api/storefront/account/referrals error:", err);
    return NextResponse.json(
      { success: false, error: "Could not load referral circle details." },
      { status: 500 }
    );
  }
}
