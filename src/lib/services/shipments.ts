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
import {
  recordAndProcessStockArrival,
  buildStockArrivalIdempotencyKey,
} from "./stock-matching";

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
} = defaultService;

export async function postPhysicalReceiptInventoryAndGrni(
  input: Parameters<typeof defaultService.postPhysicalReceiptInventoryAndGrni>[0],
  client?: any
) {
  const result = await defaultService.postPhysicalReceiptInventoryAndGrni(input, client);

  if (!client && !result.idempotentReplay && result.receipt?.items?.length) {
    try {
      const postedItems = result.receipt.items.filter(
        (ri: any) => ri.valuationStatus === "POSTED" && Number(ri.acceptedUnits || 0) > 0
      );
      if (postedItems.length > 0) {
        const shipmentItemIds = Array.from(
          new Set(postedItems.map((ri: any) => ri.shipmentItemId).filter(Boolean))
        ) as string[];
        const shipmentItems = await prisma.inboundShipmentItem.findMany({
          where: { id: { in: shipmentItemIds } },
          select: { id: true, productId: true },
        });
        const productIdByShipmentItemId = new Map(
          shipmentItems.map((si) => [si.id, si.productId])
        );

        for (const item of postedItems) {
          const productId = productIdByShipmentItemId.get(item.shipmentItemId);
          if (!productId) continue;
          await recordAndProcessStockArrival({
            businessId: input.businessId,
            sourceType: "SHIPMENT_RECEIPT",
            sourceId: result.receipt.id,
            productId,
            batchId: item.batchId || null,
            quantityReceived: item.acceptedUnits,
            idempotencyKey: buildStockArrivalIdempotencyKey(
              "SHIPMENT_RECEIPT",
              result.receipt.id,
              productId,
              item.id
            ),
          });
        }
      }
    } catch (err) {
      console.error("[Shipments] Non-blocking post-commit stock arrival matching failed:", err);
    }
  }

  return result;
}
