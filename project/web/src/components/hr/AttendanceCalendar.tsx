"use client";

import React, { useMemo } from "react";
import { AttendanceRecord, AttendanceStatus, EmployeeHRProfile } from "@/types/erp";

interface AttendanceCalendarProps {
  month: string; // YYYY-MM
  employeeId: number | null;
  employees: EmployeeHRProfile[];
  records: AttendanceRecord[];
  onMonthChange: (month: string) => void;
  onEmployeeChange: (employeeId: number | null) => void;
}

const CELL_COLORS: Record<AttendanceStatus, string> = {
  PRESENT: "border-emerald-200 bg-emerald-50 text-emerald-700",
  LATE: "border-amber-200 bg-amber-50 text-amber-700",
  HALF_DAY: "border-sky-200 bg-sky-50 text-sky-700",
  ON_LEAVE: "border-indigo-200 bg-indigo-50 text-indigo-700",
  ABSENT: "border-rose-200 bg-rose-50 text-rose-700",
};

export function AttendanceCalendar({
  month,
  employeeId,
  employees,
  records,
  onMonthChange,
  onEmployeeChange,
}: AttendanceCalendarProps) {
  const [year, mo] = month.split("-").map(Number);
  const daysInMonth = useMemo(() => {
    if (!year || !mo) return 30;
    return new Date(year, mo, 0).getDate();
  }, [year, mo]);

  const byDay = useMemo(() => {
    const map = new Map<number, AttendanceRecord>();
    records.forEach((r) => {
      if (employeeId && r.employee_id !== employeeId) return;
      if (!r.date.startsWith(month)) return;
      const day = Number(r.date.slice(8, 10));
      if (!map.has(day)) map.set(day, r);
    });
    return map;
  }, [records, employeeId, month]);

  return (
    <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
        <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
          Monthly Attendance Grid
        </h4>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <select
            value={employeeId ?? ""}
            onChange={(e) => onEmployeeChange(e.target.value ? Number(e.target.value) : null)}
            className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-slate-700 focus:border-indigo-500 focus:outline-none"
          >
            <option value="">All Employees</option>
            {employees.map((emp) => (
              <option key={emp.id} value={emp.id}>
                {emp.full_name || emp.username}
              </option>
            ))}
          </select>
          <input
            type="month"
            value={month}
            onChange={(e) => onMonthChange(e.target.value)}
            className="rounded-xl border border-slate-200 px-3 py-1.5 text-slate-700 focus:border-indigo-500 focus:outline-none"
          />
        </div>
      </div>

      <div className="mt-4 grid grid-cols-7 gap-2 text-center text-xs">
        {Array.from({ length: daysInMonth }, (_, idx) => {
          const day = idx + 1;
          const rec = byDay.get(day);
          const tone = rec
            ? CELL_COLORS[rec.status]
            : "border-slate-100 bg-slate-50/50 text-slate-400";
          return (
            <div
              key={day}
              title={rec ? `${rec.date}: ${rec.status}` : `${month}-${String(day).padStart(2, "0")}`}
              className={`rounded-xl border p-2 ${tone}`}
            >
              <div className="font-semibold">{day}</div>
              <div className="mt-0.5 truncate text-[10px]">
                {rec ? rec.status.replace("_", " ") : "—"}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
