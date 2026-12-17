export interface DedupeCustomerMatch {
  id: string;
  businessId: string;
  name: string;
  phone: string | null;
  email?: string | null;
  notes?: string | null;
  isActive: boolean;
}

export class DuplicateCustomerError extends Error {
  readonly code = "DUPLICATE_CUSTOMER_PHONE" as const;
  readonly existingCustomer: DedupeCustomerMatch;

  constructor(existingCustomer: DedupeCustomerMatch, message?: string) {
    super(
      message ||
        `A customer with this phone number already exists (${existingCustomer.name})`
    );
    this.name = "DuplicateCustomerError";
    this.existingCustomer = existingCustomer;
  }
}

export type FormatPhoneFn = (phone: string | null | undefined) => string | null;

/**
 * Find an existing active customer whose normalized phone matches the supplied phone.
 * Expects all records in `customers` to belong to the target business, and also checks
 * `customer.businessId` when `businessId` is provided.
 */
export function findActiveCustomerByNormalizedPhone<
  T extends {
    id: string;
    name: string;
    phone?: string | null;
    isActive?: boolean;
    businessId?: string;
  },
>(
  customers: readonly T[],
  rawPhone: string | null | undefined,
  formatPhone: FormatPhoneFn,
  businessId?: string,
  excludeCustomerId?: string
): T | null {
  const normalizedTarget = formatPhone(rawPhone);
  if (!normalizedTarget) return null;

  for (const customer of customers) {
    if (customer.isActive === false) continue;
    if (excludeCustomerId && customer.id === excludeCustomerId) continue;
    if (businessId && customer.businessId && customer.businessId !== businessId) {
      continue;
    }
    const normalizedExisting = formatPhone(customer.phone);
    if (normalizedExisting && normalizedExisting === normalizedTarget) {
      return customer;
    }
  }

  return null;
}

export interface CreateCustomerWithDedupeInput {
  businessId: string;
  name: string;
  phone?: string | null;
  email?: string | null;
  notes?: string | null;
}

export interface CreateCustomerWithDedupeDeps {
  ensureDefaultBusiness: (businessId: string) => Promise<unknown>;
  formatPhone: FormatPhoneFn;
  acquireLock: (tx: any, lockKey: string) => Promise<void>;
  prisma: {
    $transaction: <T>(fn: (tx: any) => Promise<T>) => Promise<T>;
  };
}

/**
 * Validate input, serialize concurrent requests per business + normalized phone,
 * reject active duplicates in the same business with DuplicateCustomerError,
 * and otherwise create the customer record.
 */
export async function createCustomerWithDedupe(
  input: CreateCustomerWithDedupeInput,
  deps: CreateCustomerWithDedupeDeps
) {
  await deps.ensureDefaultBusiness(input.businessId);

  if (!input.name || input.name.trim() === "") {
    throw new Error("Customer name is required");
  }

  const formattedPhone = input.phone ? deps.formatPhone(input.phone) : null;

  return deps.prisma.$transaction(async (tx: any) => {
    if (formattedPhone) {
      await deps.acquireLock(
        tx,
        `customer_phone:${input.businessId}:${formattedPhone}`
      );

      const activeCustomers = await tx.customer.findMany({
        where: {
          businessId: input.businessId,
          isActive: true,
          phone: { not: null },
        },
        select: {
          id: true,
          businessId: true,
          name: true,
          phone: true,
          email: true,
          notes: true,
          isActive: true,
        },
        orderBy: { createdAt: "asc" },
      });

      const existing = findActiveCustomerByNormalizedPhone<DedupeCustomerMatch>(
        activeCustomers,
        formattedPhone,
        deps.formatPhone,
        input.businessId
      );

      if (existing) {
        throw new DuplicateCustomerError(existing);
      }
    }

    return tx.customer.create({
      data: {
        businessId: input.businessId,
        name: input.name.trim(),
        phone: formattedPhone,
        email: input.email?.trim() || null,
        notes: input.notes?.trim() || null,
      },
    });
  });
}

export interface UpdateCustomerWithDedupeInput {
  id: string;
  businessId: string;
  name?: string | null;
  phone?: string | null;
  email?: string | null;
  notes?: string | null;
  isActive?: boolean | null;
}

/**
 * Update a customer with normalized phone formatting and active duplicate protection
 * matching createCustomerWithDedupe.
 */
export async function updateCustomerWithDedupe(
  input: UpdateCustomerWithDedupeInput,
  deps: CreateCustomerWithDedupeDeps
) {
  await deps.ensureDefaultBusiness(input.businessId);

  const hasPhoneUpdate = input.phone !== undefined;
  const trimmedRawPhone = hasPhoneUpdate ? input.phone?.trim() || "" : "";
  const formattedPhone = hasPhoneUpdate
    ? trimmedRawPhone
      ? deps.formatPhone(trimmedRawPhone)
      : null
    : undefined;

  if (hasPhoneUpdate && trimmedRawPhone && !formattedPhone) {
    throw new Error("Please provide a valid phone number.");
  }

  return deps.prisma.$transaction(async (tx: any) => {
    const existingCustomer = await tx.customer.findFirst({
      where: { id: input.id, businessId: input.businessId },
    });
    if (!existingCustomer) {
      throw new Error("Customer not found");
    }

    const effectiveIsActive =
      input.isActive !== undefined && input.isActive !== null
        ? input.isActive
        : existingCustomer.isActive !== false;

    const phoneToCheck =
      formattedPhone !== undefined ? formattedPhone : deps.formatPhone(existingCustomer.phone);

    if (effectiveIsActive && phoneToCheck) {
      await deps.acquireLock(
        tx,
        `customer_phone:${input.businessId}:${phoneToCheck}`
      );

      const activeCustomers = await tx.customer.findMany({
        where: {
          businessId: input.businessId,
          isActive: true,
          phone: { not: null },
        },
        select: {
          id: true,
          businessId: true,
          name: true,
          phone: true,
          email: true,
          notes: true,
          isActive: true,
        },
        orderBy: { createdAt: "asc" },
      });

      const conflict = findActiveCustomerByNormalizedPhone<DedupeCustomerMatch>(
        activeCustomers,
        phoneToCheck,
        deps.formatPhone,
        input.businessId,
        existingCustomer.id
      );

      if (conflict) {
        throw new DuplicateCustomerError(conflict);
      }
    }

    const data: Record<string, any> = {};
    if (input.name && input.name.trim()) data.name = input.name.trim();
    if (hasPhoneUpdate) data.phone = formattedPhone;
    if (input.email !== undefined) data.email = input.email?.trim() || null;
    if (input.notes !== undefined) data.notes = input.notes?.trim() || null;
    if (input.isActive !== undefined && input.isActive !== null) {
      data.isActive = input.isActive;
    }

    return tx.customer.update({
      where: { id: existingCustomer.id },
      data,
    });
  });
}
