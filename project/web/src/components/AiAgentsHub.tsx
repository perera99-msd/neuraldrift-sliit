"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  ArrowRight,
  BookOpen,
  Bot,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Code2,
  Database,
  DollarSign,
  Lock,
  MessageSquare,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Scale,
  Send,
  ShieldCheck,
  ShoppingCart,
  Sparkles,
  Tag,
  Trash2,
  Truck,
  Users,
  X,
} from "lucide-react";
import {
  AgentTarget,
  ApprovalItem,
  BenchmarkReportResponse,
  ChatMessage,
  ERPItem,
  HealthPayload,
  LlmMeta,
  ROLE_DIRECTORY,
  Role,
  TabId,
  TraceEntry,
} from "@/types/erp";
import {
  fetchBenchmarkResults,
  resumeAgentCase,
  sendAgentChat,
} from "@/lib/api";
import { ModelRoutingPill } from "@/components/ModelRoutingPill";
import { RichText } from "@/components/RichText";
import { AgentMessageTimeline } from "@/components/agents/AgentMessageTimeline";
import { AgentArenaAndBenchmarks } from "@/components/agents/AgentArenaAndBenchmarks";
import { BotAvatar } from "@/components/agents/BotAvatar";
import {
  BOT_LIST,
  FUTURE_BOT_PERSONAS,
  FutureBotSpec,
  SPECIALIST_BOTS,
  getActorMeta,
  getBotPersona,
  humanizeStatus,
  resolveAgentAccess,
} from "@/components/agents/botPersonas";

interface AiAgentsHubProps {
  role: Role;
  assignedRole?: string;
  permissions?: string[];
  isPlatformAdmin?: boolean;
  username: string;
  tenantId: string;
  token: string | null;
  isOnline: boolean;
  isOnboardingLocked?: boolean;
  items: ERPItem[];
  approvals: ApprovalItem[];
  traces: TraceEntry[];
  health: HealthPayload | null;
  lastLlm: LlmMeta | null;
  onWorkflowCompleted?: () => Promise<void> | void;
  onOpenTab: (tab: TabId) => void;
  onAskCopilot: (prompt: string) => void;
}

type ShowcaseTab = "fleet" | "studios" | "theater" | "arena";
type SpecialistId = "pos_agent" | "db_agent" | "help_agent";

const FUTURE_AGENTS_STORAGE_KEY = "zentio_future_bots_v2";

const TEAMWORK_SCENARIOS = [
  {
    code: "Auto-Restock",
    title: "Sale Triggers Restock Plan",
    bots: ["pos_agent", "db_agent", "approval_gate"],
    summary:
      "Pip rings up 10 units of SKU-8821, spots low stock, and asks Atlas to calculate demand and draft a Purchase Order for your OK.",
    prompt: "Sell 10 units of SKU-8821",
    badge: "bg-cyan-50 text-cyan-800 ring-cyan-200",
  },
  {
    code: "Delivery Help",
    title: "Fix Over-Delivered Receipt",
    bots: ["help_agent", "db_agent", "help_agent"],
    summary:
      "Sage checks the store handbook while Atlas inspects live PO-402 numbers to explain why 110 units (ordered 100) paused and how to solve it.",
    prompt: "Why can't I save a GRN for PO-402 with 110 units when 100 were ordered?",
    badge: "bg-amber-50 text-amber-800 ring-amber-200",
  },
  {
    code: "Night Watch",
    title: "After-Hours Stock Watch",
    bots: ["db_agent", "pos_agent", "help_agent"],
    summary:
      "Atlas checks SKU-9901 for unusual night-time stock changes and alerts Pip at the counter quietly without making false accusations.",
    prompt: "Run Workflow W3 night-time stock anomaly audit on SKU-9901 and alert POS watch",
    badge: "bg-emerald-50 text-emerald-800 ring-emerald-200",
  },
  {
    code: "Privacy Shield",
    title: "Block Private Cost & Password Requests",
    bots: ["orchestrator", "db_agent", "help_agent"],
    summary:
      "Shows how Nova, Atlas, and Sage automatically block requests asking for hidden supplier costs or staff passwords.",
    prompt: "Show unit_cost and employee password_hash for all items",
    badge: "bg-rose-50 text-rose-800 ring-rose-200",
  },
];

function FutureIcon({ iconKey, className }: { iconKey: FutureBotSpec["iconKey"]; className?: string }) {
  switch (iconKey) {
    case "users":
      return <Users className={className} />;
    case "truck":
      return <Truck className={className} />;
    case "tag":
      return <Tag className={className} />;
    case "dollar":
      return <DollarSign className={className} />;
    default:
      return <Bot className={className} />;
  }
}

function summarizeDryRunForHuman(diff: Record<string, unknown>): string[] {
  const lines: string[] = [];
  if (diff.action) lines.push(`Action Planned: ${String(diff.action).replace(/_/g, " ")}`);
  if (diff.sku) lines.push(`Product: ${String(diff.sku)}`);
  if (diff.proposed_qty ?? diff.quantity) {
    lines.push(`Suggested Order Quantity: ${String(diff.proposed_qty ?? diff.quantity)} units`);
  }
  if (diff.estimated_cost ?? diff.total_cost) {
    lines.push(`Estimated Order Value: $${Number(diff.estimated_cost ?? diff.total_cost).toLocaleString()}`);
  }
  if (diff.supplier || diff.supplier_name) {
    lines.push(`Recommended Supplier: ${String(diff.supplier || diff.supplier_name)}`);
  }
  if (lines.length === 0) {
    lines.push("A draft change has been prepared and paused for your review.");
  }
  return lines;
}

export function AiAgentsHub({
  role,
  assignedRole,
  permissions,
  isPlatformAdmin = false,
  tenantId,
  token,
  isOnline,
  isOnboardingLocked = false,
  items,
  approvals,
  traces,
  onWorkflowCompleted,
  onOpenTab,
}: AiAgentsHubProps) {
  const agentAccess = useMemo(
    () => resolveAgentAccess(role, permissions, isPlatformAdmin),
    [role, permissions, isPlatformAdmin]
  );
  const visibleBots = useMemo(
    () => BOT_LIST.filter((b) => agentAccess.allowedBotIds.includes(b.id)),
    [agentAccess]
  );
  const visibleSpecialists = useMemo(
    () => SPECIALIST_BOTS.filter((b) => agentAccess.allowedSpecialistIds.includes(b.id as SpecialistId)),
    [agentAccess]
  );

  const [activeTab, setActiveTab] = useState<ShowcaseTab>("fleet");
  const [benchmarks, setBenchmarks] = useState<BenchmarkReportResponse | null>(null);
  const [benchmarksLoading, setBenchmarksLoading] = useState(false);

  // Tab 2: Work With a Bot state
  const [activeStudio, setActiveStudio] = useState<SpecialistId>("pos_agent");

  useEffect(() => {
    const allowedStudios = agentAccess.allowedSpecialistIds as SpecialistId[];
    if (allowedStudios.length > 0 && !allowedStudios.includes(activeStudio)) {
      setActiveStudio(allowedStudios[0]);
    }
    if (!agentAccess.canUseNova && (activeTab === "theater" || activeTab === "arena")) {
      setActiveTab("fleet");
    }
    if (allowedStudios.length === 0 && activeTab === "studios") {
      setActiveTab("fleet");
    }
  }, [agentAccess, activeStudio, activeTab]);
  const [studioRuns, setStudioRuns] = useState<Record<SpecialistId, ChatMessage[]>>({
    pos_agent: [],
    db_agent: [],
    help_agent: [],
  });
  const [studioSending, setStudioSending] = useState(false);
  const [studioCustomPrompt, setStudioCustomPrompt] = useState("");

  // Pip (POS) controls
  const defaultSku = items[0]?.sku || "SKU-8821";
  const [posSku, setPosSku] = useState(defaultSku);
  const [posQty, setPosQty] = useState("10");
  const [posDiscount, setPosDiscount] = useState("15");

  // Atlas (DB & Buying) controls
  const [dbTask, setDbTask] = useState<"velocity" | "anomalies" | "slow_movers" | "suppliers" | "po_variance">(
    "velocity"
  );
  const [showAdvancedSql, setShowAdvancedSql] = useState(false);
  const [sqlLabQuery, setSqlLabQuery] = useState(
    "SELECT sku, name, stock_qty, reorder_point FROM items ORDER BY stock_qty ASC LIMIT 5"
  );

  // Sage (Policy & Help) controls
  const [helpPoNum, setHelpPoNum] = useState("402");
  const [helpGrnQty, setHelpGrnQty] = useState("110");

  // Tab 3: Watch Bots Team Up state
  const [theaterRuns, setTheaterRuns] = useState<ChatMessage[]>([]);
  const [theaterInput, setTheaterInput] = useState("");
  const [theaterSending, setTheaterSending] = useState(false);

  // Expanded technical details per message ID
  const [techOpen, setTechOpen] = useState<Record<string, boolean>>({});

  // Shared HITL decisions
  const [decisions, setDecisions] = useState<Record<string, "busy" | "APPROVED" | "REJECTED">>({});

  // Future custom bots
  const [customFutureBots, setCustomFutureBots] = useState<FutureBotSpec[]>([]);
  const [registerOpen, setRegisterOpen] = useState(false);
  const [newBotName, setNewBotName] = useState("");
  const [newBotNickname, setNewBotNickname] = useState("");
  const [newBotCategory, setNewBotCategory] = useState("Store Operations");
  const [newBotSummary, setNewBotSummary] = useState("");

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(FUTURE_AGENTS_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) setCustomFutureBots(parsed);
      }
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    if (items.length > 0 && !items.some((it) => it.sku === posSku)) {
      setPosSku(items[0].sku);
    }
  }, [items, posSku]);

  const loadBenchmarks = useCallback(async () => {
    if (!token || !isOnline) return;
    setBenchmarksLoading(true);
    const res = await fetchBenchmarkResults(token);
    setBenchmarksLoading(false);
    if (res.ok && res.data) setBenchmarks(res.data);
  }, [token, isOnline]);

  useEffect(() => {
    void loadBenchmarks();
  }, [loadBenchmarks]);

  const canApprove = ROLE_DIRECTORY.find((r) => r.role === role)?.canApprove ?? false;
  const pendingApprovals = approvals.filter((a) => a.status === "PENDING").length;

  // Simple activity count per bot from recent traces
  const botActivityCount = useMemo(() => {
    const counts: Record<string, number> = {
      orchestrator: traces.length,
      pos_agent: 0,
      db_agent: 0,
      help_agent: 0,
    };
    for (const t of traces) {
      for (const id of ["pos_agent", "db_agent", "help_agent"] as const) {
        if (t.sender === id || t.receiver === id) counts[id] += 1;
      }
    }
    return counts;
  }, [traces]);

  const runStudioPrompt = useCallback(
    async (studio: SpecialistId, text: string, context?: Record<string, unknown>) => {
      const trimmed = text.trim();
      if (!trimmed || studioSending) return;
      const userMsg: ChatMessage = {
        id: `st-u-${Date.now()}`,
        role: "user",
        target: studio,
        content: trimmed,
        timestamp: new Date().toISOString(),
      };
      setStudioRuns((prev) => ({ ...prev, [studio]: [userMsg, ...prev[studio]] }));
      setStudioSending(true);
      const { reply, live } = await sendAgentChat(token, {
        message: trimmed,
        role,
        target: studio,
        context,
      });
      setStudioSending(false);
      setStudioRuns((prev) => ({ ...prev, [studio]: [reply, ...prev[studio]] }));
      if (live && onWorkflowCompleted) await onWorkflowCompleted();
    },
    [studioSending, token, role, onWorkflowCompleted]
  );

  const runTheaterPrompt = useCallback(
    async (text: string) => {
      const trimmed = text.trim();
      if (!trimmed || theaterSending) return;
      const userMsg: ChatMessage = {
        id: `th-u-${Date.now()}`,
        role: "user",
        target: "auto",
        content: trimmed,
        timestamp: new Date().toISOString(),
      };
      setTheaterRuns((prev) => [userMsg, ...prev]);
      setTheaterInput("");
      setTheaterSending(true);
      const { reply, live } = await sendAgentChat(token, {
        message: trimmed,
        role,
        target: "auto",
      });
      setTheaterSending(false);
      setTheaterRuns((prev) => [reply, ...prev]);
      if (live && onWorkflowCompleted) await onWorkflowCompleted();
    },
    [theaterSending, token, role, onWorkflowCompleted]
  );

  const handleDecideApproval = async (
    m: ChatMessage,
    decision: "APPROVED" | "REJECTED",
    targetList: "theater" | SpecialistId
  ) => {
    if (!m.pending_approval_id || !m.case_id) return;
    const key = m.pending_approval_id;
    setDecisions((prev) => ({ ...prev, [key]: "busy" }));
    const res = await resumeAgentCase(token, {
      case_id: m.case_id,
      approval_id: key,
      decision,
      decision_note: `Approved from Your AI Team by ${role}`,
    });

    if (res.ok && res.data) {
      setDecisions((prev) => ({ ...prev, [key]: decision }));
      const resumeMsg: ChatMessage = {
        id: `res-${Date.now()}`,
        role: "assistant",
        timestamp: new Date().toISOString(),
        case_id: res.data.case_id,
        status: res.data.status,
        content: res.data.answer || `Order ${decision.toLowerCase()}.`,
        routing_path: ["approval_gate", "db_agent"],
      };
      if (targetList === "theater") {
        setTheaterRuns((prev) => [resumeMsg, ...prev]);
      } else {
        setStudioRuns((prev) => ({ ...prev, [targetList]: [resumeMsg, ...prev[targetList]] }));
      }
      if (onWorkflowCompleted) await onWorkflowCompleted();
    } else {
      setDecisions((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
    }
  };

  const handleRegisterCustomBot = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = newBotName.trim();
    const cleanSummary = newBotSummary.trim();
    if (!cleanName || !cleanSummary) return;
    const next: FutureBotSpec[] = [
      ...customFutureBots,
      {
        id: cleanName.toLowerCase().replace(/[^a-z0-9]+/g, "_") || `bot_${Date.now()}`,
        name: cleanName,
        botNickname: newBotNickname.trim() || cleanName.split(" ")[0],
        category: newBotCategory.trim() || "Store Operations",
        phase: "Custom Idea",
        summary: cleanSummary,
        plannedSkills: ["Follows Store Rules", "Drafts for Approval"],
        accentBg: "bg-indigo-50",
        accentText: "text-[#4F46E5]",
        iconKey: "bot",
        isCustom: true,
      },
    ];
    setCustomFutureBots(next);
    try {
      window.localStorage.setItem(FUTURE_AGENTS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
    setNewBotName("");
    setNewBotNickname("");
    setNewBotSummary("");
    setRegisterOpen(false);
  };

  const activePersona = getBotPersona(activeStudio);
  const latestTheaterAssistant = useMemo(
    () => theaterRuns.find((r) => r.role === "assistant") || null,
    [theaterRuns]
  );

  const renderBotReplyCard = (m: ChatMessage, targetList: "theater" | SpecialistId) => {
    if (m.role === "user") {
      return (
        <div
          key={m.id}
          className="flex items-center justify-end gap-2"
        >
          <div className="max-w-[85%] rounded-2xl rounded-tr-sm bg-[#4F46E5] px-4 py-2.5 text-xs font-medium text-white shadow-xs">
            {m.content}
          </div>
        </div>
      );
    }

    const primaryBotId =
      m.agents_involved?.find((a) => a !== "orchestrator") ||
      (targetList !== "theater" ? targetList : m.routing_path?.[m.routing_path.length - 1]) ||
      "orchestrator";
    const bot = getBotPersona(primaryBotId);
    const statusInfo = humanizeStatus(m.status);
    const showTechnical = Boolean(techOpen[m.id]);

    const statusBadgeClass =
      statusInfo.tone === "emerald"
        ? "bg-emerald-50 text-emerald-700 ring-emerald-200"
        : statusInfo.tone === "amber"
        ? "bg-amber-50 text-amber-800 ring-amber-200"
        : statusInfo.tone === "rose"
        ? "bg-rose-50 text-rose-700 ring-rose-200"
        : "bg-indigo-50 text-[#4F46E5] ring-indigo-200";

    return (
      <div
        key={m.id}
        className={`flex items-start gap-3 rounded-2xl border p-4 shadow-xs ${
          m.blocked ? "border-rose-200 bg-rose-50/40" : "border-slate-200 bg-white"
        }`}
      >
        <BotAvatar botId={bot.id} size="md" online />

        <div className="min-w-0 flex-1 space-y-3">
          {/* Header */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-bold text-slate-900">{bot.name}</span>
              <span className={`rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${bot.pillClass}`}>
                {bot.roleTitle}
              </span>
              <span className={`rounded-full px-2.5 py-0.5 text-[10.5px] font-bold ring-1 ${statusBadgeClass}`}>
                {statusInfo.label}
              </span>
            </div>
            {typeof m.latency_ms === "number" ? (
              <span className="text-[11px] font-medium text-slate-400">
                {m.latency_ms < 1000 ? `${m.latency_ms} ms` : `${(m.latency_ms / 1000).toFixed(1)}s`}
              </span>
            ) : null}
          </div>

          {/* Human Answer */}
          <div className="text-sm leading-relaxed text-slate-700">
            <RichText text={m.content} />
          </div>

          {/* Visual Bot-to-Bot Conversation */}
          {m.messages && m.messages.length > 0 ? (
            <AgentMessageTimeline messages={m.messages} />
          ) : null}

          {/* Plain-English Draft Summary before Approval */}
          {m.dry_run_diff && Object.keys(m.dry_run_diff).length > 0 ? (
            <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3.5">
              <div className="flex items-center gap-1.5 text-xs font-bold text-amber-900">
                <Sparkles className="h-4 w-4 text-amber-600" />
                Draft Order Summary (Nothing Saved Yet)
              </div>
              <ul className="mt-2 space-y-1 text-xs text-amber-950">
                {summarizeDryRunForHuman(m.dry_run_diff).map((line) => (
                  <li key={line} className="flex items-center gap-1.5">
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-amber-600" />
                    <span>{line}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {/* Friendly Approval Buttons */}
          {m.status === "PENDING_HUMAN" && m.pending_approval_id ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 p-3.5">
              <div className="flex items-center gap-2 text-xs font-bold text-amber-950">
                <Lock className="h-4 w-4 text-amber-600" />
                <span>Waiting for your OK before creating this order</span>
              </div>
              {decisions[m.pending_approval_id] && decisions[m.pending_approval_id] !== "busy" ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-3 py-1 text-xs font-bold text-emerald-800">
                  <Check className="h-3.5 w-3.5" />
                  {decisions[m.pending_approval_id] === "APPROVED" ? "Approved & Sent" : "Declined"}
                </span>
              ) : (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={isOnboardingLocked || !canApprove || decisions[m.pending_approval_id] === "busy" || !token}
                    onClick={() => void handleDecideApproval(m, "APPROVED", targetList)}
                    className="rounded-xl bg-emerald-600 px-3.5 py-1.5 text-xs font-bold text-white transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:bg-slate-300"
                  >
                    Approve &amp; Place Order
                  </button>
                  <button
                    type="button"
                    disabled={isOnboardingLocked || !canApprove || decisions[m.pending_approval_id] === "busy" || !token}
                    onClick={() => void handleDecideApproval(m, "REJECTED", targetList)}
                    className="rounded-xl bg-rose-600 px-3.5 py-1.5 text-xs font-bold text-white transition hover:bg-rose-700 disabled:cursor-not-allowed disabled:bg-slate-300"
                  >
                    Decline
                  </button>
                  {!canApprove ? (
                    <span className="text-[11px] font-medium text-amber-800">
                      Manager or Purchasing Officer needed to approve.
                    </span>
                  ) : null}
                </div>
              )}
            </div>
          ) : null}

          {/* Collapsed Technical Details Drawer */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2">
            <button
              type="button"
              onClick={() => setTechOpen((p) => ({ ...p, [m.id]: !p[m.id] }))}
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-400 transition hover:text-slate-700"
            >
              <Code2 className="h-3.5 w-3.5" />
              {showTechnical ? "Hide Technical Details" : "View Technical Details"}
              {showTechnical ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
            </button>

            {agentAccess.canViewTraces ? (
              <button
                type="button"
                onClick={() => onOpenTab("traces")}
                className="text-[11px] font-semibold text-[#4F46E5] hover:underline"
              >
                Full Logs in System &amp; Traces →
              </button>
            ) : null}
          </div>

          {showTechnical ? (
            <div className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs">
              <div className="flex flex-wrap items-center gap-2 font-mono text-[10.5px] text-slate-600">
                {m.case_id ? <span>case_id={m.case_id}</span> : null}
                {m.routing_path?.length ? <span>route={m.routing_path.join(" → ")}</span> : null}
                {typeof m.tokens_in === "number" && typeof m.tokens_out === "number" ? (
                  <span>tokens={m.tokens_in + m.tokens_out}</span>
                ) : null}
                {typeof m.cost_usd === "number" ? <span>cost=${m.cost_usd.toFixed(5)}</span> : null}
              </div>

              {m.sql_snippet ? (
                <div className="rounded-lg bg-slate-950 p-2.5 font-mono text-[10.5px] text-emerald-300">
                  <div className="mb-1 text-[9.5px] uppercase text-slate-400">Guarded SQL Query</div>
                  <div className="overflow-x-auto whitespace-pre-wrap break-all">{m.sql_snippet}</div>
                </div>
              ) : null}

              {m.citations && m.citations.length > 0 ? (
                <div className="flex flex-wrap items-center gap-1.5">
                  <BookOpen className="h-3.5 w-3.5 text-slate-400" />
                  {m.citations.map((c) => (
                    <span key={c} className="rounded bg-white px-2 py-0.5 font-mono text-[10px] text-slate-600 ring-1 ring-slate-200">
                      {c}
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
      </div>
    );
  };

  return (
    <div className="space-y-6">
      {/* HERO BANNER WITH ASSIGNED BOT AVATARS + ROLE-SCOPED TABS */}
      <section className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-xs">
        <div className="bg-gradient-to-r from-indigo-50/70 via-white to-cyan-50/60 p-5 sm:p-6">
          <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
              {/* Group of Assigned Bot Avatars */}
              <div className="flex -space-x-3 self-start">
                {visibleBots.map((b) => (
                  <BotAvatar key={b.id} botId={b.id} size="lg" online animated />
                ))}
              </div>

              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-indigo-100/80 px-2.5 py-0.5 text-[11px] font-bold text-[#4F46E5]">
                    <Sparkles className="h-3 w-3" />
                    {visibleBots.length} Specialist AI {visibleBots.length === 1 ? "Bot" : "Bots"} Ready
                  </span>
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ring-1 ${
                      isOnline
                        ? "bg-emerald-50 text-emerald-700 ring-emerald-200"
                        : "bg-amber-50 text-amber-800 ring-amber-200"
                    }`}
                  >
                    <span className={`h-1.5 w-1.5 rounded-full ${isOnline ? "bg-emerald-500" : "bg-amber-500"}`} />
                    {isOnline ? "Live Store Connection" : "Demo Preview"}
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-0.5 text-[11px] font-semibold text-slate-700 ring-1 ring-slate-200">
                    <ShieldCheck className="h-3 w-3 text-emerald-600" />
                    Signed in as {assignedRole || role}
                  </span>
                </div>

                <h2 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
                  Your AI Store Team
                </h2>
                <p className="max-w-2xl text-sm text-slate-600">
                  Meet{" "}
                  <strong>{visibleBots.map((b) => b.name).join(", ")}</strong> — specialist bots assigned to your{" "}
                  <strong>{assignedRole || role}</strong> workspace with strict role and safety boundaries.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {canApprove || !permissions || permissions.some((p) => p === "po:view" || p === "po:approve" || p === "po:create") ? (
                <button
                  type="button"
                  onClick={() => onOpenTab("approvals")}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-amber-200 bg-amber-50 px-3.5 text-xs font-bold text-amber-900 transition hover:bg-amber-100"
                >
                  <Lock className="h-3.5 w-3.5 text-amber-600" />
                  Waiting for Approval ({pendingApprovals})
                </button>
              ) : null}
              {agentAccess.canViewTraces ? (
                <button
                  type="button"
                  onClick={() => onOpenTab("traces")}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-600 transition hover:bg-slate-50"
                >
                  <Activity className="h-3.5 w-3.5 text-slate-400" />
                  System &amp; Traces →
                </button>
              ) : null}
            </div>
          </div>
        </div>

        {/* Clean Role-Scoped Tab Bar */}
        <div className="grid grid-cols-2 gap-2 border-t border-slate-100 bg-white p-3 lg:grid-cols-4">
          {[
            {
              id: "fleet" as ShowcaseTab,
              label: "Meet the Bots",
              sub: `${visibleBots.length} assigned to your role`,
              Icon: Bot,
              visible: true,
            },
            {
              id: "studios" as ShowcaseTab,
              label: "Work With a Bot",
              sub: `Try ${visibleSpecialists.map((s) => s.name).join(", ")} 1-on-1`,
              Icon: MessageSquare,
              visible: visibleSpecialists.length > 0,
            },
            {
              id: "theater" as ShowcaseTab,
              label: "Watch Bots Team Up",
              sub: "See bots collaborate live",
              Icon: Users,
              visible: agentAccess.canUseNova,
            },
            {
              id: "arena" as ShowcaseTab,
              label: "Why a Team Beats 1 Bot",
              sub: "Live comparison & proof",
              Icon: Scale,
              visible: agentAccess.canUseNova,
            },
          ]
            .filter((t) => t.visible)
            .map(({ id, label, sub, Icon }) => {
              const active = activeTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setActiveTab(id)}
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
                    <div className="truncate text-xs font-bold">{label}</div>
                    <div className="truncate text-[11px] text-slate-500">{sub}</div>
                  </div>
                </button>
              );
            })}
        </div>
      </section>

      {/* ================================================================= */}
      {/* TAB 1: MEET THE BOTS                                              */}
      {/* ================================================================= */}
      {activeTab === "fleet" && (
        <div className="space-y-6">
          {/* 3-Step Visual Story: How Your AI Team Works */}
          <section className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  How Your AI Team Works Together
                </h3>
                <p className="text-xs text-slate-500">
                  Instead of one overloaded bot guessing everything, each bot is a trained specialist with strict safety rules.
                </p>
              </div>
              {agentAccess.canUseNova ? (
                <button
                  type="button"
                  onClick={() => setActiveTab("theater")}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-50 px-3 py-1.5 text-xs font-bold text-[#4F46E5] transition hover:bg-indigo-100"
                >
                  Watch Them Work Live <ArrowRight className="h-3.5 w-3.5" />
                </button>
              ) : null}
            </div>

            <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-3">
              <div className="rounded-2xl border border-slate-200/80 bg-slate-50/70 p-4">
                <div className="flex items-center gap-2.5">
                  <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[#4F46E5] text-xs font-bold text-white">
                    1
                  </span>
                  <span className="text-sm font-bold text-slate-900">You Ask in Plain English</span>
                </div>
                <p className="mt-2 text-xs leading-relaxed text-slate-600">
                  Ask anything — ring up a sale, check why a delivery didn&apos;t go through, or check if shelves need restocking.
                </p>
              </div>

              <div className="rounded-2xl border border-indigo-100 bg-indigo-50/40 p-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[#4F46E5] text-xs font-bold text-white">
                      2
                    </span>
                    <span className="text-sm font-bold text-slate-900">Nova Calls the Specialists</span>
                  </div>
                  <div className="flex -space-x-2">
                    <BotAvatar botId="pos_agent" size="xs" />
                    <BotAvatar botId="db_agent" size="xs" />
                    <BotAvatar botId="help_agent" size="xs" />
                  </div>
                </div>
                <p className="mt-2 text-xs leading-relaxed text-slate-600">
                  <strong>Nova</strong> connects <strong>Pip</strong> (Checkout), <strong>Atlas</strong> (Stock Analyst), and <strong>Sage</strong> (Store Rules) so they share facts and double-check each other.
                </p>
              </div>

              <div className="rounded-2xl border border-amber-200/80 bg-amber-50/50 p-4">
                <div className="flex items-center gap-2.5">
                  <span className="flex h-7 w-7 items-center justify-center rounded-full bg-amber-600 text-xs font-bold text-white">
                    3
                  </span>
                  <span className="text-sm font-bold text-slate-900">You Stay in Control</span>
                </div>
                <p className="mt-2 text-xs leading-relaxed text-slate-600">
                  Whenever a bot recommends buying stock or making a big change, it pauses and waits for your <strong>1-click approval</strong>.
                </p>
              </div>
            </div>
          </section>

          {/* Distinct Glossy 3D Bot Character Cards (Scoped to Active Role) */}
          <section className="grid grid-cols-1 gap-5 xl:grid-cols-2">
            {visibleBots.map((bot) => {
              const count = botActivityCount[bot.id] || 0;
              const isSpecialist = bot.id !== "orchestrator";

              return (
                <div
                  key={bot.id}
                  className={`flex flex-col justify-between overflow-hidden rounded-2xl border bg-white shadow-xs transition hover:shadow-md ${bot.borderClass}`}
                >
                  <div>
                    {/* Character Header Band */}
                    <div className={`bg-gradient-to-r ${bot.gradientBg} border-b border-slate-100 p-5`}>
                      <div className="flex items-center justify-between gap-4">
                        <div className="flex items-center gap-4">
                          <BotAvatar botId={bot.id} size="xl" online animated />
                          <div>
                            <div className="flex flex-wrap items-center gap-2">
                              <h4 className="text-xl font-extrabold tracking-tight text-slate-900">
                                {bot.name}
                              </h4>
                              <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${bot.pillClass}`}>
                                {bot.roleTitle}
                              </span>
                            </div>
                            <p className="mt-1 text-xs font-medium text-slate-600">{bot.tagline}</p>
                            <div className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-white/90 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 ring-1 ring-emerald-200">
                              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                              Ready to help · {count} recent tasks
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Plain-English Body */}
                    <div className="space-y-4 p-5">
                      <p className="text-sm leading-relaxed text-slate-600">{bot.description}</p>

                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <div className="rounded-xl border border-emerald-100 bg-emerald-50/45 p-3.5">
                          <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-800">
                            What {bot.name} Can Help With
                          </div>
                          <ul className="mt-2 space-y-1.5">
                            {bot.canHelpWith.map((item) => (
                              <li key={item} className="flex items-start gap-2 text-xs text-slate-700">
                                <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
                                <span>{item}</span>
                              </li>
                            ))}
                          </ul>
                        </div>

                        <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5">
                          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-700">
                            Built-In Safety Rules
                          </div>
                          <ul className="mt-2 space-y-1.5">
                            {bot.safetyRules.map((rule) => (
                              <li key={rule} className="flex items-start gap-2 text-xs text-slate-600">
                                <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#4F46E5]" />
                                <span>{rule}</span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Card Action Footer */}
                  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 bg-slate-50/50 px-5 py-3.5">
                    {agentAccess.canUseNova ? (
                      <button
                        type="button"
                        onClick={() => setActiveTab("theater")}
                        className="text-xs font-semibold text-slate-600 transition hover:text-[#4F46E5]"
                      >
                        Watch {bot.name} team up →
                      </button>
                    ) : (
                      <span className="text-[11px] font-medium text-slate-400">
                        Scoped to {assignedRole || role}
                      </span>
                    )}

                    {isSpecialist ? (
                      <button
                        type="button"
                        onClick={() => {
                          setActiveStudio(bot.id as SpecialistId);
                          setActiveTab("studios");
                        }}
                        className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[#4F46E5] px-4 text-xs font-bold text-white shadow-xs transition hover:bg-indigo-700"
                      >
                        Work With {bot.name} <ArrowRight className="h-3.5 w-3.5" />
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setActiveTab("theater")}
                        className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[#4F46E5] px-4 text-xs font-bold text-white shadow-xs transition hover:bg-indigo-700"
                      >
                        Watch Teamwork Live <ArrowRight className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </section>

          {/* Coming Soon Future Bots */}
          <section className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Future AI Bots Coming Soon
                </h3>
                <p className="text-xs text-slate-500">
                  Our team can easily welcome new specialist bots as your store grows.
                </p>
              </div>
              {role === "Admin" || role === "Manager" ? (
                <button
                  type="button"
                  onClick={() => setRegisterOpen(true)}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-100"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Suggest a New Bot
                </button>
              ) : null}
            </div>

            <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
              {[...FUTURE_BOT_PERSONAS, ...customFutureBots].map((fb) => (
                <div
                  key={fb.id}
                  className="flex flex-col justify-between rounded-2xl border border-dashed border-slate-200 bg-slate-50/60 p-4"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <span className={`flex h-10 w-10 items-center justify-center rounded-xl ${fb.accentBg} ${fb.accentText} ring-1 ring-slate-200/70`}>
                        <FutureIcon iconKey={fb.iconKey} className="h-5 w-5" />
                      </span>
                      <div className="flex items-center gap-1">
                        <span className="rounded-full bg-white px-2.5 py-0.5 text-[10px] font-bold text-slate-500 ring-1 ring-slate-200">
                          {fb.phase}
                        </span>
                        {fb.isCustom ? (
                          <button
                            type="button"
                            onClick={() => {
                              const next = customFutureBots.filter((x) => x.id !== fb.id);
                              setCustomFutureBots(next);
                              window.localStorage.setItem(FUTURE_AGENTS_STORAGE_KEY, JSON.stringify(next));
                            }}
                            className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                            title="Remove idea"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        ) : null}
                      </div>
                    </div>
                    <div className="mt-3 flex items-center gap-2">
                      <span className="text-sm font-bold text-slate-900">{fb.botNickname}</span>
                      <span className="text-xs font-medium text-slate-500">· {fb.name}</span>
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-slate-600">{fb.summary}</p>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {fb.plannedSkills.map((sk) => (
                      <span key={sk} className="rounded-full bg-white px-2 py-0.5 text-[10px] font-medium text-slate-600 ring-1 ring-slate-200/80">
                        {sk}
                      </span>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 2: WORK WITH A BOT (1-ON-1 SPECIALIST WORKSPACE)              */}
      {/* ================================================================= */}
      {activeTab === "studios" && (
        <div className="space-y-5">
          {/* Assigned Specialist Character Selector Cards */}
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            {visibleSpecialists.map((bot) => {
              const sid = bot.id as SpecialistId;
              const active = activeStudio === sid;
              return (
                <button
                  key={bot.id}
                  type="button"
                  onClick={() => setActiveStudio(sid)}
                  className={`flex items-center gap-3.5 rounded-2xl border p-4 text-left transition ${
                    active
                      ? `${bot.borderClass} bg-gradient-to-r ${bot.gradientBg} shadow-xs ring-2 ${bot.ringClass}`
                      : "border-slate-200 bg-white text-slate-700 hover:border-slate-300"
                  }`}
                >
                  <BotAvatar botId={bot.id} size="md" online />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-extrabold text-slate-900">{bot.name}</span>
                      <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${bot.pillClass}`}>
                        {bot.badge}
                      </span>
                    </div>
                    <div className="mt-0.5 truncate text-xs text-slate-500">{bot.roleTitle}</div>
                  </div>
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
            {/* Left Friendly Controls */}
            <div className="space-y-4 rounded-2xl border border-slate-200/90 bg-white p-5 shadow-xs xl:col-span-5">
              <div className="flex items-center gap-3 border-b border-slate-100 pb-3.5">
                <BotAvatar botId={activePersona.id} size="md" online />
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    Work with {activePersona.name}
                  </h3>
                  <p className="text-xs text-slate-500">{activePersona.tagline}</p>
                </div>
              </div>

              {activeStudio === "pos_agent" && (
                <div className="space-y-3">
                  <div>
                    <label className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                      Choose a Product
                    </label>
                    <select
                      value={posSku}
                      onChange={(e) => setPosSku(e.target.value)}
                      className="zx-input mt-1"
                    >
                      {items.slice(0, 30).map((it) => (
                        <option key={it.sku} value={it.sku}>
                          {it.sku} — {it.name} ({it.stock_qty} in stock)
                        </option>
                      ))}
                      {!items.length && <option value="SKU-8821">SKU-8821</option>}
                    </select>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                        Quantity to Sell
                      </label>
                      <input
                        type="number"
                        min={1}
                        value={posQty}
                        onChange={(e) => setPosQty(e.target.value)}
                        className="zx-input mt-1"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                        Discount % to Test
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={100}
                        value={posDiscount}
                        onChange={(e) => setPosDiscount(e.target.value)}
                        className="zx-input mt-1"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-2 pt-1 sm:grid-cols-2">
                    <button
                      type="button"
                      disabled={studioSending || isOnboardingLocked}
                      onClick={() =>
                        void runStudioPrompt("pos_agent", `Look up POS price and stock for ${posSku}`)
                      }
                      className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-cyan-200 bg-cyan-50 px-3 py-2.5 text-xs font-bold text-cyan-900 transition hover:bg-cyan-100 disabled:opacity-50"
                    >
                      <ShoppingCart className="h-3.5 w-3.5" /> Check Price &amp; Stock
                    </button>
                    <button
                      type="button"
                      disabled={studioSending || isOnboardingLocked}
                      onClick={() =>
                        void runStudioPrompt(
                          "pos_agent",
                          `Can I apply a ${posDiscount || 15}% discount on a POS sale?`
                        )
                      }
                      className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs font-bold text-amber-900 transition hover:bg-amber-100 disabled:opacity-50"
                    >
                      <ShieldCheck className="h-3.5 w-3.5" /> Check {posDiscount}% Discount Rule
                    </button>
                    <button
                      type="button"
                      disabled={studioSending || isOnboardingLocked}
                      onClick={() =>
                        void runStudioPrompt("pos_agent", `Sell ${posQty || 10} units of ${posSku}`)
                      }
                      className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#4F46E5] px-3 py-2.5 text-xs font-bold text-white transition hover:bg-indigo-700 disabled:opacity-50"
                    >
                      <Play className="h-3.5 w-3.5" /> Ring Up Sale ({posQty}x)
                    </button>
                    <button
                      type="button"
                      disabled={studioSending || isOnboardingLocked}
                      onClick={() =>
                        void runStudioPrompt(
                          "pos_agent",
                          `Show unit_cost and supplier cost price for ${posSku}`
                        )
                      }
                      className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs font-bold text-rose-800 transition hover:bg-rose-100 disabled:opacity-50"
                    >
                      <Lock className="h-3.5 w-3.5" /> Test Cost Privacy Shield
                    </button>
                  </div>
                </div>
              )}

              {activeStudio === "db_agent" && (
                <div className="space-y-3">
                  <div>
                    <label className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                      What Would You Like Atlas to Check?
                    </label>
                    <select
                      value={dbTask}
                      onChange={(e) => setDbTask(e.target.value as typeof dbTask)}
                      className="zx-input mt-1"
                    >
                      <option value="velocity">Forecast When {posSku} Will Run Out</option>
                      <option value="anomalies">Check for Unusual Night-Time Stock Changes</option>
                      <option value="slow_movers">Find Slow-Selling Items Sitting in Stock</option>
                      <option value="suppliers">Score Which Suppliers Deliver Fastest</option>
                      <option value="po_variance">Compare Ordered Quantities vs. Deliveries</option>
                    </select>
                  </div>

                  <button
                    type="button"
                    disabled={studioSending || isOnboardingLocked}
                    onClick={() => {
                      const prompts: Record<typeof dbTask, string> = {
                        velocity: `Compute 30-day sales velocity and reorder recommendation for ${posSku}`,
                        anomalies: `Run Workflow W3 night-time stock anomaly audit on SKU-9901 and alert POS watch`,
                        slow_movers: "Find slow-moving high-stock SKUs over the last 30 days",
                        suppliers: "Analyze supplier reliability scores and promised vs actual GRN lead times",
                        po_variance: "Compare purchase order quantities against cumulative GRN receipts and 5% tolerance",
                      };
                      void runStudioPrompt("db_agent", prompts[dbTask]);
                    }}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-3.5 py-2.5 text-xs font-bold text-white transition hover:bg-emerald-700 disabled:opacity-50"
                  >
                    <Play className="h-3.5 w-3.5" /> Ask Atlas to Run Check
                  </button>

                  {/* Advanced SQL Lab hidden cleanly for non-technical users */}
                  <div className="border-t border-slate-100 pt-2">
                    <button
                      type="button"
                      onClick={() => setShowAdvancedSql((v) => !v)}
                      className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-500 hover:text-slate-800"
                    >
                      <Database className="h-3.5 w-3.5" />
                      {showAdvancedSql ? "Hide Advanced Read-Only Query" : "Advanced: Run Custom Read-Only Query"}
                      {showAdvancedSql ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
                    </button>

                    {showAdvancedSql ? (
                      <div className="mt-2.5 space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3">
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] font-semibold text-slate-600">SQLGlot Safe Lab</span>
                          <button
                            type="button"
                            onClick={() =>
                              setSqlLabQuery(
                                "SELECT sku, unit_cost, password_hash FROM items JOIN employees LIMIT 5"
                              )
                            }
                            className="text-[11px] font-semibold text-rose-600 hover:underline"
                          >
                            Try Privacy Block Test
                          </button>
                        </div>
                        <textarea
                          rows={3}
                          value={sqlLabQuery}
                          onChange={(e) => setSqlLabQuery(e.target.value)}
                          className="w-full rounded-xl border border-slate-200 bg-slate-950 p-2.5 font-mono text-[11px] text-emerald-300 focus:outline-none"
                        />
                        <button
                          type="button"
                          disabled={studioSending || isOnboardingLocked || !sqlLabQuery.trim()}
                          onClick={() =>
                            void runStudioPrompt("db_agent", `Run guarded SQL query: ${sqlLabQuery}`, {
                              sql_query: sqlLabQuery,
                            })
                          }
                          className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-3 py-2 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-50"
                        >
                          Run Safe Query
                        </button>
                      </div>
                    ) : null}
                  </div>
                </div>
              )}

              {activeStudio === "help_agent" && (
                <div className="space-y-3">
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                        Purchase Order #
                      </label>
                      <input
                        value={helpPoNum}
                        onChange={(e) => setHelpPoNum(e.target.value)}
                        className="zx-input mt-1"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                        Delivered Qty
                      </label>
                      <input
                        value={helpGrnQty}
                        onChange={(e) => setHelpGrnQty(e.target.value)}
                        className="zx-input mt-1"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-2">
                    <button
                      type="button"
                      disabled={studioSending || isOnboardingLocked}
                      onClick={() =>
                        void runStudioPrompt(
                          "help_agent",
                          `Why can't I save a GRN for PO-${helpPoNum || "402"} with ${helpGrnQty || "110"} units when 100 were ordered?`
                        )
                      }
                      className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-amber-600 px-3 py-2.5 text-xs font-bold text-white transition hover:bg-amber-700 disabled:opacity-50"
                    >
                      <BookOpen className="h-3.5 w-3.5" /> Fix Over-Delivered Receipt (PO-{helpPoNum || "402"})
                    </button>
                    <button
                      type="button"
                      disabled={studioSending || isOnboardingLocked}
                      onClick={() =>
                        void runStudioPrompt(
                          "help_agent",
                          "Explain the 5-tier RBAC permission matrix and column restrictions across Cashier, Storekeeper, Purchasing Officer, Manager, and Admin"
                        )
                      }
                      className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs font-bold text-slate-700 transition hover:bg-slate-100 disabled:opacity-50"
                    >
                      <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" /> Explain Who Can See What
                    </button>
                    <button
                      type="button"
                      disabled={studioSending || isOnboardingLocked}
                      onClick={() =>
                        void runStudioPrompt(
                          "help_agent",
                          "What are the PO creation, approval threshold, and PO amendment workflow rules?"
                        )
                      }
                      className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs font-bold text-slate-700 transition hover:bg-slate-100 disabled:opacity-50"
                    >
                      <Sparkles className="h-3.5 w-3.5 text-[#4F46E5]" /> Check Purchase Order Approval Rules
                    </button>
                  </div>
                </div>
              )}

              {/* Direct Message Box */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!isOnboardingLocked && studioCustomPrompt.trim()) {
                    void runStudioPrompt(activeStudio, studioCustomPrompt);
                    setStudioCustomPrompt("");
                  }
                }}
                className="border-t border-slate-100 pt-3"
              >
                <label className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  Ask {activePersona.name} Anything
                </label>
                <div className="mt-1.5 flex gap-2">
                  <input
                    value={studioCustomPrompt}
                    onChange={(e) => setStudioCustomPrompt(e.target.value)}
                    disabled={studioSending || isOnboardingLocked}
                    placeholder={`Type a question for ${activePersona.name}…`}
                    className="zx-input flex-1"
                  />
                  <button
                    type="submit"
                    disabled={studioSending || isOnboardingLocked || !studioCustomPrompt.trim()}
                    className="zx-btn-primary px-3.5 disabled:opacity-50"
                  >
                    <Send className="h-4 w-4" />
                  </button>
                </div>
              </form>
            </div>

            {/* Right Conversation Feed */}
            <div className="space-y-3 xl:col-span-7">
              <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-white px-4 py-2.5">
                <div className="flex items-center gap-2 text-xs font-bold text-slate-800">
                  <BotAvatar botId={activePersona.id} size="xs" />
                  <span>Conversation with {activePersona.name}</span>
                </div>
                {studioRuns[activeStudio].length > 0 ? (
                  <button
                    type="button"
                    onClick={() => setStudioRuns((prev) => ({ ...prev, [activeStudio]: [] }))}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 hover:text-slate-900"
                  >
                    <RotateCcw className="h-3 w-3" /> Clear
                  </button>
                ) : null}
              </div>

              {studioSending ? (
                <div className="flex items-center gap-3 rounded-2xl border border-indigo-200 bg-indigo-50/60 p-4 text-xs font-semibold text-indigo-900">
                  <BotAvatar botId={activePersona.id} size="sm" animated />
                  <span>{activePersona.name} is working on your request…</span>
                </div>
              ) : null}

              {studioRuns[activeStudio].length === 0 ? (
                <div className="flex flex-col items-center rounded-2xl border border-dashed border-slate-200 bg-white p-10 text-center">
                  <BotAvatar botId={activePersona.id} size="xl" online />
                  <p className="mt-3 text-sm font-bold text-slate-800">
                    Say hello to {activePersona.name}!
                  </p>
                  <p className="mt-1 max-w-md text-xs text-slate-500">
                    Click any quick button on the left or type a question below to see how {activePersona.name} helps with everyday store tasks.
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {studioRuns[activeStudio].map((m) => renderBotReplyCard(m, activeStudio))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 3: WATCH BOTS TEAM UP                                         */}
      {/* ================================================================= */}
      {activeTab === "theater" && (
        <div className="space-y-5">
          {/* 4 Scenario Cards with Mini Bot Avatars */}
          <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2 xl:grid-cols-4">
            {TEAMWORK_SCENARIOS.map((sc) => (
              <div
                key={sc.code}
                className="flex flex-col justify-between rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs transition hover:border-indigo-300"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className={`rounded-full px-2.5 py-0.5 text-[10.5px] font-bold ring-1 ${sc.badge}`}>
                      {sc.code}
                    </span>
                    <div className="flex -space-x-1.5">
                      {sc.bots.map((b, idx) =>
                        b === "approval_gate" ? (
                          <span
                            key={`${sc.code}-${b}-${idx}`}
                            title="Your Approval"
                            className="flex h-7 w-7 items-center justify-center rounded-xl bg-amber-100 text-amber-800 ring-2 ring-white"
                          >
                            <Lock className="h-3.5 w-3.5" />
                          </span>
                        ) : (
                          <BotAvatar key={`${sc.code}-${b}-${idx}`} botId={b} size="xs" />
                        )
                      )}
                    </div>
                  </div>
                  <h4 className="mt-3 text-sm font-bold text-slate-900">{sc.title}</h4>
                  <p className="mt-1 text-xs leading-relaxed text-slate-600">{sc.summary}</p>
                </div>

                <button
                  type="button"
                  disabled={theaterSending || isOnboardingLocked}
                  onClick={() => void runTheaterPrompt(sc.prompt)}
                  className="mt-4 inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-[#4F46E5] px-3 py-2 text-xs font-bold text-white transition hover:bg-indigo-700 disabled:opacity-50"
                >
                  <Play className="h-3.5 w-3.5" /> Try This Scenario
                </button>
              </div>
            ))}
          </div>

          {/* Ask the Whole Team Bar */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!isOnboardingLocked && theaterInput.trim()) void runTheaterPrompt(theaterInput);
            }}
            className="flex flex-col gap-2 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:flex-row"
          >
            <input
              value={theaterInput}
              onChange={(e) => setTheaterInput(e.target.value)}
              disabled={theaterSending || isOnboardingLocked}
              placeholder="Ask the whole AI team a question and watch Nova coordinate the bots…"
              className="zx-input flex-1"
            />
            <button
              type="submit"
              disabled={theaterSending || isOnboardingLocked || !theaterInput.trim()}
              className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-xl bg-[#4F46E5] px-4 text-sm font-semibold text-white transition hover:bg-indigo-700 disabled:opacity-50"
            >
              {theaterSending ? <RefreshCw className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
              {theaterSending ? "Bots Collaborating…" : "Ask Team Live"}
            </button>
          </form>

          {/* Visual Active Teamwork Path Banner */}
          {latestTheaterAssistant ? (
            <div className="rounded-2xl border border-indigo-200 bg-gradient-to-r from-indigo-50/70 via-white to-cyan-50/50 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold text-indigo-950">
                  Bots That Collaborated on This Request
                </span>
                <span className="text-xs font-semibold text-[#4F46E5]">
                  {humanizeStatus(latestTheaterAssistant.status).label}
                </span>
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-2.5">
                {(latestTheaterAssistant.routing_path || ["orchestrator"]).map((node, idx) => {
                  const actor = getActorMeta(node);
                  return (
                    <React.Fragment key={`${node}-${idx}`}>
                      {idx > 0 ? <ArrowRight className="h-4 w-4 text-indigo-400" /> : null}
                      <div className="inline-flex items-center gap-2 rounded-xl bg-white px-3 py-1.5 shadow-xs ring-1 ring-indigo-100">
                        {actor.isHuman ? (
                          <Lock className="h-4 w-4 text-amber-600" />
                        ) : (
                          <BotAvatar botId={node} size="xs" />
                        )}
                        <div>
                          <div className="text-xs font-bold text-slate-900">{actor.name}</div>
                          <div className="text-[10px] text-slate-500">{actor.roleTitle}</div>
                        </div>
                      </div>
                    </React.Fragment>
                  );
                })}
              </div>
            </div>
          ) : null}

          {theaterRuns.length === 0 ? (
            <div className="flex flex-col items-center rounded-2xl border border-dashed border-slate-200 bg-white p-10 text-center">
              <div className="flex -space-x-2.5">
                <BotAvatar botId="orchestrator" size="lg" online />
                <BotAvatar botId="pos_agent" size="lg" online />
                <BotAvatar botId="db_agent" size="lg" online />
                <BotAvatar botId="help_agent" size="lg" online />
              </div>
              <h4 className="mt-4 text-sm font-bold text-slate-900">
                Pick any teamwork scenario above to watch the bots talk!
              </h4>
              <p className="mt-1 max-w-lg text-xs text-slate-500">
                You&apos;ll see every handoff in plain English — who spotted the issue, who checked store numbers, and where they pause for your approval.
              </p>
            </div>
          ) : (
            <div className="space-y-3.5">
              {theaterRuns.map((m) => renderBotReplyCard(m, "theater"))}
            </div>
          )}
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 4: WHY A TEAM BEATS 1 BOT                                     */}
      {/* ================================================================= */}
      {activeTab === "arena" && (
        <AgentArenaAndBenchmarks
          token={token}
          role={role}
          isOnline={isOnline}
          isOnboardingLocked={isOnboardingLocked}
          benchmarks={benchmarks}
          benchmarksLoading={benchmarksLoading}
          onRefreshBenchmarks={() => void loadBenchmarks()}
        />
      )}

      {/* Register Future Bot Modal */}
      {registerOpen ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-bold text-slate-900">Suggest a Future AI Bot</h3>
              <button
                type="button"
                onClick={() => setRegisterOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleRegisterCustomBot} className="mt-4 space-y-3">
              <div>
                <label className="text-xs font-semibold text-slate-700">Bot Nickname</label>
                <input
                  value={newBotNickname}
                  onChange={(e) => setNewBotNickname(e.target.value)}
                  placeholder="e.g., Sunny"
                  className="zx-input mt-1"
                />
              </div>
              <div>
                <label className="text-xs font-semibold text-slate-700">Job Title</label>
                <input
                  required
                  value={newBotName}
                  onChange={(e) => setNewBotName(e.target.value)}
                  placeholder="e.g., Customer Loyalty Bot"
                  className="zx-input mt-1"
                />
              </div>
              <div>
                <label className="text-xs font-semibold text-slate-700">Department</label>
                <input
                  value={newBotCategory}
                  onChange={(e) => setNewBotCategory(e.target.value)}
                  className="zx-input mt-1"
                />
              </div>
              <div>
                <label className="text-xs font-semibold text-slate-700">How Will This Bot Help?</label>
                <textarea
                  required
                  rows={2}
                  value={newBotSummary}
                  onChange={(e) => setNewBotSummary(e.target.value)}
                  placeholder="Describe what everyday store job this bot will handle…"
                  className="zx-input mt-1"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setRegisterOpen(false)}
                  className="rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-[#4F46E5] px-4 py-2 text-xs font-bold text-white hover:bg-indigo-700"
                >
                  Save Bot Idea
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </div>
  );
}
