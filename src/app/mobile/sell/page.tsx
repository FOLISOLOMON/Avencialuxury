"use client";

import React, { useState, useEffect, useMemo, useRef } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import {
  Search,
  Plus,
  Minus,
  CheckCircle2,
  UserPlus,
  X,
  CreditCard,
  Banknote,
  Smartphone,
  AlertCircle,
  Clock,
  Sparkles,
  Barcode,
  ArrowLeft,
  MessageCircle,
  Calendar,
  Tag,
  CloudOff,
} from "lucide-react";
import { Input } from "@/components/ui/Input";
import { Button } from "@/components/ui/Button";
import { useToast } from "@/components/ui/ToastProvider";
import { useMobileProducts, useMobileCustomers, useOnlineStatus } from "@/lib/mobile/hooks";
import { MobileProduct, MobileCustomer } from "@/lib/mobile/types";
import { InlineCustomerModal } from "@/components/mobile/InlineCustomerModal";
import { QuickSalesIntelligenceSheet } from "@/components/customer-intelligence/QuickSalesIntelligenceSheet";
import { putCachedCustomer } from "@/lib/mobile/db";
import { syncManager } from "@/lib/mobile/sync";
import { getSaleReceiptWhatsAppUrl } from "@/lib/mobile/whatsapp";
import {
  createDraftIdempotencyKey,
  canUserEditPriceOrDiscount,
  resolveAuthoritativeCartUnitPrice,
  resolveAuthoritativeDiscount,
  buildServerConfirmedSaleReceipt,
  ConfirmedSaleReceiptData,
} from "@/lib/mobile/draft-idempotency";

interface CartItem {
  product: MobileProduct;
  quantity: number;
  unitPrice: number;
}

function MobileSellContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const toast = useToast();

  const { products, loading: productsLoading } = useMobileProducts();
  const { customers, loading: customersLoading } = useMobileCustomers();
  const isOnline = useOnlineStatus();

  // Authenticated user role (defaults conservatively to WORKER until /api/auth/me confirms OWNER)
  const [userRole, setUserRole] = useState<string>("WORKER");
  const canEditPricing = canUserEditPriceOrDiscount(userRole);

  // Draft-scoped idempotency key retained across retries of the same cart transaction
  const [draftIdempotencyKey, setDraftIdempotencyKey] = useState<string>(() =>
    createDraftIdempotencyKey("sale")
  );
  const inFlightRef = useRef<boolean>(false);

  useEffect(() => {
    fetch("/api/auth/me")
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        const role = json?.user?.role || json?.data?.user?.role;
        if (role === "OWNER" || role === "WORKER") {
          setUserRole(role);
        }
      })
      .catch(() => {});
  }, []);

  // Search queries
  const [productSearch, setProductSearch] = useState("");
  const [showOutOfStock, setShowOutOfStock] = useState(false);
  const [customerSearch, setCustomerSearch] = useState("");

  // Sale states
  const [cart, setCart] = useState<CartItem[]>([]);
  const [selectedCustomer, setSelectedCustomer] = useState<MobileCustomer | null>(null);
  const [paymentMethod, setPaymentMethod] = useState<string>("CASH");
  const [paymentType, setPaymentType] = useState<"FULL" | "PARTIAL" | "CREDIT">("FULL");
  const [applyStoreCredit, setApplyStoreCredit] = useState(false);
  const [storeCreditInput, setStoreCreditInput] = useState("");
  const [amountPaidCustom, setAmountPaidCustom] = useState<string>("");
  const [discountCustom, setDiscountCustom] = useState<string>("");
  const [dueDate, setDueDate] = useState<string>("");
  const [noAgreedDueDate, setNoAgreedDueDate] = useState<boolean>(false);
  const [saleNotes, setSaleNotes] = useState<string>("");

  // Modals & UI states
  const [customerModalOpen, setCustomerModalOpen] = useState(false);
  const [customerDropdownOpen, setCustomerDropdownOpen] = useState(false);
  const [intelligenceOpen, setIntelligenceOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [saleSuccessData, setSaleSuccessData] = useState<ConfirmedSaleReceiptData | null>(null);

  const isOfflineUnsyncedCustomer = Boolean(selectedCustomer?.id?.startsWith("cust_off_"));
  const intelligenceUnavailableReason = !isOnline
    ? "Available when online"
    : isOfflineUnsyncedCustomer
    ? "Sync customer first to edit preferences"
    : null;

  // If URL has preselected product (?productId=xyz)
  useEffect(() => {
    const preselectedId = searchParams.get("productId");
    if (preselectedId && products.length > 0) {
      const match = products.find((p) => p.id === preselectedId);
      if (match) {
        setCart([{ product: match, quantity: 1, unitPrice: match.sellingPrice }]);
      }
    }
  }, [searchParams, products]);

  // Filtered products list for instant search (hides 0-stock closed-batch items by default)
  const filteredProducts = useMemo(() => {
    if (!productSearch.trim()) return [];
    const query = productSearch.toLowerCase();
    return products
      .filter(
        (p) =>
          (showOutOfStock || p.stockLevel > 0) &&
          (p.name.toLowerCase().includes(query) ||
            (p.brand && p.brand.toLowerCase().includes(query)) ||
            (p.barcode && p.barcode.toLowerCase().includes(query)) ||
            (p.genderCategory && p.genderCategory.toLowerCase().includes(query)))
      )
      .slice(0, 8); // Top 8 fast results
  }, [products, productSearch, showOutOfStock]);

  // Filtered customers list
  const filteredCustomers = useMemo(() => {
    if (!customerSearch.trim()) return customers.slice(0, 5);
    const query = customerSearch.toLowerCase();
    return customers
      .filter(
        (c) =>
          c.name.toLowerCase().includes(query) ||
          (c.phone && c.phone.includes(query))
      )
      .slice(0, 6);
  }, [customers, customerSearch]);

  // Cart operations
  const addToCart = (product: MobileProduct) => {
    const existingIndex = cart.findIndex((item) => item.product.id === product.id);
    if (existingIndex > -1) {
      const newCart = [...cart];
      newCart[existingIndex].quantity += 1;
      setCart(newCart);
    } else {
      setCart([...cart, { product, quantity: 1, unitPrice: product.sellingPrice }]);
    }
    setProductSearch("");
  };

  const updateQuantity = (productId: string, delta: number) => {
    setCart((prevCart) =>
      prevCart
        .map((item) => {
          if (item.product.id === productId) {
            const newQty = item.quantity + delta;
            return newQty > 0 ? { ...item, quantity: newQty } : null;
          }
          return item;
        })
        .filter(Boolean) as CartItem[]
    );
  };

  const updateUnitPrice = (productId: string, newPrice: number) => {
    if (!canEditPricing) return;
    setCart((prevCart) =>
      prevCart.map((item) =>
        item.product.id === productId
          ? {
              ...item,
              unitPrice: resolveAuthoritativeCartUnitPrice({
                requestedPrice: newPrice,
                configuredSellingPrice: item.product.sellingPrice,
                userRole,
              }),
            }
          : item
      )
    );
  };

  const removeFromCart = (productId: string) => {
    setCart((prev) => {
      const next = prev.filter((i) => i.product.id !== productId);
      if (next.length === 0) {
        setDraftIdempotencyKey(createDraftIdempotencyKey("sale"));
      }
      return next;
    });
  };

  // Calculations (Workers keep authoritative product sellingPrice, while both OWNER and WORKER can apply validated discounts)
  const subtotal = useMemo(() => {
    return cart.reduce((sum, item) => {
      const effectivePrice = resolveAuthoritativeCartUnitPrice({
        requestedPrice: item.unitPrice,
        configuredSellingPrice: item.product.sellingPrice,
        userRole,
      });
      return sum + item.quantity * effectivePrice;
    }, 0);
  }, [cart, userRole]);

  const discountVal = useMemo(() => {
    return resolveAuthoritativeDiscount({
      requestedDiscount: discountCustom,
      userRole,
    });
  }, [discountCustom, userRole]);

  const totalAmount = useMemo(() => {
    return Math.max(0, Math.round((subtotal - discountVal) * 100) / 100);
  }, [subtotal, discountVal]);

  const availableCustomerCredit = Number((selectedCustomer as any)?.customerCreditBalance || 0);
  const appliedStoreCredit = useMemo(() => {
    if (!applyStoreCredit || !selectedCustomer || availableCustomerCredit <= 0) return 0;
    const raw = parseFloat(storeCreditInput);
    const val = isNaN(raw) ? 0 : Math.max(0, raw);
    return Math.min(availableCustomerCredit, totalAmount, Math.round(val * 100) / 100);
  }, [applyStoreCredit, selectedCustomer, availableCustomerCredit, storeCreditInput, totalAmount]);

  const payableAfterCredit = Math.max(0, Math.round((totalAmount - appliedStoreCredit) * 100) / 100);

  const finalAmountPaid = useMemo(() => {
    if (paymentType === "FULL") return payableAfterCredit;
    if (paymentType === "CREDIT") return 0;
    const parsed = parseFloat(amountPaidCustom);
    return isNaN(parsed) ? 0 : Math.min(payableAfterCredit, Math.max(0, parsed));
  }, [paymentType, payableAfterCredit, amountPaidCustom]);

  const debtRemaining = Math.max(0, Math.round((payableAfterCredit - finalAmountPaid) * 100) / 100);

  const getQuickDueDate = (days: number): string => {
    const d = new Date();
    d.setDate(d.getDate() + days);
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
  };

  // Submit sale handler (Online-Authoritative with Persistent Draft Idempotency Key)
  const handleCompleteSale = async () => {
    if (inFlightRef.current || submitting) {
      return;
    }

    if (cart.length === 0) {
      toast.error("Select at least one perfume to sell", "Cart empty");
      return;
    }

    if (discountVal > subtotal) {
      toast.error("Discount cannot exceed the sale subtotal", "Invalid Discount");
      return;
    }

    if ((paymentType === "CREDIT" || (paymentType === "PARTIAL" && debtRemaining > 0)) && !selectedCustomer) {
      toast.error("Partial or credit payment requires selecting or adding a customer to record debt", "Customer required");
      return;
    }

    if ((paymentType === "CREDIT" || (paymentType === "PARTIAL" && debtRemaining > 0)) && !dueDate && !noAgreedDueDate) {
      toast.error("Please select a payment due date or choose 'No agreed payment date'", "Due Date Required");
      return;
    }

    if (!navigator.onLine) {
      toast.error(
        "Internet connection required. This sale draft and its idempotency key are preserved—tap Complete Sale again once connected.",
        "Offline — Server Confirmation Required"
      );
      return;
    }

    inFlightRef.current = true;
    setSubmitting(true);
    const activeIdempotencyKey = draftIdempotencyKey;

    const saleItemsPayload = cart.map((item) => ({
      productId: item.product.id,
      quantity: item.quantity,
      unitPrice: resolveAuthoritativeCartUnitPrice({
        requestedPrice: item.unitPrice,
        configuredSellingPrice: item.product.sellingPrice,
        userRole,
      }),
    }));

    try {
      // ONLINE-AUTHORITATIVE: Post to shared backend reusing the draft-scoped idempotency key
      const res = await fetch("/api/sales", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Offline-Idempotency-Key": activeIdempotencyKey,
          "X-Idempotency-Key": activeIdempotencyKey,
        },
        body: JSON.stringify({
          idempotencyKey: activeIdempotencyKey,
          customerId: selectedCustomer?.id || undefined,
          items: saleItemsPayload,
          paymentMethod,
          discount: discountVal,
          amountPaid: finalAmountPaid,
          storeCreditAmount: appliedStoreCredit > 0 ? appliedStoreCredit : undefined,
          dueDate: dueDate || undefined,
          notes: saleNotes.trim() || undefined,
          saleDate: new Date().toISOString(),
        }),
      });

      const json = await res.json();
      if (!res.ok || !json.success || !json.data) {
        throw new Error(json.error || "Server rejected sale transaction");
      }

      const confirmedReceipt = buildServerConfirmedSaleReceipt({
        serverSale: json.data,
        fallbackCart: cart,
        fallbackPaymentMethod: paymentMethod,
        fallbackCustomer: selectedCustomer,
      });

      // Immediately update customer cache with authoritative server debt & spend
      if (selectedCustomer) {
        await putCachedCustomer({
          ...selectedCustomer,
          totalDebt: (selectedCustomer.totalDebt || 0) + confirmedReceipt.balanceDue,
          totalSpent: (selectedCustomer.totalSpent || 0) + confirmedReceipt.total,
          lastPurchaseDate: new Date().toISOString(),
        });
      }

      setSaleSuccessData(confirmedReceipt);
      // Rotate draft idempotency key only after confirmed server completion
      setDraftIdempotencyKey(createDraftIdempotencyKey("sale"));

      // Trigger background sync to refresh caches
      syncManager.refreshCacheFromServer();

      // Instantly notify main OP and desktop dashboard
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("avencia:sync:sales"));
        window.dispatchEvent(new CustomEvent("avencia:sync:inventory"));
        window.dispatchEvent(new CustomEvent("avencia:sync:team"));
      }
    } catch (err: any) {
      // Retain draftIdempotencyKey so any retry after timeout or uncertain response reuses the exact same key
      toast.error(
        err.message || "Failed to commit sale. Your draft is preserved—check connection and tap Complete Sale to retry safely.",
        "Transaction Not Confirmed"
      );
    } finally {
      inFlightRef.current = false;
      setSubmitting(false);
    }
  };

  const handleResetForNextSale = () => {
    setCart([]);
    setSelectedCustomer(null);
    setPaymentMethod("CASH");
    setPaymentType("FULL");
    setAmountPaidCustom("");
    setDiscountCustom("");
    setDueDate("");
    setNoAgreedDueDate(false);
    setSaleNotes("");
    setSaleSuccessData(null);
    setProductSearch("");
    setDraftIdempotencyKey(createDraftIdempotencyKey("sale"));
  };

  const handleAbandonAndClearCart = () => {
    setCart([]);
    setDiscountCustom("");
    setAmountPaidCustom("");
    setDraftIdempotencyKey(createDraftIdempotencyKey("sale"));
  };

  // SUCCESS SCREEN (Uses strictly server-confirmed values)
  if (saleSuccessData) {
    return (
      <div className="space-y-6 pt-6 text-center">
        <div className="w-16 h-16 rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/30 flex items-center justify-center mx-auto animate-bounce">
          <CheckCircle2 className="w-10 h-10" />
        </div>

        <div className="space-y-1">
          <h2 className="text-xl font-bold text-foreground">Sale Completed!</h2>
          <p className="text-xs text-muted-foreground">
            {`Recorded on Avencia Server • Receipt #${saleSuccessData.receipt || "Done"}`}
          </p>
        </div>

        <div className="p-4 rounded-2xl bg-card border border-border max-w-xs mx-auto space-y-2 text-left">
          {saleSuccessData.discount > 0 && (
            <>
              <div className="flex justify-between text-xs text-muted-foreground">
                <span>Subtotal:</span>
                <span className="font-semibold text-foreground">GH₵{saleSuccessData.subtotal.toFixed(2)}</span>
              </div>
              <div className="flex justify-between text-xs text-emerald-400">
                <span>Discount:</span>
                <span className="font-bold">-GH₵{saleSuccessData.discount.toFixed(2)}</span>
              </div>
            </>
          )}
          <div className="flex justify-between text-xs text-muted-foreground">
            <span>Total Amount:</span>
            <span className="font-bold text-foreground">GH₵{saleSuccessData.total.toFixed(2)}</span>
          </div>
          <div className="flex justify-between text-xs text-muted-foreground">
            <span>Amount Paid:</span>
            <span className="font-semibold text-emerald-400">GH₵{saleSuccessData.amountPaid.toFixed(2)}</span>
          </div>
          {saleSuccessData.balanceDue > 0 && (
            <div className="flex justify-between text-xs text-destructive">
              <span>Balance Due:</span>
              <span className="font-bold">GH₵{saleSuccessData.balanceDue.toFixed(2)}</span>
            </div>
          )}
          <div className="flex justify-between text-xs text-muted-foreground">
            <span>Customer:</span>
            <span className="font-medium text-foreground">{saleSuccessData.customerName || selectedCustomer?.name || "Walk-in"}</span>
          </div>
          <div className="flex justify-between text-xs text-muted-foreground">
            <span>Payment:</span>
            <span className="font-medium text-foreground">
              {saleSuccessData.balanceDue === 0
                ? "Fully Paid"
                : saleSuccessData.amountPaid === 0
                ? "Credit / Unpaid"
                : `Partial (GH₵${saleSuccessData.amountPaid.toFixed(2)})`}
            </span>
          </div>
        </div>

        <div className="space-y-2 pt-2 max-w-xs mx-auto">
          <a
            href={getSaleReceiptWhatsAppUrl({
              receiptNo: saleSuccessData.receipt,
              customerName: saleSuccessData.customerName || selectedCustomer?.name,
              customerPhone: saleSuccessData.customerPhone ?? selectedCustomer?.phone,
              saleDate: new Date(),
              items: saleSuccessData.items.map((i) => ({
                name: i.name,
                quantity: i.quantity,
                unitPrice: i.unitPrice,
              })),
              discount: saleSuccessData.discount,
              totalAmount: saleSuccessData.total,
              amountPaid: saleSuccessData.amountPaid,
              balanceDue: saleSuccessData.balanceDue,
              paymentMethod: saleSuccessData.paymentMethod,
            })}
            target="_blank"
            rel="noopener noreferrer"
            className="w-full h-12 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-sm rounded-xl flex items-center justify-center gap-2 active:scale-95 transition-transform shadow-md"
          >
            <MessageCircle className="w-5 h-5" />
            Send Receipt on WhatsApp
          </a>

          <Button
            onClick={handleResetForNextSale}
            size="lg"
            variant="primary"
            className="w-full"
          >
            Start Next Sale
          </Button>

          <Button
            variant="outline"
            size="md"
            onClick={() => router.push("/mobile/sales")}
            className="w-full"
          >
            View Sales History
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4 pb-28">
      {/* 1. Header with Back Button */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Link
            href="/mobile"
            className="p-1.5 -ml-1.5 rounded-xl hover:bg-muted text-muted-foreground hover:text-foreground transition-colors active:scale-95"
            aria-label="Back to store"
          >
            <ArrowLeft className="w-5 h-5" />
          </Link>
          <div>
            <h1 className="text-lg font-bold text-foreground tracking-tight">New Sale</h1>
            <p className="text-xs text-muted-foreground">Fast field checkout</p>
          </div>
        </div>

        {cart.length > 0 && (
          <button
            type="button"
            onClick={handleAbandonAndClearCart}
            className="text-xs font-semibold text-muted-foreground hover:text-destructive active:scale-95 px-2 py-1 rounded-lg"
          >
            Clear cart
          </button>
        )}
      </div>

      {/* Online-Authoritative Connection Banner when Offline */}
      {!isOnline && (
        <div className="p-3 rounded-2xl bg-warning/10 border border-warning/30 text-warning text-xs flex items-start gap-2.5">
          <CloudOff className="w-4 h-4 shrink-0 mt-0.5" />
          <div className="space-y-0.5">
            <p className="font-bold text-foreground">No Internet Connection — Draft Preserved</p>
            <p className="text-[11px] text-muted-foreground">
              Sales must reach the Avencia server to verify live batch stock and confirm pricing. Your current cart and idempotency token are preserved—tap Complete Sale as soon as connection returns.
            </p>
          </div>
        </div>
      )}

      {/* 2. PRODUCT SEARCH & SELECTION */}
      <div className="space-y-2">
        <div className="relative">
          <Search className="w-4 h-4 absolute left-3 top-3 text-muted-foreground" />
          <Input
            value={productSearch}
            onChange={(e) => setProductSearch(e.target.value)}
            placeholder="Search perfume name, brand..."
            className="pl-9 pr-8 text-sm h-11 rounded-xl bg-card border-border"
          />
          {productSearch && (
            <button
              onClick={() => setProductSearch("")}
              className="absolute right-3 top-3 text-muted-foreground hover:text-foreground"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
        {products.some((p) => p.stockLevel <= 0) && (
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => setShowOutOfStock((v) => !v)}
              className="text-[11px] font-medium text-muted-foreground hover:text-foreground transition-colors"
            >
              {showOutOfStock ? "Hide out of stock" : "Include out of stock"}
            </button>
          </div>
        )}

        {/* Live Search Results Dropdown */}
        {filteredProducts.length > 0 && (
          <div className="p-1 rounded-xl bg-card border border-border shadow-xl space-y-1 max-h-60 overflow-y-auto z-20">
            {filteredProducts.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => addToCart(p)}
                className="w-full p-2.5 rounded-lg hover:bg-muted text-left flex items-center justify-between active:scale-[0.99] transition-all"
              >
                <div>
                  <p className="text-xs font-bold text-foreground">{p.name}</p>
                  <p className="text-[11px] text-muted-foreground">
                    {p.volumeMl ? `${p.volumeMl}ml • ` : ""}
                    {p.genderCategory || "Fragrance"}
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-xs font-bold text-primary">GH₵{p.sellingPrice.toFixed(2)}</p>
                  <span
                    className={`text-[10px] px-1.5 py-0.2 rounded font-semibold ${
                      p.stockLevel <= 0
                        ? "bg-destructive/10 text-destructive"
                        : p.stockLevel <= (p.lowStockAlert || 5)
                        ? "bg-warning/10 text-warning"
                        : "bg-success/10 text-success"
                    }`}
                  >
                    {p.stockLevel <= 0 ? "Out of stock" : `${p.stockLevel} in stock`}
                  </span>
                </div>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* 3. CART ITEMS LIST */}
      {cart.length > 0 ? (
        <div className="space-y-2">
          <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
            Selected Perfume ({cart.length})
          </p>

          <div className="space-y-2">
            {cart.map((item) => (
              <div
                key={item.product.id}
                className="p-3 rounded-xl bg-card border border-border flex items-center justify-between"
              >
                <div className="flex-1 min-w-0 pr-2">
                  <p className="text-xs font-bold text-foreground truncate">{item.product.name}</p>
                  <div className="flex items-center gap-1.5 mt-0.5">
                    <span className="text-[11px] text-muted-foreground">Price:</span>
                    {canEditPricing ? (
                      <input
                        type="number"
                        step="any"
                        min="0"
                        value={item.unitPrice}
                        onChange={(e) => updateUnitPrice(item.product.id, parseFloat(e.target.value) || 0)}
                        className="w-20 px-1 py-0.5 text-xs font-semibold bg-muted/50 rounded border border-border text-foreground"
                      />
                    ) : (
                      <span className="text-xs font-semibold text-foreground">
                        GH₵{item.product.sellingPrice.toFixed(2)}
                      </span>
                    )}
                  </div>
                </div>

                {/* Quantity Controls */}
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    aria-label={`Decrease ${item.product.name} quantity`}
                    onClick={() => updateQuantity(item.product.id, -1)}
                    className="w-10 h-10 rounded-lg bg-muted flex items-center justify-center text-foreground active:scale-90"
                  >
                    <Minus className="w-4 h-4" />
                  </button>

                  <span className="text-xs font-semibold w-5 text-center tabular-nums">{item.quantity}</span>

                  <button
                    type="button"
                    aria-label={`Increase ${item.product.name} quantity`}
                    onClick={() => updateQuantity(item.product.id, 1)}
                    className="w-10 h-10 rounded-lg bg-primary/20 text-primary flex items-center justify-center active:scale-90"
                  >
                    <Plus className="w-4 h-4" />
                  </button>

                  <button
                    type="button"
                    onClick={() => removeFromCart(item.product.id)}
                    className="w-9 h-10 ml-2 rounded-lg text-muted-foreground hover:text-destructive hover:bg-destructive/10 flex items-center justify-center"
                    aria-label={`Remove ${item.product.name}`}
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className="p-4 rounded-xl border border-dashed border-border text-center text-xs text-muted-foreground">
          Type perfume name above to add to this sale
        </div>
      )}

      {/* 3.1 SALES DISCOUNT (Available to both OWNER and WORKER with subtotal cap) */}
      {cart.length > 0 && (
        <div className="p-3.5 rounded-2xl bg-card border border-border shadow-xs space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-foreground flex items-center gap-1.5">
              <Tag className="w-3.5 h-3.5 text-primary" />
              Sales Discount (GH₵)
            </span>
            {discountVal > 0 && (
              <span className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded-md border border-emerald-500/20">
                -GH₵{discountVal.toFixed(2)} off
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-semibold text-muted-foreground">
                GH₵
              </span>
              <Input
                type="number"
                min="0"
                step="0.01"
                value={discountCustom}
                onChange={(e) => setDiscountCustom(e.target.value)}
                placeholder="0.00"
                className="pl-10 text-xs h-10 rounded-xl bg-muted/40 font-semibold"
              />
            </div>
            {discountVal > 0 && (
              <button
                type="button"
                onClick={() => setDiscountCustom("")}
                className="h-10 px-3 rounded-xl bg-muted text-xs font-medium text-muted-foreground hover:text-foreground active:scale-95 transition-all"
              >
                Clear
              </button>
            )}
          </div>

          {discountVal > subtotal && (
            <p className="text-[11px] text-destructive font-semibold flex items-center gap-1">
              <AlertCircle className="w-3.5 h-3.5" />
              Discount cannot exceed subtotal (GH₵{subtotal.toFixed(2)})
            </p>
          )}
        </div>
      )}

      {/* 4. CUSTOMER SELECTION & INLINE CREATION */}
      <div className="space-y-2 pt-1">
        <div className="flex items-center justify-between">
          <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Customer</p>
          <button
            type="button"
            onClick={() => setCustomerModalOpen(true)}
            className="text-xs font-bold text-primary hover:underline flex items-center gap-1 active:scale-95"
          >
            <UserPlus className="w-3.5 h-3.5" />
            + Add New Customer
          </button>
        </div>

        {selectedCustomer ? (
          <div className="p-3 rounded-xl bg-card border border-primary/30 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-xs font-bold text-foreground truncate">{selectedCustomer.name}</p>
                <p className="text-[11px] text-muted-foreground">{selectedCustomer.phone || "No phone"}</p>
                {selectedCustomer.totalDebt && selectedCustomer.totalDebt > 0 ? (
                  <p className="text-[10px] text-destructive font-semibold mt-0.5">
                    Owes GH₵{selectedCustomer.totalDebt.toFixed(2)}
                  </p>
                ) : null}
              </div>
              <button
                type="button"
                onClick={() => {
                  setIntelligenceOpen(false);
                  setSelectedCustomer(null);
                }}
                className="text-xs text-muted-foreground hover:text-destructive px-2 py-1 rounded hover:bg-muted shrink-0"
              >
                Change
              </button>
            </div>
            <div className="pt-2 border-t border-border/60 flex items-center justify-between gap-2 flex-wrap">
              <button
                type="button"
                disabled={Boolean(intelligenceUnavailableReason)}
                onClick={() => setIntelligenceOpen(true)}
                className={`inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1.5 rounded-lg border transition-colors ${
                  intelligenceUnavailableReason
                    ? "border-border bg-muted/40 text-muted-foreground cursor-not-allowed opacity-70"
                    : "border-primary/30 bg-primary/10 text-primary hover:bg-primary/15 cursor-pointer"
                }`}
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Preferences / Request</span>
              </button>
              {intelligenceUnavailableReason && (
                <span className="text-[11px] text-muted-foreground">
                  {intelligenceUnavailableReason}
                </span>
              )}
            </div>
          </div>
        ) : (
          <div className="relative">
            <Input
              value={customerSearch}
              onFocus={() => setCustomerDropdownOpen(true)}
              onChange={(e) => {
                setCustomerSearch(e.target.value);
                setCustomerDropdownOpen(true);
              }}
              placeholder="Search customer or select below..."
              className="text-xs h-10 rounded-xl bg-card"
            />

            {customerDropdownOpen && (
              <div className="mt-1 p-1 rounded-xl bg-card border border-border shadow-xl space-y-1 max-h-48 overflow-y-auto z-20">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedCustomer(null);
                    setCustomerDropdownOpen(false);
                    setCustomerSearch("");
                  }}
                  className="w-full p-2 rounded-lg hover:bg-muted text-left text-xs text-muted-foreground font-medium"
                >
                  Walk-in (Anonymous)
                </button>

                {filteredCustomers.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => {
                      setSelectedCustomer(c);
                      setCustomerDropdownOpen(false);
                      setCustomerSearch("");
                    }}
                    className="w-full p-2 rounded-lg hover:bg-muted text-left flex items-center justify-between text-xs"
                  >
                    <div>
                      <p className="font-bold text-foreground">{c.name}</p>
                      <p className="text-[11px] text-muted-foreground">{c.phone || "No phone"}</p>
                    </div>
                    {c.totalDebt && c.totalDebt > 0 ? (
                      <span className="text-[10px] font-bold text-destructive">
                        Debt: GH₵{c.totalDebt.toFixed(2)}
                      </span>
                    ) : null}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* 5. PAYMENT METHOD & STATUS */}
      <div className="space-y-2 pt-1">
        <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Payment Status</p>
        <div className="grid grid-cols-3 gap-1.5">
          <button
            type="button"
            onClick={() => setPaymentType("FULL")}
            className={`py-2 px-1 text-center rounded-xl text-xs font-bold border transition-all active:scale-95 ${
              paymentType === "FULL"
                ? "bg-primary text-primary-foreground border-primary"
                : "bg-card border-border text-muted-foreground"
            }`}
          >
            Fully Paid
          </button>

          <button
            type="button"
            onClick={() => setPaymentType("PARTIAL")}
            className={`py-2 px-1 text-center rounded-xl text-xs font-bold border transition-all active:scale-95 ${
              paymentType === "PARTIAL"
                ? "bg-warning text-warning-foreground border-warning"
                : "bg-card border-border text-muted-foreground"
            }`}
          >
            Partial Pay
          </button>

          <button
            type="button"
            onClick={() => setPaymentType("CREDIT")}
            className={`py-2 px-1 text-center rounded-xl text-xs font-bold border transition-all active:scale-95 ${
              paymentType === "CREDIT"
                ? "bg-destructive text-destructive-foreground border-destructive"
                : "bg-card border-border text-muted-foreground"
            }`}
          >
            Credit / Debt
          </button>
        </div>

        {/* Store Credit Redemption (if selected customer has available credit) */}
        {selectedCustomer && !isOfflineUnsyncedCustomer && availableCustomerCredit > 0 && (
          <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label className="flex items-center gap-2 text-xs font-bold text-foreground cursor-pointer">
                <input
                  type="checkbox"
                  checked={applyStoreCredit}
                  onChange={(e) => {
                    const next = e.target.checked;
                    setApplyStoreCredit(next);
                    setStoreCreditInput(
                      next ? Math.min(availableCustomerCredit, totalAmount).toFixed(2) : ""
                    );
                  }}
                  className="h-4 w-4 rounded border-border"
                />
                <span>Apply Store Credit</span>
              </label>
              <span className="text-[11px] font-semibold text-emerald-700">
                Avail: GH₵{availableCustomerCredit.toFixed(2)}
              </span>
            </div>
            {applyStoreCredit && (
              <div className="space-y-1">
                <Input
                  type="number"
                  step="0.01"
                  value={storeCreditInput}
                  onChange={(e) => setStoreCreditInput(e.target.value)}
                  placeholder="0.00"
                  className="text-sm font-bold"
                />
                <p className="text-[11px] font-semibold text-foreground">
                  Cash/MoMo Payable: GH₵{payableAfterCredit.toFixed(2)}
                </p>
              </div>
            )}
          </div>
        )}

        {/* If Partial Payment: Enter Amount Paid */}
        {paymentType === "PARTIAL" && (
          <div className="p-3 rounded-xl bg-card border border-warning/35 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-foreground">Amount Paid Now:</span>
              <span className="text-muted-foreground font-semibold">Total: GH₵{totalAmount.toFixed(2)}</span>
            </div>
            <Input
              type="number"
              value={amountPaidCustom}
              onChange={(e) => setAmountPaidCustom(e.target.value)}
              placeholder="e.g. 100"
              className="text-sm font-bold"
            />
            {debtRemaining > 0 && (
              <p className="text-xs text-destructive font-medium">
                Customer debt balance will be: GH₵{debtRemaining.toFixed(2)}
              </p>
            )}
          </div>
        )}

        {/* If Debt / Credit: Payment Due Date Picker */}
        {(paymentType === "CREDIT" || (paymentType === "PARTIAL" && debtRemaining > 0)) && (
          <div className="p-3.5 rounded-xl bg-card border border-border space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs font-bold text-foreground flex items-center gap-1.5">
                  <Calendar className="w-3.5 h-3.5 text-primary" />
                  Payment Due Date
                </p>
                <p className="text-[11px] text-muted-foreground mt-0.5">
                  When is the customer expected to pay?
                </p>
              </div>
              {dueDate && (
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-primary/10 text-primary">
                  {new Date(dueDate).toLocaleDateString(undefined, { month: "short", day: "numeric" })}
                </span>
              )}
            </div>

            {!noAgreedDueDate && (
              <div className="space-y-2">
                {/* Quick Date Presets */}
                <div className="grid grid-cols-4 gap-1.5">
                  {[
                    { label: "In 3d", days: 3 },
                    { label: "In 7d", days: 7 },
                    { label: "In 14d", days: 14 },
                    { label: "In 30d", days: 30 },
                  ].map((preset) => {
                    const target = getQuickDueDate(preset.days);
                    const isSelected = dueDate === target;
                    return (
                      <Button
                        key={preset.days}
                        type="button"
                        size="sm"
                        variant={isSelected ? "primary" : "secondary"}
                        onClick={() => {
                          setDueDate(target);
                          setNoAgreedDueDate(false);
                        }}
                      >
                        {preset.label}
                      </Button>
                    );
                  })}
                </div>

                <Input
                  type="date"
                  value={dueDate}
                  onChange={(e) => {
                    setDueDate(e.target.value);
                    setNoAgreedDueDate(false);
                  }}
                  min={new Date().toISOString().split("T")[0]}
                  className="text-xs h-10 rounded-xl bg-card"
                />
              </div>
            )}

            <label className="flex items-center gap-2 cursor-pointer text-[11px] text-muted-foreground hover:text-foreground pt-1 border-t border-border/60">
              <input
                type="checkbox"
                checked={noAgreedDueDate}
                onChange={(e) => {
                  setNoAgreedDueDate(e.target.checked);
                  if (e.target.checked) setDueDate("");
                }}
                className="rounded border-border text-primary focus:ring-primary w-3.5 h-3.5"
              />
              <span>No agreed payment date (skip reminders)</span>
            </label>
          </div>
        )}

        {/* Payment Channels (Cash, MoMo, Bank) */}
        {paymentType !== "CREDIT" && (
          <div className="grid grid-cols-3 gap-2 pt-1">
            <button
              type="button"
              onClick={() => setPaymentMethod("CASH")}
              className={`py-2 text-xs font-semibold rounded-xl border flex items-center justify-center gap-1.5 transition-all ${
                paymentMethod === "CASH"
                  ? "bg-muted text-foreground border-primary"
                  : "bg-card/50 text-muted-foreground border-border"
              }`}
            >
              <Banknote className="w-3.5 h-3.5" /> Cash
            </button>

            <button
              type="button"
              onClick={() => setPaymentMethod("MOMO")}
              className={`py-2 text-xs font-semibold rounded-xl border flex items-center justify-center gap-1.5 transition-all ${
                paymentMethod === "MOMO"
                  ? "bg-muted text-foreground border-primary"
                  : "bg-card/50 text-muted-foreground border-border"
              }`}
            >
              <Smartphone className="w-3.5 h-3.5" /> MoMo
            </button>

            <button
              type="button"
              onClick={() => setPaymentMethod("BANK")}
              className={`py-2 text-xs font-semibold rounded-xl border flex items-center justify-center gap-1.5 transition-all ${
                paymentMethod === "BANK"
                  ? "bg-muted text-foreground border-primary"
                  : "bg-card/50 text-muted-foreground border-border"
              }`}
            >
              <CreditCard className="w-3.5 h-3.5" /> Bank/POS
            </button>
          </div>
        )}
      </div>

      {/* FIXED BOTTOM ACTION: COMPLETE SALE */}
      <div className="fixed bottom-0 left-0 right-0 p-3.5 bg-card/95 backdrop-blur-xl border-t border-border z-40 max-w-md mx-auto pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-[0_-8px_30px_rgba(0,0,0,0.15)]">
        <Button
          onClick={handleCompleteSale}
          disabled={cart.length === 0 || submitting || discountVal > subtotal}
          size="lg"
          variant="primary"
          className="w-full h-12 flex items-center justify-between px-5 font-bold shadow-lg shadow-primary/25 rounded-xl"
        >
          <span className="tracking-wide uppercase">{submitting ? "Recording..." : "Complete Sale"}</span>
          <div className="flex items-center gap-2">
            {discountVal > 0 && (
              <span className="text-xs line-through opacity-70 font-normal">
                GH₵{subtotal.toFixed(2)}
              </span>
            )}
            <span className="text-base font-semibold tracking-tight">GH₵{totalAmount.toFixed(2)}</span>
          </div>
        </Button>
      </div>

      {/* Modal: Inline Add Customer */}
      <InlineCustomerModal
        isOpen={customerModalOpen}
        onClose={() => setCustomerModalOpen(false)}
        existingCustomers={customers}
        onCustomerCreated={(newCust) => {
          setSelectedCustomer(newCust);
        }}
      />

      {/* Modal: Shared Quick Customer Intelligence */}
      <QuickSalesIntelligenceSheet
        isOpen={intelligenceOpen && Boolean(selectedCustomer) && !intelligenceUnavailableReason}
        onClose={() => setIntelligenceOpen(false)}
        customerId={selectedCustomer?.id ?? null}
        customerName={selectedCustomer?.name ?? null}
        customerPhone={selectedCustomer?.phone ?? null}
        userRole={userRole}
      />
    </div>
  );
}

export default function MobileSellPage() {
  return (
    <React.Suspense fallback={<div className="p-8 text-center text-xs text-muted-foreground">Loading checkout...</div>}>
      <MobileSellContent />
    </React.Suspense>
  );
}
