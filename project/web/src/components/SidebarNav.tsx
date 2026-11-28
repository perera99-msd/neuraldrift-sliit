"use client";

import React, { useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import {
  Boxes,
  Building2,
  CheckSquare,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  FileBarChart2,
  LayoutDashboard,
  LogOut,
  Printer,
  Server,
  ShieldCheck,
  ShoppingCart,
  Sparkles,
  Users,
  X,
} from "lucide-react";
import { AuthSession, ROLE_DIRECTORY, TabId } from "@/types/erp";
import { BrandMark } from "@/components/BrandMark";

type NavItem = {
  id: TabId;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  requiredTasks: string[];
  platformAdminOnly?: boolean;
};

type NavSubGroup = {
  key: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  children: NavItem[];
};

const GROUPS: Array<{ title: string; items: Array<NavItem | NavSubGroup> }> = [
  {
    title: "Operations",
    items: [
      { id: "dashboard", label: "Overview", icon: LayoutDashboard, requiredTasks: ["dashboard:view"] },
      {
        id: "pos",
        label: "POS Checkout",
        icon: ShoppingCart,
        requiredTasks: ["pos:checkout", "pos:void_sale", "pos:view_sales", "pos:agent"],
      },
      {
        key: "inventory_suite",
        label: "Inventory",
        icon: Boxes,
        children: [
          {
            id: "inventory",
            label: "Stock & GRN",
            icon: Boxes,
            requiredTasks: ["inventory:view", "inventory:grn_receive", "inventory:adjust_stock", "inventory:edit_items", "inventory:returns"],
          },
          {
            id: "approvals",
            label: "Approvals & POs",
            icon: CheckSquare,
            requiredTasks: ["po:view", "po:create", "po:approve"],
          },
          {
            id: "stickers",
            label: "Sticker Printer",
            icon: Printer,
            requiredTasks: ["stickers:print"],
          },
          {
            id: "reports",
            label: "Reports & Analytics",
            icon: FileBarChart2,
            requiredTasks: ["reports:view"],
          },
        ],
      },
      {
        id: "hr",
        label: "Human Resources",
        icon: Users,
        requiredTasks: ["hr:view_employees", "hr:manage_attendance", "hr:approve_leave"],
      },
    ],
  },
  {
    title: "Administration",
    items: [
      {
        id: "rbac",
        label: "Role & Access",
        icon: ShieldCheck,
        requiredTasks: ["rbac:manage_roles", "rbac:manage_users"],
      },
      {
        id: "saas_tenants",
        label: "SaaS Tenants",
        icon: Building2,
        requiredTasks: [],
        platformAdminOnly: true,
      },
    ],
  },
  {
    title: "System",
    items: [
      {
        id: "traces",
        label: "System & Traces",
        icon: Server,
        requiredTasks: ["traces:view"],
      },
    ],
  },
];

const TEAM_NAME = "Team Neural Drift";

interface SidebarNavProps {
  activeTab: TabId;
  onTabChange: (tab: TabId) => void;
  collapsed: boolean;
  onToggleCollapse: () => void;
  mobileOpen: boolean;
  onMobileClose: () => void;
  pendingApprovalCount: number;
  pendingSaasCount?: number;
  isPlatformAdmin?: boolean;
  session: AuthSession;
  isOnboardingLocked?: boolean;
  onSignOut: () => void;
}

function BrandHeader({
  compact,
  session,
}: {
  compact: boolean;
  session: AuthSession;
}) {
  const businessLabel =
    session.business_name && session.tenantId !== "tenant_demo" ? session.business_name : "Zentio";

  return (
    <div
      className={`flex h-16 shrink-0 items-center border-b border-slate-200/80 px-4 ${
        compact ? "justify-center px-2" : "gap-3"
      }`}
    >
      {session.logo_url && session.logo_url !== "/zentio-mark.svg" ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={session.logo_url}
          alt=""
          className="h-8 w-8 shrink-0 rounded-xl border border-slate-200 bg-white object-contain p-0.5 shadow-sm"
        />
      ) : (
        <BrandMark size={32} className="shrink-0 shadow-sm" />
      )}
      {!compact ? (
        <div className="min-w-0">
          <div className="truncate text-[15px] font-bold tracking-tight text-slate-900">
            {businessLabel}
          </div>
          <div className="truncate text-[11px] font-medium text-slate-500">Retail ERP</div>
        </div>
      ) : null}
    </div>
  );
}

function NavBody({
  compact,
  idPrefix,
  activeTab,
  onTabChange,
  pendingApprovalCount,
  pendingSaasCount = 0,
  isPlatformAdmin = false,
  session,
  isOnboardingLocked = false,
  onSignOut,
}: Omit<SidebarNavProps, "collapsed" | "onToggleCollapse" | "mobileOpen" | "onMobileClose"> & {
  compact: boolean;
  idPrefix: string;
}) {
  const reduce = useReducedMotion();
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({
    inventory_suite: true,
  });
  const roleLabel =
    session.assignedRole ||
    ROLE_DIRECTORY.find((r) => r.role === session.role)?.label ||
    session.role;
  const userPerms = Array.isArray(session.permissions) ? session.permissions : null;

  const isItemVisible = (it: NavItem): boolean => {
    if (it.platformAdminOnly) return isPlatformAdmin;
    if (it.id === "hr") {
      if (session.role === "Manager" || session.role === "Admin") return true;
      return userPerms ? it.requiredTasks.some((t) => userPerms.includes(t)) : false;
    }
    if (userPerms) return it.requiredTasks.some((t) => userPerms.includes(t));
    return it.id !== "rbac" || session.role === "Admin";
  };

  const visibleGroups = GROUPS.map((g) => ({
    ...g,
    items: g.items
      .map((entry) => {
        if ("children" in entry) {
          const kids = entry.children.filter(isItemVisible);
          return kids.length > 0 ? { ...entry, children: kids } : null;
        }
        return isItemVisible(entry) ? entry : null;
      })
      .filter((x): x is NavItem | NavSubGroup => x !== null),
  })).filter((g) => g.items.length > 0);

  const renderNavButton = (
    { id, label, icon: Icon }: NavItem,
    isChild = false
  ) => {
    const active = id === activeTab;
    const badge =
      id === "approvals" && pendingApprovalCount > 0
        ? pendingApprovalCount
        : id === "saas_tenants" && pendingSaasCount > 0
          ? pendingSaasCount
          : 0;

    return (
      <button
        key={id}
        type="button"
        onClick={() => onTabChange(id)}
        title={compact ? label : undefined}
        aria-current={active ? "page" : undefined}
        className={`group relative flex w-full items-center gap-2.5 rounded-xl ${
          isChild && !compact ? "py-1.5 text-[13px]" : "py-2 text-[13.5px]"
        } transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-600 ${
          compact ? "justify-center px-0" : "px-3"
        } ${
          active
            ? "font-semibold text-[#4F46E5]"
            : "font-medium text-slate-600 hover:bg-slate-100/85 hover:text-slate-900"
        }`}
      >
        {active ? (
          <motion.span
            layoutId={`nav-active-${idPrefix}`}
            className="absolute inset-0 rounded-xl bg-indigo-50/90 ring-1 ring-indigo-200/80"
            transition={reduce ? { duration: 0 } : { type: "spring", stiffness: 460, damping: 36 }}
          />
        ) : null}

        <span
          className={`relative flex ${isChild && !compact ? "h-6 w-6" : "h-7 w-7"} shrink-0 items-center justify-center rounded-lg transition-colors ${
            active
              ? "bg-white text-[#4F46E5] shadow-sm"
              : "text-slate-400 group-hover:text-slate-700"
          }`}
        >
          <Icon className={isChild && !compact ? "h-[15px] w-[15px]" : "h-[17px] w-[17px]"} />
          {compact && badge > 0 ? (
            <span className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full bg-amber-400 ring-2 ring-white" />
          ) : null}
        </span>

        {!compact ? <span className="relative truncate">{label}</span> : null}

        {!compact && badge > 0 ? (
          <span className="relative ml-auto rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-bold tabular-nums text-amber-800 ring-1 ring-amber-200">
            {badge}
          </span>
        ) : !compact && active ? (
          <ChevronRight className="relative ml-auto h-3.5 w-3.5 text-indigo-400" />
        ) : null}
      </button>
    );
  };

  return (
    <>
      <nav aria-label="Primary" className="rail-scroll relative flex-1 overflow-y-auto px-3 py-4">
        {visibleGroups.map((group, gi) => (
          <div key={group.title} className={gi > 0 ? "mt-5" : ""}>
            {!compact ? (
              <div className="mb-1.5 px-2.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                {group.title}
              </div>
            ) : gi > 0 ? (
              <div className="mx-auto mb-3 h-px w-6 bg-slate-200" />
            ) : null}

            <div className="space-y-1">
              {group.items.map((entry) => {
                if (!("children" in entry)) {
                  return renderNavButton(entry);
                }

                if (compact) {
                  return entry.children.map((child) => renderNavButton(child));
                }

                const ParentIcon = entry.icon;
                const hasActiveChild = entry.children.some((c) => c.id === activeTab);
                const isOpen = expandedGroups[entry.key] ?? true;

                return (
                  <div key={entry.key} className="space-y-1">
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedGroups((prev) => ({
                          ...prev,
                          [entry.key]: !(prev[entry.key] ?? true),
                        }))
                      }
                      aria-expanded={isOpen}
                      className={`group flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-[13.5px] transition-colors hover:bg-slate-100/85 ${
                        hasActiveChild ? "font-semibold text-slate-900" : "font-medium text-slate-700"
                      }`}
                    >
                      <span
                        className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${
                          hasActiveChild ? "bg-indigo-50 text-[#4F46E5]" : "text-slate-400 group-hover:text-slate-700"
                        }`}
                      >
                        <ParentIcon className="h-[17px] w-[17px]" />
                      </span>
                      <span className="truncate">{entry.label}</span>
                      {!isOpen && pendingApprovalCount > 0 && entry.children.some((c) => c.id === "approvals") ? (
                        <span className="ml-auto mr-1 rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">
                          {pendingApprovalCount}
                        </span>
                      ) : null}
                      {isOpen ? (
                        <ChevronDown className="ml-auto h-3.5 w-3.5 text-slate-400" />
                      ) : (
                        <ChevronRight className="ml-auto h-3.5 w-3.5 text-slate-400" />
                      )}
                    </button>

                    {isOpen && (
                      <div className="ml-4 space-y-0.5 border-l border-slate-200 pl-2">
                        {entry.children.map((child) => renderNavButton(child, true))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        ))}

        {!compact ? (
          <div className="mt-6 rounded-2xl border border-indigo-100/90 bg-gradient-to-br from-indigo-50/85 via-white to-violet-50/70 p-3.5 shadow-sm">
            <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
              <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-indigo-600 text-white shadow-sm">
                <Sparkles className="h-3.5 w-3.5" />
              </span>
              AI Copilot Ready
            </div>
            <p className="mt-1.5 text-[11.5px] leading-relaxed text-slate-600">
              Press{" "}
              <kbd className="rounded-md border border-indigo-200 bg-white px-1.5 py-0.5 font-mono text-[10px] font-semibold text-indigo-700">
                Ctrl K
              </kbd>{" "}
              to check stock, draft POs, or explain GRN warnings.
            </p>
          </div>
        ) : null}
      </nav>

      <div className="border-t border-slate-200/80 p-3">
        <div
          className={`flex items-center gap-2.5 rounded-xl border border-slate-200/75 bg-slate-50/85 ${
            compact ? "justify-center border-transparent bg-transparent p-1" : "p-2.5"
          }`}
        >
          <span
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#4F46E5] to-violet-600 text-xs font-bold uppercase text-white shadow-sm"
            title={compact ? `${session.username} · ${roleLabel}` : undefined}
          >
            {session.username.charAt(0)}
          </span>
          {!compact ? (
            <div className="min-w-0 flex-1">
              <div className="truncate text-xs font-bold text-slate-900">{session.username}</div>
              <div className="mt-0.5 flex flex-wrap items-center gap-1">
                <span className="inline-block rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-indigo-700 ring-1 ring-indigo-200/70">
                  {roleLabel}
                </span>
                {isOnboardingLocked ? (
                  <span className="inline-block rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-800 ring-1 ring-amber-200">
                    Preview
                  </span>
                ) : null}
              </div>
            </div>
          ) : null}
        </div>

        <button
          type="button"
          onClick={onSignOut}
          title="Sign out"
          className={`mt-2 flex w-full items-center gap-2 rounded-xl px-3 py-2 text-xs font-semibold text-slate-600 transition hover:bg-rose-50 hover:text-rose-700 ${
            compact ? "justify-center px-0" : ""
          }`}
        >
          <LogOut className="h-4 w-4 shrink-0" />
          {!compact ? <span>Sign Out</span> : null}
        </button>
      </div>

      <div
        className={`border-t border-slate-200/70 px-3 py-2 text-slate-400 ${compact ? "text-center" : ""}`}
        title={compact ? `Developed by ${TEAM_NAME}` : undefined}
      >
        {compact ? (
          <span className="text-[10px] font-semibold">ND</span>
        ) : (
          <div className="flex items-center justify-between text-[10.5px]">
            <span>Built by</span>
            <span className="font-semibold text-slate-500">{TEAM_NAME}</span>
          </div>
        )}
      </div>
    </>
  );
}

export function SidebarNav(props: SidebarNavProps) {
  const { collapsed, onToggleCollapse, mobileOpen, onMobileClose, ...rest } = props;
  const reduce = useReducedMotion();

  return (
    <>
      {/* Desktop clean light rail */}
      <aside
        className="fixed inset-y-0 left-0 z-40 hidden flex-col border-r border-slate-200/85 bg-white/95 backdrop-blur-xl transition-[width] duration-200 lg:flex"
        style={{ width: collapsed ? 72 : 248 }}
      >
        <motion.button
          type="button"
          onClick={onToggleCollapse}
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          whileHover={reduce ? undefined : { scale: 1.08 }}
          whileTap={reduce ? undefined : { scale: 0.94 }}
          className="absolute -right-3 top-5 z-50 flex h-6 w-6 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-500 shadow-sm transition-colors hover:border-indigo-300 hover:text-[#4F46E5] focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-600"
        >
          <motion.span
            animate={{ rotate: collapsed ? 180 : 0 }}
            transition={{ duration: 0.22 }}
            className="flex"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
          </motion.span>
        </motion.button>

        <BrandHeader compact={collapsed} session={rest.session} />
        <NavBody compact={collapsed} idPrefix="desktop" {...rest} />
      </aside>

      {/* Mobile drawer */}
      {mobileOpen ? (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="Navigation">
          <button
            type="button"
            aria-label="Close navigation"
            className="absolute inset-0 bg-slate-900/35 backdrop-blur-[2px]"
            onClick={onMobileClose}
          />
          <aside className="absolute inset-y-0 left-0 flex w-[264px] flex-col overflow-hidden border-r border-slate-200 bg-white shadow-2xl">
            <BrandHeader compact={false} session={rest.session} />
            <button
              type="button"
              onClick={onMobileClose}
              aria-label="Close navigation"
              className="absolute right-3 top-4 z-10 rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
            >
              <X className="h-4 w-4" />
            </button>
            <NavBody
              compact={false}
              idPrefix="mobile"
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
