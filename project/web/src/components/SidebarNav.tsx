"use client";

/**
 * Zentio ERP - Sidebar v2 (dark rail, colourful accents, photo banners)
 *
 * npm i framer-motion
 *
 * Same props and behaviour as before (collapse, mobile drawer, approvals badge,
 * sign out). Changes: collapse handle moved to the TOP edge of the rail,
 * grouped menu with a colour per page, photo banners (Unsplash, with gradient
 * fallbacks), and a small "Developed by" credit at the bottom.
 */

import React, { useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import {
  Activity,
  Boxes,
  Building2,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  LayoutDashboard,
  LogOut,
  ShieldCheck,
  ShoppingCart,
  Sparkles,
  X,
} from "lucide-react";
import { AuthSession, ROLE_DIRECTORY, TabId } from "@/types/erp";
import { BrandMark } from "@/components/BrandMark";

type NavItem = {
  id: TabId;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  tile: string; // inactive icon tile colours
  grad: string; // active highlight gradient
  requiredTasks: string[];
  platformAdminOnly?: boolean;
};

const GROUPS: Array<{ title: string; items: NavItem[] }> = [
  {
    title: "Operations",
    items: [
      { id: "dashboard", label: "Overview", icon: LayoutDashboard, tile: "bg-indigo-500/15 text-indigo-300", grad: "from-indigo-600 to-violet-500", requiredTasks: ["dashboard:view"] },
      { id: "pos", label: "POS Checkout", icon: ShoppingCart, tile: "bg-emerald-500/15 text-emerald-300", grad: "from-emerald-600 to-teal-500", requiredTasks: ["pos:checkout", "pos:void_sale", "pos:view_sales", "pos:agent"] },
      { id: "inventory", label: "Stock & GRN", icon: Boxes, tile: "bg-sky-500/15 text-sky-300", grad: "from-sky-600 to-blue-500", requiredTasks: ["inventory:view", "inventory:grn_receive", "inventory:adjust_stock"] },
    ],
  },
  {
    title: "Control",
    items: [
      { id: "approvals", label: "Approvals & POs", icon: CheckSquare, tile: "bg-amber-500/15 text-amber-300", grad: "from-amber-500 to-orange-500", requiredTasks: ["po:view", "po:create", "po:approve"] },
      { id: "traces", label: "Agent Traces", icon: Activity, tile: "bg-fuchsia-500/15 text-fuchsia-300", grad: "from-violet-600 to-fuchsia-500", requiredTasks: ["traces:view"] },
      { id: "rbac", label: "Role & Access", icon: ShieldCheck, tile: "bg-rose-500/15 text-rose-300", grad: "from-rose-600 to-pink-500", requiredTasks: ["rbac:manage_roles", "rbac:manage_users"] },
      {
        id: "saas_tenants",
        label: "SaaS Tenants",
        icon: Building2,
        tile: "bg-cyan-500/15 text-cyan-300",
        grad: "from-cyan-600 to-indigo-600",
        requiredTasks: [],
        platformAdminOnly: true,
      },
    ],
  },
];

const TEAM_NAME = "Team Neural Drift";

const u = (id: string) => `https://images.unsplash.com/${id}?auto=format&fit=crop&w=700&q=60`;
const BRAND_IMAGES = [u("photo-1586528116311-ad8dd3c8310d"), u("photo-1553413077-190dd305871c")];
const AI_IMAGES = [u("photo-1551288049-bebda4e38f71")];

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

/** Photo that falls back to nothing (the gradient behind it shows) if it fails. */
function Photo({ srcs, className }: { srcs: string[]; className?: string }) {
  const [i, setI] = useState(0);
  if (i >= srcs.length) return null;
  return (
    <img
      src={srcs[i]}
      alt=""
      aria-hidden
      loading="lazy"
      onError={() => setI((n) => n + 1)}
      className={className}
    />
  );
}

/** Brand area: warehouse photo, indigo tint, logo on top. */
function BrandBanner({ compact, children }: { compact: boolean; children?: React.ReactNode }) {
  return (
    <div className={`relative flex h-16 shrink-0 items-center overflow-hidden border-b border-white/10 px-3 ${compact ? "justify-center" : "gap-2.5"}`}>
      <div aria-hidden className="absolute inset-0 bg-gradient-to-br from-indigo-900 via-slate-900 to-slate-950" />
      <Photo srcs={BRAND_IMAGES} className="absolute inset-0 h-full w-full object-cover opacity-30 mix-blend-luminosity" />
      <div aria-hidden className="absolute inset-0 bg-gradient-to-r from-indigo-950/90 via-indigo-950/60 to-transparent" />
      <div aria-hidden className="absolute -left-8 -top-10 h-28 w-28 rounded-full bg-indigo-500/30 blur-2xl" />
      <div className="relative flex min-w-0 items-center gap-2.5">{children}</div>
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
  const roleLabel =
    session.assignedRole ||
    ROLE_DIRECTORY.find((r) => r.role === session.role)?.label ||
    session.role;
  const userPerms = session.permissions && session.permissions.length > 0 ? session.permissions : null;
  const visibleGroups = GROUPS.map((g) => ({
    ...g,
    items: g.items.filter((it) => {
      if (it.platformAdminOnly) return isPlatformAdmin;
      if (userPerms) return it.requiredTasks.some((t) => userPerms.includes(t));
      return it.id !== "rbac" || session.role === "Admin";
    }),
  })).filter((g) => g.items.length > 0);
  let order = 0;
  return (
    <>
      <nav aria-label="Primary" className="rail-scroll relative flex-1 overflow-y-auto px-2.5 py-4">
        {visibleGroups.map((group, gi) => (
          <div key={group.title} className={gi > 0 ? "mt-5" : ""}>
            {!compact ? (
              <div className="mb-1.5 flex items-center gap-2 px-3 text-[11px] font-medium text-slate-500">
                {group.title}
                <span className="h-px flex-1 bg-white/5" />
              </div>
            ) : gi > 0 ? (
              <div className="mx-auto mb-3 h-px w-6 bg-slate-700/70" />
            ) : null}
            <div className="space-y-1">
              {group.items.map(({ id, label, icon: Icon, tile, grad }) => {
                const active = id === activeTab;
                const badge =
                  id === "approvals" && pendingApprovalCount > 0
                    ? pendingApprovalCount
                    : id === "saas_tenants" && pendingSaasCount > 0
                      ? pendingSaasCount
                      : 0;
                const delay = 0.05 + order++ * 0.05;
                return (
                  <motion.div
                    key={id}
                    initial={reduce ? false : { opacity: 0, x: -12 }}
                    animate={{ opacity: 1, x: 0 }}
                    transition={{ delay, duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
                  >
                    <button
                      type="button"
                      onClick={() => onTabChange(id)}
                      title={compact ? label : undefined}
                      aria-current={active ? "page" : undefined}
                      className={`group relative flex w-full items-center gap-3 rounded-xl py-2 text-sm font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-400 ${
                        compact ? "justify-center px-0" : "px-2.5"
                      } ${active ? "text-white" : "text-slate-300 hover:bg-white/5 hover:text-white"}`}
                    >
                      {active ? (
                        <motion.span
                          layoutId={`nav-active-${idPrefix}`}
                          className={`absolute inset-0 overflow-hidden rounded-xl bg-gradient-to-r ${grad} shadow-lg shadow-black/30 ring-1 ring-white/20`}
                          transition={{ type: "spring", stiffness: 450, damping: 36 }}
                        >
                          {!reduce && (
                            <motion.span
                              aria-hidden
                              className="absolute inset-y-0 w-1/3 bg-gradient-to-r from-transparent via-white/25 to-transparent"
                              animate={{ x: ["-120%", "420%"] }}
                              transition={{ duration: 2.2, repeat: Infinity, repeatDelay: 4, ease: "easeInOut" }}
                            />
                          )}
                        </motion.span>
                      ) : null}

                      <span
                        className={`relative flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition ${
                          active ? "bg-white/20 text-white" : `${tile} group-hover:brightness-125`
                        }`}
                      >
                        <Icon className="h-[18px] w-[18px] transition-transform duration-200 group-hover:scale-110" />
                        {compact && badge > 0 ? (
                          <span className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full bg-amber-400 ring-2 ring-slate-900" />
                        ) : null}
                      </span>

                      {!compact ? <span className="relative truncate">{label}</span> : null}

                      {!compact && badge > 0 ? (
                        <span className="relative ml-auto">
                          <span className="absolute inset-0 animate-ping rounded-full bg-amber-400/50" />
                          <span className="relative block rounded-full bg-amber-400 px-2 py-0.5 text-[11px] font-bold tabular-nums text-slate-900">
                            {badge}
                          </span>
                        </span>
                      ) : !compact && active ? (
                        <ChevronRight className="relative ml-auto h-4 w-4 text-white/80" />
                      ) : null}
                    </button>
                  </motion.div>
                );
              })}
            </div>
          </div>
        ))}

        {!compact ? (
          <motion.div
            initial={reduce ? false : { opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.5, duration: 0.45 }}
            className="relative mt-6 overflow-hidden rounded-2xl border border-white/10"
          >
            <div aria-hidden className="absolute inset-0 bg-gradient-to-br from-violet-700 via-indigo-800 to-slate-900" />
            <Photo srcs={AI_IMAGES} className="absolute inset-0 h-full w-full object-cover opacity-25 mix-blend-luminosity" />
            <div aria-hidden className="absolute inset-0 bg-gradient-to-t from-slate-950/80 to-transparent" />
            <div className="relative p-3.5">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/15 text-white ring-1 ring-white/20">
                <motion.span
                  animate={reduce ? undefined : { rotate: [0, 14, -8, 0], scale: [1, 1.12, 1] }}
                  transition={{ duration: 3.2, repeat: Infinity, repeatDelay: 2.5 }}
                  className="flex"
                >
                  <Sparkles className="h-4 w-4" />
                </motion.span>
              </span>
              <div className="mt-2.5 text-[13px] font-semibold text-white">Ask the AI Copilot</div>
              <p className="mt-1 text-[11px] leading-relaxed text-indigo-100/80">
                Check stock, draft purchase orders or explain a GRN. Press{" "}
                <kbd className="rounded bg-white/15 px-1 py-0.5 font-mono text-[10px] text-white">Ctrl K</kbd> anywhere.
              </p>
            </div>
          </motion.div>
        ) : null}
      </nav>

      <div className="border-t border-white/10 p-3">
        <div className={`flex items-center gap-2.5 rounded-xl ${compact ? "justify-center" : "bg-white/[0.04] p-2"}`}>
          <span className="relative shrink-0" title={compact ? `${session.username} · ${roleLabel}` : undefined}>
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-gradient-to-br from-indigo-500 to-violet-500 text-sm font-bold uppercase text-white ring-2 ring-white/10">
              {session.username.charAt(0)}
            </span>
            <span className="absolute -bottom-0.5 -right-0.5 flex h-3 w-3">
              <span className="absolute h-full w-full animate-ping rounded-full bg-emerald-400/60" />
              <span className="relative h-3 w-3 rounded-full bg-emerald-400 ring-2 ring-slate-900" />
            </span>
          </span>
          {!compact ? (
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-semibold text-white">{session.username}</div>
              <div className="mt-0.5 flex flex-wrap items-center gap-1">
                <span className="inline-block rounded-full bg-indigo-500/20 px-2 py-0.5 text-[10px] font-semibold text-indigo-200 ring-1 ring-indigo-400/30">
                  {roleLabel}
                </span>
                {isOnboardingLocked ? (
                  <span className="inline-block rounded-full bg-amber-500/25 px-2 py-0.5 text-[10px] font-bold text-amber-200 ring-1 ring-amber-400/40">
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
          className={`mt-2 flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium text-slate-300 transition hover:bg-rose-500/15 hover:text-rose-200 ${
            compact ? "justify-center px-0" : ""
          }`}
        >
          <LogOut className="h-4 w-4 shrink-0" />
          {!compact ? "Sign Out" : null}
        </button>
      </div>

      {/* developer credit (small and quiet) */}
      <div
        className={`border-t border-white/5 px-3 py-2.5 text-slate-500 ${compact ? "text-center" : ""}`}
        title={compact ? `Developed by ${TEAM_NAME}` : undefined}
      >
        {compact ? (
          <span className="text-[10px] font-medium">ND</span>
        ) : (
          <>
            <div className="text-[10px] leading-tight">Developed by</div>
            <div className="text-[11px] font-medium leading-tight text-slate-400">{TEAM_NAME}</div>
          </>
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
      {/* Desktop rail */}
      <aside
        className="fixed inset-y-0 left-0 z-40 hidden flex-col bg-rail transition-[width] duration-200 lg:flex"
        style={{ width: collapsed ? 68 : 240 }}
      >
        {/* collapse handle on the top edge */}
        <motion.button
          type="button"
          onClick={onToggleCollapse}
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          whileHover={reduce ? undefined : { scale: 1.12 }}
          whileTap={reduce ? undefined : { scale: 0.92 }}
          className="absolute -right-3 top-5 z-50 flex h-6 w-6 items-center justify-center rounded-full border border-white/20 bg-slate-800 text-slate-200 shadow-lg transition-colors hover:border-indigo-400 hover:bg-indigo-600 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-400"
        >
          <motion.span animate={{ rotate: collapsed ? 180 : 0 }} transition={{ duration: 0.25 }} className="flex">
            <ChevronLeft className="h-3.5 w-3.5" />
          </motion.span>
        </motion.button>

        <BrandBanner compact={collapsed}>
          {rest.session.logo_url && rest.session.logo_url !== "/zentio-mark.svg" ? (
            <img
              src={rest.session.logo_url}
              alt=""
              className="h-8 w-8 shrink-0 rounded-lg bg-white object-contain p-0.5"
            />
          ) : (
            <BrandMark size={32} />
          )}
          {!collapsed ? (
            <div className="min-w-0">
              <div className="truncate text-[15px] font-bold tracking-tight text-white">
                {rest.session.business_name && rest.session.tenantId !== "tenant_demo"
                  ? rest.session.business_name
                  : "Zentio ERP"}
              </div>
              <div className="truncate text-[11px] text-indigo-200/80">AI-native workspace</div>
            </div>
          ) : null}
        </BrandBanner>
        <NavBody compact={collapsed} idPrefix="desktop" {...rest} />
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
          <aside className="absolute inset-y-0 left-0 flex w-[264px] flex-col overflow-hidden bg-rail shadow-float">
            <BrandBanner compact={false}>
              <BrandMark size={32} />
              <span className="text-[15px] font-bold text-white">Zentio ERP</span>
            </BrandBanner>
            <button
              type="button"
              onClick={onMobileClose}
              aria-label="Close navigation"
              className="absolute right-2 top-4 z-10 rounded-md p-1.5 text-slate-300 hover:bg-white/10"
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