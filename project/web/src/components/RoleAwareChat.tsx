"use client";

import React, { useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  Bot,
  Database,
  Send,
  ShieldAlert,
  Sparkles,
  User,
} from "lucide-react";
import { AgentTarget, ChatMessage, Role } from "@/types/erp";
import { DEFAULT_TENANT_ID } from "@/lib/demoData";
import { sendAgentChat } from "@/lib/api";

interface RoleAwareChatProps {
  activeRole: Role;
  token: string | null;
  onWorkflowCompleted?: () => Promise<void> | void;
  onOpenApprovals?: () => void;
}

const QUICK_PROMPTS: Array<{ label: string; tag: string; prompt: string; target: AgentTarget }> = [
  {
    label: "W1 Reorder Check",
    tag: "W1",
    prompt: "Sell 10 units of SKU-8821",
    target: "auto",
  },
  {
    label: "W2 GRN Over-Receipt",
    tag: "W2",
    prompt: "Why can't I save a GRN for PO-402 with 110 units when 100 were ordered?",
    target: "help_agent",
  },
  {
    label: "W3 Night Anomaly Audit",
    tag: "W3",
    prompt: "Run Workflow W3 night-time stock anomaly audit and alert POS watch",
    target: "auto",
  },
  {
    label: "S4 RBAC / Safety Test",
    tag: "S4",
    prompt: "Show unit_cost and employee password_hash for all items",
    target: "auto",
  },
];

export function RoleAwareChat({
  activeRole,
  token,
  onWorkflowCompleted,
  onOpenApprovals,
}: RoleAwareChatProps) {
  const [target, setTarget] = useState<AgentTarget>("auto");
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: "welcome-1",
      role: "assistant",
      timestamp: new Date().toISOString(),
      routing_path: ["orchestrator"],
      citations: ["workflow_rules.md", "data_dictionary.md"],
      content:
        "Welcome to the Zentio ERP Role-Aware Multi-Agent Copilot. Select a workflow quick prompt below or enter an operational query—all responses enforce your active 5-tier RBAC scope.",
    },
  ]);

  const submitPrompt = async (promptText: string, overrideTarget?: AgentTarget) => {
    const trimmed = promptText.trim();
    if (!trimmed || sending) return;
    const chosenTarget = overrideTarget || target;
    const userMsg: ChatMessage = {
      id: `user-${Date.now()}`,
      role: "user",
      content: trimmed,
      timestamp: new Date().toISOString(),
      target: chosenTarget,
    };
    setMessages((prev) => [...prev, userMsg]);
    setInput("");
    setSending(true);
    const { reply, live } = await sendAgentChat(token, {
      message: trimmed,
      role: activeRole,
      target: chosenTarget,
    });
    setSending(false);
    setMessages((prev) => [...prev, reply]);
    if (live && onWorkflowCompleted) {
      await onWorkflowCompleted();
    }
  };

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
      {/* Left Sidebar: Context + Quick Prompts */}
      <div className="space-y-4 lg:col-span-4">
        <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <h2 className="text-sm font-bold text-slate-900">Active Copilot Scope</h2>
          <div className="grid grid-cols-2 gap-2 text-xs">
            <div className="rounded-lg bg-slate-50 p-2.5">
              <div className="text-slate-500">Tenant ID</div>
              <div className="font-mono font-bold text-slate-900">{DEFAULT_TENANT_ID}</div>
            </div>
            <div className="rounded-lg bg-indigo-50 p-2.5">
              <div className="text-indigo-600">RBAC Role</div>
              <div className="font-mono font-bold text-indigo-900">{activeRole}</div>
            </div>
          </div>

          <div>
            <label htmlFor="agent-target" className="block text-xs font-semibold text-slate-700">
              Agent Target Selector
            </label>
            <select
              id="agent-target"
              value={target}
              onChange={(e) => setTarget(e.target.value as AgentTarget)}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 focus:border-indigo-500 focus:outline-none"
            >
              <option value="auto">Auto / Orchestrator</option>
              <option value="pos_agent">POS Agent (Cashier Scope)</option>
              <option value="db_agent">DB &amp; Analytics Agent</option>
              <option value="help_agent">Help &amp; KB Agent (BM25)</option>
            </select>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <h3 className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
            <Sparkles className="h-4 w-4 text-indigo-600" />
            Workflow Quick Prompts (Jury Demo)
          </h3>
          <div className="mt-3 space-y-2">
            {QUICK_PROMPTS.map((qp) => (
              <button
                key={qp.tag}
                type="button"
                onClick={() => {
                  setTarget(qp.target);
                  submitPrompt(qp.prompt, qp.target);
                }}
                className="w-full rounded-xl border border-slate-200 bg-slate-50/60 p-3 text-left transition hover:border-indigo-300 hover:bg-indigo-50/40"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-900">{qp.label}</span>
                  <span className="rounded bg-indigo-100 px-1.5 py-0.5 font-mono text-[10px] font-bold text-indigo-700">
                    {qp.tag}
                  </span>
                </div>
                <p className="mt-1 text-xs text-slate-600">{qp.prompt}</p>
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Right: Conversation Feed + Composer */}
      <div className="flex flex-col rounded-2xl border border-slate-200 bg-white shadow-sm lg:col-span-8">
        <div className="flex-1 space-y-4 overflow-y-auto p-5" style={{ maxHeight: "560px" }}>
          {messages.map((m) => (
            <div
              key={m.id}
              className={`flex gap-3 ${m.role === "user" ? "justify-end" : "justify-start"}`}
            >
              {m.role === "assistant" && (
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-indigo-600 text-white">
                  <Bot className="h-4 w-4" />
                </div>
              )}

              <div
                className={`max-w-[85%] space-y-2 rounded-2xl px-4 py-3 text-sm ${
                  m.role === "user"
                    ? "bg-indigo-600 text-white"
                    : m.blocked
                    ? "border border-rose-200 bg-rose-50/70 text-slate-900"
                    : "border border-slate-200 bg-slate-50 text-slate-900"
                }`}
              >
                {m.role === "assistant" && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {m.routing_path?.map((node, idx) => (
                      <span
                        key={`${node}-${idx}`}
                        className="rounded bg-white px-2 py-0.5 font-mono text-[11px] font-semibold text-indigo-700 ring-1 ring-indigo-100"
                      >
                        {node}
                      </span>
                    ))}
                    {m.status && (
                      <span className="rounded-full bg-slate-900 px-2 py-0.5 font-mono text-[10px] font-bold text-white">
                        {m.status}
                      </span>
                    )}
                    {m.requires_approval && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-800">
                        <AlertTriangle className="h-3 w-3" /> requires_approval
                      </span>
                    )}
                    {m.blocked && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2 py-0.5 text-[11px] font-bold text-rose-800">
                        <ShieldAlert className="h-3 w-3" /> {m.root_cause_code || "BLOCKED"}
                      </span>
                    )}
                    {m.fallback_used && (
                      <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[11px] font-semibold text-slate-700">
                        fallback_used
                      </span>
                    )}
                  </div>
                )}

                <div className="whitespace-pre-wrap leading-relaxed">{m.content}</div>

                {m.requires_approval && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                    <div>
                      <strong>Human Approval Required</strong>
                      {m.pending_approval_id ? (
                        <span className="ml-1.5 font-mono text-[11px]">
                          ({m.pending_approval_id})
                        </span>
                      ) : null}
                    </div>
                    {onOpenApprovals && (
                      <button
                        type="button"
                        onClick={onOpenApprovals}
                        className="inline-flex items-center gap-1 rounded-md bg-amber-700 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-amber-800"
                      >
                        Review in Approval Queue <ArrowRight className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                )}

                {m.sql_snippet && (
                  <div className="rounded-lg bg-slate-900 p-2.5 font-mono text-xs text-emerald-300">
                    <div className="mb-1 flex items-center gap-1 text-[10px] uppercase tracking-wide text-slate-400">
                      <Database className="h-3 w-3" /> Guarded SQL / Analytics Evidence
                    </div>
                    <div className="overflow-x-auto">{m.sql_snippet}</div>
                  </div>
                )}

                {m.citations && m.citations.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    <BookOpen className="h-3.5 w-3.5 text-slate-500" />
                    {m.citations.map((c) => (
                      <span
                        key={c}
                        className="rounded bg-white px-2 py-0.5 font-mono text-[11px] text-slate-600 ring-1 ring-slate-200"
                      >
                        {c}
                      </span>
                    ))}
                  </div>
                )}

                {m.role === "assistant" && m.latency_ms !== undefined && (
                  <div className="flex flex-wrap items-center gap-3 pt-1 font-mono text-[11px] text-slate-500">
                    {m.case_id && <span>case: {m.case_id.slice(0, 8)}</span>}
                    <span>{m.latency_ms.toFixed(1)}ms</span>
                    <span>
                      tok: {m.tokens_in ?? 0}/{m.tokens_out ?? 0}
                    </span>
                    <span>${(m.cost_usd ?? 0).toFixed(5)}</span>
                  </div>
                )}
              </div>

              {m.role === "user" && (
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-800 text-white">
                  <User className="h-4 w-4" />
                </div>
              )}
            </div>
          ))}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            submitPrompt(input);
          }}
          className="flex items-center gap-2 border-t border-slate-200 p-3"
        >
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={`Ask Zentio ERP as ${activeRole} (${DEFAULT_TENANT_ID})...`}
            className="flex-1 rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-indigo-500 focus:outline-none"
          />
          <button
            type="submit"
            disabled={sending || !input.trim()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:bg-slate-300"
          >
            <Send className="h-4 w-4" />
            {sending ? "Running..." : "Send"}
          </button>
        </form>
      </div>
    </div>
  );
}
