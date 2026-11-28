"use client";

import React, { useState } from "react";
import { X } from "lucide-react";
import {
  AttendanceCreatePayload,
  AttendanceRecord,
  AttendanceStatus,
  AttendanceUpdatePayload,
  EmployeeHRProfile,
} from "@/types/erp";

interface AttendanceFormModalProps {
  mode: "create" | "edit";
  initial?: AttendanceRecord | null;
  employees: EmployeeHRProfile[];
  submitting: boolean;
  error: string | null;
  onClose: () => void;
  onSubmitCreate: (payload: AttendanceCreatePayload) => Promise<void>;
  onSubmitEdit: (id: number, payload: AttendanceUpdatePayload) => Promise<void>;
}

const STATUSES: AttendanceStatus[] = ["PRESENT", "LATE", "HALF_DAY", "ON_LEAVE", "ABSENT"];

function toTimeInput(iso: string | null | undefined): string {
  if (!iso) return "";
  const m = iso.match(/T(\d{2}:\d{2})/);
  return m ? m[1] : "";
}

export function AttendanceFormModal({
  mode,
  initial,
  employees,
  submitting,
  error,
  onClose,
  onSubmitCreate,
  onSubmitEdit,
}: AttendanceFormModalProps) {
  const todayIso = new Date().toISOString().slice(0, 10);
  const [employeeId, setEmployeeId] = useState<number>(
    initial?.employee_id || employees[0]?.id || 0
  );
  const [attDate, setAttDate] = useState(initial?.date || todayIso);
  const [status, setStatus] = useState<AttendanceStatus>(initial?.status || "PRESENT");
  const [checkInTime, setCheckInTime] = useState(toTimeInput(initial?.check_in));
  const [checkOutTime, setCheckOutTime] = useState(toTimeInput(initial?.check_out));
  const [notes, setNotes] = useState(initial?.notes || "");

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const dateBase = initial?.date || attDate;
    const checkIn = checkInTime ? `${dateBase}T${checkInTime}:00Z` : null;
    const checkOut = checkOutTime ? `${dateBase}T${checkOutTime}:00Z` : null;

    if (mode === "create") {
      await onSubmitCreate({
        employee_id: employeeId,
        date: attDate,
        status,
        check_in: checkIn,
        check_out: checkOut,
        notes: notes.trim() || null,
      });
    } else if (initial) {
      await onSubmitEdit(initial.id, {
        status,
        check_in: checkIn,
        check_out: checkOut,
        notes: notes.trim() || null,
      });
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-xs">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <h3 className="text-base font-semibold text-slate-900">
            {mode === "create" ? "Record Attendance" : `Edit Attendance (${initial?.date})`}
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

        <form onSubmit={handleSubmit} className="mt-4 space-y-3 text-xs">
          {mode === "create" && (
            <>
              <label className="block">
                <span className="font-medium text-slate-700">Employee *</span>
                <select
                  required
                  value={employeeId}
                  onChange={(e) => setEmployeeId(Number(e.target.value))}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-slate-900 focus:border-indigo-500 focus:outline-none"
                >
                  {employees.map((emp) => (
                    <option key={emp.id} value={emp.id}>
                      {emp.full_name || emp.username} (@{emp.username})
                    </option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className="font-medium text-slate-700">Date *</span>
                <input
                  required
                  type="date"
                  value={attDate}
                  onChange={(e) => setAttDate(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-slate-900 focus:border-indigo-500 focus:outline-none"
                />
              </label>
            </>
          )}

          <label className="block">
            <span className="font-medium text-slate-700">Status *</span>
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value as AttendanceStatus)}
              className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-slate-900 focus:border-indigo-500 focus:outline-none"
            >
              {STATUSES.map((s) => (
                <option key={s} value={s}>
                  {s.replace("_", " ")}
                </option>
              ))}
            </select>
          </label>

          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="font-medium text-slate-700">Check In</span>
              <input
                type="time"
                value={checkInTime}
                onChange={(e) => setCheckInTime(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-slate-900 focus:border-indigo-500 focus:outline-none"
              />
            </label>
            <label className="block">
              <span className="font-medium text-slate-700">Check Out</span>
              <input
                type="time"
                value={checkOutTime}
                onChange={(e) => setCheckOutTime(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-slate-900 focus:border-indigo-500 focus:outline-none"
              />
            </label>
          </div>

          <label className="block">
            <span className="font-medium text-slate-700">Notes</span>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-slate-900 focus:border-indigo-500 focus:outline-none"
            />
          </label>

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
              {submitting ? "Saving..." : mode === "create" ? "Save Record" : "Update"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
