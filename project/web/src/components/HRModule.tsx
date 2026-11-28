"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Building2, CalendarDays, LayoutGrid, Plus, RefreshCw, Umbrella, Users } from "lucide-react";
import {
  AttendanceCreatePayload,
  AttendanceRecord,
  AttendanceSummary,
  AttendanceUpdatePayload,
  Department,
  EmployeeHRCreatePayload,
  EmployeeHRProfile,
  EmployeeHRUpdatePayload,
  LeaveRequest,
  LeaveRequestCreatePayload,
  Role,
} from "@/types/erp";
import {
  cancelLeaveRequest,
  createAttendance,
  createDepartment,
  createHREmployee,
  createLeaveRequest,
  decideLeaveRequest,
  deleteAttendance,
  deleteHREmployee,
  fetchAttendance,
  fetchAttendanceSummary,
  fetchDepartments,
  fetchHREmployees,
  fetchLeaveRequests,
  updateAttendance,
  updateHREmployee,
} from "@/lib/api";
import { HRDashboardKPIs } from "./hr/HRDashboardKPIs";
import { EmployeeDirectory } from "./hr/EmployeeDirectory";
import { EmployeeFormModal } from "./hr/EmployeeFormModal";
import { EmployeeProfileCard } from "./hr/EmployeeProfileCard";
import { AttendanceCalendar } from "./hr/AttendanceCalendar";
import { AttendanceTable } from "./hr/AttendanceTable";
import { AttendanceFormModal } from "./hr/AttendanceFormModal";
import { LeaveRequestList } from "./hr/LeaveRequestList";
import { LeaveRequestForm } from "./hr/LeaveRequestForm";

interface HRModuleProps {
  token: string | null;
  isOnline: boolean;
  isOnboardingLocked?: boolean;
  activeRole: Role;
  currentUsername: string;
}

type HRSubTab = "overview" | "employees" | "attendance" | "leave" | "departments";

export function HRModule({
  token,
  isOnline,
  isOnboardingLocked = false,
  activeRole,
  currentUsername,
}: HRModuleProps) {
  const isManagerOrAdmin = activeRole === "Manager" || activeRole === "Admin";
  const isAdmin = activeRole === "Admin";
  const canWrite = isManagerOrAdmin && !isOnboardingLocked;

  const [subTab, setSubTab] = useState<HRSubTab>("overview");
  const [loading, setLoading] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  const [employees, setEmployees] = useState<EmployeeHRProfile[]>([]);
  const [attendance, setAttendance] = useState<AttendanceRecord[]>([]);
  const [summaries, setSummaries] = useState<AttendanceSummary[]>([]);
  const [leaveRequests, setLeaveRequests] = useState<LeaveRequest[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);

  const [month, setMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const [calEmployeeId, setCalEmployeeId] = useState<number | null>(null);

  // Modals
  const [viewingEmployee, setViewingEmployee] = useState<EmployeeHRProfile | null>(null);
  const [empModal, setEmpModal] = useState<{
    mode: "create" | "edit";
    emp?: EmployeeHRProfile | null;
  } | null>(null);
  const [empSubmitting, setEmpSubmitting] = useState(false);
  const [empError, setEmpError] = useState<string | null>(null);

  const [attModal, setAttModal] = useState<{
    mode: "create" | "edit";
    rec?: AttendanceRecord | null;
  } | null>(null);
  const [attSubmitting, setAttSubmitting] = useState(false);
  const [attError, setAttError] = useState<string | null>(null);

  const [leaveModalOpen, setLeaveModalOpen] = useState(false);
  const [leaveSubmitting, setLeaveSubmitting] = useState(false);
  const [leaveError, setLeaveError] = useState<string | null>(null);

  const [newDeptName, setNewDeptName] = useState("");
  const [newDeptDesc, setNewDeptDesc] = useState("");
  const [deptSubmitting, setDeptSubmitting] = useState(false);

  const loadAll = useCallback(async () => {
    if (!token || !isOnline || !isManagerOrAdmin) return;
    setLoading(true);
    setErrorBanner(null);
    const [empRes, attRes, sumRes, lvRes, deptRes] = await Promise.all([
      fetchHREmployees(token, { page_size: 100 }),
      fetchAttendance(token, { page_size: 200 }),
      fetchAttendanceSummary(token, month),
      fetchLeaveRequests(token, { page_size: 100 }),
      fetchDepartments(token),
    ]);
    if (empRes.ok && empRes.data) setEmployees(empRes.data);
    else if (empRes.errorMessage) setErrorBanner(empRes.errorMessage);

    if (attRes.ok && attRes.data) setAttendance(attRes.data);
    if (sumRes.ok && sumRes.data) setSummaries(sumRes.data);
    if (lvRes.ok && lvRes.data) setLeaveRequests(lvRes.data);
    if (deptRes.ok && deptRes.data) setDepartments(deptRes.data);
    setLoading(false);
  }, [token, isOnline, isManagerOrAdmin, month]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  async function handleCreateEmployee(payload: EmployeeHRCreatePayload) {
    setEmpSubmitting(true);
    setEmpError(null);
    const res = await createHREmployee(token, payload);
    setEmpSubmitting(false);
    if (!res.ok) {
      setEmpError(res.errorMessage || "Failed to create employee.");
      return;
    }
    setEmpModal(null);
    await loadAll();
  }

  async function handleUpdateEmployee(id: number, payload: EmployeeHRUpdatePayload) {
    setEmpSubmitting(true);
    setEmpError(null);
    const res = await updateHREmployee(token, id, payload);
    setEmpSubmitting(false);
    if (!res.ok) {
      setEmpError(res.errorMessage || "Failed to update employee.");
      return;
    }
    setEmpModal(null);
    await loadAll();
  }

  async function handleTerminateEmployee(emp: EmployeeHRProfile) {
    if (!isAdmin) return;
    const res = await deleteHREmployee(token, emp.id);
    if (!res.ok) {
      setErrorBanner(res.errorMessage || "Failed to terminate employee.");
      return;
    }
    await loadAll();
  }

  async function handleCreateAttendance(payload: AttendanceCreatePayload) {
    setAttSubmitting(true);
    setAttError(null);
    const res = await createAttendance(token, payload);
    setAttSubmitting(false);
    if (!res.ok) {
      setAttError(res.errorMessage || "Failed to record attendance.");
      return;
    }
    setAttModal(null);
    await loadAll();
  }

  async function handleUpdateAttendance(id: number, payload: AttendanceUpdatePayload) {
    setAttSubmitting(true);
    setAttError(null);
    const res = await updateAttendance(token, id, payload);
    setAttSubmitting(false);
    if (!res.ok) {
      setAttError(res.errorMessage || "Failed to update attendance.");
      return;
    }
    setAttModal(null);
    await loadAll();
  }

  async function handleDeleteAttendance(rec: AttendanceRecord) {
    const res = await deleteAttendance(token, rec.id);
    if (!res.ok) {
      setErrorBanner(res.errorMessage || "Failed to delete attendance record.");
      return;
    }
    await loadAll();
  }

  async function handleSubmitLeave(payload: LeaveRequestCreatePayload) {
    setLeaveSubmitting(true);
    setLeaveError(null);
    const res = await createLeaveRequest(token, payload);
    setLeaveSubmitting(false);
    if (!res.ok) {
      setLeaveError(res.errorMessage || "Failed to submit leave request.");
      return;
    }
    setLeaveModalOpen(false);
    await loadAll();
  }

  async function handleDecideLeave(id: number, decision: "APPROVED" | "REJECTED") {
    const res = await decideLeaveRequest(token, id, { decision });
    if (!res.ok) {
      setErrorBanner(res.errorMessage || "Failed to update leave decision.");
      return;
    }
    await loadAll();
  }

  async function handleCancelLeave(id: number) {
    const res = await cancelLeaveRequest(token, id);
    if (!res.ok) {
      setErrorBanner(res.errorMessage || "Failed to cancel leave request.");
      return;
    }
    await loadAll();
  }

  async function handleCreateDepartment(e: React.FormEvent) {
    e.preventDefault();
    if (!newDeptName.trim()) return;
    setDeptSubmitting(true);
    const res = await createDepartment(token, {
      name: newDeptName.trim(),
      description: newDeptDesc.trim() || null,
    });
    setDeptSubmitting(false);
    if (!res.ok) {
      setErrorBanner(res.errorMessage || "Failed to create department.");
      return;
    }
    setNewDeptName("");
    setNewDeptDesc("");
    await loadAll();
  }

  if (!isManagerOrAdmin) {
    return (
      <div className="rounded-2xl border border-amber-200 bg-amber-50 p-6 text-sm text-amber-900">
        Human Resources management is restricted to <strong>Manager</strong> and{" "}
        <strong>Admin</strong> roles.
      </div>
    );
  }

  const tabs: Array<{ id: HRSubTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: "overview", label: "Overview", icon: LayoutGrid },
    { id: "employees", label: "Employees", icon: Users },
    { id: "attendance", label: "Attendance", icon: CalendarDays },
    { id: "leave", label: "Leave Requests", icon: Umbrella },
    { id: "departments", label: "Departments", icon: Building2 },
  ];

  return (
    <div className="space-y-4">
      {!isOnline && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-900">
          Offline mode — connect to the backend to load and manage HR records.
        </div>
      )}

      {errorBanner && (
        <div className="flex items-center justify-between rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs text-rose-800">
          <span>{errorBanner}</span>
          <button
            type="button"
            onClick={() => setErrorBanner(null)}
            className="underline opacity-75 hover:opacity-100"
          >
            Dismiss
          </button>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 rounded-2xl border border-slate-200/80 bg-white p-1 shadow-xs">
          {tabs.map((t) => {
            const Icon = t.icon;
            const active = subTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setSubTab(t.id)}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                  active
                    ? "bg-indigo-600 text-white shadow-xs"
                    : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {t.label}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          disabled={loading || !isOnline}
          onClick={loadAll}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 shadow-xs hover:bg-slate-50 disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          Refresh
        </button>
      </div>

      {subTab === "overview" && (
        <HRDashboardKPIs
          employees={employees}
          attendance={attendance}
          summaries={summaries}
          leaveRequests={leaveRequests}
        />
      )}

      {subTab === "employees" && (
        <div className="space-y-4">
          {viewingEmployee && (
            <EmployeeProfileCard
              employee={viewingEmployee}
              canViewSalary={isManagerOrAdmin}
              canViewNationalId={isAdmin}
              onClose={() => setViewingEmployee(null)}
            />
          )}
          <EmployeeDirectory
            employees={employees}
            canWrite={canWrite}
            isAdmin={isAdmin && !isOnboardingLocked}
            canViewSalary={isManagerOrAdmin}
            onAdd={() => {
              setEmpError(null);
              setEmpModal({ mode: "create" });
            }}
            onEdit={(emp) => {
              setEmpError(null);
              setEmpModal({ mode: "edit", emp });
            }}
            onView={(emp) => setViewingEmployee(emp)}
            onTerminate={handleTerminateEmployee}
          />
        </div>
      )}

      {subTab === "attendance" && (
        <div className="space-y-4">
          <AttendanceCalendar
            month={month}
            employeeId={calEmployeeId}
            employees={employees}
            records={attendance}
            onMonthChange={setMonth}
            onEmployeeChange={setCalEmployeeId}
          />
          <AttendanceTable
            records={attendance}
            employees={employees}
            canManage={canWrite}
            onAdd={() => {
              setAttError(null);
              setAttModal({ mode: "create" });
            }}
            onEdit={(rec) => {
              setAttError(null);
              setAttModal({ mode: "edit", rec });
            }}
            onDelete={handleDeleteAttendance}
          />
        </div>
      )}

      {subTab === "leave" && (
        <LeaveRequestList
          requests={leaveRequests}
          canApprove={canWrite}
          currentUsername={currentUsername}
          onNewRequest={() => {
            setLeaveError(null);
            setLeaveModalOpen(true);
          }}
          onDecide={handleDecideLeave}
          onCancel={handleCancelLeave}
        />
      )}

      {subTab === "departments" && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm lg:col-span-2">
            <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Departments ({departments.length})
            </h4>
            <div className="mt-3 divide-y divide-slate-100 text-xs">
              {departments.length === 0 ? (
                <p className="py-6 text-center text-slate-400">No departments created yet.</p>
              ) : (
                departments.map((d) => (
                  <div key={d.id} className="flex items-center justify-between py-3">
                    <div>
                      <div className="font-semibold text-slate-900">{d.name}</div>
                      <div className="text-slate-500">{d.description || "No description"}</div>
                    </div>
                    <span className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-[11px] text-slate-600">
                      Head: {d.head_username || "Unassigned"}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>

          {isAdmin && !isOnboardingLocked && (
            <form
              onSubmit={handleCreateDepartment}
              className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm text-xs space-y-3"
            >
              <h4 className="font-semibold text-slate-900">Add Department</h4>
              <label className="block">
                <span className="font-medium text-slate-700">Name *</span>
                <input
                  required
                  value={newDeptName}
                  onChange={(e) => setNewDeptName(e.target.value)}
                  placeholder="e.g. Operations"
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-slate-900 focus:border-indigo-500 focus:outline-none"
                />
              </label>
              <label className="block">
                <span className="font-medium text-slate-700">Description</span>
                <textarea
                  rows={2}
                  value={newDeptDesc}
                  onChange={(e) => setNewDeptDesc(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-slate-900 focus:border-indigo-500 focus:outline-none"
                />
              </label>
              <button
                type="submit"
                disabled={deptSubmitting}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                <Plus className="h-3.5 w-3.5" />
                {deptSubmitting ? "Creating..." : "Create Department"}
              </button>
            </form>
          )}
        </div>
      )}

      {empModal && (
        <EmployeeFormModal
          mode={empModal.mode}
          initial={empModal.emp}
          isAdmin={isAdmin}
          departments={departments.map((d) => d.name)}
          submitting={empSubmitting}
          error={empError}
          onClose={() => setEmpModal(null)}
          onSubmitCreate={handleCreateEmployee}
          onSubmitEdit={handleUpdateEmployee}
        />
      )}

      {attModal && (
        <AttendanceFormModal
          mode={attModal.mode}
          initial={attModal.rec}
          employees={employees}
          submitting={attSubmitting}
          error={attError}
          onClose={() => setAttModal(null)}
          onSubmitCreate={handleCreateAttendance}
          onSubmitEdit={handleUpdateAttendance}
        />
      )}

      {leaveModalOpen && (
        <LeaveRequestForm
          submitting={leaveSubmitting}
          error={leaveError}
          onClose={() => setLeaveModalOpen(false)}
          onSubmit={handleSubmitLeave}
        />
      )}
    </div>
  );
}
