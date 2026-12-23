"use client";

import { useState, useEffect, useMemo, useRef } from "react";
import dynamic from "next/dynamic";
import { formatCurrency, generateProductSku } from "@/lib/utils";
import { normalizeBarcode } from "@/lib/barcode/decoder";
import { ProductImageUploader } from "@/components/products/ProductImageUploader";
import { getOptimizedProductImageUrl } from "@/lib/media/cloudinary-core";
import {
  PRODUCT_CONCENTRATIONS,
  PRODUCT_FRAGRANCE_FAMILIES,
  PRODUCT_LONGEVITY_OPTIONS,
  PRODUCT_OCCASION_OPTIONS,
  PRODUCT_SILLAGE_OPTIONS,
  formatGenderLabel,
} from "@/lib/storefront/fragrance-taxonomy";
import {
  BEAUTY_OCCASION_OPTIONS,
  PRODUCT_CATEGORY_GROUPS,
  PRODUCT_FINISH_OPTIONS,
  ALL_PRESET_CATEGORIES,
  detectSuggestedCategoryFromName,
  getDefaultSizeForCategory,
  getDepartmentForCategory,
  getSizePresetsForCategory,
  isBeautyCategory,
  isFragranceCategory,
  isProductProfileReady,
  normalizeCategoryName,
} from "@/lib/catalog/product-taxonomy";
import {
  WhatsAppStatusShareSheet,
  type ShareableProductItem,
} from "@/components/products/WhatsAppStatusShareSheet";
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
  FilterChips,
  Pagination,
  usePagination,
} from "@/components/ui";
import {
  Package,
  Plus,
  Pencil,
  Camera,
  Barcode,
  Sparkles,
  AlertTriangle,
  CheckCircle2,
  Tag,
  DollarSign,
  Layers,
  Search,
  Share2,
  X,
  Boxes,
  TrendingUp,
} from "lucide-react";

const CameraScanner = dynamic(() => import("@/components/scanner/CameraScanner"), { ssr: false });

interface Product {
  id: string;
  name: string;
  barcode: string | null;
  sku: string | null;
  description: string | null;
  category: string | null;
  brand: string | null;
  size: string | null;
  fragranceFamily?: string | null;
  fragranceNotes?: string[] | null;
  concentration?: string | null;
  occasionTags?: string[] | null;
  gender?: string | null;
  longevity?: string | null;
  sillage?: string | null;
  shade?: string | null;
  finish?: string | null;
  imageUrl?: string | null;
  sellingPriceNum: number;
  defaultCostPriceNum: number;
  lowStockThreshold: number;
  remainingStock: number;
  isLowStock: boolean;
  isActive?: boolean;
}

export default function ProductsPage() {
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Filters & Search
  const [search, setSearch] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("ALL");
  const [stockStatusFilter, setStockStatusFilter] = useState<
    "IN_STOCK" | "LOW_STOCK" | "OUT_OF_STOCK" | "ALL" | "ARCHIVED"
  >("IN_STOCK");

  // Bulk Recategorize & Share
  const [selectedProductIds, setSelectedProductIds] = useState<string[]>([]);
  const [bulkCategory, setBulkCategory] = useState("Lip Gloss");
  const [bulkCustomCategory, setBulkCustomCategory] = useState("");
  const [bulkClearPerfumeFields, setBulkClearPerfumeFields] = useState(true);
  const [bulkSubmitting, setBulkSubmitting] = useState(false);
  const [bulkNotice, setBulkNotice] = useState<string | null>(null);
  const bulkBarRef = useRef<HTMLDivElement | null>(null);
  const [sharingProduct, setSharingProduct] = useState<ShareableProductItem | null>(null);

  // Add Product Sheet
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [addSubmitting, setAddSubmitting] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);
  const [lookupInfo, setLookupInfo] = useState<string | null>(null);
  const [lookingUp, setLookingUp] = useState(false);
  const [showAddCamera, setShowAddCamera] = useState(false);

  // Add Form Fields
  const [barcode, setBarcode] = useState("");
  const [name, setName] = useState("");
  const [sku, setSku] = useState("");
  const [category, setCategory] = useState("Perfumes");
  const [addCustomCategory, setAddCustomCategory] = useState("");
  const [brand, setBrand] = useState("");
  const [size, setSize] = useState("100ml");
  const [sizeManuallyEdited, setSizeManuallyEdited] = useState(false);
  const [sellingPrice, setSellingPrice] = useState("");
  const [defaultCostPrice, setDefaultCostPrice] = useState("");
  const [lowStockThreshold, setLowStockThreshold] = useState("3");
  const [initialStock, setInitialStock] = useState("");
  const [addZeroCostConfirmed, setAddZeroCostConfirmed] = useState(false);
  const [addZeroCostReason, setAddZeroCostReason] = useState("");
  const [description, setDescription] = useState("");
  const [fragranceFamily, setFragranceFamily] = useState("");
  const [concentration, setConcentration] = useState("");
  const [fragranceNotesCsv, setFragranceNotesCsv] = useState("");
  const [occasionTagsCsv, setOccasionTagsCsv] = useState("");
  const [gender, setGender] = useState("");
  const [longevity, setLongevity] = useState("");
  const [sillage, setSillage] = useState("");
  const [shade, setShade] = useState("");
  const [finish, setFinish] = useState("");
  const [addAutofilling, setAddAutofilling] = useState(false);
  const [addAutofillMsg, setAddAutofillMsg] = useState<string | null>(null);
  const [imageUrl, setImageUrl] = useState("");
  const [addUploading, setAddUploading] = useState(false);
  const addTempUploadsRef = useRef<string[]>([]);
  const [activeBatches, setActiveBatches] = useState<Array<{ id: string; reference: string }>>([]);
  const [selectedBatchId, setSelectedBatchId] = useState("");

  // Edit Product Sheet
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [editSubmitting, setEditSubmitting] = useState(false);
  const [editUploading, setEditUploading] = useState(false);
  const editTempUploadsRef = useRef<string[]>([]);
  const [editError, setEditError] = useState<string | null>(null);

  // Edit Form Fields
  const [editBarcode, setEditBarcode] = useState("");
  const [editName, setEditName] = useState("");
  const [editSku, setEditSku] = useState("");
  const [editCategory, setEditCategory] = useState("");
  const [editCustomCategory, setEditCustomCategory] = useState("");
  const [editBrand, setEditBrand] = useState("");
  const [editSize, setEditSize] = useState("");
  const [editSellingPrice, setEditSellingPrice] = useState("");
  const [editDefaultCostPrice, setEditDefaultCostPrice] = useState("");
  const [editLowStockThreshold, setEditLowStockThreshold] = useState("3");
  const [editTargetStock, setEditTargetStock] = useState("0");
  const [editStockNote, setEditStockNote] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [editFragranceFamily, setEditFragranceFamily] = useState("");
  const [editConcentration, setEditConcentration] = useState("");
  const [editFragranceNotesCsv, setEditFragranceNotesCsv] = useState("");
  const [editOccasionTagsCsv, setEditOccasionTagsCsv] = useState("");
  const [editGender, setEditGender] = useState("");
  const [editLongevity, setEditLongevity] = useState("");
  const [editSillage, setEditSillage] = useState("");
  const [editShade, setEditShade] = useState("");
  const [editFinish, setEditFinish] = useState("");
  const [editAutofilling, setEditAutofilling] = useState(false);
  const [editAutofillMsg, setEditAutofillMsg] = useState<string | null>(null);
  const [editImageUrl, setEditImageUrl] = useState("");

  const fetchActiveBatches = async () => {
    try {
      const res = await fetch("/api/batches?status=ACTIVE");
      const json = await res.json();
      if (json.success) setActiveBatches(json.data || []);
    } catch (e) {}
  };

  const fetchProducts = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/products?includeArchived=true&search=${encodeURIComponent(search)}`);
      const json = await res.json();
      if (json.success) {
        setProducts(json.data || []);
      } else {
        setError(json.error || "Failed to load products");
      }
    } catch (err: any) {
      setError(err.message || "Network error fetching products");
    } finally {
      setLoading(false);
    }
  };

  const deepLinkProductIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const paramSearch = params.get("search");
    const paramProductId = params.get("productId");
    if (paramProductId) {
      deepLinkProductIdRef.current = paramProductId;
      setStockStatusFilter("ALL");
    }
    if (paramSearch) {
      setSearch(paramSearch);
    }
  }, []);

  useEffect(() => {
    fetchProducts();
  }, [search]);

  useEffect(() => {
    if (loading || !deepLinkProductIdRef.current) return;
    const match = products.find((p) => p.id === deepLinkProductIdRef.current);
    if (match) {
      deepLinkProductIdRef.current = null;
      openEditModal(match);
    }
  }, [products, loading]);

  // Global Add Product Header Trigger
  useEffect(() => {
    const handler = () => openAddModal();
    window.addEventListener("avencia:open-add-product", handler);
    return () => window.removeEventListener("avencia:open-add-product", handler);
  }, []);

  // Real-time synchronization: instantly refresh products when inventory, batches, or sales update
  useEffect(() => {
    const handleSync = () => {
      fetchProducts();
    };
    window.addEventListener("avencia:sync:products", handleSync);
    window.addEventListener("avencia:sync:inventory", handleSync);
    window.addEventListener("avencia:sync:sales", handleSync);
    window.addEventListener("avencia:sync:batches", handleSync);
    return () => {
      window.removeEventListener("avencia:sync:products", handleSync);
      window.removeEventListener("avencia:sync:inventory", handleSync);
      window.removeEventListener("avencia:sync:sales", handleSync);
      window.removeEventListener("avencia:sync:batches", handleSync);
    };
  }, [search]);

  const cleanupOrphanUploads = (urls: string[], keepUrl?: string | null) => {
    const unique = Array.from(new Set(urls.filter((u) => u && u !== keepUrl)));
    for (const url of unique) {
      fetch("/api/products/image-cleanup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ imageUrl: url }),
        keepalive: true,
      }).catch(() => {});
    }
  };

  const closeAddModal = () => {
    cleanupOrphanUploads(addTempUploadsRef.current);
    addTempUploadsRef.current = [];
    setIsAddOpen(false);
  };

  const closeEditModal = () => {
    cleanupOrphanUploads(editTempUploadsRef.current, editingProduct?.imageUrl || null);
    editTempUploadsRef.current = [];
    setEditingProduct(null);
  };

  const openAddModal = () => {
    addTempUploadsRef.current = [];
    setAddUploading(false);
    setAddError(null);
    setLookupInfo(null);
    setSelectedBatchId("");
    setBarcode("");
    setName("");
    setBrand("");
    setSize("100ml");
    setSizeManuallyEdited(false);
    setCategory("Perfumes");
    setAddCustomCategory("");
    setSellingPrice("");
    setDefaultCostPrice("");
    setLowStockThreshold("3");
    setInitialStock("");
    setAddZeroCostConfirmed(false);
    setAddZeroCostReason("");
    setDescription("");
    setFragranceFamily("");
    setConcentration("");
    setFragranceNotesCsv("");
    setOccasionTagsCsv("");
    setGender("");
    setLongevity("");
    setSillage("");
    setShade("");
    setFinish("");
    setAddAutofillMsg(null);
    setImageUrl("");
    setSku(generateProductSku("", "", "100ml"));
    fetchActiveBatches();
    setIsAddOpen(true);
  };

  const openEditModal = (p: Product) => {
    setEditingProduct(p);
    setEditBarcode(p.barcode || "");
    setEditName(p.name);
    setEditSku(p.sku || "");
    const normalizedCat = normalizeCategoryName(p.category) || "Perfumes";
    if (ALL_PRESET_CATEGORIES.includes(normalizedCat)) {
      setEditCategory(normalizedCat);
      setEditCustomCategory("");
    } else {
      setEditCategory("__custom__");
      setEditCustomCategory(normalizedCat);
    }
    setEditBrand(p.brand || "");
    setEditSize(p.size || "");
    setEditSellingPrice(p.sellingPriceNum ? p.sellingPriceNum.toString() : "0");
    setEditDefaultCostPrice(p.defaultCostPriceNum ? p.defaultCostPriceNum.toString() : "0");
    setEditLowStockThreshold(p.lowStockThreshold ? p.lowStockThreshold.toString() : "3");
    setEditTargetStock(String(p.remainingStock ?? 0));
    setEditStockNote("");
    setEditDescription(p.description || "");
    setEditFragranceFamily(p.fragranceFamily || "");
    setEditConcentration(p.concentration || "");
    setEditFragranceNotesCsv(Array.isArray(p.fragranceNotes) ? p.fragranceNotes.join(", ") : "");
    setEditOccasionTagsCsv(Array.isArray(p.occasionTags) ? p.occasionTags.join(", ") : "");
    setEditGender(p.gender || "");
    setEditLongevity(p.longevity || "");
    setEditSillage(p.sillage || "");
    setEditShade(p.shade || "");
    setEditFinish(p.finish || "");
    setEditAutofillMsg(null);
    setEditImageUrl(p.imageUrl || "");
    editTempUploadsRef.current = [];
    setEditUploading(false);
    setEditError(null);
  };

  const toggleCsvTag = (csv: string, tag: string, setter: (v: string) => void) => {
    const items = csv
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const exists = items.some((i) => i.toLowerCase() === tag.toLowerCase());
    const next = exists
      ? items.filter((i) => i.toLowerCase() !== tag.toLowerCase())
      : [...items, tag];
    setter(next.join(", "));
  };

  const handleAutofillProfile = async (mode: "add" | "edit") => {
    const targetName = mode === "add" ? name : editName;
    const targetBrand = mode === "add" ? brand : editBrand;
    const resolvedCategory =
      mode === "add"
        ? category === "__custom__"
          ? addCustomCategory
          : category
        : editCategory === "__custom__"
          ? editCustomCategory
          : editCategory;
    const targetSize = mode === "add" ? size : editSize;
    const targetConc = mode === "add" ? concentration : editConcentration;
    const targetShade = mode === "add" ? shade : editShade;
    const targetFinish = mode === "add" ? finish : editFinish;

    if (!targetName.trim()) {
      const msg = "Enter the product name first so AI can draft the storefront profile.";
      if (mode === "add") setAddAutofillMsg(msg);
      else setEditAutofillMsg(msg);
      return;
    }

    if (mode === "add") {
      setAddAutofilling(true);
      setAddAutofillMsg(null);
    } else {
      setEditAutofilling(true);
      setEditAutofillMsg(null);
    }

    try {
      const res = await fetch("/api/products/autofill-profile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: targetName.trim(),
          brand: targetBrand.trim() || undefined,
          category: resolvedCategory.trim() || undefined,
          size: targetSize.trim() || undefined,
          concentration: targetConc.trim() || undefined,
          shade: targetShade.trim() || undefined,
          finish: targetFinish.trim() || undefined,
        }),
      });
      const json = await res.json();
      if (!json.success || !json.data) {
        const msg = json.error || "Failed to generate storefront profile.";
        if (mode === "add") setAddAutofillMsg(msg);
        else setEditAutofillMsg(msg);
        return;
      }

      const d = json.data;
      if (mode === "add") {
        if (d.department === "BEAUTY") {
          if (d.shade) setShade(d.shade);
          if (d.finish) setFinish(d.finish);
          setGender("");
          setFragranceFamily("");
          setConcentration("");
          setLongevity("");
          setSillage("");
        } else {
          if (d.gender) setGender(d.gender);
          if (d.fragranceFamily) setFragranceFamily(d.fragranceFamily);
          if (d.concentration) setConcentration(d.concentration);
          if (d.longevity) setLongevity(d.longevity);
          if (d.sillage) setSillage(d.sillage);
        }
        if (Array.isArray(d.fragranceNotes)) setFragranceNotesCsv(d.fragranceNotes.join(", "));
        if (Array.isArray(d.occasionTags)) setOccasionTagsCsv(d.occasionTags.join(", "));
        if (d.description) setDescription(d.description);
        setAddAutofillMsg("Profile drafted. Review details before saving.");
      } else {
        if (d.department === "BEAUTY") {
          if (d.shade) setEditShade(d.shade);
          if (d.finish) setEditFinish(d.finish);
          setEditGender("");
          setEditFragranceFamily("");
          setEditConcentration("");
          setEditLongevity("");
          setEditSillage("");
        } else {
          if (d.gender) setEditGender(d.gender);
          if (d.fragranceFamily) setEditFragranceFamily(d.fragranceFamily);
          if (d.concentration) setEditConcentration(d.concentration);
          if (d.longevity) setEditLongevity(d.longevity);
          if (d.sillage) setEditSillage(d.sillage);
        }
        if (Array.isArray(d.fragranceNotes)) setEditFragranceNotesCsv(d.fragranceNotes.join(", "));
        if (Array.isArray(d.occasionTags)) setEditOccasionTagsCsv(d.occasionTags.join(", "));
        if (d.description) setEditDescription(d.description);
        setEditAutofillMsg("Profile drafted. Review details before updating.");
      }
    } catch {
      const msg = "Unable to connect to AI Auto-Fill right now.";
      if (mode === "add") setAddAutofillMsg(msg);
      else setEditAutofillMsg(msg);
    } finally {
      if (mode === "add") setAddAutofilling(false);
      else setEditAutofilling(false);
    }
  };

  // Barcode Lookup for Add Form
  const handleBarcodeLookup = async (codeToLookup?: string) => {
    const code = normalizeBarcode(codeToLookup || barcode);
    if (!code) return;

    setLookingUp(true);
    setLookupInfo(null);
    try {
      const res = await fetch(`/api/products/barcode?code=${encodeURIComponent(code)}`);
      const json = await res.json();
      if (json.success && json.data) {
        const p = json.data;
        setName(p.name || "");
        if (p.sku) setSku(p.sku);
        if (p.category) setCategory(p.category);
        if (p.brand) setBrand(p.brand);
        if (p.size) setSize(p.size);
        if (p.sellingPriceNum) setSellingPrice(p.sellingPriceNum.toString());
        if (p.defaultCostPriceNum) setDefaultCostPrice(p.defaultCostPriceNum.toString());
        if (p.lowStockThreshold) setLowStockThreshold(p.lowStockThreshold.toString());
        if (p.description) setDescription(p.description);

        setLookupInfo(
          json.source === "local"
            ? `Found existing catalog entry: ${p.name}`
            : `Details found online for: ${p.name}`
        );
      } else {
        setLookupInfo(`Barcode detected (${code}). Please complete remaining fields.`);
      }
    } catch (err: any) {
      setLookupInfo(`Barcode detected (${code}). Complete product details manually.`);
    } finally {
      setLookingUp(false);
    }
  };

  const handleAddProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    setAddError(null);

    if (!name.trim()) {
      setAddError("Product name is required.");
      return;
    }
    if (!sellingPrice || parseFloat(sellingPrice) < 0) {
      setAddError("Valid selling price is required.");
      return;
    }
    if (!defaultCostPrice || parseFloat(defaultCostPrice) < 0) {
      setAddError("Valid cost price is required.");
      return;
    }
    const parsedInitialStock = initialStock ? parseInt(initialStock, 10) : 0;
    const parsedDefaultCost = parseFloat(defaultCostPrice);
    if (
      parsedInitialStock > 0 &&
      Math.round(parsedDefaultCost * 100) === 0 &&
      (!addZeroCostConfirmed || addZeroCostReason.trim().length < 3)
    ) {
      setAddError("Initial stock with GH₵0 cost requires explicit confirmation and a brief reason (at least 3 characters).");
      return;
    }

    const resolvedAddCategory =
      category === "__custom__" ? addCustomCategory.trim() : category.trim();
    const isAddFrag = isFragranceCategory(resolvedAddCategory);

    setAddSubmitting(true);
    try {
      const res = await fetch("/api/products", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          barcode: barcode || undefined,
          name: name.trim(),
          sku: sku || undefined,
          category: resolvedAddCategory || undefined,
          brand: brand.trim() || undefined,
          size: size.trim() || undefined,
          sellingPrice: parseFloat(sellingPrice),
          defaultCostPrice: parseFloat(defaultCostPrice),
          lowStockThreshold: parseInt(lowStockThreshold || "3"),
          initialStock: initialStock ? parseInt(initialStock) : 0,
          batchId: selectedBatchId || undefined,
          description: description.trim() || undefined,
          fragranceFamily: isAddFrag ? fragranceFamily.trim() || undefined : undefined,
          concentration: isAddFrag ? concentration.trim() || undefined : undefined,
          fragranceNotes: fragranceNotesCsv
            ? fragranceNotesCsv.split(",").map((s) => s.trim()).filter(Boolean)
            : undefined,
          occasionTags: occasionTagsCsv
            ? occasionTagsCsv.split(",").map((s) => s.trim()).filter(Boolean)
            : undefined,
          gender: isAddFrag ? gender.trim() || undefined : undefined,
          longevity: isAddFrag ? longevity.trim() || undefined : undefined,
          sillage: isAddFrag ? sillage.trim() || undefined : undefined,
          shade: isBeautyCategory(resolvedAddCategory) ? shade.trim() || undefined : undefined,
          finish: isBeautyCategory(resolvedAddCategory) ? finish.trim() || undefined : undefined,
          imageUrl: imageUrl.trim() || undefined,
          isZeroCostConfirmed:
            parsedInitialStock > 0 && Math.round(parsedDefaultCost * 100) === 0
              ? addZeroCostConfirmed
              : undefined,
          zeroCostConfirmationReason:
            parsedInitialStock > 0 && Math.round(parsedDefaultCost * 100) === 0
              ? addZeroCostReason.trim()
              : undefined,
        }),
      });

      const json = await res.json();
      if (json.success) {
        cleanupOrphanUploads(addTempUploadsRef.current, imageUrl.trim() || null);
        addTempUploadsRef.current = [];
        setIsAddOpen(false);
        if (typeof window !== "undefined") {
          window.dispatchEvent(new CustomEvent("avencia:sync:products"));
          window.dispatchEvent(new CustomEvent("avencia:sync:inventory"));
        }
        fetchProducts();
      } else {
        setAddError(json.error || "Failed to create product");
      }
    } catch (err: any) {
      setAddError(err.message || "Server error creating product");
    } finally {
      setAddSubmitting(false);
    }
  };

  const handleEditProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingProduct) return;
    setEditError(null);

    if (!editName.trim()) {
      setEditError("Product name is required.");
      return;
    }
    if (!editSellingPrice || parseFloat(editSellingPrice) < 0) {
      setEditError("Valid selling price is required.");
      return;
    }

    const currentStock = editingProduct.remainingStock ?? 0;
    const parsedTargetStock = parseInt(editTargetStock, 10);
    if (isNaN(parsedTargetStock) || parsedTargetStock < 0) {
      setEditError("Stock quantity must be a non-negative whole number.");
      return;
    }

    const resolvedEditCategory =
      editCategory === "__custom__" ? editCustomCategory.trim() : editCategory.trim();
    const isEditFrag = isFragranceCategory(resolvedEditCategory);
    const isEditBeauty = isBeautyCategory(resolvedEditCategory);

    setEditSubmitting(true);
    try {
      const res = await fetch(`/api/products/${editingProduct.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          barcode: editBarcode || undefined,
          name: editName.trim(),
          sku: editSku || undefined,
          category: resolvedEditCategory || undefined,
          brand: editBrand.trim() || undefined,
          size: editSize.trim() || null,
          sellingPrice: parseFloat(editSellingPrice),
          defaultCostPrice: editDefaultCostPrice ? parseFloat(editDefaultCostPrice) : undefined,
          lowStockThreshold: parseInt(editLowStockThreshold || "3"),
          description: editDescription.trim() || null,
          fragranceFamily: isEditFrag ? editFragranceFamily.trim() || null : null,
          concentration: isEditFrag ? editConcentration.trim() || null : null,
          fragranceNotes: editFragranceNotesCsv
            ? editFragranceNotesCsv.split(",").map((s) => s.trim()).filter(Boolean)
            : [],
          occasionTags: editOccasionTagsCsv
            ? editOccasionTagsCsv.split(",").map((s) => s.trim()).filter(Boolean)
            : [],
          gender: isEditFrag ? editGender.trim() || null : null,
          longevity: isEditFrag ? editLongevity.trim() || null : null,
          sillage: isEditFrag ? editSillage.trim() || null : null,
          shade: isEditBeauty ? editShade.trim() || null : null,
          finish: isEditBeauty ? editFinish.trim() || null : null,
          imageUrl: editImageUrl.trim() || null,
        }),
      });

      const json = await res.json();
      if (!json.success) {
        setEditError(json.error || "Failed to update product");
        return;
      }

      // Clean up any intermediate temporary uploads made during this edit session that were not chosen
      cleanupOrphanUploads(editTempUploadsRef.current, editImageUrl.trim() || null);
      editTempUploadsRef.current = [];

      const stockDelta = parsedTargetStock - currentStock;
      if (stockDelta !== 0) {
        const adjRes = await fetch("/api/inventory/adjust", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            productId: editingProduct.id,
            type: stockDelta > 0 ? "ADJUSTMENT_IN" : "ADJUSTMENT_OUT",
            quantity: Math.abs(stockDelta),
            note: editStockNote.trim() || `Stock quantity edited from ${currentStock} to ${parsedTargetStock} on Products page`,
          }),
        });
        const adjJson = await adjRes.json();
        if (!adjJson.success) {
          setEditError(
            `Product details saved, but stock update failed: ${adjJson.error || "Adjustment failed"}`
          );
          fetchProducts();
          return;
        }
      }

      setEditingProduct(null);
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("avencia:sync:products"));
        if (stockDelta !== 0) {
          window.dispatchEvent(new CustomEvent("avencia:sync:inventory"));
          window.dispatchEvent(new CustomEvent("avencia:sync:batches"));
        }
      }
      fetchProducts();
    } catch (err: any) {
      setEditError(err.message || "Server error updating product");
    } finally {
      setEditSubmitting(false);
    }
  };

  const handleToggleArchive = async (p: Product) => {
    try {
      const nextActive = p.isActive === false;
      const res = await fetch(`/api/products/${p.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isActive: nextActive }),
      });
      const json = await res.json();
      if (json.success) {
        if (editingProduct?.id === p.id) {
          setEditingProduct(null);
        }
        if (typeof window !== "undefined") {
          window.dispatchEvent(new CustomEvent("avencia:sync:products"));
        }
        fetchProducts();
      } else {
        setError(json.error || "Failed to update archive status");
      }
    } catch (err: any) {
      setError(err?.message || "Server error updating product status");
    }
  };

  // Metrics (computed across active catalog products; archived excluded from active stock alerts)
  const activeProducts = useMemo(() => products.filter((p) => p.isActive !== false), [products]);
  const archivedProducts = useMemo(() => products.filter((p) => p.isActive === false), [products]);
  const inStockCount = useMemo(
    () => activeProducts.filter((p) => p.remainingStock > 0).length,
    [activeProducts]
  );
  const totalUnits = useMemo(
    () => activeProducts.reduce((sum, p) => sum + (p.remainingStock || 0), 0),
    [activeProducts]
  );
  const lowStockCount = useMemo(
    () => activeProducts.filter((p) => p.isLowStock && p.remainingStock > 0).length,
    [activeProducts]
  );
  const outOfStockCount = useMemo(
    () => activeProducts.filter((p) => p.remainingStock <= 0).length,
    [activeProducts]
  );
  const totalCostValuation = useMemo(
    () => activeProducts.reduce((sum, p) => sum + (p.remainingStock || 0) * (p.defaultCostPriceNum || 0), 0),
    [activeProducts]
  );

  // Category Options (scoped to archive/active tab)
  const scopedBaseProducts = useMemo(
    () => (stockStatusFilter === "ARCHIVED" ? archivedProducts : activeProducts),
    [stockStatusFilter, archivedProducts, activeProducts]
  );

  const categories = useMemo(() => {
    const set = new Set<string>();
    scopedBaseProducts.forEach((p) => {
      if (p.category) set.add(p.category);
    });
    return ["ALL", ...Array.from(set)];
  }, [scopedBaseProducts]);

  // Filtered List
  const filteredProducts = useMemo(() => {
    return products.filter((p) => {
      const isArchived = p.isActive === false;
      if (stockStatusFilter === "ARCHIVED") {
        if (!isArchived) return false;
      } else {
        if (isArchived) return false;
      }

      const matchCat = selectedCategory === "ALL" || p.category === selectedCategory;
      let matchStock = true;
      if (stockStatusFilter === "IN_STOCK") matchStock = p.remainingStock > 0;
      if (stockStatusFilter === "LOW_STOCK") matchStock = p.isLowStock && p.remainingStock > 0;
      if (stockStatusFilter === "OUT_OF_STOCK") matchStock = p.remainingStock <= 0;
      return matchCat && matchStock;
    });
  }, [products, selectedCategory, stockStatusFilter]);

  const productsPg = usePagination(filteredProducts, 12);

  // Smart detection for misclassified non-perfume items saved under Perfumes
  const suspectedMisclassified = useMemo(() => {
    return activeProducts
      .map((p) => ({
        product: p,
        suggestedCategory: detectSuggestedCategoryFromName(p.name, p.category),
      }))
      .filter(
        (entry): entry is { product: Product; suggestedCategory: string } =>
          Boolean(entry.suggestedCategory)
      );
  }, [activeProducts]);

  const toggleSelectProduct = (id: string) => {
    setSelectedProductIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const toggleSelectPage = () => {
    const pageIds = productsPg.paginatedItems.map((p) => p.id);
    const allSelected =
      pageIds.length > 0 && pageIds.every((id) => selectedProductIds.includes(id));
    if (allSelected) {
      setSelectedProductIds((prev) => prev.filter((id) => !pageIds.includes(id)));
    } else {
      setSelectedProductIds((prev) => Array.from(new Set([...prev, ...pageIds])));
    }
  };

  const handleBulkCategoryApply = async () => {
    const targetCategory =
      bulkCategory === "__custom__" ? bulkCustomCategory.trim() : bulkCategory.trim();
    if (!targetCategory || selectedProductIds.length === 0) return;

    setBulkSubmitting(true);
    setBulkNotice(null);
    setError(null);
    try {
      const res = await fetch("/api/products/bulk-category", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          productIds: selectedProductIds,
          category: targetCategory,
          clearFragranceFields: bulkClearPerfumeFields,
          resetDefaultPerfumeSize: bulkClearPerfumeFields,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setError(json.error || "Failed to update categories");
        return;
      }
      setBulkNotice(
        `Updated ${json.data.updatedCount} product(s) to "${json.data.category}"${
          json.data.resetSizeCount > 0
            ? ` (cleared default 100ml size on ${json.data.resetSizeCount})`
            : ""
        }.`
      );
      setSelectedProductIds([]);
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("avencia:sync:products"));
      }
      await fetchProducts();
    } catch (err: any) {
      setError(err?.message || "Server error updating categories");
    } finally {
      setBulkSubmitting(false);
    }
  };

  const addResolvedCategory =
    category === "__custom__" ? addCustomCategory.trim() : category;
  const addDepartment = getDepartmentForCategory(addResolvedCategory);
  const addSizePresets = getSizePresetsForCategory(addResolvedCategory);

  const editResolvedCategory =
    editCategory === "__custom__" ? editCustomCategory.trim() : editCategory;
  const editDepartment = getDepartmentForCategory(editResolvedCategory);
  const editSizePresets = getSizePresetsForCategory(editResolvedCategory);

  const openShareForProduct = (p: Product) => {
    setSharingProduct({
      id: p.id,
      name: p.name,
      brand: p.brand,
      category: p.category,
      size: p.size,
      shade: p.shade,
      finish: p.finish,
      concentration: p.concentration,
      description: p.description,
      imageUrl: p.imageUrl,
      sellingPrice: p.sellingPriceNum,
      currency: "GHS",
      availableQuantity: p.remainingStock,
      isActive: p.isActive,
    });
  };

  return (
    <div className="space-y-6 pb-24 md:pb-8">
      {/* Header with Title and Add Action */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">
            Product Catalog
          </h1>
          <p className="text-sm text-muted-foreground">
            SKUs, wholesale costs, margins & real-time inventory levels
          </p>
        </div>

        <Button
          onClick={openAddModal}
          size="md"
          variant="primary"
        >
          Add Product
        </Button>
      </div>

      {/* KPI Metrics Bar */}
      <div className="rounded-lg border border-border bg-card grid grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-border">
        <div className="p-4">
          <div className="text-xs font-medium text-muted-foreground mb-1">Active In Stock</div>
          <div className="text-2xl font-bold text-foreground tabular-nums">{inStockCount}</div>
          <div className="text-[11px] text-muted-foreground mt-0.5">
            {activeProducts.length} active • {archivedProducts.length} archived
          </div>
        </div>

        <div className="p-4">
          <div className="text-xs font-medium text-muted-foreground mb-1">Units in Stock</div>
          <div className="text-2xl font-bold text-foreground tabular-nums">{totalUnits}</div>
          <div className="text-[11px] text-muted-foreground mt-0.5">Physical units available</div>
        </div>

        <div className="p-4">
          <div className="text-xs font-medium text-muted-foreground mb-1">Inventory Valuation</div>
          <div className="text-2xl font-bold text-foreground tabular-nums">
            <Money amount={totalCostValuation} />
          </div>
          <div className="text-[11px] text-muted-foreground mt-0.5">At wholesale cost basis</div>
        </div>

        <div className="p-4">
          <div className="text-xs font-medium text-muted-foreground mb-1">Stock Alerts</div>
          <div className="text-2xl font-bold text-warning tabular-nums">
            {lowStockCount + outOfStockCount}
          </div>
          <div className="text-[11px] text-muted-foreground mt-0.5">
            {lowStockCount} low • {outOfStockCount} out of stock
          </div>
        </div>
      </div>

      {/* Filters Toolbar */}
      <div className="rounded-lg border border-border bg-card p-3.5 space-y-3">
        <div className="flex flex-col sm:flex-row gap-3">
          <div className="flex-1">
            <SearchField
              value={search}
              onChange={setSearch}
              placeholder="Search by product name, brand, shade, barcode or SKU..."
            />
          </div>

          <div className="flex items-center gap-2">
            <Select
              value={stockStatusFilter}
              onChange={(e) => setStockStatusFilter(e.target.value as any)}
              options={[
                { value: "IN_STOCK", label: `In Stock (${inStockCount})` },
                { value: "LOW_STOCK", label: `Low Stock (${lowStockCount})` },
                { value: "OUT_OF_STOCK", label: `Out of Stock (${outOfStockCount})` },
                { value: "ALL", label: `All Active (${activeProducts.length})` },
                { value: "ARCHIVED", label: `Archived (${archivedProducts.length})` },
              ]}
              className="w-48"
            />
          </div>
        </div>

        {/* Category Filter Chips */}
        <div className="overflow-x-auto pb-0.5 no-scrollbar">
          <FilterChips
            options={categories.map((c) => ({
              id: c,
              label: c === "ALL" ? "All Categories" : c,
              count:
                c === "ALL"
                  ? scopedBaseProducts.length
                  : scopedBaseProducts.filter((p) => p.category === c).length,
            }))}
            selected={selectedCategory}
            onChange={setSelectedCategory}
          />
        </div>
      </div>

      {/* Smart Misclassification Alert */}
      {suspectedMisclassified.length > 0 && stockStatusFilter !== "ARCHIVED" && (
        <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 text-xs">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            <div>
              <div className="font-semibold text-foreground">
                {suspectedMisclassified.length} product(s) filed under &quot;Perfumes&quot; look like Lip Gloss, Lip Liner, Deodorant, or Beauty items
              </div>
              <div className="text-muted-foreground mt-0.5">
                Examples:{" "}
                {suspectedMisclassified
                  .slice(0, 3)
                  .map((s) => `${s.product.name} → ${s.suggestedCategory}`)
                  .join(" • ")}
              </div>
            </div>
          </div>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => {
              const firstSuggested = suspectedMisclassified[0]?.suggestedCategory || "Lip Gloss";
              setBulkCategory(firstSuggested);
              setSelectedProductIds(suspectedMisclassified.map((s) => s.product.id));
              setStockStatusFilter("ALL");
              setSelectedCategory("ALL");
              bulkBarRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
            }}
            className="shrink-0 text-xs"
          >
            Select &amp; Review ({suspectedMisclassified.length})
          </Button>
        </div>
      )}

      {bulkNotice && (
        <div className="rounded-lg border border-success/40 bg-success/10 px-4 py-2.5 text-xs font-medium text-foreground flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-success shrink-0" />
            {bulkNotice}
          </span>
          <button
            type="button"
            onClick={() => setBulkNotice(null)}
            className="text-muted-foreground hover:text-foreground"
            aria-label="Dismiss notice"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Bulk Recategorize Bar */}
      {selectedProductIds.length > 0 && (
        <div
          ref={bulkBarRef}
          className="rounded-lg border border-primary/40 bg-primary/5 p-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3"
        >
          <div className="space-y-1">
            <div className="text-xs font-bold text-foreground">
              {selectedProductIds.length} product(s) selected for bulk category update
            </div>
            <label className="inline-flex items-center gap-2 text-[11px] text-muted-foreground cursor-pointer">
              <input
                type="checkbox"
                checked={bulkClearPerfumeFields}
                onChange={(e) => setBulkClearPerfumeFields(e.target.checked)}
                className="rounded border-border"
              />
              <span>
                Clear perfume-only fields &amp; reset default 100ml size (when moving to Lip Gloss, Lip Liner, Beauty, or Gifts)
              </span>
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={bulkCategory}
              onChange={(e) => setBulkCategory(e.target.value)}
              aria-label="Target category"
              className="h-9 px-3 rounded-md border border-border bg-card text-xs font-medium text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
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

            {bulkCategory === "__custom__" && (
              <Input
                value={bulkCustomCategory}
                onChange={(e) => setBulkCustomCategory(e.target.value)}
                placeholder="Enter category name"
                className="w-40 h-9 text-xs"
              />
            )}

            <Button
              type="button"
              size="sm"
              variant="primary"
              isLoading={bulkSubmitting}
              onClick={handleBulkCategoryApply}
            >
              Apply Category
            </Button>

            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => setSelectedProductIds([])}
            >
              Clear
            </Button>
          </div>
        </div>
      )}

      {/* Products Table / Clean Commercial Rows */}
      {filteredProducts.length === 0 ? (
        <div className="rounded-lg border border-border bg-card p-12 text-center text-muted-foreground">
          <p className="text-sm font-medium">No products match your criteria</p>
          <p className="text-xs mt-1 text-muted-foreground/80">Try adjusting search filters or click &quot;Add Product&quot; above</p>
        </div>
      ) : (
        <div className="rounded-lg border border-border bg-card overflow-hidden">
          {/* Desktop Table View */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-secondary/60 text-muted-foreground border-b border-border select-none">
                <tr>
                  <th className="py-3 pl-4 pr-2 w-9">
                    <input
                      type="checkbox"
                      aria-label="Select all products on page"
                      checked={
                        productsPg.paginatedItems.length > 0 &&
                        productsPg.paginatedItems.every((p) =>
                          selectedProductIds.includes(p.id)
                        )
                      }
                      onChange={toggleSelectPage}
                      className="rounded border-border"
                    />
                  </th>
                  <th className="py-3 px-3 font-medium">Product / Variant</th>
                  <th className="py-3 px-4 font-medium">Category &amp; Brand</th>
                  <th className="py-3 px-4 font-medium">Stock Status</th>
                  <th className="py-3 px-4 font-medium text-right">Cost Price</th>
                  <th className="py-3 px-4 font-medium text-right">Selling Price</th>
                  <th className="py-3 px-4 font-medium text-right">Margin</th>
                  <th className="py-3 px-4 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {productsPg.paginatedItems.map((p) => {
                  const isOutOfStock = p.remainingStock <= 0;
                  const isLow = p.isLowStock && !isOutOfStock;
                  const isSelected = selectedProductIds.includes(p.id);
                  const isBeauty = isBeautyCategory(p.category);
                  const profileReady = isProductProfileReady(p);
                  const margin =
                    p.sellingPriceNum > 0
                      ? Math.round(
                          ((p.sellingPriceNum - p.defaultCostPriceNum) / p.sellingPriceNum) * 100
                        )
                      : 0;

                  return (
                    <tr
                      key={p.id}
                      className={`hover:bg-secondary/40 transition-colors group ${
                        isSelected ? "bg-primary/5" : ""
                      }`}
                    >
                      <td className="py-3 pl-4 pr-2">
                        <input
                          type="checkbox"
                          aria-label={`Select ${p.name}`}
                          checked={isSelected}
                          onChange={() => toggleSelectProduct(p.id)}
                          className="rounded border-border"
                        />
                      </td>
                      <td className="py-3 px-3">
                        <div className="flex items-center gap-3">
                          {p.imageUrl && (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={getOptimizedProductImageUrl(p.imageUrl, "thumb") || p.imageUrl}
                              alt={p.name}
                              loading="lazy"
                              className="w-9 h-9 rounded-lg object-cover border border-border shrink-0 bg-secondary"
                            />
                          )}
                          <div>
                            <div className="font-semibold text-foreground">{p.name}</div>
                            <div className="text-[11px] text-muted-foreground mt-0.5">
                              {p.sku ? `SKU: ${p.sku}` : p.barcode ? `Barcode: ${p.barcode}` : "—"}
                              {p.size ? ` • ${p.size}` : ""}
                            </div>
                          </div>
                        </div>
                      </td>

                      <td className="py-3 px-4 text-muted-foreground">
                        <div className="font-medium text-foreground">{p.category || "Uncategorized"}</div>
                        {p.brand && <div className="text-[11px] text-muted-foreground/80">{p.brand}</div>}
                        <div className="mt-1 flex flex-wrap gap-1">
                          {isBeauty ? (
                            <>
                              {p.shade && (
                                <span className="inline-block px-1.5 py-0.5 rounded bg-secondary text-foreground text-[10px] font-medium">
                                  {p.shade}
                                </span>
                              )}
                              {p.finish && (
                                <span className="inline-block px-1.5 py-0.5 rounded bg-secondary/80 text-muted-foreground text-[10px] font-medium">
                                  {p.finish}
                                </span>
                              )}
                            </>
                          ) : (
                            formatGenderLabel(p.gender) && (
                              <span className="inline-block px-1.5 py-0.5 rounded bg-secondary text-foreground text-[10px] font-medium">
                                {formatGenderLabel(p.gender)}
                              </span>
                            )
                          )}
                          {profileReady ? (
                            <span className="inline-block px-1.5 py-0.5 rounded bg-success/10 text-success text-[10px] font-medium">
                              Profile Ready
                            </span>
                          ) : (
                            <span className="inline-block px-1.5 py-0.5 rounded bg-warning/10 text-warning text-[10px] font-medium">
                              Missing Profile
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="py-3 px-4">
                        {isOutOfStock ? (
                          <span className="inline-flex items-center gap-1.5 text-xs text-destructive font-medium">
                            <span className="w-1.5 h-1.5 rounded-full bg-destructive" />
                            Out of stock (0)
                          </span>
                        ) : isLow ? (
                          <span className="inline-flex items-center gap-1.5 text-xs text-warning font-medium">
                            <span className="w-1.5 h-1.5 rounded-full bg-warning" />
                            Low stock ({p.remainingStock})
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground font-medium">
                            <span className="w-1.5 h-1.5 rounded-full bg-success" />
                            {p.remainingStock} in stock
                          </span>
                        )}
                      </td>

                      <td className="py-3 px-4 text-right tabular-nums text-muted-foreground">
                        {formatCurrency(p.defaultCostPriceNum)}
                      </td>

                      <td className="py-3 px-4 text-right tabular-nums font-semibold text-foreground">
                        <Money amount={p.sellingPriceNum} />
                      </td>

                      <td className="py-3 px-4 text-right tabular-nums">
                        {margin > 0 ? (
                          <span className="text-success font-medium">+{margin}%</span>
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </td>

                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center gap-1">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => openShareForProduct(p)}
                            title="Share for WhatsApp Status"
                            className="gap-1"
                          >
                            <Share2 className="w-3 h-3" />
                            <span>Share</span>
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => openEditModal(p)}
                          >
                            Edit
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => handleToggleArchive(p)}
                          >
                            {p.isActive === false ? "Restore" : "Archive"}
                          </Button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Mobile High-Density Row List View */}
          <div className="md:hidden divide-y divide-border">
            {productsPg.paginatedItems.map((p) => {
              const isOutOfStock = p.remainingStock <= 0;
              const isLow = p.isLowStock && !isOutOfStock;
              const margin =
                p.sellingPriceNum > 0
                  ? Math.round(
                      ((p.sellingPriceNum - p.defaultCostPriceNum) / p.sellingPriceNum) * 100
                    )
                  : 0;

              return (
                <div key={p.id} className="p-3.5 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2.5 min-w-0">
                      <input
                        type="checkbox"
                        aria-label={`Select ${p.name}`}
                        checked={selectedProductIds.includes(p.id)}
                        onChange={() => toggleSelectProduct(p.id)}
                        className="mt-0.5 rounded border-border shrink-0"
                      />
                      <div className="min-w-0">
                        <div className="font-semibold text-foreground text-xs leading-snug">
                          {p.name}
                        </div>
                        <div className="text-[11px] text-muted-foreground mt-0.5">
                          {p.category || "Uncategorized"}
                          {p.shade ? ` • ${p.shade}` : ""}
                          {p.size ? ` • ${p.size}` : ""}
                          {p.sku && ` • SKU: ${p.sku}`}
                        </div>
                      </div>
                    </div>

                    <div className="text-right flex-shrink-0">
                      <div className="text-xs font-semibold text-foreground tabular-nums">
                        <Money amount={p.sellingPriceNum} />
                      </div>
                      {margin > 0 && (
                        <div className="text-[10px] text-success font-medium tabular-nums mt-0.5">
                          +{margin}% margin
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center justify-between pt-1 text-xs">
                    <div>
                      {isOutOfStock ? (
                        <span className="text-destructive font-medium text-[11px]">0 in stock</span>
                      ) : isLow ? (
                        <span className="text-warning font-medium text-[11px]">
                          {p.remainingStock} low stock
                        </span>
                      ) : (
                        <span className="text-muted-foreground text-[11px]">
                          {p.remainingStock} in stock
                        </span>
                      )}
                    </div>

                    <div className="inline-flex items-center gap-1.5">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => openShareForProduct(p)}
                        aria-label={`Share ${p.name}`}
                        className="gap-1"
                      >
                        <Share2 className="w-3 h-3" />
                        <span>Share</span>
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => openEditModal(p)}
                      >
                        Edit
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => handleToggleArchive(p)}
                      >
                        {p.isActive === false ? "Restore" : "Archive"}
                      </Button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
          <Pagination
            page={productsPg.page}
            pageSize={productsPg.pageSize}
            totalItems={productsPg.totalItems}
            onPageChange={productsPg.setPage}
            onPageSizeChange={productsPg.setPageSize}
            itemLabel="products"
            className="px-4 pb-4 mt-0"
          />
        </div>
      )}

      {/* ADD PRODUCT SHEET */}
      <Sheet
        isOpen={isAddOpen}
        onClose={closeAddModal}
        title="Add New Product"
        description="Add a fragrance, deodorant, lip gloss, lip liner, or beauty item to Avencia"
      >
        <form onSubmit={handleAddProduct} className="space-y-4 pt-2">
          {addError && (
            <div className="p-3 rounded-xl bg-destructive/10 text-destructive text-xs font-semibold flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{addError}</span>
            </div>
          )}

          {/* Barcode & Fast Lookup */}
          <div className="p-3 rounded-2xl bg-muted/40 border border-border space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-xs font-bold text-foreground flex items-center gap-1.5">
                <Barcode className="w-4 h-4 text-primary" />
                Barcode / Scan (Optional)
              </label>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => setShowAddCamera(true)}
                className="text-xs gap-1.5"
              >
                <Camera className="w-3.5 h-3.5 text-primary" />
                <span>Camera</span>
              </Button>
            </div>

            <div className="flex gap-2">
              <Input
                value={barcode}
                onChange={(e) => setBarcode(e.target.value)}
                placeholder="Scan or enter barcode number"
                className="flex-1"
              />
              <Button
                type="button"
                size="md"
                variant="outline"
                disabled={!barcode || lookingUp}
                isLoading={lookingUp}
                onClick={() => handleBarcodeLookup(barcode)}
              >
                Lookup
              </Button>
            </div>

            {lookupInfo && (
              <div className="text-xs font-semibold text-primary flex items-center gap-1.5 pt-1">
                <Sparkles className="w-3.5 h-3.5 shrink-0" />
                <span>{lookupInfo}</span>
              </div>
            )}
          </div>

          <Input
            label="Product Name"
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              setSku(generateProductSku(e.target.value, brand, size));
            }}
            placeholder={
              addDepartment === "BEAUTY"
                ? "e.g. Velvet Shine Lip Gloss"
                : "e.g. Sauvage Elixir Extrait de Parfum"
            }
            required
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-foreground block">
                Category
              </label>
              <select
                value={category}
                onChange={(e) => {
                  const nextCat = e.target.value;
                  setCategory(nextCat);
                  if (nextCat !== "__custom__" && !sizeManuallyEdited) {
                    const nextDefault = getDefaultSizeForCategory(nextCat);
                    setSize(nextDefault);
                    setSku(generateProductSku(name, brand, nextDefault));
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
              {category === "__custom__" && (
                <Input
                  value={addCustomCategory}
                  onChange={(e) => setAddCustomCategory(e.target.value)}
                  placeholder="Enter custom category (e.g. Hair Mist)"
                  required
                />
              )}
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-foreground block">
                {addDepartment === "BEAUTY"
                  ? "Size / Net Weight"
                  : addDepartment === "GIFTS_ACCESSORIES"
                    ? "Size / Pack"
                    : "Bottle / Pack Size"}
              </label>
              <div className="flex gap-2">
                <select
                  value={addSizePresets.includes(size) ? size : "__custom__"}
                  onChange={(e) => {
                    setSizeManuallyEdited(true);
                    if (e.target.value !== "__custom__") {
                      setSize(e.target.value);
                      setSku(generateProductSku(name, brand, e.target.value));
                    } else {
                      setSize("");
                    }
                  }}
                  className="w-28 h-10 px-2 rounded-xl border border-border bg-background text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-ring shrink-0"
                >
                  {addSizePresets.map((preset) => (
                    <option key={preset} value={preset}>
                      {preset}
                    </option>
                  ))}
                  <option value="__custom__">Custom</option>
                </select>
                <Input
                  value={size}
                  onChange={(e) => {
                    setSizeManuallyEdited(true);
                    setSize(e.target.value);
                    setSku(generateProductSku(name, brand, e.target.value));
                  }}
                  placeholder={addDepartment === "BEAUTY" ? "e.g. 8ml or 1.2g" : "e.g. 100ml"}
                  className="flex-1"
                />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <Input
              label="SKU Code"
              value={sku}
              onChange={(e) => setSku(e.target.value)}
              placeholder="e.g. SAU-ELI-100"
            />
            <Input
              label="Brand / House"
              value={brand}
              onChange={(e) => {
                setBrand(e.target.value);
                setSku(generateProductSku(name, e.target.value, size));
              }}
              placeholder={addDepartment === "BEAUTY" ? "e.g. Fenty, Avencia" : "e.g. Dior"}
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <Input
              label="Selling Price (GH₵)"
              type="number"
              step="any"
              min="0"
              value={sellingPrice}
              onChange={(e) => setSellingPrice(e.target.value)}
              placeholder="0.00"
              required
            />
            <Input
              label="Default Wholesale Cost (GH₵)"
              type="number"
              step="any"
              min="0"
              value={defaultCostPrice}
              onChange={(e) => setDefaultCostPrice(e.target.value)}
              placeholder="0.00"
              required
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <Input
              label="Low Stock Alert Threshold"
              type="number"
              min="1"
              value={lowStockThreshold}
              onChange={(e) => setLowStockThreshold(e.target.value)}
            />
            <Input
              label="Initial Opening Stock (Units)"
              type="number"
              min="0"
              value={initialStock}
              onChange={(e) => setInitialStock(e.target.value)}
              placeholder="0"
            />
          </div>

          {activeBatches.length > 0 && (
            <Select
              label="Assign to Active Shipment/Batch (Optional)"
              value={selectedBatchId}
              onChange={(e) => setSelectedBatchId(e.target.value)}
              options={[
                { value: "", label: "No batch (Direct inventory)" },
                ...activeBatches.map((b) => ({
                  value: b.id,
                  label: b.reference,
                })),
              ]}
            />
          )}

          {parseInt(initialStock || "0", 10) > 0 &&
            defaultCostPrice !== "" &&
            Math.round((parseFloat(defaultCostPrice) || 0) * 100) === 0 && (
              <div className="p-3 rounded-xl border border-amber-500/40 bg-amber-500/10 space-y-2.5">
                <label className="flex items-start gap-2.5 text-xs font-medium text-foreground cursor-pointer">
                  <input
                    type="checkbox"
                    checked={addZeroCostConfirmed}
                    onChange={(e) => setAddZeroCostConfirmed(e.target.checked)}
                    className="mt-0.5 rounded border-border"
                  />
                  <span>
                    Confirm genuine zero acquisition cost for opening stock (e.g., promotional samples or complimentary stock).
                  </span>
                </label>
                {addZeroCostConfirmed && (
                  <Input
                    label="Zero-Cost Confirmation Reason"
                    value={addZeroCostReason}
                    onChange={(e) => setAddZeroCostReason(e.target.value)}
                    placeholder="e.g., Promotional free samples from brand"
                    required
                  />
                )}
              </div>
            )}

          <div className="p-3.5 rounded-2xl border border-border bg-secondary/20 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-xs font-bold text-foreground">
                  {addDepartment === "BEAUTY"
                    ? "Storefront Beauty Profile"
                    : addDepartment === "GIFTS_ACCESSORIES"
                      ? "Storefront Product Profile"
                      : "Storefront Scent Profile"}
                </div>
                <div className="text-[11px] text-muted-foreground">
                  {addDepartment === "BEAUTY"
                    ? "Displays shade, finish & key formula details on the storefront."
                    : addDepartment === "GIFTS_ACCESSORIES"
                      ? "Describes the item and gifting appeal on the storefront."
                      : "Powers the customer Fragrance Finder & product listings."}
                </div>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                isLoading={addAutofilling}
                onClick={() => handleAutofillProfile("add")}
                className="gap-1.5 text-xs"
              >
                <Sparkles className="w-3.5 h-3.5 text-primary" />
                <span>
                  {addDepartment === "BEAUTY"
                    ? "Auto-Fill Beauty Profile"
                    : addDepartment === "GIFTS_ACCESSORIES"
                      ? "Auto-Fill Product Profile"
                      : "Auto-Fill Scent Profile"}
                </span>
              </Button>
            </div>

            {addAutofillMsg && (
              <div className="text-[11px] font-medium text-muted-foreground">
                {addAutofillMsg}
              </div>
            )}

            {addDepartment === "BEAUTY" ? (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <Input
                    label="Shade / Color"
                    value={shade}
                    onChange={(e) => setShade(e.target.value)}
                    placeholder="e.g. Crystal Clear, Nude Rose, Espresso"
                  />
                  <Select
                    label="Finish / Texture"
                    value={finish}
                    onChange={(e) => setFinish(e.target.value)}
                    options={[
                      { value: "", label: "Select finish..." },
                      ...PRODUCT_FINISH_OPTIONS.map((f) => ({ value: f, label: f })),
                      ...(finish && !PRODUCT_FINISH_OPTIONS.includes(finish)
                        ? [{ value: finish, label: finish }]
                        : []),
                    ]}
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <Input
                    label="Key Ingredients / Notes (comma-separated)"
                    value={fragranceNotesCsv}
                    onChange={(e) => setFragranceNotesCsv(e.target.value)}
                    placeholder="Vitamin E, Jojoba Oil, Vanilla"
                  />
                  <Input
                    label="Occasions (comma-separated)"
                    value={occasionTagsCsv}
                    onChange={(e) => setOccasionTagsCsv(e.target.value)}
                    placeholder="Daily, Glossy Glam, Date Night"
                  />
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {BEAUTY_OCCASION_OPTIONS.map((occ) => {
                    const active = occasionTagsCsv
                      .split(",")
                      .map((s) => s.trim().toLowerCase())
                      .includes(occ.toLowerCase());
                    return (
                      <button
                        key={occ}
                        type="button"
                        onClick={() => toggleCsvTag(occasionTagsCsv, occ, setOccasionTagsCsv)}
                        className={`px-2.5 py-1 rounded-full text-[11px] font-medium border transition-colors ${
                          active
                            ? "bg-primary text-primary-foreground border-primary"
                            : "bg-background text-muted-foreground border-border hover:border-foreground"
                        }`}
                      >
                        {occ}
                      </button>
                    );
                  })}
                </div>
              </>
            ) : addDepartment === "GIFTS_ACCESSORIES" ? (
              <>
                <Input
                  label="Occasions (comma-separated)"
                  value={occasionTagsCsv}
                  onChange={(e) => setOccasionTagsCsv(e.target.value)}
                  placeholder="Gifting, Special Event, Daily"
                />
                <div className="flex flex-wrap gap-1.5">
                  {BEAUTY_OCCASION_OPTIONS.map((occ) => {
                    const active = occasionTagsCsv
                      .split(",")
                      .map((s) => s.trim().toLowerCase())
                      .includes(occ.toLowerCase());
                    return (
                      <button
                        key={occ}
                        type="button"
                        onClick={() => toggleCsvTag(occasionTagsCsv, occ, setOccasionTagsCsv)}
                        className={`px-2.5 py-1 rounded-full text-[11px] font-medium border transition-colors ${
                          active
                            ? "bg-primary text-primary-foreground border-primary"
                            : "bg-background text-muted-foreground border-border hover:border-foreground"
                        }`}
                      >
                        {occ}
                      </button>
                    );
                  })}
                </div>
              </>
            ) : (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <Select
                    label="Target Gender"
                    value={gender}
                    onChange={(e) => setGender(e.target.value)}
                    options={[
                      { value: "", label: "Select gender..." },
                      { value: "MEN", label: "For Men" },
                      { value: "WOMEN", label: "For Women" },
                      { value: "UNISEX", label: "Unisex (Both)" },
                    ]}
                  />
                  <Select
                    label="Fragrance Family"
                    value={fragranceFamily}
                    onChange={(e) => setFragranceFamily(e.target.value)}
                    options={[
                      { value: "", label: "Select family..." },
                      ...PRODUCT_FRAGRANCE_FAMILIES.map((f) => ({ value: f, label: f })),
                      ...(fragranceFamily &&
                      !PRODUCT_FRAGRANCE_FAMILIES.some(
                        (f) => f.toLowerCase() === fragranceFamily.toLowerCase()
                      )
                        ? [{ value: fragranceFamily, label: fragranceFamily }]
                        : []),
                    ]}
                  />
                  <Select
                    label="Concentration"
                    value={concentration}
                    onChange={(e) => setConcentration(e.target.value)}
                    options={[
                      { value: "", label: "Select concentration..." },
                      ...PRODUCT_CONCENTRATIONS.map((c) => ({ value: c, label: c })),
                      ...(concentration &&
                      !PRODUCT_CONCENTRATIONS.some(
                        (c) => c.toLowerCase() === concentration.toLowerCase()
                      )
                        ? [{ value: concentration, label: concentration }]
                        : []),
                    ]}
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <Select
                    label="Longevity"
                    value={longevity}
                    onChange={(e) => setLongevity(e.target.value)}
                    options={[
                      { value: "", label: "Select longevity..." },
                      ...PRODUCT_LONGEVITY_OPTIONS.map((l) => ({ value: l, label: l })),
                    ]}
                  />
                  <Select
                    label="Projection / Sillage"
                    value={sillage}
                    onChange={(e) => setSillage(e.target.value)}
                    options={[
                      { value: "", label: "Select projection..." },
                      ...PRODUCT_SILLAGE_OPTIONS.map((s) => ({ value: s, label: s })),
                    ]}
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <Input
                    label="Key Scent Notes (comma-separated)"
                    value={fragranceNotesCsv}
                    onChange={(e) => setFragranceNotesCsv(e.target.value)}
                    placeholder="Bergamot, Oud, Vanilla"
                  />
                  <Input
                    label="Occasions (comma-separated)"
                    value={occasionTagsCsv}
                    onChange={(e) => setOccasionTagsCsv(e.target.value)}
                    placeholder="Daily, Evening, Date Night"
                  />
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {PRODUCT_OCCASION_OPTIONS.map((occ) => {
                    const active = occasionTagsCsv
                      .split(",")
                      .map((s) => s.trim().toLowerCase())
                      .includes(occ.toLowerCase());
                    return (
                      <button
                        key={occ}
                        type="button"
                        onClick={() => toggleCsvTag(occasionTagsCsv, occ, setOccasionTagsCsv)}
                        className={`px-2.5 py-1 rounded-full text-[11px] font-medium border transition-colors ${
                          active
                            ? "bg-primary text-primary-foreground border-primary"
                            : "bg-background text-muted-foreground border-border hover:border-foreground"
                        }`}
                      >
                        {occ}
                      </button>
                    );
                  })}
                </div>
              </>
            )}
          </div>

          <ProductImageUploader
            value={imageUrl}
            onChange={setImageUrl}
            productHint={name}
            onUploadingChange={setAddUploading}
            onTempUploadedUrl={(u) => addTempUploadsRef.current.push(u)}
          />

          <Textarea
            label="Storefront Description"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Describe the scent character, who wears it best, and its lasting impression..."
          />

          <div className="pt-2 flex gap-3">
            <Button
              type="button"
              variant="outline"
              size="md"
              className="flex-1"
              onClick={closeAddModal}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              size="md"
              className="flex-1"
              isLoading={addSubmitting}
              disabled={addUploading}
            >
              Save Product
            </Button>
          </div>
        </form>
      </Sheet>

      {/* EDIT PRODUCT SHEET */}
      <Sheet
        isOpen={!!editingProduct}
        onClose={closeEditModal}
        title="Edit Product"
        description={editingProduct?.name}
      >
        <form onSubmit={handleEditProduct} className="space-y-4 pt-2">
          {editError && (
            <div className="p-3 rounded-xl bg-destructive/10 text-destructive text-xs font-semibold flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{editError}</span>
            </div>
          )}

          <Input
            label="Product Name"
            value={editName}
            onChange={(e) => setEditName(e.target.value)}
            required
          />

          <div className="grid grid-cols-2 gap-3">
            <Input
              label="SKU Code"
              value={editSku}
              onChange={(e) => setEditSku(e.target.value)}
            />
            <Input
              label="Barcode"
              value={editBarcode}
              onChange={(e) => setEditBarcode(e.target.value)}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              label="Brand"
              value={editBrand}
              onChange={(e) => setEditBrand(e.target.value)}
            />
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-foreground block">
                Category
              </label>
              <select
                value={editCategory || "Perfumes"}
                onChange={(e) => {
                  const nextCat = e.target.value;
                  setEditCategory(nextCat);
                  if (nextCat !== "__custom__" && !isFragranceCategory(nextCat)) {
                    setEditFragranceFamily("");
                    setEditConcentration("");
                    setEditLongevity("");
                    setEditSillage("");
                    setEditGender("");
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
              {editCategory === "__custom__" && (
                <Input
                  value={editCustomCategory}
                  onChange={(e) => setEditCustomCategory(e.target.value)}
                  placeholder="Enter custom category"
                  required
                />
              )}
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-foreground block">
              {editDepartment === "BEAUTY"
                ? "Size / Net Weight"
                : editDepartment === "GIFTS_ACCESSORIES"
                  ? "Size / Pack"
                  : "Bottle / Pack Size"}
            </label>
            <div className="flex gap-2">
              <select
                value={editSizePresets.includes(editSize) ? editSize : "__custom__"}
                onChange={(e) => {
                  if (e.target.value !== "__custom__") {
                    setEditSize(e.target.value);
                  }
                }}
                className="w-32 h-10 px-2 rounded-xl border border-border bg-background text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-ring shrink-0"
              >
                {editSizePresets.map((preset) => (
                  <option key={preset} value={preset}>
                    {preset}
                  </option>
                ))}
                <option value="__custom__">Custom</option>
              </select>
              <Input
                value={editSize}
                onChange={(e) => setEditSize(e.target.value)}
                placeholder={editDepartment === "BEAUTY" ? "e.g. 8ml or 1.2g" : "e.g. 100ml"}
                className="flex-1"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <Input
              label="Selling Price (GH₵)"
              type="number"
              step="any"
              min="0"
              value={editSellingPrice}
              onChange={(e) => setEditSellingPrice(e.target.value)}
              required
            />
            <Input
              label="Default Cost (GH₵)"
              type="number"
              step="any"
              min="0"
              value={editDefaultCostPrice}
              onChange={(e) => setEditDefaultCostPrice(e.target.value)}
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <Input
              label="Low Stock Alert Threshold"
              type="number"
              min="1"
              value={editLowStockThreshold}
              onChange={(e) => setEditLowStockThreshold(e.target.value)}
            />
            <div>
              <Input
                label="Stock Quantity (Units)"
                type="number"
                min="0"
                value={editTargetStock}
                onChange={(e) => setEditTargetStock(e.target.value)}
              />
              {editingProduct && (() => {
                const parsed = parseInt(editTargetStock, 10);
                const diff = isNaN(parsed) ? 0 : parsed - (editingProduct.remainingStock ?? 0);
                return (
                  <p className="text-[11px] text-muted-foreground mt-1">
                    Current: {editingProduct.remainingStock ?? 0} units
                    {diff !== 0 && (
                      <span className={diff > 0 ? " text-success font-semibold" : " text-warning font-semibold"}>
                        {" "}({diff > 0 ? `+${diff}` : diff} adjustment)
                      </span>
                    )}
                  </p>
                );
              })()}
            </div>
          </div>

          {editingProduct &&
            !isNaN(parseInt(editTargetStock, 10)) &&
            parseInt(editTargetStock, 10) !== (editingProduct.remainingStock ?? 0) && (
              <Input
                label="Stock Adjustment Reason (Optional)"
                value={editStockNote}
                onChange={(e) => setEditStockNote(e.target.value)}
                placeholder="e.g., Physical stock count correction"
              />
            )}

          <div className="p-3.5 rounded-2xl border border-border bg-secondary/20 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-xs font-bold text-foreground">
                  {editDepartment === "BEAUTY"
                    ? "Storefront Beauty Profile"
                    : editDepartment === "GIFTS_ACCESSORIES"
                      ? "Storefront Product Profile"
                      : "Storefront Scent Profile"}
                </div>
                <div className="text-[11px] text-muted-foreground">
                  {editDepartment === "BEAUTY"
                    ? "Displays shade, finish & key formula details on the storefront."
                    : editDepartment === "GIFTS_ACCESSORIES"
                      ? "Describes the item and gifting appeal on the storefront."
                      : "Powers the customer Fragrance Finder & product listings."}
                </div>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                isLoading={editAutofilling}
                onClick={() => handleAutofillProfile("edit")}
                className="gap-1.5 text-xs"
              >
                <Sparkles className="w-3.5 h-3.5 text-primary" />
                <span>
                  {editDepartment === "BEAUTY"
                    ? "Auto-Fill Beauty Profile"
                    : editDepartment === "GIFTS_ACCESSORIES"
                      ? "Auto-Fill Product Profile"
                      : "Auto-Fill Scent Profile"}
                </span>
              </Button>
            </div>

            {editAutofillMsg && (
              <div className="text-[11px] font-medium text-muted-foreground">
                {editAutofillMsg}
              </div>
            )}

            {editDepartment === "BEAUTY" ? (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <Input
                    label="Shade / Color"
                    value={editShade}
                    onChange={(e) => setEditShade(e.target.value)}
                    placeholder="e.g. Crystal Clear, Nude Rose, Espresso"
                  />
                  <Select
                    label="Finish / Texture"
                    value={editFinish}
                    onChange={(e) => setEditFinish(e.target.value)}
                    options={[
                      { value: "", label: "Select finish..." },
                      ...PRODUCT_FINISH_OPTIONS.map((f) => ({ value: f, label: f })),
                      ...(editFinish && !PRODUCT_FINISH_OPTIONS.includes(editFinish)
                        ? [{ value: editFinish, label: editFinish }]
                        : []),
                    ]}
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <Input
                    label="Key Ingredients / Notes (comma-separated)"
                    value={editFragranceNotesCsv}
                    onChange={(e) => setEditFragranceNotesCsv(e.target.value)}
                    placeholder="Vitamin E, Jojoba Oil, Vanilla"
                  />
                  <Input
                    label="Occasions (comma-separated)"
                    value={editOccasionTagsCsv}
                    onChange={(e) => setEditOccasionTagsCsv(e.target.value)}
                    placeholder="Daily, Glossy Glam, Date Night"
                  />
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {BEAUTY_OCCASION_OPTIONS.map((occ) => {
                    const active = editOccasionTagsCsv
                      .split(",")
                      .map((s) => s.trim().toLowerCase())
                      .includes(occ.toLowerCase());
                    return (
                      <button
                        key={occ}
                        type="button"
                        onClick={() =>
                          toggleCsvTag(editOccasionTagsCsv, occ, setEditOccasionTagsCsv)
                        }
                        className={`px-2.5 py-1 rounded-full text-[11px] font-medium border transition-colors ${
                          active
                            ? "bg-primary text-primary-foreground border-primary"
                            : "bg-background text-muted-foreground border-border hover:border-foreground"
                        }`}
                      >
                        {occ}
                      </button>
                    );
                  })}
                </div>
              </>
            ) : editDepartment === "GIFTS_ACCESSORIES" ? (
              <>
                <Input
                  label="Occasions (comma-separated)"
                  value={editOccasionTagsCsv}
                  onChange={(e) => setEditOccasionTagsCsv(e.target.value)}
                  placeholder="Gifting, Special Event, Daily"
                />
                <div className="flex flex-wrap gap-1.5">
                  {BEAUTY_OCCASION_OPTIONS.map((occ) => {
                    const active = editOccasionTagsCsv
                      .split(",")
                      .map((s) => s.trim().toLowerCase())
                      .includes(occ.toLowerCase());
                    return (
                      <button
                        key={occ}
                        type="button"
                        onClick={() =>
                          toggleCsvTag(editOccasionTagsCsv, occ, setEditOccasionTagsCsv)
                        }
                        className={`px-2.5 py-1 rounded-full text-[11px] font-medium border transition-colors ${
                          active
                            ? "bg-primary text-primary-foreground border-primary"
                            : "bg-background text-muted-foreground border-border hover:border-foreground"
                        }`}
                      >
                        {occ}
                      </button>
                    );
                  })}
                </div>
              </>
            ) : (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <Select
                    label="Target Gender"
                    value={editGender}
                    onChange={(e) => setEditGender(e.target.value)}
                    options={[
                      { value: "", label: "Select gender..." },
                      { value: "MEN", label: "For Men" },
                      { value: "WOMEN", label: "For Women" },
                      { value: "UNISEX", label: "Unisex (Both)" },
                    ]}
                  />
                  <Select
                    label="Fragrance Family"
                    value={editFragranceFamily}
                    onChange={(e) => setEditFragranceFamily(e.target.value)}
                    options={[
                      { value: "", label: "Select family..." },
                      ...PRODUCT_FRAGRANCE_FAMILIES.map((f) => ({ value: f, label: f })),
                      ...(editFragranceFamily &&
                      !PRODUCT_FRAGRANCE_FAMILIES.some(
                        (f) => f.toLowerCase() === editFragranceFamily.toLowerCase()
                      )
                        ? [{ value: editFragranceFamily, label: editFragranceFamily }]
                        : []),
                    ]}
                  />
                  <Select
                    label="Concentration"
                    value={editConcentration}
                    onChange={(e) => setEditConcentration(e.target.value)}
                    options={[
                      { value: "", label: "Select concentration..." },
                      ...PRODUCT_CONCENTRATIONS.map((c) => ({ value: c, label: c })),
                      ...(editConcentration &&
                      !PRODUCT_CONCENTRATIONS.some(
                        (c) => c.toLowerCase() === editConcentration.toLowerCase()
                      )
                        ? [{ value: editConcentration, label: editConcentration }]
                        : []),
                    ]}
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <Select
                    label="Longevity"
                    value={editLongevity}
                    onChange={(e) => setEditLongevity(e.target.value)}
                    options={[
                      { value: "", label: "Select longevity..." },
                      ...PRODUCT_LONGEVITY_OPTIONS.map((l) => ({ value: l, label: l })),
                    ]}
                  />
                  <Select
                    label="Projection / Sillage"
                    value={editSillage}
                    onChange={(e) => setEditSillage(e.target.value)}
                    options={[
                      { value: "", label: "Select projection..." },
                      ...PRODUCT_SILLAGE_OPTIONS.map((s) => ({ value: s, label: s })),
                    ]}
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <Input
                    label="Key Scent Notes (comma-separated)"
                    value={editFragranceNotesCsv}
                    onChange={(e) => setEditFragranceNotesCsv(e.target.value)}
                    placeholder="Oud, Vanilla, Bergamot"
                  />
                  <Input
                    label="Occasions (comma-separated)"
                    value={editOccasionTagsCsv}
                    onChange={(e) => setEditOccasionTagsCsv(e.target.value)}
                    placeholder="Daily, Evening, Date Night"
                  />
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {PRODUCT_OCCASION_OPTIONS.map((occ) => {
                    const active = editOccasionTagsCsv
                      .split(",")
                      .map((s) => s.trim().toLowerCase())
                      .includes(occ.toLowerCase());
                    return (
                      <button
                        key={occ}
                        type="button"
                        onClick={() =>
                          toggleCsvTag(editOccasionTagsCsv, occ, setEditOccasionTagsCsv)
                        }
                        className={`px-2.5 py-1 rounded-full text-[11px] font-medium border transition-colors ${
                          active
                            ? "bg-primary text-primary-foreground border-primary"
                            : "bg-background text-muted-foreground border-border hover:border-foreground"
                        }`}
                      >
                        {occ}
                      </button>
                    );
                  })}
                </div>
              </>
            )}
          </div>

          <ProductImageUploader
            value={editImageUrl}
            onChange={setEditImageUrl}
            productHint={editName}
            onUploadingChange={setEditUploading}
            onTempUploadedUrl={(u) => editTempUploadsRef.current.push(u)}
          />

          <Textarea
            label="Storefront Description"
            value={editDescription}
            onChange={(e) => setEditDescription(e.target.value)}
            placeholder="Describe the scent character, who wears it best, and its lasting impression..."
          />

          <div className="pt-2 flex gap-3">
            <Button
              type="button"
              variant="outline"
              size="md"
              className="flex-1"
              onClick={closeEditModal}
            >
              Cancel
            </Button>
            {editingProduct && (
              <Button
                type="button"
                variant="ghost"
                size="md"
                onClick={() => handleToggleArchive(editingProduct)}
              >
                {editingProduct.isActive === false ? "Restore" : "Archive"}
              </Button>
            )}
            <Button
              type="submit"
              variant="primary"
              size="md"
              className="flex-1"
              isLoading={editSubmitting}
              disabled={editUploading}
            >
              Update Product
            </Button>
          </div>
        </form>
      </Sheet>

      {/* CAMERA BARCODE SCANNER FOR ADD MODAL */}
      {showAddCamera && (
        <div className="fixed inset-0 z-50 bg-[#09090B]/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-card w-full max-w-md rounded-2xl overflow-hidden border border-border shadow-floating p-4">
            <div className="flex items-center justify-between pb-3 border-b border-border">
              <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
                <Camera className="w-4 h-4 text-primary" />
                Scan Product Barcode
              </h3>
              <IconButton
                aria-label="Close Scanner"
                size="sm"
                variant="ghost"
                onClick={() => setShowAddCamera(false)}
              >
                <X className="w-4 h-4" />
              </IconButton>
            </div>

            <div className="mt-4">
              <CameraScanner
                onScan={(code) => {
                  setBarcode(code);
                  setShowAddCamera(false);
                  handleBarcodeLookup(code);
                }}
                onClose={() => setShowAddCamera(false)}
                hint="Scan barcode on the product packaging"
              />
            </div>
          </div>
        </div>
      )}

      <WhatsAppStatusShareSheet
        product={sharingProduct}
        isOpen={!!sharingProduct}
        onClose={() => setSharingProduct(null)}
      />
    </div>
  );
}
