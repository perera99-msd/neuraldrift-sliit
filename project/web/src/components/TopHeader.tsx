"use client";

import React from "react";
import { Cpu, Database, Menu, Sparkles } from "lucide-react";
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
  copilotOpen: boolean;
  onToggleCopilot: () => void;
  onOpenMobileNav: () => void;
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
  copilotOpen,
  onToggleCopilot,
  onOpenMobileNav,
}: TopHeaderProps) {
  const meta = TAB_TITLES[activeTab] || TAB_TITLES.dashboard;
  const db = describeDb(health ? health.database : null);
  const firstSlot = health?.llm?.ordered_chain?.[0];

  let llmText = "LLM: rule engine";
  if (lastLlm && lastLlm.llm_provider !== "rule_fallback") {
    llmText = `LLM: ${lastLlm.active_key_slot} • ${lastLlm.llm_model}`;
  } else if (lastLlm) {
    llmText = "LLM: rule fallback";
  } else if (firstSlot) {
    llmText = `LLM: ${firstSlot.slot} • ${firstSlot.model}`;
  }

  return (
    <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-line bg-white/95 px-4 backdrop-blur sm:px-6">
      <button
        type="button"
        onClick={onOpenMobileNav}
        aria-label="Open navigation"
        className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 lg:hidden"
      >
        <Menu className="h-5 w-5" />
      </button>

      <div className="min-w-0">
        <div className="hidden text-[11px] text-slate-500 sm:block">
          Zentio <span className="mx-1 text-slate-300">/</span> {meta.title}
        </div>
        <h1 className="truncate text-base font-bold leading-tight tracking-tight text-slate-900">{meta.title}</h1>
      </div>

      <div className="ml-auto flex items-center gap-2">
        <span className="hidden rounded-full bg-slate-100 px-2.5 py-1 font-mono text-[11px] font-semibold text-slate-700 ring-1 ring-slate-200 md:inline">
          {tenantId}
        </span>

        <span
          title={db.detail}
          className={`hidden items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold ring-1 xl:inline-flex ${TONE_PILL[db.tone]}`}
        >
          <Database className="h-3 w-3" />
          <span className={`h-1.5 w-1.5 rounded-full ${TONE_DOT[db.tone]}`} />
          DB: {db.label} • {db.stateLabel}
        </span>

        <span
          title="Active AI model slot (secrets are never shown)"
          className="hidden max-w-[280px] items-center gap-1.5 truncate rounded-full bg-indigo-50 px-2.5 py-1 font-mono text-[11px] font-semibold text-indigo-800 ring-1 ring-indigo-200 xl:inline-flex"
        >
          <Cpu className="h-3 w-3 shrink-0" />
          <span className="truncate">{llmText}</span>
        </span>

        {!isOnline ? (
          <span className="rounded-full bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-800 ring-1 ring-amber-200">
            Offline demo
          </span>
        ) : null}

        {canSwitchRole ? (
          <label className="hidden items-center gap-1.5 text-[11px] font-semibold text-slate-500 sm:flex">
            <span className="sr-only sm:not-sr-only">Role</span>
            <select
              value={activeRole}
              disabled={roleSwitching}
              onChange={(e) => onSwitchRole(e.target.value as Role)}
              aria-label="Quick role switcher"
              className="rounded-lg border border-line bg-white px-2 py-1.5 text-xs font-semibold text-slate-800 focus:border-brand focus:outline-none disabled:opacity-60"
            >
              {ROLE_DIRECTORY.map((r) => (
                <option key={r.role} value={r.role}>
                  {r.label}
                </option>
              ))}
            </select>
          </label>
        ) : null}

        <button
          type="button"
          onClick={onToggleCopilot}
          aria-pressed={copilotOpen}
          title="Toggle AI Copilot (Ctrl+K / Ctrl+J)"
          className={`inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-sm font-semibold transition ${
            copilotOpen
              ? "bg-indigo-100 text-indigo-800 ring-1 ring-indigo-300"
              : "bg-brand text-white hover:bg-brand-dark"
          }`}
        >
          <Sparkles className="h-4 w-4" />
          <span className="hidden sm:inline">AI Copilot</span>
          <kbd className="hidden rounded bg-black/10 px-1.5 py-0.5 font-mono text-[10px] md:inline">Ctrl K</kbd>
        </button>
      </div>
    </header>
  );
}
