"use client";

import React, { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
  Boxes,
  Building2,
  CheckSquare,
  ChevronDown,
  CloudOff,
  LayoutDashboard,
  Lock,
  Menu,
  Server,
  ShieldCheck,
  ShoppingCart,
  Sparkles,
} from "lucide-react";
import { HealthPayload, LlmMeta, ROLE_DIRECTORY, Role, TabId } from "@/types/erp";
import { TAB_TITLES } from "@/lib/telemetry";

interface TopHeaderProps {
  activeTab: TabId;
  tenantId: string;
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
  onOpenMobileNav: () => void;
}

const ASK_EXAMPLES = [
  "Which items are running low on stock?",
  "Show today's sales summary",
  "Which purchase orders need approval?",
  "Explain a GRN tolerance warning",
];

const TAB_ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  dashboard: LayoutDashboard,
  pos: ShoppingCart,
  inventory: Boxes,
  approvals: CheckSquare,
  traces: Server,
  rbac: ShieldCheck,
  saas_tenants: Building2,
};

export function TopHeader({
  activeTab,
  workspaceName,
  activeRole,
  canSwitchRole,
  onSwitchRole,
  roleSwitching,
  isOnline,
  isOnboardingLocked = false,
  copilotOpen,
  onToggleCopilot,
  onOpenMobileNav,
}: TopHeaderProps) {
  const reduce = useReducedMotion();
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

      {/* Center: Spotlight Ask-AI bar */}
      {wide ? (
        <button
          type="button"
          onClick={onToggleCopilot}
          aria-pressed={copilotOpen}
          title="Toggle AI Copilot (Ctrl+K)"
          style={{ maxWidth: 420 }}
          className="group mx-auto flex h-10 min-w-0 flex-1 basis-0 items-center gap-2.5 rounded-xl border border-slate-200/90 bg-slate-50/75 px-3.5 text-left transition hover:border-indigo-300 hover:bg-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-600"
        >
          <Sparkles className="h-4 w-4 shrink-0 text-[#4F46E5] transition-transform duration-300 group-hover:rotate-12" />
          <span className="relative h-5 min-w-0 flex-1 overflow-hidden text-sm text-slate-400">
            <AnimatePresence mode="wait" initial={false}>
              <motion.span
                key={exIdx}
                initial={reduce ? false : { opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={reduce ? undefined : { opacity: 0, y: -10 }}
                transition={{ duration: 0.22 }}
                className="absolute inset-0 truncate leading-5"
              >
                Ask AI: {ASK_EXAMPLES[exIdx]}
              </motion.span>
            </AnimatePresence>
          </span>
          <kbd className="shrink-0 rounded-md border border-slate-200 bg-white px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-500">
            Ctrl K
          </kbd>
        </button>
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

        {canSwitchRole ? (
          <label
            title={`Active Role: ${roleLabel}`}
            className="relative hidden h-9 cursor-pointer items-center gap-2 rounded-xl border border-slate-200/90 bg-white pl-1.5 pr-2.5 shadow-sm transition focus-within:border-[#4F46E5] focus-within:ring-4 focus-within:ring-indigo-500/10 hover:bg-slate-50 sm:inline-flex"
          >
            {rolePill}
            <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-400" />
            <select
              value={activeRole}
              disabled={roleSwitching}
              onChange={(e) => onSwitchRole(e.target.value as Role)}
              aria-label="Quick role switcher"
              className="absolute inset-0 h-full w-full cursor-pointer opacity-0 disabled:cursor-wait"
            >
              {ROLE_DIRECTORY.map((r) => (
                <option key={r.role} value={r.role}>
                  {r.label}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <span className="hidden h-9 items-center gap-2 rounded-xl border border-slate-200/90 bg-white pl-1.5 pr-3 shadow-sm sm:inline-flex">
            {rolePill}
          </span>
        )}

        <motion.button
          type="button"
          onClick={onToggleCopilot}
          aria-pressed={copilotOpen}
          aria-label="AI Copilot"
          title="Toggle AI Copilot (Ctrl+K)"
          whileTap={reduce ? undefined : { scale: 0.97 }}
          className={`inline-flex h-9 shrink-0 items-center gap-2 whitespace-nowrap rounded-xl px-3.5 text-sm font-semibold transition ${
            copilotOpen
              ? "bg-indigo-50 text-[#4F46E5] ring-1 ring-indigo-200"
              : "bg-[#4F46E5] text-white shadow-[0_8px_20px_-6px_rgba(79,70,229,0.65)] hover:bg-indigo-700"
          }`}
        >
          <Sparkles className="h-4 w-4 shrink-0" />
          {mid ? <span>AI Copilot</span> : null}
          {!copilotOpen && wide ? (
            <kbd className="rounded bg-white/20 px-1.5 py-0.5 font-mono text-[10px]">Ctrl K</kbd>
          ) : null}
        </motion.button>
      </div>
    </header>
  );
}
