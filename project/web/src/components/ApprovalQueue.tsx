"use client";

import React, { useMemo, useState } from "react";
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Lock,
  RefreshCw,
  ShieldAlert,
  XCircle,
} from "lucide-react";
import { ApprovalItem, ERPItem, Role, TabId } from "@/types/erp";
import { decideApproval, fetchApprovals, resumeAgentCase } from "@/lib/api";
import { RoleBadge, WorkflowStatusBadge } from "@/components/StatusBadges";
import { PurchaseOrderWorkspace } from "@/components/PurchaseOrderWorkspace";
import { formatCurrency } from "@/lib/format";

interface ApprovalQueueProps {
  activeRole: Role;
  token: string | null;
  isOnline: boolean;
  isOnboardingLocked?: boolean;
  tenantId?: string;
  username?: string;
  businessName?: string;
  items?: ERPItem[];
  approvals: ApprovalItem[];
  onApprovalsChange: (next: ApprovalItem[]) => void;
  onRefreshAll?: () => Promise<void> | void;
  onOpenTab?: (tab: TabId) => void;
}

const PO_COST_THRESHOLD = 1000.0;

function canRoleDecide(role: Role, item: ApprovalItem): { allowed: boolean; reason?: string } {
  if (role === "Cashier" || role === "Storekeeper") {
    return {
      allowed: false,
      reason: `RBAC_ROLE_VIOLATION: Role '${role}' cannot approve or reject proposals. Purchasing_Officer, Manager, or Admin required.`,
    };
  }
  const cost = Number(item.dry_run_diff_json?.estimated_cost || 0);
  if (role === "Purchasing_Officer") {
    const isPoAction =
      item.action_type === "CREATE_PO" ||
      item.action_type === "AMEND_PO_LINE" ||
      item.action_type === "PO_LINE_AMENDMENT";
    if (!isPoAction) {
      return {
        allowed: false,
        reason: `Purchasing_Officer cannot decide '${item.action_type}'; Manager or Admin required.`,
      };
    }
    if (cost > PO_COST_THRESHOLD) {
      return {
        allowed: false,
        reason: `Estimated cost (${formatCurrency(cost)}) exceeds the LKR 1,000 Purchasing_Officer cap; Manager or Admin required.`,
      };
    }
  }
  return { allowed: true };
}

export function ApprovalQueue({
  activeRole,
  token,
  isOnline,
  isOnboardingLocked = false,
  tenantId = "tenant_demo",
  username = "user",
  businessName,
  items = [],
  approvals,
  onApprovalsChange,
  onRefreshAll,
  onOpenTab,
}: ApprovalQueueProps) {
  const [sectionTab, setSectionTab] = useState<"po" | "approvals">("po");
  const [statusFilter, setStatusFilter] = useState<"ALL" | "PENDING" | "APPROVED" | "REJECTED">("ALL");
  const [expandedId, setExpandedId] = useState<string | null>(approvals[0]?.approval_id || null);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [feedback, setFeedback] = useState<{ tone: "info" | "success" | "error"; text: string } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const filtered = useMemo(() => {
    if (statusFilter === "ALL") return approvals;
    return approvals.filter((a) => a.status === statusFilter);
  }, [approvals, statusFilter]);

  const handleRefresh = async () => {
    if (!isOnline || !token) return;
    setRefreshing(true);
    const res = await fetchApprovals(token);
    onApprovalsChange(res.approvals);
    if (onRefreshAll) await onRefreshAll();
    setRefreshing(false);
  };

  const handleDecision = async (item: ApprovalItem, decision: "APPROVED" | "REJECTED") => {
    const check = canRoleDecide(activeRole, item);
    if (!check.allowed) {
      setFeedback({ tone: "error", text: check.reason || "Permission denied." });
      return;
    }
    const note = (notes[item.approval_id] || "").trim();
    if (decision === "REJECTED" && !note) {
      setFeedback({ tone: "error", text: "A decision note is required when rejecting a proposal." });
      return;
    }

    if (isOnline && token) {
      setBusyId(item.approval_id);

      // Prefer POST /api/agent/resume when linked to an AgentCase so dry-run action executes & graph completes.
      if (item.case_id) {
        const resumeRes = await resumeAgentCase(token, {
          case_id: item.case_id,
          approval_id: item.approval_id,
          decision,
          decision_note: note,
        });
        if (resumeRes.ok && resumeRes.data) {
          const refreshed = await fetchApprovals(token);
          onApprovalsChange(refreshed.approvals);
          if (onRefreshAll) await onRefreshAll();
          setBusyId(null);
          const execRes = resumeRes.data.execution_result;
          const poSuffix = execRes && execRes.po_id ? ` (Created PO #${execRes.po_id})` : "";
          setFeedback({
            tone: "success",
            text: `${resumeRes.data.answer || `Proposal ${item.approval_id} ${decision}.`}${poSuffix}`,
          });
          return;
        }
        if (resumeRes.status === 403) {
          setBusyId(null);
          setFeedback({
            tone: "error",
            text: resumeRes.errorMessage || "RBAC_ROLE_VIOLATION: Insufficient role to decide this approval.",
          });
          return;
        }
      }

      const res = await decideApproval(token, item.approval_id, decision, note);
      setBusyId(null);
      if (!res.ok) {
        setFeedback({ tone: "error", text: res.errorMessage || "Approval decision failed." });
        return;
      }
      const refreshed = await fetchApprovals(token);
      onApprovalsChange(refreshed.approvals);
      if (onRefreshAll) await onRefreshAll();
      setFeedback({
        tone: "success",
        text: `Proposal ${item.approval_id} marked ${decision} via Live FastAPI.`,
      });
      return;
    }

    // Demo / Offline update
    onApprovalsChange(
      approvals.map((a) =>
        a.approval_id === item.approval_id
          ? { ...a, status: decision, decision_note: note || `${decision} by ${activeRole} (Demo)` }
          : a
      )
    );
    setFeedback({
      tone: "info",
      text: `Proposal ${item.approval_id} marked ${decision} in Demo / Offline Mode.`,
    });
  };

  const pendingCount = useMemo(
    () => approvals.filter((a) => a.status === "PENDING").length,
    [approvals]
  );

  return (
    <div className="space-y-4">
      {/* Top Section Switcher: Purchase Orders vs Human-in-the-Loop Approvals */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-2 shadow-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setSectionTab("po")}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition ${
              sectionTab === "po"
                ? "bg-slate-900 text-white shadow-sm"
                : "text-slate-600 hover:bg-slate-100"
            }`}
          >
            Purchase Orders (Create, Edit, Search &amp; A4 Print)
          </button>
          <button
            type="button"
            onClick={() => setSectionTab("approvals")}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition ${
              sectionTab === "approvals"
                ? "bg-slate-900 text-white shadow-sm"
                : "text-slate-600 hover:bg-slate-100"
            }`}
          >
            Approval Queue
            <span
              className={`rounded-full px-2 py-0.5 font-mono text-[10px] ${
                pendingCount > 0
                  ? "bg-amber-500 text-white"
                  : sectionTab === "approvals"
                  ? "bg-white/20 text-white"
                  : "bg-slate-200 text-slate-700"
              }`}
            >
              {pendingCount}
            </span>
          </button>
          {onOpenTab && (
            <>
              <button
                type="button"
                onClick={() => onOpenTab("purchasing_grn")}
                className="rounded-xl px-3 py-2 text-xs font-semibold text-slate-600 transition hover:bg-slate-100 hover:text-slate-900"
              >
                Goods Receiving (GRN) →
              </button>
              <button
                type="button"
                onClick={() => onOpenTab("purchasing_bills")}
                className="rounded-xl px-3 py-2 text-xs font-semibold text-slate-600 transition hover:bg-slate-100 hover:text-slate-900"
              >
                Supplier Bills →
              </button>
              <button
                type="button"
                onClick={() => onOpenTab("purchasing_suppliers")}
                className="rounded-xl px-3 py-2 text-xs font-semibold text-slate-600 transition hover:bg-slate-100 hover:text-slate-900"
              >
                Suppliers →
              </button>
            </>
          )}
        </div>
      </div>

      {sectionTab === "po" && (
        <PurchaseOrderWorkspace
          activeRole={activeRole}
          token={token}
          isOnline={isOnline}
          isOnboardingLocked={isOnboardingLocked}
          tenantId={tenantId}
          username={username}
          businessName={businessName}
          items={items}
          onRefreshAll={onRefreshAll}
        />
      )}

      {sectionTab === "approvals" && (
        <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900">Human-in-the-Loop Approval Queue</h2>
          <p className="text-xs text-slate-500">
            Zero unauthorized writes: all agent mutations are dry-run diffs queued for explicit human review.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {isOnline && token && (
            <button
              type="button"
              disabled={refreshing}
              onClick={handleRefresh}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
              Refresh Queue
            </button>
          )}
          <div className="flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white p-1">
            {(["ALL", "PENDING", "APPROVED", "REJECTED"] as const).map((st) => {
              const count =
                st === "ALL"
                  ? approvals.length
                  : approvals.filter((a) => a.status === st).length;
              return (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                    statusFilter === st
                      ? "bg-indigo-600 text-white shadow-sm"
                      : "text-slate-600 hover:bg-slate-100"
                  }`}
                >
                  <span>{st}</span>
                  <span
                    className={`rounded-full px-1.5 py-0.2 font-mono text-[10px] ${
                      statusFilter === st
                        ? "bg-white/20 text-white"
                        : "bg-slate-100 text-slate-600"
                    }`}
                  >
                    {count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {feedback && (
        <div
          className={`flex items-center justify-between rounded-xl border px-4 py-2.5 text-xs font-medium ${
            feedback.tone === "success"
              ? "border-emerald-200 bg-emerald-50 text-emerald-900"
              : feedback.tone === "error"
              ? "border-rose-200 bg-rose-50 text-rose-900"
              : "border-indigo-200 bg-indigo-50 text-indigo-900"
          }`}
        >
          <span>{feedback.text}</span>
          <button type="button" onClick={() => setFeedback(null)} className="ml-3 underline">
            Dismiss
          </button>
        </div>
      )}

      {(activeRole === "Cashier" || activeRole === "Storekeeper") && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs font-medium text-amber-900">
          <Lock className="h-4 w-4 shrink-0 text-amber-700" />
          <RoleBadge role={activeRole} compact />
          <span>
            Read-only view. Switch role to <strong>Purchasing_Officer</strong>,{" "}
            <strong>Manager</strong>, or <strong>Admin</strong> to approve or reject dry-run
            proposals.
          </span>
        </div>
      )}

      {filtered.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-200 bg-white py-10 text-center text-xs text-slate-500">
          No approval proposals match the current filter. Trigger Workflow W1 from the POS Screen or Role-Aware Chat.
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((item) => {
            const isOpen = expandedId === item.approval_id;
            const perm = canRoleDecide(activeRole, item);
            const cost = Number(item.dry_run_diff_json?.estimated_cost || 0);
            const confidence = Number(item.dry_run_diff_json?.confidence ?? 0.95);
            return (
              <div
                key={item.approval_id}
                className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"
              >
                <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-md bg-slate-900 px-2 py-0.5 font-mono text-xs font-bold text-white">
                        {item.action_type}
                      </span>
                      <WorkflowStatusBadge
                        status={item.status === "PENDING" ? "PENDING_HUMAN" : item.status}
                        compact
                      />
                      <span className="font-mono text-xs text-slate-500">{item.approval_id}</span>
                      <span className="text-xs text-slate-400">case: {item.case_id}</span>
                    </div>
                    <p className="text-sm font-medium text-slate-800">
                      {item.dry_run_diff_json?.diff_summary || `Dry-run proposal for ${item.action_type}`}
                    </p>
                  </div>

                  <div className="flex items-center gap-4">
                    <div className="text-right">
                      <div className="text-xs text-slate-500">Est. Impact</div>
                      <div className="font-mono text-sm font-bold text-slate-900">
                        {formatCurrency(cost)}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="text-xs text-slate-500">Confidence</div>
                      <div className="font-mono text-sm font-bold text-indigo-700">
                        {(confidence * 100).toFixed(0)}%
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setExpandedId(isOpen ? null : item.approval_id)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      {isOpen ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                      Diff &amp; Evidence
                    </button>
                  </div>
                </div>

                {isOpen && (
                  <div className="space-y-4 border-t border-slate-100 bg-slate-50/70 px-5 py-4">
                    <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                      <div className="rounded-xl border border-slate-200 bg-white p-3">
                        <div className="text-xs font-bold uppercase tracking-wide text-slate-500">
                          Before State
                        </div>
                        <pre className="mt-2 overflow-x-auto font-mono text-xs text-slate-700">
                          {JSON.stringify(item.dry_run_diff_json?.before || {}, null, 2)}
                        </pre>
                      </div>
                      <div className="rounded-xl border border-indigo-200 bg-white p-3">
                        <div className="text-xs font-bold uppercase tracking-wide text-indigo-600">
                          Proposed After State
                        </div>
                        <pre className="mt-2 overflow-x-auto font-mono text-xs text-slate-800">
                          {JSON.stringify(item.dry_run_diff_json?.after || {}, null, 2)}
                        </pre>
                      </div>
                      <div className="rounded-xl border border-slate-200 bg-white p-3">
                        <div className="text-xs font-bold uppercase tracking-wide text-emerald-700">
                          Supporting Evidence
                        </div>
                        <pre className="mt-2 overflow-x-auto font-mono text-xs text-slate-700">
                          {JSON.stringify(item.evidence_json || {}, null, 2)}
                        </pre>
                      </div>
                    </div>

                    {item.status === "PENDING" ? (
                      <div className="space-y-2 border-t border-slate-200 pt-3">
                        {!perm.allowed && (
                          <div className="flex items-center gap-2 text-xs font-medium text-rose-700">
                            <ShieldAlert className="h-4 w-4 shrink-0" />
                            <span>{perm.reason}</span>
                          </div>
                        )}
                        <div className="flex flex-wrap items-center gap-2">
                          <input
                            type="text"
                            value={notes[item.approval_id] || ""}
                            onChange={(e) =>
                              setNotes((prev) => ({ ...prev, [item.approval_id]: e.target.value }))
                            }
                            disabled={!perm.allowed}
                            placeholder="Reviewer decision note (mandatory for Reject)..."
                            className="min-w-[240px] flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs focus:border-indigo-500 focus:outline-none disabled:bg-slate-100"
                          />
                          <button
                            type="button"
                            disabled={isOnboardingLocked || !perm.allowed || busyId === item.approval_id}
                            title={
                              isOnboardingLocked
                                ? "Locked until Zentio Admin approves your business account."
                                : undefined
                            }
                            onClick={() => handleDecision(item, "APPROVED")}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:bg-slate-300"
                          >
                            {isOnboardingLocked ? <Lock className="h-3.5 w-3.5" /> : <CheckCircle2 className="h-3.5 w-3.5" />} Approve
                          </button>
                          <button
                            type="button"
                            disabled={isOnboardingLocked || !perm.allowed || busyId === item.approval_id}
                            title={
                              isOnboardingLocked
                                ? "Locked until Zentio Admin approves your business account."
                                : undefined
                            }
                            onClick={() => handleDecision(item, "REJECTED")}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-rose-700 disabled:cursor-not-allowed disabled:bg-slate-300"
                          >
                            {isOnboardingLocked ? <Lock className="h-3.5 w-3.5" /> : <XCircle className="h-3.5 w-3.5" />} Reject
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="text-xs text-slate-600">
                        <strong>Decision Note:</strong> {item.decision_note || "None recorded."}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
        </div>
      )}
    </div>
  );
}
