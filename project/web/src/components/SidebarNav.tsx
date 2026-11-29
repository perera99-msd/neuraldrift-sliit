"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
  ArrowLeftRight,
  BarChart3,
  Bot,
  Boxes,
  Building2,
  ChevronDown,
  ChevronLeft,
  ClipboardCheck,
  FileCheck2,
  FileSpreadsheet,
  FileText,
  LayoutDashboard,
  LogOut,
  Package,
  PackageCheck,
  Printer,
  Receipt,
  RotateCcw,
  Server,
  Settings,
  ShieldCheck,
  ShoppingBag,
  ShoppingCart,
  Tags,
  Truck,
  Users,
  Warehouse,
  X,
} from "lucide-react";
import { AuthSession, ROLE_DIRECTORY, TabId } from "@/types/erp";
import { BrandMark } from "@/components/BrandMark";
import { resolveAgentAccess } from "@/components/agents/botPersonas";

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

const OVERVIEW_ITEM: NavItem = {
  id: "dashboard",
  label: "Overview",
  icon: LayoutDashboard,
  requiredTasks: ["dashboard:view"],
};

const AGENTS_ITEM: NavItem = {
  id: "ai_agents",
  label: "AI Agents",
  icon: Bot,
  requiredTasks: ["agents:hub_view"],
};

const TRACES_ITEM: NavItem = {
  id: "traces",
  label: "System & Traces",
  icon: Server,
  requiredTasks: ["traces:view"],
  platformAdminOnly: true,
};

const GROUPS: Array<{ title: string; items: Array<NavItem | NavSubGroup> }> = [
  {
    title: "Operations",
    items: [
      {
        id: "pos",
        label: "POS Checkout",
        icon: ShoppingCart,
        requiredTasks: ["pos:checkout", "pos:void_sale", "pos:view_sales", "pos:agent"],
      },
      {
        key: "sales_suite",
        label: "Sales",
        icon: Receipt,
        children: [
          {
            id: "sales_customers",
            label: "Customers",
            icon: Users,
            requiredTasks: ["sales:view", "sales:manage_customers", "pos:checkout"],
          },
          {
            id: "sales_quotations",
            label: "Quotations",
            icon: FileText,
            requiredTasks: ["sales:view", "sales:manage_quotations", "pos:checkout"],
          },
          {
            id: "sales_orders",
            label: "Sales Orders",
            icon: FileCheck2,
            requiredTasks: ["sales:view", "sales:manage_orders"],
          },
          {
            id: "sales_invoices",
            label: "Invoices & Payments",
            icon: Receipt,
            requiredTasks: ["sales:view", "sales:manage_invoices"],
          },
          {
            id: "sales_returns",
            label: "Customer Returns",
            icon: RotateCcw,
            requiredTasks: ["sales:view", "sales:manage_returns"],
          },
        ],
      },
      {
        key: "purchasing_suite",
        label: "Purchasing",
        icon: ShoppingBag,
        children: [
          {
            id: "approvals",
            label: "Purchase Orders",
            icon: ClipboardCheck,
            requiredTasks: ["po:view", "po:create", "po:approve"],
          },
          {
            id: "purchasing_grn",
            label: "Goods Receiving",
            icon: PackageCheck,
            requiredTasks: ["inventory:grn_receive", "po:view"],
          },
          {
            id: "purchasing_suppliers",
            label: "Suppliers",
            icon: Truck,
            requiredTasks: ["po:view", "po:create", "purchasing:manage_suppliers"],
          },
          {
            id: "purchasing_bills",
            label: "Supplier Bills",
            icon: FileSpreadsheet,
            requiredTasks: ["po:create", "po:approve", "purchasing:manage_bills"],
          },
          {
            id: "purchasing_returns",
            label: "Supplier Returns",
            icon: RotateCcw,
            requiredTasks: ["inventory:returns", "inventory:grn_receive", "po:create"],
          },
        ],
      },
      {
        key: "inventory_suite",
        label: "Inventory",
        icon: Boxes,
        children: [
          {
            id: "inventory",
            label: "Products",
            icon: Package,
            requiredTasks: ["inventory:view", "inventory:edit_items"],
          },
          {
            id: "inv_movements",
            label: "Stock Movements",
            icon: ArrowLeftRight,
            requiredTasks: ["inventory:view", "inventory:adjust_stock", "inventory:grn_receive"],
          },
          {
            id: "inv_warehouses",
            label: "Warehouses",
            icon: Warehouse,
            requiredTasks: ["inventory:view", "inventory:manage_warehouses"],
          },
          {
            id: "inv_categories",
            label: "Product Categories",
            icon: Tags,
            requiredTasks: ["inventory:view", "inventory:edit_items", "inventory:manage_categories"],
          },
          {
            id: "stickers",
            label: "Sticker Printer",
            icon: Printer,
            requiredTasks: ["stickers:print", "inventory:view"],
          },
        ],
      },
      {
        id: "hr",
        label: "Human Resources",
        icon: Users,
        requiredTasks: ["hr:view_employees", "hr:manage_attendance", "hr:approve_leave"],
      },
      {
        id: "reports",
        label: "Reports & Analytics",
        icon: BarChart3,
        requiredTasks: ["reports:view"],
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
        id: "settings",
        label: "Settings",
        icon: Settings,
        requiredTasks: [],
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
];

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

function BrandLogo({
  session,
  size = 28,
}: {
  session: AuthSession;
  size?: number;
}) {
  if (session.logo_url && session.logo_url !== "/zentio-mark.svg") {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={session.logo_url}
        alt=""
        style={{ width: size, height: size }}
        className="shrink-0 rounded-lg border border-slate-200 bg-white object-contain p-0.5 shadow-sm"
      />
    );
  }
  return <BrandMark size={size} className="shrink-0 shadow-sm" />;
}

function BrandHeader({
  compact,
  session,
}: {
  compact: boolean;
  session: AuthSession;
  roleLabel?: string;
}) {
  const businessLabel =
    session.business_name && session.tenantId !== "tenant_demo" ? session.business_name : "Zentio";

  return (
    <div
      className={`flex h-[58px] shrink-0 items-center ${
        compact ? "justify-center px-2" : "gap-2.5 px-4"
      }`}
    >
      <BrandLogo session={session} size={28} />
      {!compact ? (
        <span className="truncate text-[15px] font-bold tracking-[-0.02em] text-slate-900">
          {businessLabel}
        </span>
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
  roleLabel,
  isOnboardingLocked = false,
  onSignOut,
}: Omit<SidebarNavProps, "collapsed" | "onToggleCollapse" | "mobileOpen" | "onMobileClose"> & {
  compact: boolean;
  idPrefix: string;
  roleLabel: string;
}) {
  const reduce = useReducedMotion();
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({
    sales_suite: false,
    purchasing_suite: false,
    inventory_suite: true,
  });

  useEffect(() => {
    for (const g of GROUPS) {
      for (const entry of g.items) {
        if ("children" in entry && entry.children.some((c) => c.id === activeTab)) {
          setExpandedGroups((prev) => (prev[entry.key] ? prev : { ...prev, [entry.key]: true }));
        }
      }
    }
  }, [activeTab]);
  const [openFlyout, setOpenFlyout] = useState<{
    key: string;
    top: number;
    left: number;
  } | null>(null);
  const flyoutCloseTimer = useRef<number | null>(null);

  const cancelFlyoutClose = useCallback(() => {
    if (flyoutCloseTimer.current !== null) {
      window.clearTimeout(flyoutCloseTimer.current);
      flyoutCloseTimer.current = null;
    }
  }, []);

  const scheduleFlyoutClose = useCallback(() => {
    cancelFlyoutClose();
    flyoutCloseTimer.current = window.setTimeout(() => {
      setOpenFlyout(null);
      flyoutCloseTimer.current = null;
    }, 140);
  }, [cancelFlyoutClose]);

  const openSubGroupFlyout = useCallback(
    (key: string, el: HTMLElement) => {
      cancelFlyoutClose();
      const rect = el.getBoundingClientRect();
      setOpenFlyout({ key, top: rect.top, left: rect.right });
    },
    [cancelFlyoutClose]
  );

  useEffect(() => {
    if (!compact) {
      cancelFlyoutClose();
      setOpenFlyout(null);
    }
  }, [compact, cancelFlyoutClose]);

  useEffect(() => {
    return () => cancelFlyoutClose();
  }, [cancelFlyoutClose]);

  const userPerms = Array.isArray(session.permissions) ? session.permissions : null;
  const agentAccess = resolveAgentAccess(session.role, userPerms, isPlatformAdmin);

  const isItemVisible = (it: NavItem): boolean => {
    if (it.platformAdminOnly) return isPlatformAdmin;
    if (it.id === "settings") return !isPlatformAdmin;
    if (it.id === "ai_agents") return agentAccess.canViewHub;
    if (it.id === "rbac") {
      if (session.role === "Admin") return true;
      return userPerms ? it.requiredTasks.some((t) => userPerms.includes(t)) : false;
    }
    if (it.id === "hr") {
      if (session.role === "Manager" || session.role === "Admin") return true;
      return userPerms ? it.requiredTasks.some((t) => userPerms.includes(t)) : false;
    }
    if (it.requiredTasks.length === 0) return true;
    if (userPerms) return it.requiredTasks.some((t) => userPerms.includes(t));
    return true;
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
        className={`group relative flex items-center gap-2.5 rounded-xl transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-600 ${
          isChild && !compact ? "h-8 text-[13px]" : "h-9 text-[13.5px]"
        } ${
          compact ? "mx-auto w-10 justify-center px-0" : "w-full px-2.5"
        } ${
          active
            ? "font-semibold text-slate-900"
            : "font-medium text-slate-600 hover:bg-slate-100/75 hover:text-slate-900"
        }`}
      >
        {active ? (
          <motion.span
            layoutId={`nav-active-${idPrefix}`}
            className="absolute inset-0 rounded-xl bg-[#EEF2FF]/90 ring-1 ring-inset ring-indigo-500/10"
            transition={reduce ? { duration: 0 } : { type: "spring", stiffness: 480, damping: 38 }}
          />
        ) : null}

        <span
          className={`relative flex shrink-0 items-center justify-center transition-colors ${
            active ? "text-[#4F46E5]" : "text-slate-400 group-hover:text-slate-700"
          }`}
        >
          <Icon className={isChild && !compact ? "h-[15px] w-[15px]" : "h-[17px] w-[17px]"} />
          {compact && badge > 0 ? (
            <span className="absolute -right-1.5 -top-1.5 h-2 w-2 rounded-full bg-amber-400 ring-2 ring-white" />
          ) : null}
        </span>

        {!compact ? <span className="relative truncate">{label}</span> : null}

        {!compact && badge > 0 ? (
          <span className="relative ml-auto min-w-[20px] rounded-full bg-amber-500/15 px-1.5 py-0.5 text-center text-[10.5px] font-semibold tabular-nums text-amber-700">
            {badge}
          </span>
        ) : null}
      </button>
    );
  };

  const activeFlyoutGroup: NavSubGroup | null =
    compact && openFlyout
      ? visibleGroups
          .flatMap((g) => g.items)
          .find((it): it is NavSubGroup => "children" in it && it.key === openFlyout.key) ?? null
      : null;

  const workspaceChip = isOnboardingLocked
    ? "PREVIEW"
    : session.tenantId === "tenant_demo"
      ? "DEMO"
      : "CORE ERP";
  const displayName = session.full_name?.trim() || session.username;

  return (
    <>
      <nav aria-label="Primary" className="rail-scroll relative flex-1 overflow-y-auto px-3 pb-3 pt-1">
        <div className="space-y-0.5">
          {isItemVisible(OVERVIEW_ITEM) ? renderNavButton(OVERVIEW_ITEM) : null}
          {isItemVisible(AGENTS_ITEM) ? renderNavButton(AGENTS_ITEM) : null}
        </div>

        {visibleGroups.map((group, gi) => (
          <div key={group.title} className={gi > 0 || isItemVisible(OVERVIEW_ITEM) || isItemVisible(AGENTS_ITEM) ? "mt-4" : ""}>
            {!compact ? (
              <div className="mb-1.5 px-2.5 text-[10.5px] font-semibold uppercase tracking-[0.1em] text-slate-400/85">
                {group.title}
              </div>
            ) : (
              <div className="mx-auto my-2.5 h-px w-5 bg-slate-200/80" />
            )}

            <div className="space-y-0.5">
              {group.items.map((entry) => {
                if (!("children" in entry)) {
                  return renderNavButton(entry);
                }

                const ParentIcon = entry.icon;
                const hasActiveChild = entry.children.some((c) => c.id === activeTab);

                if (compact) {
                  const isFlyoutOpen = openFlyout?.key === entry.key;
                  const hasGroupBadge =
                    pendingApprovalCount > 0 && entry.children.some((c) => c.id === "approvals");

                  return (
                    <button
                      key={entry.key}
                      type="button"
                      onMouseEnter={(e) => openSubGroupFlyout(entry.key, e.currentTarget)}
                      onMouseLeave={scheduleFlyoutClose}
                      onClick={(e) => {
                        if (isFlyoutOpen) {
                          setOpenFlyout(null);
                        } else {
                          openSubGroupFlyout(entry.key, e.currentTarget);
                        }
                      }}
                      title={isFlyoutOpen ? undefined : entry.label}
                      aria-label={entry.label}
                      aria-haspopup="menu"
                      aria-expanded={isFlyoutOpen}
                      className={`group relative mx-auto flex h-9 w-10 items-center justify-center rounded-xl px-0 text-[13.5px] transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-600 ${
                        hasActiveChild
                          ? "font-semibold text-slate-900"
                          : isFlyoutOpen
                            ? "bg-slate-100/90 text-slate-900"
                            : "font-medium text-slate-600 hover:bg-slate-100/75 hover:text-slate-900"
                      }`}
                    >
                      {hasActiveChild ? (
                        <motion.span
                          layoutId={`nav-active-${idPrefix}`}
                          className="absolute inset-0 rounded-xl bg-[#EEF2FF]/90 ring-1 ring-inset ring-indigo-500/10"
                          transition={
                            reduce
                              ? { duration: 0 }
                              : { type: "spring", stiffness: 480, damping: 38 }
                          }
                        />
                      ) : null}

                      <span
                        className={`relative flex shrink-0 items-center justify-center transition-colors ${
                          hasActiveChild
                            ? "text-[#4F46E5]"
                            : isFlyoutOpen
                              ? "text-slate-700"
                              : "text-slate-400 group-hover:text-slate-700"
                        }`}
                      >
                        <ParentIcon className="h-[17px] w-[17px]" />
                        {hasGroupBadge ? (
                          <span className="absolute -right-1.5 -top-1.5 h-2 w-2 rounded-full bg-amber-400 ring-2 ring-white" />
                        ) : null}
                      </span>
                    </button>
                  );
                }

                const isOpen = expandedGroups[entry.key] ?? true;

                return (
                  <div key={entry.key}>
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedGroups((prev) => ({
                          ...prev,
                          [entry.key]: !(prev[entry.key] ?? true),
                        }))
                      }
                      aria-expanded={isOpen}
                      className={`group flex h-9 w-full items-center gap-2.5 rounded-xl px-2.5 text-[13.5px] transition-colors hover:bg-slate-100/75 ${
                        hasActiveChild
                          ? "font-semibold text-slate-900"
                          : "font-medium text-slate-600 hover:text-slate-900"
                      }`}
                    >
                      <span
                        className={`flex shrink-0 items-center justify-center transition-colors ${
                          hasActiveChild ? "text-[#4F46E5]" : "text-slate-400 group-hover:text-slate-700"
                        }`}
                      >
                        <ParentIcon className="h-[17px] w-[17px]" />
                      </span>
                      <span className="truncate">{entry.label}</span>
                      {!isOpen && pendingApprovalCount > 0 && entry.children.some((c) => c.id === "approvals") ? (
                        <span className="ml-auto mr-1 min-w-[20px] rounded-full bg-amber-500/15 px-1.5 py-0.5 text-center text-[10.5px] font-semibold tabular-nums text-amber-700">
                          {pendingApprovalCount}
                        </span>
                      ) : null}
                      <ChevronDown
                        className={`ml-auto h-3.5 w-3.5 text-slate-400 transition-transform duration-200 ${
                          isOpen ? "rotate-0" : "-rotate-90"
                        }`}
                      />
                    </button>

                    <AnimatePresence initial={false}>
                      {isOpen && (
                        <motion.div
                          initial={{ height: 0, opacity: 0 }}
                          animate={{ height: "auto", opacity: 1 }}
                          exit={{ height: 0, opacity: 0 }}
                          transition={{ duration: reduce ? 0 : 0.18, ease: "easeInOut" }}
                          className="overflow-hidden"
                        >
                          <div className="ml-[18px] mt-0.5 space-y-0.5 border-l border-slate-200/80 pl-2.5">
                            {entry.children.map((child) => renderNavButton(child, true))}
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      {/* Compact-mode floating flyout popover for subgroup children */}
      <AnimatePresence>
        {compact && openFlyout && activeFlyoutGroup ? (
          <div
            key={activeFlyoutGroup.key}
            style={{ top: openFlyout.top, left: openFlyout.left }}
            onMouseEnter={cancelFlyoutClose}
            onMouseLeave={scheduleFlyoutClose}
            className="fixed z-50 pl-2.5"
          >
            <motion.div
              role="menu"
              aria-label={activeFlyoutGroup.label}
              initial={{ opacity: 0, x: -6, scale: 0.97 }}
              animate={{ opacity: 1, x: 0, scale: 1 }}
              exit={{ opacity: 0, x: -4, scale: 0.97 }}
              transition={{ duration: reduce ? 0 : 0.14, ease: "easeOut" }}
              className="w-52 rounded-xl border border-slate-200/90 bg-white/95 p-1.5 shadow-[0_12px_32px_rgba(15,23,42,0.12)] backdrop-blur-xl"
            >
              <div className="px-2.5 py-1.5 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-slate-400">
                {activeFlyoutGroup.label}
              </div>
              <div className="space-y-0.5">
                {activeFlyoutGroup.children.map((child) => {
                  const ChildIcon = child.icon;
                  const childActive = child.id === activeTab;
                  const childBadge =
                    child.id === "approvals" && pendingApprovalCount > 0
                      ? pendingApprovalCount
                      : 0;

                  return (
                    <button
                      key={child.id}
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        onTabChange(child.id);
                        setOpenFlyout(null);
                      }}
                      className={`flex h-8 w-full items-center gap-2.5 rounded-xl px-2.5 text-[13px] transition-colors ${
                        childActive
                          ? "bg-[#EEF2FF]/90 font-semibold text-slate-900"
                          : "font-medium text-slate-600 hover:bg-slate-100/80 hover:text-slate-900"
                      }`}
                    >
                      <ChildIcon
                        className={`h-[15px] w-[15px] shrink-0 ${
                          childActive ? "text-[#4F46E5]" : "text-slate-400"
                        }`}
                      />
                      <span className="truncate">{child.label}</span>
                      {childBadge > 0 ? (
                        <span className="ml-auto min-w-[20px] rounded-full bg-amber-500/15 px-1.5 py-0.5 text-center text-[10.5px] font-semibold tabular-nums text-amber-700">
                          {childBadge}
                        </span>
                      ) : null}
                    </button>
                  );
                })}
              </div>
            </motion.div>
          </div>
        ) : null}
      </AnimatePresence>

      {/* Pinned Bottom Dock */}
      {compact ? (
        <div className="flex shrink-0 flex-col items-center gap-1.5 border-t border-slate-100 px-2 py-2.5">
          {isItemVisible(TRACES_ITEM) ? renderNavButton(TRACES_ITEM) : null}
          <span
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#4F46E5] to-indigo-500 text-[11px] font-bold uppercase text-white ring-2 ring-indigo-100/90"
            title={`${displayName} · ${roleLabel}`}
          >
            {displayName.charAt(0)}
          </span>
          <button
            type="button"
            onClick={onSignOut}
            title="Sign out"
            aria-label="Sign out"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-rose-50 hover:text-rose-600"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      ) : (
        <div className="shrink-0 px-3 pb-3 pt-1">
          {/* Pearlescent Workspace Status Card */}
          <div className="rounded-2xl border border-slate-200/80 bg-gradient-to-br from-white via-indigo-50/40 to-cyan-50/40 p-3 shadow-[0_1px_3px_rgba(15,23,42,0.03)]">
            <div className="flex items-center justify-between">
              <BrandLogo session={session} size={20} />
              <span className="rounded-md border border-slate-200/90 bg-white/90 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-[0.07em] text-slate-500">
                {workspaceChip}
              </span>
            </div>

            <div className="mt-2.5 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="truncate text-[13px] font-semibold leading-tight text-slate-900">
                  {displayName}
                </div>
                <div className="mt-0.5 truncate text-[11px] font-medium text-slate-500">
                  {session.full_name?.trim() ? `@${session.username} · ${roleLabel}` : roleLabel}
                </div>
              </div>
              <span
                className={`inline-flex shrink-0 items-center gap-1 rounded-full bg-white/90 px-2 py-0.5 text-[10px] font-semibold ring-1 ${
                  session.online
                    ? "text-emerald-700 ring-emerald-200/80"
                    : "text-slate-500 ring-slate-200/80"
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    session.online ? "bg-emerald-500" : "bg-slate-400"
                  }`}
                />
                {session.online ? "Online" : "Offline"}
              </span>
            </div>

            <div className="mt-2.5 h-[3px] w-full overflow-hidden rounded-full bg-slate-200/70">
              <div
                className={`h-full rounded-full ${
                  isOnboardingLocked
                    ? "w-1/2 bg-amber-400"
                    : "w-full bg-gradient-to-r from-[#4F46E5] via-indigo-400 to-cyan-400 opacity-75"
                }`}
              />
            </div>
          </div>

          {/* Utility Rows */}
          <div className="mt-3 space-y-0.5 border-t border-slate-100 pt-2">
            {isItemVisible(TRACES_ITEM) ? renderNavButton(TRACES_ITEM) : null}
            <button
              type="button"
              onClick={onSignOut}
              className="group flex h-9 w-full items-center gap-2.5 rounded-xl px-2.5 text-[13.5px] font-medium text-slate-600 transition-colors hover:bg-rose-50/80 hover:text-rose-600 focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-600"
            >
              <LogOut className="h-[17px] w-[17px] shrink-0 text-slate-400 transition-colors group-hover:text-rose-500" />
              <span className="truncate">Sign Out</span>
            </button>
          </div>

          {/* Subtle Footer Whisper */}
          <div className="mt-2 px-2.5 text-[10.5px] font-medium text-slate-400/80">
            © 2026 Zentio · Team Neural Drift
          </div>
        </div>
      )}
    </>
  );
}

export function SidebarNav(props: SidebarNavProps) {
  const { collapsed, onToggleCollapse, mobileOpen, onMobileClose, ...rest } = props;
  const reduce = useReducedMotion();
  const roleLabel =
    rest.session.assignedRole ||
    ROLE_DIRECTORY.find((r) => r.role === rest.session.role)?.label ||
    rest.session.role;

  return (
    <>
      {/* Desktop clean light rail */}
      <aside
        className="fixed inset-y-0 left-0 z-40 hidden flex-col border-r border-slate-200/75 bg-white transition-[width] duration-200 lg:flex"
        style={{ width: collapsed ? 72 : 248 }}
      >
        <motion.button
          type="button"
          onClick={onToggleCollapse}
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          whileHover={reduce ? undefined : { scale: 1.08 }}
          whileTap={reduce ? undefined : { scale: 0.94 }}
          className="absolute -right-3 top-[17px] z-50 flex h-6 w-6 items-center justify-center rounded-full border border-slate-200/90 bg-white text-slate-400 shadow-[0_1px_4px_rgba(15,23,42,0.08)] transition-colors hover:border-indigo-200 hover:text-[#4F46E5] focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-600"
        >
          <motion.span
            animate={{ rotate: collapsed ? 180 : 0 }}
            transition={{ duration: 0.22 }}
            className="flex"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
          </motion.span>
        </motion.button>

        <BrandHeader compact={collapsed} session={rest.session} roleLabel={roleLabel} />
        <NavBody compact={collapsed} idPrefix="desktop" roleLabel={roleLabel} {...rest} />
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
            <BrandHeader compact={false} session={rest.session} roleLabel={roleLabel} />
            <button
              type="button"
              onClick={onMobileClose}
              aria-label="Close navigation"
              className="absolute right-3 top-3.5 z-10 rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
            >
              <X className="h-4 w-4" />
            </button>
            <NavBody
              compact={false}
              idPrefix="mobile"
              roleLabel={roleLabel}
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
