"use client";

import React, { useMemo } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Boxes,
  ClipboardCheck,
  Lock,
  Moon,
  PackageCheck,
  ShoppingCart,
  Sparkles,
  TrendingUp,
} from "lucide-react";
import { ApprovalItem, ERPItem, HealthPayload, LlmMeta, Role, TabId } from "@/types/erp";
import { canRoleViewCost } from "@/lib/demoData";
import { formatCurrency } from "@/lib/format";

interface DashboardOverviewProps {
  role: Role;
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
  items,
  approvals,
  isOnboardingLocked = false,
  onOpenTab,
  onAskCopilot,
}: DashboardOverviewProps) {
  const showCost = canRoleViewCost(role);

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
    return {
      lowCount: lowStock.length,
      criticalCount,
      reorderCount,
      totalUnits,
      retailValue,
      healthyPct,
    };
  }, [items]);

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
      label: "Total Catalog SKUs",
      value: items.length.toLocaleString(),
      sub: `${metrics.totalUnits.toLocaleString()} units on hand`,
      icon: Boxes,
      tone: "text-[#4F46E5] bg-indigo-50 ring-1 ring-indigo-100",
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
      sub: pending > 0 ? "Purchase orders awaiting review" : "All approvals cleared",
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

  return (
    <div className="space-y-6">
      {/* Commercial KPI strip */}
      <section aria-label="Key metrics" className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {kpis.map(({ label, value, sub, icon: Icon, tone, onClick }) => (
          <button
            key={label}
            type="button"
            onClick={onClick}
            className="zx-card group flex items-start gap-4 p-5 text-left transition hover:border-indigo-200 hover:shadow-md"
          >
            <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${tone}`}>
              <Icon className="h-5 w-5" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-xs font-semibold text-slate-500">{label}</span>
              <span className="mt-0.5 block text-2xl font-bold tracking-tight tabular-nums text-slate-900">
                {value}
              </span>
              <span className="mt-1 block truncate text-[11.5px] font-medium text-slate-500">
                {sub}
              </span>
            </span>
          </button>
        ))}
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
          {WORKFLOWS.map((w) => {
            const Icon = w.icon;
            const allowed = !w.roles || w.roles.includes(role);
            return (
              <div
                key={w.tag}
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
              </div>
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
