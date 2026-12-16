import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { Prisma } from "@prisma/client";
import {
  CUSTOMER_SESSION_COOKIE_NAME,
  getAuthenticatedStorefrontCustomer,
  toCustomerProfileDTO,
} from "@/lib/storefront/customer-auth";

const UpdateProfileSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  email: z.string().trim().email().optional().or(z.literal("")).nullable(),
  defaultDeliveryLocation: z.string().trim().max(300).optional().nullable(),
  preferredScentVibes: z.array(z.string().max(40)).max(6).optional(),
  preferredFamilies: z.array(z.string().max(60)).max(8).optional(),
  preferredOccasions: z.array(z.string().max(60)).max(8).optional(),
  preferredConcentration: z.string().trim().max(60).optional().nullable(),
  budgetMax: z.number().positive().max(100000).optional().nullable(),
});

export async function GET(req: Request) {
  try {
    const auth = await getAuthenticatedStorefrontCustomer(req);
    if (!auth) {
      return NextResponse.json(
        { success: true, authenticated: false, data: null },
        { status: 200, headers: { "Cache-Control": "no-store, must-revalidate" } }
      );
    }

    const [orders, purchaseHistory] = await Promise.all([
      prisma.onlineOrder.findMany({
        where: {
          businessId: auth.account.businessId,
          accountId: auth.account.id,
        },
        include: { items: true },
        orderBy: { createdAt: "desc" },
        take: 30,
      }),
      prisma.sale.findMany({
        where: {
          businessId: auth.account.businessId,
          status: { notIn: ["VOIDED", "REFUNDED"] },
          convertedFromOnlineOrder: {
            accountId: auth.account.id,
          },
        },
        select: {
          id: true,
          saleDate: true,
          totalAmount: true,
          paymentStatus: true,
          saleItems: {
            select: {
              quantity: true,
              unitPrice: true,
              product: { select: { name: true, size: true } },
            },
          },
        },
        orderBy: { saleDate: "desc" },
        take: 20,
      }),
    ]);

    return NextResponse.json(
      {
        success: true,
        authenticated: true,
        data: {
          profile: auth.profile,
          orders: orders.map((o) => ({
            orderReference: o.orderReference,
            status: o.status,
            subtotal: Number(o.subtotal),
            currency: o.currency,
            deliveryLocation: o.deliveryLocation,
            createdAt: o.createdAt.toISOString(),
            items: o.items.map((i) => ({
              id: i.id,
              productId: i.productId,
              productName: i.productName,
              productSize: i.productSize,
              concentration: i.concentration,
              quantity: i.quantity,
              unitPrice: Number(i.unitPrice),
              lineTotal: Number(i.lineTotal),
            })),
          })),
          purchases: purchaseHistory.map((s) => ({
            id: s.id,
            saleDate: s.saleDate.toISOString(),
            totalAmount: Number(s.totalAmount),
            paymentStatus: s.paymentStatus,
            items: s.saleItems.map((si) => ({
              productName: si.product.name,
              productSize: si.product.size,
              quantity: si.quantity,
              unitPrice: Number(si.unitPrice),
            })),
          })),
        },
      },
      { headers: { "Cache-Control": "no-store, must-revalidate" } }
    );
  } catch (err: any) {
    if (err?.code === "P2021") {
      return NextResponse.json(
        { success: true, authenticated: false, data: null },
        { status: 200, headers: { "Cache-Control": "no-store, must-revalidate" } }
      );
    }
    console.error("GET /api/storefront/auth/me error:", err);
    return NextResponse.json(
      { success: false, error: "Unable to load your account." },
      { status: 500 }
    );
  }
}

export async function PATCH(req: Request) {
  try {
    const auth = await getAuthenticatedStorefrontCustomer(req);
    if (!auth) {
      const res = NextResponse.json(
        { success: false, error: "Please sign in to update your profile." },
        { status: 401 }
      );
      res.cookies.delete(CUSTOMER_SESSION_COOKIE_NAME);
      return res;
    }

    const body = await req.json();
    const parsed = UpdateProfileSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || "Invalid profile data." },
        { status: 400 }
      );
    }

    const updated = await prisma.storefrontCustomerAccount.update({
      where: { id: auth.account.id },
      data: {
        ...(parsed.data.name !== undefined ? { name: parsed.data.name } : {}),
        ...(parsed.data.email !== undefined ? { email: parsed.data.email || null } : {}),
        ...(parsed.data.defaultDeliveryLocation !== undefined
          ? { defaultDeliveryLocation: parsed.data.defaultDeliveryLocation || null }
          : {}),
        ...(parsed.data.preferredScentVibes !== undefined
          ? { preferredScentVibes: parsed.data.preferredScentVibes }
          : {}),
        ...(parsed.data.preferredFamilies !== undefined
          ? { preferredFamilies: parsed.data.preferredFamilies }
          : {}),
        ...(parsed.data.preferredOccasions !== undefined
          ? { preferredOccasions: parsed.data.preferredOccasions }
          : {}),
        ...(parsed.data.preferredConcentration !== undefined
          ? { preferredConcentration: parsed.data.preferredConcentration || null }
          : {}),
        ...(parsed.data.budgetMax !== undefined
          ? {
              budgetMax:
                parsed.data.budgetMax !== null
                  ? new Prisma.Decimal(parsed.data.budgetMax.toFixed(2))
                  : null,
            }
          : {}),
      },
    });

    return NextResponse.json({
      success: true,
      data: toCustomerProfileDTO(updated),
    });
  } catch (err) {
    console.error("PATCH /api/storefront/auth/me error:", err);
    return NextResponse.json(
      { success: false, error: "Unable to save profile updates." },
      { status: 500 }
    );
  }
}
