export type Role =
  | "Cashier"
  | "Storekeeper"
  | "Purchasing_Officer"
  | "Manager"
  | "Admin";

export type TabId = "pos" | "approvals" | "chat" | "traces";

export type AgentTarget = "auto" | "pos_agent" | "db_agent" | "help_agent";

export interface RoleMeta {
  role: Role;
  username: string;
  label: string;
  scopeSummary: string;
  canViewCost: boolean;
  canApprove: boolean;
}

export const ROLE_DIRECTORY: RoleMeta[] = [
  {
    role: "Cashier",
    username: "cashier1",
    label: "Cashier",
    scopeSummary: "POS sales & stock check only (unit_cost hidden, 10% max discount)",
    canViewCost: false,
    canApprove: false,
  },
  {
    role: "Storekeeper",
    username: "storekeeper1",
    label: "Storekeeper",
    scopeSummary: "Warehouse GRN receiving & PO quantities (unit_cost & unit_price hidden)",
    canViewCost: false,
    canApprove: false,
  },
  {
    role: "Purchasing_Officer",
    username: "purchasing1",
    label: "Purchasing Officer",
    scopeSummary: "Suppliers, cost prices, POs & approvals <= $1,000 + PO amendments",
    canViewCost: true,
    canApprove: true,
  },
  {
    role: "Manager",
    username: "manager1",
    label: "Manager",
    scopeSummary: "Full operational visibility, W3 anomaly audits & high-value approvals",
    canViewCost: true,
    canApprove: true,
  },
  {
    role: "Admin",
    username: "admin1",
    label: "Admin",
    scopeSummary: "Full tenant control & audit oversight (password_hash globally blocked)",
    canViewCost: true,
    canApprove: true,
  },
];

export interface ERPItem {
  id: number;
  tenant_id: string;
  sku: string;
  name: string;
  category: string;
  sale_price: number;
  unit_cost?: number;
  stock_qty: number;
  reorder_point: number;
  safety_stock: number;
}

export interface CartLine {
  item: ERPItem;
  quantity: number;
}

export interface OfflineSaleEntry {
  queue_id: string;
  queued_at: string;
  role: Role;
  discount_pct: number;
  lines: Array<{
    item_id: number;
    sku: string;
    name: string;
    quantity: number;
    unit_price: number;
  }>;
  subtotal: number;
  total_amount: number;
}

export interface ApprovalItem {
  approval_id: string;
  tenant_id: string;
  case_id: string;
  action_type: "CREATE_PO" | "STOCK_ADJUSTMENT" | "UPDATE_REORDER_POINT" | "AMEND_PO_LINE" | string;
  dry_run_diff_json: {
    action_type?: string;
    before?: Record<string, unknown>;
    after?: Record<string, unknown>;
    estimated_cost?: number;
    confidence?: number;
    diff_summary?: string;
    approval_reasons?: string[];
    [key: string]: unknown;
  };
  evidence_json: Record<string, unknown>;
  status: "PENDING" | "APPROVED" | "REJECTED";
  reviewer_id?: number | null;
  decision_note?: string | null;
  created_at: string;
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  timestamp: string;
  target?: AgentTarget;
  routing_path?: string[];
  citations?: string[];
  sql_snippet?: string;
  evidence?: Array<Record<string, unknown>>;
  requires_approval?: boolean;
  fallback_used?: boolean;
  root_cause_code?: string | null;
  blocked?: boolean;
}

export interface TraceEntry {
  timestamp: string;
  case_id: string;
  message_id: string;
  sender: string;
  receiver: string;
  intent: string;
  action_or_tool?: string | null;
  payload_summary: Record<string, unknown>;
  evidence_ids: string[];
  model: string;
  prompt_tokens: number;
  completion_tokens: number;
  total_tokens: number;
  cost_usd: number;
  latency_ms: number;
  confidence: number;
  requires_approval: boolean;
  fallback_used: boolean;
  error?: string | null;
}
