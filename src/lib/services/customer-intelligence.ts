import { prisma, ensureDefaultBusiness } from "@/lib/db/prisma";
import { logAudit } from "./audit";
import { createCustomerIntelligenceService } from "./customer-intelligence-core";

export * from "./customer-intelligence-core";

const defaultService = createCustomerIntelligenceService({
  db: prisma,
  ensureBusiness: ensureDefaultBusiness,
  audit: logAudit,
});

export const {
  getCustomerIntelligenceProfile,
  listCustomerIntelligenceProfiles,
  upsertManualPreferences,
  updateGeneralConsent,
  recomputeCustomerDerivedPreferences,
  addCustomerInterest,
  updateCustomerInterest,
  listCustomerInterests,
} = defaultService;
