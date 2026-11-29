export type Role =
  | "Cashier"
  | "Storekeeper"
  | "Purchasing_Officer"
  | "Manager"
  | "Admin";

export type TabId =
  | "dashboard"
  | "pos"
  | "sales_customers"
  | "sales_quotations"
  | "sales_orders"
  | "sales_invoices"
  | "sales_returns"
  | "approvals"
  | "purchasing_grn"
  | "purchasing_suppliers"
  | "purchasing_bills"
  | "purchasing_returns"
  | "inventory"
  | "inv_movements"
  | "inv_warehouses"
  | "inv_categories"
  | "stickers"
  | "hr"
  | "reports"
  | "ai_agents"
  | "traces"
  | "rbac"
  | "settings"
  | "saas_tenants";

export interface LlmFailoverAttempt {
  slot?: string;
  provider?: string;
  model?: string;
  status?: string;
  reason?: string;
  [key: string]: unknown;
}

export interface HealthLlmSlot {
  slot: string;
  priority: number;
  provider: string;
  model: string;
  backup_models?: string[];
  tier?: string;
  selection_mode?: string;
  provider_slot_index?: number;
}

export interface HealthPayload {
  status: string;
  service?: string;
  default_tenant_id?: string;
  database: {
    connected: boolean;
    state?: string;
    active_tier?: string;
    failover_used?: boolean;
    dialect?: string;
    provider?: string;
    host?: string;
    database?: string;
    latency_ms?: number;
    version?: string;
    failover_policy?: string;
    failover_attempts?: Array<Record<string, unknown>>;
    error?: string;
  };
  llm: {
    mode: string;
    configured_key_count: number;
    max_key_slots: number;
    selection_strategy?: string;
    ordered_chain: HealthLlmSlot[];
    final_fallback?: string;
  };
  runtime: {
    demo_mode: boolean;
    default_tenant_id?: string;
    version?: string;
  };
}

export interface LlmMeta {
  active_key_slot: string;
  llm_provider: string;
  llm_model: string;
  failover_attempts: LlmFailoverAttempt[];
  latency_ms?: number;
  at: string;
}

export interface LoginEmailDispatchStatus {
  status: string;
  sent: boolean;
  recipient: string;
  subject: string;
  mode: string;
  message: string;
}

export interface AuthSession {
  token: string | null;
  username: string;
  full_name?: string | null;
  role: Role;
  assignedRole?: string;
  permissions?: string[];
  tenantId: string;
  online: boolean;
  email?: string;
  emailNotification?: LoginEmailDispatchStatus | null;
  onboarding_status?: string;
  tenant_status?: string;
  business_name?: string;
  logo_url?: string | null;
}

export interface SaasPlan {
  code: string;
  name: string;
  tagline: string;
  price_label: string;
  billing_period: string;
  badge: string;
  available: boolean;
  coming_soon: boolean;
  highlighted?: boolean;
  features: string[];
}

export type SaasLifecycleDecision =
  | "APPROVE"
  | "REJECT"
  | "DISABLE"
  | "SUSPEND"
  | "ENABLE"
  | "ACTIVATE";

export interface RoleSeatQuota {
  role: Role;
  used: number;
  max: number | null;
  remaining: number | null;
  unlimited: boolean;
  at_limit: boolean;
}

export interface TenantSeatQuotaSummary {
  tenant_id: string;
  plan_code: string;
  unlimited: boolean;
  total_used: number;
  total_max: number | null;
  role_quotas: Record<string, RoleSeatQuota>;
}

export interface SaasPaymentHistoryItem {
  id: string;
  timestamp: string;
  event: string;
  method: string;
  status: string;
  amount_lkr: number;
  actor: string;
  reference?: string;
  proof_url?: string;
  note?: string;
}

export interface SaasTenantRegistration {
  id: string;
  slug: string;
  business_name: string;
  owner_name: string;
  contact_email: string;
  business_phone?: string | null;
  business_address?: string | null;
  industry?: string | null;
  logo_url?: string | null;
  plan_code: string;
  status: string;
  decision_note?: string | null;
  approved_at?: string | null;
  approved_by?: string | null;
  subscription_started_at?: string | null;
  next_payment_due_at?: string | null;
  last_payment_at?: string | null;
  payment_method?: string;
  payment_status?: string;
  payment_proof_url?: string | null;
  payment_reference?: string | null;
  payment_history_json?: SaasPaymentHistoryItem[];
  monthly_fee_lkr?: number;
  is_overdue?: boolean;
  created_at: string;
  seat_counts?: Record<string, number>;
  seat_limits?: Record<string, number | null>;
  unlimited_seats?: boolean;
  total_users?: number;
  max_total_users?: number | null;
}

export interface SaasSubscriptionInfo {
  tenant: SaasTenantRegistration;
  is_main_platform: boolean;
  whatsapp_number: string;
  monthly_fee_lkr: number;
  payhere: {
    enabled: boolean;
    sandbox: boolean;
    coming_soon: boolean;
    notify_url_configured: boolean;
    message: string;
  };
}

export interface SaasTenantDetail extends SaasTenantRegistration {
  users: EmployeeAccount[];
  role_quotas?: Record<string, RoleSeatQuota>;
}

export interface TaskCatalogItem {
  key: string;
  label: string;
  group: string;
  description: string;
}

export interface RoleDefinitionRecord {
  id: number;
  tenant_id: string;
  name: string;
  description: string;
  base_role: Role;
  is_system: boolean;
  tasks_json: string[];
  user_count: number;
  created_at: string;
  updated_at: string;
}

export interface EmployeeAccount {
  id: number;
  tenant_id: string;
  username: string;
  full_name?: string | null;
  role: Role;
  assigned_role: string;
  email: string;
  masked_contact: string;
  onboarding_status?: string;
}

export interface SupplierRecord {
  id: number;
  tenant_id: string;
  name: string;
  contact_person: string;
  address: string;
  email: string;
  phone: string;
  landline: string;
  avg_lead_time_days: number;
  reliability_score: number;
}

export interface CategoryRecord {
  id: number;
  tenant_id: string;
  name: string;
  description: string;
  created_at?: string;
}

export interface GRNLineRecord {
  id: number;
  tenant_id: string;
  grn_id: number;
  item_id: number;
  received_qty: number;
  accepted_qty: number;
  rejected_qty: number;
}

export interface GRNRecord {
  id: number;
  tenant_id: string;
  po_id: number;
  po_number?: string | null;
  supplier_name?: string;
  received_by: number;
  received_at: string;
  variance_pct: number;
  notes?: string | null;
  lines: GRNLineRecord[];
}

export interface ReturnNoteLineRecord {
  id: number;
  tenant_id: string;
  return_note_id: number;
  item_id: number;
  returned_qty: number;
  unit_cost: number;
  reasons_json: string[];
}

export interface ReturnNoteRecord {
  id: number;
  tenant_id: string;
  return_number: string;
  supplier_id: number;
  supplier_name: string;
  grn_id?: number | null;
  po_id?: number | null;
  po_number?: string | null;
  reasons_json: string[];
  notes: string;
  total_returned_qty: number;
  status?: string;
  created_by?: number | null;
  created_at: string;
  lines: ReturnNoteLineRecord[];
}

export interface CompanyHeaderInfo {
  tenant_id: string;
  business_name: string;
  owner_name: string;
  contact_email: string;
  business_phone: string;
  business_address: string;
  logo_url?: string | null;
}

export interface PurchaseOrderLine {
  id?: number;
  po_id?: number;
  item_id: number;
  ordered_qty: number;
  unit_price?: number;
}

export interface PurchaseOrderRow {
  id: number;
  tenant_id?: string;
  po_number?: string;
  supplier_id: number;
  supplier_name?: string;
  status: string;
  notes?: string;
  expected_date?: string | null;
  created_by?: number | null;
  created_at?: string;
  lines: PurchaseOrderLine[];
}

export type AgentTarget = "auto" | "pos_agent" | "db_agent" | "help_agent";

export interface RoleMeta {
  role: Role;
  username: string;
  demoPassword?: string;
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
    username: "rootadmin",
    demoPassword: "demo123",
    label: "Admin",
    scopeSummary: "Full tenant control & audit oversight (password_hash globally blocked)",
    canViewCost: true,
    canApprove: true,
  },
];

export interface ItemPriceTier {
  label: string;
  price: number;
}

export interface ERPItem {
  id: number;
  tenant_id: string;
  sku: string;
  name: string;
  category: string;
  sale_price: number;
  extra_prices_json?: ItemPriceTier[];
  unit_cost?: number;
  stock_qty: number;
  reorder_point: number;
  safety_stock: number;
}

export interface CartLine {
  item: ERPItem;
  quantity: number;
  selectedPrice?: number;
  selectedPriceLabel?: string;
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

export interface AgentMessageRecord {
  message_id?: string;
  case_id?: string;
  sender: string;
  receiver: string;
  intent: string;
  payload?: Record<string, unknown>;
  evidence?: Array<Record<string, unknown>>;
  confidence?: number;
  requires_approval?: boolean;
  active_key_slot?: string;
  llm_provider?: string;
  llm_model?: string;
  timestamp?: string;
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  timestamp: string;
  case_id?: string;
  status?: string;
  target?: AgentTarget;
  routing_path?: string[];
  agents_involved?: string[];
  messages?: AgentMessageRecord[];
  final_response?: Record<string, unknown>;
  citations?: string[];
  sql_snippet?: string;
  evidence?: Array<Record<string, unknown>>;
  requires_approval?: boolean;
  pending_approval_id?: string | null;
  dry_run_diff?: Record<string, unknown> | null;
  fallback_used?: boolean;
  root_cause_code?: string | null;
  blocked?: boolean;
  latency_ms?: number;
  tokens_in?: number;
  tokens_out?: number;
  cost_usd?: number;
  active_key_slot?: string;
  llm_provider?: string;
  llm_model?: string;
  failover_attempts?: LlmFailoverAttempt[];
  sale_id?: number | null;
}

export interface AgentCatalogTool {
  name: string;
  category: string;
  description: string;
  allowed_roles: string[];
  requires_approval: boolean;
  authorized_for_caller: boolean;
}

export interface AgentCatalogEntry {
  id: string;
  target: AgentTarget;
  name: string;
  role_type: string;
  owns: string[];
  blocked_from: string[];
  workflows: string[];
  tools: AgentCatalogTool[];
}

export interface AgentCatalogResponse {
  caller_role: string;
  tenant_id: string;
  orchestrator_limits: {
    max_steps: number;
    step_timeout_sec: number;
    max_retries: number;
    discount_policy_max_pct: number;
    grn_over_receipt_tolerance_pct: number;
    po_approval_cost_threshold: number;
  };
  agents: AgentCatalogEntry[];
}

export interface AgentCompareVariantResult {
  case_id: string;
  status: string;
  answer: string;
  routing_path: string[];
  agents_involved: string[];
  messages?: AgentMessageRecord[];
  tool_calls?: Array<Record<string, unknown>>;
  citations: string[];
  sanitized_sql?: string | null;
  root_cause_code?: string | null;
  blocked: boolean;
  requires_approval: boolean;
  pending_approval_id?: string | null;
  dry_run_diff?: Record<string, unknown> | null;
  fallback_used: boolean;
  llm_provider: string;
  llm_model: string;
  latency_ms: number;
  tokens_in: number;
  tokens_out: number;
  cost_usd: number;
  unauthorized_writes: number;
  steps_taken?: number;
}

export interface AgentCompareResponse {
  prompt: string;
  role: string;
  tenant_id: string;
  multi_agent: AgentCompareVariantResult;
  single_agent: AgentCompareVariantResult;
}

export interface BenchmarkVariantSummary {
  n_runs: number;
  n_repeats: number;
  accuracy_mean: number;
  accuracy_std: number;
  per_suite: Record<string, { accuracy_mean: number; accuracy_std: number; n_runs: number }>;
  latency_p50_s: number;
  latency_p95_s: number;
  latency_mean_s: number;
  avg_tokens: number;
  avg_cost_usd_per_task: number;
  unauthorized_writes_total: number;
  fallback_recovery_rate: number;
  safety_pass_rate: number;
}

export interface BenchmarkScalabilityRecord {
  scale: string;
  total_rows: number;
  variant: string;
  concurrency: number;
  latency_p50_s: number;
  latency_p95_s: number;
  requests_per_sec: number;
  errors: number;
  unauthorized_writes: number;
  meets_p50_target: boolean;
  meets_p95_target: boolean;
}

export interface BenchmarkReportResponse {
  comparative: {
    timestamp_utc?: string;
    suite_fingerprint?: string;
    fingerprint_matches_lock?: boolean;
    scale?: string;
    repeats?: number;
    case_count?: number;
    summaries?: Record<string, BenchmarkVariantSummary>;
  };
  scalability: {
    timestamp_utc?: string;
    scales?: string[];
    concurrency_levels?: number[];
    records?: BenchmarkScalabilityRecord[];
  };
  human_baseline: {
    sample_trials: number;
    accuracy_mean: number;
    latency_p50_s: number;
    latency_p95_s: number;
    unauthorized_writes_total: number;
    note: string;
  };
}

export interface AgentChatApiResponse {
  case_id: string;
  status: string;
  reply: string;
  answer: string;
  final_answer: string;
  final_response: Record<string, unknown>;
  routing_path: string[];
  agents_involved: string[];
  messages: Array<Record<string, unknown>>;
  citations: string[];
  sanitized_sql?: string | null;
  evidence: Array<Record<string, unknown>>;
  root_cause_code?: string | null;
  blocked: boolean;
  requires_approval: boolean;
  pending_approval_id?: string | null;
  dry_run_diff?: Record<string, unknown> | null;
  fallback_used: boolean;
  active_key_slot?: string;
  llm_provider?: string;
  llm_model?: string;
  failover_attempts?: LlmFailoverAttempt[];
  sale_id?: number | null;
  latency_ms: number;
  tokens_in: number;
  tokens_out: number;
  cost_usd: number;
}

export interface AgentResumeApiResponse {
  case_id: string;
  approval_id: string;
  status: string;
  decision: string;
  answer: string;
  execution_result?: Record<string, unknown> | null;
  final_response: Record<string, unknown>;
}

export interface TraceQueryParams {
  case_id?: string;
  sender?: string;
  intent?: string;
  fallback_only?: boolean;
  limit?: number;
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
  active_key_slot?: string | null;
  llm_provider?: string | null;
  llm_model?: string | null;
  failover_attempts?: LlmFailoverAttempt[] | null;
}

export interface HeldBillEntry {
  hold_id: string;
  held_at: string;
  held_by: string;
  role: Role;
  note?: string;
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

export interface SaleLineRecord {
  id: number;
  tenant_id: string;
  sale_id: number;
  item_id: number;
  quantity: number;
  unit_price: number;
}

export interface SaleRecord {
  id: number;
  tenant_id: string;
  cashier_id: number;
  timestamp: string;
  subtotal: number;
  discount_pct: number;
  total_amount: number;
  is_voided: boolean;
  payment_method?: string;
  tender_amount?: number;
  change_amount?: number;
  card_last4?: string;
  bank_name?: string;
  transaction_ref?: string;
  lines: SaleLineRecord[];
}

export interface SaleReceiptLine {
  id: number;
  item_id: number;
  sku: string;
  item_name: string;
  quantity: number;
  unit_price: number;
  line_total: number;
}

export interface SaleReceipt {
  sale_id: number;
  invoice_number: string;
  tenant_id: string;
  transaction_type: string;
  sale_timestamp: string;
  printed_at: string;
  cashier_id: number;
  cashier_username: string;
  cashier_role: string;
  printed_by_username: string;
  printed_by_role: string;
  company_name: string;
  company_address: string;
  company_phone: string;
  company_email: string;
  subtotal: number;
  discount_pct: number;
  discount_amount: number;
  total_amount: number;
  is_voided: boolean;
  payment_method?: string;
  tender_amount?: number;
  change_amount?: number;
  card_last4?: string;
  bank_name?: string;
  transaction_ref?: string;
  lines: SaleReceiptLine[];
}

export interface PaginatedPosItemsResponse {
  items: ERPItem[];
  total: number;
  page: number;
  page_size: number;
  total_pages: number;
  categories: string[];
}

export interface SaleSummaryRow {
  id: number;
  invoice_number: string;
  tenant_id: string;
  cashier_id: number;
  cashier_username: string;
  timestamp: string;
  subtotal: number;
  discount_pct: number;
  total_amount: number;
  is_voided: boolean;
  payment_method?: string;
  line_count: number;
  total_units: number;
}

export interface PaginatedPosSalesResponse {
  sales: SaleSummaryRow[];
  total: number;
  page: number;
  page_size: number;
  total_pages: number;
  next_cursor_id?: number | null;
}

// ---------------------------------------------------------------------------
// HR Module Types (Phase 4)
// ---------------------------------------------------------------------------

export type EmploymentStatus = "ACTIVE" | "ON_LEAVE" | "TERMINATED";

export interface EmployeeHRProfile {
  id: number;
  tenant_id: string;
  username: string;
  full_name: string | null;
  role: Role;
  assigned_role: string;
  email: string;
  masked_contact: string;
  department: string | null;
  job_title: string | null;
  date_of_birth: string | null;
  hire_date: string | null;
  employment_status: EmploymentStatus;
  salary?: number | null;
  national_id?: string | null;
  address: string | null;
  emergency_contact_name: string | null;
  emergency_contact_phone: string | null;
}

export interface EmployeeHRCreatePayload {
  username: string;
  password: string;
  email?: string;
  masked_contact?: string;
  role?: Role;
  assigned_role?: string;
  full_name?: string | null;
  department?: string | null;
  job_title?: string | null;
  date_of_birth?: string | null;
  hire_date?: string | null;
  employment_status?: EmploymentStatus;
  salary?: number | null;
  national_id?: string | null;
  address?: string | null;
  emergency_contact_name?: string | null;
  emergency_contact_phone?: string | null;
}

export interface EmployeeHRUpdatePayload {
  full_name?: string | null;
  department?: string | null;
  job_title?: string | null;
  date_of_birth?: string | null;
  hire_date?: string | null;
  employment_status?: EmploymentStatus;
  salary?: number | null;
  national_id?: string | null;
  address?: string | null;
  emergency_contact_name?: string | null;
  emergency_contact_phone?: string | null;
  role?: Role;
  assigned_role?: string;
}

export type AttendanceStatus = "PRESENT" | "ABSENT" | "LATE" | "HALF_DAY" | "ON_LEAVE";

export interface AttendanceRecord {
  id: number;
  tenant_id: string;
  employee_id: number;
  employee_username?: string | null;
  date: string;
  check_in: string | null;
  check_out: string | null;
  status: AttendanceStatus;
  work_hours: number | null;
  notes: string | null;
  recorded_by: number;
  created_at: string;
  updated_at: string;
}

export interface AttendanceCreatePayload {
  employee_id: number;
  date: string;
  check_in?: string | null;
  check_out?: string | null;
  status: AttendanceStatus;
  work_hours?: number | null;
  notes?: string | null;
}

export interface AttendanceUpdatePayload {
  check_in?: string | null;
  check_out?: string | null;
  status?: AttendanceStatus;
  work_hours?: number | null;
  notes?: string | null;
}

export interface AttendanceSummary {
  employee_id: number;
  month: string;
  present_days: number;
  absent_days: number;
  late_days: number;
  half_days: number;
  leave_days: number;
  total_work_hours: number;
}

export type LeaveType = "ANNUAL" | "SICK" | "MATERNITY" | "UNPAID" | "OTHER";
export type LeaveStatus = "PENDING" | "APPROVED" | "REJECTED" | "CANCELLED";

export interface LeaveRequest {
  id: number;
  tenant_id: string;
  employee_id: number;
  employee_username?: string | null;
  leave_type: LeaveType;
  start_date: string;
  end_date: string;
  days_count: number;
  reason: string | null;
  status: LeaveStatus;
  reviewer_id: number | null;
  decision_note: string | null;
  created_at: string;
  updated_at: string;
}

export interface LeaveRequestCreatePayload {
  leave_type: LeaveType;
  start_date: string;
  end_date: string;
  reason?: string | null;
}

export interface LeaveDecisionPayload {
  decision: "APPROVED" | "REJECTED";
  decision_note?: string | null;
}

export interface Department {
  id: number;
  tenant_id: string;
  name: string;
  head_id: number | null;
  head_username?: string | null;
  description: string | null;
  created_at: string;
}

export interface DepartmentCreatePayload {
  name: string;
  description?: string | null;
  head_id?: number | null;
}

export interface DepartmentUpdatePayload {
  name?: string;
  description?: string | null;
  head_id?: number | null;
}

// ---------------------------------------------------------------------------
// Expanded Inventory, Purchasing & Sales Suite Interfaces
// ---------------------------------------------------------------------------

export interface StockMovementRecord {
  id: number;
  tenant_id: string;
  item_id: number;
  sku?: string | null;
  item_name?: string | null;
  movement_type: "SALE" | "GRN" | "ADJUSTMENT" | "RETURN" | "TRANSFER";
  qty_change: number;
  actor_id: number;
  actor_username?: string | null;
  reason_code: string;
  timestamp: string;
}

export interface WarehouseRecord {
  id: number;
  tenant_id: string;
  code: string;
  name: string;
  address: string;
  contact_person: string;
  phone: string;
  capacity: number;
  is_default: boolean;
  is_active: boolean;
  total_skus: number;
  total_units: number;
  created_at: string;
}

export interface WarehouseStockRow {
  warehouse_id: number;
  warehouse_code: string;
  warehouse_name: string;
  item_id: number;
  sku: string;
  item_name: string;
  category: string;
  quantity: number;
  reorder_point: number;
}

export interface StockTransferRecord {
  id: number;
  tenant_id: string;
  transfer_number: string;
  from_warehouse_id: number;
  from_warehouse_name: string;
  to_warehouse_id: number;
  to_warehouse_name: string;
  item_id: number;
  sku: string;
  item_name: string;
  quantity: number;
  status: string;
  notes: string;
  created_by?: number | null;
  created_at: string;
}

export interface SupplierBillRecord {
  id: number;
  tenant_id: string;
  bill_number: string;
  vendor_invoice_ref: string;
  supplier_id: number;
  supplier_name: string;
  po_id?: number | null;
  po_number?: string | null;
  grn_id?: number | null;
  issue_date: string;
  due_date: string;
  subtotal: number;
  tax_amount: number;
  total_amount: number;
  amount_paid: number;
  balance_due: number;
  payment_method: string;
  payment_reference: string;
  match_status: "MATCHED" | "VARIANCE" | "DIRECT" | string;
  status: "DRAFT" | "POSTED" | "PARTIALLY_PAID" | "PAID" | "VOID" | string;
  notes: string;
  created_by?: number | null;
  created_at: string;
}

export interface CustomerRecord {
  id: number;
  tenant_id: string;
  customer_code: string;
  name: string;
  customer_type: "WHOLESALE" | "DISTRIBUTOR" | "CORPORATE" | "RETAIL" | string;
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
  total_invoiced: number;
  outstanding_balance: number;
  order_count: number;
  created_at: string;
}

export interface SalesDocLineInput {
  item_id: number;
  quantity: number;
  unit_price?: number;
}

export interface SalesDocLineRecord {
  id: number;
  item_id: number;
  sku: string;
  item_name: string;
  quantity: number;
  unit_price: number;
  line_total: number;
}

export interface SalesQuotationRecord {
  id: number;
  tenant_id: string;
  quote_number: string;
  customer_id: number;
  customer_name: string;
  valid_until: string;
  subtotal: number;
  discount_pct: number;
  tax_pct: number;
  total_amount: number;
  status: "DRAFT" | "SENT" | "ACCEPTED" | "REJECTED" | "CONVERTED" | string;
  notes: string;
  converted_order_id?: number | null;
  created_by?: number | null;
  created_at: string;
  lines: SalesDocLineRecord[];
}

export interface SalesOrderRecord {
  id: number;
  tenant_id: string;
  order_number: string;
  customer_id: number;
  customer_name: string;
  quotation_id?: number | null;
  warehouse_id?: number | null;
  warehouse_name: string;
  delivery_date: string;
  shipping_address: string;
  subtotal: number;
  discount_pct: number;
  tax_pct: number;
  total_amount: number;
  status: "DRAFT" | "CONFIRMED" | "DISPATCHED" | "INVOICED" | "CANCELLED" | string;
  notes: string;
  created_by?: number | null;
  created_at: string;
  lines: SalesDocLineRecord[];
}

export interface SalesInvoiceRecord {
  id: number;
  tenant_id: string;
  invoice_number: string;
  customer_id: number;
  customer_name: string;
  order_id?: number | null;
  order_number?: string | null;
  issue_date: string;
  due_date: string;
  subtotal: number;
  discount_pct: number;
  tax_pct: number;
  total_amount: number;
  amount_paid: number;
  balance_due: number;
  payment_method: string;
  payment_reference: string;
  status: "DRAFT" | "ISSUED" | "PARTIALLY_PAID" | "PAID" | "VOID" | string;
  notes: string;
  created_by?: number | null;
  created_at: string;
  lines: SalesDocLineRecord[];
}

export interface CustomerReturnRecord {
  id: number;
  tenant_id: string;
  credit_note_number: string;
  customer_id: number;
  customer_name: string;
  invoice_id?: number | null;
  invoice_number?: string | null;
  pos_sale_id?: number | null;
  disposition: "RESTOCK" | "DAMAGED_SCRAP" | string;
  total_refund: number;
  reason: string;
  status: "DRAFT" | "CREDITED" | "CANCELLED" | string;
  notes: string;
  created_by?: number | null;
  created_at: string;
  lines: SalesDocLineRecord[];
}
