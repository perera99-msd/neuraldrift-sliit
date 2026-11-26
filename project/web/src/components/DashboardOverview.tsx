"use client";

import React, { useMemo } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Boxes,
  ClipboardCheck,
  Cpu,
  Database,
  Lock,
  Moon,
  PackageCheck,
  ShoppingCart,
  Sparkles,
} from "lucide-react";
import { ApprovalItem, ERPItem, HealthPayload, LlmMeta, Role, TabId } from "@/types/erp";
import { canRoleViewCost } from "@/lib/demoData";
import { TONE_DOT, describeDb } from "@/lib/telemetry";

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
  roles?: Role[];
}> = [
  {
    tag: "W1",
    title: "Sale → Reorder proposal",
    description: "Sell 10 units of SKU-8821, detect low stock and draft a PO for approval.",
    prompt: "Sell 10 units of SKU-8821",
    icon: ShoppingCart,
  },
  {
    tag: "W2",
    title: "GRN tolerance check",
    description: "Explain why a GRN for PO-402 with 110 units exceeds the 5% tolerance.",
    prompt: "Why can't I save a GRN for PO-402 with 110 units when 100 were ordered?",
    icon: PackageCheck,
  },
  {
    tag: "W3",
    title: "Night anomaly audit",
    description: "Audit off-hours stock adjustments on SKU-9901 and alert the POS watch.",
    prompt: "Run Workflow W3 night-time stock anomaly audit on SKU-9901 and alert POS watch",
    icon: Moon,
    roles: ["Manager", "Admin"],
  },
];

export function DashboardOverview({
  role,
  items,
  approvals,
  health,
  lastLlm,
  isOnboardingLocked = false,
  onOpenTab,
  onAskCopilot,
}: DashboardOverviewProps) {
  const showCost = canRoleViewCost(role);
  const lowStock = useMemo(() => items.filter((i) => i.stock_qty <= i.reorder_point), [items]);
  const pending = approvals.filter((a) => a.status === "PENDING").length;
  const db = describeDb(health ? health.database : null);
  const firstSlot = health?.llm?.ordered_chain?.[0];
  const modelText =
    lastLlm && lastLlm.llm_provider !== "rule_fallback"
      ? `${lastLlm.active_key_slot} · ${lastLlm.llm_model}`
      : firstSlot
      ? `${firstSlot.slot} · ${firstSlot.model}`
      : "rule engine";

  const snapshot = useMemo(
    () =>
      [...items]
        .sort((a, b) => a.stock_qty - a.reorder_point - (b.stock_qty - b.reorder_point))
        .slice(0, 8),
    [items]
  );

  const kpis = [
    {
      label: "Total SKUs",
      value: items.length.toLocaleString(),
      icon: Boxes,
      tone: "text-indigo-600 bg-indigo-50",
      onClick: () => onOpenTab("inventory"),
    },
    {
      label: "Low-stock alerts",
      value: lowStock.length.toLocaleString(),
      icon: AlertTriangle,
      tone: "text-amber-600 bg-amber-50",
      onClick: () => onOpenTab("inventory"),
    },
    {
      label: "Pending approvals",
      value: pending.toLocaleString(),
      icon: ClipboardCheck,
      tone: "text-rose-600 bg-rose-50",
      onClick: () => onOpenTab("approvals"),
    },
  ];

  return (
    <div className="space-y-6">
      {/* KPI strip */}
      <section aria-label="Key metrics" className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {kpis.map(({ label, value, icon: Icon, tone, onClick }) => (
          <button
            key={label}
            type="button"
            onClick={onClick}
            className="zx-card flex items-center gap-4 p-4 text-left transition hover:border-indigo-300"
          >
            <span className={`flex h-11 w-11 items-center justify-center rounded-lg ${tone}`}>
              <Icon className="h-5 w-5" />
            </span>
            <span>
              <span className="block text-xs font-semibold text-slate-500">{label}</span>
              <span className="block text-2xl font-bold tabular-nums text-slate-900">{value}</span>
            </span>
          </button>
        ))}

        <div className="zx-card p-4">
          <div className="text-xs font-semibold text-slate-500">Active model / DB status</div>
          <div className="mt-2 flex items-center gap-2 text-sm font-semibold text-slate-900">
            <Database className="h-4 w-4 text-slate-400" />
            <span className={`h-2 w-2 rounded-full ${TONE_DOT[db.tone]}`} />
            {db.label} · {db.stateLabel}
          </div>
          <div className="mt-1.5 flex items-center gap-2 font-mono text-[11px] text-slate-600">
            <Cpu className="h-3.5 w-3.5 text-slate-400" />
            <span className="truncate">{modelText}</span>
          </div>
        </div>
      </section>

      {/* Workflow quick actions */}
      <section aria-label="Workflow quick actions">
        <h2 className="mb-3 text-sm font-semibold text-slate-900">Agent workflows</h2>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          {WORKFLOWS.map((w) => {
            const Icon = w.icon;
            const allowed = !w.roles || w.roles.includes(role);
            return (
              <div key={w.tag} className="zx-card flex flex-col p-4">
                <div className="flex items-center justify-between">
                  <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-900 text-white">
                    <Icon className="h-4 w-4" />
                  </span>
                  <span className="rounded-md bg-indigo-50 px-2 py-0.5 font-mono text-[11px] font-bold text-indigo-700 ring-1 ring-indigo-200">
                    {w.tag}
                  </span>
                </div>
                <h3 className="mt-3 text-sm font-semibold text-slate-900">{w.title}</h3>
                <p className="mt-1 flex-1 text-xs leading-relaxed text-slate-500">{w.description}</p>
                {!allowed ? (
                  <p className="mt-2 text-[11px] font-medium text-amber-700">
                    Requires Manager or Admin — the copilot will explain the RBAC block.
                  </p>
                ) : null}
                <button
                  type="button"
                  disabled={isOnboardingLocked}
                  title={
                    isOnboardingLocked
                      ? "Locked until Zentio Admin approves your business account."
                      : undefined
                  }
                  onClick={() => onAskCopilot(w.prompt)}
                  className="zx-btn-ghost mt-3 w-full disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {isOnboardingLocked ? (
                    <Lock className="h-4 w-4 text-amber-600" />
                  ) : (
                    <Sparkles className="h-4 w-4 text-indigo-600" />
                  )}
                  Run with AI Copilot
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            );
          })}
        </div>
      </section>

      {/* Inventory snapshot */}
      <section aria-label="Inventory snapshot" className="zx-card overflow-hidden">
        <div className="flex items-center justify-between border-b border-line px-4 py-3">
          <h2 className="text-sm font-semibold text-slate-900">Inventory snapshot</h2>
          <button
            type="button"
            onClick={() => onOpenTab("inventory")}
            className="inline-flex items-center gap-1 text-xs font-semibold text-brand hover:underline"
          >
            View all <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
        <div className="overflow-x-auto">
          <table className="min-w-full">
            <thead className="bg-slate-50">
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
            <tbody className="divide-y divide-line">
              {snapshot.map((it) => {
                const st = stockStatus(it);
                return (
                  <tr key={it.id} className="hover:bg-slate-50/70">
                    <td className="zx-td font-mono text-xs font-semibold text-slate-900">{it.sku}</td>
                    <td className="zx-td">{it.name}</td>
                    <td className="zx-td text-slate-500">{it.category}</td>
                    <td className="zx-td text-right tabular-nums font-semibold">{it.stock_qty}</td>
                    <td className="zx-td text-right tabular-nums text-slate-500">{it.reorder_point}</td>
                    <td className="zx-td text-right tabular-nums">${it.sale_price.toFixed(2)}</td>
                    {showCost ? (
                      <td className="zx-td text-right tabular-nums">
                        {it.unit_cost !== undefined ? `$${it.unit_cost.toFixed(2)}` : "—"}
                      </td>
                    ) : null}
                    <td className="zx-td">
                      <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ${st.className}`}>
                        {st.label}
                      </span>
                    </td>
                  </tr>
                );
              })}
              {snapshot.length === 0 ? (
                <tr>
                  <td colSpan={8} className="zx-td py-8 text-center text-slate-500">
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
