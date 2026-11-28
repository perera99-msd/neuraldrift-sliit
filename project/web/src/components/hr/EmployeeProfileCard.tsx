"use client";

import React from "react";
import { Building2, Calendar, Mail, MapPin, Phone, Shield, User, X } from "lucide-react";
import { EmployeeHRProfile } from "@/types/erp";

interface EmployeeProfileCardProps {
  employee: EmployeeHRProfile;
  canViewSalary: boolean;
  canViewNationalId: boolean;
  onClose?: () => void;
}

const STATUS_BADGES: Record<string, string> = {
  ACTIVE: "border-emerald-200 bg-emerald-50 text-emerald-700",
  ON_LEAVE: "border-amber-200 bg-amber-50 text-amber-700",
  TERMINATED: "border-rose-200 bg-rose-50 text-rose-700",
};

export function EmployeeProfileCard({
  employee,
  canViewSalary,
  canViewNationalId,
  onClose,
}: EmployeeProfileCardProps) {
  return (
    <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm">
      <div className="flex items-start justify-between gap-4 border-b border-slate-100 pb-4">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
            <User className="h-5 w-5" />
          </div>
          <div>
            <h3 className="text-base font-semibold text-slate-900">
              {employee.full_name || employee.username}
            </h3>
            <p className="text-xs text-slate-500">
              @{employee.username} · {employee.job_title || employee.assigned_role || employee.role}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <span
            className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
              STATUS_BADGES[employee.employment_status] || "border-slate-200 bg-slate-50 text-slate-700"
            }`}
          >
            {employee.employment_status.replace("_", " ")}
          </span>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              aria-label="Close profile"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      <div className="mt-4 grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
        <div className="flex items-center gap-2 text-slate-600">
          <Building2 className="h-3.5 w-3.5 text-slate-400" />
          <span className="font-medium text-slate-500">Department:</span>
          <span className="text-slate-900">{employee.department || "Unassigned"}</span>
        </div>
        <div className="flex items-center gap-2 text-slate-600">
          <Shield className="h-3.5 w-3.5 text-slate-400" />
          <span className="font-medium text-slate-500">Role:</span>
          <span className="text-slate-900">{employee.assigned_role || employee.role}</span>
        </div>
        <div className="flex items-center gap-2 text-slate-600">
          <Mail className="h-3.5 w-3.5 text-slate-400" />
          <span className="font-medium text-slate-500">Email:</span>
          <span className="truncate text-slate-900">{employee.email || "—"}</span>
        </div>
        <div className="flex items-center gap-2 text-slate-600">
          <Phone className="h-3.5 w-3.5 text-slate-400" />
          <span className="font-medium text-slate-500">Contact:</span>
          <span className="text-slate-900">{employee.masked_contact || "—"}</span>
        </div>
        <div className="flex items-center gap-2 text-slate-600">
          <Calendar className="h-3.5 w-3.5 text-slate-400" />
          <span className="font-medium text-slate-500">Hire Date:</span>
          <span className="text-slate-900">{employee.hire_date || "—"}</span>
        </div>
        <div className="flex items-center gap-2 text-slate-600">
          <MapPin className="h-3.5 w-3.5 text-slate-400" />
          <span className="font-medium text-slate-500">Address:</span>
          <span className="truncate text-slate-900">{employee.address || "—"}</span>
        </div>
        {canViewSalary && (
          <div className="flex items-center gap-2 text-slate-600">
            <span className="font-medium text-slate-500">Salary:</span>
            <span className="font-semibold text-slate-900">
              {employee.salary != null ? `LKR ${employee.salary.toLocaleString()}` : "—"}
            </span>
          </div>
        )}
        {canViewNationalId && (
          <div className="flex items-center gap-2 text-slate-600">
            <span className="font-medium text-slate-500">National ID:</span>
            <span className="font-mono text-slate-900">{employee.national_id || "—"}</span>
          </div>
        )}
      </div>

      {(employee.emergency_contact_name || employee.emergency_contact_phone) && (
        <div className="mt-4 rounded-xl border border-slate-100 bg-slate-50/70 px-3 py-2 text-xs text-slate-600">
          <span className="font-medium text-slate-700">Emergency Contact: </span>
          {employee.emergency_contact_name || "—"}
          {employee.emergency_contact_phone ? ` (${employee.emergency_contact_phone})` : ""}
        </div>
      )}
    </div>
  );
}
