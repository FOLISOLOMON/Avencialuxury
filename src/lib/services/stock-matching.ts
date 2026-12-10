import { prisma, ensureDefaultBusiness } from "@/lib/db/prisma";
import { createNotification } from "./notifications";
import { recomputeCustomerDerivedPreferences } from "./customer-intelligence";
import { logAudit } from "./audit";
import {
  cleanPhoneForWhatsApp,
  getNewStockMatchWhatsAppUrl,
} from "@/lib/mobile/whatsapp";
import { createStockMatchingService } from "./stock-matching-core";

export * from "./stock-matching-core";

const defaultStockMatchingService = createStockMatchingService({
  db: prisma,
  ensureBusiness: ensureDefaultBusiness,
  notify: createNotification,
  recomputeDerived: recomputeCustomerDerivedPreferences,
  cleanPhone: cleanPhoneForWhatsApp,
  buildMatchWhatsAppUrl: getNewStockMatchWhatsAppUrl,
  audit: logAudit,
});

export const {
  recordStockArrivalEvent,
  processStockArrivalEvent,
  recordAndProcessStockArrival,
  retryFailedStockArrivalEvents,
  reconcileMissingStockArrivalEvents,
  listStockArrivalEvents,
  listCustomerStockMatches,
  recordMatchWhatsAppOpen,
  updateMatchContactStatus,
  listMatchContactHistory,
  getCustomerIntelligenceOverview,
} = defaultStockMatchingService;
