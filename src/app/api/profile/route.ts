import { NextRequest, NextResponse } from "next/server";
import { getProfile, updateBusinessProfile, updateOwnerProfile } from "@/lib/services/profile";
import { DEFAULT_BUSINESS_ID } from "@/lib/db/prisma";
import { serializePlainObject } from "@/lib/utils";
import { requireAuth } from "@/lib/auth/session";
import { logAudit } from "@/lib/services/audit";

export async function GET(req: Request) {
  try {
    const { auth, errorResponse } = await requireAuth(req);
    if (errorResponse) return errorResponse;

    const businessId = auth!.businessId;

    const profile = await getProfile(businessId);
    if (auth!.user.role === "WORKER" && profile) {
      return NextResponse.json({
        success: true,
        data: serializePlainObject({
          id: profile.id,
          name: profile.name,
          currency: profile.currency,
          user: {
            id: auth!.user.id,
            name: auth!.user.name,
            email: auth!.user.email,
            role: auth!.user.role,
          },
        }),
      });
    }

    return NextResponse.json({ success: true, data: serializePlainObject(profile) });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: error.message || "Failed to load profile" },
      { status: 500 }
    );
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const { auth, errorResponse } = await requireAuth(req, { allowedRoles: ["OWNER"] });
    if (errorResponse) return errorResponse;

    const body = await req.json();
    const { target } = body;
    const businessId = auth!.businessId;

    if (target === "owner") {
      const updatedUser = await updateOwnerProfile({
        ownerId: auth!.user.id,
        name: body.name,
        email: body.email,
      });

      await logAudit({
        businessId,
        userId: auth!.user.id,
        action: "OWNER_PROFILE_UPDATED",
        entityType: "USER",
        entityId: auth!.user.id,
        details: { name: body.name, email: body.email },
      });

      return NextResponse.json({ success: true, data: serializePlainObject(updatedUser) });
    }

    // Default target is business
    const updatedBusiness = await updateBusinessProfile({
      businessId,
      name: body.name,
      phone: body.phone,
      address: body.address,
      description: body.description,
    });

    await logAudit({
      businessId,
      userId: auth!.user.id,
      action: "BUSINESS_PROFILE_UPDATED",
      entityType: "BUSINESS",
      entityId: businessId,
      details: { name: body.name, phone: body.phone, address: body.address },
    });

    return NextResponse.json({ success: true, data: serializePlainObject(updatedBusiness) });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: error.message || "Failed to update profile" },
      { status: 500 }
    );
  }
}
