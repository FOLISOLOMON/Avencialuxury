import type { NormalizedPhone } from "../connect/contact";

export const RESTOCK_WAITLIST_CONSENT_TEXT =
  "Notify me via WhatsApp when this fragrance becomes available for purchase.";

export interface RestockInterestRegistrationInput {
  productId: string;
  customerName: string;
  customerPhone: string;
  consentAccepted: boolean;
}

export function validateRestockRegistrationInput(
  input: RestockInterestRegistrationInput,
  normalizePhoneFn: (phone: string) => NormalizedPhone
): {
  productId: string;
  customerName: string;
  normalizedPhone: NormalizedPhone;
} {
  const productId = (input.productId || "").trim();
  if (!productId) {
    throw new Error("PRODUCT_REQUIRED: Please select a fragrance.");
  }

  const customerName = (input.customerName || "").trim().replace(/\s+/g, " ");
  if (customerName.length < 2 || customerName.length > 120) {
    throw new Error("INVALID_NAME: Please enter your name (at least 2 characters).");
  }

  if (input.consentAccepted !== true) {
    throw new Error(
      "CONSENT_REQUIRED: Please confirm consent to receive a WhatsApp restock notification."
    );
  }

  const normalizedPhone = normalizePhoneFn(input.customerPhone);
  return {
    productId,
    customerName,
    normalizedPhone,
  };
}

/**
 * Resolves how a public Notify-Me submission maps to CRM Customer records without
 * ever silently merging conflicting phone + name identities.
 */
export function resolveWaitlistCustomerStrategy(params: {
  matchedCustomer: { id: string; name: string } | null;
  submittedName: string;
  formattedPhone: string;
  namesCompatibleFn: (existingName: string | null | undefined, submittedName: string | null | undefined) => boolean;
}):
  | { action: "USE_EXISTING"; customerId: string; identityConflictNote: null }
  | { action: "CREATE_NEW"; identityConflictNote: null }
  | { action: "CREATE_ISOLATED_CONFLICT"; identityConflictNote: string } {
  if (!params.matchedCustomer) {
    return { action: "CREATE_NEW", identityConflictNote: null };
  }

  if (params.namesCompatibleFn(params.matchedCustomer.name, params.submittedName)) {
    return {
      action: "USE_EXISTING",
      customerId: params.matchedCustomer.id,
      identityConflictNote: null,
    };
  }

  return {
    action: "CREATE_ISOLATED_CONFLICT",
    identityConflictNote: `Phone ${params.formattedPhone} matches existing CRM customer "${params.matchedCustomer.name}", while waitlist request used "${params.submittedName}". Kept separate for manual review.`,
  };
}

export function isDuplicateActiveWaitlistEntry(params: {
  existingByCustomerId: boolean;
  existingByPhone: boolean;
}): boolean {
  return params.existingByCustomerId || params.existingByPhone;
}
