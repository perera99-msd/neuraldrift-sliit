"use client";

import React from "react";
import { Cpu, RefreshCw } from "lucide-react";
import { LlmFailoverAttempt } from "@/types/erp";

interface ModelRoutingInfo {
  active_key_slot?: string | null;
  llm_provider?: string | null;
  llm_model?: string | null;
  failover_attempts?: LlmFailoverAttempt[] | null;
  latency_ms?: number | null;
  fallback_used?: boolean;
}

/** Compact "slot · provider · model · failovers · latency" routing pill (never shows secrets). */
export function ModelRoutingPill({
  info,
  showLatency = true,
}: {
  info: ModelRoutingInfo;
  showLatency?: boolean;
}) {
  const provider = info.llm_provider || "rule_fallback";
  const isRules = provider === "rule_fallback";
  const slot = info.active_key_slot && info.active_key_slot !== "none" ? info.active_key_slot : null;
  const failovers = info.failover_attempts || [];
  const failoverTitle = failovers
    .map((f) => `${f.slot || "?"} ${f.model || ""} → ${f.reason || f.status || "failed"}`)
    .join("\n");

  return (
    <span className="inline-flex flex-wrap items-center gap-1.5 font-mono text-[11px]">
      <span
        className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 ring-1 ${
          isRules
            ? "bg-orange-50 text-orange-800 ring-orange-200"
            : "bg-indigo-50 text-indigo-800 ring-indigo-200"
        }`}
        title={isRules ? "Deterministic rule fallback (no live LLM call)" : "Live LLM routing"}
      >
        <Cpu className="h-3 w-3" />
        {slot ? <span className="font-semibold">{slot}</span> : null}
        {slot ? <span className="text-slate-400">·</span> : null}
        <span>{provider}</span>
        {!isRules && info.llm_model ? (
          <>
            <span className="text-slate-400">·</span>
            <span className="max-w-[220px] truncate">{info.llm_model}</span>
          </>
        ) : null}
      </span>
      {failovers.length > 0 ? (
        <span
          className="inline-flex items-center gap-1 rounded-md bg-amber-50 px-1.5 py-0.5 text-amber-800 ring-1 ring-amber-200"
          title={failoverTitle}
        >
          <RefreshCw className="h-3 w-3" />
          {failovers.length} failover{failovers.length > 1 ? "s" : ""}
        </span>
      ) : null}
      {showLatency && info.latency_ms !== undefined && info.latency_ms !== null ? (
        <span className="tabular-nums text-slate-500">{Math.round(info.latency_ms)} ms</span>
      ) : null}
    </span>
  );
}
