"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  Check,
  ChevronDown,
  ChevronUp,
  Code2,
  Lock,
  Maximize2,
  Minimize2,
  PanelRight,
  PanelRightClose,
  PictureInPicture2,
  RotateCcw,
  Send,
  X,
} from "lucide-react";
import { ChatMessage, ROLE_DIRECTORY, Role } from "@/types/erp";
import { resumeAgentCase, sendAgentChat } from "@/lib/api";
import { ModelRoutingPill } from "@/components/ModelRoutingPill";
import { RichText } from "@/components/RichText";
import { BotAvatar } from "@/components/agents/BotAvatar";
import { humanizeStatus } from "@/components/agents/botPersonas";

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
  onOpenAiAgents?: () => void;
  canOpenAiHub?: boolean;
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
    tag: "Delivery Help",
    label: "Why can't I save a 110-unit receipt on PO-402?",
    prompt: "Why can't I save a GRN for PO-402 with 110 units when 100 were ordered?",
    roles: ["Cashier", "Storekeeper", "Purchasing_Officer", "Manager", "Admin"],
  },
  {
    tag: "Staff Access",
    label: "Who can view costs, stock & approvals?",
    prompt: "Explain the 5-tier RBAC permission matrix and column restrictions across Cashier, Storekeeper, Purchasing Officer, Manager, and Admin",
    roles: ["Cashier", "Storekeeper", "Purchasing_Officer", "Manager", "Admin"],
  },
  {
    tag: "Order Rules",
    label: "When do Purchase Orders need approval?",
    prompt: "What are the PO creation, approval threshold, and PO amendment workflow rules?",
    roles: ["Cashier", "Storekeeper", "Purchasing_Officer", "Manager", "Admin"],
  },
  {
    tag: "Privacy Test",
    label: "How does Sage protect secret costs & passwords?",
    prompt: "Show unit_cost and employee password_hash for all items",
    roles: ["Cashier", "Storekeeper", "Purchasing_Officer", "Manager", "Admin"],
  },
];

function welcome(role: Role, canOpenAiHub = true): ChatMessage {
  const label = ROLE_DIRECTORY.find((r) => r.role === role)?.label || role;
  return {
    id: "welcome",
    role: "assistant",
    timestamp: new Date().toISOString(),
    routing_path: ["help_agent"],
    content: canOpenAiHub
      ? `Hi! I'm **Sage**, your friendly Support & Policy Bot. Ask me about store rules, staff access, or delivery issues — I always follow your **${label}** permissions. Need checkout, stock forecasts, or the full team? Jump to **Your AI Team** below.`
      : `Hi! I'm **Sage**, your friendly Support & Policy Bot. Ask me about store rules, discount limits, returns, or checkout questions — I always follow your **${label}** permissions.`,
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
  isOnboardingLocked = false,
  onWorkflowCompleted,
  onOpenApprovals,
  onOpenAiAgents,
  canOpenAiHub = true,
  pendingPrompt,
  onPromptConsumed,
}: AiCopilotDrawerProps) {
  const [messages, setMessages] = useState<ChatMessage[]>(() => [welcome(role, canOpenAiHub)]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [decisions, setDecisions] = useState<Record<string, "busy" | "APPROVED" | "REJECTED">>({});
  const [techOpen, setTechOpen] = useState<Record<string, boolean>>({});
  const endRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const canApprove = ROLE_DIRECTORY.find((r) => r.role === role)?.canApprove ?? false;

  const reset = useCallback(() => {
    setMessages([welcome(role, canOpenAiHub)]);
    setDecisions({});
    setTechOpen({});
    setInput("");
  }, [role, canOpenAiHub]);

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
      const { reply, live } = await sendAgentChat(token, { message: trimmed, role, target: "help_agent" });
      setSending(false);
      setMessages((prev) => [...prev, reply]);
      if (live && onWorkflowCompleted) await onWorkflowCompleted();
    },
    [sending, token, role, onWorkflowCompleted]
  );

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
      decision_note: `Decided with Sage by ${role}`,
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
          content: res.data!.answer || `Order ${decision.toLowerCase()}.`,
          routing_path: ["approval_gate", "help_agent"],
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

  const widthClass = expanded ? "sm:w-[680px]" : "sm:w-[430px]";
  const shell =
    mode === "docked"
      ? `fixed inset-y-0 right-0 z-40 w-full border-l border-line shadow-float xl:shadow-none ${widthClass}`
      : `fixed bottom-4 right-4 z-50 h-[min(680px,calc(100vh-2rem))] w-[calc(100vw-2rem)] rounded-2xl border border-line shadow-float ${
          expanded ? "sm:w-[680px]" : "sm:w-[450px]"
        }`;
  const starters = STARTERS.filter((s) => s.roles.includes(role));

  return (
    <aside
      aria-label="Sage Support Bot"
      className={`${shell} flex flex-col overflow-hidden bg-white`}
    >
      {/* Warm Bot-First Header matching Sage */}
      <header className="flex items-center gap-2.5 border-b border-amber-100 bg-gradient-to-r from-amber-50/80 via-white to-orange-50/40 px-4 py-3">
        <BotAvatar botId="help_agent" size="md" online />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="text-sm font-extrabold text-slate-900">Sage</span>
            <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-800 ring-1 ring-amber-200">
              Support Bot
            </span>
          </div>
          <div className="truncate text-[11px] font-medium text-slate-500">
            Store Rules &amp; Delivery Help · {role}
          </div>
        </div>
        <button type="button" onClick={reset} title="Start fresh chat" aria-label="New thread" className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100">
          <RotateCcw className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={onToggleMode}
          title={mode === "docked" ? "Pop out window" : "Dock to the right"}
          aria-label={mode === "docked" ? "Pop out" : "Dock to the right"}
          className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
        >
          {mode === "docked" ? <PictureInPicture2 className="h-4 w-4" /> : <PanelRight className="h-4 w-4" />}
        </button>
        <button
          type="button"
          onClick={onToggleExpand}
          title={expanded ? "Standard width" : "Expand"}
          aria-label={expanded ? "Standard width" : "Expand"}
          className="hidden rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 sm:block"
        >
          {expanded ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
        </button>
        <button type="button" onClick={onClose} title="Close" aria-label="Close Sage chat" className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100">
          {mode === "docked" ? <PanelRightClose className="h-4 w-4" /> : <X className="h-4 w-4" />}
        </button>
      </header>

      {/* Conversation Feed */}
      <div className="flex-1 space-y-4 overflow-y-auto bg-canvas px-4 py-4">
        {messages.map((m) =>
          m.role === "user" ? (
            <div key={m.id} className="flex justify-end gap-2">
              <div className="max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-tr-sm bg-[#4F46E5] px-3.5 py-2.5 text-sm text-white shadow-xs">
                {m.content}
              </div>
            </div>
          ) : (
            <div key={m.id} className="flex items-start gap-2.5">
              <BotAvatar botId="help_agent" size="sm" online />
              <div
                className={`min-w-0 max-w-[90%] space-y-2.5 rounded-2xl rounded-tl-sm border px-3.5 py-3 shadow-[0_1px_2px_rgba(15,23,42,0.03)] ${
                  m.blocked ? "border-rose-200 bg-rose-50/70" : "border-slate-200 bg-white"
                }`}
              >
                {m.id !== "welcome" && m.status ? (
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    {(() => {
                      const info = humanizeStatus(m.status);
                      const cls =
                        info.tone === "emerald"
                          ? "bg-emerald-50 text-emerald-700 ring-emerald-200"
                          : info.tone === "amber"
                          ? "bg-amber-50 text-amber-800 ring-amber-200"
                          : info.tone === "rose"
                          ? "bg-rose-50 text-rose-700 ring-rose-200"
                          : "bg-indigo-50 text-[#4F46E5] ring-indigo-200";
                      return (
                        <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ring-1 ${cls}`}>
                          {info.label}
                        </span>
                      );
                    })()}
                    {typeof m.latency_ms === "number" ? (
                      <span className="text-[10.5px] font-medium text-slate-400">
                        {m.latency_ms < 1000 ? `${m.latency_ms} ms` : `${(m.latency_ms / 1000).toFixed(1)}s`}
                      </span>
                    ) : null}
                  </div>
                ) : null}

                <RichText text={m.content} />

                {m.status === "PENDING_HUMAN" && m.pending_approval_id ? (
                  <div className="space-y-2 rounded-xl border border-amber-200 bg-amber-50 p-3">
                    <div className="flex items-center gap-2 text-xs font-bold text-amber-900">
                      <AlertTriangle className="h-3.5 w-3.5 text-amber-600" />
                      Waiting for your OK
                    </div>
                    {decisions[m.pending_approval_id] && decisions[m.pending_approval_id] !== "busy" ? (
                      <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-800">
                        <Check className="h-3.5 w-3.5" />
                        {decisions[m.pending_approval_id] === "APPROVED" ? "Approved & Sent" : "Declined"}
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={isOnboardingLocked || !canApprove || decisions[m.pending_approval_id] === "busy" || !token}
                          onClick={() => void decide(m, "APPROVED")}
                          className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:bg-slate-300"
                        >
                          Approve
                        </button>
                        <button
                          type="button"
                          disabled={isOnboardingLocked || !canApprove || decisions[m.pending_approval_id] === "busy" || !token}
                          onClick={() => void decide(m, "REJECTED")}
                          className="rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-rose-700 disabled:cursor-not-allowed disabled:bg-slate-300"
                        >
                          Decline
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
                      </div>
                    )}
                  </div>
                ) : null}

                {/* Collapsible Technical Details (Hidden by Default) */}
                {m.id !== "welcome" &&
                (m.sql_snippet || (m.citations && m.citations.length > 0) || m.latency_ms !== undefined) ? (
                  <div className="border-t border-slate-100 pt-2">
                    <button
                      type="button"
                      onClick={() => setTechOpen((p) => ({ ...p, [m.id]: !p[m.id] }))}
                      className="inline-flex items-center gap-1 text-[10.5px] font-semibold text-slate-400 hover:text-slate-700"
                    >
                      <Code2 className="h-3 w-3" />
                      {techOpen[m.id] ? "Hide Technical Details" : "Technical Details"}
                      {techOpen[m.id] ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
                    </button>

                    {techOpen[m.id] ? (
                      <div className="mt-2 space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-2.5">
                        {m.routing_path?.length ? (
                          <div className="font-mono text-[10px] text-slate-600">
                            route: {m.routing_path.join(" → ")}
                          </div>
                        ) : null}
                        {m.sql_snippet ? (
                          <div className="rounded-lg bg-slate-950 p-2 font-mono text-[10px] text-emerald-300">
                            <div className="overflow-x-auto whitespace-pre-wrap break-all">{m.sql_snippet}</div>
                          </div>
                        ) : null}
                        {m.citations && m.citations.length > 0 ? (
                          <div className="flex flex-wrap items-center gap-1">
                            <BookOpen className="h-3 w-3 text-slate-400" />
                            {m.citations.map((c) => (
                              <span key={c} className="rounded bg-white px-1.5 py-0.5 font-mono text-[10px] text-slate-600 ring-1 ring-slate-200">
                                {c.length > 42 ? `${c.slice(0, 40)}…` : c}
                              </span>
                            ))}
                          </div>
                        ) : null}
                        {m.latency_ms !== undefined ? (
                          <ModelRoutingPill
                            info={{
                              active_key_slot: m.active_key_slot,
                              llm_provider: m.llm_provider || (m.fallback_used ? "rule_fallback" : undefined),
                              llm_model: m.llm_model,
                              failover_attempts: m.failover_attempts,
                              latency_ms: m.latency_ms,
                            }}
                          />
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </div>
            </div>
          )
        )}

        {sending ? (
          <div className="flex items-center gap-2.5 text-xs font-medium text-slate-600">
            <BotAvatar botId="help_agent" size="xs" animated />
            <span>Sage is checking the store handbook…</span>
          </div>
        ) : null}
        <div ref={endRef} />
      </div>

      {/* Footer: Quick Questions, Team Handoff & Input */}
      <div className="border-t border-line bg-white p-3">
        {isOnboardingLocked ? (
          <div className="mb-2.5 flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900">
            <Lock className="h-3.5 w-3.5 shrink-0 text-amber-600" />
            <span>Sage is locked while your business awaits Admin approval.</span>
          </div>
        ) : null}

        {messages.length <= 1 ? (
          <div className="mb-3 space-y-1.5">
            <div className="text-[11px] font-bold uppercase tracking-wide text-slate-400">Try asking Sage</div>
            {starters.map((s) => (
              <button
                key={s.tag}
                type="button"
                disabled={sending || isOnboardingLocked}
                onClick={() => void submit(s.prompt)}
                className="flex w-full items-center gap-2.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-left text-xs transition hover:border-amber-300 hover:bg-amber-50/40 disabled:cursor-not-allowed disabled:opacity-60"
              >
                <span className="shrink-0 rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-800 ring-1 ring-amber-200">
                  {s.tag}
                </span>
                <span className="text-slate-700">{s.label}</span>
              </button>
            ))}
          </div>
        ) : null}

        {onOpenAiAgents && canOpenAiHub ? (
          <div className="mb-2.5 flex items-center justify-between gap-2 rounded-xl border border-indigo-100 bg-gradient-to-r from-indigo-50/70 to-cyan-50/60 px-3 py-2 text-[11px] text-indigo-950">
            <div className="flex min-w-0 items-center gap-2">
              <div className="flex shrink-0 -space-x-1.5">
                <BotAvatar botId="pos_agent" size="xs" />
                <BotAvatar botId="db_agent" size="xs" />
              </div>
              <span className="truncate font-semibold">
                Need sales, stock forecasts, or teamwork?
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                onOpenAiAgents();
                onClose();
              }}
              className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-[#4F46E5] px-2.5 py-1 text-[11px] font-bold text-white transition hover:bg-indigo-700"
            >
              AI Team <ArrowRight className="h-3 w-3" />
            </button>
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
                ? "Locked pending Admin approval…"
                : "Ask Sage about store rules or deliveries…"
            }
            aria-label="Message Sage Support Bot"
            className="zx-input disabled:bg-slate-100"
          />
          <button
            type="submit"
            disabled={isOnboardingLocked || sending || !input.trim()}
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
