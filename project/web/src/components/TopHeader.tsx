"use client";

/**
 * Zentio ERP - Top Header v4 (matches the new sidebar)
 *
 * npm i framer-motion
 *
 * Same props and behaviour as the original header. It now follows the sidebar:
 * - Same page icons, groups (Operations / Control) and per-page colours.
 * - The accent line, background wash and page tile change colour with the tab.
 * - Ask-AI bar with rotating questions, tenant + status segmented bar with a
 *   live heartbeat, role pill and AI Copilot button.
 * - Width-aware (measures itself): wide >= 1180px, medium >= 900px, narrow below.
 */

import React, { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
  Activity,
  Boxes,
  Building2,
  CheckSquare,
  ChevronDown,
  CloudOff,
  Cpu,
  Database,
  LayoutDashboard,
  Menu,
  ShieldCheck,
  ShoppingCart,
  Sparkles,
  Wifi,
} from "lucide-react";
import { HealthPayload, LlmMeta, ROLE_DIRECTORY, Role, TabId } from "@/types/erp";
import { TAB_TITLES, TONE_DOT, TONE_PILL, describeDb } from "@/lib/telemetry";

interface TopHeaderProps {
  activeTab: TabId;
  tenantId: string;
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

type PageStyle = {
  icon: React.ComponentType<{ className?: string }>;
  group: string;
  sub: string;
  grad: string; // tile gradient (same as the sidebar highlight)
  shadow: string;
  groupText: string;
  wash: string; // soft background tint on the right
  line: string; // accent line base
  sweep: string; // accent line moving highlight
};

const PAGES: Record<string, PageStyle> = {
  dashboard: {
    icon: LayoutDashboard,
    group: "Operations",
    sub: "Live snapshot of your operations",
    grad: "from-indigo-600 to-violet-500",
    shadow: "shadow-indigo-500/40",
    groupText: "text-indigo-600",
    wash: "to-indigo-50/80",
    line: "from-indigo-600/20 via-violet-400/20 to-sky-400/20",
    sweep: "via-indigo-600",
  },
  pos: {
    icon: ShoppingCart,
    group: "Operations",
    sub: "Fast checkout and billing",
    grad: "from-emerald-600 to-teal-500",
    shadow: "shadow-emerald-500/40",
    groupText: "text-emerald-600",
    wash: "to-emerald-50/80",
    line: "from-emerald-600/20 via-teal-400/20 to-sky-400/20",
    sweep: "via-emerald-600",
  },
  inventory: {
    icon: Boxes,
    group: "Operations",
    sub: "Inventory and goods receipts",
    grad: "from-sky-600 to-blue-500",
    shadow: "shadow-sky-500/40",
    groupText: "text-sky-600",
    wash: "to-sky-50/80",
    line: "from-sky-600/20 via-blue-400/20 to-indigo-400/20",
    sweep: "via-sky-600",
  },
  approvals: {
    icon: CheckSquare,
    group: "Control",
    sub: "Review pending orders and requests",
    grad: "from-amber-500 to-orange-500",
    shadow: "shadow-amber-500/40",
    groupText: "text-amber-600",
    wash: "to-amber-50/80",
    line: "from-amber-500/25 via-orange-400/20 to-rose-400/20",
    sweep: "via-amber-500",
  },
  traces: {
    icon: Activity,
    group: "Control",
    sub: "See what the AI agents did",
    grad: "from-violet-600 to-fuchsia-500",
    shadow: "shadow-fuchsia-500/40",
    groupText: "text-fuchsia-600",
    wash: "to-fuchsia-50/80",
    line: "from-violet-600/20 via-fuchsia-400/20 to-pink-400/20",
    sweep: "via-fuchsia-500",
  },
  rbac: {
    icon: ShieldCheck,
    group: "Control",
    sub: "Manage roles, tasks and seat quotas",
    grad: "from-rose-600 to-pink-500",
    shadow: "shadow-rose-500/40",
    groupText: "text-rose-600",
    wash: "to-rose-50/80",
    line: "from-rose-600/20 via-pink-400/20 to-amber-400/20",
    sweep: "via-rose-600",
  },
  saas_tenants: {
    icon: Building2,
    group: "Platform",
    sub: "Approve, suspend or inspect business workspaces",
    grad: "from-cyan-600 to-indigo-600",
    shadow: "shadow-cyan-500/40",
    groupText: "text-cyan-700",
    wash: "to-cyan-50/80",
    line: "from-cyan-600/20 via-indigo-400/20 to-sky-400/20",
    sweep: "via-cyan-600",
  },
};

function Row({
  icon: Icon,
  label,
  children,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex items-start gap-3 px-4 py-3">
      <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600">
        <Icon className="h-4 w-4" />
      </span>
      <div className="min-w-0 flex-1">
        <div className="text-[11px] font-medium text-slate-500">{label}</div>
        <div className="mt-0.5 text-[13px] font-semibold text-slate-900">{children}</div>
      </div>
    </div>
  );
}

export function TopHeader({
  activeTab,
  tenantId,
  health,
  lastLlm,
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
  const db = describeDb(health ? health.database : null);
  const firstSlot = health?.llm?.ordered_chain?.[0];
  const page = PAGES[String(activeTab)] ?? PAGES.dashboard;
  const PageIcon = page.icon;

  let llmText = "Rule engine";
  if (lastLlm && lastLlm.llm_provider !== "rule_fallback") {
    llmText = `${lastLlm.active_key_slot} • ${lastLlm.llm_model}`;
  } else if (lastLlm) {
    llmText = "Rule fallback";
  } else if (firstSlot) {
    llmText = `${firstSlot.slot} • ${firstSlot.model}`;
  }

  const roleLabel = ROLE_DIRECTORY.find((r) => r.role === activeRole)?.label ?? String(activeRole);

  // ── responsive by the header's own width ──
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
  const wide = w >= 1180;
  const mid = w >= 900;

  // ── status dropdown ──
  const [statusOpen, setStatusOpen] = useState(false);
  const statusRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!statusOpen) return;
    const onDown = (e: MouseEvent) => {
      if (statusRef.current && !statusRef.current.contains(e.target as Node)) setStatusOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setStatusOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [statusOpen]);

  // ── rotating ask-AI examples ──
  const [exIdx, setExIdx] = useState(0);
  useEffect(() => {
    if (!wide || reduce) return;
    const t = setInterval(() => setExIdx((i) => (i + 1) % ASK_EXAMPLES.length), 3600);
    return () => clearInterval(t);
  }, [wide, reduce]);

  const dotClass = !isOnline ? "bg-amber-500" : TONE_DOT[db.tone];
  const initial = roleLabel.charAt(0).toUpperCase();

  const rolePill = (
    <>
      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-indigo-500 to-violet-500 text-[11px] font-bold text-white">
        {initial}
      </span>
      {mid ? <span className="whitespace-nowrap text-xs font-semibold text-slate-800">{roleLabel}</span> : null}
    </>
  );

  return (
    <motion.header
      ref={headerRef}
      initial={reduce ? false : { opacity: 0, y: -10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
      className="sticky top-0 z-30 flex h-16 items-center gap-3 border-b border-slate-200 bg-white/90 px-4 backdrop-blur-xl sm:px-6"
    >
      {/* page-coloured background wash, fades between pages */}
      <AnimatePresence initial={false}>
        <motion.div
          key={`wash-${activeTab}`}
          aria-hidden
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.6 }}
          className={`pointer-events-none absolute inset-0 bg-gradient-to-r from-white via-white ${page.wash}`}
        />
      </AnimatePresence>
      {/* dotted corner */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-y-0 right-0 w-72 opacity-50 [background-image:radial-gradient(#cbd5e1_1px,transparent_1px)] [background-size:14px_14px] [mask-image:linear-gradient(to_left,black,transparent)]"
      />
      {/* accent line in the page colour */}
      <AnimatePresence initial={false}>
        <motion.div
          key={`line-${activeTab}`}
          aria-hidden
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.6 }}
          className={`pointer-events-none absolute inset-x-0 bottom-[-1px] h-[2px] overflow-hidden bg-gradient-to-r ${page.line}`}
        >
          {!reduce && (
            <motion.div
              className={`h-full w-1/4 bg-gradient-to-r from-transparent ${page.sweep} to-transparent`}
              animate={{ x: ["-100%", "500%"] }}
              transition={{ duration: 7, repeat: Infinity, ease: "easeInOut" }}
            />
          )}
        </motion.div>
      </AnimatePresence>

      {/* ── left: nav + page identity ── */}
      <button
        type="button"
        onClick={onOpenMobileNav}
        aria-label="Open navigation"
        className="relative shrink-0 rounded-lg p-2 text-slate-600 hover:bg-slate-100 lg:hidden"
      >
        <Menu className="h-5 w-5" />
      </button>

      <div className="relative flex min-w-[150px] shrink items-center gap-3">
        <div className="hidden h-10 w-10 shrink-0 sm:block">
          <AnimatePresence mode="wait" initial={false}>
            <motion.span
              key={activeTab}
              initial={reduce ? false : { opacity: 0, scale: 0.7, rotate: -12 }}
              animate={{ opacity: 1, scale: 1, rotate: 0 }}
              exit={reduce ? undefined : { opacity: 0, scale: 0.7, rotate: 12 }}
              transition={{ type: "spring", stiffness: 420, damping: 24 }}
              className={`flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br ${page.grad} text-white shadow-lg ${page.shadow} ring-1 ring-white/30`}
            >
              <PageIcon className="h-5 w-5" />
            </motion.span>
          </AnimatePresence>
        </div>
        <div className="min-w-0">
          <div className="hidden items-center gap-1.5 whitespace-nowrap text-[11px] sm:flex">
            <span className={`font-semibold ${page.groupText}`}>{page.group}</span>
            {mid ? (
              <>
                <span className="text-slate-300">·</span>
                <AnimatePresence mode="wait" initial={false}>
                  <motion.span
                    key={page.sub}
                    initial={reduce ? false : { opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.2 }}
                    className="truncate text-slate-500"
                  >
                    {page.sub}
                  </motion.span>
                </AnimatePresence>
              </>
            ) : null}
          </div>
          <div className="relative h-6 overflow-hidden">
            <AnimatePresence mode="wait" initial={false}>
              <motion.h1
                key={activeTab}
                initial={reduce ? false : { opacity: 0, y: 14 }}
                animate={{ opacity: 1, y: 0 }}
                exit={reduce ? undefined : { opacity: 0, y: -14 }}
                transition={{ duration: 0.2 }}
                className="truncate whitespace-nowrap text-[17px] font-bold leading-6 tracking-tight text-slate-900"
              >
                {meta.title}
              </motion.h1>
            </AnimatePresence>
          </div>
        </div>
      </div>

      {/* ── centre: ask-AI bar (wide only) ── */}
      {wide ? (
        <button
          type="button"
          onClick={onToggleCopilot}
          aria-pressed={copilotOpen}
          title="Toggle AI Copilot (Ctrl+K / Ctrl+J)"
          style={{ maxWidth: 420 }}
          className="group relative mx-auto min-w-0 flex-1 basis-0 rounded-xl bg-slate-200 p-px text-left transition hover:bg-gradient-to-r hover:from-indigo-400 hover:via-violet-400 hover:to-sky-400 focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-600"
        >
          <span className="flex h-10 items-center gap-2.5 rounded-[11px] bg-white px-3.5">
            <Sparkles className="h-4 w-4 shrink-0 text-violet-500 transition-transform duration-300 group-hover:rotate-12" />
            <span className="relative h-5 min-w-0 flex-1 overflow-hidden text-sm text-slate-400">
              <AnimatePresence mode="wait" initial={false}>
                <motion.span
                  key={exIdx}
                  initial={reduce ? false : { opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={reduce ? undefined : { opacity: 0, y: -12 }}
                  transition={{ duration: 0.25 }}
                  className="absolute inset-0 truncate leading-5"
                >
                  Ask AI: {ASK_EXAMPLES[exIdx]}
                </motion.span>
              </AnimatePresence>
            </span>
            <kbd className="shrink-0 rounded-md border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-500">
              Ctrl K
            </kbd>
          </span>
        </button>
      ) : null}

      {/* ── right cluster ── */}
      <div className={`relative flex shrink-0 items-center gap-2 ${wide ? "" : "ml-auto"}`}>
        {!isOnline ? (
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-800 ring-1 ring-amber-200">
            <CloudOff className="h-3 w-3" /> Offline demo
          </span>
        ) : null}

        {/* segmented tenant + status bar */}
        <div className="hidden h-10 items-stretch divide-x divide-slate-200 rounded-xl border border-slate-200 bg-white shadow-sm sm:flex">
          {mid ? (
            <div className="flex flex-col justify-center px-3">
              <span className="text-[10px] font-medium leading-none text-slate-400">Tenant</span>
              <span className="mt-1 whitespace-nowrap font-mono text-[11px] font-semibold leading-none text-slate-800">
                {tenantId}
              </span>
            </div>
          ) : null}

          <div ref={statusRef} className="relative">
            <button
              type="button"
              onClick={() => setStatusOpen((o) => !o)}
              aria-expanded={statusOpen}
              aria-haspopup="true"
              aria-label="System status"
              title={db.detail}
              className="flex h-full items-center gap-2.5 rounded-[11px] px-3 transition hover:bg-slate-50"
            >
              <span className="relative flex h-2.5 w-2.5 shrink-0">
                <span className={`absolute h-full w-full animate-ping rounded-full opacity-50 ${dotClass}`} />
                <span className={`relative h-2.5 w-2.5 rounded-full ${dotClass}`} />
              </span>
              {mid ? (
                <span className="flex flex-col items-start">
                  <span className="text-[10px] font-medium leading-none text-slate-400">System</span>
                  <span className="mt-1 whitespace-nowrap text-[12px] font-semibold leading-none text-slate-800">
                    {isOnline ? db.stateLabel : "Offline"}
                  </span>
                </span>
              ) : null}
              {wide ? (
                <svg
                  viewBox="0 0 48 16"
                  className={`h-4 w-12 shrink-0 ${isOnline ? "text-emerald-500" : "text-amber-500"}`}
                  fill="none"
                  aria-hidden
                >
                  <motion.path
                    d="M0 8 H11 L15 2 L20 14 L25 8 H48"
                    stroke="currentColor"
                    strokeWidth="1.6"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    initial={{ pathLength: reduce ? 1 : 0, opacity: 1 }}
                    animate={reduce ? undefined : { pathLength: [0, 1, 1], opacity: [1, 1, 0] }}
                    transition={{ duration: 2.4, repeat: Infinity, ease: "easeInOut", times: [0, 0.7, 1] }}
                  />
                </svg>
              ) : null}
              <ChevronDown className={`h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform ${statusOpen ? "rotate-180" : ""}`} />
            </button>

            <AnimatePresence>
              {statusOpen && (
                <motion.div
                  initial={{ opacity: 0, y: -6, scale: 0.98 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -6, scale: 0.98 }}
                  transition={{ duration: 0.16 }}
                  className="absolute right-0 top-[calc(100%+10px)] z-40 w-[340px] origin-top-right overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl"
                  role="menu"
                >
                  <div className={`flex items-center justify-between bg-gradient-to-r ${page.grad} px-4 py-3 text-white`}>
                    <div className="text-sm font-semibold">System status</div>
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-white/20 px-2 py-0.5 text-[11px] font-semibold">
                      {isOnline ? <Wifi className="h-3 w-3" /> : <CloudOff className="h-3 w-3" />}
                      {isOnline ? "Online" : "Offline demo"}
                    </span>
                  </div>
                  <div className="divide-y divide-slate-100">
                    <Row icon={Database} label="Database">
                      <span className="flex flex-wrap items-center gap-2">
                        {db.label}
                        <span className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ${TONE_PILL[db.tone]}`}>
                          <span className={`h-1.5 w-1.5 rounded-full ${TONE_DOT[db.tone]}`} />
                          {db.stateLabel}
                        </span>
                      </span>
                      <span className="mt-1 block text-xs font-normal text-slate-500">{db.detail}</span>
                    </Row>
                    <Row icon={Cpu} label="AI model">
                      <span className="break-all font-mono text-xs">{llmText}</span>
                      <span className="mt-1 block text-xs font-normal text-slate-500">
                        Active model slot. Secrets are never shown.
                      </span>
                    </Row>
                    <Row icon={Building2} label="Tenant">
                      <span className="font-mono text-xs">{tenantId}</span>
                    </Row>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>

        {/* role */}
        {isOnboardingLocked ? (
          <span
            title="Preview Mode: Actions are locked until Zentio Admin approves your business account."
            className="hidden h-9 items-center gap-1.5 rounded-full bg-amber-50 px-3 text-xs font-bold text-amber-800 ring-1 ring-amber-300 md:inline-flex"
          >
            Preview Locked
          </span>
        ) : null}
        {canSwitchRole ? (
          <label
            title={`Role: ${roleLabel}`}
            className="relative hidden h-10 cursor-pointer items-center gap-2 rounded-xl border border-slate-200 bg-white pl-1.5 pr-2.5 shadow-sm transition focus-within:border-indigo-600 focus-within:ring-4 focus-within:ring-indigo-600/15 hover:bg-slate-50 sm:inline-flex"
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
          <span className="hidden h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white pl-1.5 pr-3 shadow-sm sm:inline-flex">
            {rolePill}
          </span>
        )}

        {/* copilot (AI keeps its own indigo-violet identity, same as the sidebar AI card) */}
        <motion.button
          type="button"
          onClick={onToggleCopilot}
          aria-pressed={copilotOpen}
          aria-label="AI Copilot"
          title="Toggle AI Copilot (Ctrl+K / Ctrl+J)"
          whileTap={reduce ? undefined : { scale: 0.97 }}
          className={`group relative inline-flex h-10 shrink-0 items-center gap-2 overflow-hidden whitespace-nowrap rounded-xl px-3.5 text-sm font-semibold transition ${
            copilotOpen
              ? "bg-violet-50 text-violet-800 ring-1 ring-violet-300"
              : "bg-gradient-to-r from-violet-600 to-indigo-600 text-white shadow-[0_10px_20px_-10px_rgba(124,58,237,0.85)] hover:from-violet-700 hover:to-indigo-700"
          }`}
        >
          <Sparkles className={`h-4 w-4 shrink-0 transition-transform duration-300 group-hover:rotate-12 ${copilotOpen ? "text-violet-700" : ""}`} />
          {mid ? <span>AI Copilot</span> : null}
          {copilotOpen ? (
            <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-violet-600" aria-hidden />
          ) : wide ? (
            <kbd className="shrink-0 rounded bg-white/20 px-1.5 py-0.5 font-mono text-[10px]">Ctrl K</kbd>
          ) : null}
        </motion.button>
      </div>
    </motion.header>
  );
}