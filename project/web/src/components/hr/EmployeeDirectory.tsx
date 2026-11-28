"use client";

import React, { useMemo, useState } from "react";
import { Eye, Pencil, Plus, Search, Trash2 } from "lucide-react";
import { EmployeeHRProfile } from "@/types/erp";

interface EmployeeDirectoryProps {
  employees: EmployeeHRProfile[];
  canWrite: boolean;
  isAdmin: boolean;
  canViewSalary: boolean;
  onAdd: () => void;
  onEdit: (emp: EmployeeHRProfile) => void;
  onView: (emp: EmployeeHRProfile) => void;
  onTerminate: (emp: EmployeeHRProfile) => void;
}

const STATUS_STYLE: Record<string, string> = {
  ACTIVE: "border-emerald-200 bg-emerald-50 text-emerald-700",
  ON_LEAVE: "border-amber-200 bg-amber-50 text-amber-700",
  TERMINATED: "border-rose-200 bg-rose-50 text-rose-700",
};

export function EmployeeDirectory({
  employees,
  canWrite,
  isAdmin,
  canViewSalary,
  onAdd,
  onEdit,
  onView,
  onTerminate,
}: EmployeeDirectoryProps) {
  const [search, setSearch] = useState("");
  const [deptFilter, setDeptFilter] = useState("ALL");
  const [page, setPage] = useState(1);
  const pageSize = 8;

  const departments = useMemo(() => {
    const set = new Set<string>();
    employees.forEach((e) => {
      if (e.department) set.add(e.department);
    });
    return Array.from(set).sort();
  }, [employees]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return employees.filter((e) => {
      if (deptFilter !== "ALL" && e.department !== deptFilter) return false;
      if (!q) return true;
      return (
        e.username.toLowerCase().includes(q) ||
        (e.full_name || "").toLowerCase().includes(q) ||
        (e.job_title || "").toLowerCase().includes(q) ||
        e.email.toLowerCase().includes(q)
      );
    });
  }, [employees, search, deptFilter]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const rows = filtered.slice((safePage - 1) * pageSize, safePage * pageSize);

  return (
    <div className="rounded-2xl border border-slate-200/80 bg-white shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
            <input
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search name, username, title..."
              className="rounded-xl border border-slate-200 py-1.5 pl-8 pr-3 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none"
            />
          </div>
          <select
            value={deptFilter}
            onChange={(e) => {
              setDeptFilter(e.target.value);
              setPage(1);
            }}
            className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-700 focus:border-indigo-500 focus:outline-none"
          >
            <option value="ALL">All Departments</option>
            {departments.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
        </div>

        {canWrite && (
          <button
            type="button"
            onClick={onAdd}
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs hover:bg-indigo-700"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Employee
          </button>
        )}
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-4 py-3">Employee</th>
              <th className="px-4 py-3">Role</th>
              <th className="px-4 py-3">Department</th>
              <th className="px-4 py-3">Job Title</th>
              {canViewSalary && <th className="px-4 py-3">Salary</th>}
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.length === 0 ? (
              <tr>
                <td colSpan={canViewSalary ? 7 : 6} className="px-4 py-8 text-center text-slate-400">
                  No employees match the current filters.
                </td>
              </tr>
            ) : (
              rows.map((emp) => (
                <tr key={emp.id} className="hover:bg-slate-50/60">
                  <td className="px-4 py-3">
                    <div className="font-semibold text-slate-900">
                      {emp.full_name || emp.username}
                    </div>
                    <div className="text-[11px] text-slate-500">@{emp.username}</div>
                  </td>
                  <td className="px-4 py-3 text-slate-700">
                    {emp.assigned_role || emp.role}
                  </td>
                  <td className="px-4 py-3 text-slate-700">{emp.department || "—"}</td>
                  <td className="px-4 py-3 text-slate-700">{emp.job_title || "—"}</td>
                  {canViewSalary && (
                    <td className="px-4 py-3 font-medium text-slate-800">
                      {emp.salary != null ? `LKR ${emp.salary.toLocaleString()}` : "—"}
                    </td>
                  )}
                  <td className="px-4 py-3">
                    <span
                      className={`inline-flex rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                        STATUS_STYLE[emp.employment_status] ||
                        "border-slate-200 bg-slate-50 text-slate-700"
                      }`}
                    >
                      {emp.employment_status.replace("_", " ")}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center justify-end gap-1">
                      <button
                        type="button"
                        onClick={() => onView(emp)}
                        title="View Profile"
                        className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                      >
                        <Eye className="h-3.5 w-3.5" />
                      </button>
                      {canWrite && (
                        <button
                          type="button"
                          onClick={() => onEdit(emp)}
                          title="Edit Profile"
                          className="rounded-lg p-1.5 text-slate-500 hover:bg-indigo-50 hover:text-indigo-700"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                      )}
                      {isAdmin && emp.employment_status !== "TERMINATED" && (
                        <button
                          type="button"
                          onClick={() => onTerminate(emp)}
                          title="Terminate Employee"
                          className="rounded-lg p-1.5 text-slate-500 hover:bg-rose-50 hover:text-rose-700"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <div className="flex items-center justify-between border-t border-slate-100 px-4 py-3 text-xs text-slate-500">
        <span>
          Showing {rows.length} of {filtered.length} employees
        </span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            disabled={safePage <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            className="rounded-lg border border-slate-200 px-2.5 py-1 hover:bg-slate-50 disabled:opacity-40"
          >
            Prev
          </button>
          <span className="px-2 font-medium text-slate-700">
            {safePage} / {totalPages}
          </span>
          <button
            type="button"
            disabled={safePage >= totalPages}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            className="rounded-lg border border-slate-200 px-2.5 py-1 hover:bg-slate-50 disabled:opacity-40"
          >
            Next
          </button>
        </div>
      </div>
    </div>
  );
}
