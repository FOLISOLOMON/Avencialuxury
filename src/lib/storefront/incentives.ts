import { prisma, DEFAULT_BUSINESS_ID } from "@/lib/db/prisma";
import {
  toPublicStorefrontIncentivesDTO,
  type PublicStorefrontIncentivesDTO,
  type StorefrontIncentivesConfig,
} from "./incentives-core";

export * from "./incentives-core";

export async function getStorefrontIncentivesConfig(
  businessId = DEFAULT_BUSINESS_ID
): Promise<StorefrontIncentivesConfig> {
  try {
    const [setting, biz] = await Promise.all([
      prisma.setting.findUnique({
        where: { businessId },
        select: {
          currency: true,
          freeDeliveryEnabled: true,
          freeDeliveryMinAmount: true,
          freeDeliveryCurrency: true,
          freeDeliveryEligibleZones: true,
          giftWrapEnabled: true,
          giftWrapPrice: true,
        },
      }),
      prisma.business.findUnique({
        where: { id: businessId },
        select: { currency: true },
      }),
    ]);

    if (!setting) {
      return {
        freeDeliveryEnabled: false,
        freeDeliveryMinAmount: null,
        freeDeliveryCurrency: null,
        freeDeliveryEligibleZones: [],
        giftWrapEnabled: false,
        giftWrapPrice: null,
        businessCurrency: biz?.currency || "GHS",
      };
    }

    return {
      freeDeliveryEnabled: Boolean(setting.freeDeliveryEnabled),
      freeDeliveryMinAmount:
        setting.freeDeliveryMinAmount !== null && setting.freeDeliveryMinAmount !== undefined
          ? Number(setting.freeDeliveryMinAmount)
          : null,
      freeDeliveryCurrency: setting.freeDeliveryCurrency || null,
      freeDeliveryEligibleZones: Array.isArray(setting.freeDeliveryEligibleZones)
        ? setting.freeDeliveryEligibleZones
        : [],
      giftWrapEnabled: Boolean(setting.giftWrapEnabled),
      giftWrapPrice:
        setting.giftWrapPrice !== null && setting.giftWrapPrice !== undefined
          ? Number(setting.giftWrapPrice)
          : null,
      businessCurrency: setting.currency || biz?.currency || "GHS",
    };
  } catch (err: any) {
    // Graceful fallback if migration has not yet been applied
    if (err?.code === "P2021" || err?.code === "P2022") {
      return {
        freeDeliveryEnabled: false,
        freeDeliveryMinAmount: null,
        freeDeliveryCurrency: null,
        freeDeliveryEligibleZones: [],
        giftWrapEnabled: false,
        giftWrapPrice: null,
        businessCurrency: "GHS",
      };
    }
    throw err;
  }
}

export async function getPublicStorefrontIncentives(
  businessId = DEFAULT_BUSINESS_ID
): Promise<PublicStorefrontIncentivesDTO> {
  const config = await getStorefrontIncentivesConfig(businessId);
  return toPublicStorefrontIncentivesDTO(config);
}
