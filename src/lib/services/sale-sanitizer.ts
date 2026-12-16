import { stripIdempotencyMarker } from "./sales-idempotency-auth";

/**
 * Strips confidential business cost, profit, and batch cost fields from a Sale
 * record before returning it to a WORKER session.
 */
export function sanitizeSaleForWorker(sale: any) {
  if (!sale || typeof sale !== "object") return sale;

  return {
    id: sale.id,
    saleDate: sale.saleDate,
    subtotal: sale.subtotal,
    discount: sale.discount,
    totalAmount: sale.totalAmount,
    amountPaid: sale.amountPaid,
    balanceDue: sale.balanceDue,
    dueDate: sale.dueDate,
    paymentMethod: sale.paymentMethod,
    paymentStatus: sale.paymentStatus,
    status: sale.status,
    notes: stripIdempotencyMarker(sale.notes),
    customer: sale.customer ?? null,
    creator: sale.creator ?? null,
    cancellationRequest: sale.cancellationRequest ?? null,
    ...(sale.idempotentReplay !== undefined
      ? { idempotentReplay: Boolean(sale.idempotentReplay) }
      : {}),
    saleItems: Array.isArray(sale.saleItems)
      ? sale.saleItems.map((item: any) => {
          let safeProduct = item.product ?? null;
          if (safeProduct && typeof safeProduct === "object") {
            const { defaultCostPrice, ...restProduct } = safeProduct;
            void defaultCostPrice;
            safeProduct = restProduct;
          }
          return {
            id: item.id,
            productId: item.productId,
            product: safeProduct,
            quantity: item.quantity,
            unitPrice: item.unitPrice,
            revenue: item.revenue,
          };
        })
      : [],
  };
}
