import { getFinancialSummary } from "@/lib/services/profit";
import { getActiveBatches } from "@/lib/services/batches";
import { getProducts } from "@/lib/services/products";
import { getSales, getCancellationRequests } from "@/lib/services/sales";
import { getCustomers } from "@/lib/services/customers";
import { getSettings } from "@/lib/services/settings";
import { InteractiveDashboard } from "@/components/dashboard/InteractiveDashboard";
import { serializePlainObject } from "@/lib/utils";
import { requireServerActionAuth } from "@/lib/auth/session";
import { redirect } from "next/navigation";

export const revalidate = 0; // Fresh real-time data on every request

export default async function DashboardPage() {
  let authContext;
  try {
    authContext = await requireServerActionAuth({ allowedRoles: ["OWNER"] });
  } catch (err) {
    console.warn(
      "[DashboardPage] Auth check failed, redirecting to login:",
      err instanceof Error ? err.message : err
    );
    redirect("/login?session_expired=true");
  }

  const businessId = authContext.businessId;

  const rawSummary = await getFinancialSummary(businessId);
  const rawActiveBatches = await getActiveBatches(businessId);
  const rawProducts = await getProducts(businessId);
  const rawSales = await getSales(businessId);
  const rawCustomers = await getCustomers(businessId);
  const rawSettings = await getSettings(businessId);
  const rawCancellationRequests = await getCancellationRequests(businessId, "PENDING");

  const summary = serializePlainObject(rawSummary);
  const activeBatches = serializePlainObject(rawActiveBatches);
  const products = serializePlainObject(rawProducts);
  const sales = serializePlainObject(rawSales);
  const customers = serializePlainObject(rawCustomers);
  const settings = serializePlainObject(rawSettings);
  const cancellationRequests = serializePlainObject(rawCancellationRequests);

  return (
    <div className="space-y-8">
      <InteractiveDashboard
        summary={summary}
        activeBatches={activeBatches}
        products={products}
        sales={sales}
        customers={customers}
        settings={settings}
        cancellationRequests={cancellationRequests}
      />
    </div>
  );
}
