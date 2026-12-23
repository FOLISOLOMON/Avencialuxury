import type { ProductDepartment } from "../catalog/product-taxonomy";

export type StorefrontAvailabilityStatus = "IN_STOCK" | "LOW_STOCK" | "OUT_OF_STOCK";

export type OnlineOrderStatusType =
  | "AWAITING_REVIEW"
  | "CONFIRMED"
  | "AWAITING_PAYMENT"
  | "PARTIALLY_PAID"
  | "PAID"
  | "PROCESSING"
  | "READY_FOR_DELIVERY"
  | "COMPLETED"
  | "CANCELLED"
  | "REJECTED";

export interface PublicStorefrontProduct {
  id: string;
  slug: string;
  name: string;
  brand: string | null;
  category: string | null;
  department: ProductDepartment;
  size: string | null;
  shade: string | null;
  finish: string | null;
  fragranceFamily: string | null;
  fragranceNotes: string[];
  concentration: string | null;
  occasionTags: string[];
  gender: string | null;
  longevity: string | null;
  sillage: string | null;
  description: string | null;
  imageUrl: string | null;
  sellingPrice: number;
  currency: string;
  availableQuantity: number;
  availabilityStatus: StorefrontAvailabilityStatus;
  createdAt: string;
  unitsSold?: number;
}

export interface StorefrontCatalogFacets {
  departments: ProductDepartment[];
  categories: string[];
  finishes: string[];
  fragranceFamilies: string[];
  concentrations: string[];
  brands: string[];
  genders: string[];
  minPrice: number;
  maxPrice: number;
}

export interface CartClientItemInput {
  productId: string;
  quantity: number;
}

export interface ValidatedCartLineItem {
  productId: string;
  slug: string;
  name: string;
  brand: string | null;
  size: string | null;
  concentration: string | null;
  imageUrl: string | null;
  requestedQuantity: number;
  acceptedQuantity: number;
  unitPrice: number;
  lineTotal: number;
  availableQuantity: number;
  availabilityStatus: StorefrontAvailabilityStatus;
  issue: string | null;
}

export interface ValidatedCartResult {
  items: ValidatedCartLineItem[];
  subtotal: number;
  promoCodeApplied?: string | null;
  promoDiscountAmount?: number;
  referralCodeApplied?: string | null;
  referralDiscountAmount?: number;
  discountAmount?: number;
  giftWrapRequested?: boolean;
  giftWrapFee?: number;
  giftMessage?: string | null;
  deliveryZone?: string | null;
  freeDeliveryQualified?: boolean;
  freeDeliveryThresholdApplied?: number | null;
  orderTotal?: number;
  currency: string;
  hasIssues: boolean;
  issues: string[];
}

export interface StorefrontOrderItemSummary {
  id: string;
  productId: string;
  productName: string;
  productSize: string | null;
  concentration: string | null;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
}

export interface PublicOrderSummary {
  orderReference: string;
  status: OnlineOrderStatusType;
  customerName: string;
  customerPhone: string;
  deliveryLocation: string;
  deliveryNotes: string | null;
  subtotal: number;
  promoCodeApplied?: string | null;
  promoDiscountAmount?: number;
  referralCodeApplied?: string | null;
  referralDiscountAmount?: number;
  discountAmount?: number;
  giftWrapRequested?: boolean;
  giftWrapFee?: number;
  giftMessage?: string | null;
  deliveryZone?: string | null;
  freeDeliveryQualified?: boolean;
  freeDeliveryThresholdApplied?: number | null;
  storeCreditApplied?: number;
  orderTotal?: number;
  currency: string;
  createdAt: string;
  confirmedAt: string | null;
  completedAt: string | null;
  cancelledAt: string | null;
  rejectedAt: string | null;
  rejectionReason: string | null;
  cancelReason: string | null;
  items: StorefrontOrderItemSummary[];
}

export interface FragranceFinderInput {
  vibes?: string[];
  occasions?: string[];
  fragranceFamily?: string | null;
  concentration?: string | null;
  budgetMax?: number | null;
  intendedFor?: string | null;
  longevity?: string | null;
}

export interface FragranceRecommendation {
  product: PublicStorefrontProduct;
  score: number;
  reasons: string[];
}

export interface StorefrontCustomerProfileDTO {
  id: string;
  name: string;
  phone: string;
  email: string | null;
  defaultDeliveryLocation: string | null;
  preferredScentVibes: string[];
  preferredFamilies: string[];
  preferredOccasions: string[];
  preferredConcentration: string | null;
  budgetMax: number | null;
}
