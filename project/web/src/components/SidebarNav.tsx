"use client";

import React from "react";
import {
  Activity,
  Boxes,
  CheckSquare,
  ChevronsLeft,
  ChevronsRight,
  LayoutDashboard,
  LogOut,
  ShoppingCart,
  X,
} from "lucide-react";
import { AuthSession, ROLE_DIRECTORY, TabId } from "@/types/erp";
import { BrandMark } from "@/components/BrandMark";

const NAV: Array<{ id: TabId; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: "dashboard", label: "Overview", icon: LayoutDashboard },
  { id: "pos", label: "POS Checkout", icon: ShoppingCart },
  { id: "inventory", label: "Stock & GRN", icon: Boxes },
  { id: "approvals", label: "Approvals & POs", icon: CheckSquare },
  { id: "traces", label: "Agent Traces", icon: Activity },
];

interface SidebarNavProps {
  activeTab: TabId;
  onTabChange: (tab: TabId) => void;
  collapsed: boolean;
  onToggleCollapse: () => void;
  mobileOpen: boolean;
  onMobileClose: () => void;
  pendingApprovalCount: number;
  session: AuthSession;
  onSignOut: () => void;
}

function NavBody({
  compact,
  activeTab,
  onTabChange,
  pendingApprovalCount,
  session,
  onSignOut,
}: Omit<SidebarNavProps, "collapsed" | "onToggleCollapse" | "mobileOpen" | "onMobileClose"> & {
  compact: boolean;
}) {
  const roleLabel = ROLE_DIRECTORY.find((r) => r.role === session.role)?.label || session.role;
  return (
    <>
      <nav aria-label="Primary" className="rail-scroll flex-1 space-y-1 overflow-y-auto px-2.5 py-3">
        {NAV.map(({ id, label, icon: Icon }) => {
          const active = id === activeTab;
          const badge = id === "approvals" && pendingApprovalCount > 0 ? pendingApprovalCount : 0;
          return (
            <button
              key={id}
              type="button"
              onClick={() => onTabChange(id)}
              title={compact ? label : undefined}
              aria-current={active ? "page" : undefined}
              className={`group relative flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition ${
                active
                  ? "bg-brand text-white shadow-sm"
                  : "text-slate-300 hover:bg-rail-soft hover:text-white"
              } ${compact ? "justify-center px-0" : ""}`}
            >
              <Icon className="h-[18px] w-[18px] shrink-0" />
              {!compact ? <span className="truncate">{label}</span> : null}
              {badge > 0 ? (
                compact ? (
                  <span className="absolute right-2 top-1.5 h-2 w-2 rounded-full bg-amber-400" />
                ) : (
                  <span className="ml-auto rounded-full bg-amber-400 px-2 py-0.5 text-[11px] font-bold text-slate-900 tabular-nums">
                    {badge}
                  </span>
                )
              ) : null}
            </button>
          );
        })}
      </nav>

      <div className="border-t border-slate-800 p-3">
        <div className={`flex items-center gap-2.5 ${compact ? "justify-center" : ""}`}>
          <span
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-slate-700 text-sm font-bold uppercase text-white"
            title={compact ? `${session.username} · ${roleLabel}` : undefined}
          >
            {session.username.charAt(0)}
          </span>
          {!compact ? (
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-semibold text-white">{session.username}</div>
              <span className="mt-0.5 inline-block rounded-full bg-slate-800 px-2 py-0.5 text-[10px] font-semibold text-slate-200 ring-1 ring-slate-600">
                {roleLabel}
              </span>
            </div>
          ) : null}
        </div>
        <button
          type="button"
          onClick={onSignOut}
          title="Sign out"
          className={`mt-3 flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium text-slate-300 transition hover:bg-rose-500/15 hover:text-rose-200 ${
            compact ? "justify-center px-0" : ""
          }`}
        >
          <LogOut className="h-4 w-4 shrink-0" />
          {!compact ? "Sign Out" : null}
        </button>
      </div>
    </>
  );
}

export function SidebarNav(props: SidebarNavProps) {
  const { collapsed, onToggleCollapse, mobileOpen, onMobileClose, ...rest } = props;
  return (
    <>
      {/* Desktop rail */}
      <aside
        className="fixed inset-y-0 left-0 z-40 hidden flex-col bg-rail transition-[width] duration-200 lg:flex"
        style={{ width: collapsed ? 68 : 240 }}
      >
        <div className={`flex h-14 items-center border-b border-slate-800 px-3 ${collapsed ? "justify-center" : "gap-2.5"}`}>
          <BrandMark size={30} />
          {!collapsed ? (
            <div className="min-w-0 flex-1">
              <div className="text-sm font-bold tracking-tight text-white">Zentio ERP</div>
              <div className="truncate text-[11px] text-slate-400">AI-native workspace</div>
            </div>
          ) : null}
        </div>
        <NavBody compact={collapsed} {...rest} />
        <button
          type="button"
          onClick={onToggleCollapse}
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          className="flex h-10 items-center justify-center border-t border-slate-800 text-slate-400 transition hover:bg-rail-soft hover:text-white"
        >
          {collapsed ? <ChevronsRight className="h-4 w-4" /> : <ChevronsLeft className="h-4 w-4" />}
        </button>
      </aside>

      {/* Mobile drawer */}
      {mobileOpen ? (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="Navigation">
          <button
            type="button"
            aria-label="Close navigation"
            className="absolute inset-0 bg-slate-900/50"
            onClick={onMobileClose}
          />
          <aside className="absolute inset-y-0 left-0 flex w-[264px] flex-col bg-rail shadow-float">
            <div className="flex h-14 items-center justify-between border-b border-slate-800 px-3">
              <div className="flex items-center gap-2.5">
                <BrandMark size={30} />
                <span className="text-sm font-bold text-white">Zentio ERP</span>
              </div>
              <button
                type="button"
                onClick={onMobileClose}
                aria-label="Close navigation"
                className="rounded-md p-1.5 text-slate-300 hover:bg-rail-soft"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <NavBody
              compact={false}
              {...rest}
              onTabChange={(t) => {
                rest.onTabChange(t);
                onMobileClose();
              }}
            />
          </aside>
        </div>
      ) : null}
    </>
  );
}
