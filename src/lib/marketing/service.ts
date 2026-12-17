import { cache } from "react";
import { revalidatePath } from "next/cache";
import { prisma, DEFAULT_BUSINESS_ID } from "@/lib/db/prisma";
import { logAudit } from "@/lib/services/audit";
import {
  deleteCloudinaryMarketingAssetIfUnreferenced,
  getConfiguredCloudinaryCloudName,
} from "@/lib/media/cloudinary";
import { validateCloudinaryMarketingImageUrl } from "@/lib/media/cloudinary-core";
import {
  compareCampaignPriority,
  computeEffectiveCampaignStatus,
  parseAccraDateTimeInputToUtc,
  resolveMarketingDestinationHref,
  selectPublicMarketingDisplay,
  selectWinningCampaignForPlacement,
  validateMarketingCampaignInput,
  type CampaignInputPayload,
  type MarketingCampaignRecord,
  type MarketingCampaignStatusValue,
  type MarketingDestinationLookup,
  type MarketingDestinationLookupProduct,
  type PublicAnnouncementDto,
  type PublicBannerDto,
} from "./marketing-core";

export interface MarketingServiceDeps {
  prismaClient?: any;
  revalidate?: () => void;
  audit?: typeof logAudit;
  cleanupImage?: (imageUrl: string | null | undefined) => Promise<{ deleted: boolean; reason?: string }>;
  expectedCloudName?: string | null;
}

export interface OwnerMarketingCampaignView extends MarketingCampaignRecord {
  effectiveStatus: MarketingCampaignStatusValue;
  resolvedHref: string | null;
  destinationFallbackUsed: boolean;
  destinationWarning: string | null;
  homepageRank: number | null;
  announcementRank: number | null;
  isLiveHomepageWinner: boolean;
  isLiveAnnouncementWinner: boolean;
}

export class MarketingValidationError extends Error {
  errors: Record<string, string>;
  statusCode: number;

  constructor(message: string, errors: Record<string, string> = {}, statusCode = 400) {
    super(message);
    this.name = "MarketingValidationError";
    this.errors = errors;
    this.statusCode = statusCode;
  }
}

export function revalidateMarketingStorefront(customRevalidate?: () => void): void {
  if (customRevalidate) {
    customRevalidate();
    return;
  }
  const paths = [
    "/store",
    "/shop",
    "/collections",
    "/fragrance-finder",
    "/contact",
    "/order-status",
    "/cart",
    "/checkout",
    "/account",
    "/order-confirmation",
  ];
  for (const p of paths) {
    try {
      revalidatePath(p);
    } catch {
      // Ignore outside Next.js request context (e.g. unit tests)
    }
  }
  try {
    revalidatePath("/(storefront)", "layout");
  } catch {
    // Ignore outside Next.js request context
  }
}

export async function getMarketingDestinationLookup(
  businessId: string = DEFAULT_BUSINESS_ID,
  prismaClient: any = prisma
): Promise<MarketingDestinationLookup> {
  const products = (await prismaClient.product.findMany({
    where: {
      businessId,
      isActive: true,
    },
    select: {
      id: true,
      name: true,
      category: true,
      fragranceFamily: true,
      isActive: true,
    },
    orderBy: { name: "asc" },
  })) as MarketingDestinationLookupProduct[];

  const activeProductsById = new Map<string, MarketingDestinationLookupProduct>();
  const categoryLabelMap = new Map<string, string>();
  const familyLabelMap = new Map<string, string>();

  for (const p of products) {
    activeProductsById.set(p.id, p);
    const cat = p.category?.trim();
    if (cat) {
      const key = cat.toLowerCase();
      if (!categoryLabelMap.has(key)) categoryLabelMap.set(key, cat);
    }
    const fam = p.fragranceFamily?.trim();
    if (fam) {
      const key = fam.toLowerCase();
      if (!familyLabelMap.has(key)) familyLabelMap.set(key, fam);
    }
  }

  return {
    activeProductsById,
    availableCategories: new Set(categoryLabelMap.keys()),
    availableFamilies: new Set(familyLabelMap.keys()),
    categoryLabels: Array.from(categoryLabelMap.values()).sort((a, b) => a.localeCompare(b)),
    familyLabels: Array.from(familyLabelMap.values()).sort((a, b) => a.localeCompare(b)),
  };
}

export function isMissingMarketingTableError(err: any): boolean {
  const code = err?.code;
  const msg = String(err?.message || "");
  return (
    code === "P2021" ||
    code === "P2022" ||
    (msg.includes("MarketingCampaign") && msg.includes("does not exist"))
  );
}

/**
 * Queries ONLY currently eligible public campaigns for the storefront.
 * Never loads full campaign history or internal analytics/auth metadata.
 */
export async function getPublicMarketingForStorefront(
  businessId: string = DEFAULT_BUSINESS_ID,
  now: Date = new Date(),
  deps?: MarketingServiceDeps
): Promise<{
  announcement: PublicAnnouncementDto | null;
  homepageBanner: PublicBannerDto | null;
}> {
  const db = deps?.prismaClient || prisma;
  try {
    const candidates = (await db.marketingCampaign.findMany({
      where: {
        businessId,
        status: { in: ["ACTIVE", "SCHEDULED"] },
        AND: [
          { OR: [{ startsAt: null }, { startsAt: { lte: now } }] },
          { OR: [{ endsAt: null }, { endsAt: { gt: now } }] },
        ],
      },
      select: {
        id: true,
        type: true,
        headline: true,
        message: true,
        announcementText: true,
        imageUrl: true,
        buttonText: true,
        destinationType: true,
        destinationValue: true,
        placements: true,
        priority: true,
        status: true,
        startsAt: true,
        endsAt: true,
        publishedAt: true,
        createdAt: true,
        updatedAt: true,
      },
      orderBy: [{ priority: "desc" }, { publishedAt: "desc" }, { updatedAt: "desc" }],
    })) as MarketingCampaignRecord[];

    if (!candidates || candidates.length === 0) {
      return { announcement: null, homepageBanner: null };
    }

    const needsDestinationLookup = candidates.some(
      (c) => c.destinationType === "PRODUCT" || c.destinationType === "COLLECTION"
    );
    const lookup = needsDestinationLookup
      ? await getMarketingDestinationLookup(businessId, db)
      : undefined;

    return selectPublicMarketingDisplay(candidates, now, lookup);
  } catch (err) {
    if (isMissingMarketingTableError(err)) {
      console.warn(
        "[Marketing] MarketingCampaign table not yet available; rendering storefront without promotions."
      );
      return { announcement: null, homepageBanner: null };
    }
    throw err;
  }
}

export const getCachedPublicMarketingForRequest = cache(
  async (businessId: string = DEFAULT_BUSINESS_ID) => {
    return getPublicMarketingForStorefront(businessId, new Date());
  }
);

export async function listOwnerMarketingCampaigns(
  businessId: string = DEFAULT_BUSINESS_ID,
  now: Date = new Date(),
  deps?: MarketingServiceDeps
) {
  const db = deps?.prismaClient || prisma;
  const [campaigns, lookup] = await Promise.all([
    db.marketingCampaign.findMany({
      where: { businessId },
      orderBy: [{ priority: "desc" }, { updatedAt: "desc" }],
    }) as Promise<MarketingCampaignRecord[]>,
    getMarketingDestinationLookup(businessId, db),
  ]);

  const homepageSelection = selectWinningCampaignForPlacement(
    campaigns,
    "HOMEPAGE_BANNER",
    now
  );
  const announcementSelection = selectWinningCampaignForPlacement(
    campaigns,
    "ANNOUNCEMENT_BAR",
    now
  );

  const homepageRankMap = new Map<string, number>();
  homepageSelection.orderedEligible.forEach((c, idx) => homepageRankMap.set(c.id, idx + 1));

  const announcementRankMap = new Map<string, number>();
  announcementSelection.orderedEligible.forEach((c, idx) =>
    announcementRankMap.set(c.id, idx + 1)
  );

  const enriched: OwnerMarketingCampaignView[] = campaigns
    .slice()
    .sort(compareCampaignPriority)
    .map((c) => {
      const effectiveStatus = computeEffectiveCampaignStatus(c, now);
      const dest = resolveMarketingDestinationHref(
        c.destinationType,
        c.destinationValue,
        lookup
      );
      const homepageRank = homepageRankMap.get(c.id) ?? null;
      const announcementRank = announcementRankMap.get(c.id) ?? null;

      return {
        ...c,
        effectiveStatus,
        resolvedHref: dest.href,
        destinationFallbackUsed: dest.fallbackUsed,
        destinationWarning: dest.warning,
        homepageRank,
        announcementRank,
        isLiveHomepageWinner: homepageRank === 1,
        isLiveAnnouncementWinner: announcementRank === 1,
      };
    });

  const totalClicks = enriched.reduce((sum, c) => sum + Number(c.ctaClicks || 0), 0);

  return {
    campaigns: enriched,
    liveSummary: {
      homepageWinnerId: homepageSelection.winner?.id || null,
      homepageWinnerName: homepageSelection.winner?.name || null,
      homepageFallbackCount: homepageSelection.fallbacks.length,
      announcementWinnerId: announcementSelection.winner?.id || null,
      announcementWinnerName: announcementSelection.winner?.name || null,
      announcementFallbackCount: announcementSelection.fallbacks.length,
    },
    kpis: {
      totalCount: enriched.length,
      activeCount: enriched.filter((c) => c.effectiveStatus === "ACTIVE").length,
      scheduledCount: enriched.filter((c) => c.effectiveStatus === "SCHEDULED").length,
      pausedCount: enriched.filter((c) => c.effectiveStatus === "PAUSED").length,
      draftCount: enriched.filter((c) => c.effectiveStatus === "DRAFT").length,
      expiredCount: enriched.filter((c) => c.effectiveStatus === "EXPIRED").length,
      archivedCount: enriched.filter((c) => c.effectiveStatus === "ARCHIVED").length,
      totalClicks,
    },
    destinationOptions: {
      products: Array.from(lookup.activeProductsById.values()).map((p) => ({
        id: p.id,
        name: p.name,
        category: p.category || null,
        fragranceFamily: p.fragranceFamily || null,
      })),
      categories: lookup.categoryLabels || [],
      families: lookup.familyLabels || [],
    },
  };
}

async function validateCampaignImageAndTarget(
  db: any,
  businessId: string,
  validated: ReturnType<typeof validateMarketingCampaignInput> & { valid: true },
  expectedCloudName?: string | null
): Promise<string | null> {
  let normalizedImageUrl: string | null = null;
  if (validated.data.imageUrl) {
    const cloudName =
      expectedCloudName !== undefined
        ? expectedCloudName
        : getConfiguredCloudinaryCloudName();
    const imgCheck = validateCloudinaryMarketingImageUrl(
      validated.data.imageUrl,
      cloudName,
      { requireCloudName: true }
    );
    if (!imgCheck.valid || !imgCheck.normalizedUrl) {
      throw new MarketingValidationError(
        imgCheck.reason || "Invalid campaign artwork URL.",
        { imageUrl: imgCheck.reason || "Invalid campaign artwork URL." }
      );
    }
    normalizedImageUrl = imgCheck.normalizedUrl;
  }

  if (validated.data.destinationType === "PRODUCT" && validated.data.destinationValue) {
    const product = await db.product.findFirst({
      where: {
        id: validated.data.destinationValue,
        businessId,
        isActive: true,
      },
      select: { id: true },
    });
    if (!product) {
      throw new MarketingValidationError(
        "Selected product was not found or is inactive.",
        { destinationValue: "Selected product was not found or is inactive." }
      );
    }
  }

  if (validated.data.destinationType === "COLLECTION" && validated.data.destinationValue) {
    const lookup = await getMarketingDestinationLookup(businessId, db);
    const val = validated.data.destinationValue;
    if (val.startsWith("category:")) {
      const cat = val.slice("category:".length).trim().toLowerCase();
      if (!lookup.availableCategories?.has(cat)) {
        throw new MarketingValidationError(
          `Selected category "${val.slice("category:".length)}" has no active products.`,
          {
            destinationValue: `Category "${val.slice("category:".length)}" is unavailable in the active catalog.`,
          }
        );
      }
    } else {
      const famRaw = val.startsWith("family:") ? val.slice("family:".length) : val;
      const fam = famRaw.trim().toLowerCase();
      if (!lookup.availableFamilies?.has(fam)) {
        throw new MarketingValidationError(
          `Selected collection "${famRaw}" has no active products.`,
          {
            destinationValue: `Collection "${famRaw}" is unavailable in the active catalog.`,
          }
        );
      }
    }
  }

  return normalizedImageUrl;
}

function assertOptimisticConcurrency(
  existingUpdatedAt: Date | string,
  expectedUpdatedAt?: string | Date | null
): Date {
  const existingDate =
    existingUpdatedAt instanceof Date ? existingUpdatedAt : new Date(existingUpdatedAt);
  if (
    expectedUpdatedAt !== undefined &&
    expectedUpdatedAt !== null &&
    expectedUpdatedAt !== ""
  ) {
    const expectedDate =
      expectedUpdatedAt instanceof Date ? expectedUpdatedAt : new Date(expectedUpdatedAt);
    if (Number.isNaN(expectedDate.getTime()) || existingDate.getTime() !== expectedDate.getTime()) {
      throw new MarketingValidationError(
        "This campaign was updated in another session. Reload the latest version before saving.",
        { conflict: "Campaign was modified concurrently." },
        409
      );
    }
  }
  return existingDate;
}

function assertFutureEndForLiveOrScheduled(
  status: MarketingCampaignStatusValue,
  endsAt: Date | null,
  now: Date
) {
  if ((status === "ACTIVE" || status === "SCHEDULED") && endsAt && endsAt.getTime() <= now.getTime()) {
    throw new MarketingValidationError(
      status === "SCHEDULED"
        ? "Cannot schedule a campaign whose end date has already passed."
        : "Cannot publish a campaign whose end date has already passed.",
      { endsAt: "End date must be in the future." }
    );
  }
}

export async function createOwnerMarketingCampaign(
  businessId: string,
  userId: string,
  rawInput: CampaignInputPayload,
  deps?: MarketingServiceDeps
) {
  const db = deps?.prismaClient || prisma;
  const auditFn = deps?.audit || logAudit;

  const validated = validateMarketingCampaignInput(rawInput);
  if (!validated.valid) {
    throw new MarketingValidationError(validated.message, validated.errors);
  }

  const normalizedImageUrl = await validateCampaignImageAndTarget(
    db,
    businessId,
    validated,
    deps?.expectedCloudName
  );

  const now = new Date();
  assertFutureEndForLiveOrScheduled(validated.data.status, validated.data.endsAt, now);

  let effectiveStartsAt = validated.data.startsAt;
  if (
    validated.data.status === "ACTIVE" &&
    validated.data.publishNow &&
    effectiveStartsAt &&
    effectiveStartsAt.getTime() > now.getTime()
  ) {
    effectiveStartsAt = now;
  }

  const isPublished =
    validated.data.status === "ACTIVE" || validated.data.status === "SCHEDULED";

  const created = await db.$transaction(async (tx: any) => {
    return tx.marketingCampaign.create({
      data: {
        businessId,
        name: validated.data.name,
        type: validated.data.type,
        headline: validated.data.headline,
        message: validated.data.message,
        announcementText: validated.data.announcementText,
        imageUrl: normalizedImageUrl,
        buttonText: validated.data.buttonText,
        destinationType: validated.data.destinationType,
        destinationValue: validated.data.destinationValue,
        placements: validated.data.placements,
        priority: validated.data.priority,
        status: validated.data.status,
        startsAt: effectiveStartsAt,
        endsAt: validated.data.endsAt,
        publishedAt: isPublished ? now : null,
        createdById: userId,
        updatedById: userId,
      },
    });
  });

  await auditFn({
    businessId,
    userId,
    action: "MARKETING_CAMPAIGN_CREATED",
    entityType: "MARKETING_CAMPAIGN",
    entityId: created.id,
    details: {
      name: created.name,
      type: created.type,
      status: created.status,
      priority: created.priority,
      placements: created.placements,
    },
  });

  revalidateMarketingStorefront(deps?.revalidate);
  return created;
}

export async function updateOwnerMarketingCampaign(
  businessId: string,
  userId: string,
  id: string,
  rawInput: CampaignInputPayload & { expectedUpdatedAt?: string | Date | null },
  deps?: MarketingServiceDeps
) {
  const db = deps?.prismaClient || prisma;
  const auditFn = deps?.audit || logAudit;
  const cleanupFn = deps?.cleanupImage || deleteCloudinaryMarketingAssetIfUnreferenced;

  const { previousImageUrl, previousStatus, previousPriority, updated } =
    await db.$transaction(async (tx: any) => {
      const existing = (await tx.marketingCampaign.findFirst({
        where: { id, businessId },
      })) as MarketingCampaignRecord | null;

      if (!existing) {
        throw new MarketingValidationError("Campaign not found.", {}, 404);
      }

      const existingUpdatedAt = assertOptimisticConcurrency(
        existing.updatedAt,
        rawInput.expectedUpdatedAt
      );

      const mergedPayload: CampaignInputPayload = {
        name: rawInput.name !== undefined ? rawInput.name : existing.name,
        type: rawInput.type !== undefined ? rawInput.type : existing.type,
        headline: rawInput.headline !== undefined ? rawInput.headline : existing.headline,
        message: rawInput.message !== undefined ? rawInput.message : existing.message,
        announcementText:
          rawInput.announcementText !== undefined
            ? rawInput.announcementText
            : existing.announcementText,
        imageUrl: rawInput.imageUrl !== undefined ? rawInput.imageUrl : existing.imageUrl,
        buttonText:
          rawInput.buttonText !== undefined ? rawInput.buttonText : existing.buttonText,
        destinationType:
          rawInput.destinationType !== undefined
            ? rawInput.destinationType
            : existing.destinationType,
        destinationValue:
          rawInput.destinationValue !== undefined
            ? rawInput.destinationValue
            : existing.destinationValue,
        placements:
          rawInput.placements !== undefined ? rawInput.placements : existing.placements,
        priority: rawInput.priority !== undefined ? rawInput.priority : existing.priority,
        status: rawInput.status !== undefined ? rawInput.status : existing.status,
        startsAt: rawInput.startsAt !== undefined ? rawInput.startsAt : existing.startsAt,
        endsAt: rawInput.endsAt !== undefined ? rawInput.endsAt : existing.endsAt,
        publishNow: rawInput.publishNow,
      };

      const validated = validateMarketingCampaignInput(mergedPayload);
      if (!validated.valid) {
        throw new MarketingValidationError(validated.message, validated.errors);
      }

      const normalizedImageUrl = await validateCampaignImageAndTarget(
        tx,
        businessId,
        validated,
        deps?.expectedCloudName
      );

      const now = new Date();
      assertFutureEndForLiveOrScheduled(
        validated.data.status,
        validated.data.endsAt,
        now
      );

      let effectiveStartsAt = validated.data.startsAt;
      if (
        validated.data.status === "ACTIVE" &&
        validated.data.publishNow &&
        effectiveStartsAt &&
        effectiveStartsAt.getTime() > now.getTime()
      ) {
        effectiveStartsAt = now;
      }

      let nextPublishedAt: Date | string | null = existing.publishedAt;
      if (validated.data.status === "ACTIVE" && existing.status !== "ACTIVE") {
        nextPublishedAt = now;
      } else if (validated.data.status === "SCHEDULED" && !existing.publishedAt) {
        nextPublishedAt = now;
      }

      const updateData = {
        name: validated.data.name,
        type: validated.data.type,
        headline: validated.data.headline,
        message: validated.data.message,
        announcementText: validated.data.announcementText,
        imageUrl: normalizedImageUrl,
        buttonText: validated.data.buttonText,
        destinationType: validated.data.destinationType,
        destinationValue: validated.data.destinationValue,
        placements: validated.data.placements,
        priority: validated.data.priority,
        status: validated.data.status,
        startsAt: effectiveStartsAt,
        endsAt: validated.data.endsAt,
        publishedAt: nextPublishedAt,
        updatedById: userId,
      };

      const casResult = await tx.marketingCampaign.updateMany({
        where: {
          id: existing.id,
          businessId,
          updatedAt: existingUpdatedAt,
        },
        data: updateData,
      });

      if (casResult.count === 0) {
        throw new MarketingValidationError(
          "This campaign was updated in another session. Reload the latest version before saving.",
          { conflict: "Campaign was modified concurrently." },
          409
        );
      }

      const saved = await tx.marketingCampaign.findFirst({
        where: { id: existing.id, businessId },
      });

      return {
        previousImageUrl: existing.imageUrl,
        previousStatus: existing.status,
        previousPriority: existing.priority,
        updated: saved,
      };
    });

  if (previousImageUrl && previousImageUrl !== updated.imageUrl) {
    cleanupFn(previousImageUrl).catch((err) => {
      console.warn("[MarketingImageCleanup] Non-blocking cleanup warning:", err);
    });
  }

  await auditFn({
    businessId,
    userId,
    action: "MARKETING_CAMPAIGN_UPDATED",
    entityType: "MARKETING_CAMPAIGN",
    entityId: updated.id,
    details: {
      previousStatus,
      newStatus: updated.status,
      previousPriority,
      newPriority: updated.priority,
    },
  });

  revalidateMarketingStorefront(deps?.revalidate);
  return updated;
}

export type MarketingCampaignActionType =
  | "publish"
  | "schedule"
  | "pause"
  | "resume"
  | "archive"
  | "restore"
  | "duplicate";

export async function runMarketingCampaignAction(
  businessId: string,
  userId: string,
  id: string,
  action: MarketingCampaignActionType,
  payload?: {
    startsAt?: string | null;
    endsAt?: string | null;
    priority?: number;
    expectedUpdatedAt?: string | Date | null;
  },
  deps?: MarketingServiceDeps
) {
  const db = deps?.prismaClient || prisma;
  const auditFn = deps?.audit || logAudit;

  const { previousStatus, result, duplicatedFromId } = await db.$transaction(
    async (tx: any) => {
      const existing = (await tx.marketingCampaign.findFirst({
        where: { id, businessId },
      })) as MarketingCampaignRecord | null;

      if (!existing) {
        throw new MarketingValidationError("Campaign not found.", {}, 404);
      }

      const existingUpdatedAt = assertOptimisticConcurrency(
        existing.updatedAt,
        payload?.expectedUpdatedAt
      );

      const now = new Date();

      if (action === "duplicate") {
        const createdCopy = await tx.marketingCampaign.create({
          data: {
            businessId,
            name: `${existing.name} (Copy)`.slice(0, 120),
            type: existing.type,
            headline: existing.headline,
            message: existing.message,
            announcementText: existing.announcementText,
            imageUrl: existing.imageUrl,
            buttonText: existing.buttonText,
            destinationType: existing.destinationType,
            destinationValue: existing.destinationValue,
            placements: existing.placements,
            priority: existing.priority,
            status: "DRAFT",
            startsAt: existing.startsAt,
            endsAt: existing.endsAt,
            publishedAt: null,
            ctaClicks: 0,
            lastClickedAt: null,
            createdById: userId,
            updatedById: userId,
          },
        });
        return {
          previousStatus: existing.status,
          result: createdCopy,
          duplicatedFromId: existing.id,
        };
      }

      let nextStatus: MarketingCampaignStatusValue = existing.status;
      let nextStartsAt = existing.startsAt ? new Date(existing.startsAt) : null;
      let nextEndsAt = existing.endsAt ? new Date(existing.endsAt) : null;
      let nextPublishedAt = existing.publishedAt ? new Date(existing.publishedAt) : null;

      switch (action) {
        case "publish": {
          if (nextEndsAt && nextEndsAt.getTime() <= now.getTime()) {
            throw new MarketingValidationError(
              "This campaign's end date is in the past. Update the end date before publishing.",
              { endsAt: "End date must be in the future." }
            );
          }
          if (nextStartsAt && nextStartsAt.getTime() > now.getTime()) {
            nextStartsAt = now;
          }
          nextStatus = "ACTIVE";
          nextPublishedAt = now;
          break;
        }

        case "schedule": {
          if (payload?.startsAt !== undefined) {
            const sCheck = parseAccraDateTimeInputToUtc(payload.startsAt);
            if (!sCheck.valid || !sCheck.date) {
              throw new MarketingValidationError(
                "A valid start date/time is required to schedule."
              );
            }
            nextStartsAt = sCheck.date;
          }
          if (payload?.endsAt !== undefined) {
            const eCheck = parseAccraDateTimeInputToUtc(payload.endsAt);
            if (!eCheck.valid) {
              throw new MarketingValidationError("Invalid end date/time.");
            }
            nextEndsAt = eCheck.date;
          }
          if (!nextStartsAt) {
            throw new MarketingValidationError(
              "A start date/time is required to schedule a campaign."
            );
          }
          if (nextEndsAt && nextEndsAt.getTime() <= nextStartsAt.getTime()) {
            throw new MarketingValidationError("End time must be later than start time.");
          }
          if (nextEndsAt && nextEndsAt.getTime() <= now.getTime()) {
            throw new MarketingValidationError(
              "Cannot schedule a campaign whose end time has passed."
            );
          }
          nextStatus = nextStartsAt.getTime() > now.getTime() ? "SCHEDULED" : "ACTIVE";
          nextPublishedAt = now;
          break;
        }

        case "pause": {
          if (existing.status === "ARCHIVED") {
            throw new MarketingValidationError("Archived campaigns cannot be paused.");
          }
          nextStatus = "PAUSED";
          break;
        }

        case "resume": {
          if (existing.status === "ARCHIVED") {
            throw new MarketingValidationError(
              "Restore an archived campaign to Draft before resuming."
            );
          }
          if (nextEndsAt && nextEndsAt.getTime() <= now.getTime()) {
            throw new MarketingValidationError(
              "Cannot resume an expired campaign. Extend its end date first."
            );
          }
          nextStatus =
            nextStartsAt && nextStartsAt.getTime() > now.getTime() ? "SCHEDULED" : "ACTIVE";
          nextPublishedAt = now;
          break;
        }

        case "archive": {
          nextStatus = "ARCHIVED";
          break;
        }

        case "restore": {
          nextStatus = "DRAFT";
          break;
        }
      }

      const casResult = await tx.marketingCampaign.updateMany({
        where: {
          id: existing.id,
          businessId,
          updatedAt: existingUpdatedAt,
        },
        data: {
          status: nextStatus,
          startsAt: nextStartsAt,
          endsAt: nextEndsAt,
          publishedAt: nextPublishedAt,
          updatedById: userId,
        },
      });

      if (casResult.count === 0) {
        throw new MarketingValidationError(
          "This campaign was updated in another session. Reload the latest version before applying this action.",
          { conflict: "Campaign was modified concurrently." },
          409
        );
      }

      const saved = await tx.marketingCampaign.findFirst({
        where: { id: existing.id, businessId },
      });

      return {
        previousStatus: existing.status,
        result: saved,
        duplicatedFromId: null,
      };
    }
  );

  if (duplicatedFromId) {
    await auditFn({
      businessId,
      userId,
      action: "MARKETING_CAMPAIGN_DUPLICATED",
      entityType: "MARKETING_CAMPAIGN",
      entityId: result.id,
      details: { sourceCampaignId: duplicatedFromId },
    });
    return result;
  }

  await auditFn({
    businessId,
    userId,
    action: "MARKETING_CAMPAIGN_ACTION",
    entityType: "MARKETING_CAMPAIGN",
    entityId: result.id,
    details: {
      action,
      previousStatus,
      newStatus: result.status,
    },
  });

  revalidateMarketingStorefront(deps?.revalidate);
  return result;
}

export async function deleteOwnerMarketingCampaign(
  businessId: string,
  userId: string,
  id: string,
  optionsOrDeps?:
    | MarketingServiceDeps
    | { expectedUpdatedAt?: string | Date | null },
  maybeDeps?: MarketingServiceDeps
) {
  let expectedUpdatedAt: string | Date | null | undefined;
  let deps: MarketingServiceDeps | undefined;

  if (optionsOrDeps && "expectedUpdatedAt" in optionsOrDeps) {
    expectedUpdatedAt = optionsOrDeps.expectedUpdatedAt;
    deps = maybeDeps;
  } else {
    deps = optionsOrDeps as MarketingServiceDeps | undefined;
  }

  const db = deps?.prismaClient || prisma;
  const auditFn = deps?.audit || logAudit;
  const cleanupFn = deps?.cleanupImage || deleteCloudinaryMarketingAssetIfUnreferenced;

  const deletedRecord = await db.$transaction(async (tx: any) => {
    const existing = (await tx.marketingCampaign.findFirst({
      where: { id, businessId },
    })) as MarketingCampaignRecord | null;

    if (!existing) {
      throw new MarketingValidationError("Campaign not found.", {}, 404);
    }

    const existingUpdatedAt = assertOptimisticConcurrency(
      existing.updatedAt,
      expectedUpdatedAt
    );

    const casResult = await tx.marketingCampaign.deleteMany({
      where: {
        id: existing.id,
        businessId,
        updatedAt: existingUpdatedAt,
      },
    });

    if (casResult.count === 0) {
      throw new MarketingValidationError(
        "This campaign was updated in another session. Reload before deleting.",
        { conflict: "Campaign was modified concurrently." },
        409
      );
    }

    return existing;
  });

  if (deletedRecord.imageUrl) {
    cleanupFn(deletedRecord.imageUrl).catch((err) => {
      console.warn("[MarketingImageCleanup] Non-blocking cleanup warning:", err);
    });
  }

  await auditFn({
    businessId,
    userId,
    action: "MARKETING_CAMPAIGN_DELETED",
    entityType: "MARKETING_CAMPAIGN",
    entityId: deletedRecord.id,
    details: { name: deletedRecord.name },
  });

  revalidateMarketingStorefront(deps?.revalidate);
  return { deletedId: deletedRecord.id };
}

export async function recordPublicCampaignClick(
  campaignId: string,
  businessId: string = DEFAULT_BUSINESS_ID,
  now: Date = new Date(),
  deps?: MarketingServiceDeps
): Promise<{ recorded: boolean }> {
  const db = deps?.prismaClient || prisma;
  try {
    const campaign = (await db.marketingCampaign.findFirst({
      where: { id: campaignId, businessId },
      select: {
        id: true,
        status: true,
        startsAt: true,
        endsAt: true,
        destinationType: true,
      },
    })) as
      | (Pick<
          MarketingCampaignRecord,
          "id" | "status" | "startsAt" | "endsAt" | "destinationType"
        >)
      | null;

    if (!campaign) return { recorded: false };
    if (campaign.destinationType === "NONE") return { recorded: false };
    if (computeEffectiveCampaignStatus(campaign, now) !== "ACTIVE") {
      return { recorded: false };
    }

    // Update click telemetry without bumping updatedAt so public clicks
    // never cause false 409 optimistic-concurrency conflicts for owners.
    if (typeof db.$executeRaw === "function") {
      await db.$executeRaw`
        UPDATE "MarketingCampaign"
        SET "ctaClicks" = "ctaClicks" + 1, "lastClickedAt" = ${now}
        WHERE "id" = ${campaign.id} AND "businessId" = ${businessId}
      `;
    } else {
      await db.marketingCampaign.update({
        where: { id: campaign.id },
        data: {
          ctaClicks: { increment: 1 },
          lastClickedAt: now,
        },
      });
    }
    return { recorded: true };
  } catch (err) {
    if (isMissingMarketingTableError(err)) {
      return { recorded: false };
    }
    throw err;
  }
}
