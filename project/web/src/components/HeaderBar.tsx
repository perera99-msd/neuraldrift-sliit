"use client";

import React from "react";
import {
  Activity,
  Bot,
  CheckSquare,
  Layers,
  ShieldCheck,
  ShoppingCart,
  Wifi,
  WifiOff,
} from "lucide-react";
import { ROLE_DIRECTORY, Role, TabId } from "@/types/erp";
import { DEFAULT_TENANT_ID } from "@/lib/demoData";
import { RoleBadge } from "@/components/StatusBadges";

interface HeaderBarProps {
  activeRole: Role;
  onRoleChange: (role: Role) => void;
  activeTab: TabId;
  onTabChange: (tab: TabId) => void;
  isOnline: boolean;
  pendingApprovalCount: number;
  authLoading: boolean;
}

const TABS: Array<{ id: TabId; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: "pos", label: "POS Screen", icon: ShoppingCart },
  { id: "approvals", label: "Approval Queue", icon: CheckSquare },
  { id: "chat", label: "Role-Aware Chat", icon: Bot },
  { id: "traces", label: "Live Trace Viewer", icon: Activity },
];

export function HeaderBar({
  activeRole,
  onRoleChange,
  activeTab,
  onTabChange,
  isOnline,
  pendingApprovalCount,
  authLoading,
}: HeaderBarProps) {
  const roleMeta = ROLE_DIRECTORY.find((r) => r.role === activeRole) || ROLE_DIRECTORY[0];

  return (
    <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        {/* Top Row: Brand, Tenant, Role Switcher, Connection Pill */}
        <div className="flex flex-wrap items-center justify-between gap-3 py-3">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-600 to-violet-600 text-white shadow-sm ring-1 ring-indigo-500/20">
              <Layers className="h-5 w-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-base font-bold tracking-tight text-slate-900">
                  Zentio ERP
                </h1>
                <span className="rounded-full bg-slate-100 px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-700 ring-1 ring-slate-200">
                  {DEFAULT_TENANT_ID}
                </span>
                <RoleBadge role={activeRole} compact />
              </div>
              <p className="text-xs text-slate-500">
                Multi-Agent Retail &amp; Supply Chain Copilot &middot; Team Neural Drift (SLIIT)
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {/* Active 5-Tier RBAC Role Switcher */}
            <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50/90 px-2.5 py-1.5 shadow-sm">
              <ShieldCheck className="h-4 w-4 text-indigo-600" />
              <label htmlFor="rbac-role-select" className="text-xs font-semibold text-slate-600">
                Role:
              </label>
              <select
                id="rbac-role-select"
                value={activeRole}
                disabled={authLoading}
                onChange={(e) => onRoleChange(e.target.value as Role)}
                className="rounded-md border border-slate-300 bg-white px-2 py-1 text-xs font-semibold text-slate-900 focus:border-indigo-500 focus:outline-none"
              >
                {ROLE_DIRECTORY.map((meta) => (
                  <option key={meta.role} value={meta.role}>
                    {meta.role} ({meta.username})
                  </option>
                ))}
              </select>
            </div>

            {/* Connection Status Pill */}
            <div
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ${
                isOnline
                  ? "bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200"
                  : "bg-amber-50 text-amber-900 ring-1 ring-amber-200"
              }`}
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  isOnline ? "animate-pulse bg-emerald-500" : "bg-amber-500"
                }`}
              />
              {isOnline ? <Wifi className="h-3.5 w-3.5" /> : <WifiOff className="h-3.5 w-3.5" />}
              <span>{isOnline ? "Live FastAPI" : "Demo / Offline Mode"}</span>
            </div>
          </div>
        </div>

        {/* Role Scope Banner + 4-Tab Navigation */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2">
          <nav className="-mb-px flex flex-wrap gap-1" aria-label="Primary Tabs">
            {TABS.map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => onTabChange(tab.id)}
                  className={`inline-flex items-center gap-2 border-b-2 px-3.5 py-2.5 text-sm font-medium transition-colors ${
                    isActive
                      ? "border-indigo-600 text-indigo-700"
                      : "border-transparent text-slate-600 hover:border-slate-300 hover:text-slate-900"
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  <span>{tab.label}</span>
                  {tab.id === "approvals" && pendingApprovalCount > 0 && (
                    <span className="rounded-full bg-amber-100 px-2 py-0.5 font-mono text-[11px] font-bold text-amber-900 ring-1 ring-amber-300">
                      {pendingApprovalCount}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          <p className="pb-2 text-xs text-slate-600">
            <span className="font-semibold text-slate-800">RBAC Scope:</span> {roleMeta.scopeSummary}
          </p>
        </div>
      </div>
    </header>
  );
}
