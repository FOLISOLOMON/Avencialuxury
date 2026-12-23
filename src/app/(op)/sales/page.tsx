"use client";

import { useState, useEffect, useMemo } from "react";
import dynamic from "next/dynamic";
import { formatCurrency } from "@/lib/utils";
import { normalizeBarcode } from "@/lib/barcode/decoder";
import { voidSaleAction } from "@/lib/actions/sale-actions";
import { ReceiptModal } from "@/components/sales/ReceiptModal";
import {
  Button,
  IconButton,
  Input,
  Select,
  Textarea,
  SearchField,
  Sheet,
  Card,
  Badge,
  Money,
  ConfirmDialog,
  FilterChips,
  Pagination,
  usePagination,
  useToast,
} from "@/components/ui";
import {
  ShoppingBag,
  Plus,
  Minus,
  Trash2,
  Camera,
  Barcode,
  CreditCard,
  Banknote,
  Receipt,
  RotateCcw,
  User,
  CheckCircle2,
  AlertTriangle,
  History,
  Store,
  ArrowRight,
  Printer,
  Share2,
  Calendar,
  DollarSign,
  TrendingUp,
  X,
  Search,
  Sparkles,
  AlertOctagon,
  MessageSquare,
} from "lucide-react";
import { CancellationQueueCard } from "@/components/sales/CancellationQueueCard";
import { QuickSalesIntelligenceSheet } from "@/components/customer-intelligence/QuickSalesIntelligenceSheet";

const CameraScanner = dynamic(() => import("@/components/scanner/CameraScanner"), { ssr: false });

interface Product {
  id: string;
  name: string;
  barcode?: string | null;
  sku?: string | null;
  category?: string | null;
  sellingPriceNum: number;
  remainingStock: number;
}

interface Customer {
  id: string;
  name: string;
  phone?: string | null;
  customerCreditBalance?: number;
}

interface SaleItem {
  id: string;
  productId?: string;
  quantity: number;
  unitPrice: number;
  unitCost: number;
  revenue: number;
  cost: number;
  profit: number;
  product: { name: string; sku: string | null };
  batch: { reference: string };
}

interface SaleRefundItemSummary {
  id: string;
  saleItemId: string;
  quantity: number;
  refundAmount: number;
  returnCondition: string;
  restockedQuantity: number;
  reversedCogs: number;
}

interface SaleRefundSummary {
  id: string;
  refundDate?: string;
  refundMethod: string;
  refundAmount: number;
  cashRefunded: number;
  creditApplied: number;
  returnedCogs: number;
  reason?: string | null;
  notes?: string | null;
  items?: SaleRefundItemSummary[];
}

interface Sale {
  id: string;
  saleDate: string;
  dueDate?: string | null;
  subtotal: number;
  discount: number;
  totalAmount: number;
  totalCost: number;
  grossProfit: number;
  amountPaid: number;
  balanceDue: number;
  paymentStatus: string;
  paymentMethod: string;
  status: string;
  notes: string | null;
  customerId?: string | null;
  customer: { id?: string; name: string; phone?: string | null } | null;
  cancellationRequest?: {
    id: string;
    status: string;
    reason: string;
    requester?: { name: string; email: string };
  } | null;
  saleItems: SaleItem[];
  refunds?: SaleRefundSummary[];
}

interface SalesSummary {
  totalTransactions: number;
  totalItemsSold: number;
  totalSalesRevenue: number;
  totalAmountCollected: number;
  legacyUnrecordedUpfront?: number;
  totalOutstanding: number;
  totalCostOfGoods: number;
  totalGrossProfit: number;
  totalExpenses: number;
  netProfit: number;
  averageOrderValue: number;
  profitMargin: number;
}

interface CartItem {
  productId: string;
  product: Product;
  quantity: number;
  unitPrice: number;
}

export default function SalesPage() {
  const toast = useToast();
  // Navigation / View Tabs
  const [activeTab, setActiveTab] = useState<"pos" | "history" | "cancellations">("pos");

  // Read URL query parameter for tab selection (e.g. from notification clicks)
  useEffect(() => {
    if (typeof window !== "undefined") {
      const p = new URLSearchParams(window.location.search).get("tab");
      if (p === "cancellations" || p === "history" || p === "pos") {
        setActiveTab(p as any);
      }
    }
  }, []);

  // Core Data
  const [sales, setSales] = useState<Sale[]>([]);
  const [pendingCancellationRequests, setPendingCancellationRequests] = useState<any[]>([]);

  const pendingCancellationsCount = pendingCancellationRequests.length;
  const [products, setProducts] = useState<Product[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [summary, setSummary] = useState<SalesSummary>({
    totalTransactions: 0,
    totalItemsSold: 0,
    totalSalesRevenue: 0,
    totalAmountCollected: 0,
    legacyUnrecordedUpfront: 0,
    totalOutstanding: 0,
    totalCostOfGoods: 0,
    totalGrossProfit: 0,
    totalExpenses: 0,
    netProfit: 0,
    averageOrderValue: 0,
    profitMargin: 0,
  });

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // POS State
  const [productSearch, setProductSearch] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("ALL");
  const [showOutOfStock, setShowOutOfStock] = useState(false);
  const [cart, setCart] = useState<CartItem[]>([]);
  const [showCheckoutSheet, setShowCheckoutSheet] = useState(false);
  const [showCameraScanner, setShowCameraScanner] = useState(false);
  const [manualBarcode, setManualBarcode] = useState("");
  const [scanNotice, setScanNotice] = useState<string | null>(null);

  // Checkout Form State
  const [selectedCustomerId, setSelectedCustomerId] = useState("");
  const [applyStoreCredit, setApplyStoreCredit] = useState(false);
  const [storeCreditInput, setStoreCreditInput] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("CASH");
  const [discount, setDiscount] = useState("0");
  const [isPartialCredit, setIsPartialCredit] = useState(false);
  const [amountPaid, setAmountPaid] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [noAgreedDueDate, setNoAgreedDueDate] = useState(false);
  const [notes, setNotes] = useState("");
  const [submittingSale, setSubmittingSale] = useState(false);
  const [saleError, setSaleError] = useState<string | null>(null);

  // Edit Due Date Modal State
  const [editDueDateSale, setEditDueDateSale] = useState<Sale | null>(null);
  const [newDueDate, setNewDueDate] = useState("");
  const [editDueDateSubmitting, setEditDueDateSubmitting] = useState(false);
  const [editDueDateError, setEditDueDateError] = useState<string | null>(null);

  // Modals & Sheets
  const [receiptSale, setReceiptSale] = useState<Sale | null>(null);
  const [selectedSaleDetail, setSelectedSaleDetail] = useState<Sale | null>(null);
  const [intelligenceOpen, setIntelligenceOpen] = useState(false);

  const selectedCustomerObj = useMemo(
    () => customers.find((c) => c.id === selectedCustomerId) || null,
    [customers, selectedCustomerId]
  );

  // Record Debt Payment State
  const [debtSale, setDebtSale] = useState<Sale | null>(null);
  const [debtAmount, setDebtAmount] = useState("");
  const [debtMethod, setDebtMethod] = useState("CASH");
  const [debtNotes, setDebtNotes] = useState("");
  const [debtSubmitting, setDebtSubmitting] = useState(false);
  const [debtError, setDebtError] = useState<string | null>(null);

  // Void Sale State
  const [voidSaleTarget, setVoidSaleTarget] = useState<Sale | null>(null);
  const [voidReason, setVoidReason] = useState("Customer Return");
  const [voidSubmitting, setVoidSubmitting] = useState(false);

  // Record Refund State
  const [refundTargetSale, setRefundTargetSale] = useState<Sale | null>(null);
  const [refundQuantities, setRefundQuantities] = useState<Record<string, number>>({});
  const [refundCondition, setRefundCondition] = useState<"RESALABLE" | "DAMAGED" | "NO_RETURN">("RESALABLE");
  const [refundMethod, setRefundMethod] = useState<"CASH" | "MOBILE_MONEY" | "BANK_TRANSFER" | "CUSTOMER_CREDIT">("CASH");
  const [refundReason, setRefundReason] = useState("");
  const [refundSubmitting, setRefundSubmitting] = useState(false);
  const [refundError, setRefundError] = useState<string | null>(null);

  // History Filter State
  const [historySearch, setHistorySearch] = useState("");
  const [historyRange, setHistoryRange] = useState("ALL");
  const [historyPaymentStatus, setHistoryPaymentStatus] = useState("ALL");

  // Fetch initial data
  const fetchData = async () => {
    setLoading(true);
    setError(null);
    try {
      const q = new URLSearchParams();
      if (historyRange !== "ALL") q.set("quickRange", historyRange);
      if (historyPaymentStatus !== "ALL") q.set("paymentStatus", historyPaymentStatus);
      if (historySearch.trim()) q.set("search", historySearch.trim());

      const [salesRes, prodRes, custRes, cancelRes] = await Promise.all([
        fetch(`/api/sales?${q.toString()}`),
        fetch("/api/products"),
        fetch("/api/customers"),
        fetch("/api/sales/cancellations?status=PENDING"),
      ]);

      const [salesJson, prodJson, custJson, cancelJson] = await Promise.all([
        salesRes.json(),
        prodRes.json(),
        custRes.json(),
        cancelRes.json().catch(() => ({ success: false })),
      ]);

      if (salesJson.success) {
        setSales(salesJson.data || []);
        if (salesJson.summary) setSummary(salesJson.summary);
      }
      if (prodJson.success) setProducts(prodJson.data || []);
      if (custJson.success) setCustomers(custJson.data || []);
      if (cancelJson && cancelJson.success && Array.isArray(cancelJson.data)) {
        setPendingCancellationRequests(cancelJson.data);
      }
    } catch (err: any) {
      setError(err.message || "Failed to load sales data");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, [historyRange, historyPaymentStatus, historySearch]);

  // Listen to Global "Add Sale" Header Event
  useEffect(() => {
    const handler = () => {
      setActiveTab("pos");
    };
    window.addEventListener("avencia:open-add-sale", handler);
    return () => window.removeEventListener("avencia:open-add-sale", handler);
  }, []);

  // Real-time synchronization: instantly refresh data when sales, cancellations, or products update
  useEffect(() => {
    const handleSync = () => {
      fetchData();
    };
    window.addEventListener("avencia:sync:sales", handleSync);
    window.addEventListener("avencia:sync:cancellations", handleSync);
    window.addEventListener("avencia:sync:products", handleSync);
    return () => {
      window.removeEventListener("avencia:sync:sales", handleSync);
      window.removeEventListener("avencia:sync:cancellations", handleSync);
      window.removeEventListener("avencia:sync:products", handleSync);
    };
  }, []);

  // Filter products for POS (hide 0-stock / closed-batch items by default unless toggled)
  const visiblePosBaseProducts = useMemo(
    () => (showOutOfStock ? products : products.filter((p) => p.remainingStock > 0)),
    [products, showOutOfStock]
  );

  const outOfStockHiddenCount = useMemo(
    () => products.filter((p) => p.remainingStock <= 0).length,
    [products]
  );

  const categories = useMemo(() => {
    const set = new Set<string>();
    visiblePosBaseProducts.forEach((p) => {
      if (p.category) set.add(p.category);
    });
    return ["ALL", ...Array.from(set)];
  }, [visiblePosBaseProducts]);

  const filteredProducts = useMemo(() => {
    return visiblePosBaseProducts.filter((p) => {
      const matchesCat = selectedCategory === "ALL" || p.category === selectedCategory;
      const term = productSearch.toLowerCase().trim();
      const matchesSearch =
        !term ||
        p.name.toLowerCase().includes(term) ||
        (p.sku && p.sku.toLowerCase().includes(term)) ||
        (p.barcode && p.barcode.toLowerCase().includes(term));
      return matchesCat && matchesSearch;
    });
  }, [visiblePosBaseProducts, selectedCategory, productSearch]);

  const posProductsPg = usePagination(filteredProducts, 12);
  const salesPg = usePagination(sales, 12);

  // Cart operations
  const addToCart = (product: Product) => {
    setCart((prev) => {
      const existing = prev.find((item) => item.productId === product.id);
      if (existing) {
        if (existing.quantity >= product.remainingStock) return prev;
        return prev.map((item) =>
          item.productId === product.id ? { ...item, quantity: item.quantity + 1 } : item
        );
      }
      if (product.remainingStock <= 0) return prev;
      return [
        ...prev,
        {
          productId: product.id,
          product,
          quantity: 1,
          unitPrice: product.sellingPriceNum,
        },
      ];
    });
  };

  const updateCartQty = (productId: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((item) => {
          if (item.productId === productId) {
            const newQty = item.quantity + delta;
            if (newQty <= 0) return null;
            if (newQty > item.product.remainingStock) return item;
            return { ...item, quantity: newQty };
          }
          return item;
        })
        .filter(Boolean) as CartItem[]
    );
  };

  const removeFromCart = (productId: string) => {
    setCart((prev) => prev.filter((item) => item.productId !== productId));
  };

  const clearCart = () => {
    setCart([]);
  };

  // Barcode Scanning Handler
  const handleBarcodeScanned = async (rawCode: string) => {
    const code = normalizeBarcode(rawCode);
    if (!code) return;
    setScanNotice(null);

    let matched = products.find(
      (p) =>
        (p.barcode && normalizeBarcode(p.barcode) === code) ||
        (p.sku && p.sku.toLowerCase() === code.toLowerCase()) ||
        p.name.toLowerCase() === code.toLowerCase()
    );

    if (!matched) {
      try {
        const res = await fetch(`/api/products/barcode?code=${encodeURIComponent(code)}`);
        const json = await res.json();
        if (json.success && json.data) {
          matched = json.data;
        }
      } catch (err) {}
    }

    if (matched) {
      if (matched.remainingStock <= 0) {
        setScanNotice(`"${matched.name}" is out of stock (no active batch inventory).`);
        setManualBarcode("");
        setShowCameraScanner(false);
        setTimeout(() => setScanNotice(null), 4000);
        return;
      }
      addToCart(matched);
      setScanNotice(`Added: ${matched.name}`);
      setManualBarcode("");
      setShowCameraScanner(false);
      setTimeout(() => setScanNotice(null), 3000);
    } else {
      setScanNotice(`Barcode (${code}) not recognized.`);
      setTimeout(() => setScanNotice(null), 4000);
    }
  };

  // Cart calculations
  const cartSubtotal = cart.reduce((sum, item) => sum + item.quantity * item.unitPrice, 0);
  const discountVal = Math.max(0, parseFloat(discount) || 0);
  const cartTotal = Math.max(0, cartSubtotal - discountVal);
  const selectedCustomerAvailableCredit = selectedCustomerId
    ? Math.max(0, Number(customers.find((c) => c.id === selectedCustomerId)?.customerCreditBalance || 0))
    : 0;
  const effectiveCreditApplied =
    applyStoreCredit && selectedCustomerAvailableCredit > 0
      ? Math.min(
          selectedCustomerAvailableCredit,
          cartTotal,
          Math.max(0, parseFloat(storeCreditInput) || 0)
        )
      : 0;
  const payableAfterCredit = Math.max(0, Math.round((cartTotal - effectiveCreditApplied) * 100) / 100);
  const parsedPaid = isPartialCredit
    ? Math.min(payableAfterCredit, Math.max(0, parseFloat(amountPaid) || 0))
    : payableAfterCredit;
  const balanceDue = Math.max(0, Math.round((payableAfterCredit - parsedPaid) * 100) / 100);

  // Complete Sale
  const getQuickDueDate = (daysFromNow: number): string => {
    const d = new Date();
    d.setDate(d.getDate() + daysFromNow);
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
  };

  const handleCheckout = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaleError(null);

    if (cart.length === 0) {
      setSaleError("Your cart is empty.");
      return;
    }

    if (balanceDue > 0 && !selectedCustomerId) {
      setSaleError("A customer must be selected for sales on credit or partial payment.");
      return;
    }

    if (balanceDue > 0 && !dueDate && !noAgreedDueDate) {
      setSaleError("Please select a payment due date or check 'No agreed payment date' for this credit/partial sale.");
      return;
    }

    setSubmittingSale(true);
    try {
      const res = await fetch("/api/sales", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customerId: selectedCustomerId || undefined,
          paymentMethod,
          discount: discountVal,
          amountPaid: parsedPaid,
          storeCreditAmount: effectiveCreditApplied > 0 ? effectiveCreditApplied : undefined,
          dueDate: dueDate ? dueDate : undefined,
          notes: notes.trim() || undefined,
          items: cart.map((i) => ({
            productId: i.productId,
            quantity: i.quantity,
            unitPrice: i.unitPrice,
          })),
        }),
      });

      const json = await res.json();
      if (json.success) {
        // Reset POS state
        clearCart();
        setSelectedCustomerId("");
        setApplyStoreCredit(false);
        setStoreCreditInput("");
        setDiscount("0");
        setIsPartialCredit(false);
        setAmountPaid("");
        setDueDate("");
        setNoAgreedDueDate(false);
        setNotes("");
        setShowCheckoutSheet(false);

        // Fetch refreshed history and open receipt
        await fetchData();
        if (json.data) {
          setReceiptSale(json.data);
        }
      } else {
        setSaleError(json.error || "Failed to process sale.");
      }
    } catch (err: any) {
      setSaleError(err.message || "Network error submitting sale.");
    } finally {
      setSubmittingSale(false);
    }
  };

  // Update Sale Due Date
  const handleUpdateDueDate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editDueDateSale) return;
    setEditDueDateError(null);
    setEditDueDateSubmitting(true);

    try {
      const res = await fetch("/api/debt", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          saleId: editDueDateSale.id,
          dueDate: newDueDate ? newDueDate : null,
        }),
      });

      const json = await res.json();
      if (json.success) {
        setEditDueDateSale(null);
        setNewDueDate("");
        await fetchData();
      } else {
        setEditDueDateError(json.error || "Failed to update payment due date");
      }
    } catch (err: any) {
      setEditDueDateError(err.message || "Network error updating due date");
    } finally {
      setEditDueDateSubmitting(false);
    }
  };

  // Record Debt Settlement
  const handleRecordDebtPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!debtSale) return;
    setDebtError(null);

    const custId = debtSale.customerId || debtSale.customer?.id;
    if (!custId) {
      setDebtError("A customer record is required to apply payment.");
      return;
    }

    const amt = parseFloat(debtAmount);
    if (isNaN(amt) || amt <= 0) {
      setDebtError("Payment amount must be greater than 0.");
      return;
    }

    setDebtSubmitting(true);
    try {
      const res = await fetch("/api/debt", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customerId: custId,
          saleId: debtSale.id,
          amount: amt,
          paymentMethod: debtMethod,
          notes: debtNotes.trim() || undefined,
        }),
      });

      const json = await res.json();
      if (json.success) {
        setDebtSale(null);
        setDebtAmount("");
        setDebtNotes("");
        fetchData();
      } else {
        setDebtError(json.error || "Failed to record payment.");
      }
    } catch (err: any) {
      setDebtError(err.message || "Failed to process debt payment.");
    } finally {
      setDebtSubmitting(false);
    }
  };

  // Void Sale
  const handleVoidSale = async () => {
    if (!voidSaleTarget) return;
    setVoidSubmitting(true);
    try {
      const res = await voidSaleAction(voidSaleTarget.id, voidReason);
      if (res.success) {
        setVoidSaleTarget(null);
        setSelectedSaleDetail(null);
        fetchData();
      } else {
        toast.error(res.error || "Failed to void sale");
      }
    } catch (err: any) {
      toast.error(err.message || "Error voiding sale");
    } finally {
      setVoidSubmitting(false);
    }
  };

  const getRefundedQtyForLine = (sale: Sale, saleItemId: string): number => {
    return (sale.refunds || []).reduce((sum, ref) => {
      const lineMatch = (ref.items || [])
        .filter((ri) => ri.saleItemId === saleItemId)
        .reduce((s, ri) => s + Number(ri.quantity || 0), 0);
      return sum + lineMatch;
    }, 0);
  };

  const openRefundSheet = (sale: Sale) => {
    const initialQty: Record<string, number> = {};
    for (const item of sale.saleItems) {
      const alreadyRefunded = getRefundedQtyForLine(sale, item.id);
      const remaining = Math.max(0, item.quantity - alreadyRefunded);
      initialQty[item.id] = remaining;
    }
    setRefundQuantities(initialQty);
    setRefundCondition("RESALABLE");
    setRefundMethod(sale.balanceDue > 0 ? "CUSTOMER_CREDIT" : "CASH");
    setRefundReason("");
    setRefundError(null);
    setRefundTargetSale(sale);
  };

  const handleSubmitRefund = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!refundTargetSale) return;
    setRefundError(null);

    if (!refundReason.trim()) {
      setRefundError("Please enter a reason for the refund.");
      return;
    }

    const items = refundTargetSale.saleItems
      .map((item) => ({
        saleItemId: item.id,
        quantity: Number(refundQuantities[item.id] || 0),
        returnCondition: refundCondition,
      }))
      .filter((it) => it.quantity > 0);

    if (items.length === 0) {
      setRefundError("Select at least 1 unit across the sale items to refund.");
      return;
    }

    setRefundSubmitting(true);
    try {
      const res = await fetch(`/api/sales/${refundTargetSale.id}/refund`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          reason: refundReason.trim(),
          refundMethod,
          items,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setRefundError(json.error || "Failed to record refund");
        return;
      }

      setRefundTargetSale(null);
      setSelectedSaleDetail(null);
      await fetchData();
      if (typeof window !== "undefined") {
        window.dispatchEvent(new Event("avencia:sync:sales"));
        window.dispatchEvent(new Event("avencia:sync:inventory"));
      }
    } catch (err: any) {
      setRefundError(err?.message || "Network error recording refund");
    } finally {
      setRefundSubmitting(false);
    }
  };

  return (
    <div className={`space-y-6 lg:pb-8 ${cart.length > 0 ? "pb-36" : "pb-24"}`}>
      {/* Top Segmented Navigation */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">
            Sales & POS Register
          </h1>
          <p className="text-sm text-muted-foreground">
            Instant point-of-sale checkout, FIFO batch allocation & invoice register
          </p>
        </div>

        {/* View Switcher */}
        <div className="inline-flex p-1 bg-muted rounded-2xl border border-border self-start sm:self-auto flex-wrap">
          <button
            type="button"
            onClick={() => setActiveTab("pos")}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-all ${
              activeTab === "pos"
                ? "bg-card text-foreground shadow-sm border border-border/80"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <Store className="w-4 h-4 text-primary" />
            <span>POS Register</span>
            {cart.length > 0 && (
              <span className="w-5 h-5 rounded-full bg-primary text-primary-foreground text-[10px] font-semibold flex items-center justify-center">
                {cart.reduce((s, i) => s + i.quantity, 0)}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("history")}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-all ${
              activeTab === "history"
                ? "bg-card text-foreground shadow-sm border border-border/80"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <History className="w-4 h-4 text-primary" />
            <span>Sales History ({sales.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("cancellations")}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-all ${
              activeTab === "cancellations"
                ? "bg-card text-foreground shadow-sm border border-border/80"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <AlertOctagon className="w-4 h-4 text-warning" />
            <span>Cancellation Requests</span>
            {pendingCancellationsCount > 0 && (
              <span className="px-1.5 py-0.5 rounded-full bg-warning text-warning-foreground text-[10px] font-semibold animate-pulse">
                {pendingCancellationsCount}
              </span>
            )}
          </button>
        </div>
      </div>

      {/* Prominent Pending Cancellations Banner */}
      {pendingCancellationsCount > 0 && activeTab !== "cancellations" && (
        <div className="p-4 rounded-2xl border border-warning/40 bg-card flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs shadow-card animate-in fade-in">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-warning/15 border border-warning/30 flex items-center justify-center shrink-0">
              <AlertOctagon className="w-4 h-4 text-warning animate-pulse" />
            </div>
            <div className="min-w-0">
              <p className="font-bold text-foreground text-sm truncate">
                {pendingCancellationsCount === 1 ? (
                  <>
                    Worker <span className="text-warning font-semibold">{pendingCancellationRequests[0]?.requester?.name || pendingCancellationRequests[0]?.requestedBy?.name || "Worker"}</span> requested cancellation
                  </>
                ) : (
                  <>
                    {pendingCancellationsCount} worker cancellation requests require your authorization
                  </>
                )}
              </p>
              <p className="text-muted-foreground text-xs mt-0.5 truncate">
                {pendingCancellationRequests[0]?.reason ? (
                  <>
                    Worker reason: <span className="italic font-medium text-foreground">&quot;{pendingCancellationRequests[0].reason}&quot;</span> • Approving voids the sale & returns stock.
                  </>
                ) : (
                  "Worker reported customer returns. Approving will automatically void the sale and restore all items back to inventory stock."
                )}
              </p>
            </div>
          </div>
          <Button
            size="sm"
            variant="primary"
            onClick={() => setActiveTab("cancellations")}
            className="text-xs bg-amber-600 hover:bg-amber-700 text-white font-bold shrink-0 shadow-sm cursor-pointer"
          >
            Review & Authorize ({pendingCancellationsCount})
          </Button>
        </div>
      )}

      {/* CANCELLATION REQUESTS VIEW */}
      {activeTab === "cancellations" && (
        <Card className="overflow-hidden border border-border shadow-md">
          <CancellationQueueCard onProcessed={fetchData} />
        </Card>
      )}

      {/* POS VIEW */}
      {activeTab === "pos" && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Column: Product Catalog & Scanner (Cols 1-7 or 1-8) */}
          <div className="lg:col-span-7 xl:col-span-8 space-y-4">
            {/* Search, Barcode & Camera Bar */}
            <Card className="p-3">
              <div className="flex items-center gap-2">
                <div className="flex-1">
                  <SearchField
                    value={productSearch}
                    onChange={setProductSearch}
                    placeholder="Search perfumes by name, SKU or brand..."
                  />
                </div>
                <Button
                  variant="outline"
                  size="md"
                  onClick={() => setShowCameraScanner(true)}
                  className="gap-2 shrink-0"
                >
                  <Camera className="w-4 h-4 text-primary" />
                  <span className="hidden sm:inline">Camera</span>
                </Button>
              </div>

              {/* Quick Manual Barcode Input */}
              <div className="mt-2.5 pt-2.5 border-t border-border/60 flex items-center gap-2">
                <Barcode className="w-4 h-4 text-muted-foreground shrink-0" />
                <input
                  type="text"
                  value={manualBarcode}
                  onChange={(e) => setManualBarcode(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      handleBarcodeScanned(manualBarcode);
                    }
                  }}
                  placeholder="Scan or enter barcode number + Press Enter"
                  className="flex-1 bg-transparent text-xs text-foreground placeholder:text-muted-foreground focus:outline-none"
                />
                {manualBarcode && (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => handleBarcodeScanned(manualBarcode)}
                  >
                    Lookup
                  </Button>
                )}
              </div>

              {scanNotice && (
                <div className="mt-2 text-xs font-semibold px-2.5 py-1.5 rounded-lg bg-primary/10 text-primary flex items-center gap-2 animate-in fade-in">
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>{scanNotice}</span>
                </div>
              )}
            </Card>

            {/* Category Filter Chips + Out-of-Stock Toggle */}
            <div className="flex flex-wrap items-center justify-between gap-2 pb-1">
              <div className="overflow-x-auto no-scrollbar">
                <FilterChips
                  options={categories.map((c) => ({
                    id: c,
                    label: c === "ALL" ? "All Items" : c,
                    count:
                      c === "ALL"
                        ? visiblePosBaseProducts.length
                        : visiblePosBaseProducts.filter((p) => p.category === c).length,
                  }))}
                  selected={selectedCategory}
                  onChange={setSelectedCategory}
                />
              </div>

              {outOfStockHiddenCount > 0 && (
                <button
                  type="button"
                  onClick={() => setShowOutOfStock((v) => !v)}
                  className="text-xs font-medium text-muted-foreground hover:text-foreground transition-colors shrink-0 px-2 py-1 rounded-md border border-border bg-card"
                >
                  {showOutOfStock
                    ? "Hide out of stock"
                    : `Show out of stock (${outOfStockHiddenCount})`}
                </button>
              )}
            </div>

            {/* Product Grid */}
            {filteredProducts.length === 0 ? (
              <Card className="p-12 text-center text-muted-foreground">
                <ShoppingBag className="w-10 h-10 mx-auto mb-3 opacity-30" />
                <p className="text-sm font-semibold">No perfumes match your search</p>
                <p className="text-xs mt-1">Try another keyword or category</p>
              </Card>
            ) : (
              <>
                <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-3">
                  {posProductsPg.paginatedItems.map((p) => {
                  const inCart = cart.find((item) => item.productId === p.id);
                  const isOutOfStock = p.remainingStock <= 0;

                  return (
                    <button
                      key={p.id}
                      type="button"
                      disabled={isOutOfStock}
                      onClick={() => addToCart(p)}
                      className={`text-left p-3.5 rounded-2xl border transition-all flex flex-col justify-between min-h-[135px] relative group ${
                        isOutOfStock
                          ? "bg-muted/40 border-border opacity-50 cursor-not-allowed"
                          : inCart
                          ? "bg-card border-primary/60 shadow-md shadow-primary/5 ring-1 ring-primary/40"
                          : "bg-card border-border hover:border-primary/40 hover:shadow-sm"
                      }`}
                    >
                      {inCart && (
                        <div className="absolute top-2.5 right-2.5 w-6 h-6 rounded-full bg-primary text-primary-foreground font-semibold text-xs flex items-center justify-center shadow-sm">
                          {inCart.quantity}
                        </div>
                      )}

                      <div>
                        <div className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider line-clamp-1">
                          {p.category || "Product"}
                        </div>
                        <h4 className="text-xs font-bold text-foreground mt-0.5 line-clamp-2 leading-snug group-hover:text-primary transition-colors">
                          {p.name}
                        </h4>
                      </div>

                      <div className="pt-2 mt-2 border-t border-border/40 flex items-end justify-between">
                        <div>
                          <div className="text-xs font-semibold text-foreground">
                            <Money amount={p.sellingPriceNum} />
                          </div>
                          <div className="text-[10px] text-muted-foreground">
                            {isOutOfStock ? (
                              <span className="text-destructive font-bold">Out of stock</span>
                            ) : (
                              <span>{p.remainingStock} in stock</span>
                            )}
                          </div>
                        </div>

                        {!isOutOfStock && (
                          <div className="w-7 h-7 rounded-lg bg-primary/10 text-primary flex items-center justify-center group-hover:bg-primary group-hover:text-primary-foreground transition-all">
                            <Plus className="w-3.5 h-3.5" />
                          </div>
                        )}
                      </div>
                    </button>
                  );
                })}
                </div>
                <Pagination
                  page={posProductsPg.page}
                  pageSize={posProductsPg.pageSize}
                  totalItems={posProductsPg.totalItems}
                  onPageChange={posProductsPg.setPage}
                  onPageSizeChange={posProductsPg.setPageSize}
                  itemLabel="products"
                />
              </>
            )}
          </div>

          {/* Right Column: Desktop Cart Ticket (Cols 8-12) */}
          <div className="hidden lg:block lg:col-span-5 xl:col-span-4 sticky top-20">
            <Card className="p-5 space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-border">
                <div>
                  <h3 className="text-sm font-bold text-foreground">Current Order</h3>
                  <p className="text-xs text-muted-foreground">
                    {cart.reduce((s, i) => s + i.quantity, 0)} items in ticket
                  </p>
                </div>
                {cart.length > 0 && (
                  <Button variant="ghost" size="sm" onClick={clearCart} className="text-xs text-muted-foreground hover:text-destructive">
                    Clear Ticket
                  </Button>
                )}
              </div>

              {/* Cart Items List */}
              <div className="space-y-2.5 max-h-[380px] overflow-y-auto pr-1">
                {cart.length === 0 ? (
                  <div className="py-12 text-center text-muted-foreground">
                    <ShoppingBag className="w-8 h-8 mx-auto mb-2 opacity-30" />
                    <p className="text-xs font-semibold">Cart is currently empty</p>
                    <p className="text-[11px] mt-0.5">Click any perfume to add to this sale</p>
                  </div>
                ) : (
                  cart.map((item) => (
                    <div
                      key={item.productId}
                      className="p-2.5 rounded-xl bg-muted/30 border border-border/60 flex items-center justify-between gap-3"
                    >
                      <div className="flex-1 min-w-0">
                        <h4 className="text-xs font-bold text-foreground truncate">
                          {item.product.name}
                        </h4>
                        <div className="text-[11px] text-muted-foreground">
                          <Money amount={item.unitPrice} /> each
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <IconButton
                          aria-label="Decrease quantity"
                          size="sm"
                          variant="outline"
                          onClick={() => updateCartQty(item.productId, -1)}
                        >
                          <Minus className="w-3 h-3" />
                        </IconButton>
                        <span className="w-6 text-center text-xs font-semibold tabular-nums">
                          {item.quantity}
                        </span>
                        <IconButton
                          aria-label="Increase quantity"
                          size="sm"
                          variant="outline"
                          disabled={item.quantity >= item.product.remainingStock}
                          onClick={() => updateCartQty(item.productId, 1)}
                        >
                          <Plus className="w-3 h-3" />
                        </IconButton>
                        <IconButton
                          aria-label="Remove item"
                          size="sm"
                          variant="ghost"
                          onClick={() => removeFromCart(item.productId)}
                          className="text-muted-foreground hover:text-destructive ml-1"
                        >
                          <Trash2 className="w-3 h-3" />
                        </IconButton>
                      </div>
                    </div>
                  ))
                )}
              </div>

              {/* Order Calculations */}
              {cart.length > 0 && (
                <div className="pt-3 border-t border-border space-y-2 text-xs">
                  <div className="flex justify-between text-muted-foreground">
                    <span>Subtotal</span>
                    <span className="font-semibold text-foreground">
                      <Money amount={cartSubtotal} />
                    </span>
                  </div>
                  {discountVal > 0 && (
                    <div className="flex justify-between text-success">
                      <span>Discount</span>
                      <span className="font-semibold">
                        -<Money amount={discountVal} />
                      </span>
                    </div>
                  )}
                  <div className="flex justify-between text-sm font-semibold text-foreground pt-2 border-t border-border">
                    <span>Total Due</span>
                    <span className="text-primary text-base">
                      <Money amount={cartTotal} />
                    </span>
                  </div>

                  <Button
                    size="lg"
                    className="w-full mt-4 font-semibold"
                    onClick={() => setShowCheckoutSheet(true)}
                  >
                    Proceed to Payment
                    <ArrowRight className="w-4 h-4 ml-2" />
                  </Button>
                </div>
              )}
            </Card>
          </div>

          {/* Mobile Sticky Bottom Cart Bar */}
          {cart.length > 0 && (
            <div className="lg:hidden fixed bottom-[calc(3.75rem+env(safe-area-inset-bottom,0px))] left-0 right-0 p-3 z-40 bg-background/95 backdrop-blur-md border-t border-border animate-in slide-in-from-bottom-2">
              <div className="max-w-md mx-auto flex items-center justify-between gap-3">
                <div>
                  <div className="text-[11px] font-bold text-muted-foreground">
                    {cart.reduce((s, i) => s + i.quantity, 0)} items in ticket
                  </div>
                  <div className="text-base font-semibold text-primary">
                    <Money amount={cartTotal} />
                  </div>
                </div>
                <Button
                  size="md"
                  onClick={() => setShowCheckoutSheet(true)}
                  className="font-semibold px-6"
                >
                  Review & Charge
                  <ArrowRight className="w-4 h-4 ml-1.5" />
                </Button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* SALES HISTORY VIEW */}
      {activeTab === "history" && (
        <div className="space-y-6">
          {/* KPI Summary Bar */}
          <div className="rounded-lg border border-border bg-card grid grid-cols-2 md:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-border">
            <div className="p-4">
              <div className="text-xs font-medium text-muted-foreground mb-1">Total Revenue</div>
              <div className="text-2xl font-bold text-foreground tabular-nums">
                <Money amount={summary.totalSalesRevenue} />
              </div>
              <div className="text-[11px] text-muted-foreground mt-0.5">
                {summary.totalTransactions} transactions
              </div>
            </div>

            <div className="p-4">
              <div className="text-xs font-medium text-muted-foreground mb-1">Cash Collected</div>
              <div className="text-2xl font-bold text-success tabular-nums">
                <Money amount={summary.totalAmountCollected} />
              </div>
              <div className="text-[11px] text-muted-foreground mt-0.5">
                {(summary.legacyUnrecordedUpfront || 0) > 0
                  ? `+ ${formatCurrency(summary.legacyUnrecordedUpfront || 0)} legacy upfront (${formatCurrency(
                      summary.totalAmountCollected + (summary.legacyUnrecordedUpfront || 0)
                    )} total)`
                  : "Realized cash inflow"}
              </div>
            </div>

            <div className="p-4">
              <div className="text-xs font-medium text-muted-foreground mb-1">Outstanding Credit</div>
              <div className="text-2xl font-bold text-warning tabular-nums">
                <Money amount={summary.totalOutstanding} />
              </div>
              <div className="text-[11px] text-muted-foreground mt-0.5">Pending debtor balance</div>
            </div>

            <div className="p-4">
              <div className="text-xs font-medium text-muted-foreground mb-1">Gross Profit</div>
              <div className="text-2xl font-bold text-foreground tabular-nums">
                <Money amount={summary.totalGrossProfit} />
              </div>
              <div className="text-[11px] text-muted-foreground mt-0.5">
                {summary.profitMargin ? `${summary.profitMargin.toFixed(1)}% margin` : "FIFO calculated"}
              </div>
            </div>
          </div>

          {/* History Filters */}
          <div className="rounded-lg border border-border bg-card p-3.5 space-y-3">
            <div className="flex flex-col sm:flex-row gap-3">
              <div className="flex-1">
                <SearchField
                  value={historySearch}
                  onChange={setHistorySearch}
                  placeholder="Filter sales by invoice # or customer..."
                />
              </div>

              <div className="flex gap-2">
                <Select
                  value={historyRange}
                  onChange={(e) => setHistoryRange(e.target.value)}
                  options={[
                    { value: "ALL", label: "All Time" },
                    { value: "TODAY", label: "Today" },
                    { value: "THIS_WEEK", label: "This Week" },
                    { value: "THIS_MONTH", label: "This Month" },
                  ]}
                  className="w-36"
                />

                <Select
                  value={historyPaymentStatus}
                  onChange={(e) => setHistoryPaymentStatus(e.target.value)}
                  options={[
                    { value: "ALL", label: "All Statuses" },
                    { value: "PAID", label: "Fully Paid" },
                    { value: "PARTIAL", label: "Partial / Credit" },
                    { value: "VOIDED", label: "Voided" },
                  ]}
                  className="w-36"
                />
              </div>
            </div>
          </div>

          {/* Sales Transactions Table */}
          {sales.length === 0 ? (
            <div className="rounded-lg border border-border bg-card p-12 text-center text-muted-foreground">
              <p className="text-sm font-medium">No sales transactions found</p>
              <p className="text-xs mt-1 text-muted-foreground/80">Try relaxing filters or record a new sale in the Sell tab</p>
            </div>
          ) : (
            <div className="rounded-lg border border-border bg-card overflow-hidden">
              {/* Desktop Table View */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-secondary/60 text-muted-foreground border-b border-border select-none">
                    <tr>
                      <th className="py-3 px-4 font-medium">Invoice & Date</th>
                      <th className="py-3 px-4 font-medium">Customer</th>
                      <th className="py-3 px-4 font-medium">Items</th>
                      <th className="py-3 px-4 font-medium">Payment Method</th>
                      <th className="py-3 px-4 font-medium text-right">Amount</th>
                      <th className="py-3 px-4 font-medium">Status</th>
                      <th className="py-3 px-4 font-medium text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {salesPg.paginatedItems.map((s) => {
                      const isVoided = s.status === "VOIDED";
                      const isPartial = s.paymentStatus === "PARTIAL" || s.balanceDue > 0;
                      const formattedDate = new Date(s.saleDate).toLocaleDateString(undefined, {
                        month: "short",
                        day: "numeric",
                        hour: "2-digit",
                        minute: "2-digit",
                      });

                      return (
                        <tr
                          key={s.id}
                          className={`hover:bg-secondary/40 transition-colors ${
                            isVoided ? "opacity-60 bg-secondary/20" : ""
                          }`}
                        >
                          <td className="py-3 px-4">
                            <span className="font-mono text-xs font-semibold text-foreground">
                              #{s.id.slice(-6).toUpperCase()}
                            </span>
                            <div className="text-[11px] text-muted-foreground mt-0.5">{formattedDate}</div>
                          </td>

                          <td className="py-3 px-4">
                            <span className="font-medium text-foreground">
                              {s.customer?.name || "Walk-in Client"}
                            </span>
                          </td>

                          <td className="py-3 px-4 text-muted-foreground tabular-nums">
                            {s.saleItems.length} {s.saleItems.length === 1 ? "item" : "items"}
                          </td>

                          <td className="py-3 px-4 text-muted-foreground">
                            {s.paymentMethod}
                          </td>

                          <td className="py-3 px-4 text-right tabular-nums">
                            <div className="font-semibold text-foreground">
                              <Money amount={s.totalAmount} />
                            </div>
                            <div className="text-[11px] text-success font-medium">
                              +<Money amount={s.grossProfit} /> margin
                            </div>
                          </td>

                          <td className="py-3 px-4">
                            {s.cancellationRequest?.status === "PENDING" ? (
                              <div className="space-y-1">
                                <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-full bg-warning/15 text-warning border border-warning/30 animate-pulse">
                                  <AlertOctagon className="w-3 h-3" />
                                  Cancellation Pending
                                </span>
                                {s.cancellationRequest.requester?.name && (
                                  <span className="text-[10px] text-warning font-semibold block truncate max-w-[150px]">
                                    By: {s.cancellationRequest.requester.name}
                                  </span>
                                )}
                                <span className="text-[10px] text-muted-foreground block truncate max-w-[150px]" title={s.cancellationRequest.reason}>
                                  &quot;{s.cancellationRequest.reason}&quot;
                                </span>
                              </div>
                            ) : isVoided ? (
                              <span className="text-destructive font-medium text-xs">Voided</span>
                            ) : isPartial ? (
                              <div className="space-y-0.5">
                                <span className="text-warning font-bold text-xs block">
                                  Due: {formatCurrency(s.balanceDue)}
                                </span>
                                {s.dueDate ? (
                                  <span
                                    className={`inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-0.5 rounded ${
                                      new Date(s.dueDate).getTime() < new Date(new Date().toISOString().split("T")[0]).getTime()
                                        ? "bg-destructive/15 text-destructive"
                                        : s.dueDate.slice(0, 10) === new Date().toISOString().slice(0, 10)
                                        ? "bg-warning/15 text-warning font-bold"
                                        : "bg-secondary text-foreground"
                                    }`}
                                  >
                                    <Calendar className="w-2.5 h-2.5" />
                                    {new Date(s.dueDate).getTime() < new Date(new Date().toISOString().split("T")[0]).getTime()
                                      ? "Overdue: " + new Date(s.dueDate).toLocaleDateString(undefined, { month: "short", day: "numeric" })
                                      : s.dueDate.slice(0, 10) === new Date().toISOString().slice(0, 10)
                                      ? "Due Today"
                                      : "Due: " + new Date(s.dueDate).toLocaleDateString(undefined, { month: "short", day: "numeric" })}
                                  </span>
                                ) : (
                                  <span className="text-[10px] text-muted-foreground block italic">No due date</span>
                                )}
                              </div>
                            ) : (
                              <span className="text-success font-medium text-xs">Paid</span>
                            )}
                          </td>

                          <td className="py-3 px-4 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              {s.cancellationRequest?.status === "PENDING" && (
                                <Button
                                  size="sm"
                                  variant="primary"
                                  className="font-bold text-xs"
                                  onClick={() => setActiveTab("cancellations")}
                                >
                                  <AlertOctagon className="w-3.5 h-3.5 mr-1" />
                                  Review Request
                                </Button>
                              )}

                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => setReceiptSale(s)}
                              >
                                Receipt
                              </Button>

                              {isPartial && !isVoided && (
                                <>
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    onClick={() => {
                                      setEditDueDateSale(s);
                                      setNewDueDate(s.dueDate ? s.dueDate.slice(0, 10) : "");
                                    }}
                                    title="Edit payment due date"
                                  >
                                    <Calendar className="w-3.5 h-3.5 mr-1" />
                                    Due Date
                                  </Button>
                                  <Button
                                    size="sm"
                                    variant="primary"
                                    onClick={() => {
                                      setDebtSale(s);
                                      setDebtAmount(s.balanceDue.toString());
                                      setDebtNotes(`Payment for #${s.id.slice(-6)}`);
                                    }}
                                  >
                                    Collect
                                  </Button>
                                </>
                              )}

                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => setSelectedSaleDetail(s)}
                              >
                                Details
                              </Button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Mobile Transaction Rows */}
              <div className="md:hidden divide-y divide-border">
                {salesPg.paginatedItems.map((s) => {
                  const isVoided = s.status === "VOIDED";
                  const isPartial = s.paymentStatus === "PARTIAL" || s.balanceDue > 0;
                  const formattedDate = new Date(s.saleDate).toLocaleDateString(undefined, {
                    month: "short",
                    day: "numeric",
                    hour: "2-digit",
                    minute: "2-digit",
                  });

                  return (
                    <div
                      key={s.id}
                      className={`p-3.5 space-y-2.5 ${
                        isVoided ? "opacity-60 bg-secondary/20" : ""
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="font-semibold text-foreground text-xs">
                            {s.customer?.name || "Walk-in Client"}
                          </div>
                          <div className="text-[11px] text-muted-foreground mt-0.5">
                            #{s.id.slice(-6).toUpperCase()} • {formattedDate}
                          </div>
                        </div>

                        <div className="text-right">
                          <div className="font-semibold text-foreground text-xs tabular-nums">
                            <Money amount={s.totalAmount} />
                          </div>
                          <div className="text-[10px] text-success font-medium tabular-nums mt-0.5">
                            +<Money amount={s.grossProfit} />
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center justify-between pt-1 border-t border-border/60 text-xs">
                        <div>
                          {s.cancellationRequest?.status === "PENDING" ? (
                            <div className="space-y-0.5">
                              <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-warning/15 text-warning border border-warning/30 animate-pulse">
                                <AlertOctagon className="w-2.5 h-2.5" />
                                Cancel Pending
                              </span>
                              {s.cancellationRequest.requester?.name && (
                                <span className="text-[10px] text-warning font-semibold block">
                                  Worker: {s.cancellationRequest.requester.name}
                                </span>
                              )}
                              <span className="text-[10px] text-muted-foreground block truncate max-w-[180px]" title={s.cancellationRequest.reason}>
                                &quot;{s.cancellationRequest.reason}&quot;
                              </span>
                            </div>
                          ) : isVoided ? (
                            <span className="text-destructive font-medium text-[11px]">Voided</span>
                          ) : isPartial ? (
                            <div className="space-y-0.5">
                              <span className="text-warning font-medium text-[11px] block">
                                Due: {formatCurrency(s.balanceDue)}
                              </span>
                              {s.dueDate ? (
                                <span
                                  className={`inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-0.5 rounded ${
                                    new Date(s.dueDate).getTime() < new Date(new Date().toISOString().split("T")[0]).getTime()
                                      ? "bg-destructive/15 text-destructive"
                                      : s.dueDate.slice(0, 10) === new Date().toISOString().slice(0, 10)
                                      ? "bg-warning/15 text-warning font-bold"
                                      : "bg-secondary text-foreground"
                                  }`}
                                >
                                  <Calendar className="w-2.5 h-2.5" />
                                  {new Date(s.dueDate).getTime() < new Date(new Date().toISOString().split("T")[0]).getTime()
                                    ? "Overdue"
                                    : s.dueDate.slice(0, 10) === new Date().toISOString().slice(0, 10)
                                    ? "Due Today"
                                    : "Due: " + new Date(s.dueDate).toLocaleDateString(undefined, { month: "short", day: "numeric" })}
                                </span>
                              ) : (
                                <span className="text-[10px] text-muted-foreground block italic">No due date</span>
                              )}
                            </div>
                          ) : (
                            <span className="text-success font-medium text-[11px]">Paid • {s.paymentMethod}</span>
                          )}
                        </div>

                        <div className="flex items-center gap-1.5">
                          {s.cancellationRequest?.status === "PENDING" && (
                            <Button
                              size="sm"
                              variant="primary"
                              className="bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs h-7 px-2 cursor-pointer"
                              onClick={() => setActiveTab("cancellations")}
                            >
                              Review
                            </Button>
                          )}
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => setReceiptSale(s)}
                          >
                            Receipt
                          </Button>
                          {isPartial && !isVoided && (
                            <>
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => {
                                  setEditDueDateSale(s);
                                  setNewDueDate(s.dueDate ? s.dueDate.slice(0, 10) : "");
                                }}
                                title="Edit due date"
                              >
                                <Calendar className="w-3.5 h-3.5" />
                              </Button>
                              <Button
                                size="sm"
                                variant="primary"
                                onClick={() => {
                                  setDebtSale(s);
                                  setDebtAmount(s.balanceDue.toString());
                                  setDebtNotes(`Payment for #${s.id.slice(-6)}`);
                                }}
                              >
                                Collect
                              </Button>
                            </>
                          )}
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => setSelectedSaleDetail(s)}
                          >
                            Details
                          </Button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
              <Pagination
                page={salesPg.page}
                pageSize={salesPg.pageSize}
                totalItems={salesPg.totalItems}
                onPageChange={salesPg.setPage}
                onPageSizeChange={salesPg.setPageSize}
                itemLabel="sales"
                className="px-4 pb-4 mt-0"
              />
            </div>
          )}
        </div>
      )}

      {/* CHECKOUT SHEET / MODAL */}
      <Sheet
        isOpen={showCheckoutSheet}
        onClose={() => {
          if (!intelligenceOpen) setShowCheckoutSheet(false);
        }}
        title="Complete Checkout"
        description="Verify order total, customer record & payment method"
      >
        <form onSubmit={handleCheckout} className="space-y-4 pt-2">
          {saleError && (
            <div className="p-3 rounded-xl bg-destructive/10 text-destructive text-xs font-semibold flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{saleError}</span>
            </div>
          )}

          {/* Cart Items Summary inside Checkout */}
          <div className="p-3 rounded-2xl bg-muted/40 border border-border space-y-2">
            <div className="text-xs font-bold text-foreground">Items in Order ({cart.length})</div>
            <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
              {cart.map((i) => (
                <div key={i.productId} className="flex justify-between text-xs">
                  <span className="text-muted-foreground truncate max-w-[200px]">
                    {i.quantity}x {i.product.name}
                  </span>
                  <span className="font-semibold text-foreground">
                    <Money amount={i.quantity * i.unitPrice} />
                  </span>
                </div>
              ))}
            </div>

            <div className="pt-2 border-t border-border flex justify-between text-sm font-semibold text-foreground">
              <span>Total Payable</span>
              <span className="text-primary">
                <Money amount={cartTotal} />
              </span>
            </div>
          </div>

          {/* Customer Selection */}
          <Select
            label="Customer (Required for Debt/Credit)"
            value={selectedCustomerId}
            onChange={(e) => setSelectedCustomerId(e.target.value)}
            options={[
              { value: "", label: "Walk-in Customer (No debt allowed)" },
              ...customers.map((c) => ({
                value: c.id,
                label: `${c.name} ${c.phone ? `(${c.phone})` : ""}`,
              })),
            ]}
          />

          {selectedCustomerId && (
            <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-muted/40 border border-border">
              <span className="text-xs text-muted-foreground truncate">
                Profile &amp; requests for{" "}
                <span className="font-medium text-foreground">
                  {selectedCustomerObj?.name || "selected customer"}
                </span>
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setIntelligenceOpen(true)}
                leftIcon={<Sparkles className="w-3.5 h-3.5 text-primary" />}
              >
                Preferences / Request
              </Button>
            </div>
          )}

          {selectedCustomerId && selectedCustomerAvailableCredit > 0 && (
            <div className="p-3 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label className="flex items-center gap-2 cursor-pointer text-xs font-bold text-foreground">
                  <input
                    type="checkbox"
                    checked={applyStoreCredit}
                    onChange={(e) => {
                      const next = e.target.checked;
                      setApplyStoreCredit(next);
                      if (next) {
                        setStoreCreditInput(
                          Math.min(selectedCustomerAvailableCredit, cartTotal).toFixed(2)
                        );
                      } else {
                        setStoreCreditInput("");
                      }
                    }}
                    className="rounded border-border text-primary focus:ring-primary w-4 h-4"
                  />
                  <span>Redeem Store Credit</span>
                </label>
                <span className="text-[11px] font-semibold text-emerald-700">
                  Available: <Money amount={selectedCustomerAvailableCredit} />
                </span>
              </div>
              {applyStoreCredit && (
                <div className="space-y-1.5 pt-1">
                  <Input
                    label="Store Credit to Apply (GH₵)"
                    type="number"
                    step="0.01"
                    min="0"
                    max={Math.min(selectedCustomerAvailableCredit, cartTotal)}
                    value={storeCreditInput}
                    onChange={(e) => setStoreCreditInput(e.target.value)}
                    placeholder="0.00"
                  />
                  <div className="flex justify-between text-xs font-bold text-foreground">
                    <span>Remaining Cash/MoMo Payable:</span>
                    <span className="text-primary">
                      <Money amount={payableAfterCredit} />
                    </span>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Payment Method */}
          <Select
            label="Payment Method"
            value={paymentMethod}
            onChange={(e) => setPaymentMethod(e.target.value)}
            options={[
              { value: "CASH", label: "Cash" },
              { value: "BANK_TRANSFER", label: "Bank Transfer" },
              { value: "MOMO", label: "Mobile Money (MoMo)" },
              { value: "CARD", label: "POS Card Payment" },
              { value: "CREDIT", label: "100% Credit / Pay Later" },
            ]}
          />

          {/* Discount & Partial Payment */}
          <div className="grid grid-cols-2 gap-3">
            <Input
              label="Discount (GH₵)"
              type="number"
              step="any"
              min="0"
              value={discount}
              onChange={(e) => setDiscount(e.target.value)}
              placeholder="0.00"
            />

            <div className="flex flex-col justify-end pb-1">
              <label className="flex items-center gap-2 cursor-pointer text-xs font-bold text-foreground">
                <input
                  type="checkbox"
                  checked={isPartialCredit}
                  onChange={(e) => {
                    setIsPartialCredit(e.target.checked);
                    if (e.target.checked && !amountPaid) {
                      setAmountPaid(Math.floor(cartTotal / 2).toString());
                    }
                  }}
                  className="rounded border-border text-primary focus:ring-primary w-4 h-4"
                />
                <span>Partial / Split Credit</span>
              </label>
            </div>
          </div>

          {isPartialCredit && (
            <div className="p-3 rounded-2xl bg-warning/10 border border-warning/30 space-y-2">
              <Input
                label="Amount Paid Upfront (GH₵)"
                type="number"
                step="any"
                min="0"
                value={amountPaid}
                onChange={(e) => setAmountPaid(e.target.value)}
                placeholder="0.00"
              />
              <div className="flex justify-between text-xs font-bold text-foreground pt-1">
                <span>Remaining Debt Due:</span>
                <span className="text-warning">
                  <Money amount={balanceDue} />
                </span>
              </div>
            </div>
          )}

          {/* Payment Due Date (Required for credit / partial sales unless explicit 'No agreed date') */}
          {(isPartialCredit || paymentMethod === "CREDIT" || balanceDue > 0) && (
            <div className="p-3.5 rounded-2xl bg-muted/40 border border-border/80 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <label className="text-xs font-bold text-foreground flex items-center gap-1.5">
                    <Calendar className="w-3.5 h-3.5 text-primary" />
                    Payment Due Date
                  </label>
                  <p className="text-[11px] text-muted-foreground mt-0.5">
                    When is the customer expected to pay the remaining balance?
                  </p>
                </div>
                {dueDate && (
                  <span className="text-[11px] font-bold px-2 py-0.5 rounded-md bg-primary/10 text-primary">
                    Due {new Date(dueDate).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}
                  </span>
                )}
              </div>

              {!noAgreedDueDate && (
                <div className="space-y-2.5">
                  {/* Quick Preset Buttons */}
                  <div className="flex flex-wrap gap-1.5">
                    {[
                      { label: "In 3 days", days: 3 },
                      { label: "In 7 days", days: 7 },
                      { label: "In 14 days", days: 14 },
                      { label: "In 30 days", days: 30 },
                    ].map((preset) => {
                      const targetDate = getQuickDueDate(preset.days);
                      const isSelected = dueDate === targetDate;
                      return (
                        <Button
                          key={preset.days}
                          type="button"
                          size="sm"
                          variant={isSelected ? "primary" : "secondary"}
                          onClick={() => {
                            setDueDate(targetDate);
                            setNoAgreedDueDate(false);
                          }}
                        >
                          {preset.label}
                        </Button>
                      );
                    })}
                  </div>

                  {/* Calendar Date Picker */}
                  <Input
                    label="Or Choose Exact Date"
                    type="date"
                    value={dueDate}
                    onChange={(e) => {
                      setDueDate(e.target.value);
                      setNoAgreedDueDate(false);
                    }}
                    min={new Date().toISOString().split("T")[0]}
                  />
                </div>
              )}

              {/* No agreed date checkbox */}
              <div className="pt-1 border-t border-border/50">
                <label className="flex items-center gap-2 cursor-pointer text-xs text-muted-foreground hover:text-foreground">
                  <input
                    type="checkbox"
                    checked={noAgreedDueDate}
                    onChange={(e) => {
                      setNoAgreedDueDate(e.target.checked);
                      if (e.target.checked) setDueDate("");
                    }}
                    className="rounded border-border text-primary focus:ring-primary w-3.5 h-3.5"
                  />
                  <span>No agreed payment date (reminders will be skipped until date is set)</span>
                </label>
              </div>
            </div>
          )}

          {/* Notes */}
          <Textarea
            label="Internal Notes (Optional)"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Delivery details, special packaging request..."
          />

          <div className="pt-2 flex gap-3">
            <Button
              type="button"
              variant="outline"
              size="md"
              className="flex-1"
              onClick={() => setShowCheckoutSheet(false)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              size="md"
              className="flex-1"
              isLoading={submittingSale}
            >
              Confirm Sale
            </Button>
          </div>
        </form>
      </Sheet>

      <QuickSalesIntelligenceSheet
        isOpen={intelligenceOpen && Boolean(selectedCustomerId)}
        onClose={() => setIntelligenceOpen(false)}
        customerId={selectedCustomerId || null}
        customerName={selectedCustomerObj?.name ?? null}
        customerPhone={selectedCustomerObj?.phone ?? null}
        userRole="OWNER"
      />

      {/* RECORD DEBT PAYMENT SHEET */}
      <Sheet
        isOpen={!!debtSale}
        onClose={() => setDebtSale(null)}
        title="Record Debt Settlement"
        description={debtSale ? `Invoice #${debtSale.id.slice(-6).toUpperCase()} • Customer: ${debtSale.customer?.name}` : ""}
      >
        <form onSubmit={handleRecordDebtPayment} className="space-y-4 pt-2">
          {debtError && (
            <div className="p-3 rounded-xl bg-destructive/10 text-destructive text-xs font-semibold flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{debtError}</span>
            </div>
          )}

          <div className="p-3 rounded-2xl bg-muted/40 border border-border text-xs space-y-1">
            <div className="flex justify-between">
              <span className="text-muted-foreground">Original Invoice Total:</span>
              <span className="font-bold">{debtSale && formatCurrency(debtSale.totalAmount)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Already Paid:</span>
              <span className="font-bold text-success">{debtSale && formatCurrency(debtSale.amountPaid)}</span>
            </div>
            <div className="flex justify-between text-sm font-semibold pt-1 border-t border-border">
              <span>Outstanding Due:</span>
              <span className="text-warning">{debtSale && formatCurrency(debtSale.balanceDue)}</span>
            </div>
          </div>

          <Input
            label="Settlement Amount (GH₵)"
            type="number"
            step="any"
            min="0.01"
            value={debtAmount}
            onChange={(e) => setDebtAmount(e.target.value)}
            required
          />

          <Select
            label="Payment Method"
            value={debtMethod}
            onChange={(e) => setDebtMethod(e.target.value)}
            options={[
              { value: "CASH", label: "Cash" },
              { value: "BANK_TRANSFER", label: "Bank Transfer" },
              { value: "MOMO", label: "Mobile Money (MoMo)" },
              { value: "CARD", label: "Card Payment" },
            ]}
          />

          <Input
            label="Notes"
            value={debtNotes}
            onChange={(e) => setDebtNotes(e.target.value)}
            placeholder="MoMo transaction ID or settlement note"
          />

          <div className="pt-2 flex gap-3">
            <Button
              type="button"
              variant="outline"
              size="md"
              className="flex-1"
              onClick={() => setDebtSale(null)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              size="md"
              className="flex-1"
              isLoading={debtSubmitting}
            >
              Apply Payment
            </Button>
          </div>
        </form>
      </Sheet>

      {/* EDIT PAYMENT DUE DATE SHEET */}
      <Sheet
        isOpen={!!editDueDateSale}
        onClose={() => setEditDueDateSale(null)}
        title="Edit Payment Due Date"
        description={
          editDueDateSale
            ? `Invoice #${editDueDateSale.id.slice(-6).toUpperCase()} • ${
                editDueDateSale.customer?.name || "Customer"
              }`
            : ""
        }
      >
        <form onSubmit={handleUpdateDueDate} className="space-y-4 pt-2">
          {editDueDateError && (
            <div className="p-3 rounded-xl bg-destructive/10 text-destructive text-xs font-semibold flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{editDueDateError}</span>
            </div>
          )}

          <div className="p-3 rounded-2xl bg-muted/40 border border-border text-xs space-y-1.5">
            <div className="flex justify-between">
              <span className="text-muted-foreground">Original Invoice Total:</span>
              <span className="font-bold">{editDueDateSale && formatCurrency(editDueDateSale.totalAmount)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Amount Already Paid:</span>
              <span className="font-bold text-success">{editDueDateSale && formatCurrency(editDueDateSale.amountPaid)}</span>
            </div>
            <div className="flex justify-between text-sm font-semibold pt-1 border-t border-border">
              <span>Outstanding Debt:</span>
              <span className="text-warning">{editDueDateSale && formatCurrency(editDueDateSale.balanceDue)}</span>
            </div>
            <div className="flex justify-between pt-1">
              <span className="text-muted-foreground">Current Due Date:</span>
              <span className="font-semibold text-foreground">
                {editDueDateSale?.dueDate
                  ? new Date(editDueDateSale.dueDate).toLocaleDateString(undefined, {
                      month: "short",
                      day: "numeric",
                      year: "numeric",
                    })
                  : "No due date set"}
              </span>
            </div>
          </div>

          <div className="space-y-2.5">
            <label className="text-xs font-bold text-foreground block">
              Choose New Payment Due Date
            </label>
            <div className="flex flex-wrap gap-1.5">
              {[
                { label: "In 3 days", days: 3 },
                { label: "In 7 days", days: 7 },
                { label: "In 14 days", days: 14 },
                { label: "In 30 days", days: 30 },
              ].map((preset) => {
                const targetDate = getQuickDueDate(preset.days);
                const isSelected = newDueDate === targetDate;
                return (
                  <Button
                    key={preset.days}
                    type="button"
                    size="sm"
                    variant={isSelected ? "primary" : "secondary"}
                    onClick={() => setNewDueDate(targetDate)}
                  >
                    {preset.label}
                  </Button>
                );
              })}
            </div>

            <Input
              label="Or Exact Date"
              type="date"
              value={newDueDate}
              onChange={(e) => setNewDueDate(e.target.value)}
            />
          </div>

          <div className="pt-2 flex gap-3">
            <Button
              type="button"
              variant="outline"
              size="md"
              className="flex-1"
              onClick={() => setEditDueDateSale(null)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              size="md"
              className="flex-1"
              isLoading={editDueDateSubmitting}
            >
              Update Due Date
            </Button>
          </div>
        </form>
      </Sheet>

      {/* SALE DETAIL SHEET */}
      <Sheet
        isOpen={!!selectedSaleDetail}
        onClose={() => setSelectedSaleDetail(null)}
        title={selectedSaleDetail ? `Invoice #${selectedSaleDetail.id.slice(-6).toUpperCase()}` : "Sale Details"}
        description={selectedSaleDetail?.customer?.name || "Walk-in Customer"}
      >
        {selectedSaleDetail && (
          <div className="space-y-4 pt-2 text-xs">
            {/* Pending Worker Cancellation Request Alert */}
            {selectedSaleDetail.cancellationRequest?.status === "PENDING" && (
              <div className="p-3.5 rounded-2xl border border-warning/50 bg-warning/10 space-y-2 text-xs animate-in fade-in">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 font-bold text-warning">
                    <AlertOctagon className="w-4 h-4" />
                    <span>Cancellation Requested by Worker</span>
                  </div>
                  <Badge variant="warning">PENDING REVIEW</Badge>
                </div>
                <div className="text-foreground">
                  <span className="text-muted-foreground">Requested by: </span>
                  <span className="font-semibold text-foreground">
                    {selectedSaleDetail.cancellationRequest.requester?.name || selectedSaleDetail.cancellationRequest.requester?.email || "Worker"}
                  </span>
                </div>
                <div className="p-2.5 rounded-xl bg-card border border-border text-foreground">
                  <span className="text-muted-foreground text-[11px] block mb-0.5">Worker Message / Stated Reason:</span>
                  <p className="italic font-medium">&quot;{selectedSaleDetail.cancellationRequest.reason}&quot;</p>
                </div>
                <Button
                  size="sm"
                  variant="primary"
                  className="w-full font-bold cursor-pointer"
                  onClick={() => {
                    setSelectedSaleDetail(null);
                    setActiveTab("cancellations");
                  }}
                >
                  Review in Cancellation Queue
                </Button>
              </div>
            )}

            {/* Quick Summary Pill */}
            <div className="p-3 rounded-2xl bg-muted/40 border border-border space-y-2">
              <div className="flex justify-between">
                <span className="text-muted-foreground">Sale Date</span>
                <span className="font-bold text-foreground">
                  {new Date(selectedSaleDetail.saleDate).toLocaleString()}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Payment Method</span>
                <Badge variant="outline">{selectedSaleDetail.paymentMethod}</Badge>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Status</span>
                <Badge
                  variant={
                    selectedSaleDetail.status === "VOIDED"
                      ? "destructive"
                      : selectedSaleDetail.balanceDue > 0
                      ? "warning"
                      : "success"
                  }
                >
                  {selectedSaleDetail.status}
                </Badge>
              </div>
            </div>

            {/* Line Items */}
            <div>
              <h4 className="font-bold text-foreground mb-2">Line Items (FIFO Allocated)</h4>
              <div className="space-y-2">
                {selectedSaleDetail.saleItems.map((item) => (
                  <div
                    key={item.id}
                    className="p-2.5 rounded-xl bg-card border border-border flex items-center justify-between"
                  >
                    <div>
                      <div className="font-bold text-foreground">{item.product.name}</div>
                      <div className="text-[11px] text-muted-foreground">
                        Batch: {item.batch.reference} • {item.quantity} units @ {formatCurrency(item.unitPrice)}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="font-semibold text-foreground">
                        {formatCurrency(item.revenue)}
                      </div>
                      <div className="text-[11px] text-success">
                        +{formatCurrency(item.profit)} profit
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Financial Summary */}
            <div className="p-3 rounded-2xl bg-muted/20 border border-border space-y-1.5">
              <div className="flex justify-between text-muted-foreground">
                <span>Subtotal</span>
                <span>{formatCurrency(selectedSaleDetail.subtotal)}</span>
              </div>
              {selectedSaleDetail.discount > 0 && (
                <div className="flex justify-between text-success">
                  <span>Discount</span>
                  <span>-{formatCurrency(selectedSaleDetail.discount)}</span>
                </div>
              )}
              <div className="flex justify-between font-semibold text-sm text-foreground pt-1 border-t border-border">
                <span>Total Amount</span>
                <span className="text-primary">{formatCurrency(selectedSaleDetail.totalAmount)}</span>
              </div>
              <div className="flex justify-between text-success">
                <span>Total Amount Paid</span>
                <span>{formatCurrency(selectedSaleDetail.amountPaid)}</span>
              </div>
              {selectedSaleDetail.balanceDue > 0 && (
                <div className="flex justify-between text-warning font-bold">
                  <span>Balance Due</span>
                  <span>{formatCurrency(selectedSaleDetail.balanceDue)}</span>
                </div>
              )}
            </div>

            {/* Linked Refund History (Non-destructive Reversals) */}
            {selectedSaleDetail.refunds && selectedSaleDetail.refunds.length > 0 && (
              <div className="space-y-2">
                <h4 className="font-bold text-foreground flex items-center justify-between">
                  <span>Recorded Refunds ({selectedSaleDetail.refunds.length})</span>
                  <span className="text-xs font-semibold text-destructive">
                    -{formatCurrency(
                      selectedSaleDetail.refunds.reduce((s, r) => s + Number(r.refundAmount || 0), 0)
                    )}
                  </span>
                </h4>
                <div className="space-y-2">
                  {selectedSaleDetail.refunds.map((ref) => (
                    <div
                      key={ref.id}
                      className="p-2.5 rounded-xl bg-destructive/5 border border-destructive/20 text-xs space-y-1"
                    >
                      <div className="flex items-center justify-between font-semibold text-foreground">
                        <span>{ref.refundMethod.replace(/_/g, " ")}</span>
                        <span className="text-destructive">-{formatCurrency(ref.refundAmount)}</span>
                      </div>
                      {ref.reason && <div className="text-muted-foreground">{ref.reason}</div>}
                      <div className="flex flex-wrap gap-2 text-[11px] text-muted-foreground">
                        {ref.cashRefunded > 0 && <span>Cash Out: {formatCurrency(ref.cashRefunded)}</span>}
                        {ref.creditApplied > 0 && <span>Balance Credit: {formatCurrency(ref.creditApplied)}</span>}
                        {ref.returnedCogs > 0 && <span>Restocked COGS: {formatCurrency(ref.returnedCogs)}</span>}
                        {ref.refundDate && <span>{new Date(ref.refundDate).toLocaleDateString()}</span>}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Actions: Print Receipt, Record Refund & Void */}
            <div className="pt-2 flex flex-wrap gap-2.5">
              <Button
                variant="outline"
                size="md"
                className="flex-1"
                onClick={() => {
                  setReceiptSale(selectedSaleDetail);
                }}
              >
                <Printer className="w-4 h-4 mr-2" />
                Print Receipt
              </Button>

              {selectedSaleDetail.status !== "VOIDED" &&
                selectedSaleDetail.saleItems.some(
                  (it) => it.quantity - getRefundedQtyForLine(selectedSaleDetail, it.id) > 0
                ) && (
                  <Button
                    variant="secondary"
                    size="md"
                    className="flex-1"
                    onClick={() => openRefundSheet(selectedSaleDetail)}
                  >
                    <RotateCcw className="w-4 h-4 mr-2" />
                    Record Refund
                  </Button>
                )}

              {selectedSaleDetail.status !== "VOIDED" && (
                <Button
                  variant="destructive"
                  size="md"
                  className="flex-1"
                  onClick={() => setVoidSaleTarget(selectedSaleDetail)}
                >
                  Void Sale
                </Button>
              )}
            </div>

            {/* Record Feedback entry point */}
            <div className="pt-1">
              <Button
                variant="outline"
                size="sm"
                className="w-full flex items-center justify-center gap-1.5"
                onClick={() => {
                  const s = selectedSaleDetail;
                  setSelectedSaleDetail(null);
                  const custParam = s.customerId ? `customerId=${s.customerId}&` : "";
                  const prodParam = s.saleItems?.[0]?.productId ? `productId=${s.saleItems[0].productId}&` : "";
                  window.location.href = `/feedback?${custParam}${prodParam}saleId=${s.id}&record=true`;
                }}
              >
                <MessageSquare className="w-3.5 h-3.5 mr-1.5" />
                Record Customer Feedback for this Sale
              </Button>
            </div>
          </div>
        )}
      </Sheet>

      {/* RECORD REFUND SHEET */}
      <Sheet
        isOpen={!!refundTargetSale}
        onClose={() => {
          if (!refundSubmitting) {
            setRefundTargetSale(null);
            setRefundError(null);
          }
        }}
        title="Record Sale Refund"
      >
        {refundTargetSale && (
          <form onSubmit={handleSubmitRefund} className="space-y-4 text-xs">
            <div className="p-3 rounded-xl bg-muted/25 border border-border text-muted-foreground leading-relaxed">
              Refunds reverse revenue proportionally (including allocated discounts) without altering
              historical sale values. Original total:{" "}
              <span className="font-semibold text-foreground">
                {formatCurrency(refundTargetSale.totalAmount)}
              </span>
              {refundTargetSale.discount > 0 && (
                <span> (Discount applied: {formatCurrency(refundTargetSale.discount)})</span>
              )}
            </div>

            <div className="space-y-2">
              <label className="block font-semibold text-foreground">
                Items &amp; Quantities to Refund
              </label>
              <div className="space-y-2">
                {refundTargetSale.saleItems.map((item) => {
                  const alreadyRefunded = getRefundedQtyForLine(refundTargetSale, item.id);
                  const maxQty = Math.max(0, item.quantity - alreadyRefunded);
                  const qty = refundQuantities[item.id] ?? 0;

                  return (
                    <div
                      key={item.id}
                      className="p-2.5 rounded-xl bg-card border border-border flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-foreground truncate">{item.product.name}</div>
                        <div className="text-[11px] text-muted-foreground">
                          Sold: {item.quantity} · Already refunded: {alreadyRefunded} · Max remaining: {maxQty}
                        </div>
                      </div>
                      <input
                        type="number"
                        min={0}
                        max={maxQty}
                        step={1}
                        disabled={maxQty <= 0 || refundSubmitting}
                        value={qty}
                        onChange={(e) => {
                          const raw = parseInt(e.target.value || "0", 10);
                          const clamped = Number.isNaN(raw)
                            ? 0
                            : Math.max(0, Math.min(maxQty, raw));
                          setRefundQuantities((prev) => ({ ...prev, [item.id]: clamped }));
                        }}
                        className="w-20 rounded-lg border border-border bg-background px-2.5 py-1.5 text-right font-semibold text-foreground"
                        aria-label={`Refund quantity for ${item.product.name}`}
                      />
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Select
                label="Inventory Return Condition"
                value={refundCondition}
                onChange={(e) =>
                  setRefundCondition(e.target.value as "RESALABLE" | "DAMAGED" | "NO_RETURN")
                }
                options={[
                  { value: "RESALABLE", label: "Resalable (Restock FIFO Lot)" },
                  { value: "DAMAGED", label: "Damaged (No Restock / Keep COGS)" },
                  { value: "NO_RETURN", label: "No Physical Return (Goodwill / Partial)" },
                ]}
              />

              <Select
                label="Refund Settlement Method"
                value={refundMethod}
                onChange={(e) =>
                  setRefundMethod(
                    e.target.value as
                      | "CASH"
                      | "MOBILE_MONEY"
                      | "BANK_TRANSFER"
                      | "CUSTOMER_CREDIT"
                  )
                }
                options={[
                  { value: "CASH", label: "Cash Payout" },
                  { value: "MOBILE_MONEY", label: "Mobile Money Payout" },
                  { value: "BANK_TRANSFER", label: "Bank Transfer Payout" },
                  { value: "CUSTOMER_CREDIT", label: "Credit Customer Balance" },
                ]}
              />
            </div>

            <Textarea
              label="Refund Reason (Required)"
              rows={2}
              required
              placeholder="e.g., Customer returned unopened bottle, Wrong scent delivered..."
              value={refundReason}
              onChange={(e) => setRefundReason(e.target.value)}
            />

            {refundError && (
              <div className="p-2.5 rounded-xl bg-destructive/10 border border-destructive/30 text-destructive font-medium">
                {refundError}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                disabled={refundSubmitting}
                onClick={() => setRefundTargetSale(null)}
              >
                Cancel
              </Button>
              <Button type="submit" variant="destructive" isLoading={refundSubmitting}>
                Confirm Refund
              </Button>
            </div>
          </form>
        )}
      </Sheet>

      {/* CONFIRM VOID DIALOG */}
      <ConfirmDialog
        isOpen={!!voidSaleTarget}
        title="Void Sale Invoice?"
        message="Voiding returns all sold perfume units back to their original batch inventories and marks this transaction as cancelled."
        confirmLabel="Confirm Void Sale"
        variant="destructive"
        isLoading={voidSubmitting}
        onClose={() => setVoidSaleTarget(null)}
        onConfirm={handleVoidSale}
      />

      {/* CAMERA BARCODE SCANNER MODAL */}
      <Sheet
        isOpen={showCameraScanner}
        onClose={() => setShowCameraScanner(false)}
        size="sm"
        title={
          <span className="inline-flex items-center gap-2 text-sm font-bold text-foreground">
            <Camera className="w-4 h-4 text-primary" />
            <span>Scan Product Barcode</span>
          </span>
        }
      >
        <CameraScanner
          onScan={(code) => handleBarcodeScanned(code)}
          onClose={() => setShowCameraScanner(false)}
          hint="Position perfume box barcode inside the viewfinder"
        />
      </Sheet>

      {/* PRINTABLE / SHAREABLE RECEIPT MODAL */}
      {receiptSale && (
        <ReceiptModal
          sale={receiptSale}
          isOpen={!!receiptSale}
          onClose={() => setReceiptSale(null)}
        />
      )}
    </div>
  );
}
