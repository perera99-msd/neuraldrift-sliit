"""Pydantic v2 contracts for inter-agent messaging, blackboard state, and ERP APIs."""

from datetime import date, datetime, timezone
from enum import Enum
from typing import Any, Dict, List, Optional
import uuid

from pydantic import BaseModel, ConfigDict, Field, field_validator

from .models import (
    AgentCaseStatus,
    ApprovalStatus,
    AttendanceStatus,
    EmployeeRole,
    EmploymentStatus,
    LeaveStatus,
    LeaveType,
    MovementType,
    PurchaseOrderStatus,
)


# ---------------------------------------------------------------------------
# Multi-Agent Blackboard & Message Protocol (Section 4.2)
# ---------------------------------------------------------------------------


class MessageIntent(str, Enum):
    """Canonical inter-agent message intent classifications."""

    EVENT = "event"
    QUERY = "query"
    ANSWER = "answer"
    PROPOSAL = "proposal"
    ESCALATION = "escalation"


class AgentMessage(BaseModel):
    """Strict Pydantic v2 contract for inter-agent messages."""

    message_id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    case_id: str
    sender: str  # "pos_agent" | "db_agent" | "help_agent" | "orchestrator"
    receiver: str
    intent: MessageIntent
    payload: Dict[str, Any] = Field(default_factory=dict)
    evidence: List[Dict[str, Any]] = Field(default_factory=list)
    confidence: float = Field(ge=0.0, le=1.0)
    requires_approval: bool = False
    active_key_slot: str = "none"
    llm_provider: str = "rule_fallback"
    llm_model: str = "deterministic-rules"
    failover_attempts: List[Dict[str, Any]] = Field(default_factory=list)
    timestamp: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))


class CaseState(BaseModel):
    """Shared blackboard state passed through the LangGraph orchestrator."""

    case_id: str
    tenant_id: str
    initiator_role: str
    messages: List[AgentMessage] = Field(default_factory=list)
    shared_context: Dict[str, Any] = Field(default_factory=dict)
    current_agent: str
    step_count: int = Field(default=0, ge=0)
    max_steps: int = Field(default=8, ge=1)
    status: str = "ACTIVE"
    requires_human: bool = False
    pending_approval_id: Optional[str] = None


# ---------------------------------------------------------------------------
# Employees & Authentication
# ---------------------------------------------------------------------------


class EmployeeBase(BaseModel):
    """Shared employee attributes excluding secrets."""

    tenant_id: str = "tenant_demo"
    username: str = Field(min_length=2, max_length=120)
    full_name: Optional[str] = Field(default=None, max_length=200)
    role: EmployeeRole = EmployeeRole.CASHIER
    assigned_role: str = ""
    email: str = ""
    masked_contact: str = ""


class EmployeeCreate(EmployeeBase):
    """Request payload for creating an employee account."""

    password: str = Field(min_length=6, max_length=128)


class EmployeeUpdate(BaseModel):
    """Request payload for updating an existing employee account."""

    username: Optional[str] = Field(default=None, min_length=2, max_length=120)
    full_name: Optional[str] = Field(default=None, max_length=200)
    email: Optional[str] = Field(default=None, max_length=200)
    masked_contact: Optional[str] = Field(default=None, max_length=120)
    password: Optional[str] = Field(default=None, min_length=6, max_length=128)
    assigned_role: Optional[str] = Field(default=None, max_length=64)


class EmployeeRoleAssign(BaseModel):
    """Payload to assign a system or custom role to an employee."""

    role_name: str = Field(min_length=1, max_length=64)


class EmployeeResponse(EmployeeBase):
    """Public employee representation returned by API endpoints."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    onboarding_status: str = "APPROVED"
    tenant_status: str = "ACTIVE"
    business_name: str = ""
    logo_url: Optional[str] = None


class RoleSeatQuota(BaseModel):
    """Live seat usage and plan cap for a single base RBAC role tier."""

    role: EmployeeRole
    used: int = 0
    max: Optional[int] = None
    remaining: Optional[int] = None
    unlimited: bool = False
    at_limit: bool = False


class TenantSeatQuotaSummary(BaseModel):
    """Aggregated role seat usage & Base Package limits for a tenant."""

    tenant_id: str
    plan_code: str = "core_full"
    unlimited: bool = False
    total_used: int = 0
    total_max: Optional[int] = None
    role_quotas: Dict[str, RoleSeatQuota] = Field(default_factory=dict)


class RbacUsersListResponse(BaseModel):
    """Employee list enriched with live tenant role seat quotas."""

    users: List[EmployeeResponse] = Field(default_factory=list)
    tenant_id: str
    plan_code: str = "core_full"
    unlimited: bool = False
    total_used: int = 0
    total_max: Optional[int] = None
    role_quotas: Dict[str, RoleSeatQuota] = Field(default_factory=dict)


class TaskCatalogItem(BaseModel):
    """Metadata describing an assignable RBAC task/action."""

    key: str
    label: str
    group: str
    description: str


class RoleCreate(BaseModel):
    """Payload to create a new custom RBAC role."""

    name: str = Field(min_length=2, max_length=64)
    description: str = Field(default="", max_length=255)
    base_role: EmployeeRole = EmployeeRole.CASHIER
    tasks: List[str] = Field(default_factory=list)


class RoleUpdate(BaseModel):
    """Payload to update a role's description or assigned tasks."""

    description: Optional[str] = Field(default=None, max_length=255)
    base_role: Optional[EmployeeRole] = None
    tasks: Optional[List[str]] = None


class RoleResponse(BaseModel):
    """Persisted RBAC role with assigned tasks and user count."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    tenant_id: str
    name: str
    description: str
    base_role: EmployeeRole
    is_system: bool
    tasks_json: List[str] = Field(default_factory=list)
    user_count: int = 0
    created_at: datetime
    updated_at: datetime


class LoginRequest(BaseModel):
    """Credentials payload for JWT authentication (supports username or email)."""

    tenant_id: Optional[str] = None



    username: str
    password: str


class LoginEmailDispatchStatus(BaseModel):
    """Sanitized status of the login notification email dispatched on sign-in."""

    status: str
    sent: bool = False
    recipient: str = ""
    subject: str = ""
    mode: str = "local_audit"
    message: str = ""


class TokenResponse(BaseModel):
    email: str = ""
    email_notification: Optional[LoginEmailDispatchStatus] = None
    access_token: str
    token_type: str = "bearer"
    role: EmployeeRole
    assigned_role: str = ""
    permissions: List[str] = Field(default_factory=list)
    tenant_id: str
    username: str
    full_name: Optional[str] = None
    onboarding_status: str = "APPROVED"
    tenant_status: str = "ACTIVE"
    business_name: str = ""
    logo_url: Optional[str] = None


class SaasPlanOut(BaseModel):
    """Public SaaS subscription tier metadata."""

    code: str
    name: str
    tagline: str
    price_label: str
    billing_period: str = "monthly"
    badge: str
    available: bool
    coming_soon: bool
    highlighted: bool = False
    features: List[str] = Field(default_factory=list)


class SaasTenantOut(BaseModel):
    """Sanitized SaaS workspace registration record with live seat utilization & billing state."""

    model_config = ConfigDict(from_attributes=True)

    id: str
    slug: str
    business_name: str
    owner_name: str
    contact_email: str
    business_phone: Optional[str] = None
    business_address: Optional[str] = None
    industry: Optional[str] = None
    logo_url: Optional[str] = None
    plan_code: str = "core_full"
    status: str = "PENDING_APPROVAL"
    decision_note: Optional[str] = None
    approved_at: Optional[datetime] = None
    approved_by: Optional[str] = None
    subscription_started_at: Optional[datetime] = None
    next_payment_due_at: Optional[datetime] = None
    last_payment_at: Optional[datetime] = None
    payment_method: str = "WHATSAPP_MANUAL"
    payment_status: str = "UNPAID"
    payment_proof_url: Optional[str] = None
    payment_reference: Optional[str] = None
    payment_history_json: List[Dict[str, Any]] = Field(default_factory=list)
    monthly_fee_lkr: float = 14900.0
    is_overdue: bool = False
    created_at: datetime
    seat_counts: Dict[str, int] = Field(default_factory=dict)
    seat_limits: Dict[str, Optional[int]] = Field(default_factory=dict)
    unlimited_seats: bool = False
    total_users: int = 0
    max_total_users: Optional[int] = None


class SaasTenantDetailOut(SaasTenantOut):
    """Detailed SaaS tenant record including sanitized tenant user accounts."""

    users: List[EmployeeResponse] = Field(default_factory=list)
    role_quotas: Dict[str, RoleSeatQuota] = Field(default_factory=dict)


class SaasRegistrationDecisionRequest(BaseModel):
    """Platform Admin lifecycle action payload (APPROVE / REJECT / DISABLE / SUSPEND / ENABLE / ACTIVATE)."""

    decision: str = Field(min_length=4, max_length=24)
    note: Optional[str] = Field(default=None, max_length=500)


class SaasTenantUpdateRequest(BaseModel):
    """Platform Admin manual edit & lifecycle/payment override for a customer tenant."""

    business_name: Optional[str] = Field(default=None, min_length=1, max_length=200)
    owner_name: Optional[str] = Field(default=None, min_length=1, max_length=160)
    contact_email: Optional[str] = Field(default=None, max_length=200)
    business_phone: Optional[str] = Field(default=None, max_length=64)
    business_address: Optional[str] = Field(default=None, max_length=255)
    industry: Optional[str] = Field(default=None, max_length=120)
    plan_code: Optional[str] = Field(default=None, max_length=64)
    status: Optional[str] = Field(default=None, max_length=32)
    payment_status: Optional[str] = Field(default=None, max_length=32)
    payment_method: Optional[str] = Field(default=None, max_length=32)
    payment_reference: Optional[str] = Field(default=None, max_length=120)
    decision_note: Optional[str] = Field(default=None, max_length=500)
    next_payment_due_at: Optional[datetime] = None


class SaasPaymentApproveRequest(BaseModel):
    """Platform Admin payment verification payload after checking WhatsApp deposit."""

    note: Optional[str] = Field(default=None, max_length=500)
    extend_months: int = Field(default=1, ge=1, le=12)
    amount_lkr: Optional[float] = Field(default=None, gt=0)


class SaasPayHereCheckoutResponse(BaseModel):
    """PayHere card payment readiness & signed payload response."""

    enabled: bool = False
    sandbox: bool = True
    coming_soon: bool = True
    message: str
    checkout_url: str = ""
    payload: Dict[str, Any] = Field(default_factory=dict)


class SaasRegisterResponse(TokenResponse):
    """Response returned upon self-service SaaS business registration."""

    tenant: SaasTenantOut


# ---------------------------------------------------------------------------
# Suppliers
# ---------------------------------------------------------------------------


class SupplierBase(BaseModel):
    """Shared supplier metadata fields."""

    tenant_id: str = "tenant_demo"
    name: str = Field(min_length=1, max_length=200)
    avg_lead_time_days: float = Field(default=3.0, ge=0.0)
    reliability_score: float = Field(default=0.95, ge=0.0, le=1.0)


class SupplierCreate(SupplierBase):
    """Payload to register a new supplier."""


class SupplierUpdate(BaseModel):
    """Partial update fields for an existing supplier."""

    name: Optional[str] = Field(default=None, min_length=1, max_length=200)
    avg_lead_time_days: Optional[float] = Field(default=None, ge=0.0)
    reliability_score: Optional[float] = Field(default=None, ge=0.0, le=1.0)


class SupplierResponse(SupplierBase):
    """Supplier record returned by API endpoints."""

    model_config = ConfigDict(from_attributes=True)

    id: int


# ---------------------------------------------------------------------------
# Items
# ---------------------------------------------------------------------------


class ItemPriceTier(BaseModel):
    """Named alternate selling price tier for an item (e.g., Wholesale, VIP)."""

    label: str = Field(min_length=1, max_length=60)
    price: float = Field(ge=0.0)


class ItemBase(BaseModel):
    """Shared inventory item attributes."""

    tenant_id: str = "tenant_demo"
    sku: str = Field(min_length=1, max_length=64)
    name: str = Field(min_length=1, max_length=200)
    category: str = Field(min_length=1, max_length=120)
    unit_cost: float = Field(ge=0.0)
    sale_price: float = Field(ge=0.0)
    extra_prices_json: List[ItemPriceTier] = Field(default_factory=list)
    stock_qty: int = Field(default=0, ge=0)
    reorder_point: int = Field(default=10, ge=0)
    safety_stock: int = Field(default=5, ge=0)


class ItemCreate(ItemBase):
    """Payload to create a new inventory SKU."""


class ItemUpdate(BaseModel):
    """Partial update fields for an inventory item."""

    sku: Optional[str] = Field(default=None, min_length=1, max_length=64)
    name: Optional[str] = Field(default=None, min_length=1, max_length=200)
    category: Optional[str] = Field(default=None, min_length=1, max_length=120)
    unit_cost: Optional[float] = Field(default=None, ge=0.0)
    sale_price: Optional[float] = Field(default=None, ge=0.0)
    extra_prices_json: Optional[List[ItemPriceTier]] = None
    stock_qty: Optional[int] = Field(default=None, ge=0)
    reorder_point: Optional[int] = Field(default=None, ge=0)
    safety_stock: Optional[int] = Field(default=None, ge=0)


class ItemResponse(ItemBase):
    """Full inventory item response including unit_cost for privileged roles."""

    model_config = ConfigDict(from_attributes=True)

    id: int


class ItemCashierResponse(BaseModel):
    """RBAC-filtered item response omitting `unit_cost` for Cashiers."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    tenant_id: str
    sku: str
    name: str
    category: str
    sale_price: float
    extra_prices_json: List[ItemPriceTier] = Field(default_factory=list)
    stock_qty: int
    reorder_point: int
    safety_stock: int


# ---------------------------------------------------------------------------
# Purchase Orders
# ---------------------------------------------------------------------------


class SupplierCreate(BaseModel):
    """Create a new supplier with full contact details."""

    name: str = Field(min_length=1, max_length=200)
    contact_person: str = Field(default="", max_length=160)
    address: str = Field(default="", max_length=255)
    email: str = Field(default="", max_length=200)
    phone: str = Field(default="", max_length=64)
    landline: str = Field(default="", max_length=64)
    avg_lead_time_days: float = Field(default=3.0, ge=0.0)
    reliability_score: float = Field(default=0.95, ge=0.0, le=1.0)


class SupplierUpdate(BaseModel):
    """Update an existing supplier's contact details."""

    name: Optional[str] = Field(default=None, min_length=1, max_length=200)
    contact_person: Optional[str] = Field(default=None, max_length=160)
    address: Optional[str] = Field(default=None, max_length=255)
    email: Optional[str] = Field(default=None, max_length=200)
    phone: Optional[str] = Field(default=None, max_length=64)
    landline: Optional[str] = Field(default=None, max_length=64)
    avg_lead_time_days: Optional[float] = Field(default=None, ge=0.0)
    reliability_score: Optional[float] = Field(default=None, ge=0.0, le=1.0)


class SupplierOut(BaseModel):
    """Supplier summary for PO creation and management."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    tenant_id: str
    name: str
    contact_person: str = ""
    address: str = ""
    email: str = ""
    phone: str = ""
    landline: str = ""
    avg_lead_time_days: float = 3.0
    reliability_score: float = 0.95


class CategoryCreate(BaseModel):
    """Create a new item category."""

    name: str = Field(min_length=1, max_length=120)
    description: str = Field(default="", max_length=255)


class CategoryUpdate(BaseModel):
    """Update an existing item category."""

    name: Optional[str] = Field(default=None, min_length=1, max_length=120)
    description: Optional[str] = Field(default=None, max_length=255)


class CategoryOut(BaseModel):
    """Persisted item category."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    tenant_id: str
    name: str
    description: str = ""
    created_at: datetime


class CompanyHeaderInfo(BaseModel):
    """Logged-in company / tenant branding for A4 PO print documents."""

    tenant_id: str
    business_name: str
    owner_name: str = ""
    contact_email: str = ""
    business_phone: str = ""
    business_address: str = ""
    logo_url: Optional[str] = None


class POLineCreate(BaseModel):
    """Line item payload when creating/updating a purchase order (existing or new item)."""

    item_id: Optional[int] = None
    ordered_qty: int = Field(gt=0)
    unit_price: float = Field(ge=0.0)
    new_item_sku: Optional[str] = None
    new_item_name: Optional[str] = None
    new_item_category: Optional[str] = None
    new_item_sale_price: Optional[float] = Field(default=None, ge=0.0)


class POLineResponse(BaseModel):
    """Persisted purchase order line item."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    tenant_id: str
    po_id: int
    item_id: int
    ordered_qty: int
    unit_price: float = Field(ge=0.0)


class PODraftBackupPayload(BaseModel):
    """Payload for 30-second auto-backup of an unsaved PO form draft."""

    editing_po_id: Optional[int] = None
    po_number_preview: str = ""
    supplier_id: Optional[int] = None
    expected_date: Optional[str] = None
    notes: str = ""
    lines: List[dict] = Field(default_factory=list)


class PODraftBackupResponse(PODraftBackupPayload):
    """Persisted PO draft backup returned to restore an interrupted session."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    tenant_id: str
    employee_id: int
    updated_at: datetime


class PurchaseOrderCreate(BaseModel):
    """Request payload for creating a purchase order with lines."""

    tenant_id: str = "tenant_demo"
    supplier_id: int
    status: PurchaseOrderStatus = PurchaseOrderStatus.DRAFT
    po_number: Optional[str] = None
    notes: str = ""
    expected_date: Optional[str] = None
    lines: List[POLineCreate] = Field(min_length=1)


class PurchaseOrderUpdate(BaseModel):
    """Request payload for editing an existing purchase order."""

    supplier_id: Optional[int] = None
    status: Optional[PurchaseOrderStatus] = None
    notes: Optional[str] = None
    expected_date: Optional[str] = None
    lines: Optional[List[POLineCreate]] = None


class PurchaseOrderStatusUpdate(BaseModel):
    """Status transition payload for a purchase order."""

    status: PurchaseOrderStatus


class PurchaseOrderResponse(BaseModel):
    """Purchase order response with nested line items."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    tenant_id: str
    po_number: Optional[str] = None
    supplier_id: int
    supplier_name: str = ""
    status: PurchaseOrderStatus
    notes: str = ""
    expected_date: Optional[str] = None
    created_by: Optional[int] = None
    created_at: datetime
    lines: List[POLineResponse] = Field(default_factory=list)


# ---------------------------------------------------------------------------
# Goods Received Notes (GRNs)
# ---------------------------------------------------------------------------


class GRNLineCreate(BaseModel):
    """Line item payload when logging a Goods Received Note."""

    item_id: int
    received_qty: int = Field(ge=0)
    accepted_qty: Optional[int] = Field(default=None, ge=0)
    rejected_qty: int = Field(default=0, ge=0)
    sale_price: Optional[float] = Field(default=None, ge=0.0)
    extra_prices_json: Optional[List[ItemPriceTier]] = None


class GRNLineResponse(BaseModel):
    """Persisted GRN line item."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    tenant_id: str
    grn_id: int
    item_id: int
    received_qty: int
    accepted_qty: int
    rejected_qty: int


class GRNCreate(BaseModel):
    """Request payload to record a warehouse Goods Received Note."""

    tenant_id: str = "tenant_demo"
    po_id: int
    received_by: Optional[int] = None
    notes: Optional[str] = None
    lines: List[GRNLineCreate] = Field(min_length=1)


class QuickGRNLineCreate(BaseModel):
    """Line item for manual/quick GRN (supports existing or brand-new items)."""

    item_id: Optional[int] = None
    received_qty: int = Field(gt=0)
    rejected_qty: int = Field(default=0, ge=0)
    unit_price: float = Field(default=0.0, ge=0.0)
    sale_price: Optional[float] = Field(default=None, ge=0.0)
    extra_prices_json: Optional[List[ItemPriceTier]] = None
    new_item_sku: Optional[str] = None
    new_item_name: Optional[str] = None
    new_item_category: Optional[str] = None


class QuickGRNCreate(BaseModel):
    """Manual/Quick GRN without a pre-existing PO (auto-generates linked PO + GRN)."""

    supplier_id: int
    notes: Optional[str] = None
    lines: List[QuickGRNLineCreate] = Field(min_length=1)


class GRNResponse(BaseModel):
    """Goods Received Note response with calculated variance and lines."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    tenant_id: str
    po_id: int
    po_number: Optional[str] = None
    supplier_name: str = ""
    received_by: int
    received_at: datetime
    variance_pct: float
    notes: Optional[str] = None
    lines: List[GRNLineResponse] = Field(default_factory=list)


class ReturnNoteLineCreate(BaseModel):
    """Line item for a Quality Check Failure & Return Note."""

    item_id: int
    returned_qty: int = Field(gt=0)
    reasons: List[str] = Field(default_factory=list)


class ReturnNoteCreate(BaseModel):
    """Create a supplier-wise Quality Check Return Note, reducing stock and updating GRN."""

    supplier_id: int
    grn_id: Optional[int] = None
    reasons: List[str] = Field(default_factory=list)
    notes: str = ""
    lines: List[ReturnNoteLineCreate] = Field(min_length=1)


class ReturnNoteLineResponse(BaseModel):
    """Persisted Return Note line item."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    tenant_id: str
    return_note_id: int
    item_id: int
    returned_qty: int
    unit_cost: float
    reasons_json: List[str] = Field(default_factory=list)


class ReturnNoteResponse(BaseModel):
    """Persisted supplier-wise Return Note with line items."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    tenant_id: str
    return_number: str
    supplier_id: int
    supplier_name: str = ""
    grn_id: Optional[int] = None
    po_id: Optional[int] = None
    po_number: Optional[str] = None
    reasons_json: List[str] = Field(default_factory=list)
    notes: str = ""
    total_returned_qty: int
    status: str = "PENDING_CREDIT"
    created_by: Optional[int] = None
    created_at: datetime
    lines: List[ReturnNoteLineResponse] = Field(default_factory=list)


# ---------------------------------------------------------------------------
# Stock Movements
# ---------------------------------------------------------------------------


class StockMovementCreate(BaseModel):
    """Request payload to record an inventory movement."""

    tenant_id: str = "tenant_demo"
    item_id: int
    movement_type: MovementType
    qty_change: int
    actor_id: int
    reason_code: str = Field(min_length=1, max_length=120)


class StockMovementResponse(StockMovementCreate):
    """Persisted stock movement ledger entry."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    timestamp: datetime
    sku: Optional[str] = None
    item_name: Optional[str] = None
    actor_username: Optional[str] = None


# ---------------------------------------------------------------------------
# Sales (POS)
# ---------------------------------------------------------------------------


class SaleLineCreate(BaseModel):
    """Line item payload within a POS checkout request."""

    item_id: int
    quantity: int = Field(gt=0)
    unit_price: Optional[float] = Field(default=None, ge=0.0)


class SaleLineResponse(BaseModel):
    """Persisted POS sale line item."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    tenant_id: str
    sale_id: int
    item_id: int
    quantity: int
    unit_price: float


class SaleCreate(BaseModel):
    """Request payload for executing a POS sale with full payment details."""

    tenant_id: str = "tenant_demo"
    cashier_id: Optional[int] = None
    discount_pct: float = Field(default=0.0, ge=0.0, le=100.0)
    lines: List[SaleLineCreate] = Field(min_length=1)
    # Payment method: CASH | CARD | MOBILE | OTHER
    payment_method: str = Field(default="CASH", max_length=16)
    tender_amount: float = Field(default=0.0, ge=0.0)
    card_last4: str = Field(default="", max_length=4)
    bank_name: str = Field(default="", max_length=120)
    transaction_ref: str = Field(default="", max_length=64)


class SaleResponse(BaseModel):
    """Persisted POS sale summary with nested lines."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    tenant_id: str
    cashier_id: int
    timestamp: datetime
    subtotal: float
    discount_pct: float
    total_amount: float
    is_voided: bool
    payment_method: str = "CASH"
    tender_amount: float = 0.0
    change_amount: float = 0.0
    card_last4: str = ""
    bank_name: str = ""
    transaction_ref: str = ""
    lines: List[SaleLineResponse] = Field(default_factory=list)


class SaleReceiptLineResponse(BaseModel):
    """Enriched sale line item for DB-backed X-Printer thermal bill rendering."""

    id: int
    item_id: int
    sku: str
    item_name: str
    quantity: int
    unit_price: float
    line_total: float


class SaleReceiptResponse(BaseModel):
    """Complete DB-backed thermal receipt / invoice payload for X-Printer printing."""

    sale_id: int
    invoice_number: str
    tenant_id: str
    transaction_type: str
    sale_timestamp: datetime
    printed_at: datetime
    cashier_id: int
    cashier_username: str
    cashier_role: str
    printed_by_username: str
    printed_by_role: str
    company_name: str
    company_address: str
    company_phone: str
    company_email: str
    subtotal: float
    discount_pct: float
    discount_amount: float
    total_amount: float
    is_voided: bool
    payment_method: str = "CASH"
    tender_amount: float = 0.0
    change_amount: float = 0.0
    card_last4: str = ""
    bank_name: str = ""
    transaction_ref: str = ""
    lines: List[SaleReceiptLineResponse] = Field(default_factory=list)


class PaginatedPosItemsResponse(BaseModel):
    """Server-side paginated POS item catalog for 10,000+ SKU scale."""

    items: List[ItemResponse | ItemCashierResponse] = Field(default_factory=list)
    total: int
    page: int
    page_size: int
    total_pages: int
    categories: List[str] = Field(default_factory=list)


class SaleSummaryRow(BaseModel):
    """Lightweight sale summary row for 100,000+ Saved DB Sales pagination."""

    id: int
    invoice_number: str
    tenant_id: str
    cashier_id: int
    cashier_username: str
    timestamp: datetime
    subtotal: float
    discount_pct: float
    total_amount: float
    is_voided: bool
    payment_method: str = "CASH"
    line_count: int
    total_units: int


class PaginatedPosSalesResponse(BaseModel):
    """Server-side paginated & searchable DB sales list for 100,000+ bill scale."""

    sales: List[SaleSummaryRow] = Field(default_factory=list)
    total: int
    page: int
    page_size: int
    total_pages: int
    next_cursor_id: Optional[int] = None


# ---------------------------------------------------------------------------
# Agent Cases & Human Approvals
# ---------------------------------------------------------------------------


class AgentCaseCreate(BaseModel):
    """Request payload for creating an orchestrated agent case."""

    tenant_id: str = "tenant_demo"
    initiator_role: str
    blackboard_json: Dict[str, Any] = Field(default_factory=dict)


class AgentCaseResponse(BaseModel):
    """Persisted agent case record."""

    model_config = ConfigDict(from_attributes=True)

    case_id: str
    tenant_id: str
    status: AgentCaseStatus
    initiator_role: str
    blackboard_json: Dict[str, Any]
    created_at: datetime


class ApprovalCreate(BaseModel):
    """Request payload for queuing a dry-run write approval."""

    tenant_id: str = "tenant_demo"
    case_id: str
    action_type: str = Field(min_length=1, max_length=120)
    dry_run_diff_json: Dict[str, Any] = Field(default_factory=dict)
    evidence_json: Dict[str, Any] = Field(default_factory=dict)


class ApprovalDecisionRequest(BaseModel):
    """Human reviewer decision payload to approve or reject a queued action."""

    decision: ApprovalStatus
    decision_note: Optional[str] = None


class ApprovalResponse(BaseModel):
    """Human approval queue item returned by API endpoints."""

    model_config = ConfigDict(from_attributes=True)

    approval_id: str
    tenant_id: str
    case_id: str
    action_type: str
    dry_run_diff_json: Dict[str, Any]
    evidence_json: Dict[str, Any]
    status: ApprovalStatus
    reviewer_id: Optional[int] = None
    decision_note: Optional[str] = None
    created_at: datetime


# ---------------------------------------------------------------------------
# Day 2 Router Helpers & RBAC-Scoped Responses
# ---------------------------------------------------------------------------


class LowStockAlert(BaseModel):
    """Event emitted when a POS sale drops an item to or below its reorder point."""

    event: str = "low_stock"
    item_id: int
    sku: str
    name: str
    stock_qty: int
    reorder_point: int
    safety_stock: int


class POSSaleResponse(SaleResponse):
    """POS checkout response including any triggered low-stock alerts (Workflow W1)."""

    low_stock_alerts: List[LowStockAlert] = Field(default_factory=list)


class POLineStorekeeperResponse(BaseModel):
    """RBAC-filtered PO line omitting `unit_price` for Storekeepers."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    tenant_id: str
    po_id: int
    item_id: int
    ordered_qty: int


class PurchaseOrderStorekeeperResponse(BaseModel):
    """RBAC-filtered PO response omitting supplier pricing for Storekeepers."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    tenant_id: str
    po_number: Optional[str] = None
    supplier_id: int
    supplier_name: str = ""
    status: PurchaseOrderStatus
    notes: str = ""
    expected_date: Optional[str] = None
    created_by: Optional[int] = None
    created_at: datetime
    lines: List[POLineStorekeeperResponse] = Field(default_factory=list)


class StockAdjustmentCreate(BaseModel):
    """Request payload for Manager/Admin stock adjustments."""

    sku: Optional[str] = None
    item_id: Optional[int] = None
    qty_change: int
    reason_code: str = Field(min_length=1, max_length=120)


# ===========================================================================
# HR Module Schemas (Phase 2)
# ===========================================================================


class EmployeeHRBase(BaseModel):
    """Shared HR profile fields for create/update payloads."""

    full_name: Optional[str] = Field(default=None, max_length=200)
    department: Optional[str] = Field(default=None, max_length=120)
    job_title: Optional[str] = Field(default=None, max_length=120)
    date_of_birth: Optional[date] = None
    hire_date: Optional[date] = None
    employment_status: Optional[EmploymentStatus] = EmploymentStatus.ACTIVE
    # Sensitive — only written/read by Admin (enforced in router)
    salary: Optional[float] = Field(default=None, ge=0.0)
    national_id: Optional[str] = Field(default=None, max_length=64)
    address: Optional[str] = None
    emergency_contact_name: Optional[str] = Field(default=None, max_length=200)
    emergency_contact_phone: Optional[str] = Field(default=None, max_length=64)


class EmployeeHRCreate(EmployeeHRBase):
    """Payload for creating a new employee account with an HR profile."""

    username: str = Field(min_length=2, max_length=120)
    password: str = Field(min_length=6, max_length=128)
    email: str = Field(default="", max_length=200)
    masked_contact: str = Field(default="", max_length=120)
    role: EmployeeRole = EmployeeRole.CASHIER
    assigned_role: str = Field(default="", max_length=64)


class EmployeeHRUpdate(EmployeeHRBase):
    """Partial update payload for an employee HR profile — all fields optional."""

    employment_status: Optional[EmploymentStatus] = None
    role: Optional[EmployeeRole] = None
    assigned_role: Optional[str] = Field(default=None, max_length=64)


class EmployeeHRResponse(EmployeeHRBase):
    """Full HR profile response, sensitive fields conditionally populated by RBAC."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    tenant_id: str
    username: str
    email: str
    masked_contact: str
    role: EmployeeRole
    assigned_role: str


# ---------------------------------------------------------------------------
# Attendance
# ---------------------------------------------------------------------------


class AttendanceCreate(BaseModel):
    """Payload to record a new daily attendance entry."""

    employee_id: int
    date: date
    check_in: Optional[datetime] = None
    check_out: Optional[datetime] = None
    status: AttendanceStatus = AttendanceStatus.PRESENT
    work_hours: Optional[float] = Field(default=None, ge=0.0)
    notes: Optional[str] = None


class AttendanceUpdate(BaseModel):
    """Partial update payload for an attendance record — all fields optional."""

    check_in: Optional[datetime] = None
    check_out: Optional[datetime] = None
    status: Optional[AttendanceStatus] = None
    work_hours: Optional[float] = Field(default=None, ge=0.0)
    notes: Optional[str] = None


class AttendanceResponse(BaseModel):
    """Persisted attendance record returned by API endpoints."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    tenant_id: str
    employee_id: int
    employee_username: Optional[str] = None
    date: date
    check_in: Optional[datetime] = None
    check_out: Optional[datetime] = None
    status: AttendanceStatus
    work_hours: Optional[float] = None
    notes: Optional[str] = None
    recorded_by: int
    created_at: datetime
    updated_at: datetime


class AttendanceSummaryResponse(BaseModel):
    """Monthly attendance summary per employee."""

    employee_id: int
    month: str  # "YYYY-MM"
    present_days: int = 0
    absent_days: int = 0
    late_days: int = 0
    half_days: int = 0
    leave_days: int = 0
    total_work_hours: float = 0.0


# ---------------------------------------------------------------------------
# Leave Requests
# ---------------------------------------------------------------------------


class LeaveRequestCreate(BaseModel):
    """Payload to submit a new leave request."""

    leave_type: LeaveType = LeaveType.ANNUAL
    start_date: date
    end_date: date
    reason: Optional[str] = Field(default=None, max_length=1000)


class LeaveDecision(BaseModel):
    """Manager/Admin decision payload for a pending leave request."""

    decision: str = Field(description="APPROVED or REJECTED")
    decision_note: Optional[str] = Field(default=None, max_length=500)

    @field_validator("decision")
    @classmethod
    def validate_decision(cls, v: str) -> str:
        allowed = {"APPROVED", "REJECTED"}
        if v.upper() not in allowed:
            raise ValueError(f"decision must be one of {allowed}")
        return v.upper()


class LeaveRequestResponse(BaseModel):
    """Persisted leave request returned by API endpoints."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    tenant_id: str
    employee_id: int
    employee_username: Optional[str] = None
    leave_type: LeaveType
    start_date: date
    end_date: date
    days_count: float
    reason: Optional[str] = None
    status: LeaveStatus
    reviewer_id: Optional[int] = None
    decision_note: Optional[str] = None
    created_at: datetime
    updated_at: datetime


# ---------------------------------------------------------------------------
# Departments
# ---------------------------------------------------------------------------


class DepartmentCreate(BaseModel):
    """Payload to create a new department."""

    name: str = Field(min_length=1, max_length=120)
    description: Optional[str] = Field(default=None, max_length=500)
    head_id: Optional[int] = None


class DepartmentUpdate(BaseModel):
    """Partial update payload for a department — all fields optional."""

    name: Optional[str] = Field(default=None, min_length=1, max_length=120)
    description: Optional[str] = Field(default=None, max_length=500)
    head_id: Optional[int] = None


class DepartmentResponse(BaseModel):
    """Persisted department record returned by API endpoints."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    tenant_id: str
    name: str
    description: Optional[str] = None
    head_id: Optional[int] = None
    head_username: Optional[str] = None
    created_at: datetime


# ---------------------------------------------------------------------------
# Warehouses & Stock Transfers (Inventory Suite)
# ---------------------------------------------------------------------------


class WarehouseCreate(BaseModel):
    code: str = Field(min_length=2, max_length=48)
    name: str = Field(min_length=2, max_length=160)
    address: str = Field(default="", max_length=255)
    contact_person: str = Field(default="", max_length=160)
    phone: str = Field(default="", max_length=64)
    capacity: int = Field(default=5000, ge=0)
    is_default: bool = False
    is_active: bool = True


class WarehouseUpdate(BaseModel):
    code: Optional[str] = Field(default=None, min_length=2, max_length=48)
    name: Optional[str] = Field(default=None, min_length=2, max_length=160)
    address: Optional[str] = Field(default=None, max_length=255)
    contact_person: Optional[str] = Field(default=None, max_length=160)
    phone: Optional[str] = Field(default=None, max_length=64)
    capacity: Optional[int] = Field(default=None, ge=0)
    is_default: Optional[bool] = None
    is_active: Optional[bool] = None


class WarehouseResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    tenant_id: str
    code: str
    name: str
    address: str = ""
    contact_person: str = ""
    phone: str = ""
    capacity: int = 5000
    is_default: bool = False
    is_active: bool = True
    total_skus: int = 0
    total_units: int = 0
    created_at: datetime


class WarehouseStockRow(BaseModel):
    warehouse_id: int
    warehouse_code: str
    warehouse_name: str
    item_id: int
    sku: str
    item_name: str
    category: str
    quantity: int
    reorder_point: int


class StockTransferCreate(BaseModel):
    from_warehouse_id: int
    to_warehouse_id: int
    item_id: int
    quantity: int = Field(gt=0)
    notes: str = Field(default="", max_length=500)


class StockTransferResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    tenant_id: str
    transfer_number: str
    from_warehouse_id: int
    from_warehouse_name: str = ""
    to_warehouse_id: int
    to_warehouse_name: str = ""
    item_id: int
    sku: str = ""
    item_name: str = ""
    quantity: int
    status: str
    notes: str = ""
    created_by: Optional[int] = None
    created_at: datetime


# ---------------------------------------------------------------------------
# Supplier Bills & Return Note Updates (Purchasing Suite)
# ---------------------------------------------------------------------------


class ReturnNoteStatusUpdate(BaseModel):
    status: str = Field(min_length=2, max_length=32)
    notes: Optional[str] = Field(default=None, max_length=1000)


class SupplierBillCreate(BaseModel):
    supplier_id: int
    po_id: Optional[int] = None
    grn_id: Optional[int] = None
    vendor_invoice_ref: str = Field(default="", max_length=80)
    issue_date: str = Field(default="", max_length=32)
    due_date: str = Field(default="", max_length=32)
    subtotal: float = Field(ge=0.0)
    tax_amount: float = Field(default=0.0, ge=0.0)
    notes: str = Field(default="", max_length=1000)
    status: str = "POSTED"


class SupplierBillUpdate(BaseModel):
    vendor_invoice_ref: Optional[str] = Field(default=None, max_length=80)
    issue_date: Optional[str] = Field(default=None, max_length=32)
    due_date: Optional[str] = Field(default=None, max_length=32)
    subtotal: Optional[float] = Field(default=None, ge=0.0)
    tax_amount: Optional[float] = Field(default=None, ge=0.0)
    status: Optional[str] = Field(default=None, max_length=32)
    notes: Optional[str] = Field(default=None, max_length=1000)


class SupplierBillPaymentPayload(BaseModel):
    amount: float = Field(gt=0.0)
    payment_method: str = Field(default="BANK_TRANSFER", max_length=32)
    payment_reference: str = Field(default="", max_length=80)


class SupplierBillResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    tenant_id: str
    bill_number: str
    vendor_invoice_ref: str = ""
    supplier_id: int
    supplier_name: str = ""
    po_id: Optional[int] = None
    po_number: Optional[str] = None
    grn_id: Optional[int] = None
    issue_date: str = ""
    due_date: str = ""
    subtotal: float
    tax_amount: float
    total_amount: float
    amount_paid: float
    balance_due: float = 0.0
    payment_method: str = "BANK_TRANSFER"
    payment_reference: str = ""
    match_status: str = "DIRECT"
    status: str = "POSTED"
    notes: str = ""
    created_by: Optional[int] = None
    created_at: datetime


# ---------------------------------------------------------------------------
# Sales Module (Order-to-Cash: Customers, Quotations, Orders, Invoices, Returns)
# ---------------------------------------------------------------------------


class CustomerCreate(BaseModel):
    customer_code: Optional[str] = Field(default=None, max_length=48)
    name: str = Field(min_length=2, max_length=200)
    customer_type: str = Field(default="WHOLESALE", max_length=32)
    contact_person: str = Field(default="", max_length=160)
    email: str = Field(default="", max_length=200)
    phone: str = Field(default="", max_length=64)
    address: str = Field(default="", max_length=255)
    tax_id: str = Field(default="", max_length=64)
    price_tier: str = Field(default="", max_length=64)
    credit_limit: float = Field(default=100000.0, ge=0.0)
    payment_terms_days: int = Field(default=30, ge=0)
    is_active: bool = True
    notes: str = Field(default="", max_length=1000)


class CustomerUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=2, max_length=200)
    customer_type: Optional[str] = Field(default=None, max_length=32)
    contact_person: Optional[str] = Field(default=None, max_length=160)
    email: Optional[str] = Field(default=None, max_length=200)
    phone: Optional[str] = Field(default=None, max_length=64)
    address: Optional[str] = Field(default=None, max_length=255)
    tax_id: Optional[str] = Field(default=None, max_length=64)
    price_tier: Optional[str] = Field(default=None, max_length=64)
    credit_limit: Optional[float] = Field(default=None, ge=0.0)
    payment_terms_days: Optional[int] = Field(default=None, ge=0)
    is_active: Optional[bool] = None
    notes: Optional[str] = Field(default=None, max_length=1000)


class CustomerResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    tenant_id: str
    customer_code: str
    name: str
    customer_type: str
    contact_person: str = ""
    email: str = ""
    phone: str = ""
    address: str = ""
    tax_id: str = ""
    price_tier: str = ""
    credit_limit: float = 100000.0
    payment_terms_days: int = 30
    is_active: bool = True
    notes: str = ""
    total_invoiced: float = 0.0
    outstanding_balance: float = 0.0
    order_count: int = 0
    created_at: datetime


class SalesDocLineInput(BaseModel):
    item_id: int
    quantity: int = Field(gt=0)
    unit_price: Optional[float] = Field(default=None, ge=0.0)


class SalesDocLineResponse(BaseModel):
    id: int
    item_id: int
    sku: str = ""
    item_name: str = ""
    quantity: int
    unit_price: float
    line_total: float = 0.0


class SalesQuotationCreate(BaseModel):
    customer_id: int
    valid_until: str = Field(default="", max_length=32)
    discount_pct: float = Field(default=0.0, ge=0.0, le=100.0)
    tax_pct: float = Field(default=0.0, ge=0.0, le=100.0)
    status: str = "DRAFT"
    notes: str = Field(default="", max_length=1000)
    lines: List[SalesDocLineInput] = Field(min_length=1)


class SalesQuotationUpdate(BaseModel):
    customer_id: Optional[int] = None
    valid_until: Optional[str] = Field(default=None, max_length=32)
    discount_pct: Optional[float] = Field(default=None, ge=0.0, le=100.0)
    tax_pct: Optional[float] = Field(default=None, ge=0.0, le=100.0)
    status: Optional[str] = Field(default=None, max_length=32)
    notes: Optional[str] = Field(default=None, max_length=1000)
    lines: Optional[List[SalesDocLineInput]] = None


class SalesQuotationResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    tenant_id: str
    quote_number: str
    customer_id: int
    customer_name: str = ""
    valid_until: str = ""
    subtotal: float
    discount_pct: float
    tax_pct: float
    total_amount: float
    status: str
    notes: str = ""
    converted_order_id: Optional[int] = None
    created_by: Optional[int] = None
    created_at: datetime
    lines: List[SalesDocLineResponse] = Field(default_factory=list)


class SalesOrderCreate(BaseModel):
    customer_id: int
    quotation_id: Optional[int] = None
    warehouse_id: Optional[int] = None
    delivery_date: str = Field(default="", max_length=32)
    shipping_address: str = Field(default="", max_length=255)
    discount_pct: float = Field(default=0.0, ge=0.0, le=100.0)
    tax_pct: float = Field(default=0.0, ge=0.0, le=100.0)
    status: str = "DRAFT"
    notes: str = Field(default="", max_length=1000)
    lines: List[SalesDocLineInput] = Field(min_length=1)


class SalesOrderUpdate(BaseModel):
    customer_id: Optional[int] = None
    warehouse_id: Optional[int] = None
    delivery_date: Optional[str] = Field(default=None, max_length=32)
    shipping_address: Optional[str] = Field(default=None, max_length=255)
    discount_pct: Optional[float] = Field(default=None, ge=0.0, le=100.0)
    tax_pct: Optional[float] = Field(default=None, ge=0.0, le=100.0)
    status: Optional[str] = Field(default=None, max_length=32)
    notes: Optional[str] = Field(default=None, max_length=1000)
    lines: Optional[List[SalesDocLineInput]] = None


class SalesOrderResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    tenant_id: str
    order_number: str
    customer_id: int
    customer_name: str = ""
    quotation_id: Optional[int] = None
    warehouse_id: Optional[int] = None
    warehouse_name: str = ""
    delivery_date: str = ""
    shipping_address: str = ""
    subtotal: float
    discount_pct: float
    tax_pct: float
    total_amount: float
    status: str
    notes: str = ""
    created_by: Optional[int] = None
    created_at: datetime
    lines: List[SalesDocLineResponse] = Field(default_factory=list)


class SalesInvoiceCreate(BaseModel):
    customer_id: int
    order_id: Optional[int] = None
    issue_date: str = Field(default="", max_length=32)
    due_date: str = Field(default="", max_length=32)
    discount_pct: float = Field(default=0.0, ge=0.0, le=100.0)
    tax_pct: float = Field(default=0.0, ge=0.0, le=100.0)
    status: str = "ISSUED"
    notes: str = Field(default="", max_length=1000)
    lines: List[SalesDocLineInput] = Field(min_length=1)


class SalesInvoiceUpdate(BaseModel):
    issue_date: Optional[str] = Field(default=None, max_length=32)
    due_date: Optional[str] = Field(default=None, max_length=32)
    status: Optional[str] = Field(default=None, max_length=32)
    notes: Optional[str] = Field(default=None, max_length=1000)


class SalesInvoicePaymentPayload(BaseModel):
    amount: float = Field(gt=0.0)
    payment_method: str = Field(default="BANK_TRANSFER", max_length=32)
    payment_reference: str = Field(default="", max_length=80)


class SalesInvoiceResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    tenant_id: str
    invoice_number: str
    customer_id: int
    customer_name: str = ""
    order_id: Optional[int] = None
    order_number: Optional[str] = None
    issue_date: str = ""
    due_date: str = ""
    subtotal: float
    discount_pct: float
    tax_pct: float
    total_amount: float
    amount_paid: float
    balance_due: float = 0.0
    payment_method: str = "BANK_TRANSFER"
    payment_reference: str = ""
    status: str
    notes: str = ""
    created_by: Optional[int] = None
    created_at: datetime
    lines: List[SalesDocLineResponse] = Field(default_factory=list)


class CustomerReturnCreate(BaseModel):
    customer_id: int
    invoice_id: Optional[int] = None
    pos_sale_id: Optional[int] = None
    disposition: str = Field(default="RESTOCK", max_length=32)
    reason: str = Field(default="Defective / Customer Exchange", max_length=255)
    notes: str = Field(default="", max_length=1000)
    lines: List[SalesDocLineInput] = Field(min_length=1)


class CustomerReturnUpdate(BaseModel):
    disposition: Optional[str] = Field(default=None, max_length=32)
    reason: Optional[str] = Field(default=None, max_length=255)
    status: Optional[str] = Field(default=None, max_length=32)
    notes: Optional[str] = Field(default=None, max_length=1000)


class CustomerReturnResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    tenant_id: str
    credit_note_number: str
    customer_id: int
    customer_name: str = ""
    invoice_id: Optional[int] = None
    invoice_number: Optional[str] = None
    pos_sale_id: Optional[int] = None
    disposition: str
    total_refund: float
    reason: str = ""
    status: str
    notes: str = ""
    created_by: Optional[int] = None
    created_at: datetime
    lines: List[SalesDocLineResponse] = Field(default_factory=list)
