"use client";

import React, { useMemo, useState } from "react";
import { Check, Plus, X } from "lucide-react";
import { LeaveRequest, LeaveStatus } from "@/types/erp";

interface LeaveRequestListProps {
  requests: LeaveRequest[];
  canApprove: boolean;
  currentUsername: string;
  onNewRequest: () => void;
  onDecide: (id: number, decision: "APPROVED" | "REJECTED") => Promise<void>;
  onCancel: (id: number) => Promise<void>;
}

const STATUS_BADGE: Record<LeaveStatus, string> = {
  PENDING: "border-amber-200 bg-amber-50 text-amber-700",
  APPROVED: "border-emerald-200 bg-emerald-50 text-emerald-700",
  REJECTED: "border-rose-200 bg-rose-50 text-rose-700",
  CANCELLED: "border-slate-200 bg-slate-100 text-slate-600",
};

export function LeaveRequestList({
  requests,
  canApprove,
  currentUsername,
  onNewRequest,
  onDecide,
  onCancel,
}: LeaveRequestListProps) {
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [busyId, setBusyId] = useState<number | null>(null);

  const filtered = useMemo(() => {
    if (statusFilter === "ALL") return requests;
    return requests.filter((r) => r.status === statusFilter);
  }, [requests, statusFilter]);

  async function handleAction(id: number, fn: () => Promise<void>) {
    setBusyId(id);
    try {
      await fn();
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="rounded-2xl border border-slate-200/80 bg-white shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 p-4">
        <div className="flex items-center gap-2 text-xs">
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-slate-700 focus:border-indigo-500 focus:outline-none"
          >
            <option value="ALL">All Statuses</option>
            <option value="PENDING">Pending</option>
            <option value="APPROVED">Approved</option>
            <option value="REJECTED">Rejected</option>
            <option value="CANCELLED">Cancelled</option>
          </select>
        </div>

        <button
          type="button"
          onClick={onNewRequest}
          className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs hover:bg-indigo-700"
        >
          <Plus className="h-3.5 w-3.5" />
          New Leave Request
        </button>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-4 py-3">ID</th>
              <th className="px-4 py-3">Employee</th>
              <th className="px-4 py-3">Type</th>
              <th className="px-4 py-3">Dates</th>
              <th className="px-4 py-3">Days</th>
              <th className="px-4 py-3">Reason</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={8} className="px-4 py-8 text-center text-slate-400">
                  No leave requests found.
                </td>
              </tr>
            ) : (
              filtered.map((lv) => {
                const isOwn = lv.employee_username === currentUsername;
                const isPending = lv.status === "PENDING";
                return (
                  <tr key={lv.id} className="hover:bg-slate-50/60">
                    <td className="px-4 py-3 font-mono text-slate-500">LV-{lv.id}</td>
                    <td className="px-4 py-3 font-medium text-slate-900">
                      {lv.employee_username || `EMP-${lv.employee_id}`}
                    </td>
                    <td className="px-4 py-3 text-slate-700">{lv.leave_type}</td>
                    <td className="px-4 py-3 text-slate-700">
                      {lv.start_date} → {lv.end_date}
                    </td>
                    <td className="px-4 py-3 font-medium text-slate-800">{lv.days_count}</td>
                    <td className="max-w-[180px] truncate px-4 py-3 text-slate-500">
                      {lv.reason || "—"}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                          STATUS_BADGE[lv.status]
                        }`}
                      >
                        {lv.status}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center justify-end gap-1">
                        {isPending && canApprove && (
                          <>
                            <button
                              type="button"
                              disabled={busyId === lv.id}
                              onClick={() => handleAction(lv.id, () => onDecide(lv.id, "APPROVED"))}
                              className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-1 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100 disabled:opacity-40"
                            >
                              <Check className="h-3 w-3" />
                              Approve
                            </button>
                            <button
                              type="button"
                              disabled={busyId === lv.id}
                              onClick={() => handleAction(lv.id, () => onDecide(lv.id, "REJECTED"))}
                              className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-40"
                            >
                              <X className="h-3 w-3" />
                              Reject
                            </button>
                          </>
                        )}
                        {isPending && isOwn && (
                          <button
                            type="button"
                            disabled={busyId === lv.id}
                            onClick={() => handleAction(lv.id, () => onCancel(lv.id))}
                            className="rounded-lg border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-100 disabled:opacity-40"
                          >
                            Cancel
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
