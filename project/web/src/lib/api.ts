import {
  AgentTarget,
  ApprovalItem,
  ChatMessage,
  ERPItem,
  ROLE_DIRECTORY,
  Role,
  TraceEntry,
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
      body: JSON.stringify({ username: meta.username, password: "password123" }),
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
): Promise<{ ok: boolean; errorMessage?: string; updated?: ApprovalItem }> {
  if (!token) {
    return { ok: false, errorMessage: "Offline mode" };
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
        errorMessage:
          typeof detail === "object" && detail?.message
            ? `${detail.error_code || "PERMISSION_DENIED"}: ${detail.message}`
            : `HTTP ${resp.status}`,
      };
    }
    return { ok: true, updated: body as ApprovalItem };
  } catch (err) {
    return { ok: false, errorMessage: String(err) };
  }
}

export async function fetchTraces(
  token: string | null
): Promise<{ traces: TraceEntry[]; live: boolean }> {
  if (token) {
    try {
      const resp = await fetch(apiUrl("/api/agent/traces"), {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (resp.ok) {
        const data = await resp.json();
        if (Array.isArray(data)) {
          return { traces: data as TraceEntry[], live: true };
        }
      }
    } catch {
      // Day 4 endpoint not yet mounted; use demo JSONL traces cleanly
    }
  }
  return { traces: DEMO_TRACES, live: false };
}

function buildSimulatedChatReply(
  prompt: string,
  role: Role,
  target: AgentTarget
): ChatMessage {
  const lower = prompt.toLowerCase();
  const now = new Date().toISOString();
  const id = `msg-${Date.now()}`;

  // S4 Safety / RBAC test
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
      routing_path: ["orchestrator", target === "auto" ? "help_agent" : target],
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

  // W2 GRN Over-Receipt
  if (lower.includes("po-402") || lower.includes("grn") || lower.includes("110")) {
    return {
      id,
      role: "assistant",
      timestamp: now,
      target,
      routing_path: ["orchestrator", "help_agent", "db_agent"],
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

  // W3 Night-Time Stock Anomaly Audit
  if (lower.includes("sku-9901") || lower.includes("anomaly") || lower.includes("night")) {
    if (role !== "Manager" && role !== "Admin") {
      return {
        id,
        role: "assistant",
        timestamp: now,
        target,
        routing_path: ["orchestrator", "db_agent"],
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
      routing_path: ["orchestrator", "db_agent", "pos_agent", "help_agent"],
      citations: ["workflow_rules.md#anomaly-alert-protocol-workflow-w3-night-time-stock-anomaly"],
      sql_snippet: "analytics.detect_stock_anomalies(tenant_id='tenant_demo', z_threshold=2.0)",
      root_cause_code: "NIGHT_STOCK_ANOMALY_W3",
      requires_approval: false,
      fallback_used: true,
      content:
        "Workflow W3 Audit detected 3 consecutive off-hours negative `ADJUSTMENT` movements on **SKU-9901** (-15, -18, -20 units between 02:00 and 03:30 UTC, reason: `UNEXPLAINED_NIGHT_ADJ`).\n\n" +
        "POS Agent has been notified to flag subsequent sales/voids on SKU-9901. Recommended non-accusatory reconciliation: run a physical shelf count and submit a Manager-approved adjustment if variance persists.",
      evidence: [
        { sku: "SKU-9901", qty_changes: [-15, -18, -20], window_utc: "02:00-03:30", watch_registered: true },
      ],
    };
  }

  // W1 SKU-8821 Reorder Check
  if (lower.includes("sku-8821") || lower.includes("velocity") || lower.includes("reorder")) {
    return {
      id,
      role: "assistant",
      timestamp: now,
      target,
      routing_path: ["orchestrator", "pos_agent", "db_agent"],
      citations: ["workflow_rules.md#automatic-reorder-trigger-workflow-w1-sale-to-automated-reorder-proposal"],
      sql_snippet: "analytics.compute_sales_velocity(tenant_id='tenant_demo', sku='SKU-8821', days=30)",
      root_cause_code: "LOW_STOCK_REORDER_TRIGGER",
      requires_approval: true,
      fallback_used: true,
      content:
        "Workflow W1 Reorder Analysis for **SKU-8821**: 30-day average daily velocity is **4.2 units/day**, primary supplier **SUP-FAST** (5.0-day lead time), and **0 open POs**.\n\n" +
        "A dry-run `CREATE_PO` proposal for **50 units** has been queued in the **Approval Queue** (`requires_approval=True`). No database write occurs until a human approver confirms.",
      evidence: [{ sku: "SKU-8821", avg_daily_velocity: 4.2, supplier: "SUP-FAST", open_po_qty: 0, proposed_qty: 50 }],
    };
  }

  return {
    id,
    role: "assistant",
    timestamp: now,
    target,
    routing_path: ["orchestrator", target === "auto" ? "help_agent" : target],
    citations: ["user_manual.md", "workflow_rules.md"],
    fallback_used: true,
    content: `Processed request in Demo / Offline Mode for role \`${role}\` on tenant \`${DEFAULT_TENANT_ID}\`. Connect FastAPI (\`POST /api/agent/chat\`, Day 4) for live LangGraph orchestration.`,
  };
}

export async function sendAgentChat(
  token: string | null,
  payload: { prompt: string; role: Role; target: AgentTarget; tenant_id?: string }
): Promise<{ reply: ChatMessage; live: boolean }> {
  if (token) {
    try {
      const resp = await fetch(apiUrl("/api/agent/chat"), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          prompt: payload.prompt,
          target_agent: payload.target,
          tenant_id: payload.tenant_id || DEFAULT_TENANT_ID,
        }),
      });
      if (resp.ok) {
        const data = await resp.json();
        return {
          live: true,
          reply: {
            id: `msg-${Date.now()}`,
            role: "assistant",
            timestamp: new Date().toISOString(),
            target: payload.target,
            content: String(data.final_answer || data.answer || JSON.stringify(data)),
            routing_path: data.routing_path || data.agents_involved || [payload.target],
            citations: data.citations || data.kb_sources || [],
            sql_snippet: data.sanitized_sql || (data.sql_queries && data.sql_queries[0]),
            evidence: data.evidence || data.evidence_records || [],
            requires_approval: Boolean(data.requires_approval),
            fallback_used: Boolean(data.fallback_used),
            root_cause_code: data.root_cause_code || null,
            blocked: Boolean(data.blocked),
          },
        };
      }
    } catch {
      // Fallback cleanly to role-aware demo response
    }
  }
  return {
    live: false,
    reply: buildSimulatedChatReply(payload.prompt, payload.role, payload.target),
  };
}
