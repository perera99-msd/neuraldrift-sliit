"use client";

import React, { useMemo, useState } from "react";
import {
  Activity,
  AlertCircle,
  BookOpen,
  Clock,
  Coins,
  Cpu,
  Database,
  Lock,
  RefreshCw,
  ShieldCheck,
  Upload,
} from "lucide-react";
import { TraceEntry } from "@/types/erp";
import { fetchAgentTraces } from "@/lib/api";
import { FallbackWarningBadge, WorkflowStatusBadge } from "@/components/StatusBadges";
import { ModelRoutingPill } from "@/components/ModelRoutingPill";
import { BotAvatar } from "@/components/agents/BotAvatar";
import { getActorMeta } from "@/components/agents/botPersonas";

function formatTraceActor(nodeId: string): string {
  if (nodeId === "single_agent") return "Single Bot (single_agent)";
  const meta = getActorMeta(nodeId);
  if (meta.isHuman) return `${meta.name} (${nodeId})`;
  return `${meta.name} (${nodeId})`;
}

const INTENT_STYLES: Record<string, string> = {
  event: "bg-sky-100 text-sky-900 ring-sky-200",
  query: "bg-indigo-100 text-indigo-900 ring-indigo-200",
  answer: "bg-emerald-100 text-emerald-900 ring-emerald-200",
  proposal: "bg-violet-100 text-violet-900 ring-violet-200",
  escalation: "bg-rose-100 text-rose-900 ring-rose-200",
};

interface LiveTraceViewerProps {
  token: string | null;
  isOnline: boolean;
  traces: TraceEntry[];
  onTracesLoaded: (next: TraceEntry[]) => void;
}

export function LiveTraceViewer({
  token,
  isOnline,
  traces,
  onTracesLoaded,
}: LiveTraceViewerProps) {
  const [caseFilter, setCaseFilter] = useState("");
  const [senderFilter, setSenderFilter] = useState("ALL");
  const [intentFilter, setIntentFilter] = useState("ALL");
  const [onlyFallbacks, setOnlyFallbacks] = useState(false);
  const [jsonlInput, setJsonlInput] = useState("");
  const [showPasteBox, setShowPasteBox] = useState(false);
  const [parseStatus, setParseStatus] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const handleRefreshLive = async () => {
    if (!isOnline || !token) return;
    setRefreshing(true);
    const res = await fetchAgentTraces(token, {
      case_id: caseFilter || undefined,
      sender: senderFilter !== "ALL" ? senderFilter : undefined,
      intent: intentFilter !== "ALL" ? intentFilter : undefined,
      fallback_only: onlyFallbacks,
      limit: 100,
    });
    onTracesLoaded(res.traces);
    setRefreshing(false);
  };

  const filtered = useMemo(() => {
    return traces.filter((t) => {
      if (caseFilter.trim() && !t.case_id.toLowerCase().includes(caseFilter.trim().toLowerCase())) {
        return false;
      }
      if (senderFilter !== "ALL" && t.sender !== senderFilter) return false;
      if (intentFilter !== "ALL" && t.intent !== intentFilter) return false;
      if (onlyFallbacks && !t.fallback_used) return false;
      return true;
    });
  }, [traces, caseFilter, senderFilter, intentFilter, onlyFallbacks]);

  const metrics = useMemo(() => {
    const count = filtered.length;
    const avgLatency =
      count > 0 ? filtered.reduce((acc, t) => acc + (t.latency_ms || 0), 0) / count : 0;
    const totalTokens = filtered.reduce((acc, t) => acc + (t.total_tokens || 0), 0);
    const totalCost = filtered.reduce((acc, t) => acc + (t.cost_usd || 0), 0);
    const fallbacks = filtered.filter((t) => t.fallback_used).length;
    return { count, avgLatency, totalTokens, totalCost, fallbacks };
  }, [filtered]);

  const handleLoadJsonl = () => {
    const lines = jsonlInput
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    const parsed: TraceEntry[] = [];
    for (const line of lines) {
      try {
        const obj = JSON.parse(line);
        if (obj && typeof obj === "object" && obj.case_id) {
          parsed.push(obj as TraceEntry);
        }
      } catch {
        // Skip invalid JSONL lines cleanly
      }
    }
    if (parsed.length === 0) {
      setParseStatus("No valid TraceEntry JSONL lines found (each line must include `case_id`).");
      return;
    }
    onTracesLoaded(parsed);
    setParseStatus(`Loaded ${parsed.length} trace entry line(s) from pasted JSONL.`);
    setShowPasteBox(false);
  };

  return (
    <div className="space-y-4">
      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-500">
            <Activity className="h-3.5 w-3.5 text-indigo-600" /> Trace Steps
          </div>
          <div className="mt-1 text-2xl font-bold text-slate-900">{metrics.count}</div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-500">
            <Clock className="h-3.5 w-3.5 text-indigo-600" /> Avg Latency
          </div>
          <div className="mt-1 text-2xl font-bold text-slate-900">
            {metrics.avgLatency.toFixed(0)} <span className="text-xs font-medium text-slate-500">ms</span>
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-500">
            <Cpu className="h-3.5 w-3.5 text-indigo-600" /> Total Tokens
          </div>
          <div className="mt-1 text-2xl font-bold text-slate-900">
            {metrics.totalTokens.toLocaleString()}
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-500">
            <Coins className="h-3.5 w-3.5 text-emerald-600" /> Est. Cost / Fallbacks
          </div>
          <div className="mt-1 text-2xl font-bold text-slate-900">
            ${metrics.totalCost.toFixed(4)}{" "}
            <span className="text-xs font-semibold text-amber-700">({metrics.fallbacks} fb)</span>
          </div>
        </div>
      </div>

      {/* Filters + Live Refresh + Paste JSONL */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex flex-wrap items-center gap-2.5">
          <input
            type="text"
            value={caseFilter}
            onChange={(e) => setCaseFilter(e.target.value)}
            placeholder="Filter by case_id..."
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs focus:border-indigo-500 focus:outline-none"
          />
          <select
            value={senderFilter}
            onChange={(e) => setSenderFilter(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700"
          >
            <option value="ALL">All Bots / Senders</option>
            <option value="orchestrator">Nova — AI Team Lead (orchestrator)</option>
            <option value="pos_agent">Pip — Cashier Bot (pos_agent)</option>
            <option value="db_agent">Atlas — Stock &amp; Buying Bot (db_agent)</option>
            <option value="help_agent">Sage — Support Bot (help_agent)</option>
            <option value="single_agent">Single General Bot (single_agent)</option>
          </select>
          <select
            value={intentFilter}
            onChange={(e) => setIntentFilter(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700"
          >
            <option value="ALL">All Intents</option>
            <option value="event">event</option>
            <option value="query">query</option>
            <option value="answer">answer</option>
            <option value="proposal">proposal</option>
            <option value="escalation">escalation</option>
          </select>
          <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-medium text-slate-700">
            <input
              type="checkbox"
              checked={onlyFallbacks}
              onChange={(e) => setOnlyFallbacks(e.target.checked)}
              className="h-3.5 w-3.5 rounded border-slate-300 text-indigo-600"
            />
            fallback_used only
          </label>
        </div>

        <div className="flex items-center gap-2">
          {isOnline && token && (
            <button
              type="button"
              disabled={refreshing}
              onClick={handleRefreshLive}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
              Refresh Traces
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowPasteBox((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
          >
            <Upload className="h-3.5 w-3.5" /> Paste Custom JSONL
          </button>
        </div>
      </div>

      {parseStatus && (
        <div className="rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-2 text-xs font-medium text-indigo-900">
          {parseStatus}
        </div>
      )}

      {showPasteBox && (
        <div className="space-y-2 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <label htmlFor="jsonl-paste" className="block text-xs font-bold text-slate-700">
            Paste lines from <code>logs/traces.jsonl</code>
          </label>
          <textarea
            id="jsonl-paste"
            rows={4}
            value={jsonlInput}
            onChange={(e) => setJsonlInput(e.target.value)}
            placeholder='{"case_id":"case-w1-001","sender":"pos_agent","receiver":"db_agent","intent":"event",...}'
            className="w-full rounded-lg border border-slate-300 p-2.5 font-mono text-xs focus:border-indigo-500 focus:outline-none"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowPasteBox(false)}
              className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleLoadJsonl}
              className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
            >
              Load Traces
            </button>
          </div>
        </div>
      )}

      {/* Timeline List */}
      <div className="space-y-3">
        {filtered.map((entry) => (
          <div
            key={`${entry.case_id}-${entry.message_id}-${entry.timestamp}`}
            className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-50/80 px-2.5 py-1 text-xs font-bold text-indigo-950 ring-1 ring-indigo-200/70">
                  {entry.sender !== "single_agent" && !getActorMeta(entry.sender).isHuman ? (
                    <BotAvatar botId={entry.sender} size="xs" />
                  ) : null}
                  <span>{formatTraceActor(entry.sender)}</span>
                  <span className="text-indigo-400">&rarr;</span>
                  {entry.receiver !== "single_agent" && !getActorMeta(entry.receiver).isHuman ? (
                    <BotAvatar botId={entry.receiver} size="xs" />
                  ) : null}
                  <span>{formatTraceActor(entry.receiver)}</span>
                </span>
                <span
                  className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-bold uppercase ring-1 ${
                    INTENT_STYLES[entry.intent] || "bg-slate-100 text-slate-700 ring-slate-200"
                  }`}
                >
                  {entry.intent}
                </span>
                <span className="font-mono text-xs font-semibold text-slate-600">{entry.case_id}</span>
                {entry.action_or_tool && (
                  <span className="rounded bg-emerald-50 px-2 py-0.5 font-mono text-[11px] font-medium text-emerald-800 ring-1 ring-emerald-200/70">
                    tool: {entry.action_or_tool}
                  </span>
                )}
                {entry.requires_approval && <WorkflowStatusBadge status="PENDING_HUMAN" compact />}
                {entry.error && <WorkflowStatusBadge status="FAILED" compact />}
                {entry.fallback_used && <FallbackWarningBadge compact />}
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 ring-1 ring-emerald-200">
                  <ShieldCheck className="h-3 w-3" /> RBAC Enforced
                </span>
                {(entry.sender === "db_agent" || (entry.action_or_tool || "").includes("sql")) && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-sky-50 px-2 py-0.5 text-[10px] font-semibold text-sky-700 ring-1 ring-sky-200">
                    <Database className="h-3 w-3" /> SQLGlot Guard
                  </span>
                )}
                {(entry.requires_approval || entry.intent === "proposal") && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-800 ring-1 ring-amber-200">
                    <Lock className="h-3 w-3" /> Approval Gate
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-3 font-mono text-xs text-slate-500">
                <ModelRoutingPill
                  showLatency={false}
                  info={{
                    active_key_slot: entry.active_key_slot,
                    llm_provider: entry.llm_provider || (entry.fallback_used ? "rule_fallback" : undefined),
                    llm_model: entry.llm_model || entry.model,
                    failover_attempts: entry.failover_attempts,
                  }}
                />
                <span>{entry.latency_ms.toFixed(1)}ms</span>
                <span>
                  {entry.prompt_tokens}/{entry.completion_tokens} tok
                </span>
                <span>${entry.cost_usd.toFixed(5)}</span>
                <span className="font-bold text-indigo-700">
                  conf {(entry.confidence * 100).toFixed(0)}%
                </span>
              </div>
            </div>

            {entry.error && (
              <div className="mt-2 flex items-center gap-1.5 rounded-lg bg-rose-50 px-3 py-1.5 text-xs text-rose-700">
                <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                <span className="font-mono">{entry.error}</span>
              </div>
            )}

            {entry.failover_attempts && entry.failover_attempts.length > 0 && (
              <div className="mt-2 space-y-1 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">
                <div className="font-semibold">Key failover before success</div>
                {entry.failover_attempts.map((f, idx) => (
                  <div key={idx} className="font-mono text-[11px]">
                    {f.slot} · {f.provider} · {f.model} → {f.reason || f.status}
                  </div>
                ))}
              </div>
            )}

            {entry.evidence_ids && entry.evidence_ids.length > 0 && (
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500">
                  <BookOpen className="h-3.5 w-3.5 text-indigo-500" /> Citations:
                </span>
                {entry.evidence_ids.map((eid) => (
                  <span
                    key={eid}
                    className="rounded bg-slate-100 px-2 py-0.5 font-mono text-[10px] font-medium text-slate-700 ring-1 ring-slate-200"
                  >
                    {eid}
                  </span>
                ))}
              </div>
            )}

            <pre className="mt-3 overflow-x-auto rounded-xl bg-slate-900 p-3 font-mono text-xs text-slate-200">
              {JSON.stringify(
                {
                  payload_summary: entry.payload_summary,
                  evidence_ids: entry.evidence_ids,
                },
                null,
                2
              )}
            </pre>
          </div>
        ))}
      </div>
    </div>
  );
}
