"""SQLAlchemy 2.0 ORM schema for the Zentio ERP tables (core + HR module)."""

from datetime import date, datetime, timezone
from enum import Enum
from typing import Any, Optional
import uuid

from sqlalchemy import (
    JSON,
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    Enum as SAEnum,
    Float,
    ForeignKey,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from .database import Base


def utc_now() -> datetime:
    """Return a timezone-aware UTC timestamp."""
    return datetime.now(timezone.utc)


def utc_today() -> date:
    """Return today's date in UTC."""
    return datetime.now(timezone.utc).date()


def _enum_type(enum_cls: type[Enum], length: int = 32) -> SAEnum:
    """Store string enum values portably across SQLite and PostgreSQL."""
    return SAEnum(
        enum_cls,
        values_callable=lambda cls: [member.value for member in cls],
        native_enum=False,
        length=length,
    )


class EmployeeRole(str, Enum):
    """5-tier RBAC roles across Zentio ERP."""

    CASHIER = "Cashier"
    STOREKEEPER = "Storekeeper"
    PURCHASING_OFFICER = "Purchasing_Officer"
    MANAGER = "Manager"
    ADMIN = "Admin"


class PurchaseOrderStatus(str, Enum):
    """Lifecycle states for purchase orders."""

    DRAFT = "DRAFT"
    PENDING_APPROVAL = "PENDING_APPROVAL"
    APPROVED = "APPROVED"
    PARTIALLY_RECEIVED = "PARTIALLY_RECEIVED"
    RECEIVED = "RECEIVED"
    CLOSED = "CLOSED"
    CANCELLED = "CANCELLED"


class MovementType(str, Enum):
    """Inventory ledger movement classifications."""

    SALE = "SALE"
    GRN = "GRN"
    ADJUSTMENT = "ADJUSTMENT"
    RETURN = "RETURN"
    TRANSFER = "TRANSFER"


class AgentCaseStatus(str, Enum):
    """Execution states for orchestrated multi-agent cases."""

    ACTIVE = "ACTIVE"
    PENDING_HUMAN = "PENDING_HUMAN"
    COMPLETED = "COMPLETED"
    FAILED = "FAILED"


class ApprovalStatus(str, Enum):
    """Human-in-the-loop approval queue states."""

    PENDING = "PENDING"
    APPROVED = "APPROVED"
    REJECTED = "REJECTED"


# ---------------------------------------------------------------------------
# HR Module Enums
# ---------------------------------------------------------------------------


class EmploymentStatus(str, Enum):
    """Employment lifecycle states for HR profiles."""

    ACTIVE = "ACTIVE"
    ON_LEAVE = "ON_LEAVE"
    TERMINATED = "TERMINATED"


class AttendanceStatus(str, Enum):
    """Daily attendance classifications."""

    PRESENT = "PRESENT"
    ABSENT = "ABSENT"
    LATE = "LATE"
    HALF_DAY = "HALF_DAY"
    ON_LEAVE = "ON_LEAVE"


class LeaveType(str, Enum):
    """Leave categories for leave requests."""

    ANNUAL = "ANNUAL"
    SICK = "SICK"
    MATERNITY = "MATERNITY"
    UNPAID = "UNPAID"
    OTHER = "OTHER"


class LeaveStatus(str, Enum):
    """Lifecycle states for leave requests."""

    PENDING = "PENDING"
    APPROVED = "APPROVED"
    REJECTED = "REJECTED"
    CANCELLED = "CANCELLED"


class Employee(Base):
    """ERP user accounts with 5-tier RBAC, masked contact PII, and HR profile data."""

    __tablename__ = "employees"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    tenant_id: Mapped[str] = mapped_column(String(64), nullable=False, index=True, default="tenant_demo")
    username: Mapped[str] = mapped_column(String(120), unique=True, nullable=False, index=True)
    role: Mapped[EmployeeRole] = mapped_column(_enum_type(EmployeeRole), nullable=False, index=True)
    assigned_role: Mapped[str] = mapped_column(String(64), nullable=False, default="")
    onboarding_status: Mapped[str] = mapped_column(
        String(32), nullable=False, default="APPROVED", index=True
    )
    password_hash: Mapped[str] = mapped_column(String(255), nullable=False)
    email: Mapped[str] = mapped_column(String(200), nullable=False, default="", index=True)
    masked_contact: Mapped[str] = mapped_column(String(120), nullable=False, default="")

    # ------------------------------------------------------------------
    # HR Profile fields (Phase 1 — HR Module)
    # ------------------------------------------------------------------
    full_name: Mapped[Optional[str]] = mapped_column(String(200), nullable=True, default=None)
    department: Mapped[Optional[str]] = mapped_column(String(120), nullable=True, index=True, default=None)
    job_title: Mapped[Optional[str]] = mapped_column(String(120), nullable=True, default=None)
    date_of_birth: Mapped[Optional[date]] = mapped_column(Date, nullable=True, default=None)
    hire_date: Mapped[Optional[date]] = mapped_column(Date, nullable=True, default=utc_today)
    employment_status: Mapped[EmploymentStatus] = mapped_column(
        _enum_type(EmploymentStatus),
        nullable=False,
        default=EmploymentStatus.ACTIVE,
        index=True,
    )
    # Sensitive HR fields — hidden from non-Manager/Admin via RBAC serialisation
    salary: Mapped[Optional[float]] = mapped_column(Float, nullable=True, default=None)
    national_id: Mapped[Optional[str]] = mapped_column(String(64), nullable=True, default=None)
    address: Mapped[Optional[str]] = mapped_column(Text, nullable=True, default=None)
    emergency_contact_name: Mapped[Optional[str]] = mapped_column(String(200), nullable=True, default=None)
    emergency_contact_phone: Mapped[Optional[str]] = mapped_column(String(64), nullable=True, default=None)

    @property
    def effective_role(self) -> str:
        """Return the custom/assigned role name if set, otherwise the base enum value."""
        return self.assigned_role or self.role.value

    received_grns: Mapped[list["GoodsReceivedNote"]] = relationship(
        back_populates="receiver",
        foreign_keys="GoodsReceivedNote.received_by",
    )
    stock_movements: Mapped[list["StockMovement"]] = relationship(
        back_populates="actor",
        foreign_keys="StockMovement.actor_id",
    )
    sales: Mapped[list["Sale"]] = relationship(
        back_populates="cashier",
        foreign_keys="Sale.cashier_id",
    )
    reviewed_approvals: Mapped[list["Approval"]] = relationship(
        back_populates="reviewer",
        foreign_keys="Approval.reviewer_id",
    )
    # HR relationships
    attendance_records: Mapped[list["AttendanceRecord"]] = relationship(
        back_populates="employee",
        foreign_keys="AttendanceRecord.employee_id",
    )
    recorded_attendances: Mapped[list["AttendanceRecord"]] = relationship(
        back_populates="recorder",
        foreign_keys="AttendanceRecord.recorded_by",
    )
    leave_requests: Mapped[list["LeaveRequest"]] = relationship(
        back_populates="employee",
        foreign_keys="LeaveRequest.employee_id",
    )
    reviewed_leaves: Mapped[list["LeaveRequest"]] = relationship(
        back_populates="reviewer",
        foreign_keys="LeaveRequest.reviewer_id",
    )
    headed_departments: Mapped[list["Department"]] = relationship(
        back_populates="head",
        foreign_keys="Department.head_id",
    )


class Supplier(Base):
    """Vendor records with average lead time and reliability telemetry."""

    __tablename__ = "suppliers"
    __table_args__ = (
        CheckConstraint(
            "reliability_score >= 0.0 AND reliability_score <= 1.0",
            name="ck_suppliers_reliability_range",
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    tenant_id: Mapped[str] = mapped_column(String(64), nullable=False, index=True, default="tenant_demo")
    name: Mapped[str] = mapped_column(String(200), nullable=False, index=True)
    contact_person: Mapped[str] = mapped_column(String(160), nullable=False, default="")
    address: Mapped[str] = mapped_column(String(255), nullable=False, default="")
    email: Mapped[str] = mapped_column(String(200), nullable=False, default="")
    phone: Mapped[str] = mapped_column(String(64), nullable=False, default="")
    landline: Mapped[str] = mapped_column(String(64), nullable=False, default="")
    avg_lead_time_days: Mapped[float] = mapped_column(Float, nullable=False, default=3.0)
    reliability_score: Mapped[float] = mapped_column(Float, nullable=False, default=0.95)

    purchase_orders: Mapped[list["PurchaseOrder"]] = relationship(back_populates="supplier")


class Item(Base):
    """Inventory catalog items with pricing and reorder thresholds."""

    __tablename__ = "items"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    tenant_id: Mapped[str] = mapped_column(String(64), nullable=False, index=True, default="tenant_demo")
    sku: Mapped[str] = mapped_column(String(64), unique=True, nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    category: Mapped[str] = mapped_column(String(120), nullable=False, index=True)
    unit_cost: Mapped[float] = mapped_column(Float, nullable=False)
    sale_price: Mapped[float] = mapped_column(Float, nullable=False)
    extra_prices_json: Mapped[list[dict]] = mapped_column(JSON, nullable=False, default=list)
    stock_qty: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    reorder_point: Mapped[int] = mapped_column(Integer, nullable=False, default=10)
    safety_stock: Mapped[int] = mapped_column(Integer, nullable=False, default=5)

    po_lines: Mapped[list["POLine"]] = relationship(back_populates="item")
    grn_lines: Mapped[list["GRNLine"]] = relationship(back_populates="item")
    stock_movements: Mapped[list["StockMovement"]] = relationship(back_populates="item")
    sale_lines: Mapped[list["SaleLine"]] = relationship(back_populates="item")


class PurchaseOrder(Base):
    """Supplier purchase order headers."""

    __tablename__ = "purchase_orders"
    __table_args__ = (
        UniqueConstraint("tenant_id", "po_number", name="uq_po_tenant_number"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    tenant_id: Mapped[str] = mapped_column(String(64), nullable=False, index=True, default="tenant_demo")
    po_number: Mapped[Optional[str]] = mapped_column(String(48), nullable=True, index=True)
    supplier_id: Mapped[int] = mapped_column(ForeignKey("suppliers.id"), nullable=False, index=True)
    status: Mapped[PurchaseOrderStatus] = mapped_column(
        _enum_type(PurchaseOrderStatus),
        nullable=False,
        default=PurchaseOrderStatus.DRAFT,
        index=True,
    )
    notes: Mapped[str] = mapped_column(Text, nullable=False, default="")
    expected_date: Mapped[Optional[str]] = mapped_column(String(32), nullable=True)
    created_by: Mapped[Optional[int]] = mapped_column(ForeignKey("employees.id"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)

    supplier: Mapped["Supplier"] = relationship(back_populates="purchase_orders")
    lines: Mapped[list["POLine"]] = relationship(
        back_populates="purchase_order",
        cascade="all, delete-orphan",
    )
    grns: Mapped[list["GoodsReceivedNote"]] = relationship(back_populates="purchase_order")


class POLine(Base):
    """Line items belonging to a purchase order."""

    __tablename__ = "po_lines"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    tenant_id: Mapped[str] = mapped_column(String(64), nullable=False, index=True, default="tenant_demo")
    po_id: Mapped[int] = mapped_column(
        ForeignKey("purchase_orders.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    item_id: Mapped[int] = mapped_column(ForeignKey("items.id"), nullable=False, index=True)
    ordered_qty: Mapped[int] = mapped_column(Integer, nullable=False)
    unit_price: Mapped[float] = mapped_column(Float, nullable=False)

    purchase_order: Mapped["PurchaseOrder"] = relationship(back_populates="lines")
    item: Mapped["Item"] = relationship(back_populates="po_lines")


class GoodsReceivedNote(Base):
    """Warehouse receiving headers linked to purchase orders."""

    __tablename__ = "goods_received_notes"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    tenant_id: Mapped[str] = mapped_column(String(64), nullable=False, index=True, default="tenant_demo")
    po_id: Mapped[int] = mapped_column(ForeignKey("purchase_orders.id"), nullable=False, index=True)
    received_by: Mapped[int] = mapped_column(ForeignKey("employees.id"), nullable=False, index=True)
    received_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)
    variance_pct: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    notes: Mapped[Optional[str]] = mapped_column(Text, nullable=True)

    purchase_order: Mapped["PurchaseOrder"] = relationship(back_populates="grns")
    receiver: Mapped["Employee"] = relationship(
        back_populates="received_grns",
        foreign_keys=[received_by],
    )
    lines: Mapped[list["GRNLine"]] = relationship(
        back_populates="grn",
        cascade="all, delete-orphan",
    )


class GRNLine(Base):
    """Per-item quantities accepted or rejected during GRN receiving."""

    __tablename__ = "grn_lines"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    tenant_id: Mapped[str] = mapped_column(String(64), nullable=False, index=True, default="tenant_demo")
    grn_id: Mapped[int] = mapped_column(
        ForeignKey("goods_received_notes.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    item_id: Mapped[int] = mapped_column(ForeignKey("items.id"), nullable=False, index=True)
    received_qty: Mapped[int] = mapped_column(Integer, nullable=False)
    accepted_qty: Mapped[int] = mapped_column(Integer, nullable=False)
    rejected_qty: Mapped[int] = mapped_column(Integer, nullable=False, default=0)

    grn: Mapped["GoodsReceivedNote"] = relationship(back_populates="lines")
    item: Mapped["Item"] = relationship(back_populates="grn_lines")


class StockMovement(Base):
    """Immutable audit trail of all stock quantity deltas."""

    __tablename__ = "stock_movements"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    tenant_id: Mapped[str] = mapped_column(String(64), nullable=False, index=True, default="tenant_demo")
    item_id: Mapped[int] = mapped_column(ForeignKey("items.id"), nullable=False, index=True)
    movement_type: Mapped[MovementType] = mapped_column(_enum_type(MovementType), nullable=False, index=True)
    qty_change: Mapped[int] = mapped_column(Integer, nullable=False)
    timestamp: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now, index=True)
    actor_id: Mapped[int] = mapped_column(ForeignKey("employees.id"), nullable=False, index=True)
    reason_code: Mapped[str] = mapped_column(String(120), nullable=False)

    item: Mapped["Item"] = relationship(back_populates="stock_movements")
    actor: Mapped["Employee"] = relationship(
        back_populates="stock_movements",
        foreign_keys=[actor_id],
    )


class Sale(Base):
    """Point-of-sale transaction headers with full payment method tracking."""

    __tablename__ = "sales"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    tenant_id: Mapped[str] = mapped_column(String(64), nullable=False, index=True, default="tenant_demo")
    cashier_id: Mapped[int] = mapped_column(ForeignKey("employees.id"), nullable=False, index=True)
    timestamp: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now, index=True)
    subtotal: Mapped[float] = mapped_column(Float, nullable=False)
    discount_pct: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    total_amount: Mapped[float] = mapped_column(Float, nullable=False)
    is_voided: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    # Payment method fields — card_last4 stores ONLY last 4 digits; never full card number
    payment_method: Mapped[str] = mapped_column(String(16), nullable=False, default="CASH")
    tender_amount: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    change_amount: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    card_last4: Mapped[str] = mapped_column(String(4), nullable=False, default="")
    bank_name: Mapped[str] = mapped_column(String(120), nullable=False, default="")
    transaction_ref: Mapped[str] = mapped_column(String(64), nullable=False, default="")

    cashier: Mapped["Employee"] = relationship(
        back_populates="sales",
        foreign_keys=[cashier_id],
    )
    lines: Mapped[list["SaleLine"]] = relationship(
        back_populates="sale",
        cascade="all, delete-orphan",
    )


class SaleLine(Base):
    """Line items within a POS sale."""

    __tablename__ = "sale_lines"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    tenant_id: Mapped[str] = mapped_column(String(64), nullable=False, index=True, default="tenant_demo")
    sale_id: Mapped[int] = mapped_column(
        ForeignKey("sales.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    item_id: Mapped[int] = mapped_column(ForeignKey("items.id"), nullable=False, index=True)
    quantity: Mapped[int] = mapped_column(Integer, nullable=False)
    unit_price: Mapped[float] = mapped_column(Float, nullable=False)

    sale: Mapped["Sale"] = relationship(back_populates="lines")
    item: Mapped["Item"] = relationship(back_populates="sale_lines")


class AgentCase(Base):
    """Persisted multi-agent case execution and blackboard snapshot."""

    __tablename__ = "agent_cases"

    case_id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    tenant_id: Mapped[str] = mapped_column(String(64), nullable=False, index=True, default="tenant_demo")
    status: Mapped[AgentCaseStatus] = mapped_column(
        _enum_type(AgentCaseStatus),
        nullable=False,
        default=AgentCaseStatus.ACTIVE,
        index=True,
    )
    initiator_role: Mapped[str] = mapped_column(String(64), nullable=False)
    blackboard_json: Mapped[dict[str, Any]] = mapped_column(JSON, nullable=False, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)

    approvals: Mapped[list["Approval"]] = relationship(
        back_populates="agent_case",
        cascade="all, delete-orphan",
    )


class Approval(Base):
    """Human-in-the-loop dry-run action proposals awaiting review."""

    __tablename__ = "approvals"

    approval_id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    tenant_id: Mapped[str] = mapped_column(String(64), nullable=False, index=True, default="tenant_demo")
    case_id: Mapped[str] = mapped_column(
        ForeignKey("agent_cases.case_id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    action_type: Mapped[str] = mapped_column(String(120), nullable=False, index=True)
    dry_run_diff_json: Mapped[dict[str, Any]] = mapped_column(JSON, nullable=False, default=dict)
    evidence_json: Mapped[dict[str, Any]] = mapped_column(JSON, nullable=False, default=dict)
    status: Mapped[ApprovalStatus] = mapped_column(
        _enum_type(ApprovalStatus),
        nullable=False,
        default=ApprovalStatus.PENDING,
        index=True,
    )
    reviewer_id: Mapped[Optional[int]] = mapped_column(ForeignKey("employees.id"), nullable=True, index=True)
    decision_note: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)

    agent_case: Mapped["AgentCase"] = relationship(back_populates="approvals")
    reviewer: Mapped[Optional["Employee"]] = relationship(
        back_populates="reviewed_approvals",
        foreign_keys=[reviewer_id],
    )


class RoleDefinition(Base):
    """Dynamic RBAC role definitions with assigned task/action permissions."""

    __tablename__ = "roles"
    __table_args__ = (
        UniqueConstraint("tenant_id", "name", name="uq_roles_tenant_name"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    tenant_id: Mapped[str] = mapped_column(String(64), nullable=False, index=True, default="tenant_demo")
    name: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    description: Mapped[str] = mapped_column(String(255), nullable=False, default="")
    base_role: Mapped[EmployeeRole] = mapped_column(
        _enum_type(EmployeeRole),
        nullable=False,
        default=EmployeeRole.CASHIER,
    )
    is_system: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    tasks_json: Mapped[list[str]] = mapped_column(JSON, nullable=False, default=list)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)


class SaasTenant(Base):
    """Multi-tenant SaaS workspace registration, branding, and approval lifecycle."""

    __tablename__ = "saas_tenants"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    slug: Mapped[str] = mapped_column(String(80), unique=True, nullable=False, index=True)
    business_name: Mapped[str] = mapped_column(String(200), nullable=False)
    owner_name: Mapped[str] = mapped_column(String(160), nullable=False)
    contact_email: Mapped[str] = mapped_column(String(200), nullable=False, index=True)
    business_phone: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    business_address: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    industry: Mapped[Optional[str]] = mapped_column(String(120), nullable=True)
    logo_url: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    plan_code: Mapped[str] = mapped_column(String(64), nullable=False, default="core_full")
    status: Mapped[str] = mapped_column(
        String(32), nullable=False, default="PENDING_APPROVAL", index=True
    )
    decision_note: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    approved_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    approved_by: Mapped[Optional[str]] = mapped_column(String(120), nullable=True)
    subscription_started_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    next_payment_due_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    last_payment_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    payment_method: Mapped[str] = mapped_column(String(32), nullable=False, default="WHATSAPP_MANUAL")
    payment_status: Mapped[str] = mapped_column(String(32), nullable=False, default="UNPAID", index=True)
    payment_proof_url: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    payment_reference: Mapped[Optional[str]] = mapped_column(String(120), nullable=True)
    payment_history_json: Mapped[list[dict]] = mapped_column(JSON, nullable=False, default=list)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)


class PODraftBackup(Base):
    """Temporary 30-second auto-saved PO draft backups isolated from main purchase_orders."""

    __tablename__ = "po_draft_backups"
    __table_args__ = (
        UniqueConstraint("tenant_id", "employee_id", name="uq_po_draft_backup_user"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    tenant_id: Mapped[str] = mapped_column(String(64), nullable=False, index=True, default="tenant_demo")
    employee_id: Mapped[int] = mapped_column(ForeignKey("employees.id"), nullable=False, index=True)
    editing_po_id: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    po_number_preview: Mapped[str] = mapped_column(String(48), nullable=False, default="")
    supplier_id: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    expected_date: Mapped[Optional[str]] = mapped_column(String(32), nullable=True)
    notes: Mapped[str] = mapped_column(Text, nullable=False, default="")
    lines_json: Mapped[list[dict]] = mapped_column(JSON, nullable=False, default=list)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)


class ItemCategory(Base):
    """Product categories for inventory items and new-item PO entry."""

    __tablename__ = "categories"
    __table_args__ = (
        UniqueConstraint("tenant_id", "name", name="uq_categories_tenant_name"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    tenant_id: Mapped[str] = mapped_column(String(64), nullable=False, index=True, default="tenant_demo")
    name: Mapped[str] = mapped_column(String(120), nullable=False, index=True)
    description: Mapped[str] = mapped_column(String(255), nullable=False, default="")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)


class ReturnNote(Base):
    """Supplier-wise Quality Check Failure & Return Note headers."""

    __tablename__ = "return_notes"
    __table_args__ = (
        UniqueConstraint("tenant_id", "return_number", name="uq_return_notes_tenant_number"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    tenant_id: Mapped[str] = mapped_column(String(64), nullable=False, index=True, default="tenant_demo")
    return_number: Mapped[str] = mapped_column(String(48), nullable=False, index=True)
    supplier_id: Mapped[int] = mapped_column(ForeignKey("suppliers.id"), nullable=False, index=True)
    grn_id: Mapped[Optional[int]] = mapped_column(ForeignKey("goods_received_notes.id"), nullable=True, index=True)
    po_id: Mapped[Optional[int]] = mapped_column(ForeignKey("purchase_orders.id"), nullable=True, index=True)
    reasons_json: Mapped[list[str]] = mapped_column(JSON, nullable=False, default=list)
    notes: Mapped[str] = mapped_column(Text, nullable=False, default="")
    total_returned_qty: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    status: Mapped[str] = mapped_column(String(32), nullable=False, default="PENDING_CREDIT", index=True)
    created_by: Mapped[Optional[int]] = mapped_column(ForeignKey("employees.id"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)

    supplier: Mapped["Supplier"] = relationship()
    lines: Mapped[list["ReturnNoteLine"]] = relationship(
        back_populates="return_note",
        cascade="all, delete-orphan",
    )


class ReturnNoteLine(Base):
    """Line items returned to supplier after quality check failure."""

    __tablename__ = "return_note_lines"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    tenant_id: Mapped[str] = mapped_column(String(64), nullable=False, index=True, default="tenant_demo")
    return_note_id: Mapped[int] = mapped_column(
        ForeignKey("return_notes.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    item_id: Mapped[int] = mapped_column(ForeignKey("items.id"), nullable=False, index=True)
    returned_qty: Mapped[int] = mapped_column(Integer, nullable=False)
    unit_cost: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    reasons_json: Mapped[list[str]] = mapped_column(JSON, nullable=False, default=list)

    return_note: Mapped["ReturnNote"] = relationship(back_populates="lines")
    item: Mapped["Item"] = relationship()


# ===========================================================================
# HR Module — Phase 1 New Tables
# ===========================================================================


class Department(Base):
    """Organisational departments with optional department head linkage."""

    __tablename__ = "departments"
    __table_args__ = (
        UniqueConstraint("tenant_id", "name", name="uq_departments_tenant_name"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    tenant_id: Mapped[str] = mapped_column(String(64), nullable=False, index=True, default="tenant_demo")
    name: Mapped[str] = mapped_column(String(120), nullable=False, index=True)
    description: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    head_id: Mapped[Optional[int]] = mapped_column(
        ForeignKey("employees.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)

    head: Mapped[Optional["Employee"]] = relationship(
        back_populates="headed_departments",
        foreign_keys=[head_id],
    )


class AttendanceRecord(Base):
    """Daily attendance entry per employee — check-in/out times and status."""

    __tablename__ = "attendance_records"
    __table_args__ = (
        UniqueConstraint(
            "tenant_id", "employee_id", "date",
            name="uq_attendance_emp_date",
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    tenant_id: Mapped[str] = mapped_column(String(64), nullable=False, index=True, default="tenant_demo")
    employee_id: Mapped[int] = mapped_column(
        ForeignKey("employees.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    date: Mapped[date] = mapped_column(Date, nullable=False, index=True)
    check_in: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    check_out: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    status: Mapped[AttendanceStatus] = mapped_column(
        _enum_type(AttendanceStatus),
        nullable=False,
        default=AttendanceStatus.PRESENT,
        index=True,
    )
    work_hours: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    notes: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    recorded_by: Mapped[int] = mapped_column(
        ForeignKey("employees.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now, onupdate=utc_now)

    employee: Mapped["Employee"] = relationship(
        back_populates="attendance_records",
        foreign_keys=[employee_id],
    )
    recorder: Mapped["Employee"] = relationship(
        back_populates="recorded_attendances",
        foreign_keys=[recorded_by],
    )


class LeaveRequest(Base):
    """Employee leave requests with Manager/Admin approval workflow."""

    __tablename__ = "leave_requests"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    tenant_id: Mapped[str] = mapped_column(String(64), nullable=False, index=True, default="tenant_demo")
    employee_id: Mapped[int] = mapped_column(
        ForeignKey("employees.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    leave_type: Mapped[LeaveType] = mapped_column(
        _enum_type(LeaveType),
        nullable=False,
        default=LeaveType.ANNUAL,
        index=True,
    )
    start_date: Mapped[date] = mapped_column(Date, nullable=False)
    end_date: Mapped[date] = mapped_column(Date, nullable=False)
    days_count: Mapped[float] = mapped_column(Float, nullable=False, default=1.0)
    reason: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    status: Mapped[LeaveStatus] = mapped_column(
        _enum_type(LeaveStatus),
        nullable=False,
        default=LeaveStatus.PENDING,
        index=True,
    )
    reviewer_id: Mapped[Optional[int]] = mapped_column(
        ForeignKey("employees.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    decision_note: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now, onupdate=utc_now)

    employee: Mapped["Employee"] = relationship(
        back_populates="leave_requests",
        foreign_keys=[employee_id],
    )
    reviewer: Mapped[Optional["Employee"]] = relationship(
        back_populates="reviewed_leaves",
        foreign_keys=[reviewer_id],
    )


# ===========================================================================
# Inventory Warehouses, Purchasing Bills & Sales (Order-to-Cash) Tables
# ===========================================================================


class Warehouse(Base):
    """Physical warehouse, sales floor, or storage branch locations."""

    __tablename__ = "warehouses"
    __table_args__ = (
        UniqueConstraint("tenant_id", "code", name="uq_warehouses_tenant_code"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    tenant_id: Mapped[str] = mapped_column(String(64), nullable=False, index=True, default="tenant_demo")
    code: Mapped[str] = mapped_column(String(48), nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(160), nullable=False)
    address: Mapped[str] = mapped_column(String(255), nullable=False, default="")
    contact_person: Mapped[str] = mapped_column(String(160), nullable=False, default="")
    phone: Mapped[str] = mapped_column(String(64), nullable=False, default="")
    capacity: Mapped[int] = mapped_column(Integer, nullable=False, default=5000)
    is_default: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)


class WarehouseStock(Base):
    """Per-warehouse item stock balance allocation."""

    __tablename__ = "warehouse_stocks"
    __table_args__ = (
        UniqueConstraint("tenant_id", "warehouse_id", "item_id", name="uq_warehouse_stocks_wh_item"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    tenant_id: Mapped[str] = mapped_column(String(64), nullable=False, index=True, default="tenant_demo")
    warehouse_id: Mapped[int] = mapped_column(
        ForeignKey("warehouses.id", ondelete="CASCADE"), nullable=False, index=True
    )
    item_id: Mapped[int] = mapped_column(
        ForeignKey("items.id", ondelete="CASCADE"), nullable=False, index=True
    )
    quantity: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)


class StockTransfer(Base):
    """Inter-warehouse stock transfer orders with atomic movement execution."""

    __tablename__ = "stock_transfers"
    __table_args__ = (
        UniqueConstraint("tenant_id", "transfer_number", name="uq_stock_transfers_tenant_num"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    tenant_id: Mapped[str] = mapped_column(String(64), nullable=False, index=True, default="tenant_demo")
    transfer_number: Mapped[str] = mapped_column(String(48), nullable=False, index=True)
    from_warehouse_id: Mapped[int] = mapped_column(ForeignKey("warehouses.id"), nullable=False, index=True)
    to_warehouse_id: Mapped[int] = mapped_column(ForeignKey("warehouses.id"), nullable=False, index=True)
    item_id: Mapped[int] = mapped_column(ForeignKey("items.id"), nullable=False, index=True)
    quantity: Mapped[int] = mapped_column(Integer, nullable=False)
    status: Mapped[str] = mapped_column(String(32), nullable=False, default="COMPLETED", index=True)
    notes: Mapped[str] = mapped_column(Text, nullable=False, default="")
    created_by: Mapped[Optional[int]] = mapped_column(ForeignKey("employees.id"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)


class SupplierBill(Base):
    """Vendor invoices & accounts payable with PO/GRN 3-way match telemetry."""

    __tablename__ = "supplier_bills"
    __table_args__ = (
        UniqueConstraint("tenant_id", "bill_number", name="uq_supplier_bills_tenant_num"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    tenant_id: Mapped[str] = mapped_column(String(64), nullable=False, index=True, default="tenant_demo")
    bill_number: Mapped[str] = mapped_column(String(48), nullable=False, index=True)
    vendor_invoice_ref: Mapped[str] = mapped_column(String(80), nullable=False, default="")
    supplier_id: Mapped[int] = mapped_column(ForeignKey("suppliers.id"), nullable=False, index=True)
    po_id: Mapped[Optional[int]] = mapped_column(ForeignKey("purchase_orders.id"), nullable=True, index=True)
    grn_id: Mapped[Optional[int]] = mapped_column(ForeignKey("goods_received_notes.id"), nullable=True, index=True)
    issue_date: Mapped[str] = mapped_column(String(32), nullable=False, default="")
    due_date: Mapped[str] = mapped_column(String(32), nullable=False, default="")
    subtotal: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    tax_amount: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    total_amount: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    amount_paid: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    payment_method: Mapped[str] = mapped_column(String(32), nullable=False, default="BANK_TRANSFER")
    payment_reference: Mapped[str] = mapped_column(String(80), nullable=False, default="")
    match_status: Mapped[str] = mapped_column(String(32), nullable=False, default="DIRECT")
    status: Mapped[str] = mapped_column(String(32), nullable=False, default="POSTED", index=True)
    notes: Mapped[str] = mapped_column(Text, nullable=False, default="")
    created_by: Mapped[Optional[int]] = mapped_column(ForeignKey("employees.id"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)


class Customer(Base):
    """B2B, wholesale, distributor, and retail customer accounts with credit limits."""

    __tablename__ = "customers"
    __table_args__ = (
        UniqueConstraint("tenant_id", "customer_code", name="uq_customers_tenant_code"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    tenant_id: Mapped[str] = mapped_column(String(64), nullable=False, index=True, default="tenant_demo")
    customer_code: Mapped[str] = mapped_column(String(48), nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(200), nullable=False, index=True)
    customer_type: Mapped[str] = mapped_column(String(32), nullable=False, default="WHOLESALE")
    contact_person: Mapped[str] = mapped_column(String(160), nullable=False, default="")
    email: Mapped[str] = mapped_column(String(200), nullable=False, default="")
    phone: Mapped[str] = mapped_column(String(64), nullable=False, default="")
    address: Mapped[str] = mapped_column(String(255), nullable=False, default="")
    tax_id: Mapped[str] = mapped_column(String(64), nullable=False, default="")
    price_tier: Mapped[str] = mapped_column(String(64), nullable=False, default="")
    credit_limit: Mapped[float] = mapped_column(Float, nullable=False, default=100000.0)
    payment_terms_days: Mapped[int] = mapped_column(Integer, nullable=False, default=30)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    notes: Mapped[str] = mapped_column(Text, nullable=False, default="")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)


class SalesQuotation(Base):
    """Customer price quotations convertible directly into Sales Orders."""

    __tablename__ = "sales_quotations"
    __table_args__ = (
        UniqueConstraint("tenant_id", "quote_number", name="uq_sales_quotations_tenant_num"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    tenant_id: Mapped[str] = mapped_column(String(64), nullable=False, index=True, default="tenant_demo")
    quote_number: Mapped[str] = mapped_column(String(48), nullable=False, index=True)
    customer_id: Mapped[int] = mapped_column(ForeignKey("customers.id"), nullable=False, index=True)
    valid_until: Mapped[str] = mapped_column(String(32), nullable=False, default="")
    subtotal: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    discount_pct: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    tax_pct: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    total_amount: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    status: Mapped[str] = mapped_column(String(32), nullable=False, default="DRAFT", index=True)
    notes: Mapped[str] = mapped_column(Text, nullable=False, default="")
    converted_order_id: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    created_by: Mapped[Optional[int]] = mapped_column(ForeignKey("employees.id"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)

    lines: Mapped[list["SalesQuotationLine"]] = relationship(
        back_populates="quotation", cascade="all, delete-orphan"
    )


class SalesQuotationLine(Base):
    """Line items within a customer sales quotation."""

    __tablename__ = "sales_quotation_lines"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    tenant_id: Mapped[str] = mapped_column(String(64), nullable=False, index=True, default="tenant_demo")
    quotation_id: Mapped[int] = mapped_column(
        ForeignKey("sales_quotations.id", ondelete="CASCADE"), nullable=False, index=True
    )
    item_id: Mapped[int] = mapped_column(ForeignKey("items.id"), nullable=False, index=True)
    quantity: Mapped[int] = mapped_column(Integer, nullable=False)
    unit_price: Mapped[float] = mapped_column(Float, nullable=False)

    quotation: Mapped["SalesQuotation"] = relationship(back_populates="lines")


class SalesOrder(Base):
    """B2B/Wholesale sales orders with fulfillment stock dispatch and invoicing."""

    __tablename__ = "sales_orders"
    __table_args__ = (
        UniqueConstraint("tenant_id", "order_number", name="uq_sales_orders_tenant_num"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    tenant_id: Mapped[str] = mapped_column(String(64), nullable=False, index=True, default="tenant_demo")
    order_number: Mapped[str] = mapped_column(String(48), nullable=False, index=True)
    customer_id: Mapped[int] = mapped_column(ForeignKey("customers.id"), nullable=False, index=True)
    quotation_id: Mapped[Optional[int]] = mapped_column(ForeignKey("sales_quotations.id"), nullable=True)
    warehouse_id: Mapped[Optional[int]] = mapped_column(ForeignKey("warehouses.id"), nullable=True)
    delivery_date: Mapped[str] = mapped_column(String(32), nullable=False, default="")
    shipping_address: Mapped[str] = mapped_column(String(255), nullable=False, default="")
    subtotal: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    discount_pct: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    tax_pct: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    total_amount: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    status: Mapped[str] = mapped_column(String(32), nullable=False, default="DRAFT", index=True)
    notes: Mapped[str] = mapped_column(Text, nullable=False, default="")
    created_by: Mapped[Optional[int]] = mapped_column(ForeignKey("employees.id"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)

    lines: Mapped[list["SalesOrderLine"]] = relationship(
        back_populates="order", cascade="all, delete-orphan"
    )


class SalesOrderLine(Base):
    """Line items within a B2B/wholesale sales order."""

    __tablename__ = "sales_order_lines"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    tenant_id: Mapped[str] = mapped_column(String(64), nullable=False, index=True, default="tenant_demo")
    order_id: Mapped[int] = mapped_column(
        ForeignKey("sales_orders.id", ondelete="CASCADE"), nullable=False, index=True
    )
    item_id: Mapped[int] = mapped_column(ForeignKey("items.id"), nullable=False, index=True)
    quantity: Mapped[int] = mapped_column(Integer, nullable=False)
    unit_price: Mapped[float] = mapped_column(Float, nullable=False)

    order: Mapped["SalesOrder"] = relationship(back_populates="lines")


class SalesInvoice(Base):
    """Commercial & tax sales invoices with accounts receivable payment tracking."""

    __tablename__ = "sales_invoices"
    __table_args__ = (
        UniqueConstraint("tenant_id", "invoice_number", name="uq_sales_invoices_tenant_num"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    tenant_id: Mapped[str] = mapped_column(String(64), nullable=False, index=True, default="tenant_demo")
    invoice_number: Mapped[str] = mapped_column(String(48), nullable=False, index=True)
    customer_id: Mapped[int] = mapped_column(ForeignKey("customers.id"), nullable=False, index=True)
    order_id: Mapped[Optional[int]] = mapped_column(ForeignKey("sales_orders.id"), nullable=True, index=True)
    issue_date: Mapped[str] = mapped_column(String(32), nullable=False, default="")
    due_date: Mapped[str] = mapped_column(String(32), nullable=False, default="")
    subtotal: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    discount_pct: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    tax_pct: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    total_amount: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    amount_paid: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    payment_method: Mapped[str] = mapped_column(String(32), nullable=False, default="BANK_TRANSFER")
    payment_reference: Mapped[str] = mapped_column(String(80), nullable=False, default="")
    status: Mapped[str] = mapped_column(String(32), nullable=False, default="ISSUED", index=True)
    notes: Mapped[str] = mapped_column(Text, nullable=False, default="")
    created_by: Mapped[Optional[int]] = mapped_column(ForeignKey("employees.id"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)

    lines: Mapped[list["SalesInvoiceLine"]] = relationship(
        back_populates="invoice", cascade="all, delete-orphan"
    )


class SalesInvoiceLine(Base):
    """Line items billed on a commercial sales invoice."""

    __tablename__ = "sales_invoice_lines"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    tenant_id: Mapped[str] = mapped_column(String(64), nullable=False, index=True, default="tenant_demo")
    invoice_id: Mapped[int] = mapped_column(
        ForeignKey("sales_invoices.id", ondelete="CASCADE"), nullable=False, index=True
    )
    item_id: Mapped[int] = mapped_column(ForeignKey("items.id"), nullable=False, index=True)
    quantity: Mapped[int] = mapped_column(Integer, nullable=False)
    unit_price: Mapped[float] = mapped_column(Float, nullable=False)

    invoice: Mapped["SalesInvoice"] = relationship(back_populates="lines")


class CustomerReturn(Base):
    """Customer sales return & credit note headers with restock/scrap disposition."""

    __tablename__ = "customer_returns"
    __table_args__ = (
        UniqueConstraint("tenant_id", "credit_note_number", name="uq_customer_returns_tenant_num"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    tenant_id: Mapped[str] = mapped_column(String(64), nullable=False, index=True, default="tenant_demo")
    credit_note_number: Mapped[str] = mapped_column(String(48), nullable=False, index=True)
    customer_id: Mapped[int] = mapped_column(ForeignKey("customers.id"), nullable=False, index=True)
    invoice_id: Mapped[Optional[int]] = mapped_column(ForeignKey("sales_invoices.id"), nullable=True, index=True)
    pos_sale_id: Mapped[Optional[int]] = mapped_column(ForeignKey("sales.id"), nullable=True)
    disposition: Mapped[str] = mapped_column(String(32), nullable=False, default="RESTOCK")
    total_refund: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    reason: Mapped[str] = mapped_column(String(255), nullable=False, default="")
    status: Mapped[str] = mapped_column(String(32), nullable=False, default="DRAFT", index=True)
    notes: Mapped[str] = mapped_column(Text, nullable=False, default="")
    created_by: Mapped[Optional[int]] = mapped_column(ForeignKey("employees.id"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)

    lines: Mapped[list["CustomerReturnLine"]] = relationship(
        back_populates="customer_return", cascade="all, delete-orphan"
    )


class CustomerReturnLine(Base):
    """Line items within a customer return / credit note."""

    __tablename__ = "customer_return_lines"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    tenant_id: Mapped[str] = mapped_column(String(64), nullable=False, index=True, default="tenant_demo")
    customer_return_id: Mapped[int] = mapped_column(
        ForeignKey("customer_returns.id", ondelete="CASCADE"), nullable=False, index=True
    )
    item_id: Mapped[int] = mapped_column(ForeignKey("items.id"), nullable=False, index=True)
    quantity: Mapped[int] = mapped_column(Integer, nullable=False)
    unit_price: Mapped[float] = mapped_column(Float, nullable=False)

    customer_return: Mapped["CustomerReturn"] = relationship(back_populates="lines")
