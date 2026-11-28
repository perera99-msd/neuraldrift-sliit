"use client";

import React, { useState } from "react";
import { X } from "lucide-react";
import {
  EmployeeHRCreatePayload,
  EmployeeHRProfile,
  EmployeeHRUpdatePayload,
  EmploymentStatus,
  Role,
} from "@/types/erp";

interface EmployeeFormModalProps {
  mode: "create" | "edit";
  initial?: EmployeeHRProfile | null;
  isAdmin: boolean;
  departments: string[];
  submitting: boolean;
  error: string | null;
  onClose: () => void;
  onSubmitCreate: (payload: EmployeeHRCreatePayload) => Promise<void>;
  onSubmitEdit: (id: number, payload: EmployeeHRUpdatePayload) => Promise<void>;
}

const ROLES: Role[] = ["Cashier", "Storekeeper", "Purchasing_Officer", "Manager", "Admin"];
const STATUSES: EmploymentStatus[] = ["ACTIVE", "ON_LEAVE", "TERMINATED"];

export function EmployeeFormModal({
  mode,
  initial,
  isAdmin,
  departments,
  submitting,
  error,
  onClose,
  onSubmitCreate,
  onSubmitEdit,
}: EmployeeFormModalProps) {
  const [username, setUsername] = useState(initial?.username || "");
  const [password, setPassword] = useState("");
  const [email, setEmail] = useState(initial?.email || "");
  const [maskedContact, setMaskedContact] = useState(initial?.masked_contact || "");
  const [role, setRole] = useState<Role>(initial?.role || "Cashier");
  const [fullName, setFullName] = useState(initial?.full_name || "");
  const [department, setDepartment] = useState(initial?.department || "");
  const [jobTitle, setJobTitle] = useState(initial?.job_title || "");
  const [hireDate, setHireDate] = useState(initial?.hire_date || "");
  const [employmentStatus, setEmploymentStatus] = useState<EmploymentStatus>(
    initial?.employment_status || "ACTIVE"
  );
  const [salary, setSalary] = useState(initial?.salary != null ? String(initial.salary) : "");
  const [nationalId, setNationalId] = useState(initial?.national_id || "");
  const [address, setAddress] = useState(initial?.address || "");
  const [emergencyName, setEmergencyName] = useState(initial?.emergency_contact_name || "");
  const [emergencyPhone, setEmergencyPhone] = useState(initial?.emergency_contact_phone || "");

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const parsedSalary = salary.trim() ? Number(salary) : null;
    if (mode === "create") {
      const payload: EmployeeHRCreatePayload = {
        username: username.trim(),
        password,
        email: email.trim(),
        masked_contact: maskedContact.trim(),
        role,
        full_name: fullName.trim() || null,
        department: department.trim() || null,
        job_title: jobTitle.trim() || null,
        hire_date: hireDate || null,
        employment_status: employmentStatus,
        salary: parsedSalary,
        national_id: isAdmin && nationalId.trim() ? nationalId.trim() : null,
        address: address.trim() || null,
        emergency_contact_name: emergencyName.trim() || null,
        emergency_contact_phone: emergencyPhone.trim() || null,
      };
      await onSubmitCreate(payload);
    } else if (initial) {
      const payload: EmployeeHRUpdatePayload = {
        full_name: fullName.trim() || null,
        department: department.trim() || null,
        job_title: jobTitle.trim() || null,
        hire_date: hireDate || null,
        employment_status: employmentStatus,
        address: address.trim() || null,
        emergency_contact_name: emergencyName.trim() || null,
        emergency_contact_phone: emergencyPhone.trim() || null,
      };
      if (parsedSalary !== null) payload.salary = parsedSalary;
      if (isAdmin) {
        payload.role = role;
        if (nationalId.trim()) payload.national_id = nationalId.trim();
      }
      await onSubmitEdit(initial.id, payload);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-xs">
      <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <h3 className="text-base font-semibold text-slate-900">
            {mode === "create" ? "Add Employee HR Profile" : `Edit ${initial?.username}`}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {error && (
          <div className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-4 space-y-4 text-xs">
          {mode === "create" && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="block">
                <span className="font-medium text-slate-700">Username *</span>
                <input
                  required
                  minLength={2}
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-slate-900 focus:border-indigo-500 focus:outline-none"
                />
              </label>
              <label className="block">
                <span className="font-medium text-slate-700">Password *</span>
                <input
                  required
                  type="password"
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-slate-900 focus:border-indigo-500 focus:outline-none"
                />
              </label>
              <label className="block">
                <span className="font-medium text-slate-700">Email</span>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-slate-900 focus:border-indigo-500 focus:outline-none"
                />
              </label>
              <label className="block">
                <span className="font-medium text-slate-700">Contact Phone</span>
                <input
                  value={maskedContact}
                  onChange={(e) => setMaskedContact(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-slate-900 focus:border-indigo-500 focus:outline-none"
                />
              </label>
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="font-medium text-slate-700">Full Name</span>
              <input
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-slate-900 focus:border-indigo-500 focus:outline-none"
              />
            </label>
            <label className="block">
              <span className="font-medium text-slate-700">Department</span>
              <input
                list="hr-department-options"
                value={department}
                onChange={(e) => setDepartment(e.target.value)}
                placeholder="e.g. Sales, Warehouse"
                className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-slate-900 focus:border-indigo-500 focus:outline-none"
              />
              <datalist id="hr-department-options">
                {departments.map((d) => (
                  <option key={d} value={d} />
                ))}
              </datalist>
            </label>
            <label className="block">
              <span className="font-medium text-slate-700">Job Title</span>
              <input
                value={jobTitle}
                onChange={(e) => setJobTitle(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-slate-900 focus:border-indigo-500 focus:outline-none"
              />
            </label>
            <label className="block">
              <span className="font-medium text-slate-700">Hire Date</span>
              <input
                type="date"
                value={hireDate}
                onChange={(e) => setHireDate(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-slate-900 focus:border-indigo-500 focus:outline-none"
              />
            </label>
            <label className="block">
              <span className="font-medium text-slate-700">Employment Status</span>
              <select
                value={employmentStatus}
                onChange={(e) => setEmploymentStatus(e.target.value as EmploymentStatus)}
                className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-slate-900 focus:border-indigo-500 focus:outline-none"
              >
                {STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {s.replace("_", " ")}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="font-medium text-slate-700">
                Role {!isAdmin && "(Admin only for Manager/Admin)"}
              </span>
              <select
                value={role}
                disabled={mode === "edit" && !isAdmin}
                onChange={(e) => setRole(e.target.value as Role)}
                className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-slate-900 disabled:bg-slate-50 disabled:text-slate-400 focus:border-indigo-500 focus:outline-none"
              >
                {ROLES.filter((r) => isAdmin || (r !== "Manager" && r !== "Admin")).map((r) => (
                  <option key={r} value={r}>
                    {r.replace("_", " ")}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="font-medium text-slate-700">Salary (LKR)</span>
              <input
                type="number"
                min="0"
                step="0.01"
                value={salary}
                onChange={(e) => setSalary(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-slate-900 focus:border-indigo-500 focus:outline-none"
              />
            </label>
            {isAdmin && (
              <label className="block">
                <span className="font-medium text-slate-700">National ID (Admin only)</span>
                <input
                  value={nationalId}
                  onChange={(e) => setNationalId(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-slate-900 focus:border-indigo-500 focus:outline-none"
                />
              </label>
            )}
          </div>

          <label className="block">
            <span className="font-medium text-slate-700">Address</span>
            <input
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-slate-900 focus:border-indigo-500 focus:outline-none"
            />
          </label>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="font-medium text-slate-700">Emergency Contact Name</span>
              <input
                value={emergencyName}
                onChange={(e) => setEmergencyName(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-slate-900 focus:border-indigo-500 focus:outline-none"
              />
            </label>
            <label className="block">
              <span className="font-medium text-slate-700">Emergency Contact Phone</span>
              <input
                value={emergencyPhone}
                onChange={(e) => setEmergencyPhone(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-slate-900 focus:border-indigo-500 focus:outline-none"
              />
            </label>
          </div>

          <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-200 px-4 py-2 font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-xl bg-indigo-600 px-4 py-2 font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              {submitting ? "Saving..." : mode === "create" ? "Create Employee" : "Save Changes"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
