"use client";

import React, { useState } from "react";
import {
  ArrowRight,
  ChevronDown,
  ChevronUp,
  Code2,
  Lock,
  MessageCircle,
  User,
} from "lucide-react";
import { AgentMessageRecord } from "@/types/erp";
import { BotAvatar } from "@/components/agents/BotAvatar";
import { getActorMeta, humanizeIntent } from "@/components/agents/botPersonas";

interface AgentMessageTimelineProps {
  messages?: AgentMessageRecord[];
  compact?: boolean;
}

function summarizeForHuman(
  intent?: string | null,
  payload?: Record<string, unknown>
): string {
  if (payload && typeof payload === "object") {
    const keys = ["summary", "message", "answer", "reason", "recommendation", "status"];
    for (const k of keys) {
      const val = payload[k];
      if (typeof val === "string" && val.trim().length > 0) {
        return val.length > 160 ? `${val.slice(0, 158)}…` : val;
      }
    }
    const sku = payload.sku ? String(payload.sku) : null;
    const qty = payload.quantity ?? payload.proposed_qty ?? payload.qty ?? null;
    if (sku && qty !== null) {
      return `Shared update for ${sku} (quantity: ${qty}).`;
    }
    if (sku) {
      return `Shared store update for ${sku}.`;
    }
  }
  const friendly = humanizeIntent(intent);
  return `${friendly} with the team.`;
}

export function AgentMessageTimeline({ messages, compact = false }: AgentMessageTimelineProps) {
  const [showJson, setShowJson] = useState(false);
  const [expandedIdx, setExpandedIdx] = useState<Record<number, boolean>>({});

  if (!messages || messages.length === 0) {
    return null;
  }

  return (
    <div className="space-y-3 rounded-2xl border border-indigo-100 bg-gradient-to-br from-indigo-50/50 via-white to-slate-50/70 p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
          <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-[#4F46E5] text-white">
            <MessageCircle className="h-3.5 w-3.5" />
          </span>
          <span>
            How the Bots Worked Together ({messages.length} {messages.length === 1 ? "step" : "steps"})
          </span>
        </div>

        <button
          type="button"
          onClick={() => setShowJson((v) => !v)}
          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-600 transition hover:bg-slate-50 hover:text-slate-900"
        >
          <Code2 className="h-3 w-3" />
          {showJson ? "Hide Technical JSON" : "Show Technical JSON"}
        </button>
      </div>

      <div className="space-y-2.5">
        {messages.map((msg, idx) => {
          const sender = getActorMeta(msg.sender);
          const receiver = getActorMeta(msg.receiver);
          const actionLabel = humanizeIntent(msg.intent);
          const summary = summarizeForHuman(msg.intent, msg.payload);
          const isOpen = showJson || Boolean(expandedIdx[idx]);

          return (
            <div
              key={`${msg.case_id || "msg"}-${idx}-${msg.sender}-${msg.receiver}`}
              className="rounded-xl border border-slate-200/85 bg-white p-3 shadow-[0_1px_2px_rgba(15,23,42,0.03)]"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  {/* Sender Avatar + Friendly Name */}
                  <div className="inline-flex items-center gap-1.5">
                    {sender.isHuman ? (
                      <span className="flex h-7 w-7 items-center justify-center rounded-xl bg-slate-900 text-white">
                        <User className="h-3.5 w-3.5" />
                      </span>
                    ) : (
                      <BotAvatar botId={msg.sender} size="xs" />
                    )}
                    <span className="text-xs font-bold text-slate-900">{sender.name}</span>
                  </div>

                  <ArrowRight className="h-3.5 w-3.5 text-slate-400" />

                  {/* Receiver Avatar + Friendly Name */}
                  <div className="inline-flex items-center gap-1.5">
                    {receiver.isHuman ? (
                      <span
                        className={`flex h-7 w-7 items-center justify-center rounded-xl ${
                          String(msg.receiver).toLowerCase().includes("approval")
                            ? "bg-amber-100 text-amber-800"
                            : "bg-slate-900 text-white"
                        }`}
                      >
                        {String(msg.receiver).toLowerCase().includes("approval") ? (
                          <Lock className="h-3.5 w-3.5" />
                        ) : (
                          <User className="h-3.5 w-3.5" />
                        )}
                      </span>
                    ) : (
                      <BotAvatar botId={msg.receiver} size="xs" />
                    )}
                    <span className="text-xs font-bold text-slate-900">{receiver.name}</span>
                  </div>

                  <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-[10.5px] font-semibold text-[#4F46E5] ring-1 ring-indigo-100">
                    {actionLabel}
                  </span>
                </div>

                {showJson ? (
                  <button
                    type="button"
                    onClick={() => setExpandedIdx((prev) => ({ ...prev, [idx]: !prev[idx] }))}
                    className="inline-flex items-center gap-1 text-[10.5px] font-semibold text-slate-500 hover:text-slate-900"
                  >
                    Step #{idx + 1}
                    {isOpen ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
                  </button>
                ) : (
                  <span className="text-[10.5px] font-medium text-slate-400">Step {idx + 1}</span>
                )}
              </div>

              {!compact ? (
                <p className="mt-2 rounded-lg bg-slate-50/80 px-3 py-2 text-xs leading-relaxed text-slate-700">
                  &ldquo;{summary}&rdquo;
                </p>
              ) : null}

              {isOpen ? (
                <pre className="mt-2 max-h-52 overflow-auto rounded-lg bg-slate-950 p-2.5 font-mono text-[10.5px] leading-relaxed text-emerald-300">
                  {JSON.stringify(
                    {
                      sender: msg.sender,
                      receiver: msg.receiver,
                      intent: msg.intent,
                      confidence: msg.confidence,
                      payload: msg.payload ?? {},
                      evidence: msg.evidence ?? [],
                    },
                    null,
                    2
                  )}
                </pre>
              ) : null}
            </div>
          );
        })}
      </div>
    </div>
  );
}
