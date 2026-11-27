"use client";

import React, { useEffect, useMemo, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  Boxes,
  ClipboardCheck,
  Clock,
  DollarSign,
  Lock,
  Moon,
  MoonStar,
  PackageCheck,
  ShoppingCart,
  Sparkles,
  Sun,
  Sunrise,
  Sunset,
  TrendingUp,
} from "lucide-react";
import {
  ApprovalItem,
  ERPItem,
  GRNRecord,
  HealthPayload,
  LlmMeta,
  PurchaseOrderRow,
  Role,
  SaleRecord,
  TabId,
} from "@/types/erp";
import { fetchGrns, fetchPosSales, fetchPurchaseOrders } from "@/lib/api";
import { canRoleViewCost } from "@/lib/demoData";
import { formatCurrency } from "@/lib/format";

interface DashboardOverviewProps {
  role: Role;
  username?: string;
  businessName?: string;
  token?: string | null;
  isOnline?: boolean;
  items: ERPItem[];
  approvals: ApprovalItem[];
  health: HealthPayload | null;
  lastLlm: LlmMeta | null;
  isOnboardingLocked?: boolean;
  onOpenTab: (tab: TabId) => void;
  onAskCopilot: (prompt: string) => void;
}

export function stockStatus(item: ERPItem): { label: string; className: string } {
  if (item.stock_qty <= item.safety_stock) {
    return { label: "Critical", className: "bg-rose-50 text-rose-700 ring-rose-200" };
  }
  if (item.stock_qty <= item.reorder_point) {
    return { label: "Reorder", className: "bg-amber-50 text-amber-800 ring-amber-200" };
  }
  return { label: "In stock", className: "bg-emerald-50 text-emerald-700 ring-emerald-200" };
}

interface DayPartTheme {
  greeting: string;
  tagline: string;
  imageUrl: string;
  gradient: string;
  badgeBg: string;
  icon: React.ComponentType<{ className?: string }>;
}

function getDayPartTheme(hour: number): DayPartTheme {
  if (hour >= 5 && hour < 12) {
    return {
      greeting: "Good Morning",
      tagline: "Fresh start — review opening stock, supplier deliveries, and morning POS readiness.",
      imageUrl:
        "https://images.unsplash.com/photo-1500382017468-9049fed747ef?auto=format&fit=crop&w=1400&q=70",
      gradient: "from-amber-900/85 via-indigo-950/80 to-slate-950/90",
      badgeBg: "bg-amber-400/20 text-amber-200 ring-amber-300/30",
      icon: Sunrise,
    };
  }
  if (hour >= 12 && hour < 17) {
    return {
      greeting: "Good Afternoon",
      tagline: "Peak store hours — monitor live checkout velocity, stock alerts, and incoming GRNs.",
      imageUrl:
        "https://images.unsplash.com/photo-1497366216548-37526070297c?auto=format&fit=crop&w=1400&q=70",
      gradient: "from-sky-900/85 via-indigo-950/80 to-slate-950/90",
      badgeBg: "bg-sky-400/20 text-sky-200 ring-sky-300/30",
      icon: Sun,
    };
  }
  if (hour >= 17 && hour < 21) {
    return {
      greeting: "Good Evening",
      tagline: "Evening wrap-up — track daily sales totals, approve pending POs, and print labels.",
      imageUrl:
        "https://images.unsplash.com/photo-1507400492013-162706c8c05e?auto=format&fit=crop&w=1400&q=70",
      gradient: "from-rose-950/85 via-purple-950/80 to-slate-950/90",
      badgeBg: "bg-rose-400/20 text-rose-200 ring-rose-300/30",
      icon: Sunset,
    };
  }
  return {
    greeting: "Good Night",
    tagline: "After-hours overview — review closing shift totals, stock security, and tomorrow's plan.",
    imageUrl:
      "https://images.unsplash.com/photo-1519681393784-d120267933ba?auto=format&fit=crop&w=1400&q=70",
    gradient: "from-slate-950/90 via-indigo-950/85 to-slate-900/95",
    badgeBg: "bg-indigo-400/20 text-indigo-200 ring-indigo-300/30",
    icon: MoonStar,
  };
}

const CHART_COLORS = [
  "#4F46E5",
  "#0EA5E9",
  "#10B981",
  "#F59E0B",
  "#EC4899",
  "#8B5CF6",
];

const WORKFLOWS: Array<{
  tag: string;
  title: string;
  description: string;
  prompt: string;
  icon: React.ComponentType<{ className?: string }>;
  iconTile: string;
  roles?: Role[];
}> = [
  {
    tag: "POS",
    title: "Sale → Reorder proposal",
    description: "Sell 10 units of SKU-8821, detect low stock, and draft a supplier PO for approval.",
    prompt: "Sell 10 units of SKU-8821",
    icon: ShoppingCart,
    iconTile: "bg-indigo-50 text-[#4F46E5] ring-1 ring-indigo-100",
  },
  {
    tag: "GRN",
    title: "GRN tolerance check",
    description: "Explain why receiving 110 units on PO-402 exceeds the 5% receiving tolerance.",
    prompt: "Why can't I save a GRN for PO-402 with 110 units when 100 were ordered?",
    icon: PackageCheck,
    iconTile: "bg-sky-50 text-sky-600 ring-1 ring-sky-100",
  },
  {
    tag: "Audit",
    title: "Night anomaly audit",
    description: "Review off-hours stock adjustments on SKU-9901 and notify store oversight.",
    prompt: "Run Workflow W3 night-time stock anomaly audit on SKU-9901 and alert POS watch",
    icon: Moon,
    iconTile: "bg-violet-50 text-violet-600 ring-1 ring-violet-100",
    roles: ["Manager", "Admin"],
  },
];

export function DashboardOverview({
  role,
  username,
  businessName,
  token = null,
  isOnline = false,
  items,
  approvals,
  isOnboardingLocked = false,
  onOpenTab,
  onAskCopilot,
}: DashboardOverviewProps) {
  const reduce = useReducedMotion();
  const showCost = canRoleViewCost(role);

  const [now, setNow] = useState<Date>(() => new Date());
  const [heroImgOk, setHeroImgOk] = useState(true);
  const [sales, setSales] = useState<SaleRecord[]>([]);
  const [grns, setGrns] = useState<GRNRecord[]>([]);
  const [orders, setOrders] = useState<PurchaseOrderRow[]>([]);
  const [hoverDayIdx, setHoverDayIdx] = useState<number | null>(null);

  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 30000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    if (!isOnline || !token) return;
    let active = true;
    void Promise.all([
      fetchPosSales(token, 200),
      fetchGrns(token, { sort: "desc", limit: 100 }),
      fetchPurchaseOrders(token, { sort: "desc", limit: 100 }),
    ]).then(([sRes, gRes, pRes]) => {
      if (!active) return;
      setSales(sRes.sales);
      setGrns(gRes.grns);
      setOrders(pRes.orders);
    });
    return () => {
      active = false;
    };
  }, [isOnline, token]);

  const theme = getDayPartTheme(now.getHours());
  const DayIcon = theme.icon;

  const metrics = useMemo(() => {
    const lowStock = items.filter((i) => i.stock_qty <= i.reorder_point);
    const criticalCount = items.filter((i) => i.stock_qty <= i.safety_stock).length;
    const reorderCount = Math.max(0, lowStock.length - criticalCount);
    const totalUnits = items.reduce((sum, i) => sum + (i.stock_qty || 0), 0);
    const retailValue = items.reduce(
      (sum, i) => sum + (i.stock_qty || 0) * (i.sale_price || 0),
      0
    );
    const healthyCount = Math.max(0, items.length - lowStock.length);
    const healthyPct = items.length > 0 ? Math.round((healthyCount / items.length) * 100) : 100;

    const validSales = sales.filter((s) => !s.is_voided);
    const totalSalesRevenue = validSales.reduce((s, x) => s + x.total_amount, 0);
    return {
      lowCount: lowStock.length,
      criticalCount,
      reorderCount,
      healthyCount,
      totalUnits,
      retailValue,
      healthyPct,
      totalSalesRevenue,
      validSalesCount: validSales.length,
    };
  }, [items, sales]);

  // Daily Sales Trend for Animated Line Chart
  const salesChartPoints = useMemo(() => {
    const byDate = new Map<string, { date: string; revenue: number; bills: number }>();
    for (const s of sales) {
      if (s.is_voided) continue;
      const d = (s.timestamp || "").slice(0, 10) || "Recent";
      const cur = byDate.get(d) || { date: d, revenue: 0, bills: 0 };
      cur.revenue += s.total_amount;
      cur.bills += 1;
      byDate.set(d, cur);
    }
    return Array.from(byDate.values())
      .sort((a, b) => a.date.localeCompare(b.date))
      .slice(-14);
  }, [sales]);

  // Category Stock Distribution for Donut Chart
  const categoryBreakdown = useMemo(() => {
    const map = new Map<string, { category: string; value: number; qty: number }>();
    for (const it of items) {
      const cat = it.category || "General";
      const cur = map.get(cat) || { category: cat, value: 0, qty: 0 };
      cur.qty += it.stock_qty;
      cur.value += it.stock_qty * it.sale_price;
      map.set(cat, cur);
    }
    return Array.from(map.values())
      .sort((a, b) => b.value - a.value)
      .slice(0, 6);
  }, [items]);

  // Top Selling Items (from live sales)
  const topSellingItems = useMemo(() => {
    const itemMap = new Map(items.map((it) => [it.id, it]));
    const agg = new Map<number, { name: string; sku: string; qty: number; rev: number }>();
    for (const s of sales) {
      if (s.is_voided) continue;
      for (const ln of s.lines) {
        const it = itemMap.get(ln.item_id);
        const cur = agg.get(ln.item_id) || {
          name: it?.name || `Item #${ln.item_id}`,
          sku: it?.sku || `SKU-${ln.item_id}`,
          qty: 0,
          rev: 0,
        };
        cur.qty += ln.quantity;
        cur.rev += ln.quantity * ln.unit_price;
        agg.set(ln.item_id, cur);
      }
    }
    return Array.from(agg.values())
      .sort((a, b) => b.qty - a.qty)
      .slice(0, 5);
  }, [sales, items]);

  const pending = approvals.filter((a) => a.status === "PENDING").length;

  const snapshot = useMemo(
    () =>
      [...items]
        .sort((a, b) => a.stock_qty - a.reorder_point - (b.stock_qty - b.reorder_point))
        .slice(0, 8),
    [items]
  );

  const kpis = [
    {
      label: "POS Sales Revenue",
      value: formatCurrency(metrics.totalSalesRevenue),
      sub: `${metrics.validSalesCount} completed bills · ${grns.length} GRNs`,
      icon: DollarSign,
      tone: "text-indigo-600 bg-indigo-50 ring-1 ring-indigo-100",
      onClick: () => onOpenTab("pos"),
    },
    {
      label: "Total Catalog SKUs",
      value: items.length.toLocaleString(),
      sub: `${metrics.totalUnits.toLocaleString()} units on hand`,
      icon: Boxes,
      tone: "text-sky-600 bg-sky-50 ring-1 ring-sky-100",
      onClick: () => onOpenTab("inventory"),
    },
    {
      label: "Low-Stock Alerts",
      value: metrics.lowCount.toLocaleString(),
      sub:
        metrics.lowCount > 0
          ? `${metrics.criticalCount} critical · ${metrics.reorderCount} reorder`
          : "All items above reorder point",
      icon: AlertTriangle,
      tone: "text-amber-600 bg-amber-50 ring-1 ring-amber-100",
      onClick: () => onOpenTab("inventory"),
    },
    {
      label: "Pending Approvals",
      value: pending.toLocaleString(),
      sub: `${orders.length} total POs · ${pending > 0 ? "Awaiting review" : "Cleared"}`,
      icon: ClipboardCheck,
      tone: "text-rose-600 bg-rose-50 ring-1 ring-rose-100",
      onClick: () => onOpenTab("approvals"),
    },
    {
      label: "Stock Health",
      value: `${metrics.healthyPct}%`,
      sub: `Est. retail ${formatCurrency(metrics.retailValue)}`,
      icon: TrendingUp,
      tone: "text-emerald-600 bg-emerald-50 ring-1 ring-emerald-100",
      onClick: () => onOpenTab("inventory"),
    },
  ];

  // Line chart geometry
  const lineWidth = 580;
  const lineHeight = 200;
  const padL = 52;
  const padR = 16;
  const padT = 18;
  const padB = 28;
  const plotW = lineWidth - padL - padR;
  const plotH = lineHeight - padT - padB;
  const maxChartRev = Math.max(10, ...salesChartPoints.map((p) => p.revenue));
  const chartCoords = salesChartPoints.map((p, i) => ({
    ...p,
    x:
      salesChartPoints.length === 1
        ? padL + plotW / 2
        : padL + (i / (salesChartPoints.length - 1)) * plotW,
    y: padT + plotH - (p.revenue / maxChartRev) * plotH,
  }));
  const lineD = chartCoords.map((c, i) => `${i === 0 ? "M" : "L"} ${c.x} ${c.y}`).join(" ");
  const areaD =
    chartCoords.length > 0
      ? `${lineD} L ${chartCoords[chartCoords.length - 1].x} ${padT + plotH} L ${chartCoords[0].x} ${padT + plotH} Z`
      : "";
  const activePoint =
    hoverDayIdx !== null ? chartCoords[hoverDayIdx] : chartCoords[chartCoords.length - 1];

  // Donut chart geometry
  const totalCatVal = categoryBreakdown.reduce((s, c) => s + c.value, 0);
  const donutRadius = 52;
  const donutCirc = 2 * Math.PI * donutRadius;

  return (
    <div className="space-y-6">
      {/* Dynamic Time-of-Day Greeting Hero */}
      <motion.section
        initial={reduce ? false : { opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.45, ease: "easeOut" }}
        className="relative overflow-hidden rounded-3xl border border-slate-200/80 bg-slate-900 shadow-md"
      >
        {heroImgOk ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={theme.imageUrl}
            alt={theme.greeting}
            onError={() => setHeroImgOk(false)}
            className="absolute inset-0 h-full w-full object-cover opacity-55 transition-transform duration-700"
          />
        ) : null}
        <div className={`absolute inset-0 bg-gradient-to-r ${theme.gradient}`} />

        <div className="relative z-10 flex flex-col justify-between gap-5 p-6 sm:flex-row sm:items-center sm:p-7">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <motion.span
                animate={reduce ? undefined : { y: [0, -3, 0] }}
                transition={{ repeat: Infinity, duration: 3.5, ease: "easeInOut" }}
                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold ring-1 backdrop-blur-md ${theme.badgeBg}`}
              >
                <DayIcon className="h-3.5 w-3.5" />
                {theme.greeting}
              </motion.span>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-xs font-semibold text-white/90 backdrop-blur-md">
                <Clock className="h-3 w-3 text-white/70" />
                {now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} ·{" "}
                {now.toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" })}
              </span>
            </div>

            <h2 className="text-2xl font-extrabold tracking-tight text-white sm:text-3xl">
              {theme.greeting}
              {username ? `, ${username}` : ""}
            </h2>
            <p className="max-w-2xl text-xs leading-relaxed text-slate-200 sm:text-sm">
              {businessName ? `${businessName} — ` : ""}
              {theme.tagline}
            </p>
          </div>

          <div className="flex shrink-0 flex-wrap gap-2">
            <button
              type="button"
              onClick={() => onOpenTab("pos")}
              className="inline-flex items-center gap-1.5 rounded-xl bg-white px-4 py-2.5 text-xs font-bold text-slate-900 shadow-sm transition hover:bg-indigo-50"
            >
              <ShoppingCart className="h-3.5 w-3.5 text-indigo-600" />
              Open POS
            </button>
            <button
              type="button"
              onClick={() => onOpenTab("reports")}
              className="inline-flex items-center gap-1.5 rounded-xl bg-white/15 px-4 py-2.5 text-xs font-bold text-white ring-1 ring-white/25 backdrop-blur-md transition hover:bg-white/25"
            >
              <BarChart3 className="h-3.5 w-3.5" />
              Reports
            </button>
          </div>
        </div>
      </motion.section>

      {/* Commercial KPI strip */}
      <section aria-label="Key metrics" className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-5">
        {kpis.map(({ label, value, sub, icon: Icon, tone, onClick }, idx) => (
          <motion.button
            key={label}
            type="button"
            onClick={onClick}
            initial={reduce ? false : { opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.3, delay: idx * 0.05 }}
            whileHover={reduce ? undefined : { y: -2 }}
            className="zx-card group flex items-start gap-3.5 p-4 text-left transition hover:border-indigo-200 hover:shadow-md"
          >
            <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${tone}`}>
              <Icon className="h-5 w-5" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[11px] font-semibold text-slate-500">{label}</span>
              <span className="mt-0.5 block text-xl font-bold tracking-tight tabular-nums text-slate-900">
                {value}
              </span>
              <span className="mt-1 block truncate text-[11px] font-medium text-slate-500">
                {sub}
              </span>
            </span>
          </motion.button>
        ))}
      </section>

      {/* Real-time Graphs Row */}
      <section aria-label="Analytics graphs" className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Animated Sales Trend Line Chart */}
        <motion.div
          initial={reduce ? false : { opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4, delay: 0.12 }}
          className="zx-card p-5 lg:col-span-7"
        >
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <TrendingUp className="h-4 w-4 text-indigo-600" />
                Live Sales Revenue Trend
              </h3>
              <p className="text-[11px] text-slate-500">Recent daily billing performance</p>
            </div>
            {activePoint ? (
              <span className="rounded-lg bg-indigo-50 px-2.5 py-1 text-[11px] font-bold text-indigo-800">
                {activePoint.date}: {formatCurrency(activePoint.revenue)} ({activePoint.bills} bills)
              </span>
            ) : null}
          </div>

          {chartCoords.length === 0 ? (
            <div className="flex h-48 items-center justify-center rounded-xl border border-dashed border-slate-200 text-xs text-slate-400">
              Complete POS sales to visualize your daily revenue line chart.
            </div>
          ) : (
            <svg viewBox={`0 0 ${lineWidth} ${lineHeight}`} className="h-52 w-full">
              <defs>
                <linearGradient id="ovSalesGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#4F46E5" stopOpacity="0.28" />
                  <stop offset="100%" stopColor="#4F46E5" stopOpacity="0.02" />
                </linearGradient>
              </defs>
              {[0, 0.25, 0.5, 0.75, 1].map((t, i) => {
                const y = padT + plotH - t * plotH;
                const v = maxChartRev * t;
                return (
                  <g key={i}>
                    <line
                      x1={padL}
                      y1={y}
                      x2={lineWidth - padR}
                      y2={y}
                      stroke="#e2e8f0"
                      strokeDasharray="3 3"
                    />
                    <text x={padL - 8} y={y + 3} textAnchor="end" fontSize="9.5" fill="#64748b">
                      {v >= 1000 ? `${(v / 1000).toFixed(1)}k` : Math.round(v)}
                    </text>
                  </g>
                );
              })}
              <path d={areaD} fill="url(#ovSalesGrad)" />
              <motion.path
                d={lineD}
                fill="none"
                stroke="#4F46E5"
                strokeWidth="2.8"
                strokeLinecap="round"
                strokeLinejoin="round"
                initial={reduce ? false : { pathLength: 0 }}
                animate={{ pathLength: 1 }}
                transition={{ duration: 0.9, ease: "easeOut" }}
              />
              {chartCoords.map((c, idx) => (
                <g
                  key={c.date}
                  onMouseEnter={() => setHoverDayIdx(idx)}
                  onMouseLeave={() => setHoverDayIdx(null)}
                  className="cursor-pointer"
                >
                  <circle
                    cx={c.x}
                    cy={c.y}
                    r={hoverDayIdx === idx ? 5.5 : 3.5}
                    fill={hoverDayIdx === idx ? "#312e81" : "#4F46E5"}
                    stroke="#ffffff"
                    strokeWidth="1.8"
                  />
                  {(chartCoords.length <= 8 || idx === 0 || idx === chartCoords.length - 1 || idx % 2 === 0) && (
                    <text x={c.x} y={lineHeight - 8} textAnchor="middle" fontSize="9" fill="#64748b">
                      {c.date.slice(5)}
                    </text>
                  )}
                </g>
              ))}
            </svg>
          )}
        </motion.div>

        {/* Category Stock Valuation Donut + Top Selling Items */}
        <motion.div
          initial={reduce ? false : { opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4, delay: 0.18 }}
          className="zx-card flex flex-col justify-between p-5 lg:col-span-5"
        >
          <div>
            <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <BarChart3 className="h-4 w-4 text-emerald-600" />
              Inventory Value by Category
            </h3>
            <p className="text-[11px] text-slate-500">Live retail stock distribution</p>
          </div>

          {totalCatVal <= 0 ? (
            <div className="my-6 flex h-32 items-center justify-center rounded-xl border border-dashed border-slate-200 text-xs text-slate-400">
              No stock valuation data yet.
            </div>
          ) : (
            <div className="my-3 flex items-center gap-4">
              <svg viewBox="0 0 140 140" className="h-32 w-32 shrink-0">
                <g transform="rotate(-90 70 70)">
                  {(() => {
                    let cum = 0;
                    return categoryBreakdown.map((seg, i) => {
                      const frac = seg.value / totalCatVal;
                      const dash = frac * donutCirc;
                      const off = -cum * donutCirc;
                      cum += frac;
                      return (
                        <circle
                          key={seg.category}
                          cx="70"
                          cy="70"
                          r={donutRadius}
                          fill="none"
                          stroke={CHART_COLORS[i % CHART_COLORS.length]}
                          strokeWidth="20"
                          strokeDasharray={`${dash} ${donutCirc - dash}`}
                          strokeDashoffset={off}
                        />
                      );
                    });
                  })()}
                </g>
                <text x="70" y="67" textAnchor="middle" fontSize="9" fill="#64748b" fontWeight="600">
                  Stock Val
                </text>
                <text x="70" y="81" textAnchor="middle" fontSize="10" fill="#0f172a" fontWeight="800">
                  {formatCurrency(totalCatVal)}
                </text>
              </svg>

              <div className="min-w-0 flex-1 space-y-1.5 text-xs">
                {categoryBreakdown.map((seg, i) => (
                  <div key={seg.category} className="flex items-center justify-between gap-2">
                    <span className="flex min-w-0 items-center gap-1.5 truncate text-slate-700">
                      <span
                        className="h-2.5 w-2.5 shrink-0 rounded-full"
                        style={{ backgroundColor: CHART_COLORS[i % CHART_COLORS.length] }}
                      />
                      <span className="truncate font-medium">{seg.category}</span>
                    </span>
                    <span className="shrink-0 font-mono text-[11px] font-bold text-slate-900">
                      {((seg.value / totalCatVal) * 100).toFixed(0)}%
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Top Selling Mini Bars */}
          {topSellingItems.length > 0 && (
            <div className="border-t border-slate-100 pt-3">
              <div className="mb-2 flex items-center justify-between text-[11px] font-bold text-slate-600">
                <span>Top Selling Items</span>
                <button
                  type="button"
                  onClick={() => onOpenTab("reports")}
                  className="text-indigo-600 hover:underline"
                >
                  Full Report →
                </button>
              </div>
              <div className="space-y-1.5">
                {topSellingItems.slice(0, 3).map((it, idx) => {
                  const maxQ = topSellingItems[0].qty || 1;
                  return (
                    <div key={it.sku} className="space-y-0.5 text-[11px]">
                      <div className="flex justify-between">
                        <span className="truncate font-medium text-slate-700">{it.name}</span>
                        <span className="font-mono font-bold text-slate-900">{it.qty} sold</span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                        <motion.div
                          initial={reduce ? false : { width: 0 }}
                          animate={{ width: `${Math.max(8, (it.qty / maxQ) * 100)}%` }}
                          transition={{ duration: 0.6, delay: idx * 0.08 }}
                          className="h-full rounded-full"
                          style={{ backgroundColor: CHART_COLORS[idx % CHART_COLORS.length] }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </motion.div>
      </section>

      {/* Clean Quick Actions */}
      <section aria-label="Quick AI actions">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-bold text-slate-900">Quick Assistant Actions</h2>
          <span className="text-xs font-medium text-slate-500">
            Guided shortcuts tailored to your store role
          </span>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          {WORKFLOWS.map((w, idx) => {
            const Icon = w.icon;
            const allowed = !w.roles || w.roles.includes(role);
            return (
              <motion.div
                key={w.tag}
                initial={reduce ? false : { opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.3, delay: 0.1 + idx * 0.06 }}
                className="zx-card flex flex-col justify-between p-5 transition hover:border-indigo-200/80 hover:shadow-md"
              >
                <div>
                  <div className="flex items-center justify-between">
                    <span className={`flex h-10 w-10 items-center justify-center rounded-xl ${w.iconTile}`}>
                      <Icon className="h-5 w-5" />
                    </span>
                    <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold text-slate-600">
                      {w.tag}
                    </span>
                  </div>
                  <h3 className="mt-3.5 text-sm font-bold text-slate-900">{w.title}</h3>
                  <p className="mt-1 text-xs leading-relaxed text-slate-500">{w.description}</p>
                  {!allowed ? (
                    <p className="mt-2.5 rounded-lg bg-amber-50 px-2.5 py-1.5 text-[11px] font-medium text-amber-800">
                      Requires Manager or Admin permissions.
                    </p>
                  ) : null}
                </div>

                <button
                  type="button"
                  disabled={isOnboardingLocked}
                  title={
                    isOnboardingLocked
                      ? "Locked until your business account is approved."
                      : undefined
                  }
                  onClick={() => onAskCopilot(w.prompt)}
                  className="zx-btn-ghost mt-4 w-full"
                >
                  {isOnboardingLocked ? (
                    <Lock className="h-4 w-4 text-amber-600" />
                  ) : (
                    <Sparkles className="h-4 w-4 text-[#4F46E5]" />
                  )}
                  Run with AI Copilot
                  <ArrowRight className="h-4 w-4 text-slate-400" />
                </button>
              </motion.div>
            );
          })}
        </div>
      </section>

      {/* Inventory snapshot */}
      <section aria-label="Inventory snapshot" className="zx-card overflow-hidden">
        <div className="flex items-center justify-between border-b border-slate-200/80 px-5 py-3.5">
          <div>
            <h2 className="text-sm font-bold text-slate-900">Inventory Snapshot</h2>
            <p className="text-xs text-slate-500">Lowest-stock SKUs prioritized for quick replenishment</p>
          </div>
          <button
            type="button"
            onClick={() => onOpenTab("inventory")}
            className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-[#4F46E5] transition hover:bg-indigo-50"
          >
            View all <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="min-w-full">
            <thead className="bg-slate-50/80">
              <tr>
                <th className="zx-th">SKU</th>
                <th className="zx-th">Item</th>
                <th className="zx-th">Category</th>
                <th className="zx-th text-right">On hand</th>
                <th className="zx-th text-right">Reorder pt</th>
                <th className="zx-th text-right">Price</th>
                {showCost ? <th className="zx-th text-right">Unit cost</th> : null}
                <th className="zx-th">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {snapshot.map((it) => {
                const st = stockStatus(it);
                return (
                  <tr key={it.id} className="transition hover:bg-slate-50/70">
                    <td className="zx-td font-mono text-xs font-semibold text-slate-900">{it.sku}</td>
                    <td className="zx-td font-medium text-slate-800">{it.name}</td>
                    <td className="zx-td text-slate-500">{it.category}</td>
                    <td className="zx-td text-right tabular-nums font-semibold text-slate-900">
                      {it.stock_qty}
                    </td>
                    <td className="zx-td text-right tabular-nums text-slate-500">{it.reorder_point}</td>
                    <td className="zx-td text-right tabular-nums font-medium text-slate-800">
                      {formatCurrency(it.sale_price)}
                    </td>
                    {showCost ? (
                      <td className="zx-td text-right tabular-nums text-slate-600">
                        {it.unit_cost !== undefined ? formatCurrency(it.unit_cost) : "—"}
                      </td>
                    ) : null}
                    <td className="zx-td">
                      <span
                        className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-semibold ring-1 ${st.className}`}
                      >
                        {st.label}
                      </span>
                    </td>
                  </tr>
                );
              })}
              {snapshot.length === 0 ? (
                <tr>
                  <td colSpan={showCost ? 8 : 7} className="zx-td py-10 text-center text-slate-500">
                    No inventory loaded yet.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
