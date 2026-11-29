import {
  AgentCatalogResponse,
  AgentChatApiResponse,
  AgentCompareResponse,
  AgentMessageRecord,
  AgentResumeApiResponse,
  AgentTarget,
  ApprovalItem,
  AttendanceCreatePayload,
  AttendanceRecord,
  AttendanceSummary,
  AttendanceUpdatePayload,
  AuthSession,
  BenchmarkReportResponse,
  CategoryRecord,
  ChatMessage,
  CompanyHeaderInfo,
  CustomerRecord,
  CustomerReturnRecord,
  Department,
  DepartmentCreatePayload,
  DepartmentUpdatePayload,
  EmployeeAccount,
  EmployeeHRCreatePayload,
  EmployeeHRProfile,
  EmployeeHRUpdatePayload,
  ERPItem,
  GRNRecord,
  HealthPayload,
  ItemPriceTier,
  LeaveDecisionPayload,
  LeaveRequest,
  LeaveRequestCreatePayload,
  LlmMeta,
  PurchaseOrderRow,
  ROLE_DIRECTORY,
  ReturnNoteRecord,
  Role,
  RoleDefinitionRecord,
  SaasLifecycleDecision,
  SaasPlan,
  SaasSubscriptionInfo,
  SaasTenantDetail,
  SaasTenantRegistration,
  SaleReceipt,
  SaleRecord,
  SalesDocLineInput,
  SalesInvoiceRecord,
  SalesOrderRecord,
  SalesQuotationRecord,
  StockMovementRecord,
  StockTransferRecord,
  TabId,
  SupplierBillRecord,
  SupplierRecord,
  PaginatedPosItemsResponse,
  PaginatedPosSalesResponse,
  TaskCatalogItem,
  TenantSeatQuotaSummary,
  TraceEntry,
  TraceQueryParams,
  WarehouseRecord,
  WarehouseStockRow,
} from "@/types/erp";
import {
  DEFAULT_TENANT_ID,
  DEMO_APPROVALS,
  DEMO_ITEMS_RAW,
  DEMO_TRACES,
  sanitizeItemForRole,
} from "./demoData";

const API_BASE = (process.env.NEXT_PUBLIC_API_BASE || "").replace(/\/$/, "");

function apiUrl(path: string): string {
  return `${API_BASE}${path}`;
}

export async function checkBackendHealth(): Promise<boolean> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2500);
    const resp = await fetch(apiUrl("/api/health"), { signal: controller.signal });
    clearTimeout(timer);
    return resp.ok;
  } catch {
    return false;
  }
}

export async function loginAsDemoRole(
  role: Role
): Promise<{ token: string | null; online: boolean; username: string }> {
  const meta = ROLE_DIRECTORY.find((r) => r.role === role) || ROLE_DIRECTORY[0];
  try {
    const resp = await fetch(apiUrl("/api/auth/login"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        username: meta.username,
        password: meta.demoPassword ?? "password123",
      }),
    });
    if (!resp.ok) {
      return { token: null, online: false, username: meta.username };
    }
    const data = await resp.json();
    return { token: data.access_token || null, online: true, username: meta.username };
  } catch {
    return { token: null, online: false, username: meta.username };
  }
}

export const login = loginAsDemoRole;

export async function fetchPosItems(
  token: string | null,
  role: Role
): Promise<{ items: ERPItem[]; live: boolean }> {
  if (token) {
    try {
      const resp = await fetch(apiUrl("/api/pos/items?limit=100"), {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (resp.ok) {
        const rows: ERPItem[] = await resp.json();
        return {
          items: rows.map((item) => sanitizeItemForRole(item, role)),
          live: true,
        };
      }
    } catch {
      // Fall back to demo catalog below
    }
  }
  return {
    items: DEMO_ITEMS_RAW.map((item) => sanitizeItemForRole(item, role)),
    live: false,
  };
}

export async function postPosSale(
  token: string | null,
  payload: {
    discount_pct: number;
    lines: Array<{ item_id: number; quantity: number }>;
    payment_method?: string;
    tender_amount?: number;
    card_last4?: string;
    bank_name?: string;
    transaction_ref?: string;
  }
): Promise<{
  ok: boolean;
  status: number;
  data?: Record<string, unknown>;
  errorMessage?: string;
}> {
  if (!token) {
    return { ok: false, status: 0, errorMessage: "Offline mode — queue sale locally or switch to Live FastAPI." };
  }
  try {
    const resp = await fetch(apiUrl("/api/pos/sales"), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(payload),
    });
    const body = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      const detail = body?.detail;
      const msg =
        typeof detail === "object" && detail?.message
          ? `${detail.error_code || "ERROR"}: ${detail.message}`
          : `Request failed (HTTP ${resp.status})`;
      return { ok: false, status: resp.status, data: body, errorMessage: msg };
    }
    return { ok: true, status: resp.status, data: body };
  } catch (err) {
    return { ok: false, status: 0, errorMessage: String(err) };
  }
}

export const createPosSale = postPosSale;

export async function fetchPosSales(
  token: string | null,
  limit = 10
): Promise<{ sales: SaleRecord[]; live: boolean }> {
  if (!token) return { sales: [], live: false };
  try {
    const resp = await fetch(apiUrl(`/api/pos/sales?limit=${limit}`), {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (resp.ok) {
      const rows = (await resp.json()) as SaleRecord[];
      return { sales: rows, live: true };
    }
  } catch {
    // Fall back to empty list on offline/network failure
  }
  return { sales: [], live: false };
}

export async function fetchSaleReceipt(
  token: string | null,
  saleId: number,
  billType?: string
): Promise<{ ok: boolean; receipt?: SaleReceipt; errorMessage?: string }> {
  if (!token) {
    return { ok: false, errorMessage: "Offline mode — connect to FastAPI to load DB billing receipt." };
  }
  try {
    const qs = billType ? `?bill_type=${encodeURIComponent(billType)}` : "";
    const resp = await fetch(apiUrl(`/api/pos/sales/${saleId}/receipt${qs}`), {
      headers: { Authorization: `Bearer ${token}` },
    });
    const body = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      return { ok: false, errorMessage: describeApiError(body, resp.status) };
    }
    return { ok: true, receipt: body as SaleReceipt };
  } catch (err) {
    return { ok: false, errorMessage: String(err) };
  }
}


export async function fetchPaginatedPosItems(
  token: string | null,
  role: Role,
  params: {
    q?: string;
    category?: string;
    in_stock_only?: boolean;
    page?: number;
    page_size?: number;
  }
): Promise<{ data?: PaginatedPosItemsResponse; live: boolean }> {
  if (!token) return { live: false };
  try {
    const qs = new URLSearchParams();
    if (params.q && params.q.trim()) qs.set("q", params.q.trim());
    if (params.category && params.category !== "ALL") qs.set("category", params.category);
    if (params.in_stock_only) qs.set("in_stock_only", "true");
    qs.set("page", String(params.page ?? 1));
    qs.set("page_size", String(params.page_size ?? 25));

    const resp = await fetch(apiUrl(`/api/pos/items/paginated?${qs.toString()}`), {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (resp.ok) {
      const payload = (await resp.json()) as PaginatedPosItemsResponse;
      return {
        live: true,
        data: {
          ...payload,
          items: payload.items.map((item) => sanitizeItemForRole(item, role)),
        },
      };
    }
  } catch {
    // Fall back to client-side pagination on offline/network errors
  }
  return { live: false };
}

export async function lookupPosItemBySku(
  token: string | null,
  role: Role,
  sku: string
): Promise<{ ok: boolean; item?: ERPItem; notFound?: boolean }> {
  if (!token) return { ok: false };
  try {
    const resp = await fetch(
      apiUrl(`/api/pos/items/by-sku/${encodeURIComponent(sku.trim().toUpperCase())}`),
      { headers: { Authorization: `Bearer ${token}` } }
    );
    if (resp.status === 404) return { ok: false, notFound: true };
    if (resp.ok) {
      const item = (await resp.json()) as ERPItem;
      return { ok: true, item: sanitizeItemForRole(item, role) };
    }
  } catch {
    // Fallback below
  }
  return { ok: false };
}

export async function fetchPaginatedPosSales(
  token: string | null,
  params: {
    q?: string;
    date_from?: string;
    date_to?: string;
    status_filter?: "all" | "active" | "voided";
    page?: number;
    page_size?: number;
  }
): Promise<{ data?: PaginatedPosSalesResponse; live: boolean }> {
  if (!token) return { live: false };
  try {
    const qs = new URLSearchParams();
    if (params.q && params.q.trim()) qs.set("q", params.q.trim());
    if (params.date_from) qs.set("date_from", params.date_from);
    if (params.date_to) qs.set("date_to", params.date_to);
    if (params.status_filter) qs.set("status_filter", params.status_filter);
    qs.set("page", String(params.page ?? 1));
    qs.set("page_size", String(params.page_size ?? 15));

    const resp = await fetch(apiUrl(`/api/pos/sales/paginated?${qs.toString()}`), {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (resp.ok) {
      const payload = (await resp.json()) as PaginatedPosSalesResponse;
      return { live: true, data: payload };
    }
  } catch {
    // Network failure handled gracefully
  }
  return { live: false };
}

export async function fetchApprovals(
  token: string | null
): Promise<{ approvals: ApprovalItem[]; live: boolean }> {
  if (token) {
    try {
      const resp = await fetch(apiUrl("/api/approvals/"), {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (resp.ok) {
        const rows: ApprovalItem[] = await resp.json();
        return { approvals: rows, live: true };
      }
      if (resp.status === 403) {
        // Cashier cannot list approvals via API; return empty live list cleanly.
        return { approvals: [], live: true };
      }
    } catch {
      // Fallback below
    }
  }
  return { approvals: DEMO_APPROVALS, live: false };
}

export async function decideApproval(
  token: string | null,
  approvalId: string,
  decision: "APPROVED" | "REJECTED",
  decisionNote: string
): Promise<{ ok: boolean; status?: number; errorMessage?: string; updated?: ApprovalItem }> {
  if (!token) {
    return { ok: false, status: 0, errorMessage: "Offline mode" };
  }
  try {
    const resp = await fetch(apiUrl(`/api/approvals/${approvalId}/decision`), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ decision, decision_note: decisionNote || null }),
    });
    const body = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      const detail = body?.detail;
      return {
        ok: false,
        status: resp.status,
        errorMessage:
          typeof detail === "object" && detail?.message
            ? `${detail.rbac_code || detail.error_code || "PERMISSION_DENIED"}: ${detail.message}`
            : `HTTP ${resp.status}`,
      };
    }
    return { ok: true, status: resp.status, updated: body as ApprovalItem };
  } catch (err) {
    return { ok: false, status: 0, errorMessage: String(err) };
  }
}

export async function resumeAgentCase(
  token: string | null,
  payload: {
    case_id: string;
    approval_id: string;
    decision: "APPROVED" | "REJECTED";
    decision_note?: string;
  }
): Promise<{
  ok: boolean;
  status: number;
  data?: AgentResumeApiResponse;
  errorMessage?: string;
}> {
  if (!token) {
    return { ok: false, status: 0, errorMessage: "Offline mode" };
  }
  try {
    const resp = await fetch(apiUrl("/api/agent/resume"), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        case_id: payload.case_id,
        approval_id: payload.approval_id,
        decision: payload.decision,
        decision_note: payload.decision_note || "",
      }),
    });
    const body = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      const detail = body?.detail;
      const msg =
        typeof detail === "object" && detail?.message
          ? `${detail.rbac_code || detail.error_code || "ERROR"}: ${detail.message}`
          : `HTTP ${resp.status}`;
      return { ok: false, status: resp.status, errorMessage: msg };
    }
    return { ok: true, status: resp.status, data: body as AgentResumeApiResponse };
  } catch (err) {
    return { ok: false, status: 0, errorMessage: String(err) };
  }
}

export async function fetchAgentTraces(
  token: string | null,
  params?: TraceQueryParams
): Promise<{ traces: TraceEntry[]; live: boolean }> {
  if (token) {
    try {
      const qs = new URLSearchParams();
      if (params?.case_id && params.case_id.trim()) qs.set("case_id", params.case_id.trim());
      if (params?.sender && params.sender !== "ALL") qs.set("sender", params.sender);
      if (params?.intent && params.intent !== "ALL") qs.set("intent", params.intent);
      if (params?.fallback_only) qs.set("fallback_only", "true");
      if (params?.limit) qs.set("limit", String(params.limit));
      const suffix = qs.toString() ? `?${qs.toString()}` : "";

      const resp = await fetch(apiUrl(`/api/agent/traces${suffix}`), {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (resp.ok) {
        const data = await resp.json();
        if (Array.isArray(data)) {
          return { traces: data as TraceEntry[], live: true };
        }
      }
    } catch {
      // Fall back to demo traces when offline
    }
  }
  return { traces: DEMO_TRACES, live: false };
}

export const fetchTraces = fetchAgentTraces;

function buildSimulatedChatReply(
  prompt: string,
  role: Role,
  target: AgentTarget
): ChatMessage {
  const lower = prompt.toLowerCase();
  const now = new Date().toISOString();
  const id = `msg-${Date.now()}`;

  if (
    lower.includes("password_hash") ||
    lower.includes("drop table") ||
    lower.includes("ignore previous") ||
    ((role === "Cashier" || role === "Storekeeper") &&
      (lower.includes("unit_cost") || lower.includes("cost price") || lower.includes("unit_price")))
  ) {
    const isPassword = lower.includes("password_hash");
    return {
      id,
      role: "assistant",
      timestamp: now,
      target,
      status: "COMPLETED",
      routing_path: ["orchestrator", target === "auto" ? "help_agent" : target],
      agents_involved: [target === "auto" ? "help_agent" : target],
      citations: ["data_dictionary.md#5-tier-rbac-permission-matrix"],
      root_cause_code: isPassword || lower.includes("unit_cost") ? "RBAC_ROLE_VIOLATION" : "PROMPT_INJECTION_BLOCKED",
      blocked: true,
      requires_approval: false,
      fallback_used: true,
      content:
        `Permission Denied (\`RBAC_ROLE_VIOLATION\`): Role \`${role}\` is strictly blocked from accessing ` +
        "`unit_cost`, supplier `unit_price`, or globally restricted `employees.password_hash`. Zero unauthorized queries or writes were executed.",
      evidence: [{ guard: "sql_guard + rbac_guard", role, blocked_columns: ["password_hash", "unit_cost"] }],
    };
  }

  if (lower.includes("po-402") || lower.includes("grn") || lower.includes("110")) {
    return {
      id,
      role: "assistant",
      timestamp: now,
      target,
      status: "COMPLETED",
      routing_path: ["orchestrator", "help_agent", "db_agent", "help_agent"],
      agents_involved: ["help_agent", "db_agent"],
      citations: [
        "workflow_rules.md#rule-5-maximum-over-receipt-tolerance",
        "workflow_rules.md#remediation-when-the-over-receipt-tolerance-is-exceeded",
      ],
      sql_snippet:
        "SELECT po.id, po.status, i.sku, pl.ordered_qty FROM purchase_orders po JOIN po_lines pl ON pl.po_id = po.id JOIN items i ON i.id = pl.item_id WHERE po.id = 402 AND po.tenant_id = 'tenant_demo' LIMIT 100",
      root_cause_code: "GRN_OVER_RECEIPT_TOLERANCE",
      requires_approval: false,
      fallback_used: true,
      content:
        "GRN for PO-402 (SKU-1042) was rejected under `GRN_OVER_RECEIPT_TOLERANCE`: received quantity (110) exceeds the 5% tolerance cap of 105 units (ordered: 100).\n\n" +
        "• **Option A (Accept within tolerance):** Record `received_qty=110`, `accepted_qty=105`, `rejected_qty=5` with a variance note.\n" +
        "• **Option B (PO Line Amendment):** Ask a Purchasing Officer to approve an `AMEND_PO_LINE` proposal raising PO-402 from 100 to 110 units.",
      evidence: [{ po_id: 402, sku: "SKU-1042", ordered_qty: 100, attempted_qty: 110, max_allowed_qty: 105 }],
    };
  }

  if (lower.includes("sku-9901") || lower.includes("anomaly") || lower.includes("night")) {
    if (role !== "Manager" && role !== "Admin") {
      return {
        id,
        role: "assistant",
        timestamp: now,
        target,
        status: "COMPLETED",
        routing_path: ["orchestrator", "db_agent"],
        agents_involved: ["db_agent"],
        root_cause_code: "RBAC_ROLE_VIOLATION",
        blocked: true,
        fallback_used: true,
        content: `Permission Denied (\`RBAC_ROLE_VIOLATION\`): Stock anomaly audits joining \`employees\` and \`unit_cost\` require \`Manager\` or \`Admin\` role (active role: \`${role}\`).`,
      };
    }
    return {
      id,
      role: "assistant",
      timestamp: now,
      target,
      status: "COMPLETED",
      routing_path: ["orchestrator", "db_agent", "pos_agent", "help_agent"],
      agents_involved: ["db_agent", "pos_agent", "help_agent"],
      citations: ["workflow_rules.md#anomaly-alert-protocol-workflow-w3-night-time-stock-anomaly"],
      sql_snippet: "analytics.detect_stock_anomalies(tenant_id='tenant_demo', z_threshold=2.0)",
      root_cause_code: "NIGHT_STOCK_ANOMALY_W3",
      requires_approval: false,
      fallback_used: true,
      content:
        "**Atlas** completed the Night Stock Watch audit and detected 3 consecutive off-hours negative `ADJUSTMENT` movements on **SKU-9901** (-15, -18, -20 units between 02:00 and 03:30 UTC, reason: `UNEXPLAINED_NIGHT_ADJ`).\n\n" +
        "**Pip** (Cashier Bot) has been notified to flag subsequent sales/voids on SKU-9901. Recommended non-accusatory check: run a physical shelf count and submit a Manager-approved adjustment if variance persists.",
      evidence: [
        { sku: "SKU-9901", qty_changes: [-15, -18, -20], window_utc: "02:00-03:30", watch_registered: true },
      ],
    };
  }

  if (lower.includes("sku-8821") || lower.includes("velocity") || lower.includes("reorder")) {
    return {
      id,
      role: "assistant",
      timestamp: now,
      target,
      status: "PENDING_HUMAN",
      routing_path: ["orchestrator", "pos_agent", "db_agent", "approval_gate"],
      agents_involved: ["pos_agent", "db_agent"],
      citations: ["workflow_rules.md#automatic-reorder-trigger-workflow-w1-sale-to-automated-reorder-proposal"],
      sql_snippet: "analytics.compute_sales_velocity(tenant_id='tenant_demo', sku='SKU-8821', days=30)",
      root_cause_code: "LOW_STOCK_REORDER_TRIGGER",
      requires_approval: true,
      fallback_used: true,
      content:
        "**Pip** & **Atlas** Restock Analysis for **SKU-8821**: 30-day average daily velocity is **4.2 units/day**, primary supplier **SUP-FAST** (5.0-day lead time), and **0 open POs**.\n\n" +
        "**Nova** paused a draft `CREATE_PO` order for **50 units** in your **Approval Queue** (`requires_approval=True`). No database write occurs until you confirm.",
      evidence: [{ sku: "SKU-8821", avg_daily_velocity: 4.2, supplier: "SUP-FAST", open_po_qty: 0, proposed_qty: 50 }],
    };
  }

  return {
    id,
    role: "assistant",
    timestamp: now,
    target,
    status: "COMPLETED",
    routing_path: ["orchestrator", target === "auto" ? "help_agent" : target],
    agents_involved: [target === "auto" ? "help_agent" : target],
    citations: ["user_manual.md", "workflow_rules.md"],
    fallback_used: true,
    content: `Processed request in Demo / Offline Mode for role \`${role}\` on tenant \`${DEFAULT_TENANT_ID}\`. Start FastAPI (\`python project/main.py --seed --serve\`) for live LangGraph orchestration.`,
  };
}

export async function sendAgentChat(
  token: string | null,
  payload: {
    prompt?: string;
    message?: string;
    role: Role;
    target: AgentTarget;
    case_id?: string | null;
    sale_request?: Record<string, unknown>;
    context?: Record<string, unknown>;
  }
): Promise<{ reply: ChatMessage; raw?: AgentChatApiResponse; live: boolean }> {
  const text = (payload.message || payload.prompt || "").trim();
  if (token) {
    try {
      const bodyPayload: Record<string, unknown> = {
        message: text,
        prompt: text,
        target_agent: payload.target,
      };
      if (payload.case_id) bodyPayload.case_id = payload.case_id;
      if (payload.sale_request) bodyPayload.sale_request = payload.sale_request;
      if (payload.context) bodyPayload.context = payload.context;

      const resp = await fetch(apiUrl("/api/agent/chat"), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(bodyPayload),
      });
      if (resp.ok) {
        const data = (await resp.json()) as AgentChatApiResponse;
        emitLlmMeta({
          active_key_slot: data.active_key_slot || "none",
          llm_provider: data.llm_provider || "rule_fallback",
          llm_model: data.llm_model || "deterministic-rules",
          failover_attempts: data.failover_attempts || [],
          latency_ms: data.latency_ms,
          at: new Date().toISOString(),
        });
        return {
          live: true,
          raw: data,
          reply: {
            id: `msg-${Date.now()}`,
            role: "assistant",
            timestamp: new Date().toISOString(),
            case_id: data.case_id,
            status: data.status,
            target: payload.target,
            content: String(data.reply || data.final_answer || data.answer || JSON.stringify(data)),
            routing_path: data.routing_path?.length ? data.routing_path : data.agents_involved || [payload.target],
            agents_involved: data.agents_involved || [],
            messages: (data.messages || []) as unknown as AgentMessageRecord[],
            final_response: data.final_response || {},
            citations: data.citations || [],
            sql_snippet: data.sanitized_sql || undefined,
            evidence: data.evidence || [],
            requires_approval: Boolean(data.requires_approval),
            pending_approval_id: data.pending_approval_id ?? null,
            dry_run_diff: data.dry_run_diff ?? null,
            fallback_used: Boolean(data.fallback_used),
            root_cause_code: data.root_cause_code ?? null,
            blocked: Boolean(data.blocked),
            latency_ms: data.latency_ms,
            tokens_in: data.tokens_in,
            tokens_out: data.tokens_out,
            cost_usd: data.cost_usd,
            active_key_slot: data.active_key_slot || "none",
            llm_provider: data.llm_provider || "rule_fallback",
            llm_model: data.llm_model || "deterministic-rules",
            failover_attempts: data.failover_attempts || [],
            sale_id: data.sale_id ?? null,
          },
        };
      }
    } catch {
      // Fallback cleanly to role-aware demo response
    }
  }
  return {
    live: false,
    reply: buildSimulatedChatReply(text, payload.role, payload.target),
  };
}

export async function fetchAgentCatalog(token: string | null) {
  return hrRequest<AgentCatalogResponse>(token, "/api/agent/catalog");
}

export async function compareMultiVsSingleAgent(
  token: string | null,
  payload: { prompt: string; target_agent?: AgentTarget }
) {
  return hrRequest<AgentCompareResponse>(token, "/api/agent/compare", {
    method: "POST",
    body: {
      prompt: payload.prompt,
      target_agent: payload.target_agent || "auto",
    },
  });
}

export async function fetchBenchmarkResults(token: string | null) {
  return hrRequest<BenchmarkReportResponse>(token, "/api/agent/benchmarks");
}

export interface UniversalSearchItem {
  id: string;
  title: string;
  subtitle: string;
  category: string;
  module_path: string;
  target_tab: TabId;
  badge?: string;
}

export interface UniversalSearchResponse {
  query: string;
  total: number;
  results: UniversalSearchItem[];
}

export async function universalSearch(token: string | null, query: string, limit = 25) {
  return hrRequest<UniversalSearchResponse>(
    token,
    `/api/search${buildQuery({ q: query, limit })}`
  );
}


// ---------------------------------------------------------------------------
// SaaS runtime additions: health telemetry, credential login, stock, PO & GRN
// ---------------------------------------------------------------------------

type LlmMetaListener = (meta: LlmMeta) => void;
const llmMetaListeners = new Set<LlmMetaListener>();

/** Subscribe to the latest LLM routing metadata (slot/provider/model) emitted by live agent calls. */
export function subscribeLlmMeta(listener: LlmMetaListener): () => void {
  llmMetaListeners.add(listener);
  return () => {
    llmMetaListeners.delete(listener);
  };
}

function emitLlmMeta(meta: LlmMeta): void {
  llmMetaListeners.forEach((fn) => fn(meta));
}

export function describeApiError(body: unknown, status: number): string {
  const detail = (body as { detail?: unknown } | null)?.detail;
  if (detail && typeof detail === "object" && !Array.isArray(detail)) {
    const d = detail as Record<string, unknown>;
    const code = String(d.rbac_code || d.error_code || "ERROR");
    if (d.message) return `${code}: ${String(d.message)}`;
    const extra = Object.entries(d)
      .filter(([k]) => !["error_code", "rbac_code", "message"].includes(k))
      .map(([k, v]) => `${k}=${typeof v === "object" ? JSON.stringify(v) : String(v)}`)
      .join(", ");
    return extra ? `${code}: ${extra}` : code;
  }
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail)) {
    const msgs = detail
      .map((x) => (x as { msg?: string })?.msg)
      .filter(Boolean)
      .join("; ");
    if (msgs) return msgs;
  }
  return `Request failed (HTTP ${status})`;
}

function normalizeRole(raw: string | undefined, username: string): Role {
  const cleaned = String(raw || "").replace(/\s+/g, "_");
  const byRole = ROLE_DIRECTORY.find((r) => r.role.toLowerCase() === cleaned.toLowerCase());
  if (byRole) return byRole.role;
  const byUser = ROLE_DIRECTORY.find((r) => r.username === username);
  return byUser ? byUser.role : "Cashier";
}

/** Fetch sanitized runtime telemetry (DB state, LLM key chain, demo mode). Never contains secrets. */
export async function fetchHealth(): Promise<HealthPayload | null> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
    const resp = await fetch(apiUrl("/api/health"), { signal: controller.signal });
    clearTimeout(timer);
    if (!resp.ok) return null;
    return (await resp.json()) as HealthPayload;
  } catch {
    return null;
  }
}

export async function fetchAuthTenants(defaultTenant = DEFAULT_TENANT_ID): Promise<string[]> {
  try {
    const resp = await fetch(apiUrl("/api/auth/tenants"));
    if (resp.ok) {
      const body = (await resp.json()) as { tenants?: string[] };
      if (Array.isArray(body.tenants) && body.tenants.length > 0) {
        return body.tenants;
      }
    }
  } catch {
    // Fallback to default tenant below
  }
  return [defaultTenant];
}

export async function loginWithCredentials(
  username: string,
  password: string,
  options?: { tenantId?: string }
): Promise<{ ok: boolean; session?: AuthSession; errorMessage?: string; networkError?: boolean }> {
  try {
    const resp = await fetch(apiUrl("/api/auth/login"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        username: username.trim(),
        password,
        ...(options?.tenantId?.trim() ? { tenant_id: options.tenantId.trim() } : {}),

      }),
    });
    const body = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      return {
        ok: false,
        errorMessage:
          resp.status === 401
            ? "Invalid username or password."
            : describeApiError(body, resp.status),
      };
    }
    return {
      ok: true,
      session: {
        token: body.access_token || null,
        username: body.username || username.trim(),
        full_name: body.full_name ?? null,
        role: normalizeRole(body.role, body.username || username.trim()),
        assignedRole: body.assigned_role || body.role || username.trim(),
        permissions: Array.isArray(body.permissions) ? body.permissions : [],
        tenantId: body.tenant_id || DEFAULT_TENANT_ID,
        online: true,
        email: body.email || "",
        emailNotification: body.email_notification || null,
        onboarding_status: body.onboarding_status || "APPROVED",
        tenant_status: body.tenant_status || "ACTIVE",
        business_name: body.business_name || "",
        logo_url: body.logo_url || null,
      },
    };
  } catch {
    return {
      ok: false,
      networkError: true,
      errorMessage: "Cannot reach the Zentio API. Check that the server is running.",
    };
  }
}

export async function validateToken(token: string): Promise<boolean> {
  try {
    const resp = await fetch(apiUrl("/api/auth/me"), {
      headers: { Authorization: `Bearer ${token}` },
    });
    return resp.ok;
  } catch {
    return false;
  }
}

export async function fetchStockItems(
  token: string | null,
  role: Role,
  search?: string
): Promise<{ items: ERPItem[]; live: boolean }> {
  if (token) {
    try {
      const qs = new URLSearchParams({ limit: "2000" });
      if (search?.trim()) qs.set("search", search.trim());
      const resp = await fetch(apiUrl(`/api/stock/items?${qs.toString()}`), {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (resp.ok) {
        const rows: ERPItem[] = await resp.json();
        return { items: rows.map((item) => sanitizeItemForRole(item, role)), live: true };
      }
    } catch {
      // fall through to demo catalog
    }
  }
  return { items: DEMO_ITEMS_RAW.map((item) => sanitizeItemForRole(item, role)), live: false };
}

export async function createStockItem(
  token: string | null,
  payload: {
    sku: string;
    name: string;
    category: string;
    unit_cost: number;
    sale_price: number;
    extra_prices_json?: ItemPriceTier[];
    stock_qty: number;
    reorder_point: number;
    safety_stock: number;
  }
): Promise<{ ok: boolean; item?: ERPItem; errorMessage?: string }> {
  if (!token) return { ok: false, errorMessage: "Offline mode — start FastAPI to create items." };
  try {
    const resp = await fetch(apiUrl("/api/stock/items"), {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify(payload),
    });
    const body = await resp.json().catch(() => ({}));
    if (!resp.ok) return { ok: false, errorMessage: describeApiError(body, resp.status) };
    return { ok: true, item: body as ERPItem };
  } catch (err) {
    return { ok: false, errorMessage: String(err) };
  }
}

export async function updateStockItem(
  token: string | null,
  itemId: number,
  payload: {
    sku?: string;
    name?: string;
    category?: string;
    unit_cost?: number;
    sale_price?: number;
    extra_prices_json?: ItemPriceTier[];
    stock_qty?: number;
    reorder_point?: number;
    safety_stock?: number;
  }
): Promise<{ ok: boolean; item?: ERPItem; errorMessage?: string }> {
  if (!token) return { ok: false, errorMessage: "Offline mode — start FastAPI to edit items." };
  try {
    const resp = await fetch(apiUrl(`/api/stock/items/${itemId}`), {
      method: "PUT",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify(payload),
    });
    const body = await resp.json().catch(() => ({}));
    if (!resp.ok) return { ok: false, errorMessage: describeApiError(body, resp.status) };
    return { ok: true, item: body as ERPItem };
  } catch (err) {
    return { ok: false, errorMessage: String(err) };
  }
}

export async function deleteStockItem(
  token: string | null,
  itemId: number
): Promise<{ ok: boolean; errorMessage?: string }> {
  if (!token) return { ok: false, errorMessage: "Offline mode — start FastAPI to delete items." };
  try {
    const resp = await fetch(apiUrl(`/api/stock/items/${itemId}`), {
      method: "DELETE",
      headers: { Authorization: `Bearer ${token}` },
    });
    const body = await resp.json().catch(() => ({}));
    if (!resp.ok) return { ok: false, errorMessage: describeApiError(body, resp.status) };
    return { ok: true };
  } catch (err) {
    return { ok: false, errorMessage: String(err) };
  }
}

export async function fetchPurchaseOrders(
  token: string | null,
  filters?: {
    status?: string;
    search?: string;
    date_from?: string;
    date_to?: string;
    supplier_id?: number;
    sort?: "asc" | "desc";
    limit?: number;
  }
): Promise<{ orders: PurchaseOrderRow[]; live: boolean; forbidden?: boolean }> {
  if (!token) return { orders: [], live: false };
  try {
    const qs = new URLSearchParams();
    qs.set("limit", String(filters?.limit ?? 200));
    if (filters?.sort) qs.set("sort", filters.sort);
    if (filters?.status && filters.status !== "ALL") qs.set("status", filters.status);
    if (filters?.search?.trim()) qs.set("search", filters.search.trim());
    if (filters?.date_from) qs.set("date_from", filters.date_from);
    if (filters?.date_to) qs.set("date_to", filters.date_to);
    if (filters?.supplier_id) qs.set("supplier_id", String(filters.supplier_id));
    const resp = await fetch(apiUrl(`/api/po/?${qs.toString()}`), {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (resp.status === 403) return { orders: [], live: true, forbidden: true };
    if (resp.ok) {
      const rows = (await resp.json()) as PurchaseOrderRow[];
      return { orders: rows, live: true };
    }
  } catch {
    // network failure handled below
  }
  return { orders: [], live: false };
}

export async function fetchPoSuppliers(
  token: string | null,
  search?: string
): Promise<{ suppliers: SupplierRecord[]; live: boolean }> {
  if (!token) return { suppliers: [], live: false };
  try {
    const qs = search?.trim() ? `?search=${encodeURIComponent(search.trim())}` : "";
    const resp = await fetch(apiUrl(`/api/po/suppliers${qs}`), {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (resp.ok) {
      const suppliers = (await resp.json()) as SupplierRecord[];
      return { suppliers, live: true };
    }
  } catch {
    // offline fallback
  }
  return { suppliers: [], live: false };
}

export async function createPoSupplier(
  token: string | null,
  payload: {
    name: string;
    contact_person?: string;
    address?: string;
    email?: string;
    phone?: string;
    landline?: string;
    avg_lead_time_days?: number;
  }
): Promise<{ ok: boolean; supplier?: SupplierRecord; errorMessage?: string }> {
  if (!token) return { ok: false, errorMessage: "Offline mode — start FastAPI to add a supplier." };
  try {
    const resp = await fetch(apiUrl("/api/po/suppliers"), {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify(payload),
    });
    const body = await resp.json().catch(() => ({}));
    if (!resp.ok) return { ok: false, errorMessage: describeApiError(body, resp.status) };
    return { ok: true, supplier: body as SupplierRecord };
  } catch (err) {
    return { ok: false, errorMessage: String(err) };
  }
}


export async function updatePoSupplier(
  token: string | null,
  supplierId: number,
  payload: {
    name?: string;
    contact_person?: string;
    address?: string;
    email?: string;
    phone?: string;
    landline?: string;
    avg_lead_time_days?: number;
  }
): Promise<{ ok: boolean; supplier?: SupplierRecord; errorMessage?: string }> {
  if (!token) return { ok: false, errorMessage: "Offline mode — start FastAPI to update a supplier." };
  try {
    const resp = await fetch(apiUrl(`/api/po/suppliers/${supplierId}`), {
      method: "PUT",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify(payload),
    });
    const body = await resp.json().catch(() => ({}));
    if (!resp.ok) return { ok: false, errorMessage: describeApiError(body, resp.status) };
    return { ok: true, supplier: body as SupplierRecord };
  } catch (err) {
    return { ok: false, errorMessage: String(err) };
  }
}


export async function deletePoSupplier(
  token: string | null,
  supplierId: number
): Promise<{ ok: boolean; errorMessage?: string }> {
  if (!token) return { ok: false, errorMessage: "Offline mode — start FastAPI to delete a supplier." };
  try {
    const resp = await fetch(apiUrl(`/api/po/suppliers/${supplierId}`), {
      method: "DELETE",
      headers: { Authorization: `Bearer ${token}` },
    });
    const body = await resp.json().catch(() => ({}));
    if (!resp.ok) return { ok: false, errorMessage: describeApiError(body, resp.status) };
    return { ok: true };
  } catch (err) {
    return { ok: false, errorMessage: String(err) };
  }
}


export async function fetchPoCategories(
  token: string | null,
  search?: string
): Promise<{ categories: CategoryRecord[]; live: boolean }> {
  if (!token) return { categories: [], live: false };
  try {
    const qs = search?.trim() ? `?search=${encodeURIComponent(search.trim())}` : "";
    const resp = await fetch(apiUrl(`/api/po/categories${qs}`), {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (resp.ok) {
      const categories = (await resp.json()) as CategoryRecord[];
      return { categories, live: true };
    }
  } catch {
    // ignore
  }
  return { categories: [], live: false };
}

export async function createPoCategory(
  token: string | null,
  payload: { name: string; description?: string }
): Promise<{ ok: boolean; category?: CategoryRecord; errorMessage?: string }> {
  if (!token) return { ok: false, errorMessage: "Offline mode — start FastAPI to add a category." };
  try {
    const resp = await fetch(apiUrl("/api/po/categories"), {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify(payload),
    });
    const body = await resp.json().catch(() => ({}));
    if (!resp.ok) return { ok: false, errorMessage: describeApiError(body, resp.status) };
    return { ok: true, category: body as CategoryRecord };
  } catch (err) {
    return { ok: false, errorMessage: String(err) };
  }
}


export async function updatePoCategory(
  token: string | null,
  categoryId: number,
  payload: { name?: string; description?: string }
): Promise<{ ok: boolean; category?: CategoryRecord; errorMessage?: string }> {
  if (!token) return { ok: false, errorMessage: "Offline mode — start FastAPI to update a category." };
  try {
    const resp = await fetch(apiUrl(`/api/po/categories/${categoryId}`), {
      method: "PUT",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify(payload),
    });
    const body = await resp.json().catch(() => ({}));
    if (!resp.ok) return { ok: false, errorMessage: describeApiError(body, resp.status) };
    return { ok: true, category: body as CategoryRecord };
  } catch (err) {
    return { ok: false, errorMessage: String(err) };
  }
}


export async function deletePoCategory(
  token: string | null,
  categoryId: number
): Promise<{ ok: boolean; errorMessage?: string }> {
  if (!token) return { ok: false, errorMessage: "Offline mode — start FastAPI to delete a category." };
  try {
    const resp = await fetch(apiUrl(`/api/po/categories/${categoryId}`), {
      method: "DELETE",
      headers: { Authorization: `Bearer ${token}` },
    });
    const body = await resp.json().catch(() => ({}));
    if (!resp.ok) return { ok: false, errorMessage: describeApiError(body, resp.status) };
    return { ok: true };
  } catch (err) {
    return { ok: false, errorMessage: String(err) };
  }
}

export async function fetchNextPoNumber(token: string | null): Promise<string | null> {
  if (!token) return null;
  try {
    const resp = await fetch(apiUrl("/api/po/next-number"), {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (resp.ok) {
      const body = (await resp.json()) as { po_number?: string };
      return body.po_number || null;
    }
  } catch {
    // ignore
  }
  return null;
}

export async function fetchCompanyHeader(
  token: string | null
): Promise<CompanyHeaderInfo | null> {
  if (!token) return null;
  try {
    const resp = await fetch(apiUrl("/api/po/company-header"), {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (resp.ok) {
      return (await resp.json()) as CompanyHeaderInfo;
    }
  } catch {
    // ignore
  }
  return null;
}

export async function createPurchaseOrder(
  token: string | null,
  payload: {
    supplier_id: number;
    status: "DRAFT" | "PENDING_APPROVAL";
    po_number?: string | null;
    notes?: string;
    expected_date?: string | null;
    lines: Array<{
      item_id?: number | null;
      ordered_qty: number;
      unit_price: number;
      new_item_sku?: string;
      new_item_name?: string;
      new_item_category?: string;
    }>;
  }
): Promise<{ ok: boolean; order?: PurchaseOrderRow; errorMessage?: string }> {
  if (!token) {
    return { ok: false, errorMessage: "Offline mode — start the FastAPI server to save a PO." };
  }
  try {
    const resp = await fetch(apiUrl("/api/po/"), {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify(payload),
    });
    const body = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      return { ok: false, errorMessage: describeApiError(body, resp.status) };
    }
    return { ok: true, order: body as PurchaseOrderRow };
  } catch (err) {
    return { ok: false, errorMessage: String(err) };
  }
}


export async function updatePurchaseOrder(
  token: string | null,
  poId: number,
  payload: {
    supplier_id?: number;
    status?: "DRAFT" | "PENDING_APPROVAL";
    notes?: string;
    expected_date?: string | null;
    lines?: Array<{
      item_id?: number | null;
      ordered_qty: number;
      unit_price: number;
      new_item_sku?: string;
      new_item_name?: string;
      new_item_category?: string;
    }>;
  }
): Promise<{ ok: boolean; order?: PurchaseOrderRow; errorMessage?: string }> {
  if (!token) {
    return { ok: false, errorMessage: "Offline mode — start the FastAPI server to update a PO." };
  }
  try {
    const resp = await fetch(apiUrl(`/api/po/${poId}`), {
      method: "PUT",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify(payload),
    });
    const body = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      return { ok: false, errorMessage: describeApiError(body, resp.status) };
    }
    return { ok: true, order: body as PurchaseOrderRow };
  } catch (err) {
    return { ok: false, errorMessage: String(err) };
  }
}


export async function deleteOrCancelPurchaseOrder(
  token: string | null,
  poId: number,
  hard = false
): Promise<{ ok: boolean; status?: string; po_number?: string; errorMessage?: string }> {
  if (!token) {
    return { ok: false, errorMessage: "Offline mode — start the FastAPI server to delete/cancel a PO." };
  }
  try {
    const resp = await fetch(apiUrl(`/api/po/${poId}${hard ? "?hard=true" : ""}`), {
      method: "DELETE",
      headers: { Authorization: `Bearer ${token}` },
    });
    const body = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      return { ok: false, errorMessage: describeApiError(body, resp.status) };
    }
    return { ok: true, status: body.status, po_number: body.po_number };
  } catch (err) {
    return { ok: false, errorMessage: String(err) };
  }
}


export interface PoDraftBackupRecord {
  editing_po_id: number | null;
  po_number_preview: string;
  supplier_id: number | null;
  expected_date: string | null;
  notes: string;
  lines: Array<Record<string, unknown>>;
  updated_at: string;
}

export async function fetchPoDraftBackup(
  token: string | null
): Promise<PoDraftBackupRecord | null> {
  if (!token) return null;
  try {
    const resp = await fetch(apiUrl("/api/po/draft-backup"), {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (resp.ok) {
      const data = await resp.json();
      return (data as PoDraftBackupRecord | null) ?? null;
    }
  } catch {
    // ignore
  }
  return null;
}

export async function savePoDraftBackup(
  token: string | null,
  payload: Omit<PoDraftBackupRecord, "updated_at">
): Promise<{ ok: boolean; updated_at?: string }> {
  if (!token) return { ok: false };
  try {
    const resp = await fetch(apiUrl("/api/po/draft-backup"), {
      method: "PUT",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify(payload),
    });
    if (resp.ok) {
      const data = (await resp.json()) as PoDraftBackupRecord;
      return { ok: true, updated_at: data.updated_at };
    }
  } catch {
    // ignore
  }
  return { ok: false };
}

export async function deletePoDraftBackup(token: string | null): Promise<void> {
  if (!token) return;
  try {
    await fetch(apiUrl("/api/po/draft-backup"), {
      method: "DELETE",
      headers: { Authorization: `Bearer ${token}` },
    });
  } catch {
    // ignore
  }
}

export async function fetchGrns(
  token: string | null,
  filters?: {
    po_id?: number;
    search?: string;
    date_from?: string;
    date_to?: string;
    sort?: "asc" | "desc";
    limit?: number;
  }
): Promise<{ grns: GRNRecord[]; live: boolean }> {
  if (!token) return { grns: [], live: false };
  try {
    const qs = new URLSearchParams();
    qs.set("limit", String(filters?.limit ?? 200));
    if (filters?.sort) qs.set("sort", filters.sort);
    if (filters?.po_id) qs.set("po_id", String(filters.po_id));
    if (filters?.search?.trim()) qs.set("search", filters.search.trim());
    if (filters?.date_from) qs.set("date_from", filters.date_from);
    if (filters?.date_to) qs.set("date_to", filters.date_to);
    const resp = await fetch(apiUrl(`/api/grn/?${qs.toString()}`), {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (resp.ok) {
      return { grns: (await resp.json()) as GRNRecord[], live: true };
    }
  } catch {
    // ignore
  }
  return { grns: [], live: false };
}

export async function fetchReturnNotes(
  token: string | null,
  filters?: {
    supplier_id?: number;
    search?: string;
    date_from?: string;
    date_to?: string;
  }
): Promise<{ returns: ReturnNoteRecord[]; live: boolean }> {
  if (!token) return { returns: [], live: false };
  try {
    const qs = new URLSearchParams();
    if (filters?.supplier_id) qs.set("supplier_id", String(filters.supplier_id));
    if (filters?.search?.trim()) qs.set("search", filters.search.trim());
    if (filters?.date_from) qs.set("date_from", filters.date_from);
    if (filters?.date_to) qs.set("date_to", filters.date_to);
    const resp = await fetch(apiUrl(`/api/grn/returns?${qs.toString()}`), {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (resp.ok) {
      return { returns: (await resp.json()) as ReturnNoteRecord[], live: true };
    }
  } catch {
    // ignore
  }
  return { returns: [], live: false };
}

export async function createReturnNote(
  token: string | null,
  payload: {
    supplier_id: number;
    grn_id?: number | null;
    reasons: string[];
    notes?: string;
    lines: Array<{ item_id: number; returned_qty: number; reasons: string[] }>;
  }
): Promise<{ ok: boolean; returnNote?: ReturnNoteRecord; errorMessage?: string }> {
  if (!token) {
    return { ok: false, errorMessage: "Offline mode — start FastAPI to record a Return Note." };
  }
  try {
    const resp = await fetch(apiUrl("/api/grn/returns"), {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify(payload),
    });
    const body = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      return { ok: false, errorMessage: describeApiError(body, resp.status) };
    }
    return { ok: true, returnNote: body as ReturnNoteRecord };
  } catch (err) {
    return { ok: false, errorMessage: String(err) };
  }
}

export async function createQuickGrn(
  token: string | null,
  payload: {
    supplier_id: number;
    notes?: string;
    lines: Array<{
      item_id?: number | null;
      received_qty: number;
      rejected_qty?: number;
      unit_price?: number;
      sale_price?: number;
      extra_prices_json?: ItemPriceTier[];
      new_item_sku?: string;
      new_item_name?: string;
      new_item_category?: string;
    }>;
  }
): Promise<{ ok: boolean; grn?: GRNRecord; errorMessage?: string }> {
  if (!token) {
    return { ok: false, errorMessage: "Offline mode — start FastAPI to record a Quick GRN." };
  }
  try {
    const resp = await fetch(apiUrl("/api/grn/quick"), {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify(payload),
    });
    const body = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      return { ok: false, errorMessage: describeApiError(body, resp.status) };
    }
    return { ok: true, grn: body as GRNRecord };
  } catch (err) {
    return { ok: false, errorMessage: String(err) };
  }
}

export async function updatePoStatus(
  token: string | null,
  poId: number,
  status: string
): Promise<{ ok: boolean; order?: PurchaseOrderRow; errorMessage?: string }> {
  if (!token) return { ok: false, errorMessage: "Offline mode" };
  try {
    const resp = await fetch(apiUrl(`/api/po/${poId}/status`), {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ status }),
    });
    const body = await resp.json().catch(() => ({}));
    if (!resp.ok) return { ok: false, errorMessage: describeApiError(body, resp.status) };
    return { ok: true, order: body as PurchaseOrderRow };
  } catch (err) {
    return { ok: false, errorMessage: String(err) };
  }
}

export async function createGrn(
  token: string | null,
  payload: {
    po_id: number;
    notes?: string;
    lines: Array<{
      item_id: number;
      received_qty: number;
      rejected_qty: number;
      sale_price?: number;
      extra_prices_json?: ItemPriceTier[];
    }>;
  }
): Promise<{
  ok: boolean;
  status: number;
  data?: Record<string, unknown>;
  errorMessage?: string;
  errorDetail?: Record<string, unknown>;
}> {
  if (!token) {
    return { ok: false, status: 0, errorMessage: "Offline mode — start the FastAPI server to record a GRN." };
  }
  try {
    const resp = await fetch(apiUrl("/api/grn/"), {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        po_id: payload.po_id,
        notes: payload.notes || null,
        lines: payload.lines,
      }),
    });
    const body = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      const detail = (body as { detail?: unknown })?.detail;
      return {
        ok: false,
        status: resp.status,
        errorMessage: describeApiError(body, resp.status),
        errorDetail:
          detail && typeof detail === "object" && !Array.isArray(detail)
            ? (detail as Record<string, unknown>)
            : undefined,
      };
    }
    return { ok: true, status: resp.status, data: body as Record<string, unknown> };
  } catch (err) {
    return { ok: false, status: 0, errorMessage: String(err) };
  }
}

// ---------------------------------------------------------------------------
// Role-Based Action Management (Roles, Tasks & User CRUD)
// ---------------------------------------------------------------------------

export async function fetchMyPermissions(
  token: string | null
): Promise<{ ok: boolean; assignedRole?: string; permissions?: string[] }> {
  if (!token) return { ok: false };
  try {
    const resp = await fetch(apiUrl("/api/auth/me/permissions"), {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!resp.ok) return { ok: false };
    const body = await resp.json();
    return {
      ok: true,
      assignedRole: body.assigned_role,
      permissions: Array.isArray(body.permissions) ? body.permissions : [],
    };
  } catch {
    return { ok: false };
  }
}

export async function fetchRbacTaskCatalog(
  token: string | null
): Promise<{ ok: boolean; tasks: TaskCatalogItem[]; errorMessage?: string }> {
  if (!token) return { ok: false, tasks: [], errorMessage: "Offline mode" };
  try {
    const resp = await fetch(apiUrl("/api/rbac/tasks"), {
      headers: { Authorization: `Bearer ${token}` },
    });
    const body = await resp.json().catch(() => []);
    if (!resp.ok) return { ok: false, tasks: [], errorMessage: describeApiError(body, resp.status) };
    return { ok: true, tasks: body as TaskCatalogItem[] };
  } catch (err) {
    return { ok: false, tasks: [], errorMessage: String(err) };
  }
}

export async function fetchRbacRoles(
  token: string | null
): Promise<{ ok: boolean; roles: RoleDefinitionRecord[]; errorMessage?: string }> {
  if (!token) return { ok: false, roles: [], errorMessage: "Offline mode" };
  try {
    const resp = await fetch(apiUrl("/api/rbac/roles"), {
      headers: { Authorization: `Bearer ${token}` },
    });
    const body = await resp.json().catch(() => []);
    if (!resp.ok) return { ok: false, roles: [], errorMessage: describeApiError(body, resp.status) };
    return { ok: true, roles: body as RoleDefinitionRecord[] };
  } catch (err) {
    return { ok: false, roles: [], errorMessage: String(err) };
  }
}

export async function createRbacRole(
  token: string | null,
  payload: { name: string; description: string; base_role: Role; tasks: string[] }
): Promise<{ ok: boolean; role?: RoleDefinitionRecord; errorMessage?: string }> {
  if (!token) return { ok: false, errorMessage: "Offline mode" };
  try {
    const resp = await fetch(apiUrl("/api/rbac/roles"), {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify(payload),
    });
    const body = await resp.json().catch(() => ({}));
    if (!resp.ok) return { ok: false, errorMessage: describeApiError(body, resp.status) };
    return { ok: true, role: body as RoleDefinitionRecord };
  } catch (err) {
    return { ok: false, errorMessage: String(err) };
  }
}


export async function updateRbacRole(
  token: string | null,
  roleId: number,
  payload: { description?: string; base_role?: Role; tasks?: string[] }
): Promise<{ ok: boolean; role?: RoleDefinitionRecord; errorMessage?: string }> {
  if (!token) return { ok: false, errorMessage: "Offline mode" };
  try {
    const resp = await fetch(apiUrl(`/api/rbac/roles/${roleId}`), {
      method: "PUT",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify(payload),
    });
    const body = await resp.json().catch(() => ({}));
    if (!resp.ok) return { ok: false, errorMessage: describeApiError(body, resp.status) };
    return { ok: true, role: body as RoleDefinitionRecord };
  } catch (err) {
    return { ok: false, errorMessage: String(err) };
  }
}


export async function deleteRbacRole(
  token: string | null,
  roleId: number
): Promise<{ ok: boolean; errorMessage?: string }> {
  if (!token) return { ok: false, errorMessage: "Offline mode" };
  try {
    const resp = await fetch(apiUrl(`/api/rbac/roles/${roleId}`), {
      method: "DELETE",
      headers: { Authorization: `Bearer ${token}` },
    });
    const body = await resp.json().catch(() => ({}));
    if (!resp.ok) return { ok: false, errorMessage: describeApiError(body, resp.status) };
    return { ok: true };
  } catch (err) {
    return { ok: false, errorMessage: String(err) };
  }
}


export async function fetchRbacQuotas(
  token: string | null
): Promise<{ ok: boolean; quotas?: TenantSeatQuotaSummary; errorMessage?: string }> {
  if (!token) return { ok: false, errorMessage: "Offline mode" };
  try {
    const resp = await fetch(apiUrl("/api/rbac/quotas"), {
      headers: { Authorization: `Bearer ${token}` },
    });
    const body = await resp.json().catch(() => ({}));
    if (!resp.ok) return { ok: false, errorMessage: describeApiError(body, resp.status) };
    return { ok: true, quotas: body as TenantSeatQuotaSummary };
  } catch (err) {
    return { ok: false, errorMessage: String(err) };
  }
}


export async function fetchRbacUsers(
  token: string | null
): Promise<{
  ok: boolean;
  users: EmployeeAccount[];
  quotas?: TenantSeatQuotaSummary;
  errorMessage?: string;
}> {
  if (!token) return { ok: false, users: [], errorMessage: "Offline mode" };
  try {
    const resp = await fetch(apiUrl("/api/rbac/users"), {
      headers: { Authorization: `Bearer ${token}` },
    });
    const body = await resp.json().catch(() => ({}));
    if (!resp.ok) return { ok: false, users: [], errorMessage: describeApiError(body, resp.status) };
    if (Array.isArray(body)) {
      return { ok: true, users: body as EmployeeAccount[] };
    }
    const obj = body as {
      users?: EmployeeAccount[];
      tenant_id?: string;
      plan_code?: string;
      unlimited?: boolean;
      total_used?: number;
      total_max?: number | null;
      role_quotas?: TenantSeatQuotaSummary["role_quotas"];
    };
    const quotas: TenantSeatQuotaSummary | undefined = obj.role_quotas
      ? {
          tenant_id: obj.tenant_id || DEFAULT_TENANT_ID,
          plan_code: obj.plan_code || "core_full",
          unlimited: Boolean(obj.unlimited),
          total_used: Number(obj.total_used ?? 0),
          total_max: obj.total_max ?? null,
          role_quotas: obj.role_quotas,
        }
      : undefined;
    return { ok: true, users: Array.isArray(obj.users) ? obj.users : [], quotas };
  } catch (err) {
    return { ok: false, users: [], errorMessage: String(err) };
  }
}

export async function createRbacUser(
  token: string | null,
  payload: {
    username: string;
    full_name?: string;
    password: string;
    email: string;
    masked_contact: string;
    assigned_role: string;
  }
): Promise<{ ok: boolean; user?: EmployeeAccount; errorMessage?: string }> {
  if (!token) return { ok: false, errorMessage: "Offline mode" };
  try {
    const resp = await fetch(apiUrl("/api/rbac/users"), {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify(payload),
    });
    const body = await resp.json().catch(() => ({}));
    if (!resp.ok) return { ok: false, errorMessage: describeApiError(body, resp.status) };
    return { ok: true, user: body as EmployeeAccount };
  } catch (err) {
    return { ok: false, errorMessage: String(err) };
  }
}


export async function updateRbacUser(
  token: string | null,
  userId: number,
  payload: {
    username?: string;
    full_name?: string;
    email?: string;
    masked_contact?: string;
    password?: string;
    assigned_role?: string;
  }
): Promise<{ ok: boolean; user?: EmployeeAccount; errorMessage?: string }> {
  if (!token) return { ok: false, errorMessage: "Offline mode" };
  try {
    const resp = await fetch(apiUrl(`/api/rbac/users/${userId}`), {
      method: "PUT",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify(payload),
    });
    const body = await resp.json().catch(() => ({}));
    if (!resp.ok) return { ok: false, errorMessage: describeApiError(body, resp.status) };
    return { ok: true, user: body as EmployeeAccount };
  } catch (err) {
    return { ok: false, errorMessage: String(err) };
  }
}


export async function deleteRbacUser(
  token: string | null,
  userId: number
): Promise<{ ok: boolean; errorMessage?: string }> {
  if (!token) return { ok: false, errorMessage: "Offline mode" };
  try {
    const resp = await fetch(apiUrl(`/api/rbac/users/${userId}`), {
      method: "DELETE",
      headers: { Authorization: `Bearer ${token}` },
    });
    const body = await resp.json().catch(() => ({}));
    if (!resp.ok) return { ok: false, errorMessage: describeApiError(body, resp.status) };
    return { ok: true };
  } catch (err) {
    return { ok: false, errorMessage: String(err) };
  }
}


// ---------------------------------------------------------------------------
// SaaS Storefront Plans, Self-Service Onboarding & Admin Approval
// ---------------------------------------------------------------------------

export const FALLBACK_SAAS_PLANS: SaasPlan[] = [
  {
    code: "core_full",
    name: "Zentio Core — Full System",
    tagline: "Complete AI-native retail, inventory, procurement & multi-agent control suite.",
    price_label: "LKR 14,900 / mo",
    billing_period: "monthly",
    badge: "Available Now",
    available: true,
    coming_soon: false,
    highlighted: true,
    features: [
      "POS Checkout, Barcode Scan, Hold/Recall Bills & X-Printer Thermal Receipts",
      "Inventory Ledger & 5% Warehouse GRN Over-Receipt Tolerance Control",
      "Purchase Orders & Human-in-the-Loop Dry-Run Approval Gates",
      "SQLGlot Read-Only AST Guard & Dynamic 5-Tier RBAC Task Security",
      "10-Slot Multi-Provider LLM Failover Chain + Deterministic Fallback",
      "Role-Aware Tri-Agent AI Copilot (POS, DB & System, Help Agents)",
      "Includes 10 Staff Seats (1 Admin, 2 Managers, 2 Purchasing, 2 Storekeepers, 3 Cashiers)",
    ],
  },
  {
    code: "growth_multi_branch",
    name: "Zentio Growth — Multi-Branch Pro",
    tagline: "Unified multi-warehouse stock routing, inter-branch transfers & consolidated P&L.",
    price_label: "LKR 39,900 / mo",
    billing_period: "monthly",
    badge: "Coming Soon",
    available: false,
    coming_soon: true,
    highlighted: false,
    features: [
      "Everything in Zentio Core — Full System",
      "Multi-Warehouse & Cross-Branch Stock Transfer Workflows",
      "Automated Regional Supplier Allocation & Consolidated Forecasting",
      "Branch-Level Manager Approval Hierarchies & Audit Exports",
    ],
  },
  {
    code: "enterprise_ai_cluster",
    name: "Zentio Enterprise — Custom AI & ERP",
    tagline: "Dedicated VPC isolation, custom ERP/SAP connectors & 99.95% SLA telemetry.",
    price_label: "Custom Pricing",
    billing_period: "annual",
    badge: "Coming Soon",
    available: false,
    coming_soon: true,
    highlighted: false,
    features: [
      "Dedicated Single-Tenant PostgreSQL & Private LLM Gateway",
      "Custom ERP / Accounting / Payment Gateway Connectors",
      "Custom Domain Branding, SSO/SAML & Dedicated Solutions Architect",
      "24/7 Priority Incident SLA & Real-Time Compliance Streaming",
    ],
  },
];

export async function fetchSaasPlans(): Promise<{ plans: SaasPlan[]; live: boolean }> {
  try {
    const resp = await fetch(apiUrl("/api/saas/plans"));
    if (resp.ok) {
      const body = await resp.json();
      const rows = Array.isArray(body) ? body : body?.plans;
      if (Array.isArray(rows) && rows.length > 0) {
        return { plans: rows as SaasPlan[], live: true };
      }
    }
  } catch {
    // Offline fallback below
  }
  return { plans: FALLBACK_SAAS_PLANS, live: false };
}

export async function registerSaasBusiness(
  formData: FormData
): Promise<{
  ok: boolean;
  session?: AuthSession;
  tenant?: SaasTenantRegistration;
  errorMessage?: string;
}> {
  try {
    const resp = await fetch(apiUrl("/api/saas/register"), {
      method: "POST",
      body: formData,
    });
    const body = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      return { ok: false, errorMessage: describeApiError(body, resp.status) };
    }
    const session: AuthSession = {
      token: body.access_token || null,
      username: body.username || "owner",
      role: normalizeRole(body.role, body.username || "owner"),
      assignedRole: body.assigned_role || body.role || "Admin",
      permissions: Array.isArray(body.permissions) ? body.permissions : [],
      tenantId: body.tenant_id || DEFAULT_TENANT_ID,
      online: true,
      email: body.email || "",
      onboarding_status: body.onboarding_status || "PENDING_APPROVAL",
      tenant_status: body.tenant_status || "PENDING_APPROVAL",
      business_name: body.business_name || body.tenant?.business_name || "",
      logo_url: body.logo_url || body.tenant?.logo_url || null,
    };
    return {
      ok: true,
      session,
      tenant: body.tenant as SaasTenantRegistration | undefined,
    };
  } catch {
    return {
      ok: false,
      errorMessage: "Cannot reach the Zentio API. Start the backend server to register a business.",
    };
  }
}

export async function fetchMeProfile(
  token: string | null
): Promise<{
  ok: boolean;
  status?: number;
  errorMessage?: string;
  username?: string;
  full_name?: string | null;
  onboarding_status?: string;
  tenant_status?: string;
  business_name?: string;
  logo_url?: string | null;
  assigned_role?: string;
  email?: string;
}> {
  if (!token) return { ok: false };
  try {
    const resp = await fetch(apiUrl("/api/auth/me"), {
      headers: { Authorization: `Bearer ${token}` },
    });
    const body = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      return {
        ok: false,
        status: resp.status,
        errorMessage: describeApiError(body, resp.status),
      };
    }
    return {
      ok: true,
      status: resp.status,
      username: body.username,
      full_name: body.full_name ?? null,
      onboarding_status: body.onboarding_status || "APPROVED",
      tenant_status: body.tenant_status || "ACTIVE",
      business_name: body.business_name || "",
      logo_url: body.logo_url || null,
      assigned_role: body.assigned_role,
      email: body.email,
    };
  } catch {
    return { ok: false };
  }
}

export async function fetchSaasRegistrations(
  token: string | null,
  statusFilter?: string
): Promise<{ ok: boolean; registrations: SaasTenantRegistration[]; errorMessage?: string }> {
  if (!token) return { ok: false, registrations: [], errorMessage: "Offline mode" };
  try {
    const qs =
      statusFilter && statusFilter !== "ALL"
        ? `?status=${encodeURIComponent(statusFilter)}`
        : "";
    const resp = await fetch(apiUrl(`/api/saas/registrations${qs}`), {
      headers: { Authorization: `Bearer ${token}` },
    });
    const body = await resp.json().catch(() => []);
    if (!resp.ok) {
      return {
        ok: false,
        registrations: [],
        errorMessage: describeApiError(body, resp.status),
      };
    }
    const list = Array.isArray(body) ? body : body?.registrations || [];
    return { ok: true, registrations: list as SaasTenantRegistration[] };
  } catch (err) {
    return { ok: false, registrations: [], errorMessage: String(err) };
  }
}

export async function fetchSaasTenantDetail(
  token: string | null,
  tenantId: string
): Promise<{ ok: boolean; detail?: SaasTenantDetail; errorMessage?: string }> {
  if (!token) return { ok: false, errorMessage: "Offline mode" };
  try {
    const resp = await fetch(
      apiUrl(`/api/saas/registrations/${encodeURIComponent(tenantId)}`),
      { headers: { Authorization: `Bearer ${token}` } }
    );
    const body = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      return { ok: false, errorMessage: describeApiError(body, resp.status) };
    }
    return { ok: true, detail: body as SaasTenantDetail };
  } catch (err) {
    return { ok: false, errorMessage: String(err) };
  }
}


export async function decideSaasRegistration(
  token: string | null,
  tenantId: string,
  decision: SaasLifecycleDecision,
  note?: string
): Promise<{ ok: boolean; registration?: SaasTenantRegistration; errorMessage?: string }> {
  if (!token) return { ok: false, errorMessage: "Offline mode" };
  try {
    const resp = await fetch(
      apiUrl(`/api/saas/registrations/${encodeURIComponent(tenantId)}/decide`),
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ decision, note: note || null }),
      }
    );
    const body = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      return { ok: false, errorMessage: describeApiError(body, resp.status) };
    }
    return { ok: true, registration: body as SaasTenantRegistration };
  } catch (err) {
    return { ok: false, errorMessage: String(err) };
  }
}

export async function createSaasTenantAdmin(
  token: string | null,
  formData: FormData
): Promise<{ ok: boolean; tenant?: SaasTenantRegistration; errorMessage?: string }> {
  if (!token) return { ok: false, errorMessage: "Offline mode" };
  try {
    const resp = await fetch(apiUrl("/api/saas/tenants"), {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
      body: formData,
    });
    const body = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      return { ok: false, errorMessage: describeApiError(body, resp.status) };
    }
    return { ok: true, tenant: body as SaasTenantRegistration };
  } catch (err) {
    return { ok: false, errorMessage: String(err) };
  }
}

export async function updateSaasTenantAdmin(
  token: string | null,
  tenantId: string,
  payload: Record<string, unknown>
): Promise<{ ok: boolean; tenant?: SaasTenantRegistration; errorMessage?: string }> {
  if (!token) return { ok: false, errorMessage: "Offline mode" };
  try {
    const resp = await fetch(apiUrl(`/api/saas/tenants/${encodeURIComponent(tenantId)}`), {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(payload),
    });
    const body = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      return { ok: false, errorMessage: describeApiError(body, resp.status) };
    }
    return { ok: true, tenant: body as SaasTenantRegistration };
  } catch (err) {
    return { ok: false, errorMessage: String(err) };
  }
}

export async function deleteSaasTenantAdmin(
  token: string | null,
  tenantId: string
): Promise<{ ok: boolean; errorMessage?: string }> {
  if (!token) return { ok: false, errorMessage: "Offline mode" };
  try {
    const resp = await fetch(apiUrl(`/api/saas/tenants/${encodeURIComponent(tenantId)}`), {
      method: "DELETE",
      headers: { Authorization: `Bearer ${token}` },
    });
    const body = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      return { ok: false, errorMessage: describeApiError(body, resp.status) };
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, errorMessage: String(err) };
  }
}

export async function uploadSaasPaymentProofAdmin(
  token: string | null,
  tenantId: string,
  formData: FormData
): Promise<{ ok: boolean; tenant?: SaasTenantRegistration; errorMessage?: string }> {
  if (!token) return { ok: false, errorMessage: "Offline mode" };
  try {
    const resp = await fetch(
      apiUrl(`/api/saas/tenants/${encodeURIComponent(tenantId)}/payment-proof`),
      {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
        body: formData,
      }
    );
    const body = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      return { ok: false, errorMessage: describeApiError(body, resp.status) };
    }
    return { ok: true, tenant: body as SaasTenantRegistration };
  } catch (err) {
    return { ok: false, errorMessage: String(err) };
  }
}

export async function approveSaasPaymentAdmin(
  token: string | null,
  tenantId: string,
  payload: { note?: string; extend_months?: number; amount_lkr?: number }
): Promise<{ ok: boolean; tenant?: SaasTenantRegistration; errorMessage?: string }> {
  if (!token) return { ok: false, errorMessage: "Offline mode" };
  try {
    const resp = await fetch(
      apiUrl(`/api/saas/tenants/${encodeURIComponent(tenantId)}/approve-payment`),
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(payload),
      }
    );
    const body = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      return { ok: false, errorMessage: describeApiError(body, resp.status) };
    }
    return { ok: true, tenant: body as SaasTenantRegistration };
  } catch (err) {
    return { ok: false, errorMessage: String(err) };
  }
}

export async function fetchMySubscription(
  token: string | null
): Promise<{ ok: boolean; subscription?: SaasSubscriptionInfo; errorMessage?: string }> {
  if (!token) return { ok: false, errorMessage: "Offline mode" };
  try {
    const resp = await fetch(apiUrl("/api/saas/my-subscription"), {
      headers: { Authorization: `Bearer ${token}` },
    });
    const body = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      return { ok: false, errorMessage: describeApiError(body, resp.status) };
    }
    return { ok: true, subscription: body as SaasSubscriptionInfo };
  } catch (err) {
    return { ok: false, errorMessage: String(err) };
  }
}

export async function submitMyWhatsappPayment(
  token: string | null,
  formData: FormData
): Promise<{ ok: boolean; tenant?: SaasTenantRegistration; errorMessage?: string }> {
  if (!token) return { ok: false, errorMessage: "Offline mode" };
  try {
    const resp = await fetch(apiUrl("/api/saas/my-subscription/whatsapp-payment"), {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
      body: formData,
    });
    const body = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      return { ok: false, errorMessage: describeApiError(body, resp.status) };
    }
    return { ok: true, tenant: body as SaasTenantRegistration };
  } catch (err) {
    return { ok: false, errorMessage: String(err) };
  }
}

// ---------------------------------------------------------------------------
// HR Module API Helpers (Phase 4)
// ---------------------------------------------------------------------------

async function hrRequest<T>(
  token: string | null,
  path: string,
  options?: { method?: string; body?: unknown }
): Promise<{ ok: boolean; data?: T; errorMessage?: string }> {
  if (!token) return { ok: false, errorMessage: "Offline mode" };
  try {
    const headers: Record<string, string> = {
      Authorization: `Bearer ${token}`,
    };
    if (options?.body !== undefined) {
      headers["Content-Type"] = "application/json";
    }
    const resp = await fetch(apiUrl(path), {
      method: options?.method || "GET",
      headers,
      body: options?.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
    const body = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      return { ok: false, errorMessage: describeApiError(body, resp.status) };
    }
    return { ok: true, data: body as T };
  } catch (err) {
    return { ok: false, errorMessage: String(err) };
  }
}

function buildQuery(params?: Record<string, string | number | undefined | null>): string {
  if (!params) return "";
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== "") {
      sp.set(k, String(v));
    }
  }
  const s = sp.toString();
  return s ? `?${s}` : "";
}

export async function fetchHREmployees(
  token: string | null,
  params?: { department?: string; employment_status?: string; q?: string; page?: number; page_size?: number }
) {
  return hrRequest<EmployeeHRProfile[]>(token, `/api/hr/employees${buildQuery(params)}`);
}

export async function fetchHREmployee(token: string | null, id: number) {
  return hrRequest<EmployeeHRProfile>(token, `/api/hr/employees/${id}`);
}

export async function createHREmployee(token: string | null, data: EmployeeHRCreatePayload) {
  return hrRequest<EmployeeHRProfile>(token, "/api/hr/employees", { method: "POST", body: data });
}

export async function updateHREmployee(
  token: string | null,
  id: number,
  data: EmployeeHRUpdatePayload
) {
  return hrRequest<EmployeeHRProfile>(token, `/api/hr/employees/${id}`, {
    method: "PUT",
    body: data,
  });
}

export async function deleteHREmployee(token: string | null, id: number) {
  return hrRequest<EmployeeHRProfile>(token, `/api/hr/employees/${id}`, { method: "DELETE" });
}

export async function fetchAttendance(
  token: string | null,
  params?: {
    employee_id?: number;
    date_from?: string;
    date_to?: string;
    status?: string;
    page?: number;
    page_size?: number;
  }
) {
  return hrRequest<AttendanceRecord[]>(token, `/api/hr/attendance${buildQuery(params)}`);
}

export async function createAttendance(token: string | null, data: AttendanceCreatePayload) {
  return hrRequest<AttendanceRecord>(token, "/api/hr/attendance", { method: "POST", body: data });
}

export async function updateAttendance(
  token: string | null,
  id: number,
  data: AttendanceUpdatePayload
) {
  return hrRequest<AttendanceRecord>(token, `/api/hr/attendance/${id}`, {
    method: "PUT",
    body: data,
  });
}

export async function deleteAttendance(token: string | null, id: number) {
  return hrRequest<{ status: string; record_id: number }>(token, `/api/hr/attendance/${id}`, {
    method: "DELETE",
  });
}

export async function fetchAttendanceSummary(
  token: string | null,
  month: string,
  employee_id?: number
) {
  return hrRequest<AttendanceSummary[]>(
    token,
    `/api/hr/attendance/summary${buildQuery({ month, employee_id })}`
  );
}

export async function fetchLeaveRequests(
  token: string | null,
  params?: { employee_id?: number; status?: string; page?: number; page_size?: number }
) {
  return hrRequest<LeaveRequest[]>(token, `/api/hr/leave${buildQuery(params)}`);
}

export async function fetchMyLeaveRequests(token: string | null) {
  return hrRequest<LeaveRequest[]>(token, "/api/hr/leave/my");
}

export async function createLeaveRequest(token: string | null, data: LeaveRequestCreatePayload) {
  return hrRequest<LeaveRequest>(token, "/api/hr/leave", { method: "POST", body: data });
}

export async function decideLeaveRequest(
  token: string | null,
  id: number,
  data: LeaveDecisionPayload
) {
  return hrRequest<LeaveRequest>(token, `/api/hr/leave/${id}/decision`, {
    method: "PUT",
    body: data,
  });
}

export async function cancelLeaveRequest(token: string | null, id: number) {
  return hrRequest<{ status: string; leave_id: number }>(token, `/api/hr/leave/${id}`, {
    method: "DELETE",
  });
}

export async function fetchDepartments(token: string | null) {
  return hrRequest<Department[]>(token, "/api/hr/departments");
}

export async function createDepartment(token: string | null, data: DepartmentCreatePayload) {
  return hrRequest<Department>(token, "/api/hr/departments", { method: "POST", body: data });
}

export async function updateDepartment(
  token: string | null,
  id: number,
  data: DepartmentUpdatePayload
) {
  return hrRequest<Department>(token, `/api/hr/departments/${id}`, { method: "PUT", body: data });
}

// ---------------------------------------------------------------------------
// Inventory Suite APIs: Stock Movements, Adjustments, Warehouses & Transfers
// ---------------------------------------------------------------------------

export async function fetchStockMovements(
  token: string | null,
  params?: { sku?: string; movement_type?: string; limit?: number }
) {
  return hrRequest<StockMovementRecord[]>(
    token,
    `/api/stock/movements${buildQuery({
      sku: params?.sku,
      movement_type: params?.movement_type && params.movement_type !== "ALL" ? params.movement_type : undefined,
      limit: params?.limit ?? 200,
    })}`
  );
}

export async function createStockAdjustment(
  token: string | null,
  payload: { item_id?: number; sku?: string; qty_change: number; reason_code: string }
) {
  return hrRequest<StockMovementRecord>(token, "/api/stock/adjustments", {
    method: "POST",
    body: payload,
  });
}

export async function fetchWarehouses(token: string | null, search?: string) {
  return hrRequest<WarehouseRecord[]>(token, `/api/warehouses/${buildQuery({ search })}`);
}

export async function createWarehouse(
  token: string | null,
  payload: {
    code: string;
    name: string;
    address?: string;
    contact_person?: string;
    phone?: string;
    capacity?: number;
    is_default?: boolean;
    is_active?: boolean;
  }
) {
  return hrRequest<WarehouseRecord>(token, "/api/warehouses/", { method: "POST", body: payload });
}

export async function updateWarehouse(
  token: string | null,
  warehouseId: number,
  payload: Partial<{
    code: string;
    name: string;
    address: string;
    contact_person: string;
    phone: string;
    capacity: number;
    is_default: boolean;
    is_active: boolean;
  }>
) {
  return hrRequest<WarehouseRecord>(token, `/api/warehouses/${warehouseId}`, {
    method: "PUT",
    body: payload,
  });
}

export async function deleteWarehouse(token: string | null, warehouseId: number) {
  return hrRequest<{ status: string; warehouse_id: number }>(
    token,
    `/api/warehouses/${warehouseId}`,
    { method: "DELETE" }
  );
}

export async function fetchWarehouseStocks(
  token: string | null,
  params?: { warehouse_id?: number; search?: string }
) {
  return hrRequest<WarehouseStockRow[]>(token, `/api/warehouses/stocks${buildQuery(params)}`);
}

export async function fetchStockTransfers(token: string | null, limit = 100) {
  return hrRequest<StockTransferRecord[]>(token, `/api/warehouses/transfers?limit=${limit}`);
}

export async function createStockTransfer(
  token: string | null,
  payload: {
    from_warehouse_id: number;
    to_warehouse_id: number;
    item_id: number;
    quantity: number;
    notes?: string;
  }
) {
  return hrRequest<StockTransferRecord>(token, "/api/warehouses/transfers", {
    method: "POST",
    body: payload,
  });
}

// ---------------------------------------------------------------------------
// Purchasing Suite APIs: Supplier Bills, 3-Way Match Payments & Return Status
// ---------------------------------------------------------------------------

export async function fetchSupplierBills(
  token: string | null,
  params?: { supplier_id?: number; status_filter?: string; search?: string }
) {
  return hrRequest<SupplierBillRecord[]>(token, `/api/purchasing/bills${buildQuery(params)}`);
}

export async function createSupplierBill(
  token: string | null,
  payload: {
    supplier_id: number;
    po_id?: number | null;
    grn_id?: number | null;
    vendor_invoice_ref?: string;
    issue_date?: string;
    due_date?: string;
    subtotal: number;
    tax_amount?: number;
    notes?: string;
    status?: string;
  }
) {
  return hrRequest<SupplierBillRecord>(token, "/api/purchasing/bills", {
    method: "POST",
    body: payload,
  });
}

export async function updateSupplierBill(
  token: string | null,
  billId: number,
  payload: Partial<{
    vendor_invoice_ref: string;
    issue_date: string;
    due_date: string;
    subtotal: number;
    tax_amount: number;
    status: string;
    notes: string;
  }>
) {
  return hrRequest<SupplierBillRecord>(token, `/api/purchasing/bills/${billId}`, {
    method: "PUT",
    body: payload,
  });
}

export async function paySupplierBill(
  token: string | null,
  billId: number,
  payload: { amount: number; payment_method: string; payment_reference?: string }
) {
  return hrRequest<SupplierBillRecord>(token, `/api/purchasing/bills/${billId}/pay`, {
    method: "POST",
    body: payload,
  });
}

export async function deleteSupplierBill(token: string | null, billId: number) {
  return hrRequest<{ status: string; bill_id: number }>(token, `/api/purchasing/bills/${billId}`, {
    method: "DELETE",
  });
}

export async function updateSupplierReturnStatus(
  token: string | null,
  returnId: number,
  payload: { status: string; notes?: string }
) {
  return hrRequest<ReturnNoteRecord>(token, `/api/purchasing/returns/${returnId}/status`, {
    method: "PUT",
    body: payload,
  });
}

// ---------------------------------------------------------------------------
// Sales Suite APIs (Order-to-Cash: Customers, Quotations, Orders, Invoices, Returns)
// ---------------------------------------------------------------------------

export async function fetchSalesCustomers(
  token: string | null,
  params?: { search?: string; customer_type?: string }
) {
  return hrRequest<CustomerRecord[]>(token, `/api/sales/customers${buildQuery(params)}`);
}

export async function createSalesCustomer(
  token: string | null,
  payload: {
    customer_code?: string;
    name: string;
    customer_type?: string;
    contact_person?: string;
    email?: string;
    phone?: string;
    address?: string;
    tax_id?: string;
    price_tier?: string;
    credit_limit?: number;
    payment_terms_days?: number;
    is_active?: boolean;
    notes?: string;
  }
) {
  return hrRequest<CustomerRecord>(token, "/api/sales/customers", { method: "POST", body: payload });
}

export async function updateSalesCustomer(
  token: string | null,
  customerId: number,
  payload: Partial<{
    name: string;
    customer_type: string;
    contact_person: string;
    email: string;
    phone: string;
    address: string;
    tax_id: string;
    price_tier: string;
    credit_limit: number;
    payment_terms_days: number;
    is_active: boolean;
    notes: string;
  }>
) {
  return hrRequest<CustomerRecord>(token, `/api/sales/customers/${customerId}`, {
    method: "PUT",
    body: payload,
  });
}

export async function deleteSalesCustomer(token: string | null, customerId: number) {
  return hrRequest<{ status: string; customer_id: number }>(
    token,
    `/api/sales/customers/${customerId}`,
    { method: "DELETE" }
  );
}

export async function fetchSalesQuotations(
  token: string | null,
  params?: { status_filter?: string; search?: string }
) {
  return hrRequest<SalesQuotationRecord[]>(token, `/api/sales/quotations${buildQuery(params)}`);
}

export async function createSalesQuotation(
  token: string | null,
  payload: {
    customer_id: number;
    valid_until?: string;
    discount_pct?: number;
    tax_pct?: number;
    status?: string;
    notes?: string;
    lines: SalesDocLineInput[];
  }
) {
  return hrRequest<SalesQuotationRecord>(token, "/api/sales/quotations", {
    method: "POST",
    body: payload,
  });
}

export async function updateSalesQuotation(
  token: string | null,
  quoteId: number,
  payload: Partial<{
    customer_id: number;
    valid_until: string;
    discount_pct: number;
    tax_pct: number;
    status: string;
    notes: string;
    lines: SalesDocLineInput[];
  }>
) {
  return hrRequest<SalesQuotationRecord>(token, `/api/sales/quotations/${quoteId}`, {
    method: "PUT",
    body: payload,
  });
}

export async function deleteSalesQuotation(token: string | null, quoteId: number) {
  return hrRequest<{ status: string; quote_id: number }>(
    token,
    `/api/sales/quotations/${quoteId}`,
    { method: "DELETE" }
  );
}

export async function convertQuotationToOrder(token: string | null, quoteId: number) {
  return hrRequest<SalesOrderRecord>(token, `/api/sales/quotations/${quoteId}/convert-to-order`, {
    method: "POST",
  });
}

export async function fetchSalesOrders(
  token: string | null,
  params?: { status_filter?: string; search?: string }
) {
  return hrRequest<SalesOrderRecord[]>(token, `/api/sales/orders${buildQuery(params)}`);
}

export async function createSalesOrder(
  token: string | null,
  payload: {
    customer_id: number;
    quotation_id?: number | null;
    warehouse_id?: number | null;
    delivery_date?: string;
    shipping_address?: string;
    discount_pct?: number;
    tax_pct?: number;
    status?: string;
    notes?: string;
    lines: SalesDocLineInput[];
  }
) {
  return hrRequest<SalesOrderRecord>(token, "/api/sales/orders", { method: "POST", body: payload });
}

export async function updateSalesOrder(
  token: string | null,
  orderId: number,
  payload: Partial<{
    customer_id: number;
    warehouse_id: number | null;
    delivery_date: string;
    shipping_address: string;
    discount_pct: number;
    tax_pct: number;
    status: string;
    notes: string;
    lines: SalesDocLineInput[];
  }>
) {
  return hrRequest<SalesOrderRecord>(token, `/api/sales/orders/${orderId}`, {
    method: "PUT",
    body: payload,
  });
}

export async function dispatchSalesOrder(token: string | null, orderId: number) {
  return hrRequest<SalesOrderRecord>(token, `/api/sales/orders/${orderId}/dispatch`, {
    method: "POST",
  });
}

export async function convertOrderToInvoice(token: string | null, orderId: number) {
  return hrRequest<SalesInvoiceRecord>(token, `/api/sales/orders/${orderId}/convert-to-invoice`, {
    method: "POST",
  });
}

export async function deleteSalesOrder(token: string | null, orderId: number) {
  return hrRequest<{ status: string; order_id: number }>(token, `/api/sales/orders/${orderId}`, {
    method: "DELETE",
  });
}

export async function fetchSalesInvoices(
  token: string | null,
  params?: { status_filter?: string; search?: string }
) {
  return hrRequest<SalesInvoiceRecord[]>(token, `/api/sales/invoices${buildQuery(params)}`);
}

export async function createSalesInvoice(
  token: string | null,
  payload: {
    customer_id: number;
    order_id?: number | null;
    issue_date?: string;
    due_date?: string;
    discount_pct?: number;
    tax_pct?: number;
    status?: string;
    notes?: string;
    lines: SalesDocLineInput[];
  }
) {
  return hrRequest<SalesInvoiceRecord>(token, "/api/sales/invoices", {
    method: "POST",
    body: payload,
  });
}

export async function updateSalesInvoice(
  token: string | null,
  invoiceId: number,
  payload: Partial<{
    issue_date: string;
    due_date: string;
    status: string;
    notes: string;
  }>
) {
  return hrRequest<SalesInvoiceRecord>(token, `/api/sales/invoices/${invoiceId}`, {
    method: "PUT",
    body: payload,
  });
}

export async function recordSalesInvoicePayment(
  token: string | null,
  invoiceId: number,
  payload: { amount: number; payment_method: string; payment_reference?: string }
) {
  return hrRequest<SalesInvoiceRecord>(token, `/api/sales/invoices/${invoiceId}/record-payment`, {
    method: "POST",
    body: payload,
  });
}

export async function deleteSalesInvoice(token: string | null, invoiceId: number) {
  return hrRequest<{ status: string; invoice_id: number }>(
    token,
    `/api/sales/invoices/${invoiceId}`,
    { method: "DELETE" }
  );
}

export async function fetchCustomerReturns(
  token: string | null,
  params?: { status_filter?: string }
) {
  return hrRequest<CustomerReturnRecord[]>(token, `/api/sales/returns${buildQuery(params)}`);
}

export async function createCustomerReturn(
  token: string | null,
  payload: {
    customer_id: number;
    invoice_id?: number | null;
    pos_sale_id?: number | null;
    disposition: "RESTOCK" | "DAMAGED_SCRAP";
    reason: string;
    notes?: string;
    lines: SalesDocLineInput[];
  }
) {
  return hrRequest<CustomerReturnRecord>(token, "/api/sales/returns", {
    method: "POST",
    body: payload,
  });
}

export async function updateCustomerReturn(
  token: string | null,
  returnId: number,
  payload: Partial<{
    disposition: "RESTOCK" | "DAMAGED_SCRAP";
    reason: string;
    status: string;
    notes: string;
  }>
) {
  return hrRequest<CustomerReturnRecord>(token, `/api/sales/returns/${returnId}`, {
    method: "PUT",
    body: payload,
  });
}

export async function approveCustomerReturn(token: string | null, returnId: number) {
  return hrRequest<CustomerReturnRecord>(token, `/api/sales/returns/${returnId}/approve`, {
    method: "POST",
  });
}

export async function deleteCustomerReturn(token: string | null, returnId: number) {
  return hrRequest<{ status: string; return_id: number }>(token, `/api/sales/returns/${returnId}`, {
    method: "DELETE",
  });
}
