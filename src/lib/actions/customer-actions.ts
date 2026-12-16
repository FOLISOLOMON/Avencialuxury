"use server";

import { revalidatePath } from "next/cache";
import { createCustomerSchema, updateCustomerSchema } from "@/lib/validation/schemas";
import {
  createCustomer,
  updateCustomer,
  getCustomers,
  getCustomerById,
  deleteCustomer,
  getCustomerPurchaseHistory,
  getCustomerSpendingMetrics,
  CreateCustomerInput,
  UpdateCustomerInput,
} from "@/lib/services/customers";
import { requireServerActionAuth } from "@/lib/auth/session";

export type ActionResponse<T = any> = {
  success: boolean;
  data?: T;
  error?: string;
};

export async function createCustomerAction(input: CreateCustomerInput): Promise<ActionResponse> {
  try {
    const auth = await requireServerActionAuth();
    const validatedData = createCustomerSchema.parse({
      ...input,
      businessId: auth.businessId,
    });
    const customer = await createCustomer(validatedData);

    revalidatePath("/customers");
    revalidatePath("/sales");
    revalidatePath("/dashboard");

    return { success: true, data: customer };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to create customer" };
  }
}

export async function updateCustomerAction(input: UpdateCustomerInput): Promise<ActionResponse> {
  try {
    const auth = await requireServerActionAuth({ allowedRoles: ["OWNER"] });
    const validatedData = updateCustomerSchema.parse({
      ...input,
      businessId: auth.businessId,
    });
    const customer = await updateCustomer(validatedData);

    revalidatePath("/customers");
    revalidatePath("/sales");
    revalidatePath("/dashboard");

    return { success: true, data: customer };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to update customer" };
  }
}

export async function getCustomersAction(businessId?: string, search?: string): Promise<ActionResponse> {
  try {
    const auth = await requireServerActionAuth();
    const customers = await getCustomers(auth.businessId, search);
    if (auth.user.role === "WORKER") {
      const sanitized = customers.map((c: any) => ({
        id: c.id,
        name: c.name,
        phone: c.phone,
        email: c.email,
        notes: c.notes,
        totalDebt: c.totalDebt,
        activeCreditOrdersCount: c.activeCreditOrdersCount,
      }));
      return { success: true, data: sanitized };
    }
    return { success: true, data: customers };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to fetch customers" };
  }
}

export async function getCustomerByIdAction(
  customerId: string,
  businessId?: string
): Promise<ActionResponse> {
  try {
    const auth = await requireServerActionAuth();
    if (!customerId) throw new Error("Customer ID is required");
    const customer = await getCustomerById(customerId, auth.businessId);
    if (auth.user.role === "WORKER" && customer) {
      return {
        success: true,
        data: {
          id: customer.id,
          name: customer.name,
          phone: customer.phone,
          email: customer.email,
          notes: customer.notes,
          isActive: customer.isActive,
        },
      };
    }
    return { success: true, data: customer };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to fetch customer" };
  }
}

export async function deleteCustomerAction(
  customerId: string,
  businessId?: string
): Promise<ActionResponse> {
  try {
    const auth = await requireServerActionAuth({ allowedRoles: ["OWNER"] });
    if (!customerId) throw new Error("Customer ID is required");
    await deleteCustomer(customerId, auth.businessId);

    revalidatePath("/customers");
    revalidatePath("/dashboard");

    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to delete customer" };
  }
}

export async function getCustomerPurchaseHistoryAction(
  customerId: string,
  businessId?: string
): Promise<ActionResponse> {
  try {
    const auth = await requireServerActionAuth({ allowedRoles: ["OWNER"] });
    if (!customerId) throw new Error("Customer ID is required");
    const history = await getCustomerPurchaseHistory(customerId, auth.businessId);
    return { success: true, data: history };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to fetch customer purchase history" };
  }
}

export async function getCustomerSpendingMetricsAction(
  customerId: string,
  businessId?: string
): Promise<ActionResponse> {
  try {
    const auth = await requireServerActionAuth({ allowedRoles: ["OWNER"] });
    if (!customerId) throw new Error("Customer ID is required");
    const metrics = await getCustomerSpendingMetrics(customerId, auth.businessId);
    return { success: true, data: metrics };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to fetch customer spending metrics" };
  }
}
