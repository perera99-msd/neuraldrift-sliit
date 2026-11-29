"use client";

import React, { useEffect, useMemo, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  ArrowUpRight,
  BarChart3,
  Bot,
  Boxes,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  DollarSign,
  Lock,
  MoonStar,
  PackageCheck,
  PieChart,
  Receipt,
  ShoppingCart,
  Sparkles,
  Sun,
  Sunrise,
  Sunset,
  TrendingUp,
  Users,
  Warehouse,
} from "lucide-react";
import {
  ApprovalItem,
  CustomerRecord,
  ERPItem,
  GRNRecord,
  HealthPayload,
  LlmMeta,
  PurchaseOrderRow,
  Role,
  SaleRecord,
  SalesInvoiceRecord,
  SalesOrderRecord,
  TabId,
  WarehouseRecord,
} from "@/types/erp";
import {
  fetchGrns,
  fetchPosSales,
  fetchPurchaseOrders,
  fetchSalesCustomers,
  fetchSalesInvoices,
  fetchSalesOrders,
  fetchWarehouses,
} from "@/lib/api";
import { canRoleViewCost } from "@/lib/demoData";
import { formatCurrency } from "@/lib/format";
import { BotAvatar } from "@/components/agents/BotAvatar";
import { resolveAgentAccess } from "@/components/agents/botPersonas";

interface DashboardOverviewProps {
  role: Role;
  username?: string;
  permissions?: string[];
  isPlatformAdmin?: boolean;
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

export function stockStatus(item: ERPItem): { label: string; className: string; barColor: string } {
  if (item.stock_qty <= item.safety_stock) {
    return {
      label: "Critical",
      className: "bg-rose-50 text-rose-700 ring-rose-200",
      barColor: "bg-rose-500",
    };
  }
  if (item.stock_qty <= item.reorder_point) {
    return {
      label: "Reorder",
      className: "bg-amber-50 text-amber-800 ring-amber-200",
      barColor: "bg-amber-500",
    };
  }
  return {
    label: "Healthy",
    className: "bg-emerald-50 text-emerald-700 ring-emerald-200",
    barColor: "bg-emerald-500",
  };
}

function getDayPartMeta(hour: number) {
  if (hour >= 5 && hour < 12) {
    return {
      greeting: "Good Morning",
      tagline: "Opening shift ready — review shelf stock, incoming deliveries, and morning POS readiness.",
      badgeClass: "bg-amber-50 text-amber-800 ring-amber-200",
      Icon: Sunrise,
    };
  }
  if (hour >= 12 && hour < 17) {
    return {
      greeting: "Good Afternoon",
      tagline: "Peak store hours — track live sales velocity, replenishment alerts, and active orders.",
      badgeClass: "bg-cyan-50 text-cyan-800 ring-cyan-200",
      Icon: Sun,
    };
  }
  if (hour >= 17 && hour < 21) {
    return {
      greeting: "Good Evening",
      tagline: "Evening review — inspect daily revenue, clear pending approvals, and verify receipts.",
      badgeClass: "bg-indigo-50 text-[#4F46E5] ring-indigo-200",
      Icon: Sunset,
    };
  }
  return {
    greeting: "Good Night",
    tagline: "After-hours overview — check closing totals, stock security, and tomorrow's restock queue.",
    badgeClass: "bg-violet-50 text-violet-800 ring-violet-200",
    Icon: MoonStar,
  };
}

const CHART_PALETTE = [
  "#4F46E5", // Zentio Indigo
  "#0EA5E9", // Sky Cyan
  "#10B981", // Emerald
  "#F59E0B", // Amber
  "#8B5CF6", // Violet
  "#EC4899", // Rose Pink
];

const AI_TEAM_SHORTCUTS: Array<{
  botId: "pos_agent" | "db_agent" | "help_agent";
  botName: string;
  roleTitle: string;
  title: string;
  description: string;
  prompt: string;
  targetTab: TabId;
  useSupportDrawer?: boolean;
  roles?: Role[];
}> = [
  {
    botId: "pos_agent",
    botName: "Pip",
    roleTitle: "Cashier & Counter Bot",
    title: "Sale → Auto-Restock Check",
    description: "Sell 10 units of SKU-8821 with Pip and watch Atlas prepare a draft restock order.",
    prompt: "Sell 10 units of SKU-8821",
    targetTab: "ai_agents",
  },
  {
    botId: "help_agent",
    botName: "Sage",
    roleTitle: "Policy & Receiving Bot",
    title: "Fix Over-Delivered GRN",
    description: "Ask Sage why 110 units on PO-402 (ordered 100) paused and see two compliant fixes.",
    prompt: "Why can't I save a GRN for PO-402 with 110 units when 100 were ordered?",
    targetTab: "purchasing_grn",
    useSupportDrawer: true,
  },
  {
    botId: "db_agent",
    botName: "Atlas",
    roleTitle: "Stock & Buying Analyst",
    title: "Night Stock Watch Audit",
    description: "Have Atlas inspect off-hours stock adjustments on SKU-9901 and alert the counter.",
    prompt: "Run Workflow W3 night-time stock anomaly audit on SKU-9901 and alert POS watch",
    targetTab: "ai_agents",
    roles: ["Manager", "Admin"],
  },
];

export function DashboardOverview({
  role,
  username,
  permissions,
  isPlatformAdmin = false,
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
  const agentAccess = resolveAgentAccess(role, permissions, isPlatformAdmin);

  const [now, setNow] = useState<Date>(() => new Date());
  const [sales, setSales] = useState<SaleRecord[]>([]);
  const [grns, setGrns] = useState<GRNRecord[]>([]);
  const [orders, setOrders] = useState<PurchaseOrderRow[]>([]);
  const [warehouses, setWarehouses] = useState<WarehouseRecord[]>([]);
  const [customers, setCustomers] = useState<CustomerRecord[]>([]);
  const [salesOrders, setSalesOrders] = useState<SalesOrderRecord[]>([]);
  const [salesInvoices, setSalesInvoices] = useState<SalesInvoiceRecord[]>([]);

  const [chartSpan, setChartSpan] = useState<7 | 14 | 30>(14);
  const [chartStyle, setChartStyle] = useState<"area" | "bars">("area");
  const [hoverDayIdx, setHoverDayIdx] = useState<number | null>(null);
  const [hoverCatIdx, setHoverCatIdx] = useState<number | null>(null);
  const [tableView, setTableView] = useState<"replenish" | "activity">("replenish");

  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 30000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    if (!isOnline || !token) return;
    let active = true;
    void Promise.allSettled([
      fetchPosSales(token, 250),
      fetchGrns(token, { sort: "desc", limit: 100 }),
      fetchPurchaseOrders(token, { sort: "desc", limit: 100 }),
      fetchWarehouses(token),
      fetchSalesCustomers(token),
      fetchSalesOrders(token),
      fetchSalesInvoices(token),
    ]).then(([sRes, gRes, pRes, wRes, cRes, soRes, invRes]) => {
      if (!active) return;
      if (sRes.status === "fulfilled") setSales(sRes.value.sales);
      if (gRes.status === "fulfilled") setGrns(gRes.value.grns);
      if (pRes.status === "fulfilled") setOrders(pRes.value.orders);
      if (wRes.status === "fulfilled" && wRes.value.ok && wRes.value.data) setWarehouses(wRes.value.data);
      if (cRes.status === "fulfilled" && cRes.value.ok && cRes.value.data) setCustomers(cRes.value.data);
      if (soRes.status === "fulfilled" && soRes.value.ok && soRes.value.data) setSalesOrders(soRes.value.data);
      if (invRes.status === "fulfilled" && invRes.value.ok && invRes.value.data) setSalesInvoices(invRes.value.data);
    });
    return () => {
      active = false;
    };
  }, [isOnline, token]);

  const dayMeta = getDayPartMeta(now.getHours());
  const DayIcon = dayMeta.Icon;

  const metrics = useMemo(() => {
    const lowStock = items.filter((i) => i.stock_qty <= i.reorder_point);
    const criticalCount = items.filter((i) => i.stock_qty <= i.safety_stock).length;
    const reorderCount = Math.max(0, lowStock.length - criticalCount);
    const healthyCount = Math.max(0, items.length - lowStock.length);
    const totalUnits = items.reduce((sum, i) => sum + (i.stock_qty || 0), 0);
    const retailValue = items.reduce((sum, i) => sum + (i.stock_qty || 0) * (i.sale_price || 0), 0);
    const healthyPct = items.length > 0 ? Math.round((healthyCount / items.length) * 100) : 100;
    const uniqueCategories = new Set(items.map((i) => i.category || "General")).size;

    const validSales = sales.filter((s) => !s.is_voided);
    const posRevenue = validSales.reduce((s, x) => s + x.total_amount, 0);
    const validInvoices = salesInvoices.filter((inv) => inv.status !== "VOID" && inv.status !== "DRAFT");
    const invoiceRevenue = validInvoices.reduce((s, x) => s + Number(x.total_amount || 0), 0);
    const combinedRevenue = posRevenue + invoiceRevenue;
    const avgBasket = validSales.length > 0 ? posRevenue / validSales.length : 0;

    return {
      lowCount: lowStock.length,
      criticalCount,
      reorderCount,
      healthyCount,
      totalUnits,
      retailValue,
      healthyPct,
      uniqueCategories,
      posRevenue,
      invoiceRevenue,
      combinedRevenue,
      validSalesCount: validSales.length,
      validInvoicesCount: validInvoices.length,
      avgBasket,
    };
  }, [items, sales, salesInvoices]);

  const pendingApprovals = approvals.filter((a) => a.status === "PENDING").length;

  // Daily Revenue & Volume Series
  const salesChartPoints = useMemo(() => {
    const byDate = new Map<string, { date: string; revenue: number; bills: number }>();
    for (const s of sales) {
      if (s.is_voided) continue;
      const d = (s.timestamp || "").slice(0, 10) || "Today";
      const cur = byDate.get(d) || { date: d, revenue: 0, bills: 0 };
      cur.revenue += s.total_amount;
      cur.bills += 1;
      byDate.set(d, cur);
    }
    for (const inv of salesInvoices) {
      if (inv.status === "VOID" || inv.status === "DRAFT") continue;
      const d = (inv.issue_date || inv.created_at || "").slice(0, 10) || "Today";
      const cur = byDate.get(d) || { date: d, revenue: 0, bills: 0 };
      cur.revenue += Number(inv.total_amount || 0);
      cur.bills += 1;
      byDate.set(d, cur);
    }
    return Array.from(byDate.values())
      .sort((a, b) => a.date.localeCompare(b.date))
      .slice(-chartSpan);
  }, [sales, salesInvoices, chartSpan]);

  // Category Valuation Distribution
  const categoryBreakdown = useMemo(() => {
    const map = new Map<string, { category: string; value: number; qty: number; skus: number }>();
    for (const it of items) {
      const cat = it.category || "General";
      const cur = map.get(cat) || { category: cat, value: 0, qty: 0, skus: 0 };
      cur.qty += it.stock_qty;
      cur.value += it.stock_qty * it.sale_price;
      cur.skus += 1;
      map.set(cat, cur);
    }
    return Array.from(map.values())
      .sort((a, b) => b.value - a.value)
      .slice(0, 6);
  }, [items]);

  // Top Selling Products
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
      .sort((a, b) => b.rev - a.rev)
      .slice(0, 5);
  }, [sales, items]);

  // Purchase Order Pipeline Breakdown
  const poPipeline = useMemo(() => {
    const counts = { DRAFT: 0, PENDING: 0, APPROVED: 0, RECEIVED: 0 };
    for (const o of orders) {
      const st = (o.status || "").toUpperCase();
      if (st === "DRAFT") counts.DRAFT += 1;
      else if (st === "PENDING_APPROVAL") counts.PENDING += 1;
      else if (st === "APPROVED" || st === "PARTIALLY_RECEIVED") counts.APPROVED += 1;
      else if (st === "RECEIVED" || st === "CLOSED") counts.RECEIVED += 1;
    }
    return counts;
  }, [orders]);

  const priorityReplenishment = useMemo(
    () =>
      [...items]
        .sort((a, b) => a.stock_qty - a.reorder_point - (b.stock_qty - b.reorder_point))
        .slice(0, 8),
    [items]
  );

  // SVG Chart Geometry
  const lineWidth = 620;
  const lineHeight = 220;
  const padL = 54;
  const padR = 18;
  const padT = 20;
  const padB = 30;
  const plotW = lineWidth - padL - padR;
  const plotH = lineHeight - padT - padB;
  const maxChartRev = Math.max(10, ...salesChartPoints.map((p) => p.revenue));
  const maxBills = Math.max(1, ...salesChartPoints.map((p) => p.bills));

  const chartCoords = salesChartPoints.map((p, i) => ({
    ...p,
    x:
      salesChartPoints.length === 1
        ? padL + plotW / 2
        : padL + (i / (salesChartPoints.length - 1)) * plotW,
    y: padT + plotH - (p.revenue / maxChartRev) * plotH,
    barH: Math.max(4, (p.bills / maxBills) * (plotH * 0.35)),
  }));

  // Smooth monotone/cubic SVG path
  const smoothLineD = useMemo(() => {
    if (chartCoords.length === 0) return "";
    if (chartCoords.length === 1) return `M ${chartCoords[0].x} ${chartCoords[0].y}`;
    let d = `M ${chartCoords[0].x} ${chartCoords[0].y}`;
    for (let i = 0; i < chartCoords.length - 1; i++) {
      const p0 = chartCoords[i];
      const p1 = chartCoords[i + 1];
      const cx = (p0.x + p1.x) / 2;
      d += ` C ${cx} ${p0.y}, ${cx} ${p1.y}, ${p1.x} ${p1.y}`;
    }
    return d;
  }, [chartCoords]);

  const areaD =
    chartCoords.length > 0
      ? `${smoothLineD} L ${chartCoords[chartCoords.length - 1].x} ${padT + plotH} L ${chartCoords[0].x} ${padT + plotH} Z`
      : "";

  const activePoint =
    hoverDayIdx !== null ? chartCoords[hoverDayIdx] : chartCoords[chartCoords.length - 1];

  // Donut Chart Geometry
  const totalCatVal = categoryBreakdown.reduce((s, c) => s + c.value, 0);
  const donutRadius = 54;
  const donutCirc = 2 * Math.PI * donutRadius;
  const activeCat = hoverCatIdx !== null ? categoryBreakdown[hoverCatIdx] : null;

  const kpiCards = [
    {
      label: "Total Revenue",
      value: formatCurrency(metrics.combinedRevenue),
      sub: `${metrics.validSalesCount} POS bills · ${metrics.validInvoicesCount} invoices`,
      badge: metrics.avgBasket > 0 ? `Avg ${formatCurrency(metrics.avgBasket)}` : "Live Billing",
      badgeClass: "bg-indigo-50 text-[#4F46E5]",
      Icon: DollarSign,
      iconClass: "bg-indigo-50 text-[#4F46E5] ring-1 ring-indigo-100",
      onClick: () => onOpenTab("pos"),
    },
    {
      label: "Inventory Valuation",
      value: formatCurrency(metrics.retailValue),
      sub: `${metrics.totalUnits.toLocaleString()} total units on hand`,
      badge: `${metrics.healthyPct}% Healthy`,
      badgeClass: "bg-emerald-50 text-emerald-700",
      Icon: TrendingUp,
      iconClass: "bg-emerald-50 text-emerald-600 ring-1 ring-emerald-100",
      onClick: () => onOpenTab("inventory"),
    },
    {
      label: "Catalog & Warehouses",
      value: items.length.toLocaleString(),
      sub: `${metrics.uniqueCategories} categories · ${warehouses.length || 1} warehouse(s)`,
      badge: "SKUs Active",
      badgeClass: "bg-cyan-50 text-cyan-800",
      Icon: Boxes,
      iconClass: "bg-cyan-50 text-cyan-700 ring-1 ring-cyan-100",
      onClick: () => onOpenTab("inv_warehouses"),
    },
    {
      label: "Replenishment Watch",
      value: metrics.lowCount.toLocaleString(),
      sub:
        metrics.lowCount > 0
          ? `${metrics.criticalCount} critical · ${metrics.reorderCount} reorder soon`
          : "All SKUs above reorder point",
      badge: metrics.criticalCount > 0 ? `${metrics.criticalCount} Critical` : "Optimal",
      badgeClass:
        metrics.criticalCount > 0
          ? "bg-rose-50 text-rose-700"
          : metrics.lowCount > 0
          ? "bg-amber-50 text-amber-800"
          : "bg-emerald-50 text-emerald-700",
      Icon: AlertTriangle,
      iconClass: "bg-amber-50 text-amber-600 ring-1 ring-amber-100",
      onClick: () => onOpenTab("inventory"),
    },
    {
      label: "Purchasing & GRNs",
      value: orders.length.toLocaleString(),
      sub: `${grns.length} deliveries · ${pendingApprovals} waiting approval`,
      badge: pendingApprovals > 0 ? `${pendingApprovals} Pending` : "Cleared",
      badgeClass: pendingApprovals > 0 ? "bg-amber-50 text-amber-800" : "bg-slate-100 text-slate-600",
      Icon: ClipboardCheck,
      iconClass: "bg-violet-50 text-violet-600 ring-1 ring-violet-100",
      onClick: () => onOpenTab("approvals"),
    },
    {
      label: "Customers & Orders",
      value: customers.length.toLocaleString(),
      sub: `${salesOrders.length} B2B sales orders tracked`,
      badge: "Sales Suite",
      badgeClass: "bg-sky-50 text-sky-700",
      Icon: Users,
      iconClass: "bg-sky-50 text-sky-600 ring-1 ring-sky-100",
      onClick: () => onOpenTab("sales_customers"),
    },
  ];

  return (
    <div className="space-y-6">
      {/* 1. CLEAN LIGHT-GLASS EXECUTIVE HERO + LIVE AI TEAM POD */}
      <motion.section
        initial={reduce ? false : { opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.35 }}
        className="relative overflow-hidden rounded-3xl border border-slate-200/90 bg-white shadow-xs"
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top_left,_rgba(79,70,229,0.09),_transparent_55%),radial-gradient(ellipse_at_bottom_right,_rgba(14,165,233,0.08),_transparent_55%)]"
        />

        <div className="relative z-10 flex flex-col justify-between gap-6 p-5 sm:p-6 lg:flex-row lg:items-center">
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold ring-1 ${dayMeta.badgeClass}`}
              >
                <DayIcon className="h-3.5 w-3.5" />
                {dayMeta.greeting}
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-600">
                <Clock className="h-3 w-3 text-slate-400" />
                {now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} ·{" "}
                {now.toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" })}
              </span>
              {businessName ? (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-indigo-50/80 px-3 py-1 text-xs font-semibold text-[#4F46E5]">
                  {businessName}
                </span>
              ) : null}
            </div>

            <h2 className="text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">
              {dayMeta.greeting}
              {username ? `, ${username}` : ""}
            </h2>
            <p className="max-w-2xl text-xs leading-relaxed text-slate-600 sm:text-sm">
              {dayMeta.tagline}
            </p>

            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => onOpenTab("pos")}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[#4F46E5] px-4 text-xs font-bold text-white shadow-[0_8px_18px_-6px_rgba(79,70,229,0.55)] transition hover:bg-indigo-700"
              >
                <ShoppingCart className="h-3.5 w-3.5" />
                POS Checkout
              </button>
              <button
                type="button"
                onClick={() => onOpenTab("reports")}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-bold text-slate-700 transition hover:border-indigo-200 hover:bg-slate-50"
              >
                <BarChart3 className="h-3.5 w-3.5 text-[#4F46E5]" />
                Analytics Reports
              </button>
              <button
                type="button"
                onClick={() => onOpenTab("inventory")}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-bold text-slate-700 transition hover:border-indigo-200 hover:bg-slate-50"
              >
                <Boxes className="h-3.5 w-3.5 text-cyan-600" />
                Products ({items.length})
              </button>
            </div>
          </div>

          {/* Integrated AI Store Team / Sage Support Pod (Role-Scoped) */}
          <div className="flex flex-col justify-between gap-3 rounded-2xl border border-indigo-100 bg-gradient-to-br from-indigo-50/70 via-white to-cyan-50/50 p-4 shadow-xs sm:min-w-[310px]">
            <div className="flex items-center justify-between gap-3">
              <div className="flex -space-x-2.5">
                {agentAccess.canViewHub ? (
                  agentAccess.allowedBotIds.map((bid) => (
                    <BotAvatar key={bid} botId={bid} size="sm" online animated />
                  ))
                ) : (
                  <BotAvatar botId="help_agent" size="md" online animated />
                )}
              </div>
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[10.5px] font-bold text-emerald-700 ring-1 ring-emerald-200">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
                {agentAccess.canViewHub
                  ? `${agentAccess.allowedBotIds.length} Bots Ready`
                  : "Sage Online"}
              </span>
            </div>

            <div>
              <div className="text-xs font-extrabold text-slate-900">
                {agentAccess.canViewHub ? "Your Assigned AI Bots" : "Sage · Policy & Support Bot"}
              </div>
              <p className="mt-0.5 text-[11px] leading-relaxed text-slate-600">
                {agentAccess.canViewHub
                  ? "Ready to assist with your assigned store modules, forecasts, and policies."
                  : "Ask Sage anytime about store rules, 10% discount caps, or return policies."}
              </p>
            </div>

            <div className="flex items-center justify-between gap-2 border-t border-indigo-100/80 pt-2.5">
              <button
                type="button"
                onClick={() => onAskCopilot("Hello Sage! What store rules and tasks can you help me with?")}
                className="text-[11px] font-bold text-amber-800 hover:underline"
              >
                Ask Sage · Support
              </button>
              {agentAccess.canViewHub ? (
                <button
                  type="button"
                  onClick={() => onOpenTab("ai_agents")}
                  className="inline-flex items-center gap-1 rounded-lg bg-[#4F46E5] px-2.5 py-1 text-[11px] font-bold text-white transition hover:bg-indigo-700"
                >
                  Open AI Team <ArrowRight className="h-3 w-3" />
                </button>
              ) : null}
            </div>
          </div>
        </div>
      </motion.section>

      {/* 2. 6-CARD EXECUTIVE KPI GRID */}
      <section aria-label="Executive metrics" className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        {kpiCards.map(({ label, value, sub, badge, badgeClass, Icon, iconClass, onClick }, idx) => (
          <motion.button
            key={label}
            type="button"
            onClick={onClick}
            initial={reduce ? false : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.25, delay: idx * 0.04 }}
            whileHover={reduce ? undefined : { y: -2 }}
            className="group flex flex-col justify-between rounded-2xl border border-slate-200/90 bg-white p-4 text-left shadow-xs transition hover:border-indigo-200 hover:shadow-md"
          >
            <div className="flex items-center justify-between gap-2">
              <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${iconClass}`}>
                <Icon className="h-4 w-4" />
              </span>
              <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${badgeClass}`}>
                {badge}
              </span>
            </div>

            <div className="mt-3">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-slate-500">{label}</span>
                <ArrowUpRight className="h-3.5 w-3.5 text-slate-300 transition group-hover:text-[#4F46E5]" />
              </div>
              <div className="mt-0.5 truncate text-lg font-extrabold tracking-tight tabular-nums text-slate-900">
                {value}
              </div>
              <div className="mt-1 truncate text-[11px] text-slate-500">{sub}</div>
            </div>
          </motion.button>
        ))}
      </section>

      {/* 3. PRIMARY DATA VISUALIZATIONS ROW (7 + 5) */}
      <section aria-label="Primary analytics" className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Left: Interactive Revenue & Billing Volume Chart */}
        <div className="flex flex-col justify-between rounded-2xl border border-slate-200/90 bg-white p-5 shadow-xs lg:col-span-7">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-indigo-50 text-[#4F46E5]">
                  <TrendingUp className="h-4 w-4" />
                </span>
                <h3 className="text-sm font-bold text-slate-900">
                  Revenue &amp; Billing Velocity
                </h3>
              </div>
              <p className="mt-0.5 text-xs text-slate-500">
                Combined POS &amp; B2B invoice revenue with daily bill volume
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-0.5">
                {([7, 14, 30] as const).map((span) => (
                  <button
                    key={span}
                    type="button"
                    onClick={() => setChartSpan(span)}
                    className={`rounded-lg px-2.5 py-1 text-[11px] font-bold transition ${
                      chartSpan === span
                        ? "bg-white text-[#4F46E5] shadow-xs"
                        : "text-slate-500 hover:text-slate-800"
                    }`}
                  >
                    {span}D
                  </button>
                ))}
              </div>

              <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-0.5">
                <button
                  type="button"
                  onClick={() => setChartStyle("area")}
                  className={`rounded-lg px-2.5 py-1 text-[11px] font-bold transition ${
                    chartStyle === "area" ? "bg-white text-[#4F46E5] shadow-xs" : "text-slate-500"
                  }`}
                >
                  Curve
                </button>
                <button
                  type="button"
                  onClick={() => setChartStyle("bars")}
                  className={`rounded-lg px-2.5 py-1 text-[11px] font-bold transition ${
                    chartStyle === "bars" ? "bg-white text-[#4F46E5] shadow-xs" : "text-slate-500"
                  }`}
                >
                  Bars
                </button>
              </div>
            </div>
          </div>

          {/* Active Point Telemetry Bar */}
          {activePoint ? (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-100 bg-slate-50/80 px-3.5 py-2 text-xs">
              <div className="flex items-center gap-2">
                <span className="h-2 w-2 rounded-full bg-[#4F46E5]" />
                <span className="font-bold text-slate-800">{activePoint.date}</span>
              </div>
              <div className="flex flex-wrap items-center gap-4 tabular-nums">
                <span>
                  <span className="text-slate-400">Revenue:</span>{" "}
                  <strong className="text-slate-900">{formatCurrency(activePoint.revenue)}</strong>
                </span>
                <span>
                  <span className="text-slate-400">Transactions:</span>{" "}
                  <strong className="text-[#4F46E5]">{activePoint.bills}</strong>
                </span>
                <span>
                  <span className="text-slate-400">Avg Ticket:</span>{" "}
                  <strong className="text-emerald-700">
                    {formatCurrency(activePoint.bills > 0 ? activePoint.revenue / activePoint.bills : 0)}
                  </strong>
                </span>
              </div>
            </div>
          ) : null}

          {chartCoords.length === 0 ? (
            <div className="my-4 flex h-52 flex-col items-center justify-center rounded-2xl border border-dashed border-slate-200 bg-slate-50/50 text-center">
              <TrendingUp className="h-6 w-6 text-slate-300" />
              <p className="mt-2 text-xs font-semibold text-slate-600">No completed sales recorded yet</p>
              <p className="mt-0.5 text-[11px] text-slate-400">
                Ring up a POS sale or issue a Sales Invoice to populate live revenue curves.
              </p>
            </div>
          ) : (
            <div className="mt-3">
              <svg viewBox={`0 0 ${lineWidth} ${lineHeight}`} className="h-56 w-full overflow-visible">
                <defs>
                  <linearGradient id="ovRevArea" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#4F46E5" stopOpacity="0.26" />
                    <stop offset="65%" stopColor="#0EA5E9" stopOpacity="0.08" />
                    <stop offset="100%" stopColor="#4F46E5" stopOpacity="0.0" />
                  </linearGradient>
                  <linearGradient id="ovBarFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#4F46E5" stopOpacity="0.9" />
                    <stop offset="100%" stopColor="#0EA5E9" stopOpacity="0.75" />
                  </linearGradient>
                </defs>

                {/* Horizontal Grid Lines */}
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
                        stroke="#f1f5f9"
                        strokeWidth="1.2"
                      />
                      <text
                        x={padL - 8}
                        y={y + 3}
                        textAnchor="end"
                        fontSize="9.5"
                        fontWeight="600"
                        fill="#94a3b8"
                      >
                        {v >= 1000 ? `${(v / 1000).toFixed(1)}k` : Math.round(v)}
                      </text>
                    </g>
                  );
                })}

                {chartStyle === "area" ? (
                  <>
                    {/* Subtle Underlay Bill Volume Bars */}
                    {chartCoords.map((c, idx) => {
                      const barW = Math.min(18, Math.max(6, plotW / (chartCoords.length * 2.2)));
                      return (
                        <rect
                          key={`vol-${c.date}-${idx}`}
                          x={c.x - barW / 2}
                          y={padT + plotH - c.barH}
                          width={barW}
                          height={c.barH}
                          rx={3}
                          fill={hoverDayIdx === idx ? "#c7d2fe" : "#e2e8f0"}
                          opacity={0.55}
                        />
                      );
                    })}

                    <path d={areaD} fill="url(#ovRevArea)" />
                    <motion.path
                      d={smoothLineD}
                      fill="none"
                      stroke="#4F46E5"
                      strokeWidth="2.8"
                      strokeLinecap="round"
                      initial={reduce ? false : { pathLength: 0 }}
                      animate={{ pathLength: 1 }}
                      transition={{ duration: 0.8, ease: "easeOut" }}
                    />
                  </>
                ) : (
                  chartCoords.map((c, idx) => {
                    const barW = Math.min(28, Math.max(10, plotW / (chartCoords.length * 1.6)));
                    const h = Math.max(4, padT + plotH - c.y);
                    return (
                      <rect
                        key={`bar-${c.date}-${idx}`}
                        x={c.x - barW / 2}
                        y={c.y}
                        width={barW}
                        height={h}
                        rx={5}
                        fill="url(#ovBarFill)"
                        opacity={hoverDayIdx === null || hoverDayIdx === idx ? 1 : 0.55}
                        onMouseEnter={() => setHoverDayIdx(idx)}
                        onMouseLeave={() => setHoverDayIdx(null)}
                        className="cursor-pointer transition-opacity"
                      />
                    );
                  })
                )}

                {/* Hover Crosshair + Data Points */}
                {chartCoords.map((c, idx) => {
                  const isHovered = hoverDayIdx === idx;
                  return (
                    <g
                      key={c.date}
                      onMouseEnter={() => setHoverDayIdx(idx)}
                      onMouseLeave={() => setHoverDayIdx(null)}
                      className="cursor-pointer"
                    >
                      {isHovered ? (
                        <line
                          x1={c.x}
                          y1={padT}
                          x2={c.x}
                          y2={padT + plotH}
                          stroke="#4F46E5"
                          strokeDasharray="3 3"
                          strokeWidth="1.2"
                        />
                      ) : null}
                      {chartStyle === "area" ? (
                        <circle
                          cx={c.x}
                          cy={c.y}
                          r={isHovered ? 6 : 3.8}
                          fill={isHovered ? "#4F46E5" : "#ffffff"}
                          stroke="#4F46E5"
                          strokeWidth="2.2"
                        />
                      ) : null}
                      <rect
                        x={c.x - 16}
                        y={padT}
                        width={32}
                        height={plotH}
                        fill="transparent"
                      />
                      {(chartCoords.length <= 8 ||
                        idx === 0 ||
                        idx === chartCoords.length - 1 ||
                        idx % Math.ceil(chartCoords.length / 6) === 0) && (
                        <text
                          x={c.x}
                          y={lineHeight - 8}
                          textAnchor="middle"
                          fontSize="9.5"
                          fontWeight="600"
                          fill={isHovered ? "#4F46E5" : "#64748b"}
                        >
                          {c.date.slice(5)}
                        </text>
                      )}
                    </g>
                  );
                })}
              </svg>
            </div>
          )}
        </div>

        {/* Right: Interactive Category Valuation Donut + Stock Health Meter */}
        <div className="flex flex-col justify-between rounded-2xl border border-slate-200/90 bg-white p-5 shadow-xs lg:col-span-5">
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="flex items-center gap-2">
                <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600">
                  <PieChart className="h-4 w-4" />
                </span>
                <h3 className="text-sm font-bold text-slate-900">
                  Inventory Value &amp; Stock Health
                </h3>
              </div>
              <p className="mt-0.5 text-xs text-slate-500">
                Hover a category ring slice to inspect retail share
              </p>
            </div>
            <button
              type="button"
              onClick={() => onOpenTab("inv_categories")}
              className="text-xs font-bold text-[#4F46E5] hover:underline"
            >
              Categories →
            </button>
          </div>

          {totalCatVal <= 0 ? (
            <div className="my-6 flex h-36 items-center justify-center rounded-2xl border border-dashed border-slate-200 text-xs text-slate-400">
              Add products with stock to visualize category distribution.
            </div>
          ) : (
            <div className="my-4 flex flex-col items-center gap-4 sm:flex-row">
              <svg viewBox="0 0 148 148" className="h-36 w-36 shrink-0">
                <circle cx="74" cy="74" r={donutRadius} fill="none" stroke="#f1f5f9" strokeWidth="18" />
                <g transform="rotate(-90 74 74)">
                  {(() => {
                    let cum = 0;
                    return categoryBreakdown.map((seg, i) => {
                      const frac = seg.value / totalCatVal;
                      const dash = Math.max(0, frac * donutCirc - 2);
                      const off = -cum * donutCirc;
                      cum += frac;
                      const isActive = hoverCatIdx === i;
                      return (
                        <circle
                          key={seg.category}
                          cx="74"
                          cy="74"
                          r={donutRadius}
                          fill="none"
                          stroke={CHART_PALETTE[i % CHART_PALETTE.length]}
                          strokeWidth={isActive ? 22 : 18}
                          strokeDasharray={`${dash} ${donutCirc - dash}`}
                          strokeDashoffset={off}
                          onMouseEnter={() => setHoverCatIdx(i)}
                          onMouseLeave={() => setHoverCatIdx(null)}
                          className="cursor-pointer transition-all duration-200"
                        />
                      );
                    });
                  })()}
                </g>
                <text x="74" y="66" textAnchor="middle" fontSize="8.5" fontWeight="700" fill="#64748b">
                  {activeCat ? activeCat.category.slice(0, 14) : "Total Retail"}
                </text>
                <text x="74" y="81" textAnchor="middle" fontSize="10" fontWeight="800" fill="#0f172a">
                  {formatCurrency(activeCat ? activeCat.value : totalCatVal)}
                </text>
                <text x="74" y="94" textAnchor="middle" fontSize="8.5" fontWeight="600" fill="#4F46E5">
                  {activeCat
                    ? `${((activeCat.value / totalCatVal) * 100).toFixed(1)}% · ${activeCat.skus} SKUs`
                    : `${items.length} SKUs`}
                </text>
              </svg>

              <div className="w-full min-w-0 flex-1 space-y-1.5 text-xs">
                {categoryBreakdown.map((seg, i) => {
                  const share = ((seg.value / totalCatVal) * 100).toFixed(0);
                  const active = hoverCatIdx === i;
                  return (
                    <div
                      key={seg.category}
                      onMouseEnter={() => setHoverCatIdx(i)}
                      onMouseLeave={() => setHoverCatIdx(null)}
                      className={`flex cursor-pointer items-center justify-between gap-2 rounded-lg px-2 py-1 transition ${
                        active ? "bg-indigo-50/80" : "hover:bg-slate-50"
                      }`}
                    >
                      <span className="flex min-w-0 items-center gap-2 truncate text-slate-700">
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: CHART_PALETTE[i % CHART_PALETTE.length] }}
                        />
                        <span className="truncate font-semibold">{seg.category}</span>
                      </span>
                      <span className="shrink-0 tabular-nums font-bold text-slate-900">
                        {share}%
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* 3-Tier Stock Health Stacked Bar */}
          <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-3">
            <div className="flex items-center justify-between text-[11px] font-bold text-slate-700">
              <span>Catalog Stock Health</span>
              <span className="text-emerald-700">{metrics.healthyPct}% Healthy</span>
            </div>
            <div className="mt-2 flex h-2.5 w-full overflow-hidden rounded-full bg-slate-200">
              {items.length > 0 ? (
                <>
                  <div
                    className="bg-emerald-500 transition-all"
                    style={{ width: `${(metrics.healthyCount / items.length) * 100}%` }}
                    title={`Healthy: ${metrics.healthyCount}`}
                  />
                  <div
                    className="bg-amber-400 transition-all"
                    style={{ width: `${(metrics.reorderCount / items.length) * 100}%` }}
                    title={`Reorder Soon: ${metrics.reorderCount}`}
                  />
                  <div
                    className="bg-rose-500 transition-all"
                    style={{ width: `${(metrics.criticalCount / items.length) * 100}%` }}
                    title={`Critical: ${metrics.criticalCount}`}
                  />
                </>
              ) : null}
            </div>
            <div className="mt-2 flex items-center justify-between text-[10.5px] font-semibold text-slate-500">
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-emerald-500" />
                {metrics.healthyCount} Healthy
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-amber-400" />
                {metrics.reorderCount} Reorder
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-rose-500" />
                {metrics.criticalCount} Critical
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* 4. OPERATIONAL INSIGHTS & AI STORE TEAM SHORTCUTS (4 + 4 + 4) */}
      <section className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Top Performing Products */}
        <div className="flex flex-col justify-between rounded-2xl border border-slate-200/90 bg-white p-5 shadow-xs lg:col-span-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-slate-900">Top Selling Products</h3>
              <p className="text-[11px] text-slate-500">Ranked by POS revenue &amp; volume</p>
            </div>
            <button
              type="button"
              onClick={() => onOpenTab("reports")}
              className="text-xs font-bold text-[#4F46E5] hover:underline"
            >
              Reports →
            </button>
          </div>

          {topSellingItems.length === 0 ? (
            <div className="my-6 rounded-xl border border-dashed border-slate-200 p-6 text-center text-xs text-slate-400">
              Sales rankings appear automatically once POS bills are completed.
            </div>
          ) : (
            <div className="mt-4 space-y-3">
              {topSellingItems.map((it, idx) => {
                const maxRev = topSellingItems[0].rev || 1;
                return (
                  <div key={it.sku} className="space-y-1">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <div className="flex min-w-0 items-center gap-1.5">
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-bold text-slate-600">
                          {it.sku}
                        </span>
                        <span className="truncate font-semibold text-slate-800">{it.name}</span>
                      </div>
                      <span className="shrink-0 tabular-nums font-bold text-slate-900">
                        {formatCurrency(it.rev)}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100">
                        <motion.div
                          initial={reduce ? false : { width: 0 }}
                          animate={{ width: `${Math.max(8, (it.rev / maxRev) * 100)}%` }}
                          transition={{ duration: 0.55, delay: idx * 0.06 }}
                          className="h-full rounded-full"
                          style={{ backgroundColor: CHART_PALETTE[idx % CHART_PALETTE.length] }}
                        />
                      </div>
                      <span className="w-14 text-right font-mono text-[10.5px] font-semibold text-slate-500">
                        {it.qty} sold
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Procurement & Receiving Pipeline */}
        <div className="flex flex-col justify-between rounded-2xl border border-slate-200/90 bg-white p-5 shadow-xs lg:col-span-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-slate-900">Purchasing &amp; Receiving Pipeline</h3>
              <p className="text-[11px] text-slate-500">Live Purchase Order &amp; GRN workflow stages</p>
            </div>
            <button
              type="button"
              onClick={() => onOpenTab("approvals")}
              className="text-xs font-bold text-[#4F46E5] hover:underline"
            >
              Open POs →
            </button>
          </div>

          <div className="mt-4 space-y-3">
            {[
              { label: "Draft Orders", count: poPipeline.DRAFT, color: "bg-slate-400" },
              { label: "Waiting Approval", count: poPipeline.PENDING + pendingApprovals, color: "bg-amber-500" },
              { label: "Approved & Open", count: poPipeline.APPROVED, color: "bg-[#4F46E5]" },
              { label: "Received & Closed", count: poPipeline.RECEIVED, color: "bg-emerald-500" },
            ].map((stage) => {
              const total = Math.max(1, orders.length + pendingApprovals);
              return (
                <div key={stage.label} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-700">{stage.label}</span>
                    <span className="tabular-nums font-bold text-slate-900">{stage.count}</span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                    <div
                      className={`h-full rounded-full ${stage.color}`}
                      style={{ width: `${Math.min(100, Math.max(stage.count > 0 ? 10 : 0, (stage.count / total) * 100))}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>

          <div className="mt-4 flex items-center justify-between rounded-xl border border-slate-100 bg-slate-50/80 px-3.5 py-2.5 text-xs">
            <span className="inline-flex items-center gap-1.5 font-semibold text-slate-700">
              <PackageCheck className="h-4 w-4 text-emerald-600" />
              {grns.length} Goods Receipts Logged
            </span>
            <button
              type="button"
              onClick={() => onOpenTab("purchasing_grn")}
              className="font-bold text-[#4F46E5] hover:underline"
            >
              Receive GRN →
            </button>
          </div>
        </div>

        {/* Your AI Store Team Guided Shortcuts */}
        <div className="flex flex-col justify-between rounded-2xl border border-slate-200/90 bg-white p-5 shadow-xs lg:col-span-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                {agentAccess.canViewHub ? "Your AI Bot Shortcuts" : "Ask Sage · Support Shortcuts"}
              </h3>
              <p className="text-[11px] text-slate-500">
                {agentAccess.canViewHub
                  ? "Tailored to your assigned store bots"
                  : "Instant store policy & checkout help"}
              </p>
            </div>
            {agentAccess.canViewHub ? (
              <button
                type="button"
                onClick={() => onOpenTab("ai_agents")}
                className="text-xs font-bold text-[#4F46E5] hover:underline"
              >
                All Bots →
              </button>
            ) : null}
          </div>

          <div className="mt-3 space-y-2.5">
            {AI_TEAM_SHORTCUTS.filter((sc) => {
              if (sc.botId === "pos_agent") return agentAccess.canViewHub && agentAccess.canUsePip;
              if (sc.botId === "db_agent") return agentAccess.canViewHub && agentAccess.canUseAtlas;
              return agentAccess.canUseSage;
            }).map((sc) => {
              const allowed = !sc.roles || sc.roles.includes(role);
              return (
                <div
                  key={sc.botId}
                  className="flex items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-slate-50/60 p-3 transition hover:border-indigo-200 hover:bg-white"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <BotAvatar botId={sc.botId} size="sm" online />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs font-extrabold text-slate-900">{sc.botName}</span>
                        <span className="truncate text-[10.5px] font-semibold text-slate-500">
                          · {sc.title}
                        </span>
                      </div>
                      <p className="mt-0.5 truncate text-[11px] text-slate-500">{sc.description}</p>
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={isOnboardingLocked || !allowed}
                    title={!allowed ? "Requires Manager or Admin role" : undefined}
                    onClick={() => {
                      if (sc.useSupportDrawer) {
                        onAskCopilot(sc.prompt);
                      } else {
                        onOpenTab(sc.targetTab);
                      }
                    }}
                    className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg bg-[#4F46E5] px-2.5 text-[11px] font-bold text-white transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:bg-slate-300"
                  >
                    {isOnboardingLocked ? <Lock className="h-3 w-3" /> : <Sparkles className="h-3 w-3" />}
                    {sc.useSupportDrawer ? "Ask Sage" : "Open"}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* 5. TABBED PRIORITY REPLENISHMENT & RECENT STORE ACTIVITY TABLE */}
      <section aria-label="Operational snapshot" className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-3.5">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setTableView("replenish")}
              className={`rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                tableView === "replenish"
                  ? "bg-indigo-50 text-[#4F46E5] ring-1 ring-indigo-200"
                  : "text-slate-600 hover:bg-slate-50"
              }`}
            >
              Priority Replenishment ({metrics.lowCount} Low)
            </button>
            <button
              type="button"
              onClick={() => setTableView("activity")}
              className={`rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                tableView === "activity"
                  ? "bg-indigo-50 text-[#4F46E5] ring-1 ring-indigo-200"
                  : "text-slate-600 hover:bg-slate-50"
              }`}
            >
              Recent Sales &amp; Receipts ({sales.slice(0, 6).length + grns.slice(0, 4).length})
            </button>
          </div>

          <button
            type="button"
            onClick={() => onOpenTab(tableView === "replenish" ? "inventory" : "reports")}
            className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-bold text-[#4F46E5] transition hover:bg-indigo-50"
          >
            {tableView === "replenish" ? "Full Products Catalog" : "Full Activity Reports"}{" "}
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>

        {tableView === "replenish" ? (
          <div className="overflow-x-auto">
            <table className="min-w-full">
              <thead className="bg-slate-50/80">
                <tr>
                  <th className="zx-th">SKU</th>
                  <th className="zx-th">Product</th>
                  <th className="zx-th">Category</th>
                  <th className="zx-th">Stock Level Gauge</th>
                  <th className="zx-th text-right">On Hand</th>
                  <th className="zx-th text-right">Reorder Pt</th>
                  <th className="zx-th text-right">Sale Price</th>
                  {showCost ? <th className="zx-th text-right">Unit Cost</th> : null}
                  <th className="zx-th">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {priorityReplenishment.map((it) => {
                  const st = stockStatus(it);
                  const denom = Math.max(1, it.reorder_point * 2);
                  const pct = Math.min(100, Math.max(6, Math.round((it.stock_qty / denom) * 100)));
                  return (
                    <tr key={it.id} className="transition hover:bg-slate-50/70">
                      <td className="zx-td font-mono text-xs font-bold text-slate-900">{it.sku}</td>
                      <td className="zx-td font-semibold text-slate-800">{it.name}</td>
                      <td className="zx-td">
                        <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                          {it.category}
                        </span>
                      </td>
                      <td className="zx-td w-36">
                        <div className="h-2 w-28 overflow-hidden rounded-full bg-slate-100">
                          <div className={`h-full rounded-full ${st.barColor}`} style={{ width: `${pct}%` }} />
                        </div>
                      </td>
                      <td className="zx-td text-right tabular-nums font-bold text-slate-900">
                        {it.stock_qty}
                      </td>
                      <td className="zx-td text-right tabular-nums text-slate-500">{it.reorder_point}</td>
                      <td className="zx-td text-right tabular-nums font-semibold text-slate-800">
                        {formatCurrency(it.sale_price)}
                      </td>
                      {showCost ? (
                        <td className="zx-td text-right tabular-nums text-slate-500">
                          {it.unit_cost !== undefined ? formatCurrency(it.unit_cost) : "—"}
                        </td>
                      ) : null}
                      <td className="zx-td">
                        <span
                          className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-bold ring-1 ${st.className}`}
                        >
                          {st.label}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full">
              <thead className="bg-slate-50/80">
                <tr>
                  <th className="zx-th">Type</th>
                  <th className="zx-th">Reference</th>
                  <th className="zx-th">Details</th>
                  <th className="zx-th text-right">Value / Variance</th>
                  <th className="zx-th">Timestamp</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {sales.slice(0, 5).map((s) => (
                  <tr key={`sale-${s.id}`} className="hover:bg-slate-50/70">
                    <td className="zx-td">
                      <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2.5 py-0.5 text-[10.5px] font-bold text-[#4F46E5]">
                        <Receipt className="h-3 w-3" /> POS Sale
                      </span>
                    </td>
                    <td className="zx-td font-mono font-bold text-slate-900">Sale #{s.id}</td>
                    <td className="zx-td text-slate-600">
                      {s.lines.length} item line(s) · {s.payment_method || "CASH"}
                    </td>
                    <td className="zx-td text-right tabular-nums font-bold text-slate-900">
                      {formatCurrency(s.total_amount)}
                    </td>
                    <td className="zx-td font-mono text-[11px] text-slate-500">
                      {(s.timestamp || "").slice(0, 16).replace("T", " ")}
                    </td>
                  </tr>
                ))}
                {grns.slice(0, 4).map((g) => (
                  <tr key={`grn-${g.id}`} className="hover:bg-slate-50/70">
                    <td className="zx-td">
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[10.5px] font-bold text-emerald-700">
                        <Warehouse className="h-3 w-3" /> GRN Receipt
                      </span>
                    </td>
                    <td className="zx-td font-mono font-bold text-slate-900">
                      GRN #{g.id} ({g.po_number || `PO-${g.po_id}`})
                    </td>
                    <td className="zx-td text-slate-600">
                      {g.supplier_name || "Supplier delivery"} · {g.lines.length} line(s)
                    </td>
                    <td className="zx-td text-right tabular-nums font-semibold text-emerald-700">
                      {g.variance_pct.toFixed(1)}% variance
                    </td>
                    <td className="zx-td font-mono text-[11px] text-slate-500">
                      {(g.received_at || "").slice(0, 16).replace("T", " ")}
                    </td>
                  </tr>
                ))}
                {sales.length === 0 && grns.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-5 py-8 text-center text-xs text-slate-400">
                      No recent POS sales or GRN deliveries recorded yet.
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
