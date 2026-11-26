"use client";

import React, { useMemo, useState } from "react";
import {
  Activity,
  CheckCircle2,
  Cpu,
  Database,
  KeyRound,
  Lock,
  RefreshCw,
  Server,
  ShieldCheck,
  Wifi,
  WifiOff,
  AlertTriangle,
} from "lucide-react";
import { HealthPayload, LlmMeta, Role, TraceEntry } from "@/types/erp";
import { TONE_DOT, TONE_PILL, describeDb } from "@/lib/telemetry";
import { LiveTraceViewer } from "@/components/LiveTraceViewer";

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
  const [probing, setProbing] = useState(false);
  const [lastCheckedAt, setLastCheckedAt] = useState<string>(() =>
    new Date().toLocaleTimeString()
  );

  const db = describeDb(health ? health.database : null);
  const llmChain = health?.llm?.ordered_chain || [];
  const primarySlot = llmChain[0];
  const activeSlotName =
    lastLlm && lastLlm.llm_provider !== "rule_fallback"
      ? lastLlm.active_key_slot
      : primarySlot?.slot || "rule_fallback";
  const activeProvider =
    lastLlm?.llm_provider || primarySlot?.provider || "rule_fallback";
  const activeModel =
    lastLlm?.llm_model || primarySlot?.model || "Deterministic rule fallback";

  const traceFallbackCount = useMemo(
    () => traces.filter((t) => Boolean(t.fallback_used)).length,
    [traces]
  );

  const handleRunHealthCheck = async () => {
    setProbing(true);
    try {
      await onRefreshHealth();
    } finally {
      setProbing(false);
      setLastCheckedAt(new Date().toLocaleTimeString());
    }
  };

  // Overall operational status badge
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
            label: "All Backend Checks Healthy",
            badgeClass: "bg-emerald-50 text-emerald-700 ring-emerald-200",
            dotClass: "bg-emerald-500",
          };

  return (
    <div className="space-y-6">
      {/* Top Health Summary & Probe Controls */}
      <section
        id="diag-connections"
        className="zx-card flex flex-wrap items-center justify-between gap-4 p-5"
      >
        <div className="flex flex-wrap items-center gap-3.5">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-[#4F46E5] ring-1 ring-indigo-100">
            <Server className="h-5 w-5" />
          </span>
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h2 className="text-base font-bold text-slate-900">
                Backend Diagnostics &amp; Observability
              </h2>
              <span
                className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ${overallStatus.badgeClass}`}
              >
                <span className={`h-2 w-2 rounded-full ${overallStatus.dotClass}`} />
                {overallStatus.label}
              </span>
            </div>
            <p className="mt-0.5 text-xs text-slate-500">
              Live API connectivity, database 3-tier failover, AI model key slots, RBAC guards &amp; agent execution traces.
              Last checked at <span className="font-mono font-semibold text-slate-700">{lastCheckedAt}</span>.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <a
            href="#diag-db"
            className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-600 transition hover:bg-slate-100"
          >
            DB &amp; Failover
          </a>
          <a
            href="#diag-ai"
            className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-600 transition hover:bg-slate-100"
          >
            AI Pool
          </a>
          <a
            href="#diag-traces"
            className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-600 transition hover:bg-slate-100"
          >
            Agent Traces
          </a>
          <button
            type="button"
            disabled={probing || healthLoading}
            onClick={() => void handleRunHealthCheck()}
            className="zx-btn-primary"
          >
            <RefreshCw className={`h-4 w-4 ${probing || healthLoading ? "animate-spin" : ""}`} />
            Run Health Check
          </button>
        </div>
      </section>

      {/* 4-Card Live Status Overview */}
      <section aria-label="Backend subsystem checks" className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {/* Card 1: API & Transport */}
        <div className="zx-card p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">API &amp; Transport</span>
            {isOnline && health ? (
              <Wifi className="h-4 w-4 text-emerald-600" />
            ) : (
              <WifiOff className="h-4 w-4 text-amber-600" />
            )}
          </div>
          <div className="mt-2 flex items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ${
                isOnline && health
                  ? "bg-emerald-50 text-emerald-700 ring-emerald-200"
                  : "bg-amber-50 text-amber-800 ring-amber-200"
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  isOnline && health ? "bg-emerald-500" : "bg-amber-500"
                }`}
              />
              {isOnline && health ? "Operational" : "Offline Demo"}
            </span>
            <span className="font-mono text-[11px] text-slate-500">/api/health</span>
          </div>
          <div className="mt-2.5 space-y-1 text-xs text-slate-600">
            <div className="flex justify-between gap-2">
              <span className="text-slate-400">Service</span>
              <span className="font-mono font-medium text-slate-800">
                {health?.service || "zentio-erp-api"}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-400">Auth Mode</span>
              <span className="font-semibold text-slate-800">
                {token ? "Live Bearer JWT" : "Offline Session"}
              </span>
            </div>
          </div>
        </div>

        {/* Card 2: Database Engine */}
        <div className="zx-card p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">Database Engine</span>
            <Database className="h-4 w-4 text-[#4F46E5]" />
          </div>
          <div className="mt-2 flex items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ${TONE_PILL[db.tone]}`}
            >
              <span className={`h-1.5 w-1.5 rounded-full ${TONE_DOT[db.tone]}`} />
              {db.label} · {db.stateLabel}
            </span>
          </div>
          <div className="mt-2.5 space-y-1 text-xs text-slate-600">
            <div className="flex justify-between gap-2">
              <span className="text-slate-400">Dialect / DB</span>
              <span className="font-mono font-medium text-slate-800">
                {health?.database?.dialect || "—"} · {health?.database?.database || "—"}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-400">Ping Latency</span>
              <span className="font-mono font-semibold text-slate-800">
                {health?.database?.latency_ms !== undefined
                  ? `${Math.round(health.database.latency_ms)} ms`
                  : "—"}
              </span>
            </div>
          </div>
        </div>

        {/* Card 3: AI / LLM Gateway */}
        <div className="zx-card p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">AI / LLM Gateway</span>
            <Cpu className="h-4 w-4 text-violet-600" />
          </div>
          <div className="mt-2 flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-700 ring-1 ring-indigo-200">
              <KeyRound className="h-3 w-3" />
              {health?.llm?.configured_key_count ?? 0}/{health?.llm?.max_key_slots ?? 10} Key Slots
            </span>
            <span className="rounded-full bg-slate-100 px-2 py-0.5 font-mono text-[10.5px] font-semibold text-slate-700">
              {health?.llm?.mode || "demo"}
            </span>
          </div>
          <div className="mt-2.5 space-y-1 text-xs text-slate-600">
            <div className="flex justify-between gap-2">
              <span className="text-slate-400">Active Slot</span>
              <span className="truncate font-mono font-medium text-slate-800">
                {activeSlotName} · {activeProvider}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-400">Model</span>
              <span className="max-w-[165px] truncate font-mono text-[11px] font-semibold text-slate-800">
                {activeModel}
              </span>
            </div>
          </div>
        </div>

        {/* Card 4: Tenant & Trace Posture */}
        <div className="zx-card p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">Tenant &amp; Runtime</span>
            <ShieldCheck className="h-4 w-4 text-emerald-600" />
          </div>
          <div className="mt-2 flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-800">
              {tenantId}
            </span>
            <span
              className={`rounded-full px-2 py-0.5 text-[10.5px] font-semibold ring-1 ${
                onboardingStatus === "APPROVED" && tenantStatus === "ACTIVE"
                  ? "bg-emerald-50 text-emerald-700 ring-emerald-200"
                  : "bg-amber-50 text-amber-800 ring-amber-200"
              }`}
            >
              {onboardingStatus} · {tenantStatus}
            </span>
          </div>
          <div className="mt-2.5 space-y-1 text-xs text-slate-600">
            <div className="flex justify-between gap-2">
              <span className="text-slate-400">Role / Scopes</span>
              <span className="font-semibold text-slate-800">
                {activeRole} ({permissionsCount || "All"} tasks)
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-400">Loaded Traces</span>
              <span className="font-mono font-semibold text-slate-800">
                {traces.length} ({traceFallbackCount} fallbacks)
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* Detailed 2-Column Backend Diagnostics */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        {/* Left: Database Connection & 3-Tier Failover */}
        <section id="diag-db" className="zx-card overflow-hidden">
          <div className="flex items-center justify-between border-b border-slate-200/80 px-5 py-3.5">
            <div className="flex items-center gap-2">
              <Database className="h-4 w-4 text-[#4F46E5]" />
              <h3 className="text-sm font-bold text-slate-900">
                Database Connection &amp; 3-Tier Failover
              </h3>
            </div>
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ring-1 ${TONE_PILL[db.tone]}`}
            >
              <span className={`h-1.5 w-1.5 rounded-full ${TONE_DOT[db.tone]}`} />
              {db.stateLabel}
            </span>
          </div>

          <div className="divide-y divide-slate-100 px-5 py-2 text-xs">
            {[
              { k: "Active Tier", v: health?.database?.active_tier || health?.database?.provider || "—" },
              { k: "Provider & Dialect", v: `${db.label} (${health?.database?.dialect || "unknown"})` },
              { k: "Database Host", v: health?.database?.host || "local" },
              { k: "Database Name", v: health?.database?.database || "—" },
              {
                k: "Engine Version",
                v: health?.database?.version ? health.database.version.slice(0, 60) : "—",
              },
              {
                k: "Failover Policy",
                v: health?.database?.failover_policy || "Neon Primary → Local SQLite → DB_FAIL",
              },
              {
                k: "Failover Triggered",
                v: health?.database?.failover_used ? "Yes (serving from Local Fallback)" : "No (Primary active)",
              },
            ].map((row) => (
              <div key={row.k} className="flex items-center justify-between gap-4 py-2.5">
                <span className="font-medium text-slate-500">{row.k}</span>
                <span className="truncate font-mono text-[11.5px] font-semibold text-slate-800">
                  {row.v}
                </span>
              </div>
            ))}
          </div>

          <div className="border-t border-slate-100 bg-slate-50/75 px-5 py-3">
            {health?.database?.failover_attempts && health.database.failover_attempts.length > 0 ? (
              <div className="space-y-1.5">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-800">
                  <AlertTriangle className="h-3.5 w-3.5" />
                  Database Failover Attempts ({health.database.failover_attempts.length})
                </div>
                {health.database.failover_attempts.map((att, idx) => (
                  <div
                    key={idx}
                    className="rounded-lg border border-amber-200 bg-amber-50/80 px-3 py-1.5 font-mono text-[11px] text-amber-900"
                  >
                    {JSON.stringify(att)}
                  </div>
                ))}
              </div>
            ) : health?.database?.error ? (
              <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 font-mono text-[11px] text-rose-700">
                {health.database.error}
              </div>
            ) : (
              <div className="flex items-center gap-2 text-xs font-medium text-emerald-700">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                Primary database verified with zero failover events.
              </div>
            )}
          </div>
        </section>

        {/* Right: AI Model Pool & Key Failover Chain */}
        <section id="diag-ai" className="zx-card flex flex-col overflow-hidden">
          <div className="flex items-center justify-between border-b border-slate-200/80 px-5 py-3.5">
            <div className="flex items-center gap-2">
              <Cpu className="h-4 w-4 text-violet-600" />
              <h3 className="text-sm font-bold text-slate-900">
                AI Model Pool &amp; Key Failover Chain
              </h3>
            </div>
            <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold text-slate-600">
              <Lock className="h-3 w-3 text-slate-500" /> Secrets Masked
            </span>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/70 px-5 py-2.5 text-xs">
            <span>
              <span className="text-slate-500">Strategy:</span>{" "}
              <span className="font-mono font-semibold text-slate-800">
                {health?.llm?.selection_strategy || "priority_failover"}
              </span>
            </span>
            <span>
              <span className="text-slate-500">Final Fallback:</span>{" "}
              <span className="font-mono font-semibold text-slate-800">
                {health?.llm?.final_fallback || "deterministic_rule_engine"}
              </span>
            </span>
            {lastLlm?.latency_ms !== undefined ? (
              <span>
                <span className="text-slate-500">Last Call:</span>{" "}
                <span className="font-mono font-semibold text-indigo-700">
                  {Math.round(lastLlm.latency_ms)} ms
                </span>
              </span>
            ) : null}
          </div>

          <div className="flex-1 overflow-x-auto">
            {llmChain.length > 0 ? (
              <table className="min-w-full text-left">
                <thead className="bg-slate-50/70">
                  <tr>
                    <th className="zx-th">Slot</th>
                    <th className="zx-th">Provider</th>
                    <th className="zx-th">Primary Model</th>
                    <th className="zx-th">Backups</th>
                    <th className="zx-th">Tier</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {llmChain.map((slot) => {
                    const isCurrent = slot.slot === activeSlotName;
                    return (
                      <tr
                        key={`${slot.slot}-${slot.priority}`}
                        className={isCurrent ? "bg-indigo-50/50" : "hover:bg-slate-50/60"}
                      >
                        <td className="px-3.5 py-2.5 font-mono font-semibold text-slate-900">
                          <span className="inline-flex items-center gap-1.5">
                            {isCurrent ? (
                              <span className="h-2 w-2 rounded-full bg-emerald-500" title="Active slot" />
                            ) : null}
                            {slot.slot}
                          </span>
                        </td>
                        <td className="px-3.5 py-2.5 font-semibold text-slate-700">{slot.provider}</td>
                        <td className="px-3.5 py-2.5 font-mono text-[11px] text-slate-800">
                          {slot.model}
                        </td>
                        <td className="px-3.5 py-2.5 font-mono text-[11px] text-slate-500">
                          {slot.backup_models?.length || 0}
                        </td>
                        <td className="px-3.5 py-2.5">
                          <span className="rounded-full bg-slate-100 px-2 py-0.5 font-mono text-[10px] font-semibold text-slate-600">
                            {slot.tier || "free"}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            ) : (
              <div className="p-5 text-xs text-slate-500">
                No external LLM API slots active; deterministic rule-based workflow fallback is ready.
              </div>
            )}
          </div>

          {lastLlm?.failover_attempts && lastLlm.failover_attempts.length > 0 ? (
            <div className="border-t border-amber-200 bg-amber-50/80 px-5 py-3 text-xs text-amber-900">
              <div className="font-semibold">Recent LLM Failover Events:</div>
              {lastLlm.failover_attempts.map((f, idx) => (
                <div key={idx} className="mt-1 font-mono text-[11px]">
                  {f.slot} · {f.provider} · {f.model} → {f.reason || f.status}
                </div>
              ))}
            </div>
          ) : null}
        </section>
      </div>

      {/* Security & Guardrails Verification Strip */}
      <section aria-label="Security guardrails verification" className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[
          {
            title: "RBAC Policy Enforcement",
            desc: `Active role "${activeRole}" scoped across API & UI routes.`,
            icon: ShieldCheck,
          },
          {
            title: "SQLGlot AST Guard",
            desc: "Read-only SQL AST parsing blocks mutations & PII/cost columns.",
            icon: Database,
          },
          {
            title: "Human Approval Gate",
            desc: "All PO proposals & writes pass dry-run diffs before commit.",
            icon: Lock,
          },
          {
            title: "Tenant Data Isolation",
            desc: `All ORM queries & AI contexts locked to "${tenantId}".`,
            icon: Activity,
          },
        ].map((g) => {
          const Icon = g.icon;
          return (
            <div
              key={g.title}
              className="flex items-start gap-3 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm"
            >
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600">
                <Icon className="h-4 w-4" />
              </span>
              <div>
                <div className="text-xs font-bold text-slate-900">{g.title}</div>
                <p className="mt-0.5 text-[11.5px] leading-relaxed text-slate-500">{g.desc}</p>
              </div>
            </div>
          );
        })}
      </section>

      {/* Embedded Live Agent Traces Viewer */}
      <section id="diag-traces" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-slate-900">
              Live Agent Traces &amp; Execution Audit
            </h3>
            <p className="text-xs text-slate-500">
              Inspect every inter-agent step, token/cost telemetry, model routing, citations &amp; guardrail enforcement.
            </p>
          </div>
        </div>
        <LiveTraceViewer
          token={token}
          isOnline={isOnline}
          traces={traces}
          onTracesLoaded={onTracesLoaded}
        />
      </section>
    </div>
  );
}
