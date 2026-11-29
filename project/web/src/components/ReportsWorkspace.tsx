"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowDownUp,
  BarChart3,
  Boxes,
  Calendar,
  CheckCircle2,
  ClipboardList,
  CreditCard,
  Download,
  FileBarChart2,
  Filter,
  PackageCheck,
  Printer,
  RefreshCw,
  RotateCcw,
  Search,
  ShoppingBag,
  Sparkles,
  TrendingUp,
  Users,
  X,
} from "lucide-react";
import {
  CategoryRecord,
  CompanyHeaderInfo,
  EmployeeAccount,
  ERPItem,
  GRNRecord,
  PurchaseOrderRow,
  ReturnNoteRecord,
  SaleRecord,
  SupplierRecord,
} from "@/types/erp";
import {
  fetchCompanyHeader,
  fetchGrns,
  fetchPoCategories,
  fetchPoSuppliers,
  fetchPosSales,
  fetchPurchaseOrders,
  fetchRbacUsers,
  fetchReturnNotes,
} from "@/lib/api";
import { formatCurrency } from "@/lib/format";

type ReportSection =
  | "overview"
  | "item_sales"
  | "category_wise"
  | "cashier_wise"
  | "grn_po"
  | "returns";

type QuickRangeKey = "all" | "1" | "7" | "30" | "month" | "custom";
type ItemSortKey = "qty_sold" | "revenue" | "stock_qty" | "name";
type GrnPoView = "both" | "grn" | "po";

interface ReportsWorkspaceProps {
  token: string | null;
  isOnline: boolean;
  businessName?: string;
  items: ERPItem[];
}

const CHART_COLORS = [
  "#4F46E5",
  "#0EA5E9",
  "#10B981",
  "#F59E0B",
  "#EC4899",
  "#8B5CF6",
  "#14B8A6",
  "#F97316",
];

function toDateKey(iso?: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso).slice(0, 10);
  return d.toISOString().slice(0, 10);
}

function inDateRange(iso: string | undefined | null, from: string, to: string): boolean {
  const key = toDateKey(iso);
  if (!key) return !from && !to;
  if (from && key < from) return false;
  if (to && key > to) return false;
  return true;
}

function escapeHtml(raw: unknown): string {
  return String(raw ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function downloadCsv(filename: string, headers: string[], rows: Array<Array<string | number>>) {
  const esc = (v: string | number) => {
    const s = String(v ?? "");
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [headers.map(esc).join(","), ...rows.map((r) => r.map(esc).join(","))];
  const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

interface SalesPoint {
  date: string;
  revenue: number;
  invoices: number;
  units: number;
}

function SalesTrendLineChart({ data }: { data: SalesPoint[] }) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  if (data.length === 0) {
    return (
      <div className="flex h-64 items-center justify-center rounded-xl border border-dashed border-slate-200 bg-slate-50/40 text-xs text-slate-400">
        No sales data matches the selected filters.
      </div>
    );
  }

  const width = 680;
  const height = 240;
  const padL = 64;
  const padR = 20;
  const padT = 22;
  const padB = 34;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const maxRev = Math.max(10, ...data.map((d) => d.revenue));
  const coords = data.map((d, idx) => {
    const x =
      data.length === 1 ? padL + plotW / 2 : padL + (idx / (data.length - 1)) * plotW;
    const y = padT + plotH - (d.revenue / maxRev) * plotH;
    return { x, y, ...d };
  });

  const linePath = coords.map((c, i) => `${i === 0 ? "M" : "L"} ${c.x} ${c.y}`).join(" ");
  const areaPath =
    coords.length > 0
      ? `${linePath} L ${coords[coords.length - 1].x} ${padT + plotH} L ${coords[0].x} ${padT + plotH} Z`
      : "";

  const ticks = [0, 0.25, 0.5, 0.75, 1];
  const active = hoverIdx !== null ? coords[hoverIdx] : coords[coords.length - 1];

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="font-medium text-slate-500">
          {data.length} day{data.length === 1 ? "" : "s"} in view
        </span>
        {active && (
          <div className="inline-flex items-center gap-2 rounded-full border border-indigo-200/80 bg-indigo-50/80 px-3 py-1 font-semibold text-indigo-900">
            <span className="h-2 w-2 rounded-full bg-[#4F46E5]" />
            <span>{active.date}</span>
            <span className="font-mono font-bold">{formatCurrency(active.revenue)}</span>
            <span className="text-[11px] text-indigo-700/80">
              ({active.invoices} inv · {active.units} units)
            </span>
          </div>
        )}
      </div>
      <div className="w-full overflow-x-auto">
        <svg viewBox={`0 0 ${width} ${height}`} className="h-60 w-full min-w-[460px]">
          <defs>
            <linearGradient id="reportsSalesAreaGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#4F46E5" stopOpacity="0.24" />
              <stop offset="100%" stopColor="#4F46E5" stopOpacity="0.01" />
            </linearGradient>
          </defs>
          {ticks.map((t, i) => {
            const y = padT + plotH - t * plotH;
            const val = maxRev * t;
            return (
              <g key={i}>
                <line
                  x1={padL}
                  y1={y}
                  x2={width - padR}
                  y2={y}
                  stroke="#e2e8f0"
                  strokeDasharray="3 3"
                />
                <text x={padL - 8} y={y + 3} textAnchor="end" fontSize="10" fill="#64748b">
                  {val >= 1000 ? `${(val / 1000).toFixed(1)}k` : Math.round(val)}
                </text>
              </g>
            );
          })}
          {active && (
            <line
              x1={active.x}
              y1={padT}
              x2={active.x}
              y2={padT + plotH}
              stroke="#6366F1"
              strokeWidth="1"
              strokeDasharray="3 3"
              opacity={hoverIdx !== null ? 0.8 : 0.25}
            />
          )}
          <path d={areaPath} fill="url(#reportsSalesAreaGrad)" />
          <path
            d={linePath}
            fill="none"
            stroke="#4F46E5"
            strokeWidth="2.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          {coords.map((c, idx) => {
            const showLabel =
              data.length <= 10 ||
              idx === 0 ||
              idx === data.length - 1 ||
              idx % Math.ceil(data.length / 6) === 0;
            const isHovered = hoverIdx === idx;
            return (
              <g
                key={c.date}
                onMouseEnter={() => setHoverIdx(idx)}
                onMouseLeave={() => setHoverIdx(null)}
                className="cursor-pointer"
              >
                <rect
                  x={c.x - 14}
                  y={padT}
                  width={28}
                  height={plotH}
                  fill="transparent"
                />
                <circle
                  cx={c.x}
                  cy={c.y}
                  r={isHovered ? 6 : 3.5}
                  fill={isHovered ? "#312e81" : "#4F46E5"}
                  stroke="#ffffff"
                  strokeWidth="2"
                />
                {showLabel && (
                  <text
                    x={c.x}
                    y={height - 10}
                    textAnchor="middle"
                    fontSize="9.5"
                    fill={isHovered ? "#312e81" : "#64748b"}
                    fontWeight={isHovered ? "700" : "500"}
                  >
                    {c.date.slice(5)}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}

interface TopItemPoint {
  name: string;
  sku: string;
  qty: number;
  revenue: number;
}

function MostSellingItemsChart({ items }: { items: TopItemPoint[] }) {
  if (items.length === 0) {
    return (
      <div className="flex h-64 items-center justify-center rounded-xl border border-dashed border-slate-200 bg-slate-50/40 text-xs text-slate-400">
        No sold items match the selected filters.
      </div>
    );
  }
  const maxQty = Math.max(1, ...items.map((i) => i.qty));
  return (
    <div className="space-y-3">
      {items.map((it, idx) => {
        const pct = Math.max(6, Math.round((it.qty / maxQty) * 100));
        const color = CHART_COLORS[idx % CHART_COLORS.length];
        return (
          <div key={it.sku} className="space-y-1.5">
            <div className="flex items-center justify-between gap-2 text-xs">
              <div className="flex min-w-0 items-center gap-2 font-semibold text-slate-800">
                <span
                  className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md text-[10px] font-bold text-white"
                  style={{ backgroundColor: color }}
                >
                  {idx + 1}
                </span>
                <span className="truncate">{it.name}</span>
                <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-500">
                  {it.sku}
                </span>
              </div>
              <div className="shrink-0 font-mono text-[11px] font-bold text-slate-900">
                {it.qty} · {formatCurrency(it.revenue)}
              </div>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
              <div
                className="h-full rounded-full transition-all duration-300"
                style={{ width: `${pct}%`, backgroundColor: color }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}

interface CategorySharePoint {
  category: string;
  revenue: number;
  units: number;
}

function CategoryDonutChart({ data }: { data: CategorySharePoint[] }) {
  const [hoveredCat, setHoveredCat] = useState<string | null>(null);
  const total = data.reduce((s, d) => s + d.revenue, 0);
  if (data.length === 0 || total <= 0) {
    return (
      <div className="flex h-56 items-center justify-center rounded-xl border border-dashed border-slate-200 bg-slate-50/40 text-xs text-slate-400">
        No category sales data for selected filters.
      </div>
    );
  }

  const radius = 56;
  const circumference = 2 * Math.PI * radius;
  let cumulative = 0;
  const activeSeg = hoveredCat ? data.find((d) => d.category === hoveredCat) : null;

  return (
    <div className="flex flex-col items-center gap-5 sm:flex-row">
      <svg viewBox="0 0 150 150" className="h-44 w-44 shrink-0">
        <g transform="rotate(-90 75 75)">
          {data.slice(0, 8).map((seg, i) => {
            const frac = seg.revenue / total;
            const dash = frac * circumference;
            const offset = -cumulative * circumference;
            cumulative += frac;
            const isHovered = hoveredCat === seg.category;
            return (
              <circle
                key={seg.category}
                cx="75"
                cy="75"
                r={radius}
                fill="none"
                stroke={CHART_COLORS[i % CHART_COLORS.length]}
                strokeWidth={isHovered ? 25 : 21}
                opacity={hoveredCat && !isHovered ? 0.35 : 1}
                strokeDasharray={`${dash} ${circumference - dash}`}
                strokeDashoffset={offset}
                onMouseEnter={() => setHoveredCat(seg.category)}
                onMouseLeave={() => setHoveredCat(null)}
                className="cursor-pointer transition-all duration-200"
              />
            );
          })}
        </g>
        <text x="75" y="70" textAnchor="middle" fontSize="9.5" fill="#64748b" fontWeight="600">
          {activeSeg ? activeSeg.category.slice(0, 14) : "Sales Total"}
        </text>
        <text x="75" y="86" textAnchor="middle" fontSize="11" fill="#0f172a" fontWeight="800">
          {formatCurrency(activeSeg ? activeSeg.revenue : total)}
        </text>
      </svg>
      <div className="min-w-0 flex-1 space-y-1.5 text-xs">
        {data.slice(0, 8).map((seg, i) => (
          <div
            key={seg.category}
            onMouseEnter={() => setHoveredCat(seg.category)}
            onMouseLeave={() => setHoveredCat(null)}
            className={`flex cursor-pointer items-center justify-between gap-2 rounded-lg px-2 py-1 transition ${
              hoveredCat === seg.category ? "bg-slate-50 ring-1 ring-slate-200" : "hover:bg-slate-50/70"
            }`}
          >
            <span className="flex min-w-0 items-center gap-2 truncate text-slate-700">
              <span
                className="h-2.5 w-2.5 shrink-0 rounded-full"
                style={{ backgroundColor: CHART_COLORS[i % CHART_COLORS.length] }}
              />
              <span className="truncate font-semibold">{seg.category}</span>
            </span>
            <span className="shrink-0 font-mono text-[11px] font-bold text-slate-900">
              {((seg.revenue / total) * 100).toFixed(1)}% · {seg.units}u
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

function poStatusPill(status: string): string {
  switch (status) {
    case "RECEIVED":
      return "bg-emerald-50 text-emerald-700 ring-emerald-200";
    case "APPROVED":
      return "bg-sky-50 text-sky-700 ring-sky-200";
    case "PENDING_APPROVAL":
      return "bg-amber-50 text-amber-800 ring-amber-200";
    case "CANCELLED":
    case "REJECTED":
      return "bg-rose-50 text-rose-700 ring-rose-200";
    default:
      return "bg-slate-100 text-slate-700 ring-slate-200";
  }
}

export function ReportsWorkspace({
  token,
  isOnline,
  businessName,
  items,
}: ReportsWorkspaceProps) {
  const [section, setSection] = useState<ReportSection>("overview");
  const [loading, setLoading] = useState(false);

  // Raw datasets
  const [sales, setSales] = useState<SaleRecord[]>([]);
  const [grns, setGrns] = useState<GRNRecord[]>([]);
  const [orders, setOrders] = useState<PurchaseOrderRow[]>([]);
  const [returns, setReturns] = useState<ReturnNoteRecord[]>([]);
  const [suppliers, setSuppliers] = useState<SupplierRecord[]>([]);
  const [categories, setCategories] = useState<CategoryRecord[]>([]);
  const [users, setUsers] = useState<EmployeeAccount[]>([]);
  const [companyHeader, setCompanyHeader] = useState<CompanyHeaderInfo | null>(null);

  // Filters & interactive state
  const [activeQuickRange, setActiveQuickRange] = useState<QuickRangeKey>("all");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("ALL");
  const [cashierFilter, setCashierFilter] = useState("ALL");
  const [supplierFilter, setSupplierFilter] = useState("ALL");
  const [paymentFilter, setPaymentFilter] = useState("ALL");
  const [poStatusFilter, setPoStatusFilter] = useState("ALL");
  const [searchQuery, setSearchQuery] = useState("");
  const [itemSortKey, setItemSortKey] = useState<ItemSortKey>("qty_sold");
  const [itemSortDir, setItemSortDir] = useState<"asc" | "desc">("desc");
  const [grnPoView, setGrnPoView] = useState<GrnPoView>("both");

  const loadAll = useCallback(async () => {
    if (!isOnline || !token) return;
    setLoading(true);
    const [salesRes, grnRes, poRes, retRes, supRes, catRes, usrRes, comp] =
      await Promise.all([
        fetchPosSales(token, 500),
        fetchGrns(token, { sort: "desc", limit: 500 }),
        fetchPurchaseOrders(token, { sort: "desc", limit: 500 }),
        fetchReturnNotes(token),
        fetchPoSuppliers(token),
        fetchPoCategories(token),
        fetchRbacUsers(token).catch(() => ({ users: [] as EmployeeAccount[], live: false })),
        fetchCompanyHeader(token),
      ]);
    setSales(salesRes.sales);
    setGrns(grnRes.grns);
    setOrders(poRes.orders);
    setReturns(retRes.returns);
    setSuppliers(supRes.suppliers);
    setCategories(catRes.categories);
    setUsers(usrRes.users);
    if (comp) setCompanyHeader(comp);
    setLoading(false);
  }, [isOnline, token]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const itemMap = useMemo(() => new Map(items.map((it) => [it.id, it])), [items]);
  const userMap = useMemo(() => new Map(users.map((u) => [u.id, u])), [users]);
  const poMap = useMemo(() => new Map(orders.map((o) => [o.id, o])), [orders]);

  const categoryOptions = useMemo(() => {
    const set = new Set<string>();
    for (const c of categories) if (c.name) set.add(c.name);
    for (const it of items) if (it.category) set.add(it.category);
    return Array.from(set).sort();
  }, [categories, items]);

  const cashierOptions = useMemo(() => {
    const ids = new Set<number>();
    for (const s of sales) ids.add(s.cashier_id);
    return Array.from(ids).map((id) => {
      const u = userMap.get(id);
      return {
        id,
        label: u ? `${u.username} (${u.role})` : `Cashier #${id}`,
      };
    });
  }, [sales, userMap]);

  const applyQuickRange = (days: number | "month" | "all") => {
    if (days === "all") {
      setDateFrom("");
      setDateTo("");
      setActiveQuickRange("all");
      return;
    }
    const now = new Date();
    const to = now.toISOString().slice(0, 10);
    if (days === "month") {
      const from = `${to.slice(0, 8)}01`;
      setDateFrom(from);
      setDateTo(to);
      setActiveQuickRange("month");
      return;
    }
    const start = new Date(now);
    start.setDate(start.getDate() - (days - 1));
    setDateFrom(start.toISOString().slice(0, 10));
    setDateTo(to);
    setActiveQuickRange(String(days) as QuickRangeKey);
  };

  const clearAllFilters = () => {
    setDateFrom("");
    setDateTo("");
    setActiveQuickRange("all");
    setCategoryFilter("ALL");
    setCashierFilter("ALL");
    setSupplierFilter("ALL");
    setPaymentFilter("ALL");
    setPoStatusFilter("ALL");
    setSearchQuery("");
  };

  const activeFilterCount = [
    dateFrom || dateTo,
    categoryFilter !== "ALL",
    cashierFilter !== "ALL",
    supplierFilter !== "ALL",
    paymentFilter !== "ALL",
    poStatusFilter !== "ALL",
    searchQuery.trim().length > 0,
  ].filter(Boolean).length;

  // Filtered Sales (excluding voided)
  const filteredSales = useMemo(() => {
    return sales.filter((s) => {
      if (s.is_voided) return false;
      if (!inDateRange(s.timestamp, dateFrom, dateTo)) return false;
      if (cashierFilter !== "ALL" && String(s.cashier_id) !== cashierFilter) return false;
      if (
        paymentFilter !== "ALL" &&
        (s.payment_method || "cash").toLowerCase() !== paymentFilter.toLowerCase()
      ) {
        return false;
      }
      if (categoryFilter !== "ALL") {
        const hasCat = s.lines.some(
          (ln) => (itemMap.get(ln.item_id)?.category || "General") === categoryFilter
        );
        if (!hasCat) return false;
      }
      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase();
        const matchesId = String(s.id).includes(q);
        const matchesLine = s.lines.some((ln) => {
          const it = itemMap.get(ln.item_id);
          return it?.name.toLowerCase().includes(q) || it?.sku.toLowerCase().includes(q);
        });
        if (!matchesId && !matchesLine) return false;
      }
      return true;
    });
  }, [sales, dateFrom, dateTo, cashierFilter, paymentFilter, categoryFilter, searchQuery, itemMap]);

  // Daily Sales Trend
  const salesTrendData = useMemo<SalesPoint[]>(() => {
    const map = new Map<string, SalesPoint>();
    for (const s of filteredSales) {
      const date = toDateKey(s.timestamp) || "Unknown";
      const cur = map.get(date) || { date, revenue: 0, invoices: 0, units: 0 };
      cur.invoices += 1;
      let saleUnits = 0;
      let catRevenue = 0;
      for (const ln of s.lines) {
        const it = itemMap.get(ln.item_id);
        const cat = it?.category || "General";
        if (categoryFilter === "ALL" || cat === categoryFilter) {
          saleUnits += ln.quantity;
          catRevenue += ln.quantity * ln.unit_price;
        }
      }
      cur.units += saleUnits;
      cur.revenue += categoryFilter === "ALL" ? s.total_amount : catRevenue;
      map.set(date, cur);
    }
    return Array.from(map.values()).sort((a, b) => a.date.localeCompare(b.date));
  }, [filteredSales, itemMap, categoryFilter]);

  // Payment Mix Summary
  const paymentMix = useMemo(() => {
    let cash = 0;
    let card = 0;
    let other = 0;
    for (const s of filteredSales) {
      const pm = (s.payment_method || "cash").toLowerCase();
      if (pm === "cash") cash += s.total_amount;
      else if (pm === "card") card += s.total_amount;
      else other += s.total_amount;
    }
    const total = Math.max(0.01, cash + card + other);
    return {
      cash,
      card,
      other,
      hasData: cash + card + other > 0,
      cashPct: (cash / total) * 100,
      cardPct: (card / total) * 100,
      otherPct: (other / total) * 100,
    };
  }, [filteredSales]);

  // Item Sales Summary
  const itemSalesRows = useMemo(() => {
    const agg = new Map<
      number,
      {
        item_id: number;
        sku: string;
        name: string;
        category: string;
        qty_sold: number;
        revenue: number;
        stock_qty: number;
        sale_price: number;
      }
    >();

    for (const s of filteredSales) {
      for (const ln of s.lines) {
        const it = itemMap.get(ln.item_id);
        const cat = it?.category || "General";
        if (categoryFilter !== "ALL" && cat !== categoryFilter) continue;
        if (searchQuery.trim()) {
          const q = searchQuery.trim().toLowerCase();
          if (!(it?.name.toLowerCase().includes(q) || it?.sku.toLowerCase().includes(q))) {
            continue;
          }
        }
        const cur = agg.get(ln.item_id) || {
          item_id: ln.item_id,
          sku: it?.sku || `ITEM-${ln.item_id}`,
          name: it?.name || `Item #${ln.item_id}`,
          category: cat,
          qty_sold: 0,
          revenue: 0,
          stock_qty: it?.stock_qty ?? 0,
          sale_price: it?.sale_price ?? ln.unit_price,
        };
        cur.qty_sold += ln.quantity;
        cur.revenue += ln.quantity * ln.unit_price;
        agg.set(ln.item_id, cur);
      }
    }
    return Array.from(agg.values()).sort((a, b) => b.qty_sold - a.qty_sold);
  }, [filteredSales, itemMap, categoryFilter, searchQuery]);

  const sortedItemSalesRows = useMemo(() => {
    const copy = [...itemSalesRows];
    copy.sort((a, b) => {
      const mul = itemSortDir === "asc" ? 1 : -1;
      if (itemSortKey === "name") return mul * a.name.localeCompare(b.name);
      return mul * (a[itemSortKey] - b[itemSortKey]);
    });
    return copy;
  }, [itemSalesRows, itemSortKey, itemSortDir]);

  const toggleItemSort = (key: ItemSortKey) => {
    if (itemSortKey === key) {
      setItemSortDir((d) => (d === "desc" ? "asc" : "desc"));
    } else {
      setItemSortKey(key);
      setItemSortDir(key === "name" ? "asc" : "desc");
    }
  };

  // Most Selling Items for Chart
  const topSellingItems = useMemo<TopItemPoint[]>(
    () =>
      itemSalesRows.slice(0, 8).map((r) => ({
        name: r.name,
        sku: r.sku,
        qty: r.qty_sold,
        revenue: r.revenue,
      })),
    [itemSalesRows]
  );

  // Category-Wise Report
  const categoryRows = useMemo(() => {
    const agg = new Map<
      string,
      {
        category: string;
        product_count: number;
        units_sold: number;
        sales_revenue: number;
        stock_qty: number;
        stock_value: number;
      }
    >();

    for (const it of items) {
      const cat = it.category || "General";
      if (categoryFilter !== "ALL" && cat !== categoryFilter) continue;
      const cur = agg.get(cat) || {
        category: cat,
        product_count: 0,
        units_sold: 0,
        sales_revenue: 0,
        stock_qty: 0,
        stock_value: 0,
      };
      cur.product_count += 1;
      cur.stock_qty += it.stock_qty;
      cur.stock_value += it.stock_qty * it.sale_price;
      agg.set(cat, cur);
    }

    for (const r of itemSalesRows) {
      const cur = agg.get(r.category) || {
        category: r.category,
        product_count: 0,
        units_sold: 0,
        sales_revenue: 0,
        stock_qty: 0,
        stock_value: 0,
      };
      cur.units_sold += r.qty_sold;
      cur.sales_revenue += r.revenue;
      agg.set(r.category, cur);
    }

    return Array.from(agg.values()).sort((a, b) => b.sales_revenue - a.sales_revenue);
  }, [items, itemSalesRows, categoryFilter]);

  // Cashier-Wise Summary
  const cashierRows = useMemo(() => {
    const agg = new Map<
      number,
      {
        cashier_id: number;
        label: string;
        role: string;
        invoices: number;
        items_sold: number;
        cash_total: number;
        card_total: number;
        other_total: number;
        total_revenue: number;
      }
    >();

    for (const s of filteredSales) {
      const u = userMap.get(s.cashier_id);
      const cur = agg.get(s.cashier_id) || {
        cashier_id: s.cashier_id,
        label: u ? u.username : `Cashier #${s.cashier_id}`,
        role: u ? u.role : "Cashier",
        invoices: 0,
        items_sold: 0,
        cash_total: 0,
        card_total: 0,
        other_total: 0,
        total_revenue: 0,
      };
      cur.invoices += 1;
      cur.items_sold += s.lines.reduce((sum, l) => sum + l.quantity, 0);
      cur.total_revenue += s.total_amount;
      const pm = (s.payment_method || "cash").toLowerCase();
      if (pm === "cash") cur.cash_total += s.total_amount;
      else if (pm === "card") cur.card_total += s.total_amount;
      else cur.other_total += s.total_amount;
      agg.set(s.cashier_id, cur);
    }
    return Array.from(agg.values()).sort((a, b) => b.total_revenue - a.total_revenue);
  }, [filteredSales, userMap]);

  // Filtered POs
  const filteredOrders = useMemo(() => {
    return orders.filter((po) => {
      if (!inDateRange(po.created_at, dateFrom, dateTo)) return false;
      if (supplierFilter !== "ALL" && String(po.supplier_id) !== supplierFilter) return false;
      if (poStatusFilter !== "ALL" && po.status !== poStatusFilter) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase();
        const poNum = (po.po_number || `PO-${po.id}`).toLowerCase();
        const sup = (po.supplier_name || "").toLowerCase();
        if (!poNum.includes(q) && !sup.includes(q)) return false;
      }
      return true;
    });
  }, [orders, dateFrom, dateTo, supplierFilter, poStatusFilter, searchQuery]);

  // Filtered GRNs
  const filteredGrns = useMemo(() => {
    return grns.filter((g) => {
      if (!inDateRange(g.received_at, dateFrom, dateTo)) return false;
      const linkedPo = poMap.get(g.po_id);
      if (supplierFilter !== "ALL") {
        if (linkedPo && String(linkedPo.supplier_id) !== supplierFilter) return false;
        if (!linkedPo) return false;
      }
      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase();
        const grnTag = `grn-${g.id}`;
        const poTag = (g.po_number || `po-${g.po_id}`).toLowerCase();
        const sup = (g.supplier_name || "").toLowerCase();
        if (!grnTag.includes(q) && !poTag.includes(q) && !sup.includes(q)) return false;
      }
      return true;
    });
  }, [grns, dateFrom, dateTo, supplierFilter, searchQuery, poMap]);

  // Filtered Returns
  const filteredReturns = useMemo(() => {
    return returns.filter((r) => {
      if (!inDateRange(r.created_at, dateFrom, dateTo)) return false;
      if (supplierFilter !== "ALL" && String(r.supplier_id) !== supplierFilter) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase();
        const rNum = r.return_number.toLowerCase();
        const sup = r.supplier_name.toLowerCase();
        const reasons = r.reasons_json.join(" ").toLowerCase();
        if (!rNum.includes(q) && !sup.includes(q) && !reasons.includes(q)) return false;
      }
      return true;
    });
  }, [returns, dateFrom, dateTo, supplierFilter, searchQuery]);

  // KPI Aggregates
  const totalSalesRevenue = useMemo(
    () => filteredSales.reduce((s, x) => s + x.total_amount, 0),
    [filteredSales]
  );
  const totalUnitsSold = useMemo(
    () => itemSalesRows.reduce((s, x) => s + x.qty_sold, 0),
    [itemSalesRows]
  );
  const grnStats = useMemo(() => {
    let rec = 0;
    let acc = 0;
    for (const g of filteredGrns) {
      for (const l of g.lines) {
        rec += l.received_qty;
        acc += l.accepted_qty;
      }
    }
    return {
      received: rec,
      accepted: acc,
      rate: rec > 0 ? Math.round((acc / rec) * 100) : 100,
    };
  }, [filteredGrns]);

  const totalPoValue = useMemo(
    () =>
      filteredOrders.reduce(
        (s, o) => s + o.lines.reduce((ls, l) => ls + l.ordered_qty * (l.unit_price ?? 0), 0),
        0
      ),
    [filteredOrders]
  );
  const totalReturnValue = useMemo(
    () =>
      filteredReturns.reduce(
        (s, r) => s + r.lines.reduce((ls, l) => ls + l.returned_qty * (l.unit_cost ?? 0), 0),
        0
      ),
    [filteredReturns]
  );

  const companyName = companyHeader?.business_name || businessName || "Zentio ERP";
  const avgOrderValue = filteredSales.length > 0 ? totalSalesRevenue / filteredSales.length : 0;

  const handleExportCsv = () => {
    const stamp = new Date().toISOString().slice(0, 10);
    if (section === "item_sales" || section === "overview") {
      downloadCsv(
        `item-sales-report-${stamp}.csv`,
        ["SKU", "Item Name", "Category", "Qty Sold", "Avg Price", "Total Revenue", "Current Stock"],
        sortedItemSalesRows.map((r) => [
          r.sku,
          r.name,
          r.category,
          r.qty_sold,
          r.qty_sold > 0 ? (r.revenue / r.qty_sold).toFixed(2) : "0.00",
          r.revenue.toFixed(2),
          r.stock_qty,
        ])
      );
    } else if (section === "category_wise") {
      downloadCsv(
        `category-report-${stamp}.csv`,
        ["Category", "Products", "Units Sold", "Sales Revenue", "Current Stock", "Stock Valuation"],
        categoryRows.map((c) => [
          c.category,
          c.product_count,
          c.units_sold,
          c.sales_revenue.toFixed(2),
          c.stock_qty,
          c.stock_value.toFixed(2),
        ])
      );
    } else if (section === "cashier_wise") {
      downloadCsv(
        `cashier-summary-${stamp}.csv`,
        ["Cashier", "Role", "Invoices", "Items Sold", "Cash", "Card", "Other", "Total Revenue"],
        cashierRows.map((c) => [
          c.label,
          c.role,
          c.invoices,
          c.items_sold,
          c.cash_total.toFixed(2),
          c.card_total.toFixed(2),
          c.other_total.toFixed(2),
          c.total_revenue.toFixed(2),
        ])
      );
    } else if (section === "grn_po") {
      downloadCsv(
        `grn-po-summary-${stamp}.csv`,
        ["GRN #", "Received Date", "PO Number", "Supplier", "Received Qty", "Accepted Qty", "Rejected Qty"],
        filteredGrns.map((g) => {
          const rec = g.lines.reduce((s, l) => s + l.received_qty, 0);
          const acc = g.lines.reduce((s, l) => s + l.accepted_qty, 0);
          const rej = g.lines.reduce((s, l) => s + l.rejected_qty, 0);
          return [
            `GRN-${g.id}`,
            toDateKey(g.received_at),
            g.po_number || `PO-${g.po_id}`,
            g.supplier_name || "-",
            rec,
            acc,
            rej,
          ];
        })
      );
    } else if (section === "returns") {
      downloadCsv(
        `returns-summary-${stamp}.csv`,
        ["Return #", "Date", "Supplier", "Linked GRN/PO", "Reasons", "Returned Qty", "Return Value"],
        filteredReturns.map((r) => {
          const val = r.lines.reduce((s, l) => s + l.returned_qty * (l.unit_cost ?? 0), 0);
          return [
            r.return_number,
            toDateKey(r.created_at),
            r.supplier_name,
            r.grn_id ? `GRN-${r.grn_id}` : r.po_number || "-",
            r.reasons_json.join("; "),
            r.total_returned_qty,
            val.toFixed(2),
          ];
        })
      );
    }
  };

  const handlePrintReport = () => {
    const win = window.open("", "_blank", "width=1024,height=850");
    if (!win) return;

    const filterSummary = [
      `Date: ${dateFrom || "Start"} to ${dateTo || "Now"}`,
      categoryFilter !== "ALL" ? `Category: ${categoryFilter}` : "Category: All",
      cashierFilter !== "ALL"
        ? `Cashier: ${cashierOptions.find((c) => String(c.id) === cashierFilter)?.label || cashierFilter}`
        : "Cashier: All",
      supplierFilter !== "ALL"
        ? `Supplier: ${suppliers.find((s) => String(s.id) === supplierFilter)?.name || supplierFilter}`
        : "Supplier: All",
    ].join(" | ");

    const itemRowsHtml = sortedItemSalesRows
      .slice(0, 60)
      .map(
        (r) => `<tr>
          <td>${escapeHtml(r.sku)}</td>
          <td>${escapeHtml(r.name)}</td>
          <td>${escapeHtml(r.category)}</td>
          <td class="num">${r.qty_sold}</td>
          <td class="num">${escapeHtml(formatCurrency(r.revenue))}</td>
          <td class="num">${r.stock_qty}</td>
        </tr>`
      )
      .join("");

    const catRowsHtml = categoryRows
      .map(
        (c) => `<tr>
          <td>${escapeHtml(c.category)}</td>
          <td class="num">${c.product_count}</td>
          <td class="num">${c.units_sold}</td>
          <td class="num">${escapeHtml(formatCurrency(c.sales_revenue))}</td>
          <td class="num">${c.stock_qty}</td>
          <td class="num">${escapeHtml(formatCurrency(c.stock_value))}</td>
        </tr>`
      )
      .join("");

    const cashierRowsHtml = cashierRows
      .map(
        (c) => `<tr>
          <td>${escapeHtml(c.label)}</td>
          <td>${escapeHtml(c.role)}</td>
          <td class="num">${c.invoices}</td>
          <td class="num">${c.items_sold}</td>
          <td class="num">${escapeHtml(formatCurrency(c.total_revenue))}</td>
        </tr>`
      )
      .join("");

    const grnRowsHtml = filteredGrns
      .slice(0, 40)
      .map((g) => {
        const rec = g.lines.reduce((s, l) => s + l.received_qty, 0);
        const acc = g.lines.reduce((s, l) => s + l.accepted_qty, 0);
        const rej = g.lines.reduce((s, l) => s + l.rejected_qty, 0);
        return `<tr>
          <td>GRN-${g.id}</td>
          <td>${escapeHtml(toDateKey(g.received_at))}</td>
          <td>${escapeHtml(g.po_number || `PO-${g.po_id}`)}</td>
          <td>${escapeHtml(g.supplier_name || "-")}</td>
          <td class="num">${rec}</td>
          <td class="num">${acc}</td>
          <td class="num">${rej}</td>
        </tr>`;
      })
      .join("");

    const returnRowsHtml = filteredReturns
      .slice(0, 40)
      .map((r) => {
        const val = r.lines.reduce((s, l) => s + l.returned_qty * (l.unit_cost ?? 0), 0);
        return `<tr>
          <td>${escapeHtml(r.return_number)}</td>
          <td>${escapeHtml(toDateKey(r.created_at))}</td>
          <td>${escapeHtml(r.supplier_name)}</td>
          <td>${escapeHtml(r.reasons_json.join(", "))}</td>
          <td class="num">${r.total_returned_qty}</td>
          <td class="num">${escapeHtml(formatCurrency(val))}</td>
        </tr>`;
      })
      .join("");

    const html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title>Business Report - ${escapeHtml(companyName)}</title>
  <style>
    @page { size: A4 portrait; margin: 12mm; }
    * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    body { font-family: 'Segoe UI', Arial, sans-serif; color: #0f172a; margin: 0; font-size: 11px; }
    .header { display: flex; justify-content: space-between; align-items: flex-end; border-bottom: 2px solid #0f172a; padding-bottom: 10px; margin-bottom: 12px; }
    .brand { font-size: 18px; font-weight: 800; }
    .meta { color: #475569; font-size: 10px; }
    .filters { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 6px; padding: 6px 10px; margin-bottom: 12px; font-size: 10px; color: #334155; }
    .kpis { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin-bottom: 14px; }
    .kpi { border: 1px solid #cbd5e1; border-radius: 6px; padding: 8px; background: #fff; }
    .kpi-label { font-size: 9px; text-transform: uppercase; color: #64748b; font-weight: 700; }
    .kpi-val { font-size: 14px; font-weight: 800; margin-top: 2px; }
    h2 { font-size: 12px; text-transform: uppercase; letter-spacing: 0.05em; margin: 14px 0 6px; color: #1e293b; border-left: 3px solid #4F46E5; padding-left: 6px; }
    table { width: 100%; border-collapse: collapse; margin-bottom: 12px; font-size: 10px; }
    th, td { border: 1px solid #e2e8f0; padding: 5px 7px; text-align: left; }
    th { background: #f1f5f9; font-weight: 700; }
    td.num, th.num { text-align: right; font-family: Consolas, monospace; }
  </style>
</head>
<body>
  <div class="header">
    <div>
      <div class="brand">${escapeHtml(companyName)} — Executive Operations Report</div>
      <div class="meta">${escapeHtml(companyHeader?.business_address || "")} ${companyHeader?.business_phone ? "· " + escapeHtml(companyHeader.business_phone) : ""}</div>
    </div>
    <div class="meta">Generated: ${escapeHtml(new Date().toLocaleString())}</div>
  </div>
  <div class="filters"><strong>Applied Filters:</strong> ${escapeHtml(filterSummary)}</div>
  <div class="kpis">
    <div class="kpi"><div class="kpi-label">Sales Revenue (${filteredSales.length} Inv)</div><div class="kpi-val">${escapeHtml(formatCurrency(totalSalesRevenue))}</div></div>
    <div class="kpi"><div class="kpi-label">Units Sold</div><div class="kpi-val">${totalUnitsSold}</div></div>
    <div class="kpi"><div class="kpi-label">GRNs / POs</div><div class="kpi-val">${filteredGrns.length} GRNs / ${filteredOrders.length} POs</div></div>
    <div class="kpi"><div class="kpi-label">Returns (${filteredReturns.length} Notes)</div><div class="kpi-val">${escapeHtml(formatCurrency(totalReturnValue))}</div></div>
  </div>
  <h2>1. Item Sales Report</h2>
  <table><thead><tr><th>SKU</th><th>Item</th><th>Category</th><th class="num">Qty Sold</th><th class="num">Revenue</th><th class="num">Stock</th></tr></thead><tbody>${itemRowsHtml || '<tr><td colspan="6">No records</td></tr>'}</tbody></table>
  <h2>2. Category-Wise Performance & Stock</h2>
  <table><thead><tr><th>Category</th><th class="num">Products</th><th class="num">Sold</th><th class="num">Sales Revenue</th><th class="num">Stock Qty</th><th class="num">Stock Value</th></tr></thead><tbody>${catRowsHtml || '<tr><td colspan="6">No records</td></tr>'}</tbody></table>
  <h2>3. Cashier-Wise Summary</h2>
  <table><thead><tr><th>Cashier</th><th>Role</th><th class="num">Invoices</th><th class="num">Items</th><th class="num">Total Sales</th></tr></thead><tbody>${cashierRowsHtml || '<tr><td colspan="5">No records</td></tr>'}</tbody></table>
  <h2>4. GRN Summary (${filteredGrns.length} GRNs)</h2>
  <table><thead><tr><th>GRN #</th><th>Date</th><th>PO #</th><th>Supplier</th><th class="num">Rec</th><th class="num">Acc</th><th class="num">Rej</th></tr></thead><tbody>${grnRowsHtml || '<tr><td colspan="7">No records</td></tr>'}</tbody></table>
  <h2>5. Returns Summary (${filteredReturns.length} Return Notes)</h2>
  <table><thead><tr><th>Return #</th><th>Date</th><th>Supplier</th><th>Reasons</th><th class="num">Qty</th><th class="num">Value</th></tr></thead><tbody>${returnRowsHtml || '<tr><td colspan="6">No records</td></tr>'}</tbody></table>
</body>
</html>`;

    win.document.open();
    win.document.write(html);
    win.document.close();
    win.focus();
    setTimeout(() => win.print(), 250);
  };

  const tabItems = [
    {
      id: "overview" as const,
      label: "Overview & Charts",
      sub: "Trends & top movers",
      count: filteredSales.length,
      icon: TrendingUp,
    },
    {
      id: "item_sales" as const,
      label: "Item Sales",
      sub: "SKU velocity & stock",
      count: itemSalesRows.length,
      icon: ShoppingBag,
    },
    {
      id: "category_wise" as const,
      label: "Categories",
      sub: "Revenue & stock value",
      count: categoryRows.length,
      icon: Boxes,
    },
    {
      id: "cashier_wise" as const,
      label: "Cashiers",
      sub: "Register & payment mix",
      count: cashierRows.length,
      icon: Users,
    },
    {
      id: "grn_po" as const,
      label: "GRN & PO",
      sub: "Orders & receipts",
      count: filteredGrns.length + filteredOrders.length,
      icon: PackageCheck,
    },
    {
      id: "returns" as const,
      label: "Returns",
      sub: "Supplier quality notes",
      count: filteredReturns.length,
      icon: RotateCcw,
    },
  ];

  const maxCategoryRevenue = Math.max(1, ...categoryRows.map((c) => c.sales_revenue));

  return (
    <div className="space-y-6">
      {/* Light-Glass Executive Hero Banner */}
      <section className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-xs">
        <div className="bg-gradient-to-r from-indigo-50/70 via-white to-cyan-50/60 p-5 sm:p-6">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex items-start gap-4">
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#4F46E5] text-white shadow-sm">
                <FileBarChart2 className="h-6 w-6" />
              </span>
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-indigo-100/80 px-2.5 py-0.5 text-[11px] font-bold text-[#4F46E5]">
                    <Sparkles className="h-3 w-3" />
                    Business Intelligence Studio
                  </span>
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ring-1 ${
                      isOnline
                        ? "bg-emerald-50 text-emerald-700 ring-emerald-200"
                        : "bg-amber-50 text-amber-800 ring-amber-200"
                    }`}
                  >
                    <span className={`h-1.5 w-1.5 rounded-full ${isOnline ? "bg-emerald-500" : "bg-amber-500"}`} />
                    {isOnline ? "Live Store Ledger" : "Offline Preview"}
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-0.5 text-[11px] font-semibold text-slate-600 ring-1 ring-slate-200">
                    <Calendar className="h-3 w-3 text-slate-400" />
                    {dateFrom || dateTo ? `${dateFrom || "Start"} → ${dateTo || "Now"}` : "All Time"}
                  </span>
                </div>
                <h2 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
                  Reports &amp; Analytics
                </h2>
                <p className="max-w-2xl text-xs text-slate-600 sm:text-sm">
                  Analyze live sales velocity, category margins, cashier performance, purchasing deliveries, and supplier return trends — ready for CSV or A4 export.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void loadAll()}
                disabled={loading}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-60"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
                Refresh
              </button>
              <button
                type="button"
                onClick={handleExportCsv}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 text-xs font-bold text-emerald-800 transition hover:bg-emerald-100"
              >
                <Download className="h-3.5 w-3.5" />
                Export CSV
              </button>
              <button
                type="button"
                onClick={handlePrintReport}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[#4F46E5] px-4 text-xs font-bold text-white shadow-xs transition hover:bg-indigo-700"
              >
                <Printer className="h-3.5 w-3.5" />
                Print A4 Report
              </button>
            </div>
          </div>
        </div>

        {/* 6-Tab Icon-Badged Report Switcher */}
        <div className="grid grid-cols-2 gap-2 border-t border-slate-100 bg-white p-3 sm:grid-cols-3 lg:grid-cols-6">
          {tabItems.map((tab) => {
            const Icon = tab.icon;
            const active = section === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSection(tab.id)}
                className={`flex items-center gap-2.5 rounded-xl border px-3 py-2 text-left transition ${
                  active
                    ? "border-indigo-300 bg-indigo-50/90 text-[#4F46E5] shadow-xs ring-1 ring-indigo-200"
                    : "border-slate-200/80 bg-slate-50/50 text-slate-700 hover:border-indigo-200 hover:bg-white"
                }`}
              >
                <span
                  className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${
                    active ? "bg-[#4F46E5] text-white" : "bg-white text-slate-500 ring-1 ring-slate-200"
                  }`}
                >
                  <Icon className="h-4 w-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-1">
                    <span className="truncate text-xs font-bold">{tab.label}</span>
                    <span
                      className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] font-bold ${
                        active ? "bg-indigo-100 text-[#4F46E5]" : "bg-slate-200/70 text-slate-600"
                      }`}
                    >
                      {tab.count}
                    </span>
                  </div>
                  <div className="truncate text-[10.5px] text-slate-500">{tab.sub}</div>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Smart Filter Studio */}
      <section className="space-y-3 rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-indigo-50 text-[#4F46E5]">
              <Filter className="h-3.5 w-3.5" />
            </span>
            <span className="text-xs font-bold text-slate-800">Report Filters</span>
            {activeFilterCount > 0 && (
              <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[10.5px] font-bold text-[#4F46E5] ring-1 ring-indigo-200">
                {activeFilterCount} active
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { key: "all", label: "All Time", arg: "all" },
                { key: "1", label: "Today", arg: 1 },
                { key: "7", label: "Last 7 Days", arg: 7 },
                { key: "30", label: "Last 30 Days", arg: 30 },
                { key: "month", label: "This Month", arg: "month" },
              ] as const
            ).map((q) => {
              const selected = activeQuickRange === q.key;
              return (
                <button
                  key={q.key}
                  type="button"
                  onClick={() => applyQuickRange(q.arg)}
                  className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition ${
                    selected
                      ? "bg-[#4F46E5] text-white shadow-xs"
                      : "border border-slate-200 bg-slate-50 text-slate-600 hover:border-indigo-200 hover:bg-indigo-50 hover:text-indigo-700"
                  }`}
                >
                  {q.label}
                </button>
              );
            })}
            {activeFilterCount > 0 && (
              <button
                type="button"
                onClick={clearAllFilters}
                className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-semibold text-rose-700 transition hover:bg-rose-100"
              >
                <X className="h-3 w-3" />
                Clear
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-6">
          <div>
            <label className="mb-1 flex items-center gap-1 text-[11px] font-semibold text-slate-500">
              <Calendar className="h-3 w-3" /> From Date
            </label>
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => {
                setDateFrom(e.target.value);
                setActiveQuickRange("custom");
              }}
              className="w-full rounded-xl border border-slate-200 bg-slate-50/60 px-2.5 py-1.5 text-xs text-slate-800 outline-none transition focus:border-indigo-300 focus:bg-white"
            />
          </div>
          <div>
            <label className="mb-1 flex items-center gap-1 text-[11px] font-semibold text-slate-500">
              <Calendar className="h-3 w-3" /> To Date
            </label>
            <input
              type="date"
              value={dateTo}
              onChange={(e) => {
                setDateTo(e.target.value);
                setActiveQuickRange("custom");
              }}
              className="w-full rounded-xl border border-slate-200 bg-slate-50/60 px-2.5 py-1.5 text-xs text-slate-800 outline-none transition focus:border-indigo-300 focus:bg-white"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-semibold text-slate-500">Category</label>
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-slate-50/60 px-2.5 py-1.5 text-xs text-slate-800 outline-none transition focus:border-indigo-300 focus:bg-white"
            >
              <option value="ALL">All Categories</option>
              {categoryOptions.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-semibold text-slate-500">Cashier</label>
            <select
              value={cashierFilter}
              onChange={(e) => setCashierFilter(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-slate-50/60 px-2.5 py-1.5 text-xs text-slate-800 outline-none transition focus:border-indigo-300 focus:bg-white"
            >
              <option value="ALL">All Cashiers</option>
              {cashierOptions.map((c) => (
                <option key={c.id} value={String(c.id)}>
                  {c.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-semibold text-slate-500">Supplier</label>
            <select
              value={supplierFilter}
              onChange={(e) => setSupplierFilter(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-slate-50/60 px-2.5 py-1.5 text-xs text-slate-800 outline-none transition focus:border-indigo-300 focus:bg-white"
            >
              <option value="ALL">All Suppliers</option>
              {suppliers.map((s) => (
                <option key={s.id} value={String(s.id)}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-semibold text-slate-500">Quick Search</label>
            <div className="relative">
              <Search className="absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="SKU, item, PO#, GRN..."
                className="w-full rounded-xl border border-slate-200 bg-slate-50/60 py-1.5 pl-8 pr-2.5 text-xs text-slate-800 outline-none transition focus:border-indigo-300 focus:bg-white"
              />
            </div>
          </div>
        </div>
      </section>

      {/* 5 Elevated KPI Cards */}
      <section className="grid grid-cols-2 gap-3.5 lg:grid-cols-5">
        <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wide text-slate-400">Sales Revenue</span>
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-indigo-50 text-[#4F46E5]">
              <TrendingUp className="h-4 w-4" />
            </span>
          </div>
          <div className="mt-2 text-lg font-extrabold tracking-tight text-slate-900">
            {formatCurrency(totalSalesRevenue)}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            {filteredSales.length} invoices · Avg {formatCurrency(avgOrderValue)}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wide text-slate-400">Units Sold</span>
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-sky-50 text-sky-600">
              <ShoppingBag className="h-4 w-4" />
            </span>
          </div>
          <div className="mt-2 text-lg font-extrabold tracking-tight text-slate-900">
            {totalUnitsSold.toLocaleString()}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            Across {itemSalesRows.length} distinct SKUs
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wide text-slate-400">Goods Received</span>
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
              <PackageCheck className="h-4 w-4" />
            </span>
          </div>
          <div className="mt-2 text-lg font-extrabold tracking-tight text-emerald-700">
            {filteredGrns.length} GRNs
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            {grnStats.accepted} accepted ({grnStats.rate}% pass)
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wide text-slate-400">Purchase Orders</span>
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-amber-50 text-amber-600">
              <ClipboardList className="h-4 w-4" />
            </span>
          </div>
          <div className="mt-2 text-lg font-extrabold tracking-tight text-slate-900">
            {filteredOrders.length} POs
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            {formatCurrency(totalPoValue)} est. value
          </div>
        </div>

        <div className="col-span-2 rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs lg:col-span-1">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wide text-slate-400">Return Notes</span>
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-rose-50 text-rose-600">
              <RotateCcw className="h-4 w-4" />
            </span>
          </div>
          <div className="mt-2 text-lg font-extrabold tracking-tight text-rose-600">
            {filteredReturns.length} Notes
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            {formatCurrency(totalReturnValue)} returned
          </div>
        </div>
      </section>

      {/* SECTION 1: OVERVIEW & CHARTS */}
      {section === "overview" && (
        <div className="space-y-5">
          {/* Payment Mix Strip */}
          {paymentMix.hasData && (
            <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs">
              <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-bold text-slate-800">
                  <CreditCard className="h-4 w-4 text-[#4F46E5]" />
                  Payment Method Mix
                </div>
                <div className="flex flex-wrap items-center gap-4 text-[11px] font-semibold">
                  <span className="flex items-center gap-1.5 text-emerald-700">
                    <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" />
                    Cash: {formatCurrency(paymentMix.cash)} ({paymentMix.cashPct.toFixed(0)}%)
                  </span>
                  <span className="flex items-center gap-1.5 text-sky-700">
                    <span className="h-2.5 w-2.5 rounded-full bg-sky-500" />
                    Card: {formatCurrency(paymentMix.card)} ({paymentMix.cardPct.toFixed(0)}%)
                  </span>
                  <span className="flex items-center gap-1.5 text-indigo-700">
                    <span className="h-2.5 w-2.5 rounded-full bg-indigo-500" />
                    Split/Other: {formatCurrency(paymentMix.other)} ({paymentMix.otherPct.toFixed(0)}%)
                  </span>
                </div>
              </div>
              <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                <div className="bg-emerald-500 transition-all" style={{ width: `${paymentMix.cashPct}%` }} />
                <div className="bg-sky-500 transition-all" style={{ width: `${paymentMix.cardPct}%` }} />
                <div className="bg-indigo-500 transition-all" style={{ width: `${paymentMix.otherPct}%` }} />
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            <div className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-xs lg:col-span-7">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-indigo-50 text-[#4F46E5]">
                    <TrendingUp className="h-4 w-4" />
                  </span>
                  <h3 className="text-sm font-bold text-slate-900">Daily Sales Revenue Trend</h3>
                </div>
                <select
                  value={paymentFilter}
                  onChange={(e) => setPaymentFilter(e.target.value)}
                  className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-700 outline-none focus:border-indigo-300"
                >
                  <option value="ALL">All Payments</option>
                  <option value="cash">Cash Only</option>
                  <option value="card">Card Only</option>
                  <option value="split">Split Only</option>
                </select>
              </div>
              <SalesTrendLineChart data={salesTrendData} />
            </div>

            <div className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-xs lg:col-span-5">
              <div className="mb-4 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600">
                    <BarChart3 className="h-4 w-4" />
                  </span>
                  <h3 className="text-sm font-bold text-slate-900">Top 8 Selling Items</h3>
                </div>
                <button
                  type="button"
                  onClick={() => setSection("item_sales")}
                  className="text-[11px] font-bold text-[#4F46E5] hover:underline"
                >
                  Full Table →
                </button>
              </div>
              <MostSellingItemsChart items={topSellingItems} />
            </div>

            <div className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-xs lg:col-span-6">
              <div className="mb-4 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-sky-50 text-sky-600">
                    <Boxes className="h-4 w-4" />
                  </span>
                  <h3 className="text-sm font-bold text-slate-900">Category Revenue Share</h3>
                </div>
                <button
                  type="button"
                  onClick={() => setSection("category_wise")}
                  className="text-[11px] font-bold text-[#4F46E5] hover:underline"
                >
                  Breakdown →
                </button>
              </div>
              <CategoryDonutChart
                data={categoryRows.map((c) => ({
                  category: c.category,
                  revenue: c.sales_revenue,
                  units: c.units_sold,
                }))}
              />
            </div>

            <div className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-xs lg:col-span-6">
              <div className="mb-4 flex items-center gap-2">
                <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-amber-50 text-amber-600">
                  <ClipboardList className="h-4 w-4" />
                </span>
                <h3 className="text-sm font-bold text-slate-900">Executive Snapshot</h3>
              </div>
              <div className="grid grid-cols-2 gap-3 text-xs">
                <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-3.5">
                  <div className="text-[11px] font-medium text-slate-500">Top Cashier</div>
                  <div className="mt-1 text-sm font-bold text-slate-900">
                    {cashierRows[0] ? cashierRows[0].label : "—"}
                  </div>
                  <div className="mt-0.5 font-mono text-[11px] font-semibold text-[#4F46E5]">
                    {cashierRows[0] ? formatCurrency(cashierRows[0].total_revenue) : "No bills"}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-3.5">
                  <div className="text-[11px] font-medium text-slate-500">Leading Category</div>
                  <div className="mt-1 text-sm font-bold text-slate-900">
                    {categoryRows[0]?.category || "—"}
                  </div>
                  <div className="mt-0.5 font-mono text-[11px] font-semibold text-emerald-700">
                    {categoryRows[0] ? formatCurrency(categoryRows[0].sales_revenue) : "No sales"}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-3.5">
                  <div className="text-[11px] font-medium text-slate-500">Open Purchase Orders</div>
                  <div className="mt-1 text-sm font-bold text-slate-900">
                    {filteredOrders.filter((o) => o.status !== "RECEIVED" && o.status !== "CANCELLED").length} Open
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-500">
                    out of {filteredOrders.length} filtered POs
                  </div>
                </div>
                <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-3.5">
                  <div className="text-[11px] font-medium text-slate-500">Avg Invoice Basket</div>
                  <div className="mt-1 text-sm font-bold text-slate-900">
                    {formatCurrency(avgOrderValue)}
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-500">
                    across {filteredSales.length} bills
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* SECTION 2: ITEM SALES RECORDS (SORTABLE) */}
      {section === "item_sales" && (
        <section className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-xs">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Item Sales Velocity ({sortedItemSalesRows.length} SKUs)
              </h3>
              <p className="text-xs text-slate-500">
                Click column headers to sort by product name, units sold, revenue, or remaining stock.
              </p>
            </div>
            <div className="rounded-full bg-indigo-50 px-3 py-1 font-mono text-xs font-bold text-[#4F46E5] ring-1 ring-indigo-200">
              Total Revenue: {formatCurrency(sortedItemSalesRows.reduce((s, r) => s + r.revenue, 0))}
            </div>
          </div>
          <div className="max-h-[500px] overflow-auto rounded-xl border border-slate-200">
            <table className="w-full border-collapse text-xs">
              <thead className="sticky top-0 bg-slate-50 text-slate-600 shadow-[inset_0_-1px_0_#e2e8f0]">
                <tr>
                  <th className="px-3.5 py-2.5 text-left font-bold uppercase tracking-wider text-[10.5px]">SKU</th>
                  <th className="px-3.5 py-2.5 text-left font-bold uppercase tracking-wider text-[10.5px]">
                    <button
                      type="button"
                      onClick={() => toggleItemSort("name")}
                      className="inline-flex items-center gap-1 hover:text-[#4F46E5]"
                    >
                      Item Name <ArrowDownUp className="h-3 w-3" />
                    </button>
                  </th>
                  <th className="px-3.5 py-2.5 text-left font-bold uppercase tracking-wider text-[10.5px]">Category</th>
                  <th className="px-3.5 py-2.5 text-right font-bold uppercase tracking-wider text-[10.5px]">
                    <button
                      type="button"
                      onClick={() => toggleItemSort("qty_sold")}
                      className="inline-flex items-center gap-1 hover:text-[#4F46E5]"
                    >
                      Qty Sold <ArrowDownUp className="h-3 w-3" />
                    </button>
                  </th>
                  <th className="px-3.5 py-2.5 text-right font-bold uppercase tracking-wider text-[10.5px]">Avg Price</th>
                  <th className="px-3.5 py-2.5 text-right font-bold uppercase tracking-wider text-[10.5px]">
                    <button
                      type="button"
                      onClick={() => toggleItemSort("revenue")}
                      className="inline-flex items-center gap-1 hover:text-[#4F46E5]"
                    >
                      Total Revenue <ArrowDownUp className="h-3 w-3" />
                    </button>
                  </th>
                  <th className="px-3.5 py-2.5 text-right font-bold uppercase tracking-wider text-[10.5px]">
                    <button
                      type="button"
                      onClick={() => toggleItemSort("stock_qty")}
                      className="inline-flex items-center gap-1 hover:text-[#4F46E5]"
                    >
                      On-Hand Stock <ArrowDownUp className="h-3 w-3" />
                    </button>
                  </th>
                </tr>
              </thead>
              <tbody>
                {sortedItemSalesRows.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-12 text-center text-slate-400">
                      No item sales match your current filters.
                    </td>
                  </tr>
                ) : (
                  sortedItemSalesRows.map((r) => (
                    <tr key={r.item_id} className="border-b border-slate-100 transition hover:bg-indigo-50/30">
                      <td className="px-3.5 py-2.5 font-mono font-bold text-[#4F46E5]">{r.sku}</td>
                      <td className="px-3.5 py-2.5 font-semibold text-slate-900">{r.name}</td>
                      <td className="px-3.5 py-2.5">
                        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10.5px] font-medium text-slate-700">
                          {r.category}
                        </span>
                      </td>
                      <td className="px-3.5 py-2.5 text-right font-mono font-bold text-slate-900">
                        {r.qty_sold}
                      </td>
                      <td className="px-3.5 py-2.5 text-right font-mono text-slate-600">
                        {formatCurrency(r.qty_sold > 0 ? r.revenue / r.qty_sold : 0)}
                      </td>
                      <td className="px-3.5 py-2.5 text-right font-mono font-bold text-slate-900">
                        {formatCurrency(r.revenue)}
                      </td>
                      <td className="px-3.5 py-2.5 text-right font-mono">
                        {r.stock_qty <= 5 ? (
                          <span className="rounded-full bg-amber-50 px-2 py-0.5 font-bold text-amber-800 ring-1 ring-amber-200">
                            {r.stock_qty} low
                          </span>
                        ) : (
                          <span className="text-slate-600">{r.stock_qty}</span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* SECTION 3: CATEGORY-WISE REPORT */}
      {section === "category_wise" && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          <div className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-xs lg:col-span-5">
            <h3 className="mb-4 text-sm font-bold text-slate-900">Category Revenue Share</h3>
            <CategoryDonutChart
              data={categoryRows.map((c) => ({
                category: c.category,
                revenue: c.sales_revenue,
                units: c.units_sold,
              }))}
            />
          </div>
          <div className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-xs lg:col-span-7">
            <h3 className="mb-4 text-sm font-bold text-slate-900">
              Category Performance &amp; Stock Valuation ({categoryRows.length} categories)
            </h3>
            <div className="max-h-[460px] overflow-auto rounded-xl border border-slate-200">
              <table className="w-full border-collapse text-xs">
                <thead className="sticky top-0 bg-slate-50 text-slate-600 shadow-[inset_0_-1px_0_#e2e8f0]">
                  <tr>
                    <th className="px-3.5 py-2.5 text-left font-bold uppercase tracking-wider text-[10.5px]">Category</th>
                    <th className="px-3.5 py-2.5 text-right font-bold uppercase tracking-wider text-[10.5px]">SKUs</th>
                    <th className="px-3.5 py-2.5 text-right font-bold uppercase tracking-wider text-[10.5px]">Units Sold</th>
                    <th className="px-3.5 py-2.5 text-right font-bold uppercase tracking-wider text-[10.5px]">Revenue</th>
                    <th className="px-3.5 py-2.5 text-right font-bold uppercase tracking-wider text-[10.5px]">Stock Qty</th>
                    <th className="px-3.5 py-2.5 text-right font-bold uppercase tracking-wider text-[10.5px]">Stock Value</th>
                  </tr>
                </thead>
                <tbody>
                  {categoryRows.map((c) => {
                    const barPct = Math.round((c.sales_revenue / maxCategoryRevenue) * 100);
                    return (
                      <tr key={c.category} className="border-b border-slate-100 transition hover:bg-indigo-50/30">
                        <td className="px-3.5 py-2.5">
                          <div className="font-bold text-slate-900">{c.category}</div>
                          <div className="mt-1 h-1.5 w-28 overflow-hidden rounded-full bg-slate-100">
                            <div className="h-full rounded-full bg-[#4F46E5]" style={{ width: `${barPct}%` }} />
                          </div>
                        </td>
                        <td className="px-3.5 py-2.5 text-right font-mono text-slate-600">{c.product_count}</td>
                        <td className="px-3.5 py-2.5 text-right font-mono font-semibold text-[#4F46E5]">
                          {c.units_sold}
                        </td>
                        <td className="px-3.5 py-2.5 text-right font-mono font-bold text-slate-900">
                          {formatCurrency(c.sales_revenue)}
                        </td>
                        <td className="px-3.5 py-2.5 text-right font-mono text-slate-600">{c.stock_qty}</td>
                        <td className="px-3.5 py-2.5 text-right font-mono font-semibold text-emerald-700">
                          {formatCurrency(c.stock_value)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* SECTION 4: CASHIER-WISE SUMMARY */}
      {section === "cashier_wise" && (
        <section className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-xs">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Cashier &amp; Register Performance ({cashierRows.length} staff)
              </h3>
              <p className="text-xs text-slate-500">
                Breakdown by payment tender (Cash, Card, Split) and average basket size.
              </p>
            </div>
            <select
              value={paymentFilter}
              onChange={(e) => setPaymentFilter(e.target.value)}
              className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 outline-none focus:border-indigo-300"
            >
              <option value="ALL">All Payment Methods</option>
              <option value="cash">Cash</option>
              <option value="card">Card</option>
              <option value="split">Split</option>
            </select>
          </div>
          <div className="max-h-[480px] overflow-auto rounded-xl border border-slate-200">
            <table className="w-full border-collapse text-xs">
              <thead className="sticky top-0 bg-slate-50 text-slate-600 shadow-[inset_0_-1px_0_#e2e8f0]">
                <tr>
                  <th className="px-3.5 py-2.5 text-left font-bold uppercase tracking-wider text-[10.5px]">Cashier</th>
                  <th className="px-3.5 py-2.5 text-left font-bold uppercase tracking-wider text-[10.5px]">Role</th>
                  <th className="px-3.5 py-2.5 text-right font-bold uppercase tracking-wider text-[10.5px]">Invoices</th>
                  <th className="px-3.5 py-2.5 text-right font-bold uppercase tracking-wider text-[10.5px]">Units Sold</th>
                  <th className="px-3.5 py-2.5 text-right font-bold uppercase tracking-wider text-[10.5px]">Cash</th>
                  <th className="px-3.5 py-2.5 text-right font-bold uppercase tracking-wider text-[10.5px]">Card</th>
                  <th className="px-3.5 py-2.5 text-right font-bold uppercase tracking-wider text-[10.5px]">Split/Other</th>
                  <th className="px-3.5 py-2.5 text-right font-bold uppercase tracking-wider text-[10.5px]">Total Revenue</th>
                  <th className="px-3.5 py-2.5 text-right font-bold uppercase tracking-wider text-[10.5px]">Avg Ticket</th>
                </tr>
              </thead>
              <tbody>
                {cashierRows.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="py-12 text-center text-slate-400">
                      No cashier sales match your filters.
                    </td>
                  </tr>
                ) : (
                  cashierRows.map((c) => (
                    <tr key={c.cashier_id} className="border-b border-slate-100 transition hover:bg-indigo-50/30">
                      <td className="px-3.5 py-2.5 font-bold text-slate-900">{c.label}</td>
                      <td className="px-3.5 py-2.5">
                        <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[10.5px] font-semibold text-[#4F46E5]">
                          {c.role}
                        </span>
                      </td>
                      <td className="px-3.5 py-2.5 text-right font-mono">{c.invoices}</td>
                      <td className="px-3.5 py-2.5 text-right font-mono">{c.items_sold}</td>
                      <td className="px-3.5 py-2.5 text-right font-mono text-emerald-700">
                        {formatCurrency(c.cash_total)}
                      </td>
                      <td className="px-3.5 py-2.5 text-right font-mono text-sky-700">
                        {formatCurrency(c.card_total)}
                      </td>
                      <td className="px-3.5 py-2.5 text-right font-mono text-slate-600">
                        {formatCurrency(c.other_total)}
                      </td>
                      <td className="px-3.5 py-2.5 text-right font-mono font-bold text-slate-900">
                        {formatCurrency(c.total_revenue)}
                      </td>
                      <td className="px-3.5 py-2.5 text-right font-mono font-semibold text-indigo-700">
                        {formatCurrency(c.invoices > 0 ? c.total_revenue / c.invoices : 0)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* SECTION 5: GRN & PO SUMMARY */}
      {section === "grn_po" && (
        <div className="space-y-5">
          {/* Clean View Mode Toggle */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/90 bg-white px-4 py-3 shadow-xs">
            <div className="flex items-center gap-1.5">
              {(
                [
                  { id: "both", label: "Combined View" },
                  { id: "po", label: `Purchase Orders (${filteredOrders.length})` },
                  { id: "grn", label: `Goods Received (${filteredGrns.length})` },
                ] as const
              ).map((v) => (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => setGrnPoView(v.id)}
                  className={`rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                    grnPoView === v.id
                      ? "bg-[#4F46E5] text-white shadow-xs"
                      : "bg-slate-50 text-slate-600 hover:bg-slate-100"
                  }`}
                >
                  {v.label}
                </button>
              ))}
            </div>
            <select
              value={poStatusFilter}
              onChange={(e) => setPoStatusFilter(e.target.value)}
              className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 outline-none focus:border-indigo-300"
            >
              <option value="ALL">All PO Statuses</option>
              <option value="PENDING_APPROVAL">Pending Approval</option>
              <option value="APPROVED">Approved</option>
              <option value="RECEIVED">Received</option>
              <option value="CANCELLED">Cancelled</option>
            </select>
          </div>

          {(grnPoView === "both" || grnPoView === "po") && (
            <section className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-xs">
              <div className="mb-3 flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-900">
                  Purchase Orders ({filteredOrders.length})
                </h3>
                <span className="font-mono text-xs font-bold text-slate-700">
                  Est. Value: {formatCurrency(totalPoValue)}
                </span>
              </div>
              <div className="max-h-[340px] overflow-auto rounded-xl border border-slate-200">
                <table className="w-full border-collapse text-xs">
                  <thead className="sticky top-0 bg-slate-50 text-slate-600 shadow-[inset_0_-1px_0_#e2e8f0]">
                    <tr>
                      <th className="px-3.5 py-2.5 text-left font-bold uppercase tracking-wider text-[10.5px]">PO Number</th>
                      <th className="px-3.5 py-2.5 text-left font-bold uppercase tracking-wider text-[10.5px]">Date</th>
                      <th className="px-3.5 py-2.5 text-left font-bold uppercase tracking-wider text-[10.5px]">Supplier</th>
                      <th className="px-3.5 py-2.5 text-left font-bold uppercase tracking-wider text-[10.5px]">Status</th>
                      <th className="px-3.5 py-2.5 text-right font-bold uppercase tracking-wider text-[10.5px]">Ordered Qty</th>
                      <th className="px-3.5 py-2.5 text-right font-bold uppercase tracking-wider text-[10.5px]">Est. Value</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredOrders.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-10 text-center text-slate-400">
                          No purchase orders match your filters.
                        </td>
                      </tr>
                    ) : (
                      filteredOrders.map((o) => {
                        const qty = o.lines.reduce((s, l) => s + l.ordered_qty, 0);
                        const val = o.lines.reduce(
                          (s, l) => s + l.ordered_qty * (l.unit_price ?? 0),
                          0
                        );
                        return (
                          <tr key={o.id} className="border-b border-slate-100 transition hover:bg-indigo-50/30">
                            <td className="px-3.5 py-2.5 font-mono font-bold text-[#4F46E5]">
                              {o.po_number || `PO-${o.id}`}
                            </td>
                            <td className="px-3.5 py-2.5 text-slate-600">{toDateKey(o.created_at) || "-"}</td>
                            <td className="px-3.5 py-2.5 font-semibold text-slate-900">
                              {o.supplier_name || `Supplier #${o.supplier_id}`}
                            </td>
                            <td className="px-3.5 py-2.5">
                              <span
                                className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-bold ring-1 ${poStatusPill(
                                  o.status
                                )}`}
                              >
                                {o.status}
                              </span>
                            </td>
                            <td className="px-3.5 py-2.5 text-right font-mono">{qty}</td>
                            <td className="px-3.5 py-2.5 text-right font-mono font-bold text-slate-900">
                              {formatCurrency(val)}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {(grnPoView === "both" || grnPoView === "grn") && (
            <section className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-xs">
              <div className="mb-3 flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-900">
                  Goods Received Notes ({filteredGrns.length} GRNs)
                </h3>
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700 ring-1 ring-emerald-200">
                  <CheckCircle2 className="h-3 w-3" />
                  {grnStats.rate}% Acceptance Rate
                </span>
              </div>
              <div className="max-h-[340px] overflow-auto rounded-xl border border-slate-200">
                <table className="w-full border-collapse text-xs">
                  <thead className="sticky top-0 bg-slate-50 text-slate-600 shadow-[inset_0_-1px_0_#e2e8f0]">
                    <tr>
                      <th className="px-3.5 py-2.5 text-left font-bold uppercase tracking-wider text-[10.5px]">GRN #</th>
                      <th className="px-3.5 py-2.5 text-left font-bold uppercase tracking-wider text-[10.5px]">Received Date</th>
                      <th className="px-3.5 py-2.5 text-left font-bold uppercase tracking-wider text-[10.5px]">PO Number</th>
                      <th className="px-3.5 py-2.5 text-left font-bold uppercase tracking-wider text-[10.5px]">Supplier</th>
                      <th className="px-3.5 py-2.5 text-right font-bold uppercase tracking-wider text-[10.5px]">Received</th>
                      <th className="px-3.5 py-2.5 text-right font-bold uppercase tracking-wider text-[10.5px]">Accepted</th>
                      <th className="px-3.5 py-2.5 text-right font-bold uppercase tracking-wider text-[10.5px]">Rejected</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredGrns.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="py-10 text-center text-slate-400">
                          No GRNs match your filters.
                        </td>
                      </tr>
                    ) : (
                      filteredGrns.map((g) => {
                        const rec = g.lines.reduce((s, l) => s + l.received_qty, 0);
                        const acc = g.lines.reduce((s, l) => s + l.accepted_qty, 0);
                        const rej = g.lines.reduce((s, l) => s + l.rejected_qty, 0);
                        return (
                          <tr key={g.id} className="border-b border-slate-100 transition hover:bg-indigo-50/30">
                            <td className="px-3.5 py-2.5 font-mono font-bold text-emerald-700">GRN-{g.id}</td>
                            <td className="px-3.5 py-2.5 text-slate-600">{toDateKey(g.received_at)}</td>
                            <td className="px-3.5 py-2.5 font-mono text-slate-700">{g.po_number || `PO-${g.po_id}`}</td>
                            <td className="px-3.5 py-2.5 font-medium text-slate-900">{g.supplier_name || "-"}</td>
                            <td className="px-3.5 py-2.5 text-right font-mono">{rec}</td>
                            <td className="px-3.5 py-2.5 text-right font-mono font-bold text-emerald-700">
                              {acc}
                            </td>
                            <td className="px-3.5 py-2.5 text-right font-mono font-semibold text-rose-600">
                              {rej}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </div>
      )}

      {/* SECTION 6: RETURNS SUMMARY */}
      {section === "returns" && (
        <section className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-xs">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Quality &amp; Supplier Return Notes ({filteredReturns.length} notes)
              </h3>
              <p className="text-xs text-slate-500">
                Over-delivery, damaged stock, and quality rejection return records.
              </p>
            </div>
            <span className="rounded-full bg-rose-50 px-3 py-1 font-mono text-xs font-bold text-rose-700 ring-1 ring-rose-200">
              Total Return Value: {formatCurrency(totalReturnValue)}
            </span>
          </div>
          <div className="max-h-[480px] overflow-auto rounded-xl border border-slate-200">
            <table className="w-full border-collapse text-xs">
              <thead className="sticky top-0 bg-slate-50 text-slate-600 shadow-[inset_0_-1px_0_#e2e8f0]">
                <tr>
                  <th className="px-3.5 py-2.5 text-left font-bold uppercase tracking-wider text-[10.5px]">Return #</th>
                  <th className="px-3.5 py-2.5 text-left font-bold uppercase tracking-wider text-[10.5px]">Date</th>
                  <th className="px-3.5 py-2.5 text-left font-bold uppercase tracking-wider text-[10.5px]">Supplier</th>
                  <th className="px-3.5 py-2.5 text-left font-bold uppercase tracking-wider text-[10.5px]">Linked Ref</th>
                  <th className="px-3.5 py-2.5 text-left font-bold uppercase tracking-wider text-[10.5px]">Reasons</th>
                  <th className="px-3.5 py-2.5 text-right font-bold uppercase tracking-wider text-[10.5px]">Returned Qty</th>
                  <th className="px-3.5 py-2.5 text-right font-bold uppercase tracking-wider text-[10.5px]">Return Value</th>
                </tr>
              </thead>
              <tbody>
                {filteredReturns.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-12 text-center text-slate-400">
                      No return notes match your filters.
                    </td>
                  </tr>
                ) : (
                  filteredReturns.map((r) => {
                    const val = r.lines.reduce(
                      (s, l) => s + l.returned_qty * (l.unit_cost ?? 0),
                      0
                    );
                    return (
                      <tr key={r.id} className="border-b border-slate-100 transition hover:bg-rose-50/20">
                        <td className="px-3.5 py-2.5 font-mono font-bold text-rose-700">
                          {r.return_number}
                        </td>
                        <td className="px-3.5 py-2.5 text-slate-600">{toDateKey(r.created_at)}</td>
                        <td className="px-3.5 py-2.5 font-semibold text-slate-900">{r.supplier_name}</td>
                        <td className="px-3.5 py-2.5 font-mono text-slate-600">
                          {r.grn_id ? `GRN-${r.grn_id}` : r.po_number || "-"}
                        </td>
                        <td className="px-3.5 py-2.5">
                          <div className="flex flex-wrap gap-1">
                            {r.reasons_json.length > 0 ? (
                              r.reasons_json.map((reason, idx) => (
                                <span
                                  key={`${reason}-${idx}`}
                                  className="rounded-full bg-amber-50 px-2 py-0.5 text-[10.5px] font-semibold text-amber-800 ring-1 ring-amber-200"
                                >
                                  {reason}
                                </span>
                              ))
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                          </div>
                        </td>
                        <td className="px-3.5 py-2.5 text-right font-mono font-bold">
                          {r.total_returned_qty}
                        </td>
                        <td className="px-3.5 py-2.5 text-right font-mono font-bold text-rose-700">
                          {formatCurrency(val)}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
