"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowRight,
  ArrowUpRight,
  Boxes,
  CheckCircle2,
  Edit3,
  MapPin,
  Package,
  Plus,
  RefreshCw,
  Search,
  Tags,
  Trash2,
  Warehouse,
  X,
} from "lucide-react";
import {
  CategoryRecord,
  ERPItem,
  Role,
  StockMovementRecord,
  StockTransferRecord,
  TabId,
  WarehouseRecord,
  WarehouseStockRow,
} from "@/types/erp";
import {
  createPoCategory,
  createStockAdjustment,
  createStockTransfer,
  createWarehouse,
  deletePoCategory,
  deleteWarehouse,
  fetchPoCategories,
  fetchStockMovements,
  fetchStockTransfers,
  fetchWarehouseStocks,
  fetchWarehouses,
  updatePoCategory,
  updateWarehouse,
} from "@/lib/api";
import { canRoleViewCost } from "@/lib/demoData";
import { formatCurrency } from "@/lib/format";

interface InventorySuiteWorkspaceProps {
  activeSubTab: "inv_movements" | "inv_warehouses" | "inv_categories";
  role: Role;
  token: string | null;
  isOnline: boolean;
  isOnboardingLocked?: boolean;
  items: ERPItem[];
  onRefreshAll?: () => Promise<void> | void;
  onOpenTab: (tab: TabId) => void;
}

const ADJUSTMENT_REASONS = [
  "CYCLE_COUNT_VARIANCE",
  "DAMAGE_WRITE_OFF",
  "EXPIRED_GOODS",
  "FOUND_SURPLUS",
  "OPENING_BALANCE_SYNC",
  "DISPLAY_SAMPLE",
];

const MOVEMENT_BADGES: Record<string, string> = {
  SALE: "bg-indigo-50 text-[#4F46E5] ring-indigo-200",
  GRN: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  ADJUSTMENT: "bg-amber-50 text-amber-800 ring-amber-200",
  RETURN: "bg-rose-50 text-rose-700 ring-rose-200",
  TRANSFER: "bg-cyan-50 text-cyan-700 ring-cyan-200",
};

function formatDateTime(iso?: string): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("en-LK", {
    timeZone: "Asia/Colombo",
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function InventorySuiteWorkspace({
  activeSubTab,
  role,
  token,
  isOnline,
  isOnboardingLocked = false,
  items,
  onRefreshAll,
  onOpenTab,
}: InventorySuiteWorkspaceProps) {
  const showCost = canRoleViewCost(role);
  const canAdjust = role === "Manager" || role === "Admin";
  const canManageWarehouses = role !== "Cashier";
  const canManageCategories =
    role === "Purchasing_Officer" || role === "Manager" || role === "Admin";

  const [banner, setBanner] = useState<{ tone: "ok" | "err"; text: string } | null>(null);
  const [loading, setLoading] = useState(false);

  // 1. Stock Movements state
  const [movements, setMovements] = useState<StockMovementRecord[]>([]);
  const [movTypeFilter, setMovTypeFilter] = useState<string>("ALL");
  const [movSearch, setMovSearch] = useState("");
  const [adjOpen, setAdjOpen] = useState(false);
  const [adjItemId, setAdjItemId] = useState<number>(items[0]?.id || 0);
  const [adjDelta, setAdjDelta] = useState<string>("5");
  const [adjReason, setAdjReason] = useState<string>(ADJUSTMENT_REASONS[0]);
  const [savingAdj, setSavingAdj] = useState(false);

  // 2. Warehouses & Transfers state
  const [warehouses, setWarehouses] = useState<WarehouseRecord[]>([]);
  const [whStocks, setWhStocks] = useState<WarehouseStockRow[]>([]);
  const [transfers, setTransfers] = useState<StockTransferRecord[]>([]);
  const [whSubView, setWhSubView] = useState<"balances" | "transfers">("balances");
  const [selectedWhId, setSelectedWhId] = useState<number | "ALL">("ALL");
  const [whSearch, setWhSearch] = useState("");
  const [whModalOpen, setWhModalOpen] = useState(false);
  const [editingWh, setEditingWh] = useState<WarehouseRecord | null>(null);
  const [whForm, setWhForm] = useState({
    code: "",
    name: "",
    address: "",
    contact_person: "",
    phone: "",
    capacity: 5000,
    is_default: false,
    is_active: true,
  });
  const [trfModalOpen, setTrfModalOpen] = useState(false);
  const [trfForm, setTrfForm] = useState({
    from_warehouse_id: 0,
    to_warehouse_id: 0,
    item_id: items[0]?.id || 0,
    quantity: 5,
    notes: "",
  });
  const [savingWh, setSavingWh] = useState(false);

  // 3. Categories state
  const [categories, setCategories] = useState<CategoryRecord[]>([]);
  const [catSearch, setCatSearch] = useState("");
  const [catModalOpen, setCatModalOpen] = useState(false);
  const [editingCat, setEditingCat] = useState<CategoryRecord | null>(null);
  const [catForm, setCatForm] = useState({ name: "", description: "" });
  const [inspectCategory, setInspectCategory] = useState<string | null>(null);
  const [savingCat, setSavingCat] = useState(false);

  useEffect(() => {
    setBanner(null);
  }, [activeSubTab]);

  useEffect(() => {
    if (items.length > 0 && !items.some((i) => i.id === adjItemId)) {
      setAdjItemId(items[0].id);
    }
    if (items.length > 0 && !items.some((i) => i.id === trfForm.item_id)) {
      setTrfForm((f) => ({ ...f, item_id: items[0].id }));
    }
  }, [items, adjItemId, trfForm.item_id]);

  const loadMovements = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    const res = await fetchStockMovements(token, { movement_type: movTypeFilter, limit: 250 });
    setLoading(false);
    if (res.ok && res.data) setMovements(res.data);
  }, [token, movTypeFilter]);

  const loadWarehousesData = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    const [whRes, stRes, trRes] = await Promise.all([
      fetchWarehouses(token),
      fetchWarehouseStocks(token),
      fetchStockTransfers(token),
    ]);
    setLoading(false);
    if (whRes.ok && whRes.data) {
      setWarehouses(whRes.data);
      if (whRes.data.length >= 2) {
        setTrfForm((f) => ({
          ...f,
          from_warehouse_id: f.from_warehouse_id || whRes.data![0].id,
          to_warehouse_id: f.to_warehouse_id || whRes.data![1].id,
        }));
      }
    }
    if (stRes.ok && stRes.data) setWhStocks(stRes.data);
    if (trRes.ok && trRes.data) setTransfers(trRes.data);
  }, [token]);

  const loadCategories = useCallback(async () => {
    setLoading(true);
    const res = await fetchPoCategories(token);
    setLoading(false);
    setCategories(res.categories || []);
  }, [token]);

  useEffect(() => {
    if (activeSubTab === "inv_movements") void loadMovements();
    if (activeSubTab === "inv_warehouses") void loadWarehousesData();
    if (activeSubTab === "inv_categories") void loadCategories();
  }, [activeSubTab, loadMovements, loadWarehousesData, loadCategories]);

  // Derived movement stats
  const filteredMovements = useMemo(() => {
    const q = movSearch.trim().toLowerCase();
    return movements.filter((m) => {
      if (movTypeFilter !== "ALL" && m.movement_type !== movTypeFilter) return false;
      if (!q) return true;
      return (
        (m.sku || "").toLowerCase().includes(q) ||
        (m.item_name || "").toLowerCase().includes(q) ||
        m.reason_code.toLowerCase().includes(q) ||
        (m.actor_username || "").toLowerCase().includes(q)
      );
    });
  }, [movements, movTypeFilter, movSearch]);

  const movementKpis = useMemo(() => {
    let inbound = 0;
    let outbound = 0;
    let audits = 0;
    for (const m of movements) {
      if (m.movement_type === "GRN" || (m.movement_type === "RETURN" && m.qty_change > 0)) {
        inbound += Math.abs(m.qty_change);
      } else if (m.movement_type === "SALE" || m.qty_change < 0) {
        outbound += Math.abs(m.qty_change);
      }
      if (m.movement_type === "ADJUSTMENT" || m.movement_type === "TRANSFER") {
        audits += 1;
      }
    }
    return { inbound, outbound, audits };
  }, [movements]);

  // Derived category analytics merged with live items
  const categoryStats = useMemo(() => {
    const byCat = new Map<string, { skus: number; units: number; value: number }>();
    for (const it of items) {
      const key = (it.category || "General").trim();
      const prev = byCat.get(key) || { skus: 0, units: 0, value: 0 };
      const unitVal = showCost && it.unit_cost !== undefined ? it.unit_cost : it.sale_price;
      prev.skus += 1;
      prev.units += it.stock_qty;
      prev.value += it.stock_qty * unitVal;
      byCat.set(key, prev);
    }

    // Merge DB categories + any unpersisted item category names
    const merged: Array<CategoryRecord & { skus: number; units: number; value: number }> = [];
    const seen = new Set<string>();
    for (const c of categories) {
      seen.add(c.name.toLowerCase());
      const st = byCat.get(c.name) || { skus: 0, units: 0, value: 0 };
      merged.push({ ...c, ...st });
    }
    byCat.forEach((st, name) => {
      if (!seen.has(name.toLowerCase())) {
        merged.push({
          id: -merged.length - 1,
          tenant_id: "tenant_demo",
          name,
          description: "Auto-detected from catalog items",
          ...st,
        });
      }
    });

    const q = catSearch.trim().toLowerCase();
    return merged.filter(
      (c) =>
        !q || c.name.toLowerCase().includes(q) || (c.description || "").toLowerCase().includes(q)
    );
  }, [categories, items, showCost, catSearch]);

  const filteredWhStocks = useMemo(() => {
    const q = whSearch.trim().toLowerCase();
    return whStocks.filter((row) => {
      if (selectedWhId !== "ALL" && row.warehouse_id !== selectedWhId) return false;
      if (!q) return true;
      return (
        row.sku.toLowerCase().includes(q) ||
        row.item_name.toLowerCase().includes(q) ||
        row.warehouse_name.toLowerCase().includes(q)
      );
    });
  }, [whStocks, selectedWhId, whSearch]);

  // Handlers
  const handleSubmitAdjustment = async (e: React.FormEvent) => {
    e.preventDefault();
    const delta = Number.parseInt(adjDelta, 10);
    if (!adjItemId || Number.isNaN(delta) || delta === 0) {
      setBanner({ tone: "err", text: "Enter a non-zero positive or negative quantity delta." });
      return;
    }
    setSavingAdj(true);
    const res = await createStockAdjustment(token, {
      item_id: adjItemId,
      qty_change: delta,
      reason_code: adjReason.trim() || "MANUAL_ADJUSTMENT",
    });
    setSavingAdj(false);
    if (!res.ok) {
      setBanner({ tone: "err", text: res.errorMessage || "Adjustment failed." });
      return;
    }
    setAdjOpen(false);
    setBanner({ tone: "ok", text: `Stock adjustment (${delta > 0 ? `+${delta}` : delta}) recorded.` });
    await loadMovements();
    if (onRefreshAll) await onRefreshAll();
  };

  const openWarehouseModal = (wh: WarehouseRecord | null) => {
    setEditingWh(wh);
    if (wh) {
      setWhForm({
        code: wh.code,
        name: wh.name,
        address: wh.address,
        contact_person: wh.contact_person,
        phone: wh.phone,
        capacity: wh.capacity,
        is_default: wh.is_default,
        is_active: wh.is_active,
      });
    } else {
      setWhForm({
        code: `WH-0${warehouses.length + 1}`,
        name: "",
        address: "",
        contact_person: "",
        phone: "",
        capacity: 5000,
        is_default: false,
        is_active: true,
      });
    }
    setWhModalOpen(true);
  };

  const handleSaveWarehouse = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingWh(true);
    const res = editingWh
      ? await updateWarehouse(token, editingWh.id, whForm)
      : await createWarehouse(token, whForm);
    setSavingWh(false);
    if (!res.ok) {
      setBanner({ tone: "err", text: res.errorMessage || "Could not save warehouse." });
      return;
    }
    setWhModalOpen(false);
    setBanner({
      tone: "ok",
      text: editingWh ? `Updated warehouse '${whForm.name}'.` : `Created warehouse '${whForm.name}'.`,
    });
    await loadWarehousesData();
  };

  const handleDeleteWarehouse = async (wh: WarehouseRecord) => {
    if (!window.confirm(`Delete warehouse '${wh.name}' (${wh.code})?`)) return;
    const res = await deleteWarehouse(token, wh.id);
    if (!res.ok) {
      setBanner({ tone: "err", text: res.errorMessage || "Cannot delete warehouse." });
      return;
    }
    setBanner({ tone: "ok", text: `Deleted warehouse '${wh.name}'.` });
    await loadWarehousesData();
  };

  const handleCreateTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingWh(true);
    const res = await createStockTransfer(token, trfForm);
    setSavingWh(false);
    if (!res.ok) {
      setBanner({ tone: "err", text: res.errorMessage || "Stock transfer failed." });
      return;
    }
    setTrfModalOpen(false);
    setBanner({
      tone: "ok",
      text: `Completed stock transfer ${res.data?.transfer_number} (${trfForm.quantity} units).`,
    });
    await loadWarehousesData();
    if (onRefreshAll) await onRefreshAll();
  };

  const openCategoryModal = (cat: CategoryRecord | null) => {
    setEditingCat(cat && cat.id > 0 ? cat : null);
    setCatForm({
      name: cat ? cat.name : "",
      description: cat ? cat.description : "",
    });
    setCatModalOpen(true);
  };

  const handleSaveCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingCat(true);
    const res = editingCat
      ? await updatePoCategory(token, editingCat.id, catForm)
      : await createPoCategory(token, catForm);
    setSavingCat(false);
    if (!res.ok) {
      setBanner({ tone: "err", text: res.errorMessage || "Could not save category." });
      return;
    }
    setCatModalOpen(false);
    setBanner({
      tone: "ok",
      text: editingCat ? `Updated category '${catForm.name}'.` : `Created category '${catForm.name}'.`,
    });
    await loadCategories();
    if (onRefreshAll) await onRefreshAll();
  };

  const handleDeleteCategory = async (cat: CategoryRecord) => {
    if (cat.id <= 0) return;
    if (!window.confirm(`Delete category '${cat.name}'?`)) return;
    const res = await deletePoCategory(token, cat.id);
    if (!res.ok) {
      setBanner({ tone: "err", text: res.errorMessage || "Cannot delete category." });
      return;
    }
    setBanner({ tone: "ok", text: `Deleted category '${cat.name}'.` });
    await loadCategories();
  };

  const selectedAdjItem = items.find((i) => i.id === adjItemId);

  return (
    <div className="space-y-5">
      {/* Suite Sub-Navigation Pill Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/90 bg-white p-2.5 shadow-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => onOpenTab("inventory")}
            className="inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold text-slate-600 transition hover:bg-slate-100 hover:text-slate-900"
          >
            <Boxes className="h-3.5 w-3.5 text-slate-400" />
            Products
          </button>
          {(
            [
              { id: "inv_movements", label: "Stock Movements", icon: ArrowLeftRight },
              { id: "inv_warehouses", label: "Warehouses", icon: Warehouse },
              { id: "inv_categories", label: "Product Categories", icon: Tags },
            ] as const
          ).map((t) => {
            const Icon = t.icon;
            const active = activeSubTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => onOpenTab(t.id)}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                  active
                    ? "bg-[#EEF2FF] font-bold text-[#4F46E5] ring-1 ring-indigo-200"
                    : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {t.label}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => {
            if (activeSubTab === "inv_movements") void loadMovements();
            if (activeSubTab === "inv_warehouses") void loadWarehousesData();
            if (activeSubTab === "inv_categories") void loadCategories();
          }}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          Refresh
        </button>
      </div>

      {banner && (
        <div
          className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-2.5 text-xs font-semibold ${
            banner.tone === "ok"
              ? "border-emerald-200 bg-emerald-50 text-emerald-900"
              : "border-rose-200 bg-rose-50 text-rose-900"
          }`}
        >
          <span className="flex items-center gap-2">
            {banner.tone === "ok" ? (
              <CheckCircle2 className="h-4 w-4 text-emerald-600" />
            ) : (
              <AlertTriangle className="h-4 w-4 text-rose-600" />
            )}
            {banner.text}
          </span>
          <button type="button" onClick={() => setBanner(null)} className="underline">
            Dismiss
          </button>
        </div>
      )}

      {/* =================================================================== */}
      {/* 1. STOCK MOVEMENTS & ADJUSTMENTS                                    */}
      {/* =================================================================== */}
      {activeSubTab === "inv_movements" && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Ledger Entries
              </div>
              <div className="mt-1 text-2xl font-bold tabular-nums text-slate-900">
                {movements.length}
              </div>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
              <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-emerald-700">
                <span>Inbound Units</span>
                <ArrowDownLeft className="h-4 w-4" />
              </div>
              <div className="mt-1 text-2xl font-bold tabular-nums text-emerald-800">
                +{movementKpis.inbound.toLocaleString()}
              </div>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
              <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-indigo-700">
                <span>Outbound Units</span>
                <ArrowUpRight className="h-4 w-4" />
              </div>
              <div className="mt-1 text-2xl font-bold tabular-nums text-slate-900">
                -{movementKpis.outbound.toLocaleString()}
              </div>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Adjustments &amp; Transfers
              </div>
              <div className="mt-1 text-2xl font-bold tabular-nums text-slate-900">
                {movementKpis.audits}
              </div>
            </div>
          </div>

          <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 p-4">
              <div className="flex flex-wrap items-center gap-1.5">
                {["ALL", "SALE", "GRN", "ADJUSTMENT", "RETURN", "TRANSFER"].map((mt) => (
                  <button
                    key={mt}
                    type="button"
                    onClick={() => setMovTypeFilter(mt)}
                    className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold transition ${
                      movTypeFilter === mt
                        ? "bg-[#4F46E5] text-white"
                        : "bg-slate-100 text-slate-600 hover:bg-slate-200/70"
                    }`}
                  >
                    {mt}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                  <input
                    type="search"
                    value={movSearch}
                    onChange={(e) => setMovSearch(e.target.value)}
                    placeholder="Search SKU, item, reason..."
                    className="h-9 rounded-xl border border-slate-200 bg-slate-50 pl-8 pr-3 text-xs outline-none focus:border-[#4F46E5] focus:bg-white"
                  />
                </div>
                {canAdjust && !isOnboardingLocked && (
                  <button
                    type="button"
                    disabled={!isOnline}
                    onClick={() => setAdjOpen(true)}
                    className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[#4F46E5] px-3.5 text-xs font-semibold text-white transition hover:bg-indigo-700 disabled:opacity-50"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Record Adjustment
                  </button>
                )}
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="min-w-full text-xs">
                <thead className="bg-slate-50 text-left font-semibold uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="px-4 py-3">ID</th>
                    <th className="px-4 py-3">Timestamp</th>
                    <th className="px-4 py-3">SKU &amp; Product</th>
                    <th className="px-4 py-3">Type</th>
                    <th className="px-4 py-3 text-right">Qty Delta</th>
                    <th className="px-4 py-3">Actor</th>
                    <th className="px-4 py-3">Reason / Reference</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredMovements.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-10 text-center text-slate-400">
                        {isOnline
                          ? "No stock movements match your current filter."
                          : "Connect to the live FastAPI backend to inspect persisted stock ledger entries."}
                      </td>
                    </tr>
                  ) : (
                    filteredMovements.map((m) => (
                      <tr key={m.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-2.5 font-mono text-slate-500">#{m.id}</td>
                        <td className="px-4 py-2.5 whitespace-nowrap text-slate-600">
                          {formatDateTime(m.timestamp)}
                        </td>
                        <td className="px-4 py-2.5">
                          <span className="font-mono font-semibold text-slate-900">
                            {m.sku || `Item #${m.item_id}`}
                          </span>
                          {m.item_name ? (
                            <span className="ml-2 text-slate-500">{m.item_name}</span>
                          ) : null}
                        </td>
                        <td className="px-4 py-2.5">
                          <span
                            className={`inline-flex rounded-full px-2 py-0.5 font-mono text-[10.5px] font-bold ring-1 ${
                              MOVEMENT_BADGES[m.movement_type] ||
                              "bg-slate-100 text-slate-700 ring-slate-200"
                            }`}
                          >
                            {m.movement_type}
                          </span>
                        </td>
                        <td
                          className={`px-4 py-2.5 text-right font-mono font-bold ${
                            m.qty_change >= 0 ? "text-emerald-700" : "text-rose-700"
                          }`}
                        >
                          {m.qty_change > 0 ? `+${m.qty_change}` : m.qty_change}
                        </td>
                        <td className="px-4 py-2.5 font-mono text-slate-600">
                          {m.actor_username || `emp#${m.actor_id}`}
                        </td>
                        <td className="px-4 py-2.5 font-mono text-slate-600">{m.reason_code}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* =================================================================== */}
      {/* 2. WAREHOUSES & INTER-WAREHOUSE TRANSFERS                           */}
      {/* =================================================================== */}
      {activeSubTab === "inv_warehouses" && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-bold text-slate-900">
                Storage Warehouses &amp; Locations
              </h3>
              <p className="text-xs text-slate-500">
                Manage physical branches, track per-warehouse stock allocations, and execute audited stock transfers.
              </p>
            </div>
            {canManageWarehouses && !isOnboardingLocked && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={!isOnline || warehouses.length < 2}
                  onClick={() => setTrfModalOpen(true)}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3.5 text-xs font-semibold text-[#4F46E5] transition hover:bg-indigo-100 disabled:opacity-50"
                >
                  <ArrowLeftRight className="h-3.5 w-3.5" />
                  Transfer Stock
                </button>
                <button
                  type="button"
                  disabled={!isOnline}
                  onClick={() => openWarehouseModal(null)}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[#4F46E5] px-3.5 text-xs font-semibold text-white transition hover:bg-indigo-700 disabled:opacity-50"
                >
                  <Plus className="h-3.5 w-3.5" />
                  New Warehouse
                </button>
              </div>
            )}
          </div>

          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {warehouses.map((wh) => {
              const utilPct =
                wh.capacity > 0 ? Math.min(100, Math.round((wh.total_units / wh.capacity) * 100)) : 0;
              return (
                <div
                  key={wh.id}
                  className={`flex flex-col justify-between rounded-2xl border bg-white p-4 shadow-xs transition ${
                    selectedWhId === wh.id
                      ? "border-[#4F46E5] ring-2 ring-indigo-500/15"
                      : "border-slate-200/85"
                  }`}
                >
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10.5px] font-bold text-slate-700">
                            {wh.code}
                          </span>
                          {wh.is_default && (
                            <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-[#4F46E5] ring-1 ring-indigo-200">
                              Default
                            </span>
                          )}
                        </div>
                        <h4 className="mt-1 text-sm font-bold text-slate-900">{wh.name}</h4>
                      </div>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ring-1 ${
                          wh.is_active
                            ? "bg-emerald-50 text-emerald-700 ring-emerald-200"
                            : "bg-slate-100 text-slate-500 ring-slate-200"
                        }`}
                      >
                        {wh.is_active ? "Active" : "Inactive"}
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5 text-xs text-slate-500">
                      <MapPin className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                      <span className="truncate">{wh.address || "No address specified"}</span>
                    </div>

                    <div>
                      <div className="mb-1 flex justify-between text-[11px] font-medium text-slate-600">
                        <span>
                          {wh.total_units.toLocaleString()} units ({wh.total_skus} SKUs)
                        </span>
                        <span>Cap: {wh.capacity.toLocaleString()}</span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                        <div
                          className="h-full rounded-full bg-[#4F46E5]"
                          style={{ width: `${utilPct}%` }}
                        />
                      </div>
                    </div>
                  </div>

                  <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3">
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedWhId((prev) => (prev === wh.id ? "ALL" : wh.id))
                      }
                      className="text-xs font-semibold text-[#4F46E5] hover:underline"
                    >
                      {selectedWhId === wh.id ? "Showing Balances ✓" : "Filter Balances"}
                    </button>
                    {canManageWarehouses && !isOnboardingLocked && (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openWarehouseModal(wh)}
                          className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50"
                          title="Edit warehouse"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>
                        {!wh.is_default && (
                          <button
                            type="button"
                            onClick={() => void handleDeleteWarehouse(wh)}
                            className="rounded-lg border border-rose-200 bg-rose-50 p-1.5 text-rose-700 hover:bg-rose-100"
                            title="Delete empty warehouse"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 p-4">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setWhSubView("balances")}
                  className={`rounded-xl px-3.5 py-1.5 text-xs font-semibold transition ${
                    whSubView === "balances"
                      ? "bg-[#EEF2FF] text-[#4F46E5] ring-1 ring-indigo-200"
                      : "text-slate-600 hover:bg-slate-100"
                  }`}
                >
                  Per-Warehouse Stock ({filteredWhStocks.length})
                </button>
                <button
                  type="button"
                  onClick={() => setWhSubView("transfers")}
                  className={`rounded-xl px-3.5 py-1.5 text-xs font-semibold transition ${
                    whSubView === "transfers"
                      ? "bg-[#EEF2FF] text-[#4F46E5] ring-1 ring-indigo-200"
                      : "text-slate-600 hover:bg-slate-100"
                  }`}
                >
                  Transfer History ({transfers.length})
                </button>
              </div>

              {whSubView === "balances" && (
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                  <input
                    type="search"
                    value={whSearch}
                    onChange={(e) => setWhSearch(e.target.value)}
                    placeholder="Filter SKU or warehouse..."
                    className="h-9 rounded-xl border border-slate-200 bg-slate-50 pl-8 pr-3 text-xs outline-none focus:border-[#4F46E5] focus:bg-white"
                  />
                </div>
              )}
            </div>

            {whSubView === "balances" ? (
              <div className="overflow-x-auto">
                <table className="min-w-full text-xs">
                  <thead className="bg-slate-50 text-left font-semibold uppercase tracking-wider text-slate-500">
                    <tr>
                      <th className="px-4 py-3">Warehouse</th>
                      <th className="px-4 py-3">SKU</th>
                      <th className="px-4 py-3">Product Name</th>
                      <th className="px-4 py-3">Category</th>
                      <th className="px-4 py-3 text-right">Allocated Qty</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredWhStocks.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="px-4 py-8 text-center text-slate-400">
                          No allocated stock rows match the active filter.
                        </td>
                      </tr>
                    ) : (
                      filteredWhStocks.slice(0, 150).map((row) => (
                        <tr key={`${row.warehouse_id}-${row.item_id}`} className="hover:bg-slate-50/70">
                          <td className="px-4 py-2.5 font-medium text-slate-800">
                            <span className="mr-1.5 rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px]">
                              {row.warehouse_code}
                            </span>
                            {row.warehouse_name}
                          </td>
                          <td className="px-4 py-2.5 font-mono font-semibold text-slate-900">
                            {row.sku}
                          </td>
                          <td className="px-4 py-2.5 text-slate-700">{row.item_name}</td>
                          <td className="px-4 py-2.5 text-slate-500">{row.category}</td>
                          <td className="px-4 py-2.5 text-right font-mono font-bold text-slate-900">
                            {row.quantity.toLocaleString()}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="min-w-full text-xs">
                  <thead className="bg-slate-50 text-left font-semibold uppercase tracking-wider text-slate-500">
                    <tr>
                      <th className="px-4 py-3">Transfer #</th>
                      <th className="px-4 py-3">Route</th>
                      <th className="px-4 py-3">Item</th>
                      <th className="px-4 py-3 text-right">Qty</th>
                      <th className="px-4 py-3">Date</th>
                      <th className="px-4 py-3">Notes</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {transfers.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                          No inter-warehouse transfers recorded yet.
                        </td>
                      </tr>
                    ) : (
                      transfers.map((t) => (
                        <tr key={t.id} className="hover:bg-slate-50/70">
                          <td className="px-4 py-2.5 font-mono font-bold text-[#4F46E5]">
                            {t.transfer_number}
                          </td>
                          <td className="px-4 py-2.5 font-medium text-slate-800">
                            {t.from_warehouse_name}{" "}
                            <ArrowRight className="mx-1 inline h-3 w-3 text-slate-400" />{" "}
                            {t.to_warehouse_name}
                          </td>
                          <td className="px-4 py-2.5">
                            <span className="font-mono font-semibold">{t.sku}</span> — {t.item_name}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono font-bold text-emerald-700">
                            {t.quantity}
                          </td>
                          <td className="px-4 py-2.5 text-slate-500">
                            {formatDateTime(t.created_at)}
                          </td>
                          <td className="px-4 py-2.5 text-slate-500">{t.notes || "—"}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}

      {/* =================================================================== */}
      {/* 3. PRODUCT CATEGORIES                                               */}
      {/* =================================================================== */}
      {activeSubTab === "inv_categories" && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
            <div>
              <h3 className="text-base font-bold text-slate-900">Product Categories</h3>
              <p className="text-xs text-slate-500">
                Organize SKUs into clean merchandising groups with live unit &amp; valuation metrics.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  type="search"
                  value={catSearch}
                  onChange={(e) => setCatSearch(e.target.value)}
                  placeholder="Search category..."
                  className="h-9 rounded-xl border border-slate-200 bg-slate-50 pl-8 pr-3 text-xs outline-none focus:border-[#4F46E5] focus:bg-white"
                />
              </div>
              {canManageCategories && !isOnboardingLocked && (
                <button
                  type="button"
                  disabled={!isOnline}
                  onClick={() => openCategoryModal(null)}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[#4F46E5] px-3.5 text-xs font-semibold text-white transition hover:bg-indigo-700 disabled:opacity-50"
                >
                  <Plus className="h-3.5 w-3.5" />
                  New Category
                </button>
              )}
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {categoryStats.map((cat) => (
              <div
                key={cat.name}
                className="flex flex-col justify-between rounded-2xl border border-slate-200/85 bg-white p-4 shadow-xs"
              >
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-50 text-[#4F46E5] ring-1 ring-indigo-100">
                        <Tags className="h-4 w-4" />
                      </span>
                      <div>
                        <h4 className="text-sm font-bold text-slate-900">{cat.name}</h4>
                        <p className="text-[11px] text-slate-500">
                          {cat.skus} SKU{cat.skus === 1 ? "" : "s"} · {cat.units.toLocaleString()} units
                        </p>
                      </div>
                    </div>
                  </div>
                  <p className="text-xs text-slate-600">
                    {cat.description || "Standard retail & wholesale merchandise category."}
                  </p>
                  <div className="rounded-xl bg-slate-50 px-3 py-2 text-xs">
                    <span className="text-slate-500">{showCost ? "Cost Value: " : "Retail Value: "}</span>
                    <span className="font-mono font-bold text-slate-900">
                      {formatCurrency(cat.value)}
                    </span>
                  </div>
                </div>

                <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3">
                  <button
                    type="button"
                    onClick={() => setInspectCategory(cat.name)}
                    className="text-xs font-semibold text-[#4F46E5] hover:underline"
                  >
                    View Items ({cat.skus})
                  </button>
                  {canManageCategories && !isOnboardingLocked && cat.id > 0 && (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => openCategoryModal(cat)}
                        className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteCategory(cat)}
                        className="rounded-lg border border-rose-200 bg-rose-50 p-1.5 text-rose-700 hover:bg-rose-100"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Stock Adjustment Modal */}
      {adjOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-xs">
          <form
            onSubmit={handleSubmitAdjustment}
            className="w-full max-w-md space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h4 className="text-sm font-bold text-slate-900">
                Record Stock Adjustment / Cycle Count
              </h4>
              <button type="button" onClick={() => setAdjOpen(false)}>
                <X className="h-4 w-4 text-slate-400" />
              </button>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Target Item</label>
              <select
                value={adjItemId}
                onChange={(e) => setAdjItemId(Number(e.target.value))}
                className="h-9 w-full rounded-xl border border-slate-200 px-3 text-xs"
              >
                {items.map((it) => (
                  <option key={it.id} value={it.id}>
                    {it.sku} — {it.name} (Current: {it.stock_qty})
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Qty Delta (+/-)
                </label>
                <input
                  type="number"
                  required
                  value={adjDelta}
                  onChange={(e) => setAdjDelta(e.target.value)}
                  className="h-9 w-full rounded-xl border border-slate-200 px-3 font-mono text-xs"
                />
              </div>
              <div className="rounded-xl bg-slate-50 p-2.5 text-xs">
                <div className="text-[10px] font-semibold uppercase text-slate-400">New Balance</div>
                <div className="mt-0.5 font-mono text-sm font-bold text-slate-900">
                  {(selectedAdjItem?.stock_qty ?? 0) + (Number.parseInt(adjDelta, 10) || 0)}
                </div>
              </div>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Reason Code</label>
              <select
                value={adjReason}
                onChange={(e) => setAdjReason(e.target.value)}
                className="h-9 w-full rounded-xl border border-slate-200 px-3 font-mono text-xs"
              >
                {ADJUSTMENT_REASONS.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex justify-end gap-2 border-t border-slate-100 pt-3">
              <button
                type="button"
                onClick={() => setAdjOpen(false)}
                className="h-9 rounded-xl border border-slate-200 px-4 text-xs font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingAdj}
                className="h-9 rounded-xl bg-[#4F46E5] px-4 text-xs font-semibold text-white hover:bg-indigo-700"
              >
                {savingAdj ? "Saving..." : "Apply Adjustment"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Warehouse Create/Edit Modal */}
      {whModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-xs">
          <form
            onSubmit={handleSaveWarehouse}
            className="w-full max-w-md space-y-3.5 rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h4 className="text-sm font-bold text-slate-900">
                {editingWh ? `Edit Warehouse: ${editingWh.code}` : "Create Storage Warehouse"}
              </h4>
              <button type="button" onClick={() => setWhModalOpen(false)}>
                <X className="h-4 w-4 text-slate-400" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Code</label>
                <input
                  required
                  value={whForm.code}
                  onChange={(e) => setWhForm((f) => ({ ...f, code: e.target.value }))}
                  className="h-9 w-full rounded-xl border border-slate-200 px-3 font-mono text-xs uppercase"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Capacity</label>
                <input
                  type="number"
                  min={0}
                  value={whForm.capacity}
                  onChange={(e) =>
                    setWhForm((f) => ({ ...f, capacity: Math.max(0, Number(e.target.value) || 0) }))
                  }
                  className="h-9 w-full rounded-xl border border-slate-200 px-3 font-mono text-xs"
                />
              </div>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Name</label>
              <input
                required
                value={whForm.name}
                onChange={(e) => setWhForm((f) => ({ ...f, name: e.target.value }))}
                placeholder="e.g., Northern Cold Storage"
                className="h-9 w-full rounded-xl border border-slate-200 px-3 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Address</label>
              <input
                value={whForm.address}
                onChange={(e) => setWhForm((f) => ({ ...f, address: e.target.value }))}
                className="h-9 w-full rounded-xl border border-slate-200 px-3 text-xs"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Contact</label>
                <input
                  value={whForm.contact_person}
                  onChange={(e) => setWhForm((f) => ({ ...f, contact_person: e.target.value }))}
                  className="h-9 w-full rounded-xl border border-slate-200 px-3 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Phone</label>
                <input
                  value={whForm.phone}
                  onChange={(e) => setWhForm((f) => ({ ...f, phone: e.target.value }))}
                  className="h-9 w-full rounded-xl border border-slate-200 px-3 text-xs"
                />
              </div>
            </div>
            <div className="flex items-center gap-5 pt-1 text-xs font-medium text-slate-700">
              <label className="inline-flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={whForm.is_default}
                  onChange={(e) => setWhForm((f) => ({ ...f, is_default: e.target.checked }))}
                />
                Default Warehouse
              </label>
              <label className="inline-flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={whForm.is_active}
                  onChange={(e) => setWhForm((f) => ({ ...f, is_active: e.target.checked }))}
                />
                Active
              </label>
            </div>
            <div className="flex justify-end gap-2 border-t border-slate-100 pt-3">
              <button
                type="button"
                onClick={() => setWhModalOpen(false)}
                className="h-9 rounded-xl border border-slate-200 px-4 text-xs font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingWh}
                className="h-9 rounded-xl bg-[#4F46E5] px-4 text-xs font-semibold text-white hover:bg-indigo-700"
              >
                {savingWh ? "Saving..." : "Save Warehouse"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Inter-Warehouse Stock Transfer Modal */}
      {trfModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-xs">
          <form
            onSubmit={handleCreateTransfer}
            className="w-full max-w-md space-y-3.5 rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h4 className="text-sm font-bold text-slate-900">Inter-Warehouse Stock Transfer</h4>
              <button type="button" onClick={() => setTrfModalOpen(false)}>
                <X className="h-4 w-4 text-slate-400" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Source Warehouse
                </label>
                <select
                  value={trfForm.from_warehouse_id}
                  onChange={(e) =>
                    setTrfForm((f) => ({ ...f, from_warehouse_id: Number(e.target.value) }))
                  }
                  className="h-9 w-full rounded-xl border border-slate-200 px-2.5 text-xs"
                >
                  {warehouses.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.code} — {w.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Destination
                </label>
                <select
                  value={trfForm.to_warehouse_id}
                  onChange={(e) =>
                    setTrfForm((f) => ({ ...f, to_warehouse_id: Number(e.target.value) }))
                  }
                  className="h-9 w-full rounded-xl border border-slate-200 px-2.5 text-xs"
                >
                  {warehouses.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.code} — {w.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div className="col-span-2">
                <label className="mb-1 block text-xs font-semibold text-slate-700">Product</label>
                <select
                  value={trfForm.item_id}
                  onChange={(e) => setTrfForm((f) => ({ ...f, item_id: Number(e.target.value) }))}
                  className="h-9 w-full rounded-xl border border-slate-200 px-2.5 text-xs"
                >
                  {items.map((it) => (
                    <option key={it.id} value={it.id}>
                      {it.sku} — {it.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Qty</label>
                <input
                  type="number"
                  min={1}
                  required
                  value={trfForm.quantity}
                  onChange={(e) =>
                    setTrfForm((f) => ({ ...f, quantity: Math.max(1, Number(e.target.value) || 1) }))
                  }
                  className="h-9 w-full rounded-xl border border-slate-200 px-3 font-mono text-xs"
                />
              </div>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Notes</label>
              <input
                value={trfForm.notes}
                onChange={(e) => setTrfForm((f) => ({ ...f, notes: e.target.value }))}
                placeholder="e.g., Replenish front retail counter"
                className="h-9 w-full rounded-xl border border-slate-200 px-3 text-xs"
              />
            </div>
            <div className="flex justify-end gap-2 border-t border-slate-100 pt-3">
              <button
                type="button"
                onClick={() => setTrfModalOpen(false)}
                className="h-9 rounded-xl border border-slate-200 px-4 text-xs font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingWh}
                className="h-9 rounded-xl bg-[#4F46E5] px-4 text-xs font-semibold text-white hover:bg-indigo-700"
              >
                {savingWh ? "Transferring..." : "Execute Transfer"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Category Create/Edit Modal */}
      {catModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-xs">
          <form
            onSubmit={handleSaveCategory}
            className="w-full max-w-md space-y-3.5 rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h4 className="text-sm font-bold text-slate-900">
                {editingCat ? `Edit Category: ${editingCat.name}` : "New Product Category"}
              </h4>
              <button type="button" onClick={() => setCatModalOpen(false)}>
                <X className="h-4 w-4 text-slate-400" />
              </button>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Category Name
              </label>
              <input
                required
                value={catForm.name}
                onChange={(e) => setCatForm((f) => ({ ...f, name: e.target.value }))}
                placeholder="e.g., Cold Beverages"
                className="h-9 w-full rounded-xl border border-slate-200 px-3 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Description</label>
              <textarea
                rows={2}
                value={catForm.description}
                onChange={(e) => setCatForm((f) => ({ ...f, description: e.target.value }))}
                className="w-full rounded-xl border border-slate-200 p-3 text-xs"
              />
            </div>
            <div className="flex justify-end gap-2 border-t border-slate-100 pt-3">
              <button
                type="button"
                onClick={() => setCatModalOpen(false)}
                className="h-9 rounded-xl border border-slate-200 px-4 text-xs font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingCat}
                className="h-9 rounded-xl bg-[#4F46E5] px-4 text-xs font-semibold text-white hover:bg-indigo-700"
              >
                {savingCat ? "Saving..." : "Save Category"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Inspect Category Items Modal */}
      {inspectCategory && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-xs">
          <div className="w-full max-w-2xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
              <div className="flex items-center gap-2">
                <Package className="h-4 w-4 text-[#4F46E5]" />
                <h4 className="text-sm font-bold text-slate-900">
                  Products in &ldquo;{inspectCategory}&rdquo;
                </h4>
              </div>
              <button type="button" onClick={() => setInspectCategory(null)}>
                <X className="h-4 w-4 text-slate-400" />
              </button>
            </div>
            <div className="max-h-[60vh] overflow-y-auto">
              <table className="min-w-full text-xs">
                <thead className="bg-slate-50 text-left font-semibold uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-2.5">SKU</th>
                    <th className="px-4 py-2.5">Name</th>
                    <th className="px-4 py-2.5 text-right">On Hand</th>
                    <th className="px-4 py-2.5 text-right">Sale Price</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {items
                    .filter(
                      (it) =>
                        (it.category || "General").toLowerCase() === inspectCategory.toLowerCase()
                    )
                    .map((it) => (
                      <tr key={it.id}>
                        <td className="px-4 py-2 font-mono font-semibold text-slate-900">{it.sku}</td>
                        <td className="px-4 py-2 text-slate-700">{it.name}</td>
                        <td className="px-4 py-2 text-right font-mono">{it.stock_qty}</td>
                        <td className="px-4 py-2 text-right font-mono">
                          {formatCurrency(it.sale_price)}
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
            <div className="flex justify-end gap-2 border-t border-slate-100 bg-slate-50 px-5 py-3">
              <button
                type="button"
                onClick={() => {
                  setInspectCategory(null);
                  onOpenTab("inventory");
                }}
                className="rounded-xl bg-[#4F46E5] px-4 py-2 text-xs font-semibold text-white"
              >
                Open in Products Catalog
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
