"use client";

import React, { useMemo, useState } from "react";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { AttendanceRecord, AttendanceStatus, EmployeeHRProfile } from "@/types/erp";

interface AttendanceTableProps {
  records: AttendanceRecord[];
  employees: EmployeeHRProfile[];
  canManage: boolean;
  onAdd: () => void;
  onEdit: (rec: AttendanceRecord) => void;
  onDelete: (rec: AttendanceRecord) => void;
}

const STATUS_BADGES: Record<AttendanceStatus, string> = {
  PRESENT: "border-emerald-200 bg-emerald-50 text-emerald-700",
  LATE: "border-amber-200 bg-amber-50 text-amber-700",
  HALF_DAY: "border-sky-200 bg-sky-50 text-sky-700",
  ON_LEAVE: "border-indigo-200 bg-indigo-50 text-indigo-700",
  ABSENT: "border-rose-200 bg-rose-50 text-rose-700",
};

function fmtTime(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

export function AttendanceTable({
  records,
  employees,
  canManage,
  onAdd,
  onEdit,
  onDelete,
}: AttendanceTableProps) {
  const [empFilter, setEmpFilter] = useState("ALL");
  const [statusFilter, setStatusFilter] = useState("ALL");

  const empMap = useMemo(() => {
    const m = new Map<number, string>();
    employees.forEach((e) => m.set(e.id, e.full_name || e.username));
    return m;
  }, [employees]);

  const filtered = useMemo(() => {
    return records.filter((r) => {
      if (empFilter !== "ALL" && String(r.employee_id) !== empFilter) return false;
      if (statusFilter !== "ALL" && r.status !== statusFilter) return false;
      return true;
    });
  }, [records, empFilter, statusFilter]);

  return (
    <div className="rounded-2xl border border-slate-200/80 bg-white shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 p-4">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <select
            value={empFilter}
            onChange={(e) => setEmpFilter(e.target.value)}
            className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-slate-700 focus:border-indigo-500 focus:outline-none"
          >
            <option value="ALL">All Employees</option>
            {employees.map((e) => (
              <option key={e.id} value={String(e.id)}>
                {e.full_name || e.username}
              </option>
            ))}
          </select>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-slate-700 focus:border-indigo-500 focus:outline-none"
          >
            <option value="ALL">All Statuses</option>
            {(["PRESENT", "LATE", "HALF_DAY", "ON_LEAVE", "ABSENT"] as AttendanceStatus[]).map(
              (s) => (
                <option key={s} value={s}>
                  {s.replace("_", " ")}
                </option>
              )
            )}
          </select>
        </div>

        {canManage && (
          <button
            type="button"
            onClick={onAdd}
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs hover:bg-indigo-700"
          >
            <Plus className="h-3.5 w-3.5" />
            Record Attendance
          </button>
        )}
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-4 py-3">Date</th>
              <th className="px-4 py-3">Employee</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Check In</th>
              <th className="px-4 py-3">Check Out</th>
              <th className="px-4 py-3">Hours</th>
              <th className="px-4 py-3">Notes</th>
              {canManage && <th className="px-4 py-3 text-right">Actions</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={canManage ? 8 : 7} className="px-4 py-8 text-center text-slate-400">
                  No attendance records found.
                </td>
              </tr>
            ) : (
              filtered.map((rec) => (
                <tr key={rec.id} className="hover:bg-slate-50/60">
                  <td className="px-4 py-3 font-medium text-slate-900">{rec.date}</td>
                  <td className="px-4 py-3 text-slate-700">
                    {empMap.get(rec.employee_id) || rec.employee_username || `EMP-${rec.employee_id}`}
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`inline-flex rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                        STATUS_BADGES[rec.status]
                      }`}
                    >
                      {rec.status.replace("_", " ")}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-slate-600">{fmtTime(rec.check_in)}</td>
                  <td className="px-4 py-3 text-slate-600">{fmtTime(rec.check_out)}</td>
                  <td className="px-4 py-3 font-medium text-slate-800">
                    {rec.work_hours != null ? `${rec.work_hours.toFixed(1)}h` : "—"}
                  </td>
                  <td className="max-w-[180px] truncate px-4 py-3 text-slate-500">
                    {rec.notes || "—"}
                  </td>
                  {canManage && (
                    <td className="px-4 py-3">
                      <div className="flex items-center justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => onEdit(rec)}
                          title="Edit"
                          className="rounded-lg p-1.5 text-slate-500 hover:bg-indigo-50 hover:text-indigo-700"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDelete(rec)}
                          title="Delete"
                          className="rounded-lg p-1.5 text-slate-500 hover:bg-rose-50 hover:text-rose-700"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  )}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
