"use client";

import React, { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
  ArrowLeftRight,
  Bot,
  Boxes,
  Building2,
  CheckSquare,
  CloudOff,
  FileBarChart2,
  FileCheck2,
  FileSpreadsheet,
  FileText,
  LayoutDashboard,
  Lock,
  Menu,
  PackageCheck,
  Printer,
  Receipt,
  RotateCcw,
  Server,
  Settings,
  ShieldCheck,
  ShoppingCart,
  Sparkles,
  Tags,
  Truck,
  Users,
  Warehouse,
} from "lucide-react";
import { ERPItem, HealthPayload, LlmMeta, ROLE_DIRECTORY, Role, TabId } from "@/types/erp";
import { TAB_TITLES } from "@/lib/telemetry";
import { UniversalSearchBar } from "@/components/UniversalSearchBar";
import { resolveAgentAccess } from "@/components/agents/botPersonas";

interface TopHeaderProps {
  activeTab: TabId;
  tenantId: string;
  token?: string | null;
  items?: ERPItem[];
  permissions?: string[];
  isPlatformAdmin?: boolean;
  workspaceName?: string;
  health: HealthPayload | null;
  lastLlm: LlmMeta | null;
  activeRole: Role;
  canSwitchRole: boolean;
  onSwitchRole: (role: Role) => void;
  roleSwitching: boolean;
  isOnline: boolean;
  isOnboardingLocked?: boolean;
  copilotOpen: boolean;
  onToggleCopilot: () => void;
  onOpenAiAgents?: () => void;
  onOpenTab?: (tab: TabId) => void;
  onAskSupport?: (prompt: string) => void;
  onOpenMobileNav: () => void;
}

const ASK_EXAMPLES = [
  "Watch W1: POS Agent → DB Agent → HITL Gate",
  "Compare Multi-Agent vs Single-Agent live",
  "Inspect real AgentMessage[] handoffs",
  "Test SQLGlot AST guard in DB Agent Studio",
];

const TAB_ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  dashboard: LayoutDashboard,
  pos: ShoppingCart,
  sales_customers: Users,
  sales_quotations: FileText,
  sales_orders: FileCheck2,
  sales_invoices: Receipt,
  sales_returns: RotateCcw,
  approvals: CheckSquare,
  purchasing_grn: PackageCheck,
  purchasing_suppliers: Truck,
  purchasing_bills: FileSpreadsheet,
  purchasing_returns: RotateCcw,
  inventory: Boxes,
  inv_movements: ArrowLeftRight,
  inv_warehouses: Warehouse,
  inv_categories: Tags,
  hr: Users,
  stickers: Printer,
  reports: FileBarChart2,
  ai_agents: Bot,
  traces: Server,
  rbac: ShieldCheck,
  settings: Settings,
  saas_tenants: Building2,
};

export function TopHeader({
  activeTab,
  token = null,
  items = [],
  permissions,
  isPlatformAdmin = false,
  workspaceName,
  activeRole,
  isOnline,
  isOnboardingLocked = false,
  copilotOpen,
  onToggleCopilot,
  onOpenAiAgents,
  onOpenTab,
  onAskSupport,
  onOpenMobileNav,
}: TopHeaderProps) {
  const reduce = useReducedMotion();
  const agentAccess = resolveAgentAccess(activeRole, permissions, isPlatformAdmin);
  const meta = TAB_TITLES[activeTab] || TAB_TITLES.dashboard;
  const PageIcon = TAB_ICONS[String(activeTab)] ?? LayoutDashboard;
  const roleLabel = ROLE_DIRECTORY.find((r) => r.role === activeRole)?.label ?? String(activeRole);
  const initial = roleLabel.charAt(0).toUpperCase();

  // Width-aware layout breakpoints
  const headerRef = useRef<HTMLElement>(null);
  const [w, setW] = useState(1280);
  useEffect(() => {
    const el = headerRef.current;
    if (!el) return;
    setW(el.getBoundingClientRect().width);
    const ro = new ResizeObserver(([e]) => setW(e.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const wide = w >= 1140;
  const mid = w >= 860;

  // Rotating Ask-AI prompt placeholder
  const [exIdx, setExIdx] = useState(0);
  useEffect(() => {
    if (!wide || reduce) return;
    const t = setInterval(() => setExIdx((i) => (i + 1) % ASK_EXAMPLES.length), 3600);
    return () => clearInterval(t);
  }, [wide, reduce]);

  const rolePill = (
    <>
      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-[#4F46E5] to-violet-600 text-[11px] font-bold text-white">
        {initial}
      </span>
      {mid ? <span className="whitespace-nowrap text-xs font-semibold text-slate-800">{roleLabel}</span> : null}
    </>
  );

  return (
    <header
      ref={headerRef}
      className="sticky top-0 z-30 flex h-16 items-center gap-3 border-b border-slate-200/80 bg-white/85 px-4 backdrop-blur-xl sm:px-6"
    >
      {/* Left: Mobile drawer trigger + crisp page identity */}
      <button
        type="button"
        onClick={onOpenMobileNav}
        aria-label="Open navigation"
        className="shrink-0 rounded-xl p-2 text-slate-600 transition hover:bg-slate-100 lg:hidden"
      >
        <Menu className="h-5 w-5" />
      </button>

      <div className="flex min-w-[160px] shrink items-center gap-3">
        <span className="hidden h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-[#4F46E5] ring-1 ring-indigo-100 sm:flex">
          <PageIcon className="h-[18px] w-[18px]" />
        </span>
        <div className="min-w-0">
          <div className="relative h-6 overflow-hidden">
            <AnimatePresence mode="wait" initial={false}>
              <motion.h1
                key={activeTab}
                initial={reduce ? false : { opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={reduce ? undefined : { opacity: 0, y: -10 }}
                transition={{ duration: 0.18 }}
                className="truncate whitespace-nowrap text-[16px] font-bold leading-6 tracking-tight text-slate-900"
              >
                {meta.title}
              </motion.h1>
            </AnimatePresence>
          </div>
          {mid ? (
            <p className="truncate text-[11.5px] text-slate-500">{meta.subtitle}</p>
          ) : null}
        </div>
      </div>

      {/* Center: Universal AI & ERP Search Bar */}
      {wide ? (
        <UniversalSearchBar
          token={token}
          isOnline={isOnline}
          items={items}
          role={activeRole}
          permissions={permissions}
          isPlatformAdmin={isPlatformAdmin}
          onSelectTab={(tab) => (onOpenTab ? onOpenTab(tab) : onOpenAiAgents?.())}
          onAskSupport={onAskSupport}
        />
      ) : null}

      {/* Right: Workspace pill, Role switcher, AI Copilot button */}
      <div className={`flex shrink-0 items-center gap-2 ${wide ? "" : "ml-auto"}`}>
        {!isOnline ? (
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-800 ring-1 ring-amber-200">
            <CloudOff className="h-3 w-3" /> Offline Preview
          </span>
        ) : null}

        {isOnboardingLocked ? (
          <span
            title="Preview Mode: Actions remain read-only until your business workspace is approved."
            className="hidden h-9 items-center gap-1.5 rounded-xl bg-amber-50 px-3 text-xs font-semibold text-amber-800 ring-1 ring-amber-200 md:inline-flex"
          >
            <Lock className="h-3.5 w-3.5 text-amber-600" />
            Preview Mode
          </span>
        ) : null}

        {mid ? (
          <span className="hidden h-9 items-center gap-1.5 rounded-xl border border-slate-200/80 bg-slate-50/75 px-3 text-xs font-semibold text-slate-700 sm:inline-flex">
            <Building2 className="h-3.5 w-3.5 text-slate-400" />
            <span className="max-w-[160px] truncate">{workspaceName || "Zentio Workspace"}</span>
          </span>
        ) : null}

        <span
          title={`Current Role: ${roleLabel}`}
          className="hidden h-9 items-center gap-2 rounded-xl border border-slate-200/90 bg-white pl-1.5 pr-3 shadow-sm sm:inline-flex"
        >
          {rolePill}
        </span>

        {agentAccess.canViewHub ? (
          <motion.button
            type="button"
            onClick={() => (onOpenAiAgents ? onOpenAiAgents() : onToggleCopilot())}
            aria-pressed={activeTab === "ai_agents"}
            aria-label="AI Agents Hub"
            title="Open AI Store Team Hub"
            whileTap={reduce ? undefined : { scale: 0.97 }}
            className={`inline-flex h-9 shrink-0 items-center gap-2 whitespace-nowrap rounded-xl px-3.5 text-sm font-semibold transition ${
              activeTab === "ai_agents"
                ? "bg-indigo-50 text-[#4F46E5] ring-1 ring-indigo-200"
                : "bg-[#4F46E5] text-white shadow-[0_8px_20px_-6px_rgba(79,70,229,0.65)] hover:bg-indigo-700"
            }`}
          >
            <Bot className="h-4 w-4 shrink-0" />
            {mid ? <span>AI Agents</span> : null}
          </motion.button>
        ) : agentAccess.canUseSage ? (
          <motion.button
            type="button"
            onClick={onToggleCopilot}
            aria-pressed={copilotOpen}
            aria-label="Ask Sage Support Bot"
            title="Ask Sage · Support Bot"
            whileTap={reduce ? undefined : { scale: 0.97 }}
            className={`inline-flex h-9 shrink-0 items-center gap-2 whitespace-nowrap rounded-xl px-3.5 text-sm font-semibold transition ${
              copilotOpen
                ? "bg-amber-50 text-amber-800 ring-1 ring-amber-200"
                : "bg-[#4F46E5] text-white shadow-[0_8px_20px_-6px_rgba(79,70,229,0.65)] hover:bg-indigo-700"
            }`}
          >
            <Sparkles className="h-4 w-4 shrink-0" />
            {mid ? <span>Ask Sage</span> : null}
          </motion.button>
        ) : null}
      </div>
    </header>
  );
}
