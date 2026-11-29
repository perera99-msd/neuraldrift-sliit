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
  dashboard: { title: "Overview", subtitle: "Store operations at a glance" },
  pos: { title: "POS Checkout", subtitle: "Point of sale & thermal billing" },
  sales_customers: { title: "Customers", subtitle: "B2B, wholesale & retail customer directory, price tiers & credit limits" },
  sales_quotations: { title: "Quotations", subtitle: "Customer price estimates, A4 quotes & one-click order conversion" },
  sales_orders: { title: "Sales Orders", subtitle: "Order confirmation, stock dispatch fulfillment & delivery notes" },
  sales_invoices: { title: "Invoices & Payments", subtitle: "Commercial tax invoices, accounts receivable & payment collection" },
  sales_returns: { title: "Customer Returns", subtitle: "Sales return authorizations, restock/scrap disposition & credit notes" },
  approvals: { title: "Purchase Orders", subtitle: "Supplier purchase orders, 30s auto-drafts & HITL approval queue" },
  purchasing_grn: { title: "Goods Receiving (GRN)", subtitle: "Receive stock against POs with 5% tolerance enforcement & quick GRN" },
  purchasing_suppliers: { title: "Suppliers", subtitle: "Vendor master directory, lead-time reliability & procurement scorecards" },
  purchasing_bills: { title: "Supplier Bills", subtitle: "Vendor invoices, 3-way PO/GRN matching & accounts payable settlement" },
  purchasing_returns: { title: "Supplier Returns", subtitle: "Quality check failures, defective stock deductions & vendor debit notes" },
  inventory: { title: "Products", subtitle: "Master product catalog, multi-price tiers, stock health & reorder alerts" },
  inv_movements: { title: "Stock Movements", subtitle: "Immutable stock ledger & audited cycle-count adjustments" },
  inv_warehouses: { title: "Warehouses", subtitle: "Storage locations, per-warehouse balances & inter-warehouse transfers" },
  inv_categories: { title: "Product Categories", subtitle: "Catalog taxonomy, SKU distribution & category valuation" },
  hr: { title: "Human Resources", subtitle: "Employee directory, departments, daily attendance & leave requests" },
  stickers: { title: "Sticker Printer", subtitle: "A4 product labels from GRN, PO or manual search" },
  reports: { title: "Reports & Analytics", subtitle: "Sales trends, item & category reports, cashier, GRN/PO & returns" },
  ai_agents: { title: "AI Agents", subtitle: "Meet your specialist AI bots & watch them work together" },
  traces: { title: "System & Traces", subtitle: "Backend health, AI failover & live agent traces" },
  rbac: { title: "Role & Access", subtitle: "Staff roles, permissions & seat quotas" },
  settings: {
    title: "Workspace Settings",
    subtitle: "Monthly subscription billing, WhatsApp payment & plan details",
  },
  saas_tenants: {
    title: "SaaS Tenants",
    subtitle: "Business workspaces, approvals & lifecycle",
  },
};
