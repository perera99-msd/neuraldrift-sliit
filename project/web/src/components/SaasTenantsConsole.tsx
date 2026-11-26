"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
  AlertCircle,
  Ban,
  Building2,
  CheckCircle2,
  Clock,
  Eye,
  Infinity as InfinityIcon,
  Mail,
  MapPin,
  Phone,
  Play,
  RefreshCw,
  Search,
  ShieldCheck,
  Users,
  X,
  XCircle,
} from "lucide-react";
import { BrandMark } from "@/components/BrandMark";
import {
  decideSaasRegistration,
  fetchSaasRegistrations,
  fetchSaasTenantDetail,
} from "@/lib/api";
import {
  Role,
  SaasLifecycleDecision,
  SaasTenantDetail,
  SaasTenantRegistration,
} from "@/types/erp";

interface SaasTenantsConsoleProps {
  token: string | null;
  isOnline: boolean;
  isPlatformAdmin: boolean;
  isOnboardingLocked?: boolean;
  defaultTenantId?: string;
  onTenantsChanged?: () => Promise<void> | void;
}

const ROLE_BUCKETS: Array<{ key: Role; shortLabel: string; defaultCap: number }> = [
  { key: "Admin", shortLabel: "Admin", defaultCap: 1 },
  { key: "Manager", shortLabel: "Managers", defaultCap: 2 },
  { key: "Purchasing_Officer", shortLabel: "Purchasing", defaultCap: 2 },
  { key: "Storekeeper", shortLabel: "Storekeepers", defaultCap: 2 },
  { key: "Cashier", shortLabel: "Cashiers", defaultCap: 3 },
];

const STATUS_STYLE: Record<string, string> = {
  ACTIVE: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  PENDING_APPROVAL: "bg-amber-50 text-amber-800 ring-amber-200",
  SUSPENDED: "bg-orange-50 text-orange-800 ring-orange-200",
  REJECTED: "bg-rose-50 text-rose-700 ring-rose-200",
};

const STATUS_LABEL: Record<string, string> = {
  ACTIVE: "ACTIVE",
  PENDING_APPROVAL: "PENDING APPROVAL",
  SUSPENDED: "SUSPENDED / DISABLED",
  REJECTED: "REJECTED",
};

export function SaasTenantsConsole({
  token,
  isOnline,
  isPlatformAdmin,
  isOnboardingLocked = false,
  defaultTenantId = "tenant_demo",
  onTenantsChanged,
}: SaasTenantsConsoleProps) {
  const reduce = useReducedMotion();
  const [allTenants, setAllTenants] = useState<SaasTenantRegistration[]>([]);
  const [statusFilter, setStatusFilter] = useState<
    "ALL" | "PENDING_APPROVAL" | "ACTIVE" | "SUSPENDED" | "REJECTED"
  >("ALL");
  const [searchQuery, setSearchQuery] = useState("");
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ tone: "ok" | "error"; text: string } | null>(null);

  // Inspect Details Modal state
  const [inspectTenantId, setInspectTenantId] = useState<string | null>(null);
  const [inspectDetail, setInspectDetail] = useState<SaasTenantDetail | null>(null);
  const [inspectLoading, setInspectLoading] = useState(false);
  const [modalNote, setModalNote] = useState("");

  const loadTenants = useCallback(async () => {
    if (!token || !isOnline || !isPlatformAdmin) return;
    setLoading(true);
    const res = await fetchSaasRegistrations(token, "ALL");
    setLoading(false);
    if (res.ok) {
      setAllTenants(res.registrations);
    } else {
      setFeedback({
        tone: "error",
        text: res.errorMessage || "Unable to load SaaS business tenants.",
      });
    }
  }, [token, isOnline, isPlatformAdmin]);

  useEffect(() => {
    void loadTenants();
  }, [loadTenants]);

  const openInspect = async (reg: SaasTenantRegistration) => {
    if (!token) return;
    setInspectTenantId(reg.id);
    setModalNote(notes[reg.id] || reg.decision_note || "");
    setInspectDetail({ ...reg, users: [] });
    setInspectLoading(true);
    const res = await fetchSaasTenantDetail(token, reg.id);
    setInspectLoading(false);
    if (res.ok && res.detail) {
      setInspectDetail(res.detail);
    }
  };

  const handleLifecycleAction = async (
    reg: SaasTenantRegistration,
    decision: SaasLifecycleDecision,
    overrideNote?: string
  ) => {
    if (!token || isOnboardingLocked) return;
    setBusyId(reg.id);
    setFeedback(null);
    const noteToSend = overrideNote !== undefined ? overrideNote : notes[reg.id];
    const res = await decideSaasRegistration(token, reg.id, decision, noteToSend);
    setBusyId(null);
    if (!res.ok || !res.registration) {
      setFeedback({
        tone: "error",
        text: res.errorMessage || `Failed to execute ${decision} on '${reg.business_name}'.`,
      });
      return;
    }

    setFeedback({
      tone: "ok",
      text: `Workspace '${reg.business_name}' (${reg.id}) updated to ${res.registration.status}.`,
    });
    await loadTenants();
    await onTenantsChanged?.();
    if (inspectTenantId === reg.id) {
      const dRes = await fetchSaasTenantDetail(token, reg.id);
      if (dRes.ok && dRes.detail) setInspectDetail(dRes.detail);
    }
  };

  const counts = useMemo(() => {
    let pending = 0;
    let active = 0;
    let suspended = 0;
    let rejected = 0;
    for (const t of allTenants) {
      const st = (t.status || "").toUpperCase();
      if (st === "PENDING_APPROVAL") pending += 1;
      else if (st === "ACTIVE") active += 1;
      else if (st === "SUSPENDED") suspended += 1;
      else if (st === "REJECTED") rejected += 1;
    }
    return {
      total: allTenants.length,
      pending,
      active,
      suspended,
      rejected,
    };
  }, [allTenants]);

  const filteredTenants = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allTenants.filter((t) => {
      const st = (t.status || "").toUpperCase();
      if (statusFilter !== "ALL" && st !== statusFilter) return false;
      if (!q) return true;
      const hay = [
        t.business_name,
        t.id,
        t.slug,
        t.owner_name,
        t.contact_email,
        t.business_phone || "",
        t.industry || "",
        t.business_address || "",
      ]
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });
  }, [allTenants, statusFilter, searchQuery]);

  if (!isPlatformAdmin) {
    return (
      <div className="rounded-2xl border border-rose-200 bg-rose-50 p-8 text-center">
        <ShieldCheck className="mx-auto h-8 w-8 text-rose-600" />
        <h3 className="mt-2 text-sm font-bold text-rose-900">Zentio Platform Admin Only</h3>
        <p className="mt-1 text-xs text-rose-700">
          Only the Zentio Platform Owner Admin ({defaultTenantId}) can manage SaaS business tenants.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Banner Header */}
      <motion.div
        initial={reduce ? false : { opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"
      >
        <div className="relative overflow-hidden bg-gradient-to-r from-slate-900 via-indigo-950 to-cyan-950 px-6 py-5 text-white">
          <div
            aria-hidden
            className="pointer-events-none absolute -right-12 -top-16 h-52 w-52 rounded-full bg-cyan-400/20 blur-3xl"
          />
          <div className="relative flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3.5">
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-cyan-500/20 text-cyan-200 ring-1 ring-cyan-300/30">
                <Building2 className="h-6 w-6" />
              </span>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-lg font-bold tracking-tight">
                    SaaS Business Tenants &amp; Lifecycle Control
                  </h2>
                  <span className="rounded-full bg-cyan-400/20 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-cyan-200 ring-1 ring-cyan-300/30">
                    Zentio Owner Console
                  </span>
                </div>
                <p className="mt-0.5 max-w-2xl text-xs leading-relaxed text-slate-300">
                  Approve or reject new business signups, suspend/disable or re-activate customer workspaces, and monitor
                  Base Package per-role seat quotas (1 Admin, 2 Managers, 2 Purchasing, 2 Storekeepers, 3 Cashiers).
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => void loadTenants()}
              disabled={loading}
              className="inline-flex items-center gap-2 rounded-xl bg-white/10 px-3.5 py-2 text-xs font-semibold text-white ring-1 ring-white/20 transition hover:bg-white/20 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
              Refresh Tenants
            </button>
          </div>
        </div>

        {/* Summary KPI Cards */}
        <div className="grid grid-cols-2 gap-3 border-t border-slate-100 bg-slate-50/70 p-4 sm:grid-cols-3 lg:grid-cols-5">
          {[
            {
              key: "ALL" as const,
              label: "Total Businesses",
              value: counts.total,
              sub: "Registered workspaces",
              cls: "border-slate-200 bg-white text-slate-900",
              badgeCls: "bg-indigo-50 text-indigo-700",
            },
            {
              key: "PENDING_APPROVAL" as const,
              label: "Pending Approval",
              value: counts.pending,
              sub: "In view-only preview",
              cls: "border-amber-200 bg-amber-50/60 text-amber-950",
              badgeCls: "bg-amber-200/70 text-amber-900",
            },
            {
              key: "ACTIVE" as const,
              label: "Active Tenants",
              value: counts.active,
              sub: "Live & operational",
              cls: "border-emerald-200 bg-emerald-50/60 text-emerald-950",
              badgeCls: "bg-emerald-200/70 text-emerald-900",
            },
            {
              key: "SUSPENDED" as const,
              label: "Disabled / Suspended",
              value: counts.suspended,
              sub: "Sign-in & API blocked",
              cls: "border-orange-200 bg-orange-50/60 text-orange-950",
              badgeCls: "bg-orange-200/70 text-orange-900",
            },
            {
              key: "REJECTED" as const,
              label: "Rejected",
              value: counts.rejected,
              sub: "Declined signups",
              cls: "border-rose-200 bg-rose-50/60 text-rose-950",
              badgeCls: "bg-rose-200/70 text-rose-900",
            },
          ].map((card) => (
            <button
              key={card.key}
              type="button"
              onClick={() => setStatusFilter(card.key)}
              className={`flex flex-col items-start rounded-xl border p-3.5 text-left transition hover:shadow-sm ${
                card.cls
              } ${statusFilter === card.key ? "ring-2 ring-indigo-500" : ""}`}
            >
              <div className="flex w-full items-center justify-between gap-2">
                <span className="text-[11px] font-semibold opacity-80">{card.label}</span>
                <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold tabular-nums ${card.badgeCls}`}>
                  {card.value}
                </span>
              </div>
              <div className="mt-1.5 text-2xl font-extrabold tabular-nums">{card.value}</div>
              <div className="mt-0.5 text-[11px] opacity-70">{card.sub}</div>
            </button>
          ))}
        </div>
      </motion.div>

      {/* Feedback Banner */}
      {feedback ? (
        <div
          className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs font-semibold ${
            feedback.tone === "ok"
              ? "border-emerald-200 bg-emerald-50 text-emerald-800"
              : "border-rose-200 bg-rose-50 text-rose-700"
          }`}
        >
          <div className="flex items-center gap-2">
            {feedback.tone === "ok" ? (
              <CheckCircle2 className="h-4 w-4 shrink-0" />
            ) : (
              <AlertCircle className="h-4 w-4 shrink-0" />
            )}
            <span>{feedback.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="underline opacity-75 hover:opacity-100"
          >
            Dismiss
          </button>
        </div>
      ) : null}

      {/* Search & Status Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="relative w-full max-w-md">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search business name, tenant ID, owner, email, industry…"
            className="w-full rounded-xl border border-slate-200 bg-slate-50/70 py-2 pl-9 pr-3 text-xs text-slate-900 outline-none transition focus:border-indigo-500 focus:bg-white focus:ring-4 focus:ring-indigo-500/15"
          />
        </div>

        <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Filter tenants by status">
          {(
            [
              { id: "ALL", label: `All (${counts.total})` },
              { id: "PENDING_APPROVAL", label: `Pending (${counts.pending})` },
              { id: "ACTIVE", label: `Active (${counts.active})` },
              { id: "SUSPENDED", label: `Suspended (${counts.suspended})` },
              { id: "REJECTED", label: `Rejected (${counts.rejected})` },
            ] as const
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              role="tab"
              aria-selected={statusFilter === f.id}
              onClick={() => setStatusFilter(f.id)}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                statusFilter === f.id
                  ? "bg-indigo-600 text-white shadow-sm"
                  : "bg-slate-100 text-slate-600 hover:bg-slate-200"
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {/* Tenant Cards List */}
      <div className="space-y-3.5">
        {filteredTenants.map((reg) => {
          const st = (reg.status || "PENDING_APPROVAL").toUpperCase();
          const isPlatformOwner = reg.id === defaultTenantId || Boolean(reg.unlimited_seats);
          const pillCls = STATUS_STYLE[st] || STATUS_STYLE.PENDING_APPROVAL;
          const busy = busyId === reg.id;

          return (
            <div
              key={reg.id}
              className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:border-indigo-200"
            >
              <div className="flex flex-col justify-between gap-4 xl:flex-row xl:items-start">
                {/* Left: Logo + Metadata */}
                <div className="flex items-start gap-4">
                  {reg.logo_url && reg.logo_url !== "/zentio-mark.svg" ? (
                    <img
                      src={reg.logo_url}
                      alt={`${reg.business_name} logo`}
                      className="h-14 w-14 shrink-0 rounded-2xl border border-slate-200 bg-white object-contain p-1.5 shadow-sm"
                    />
                  ) : (
                    <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl border border-slate-200 bg-slate-50">
                      <BrandMark size={32} />
                    </div>
                  )}

                  <div className="min-w-0 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-base font-bold text-slate-900">{reg.business_name}</h3>
                      <span className={`rounded-full px-2.5 py-0.5 text-[10px] font-extrabold ring-1 ${pillCls}`}>
                        {STATUS_LABEL[st] || st}
                      </span>
                      {isPlatformOwner ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-indigo-950 px-2.5 py-0.5 text-[10px] font-bold text-cyan-200">
                          <InfinityIcon className="h-3 w-3" /> Zentio Owner · Unlimited
                        </span>
                      ) : (
                        <span className="rounded-md bg-indigo-50 px-2 py-0.5 font-mono text-[11px] font-semibold text-indigo-700 ring-1 ring-indigo-200/70">
                          {reg.plan_code} — Base Package
                        </span>
                      )}
                      <span className="font-mono text-[11px] text-slate-400">{reg.id}</span>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
                      <span className="inline-flex items-center gap-1.5 font-medium text-slate-800">
                        <Users className="h-3.5 w-3.5 text-indigo-500" />
                        Owner: {reg.owner_name}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Mail className="h-3.5 w-3.5 text-slate-400" />
                        {reg.contact_email}
                      </span>
                      {reg.industry ? (
                        <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                          {reg.industry}
                        </span>
                      ) : null}
                      {reg.business_phone ? (
                        <span className="inline-flex items-center gap-1">
                          <Phone className="h-3 w-3 text-slate-400" />
                          {reg.business_phone}
                        </span>
                      ) : null}
                      {reg.business_address ? (
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="h-3 w-3 text-slate-400" />
                          {reg.business_address}
                        </span>
                      ) : null}
                    </div>

                    {/* Seat Utilization Summary Strip */}
                    <div className="flex flex-wrap items-center gap-1.5 pt-1">
                      <span className="mr-1 text-[11px] font-semibold text-slate-500">Seats:</span>
                      {ROLE_BUCKETS.map((b) => {
                        const used = reg.seat_counts?.[b.key] ?? 0;
                        const cap = isPlatformOwner
                          ? null
                          : (reg.seat_limits?.[b.key] ?? b.defaultCap);
                        const full = cap !== null && used >= cap;
                        return (
                          <span
                            key={b.key}
                            className={`inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-[11px] font-semibold ring-1 ${
                              full
                                ? "bg-amber-50 text-amber-900 ring-amber-200"
                                : "bg-slate-50 text-slate-700 ring-slate-200"
                            }`}
                          >
                            <span>{b.shortLabel}</span>
                            <span className="font-mono font-bold">
                              {cap === null ? `${used}/∞` : `${used}/${cap}`}
                            </span>
                          </span>
                        );
                      })}
                    </div>

                    <div className="flex flex-wrap items-center gap-3 pt-0.5 text-[11px] text-slate-400">
                      <span className="inline-flex items-center gap-1">
                        <Clock className="h-3 w-3" />
                        Created {new Date(reg.created_at).toLocaleString()}
                      </span>
                      {reg.approved_by ? (
                        <span>
                          Last action by <strong className="text-slate-600">{reg.approved_by}</strong>
                          {reg.approved_at ? ` · ${new Date(reg.approved_at).toLocaleString()}` : ""}
                        </span>
                      ) : null}
                      {reg.decision_note ? (
                        <span className="text-slate-600">Note: &ldquo;{reg.decision_note}&rdquo;</span>
                      ) : null}
                    </div>
                  </div>
                </div>

                {/* Right: Action Controls */}
                <div className="flex flex-wrap items-center gap-2 xl:shrink-0 xl:justify-end">
                  <button
                    type="button"
                    onClick={() => void openInspect(reg)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 shadow-sm transition hover:border-indigo-300 hover:bg-slate-50"
                  >
                    <Eye className="h-3.5 w-3.5 text-indigo-600" />
                    Inspect Details
                  </button>

                  {!isPlatformOwner ? (
                    <>
                      <input
                        type="text"
                        value={notes[reg.id] || ""}
                        onChange={(e) => setNotes((p) => ({ ...p, [reg.id]: e.target.value }))}
                        placeholder="Admin audit note…"
                        disabled={busy || isOnboardingLocked}
                        className="w-40 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs text-slate-800 outline-none focus:border-indigo-500 focus:bg-white disabled:opacity-50"
                      />

                      {(st === "PENDING_APPROVAL" || st === "REJECTED") && (
                        <button
                          type="button"
                          disabled={busy || isOnboardingLocked}
                          onClick={() => void handleLifecycleAction(reg, "APPROVE")}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Approve
                        </button>
                      )}

                      {st === "PENDING_APPROVAL" && (
                        <button
                          type="button"
                          disabled={busy || isOnboardingLocked}
                          onClick={() => void handleLifecycleAction(reg, "REJECT")}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-3.5 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-rose-700 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          <XCircle className="h-3.5 w-3.5" />
                          Reject
                        </button>
                      )}

                      {st === "ACTIVE" && (
                        <button
                          type="button"
                          disabled={busy || isOnboardingLocked}
                          onClick={() => void handleLifecycleAction(reg, "SUSPEND")}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-orange-300 bg-orange-50 px-3.5 py-2 text-xs font-bold text-orange-800 transition hover:bg-orange-100 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          <Ban className="h-3.5 w-3.5" />
                          Disable / Suspend
                        </button>
                      )}

                      {st === "SUSPENDED" && (
                        <button
                          type="button"
                          disabled={busy || isOnboardingLocked}
                          onClick={() => void handleLifecycleAction(reg, "ACTIVATE")}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          <Play className="h-3.5 w-3.5" />
                          Enable / Activate
                        </button>
                      )}
                    </>
                  ) : (
                    <span className="rounded-xl bg-slate-100 px-3 py-2 text-[11px] font-semibold text-slate-600">
                      Protected Platform Workspace
                    </span>
                  )}
                </div>
              </div>
            </div>
          );
        })}

        {!loading && filteredTenants.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 bg-white py-12 text-center text-xs text-slate-400">
            No SaaS business tenants match the current filter or search query.
          </div>
        ) : null}
      </div>

      {/* Inspect Details Modal */}
      <AnimatePresence>
        {inspectTenantId && inspectDetail ? (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm"
            role="dialog"
            aria-modal="true"
            aria-label={`Tenant details: ${inspectDetail.business_name}`}
          >
            <motion.div
              initial={{ opacity: 0, y: 20, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 10, scale: 0.98 }}
              className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"
            >
              {/* Modal Header */}
              <div className="flex items-center justify-between gap-3 bg-gradient-to-r from-slate-900 via-indigo-950 to-cyan-950 px-6 py-4 text-white">
                <div className="flex items-center gap-3">
                  {inspectDetail.logo_url && inspectDetail.logo_url !== "/zentio-mark.svg" ? (
                    <img
                      src={inspectDetail.logo_url}
                      alt=""
                      className="h-10 w-10 rounded-xl bg-white object-contain p-1"
                    />
                  ) : (
                    <BrandMark size={32} />
                  )}
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-base font-bold">{inspectDetail.business_name}</h3>
                      <span className="rounded-full bg-white/15 px-2.5 py-0.5 text-[10px] font-bold">
                        {STATUS_LABEL[(inspectDetail.status || "").toUpperCase()] || inspectDetail.status}
                      </span>
                    </div>
                    <div className="font-mono text-[11px] text-cyan-200/90">
                      {inspectDetail.id} · slug: {inspectDetail.slug}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setInspectTenantId(null);
                    setInspectDetail(null);
                  }}
                  aria-label="Close modal"
                  className="rounded-lg p-1.5 text-slate-300 hover:bg-white/15 hover:text-white"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              {/* Modal Body */}
              <div className="space-y-5 overflow-y-auto p-6">
                {/* Metadata & Audit Grid */}
                <div className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4 sm:grid-cols-2">
                  <div>
                    <div className="text-[11px] font-semibold text-slate-400">Business Owner</div>
                    <div className="text-xs font-bold text-slate-900">{inspectDetail.owner_name}</div>
                    <div className="text-xs text-slate-600">{inspectDetail.contact_email}</div>
                  </div>
                  <div>
                    <div className="text-[11px] font-semibold text-slate-400">Package &amp; Industry</div>
                    <div className="text-xs font-bold text-slate-900">
                      {inspectDetail.id === defaultTenantId
                        ? "Zentio Owner Workspace (Unlimited)"
                        : `${inspectDetail.plan_code} — Zentio Core Base Package`}
                    </div>
                    <div className="text-xs text-slate-600">
                      {inspectDetail.industry || "General Retail / ERP"}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] font-semibold text-slate-400">Phone &amp; Address</div>
                    <div className="text-xs text-slate-800">{inspectDetail.business_phone || "—"}</div>
                    <div className="text-xs text-slate-600">{inspectDetail.business_address || "—"}</div>
                  </div>
                  <div>
                    <div className="text-[11px] font-semibold text-slate-400">Approval Audit Trail</div>
                    <div className="text-xs text-slate-800">
                      Reviewed by: <strong>{inspectDetail.approved_by || "Pending"}</strong>
                    </div>
                    <div className="text-xs text-slate-600">
                      {inspectDetail.approved_at
                        ? `Approved at ${new Date(inspectDetail.approved_at).toLocaleString()}`
                        : `Registered ${new Date(inspectDetail.created_at).toLocaleString()}`}
                    </div>
                    {inspectDetail.decision_note ? (
                      <div className="mt-1 text-[11px] italic text-indigo-700">
                        Note: &ldquo;{inspectDetail.decision_note}&rdquo;
                      </div>
                    ) : null}
                  </div>
                </div>

                {/* Seat Quota Utilization */}
                <div>
                  <div className="mb-2 flex items-center justify-between">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-slate-600">
                      Role Seat Quota Utilization
                    </h4>
                    <span className="text-xs font-semibold text-slate-500">
                      {inspectDetail.unlimited_seats
                        ? `${inspectDetail.total_users ?? inspectDetail.users.length} active accounts (Unlimited)`
                        : `${inspectDetail.total_users ?? inspectDetail.users.length} / ${inspectDetail.max_total_users ?? 10} total Base Package seats`}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
                    {ROLE_BUCKETS.map((b) => {
                      const used = inspectDetail.seat_counts?.[b.key] ?? 0;
                      const cap = inspectDetail.unlimited_seats
                        ? null
                        : (inspectDetail.seat_limits?.[b.key] ?? b.defaultCap);
                      const pct = cap ? Math.min(100, Math.round((used / cap) * 100)) : 25;
                      const full = cap !== null && used >= cap;
                      return (
                        <div
                          key={b.key}
                          className={`rounded-xl border p-3 ${
                            full ? "border-amber-200 bg-amber-50/60" : "border-slate-200 bg-white"
                          }`}
                        >
                          <div className="text-[11px] font-semibold text-slate-600">{b.shortLabel}</div>
                          <div className="mt-1 font-mono text-base font-extrabold text-slate-900">
                            {cap === null ? `${used} / ∞` : `${used} / ${cap}`}
                          </div>
                          <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-100">
                            <div
                              className={`h-full rounded-full ${
                                full ? "bg-amber-500" : "bg-indigo-600"
                              }`}
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Tenant Users Table */}
                <div>
                  <h4 className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-600">
                    Workspace User Accounts ({inspectDetail.users.length})
                  </h4>
                  {inspectLoading ? (
                    <div className="py-6 text-center text-xs text-slate-400">
                      Loading workspace users…
                    </div>
                  ) : (
                    <div className="overflow-x-auto rounded-xl border border-slate-200">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-slate-50 text-[11px] font-semibold text-slate-500">
                          <tr>
                            <th className="px-3.5 py-2.5">Username</th>
                            <th className="px-3.5 py-2.5">Email</th>
                            <th className="px-3.5 py-2.5">Assigned Role</th>
                            <th className="px-3.5 py-2.5">Base Tier</th>
                            <th className="px-3.5 py-2.5">Onboarding</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {inspectDetail.users.map((u) => (
                            <tr key={u.id}>
                              <td className="px-3.5 py-2.5 font-semibold text-slate-900">
                                {u.username}
                              </td>
                              <td className="px-3.5 py-2.5 text-slate-600">{u.email || "—"}</td>
                              <td className="px-3.5 py-2.5 font-semibold text-indigo-700">
                                {u.assigned_role || u.role}
                              </td>
                              <td className="px-3.5 py-2.5 font-mono text-[11px] text-slate-500">
                                {u.role}
                              </td>
                              <td className="px-3.5 py-2.5">
                                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-700">
                                  {u.onboarding_status || "APPROVED"}
                                </span>
                              </td>
                            </tr>
                          ))}
                          {inspectDetail.users.length === 0 ? (
                            <tr>
                              <td colSpan={5} className="px-3.5 py-6 text-center text-slate-400">
                                No user accounts found in this tenant.
                              </td>
                            </tr>
                          ) : null}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </div>

              {/* Modal Footer Lifecycle Actions */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50 px-6 py-3.5">
                {inspectDetail.id !== defaultTenantId ? (
                  <div className="flex flex-1 flex-wrap items-center gap-2">
                    <input
                      type="text"
                      value={modalNote}
                      onChange={(e) => setModalNote(e.target.value)}
                      placeholder="Optional audit note for lifecycle action…"
                      className="min-w-[200px] flex-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs outline-none focus:border-indigo-500"
                    />
                    {(inspectDetail.status === "PENDING_APPROVAL" ||
                      inspectDetail.status === "REJECTED") && (
                      <button
                        type="button"
                        disabled={busyId === inspectDetail.id}
                        onClick={() =>
                          void handleLifecycleAction(inspectDetail, "APPROVE", modalNote)
                        }
                        className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" /> Approve
                      </button>
                    )}
                    {inspectDetail.status === "PENDING_APPROVAL" && (
                      <button
                        type="button"
                        disabled={busyId === inspectDetail.id}
                        onClick={() =>
                          void handleLifecycleAction(inspectDetail, "REJECT", modalNote)
                        }
                        className="inline-flex items-center gap-1 rounded-xl bg-rose-600 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-rose-700 disabled:opacity-50"
                      >
                        <XCircle className="h-3.5 w-3.5" /> Reject
                      </button>
                    )}
                    {inspectDetail.status === "ACTIVE" && (
                      <button
                        type="button"
                        disabled={busyId === inspectDetail.id}
                        onClick={() =>
                          void handleLifecycleAction(inspectDetail, "SUSPEND", modalNote)
                        }
                        className="inline-flex items-center gap-1 rounded-xl border border-orange-300 bg-orange-50 px-3.5 py-1.5 text-xs font-bold text-orange-800 hover:bg-orange-100 disabled:opacity-50"
                      >
                        <Ban className="h-3.5 w-3.5" /> Disable / Suspend
                      </button>
                    )}
                    {inspectDetail.status === "SUSPENDED" && (
                      <button
                        type="button"
                        disabled={busyId === inspectDetail.id}
                        onClick={() =>
                          void handleLifecycleAction(inspectDetail, "ACTIVATE", modalNote)
                        }
                        className="inline-flex items-center gap-1 rounded-xl bg-indigo-600 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-indigo-700 disabled:opacity-50"
                      >
                        <Play className="h-3.5 w-3.5" /> Enable / Activate
                      </button>
                    )}
                  </div>
                ) : (
                  <span className="text-xs font-semibold text-slate-500">
                    Zentio Platform Owner Workspace (`{defaultTenantId}`)
                  </span>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setInspectTenantId(null);
                    setInspectDetail(null);
                  }}
                  className="rounded-xl border border-slate-200 bg-white px-4 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                >
                  Close
                </button>
              </div>
            </motion.div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
