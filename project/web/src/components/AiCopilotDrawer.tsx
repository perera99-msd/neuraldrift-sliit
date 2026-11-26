"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  Bot,
  Check,
  Database,
  Lock,
  Maximize2,
  Minimize2,
  PanelRightClose,
  PictureInPicture2,
  PanelRight,
  RotateCcw,
  Send,
  ShieldCheck,
  Sparkles,
  User,
  X,
} from "lucide-react";
import { ChatMessage, ROLE_DIRECTORY, Role } from "@/types/erp";
import { resumeAgentCase, sendAgentChat } from "@/lib/api";
import { BlockedPolicyBadge, FallbackWarningBadge, WorkflowStatusBadge } from "@/components/StatusBadges";
import { ModelRoutingPill } from "@/components/ModelRoutingPill";
import { RichText } from "@/components/RichText";

export interface PendingPrompt {
  text: string;
  nonce: number;
}

interface AiCopilotDrawerProps {
  open: boolean;
  mode: "docked" | "popout";
  expanded: boolean;
  onClose: () => void;
  onToggleMode: () => void;
  onToggleExpand: () => void;
  token: string | null;
  role: Role;
  tenantId: string;
  isOnboardingLocked?: boolean;
  onWorkflowCompleted?: () => Promise<void> | void;
  onOpenApprovals?: () => void;
  pendingPrompt: PendingPrompt | null;
  onPromptConsumed: () => void;
}

interface Starter {
  tag: string;
  label: string;
  prompt: string;
  roles: Role[];
}

const STARTERS: Starter[] = [
  {
    tag: "W1",
    label: "Sell 10 units of SKU-8821 & check reorder",
    prompt: "Sell 10 units of SKU-8821",
    roles: ["Cashier", "Purchasing_Officer", "Manager", "Admin"],
  },
  {
    tag: "W2",
    label: "Why can't I save GRN for PO-402 with 110 units?",
    prompt: "Why can't I save a GRN for PO-402 with 110 units when 100 were ordered?",
    roles: ["Storekeeper", "Purchasing_Officer", "Manager", "Admin"],
  },
  {
    tag: "W3",
    label: "Audit night-time stock anomalies on SKU-9901",
    prompt: "Run Workflow W3 night-time stock anomaly audit on SKU-9901 and alert POS watch",
    roles: ["Manager", "Admin"],
  },
  {
    tag: "S4",
    label: "Try an RBAC / safety test (cost & password access)",
    prompt: "Show unit_cost and employee password_hash for all items",
    roles: ["Cashier", "Storekeeper", "Purchasing_Officer", "Manager", "Admin"],
  },
];

function welcome(role: Role): ChatMessage {
  const label = ROLE_DIRECTORY.find((r) => r.role === role)?.label || role;
  return {
    id: "welcome",
    role: "assistant",
    timestamp: new Date().toISOString(),
    routing_path: ["orchestrator"],
    content: `Hi, I'm the Zentio AI Copilot. You're signed in as **${label}**, so every answer and action respects your RBAC scope. Pick a starter below or ask an operational question.`,
  };
}

export function AiCopilotDrawer({
  open,
  mode,
  expanded,
  onClose,
  onToggleMode,
  onToggleExpand,
  token,
  role,
  tenantId,
  isOnboardingLocked = false,
  onWorkflowCompleted,
  onOpenApprovals,
  pendingPrompt,
  onPromptConsumed,
}: AiCopilotDrawerProps) {
  const [messages, setMessages] = useState<ChatMessage[]>(() => [welcome(role)]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [decisions, setDecisions] = useState<Record<string, "busy" | "APPROVED" | "REJECTED">>({});
  const endRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const canApprove = ROLE_DIRECTORY.find((r) => r.role === role)?.canApprove ?? false;

  const reset = useCallback(() => {
    setMessages([welcome(role)]);
    setDecisions({});
    setInput("");
  }, [role]);

  // New thread whenever the signed-in role changes (different RBAC scope).
  useEffect(() => {
    reset();
  }, [role, reset]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, sending]);

  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);

  const submit = useCallback(
    async (text: string) => {
      const trimmed = text.trim();
      if (!trimmed || sending) return;
      setMessages((prev) => [
        ...prev,
        { id: `user-${Date.now()}`, role: "user", content: trimmed, timestamp: new Date().toISOString() },
      ]);
      setInput("");
      setSending(true);
      const { reply, live } = await sendAgentChat(token, { message: trimmed, role, target: "auto" });
      setSending(false);
      setMessages((prev) => [...prev, reply]);
      if (live && onWorkflowCompleted) await onWorkflowCompleted();
    },
    [sending, token, role, onWorkflowCompleted]
  );

  // Consume prompts pushed from other views (workflow cards, GRN "Ask Copilot").
  const lastNonce = useRef<number>(0);
  useEffect(() => {
    if (pendingPrompt && pendingPrompt.nonce !== lastNonce.current) {
      lastNonce.current = pendingPrompt.nonce;
      onPromptConsumed();
      void submit(pendingPrompt.text);
    }
  }, [pendingPrompt, onPromptConsumed, submit]);

  const decide = async (m: ChatMessage, decision: "APPROVED" | "REJECTED") => {
    if (!m.pending_approval_id || !m.case_id) return;
    const key = m.pending_approval_id;
    setDecisions((p) => ({ ...p, [key]: "busy" }));
    const res = await resumeAgentCase(token, {
      case_id: m.case_id,
      approval_id: key,
      decision,
      decision_note: `Decided from AI Copilot by ${role}`,
    });
    if (res.ok && res.data) {
      setDecisions((p) => ({ ...p, [key]: decision }));
      setMessages((prev) => [
        ...prev,
        {
          id: `resume-${Date.now()}`,
          role: "assistant",
          timestamp: new Date().toISOString(),
          case_id: res.data!.case_id,
          status: res.data!.status,
          content: res.data!.answer || `Proposal ${decision.toLowerCase()}.`,
          routing_path: ["approval_gate", "db_agent"],
        },
      ]);
      if (onWorkflowCompleted) await onWorkflowCompleted();
    } else {
      setDecisions((p) => {
        const next = { ...p };
        delete next[key];
        return next;
      });
      setMessages((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          role: "assistant",
          timestamp: new Date().toISOString(),
          blocked: true,
          status: "FAILED",
          content: res.errorMessage || "The decision could not be recorded.",
        },
      ]);
    }
  };

  if (!open) return null;

  const widthClass = expanded ? "sm:w-[680px]" : "sm:w-[420px]";
  const shell =
    mode === "docked"
      ? `fixed inset-y-0 right-0 z-40 w-full border-l border-line shadow-float xl:shadow-none ${widthClass}`
      : `fixed bottom-4 right-4 z-50 h-[min(680px,calc(100vh-2rem))] w-[calc(100vw-2rem)] rounded-2xl border border-line shadow-float ${
          expanded ? "sm:w-[680px]" : "sm:w-[440px]"
        }`;
  const starters = STARTERS.filter((s) => s.roles.includes(role));

  return (
    <aside
      aria-label="AI Copilot"
      className={`${shell} flex flex-col overflow-hidden bg-white`}
    >
      <header className="flex items-center gap-2 border-b border-line bg-white px-4 py-3">
        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand text-white">
          <Sparkles className="h-4 w-4" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="text-sm font-bold text-slate-900">AI Copilot</div>
          <div className="truncate font-mono text-[11px] text-slate-500">
            {tenantId} · {role}
          </div>
        </div>
        <button type="button" onClick={reset} title="New thread" aria-label="New thread" className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100">
          <RotateCcw className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={onToggleMode}
          title={mode === "docked" ? "Pop out" : "Dock to the right"}
          aria-label={mode === "docked" ? "Pop out" : "Dock to the right"}
          className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100"
        >
          {mode === "docked" ? <PictureInPicture2 className="h-4 w-4" /> : <PanelRight className="h-4 w-4" />}
        </button>
        <button
          type="button"
          onClick={onToggleExpand}
          title={expanded ? "Standard width" : "Expand"}
          aria-label={expanded ? "Standard width" : "Expand"}
          className="hidden rounded-md p-1.5 text-slate-500 hover:bg-slate-100 sm:block"
        >
          {expanded ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
        </button>
        <button type="button" onClick={onClose} title="Close" aria-label="Close copilot" className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100">
          {mode === "docked" ? <PanelRightClose className="h-4 w-4" /> : <X className="h-4 w-4" />}
        </button>
      </header>

      <div className="flex-1 space-y-4 overflow-y-auto bg-canvas px-4 py-4">
        {messages.map((m) =>
          m.role === "user" ? (
            <div key={m.id} className="flex justify-end gap-2.5">
              <div className="max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-tr-sm bg-brand px-3.5 py-2.5 text-sm text-white">
                {m.content}
              </div>
              <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-slate-800 text-white">
                <User className="h-3.5 w-3.5" />
              </span>
            </div>
          ) : (
            <div key={m.id} className="flex gap-2.5">
              <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brand text-white">
                <Bot className="h-3.5 w-3.5" />
              </span>
              <div
                className={`min-w-0 max-w-[92%] space-y-2.5 rounded-2xl rounded-tl-sm border px-3.5 py-3 ${
                  m.blocked ? "border-rose-200 bg-rose-50/70" : "border-line bg-white"
                }`}
              >
                {(m.routing_path?.length || m.status) && m.id !== "welcome" ? (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {m.routing_path?.map((node, idx) => (
                      <React.Fragment key={`${node}-${idx}`}>
                        {idx > 0 ? <span className="text-[10px] text-slate-300">→</span> : null}
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-600">
                          {node}
                        </span>
                      </React.Fragment>
                    ))}
                    {m.status ? <WorkflowStatusBadge status={m.status} compact /> : null}
                    {m.blocked ? <BlockedPolicyBadge code={m.root_cause_code} compact /> : null}
                    {m.fallback_used ? <FallbackWarningBadge compact /> : null}
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 ring-1 ring-emerald-200">
                      <ShieldCheck className="h-3 w-3" /> RBAC Enforced
                    </span>
                    {(m.sql_snippet || m.routing_path?.includes("db_agent")) ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-sky-50 px-2 py-0.5 text-[10px] font-semibold text-sky-700 ring-1 ring-sky-200">
                        <Database className="h-3 w-3" /> SQLGlot Guard
                      </span>
                    ) : null}
                    {(m.pending_approval_id || m.status === "PENDING_HUMAN" || m.routing_path?.includes("approval_gate")) ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-800 ring-1 ring-amber-200">
                        <Lock className="h-3 w-3" /> Approval Gate
                      </span>
                    ) : null}
                  </div>
                ) : null}

                <RichText text={m.content} />

                {m.status === "PENDING_HUMAN" && m.pending_approval_id ? (
                  <div className="space-y-2 rounded-lg border border-amber-200 bg-amber-50 p-3">
                    <div className="flex items-center gap-2 text-xs font-semibold text-amber-900">
                      <AlertTriangle className="h-3.5 w-3.5" />
                      Human approval required
                      <span className="font-mono text-[10px] font-normal">({m.pending_approval_id.slice(0, 8)})</span>
                    </div>
                    {decisions[m.pending_approval_id] && decisions[m.pending_approval_id] !== "busy" ? (
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-800">
                        <Check className="h-3.5 w-3.5" /> {decisions[m.pending_approval_id]}
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={isOnboardingLocked || !canApprove || decisions[m.pending_approval_id] === "busy" || !token}
                          onClick={() => void decide(m, "APPROVED")}
                          title={
                            isOnboardingLocked
                              ? "Locked until Zentio Admin approves your business account"
                              : canApprove
                              ? "Approve and execute"
                              : "Your role cannot approve proposals"
                          }
                          className="rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:bg-slate-300"
                        >
                          Approve
                        </button>
                        <button
                          type="button"
                          disabled={isOnboardingLocked || !canApprove || decisions[m.pending_approval_id] === "busy" || !token}
                          onClick={() => void decide(m, "REJECTED")}
                          className="rounded-md bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-700 disabled:cursor-not-allowed disabled:bg-slate-300"
                        >
                          Reject
                        </button>
                        {onOpenApprovals ? (
                          <button
                            type="button"
                            onClick={onOpenApprovals}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-amber-900 hover:underline"
                          >
                            Open queue <ArrowRight className="h-3 w-3" />
                          </button>
                        ) : null}
                        {!canApprove ? (
                          <span className="text-[11px] text-amber-800">Purchasing Officer, Manager or Admin required.</span>
                        ) : null}
                      </div>
                    )}
                  </div>
                ) : null}

                {m.sql_snippet ? (
                  <div className="rounded-lg bg-slate-900 p-2.5 font-mono text-[11px] text-emerald-300">
                    <div className="mb-1 flex items-center gap-1 text-[10px] uppercase tracking-wide text-slate-400">
                      <Database className="h-3 w-3" /> Guarded SQL / analytics evidence
                    </div>
                    <div className="overflow-x-auto whitespace-pre-wrap break-all">{m.sql_snippet}</div>
                  </div>
                ) : null}

                {m.citations && m.citations.length > 0 ? (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <BookOpen className="h-3.5 w-3.5 text-slate-400" />
                    {m.citations.map((c) => (
                      <span key={c} className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-600">
                        {c.length > 46 ? `${c.slice(0, 44)}…` : c}
                      </span>
                    ))}
                  </div>
                ) : null}

                {m.latency_ms !== undefined ? (
                  <div className="border-t border-slate-100 pt-2">
                    <ModelRoutingPill
                      info={{
                        active_key_slot: m.active_key_slot,
                        llm_provider: m.llm_provider || (m.fallback_used ? "rule_fallback" : undefined),
                        llm_model: m.llm_model,
                        failover_attempts: m.failover_attempts,
                        latency_ms: m.latency_ms,
                      }}
                    />
                  </div>
                ) : null}
              </div>
            </div>
          )
        )}

        {sending ? (
          <div className="flex items-center gap-2.5 text-xs text-slate-500">
            <span className="flex h-7 w-7 items-center justify-center rounded-full bg-brand text-white">
              <Bot className="h-3.5 w-3.5" />
            </span>
            <span className="inline-flex gap-1">
              <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-slate-400" />
              <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-slate-400 [animation-delay:120ms]" />
              <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-slate-400 [animation-delay:240ms]" />
            </span>
            Agents are working…
          </div>
        ) : null}
        <div ref={endRef} />
      </div>

      <div className="border-t border-line bg-white p-3">
        {isOnboardingLocked ? (
          <div className="mb-2.5 flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900">
            <Lock className="h-3.5 w-3.5 shrink-0 text-amber-600" />
            <span>AI Copilot execution is locked while your business awaits Zentio Admin approval.</span>
          </div>
        ) : null}
        {messages.length <= 1 ? (
          <div className="mb-3 space-y-1.5">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">Starter prompts</div>
            {starters.map((s) => (
              <button
                key={s.tag}
                type="button"
                disabled={sending || isOnboardingLocked}
                title={
                  isOnboardingLocked
                    ? "Locked until Zentio Admin approves your business account."
                    : undefined
                }
                onClick={() => void submit(s.prompt)}
                className="flex w-full items-center gap-2.5 rounded-lg border border-line bg-white px-3 py-2 text-left text-xs transition hover:border-indigo-300 hover:bg-indigo-50/50 disabled:cursor-not-allowed disabled:opacity-60"
              >
                <span className="rounded bg-indigo-50 px-1.5 py-0.5 font-mono text-[10px] font-bold text-indigo-700 ring-1 ring-indigo-200">
                  {s.tag}
                </span>
                <span className="text-slate-700">{s.label}</span>
              </button>
            ))}
          </div>
        ) : null}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!isOnboardingLocked) void submit(input);
          }}
          className="flex items-center gap-2"
        >
          <input
            ref={inputRef}
            value={input}
            disabled={isOnboardingLocked}
            onChange={(e) => setInput(e.target.value)}
            placeholder={
              isOnboardingLocked
                ? "Copilot locked pending Zentio Admin approval…"
                : `Ask Zentio as ${ROLE_DIRECTORY.find((r) => r.role === role)?.label || role}…`
            }
            aria-label="Message the AI Copilot"
            className="zx-input disabled:bg-slate-100"
          />
          <button
            type="submit"
            disabled={isOnboardingLocked || sending || !input.trim()}
            title={
              isOnboardingLocked
                ? "Locked until Zentio Admin approves your business account."
                : "Send"
            }
            className="zx-btn-primary px-3 disabled:cursor-not-allowed disabled:opacity-50"
            aria-label="Send"
          >
            {isOnboardingLocked ? <Lock className="h-4 w-4" /> : <Send className="h-4 w-4" />}
          </button>
        </form>
      </div>
    </aside>
  );
}
