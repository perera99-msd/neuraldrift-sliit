"use client";

import React, { useMemo, useState } from "react";
import {
  Activity,
  ArrowDown,
  ArrowRight,
  BarChart3,
  CheckCircle2,
  Cpu,
  Database,
  GitBranch,
  KeyRound,
  Layers,
  Lock,
  RefreshCw,
  Server,
  ShieldCheck,
  Sparkles,
  UserCheck,
  Wifi,
  WifiOff,
  Zap,
} from "lucide-react";
import { HealthLlmSlot, HealthPayload, LlmMeta, Role, TraceEntry } from "@/types/erp";
import { TONE_DOT, TONE_PILL, describeDb } from "@/lib/telemetry";
import { LiveTraceViewer } from "@/components/LiveTraceViewer";
import { BotAvatar } from "@/components/agents/BotAvatar";

interface SystemDiagnosticsPanelProps {
  health: HealthPayload | null;
  healthLoading: boolean;
  onRefreshHealth: () => Promise<void> | void;
  lastLlm: LlmMeta | null;
  token: string | null;
  isOnline: boolean;
  tenantId: string;
  activeRole: Role;
  permissionsCount: number;
  onboardingStatus?: string;
  tenantStatus?: string;
  traces: TraceEntry[];
  onTracesLoaded: (next: TraceEntry[]) => void;
}

type DiagnosticsTab = "architecture" | "failover" | "traces";

const BOT_META = [
  {
    id: "orchestrator" as const,
    name: "Nova",
    role: "Orchestrator Router",
    tint: "border-indigo-200 bg-indigo-50/70 text-indigo-900",
    barColor: "#4F46E5",
    summary: "LangGraph state router · MemorySaver · max 8 steps",
  },
  {
    id: "pos_agent" as const,
    name: "Pip",
    role: "POS & Counter Specialist",
    tint: "border-cyan-200 bg-cyan-50/70 text-cyan-900",
    barColor: "#0EA5E9",
    summary: "10% auto discount cap · W1 low-stock watch",
  },
  {
    id: "db_agent" as const,
    name: "Atlas",
    role: "Inventory & Procurement",
    tint: "border-emerald-200 bg-emerald-50/70 text-emerald-900",
    barColor: "#10B981",
    summary: "SQLGlot read-only SQL · demand & PO drafts",
  },
  {
    id: "help_agent" as const,
    name: "Sage",
    role: "Policy & Support Bot",
    tint: "border-amber-200 bg-amber-50/70 text-amber-900",
    barColor: "#F59E0B",
    summary: "Rank-BM25 policy citations · W2 GRN help",
  },
];

export function SystemDiagnosticsPanel({
  health,
  healthLoading,
  onRefreshHealth,
  lastLlm,
  token,
  isOnline,
  tenantId,
  activeRole,
  permissionsCount,
  onboardingStatus = "APPROVED",
  tenantStatus = "ACTIVE",
  traces,
  onTracesLoaded,
}: SystemDiagnosticsPanelProps) {
  const [activeTab, setActiveTab] = useState<DiagnosticsTab>("architecture");
  const [probing, setProbing] = useState(false);
  const [lastCheckedAt, setLastCheckedAt] = useState<string>(() =>
    new Date().toLocaleTimeString()
  );

  const db = describeDb(health ? health.database : null);
  const llmChain = useMemo(() => health?.llm?.ordered_chain || [], [health]);
  const primarySlot = llmChain[0];
  const activeSlotName =
    lastLlm && lastLlm.llm_provider !== "rule_fallback"
      ? lastLlm.active_key_slot
      : primarySlot?.slot || "rule_fallback";
  const activeProvider =
    lastLlm?.llm_provider || primarySlot?.provider || "rule_fallback";
  const activeModel =
    lastLlm?.llm_model || primarySlot?.model || "Deterministic rule fallback";

  const activeDbTier = (health?.database?.active_tier || (isOnline ? "neon" : "offline")).toLowerCase();

  const maxSlots = health?.llm?.max_key_slots || 10;
  const slotsMap = useMemo(() => {
    const m = new Map<string, HealthLlmSlot>();
    for (const s of llmChain) m.set(s.slot, s);
    return m;
  }, [llmChain]);

  const allTenSlots = useMemo(() => {
    return Array.from({ length: maxSlots }, (_, idx) => {
      const slotName = `key_${idx + 1}`;
      return {
        index: idx + 1,
        slotName,
        config: slotsMap.get(slotName) || null,
      };
    });
  }, [maxSlots, slotsMap]);

  // Agent activity & latency analytics computed from live traces
  const traceAnalytics = useMemo(() => {
    const counts: Record<string, number> = {
      orchestrator: 0,
      pos_agent: 0,
      db_agent: 0,
      help_agent: 0,
    };
    let fallbackCount = 0;
    let totalLatency = 0;

    for (const t of traces) {
      if (t.fallback_used) fallbackCount += 1;
      totalLatency += t.latency_ms || 0;
      if (t.sender in counts) counts[t.sender] += 1;
      if (t.receiver in counts && t.receiver !== t.sender) counts[t.receiver] += 1;
    }

    const totalBotMentions = Math.max(
      1,
      counts.orchestrator + counts.pos_agent + counts.db_agent + counts.help_agent
    );
    const liveLlmCount = Math.max(0, traces.length - fallbackCount);
    const livePct = traces.length > 0 ? Math.round((liveLlmCount / traces.length) * 100) : 100;
    const recentLatency = traces.slice(0, 18).reverse();
    const maxLat = Math.max(50, ...recentLatency.map((r) => r.latency_ms || 0));

    return {
      counts,
      totalBotMentions,
      fallbackCount,
      liveLlmCount,
      livePct,
      avgLatency: traces.length > 0 ? Math.round(totalLatency / traces.length) : 0,
      recentLatency,
      maxLat,
    };
  }, [traces]);

  const handleRunHealthCheck = async () => {
    setProbing(true);
    try {
      await onRefreshHealth();
    } finally {
      setProbing(false);
      setLastCheckedAt(new Date().toLocaleTimeString());
    }
  };

  const overallStatus = !isOnline || !health
    ? {
        label: "API Unreachable / Offline Preview",
        badgeClass: "bg-amber-50 text-amber-800 ring-amber-200",
        dotClass: "bg-amber-500",
      }
    : db.tone === "fail"
      ? {
          label: "Database Degraded",
          badgeClass: "bg-rose-50 text-rose-700 ring-rose-200",
          dotClass: "bg-rose-500",
        }
      : db.tone === "warn"
        ? {
            label: "Local DB Fallback Active",
            badgeClass: "bg-amber-50 text-amber-800 ring-amber-200",
            dotClass: "bg-amber-500",
          }
        : {
            label: "All Platform Systems Healthy",
            badgeClass: "bg-emerald-50 text-emerald-700 ring-emerald-200",
            dotClass: "bg-emerald-500",
          };

  const tabs = [
    {
      id: "architecture" as const,
      label: "System Architecture & AI Flow",
      sub: "End-to-end connectivity & guardrails",
      icon: GitBranch,
    },
    {
      id: "failover" as const,
      label: "Failover & 10-Key AI Pool",
      sub: "3-tier DB + 10-slot LLM resilience",
      icon: Layers,
    },
    {
      id: "traces" as const,
      label: "Live Agent Traces & Telemetry",
      sub: `${traces.length} execution steps logged`,
      icon: Activity,
    },
  ];

  return (
    <div className="space-y-6">
      {/* Light-Glass Hero Banner */}
      <section className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-xs">
        <div className="bg-gradient-to-r from-indigo-50/70 via-white to-cyan-50/60 p-5 sm:p-6">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex items-start gap-4">
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#4F46E5] text-white shadow-sm">
                <Server className="h-6 w-6" />
              </span>
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-indigo-100/80 px-2.5 py-0.5 text-[11px] font-bold text-[#4F46E5]">
                    <Sparkles className="h-3 w-3" />
                    Platform Control Center
                  </span>
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ring-1 ${overallStatus.badgeClass}`}
                  >
                    <span className={`h-2 w-2 rounded-full ${overallStatus.dotClass}`} />
                    {overallStatus.label}
                  </span>
                  <span className="rounded-full bg-white px-2.5 py-0.5 font-mono text-[10.5px] font-semibold text-slate-600 ring-1 ring-slate-200">
                    Checked {lastCheckedAt}
                  </span>
                </div>
                <h2 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
                  System Architecture, Failover &amp; Live Traces
                </h2>
                <p className="max-w-3xl text-xs text-slate-600 sm:text-sm">
                  Real-time operational blueprint of Zentio ERP: inspect multi-agent orchestration, 3-tier database resilience, 10-slot LLM API failover, security boundaries, and live audit logs.
                </p>
              </div>
            </div>

            <button
              type="button"
              disabled={probing || healthLoading}
              onClick={() => void handleRunHealthCheck()}
              className="inline-flex h-10 shrink-0 items-center gap-2 rounded-xl bg-[#4F46E5] px-4 text-xs font-bold text-white shadow-xs transition hover:bg-indigo-700 disabled:opacity-60"
            >
              <RefreshCw className={`h-4 w-4 ${probing || healthLoading ? "animate-spin" : ""}`} />
              Run Health Check
            </button>
          </div>
        </div>

        {/* 3-Tab Switcher */}
        <div className="grid grid-cols-1 gap-2 border-t border-slate-100 bg-white p-3 md:grid-cols-3">
          {tabs.map((t) => {
            const Icon = t.icon;
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id)}
                className={`flex items-center gap-3 rounded-xl border px-3.5 py-2.5 text-left transition ${
                  active
                    ? "border-indigo-300 bg-indigo-50/90 text-[#4F46E5] shadow-xs ring-1 ring-indigo-200"
                    : "border-slate-200/80 bg-slate-50/50 text-slate-700 hover:border-indigo-200 hover:bg-white"
                }`}
              >
                <span
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                    active ? "bg-[#4F46E5] text-white" : "bg-white text-slate-500 ring-1 ring-slate-200"
                  }`}
                >
                  <Icon className="h-4 w-4" />
                </span>
                <div className="min-w-0">
                  <div className="truncate text-xs font-bold">{t.label}</div>
                  <div className="truncate text-[11px] text-slate-500">{t.sub}</div>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* 4 Live Subsystem KPI Cards */}
      <section className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wide text-slate-400">API &amp; Transport</span>
            {isOnline && health ? <Wifi className="h-4 w-4 text-emerald-600" /> : <WifiOff className="h-4 w-4 text-amber-600" />}
          </div>
          <div className="mt-2 flex items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-bold ring-1 ${
                isOnline && health ? "bg-emerald-50 text-emerald-700 ring-emerald-200" : "bg-amber-50 text-amber-800 ring-amber-200"
              }`}
            >
              <span className={`h-1.5 w-1.5 rounded-full ${isOnline && health ? "bg-emerald-500" : "bg-amber-500"}`} />
              {isOnline && health ? "Operational" : "Offline Demo"}
            </span>
            <span className="font-mono text-[10.5px] text-slate-500">/api/health</span>
          </div>
          <div className="mt-2.5 text-xs text-slate-600">
            Service: <strong className="font-mono text-slate-800">{health?.service || "zentio-erp-api"}</strong> ·{" "}
            {token ? "Live Bearer JWT" : "Offline Session"}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wide text-slate-400">Database Engine</span>
            <Database className="h-4 w-4 text-[#4F46E5]" />
          </div>
          <div className="mt-2">
            <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-bold ring-1 ${TONE_PILL[db.tone]}`}>
              <span className={`h-1.5 w-1.5 rounded-full ${TONE_DOT[db.tone]}`} />
              {db.label} · {db.stateLabel}
            </span>
          </div>
          <div className="mt-2.5 flex items-center justify-between text-xs text-slate-600">
            <span className="font-mono">{health?.database?.dialect || "—"}</span>
            <span className="font-mono font-bold text-slate-800">
              {health?.database?.latency_ms !== undefined ? `${Math.round(health.database.latency_ms)} ms` : "—"}
            </span>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wide text-slate-400">AI / LLM Gateway</span>
            <Cpu className="h-4 w-4 text-violet-600" />
          </div>
          <div className="mt-2 flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-indigo-50 px-2.5 py-0.5 text-[11px] font-bold text-[#4F46E5] ring-1 ring-indigo-200">
              <KeyRound className="h-3 w-3" />
              {health?.llm?.configured_key_count ?? 0}/{maxSlots} Keys Configured
            </span>
            <span className="rounded-full bg-slate-100 px-2 py-0.5 font-mono text-[10px] font-bold text-slate-700">
              {health?.llm?.mode || "demo"}
            </span>
          </div>
          <div className="mt-2.5 truncate text-xs text-slate-600">
            Active: <strong className="font-mono text-slate-900">{activeSlotName}</strong> ({activeProvider})
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wide text-slate-400">Runtime &amp; Audit</span>
            <ShieldCheck className="h-4 w-4 text-emerald-600" />
          </div>
          <div className="mt-2 flex items-center gap-2">
            <span className="rounded-full bg-slate-100 px-2 py-0.5 font-mono text-[11px] font-bold text-slate-800">
              {tenantId}
            </span>
            <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10.5px] font-bold text-emerald-700 ring-1 ring-emerald-200">
              {onboardingStatus} · {tenantStatus}
            </span>
          </div>
          <div className="mt-2.5 text-xs text-slate-600">
            <strong>{activeRole}</strong> ({permissionsCount || "All"} tasks) ·{" "}
            <strong className="font-mono">{traces.length}</strong> trace steps
          </div>
        </div>
      </section>

      {/* ================================================================= */}
      {/* TAB 1: SYSTEM ARCHITECTURE & MULTI-AGENT CONNECTIVITY FLOWCHART   */}
      {/* ================================================================= */}
      {activeTab === "architecture" && (
        <div className="space-y-5">
          <section className="rounded-2xl border border-slate-200/90 bg-white p-5 sm:p-6 shadow-xs">
            <div className="mb-5 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  End-to-End Platform &amp; Multi-Agent Execution Flowchart
                </h3>
                <p className="text-xs text-slate-500">
                  Visual map showing how every request moves securely from ERP UI / POS through RBAC, Nova&apos;s router, specialist bots, and guarded data layers.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveTab("failover")}
                className="inline-flex items-center gap-1 rounded-xl bg-indigo-50 px-3 py-1.5 text-xs font-bold text-[#4F46E5] hover:bg-indigo-100"
              >
                Inspect 10-Key &amp; DB Failover <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>

            {/* 4-Stage Visual Flow Diagram */}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 items-stretch">
              {/* Stage 1: Entry & Security Gate */}
              <div className="lg:col-span-3 flex flex-col justify-between rounded-2xl border border-slate-200 bg-slate-50/70 p-4">
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="rounded-full bg-slate-900 px-2.5 py-0.5 text-[10px] font-bold uppercase text-white">
                      Stage 1 · Entry &amp; Auth
                    </span>
                    <Lock className="h-4 w-4 text-slate-500" />
                  </div>
                  <div className="space-y-2 text-xs">
                    <div className="rounded-xl border border-slate-200 bg-white p-3">
                      <div className="font-bold text-slate-900">ERP Modules &amp; POS</div>
                      <div className="mt-0.5 text-[11px] text-slate-500">
                        Checkout, GRN, Inventory, Universal Search &amp; Sage Drawer
                      </div>
                    </div>
                    <div className="flex justify-center">
                      <ArrowDown className="h-4 w-4 text-slate-400" />
                    </div>
                    <div className="rounded-xl border border-indigo-200 bg-indigo-50/60 p-3">
                      <div className="font-bold text-indigo-950">JWT + 5-Tier RBAC + Tenant Lock</div>
                      <div className="mt-0.5 text-[11px] text-indigo-800">
                        Scopes permissions &amp; isolates every query to <code className="font-mono">tenant_id</code>
                      </div>
                    </div>
                  </div>
                </div>
                <div className="mt-3 flex items-center justify-end text-slate-400 lg:hidden">
                  <ArrowDown className="h-4 w-4 mx-auto" />
                </div>
              </div>

              {/* Arrow 1->2 */}
              <div className="hidden lg:flex lg:col-span-1 items-center justify-center">
                <div className="flex h-9 w-9 items-center justify-center rounded-full border border-indigo-200 bg-indigo-50 text-[#4F46E5]">
                  <ArrowRight className="h-4 w-4" />
                </div>
              </div>

              {/* Stage 2 & 3: Nova + 3 Specialist Bots */}
              <div className="lg:col-span-5 flex flex-col justify-between rounded-2xl border border-indigo-200 bg-gradient-to-b from-indigo-50/50 via-white to-white p-4">
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="rounded-full bg-[#4F46E5] px-2.5 py-0.5 text-[10px] font-bold uppercase text-white">
                      Stage 2 · Multi-Agent Core
                    </span>
                    <span className="font-mono text-[10.5px] font-semibold text-[#4F46E5]">
                      Typed AgentMessage[]
                    </span>
                  </div>

                  {/* Nova Router */}
                  <div className="flex items-center gap-3 rounded-xl border border-indigo-200 bg-white p-3 shadow-xs">
                    <BotAvatar botId="orchestrator" size="sm" online />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-extrabold text-slate-900">Nova · Orchestrator</span>
                        <span className="rounded-full bg-indigo-50 px-2 py-0.5 font-mono text-[10px] font-bold text-[#4F46E5]">
                          {traceAnalytics.counts.orchestrator} steps
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-500">
                        Deterministic intent router · preserves <code className="font-mono">CaseState</code> checkpoints
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-center gap-6 text-indigo-400">
                    <ArrowDown className="h-4 w-4" />
                    <ArrowDown className="h-4 w-4" />
                    <ArrowDown className="h-4 w-4" />
                  </div>

                  {/* 3 Specialists */}
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                    {BOT_META.filter((b) => b.id !== "orchestrator").map((b) => (
                      <div key={b.id} className={`rounded-xl border p-2.5 ${b.tint}`}>
                        <div className="flex items-center gap-2">
                          <BotAvatar botId={b.id} size="xs" online />
                          <div className="min-w-0">
                            <div className="truncate text-xs font-extrabold">{b.name}</div>
                            <div className="truncate text-[10px] opacity-80">{b.id}</div>
                          </div>
                        </div>
                        <div className="mt-1.5 text-[10.5px] leading-snug opacity-90">{b.summary}</div>
                        <div className="mt-1.5 font-mono text-[10px] font-bold">
                          {traceAnalytics.counts[b.id]} traces
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Arrow 2->3 */}
              <div className="hidden lg:flex lg:col-span-1 items-center justify-center">
                <div className="flex h-9 w-9 items-center justify-center rounded-full border border-emerald-200 bg-emerald-50 text-emerald-700">
                  <ArrowRight className="h-4 w-4" />
                </div>
              </div>

              {/* Stage 4: Guarded Data, HITL & Resilience */}
              <div className="lg:col-span-2 flex flex-col justify-between rounded-2xl border border-emerald-200 bg-emerald-50/40 p-4">
                <div className="space-y-2.5">
                  <span className="inline-block rounded-full bg-emerald-600 px-2.5 py-0.5 text-[10px] font-bold uppercase text-white">
                    Stage 3 · Safety &amp; Data
                  </span>

                  <div className="rounded-xl border border-amber-200 bg-amber-50/80 p-2.5 text-xs">
                    <div className="flex items-center gap-1.5 font-bold text-amber-900">
                      <UserCheck className="h-3.5 w-3.5" />
                      HITL Approval Gate
                    </div>
                    <p className="mt-0.5 text-[10.5px] text-amber-800">
                      Dry-run preview before committing PO writes
                    </p>
                  </div>

                  <div className="rounded-xl border border-emerald-200 bg-white p-2.5 text-xs">
                    <div className="font-bold text-slate-900">SQLGlot AST + BM25</div>
                    <p className="mt-0.5 text-[10.5px] text-slate-500">
                      Read-only SQL guard &amp; grounded KB docs
                    </p>
                  </div>

                  <div className="rounded-xl border border-indigo-200 bg-white p-2.5 text-xs">
                    <div className="font-bold text-slate-900">10-Slot AI + 3-Tier DB</div>
                    <p className="mt-0.5 text-[10.5px] text-slate-500">
                      Auto-failover + rule safety net
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </section>

          {/* 4 Security & Governance Guardrails */}
          <section className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
            {[
              {
                title: "5-Tier RBAC Policy Enforcement",
                desc: `Active role "${activeRole}" enforced across API routes, tools & Universal Search.`,
                icon: ShieldCheck,
                tone: "bg-emerald-50 text-emerald-600",
              },
              {
                title: "SQLGlot Read-Only AST Guard",
                desc: "Every Atlas SQL query parses via AST to block mutations & PII/cost columns.",
                icon: Database,
                tone: "bg-indigo-50 text-[#4F46E5]",
              },
              {
                title: "Human-in-the-Loop Approval Gate",
                desc: "All PO restock drafts & over-threshold writes pause for Manager/PO confirmation.",
                icon: Lock,
                tone: "bg-amber-50 text-amber-600",
              },
              {
                title: "Multi-Tenant Data Isolation",
                desc: `Every ORM query & agent checkpoint strictly locked to "${tenantId}".`,
                icon: Activity,
                tone: "bg-sky-50 text-sky-600",
              },
            ].map((g) => {
              const Icon = g.icon;
              return (
                <div key={g.title} className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs">
                  <div className="flex items-start gap-3">
                    <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${g.tone}`}>
                      <Icon className="h-4 w-4" />
                    </span>
                    <div>
                      <div className="text-xs font-bold text-slate-900">{g.title}</div>
                      <p className="mt-1 text-[11px] leading-relaxed text-slate-500">{g.desc}</p>
                    </div>
                  </div>
                </div>
              );
            })}
          </section>
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 2: 3-TIER DB FAILOVER + 10-KEY AI MODEL POOL FLOWCHART        */}
      {/* ================================================================= */}
      {activeTab === "failover" && (
        <div className="space-y-5">
          {/* 3-Tier Database Failover Flowchart */}
          <section className="rounded-2xl border border-slate-200/90 bg-white p-5 sm:p-6 shadow-xs">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  3-Tier Database Failover Architecture
                </h3>
                <p className="text-xs text-slate-500">
                  Automatic connection probing &amp; seamless SQL-dialect rebinding (<code className="font-mono">Neon PostgreSQL → Local SQLite → Safe DB_FAIL</code>).
                </p>
              </div>
              <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold ring-1 ${TONE_PILL[db.tone]}`}>
                <span className={`h-2 w-2 rounded-full ${TONE_DOT[db.tone]}`} />
                Active Tier: {activeDbTier.toUpperCase()}
              </span>
            </div>

            <div className="grid grid-cols-1 gap-3 lg:grid-cols-11 items-center">
              {/* Tier 1 */}
              <div
                className={`lg:col-span-3 rounded-2xl border p-4 transition ${
                  activeDbTier === "neon" || activeDbTier === "postgres"
                    ? "border-emerald-300 bg-emerald-50/70 ring-2 ring-emerald-200"
                    : "border-slate-200 bg-slate-50/60"
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="rounded-full bg-emerald-600 px-2 py-0.5 text-[10px] font-bold text-white">
                    TIER 1 · PRIMARY
                  </span>
                  {(activeDbTier === "neon" || activeDbTier === "postgres") && (
                    <span className="text-[10.5px] font-extrabold text-emerald-700">● ACTIVE</span>
                  )}
                </div>
                <div className="mt-2 text-sm font-bold text-slate-900">Neon Cloud PostgreSQL</div>
                <div className="mt-1 space-y-0.5 font-mono text-[11px] text-slate-600">
                  <div>Host: {health?.database?.host || "ap-southeast-1.neon.tech"}</div>
                  <div>DB: {health?.database?.database || "neondb"}</div>
                  <div>Latency: {health?.database?.latency_ms !== undefined ? `${Math.round(health.database.latency_ms)} ms` : "—"}</div>
                </div>
              </div>

              <div className="flex items-center justify-center lg:col-span-1">
                <div className="text-center">
                  <ArrowRight className="mx-auto hidden h-5 w-5 text-slate-400 lg:block" />
                  <ArrowDown className="mx-auto h-5 w-5 text-slate-400 lg:hidden" />
                  <span className="text-[9.5px] font-bold uppercase text-slate-400">on fail</span>
                </div>
              </div>

              {/* Tier 2 */}
              <div
                className={`lg:col-span-3 rounded-2xl border p-4 transition ${
                  activeDbTier === "local" || activeDbTier === "sqlite"
                    ? "border-amber-300 bg-amber-50/80 ring-2 ring-amber-200"
                    : "border-slate-200 bg-slate-50/60"
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="rounded-full bg-amber-600 px-2 py-0.5 text-[10px] font-bold text-white">
                    TIER 2 · FALLBACK
                  </span>
                  {(activeDbTier === "local" || activeDbTier === "sqlite") && (
                    <span className="text-[10.5px] font-extrabold text-amber-800">● ACTIVE</span>
                  )}
                </div>
                <div className="mt-2 text-sm font-bold text-slate-900">Local SQLite Engine</div>
                <p className="mt-1 text-[11px] text-slate-600">
                  Auto-rebinds engine, switches SQLGlot AST dialect to <code className="font-mono">sqlite</code> &amp; auto-seeds demo data if empty.
                </p>
              </div>

              <div className="flex items-center justify-center lg:col-span-1">
                <div className="text-center">
                  <ArrowRight className="mx-auto hidden h-5 w-5 text-slate-400 lg:block" />
                  <ArrowDown className="mx-auto h-5 w-5 text-slate-400 lg:hidden" />
                  <span className="text-[9.5px] font-bold uppercase text-slate-400">on fail</span>
                </div>
              </div>

              {/* Tier 3 */}
              <div
                className={`lg:col-span-3 rounded-2xl border p-4 transition ${
                  activeDbTier === "db_fail"
                    ? "border-rose-300 bg-rose-50 ring-2 ring-rose-200"
                    : "border-slate-200 bg-slate-50/60"
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="rounded-full bg-rose-600 px-2 py-0.5 text-[10px] font-bold text-white">
                    TIER 3 · SAFE GUARD
                  </span>
                  {activeDbTier === "db_fail" && (
                    <span className="text-[10.5px] font-extrabold text-rose-700">● TRIGGERED</span>
                  )}
                </div>
                <div className="mt-2 text-sm font-bold text-slate-900">Zero-Crash DB_FAIL State</div>
                <p className="mt-1 text-[11px] text-slate-600">
                  Redacts all DB credentials from logs/errors and surfaces safe read-only recovery diagnostics.
                </p>
              </div>
            </div>
          </section>

          {/* 10-Slot Multi-Provider LLM Key Pool Flowchart */}
          <section className="rounded-2xl border border-slate-200/90 bg-white p-5 sm:p-6 shadow-xs">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  10-Slot Multi-Provider AI API Key Pool &amp; Failover Chain
                </h3>
                <p className="text-xs text-slate-500">
                  Strategy: <strong className="font-mono text-slate-800">{health?.llm?.selection_strategy || "provider_round_robin"}</strong> ·{" "}
                  Automatic rotation across up to 10 API keys &amp; backup models per slot before falling back safely.
                </p>
              </div>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-indigo-50 px-3 py-1 text-xs font-bold text-[#4F46E5] ring-1 ring-indigo-200">
                <KeyRound className="h-3.5 w-3.5" />
                {health?.llm?.configured_key_count ?? 0} Active / {maxSlots} Total Slots
              </span>
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
              {allTenSlots.map(({ index, slotName, config }) => {
                const isActive = config !== null && activeSlotName === slotName;
                if (config) {
                  return (
                    <div
                      key={slotName}
                      className={`rounded-2xl border p-3.5 transition ${
                        isActive
                          ? "border-emerald-300 bg-emerald-50/70 ring-2 ring-emerald-200 shadow-xs"
                          : "border-indigo-200 bg-indigo-50/35"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="font-mono text-xs font-extrabold text-slate-900">{slotName}</span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[9.5px] font-extrabold uppercase ${
                            isActive ? "bg-emerald-600 text-white" : "bg-indigo-100 text-[#4F46E5]"
                          }`}
                        >
                          {isActive ? "● Active" : "Ready"}
                        </span>
                      </div>
                      <div className="mt-1.5 flex items-center gap-1.5">
                        <span className="rounded bg-white px-1.5 py-0.5 text-[10px] font-bold uppercase text-slate-700 ring-1 ring-slate-200">
                          {config.provider}
                        </span>
                        <span className="rounded bg-white px-1.5 py-0.5 text-[10px] font-medium text-slate-500 ring-1 ring-slate-200">
                          {config.tier || "free"}
                        </span>
                      </div>
                      <div className="mt-2 truncate font-mono text-[10.5px] font-semibold text-slate-800" title={config.model}>
                        {config.model}
                      </div>
                      <div className="mt-1 text-[10px] text-slate-500">
                        +{config.backup_models?.length ?? 0} backup model(s)
                      </div>
                    </div>
                  );
                }

                return (
                  <div
                    key={slotName}
                    className="rounded-2xl border border-dashed border-slate-200 bg-slate-50/60 p-3.5 text-slate-400"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-xs font-bold text-slate-500">{slotName}</span>
                      <span className="rounded-full bg-slate-200/70 px-2 py-0.5 text-[9.5px] font-bold text-slate-500">
                        Standby
                      </span>
                    </div>
                    <div className="mt-2 text-[11px] font-medium text-slate-500">
                      Available Expansion Slot
                    </div>
                    <div className="mt-1 font-mono text-[10px] text-slate-400">
                      LLM_API_KEY_{index}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Final Deterministic Safety Net */}
            <div className="mt-4 flex flex-col items-center gap-2">
              <div className="inline-flex items-center gap-1.5 text-[11px] font-bold text-slate-400">
                <ArrowDown className="h-4 w-4 text-indigo-400" />
                If all 10 slots rate-limit or network disconnects
              </div>
              <div className="flex w-full flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-200 bg-gradient-to-r from-emerald-50/70 via-white to-indigo-50/50 px-4 py-3">
                <div className="flex items-center gap-3">
                  <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-600 text-white">
                    <Zap className="h-4 w-4" />
                  </span>
                  <div>
                    <div className="text-xs font-bold text-slate-900">
                      Final Safety Net · Deterministic Rule &amp; BM25 Engine (<code className="font-mono">rule_fallback</code>)
                    </div>
                    <div className="text-[11px] text-slate-600">
                      Guarantees 0-crash completion for POS checkout, RBAC enforcement, SQL guard queries &amp; SOP policy citations even offline.
                    </div>
                  </div>
                </div>
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-1 text-[11px] font-bold text-emerald-800">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  100% Uptime Guaranteed
                </span>
              </div>
            </div>
          </section>
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 3: LIVE AGENT TRACES & TELEMETRY CHARTS                       */}
      {/* ================================================================= */}
      {activeTab === "traces" && (
        <div className="space-y-5">
          {/* 2 Visual Telemetry Charts */}
          <section className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            {/* Chart 1: Bot Activity Distribution */}
            <div className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-xs lg:col-span-6">
              <div className="mb-3 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <BarChart3 className="h-4 w-4 text-[#4F46E5]" />
                  <h3 className="text-sm font-bold text-slate-900">Bot Trace Workload Distribution</h3>
                </div>
                <span className="font-mono text-[11px] text-slate-500">{traces.length} total traces</span>
              </div>
              <div className="space-y-3">
                {BOT_META.map((b) => {
                  const count = traceAnalytics.counts[b.id] || 0;
                  const pct = Math.round((count / traceAnalytics.totalBotMentions) * 100);
                  return (
                    <div key={b.id} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="flex items-center gap-2 font-semibold text-slate-800">
                          <BotAvatar botId={b.id} size="xs" />
                          <span>{b.name}</span>
                          <span className="text-[11px] font-normal text-slate-400">({b.role})</span>
                        </span>
                        <span className="font-mono text-[11px] font-bold text-slate-900">
                          {count} steps ({pct}%)
                        </span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                        <div
                          className="h-full rounded-full transition-all"
                          style={{ width: `${Math.max(4, pct)}%`, backgroundColor: b.barColor }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Chart 2: Step Latency Spark Bars & Execution Mode Ratio */}
            <div className="flex flex-col justify-between rounded-2xl border border-slate-200/90 bg-white p-5 shadow-xs lg:col-span-6">
              <div>
                <div className="mb-3 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Activity className="h-4 w-4 text-emerald-600" />
                    <h3 className="text-sm font-bold text-slate-900">Recent Step Latency &amp; AI Mode</h3>
                  </div>
                  <span className="rounded-full bg-slate-100 px-2.5 py-0.5 font-mono text-[11px] font-bold text-slate-700">
                    Avg {traceAnalytics.avgLatency} ms
                  </span>
                </div>

                {traceAnalytics.recentLatency.length === 0 ? (
                  <div className="flex h-24 items-center justify-center rounded-xl border border-dashed border-slate-200 text-xs text-slate-400">
                    Run any AI action to plot live step latency.
                  </div>
                ) : (
                  <div className="flex h-24 items-end gap-1.5 rounded-xl border border-slate-100 bg-slate-50/70 px-3 py-2">
                    {traceAnalytics.recentLatency.map((t, idx) => {
                      const hPct = Math.max(10, Math.round(((t.latency_ms || 0) / traceAnalytics.maxLat) * 100));
                      return (
                        <div
                          key={`${t.message_id}-${idx}`}
                          title={`${t.sender} → ${t.receiver}: ${Math.round(t.latency_ms || 0)} ms (${t.fallback_used ? "Fallback" : t.model})`}
                          className={`flex-1 rounded-t transition-all ${
                            t.fallback_used ? "bg-amber-400" : "bg-[#4F46E5]"
                          }`}
                          style={{ height: `${hPct}%` }}
                        />
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="mt-4 space-y-1.5 border-t border-slate-100 pt-3">
                <div className="flex items-center justify-between text-xs font-semibold">
                  <span className="text-indigo-700">
                    Live Multi-Key LLM: {traceAnalytics.liveLlmCount} ({traceAnalytics.livePct}%)
                  </span>
                  <span className="text-amber-700">
                    Deterministic Fallback: {traceAnalytics.fallbackCount} ({100 - traceAnalytics.livePct}%)
                  </span>
                </div>
                <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                  <div className="bg-[#4F46E5]" style={{ width: `${traceAnalytics.livePct}%` }} />
                  <div className="bg-amber-400" style={{ width: `${100 - traceAnalytics.livePct}%` }} />
                </div>
              </div>
            </div>
          </section>

          {/* Full Filterable Live Trace Inspector */}
          <LiveTraceViewer
            token={token}
            isOnline={isOnline}
            traces={traces}
            onTracesLoaded={onTracesLoaded}
          />
        </div>
      )}
    </div>
  );
}
