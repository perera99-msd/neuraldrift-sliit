"use client";

import React from "react";
import { AlertTriangle, CalendarOff, UserCheck, Users } from "lucide-react";
import { AttendanceRecord, AttendanceSummary, EmployeeHRProfile, LeaveRequest } from "@/types/erp";

interface HRDashboardKPIsProps {
  employees: EmployeeHRProfile[];
  attendance: AttendanceRecord[];
  summaries: AttendanceSummary[];
  leaveRequests: LeaveRequest[];
}

export function HRDashboardKPIs({
  employees,
  attendance,
  summaries,
  leaveRequests,
}: HRDashboardKPIsProps) {
  const activeCount = employees.filter((e) => e.employment_status !== "TERMINATED").length;
  const todayIso = new Date().toISOString().slice(0, 10);
  const todayRecords = attendance.filter((a) => a.date === todayIso);
  const presentToday = todayRecords.filter(
    (a) => a.status === "PRESENT" || a.status === "LATE" || a.status === "HALF_DAY"
  ).length;
  const onLeaveToday =
    todayRecords.filter((a) => a.status === "ON_LEAVE").length ||
    employees.filter((e) => e.employment_status === "ON_LEAVE").length;
  const absentToday = todayRecords.filter((a) => a.status === "ABSENT").length;
  const pendingLeaves = leaveRequests.filter((l) => l.status === "PENDING").length;

  const cards = [
    {
      label: "Active Headcount",
      value: activeCount,
      sub: `${employees.length} total records`,
      icon: Users,
      tone: "bg-indigo-50 text-indigo-600",
    },
    {
      label: "Present Today",
      value: presentToday,
      sub: todayIso,
      icon: UserCheck,
      tone: "bg-emerald-50 text-emerald-600",
    },
    {
      label: "On Leave",
      value: onLeaveToday,
      sub: `${pendingLeaves} pending requests`,
      icon: CalendarOff,
      tone: "bg-amber-50 text-amber-600",
    },
    {
      label: "Absent Today",
      value: absentToday,
      sub: "Unplanned absences",
      icon: AlertTriangle,
      tone: "bg-rose-50 text-rose-600",
    },
  ];

  const empNameMap = new Map<number, string>();
  employees.forEach((e) => empNameMap.set(e.id, e.full_name || e.username));

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {cards.map((c) => {
          const Icon = c.icon;
          return (
            <div
              key={c.label}
              className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-500">{c.label}</span>
                <span className={`flex h-8 w-8 items-center justify-center rounded-xl ${c.tone}`}>
                  <Icon className="h-4 w-4" />
                </span>
              </div>
              <div className="mt-2 text-2xl font-bold text-slate-900">{c.value}</div>
              <div className="mt-0.5 text-[11px] text-slate-500">{c.sub}</div>
            </div>
          );
        })}
      </div>

      {summaries.length > 0 && (
        <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm">
          <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Monthly Attendance Summary
          </h4>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-100 text-[11px] text-slate-500">
                <tr>
                  <th className="py-2 pr-4">Employee</th>
                  <th className="py-2 pr-4">Present</th>
                  <th className="py-2 pr-4">Late</th>
                  <th className="py-2 pr-4">Half Day</th>
                  <th className="py-2 pr-4">Leave</th>
                  <th className="py-2 pr-4">Absent</th>
                  <th className="py-2 text-right">Work Hours</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {summaries.map((s) => (
                  <tr key={s.employee_id}>
                    <td className="py-2 pr-4 font-medium text-slate-900">
                      {empNameMap.get(s.employee_id) || `EMP-${s.employee_id}`}
                    </td>
                    <td className="py-2 pr-4 text-emerald-700">{s.present_days}</td>
                    <td className="py-2 pr-4 text-amber-700">{s.late_days}</td>
                    <td className="py-2 pr-4 text-slate-700">{s.half_days}</td>
                    <td className="py-2 pr-4 text-indigo-700">{s.leave_days}</td>
                    <td className="py-2 pr-4 text-rose-700">{s.absent_days}</td>
                    <td className="py-2 text-right font-semibold text-slate-800">
                      {s.total_work_hours.toFixed(1)}h
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
