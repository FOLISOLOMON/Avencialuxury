import { prisma, ensureDefaultBusiness } from "@/lib/db/prisma";
import {
  parseDecimalToPesewasStrict,
  formatPesewasToDecimalString,
} from "@/lib/financial/pesewa";
import {
  acquireFailClosedAdvisoryLock,
  acquireInboundShipmentLocks,
  acquireInboundShipmentItemLocks,
  acquireInventoryLocks,
  sortDeterministicIds,
} from "@/lib/inventory/locking";
import { checkPostingCutoverEligibility } from "./expenses";
import {
  createFinancialEvent,
  createJournalTransaction,
} from "./financial-core";
import { createShipmentsService } from "./shipments-core";

export * from "./shipments-core";

const defaultService = createShipmentsService({
  prisma,
  ensureDefaultBusiness,
  parseDecimalToPesewasStrict,
  formatPesewasToDecimalString,
  acquireFailClosedAdvisoryLock,
  acquireInboundShipmentLocks,
  acquireInboundShipmentItemLocks,
  acquireInventoryLocks,
  sortDeterministicIds,
  checkPostingCutoverEligibility,
  createFinancialEvent,
  createJournalTransaction,
});

export const {
  createInboundShipment,
  addInboundShipmentLines,
  getInboundShipmentById,
  listInboundShipments,
  transitionInboundShipmentStatus,
  recordPhysicalReceipt,
  approveShipmentItemPoPrice,
  postPhysicalReceiptInventoryAndGrni,
} = defaultService;
