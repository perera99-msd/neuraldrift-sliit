"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowLeftRight,
  Boxes,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  ClipboardCheck,
  Edit3,
  PackageCheck,
  PackageX,
  Plus,
  Printer,
  RefreshCw,
  Search,
  Tags,
  Trash2,
  Wallet,
  Warehouse,
  X,
} from "lucide-react";
import { CategoryRecord, ERPItem, ItemPriceTier, Role, TabId } from "@/types/erp";
import { canRoleViewCost } from "@/lib/demoData";
import {
  createPoCategory,
  createStockItem,
  deleteStockItem,
  fetchPoCategories,
  fetchStockItems,
  updateStockItem,
} from "@/lib/api";
import { stockStatus } from "@/components/DashboardOverview";
import { formatCurrency } from "@/lib/format";

interface InventoryGrnProps {
  role: Role;
  token: string | null;
  isOnline: boolean;
  isOnboardingLocked?: boolean;
  items: ERPItem[];
  onWorkflowCompleted?: () => Promise<void> | void;
  onAskCopilot: (prompt: string) => void;
  onOpenTab?: (tab: TabId) => void;
}

interface PieSlice {
  label: string;
  value: number;
  color: string;
  filterKey?: string;
}

const CATEGORY_COLORS = [
  "#4f46e5",
  "#0ea5e9",
  "#10b981",
  "#f59e0b",
  "#ec4899",
  "#64748b",
];

function PieChartCard({
  title,
  subtitle,
  slices,
  activeFilter,
  onSelectSlice,
}: {
  title: string;
  subtitle: string;
  slices: PieSlice[];
  activeFilter?: string;
  onSelectSlice?: (key: string) => void;
}) {
  const total = slices.reduce((s, sl) => s + sl.value, 0);
  const radius = 56;
  const cx = 70;
  const cy = 70;

  let cumulative = 0;
  const paths = slices
    .filter((sl) => sl.value > 0)
    .map((sl) => {
      const startAngle = (cumulative / Math.max(1, total)) * Math.PI * 2 - Math.PI / 2;
      cumulative += sl.value;
      const endAngle = (cumulative / Math.max(1, total)) * Math.PI * 2 - Math.PI / 2;
      const largeArc = endAngle - startAngle > Math.PI ? 1 : 0;

      // Handle 100% single-slice circle cleanly
      if (sl.value === total && total > 0) {
        return { ...sl, isFull: true, d: "" };
      }
      const x1 = cx + radius * Math.cos(startAngle);
      const y1 = cy + radius * Math.sin(startAngle);
      const x2 = cx + radius * Math.cos(endAngle);
      const y2 = cy + radius * Math.sin(endAngle);
      const d = `M ${cx} ${cy} L ${x1} ${y1} A ${radius} ${radius} 0 ${largeArc} 1 ${x2} ${y2} Z`;
      return { ...sl, isFull: false, d };
    });

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
      <div className="mb-3">
        <h3 className="text-sm font-bold text-slate-900">{title}</h3>
        <p className="text-[11px] text-slate-500">{subtitle}</p>
      </div>
      {total === 0 ? (
        <div className="flex h-36 items-center justify-center text-xs text-slate-400">No stock data</div>
      ) : (
        <div className="flex flex-wrap items-center gap-5">
          <svg width="140" height="140" viewBox="0 0 140 140" className="shrink-0">
            {paths.map((p) =>
              p.isFull ? (
                <circle
                  key={p.label}
                  cx={cx}
                  cy={cy}
                  r={radius}
                  fill={p.color}
                  className={onSelectSlice ? "cursor-pointer transition hover:opacity-85" : ""}
                  onClick={() => p.filterKey && onSelectSlice?.(p.filterKey)}
                />
              ) : (
                <path
                  key={p.label}
                  d={p.d}
                  fill={p.color}
                  stroke="#fff"
                  strokeWidth="1.5"
                  className={onSelectSlice ? "cursor-pointer transition hover:opacity-85" : ""}
                  onClick={() => p.filterKey && onSelectSlice?.(p.filterKey)}
                />
              )
            )}
            <circle cx={cx} cy={cy} r={28} fill="#ffffff" />
            <text
              x={cx}
              y={cy - 2}
              textAnchor="middle"
              className="fill-slate-900 text-xs font-extrabold"
            >
              {total.toLocaleString()}
            </text>
            <text
              x={cx}
              y={cy + 11}
              textAnchor="middle"
              className="fill-slate-400 text-[9px] font-semibold uppercase"
            >
              Total
            </text>
          </svg>

          <div className="min-w-[160px] flex-1 space-y-1.5">
            {slices.map((sl) => {
              const pct = total > 0 ? ((sl.value / total) * 100).toFixed(1) : "0.0";
              const isSelected = activeFilter && sl.filterKey === activeFilter;
              return (
                <button
                  key={sl.label}
                  type="button"
                  disabled={!onSelectSlice || !sl.filterKey}
                  onClick={() => sl.filterKey && onSelectSlice?.(sl.filterKey)}
                  className={`flex w-full items-center justify-between rounded-lg px-2 py-1 text-left text-xs transition ${
                    isSelected
                      ? "bg-indigo-50 font-bold text-indigo-900 ring-1 ring-indigo-300"
                      : onSelectSlice && sl.filterKey
                      ? "hover:bg-slate-50"
                      : "cursor-default"
                  }`}
                >
                  <span className="flex items-center gap-2 truncate">
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: sl.color }}
                    />
                    <span className="truncate text-slate-700">{sl.label}</span>
                  </span>
                  <span className="ml-2 shrink-0 font-mono text-[11px] text-slate-600">
                    {sl.value.toLocaleString()} ({pct}%)
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

export function InventoryGrn({
  role,
  token,
  isOnboardingLocked = false,
  items,
  onWorkflowCompleted,
  onOpenTab,
}: InventoryGrnProps) {
  const showCost = canRoleViewCost(role);

  const [stock, setStock] = useState<ERPItem[]>(items);
  const [query, setQuery] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<string>("ALL");
  const [healthFilter, setHealthFilter] = useState<"ALL" | "HEALTHY" | "LOW" | "OUT">("ALL");
  const [loadingStock, setLoadingStock] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [dbCategories, setDbCategories] = useState<CategoryRecord[]>([]);
  const [itemModalOpen, setItemModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<ERPItem | null>(null);
  const [catPickerOpen, setCatPickerOpen] = useState(false);
  const [savingItem, setSavingItem] = useState(false);
  const [itemFeedback, setItemFeedback] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const [newTierLabel, setNewTierLabel] = useState("");
  const [newTierPrice, setNewTierPrice] = useState<number>(0);
  const [itemForm, setItemForm] = useState({
    sku: "",
    name: "",
    category: "General",
    unit_cost: 0,
    sale_price: 0,
    extra_prices_json: [] as ItemPriceTier[],
    stock_qty: 0,
    reorder_point: 10,
    safety_stock: 5,
  });

  const canEditItems = role !== "Cashier";

  const loadStock = useCallback(async () => {
    setLoadingStock(true);
    const [stockRes, catRes] = await Promise.all([
      fetchStockItems(token, role),
      fetchPoCategories(token),
    ]);
    setStock(stockRes.items);
    if (catRes.categories) setDbCategories(catRes.categories);
    setLoadingStock(false);
  }, [token, role]);

  const openItemModal = (it: ERPItem | null) => {
    setEditingItem(it);
    setItemFeedback(null);
    setNewTierLabel("");
    setNewTierPrice(0);
    if (it) {
      setItemForm({
        sku: it.sku,
        name: it.name,
        category: it.category || "General",
        unit_cost: Number(it.unit_cost ?? 0),
        sale_price: Number(it.sale_price ?? 0),
        extra_prices_json: Array.isArray(it.extra_prices_json)
          ? it.extra_prices_json.map((t) => ({ label: t.label, price: Number(t.price) }))
          : [],
        stock_qty: Number(it.stock_qty ?? 0),
        reorder_point: Number(it.reorder_point ?? 10),
        safety_stock: Number(it.safety_stock ?? 5),
      });
    } else {
      setItemForm({
        sku: "",
        name: "",
        category: "General",
        unit_cost: 0,
        sale_price: 0,
        extra_prices_json: [],
        stock_qty: 0,
        reorder_point: 10,
        safety_stock: 5,
      });
    }
    setItemModalOpen(true);
  };

  const handleSaveItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!itemForm.sku.trim() || !itemForm.name.trim()) {
      setItemFeedback({ tone: "error", text: "SKU and Item Name are required." });
      return;
    }
    setSavingItem(true);
    const res =
      editingItem && editingItem.id != null
        ? await updateStockItem(token, editingItem.id, itemForm)
        : await createStockItem(token, itemForm);
    setSavingItem(false);
    if (!res.ok) {
      setItemFeedback({ tone: "error", text: res.errorMessage || "Failed to save item." });
      return;
    }
    setItemModalOpen(false);
    setItemFeedback({
      tone: "success",
      text: `Item '${itemForm.sku.toUpperCase()}' ${editingItem ? "updated" : "created"} successfully.`,
    });
    await loadStock();
    if (onWorkflowCompleted) await onWorkflowCompleted();
  };

  const handleDeleteItem = async (it: ERPItem) => {
    if (it.id == null) return;
    if (
      typeof window !== "undefined" &&
      !window.confirm(`Delete item '${it.sku} — ${it.name}'?`)
    ) {
      return;
    }
    const res = await deleteStockItem(token, it.id);
    if (!res.ok) {
      setItemFeedback({ tone: "error", text: res.errorMessage || "Could not delete item." });
      return;
    }
    setItemFeedback({ tone: "success", text: `Item '${it.sku}' deleted.` });
    await loadStock();
    if (onWorkflowCompleted) await onWorkflowCompleted();
  };

  useEffect(() => {
    void loadStock();
  }, [loadStock]);

  // Keep synced when parent items update
  useEffect(() => {
    if (items.length > 0 && stock.length === 0) {
      setStock(items);
    }
  }, [items, stock.length]);

  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const it of stock) {
      if (it.category) set.add(it.category);
    }
    return ["ALL", ...Array.from(set).sort()];
  }, [stock]);

  // KPI & Pie chart aggregations
  const metrics = useMemo(() => {
    let healthy = 0;
    let low = 0;
    let out = 0;
    let totalUnits = 0;
    let totalValue = 0;
    const byCat = new Map<string, number>();

    for (const it of stock) {
      totalUnits += it.stock_qty;
      if (showCost && it.unit_cost !== undefined) {
        totalValue += it.stock_qty * it.unit_cost;
      } else {
        totalValue += it.stock_qty * it.sale_price;
      }
      if (it.stock_qty <= 0) out += 1;
      else if (it.stock_qty <= it.reorder_point) low += 1;
      else healthy += 1;

      const cat = it.category || "Uncategorized";
      byCat.set(cat, (byCat.get(cat) || 0) + Math.max(0, it.stock_qty));
    }

    const sortedCats = Array.from(byCat.entries()).sort((a, b) => b[1] - a[1]);
    const top5 = sortedCats.slice(0, 5);
    const restSum = sortedCats.slice(5).reduce((s, [, v]) => s + v, 0);
    const catSlices: PieSlice[] = top5.map(([name, val], i) => ({
      label: name,
      value: val,
      color: CATEGORY_COLORS[i % CATEGORY_COLORS.length],
      filterKey: name,
    }));
    if (restSum > 0) {
      catSlices.push({
        label: "Other Categories",
        value: restSum,
        color: CATEGORY_COLORS[5],
      });
    }

    const healthSlices: PieSlice[] = [
      { label: "Healthy Stock", value: healthy, color: "#10b981", filterKey: "HEALTHY" },
      { label: "Low Stock", value: low, color: "#f59e0b", filterKey: "LOW" },
      { label: "Out of Stock", value: out, color: "#ef4444", filterKey: "OUT" },
    ];

    return { healthy, low, out, totalUnits, totalValue, catSlices, healthSlices };
  }, [stock, showCost]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return stock.filter((i) => {
      if (categoryFilter !== "ALL" && i.category !== categoryFilter) return false;
      if (healthFilter === "OUT" && i.stock_qty > 0) return false;
      if (healthFilter === "LOW" && (i.stock_qty <= 0 || i.stock_qty > i.reorder_point)) return false;
      if (healthFilter === "HEALTHY" && i.stock_qty <= i.reorder_point) return false;
      if (!q) return true;
      return (
        i.sku.toLowerCase().includes(q) ||
        i.name.toLowerCase().includes(q) ||
        i.category.toLowerCase().includes(q)
      );
    });
  }, [stock, query, categoryFilter, healthFilter]);

  useEffect(() => {
    setCurrentPage(1);
  }, [query, categoryFilter, healthFilter, pageSize]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const paginatedItems = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return filtered.slice(start, start + pageSize);
  }, [filtered, currentPage, pageSize]);

  return (
    <div className="space-y-4">
      {/* Connected Inventory & Procurement Quick-Flow Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/90 bg-white p-2.5 shadow-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="inline-flex items-center gap-1.5 rounded-xl bg-[#EEF2FF] px-3.5 py-2 text-xs font-bold text-[#4F46E5] ring-1 ring-indigo-200">
            <Boxes className="h-3.5 w-3.5" />
            Products Catalog
          </span>
          {onOpenTab && (
            <>
              <button
                type="button"
                onClick={() => onOpenTab("inv_movements")}
                className="inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold text-slate-600 transition hover:bg-slate-100 hover:text-slate-900"
              >
                <ArrowLeftRight className="h-3.5 w-3.5 text-slate-400" />
                Movements &amp; Adjustments
              </button>
              <button
                type="button"
                onClick={() => onOpenTab("inv_warehouses")}
                className="inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold text-slate-600 transition hover:bg-slate-100 hover:text-slate-900"
              >
                <Warehouse className="h-3.5 w-3.5 text-slate-400" />
                Warehouses
              </button>
              <button
                type="button"
                onClick={() => onOpenTab("inv_categories")}
                className="inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold text-slate-600 transition hover:bg-slate-100 hover:text-slate-900"
              >
                <Tags className="h-3.5 w-3.5 text-slate-400" />
                Categories
              </button>
              <button
                type="button"
                onClick={() => onOpenTab("stickers")}
                className="inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold text-slate-600 transition hover:bg-slate-100 hover:text-slate-900"
              >
                <Printer className="h-3.5 w-3.5 text-slate-400" />
                Sticker Printer
              </button>
              <button
                type="button"
                onClick={() => onOpenTab("approvals")}
                className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50/60 px-3 py-2 text-xs font-semibold text-[#4F46E5] transition hover:bg-indigo-100/80"
              >
                <ClipboardCheck className="h-3.5 w-3.5" />
                Draft Reorder PO
              </button>
            </>
          )}
        </div>

        <button
          type="button"
          onClick={() => void loadStock()}
          disabled={loadingStock}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loadingStock ? "animate-spin" : ""}`} />
          Refresh Catalog
        </button>
      </div>

      <div className="space-y-4">
          {/* KPI Summary Cards */}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
              <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500">
                <span>TOTAL SKUS</span>
                <Boxes className="h-4 w-4 text-indigo-500" />
              </div>
              <div className="mt-1.5 text-2xl font-extrabold text-slate-900">{stock.length}</div>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
              <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500">
                <span>UNITS ON HAND</span>
                <PackageCheck className="h-4 w-4 text-emerald-500" />
              </div>
              <div className="mt-1.5 text-2xl font-extrabold text-slate-900">
                {metrics.totalUnits.toLocaleString()}
              </div>
            </div>
            <div className="rounded-2xl border border-amber-200 bg-amber-50/60 p-4 shadow-xs">
              <div className="flex items-center justify-between text-[11px] font-semibold text-amber-800">
                <span>LOW STOCK</span>
                <AlertTriangle className="h-4 w-4 text-amber-600" />
              </div>
              <div className="mt-1.5 text-2xl font-extrabold text-amber-900">{metrics.low}</div>
            </div>
            <div className="rounded-2xl border border-rose-200 bg-rose-50/60 p-4 shadow-xs">
              <div className="flex items-center justify-between text-[11px] font-semibold text-rose-800">
                <span>OUT OF STOCK</span>
                <PackageX className="h-4 w-4 text-rose-600" />
              </div>
              <div className="mt-1.5 text-2xl font-extrabold text-rose-900">{metrics.out}</div>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs col-span-2 lg:col-span-1">
              <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500">
                <span>{showCost ? "COST VALUE" : "RETAIL VALUE"}</span>
                <Wallet className="h-4 w-4 text-indigo-600" />
              </div>
              <div className="mt-1.5 truncate text-lg font-extrabold text-slate-900">
                {formatCurrency(metrics.totalValue)}
              </div>
            </div>
          </div>

          {/* Pie Charts Row */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <PieChartCard
              title="Stock Health Distribution"
              subtitle="Click any slice or legend item to filter the stock table below"
              slices={metrics.healthSlices}
              activeFilter={healthFilter}
              onSelectSlice={(key) => {
                const k = key as "HEALTHY" | "LOW" | "OUT";
                setHealthFilter((prev) => (prev === k ? "ALL" : k));
              }}
            />
            <PieChartCard
              title="Units on Hand by Category"
              subtitle="Click a category to filter inventory items"
              slices={metrics.catSlices}
              activeFilter={categoryFilter}
              onSelectSlice={(key) =>
                setCategoryFilter((prev) => (prev === key ? "ALL" : key))
              }
            />
          </div>

          {/* Organized Stock Table */}
          {itemFeedback && (
            <div
              className={`flex items-center justify-between rounded-xl border px-4 py-2.5 text-xs font-medium ${
                itemFeedback.tone === "success"
                  ? "border-emerald-200 bg-emerald-50 text-emerald-900"
                  : "border-rose-200 bg-rose-50 text-rose-900"
              }`}
            >
              <span>{itemFeedback.text}</span>
              <button type="button" onClick={() => setItemFeedback(null)} className="ml-3 underline">
                Dismiss
              </button>
            </div>
          )}
          <section className="zx-card overflow-hidden" aria-label="Inventory stock">
            <div className="flex flex-wrap items-center gap-3 border-b border-line px-4 py-3">
              <h2 className="mr-auto text-sm font-semibold text-slate-900">
                Inventory Stock{" "}
                <span className="ml-1 font-normal text-slate-500 tabular-nums">
                  ({filtered.length})
                </span>
              </h2>
              {canEditItems && !isOnboardingLocked && (
                <button
                  type="button"
                  onClick={() => openItemModal(null)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
                >
                  <Plus className="h-3.5 w-3.5" /> Add Item
                </button>
              )}
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search SKU, name, category..."
                  className="zx-input w-56 py-1.5 pl-8 text-xs"
                />
              </div>
              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className="zx-input py-1.5 text-xs"
                aria-label="Filter by category"
              >
                {categories.map((c) => (
                  <option key={c} value={c}>
                    {c === "ALL" ? "All Categories" : c}
                  </option>
                ))}
              </select>
              <div className="flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 p-0.5 text-[11px] font-semibold">
                {(["ALL", "HEALTHY", "LOW", "OUT"] as const).map((hf) => (
                  <button
                    key={hf}
                    type="button"
                    onClick={() => setHealthFilter(hf)}
                    className={`rounded-lg px-2.5 py-1 transition ${
                      healthFilter === hf
                        ? "bg-slate-900 text-white"
                        : "text-slate-600 hover:bg-white"
                    }`}
                  >
                    {hf}
                  </button>
                ))}
              </div>
            </div>

            <div className="max-h-[560px] overflow-x-auto overflow-y-auto">
              <table className="w-full min-w-[780px] border-collapse text-xs">
                <thead className="sticky top-0 z-10 bg-slate-50 shadow-[0_1px_0_theme(colors.slate.200)]">
                  <tr className="h-10">
                    <th className="zx-th">SKU</th>
                    <th className="zx-th">Item</th>
                    <th className="zx-th">Category</th>
                    <th className="zx-th text-right">On Hand</th>
                    <th className="zx-th text-right">Reorder</th>
                    <th className="zx-th text-right">Safety</th>
                    <th className="zx-th text-right">Sale Price</th>
                    {showCost && <th className="zx-th text-right">Unit Cost</th>}
                    <th className="zx-th text-center">Status</th>
                    {canEditItems && <th className="zx-th text-right">Actions</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {paginatedItems.length === 0 ? (
                    <tr>
                      <td
                        colSpan={(showCost ? 9 : 8) + (canEditItems ? 1 : 0)}
                        className="py-10 text-center text-xs text-slate-400"
                      >
                        No inventory items match the selected filters.
                      </td>
                    </tr>
                  ) : (
                    paginatedItems.map((it) => {
                      const st = stockStatus(it);
                      return (
                        <tr key={it.id} className="h-11 hover:bg-slate-50/70">
                          <td className="zx-td font-mono text-xs font-semibold text-slate-900">
                            {it.sku}
                          </td>
                          <td className="zx-td font-medium text-slate-800">{it.name}</td>
                          <td className="zx-td text-slate-500">{it.category}</td>
                          <td className="zx-td text-right font-mono font-semibold">{it.stock_qty}</td>
                          <td className="zx-td text-right font-mono text-slate-500">{it.reorder_point}</td>
                          <td className="zx-td text-right font-mono text-slate-500">{it.safety_stock}</td>
                          <td className="zx-td text-right font-mono font-medium">
                            <div>{formatCurrency(it.sale_price)}</div>
                            {it.extra_prices_json && it.extra_prices_json.length > 0 && (
                              <div className="text-[10px] font-semibold text-indigo-600">
                                +{it.extra_prices_json.length} tier{it.extra_prices_json.length > 1 ? "s" : ""}
                              </div>
                            )}
                          </td>
                          {showCost && (
                            <td className="zx-td text-right font-mono text-slate-600">
                              {it.unit_cost !== undefined ? formatCurrency(it.unit_cost) : "—"}
                            </td>
                          )}
                          <td className="zx-td text-center">
                            <span
                              className={`inline-block rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ${st.className}`}
                            >
                              {st.label}
                            </span>
                          </td>
                          {canEditItems && (
                            <td className="zx-td text-right">
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  disabled={isOnboardingLocked}
                                  onClick={() => openItemModal(it)}
                                  title="Edit full item details"
                                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-40"
                                >
                                  <Edit3 className="h-3 w-3" /> Edit
                                </button>
                                <button
                                  type="button"
                                  disabled={isOnboardingLocked}
                                  onClick={() => void handleDeleteItem(it)}
                                  title="Delete item"
                                  className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-40"
                                >
                                  <Trash2 className="h-3 w-3" /> Del
                                </button>
                              </div>
                            </td>
                          )}
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {/* Pagination Footer */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line bg-slate-50 px-4 py-2.5 text-xs text-slate-600">
              <div className="flex items-center gap-2">
                <span>Rows per page:</span>
                <select
                  value={pageSize}
                  onChange={(e) => setPageSize(Number(e.target.value))}
                  className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs"
                >
                  {[10, 25, 50, 100].map((sz) => (
                    <option key={sz} value={sz}>
                      {sz}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={currentPage <= 1}
                  onClick={() => setCurrentPage(1)}
                  className="rounded-lg border border-slate-200 bg-white p-1.5 disabled:opacity-40"
                >
                  <ChevronsLeft className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  disabled={currentPage <= 1}
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  className="rounded-lg border border-slate-200 bg-white p-1.5 disabled:opacity-40"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                </button>
                <span className="px-2 font-mono text-xs">
                  Page {currentPage} / {totalPages}
                </span>
                <button
                  type="button"
                  disabled={currentPage >= totalPages}
                  onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                  className="rounded-lg border border-slate-200 bg-white p-1.5 disabled:opacity-40"
                >
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  disabled={currentPage >= totalPages}
                  onClick={() => setCurrentPage(totalPages)}
                  className="rounded-lg border border-slate-200 bg-white p-1.5 disabled:opacity-40"
                >
                  <ChevronsRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </section>
      </div>

      {/* Add / Edit Item Modal */}
      {itemModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
          <form
            onSubmit={handleSaveItem}
            className="w-full max-w-xl space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-bold text-slate-900">
                {editingItem ? `Edit Item: ${editingItem.sku}` : "Add New Inventory Item"}
              </h3>
              <button
                type="button"
                onClick={() => setItemModalOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-[11px] font-bold uppercase text-slate-600">
                  SKU *
                </label>
                <input
                  type="text"
                  required
                  value={itemForm.sku}
                  onChange={(e) => setItemForm((f) => ({ ...f, sku: e.target.value }))}
                  placeholder="e.g. SKU-1001"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono text-xs"
                />
              </div>
              <div className="relative">
                <label className="mb-1 block text-[11px] font-bold uppercase text-slate-600">
                  Category *
                </label>
                <input
                  type="text"
                  required
                  value={itemForm.category}
                  onFocus={() => setCatPickerOpen(true)}
                  onBlur={() => setTimeout(() => setCatPickerOpen(false), 180)}
                  onChange={(e) => {
                    setItemForm((f) => ({ ...f, category: e.target.value }));
                    setCatPickerOpen(true);
                  }}
                  placeholder="Search or enter category..."
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
                />
                {catPickerOpen && (
                  <div className="absolute left-0 right-0 top-full z-30 mt-1 max-h-40 overflow-y-auto rounded-xl border bg-white shadow-lg">
                    {dbCategories
                      .filter((c) =>
                        c.name.toLowerCase().includes(itemForm.category.trim().toLowerCase())
                      )
                      .map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          onMouseDown={(e) => {
                            e.preventDefault();
                            setItemForm((f) => ({ ...f, category: c.name }));
                            setCatPickerOpen(false);
                          }}
                          className="block w-full px-3 py-1.5 text-left text-xs hover:bg-indigo-50"
                        >
                          {c.name}
                        </button>
                      ))}
                    {itemForm.category.trim() &&
                      !dbCategories.some(
                        (c) => c.name.toLowerCase() === itemForm.category.trim().toLowerCase()
                      ) && (
                        <button
                          type="button"
                          onMouseDown={async (e) => {
                            e.preventDefault();
                            const res = await createPoCategory(token, {
                              name: itemForm.category.trim(),
                            });
                            if (res.ok && res.category) {
                              setItemForm((f) => ({ ...f, category: res.category!.name }));
                              await loadStock();
                            }
                            setCatPickerOpen(false);
                          }}
                          className="flex w-full items-center gap-1 border-t bg-emerald-50 px-3 py-1.5 text-left text-xs font-semibold text-emerald-800"
                        >
                          <Plus className="h-3 w-3" /> Insert &quot;{itemForm.category.trim()}&quot;
                        </button>
                      )}
                  </div>
                )}
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block text-[11px] font-bold uppercase text-slate-600">
                  Item Name / Description *
                </label>
                <input
                  type="text"
                  required
                  value={itemForm.name}
                  onChange={(e) => setItemForm((f) => ({ ...f, name: e.target.value }))}
                  placeholder="Full item name..."
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-bold uppercase text-slate-600">
                  Unit Cost Price
                </label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={itemForm.unit_cost}
                  onChange={(e) =>
                    setItemForm((f) => ({ ...f, unit_cost: Math.max(0, Number(e.target.value) || 0) }))
                  }
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-bold uppercase text-slate-600">
                  Sale Price *
                </label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  required
                  value={itemForm.sale_price}
                  onChange={(e) =>
                    setItemForm((f) => ({ ...f, sale_price: Math.max(0, Number(e.target.value) || 0) }))
                  }
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono text-xs"
                />
              </div>
              {/* Multiple Prices / Price Tiers Manager */}
              <div className="sm:col-span-2 rounded-xl border border-indigo-100 bg-indigo-50/40 p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold uppercase text-indigo-900">
                    Multiple Prices / Price Tiers (Optional)
                  </span>
                  <span className="text-[10px] text-slate-500">
                    Shown to cashier at POS Checkout
                  </span>
                </div>
                {itemForm.extra_prices_json.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-wide text-slate-500">
                      <span className="flex-1">Price Tier Name (e.g. Wholesale)</span>
                      <span className="w-28 text-right">Tier Sale Price</span>
                      <span className="w-16 text-center">Action</span>
                    </div>
                    {itemForm.extra_prices_json.map((tier, idx) => (
                      <div key={idx} className="flex items-center gap-2">
                        <input
                          type="text"
                          value={tier.label}
                          onChange={(e) =>
                            setItemForm((f) => ({
                              ...f,
                              extra_prices_json: f.extra_prices_json.map((t, i) =>
                                i === idx ? { ...t, label: e.target.value } : t
                              ),
                            }))
                          }
                          placeholder="Tier Label (e.g. Wholesale)"
                          className="flex-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs"
                        />
                        <input
                          type="number"
                          min={0}
                          step="0.01"
                          value={tier.price}
                          onChange={(e) =>
                            setItemForm((f) => ({
                              ...f,
                              extra_prices_json: f.extra_prices_json.map((t, i) =>
                                i === idx ? { ...t, price: Math.max(0, Number(e.target.value) || 0) } : t
                              ),
                            }))
                          }
                          className="w-28 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-right font-mono text-xs"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setItemForm((f) => ({
                              ...f,
                              extra_prices_json: f.extra_prices_json.filter((_, i) => i !== idx),
                            }))
                          }
                          title="Remove this price tier"
                          className="rounded-lg border border-rose-200 bg-rose-50 px-2 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-100"
                        >
                          Remove
                        </button>
                      </div>
                    ))}
                  </div>
                )}
                <div className="grid grid-cols-1 gap-2 pt-1 sm:grid-cols-[1fr_112px_auto] sm:items-end">
                  <div>
                    <label className="mb-1 block text-[10px] font-bold uppercase tracking-wide text-slate-600">
                      New Price Tier Name *
                    </label>
                    <input
                      type="text"
                      value={newTierLabel}
                      onChange={(e) => setNewTierLabel(e.target.value)}
                      placeholder="e.g. Wholesale, VIP"
                      className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[10px] font-bold uppercase tracking-wide text-slate-600">
                      Tier Sale Price *
                    </label>
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      value={newTierPrice}
                      onChange={(e) => setNewTierPrice(Math.max(0, Number(e.target.value) || 0))}
                      placeholder="0.00"
                      className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-right font-mono text-xs"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const lbl = newTierLabel.trim();
                      if (!lbl) return;
                      setItemForm((f) => ({
                        ...f,
                        extra_prices_json: [...f.extra_prices_json, { label: lbl, price: newTierPrice }],
                      }));
                      setNewTierLabel("");
                      setNewTierPrice(0);
                    }}
                    className="inline-flex h-[30px] items-center justify-center gap-1 rounded-lg bg-indigo-600 px-3 text-xs font-semibold text-white hover:bg-indigo-700"
                  >
                    <Plus className="h-3 w-3" /> Add Price
                  </button>
                </div>
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-bold uppercase text-slate-600">
                  On-Hand Stock Qty
                </label>
                <input
                  type="number"
                  min={0}
                  value={itemForm.stock_qty}
                  onChange={(e) =>
                    setItemForm((f) => ({
                      ...f,
                      stock_qty: Math.max(0, Math.floor(Number(e.target.value) || 0)),
                    }))
                  }
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono text-xs"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="mb-1 block text-[11px] font-bold uppercase text-slate-600">
                    Reorder Pt
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={itemForm.reorder_point}
                    onChange={(e) =>
                      setItemForm((f) => ({
                        ...f,
                        reorder_point: Math.max(0, Math.floor(Number(e.target.value) || 0)),
                      }))
                    }
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-bold uppercase text-slate-600">
                    Safety Stk
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={itemForm.safety_stock}
                    onChange={(e) =>
                      setItemForm((f) => ({
                        ...f,
                        safety_stock: Math.max(0, Math.floor(Number(e.target.value) || 0)),
                      }))
                    }
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono text-xs"
                  />
                </div>
              </div>
            </div>

            <div className="flex justify-end gap-2 border-t border-slate-100 pt-3">
              <button
                type="button"
                onClick={() => setItemModalOpen(false)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingItem}
                className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                {savingItem ? "Saving..." : editingItem ? "Update Item" : "Create Item"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
