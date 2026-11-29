"use client";

import React from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Shield,
  ShieldAlert,
  Sparkles,
  XCircle,
} from "lucide-react";
import { Role } from "@/types/erp";

const ROLE_STYLES: Record<Role, string> = {
  Cashier: "bg-indigo-50 text-indigo-700 ring-indigo-200",
  Storekeeper: "bg-cyan-50 text-cyan-800 ring-cyan-200",
  Purchasing_Officer: "bg-slate-100 text-slate-800 ring-slate-200",
  Manager: "bg-indigo-100 text-indigo-800 ring-indigo-200",
  Admin: "bg-slate-900 text-white ring-slate-700",
};

export function RoleBadge({ role, compact = false }: { role: Role; compact?: boolean }) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full font-mono font-semibold ring-1 ${
        ROLE_STYLES[role] || "bg-slate-100 text-slate-700 ring-slate-200"
      } ${compact ? "px-2 py-0.5 text-[10px]" : "px-2.5 py-0.5 text-xs"}`}
    >
      <Shield className={compact ? "h-2.5 w-2.5" : "h-3 w-3"} />
      {role}
    </span>
  );
}

export function WorkflowStatusBadge({
  status,
  compact = false,
}: {
  status: string;
  compact?: boolean;
}) {
  const normalized = (status || "ACTIVE").toUpperCase();
  const size = compact ? "px-2 py-0.5 text-[10px]" : "px-2.5 py-0.5 text-xs";
  const iconSize = compact ? "h-2.5 w-2.5" : "h-3 w-3";

  if (normalized === "PENDING_HUMAN" || normalized === "PENDING") {
    return (
      <span
        className={`inline-flex items-center gap-1 rounded-full bg-amber-100 font-mono font-bold text-amber-900 ring-1 ring-amber-300 ${size}`}
      >
        <Clock className={iconSize} />
        {normalized}
      </span>
    );
  }
  if (normalized === "COMPLETED" || normalized === "APPROVED") {
    return (
      <span
        className={`inline-flex items-center gap-1 rounded-full bg-emerald-100 font-mono font-bold text-emerald-900 ring-1 ring-emerald-300 ${size}`}
      >
        <CheckCircle2 className={iconSize} />
        {normalized}
      </span>
    );
  }
  if (normalized === "FAILED" || normalized === "REJECTED" || normalized === "BLOCKED") {
    return (
      <span
        className={`inline-flex items-center gap-1 rounded-full bg-rose-100 font-mono font-bold text-rose-900 ring-1 ring-rose-300 ${size}`}
      >
        <XCircle className={iconSize} />
        {normalized}
      </span>
    );
  }
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full bg-indigo-100 font-mono font-bold text-indigo-900 ring-1 ring-indigo-200 ${size}`}
    >
      <Sparkles className={iconSize} />
      {normalized}
    </span>
  );
}

export function FallbackWarningBadge({ compact = false }: { compact?: boolean }) {
  return (
    <span
      title="Deterministic rule-based fallback executed (zero unauthorized DB writes)"
      className={`inline-flex items-center gap-1 rounded-full bg-amber-50 font-mono font-bold text-amber-800 ring-1 ring-amber-200 ${
        compact ? "px-2 py-0.5 text-[10px]" : "px-2.5 py-0.5 text-xs"
      }`}
    >
      <AlertTriangle className={compact ? "h-2.5 w-2.5" : "h-3 w-3"} />
      fallback_used
    </span>
  );
}

export function BlockedPolicyBadge({ code, compact = false }: { code?: string | null; compact?: boolean }) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full bg-rose-100 font-mono font-bold text-rose-900 ring-1 ring-rose-300 ${
        compact ? "px-2 py-0.5 text-[10px]" : "px-2.5 py-0.5 text-xs"
      }`}
    >
      <ShieldAlert className={compact ? "h-2.5 w-2.5" : "h-3 w-3"} />
      {code || "BLOCKED"}
    </span>
  );
}
