import { NextResponse } from "next/server";
import { getPublicStorefrontIncentives } from "@/lib/storefront/incentives";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET() {
  try {
    const incentives = await getPublicStorefrontIncentives();
    return NextResponse.json(
      { success: true, data: incentives },
      { headers: { "Cache-Control": "no-store, no-cache, must-revalidate" } }
    );
  } catch (error: any) {
    console.error("GET /api/storefront/incentives error:", error);
    return NextResponse.json(
      { success: false, error: "Unable to load storefront incentives." },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}
