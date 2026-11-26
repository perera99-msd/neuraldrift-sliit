import { HealthPayload } from "@/types/erp";

export type TelemetryTone = "ok" | "warn" | "fail";

export interface DbDescription {
  label: string;
  stateLabel: string;
  tone: TelemetryTone;
  detail: string;
}

/** Human-readable database tier from the sanitized `/api/health` payload. */
export function describeDb(db?: HealthPayload["database"] | null): DbDescription {
  if (!db) {
    return {
      label: "Backend Offline",
      stateLabel: "Offline",
      tone: "fail",
      detail: "The API is unreachable; the UI is using the built-in demo catalog.",
    };
  }
  if (!db.connected || db.state === "DB_FAIL") {
    return {
      label: "DB_FAIL",
      stateLabel: "Failed",
      tone: "fail",
      detail: "Neon and the local fallback database both failed to connect.",
    };
  }
  const provider = (db.provider || "").toLowerCase();
  const label =
    provider === "neon" ? "Neon PostgreSQL" : provider === "sqlite" ? "Local SQLite" : "PostgreSQL";
  if (db.failover_used || db.state === "CONNECTED_LOCAL_FALLBACK") {
    return {
      label,
      stateLabel: "Fallback",
      tone: "warn",
      detail: "Primary Neon database was unreachable; serving from the local fallback.",
    };
  }
  return {
    label,
    stateLabel: "Connected",
    tone: "ok",
    detail: `${db.dialect || "sql"} · ${db.database || "database"}${
      db.latency_ms !== undefined ? ` · ${Math.round(db.latency_ms)} ms` : ""
    }`,
  };
}

export const TONE_DOT: Record<TelemetryTone, string> = {
  ok: "bg-emerald-500",
  warn: "bg-amber-500",
  fail: "bg-rose-500",
};

export const TONE_PILL: Record<TelemetryTone, string> = {
  ok: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  warn: "bg-amber-50 text-amber-800 ring-amber-200",
  fail: "bg-rose-50 text-rose-700 ring-rose-200",
};

export const TAB_TITLES: Record<string, { title: string; subtitle: string }> = {
  dashboard: { title: "Overview", subtitle: "Operations at a glance" },
  pos: { title: "POS Checkout", subtitle: "Sales terminal" },
  inventory: { title: "Stock & GRN", subtitle: "Inventory and goods receipt" },
  approvals: { title: "Approvals & POs", subtitle: "Human-in-the-loop queue" },
  traces: { title: "Agent Traces", subtitle: "Inter-agent execution log" },
  rbac: { title: "Role & Access", subtitle: "Roles, task permissions & user seat quotas" },
  saas_tenants: {
    title: "SaaS Business Tenants",
    subtitle: "Onboarding approvals, seat quotas & workspace lifecycle",
  },
};
