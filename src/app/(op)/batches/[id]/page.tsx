"use client";

import { useState, useEffect, useCallback, use } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import dynamic from "next/dynamic";
import { formatCurrency } from "@/lib/utils";
import {
  PRODUCT_CATEGORY_GROUPS,
  PRODUCT_FINISH_OPTIONS,
  getDefaultSizeForCategory,
  getSizePresetsForCategory,
  isBeautyCategory,
} from "@/lib/catalog/product-taxonomy";
import {
  Button,
  IconButton,
  Input,
  Select,
  Textarea,
  SearchField,
  Sheet,
  Card,
  MetricCard,
  Badge,
  Money,
  ConfirmDialog,
} from "@/components/ui";
import {
  Layers,
  ArrowLeft,
  Plus,
  Package,
  CheckCheck,
  AlertTriangle,
  Search,
  Barcode,
  Camera,
  Calendar,
  Truck,
  DollarSign,
  TrendingUp,
  X,
  Pencil,
  Boxes,
  Sparkles,
  Copy,
  Trash2,
} from "lucide-react";

const CameraScanner = dynamic(() => import("@/components/scanner/CameraScanner"), { ssr: false });

interface Product {
  id: string;
  name: string;
  sku: string | null;
  barcode: string | null;
  brand: string | null;
  size: string | null;
  shade?: string | null;
  finish?: string | null;
  category: string | null;
  sellingPriceNum?: number;
  defaultCostPriceNum?: number;
}

interface BulkDraftRow {
  localId: string;
  mode: "new" | "existing";
  productId: string;
  productLabel: string;
  name: string;
  brand: string;
  category: string;
  size: string;
  shade: string;
  finish: string;
  sellingPrice: string;
  unitCost: string;
  quantityPurchased: string;
}

function createEmptyBulkRow(defaultCategory = "Perfumes"): BulkDraftRow {
  return {
    localId: `row-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    mode: "new",
    productId: "",
    productLabel: "",
    name: "",
    brand: "",
    category: defaultCategory,
    size: getDefaultSizeForCategory(defaultCategory),
    shade: "",
    finish: "",
    sellingPrice: "",
    unitCost: "",
    quantityPurchased: "1",
  };
}

interface BatchItem {
  id: string;
  batchId: string;
  productId: string;
  quantityPurchased: number;
  quantityRemaining: number;
  unitCost: number;
  totalCost: number;
  isZeroCostConfirmed?: boolean;
  zeroCostConfirmationReason?: string | null;
  product: Product;
}

interface Batch {
  id: string;
  reference: string;
  purchaseDate: string;
  status: "ACTIVE" | "COMPLETED" | "ARCHIVED";
  purchaseCost: number;
  additionalCosts: number;
  totalInvestment: number;
  notes: string | null;
  supplier?: { id: string; name: string } | null;
  batchItems: BatchItem[];
}

export default function BatchDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const router = useRouter();
  const { id: batchId } = use(params);
  const [batch, setBatch] = useState<Batch | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Close Batch Confirm
  const [showCloseConfirm, setShowCloseConfirm] = useState(false);
  const [closing, setClosing] = useState(false);

  // Edit Additional Landed Cost & Supplier Sheet
  const [isCostSheetOpen, setIsCostSheetOpen] = useState(false);
  const [additionalCostInput, setAdditionalCostInput] = useState("");
  const [batchSupplierId, setBatchSupplierId] = useState("");
  const [suppliers, setSuppliers] = useState<{ id: string; name: string }[]>([]);
  const [costSubmitting, setCostSubmitting] = useState(false);

  // Add Item to Batch Sheet
  const [isAddItemOpen, setIsAddItemOpen] = useState(false);
  const [addMode, setAddMode] = useState<"search" | "new" | "bulk">("search");
  const [addItemSubmitting, setAddItemSubmitting] = useState(false);
  const [addItemError, setAddItemError] = useState<string | null>(null);
  const [addItemSuccess, setAddItemSuccess] = useState<string | null>(null);
  const [lastUsedCategory, setLastUsedCategory] = useState("Perfumes");

  // Search existing product state
  const [productQuery, setProductQuery] = useState("");
  const [catalogProducts, setCatalogProducts] = useState<Product[]>([]);
  const [allCatalogProducts, setAllCatalogProducts] = useState<Product[]>([]);
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);

  // Form Fields for Item
  const [itemQuantity, setItemQuantity] = useState("1");
  const [itemUnitCost, setItemUnitCost] = useState("0");
  const [itemZeroCostConfirmed, setItemZeroCostConfirmed] = useState(false);
  const [itemZeroCostReason, setItemZeroCostReason] = useState("");

  // Form Fields for Inline New Product
  const [newName, setNewName] = useState("");
  const [newBrand, setNewBrand] = useState("");
  const [newSize, setNewSize] = useState("100ml");
  const [newCategory, setNewCategory] = useState("Perfumes");
  const [newCustomCategory, setNewCustomCategory] = useState("");
  const [newShade, setNewShade] = useState("");
  const [newFinish, setNewFinish] = useState("");
  const [newSku, setNewSku] = useState("");
  const [newBarcode, setNewBarcode] = useState("");
  const [newSellingPrice, setNewSellingPrice] = useState("");

  // Multi-row Bulk Entry State
  const [bulkRows, setBulkRows] = useState<BulkDraftRow[]>([createEmptyBulkRow("Perfumes")]);
  const [bulkZeroCostConfirmed, setBulkZeroCostConfirmed] = useState(false);
  const [bulkZeroCostReason, setBulkZeroCostReason] = useState("");

  // Camera Scanner
  const [showCamera, setShowCamera] = useState(false);

  // Edit Batch Item Stock Sheet
  const [editingItem, setEditingItem] = useState<BatchItem | null>(null);
  const [editItemQty, setEditItemQty] = useState("");
  const [editItemUnitCost, setEditItemUnitCost] = useState("");
  const [editItemZeroCostConfirmed, setEditItemZeroCostConfirmed] = useState(false);
  const [editItemZeroCostReason, setEditItemZeroCostReason] = useState("");
  const [editItemReason, setEditItemReason] = useState("");
  const [editItemSubmitting, setEditItemSubmitting] = useState(false);
  const [editItemError, setEditItemError] = useState<string | null>(null);

  const fetchBatch = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/batches/${batchId}`);
      const json = await res.json();
      if (json.success) {
        setBatch(json.data);
        setAdditionalCostInput(json.data.additionalCosts?.toString() || "0");
        setBatchSupplierId(json.data.supplierId || json.data.supplier?.id || "");
      } else {
        setError(json.error || "Failed to load batch");
      }
    } catch (err: any) {
      setError(err.message || "Network error");
    } finally {
      setLoading(false);
    }
  }, [batchId]);

  useEffect(() => {
    fetchBatch();
    fetch("/api/suppliers")
      .then((r) => r.json())
      .then((j) => {
        if (j.success) setSuppliers(j.data || []);
      })
      .catch(() => {});
    fetch("/api/products?includeArchived=true")
      .then((r) => r.json())
      .then((j) => {
        if (j.success) setAllCatalogProducts(j.data || []);
      })
      .catch(() => {});
  }, [fetchBatch]);

  // Search Catalog Products
  useEffect(() => {
    if (!productQuery.trim()) {
      setCatalogProducts([]);
      return;
    }
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/products?includeArchived=true&search=${encodeURIComponent(productQuery)}`);
        const json = await res.json();
        if (json.success) setCatalogProducts(json.data || []);
      } catch (e) {}
    }, 250);
    return () => clearTimeout(timer);
  }, [productQuery]);

  const handleSaveCost = async (e: React.FormEvent) => {
    e.preventDefault();
    setCostSubmitting(true);
    try {
      const res = await fetch(`/api/batches/${batchId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          additionalCosts: parseFloat(additionalCostInput || "0"),
          supplierId: batchSupplierId || null,
        }),
      });
      const json = await res.json();
      if (json.success) {
        await fetchBatch();
        setIsCostSheetOpen(false);
      } else {
        alert(json.error || "Failed to update batch");
      }
    } catch {
      alert("Server error");
    } finally {
      setCostSubmitting(false);
    }
  };

  const handleCloseBatch = async () => {
    setClosing(true);
    try {
      const res = await fetch(`/api/batches/${batchId}/close`, { method: "POST" });
      const json = await res.json();
      if (json.success) {
        await fetchBatch();
        setShowCloseConfirm(false);
      } else {
        alert(json.error || "Failed to close batch");
      }
    } catch {
      alert("Server error");
    } finally {
      setClosing(false);
    }
  };

  const submitExistingProduct = async (keepOpen: boolean) => {
    if (!selectedProduct) return;
    setAddItemError(null);
    setAddItemSuccess(null);

    const qty = parseInt(itemQuantity, 10);
    if (isNaN(qty) || qty <= 0) {
      setAddItemError("Quantity must be greater than 0.");
      return;
    }
    const cost = parseFloat(itemUnitCost || "0");
    if (isNaN(cost) || cost < 0) {
      setAddItemError("Unit cost must be a valid non-negative number.");
      return;
    }
    if (Math.round(cost * 100) === 0 && (!itemZeroCostConfirmed || itemZeroCostReason.trim().length < 3)) {
      setAddItemError("Zero unit cost requires explicit confirmation and a brief reason (at least 3 characters).");
      return;
    }

    setAddItemSubmitting(true);
    try {
      const res = await fetch(`/api/batches/${batchId}/items`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          productId: selectedProduct.id,
          quantityPurchased: qty,
          unitCost: cost,
          isZeroCostConfirmed: Math.round(cost * 100) === 0 ? itemZeroCostConfirmed : false,
          zeroCostConfirmationReason:
            Math.round(cost * 100) === 0 ? itemZeroCostReason.trim() : undefined,
        }),
      });

      const json = await res.json();
      if (json.success) {
        await fetchBatch();
        const addedName = selectedProduct.name;
        setSelectedProduct(null);
        setProductQuery("");
        setItemQuantity("1");
        setItemZeroCostConfirmed(false);
        setItemZeroCostReason("");
        if (keepOpen) {
          setAddItemSuccess(`Added ${qty} × ${addedName}. Pick the next item below.`);
        } else {
          setIsAddItemOpen(false);
        }
      } else {
        setAddItemError(json.error || "Failed to add item to batch");
      }
    } catch (err: any) {
      setAddItemError(err.message || "Server error");
    } finally {
      setAddItemSubmitting(false);
    }
  };

  const handleAddExistingProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    await submitExistingProduct(false);
  };

  const submitNewProductToBatch = async (keepOpen: boolean) => {
    setAddItemError(null);
    setAddItemSuccess(null);

    const resolvedCategory =
      newCategory === "__custom__" ? newCustomCategory.trim() : newCategory.trim();
    if (!resolvedCategory) {
      setAddItemError("Please select or enter a product category.");
      return;
    }
    if (!newName.trim()) {
      setAddItemError("Product name is required.");
      return;
    }
    const sellPrice = parseFloat(newSellingPrice);
    if (isNaN(sellPrice) || sellPrice <= 0) {
      setAddItemError("Valid selling price is required.");
      return;
    }
    const qty = parseInt(itemQuantity, 10);
    if (isNaN(qty) || qty <= 0) {
      setAddItemError("Quantity must be greater than 0.");
      return;
    }
    const cost = parseFloat(itemUnitCost || "0");
    if (isNaN(cost) || cost < 0) {
      setAddItemError("Unit cost must be a valid non-negative number.");
      return;
    }
    if (Math.round(cost * 100) === 0 && (!itemZeroCostConfirmed || itemZeroCostReason.trim().length < 3)) {
      setAddItemError("Zero unit cost requires explicit confirmation and a brief reason (at least 3 characters).");
      return;
    }

    const beauty = isBeautyCategory(resolvedCategory);
    setAddItemSubmitting(true);
    try {
      const prodRes = await fetch("/api/products", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: newName.trim(),
          brand: newBrand.trim() || undefined,
          size: newSize.trim() || undefined,
          shade: beauty ? newShade.trim() || undefined : undefined,
          finish: beauty ? newFinish.trim() || undefined : undefined,
          category: resolvedCategory,
          sku: newSku.trim() || undefined,
          barcode: newBarcode.trim() || undefined,
          sellingPrice: sellPrice,
          defaultCostPrice: cost,
        }),
      });

      const prodJson = await prodRes.json();
      if (!prodJson.success) {
        setAddItemError(prodJson.error || "Failed to create product");
        setAddItemSubmitting(false);
        return;
      }

      const itemRes = await fetch(`/api/batches/${batchId}/items`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          productId: prodJson.data.id,
          quantityPurchased: qty,
          unitCost: cost,
          isZeroCostConfirmed: Math.round(cost * 100) === 0 ? itemZeroCostConfirmed : false,
          zeroCostConfirmationReason:
            Math.round(cost * 100) === 0 ? itemZeroCostReason.trim() : undefined,
        }),
      });

      const itemJson = await itemRes.json();
      if (itemJson.success) {
        await fetchBatch();
        setLastUsedCategory(resolvedCategory);
        const createdLabel = newName.trim();
        setAllCatalogProducts((prev) => [prodJson.data, ...prev]);
        if (keepOpen) {
          // Keep Category, Brand, Size, Selling Price, and Unit Cost prefilled for rapid variant entry
          setNewName("");
          setNewShade("");
          setNewSku("");
          setNewBarcode("");
          setItemQuantity("1");
          setItemZeroCostConfirmed(false);
          setItemZeroCostReason("");
          setAddItemSuccess(`Saved ${qty} × ${createdLabel} (${resolvedCategory}). Enter next item below.`);
        } else {
          setIsAddItemOpen(false);
          setNewName("");
          setNewBrand("");
          setNewShade("");
          setNewFinish("");
          setNewSku("");
          setNewBarcode("");
          setNewSellingPrice("");
          setItemZeroCostConfirmed(false);
          setItemZeroCostReason("");
        }
      } else {
        setAddItemError(itemJson.error || "Product created but failed to link to batch");
      }
    } catch (err: any) {
      setAddItemError(err.message || "Server error");
    } finally {
      setAddItemSubmitting(false);
    }
  };

  const handleAddNewProductToBatch = async (e: React.FormEvent) => {
    e.preventDefault();
    await submitNewProductToBatch(false);
  };

  const updateBulkRow = (localId: string, patch: Partial<BulkDraftRow>) => {
    setBulkRows((prev) =>
      prev.map((row) => (row.localId === localId ? { ...row, ...patch } : row))
    );
  };

  const duplicateBulkRow = (row: BulkDraftRow) => {
    const copy: BulkDraftRow = {
      ...row,
      localId: `row-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      shade: "",
    };
    setBulkRows((prev) => {
      const idx = prev.findIndex((r) => r.localId === row.localId);
      if (idx === -1) return [...prev, copy];
      const next = [...prev];
      next.splice(idx + 1, 0, copy);
      return next;
    });
  };

  const removeBulkRow = (localId: string) => {
    setBulkRows((prev) => (prev.length > 1 ? prev.filter((r) => r.localId !== localId) : prev));
  };

  const handleBulkSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAddItemError(null);
    setAddItemSuccess(null);

    const hasZeroCostRow = bulkRows.some((r) => {
      const c = parseFloat(r.unitCost || "0");
      return Number.isFinite(c) && Math.round(c * 100) === 0;
    });

    if (
      hasZeroCostRow &&
      (!bulkZeroCostConfirmed || bulkZeroCostReason.trim().length < 3)
    ) {
      setAddItemError(
        "One or more rows have GH₵0 unit cost. Please confirm zero cost and enter a brief reason."
      );
      return;
    }

    const payloadLines = [];
    for (let i = 0; i < bulkRows.length; i++) {
      const r = bulkRows[i];
      const qty = parseInt(r.quantityPurchased, 10);
      const cost = parseFloat(r.unitCost || "0");
      if (isNaN(qty) || qty <= 0) {
        setAddItemError(`Row ${i + 1}: Quantity must be at least 1.`);
        return;
      }
      if (isNaN(cost) || cost < 0) {
        setAddItemError(`Row ${i + 1}: Unit cost must be 0 or greater.`);
        return;
      }
      const isZero = Math.round(cost * 100) === 0;
      if (r.mode === "existing") {
        if (!r.productId) {
          setAddItemError(`Row ${i + 1}: Select an existing product.`);
          return;
        }
        payloadLines.push({
          mode: "existing",
          productId: r.productId,
          quantityPurchased: qty,
          unitCost: cost,
          isZeroCostConfirmed: isZero ? bulkZeroCostConfirmed : false,
          zeroCostConfirmationReason: isZero ? bulkZeroCostReason.trim() : undefined,
        });
      } else {
        if (!r.name.trim()) {
          setAddItemError(`Row ${i + 1}: Product name is required.`);
          return;
        }
        const sellPrice = parseFloat(r.sellingPrice);
        if (isNaN(sellPrice) || sellPrice <= 0) {
          setAddItemError(`Row ${i + 1}: Selling price must be greater than 0.`);
          return;
        }
        payloadLines.push({
          mode: "new",
          name: r.name.trim(),
          brand: r.brand.trim() || undefined,
          category: r.category.trim() || "Perfumes",
          size: r.size.trim() || undefined,
          shade: isBeautyCategory(r.category) ? r.shade.trim() || undefined : undefined,
          finish: isBeautyCategory(r.category) ? r.finish.trim() || undefined : undefined,
          sellingPrice: sellPrice,
          quantityPurchased: qty,
          unitCost: cost,
          isZeroCostConfirmed: isZero ? bulkZeroCostConfirmed : false,
          zeroCostConfirmationReason: isZero ? bulkZeroCostReason.trim() : undefined,
        });
      }
    }

    setAddItemSubmitting(true);
    try {
      const res = await fetch(`/api/batches/${batchId}/items/bulk`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ lines: payloadLines }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setAddItemError(json.error || "Failed to save bulk items");
        return;
      }

      await fetchBatch();
      fetch("/api/products?includeArchived=true")
        .then((r) => r.json())
        .then((j) => {
          if (j.success) setAllCatalogProducts(j.data || []);
        })
        .catch(() => {});
      setBulkRows([createEmptyBulkRow(lastUsedCategory)]);
      setBulkZeroCostConfirmed(false);
      setBulkZeroCostReason("");
      setIsAddItemOpen(false);
    } catch (err: any) {
      setAddItemError(err?.message || "Server error saving bulk items");
    } finally {
      setAddItemSubmitting(false);
    }
  };

  const openEditItemModal = (item: BatchItem) => {
    setEditingItem(item);
    setEditItemQty(String(item.quantityPurchased));
    setEditItemUnitCost(String(item.unitCost));
    setEditItemZeroCostConfirmed(Boolean(item.isZeroCostConfirmed));
    setEditItemZeroCostReason(item.zeroCostConfirmationReason || "");
    setEditItemReason("");
    setEditItemError(null);
  };

  const handleEditBatchItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingItem) return;
    setEditItemError(null);

    const qty = parseInt(editItemQty, 10);
    const consumed = editingItem.quantityPurchased - editingItem.quantityRemaining;
    if (isNaN(qty) || qty < 1) {
      setEditItemError("Quantity purchased must be at least 1.");
      return;
    }
    if (qty < consumed) {
      setEditItemError(
        `Cannot set quantity below ${consumed} because ${consumed} unit(s) have already been sold or deducted.`
      );
      return;
    }

    const cost = parseFloat(editItemUnitCost || "0");
    if (isNaN(cost) || cost < 0) {
      setEditItemError("Unit cost must be a valid non-negative number.");
      return;
    }

    const effectiveZeroCostP = Math.round((consumed === 0 ? cost : editingItem.unitCost) * 100);
    if (
      effectiveZeroCostP === 0 &&
      !editingItem.isZeroCostConfirmed &&
      (!editItemZeroCostConfirmed || editItemZeroCostReason.trim().length < 3)
    ) {
      setEditItemError("Zero unit cost requires explicit owner confirmation and a brief reason.");
      return;
    }

    setEditItemSubmitting(true);
    try {
      const res = await fetch(`/api/batches/${batchId}/items/${editingItem.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          quantityPurchased: qty,
          unitCost: consumed === 0 ? cost : undefined,
          isZeroCostConfirmed:
            effectiveZeroCostP === 0 ? editItemZeroCostConfirmed : undefined,
          zeroCostConfirmationReason:
            effectiveZeroCostP === 0 && editItemZeroCostReason.trim()
              ? editItemZeroCostReason.trim()
              : undefined,
          reason: editItemReason.trim() || undefined,
        }),
      });
      const json = await res.json();
      if (json.success) {
        await fetchBatch();
        setEditingItem(null);
        if (typeof window !== "undefined") {
          window.dispatchEvent(new CustomEvent("avencia:sync:batches"));
          window.dispatchEvent(new CustomEvent("avencia:sync:inventory"));
          window.dispatchEvent(new CustomEvent("avencia:sync:products"));
        }
      } else {
        setEditItemError(json.error || "Failed to update batch stock");
      }
    } catch (err: any) {
      setEditItemError(err?.message || "Server error updating batch stock");
    } finally {
      setEditItemSubmitting(false);
    }
  };

  if (loading && !batch) {
    return (
      <div className="py-24 text-center">
        <div className="w-8 h-8 border-2 border-primary border-t-transparent rounded-full animate-spin mx-auto mb-3" />
        <p className="text-xs text-muted-foreground font-semibold">Loading shipment details...</p>
      </div>
    );
  }

  if (error || !batch) {
    return (
      <div className="py-16 text-center space-y-4">
        <AlertTriangle className="w-10 h-10 text-destructive mx-auto" />
        <h2 className="text-base font-bold text-foreground">{error || "Batch not found"}</h2>
        <Button variant="outline" onClick={() => router.push("/batches")}>
          Return to Batches
        </Button>
      </div>
    );
  }

  const items = batch.batchItems || [];
  const totalPurchased = items.reduce((acc, i) => acc + (i.quantityPurchased || 0), 0);
  const totalRemaining = items.reduce((acc, i) => acc + (i.quantityRemaining || 0), 0);
  const totalSold = totalPurchased - totalRemaining;
  const sellThroughRate = totalPurchased > 0 ? Math.round((totalSold / totalPurchased) * 100) : 0;
  const isCompleted = batch.status === "COMPLETED";

  const categoryBreakdownMap = new Map<string, number>();
  for (const item of items) {
    const cat = item.product.category || "Uncategorized";
    categoryBreakdownMap.set(cat, (categoryBreakdownMap.get(cat) || 0) + 1);
  }
  const categoryBreakdownText = Array.from(categoryBreakdownMap.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([cat, count]) => `${count} ${cat}`)
    .join(" · ");

  const newResolvedCategory =
    newCategory === "__custom__" ? newCustomCategory.trim() : newCategory;
  const newIsBeauty = isBeautyCategory(newResolvedCategory);
  const newSizePresets = getSizePresetsForCategory(newResolvedCategory);

  const bulkTotalUnits = bulkRows.reduce(
    (sum, r) => sum + (parseInt(r.quantityPurchased, 10) || 0),
    0
  );
  const bulkTotalCost = bulkRows.reduce(
    (sum, r) =>
      sum + (parseInt(r.quantityPurchased, 10) || 0) * (parseFloat(r.unitCost || "0") || 0),
    0
  );
  const bulkHasZeroCost = bulkRows.some(
    (r) => r.unitCost !== "" && Math.round((parseFloat(r.unitCost || "0") || 0) * 100) === 0
  );

  return (
    <div className="space-y-6 pb-24 md:pb-8">
      {/* Top Breadcrumb & Actions Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <Link
            href="/batches"
            className="inline-flex items-center gap-1.5 text-xs font-bold text-muted-foreground hover:text-foreground transition-colors mb-1"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>All Shipments</span>
          </Link>
          <div className="flex items-center gap-3">
            <h1 className="text-2xl font-semibold tracking-tight text-foreground flex items-center gap-2">
              <Truck className="w-6 h-6 text-primary" />
              <span>{batch.reference}</span>
            </h1>
            <Badge variant={isCompleted ? "secondary" : "success"}>{batch.status}</Badge>
          </div>
          <div className="text-xs text-muted-foreground flex items-center gap-2 flex-wrap">
            <span>Purchased {new Date(batch.purchaseDate).toLocaleDateString()}</span>
            <span>•</span>
            {batch.supplier ? (
              <span className="inline-flex items-center gap-1 font-medium text-foreground">
                <Truck className="w-3.5 h-3.5 text-primary" />
                <span>Vendor:</span>
                <Link href="/suppliers" className="text-primary hover:underline font-bold">
                  {batch.supplier.name}
                </Link>
              </span>
            ) : (
              <span className="text-muted-foreground italic">No vendor assigned</span>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2">
          {!isCompleted && (
            <>
              <Button
                variant="outline"
                size="md"
                onClick={() => setIsCostSheetOpen(true)}
                className="gap-1.5"
              >
                <Pencil className="w-3.5 h-3.5" />
                <span>Edit Batch / Costs</span>
              </Button>

              <Button
                size="md"
                className="gap-2 font-bold"
                onClick={() => {
                  setSelectedProduct(null);
                  setProductQuery("");
                  setItemQuantity("1");
                  setItemUnitCost("0");
                  setNewCategory(lastUsedCategory);
                  setNewSize(getDefaultSizeForCategory(lastUsedCategory));
                  setAddItemError(null);
                  setAddItemSuccess(null);
                  setIsAddItemOpen(true);
                }}
              >
                <Plus className="w-4 h-4" />
                <span>Add Items</span>
              </Button>

              <Button
                variant="ghost"
                size="md"
                onClick={() => setShowCloseConfirm(true)}
                className="text-muted-foreground hover:text-destructive"
              >
                Close Batch
              </Button>
            </>
          )}
        </div>
      </div>

      {/* Financial & Inventory Overview */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <MetricCard
          variant="hero"
          label="Total Investment"
          value={formatCurrency(batch.totalInvestment)}
          description={`Products: ${formatCurrency(batch.purchaseCost)}`}
          icon={DollarSign}
          sparkline={[35, 48, 52, 68, 74, 88]}
        />
        <MetricCard
          label="Extra Landed Costs"
          value={formatCurrency(batch.additionalCosts)}
          description="Shipping & customs duties"
          icon={Truck}
          sparkline={[15, 22, 18, 28, 25, 32]}
        />
        <MetricCard
          label="Units Remaining"
          value={`${totalRemaining} / ${totalPurchased}`}
          description={`${totalSold} units sold`}
          icon={Boxes}
          sparkline={[100, 88, 76, 65, 52, Math.max(5, 100 - sellThroughRate)]}
        />
        <MetricCard
          label="Sell-Through"
          value={`${sellThroughRate}%`}
          description={`${totalSold} of ${totalPurchased} units cleared`}
          icon={TrendingUp}
        />
      </div>

      {/* Shipment Manifest / Items Table */}
      <Card className="p-0 overflow-hidden">
        <div className="p-4 border-b border-border flex items-center justify-between">
          <div>
            <h3 className="text-sm font-semibold text-foreground">Shipment Manifest</h3>
            <p className="text-xs text-muted-foreground mt-0.5">
              {items.length} product line{items.length === 1 ? "" : "s"}
              {categoryBreakdownText ? ` · ${categoryBreakdownText}` : ""}
            </p>
          </div>
        </div>

        {items.length === 0 ? (
          <div className="py-12 text-center text-muted-foreground">
            <p className="text-sm font-medium">No products added yet</p>
            <p className="text-xs mt-1">Click &quot;Add Items&quot; to log perfumes, lip gloss, lip liner, deodorants &amp; more</p>
          </div>
        ) : (
          <div>
            {/* Desktop Table View */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-muted/40 text-xs font-semibold text-muted-foreground border-b border-border">
                  <tr>
                    <th className="py-3 px-4">Product Line</th>
                    <th className="py-3 px-4">Category</th>
                    <th className="py-3 px-4">SKU</th>
                    <th className="py-3 px-4 text-right">Unit Cost</th>
                    <th className="py-3 px-4 text-right">Remaining Stock</th>
                    <th className="py-3 px-4">Sell-Through</th>
                    <th className="py-3 px-4 text-right">Total Cost</th>
                    {batch.status === "ACTIVE" && (
                      <th className="py-3 px-4 text-right">Actions</th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {items.map((item) => {
                    const itemProgress =
                      item.quantityPurchased > 0
                        ? Math.round(
                            ((item.quantityPurchased - item.quantityRemaining) / item.quantityPurchased) *
                              100
                          )
                        : 0;

                    return (
                      <tr key={item.id} className="hover:bg-muted/30 transition-colors">
                        <td className="py-3 px-4">
                          <div className="font-medium text-foreground">{item.product.name}</div>
                          {(item.product.shade || item.product.finish || item.product.size) && (
                            <div className="text-[11px] text-muted-foreground mt-0.5">
                              {[item.product.shade, item.product.finish, item.product.size]
                                .filter(Boolean)
                                .join(" · ")}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-4">
                          <Badge variant="outline" className="text-[10px] whitespace-nowrap">
                            {item.product.category || "Uncategorized"}
                          </Badge>
                        </td>
                        <td className="py-3 px-4 text-xs text-muted-foreground">
                          {item.product.sku || "—"}
                        </td>
                        <td className="py-3 px-4 text-right text-xs font-medium text-foreground tabular-nums">
                          <Money amount={item.unitCost} />
                        </td>
                        <td className="py-3 px-4 text-right text-xs font-semibold tabular-nums text-foreground">
                          {item.quantityRemaining} / {item.quantityPurchased}
                        </td>
                        <td className="py-3 px-4">
                          <div className="w-28 space-y-1">
                            <div className="text-[11px] text-muted-foreground tabular-nums">
                              {itemProgress}%
                            </div>
                            <div className="w-full h-1.5 bg-muted rounded overflow-hidden">
                              <div
                                className="h-full bg-primary"
                                style={{ width: `${itemProgress}%` }}
                              />
                            </div>
                          </div>
                        </td>
                        <td className="py-3 px-4 text-right text-sm font-bold text-foreground tabular-nums">
                          <Money amount={item.totalCost} />
                        </td>
                        {batch.status === "ACTIVE" && (
                          <td className="py-3 px-4 text-right">
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => openEditItemModal(item)}
                              className="h-7 px-2.5 text-xs gap-1"
                            >
                              <Pencil className="w-3 h-3" />
                              <span>Edit</span>
                            </Button>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Row View */}
            <div className="md:hidden divide-y divide-border">
              {items.map((item) => {
                const itemProgress =
                  item.quantityPurchased > 0
                    ? Math.round(
                        ((item.quantityPurchased - item.quantityRemaining) / item.quantityPurchased) *
                          100
                      )
                    : 0;

                return (
                  <div key={item.id} className="p-4 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <div className="text-sm font-medium text-foreground">{item.product.name}</div>
                          <Badge variant="outline" className="text-[10px]">
                            {item.product.category || "Uncategorized"}
                          </Badge>
                        </div>
                        <div className="text-xs text-muted-foreground mt-0.5">
                          {[item.product.shade, item.product.size].filter(Boolean).join(" • ")}
                          {(item.product.shade || item.product.size) ? " • " : ""}
                          {item.product.sku ? `SKU: ${item.product.sku} • ` : ""}
                          Unit Cost: {formatCurrency(item.unitCost)}
                        </div>
                      </div>
                      <div className="text-right">
                        <div className="text-sm font-bold text-foreground tabular-nums">
                          <Money amount={item.totalCost} />
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center justify-between text-xs text-muted-foreground pt-1 border-t border-border">
                      <span>{item.quantityRemaining} of {item.quantityPurchased} left ({itemProgress}% sold)</span>
                      {batch.status === "ACTIVE" && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => openEditItemModal(item)}
                          className="h-7 px-2.5 text-xs gap-1"
                        >
                          <Pencil className="w-3 h-3" />
                          <span>Edit</span>
                        </Button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </Card>

      {/* EDIT LANDED COST & SUPPLIER SHEET */}
      <Sheet
        isOpen={isCostSheetOpen}
        onClose={() => setIsCostSheetOpen(false)}
        title="Update Batch & Landed Costs"
        description="Add air freight/customs clearing costs and assign or reassign wholesale vendor"
      >
        <form onSubmit={handleSaveCost} className="space-y-4 pt-2">
          <Input
            label="Additional Shipping & Clearing Cost (GH₵)"
            type="number"
            step="any"
            min="0"
            value={additionalCostInput}
            onChange={(e) => setAdditionalCostInput(e.target.value)}
            required
          />

          <Select
            label="Assigned Supplier / Vendor"
            value={batchSupplierId}
            onChange={(e) => setBatchSupplierId(e.target.value)}
            options={[
              { value: "", label: "No vendor assigned (leave blank)" },
              ...suppliers.map((s) => ({ value: s.id, label: s.name })),
            ]}
          />

          <div className="pt-2 flex gap-3">
            <Button
              type="button"
              variant="outline"
              className="flex-1"
              onClick={() => setIsCostSheetOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              className="flex-1 font-semibold"
              isLoading={costSubmitting}
            >
              Save Changes
            </Button>
          </div>
        </form>
      </Sheet>

      {/* ADD ITEMS TO BATCH SHEET */}
      <Sheet
        isOpen={isAddItemOpen}
        onClose={() => setIsAddItemOpen(false)}
        title="Add Inventory Items to Shipment"
        description="Pick existing SKUs, create a new product, or enter multiple rows at once"
      >
        <div className="space-y-4 pt-2">
          {addItemError && (
            <div className="p-3 rounded-xl bg-destructive/10 text-destructive text-xs font-semibold flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{addItemError}</span>
            </div>
          )}

          {addItemSuccess && (
            <div className="p-3 rounded-xl bg-success/10 text-success border border-success/30 text-xs font-semibold">
              {addItemSuccess}
            </div>
          )}

          {/* Mode Switcher */}
          <div className="inline-flex p-1 bg-muted rounded-xl border border-border w-full gap-1">
            <button
              type="button"
              onClick={() => {
                setAddMode("search");
                setAddItemError(null);
              }}
              className={`flex-1 py-1.5 rounded-lg text-[11px] font-bold transition-all ${
                addMode === "search"
                  ? "bg-card text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              Existing SKU
            </button>
            <button
              type="button"
              onClick={() => {
                setAddMode("new");
                setAddItemError(null);
              }}
              className={`flex-1 py-1.5 rounded-lg text-[11px] font-bold transition-all ${
                addMode === "new"
                  ? "bg-card text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              New Product
            </button>
            <button
              type="button"
              onClick={() => {
                setAddMode("bulk");
                setAddItemError(null);
              }}
              className={`flex-1 py-1.5 rounded-lg text-[11px] font-bold transition-all ${
                addMode === "bulk"
                  ? "bg-card text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              Multi-Item ({bulkRows.length})
            </button>
          </div>

          {addMode === "search" ? (
            <form onSubmit={handleAddExistingProduct} className="space-y-4">
              {!selectedProduct ? (
                <div className="space-y-3">
                  <SearchField
                    value={productQuery}
                    onChange={setProductQuery}
                    placeholder="Search existing products by name, shade, or SKU..."
                  />

                  {catalogProducts.length > 0 && (
                    <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
                      {catalogProducts.map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => {
                            setSelectedProduct(p);
                            setItemUnitCost(p.defaultCostPriceNum?.toString() || "0");
                            setAddItemSuccess(null);
                          }}
                          className="w-full text-left p-2.5 rounded-xl border border-border/80 hover:border-primary/60 hover:bg-muted/40 transition-all flex items-center justify-between"
                        >
                          <div>
                            <div className="text-xs font-bold text-foreground">{p.name}</div>
                            <div className="text-[11px] text-muted-foreground">
                              {[p.category || "Uncategorized", p.shade, p.size, p.sku]
                                .filter(Boolean)
                                .join(" · ")}
                            </div>
                          </div>
                          <Plus className="w-4 h-4 text-primary" />
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                <div className="p-3 rounded-2xl bg-primary/10 border border-primary/30 flex items-center justify-between">
                  <div>
                    <div className="text-xs font-bold text-foreground">{selectedProduct.name}</div>
                    <div className="text-[11px] text-muted-foreground">
                      {[selectedProduct.category, selectedProduct.shade, selectedProduct.size, selectedProduct.sku && `SKU: ${selectedProduct.sku}`]
                        .filter(Boolean)
                        .join(" · ")}
                    </div>
                  </div>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => setSelectedProduct(null)}
                    className="text-xs"
                  >
                    Change
                  </Button>
                </div>
              )}

              {selectedProduct && (
                <>
                  <div className="grid grid-cols-2 gap-3">
                    <Input
                      label="Quantity Purchased (Units)"
                      type="number"
                      min="1"
                      value={itemQuantity}
                      onChange={(e) => setItemQuantity(e.target.value)}
                      required
                    />
                    <Input
                      label="Unit Wholesale Cost (GH₵)"
                      type="number"
                      step="any"
                      min="0"
                      value={itemUnitCost}
                      onChange={(e) => setItemUnitCost(e.target.value)}
                      required
                    />
                  </div>

                  {Math.round((parseFloat(itemUnitCost || "0") || 0) * 100) === 0 && (
                    <div className="p-3 rounded-xl border border-amber-500/40 bg-amber-500/10 space-y-2.5">
                      <label className="flex items-start gap-2.5 text-xs font-medium text-foreground cursor-pointer">
                        <input
                          type="checkbox"
                          checked={itemZeroCostConfirmed}
                          onChange={(e) => setItemZeroCostConfirmed(e.target.checked)}
                          className="mt-0.5 rounded border-border"
                        />
                        <span>
                          Confirm genuine zero acquisition cost (e.g., promotional sample or bonus stock). Unconfirmed zero-cost stock is blocked to protect profit reporting.
                        </span>
                      </label>
                      {itemZeroCostConfirmed && (
                        <Input
                          label="Zero-Cost Confirmation Reason"
                          value={itemZeroCostReason}
                          onChange={(e) => setItemZeroCostReason(e.target.value)}
                          placeholder="e.g., Supplier promotional bonus stock"
                          required
                        />
                      )}
                    </div>
                  )}

                  <div className="pt-2 flex flex-wrap gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => setIsAddItemOpen(false)}
                    >
                      Cancel
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      className="flex-1 font-semibold"
                      isLoading={addItemSubmitting}
                      onClick={() => submitExistingProduct(true)}
                    >
                      Save &amp; Add Next
                    </Button>
                    <Button
                      type="submit"
                      variant="primary"
                      className="flex-1 font-semibold"
                      isLoading={addItemSubmitting}
                    >
                      Add to Batch
                    </Button>
                  </div>
                </>
              )}
            </form>
          ) : addMode === "new" ? (
            <form onSubmit={handleAddNewProductToBatch} className="space-y-4">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-foreground block">
                  Category *
                </label>
                <select
                  value={newCategory}
                  onChange={(e) => {
                    const nextCat = e.target.value;
                    setNewCategory(nextCat);
                    if (nextCat !== "__custom__") {
                      setNewSize(getDefaultSizeForCategory(nextCat));
                    }
                  }}
                  className="w-full h-10 px-3 rounded-xl border border-border bg-background text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                >
                  {PRODUCT_CATEGORY_GROUPS.map((group) => (
                    <optgroup key={group.department} label={group.label}>
                      {group.categories.map((cat) => (
                        <option key={cat} value={cat}>
                          {cat}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                  <option value="__custom__">Custom Category...</option>
                </select>
                {newCategory === "__custom__" && (
                  <Input
                    value={newCustomCategory}
                    onChange={(e) => setNewCustomCategory(e.target.value)}
                    placeholder="Enter custom category"
                    required
                  />
                )}
              </div>

              <Input
                label="Product Name *"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder={
                  newIsBeauty
                    ? "e.g. Velvet Shine Lip Gloss"
                    : "e.g. Baccarat Rouge 540 Extrait"
                }
                required
              />

              <div className="grid grid-cols-2 gap-3">
                <Input
                  label="Brand / House"
                  value={newBrand}
                  onChange={(e) => setNewBrand(e.target.value)}
                  placeholder={newIsBeauty ? "e.g. Fenty / Avencia" : "e.g. MFK"}
                />
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-foreground block">
                    {newIsBeauty ? "Size / Weight" : "Size"}
                  </label>
                  <div className="flex gap-1.5">
                    <select
                      value={newSizePresets.includes(newSize) ? newSize : "__custom__"}
                      onChange={(e) => {
                        if (e.target.value !== "__custom__") {
                          setNewSize(e.target.value);
                        }
                      }}
                      className="w-24 h-10 px-1.5 rounded-xl border border-border bg-background text-[11px] text-foreground shrink-0"
                    >
                      {newSizePresets.map((preset) => (
                        <option key={preset} value={preset}>
                          {preset}
                        </option>
                      ))}
                      <option value="__custom__">Custom</option>
                    </select>
                    <Input
                      value={newSize}
                      onChange={(e) => setNewSize(e.target.value)}
                      placeholder={newIsBeauty ? "8ml" : "100ml"}
                      className="flex-1"
                    />
                  </div>
                </div>
              </div>

              {newIsBeauty && (
                <div className="grid grid-cols-2 gap-3">
                  <Input
                    label="Shade / Color"
                    value={newShade}
                    onChange={(e) => setNewShade(e.target.value)}
                    placeholder="e.g. Clear, Brown Sugar"
                  />
                  <Select
                    label="Finish"
                    value={newFinish}
                    onChange={(e) => setNewFinish(e.target.value)}
                    options={[
                      { value: "", label: "Select finish..." },
                      ...PRODUCT_FINISH_OPTIONS.map((f) => ({ value: f, label: f })),
                    ]}
                  />
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <Input
                  label="Selling Price (GH₵) *"
                  type="number"
                  step="any"
                  min="0"
                  value={newSellingPrice}
                  onChange={(e) => setNewSellingPrice(e.target.value)}
                  placeholder="0.00"
                  required
                />
                <Input
                  label="Wholesale Cost in Batch (GH₵)"
                  type="number"
                  step="any"
                  min="0"
                  value={itemUnitCost}
                  onChange={(e) => setItemUnitCost(e.target.value)}
                  placeholder="0.00"
                  required
                />
              </div>

              <Input
                label="Quantity in this Shipment (Units)"
                type="number"
                min="1"
                value={itemQuantity}
                onChange={(e) => setItemQuantity(e.target.value)}
                required
              />

              {Math.round((parseFloat(itemUnitCost || "0") || 0) * 100) === 0 && (
                <div className="p-3 rounded-xl border border-amber-500/40 bg-amber-500/10 space-y-2.5">
                  <label className="flex items-start gap-2.5 text-xs font-medium text-foreground cursor-pointer">
                    <input
                      type="checkbox"
                      checked={itemZeroCostConfirmed}
                      onChange={(e) => setItemZeroCostConfirmed(e.target.checked)}
                      className="mt-0.5 rounded border-border"
                    />
                    <span>
                      Confirm genuine zero acquisition cost (e.g., promotional sample or bonus stock).
                    </span>
                  </label>
                  {itemZeroCostConfirmed && (
                    <Input
                      label="Zero-Cost Confirmation Reason"
                      value={itemZeroCostReason}
                      onChange={(e) => setItemZeroCostReason(e.target.value)}
                      placeholder="e.g., Complimentary gift stock from vendor"
                      required
                    />
                  )}
                </div>
              )}

              <div className="pt-2 flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setIsAddItemOpen(false)}
                >
                  Cancel
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  className="flex-1 font-semibold"
                  isLoading={addItemSubmitting}
                  onClick={() => submitNewProductToBatch(true)}
                >
                  Save &amp; Add Another
                </Button>
                <Button
                  type="submit"
                  variant="primary"
                  className="flex-1 font-semibold"
                  isLoading={addItemSubmitting}
                >
                  Create &amp; Add
                </Button>
              </div>
            </form>
          ) : (
            <form onSubmit={handleBulkSubmit} className="space-y-3">
              <div className="text-[11px] text-muted-foreground">
                Add multiple perfumes, lip glosses, lip liners, or deodorants in one go. Use the copy icon on any row to duplicate settings for multiple shades.
              </div>

              <div className="space-y-3 max-h-[52vh] overflow-y-auto pr-1">
                {bulkRows.map((row, idx) => {
                  const rowIsBeauty = isBeautyCategory(row.category);
                  return (
                    <div
                      key={row.localId}
                      className="p-3 rounded-xl border border-border bg-secondary/20 space-y-2.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="text-[11px] font-bold text-foreground">
                            Row {idx + 1}
                          </span>
                          <select
                            value={row.mode}
                            onChange={(e) =>
                              updateBulkRow(row.localId, {
                                mode: e.target.value as "new" | "existing",
                              })
                            }
                            className="h-7 px-2 rounded-md border border-border bg-background text-[11px] font-medium"
                          >
                            <option value="new">New Product</option>
                            <option value="existing">Existing SKU</option>
                          </select>
                        </div>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => duplicateBulkRow(row)}
                            title="Duplicate row (great for shades)"
                            className="p-1.5 rounded-md border border-border bg-background hover:bg-muted text-muted-foreground hover:text-foreground"
                          >
                            <Copy className="w-3.5 h-3.5" />
                          </button>
                          {bulkRows.length > 1 && (
                            <button
                              type="button"
                              onClick={() => removeBulkRow(row.localId)}
                              title="Remove row"
                              className="p-1.5 rounded-md border border-border bg-background hover:bg-destructive/10 text-muted-foreground hover:text-destructive"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>

                      {row.mode === "existing" ? (
                        <select
                          value={row.productId}
                          onChange={(e) => {
                            const selected = allCatalogProducts.find(
                              (p) => p.id === e.target.value
                            );
                            updateBulkRow(row.localId, {
                              productId: e.target.value,
                              productLabel: selected?.name || "",
                              unitCost:
                                selected?.defaultCostPriceNum !== undefined
                                  ? String(selected.defaultCostPriceNum)
                                  : row.unitCost,
                            });
                          }}
                          className="w-full h-9 px-2.5 rounded-lg border border-border bg-background text-xs"
                          required
                        >
                          <option value="">Select existing product...</option>
                          {allCatalogProducts.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name} ({p.category || "Uncategorized"}
                              {p.shade ? ` · ${p.shade}` : ""}
                              {p.size ? ` · ${p.size}` : ""})
                            </option>
                          ))}
                        </select>
                      ) : (
                        <>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            <select
                              value={row.category}
                              onChange={(e) => {
                                const nextCat = e.target.value;
                                updateBulkRow(row.localId, {
                                  category: nextCat,
                                  size: getDefaultSizeForCategory(nextCat),
                                });
                              }}
                              className="w-full h-9 px-2.5 rounded-lg border border-border bg-background text-xs font-medium"
                            >
                              {PRODUCT_CATEGORY_GROUPS.map((group) => (
                                <optgroup key={group.department} label={group.label}>
                                  {group.categories.map((cat) => (
                                    <option key={cat} value={cat}>
                                      {cat}
                                    </option>
                                  ))}
                                </optgroup>
                              ))}
                            </select>
                            <Input
                              value={row.name}
                              onChange={(e) =>
                                updateBulkRow(row.localId, { name: e.target.value })
                              }
                              placeholder="Product name *"
                              className="h-9 text-xs"
                              required
                            />
                          </div>

                          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                            <Input
                              value={row.brand}
                              onChange={(e) =>
                                updateBulkRow(row.localId, { brand: e.target.value })
                              }
                              placeholder="Brand"
                              className="h-9 text-xs"
                            />
                            <Input
                              value={row.size}
                              onChange={(e) =>
                                updateBulkRow(row.localId, { size: e.target.value })
                              }
                              placeholder={rowIsBeauty ? "8ml / 1.2g" : "100ml"}
                              className="h-9 text-xs"
                            />
                            {rowIsBeauty && (
                              <Input
                                value={row.shade}
                                onChange={(e) =>
                                  updateBulkRow(row.localId, { shade: e.target.value })
                                }
                                placeholder="Shade (e.g. Nude)"
                                className="h-9 text-xs col-span-2 sm:col-span-1"
                              />
                            )}
                          </div>
                        </>
                      )}

                      <div className="grid grid-cols-3 gap-2">
                        {row.mode === "new" ? (
                          <Input
                            label="Sell Price"
                            type="number"
                            step="any"
                            min="0"
                            value={row.sellingPrice}
                            onChange={(e) =>
                              updateBulkRow(row.localId, { sellingPrice: e.target.value })
                            }
                            placeholder="GH₵"
                            className="h-9 text-xs"
                            required
                          />
                        ) : (
                          <div className="flex items-end pb-2 text-[11px] text-muted-foreground">
                            Existing SKU
                          </div>
                        )}
                        <Input
                          label="Unit Cost"
                          type="number"
                          step="any"
                          min="0"
                          value={row.unitCost}
                          onChange={(e) =>
                            updateBulkRow(row.localId, { unitCost: e.target.value })
                          }
                          placeholder="GH₵"
                          className="h-9 text-xs"
                          required
                        />
                        <Input
                          label="Qty"
                          type="number"
                          min="1"
                          value={row.quantityPurchased}
                          onChange={(e) =>
                            updateBulkRow(row.localId, {
                              quantityPurchased: e.target.value,
                            })
                          }
                          className="h-9 text-xs"
                          required
                        />
                      </div>
                    </div>
                  );
                })}
              </div>

              <Button
                type="button"
                variant="outline"
                size="sm"
                className="w-full gap-1.5"
                onClick={() =>
                  setBulkRows((prev) => [
                    ...prev,
                    createEmptyBulkRow(prev[prev.length - 1]?.category || lastUsedCategory),
                  ])
                }
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Another Row</span>
              </Button>

              {bulkHasZeroCost && (
                <div className="p-3 rounded-xl border border-amber-500/40 bg-amber-500/10 space-y-2">
                  <label className="flex items-start gap-2 text-xs font-medium text-foreground cursor-pointer">
                    <input
                      type="checkbox"
                      checked={bulkZeroCostConfirmed}
                      onChange={(e) => setBulkZeroCostConfirmed(e.target.checked)}
                      className="mt-0.5 rounded border-border"
                    />
                    <span>Confirm genuine zero cost for GH₵0 rows.</span>
                  </label>
                  {bulkZeroCostConfirmed && (
                    <Input
                      value={bulkZeroCostReason}
                      onChange={(e) => setBulkZeroCostReason(e.target.value)}
                      placeholder="Brief reason (e.g., vendor bonus items)"
                      required
                    />
                  )}
                </div>
              )}

              <div className="p-2.5 rounded-lg bg-muted/40 border border-border flex items-center justify-between text-xs">
                <span className="text-muted-foreground">
                  {bulkRows.length} line{bulkRows.length === 1 ? "" : "s"} · {bulkTotalUnits} unit
                  {bulkTotalUnits === 1 ? "" : "s"}
                </span>
                <span className="font-bold text-foreground tabular-nums">
                  {formatCurrency(Math.round(bulkTotalCost * 100) / 100)}
                </span>
              </div>

              <div className="pt-1 flex gap-3">
                <Button
                  type="button"
                  variant="outline"
                  className="flex-1"
                  onClick={() => setIsAddItemOpen(false)}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  variant="primary"
                  className="flex-1 font-semibold"
                  isLoading={addItemSubmitting}
                >
                  Save All ({bulkRows.length}) to Batch
                </Button>
              </div>
            </form>
          )}
        </div>
      </Sheet>

      {/* EDIT BATCH ITEM STOCK SHEET */}
      <Sheet
        isOpen={!!editingItem}
        onClose={() => setEditingItem(null)}
        title="Edit Batch Stock"
        description={editingItem ? `${editingItem.product.name}${editingItem.product.sku ? ` (${editingItem.product.sku})` : ""}` : ""}
      >
        {editingItem && (() => {
          const consumedUnits = editingItem.quantityPurchased - editingItem.quantityRemaining;
          const parsedQty = parseInt(editItemQty, 10);
          const validQty = !isNaN(parsedQty) && parsedQty >= Math.max(1, consumedUnits) ? parsedQty : editingItem.quantityPurchased;
          const previewRemaining = Math.max(0, validQty - consumedUnits);
          const parsedCost = parseFloat(editItemUnitCost || "0");
          const effectiveUnitCost = consumedUnits === 0 && !isNaN(parsedCost) && parsedCost >= 0 ? parsedCost : editingItem.unitCost;

          return (
            <form onSubmit={handleEditBatchItem} className="space-y-4 pt-2">
              {editItemError && (
                <div className="p-3 rounded-xl bg-destructive/10 text-destructive text-xs font-semibold flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>{editItemError}</span>
                </div>
              )}

              <div className="p-3 rounded-xl bg-muted/50 border border-border grid grid-cols-3 gap-2 text-center">
                <div>
                  <div className="text-[11px] text-muted-foreground">Purchased</div>
                  <div className="text-sm font-bold text-foreground tabular-nums">{editingItem.quantityPurchased}</div>
                </div>
                <div>
                  <div className="text-[11px] text-muted-foreground">Sold / Used</div>
                  <div className="text-sm font-bold text-foreground tabular-nums">{consumedUnits}</div>
                </div>
                <div>
                  <div className="text-[11px] text-muted-foreground">New Remaining</div>
                  <div className="text-sm font-bold text-primary tabular-nums">{previewRemaining}</div>
                </div>
              </div>

              <Input
                label="Quantity Purchased (Total Units in Shipment)"
                type="number"
                min={Math.max(1, consumedUnits)}
                value={editItemQty}
                onChange={(e) => setEditItemQty(e.target.value)}
                required
              />

              <div>
                <Input
                  label="Unit Cost in Batch (GH₵)"
                  type="number"
                  step="any"
                  min="0"
                  value={editItemUnitCost}
                  onChange={(e) => setEditItemUnitCost(e.target.value)}
                  disabled={consumedUnits > 0}
                  required
                />
                {consumedUnits > 0 && (
                  <p className="text-[11px] text-muted-foreground mt-1">
                    Unit cost is locked for FIFO integrity because {consumedUnits} unit(s) have already been consumed.
                  </p>
                )}
              </div>

              {Math.round(effectiveUnitCost * 100) === 0 && (
                <div className="p-3 rounded-xl border border-amber-500/40 bg-amber-500/10 space-y-2.5">
                  <label className="flex items-start gap-2.5 text-xs font-medium text-foreground cursor-pointer">
                    <input
                      type="checkbox"
                      checked={editItemZeroCostConfirmed}
                      onChange={(e) => setEditItemZeroCostConfirmed(e.target.checked)}
                      className="mt-0.5 rounded border-border"
                    />
                    <span>
                      Confirm genuine zero acquisition cost for this batch item.
                    </span>
                  </label>
                  {editItemZeroCostConfirmed && (
                    <Input
                      label="Zero-Cost Confirmation Reason"
                      value={editItemZeroCostReason}
                      onChange={(e) => setEditItemZeroCostReason(e.target.value)}
                      placeholder="e.g., Vendor bonus stock"
                      required
                    />
                  )}
                </div>
              )}

              <div className="p-2.5 rounded-lg bg-muted/30 border border-border flex items-center justify-between text-xs">
                <span className="text-muted-foreground">Updated Line Total Cost</span>
                <span className="font-bold text-foreground tabular-nums">
                  {formatCurrency(Math.round(validQty * effectiveUnitCost * 100) / 100)}
                </span>
              </div>

              <Input
                label="Reason / Note (Optional)"
                value={editItemReason}
                onChange={(e) => setEditItemReason(e.target.value)}
                placeholder="e.g., Recounted shipment cartons"
              />

              <div className="pt-2 flex gap-3">
                <Button
                  type="button"
                  variant="outline"
                  className="flex-1"
                  onClick={() => setEditingItem(null)}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  variant="primary"
                  className="flex-1 font-semibold"
                  isLoading={editItemSubmitting}
                >
                  Save Stock
                </Button>
              </div>
            </form>
          );
        })()}
      </Sheet>

      {/* CLOSE BATCH CONFIRM DIALOG */}
      <ConfirmDialog
        isOpen={showCloseConfirm}
        title="Mark Shipment as Completed?"
        message="This closes the batch for further additions. Remaining inventory units will continue to be allocated according to FIFO logic."
        confirmLabel="Complete Shipment"
        variant="primary"
        isLoading={closing}
        onClose={() => setShowCloseConfirm(false)}
        onConfirm={handleCloseBatch}
      />
    </div>
  );
}
