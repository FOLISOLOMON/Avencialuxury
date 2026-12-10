export interface ReconcilablePendingCustomer {
  offlineId: string;
  name: string;
  phone?: string;
  email?: string;
  notes?: string;
  status?: "pending" | "syncing" | "failed";
  retryCount?: number;
}

export interface ReconcilablePendingSale {
  offlineId: string;
  customerId?: string;
  [key: string]: any;
}

export interface ReconcilablePendingDebtPayment {
  offlineId: string;
  customerId: string;
  [key: string]: any;
}

export interface ResolvedServerCustomer {
  id: string;
  name: string;
  phone?: string | null;
  email?: string | null;
  notes?: string | null;
}

export interface ReconcileCustomerDeps {
  fetchFn: (
    url: string,
    init?: RequestInit
  ) => Promise<{
    ok: boolean;
    status: number;
    json: () => Promise<any>;
  }>;
  getPendingCustomers: () => Promise<ReconcilablePendingCustomer[]>;
  removePendingCustomer: (offlineId: string) => Promise<void>;
  getPendingSales: () => Promise<ReconcilablePendingSale[]>;
  updatePendingSale: (sale: any) => Promise<void>;
  getPendingDebtPayments: () => Promise<ReconcilablePendingDebtPayment[]>;
  updatePendingDebtPayment: (payment: any) => Promise<void>;
  putCachedCustomer: (customer: any) => Promise<void>;
  isAutoTrigger: boolean;
  maxAutoRetries: number;
}

/**
 * Resolve pending offline-created customers against the server and permanently
 * reconcile their temporary offline IDs (`cust_off_*`) onto queued sales and
 * debt payments in IndexedDB so retries never orphan or drop queued transactions.
 */
export async function reconcilePendingCustomers(
  deps: ReconcileCustomerDeps
): Promise<Record<string, string>> {
  const pendingCustomers = await deps.getPendingCustomers();
  const customerIdMapping: Record<string, string> = {};

  if (pendingCustomers.length === 0) {
    return customerIdMapping;
  }

  const pendingSales = await deps.getPendingSales();
  const pendingDebts = await deps.getPendingDebtPayments();

  for (const pendingCust of pendingCustomers) {
    if (
      deps.isAutoTrigger &&
      pendingCust.status === "failed" &&
      (pendingCust.retryCount || 0) >= deps.maxAutoRetries
    ) {
      continue;
    }

    try {
      const res = await deps.fetchFn("/api/customers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: pendingCust.name,
          phone: pendingCust.phone || undefined,
          email: pendingCust.email || undefined,
          notes: pendingCust.notes || undefined,
        }),
      });

      const json = await res.json();

      let resolvedCustomer: ResolvedServerCustomer | null = null;
      if (json?.success && json?.data?.id) {
        resolvedCustomer = json.data;
      } else if (
        res.status === 409 &&
        json?.code === "DUPLICATE_CUSTOMER_PHONE" &&
        json?.existingCustomer?.id
      ) {
        resolvedCustomer = json.existingCustomer;
      }

      if (!resolvedCustomer) {
        continue;
      }

      customerIdMapping[pendingCust.offlineId] = resolvedCustomer.id;

      // Rewrite queued sales & debt payments in IndexedDB before clearing pendingCust
      for (const sale of pendingSales) {
        if (sale.customerId === pendingCust.offlineId) {
          sale.customerId = resolvedCustomer.id;
          await deps.updatePendingSale(sale);
        }
      }

      for (const debt of pendingDebts) {
        if (debt.customerId === pendingCust.offlineId) {
          debt.customerId = resolvedCustomer.id;
          await deps.updatePendingDebtPayment(debt);
        }
      }

      await deps.removePendingCustomer(pendingCust.offlineId);
      await deps.putCachedCustomer({
        id: resolvedCustomer.id,
        name: resolvedCustomer.name,
        phone: resolvedCustomer.phone ?? undefined,
        email: resolvedCustomer.email ?? undefined,
        notes: resolvedCustomer.notes ?? undefined,
        totalDebt: 0,
      });
    } catch (custErr) {
      console.warn("Failed to sync customer:", pendingCust.name, custErr);
    }
  }

  return customerIdMapping;
}
