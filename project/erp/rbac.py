"""Dynamic Role-Based Action Management (RBAC) task catalog and enforcement."""

from __future__ import annotations

from collections import Counter
from typing import Any, Callable, Optional

from fastapi import Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

try:
    from project.config import get_settings
except ImportError:  # pragma: no cover
    from config import get_settings  # type: ignore[no-redef]

from .database import get_db
from .email_service import get_colombo_now
from .models import Employee, EmployeeRole, RoleDefinition, SaasTenant
from .schemas import RoleSeatQuota, TenantSeatQuotaSummary

# ---------------------------------------------------------------------------
# Assignable Task / Action Catalog
# ---------------------------------------------------------------------------

TASK_CATALOG: list[dict[str, str]] = [
    {
        "key": "dashboard:view",
        "label": "View Overview Dashboard",
        "group": "General",
        "description": "Access workspace KPIs, health telemetry, and overview charts.",
    },
    {
        "key": "pos:checkout",
        "label": "POS Sale & Checkout",
        "group": "POS",
        "description": "Scan items, apply policy discounts, process payments, and complete sales.",
    },
    {
        "key": "pos:void_sale",
        "label": "Void POS Sale",
        "group": "POS",
        "description": "Void completed POS transactions and restore stock.",
    },
    {
        "key": "pos:view_sales",
        "label": "View Sales & Print Receipts",
        "group": "POS",
        "description": "Browse saved DB sales history and print/reprint X-Printer bills.",
    },
    {
        "key": "pos:agent",
        "label": "POS AI Agent (W1)",
        "group": "POS",
        "description": "Run natural-language POS checkout and queries via W1 POS Agent.",
    },
    {
        "key": "inventory:view",
        "label": "View Stock & Catalog",
        "group": "Inventory",
        "description": "View item catalog, stock levels, and reorder thresholds.",
    },
    {
        "key": "inventory:view_cost",
        "label": "View Cost & Supplier Pricing",
        "group": "Inventory",
        "description": "View unit_cost, PO unit prices, and supplier margins.",
    },
    {
        "key": "inventory:grn_receive",
        "label": "Receive Goods (GRN)",
        "group": "Inventory",
        "description": "Record Goods Received Notes against approved purchase orders.",
    },
    {
        "key": "inventory:adjust_stock",
        "label": "Adjust Stock Levels",
        "group": "Inventory",
        "description": "Perform manual stock quantity adjustments and audit corrections.",
    },
    {
        "key": "inventory:edit_items",
        "label": "Create, Edit & Delete Items",
        "group": "Inventory",
        "description": "Add, edit, or delete catalog items, suppliers, categories, and multi-price tiers.",
    },
    {
        "key": "inventory:returns",
        "label": "Quality Check & Supplier Returns",
        "group": "Inventory",
        "description": "Record failed quality checks, stock deductions, and printable supplier return notes.",
    },
    {
        "key": "stickers:print",
        "label": "Sticker Printer (A4 Barcodes)",
        "group": "Inventory",
        "description": "Generate and print A4 Code-128 barcode sticker sheets from GRN, PO, or catalog.",
    },
    {
        "key": "reports:view",
        "label": "Reports & Analytics",
        "group": "General",
        "description": "View sales line trends, item/category/cashier/GRN/PO/return reports and export CSV/PDF.",
    },
    {
        "key": "po:view",
        "label": "View Purchase Orders",
        "group": "Purchasing & Approvals",
        "description": "View supplier purchase orders and order status.",
    },
    {
        "key": "po:create",
        "label": "Create Purchase Orders",
        "group": "Purchasing & Approvals",
        "description": "Draft and submit new supplier purchase orders.",
    },
    {
        "key": "po:approve",
        "label": "Approve POs & HITL Queue",
        "group": "Purchasing & Approvals",
        "description": "Approve or reject purchase orders and human-in-the-loop proposals.",
    },
    {
        "key": "traces:view",
        "label": "View Live Agent Traces",
        "group": "Observability",
        "description": "Inspect multi-agent execution traces and LLM telemetry.",
    },
    {
        "key": "rbac:manage_roles",
        "label": "Manage Roles & Assign Tasks",
        "group": "Administration",
        "description": "Create/edit custom roles and assign or revoke action tasks.",
    },
    {
        "key": "rbac:manage_users",
        "label": "Manage Users (CRUD & Roles)",
        "group": "Administration",
        "description": "Create, edit, delete users and assign roles to accounts.",
    },
    # ------------------------------------------------------------------
    # HR Module tasks
    # ------------------------------------------------------------------
    {
        "key": "hr:view_employees",
        "label": "View Employee Directory",
        "group": "Human Resources",
        "description": "Browse all employee HR profiles, departments, and job details.",
    },
    {
        "key": "hr:write_employees",
        "label": "Create / Edit Employees",
        "group": "Human Resources",
        "description": "Add new employee HR profiles and update existing profile fields.",
    },
    {
        "key": "hr:terminate_employee",
        "label": "Terminate Employee",
        "group": "Human Resources",
        "description": "Soft-terminate (set employment_status=TERMINATED) an employee record. Admin only.",
    },
    {
        "key": "hr:view_salary",
        "label": "View Employee Salary",
        "group": "Human Resources",
        "description": "See the salary field on employee HR profiles.",
    },
    {
        "key": "hr:view_national_id",
        "label": "View National ID",
        "group": "Human Resources",
        "description": "See the unmasked national_id field. Admin only.",
    },
    {
        "key": "hr:manage_attendance",
        "label": "Manage Attendance Records",
        "group": "Human Resources",
        "description": "Create, edit, and delete daily attendance records for employees.",
    },
    {
        "key": "hr:approve_leave",
        "label": "Approve / Reject Leave Requests",
        "group": "Human Resources",
        "description": "Review and decide on employee leave requests.",
    },
    {
        "key": "hr:manage_departments",
        "label": "Manage Departments",
        "group": "Human Resources",
        "description": "Create and edit department records. Admin only.",
    },
    # ------------------------------------------------------------------
    # Expanded Inventory, Purchasing & Sales Module tasks
    # ------------------------------------------------------------------
    {
        "key": "inventory:manage_warehouses",
        "label": "Manage Warehouses & Stock Transfers",
        "group": "Inventory",
        "description": "Create/edit storage warehouses and execute inter-warehouse stock transfers.",
    },
    {
        "key": "inventory:manage_categories",
        "label": "Manage Product Categories",
        "group": "Inventory",
        "description": "Create, edit, and delete inventory product categories.",
    },
    {
        "key": "purchasing:manage_suppliers",
        "label": "Manage Suppliers (Vendor Master)",
        "group": "Purchasing & Approvals",
        "description": "Create, update, and delete supplier profiles and lead-time metrics.",
    },
    {
        "key": "purchasing:manage_bills",
        "label": "Manage Supplier Bills & Payables",
        "group": "Purchasing & Approvals",
        "description": "Create 3-way matched vendor bills and record outgoing supplier payments.",
    },
    {
        "key": "sales:view",
        "label": "View Sales Module (B2B & Wholesale)",
        "group": "Sales",
        "description": "Browse customers, quotations, sales orders, invoices, and credit notes.",
    },
    {
        "key": "sales:manage_customers",
        "label": "Manage Customers & Credit Limits",
        "group": "Sales",
        "description": "Create, edit, and delete customer accounts, price tiers, and credit terms.",
    },
    {
        "key": "sales:manage_quotations",
        "label": "Manage Sales Quotations",
        "group": "Sales",
        "description": "Draft, send, edit, and convert customer price quotations into sales orders.",
    },
    {
        "key": "sales:manage_orders",
        "label": "Manage & Dispatch Sales Orders",
        "group": "Sales",
        "description": "Create, confirm, and dispatch sales orders with stock deduction.",
    },
    {
        "key": "sales:manage_invoices",
        "label": "Manage Sales Invoices & Payments",
        "group": "Sales",
        "description": "Issue B2B commercial invoices and record customer receivable payments.",
    },
    {
        "key": "sales:manage_returns",
        "label": "Manage Customer Returns & Credit Notes",
        "group": "Sales",
        "description": "Process customer returns, restock/scrap dispositions, and credit notes.",
    },
    # ------------------------------------------------------------------
    # AI Store Team (Granular Bot & Hub Access — Manually Controllable)
    # ------------------------------------------------------------------
    {
        "key": "agents:hub_view",
        "label": "Open AI Store Team Hub",
        "group": "AI Store Team",
        "description": "Show the AI Agents module in navigation to work with assigned specialist bots.",
    },
    {
        "key": "agents:use_nova",
        "label": "Use Nova — AI Team Lead (Teamwork & Compare)",
        "group": "AI Store Team",
        "description": "Run multi-bot collaboration workflows (W1/W2/W3) and live team comparisons.",
    },
    {
        "key": "agents:use_pip",
        "label": "Use Pip — Cashier & Counter Bot",
        "group": "AI Store Team",
        "description": "Interact directly with Pip in the AI Store Team Hub and POS Checkout bar.",
    },
    {
        "key": "agents:use_atlas",
        "label": "Use Atlas — Stock & Buying Analyst Bot",
        "group": "AI Store Team",
        "description": "Interact with Atlas for velocity forecasts, supplier scores, warehouse SQL, and PO drafts.",
    },
    {
        "key": "agents:use_sage",
        "label": "Use Sage — Policy & Support Bot",
        "group": "AI Store Team",
        "description": "Use the floating Sage Support Bot for store handbook rules and GRN delivery help.",
    },
]

ALL_TASK_KEYS: frozenset[str] = frozenset(t["key"] for t in TASK_CATALOG)

DEFAULT_ROLE_DESCRIPTIONS: dict[str, str] = {
    EmployeeRole.CASHIER.value: "POS checkout, customer quotes & Sage Support Bot (other AI bots & unit_cost hidden)",
    EmployeeRole.STOREKEEPER.value: "Warehouses, GRN receiving, barcode stickers + Atlas & Sage bots (unit_cost hidden)",
    EmployeeRole.PURCHASING_OFFICER.value: "Suppliers, bills, PO approvals <= $1,000 + Nova, Atlas & Sage bots",
    EmployeeRole.MANAGER.value: "Full store operations, HR oversight & all 4 AI bots (Nova, Pip, Atlas, Sage)",
    EmployeeRole.ADMIN.value: "Full entity administration, user/seat management & all 4 AI bots",
}

DEFAULT_ROLE_TASKS: dict[str, list[str]] = {
    EmployeeRole.CASHIER.value: [
        "dashboard:view",
        "pos:checkout",
        "pos:void_sale",
        "pos:view_sales",
        "sales:view",
        "sales:manage_customers",
        "sales:manage_quotations",
        "agents:use_sage",
    ],
    EmployeeRole.STOREKEEPER.value: [
        "dashboard:view",
        "inventory:view",
        "inventory:grn_receive",
        "inventory:returns",
        "inventory:manage_warehouses",
        "stickers:print",
        "po:view",
        "agents:hub_view",
        "agents:use_atlas",
        "agents:use_sage",
    ],
    EmployeeRole.PURCHASING_OFFICER.value: [
        "dashboard:view",
        "pos:view_sales",
        "inventory:view",
        "inventory:view_cost",
        "inventory:returns",
        "inventory:manage_warehouses",
        "inventory:manage_categories",
        "reports:view",
        "po:view",
        "po:create",
        "po:approve",
        "purchasing:manage_suppliers",
        "purchasing:manage_bills",
        "agents:hub_view",
        "agents:use_nova",
        "agents:use_atlas",
        "agents:use_sage",
    ],
    EmployeeRole.MANAGER.value: [
        "dashboard:view",
        "pos:checkout",
        "pos:void_sale",
        "pos:view_sales",
        "pos:agent",
        "inventory:view",
        "inventory:view_cost",
        "inventory:grn_receive",
        "inventory:adjust_stock",
        "inventory:edit_items",
        "inventory:returns",
        "inventory:manage_warehouses",
        "inventory:manage_categories",
        "stickers:print",
        "reports:view",
        "po:view",
        "po:create",
        "po:approve",
        "purchasing:manage_suppliers",
        "purchasing:manage_bills",
        "sales:view",
        "sales:manage_customers",
        "sales:manage_quotations",
        "sales:manage_orders",
        "sales:manage_invoices",
        "sales:manage_returns",
        "hr:view_employees",
        "hr:write_employees",
        "hr:view_salary",
        "hr:manage_attendance",
        "hr:approve_leave",
        "agents:hub_view",
        "agents:use_nova",
        "agents:use_pip",
        "agents:use_atlas",
        "agents:use_sage",
    ],
    EmployeeRole.ADMIN.value: [t["key"] for t in TASK_CATALOG],
}


def sanitize_tasks(raw_tasks: list[str] | None) -> list[str]:
    """Keep only valid catalog task keys in deterministic catalog order."""
    if not raw_tasks:
        return []
    wanted = {str(t).strip() for t in raw_tasks if str(t).strip() in ALL_TASK_KEYS}
    return [t["key"] for t in TASK_CATALOG if t["key"] in wanted]


async def ensure_default_roles(db: AsyncSession, tenant_id: str) -> list[RoleDefinition]:
    """Idempotently seed the 5 built-in system roles for a tenant."""
    existing_rows = (
        await db.execute(
            select(RoleDefinition).where(RoleDefinition.tenant_id == tenant_id)
        )
    ).scalars().all()
    by_name = {r.name: r for r in existing_rows}

    created = False
    now = get_colombo_now()
    _HR_DEFAULT_KEYS = {t["key"] for t in TASK_CATALOG if t["key"].startswith("hr:")}
    for role_enum in EmployeeRole:
        if role_enum.value not in by_name:
            row = RoleDefinition(
                tenant_id=tenant_id,
                name=role_enum.value,
                description=DEFAULT_ROLE_DESCRIPTIONS.get(role_enum.value, ""),
                base_role=role_enum,
                is_system=True,
                tasks_json=list(DEFAULT_ROLE_TASKS.get(role_enum.value, [])),
                created_at=now,
                updated_at=now,
            )
            db.add(row)
            by_name[role_enum.value] = row
            created = True
        else:
            row = by_name[role_enum.value]
            existing_tasks = list(row.tasks_json or [])
            # Backfill newly introduced HR tasks onto pre-existing system Admin/Manager roles
            if role_enum == EmployeeRole.ADMIN:
                missing = [k for k in DEFAULT_ROLE_TASKS[EmployeeRole.ADMIN.value] if k not in existing_tasks]
                if missing:
                    row.tasks_json = sanitize_tasks(existing_tasks + missing)
                    row.updated_at = now
                    created = True
            elif role_enum == EmployeeRole.MANAGER and not any(k in _HR_DEFAULT_KEYS for k in existing_tasks):
                hr_mgr = [k for k in DEFAULT_ROLE_TASKS[EmployeeRole.MANAGER.value] if k.startswith("hr:")]
                existing_tasks = sanitize_tasks(existing_tasks + hr_mgr)
                row.tasks_json = existing_tasks
                row.updated_at = now
                created = True

            # Backfill newly introduced Sales/Purchasing/Warehouse tasks onto system roles once
            _NEW_SUITE_KEYS = {
                "inventory:manage_warehouses",
                "inventory:manage_categories",
                "purchasing:manage_suppliers",
                "purchasing:manage_bills",
                "sales:view",
                "sales:manage_customers",
                "sales:manage_quotations",
                "sales:manage_orders",
                "sales:manage_invoices",
                "sales:manage_returns",
            }
            role_new_defaults = [
                k for k in DEFAULT_ROLE_TASKS.get(role_enum.value, []) if k in _NEW_SUITE_KEYS
            ]
            if role_new_defaults and not any(k in _NEW_SUITE_KEYS for k in existing_tasks):
                row.tasks_json = sanitize_tasks(existing_tasks + role_new_defaults)
                row.updated_at = now
                created = True

            # One-time migration for AI Store Team granular tasks (`agents:*`) and refined role scopes
            _AGENT_TASK_KEYS = {
                "agents:hub_view",
                "agents:use_nova",
                "agents:use_pip",
                "agents:use_atlas",
                "agents:use_sage",
            }
            current_now = list(row.tasks_json or [])
            if not any(k in _AGENT_TASK_KEYS for k in current_now):
                # Sync this pre-existing system role cleanly to the finalized ERP & AI Bot matrix once
                row.tasks_json = list(DEFAULT_ROLE_TASKS.get(role_enum.value, []))
                row.description = DEFAULT_ROLE_DESCRIPTIONS.get(role_enum.value, row.description)
                row.updated_at = now
                created = True

    # Keep built-in Admin role synced with any newly introduced catalog tasks
    admin_row = by_name.get(EmployeeRole.ADMIN.value)
    if admin_row is not None:
        current_admin_tasks = list(admin_row.tasks_json or [])
        missing = [t["key"] for t in TASK_CATALOG if t["key"] not in current_admin_tasks]
        if missing:
            admin_row.tasks_json = sanitize_tasks(current_admin_tasks + missing)
            admin_row.updated_at = now
            created = True

    if created:
        await db.commit()
        existing_rows = (
            await db.execute(
                select(RoleDefinition)
                .where(RoleDefinition.tenant_id == tenant_id)
                .order_by(RoleDefinition.is_system.desc(), RoleDefinition.id.asc())
            )
        ).scalars().all()
    return list(existing_rows)


async def get_role_tasks(db: AsyncSession, tenant_id: str, role_name: str) -> list[str]:
    """Return the assigned task keys for `role_name` in `tenant_id`."""
    row = (
        await db.execute(
            select(RoleDefinition).where(
                RoleDefinition.tenant_id == tenant_id,
                RoleDefinition.name == role_name,
            )
        )
    ).scalar_one_or_none()
    if row is not None:
        tasks = list(row.tasks_json or [])
        if role_name == EmployeeRole.ADMIN.value:
            missing = [t["key"] for t in TASK_CATALOG if t["key"] not in tasks]
            if missing:
                tasks = sanitize_tasks(tasks + missing)
                row.tasks_json = tasks
                await db.commit()
        return tasks
    return list(DEFAULT_ROLE_TASKS.get(role_name, []))


async def get_user_tasks(db: AsyncSession, employee: Employee) -> list[str]:
    """Return the effective list of task keys assigned to an employee's role."""
    role_name = employee.effective_role
    return await get_role_tasks(db, employee.tenant_id, role_name)


async def user_has_task(db: AsyncSession, employee: Employee, task_key: str) -> bool:
    """Return True if the employee's assigned role grants `task_key`."""
    tasks = await get_user_tasks(db, employee)
    return task_key in tasks


def require_task(task_key: str) -> Callable[..., Any]:
    """FastAPI dependency factory enforcing that the user's assigned role has `task_key`."""
    from .auth import get_current_user

    async def _task_guard(
        current_user: Employee = Depends(get_current_user),
        db: AsyncSession = Depends(get_db),
    ) -> Employee:
        tasks = await get_user_tasks(db, current_user)
        if task_key not in tasks:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail={
                    "error_code": "PERMISSION_DENIED",
                    "rbac_code": "RBAC_ROLE_VIOLATION",
                    "task_code": "TASK_NOT_ASSIGNED",
                    "role": current_user.effective_role,
                    "required_task": task_key,
                    "message": (
                        f"Role '{current_user.effective_role}' does not have task '{task_key}' assigned."
                    ),
                },
            )
        return current_user

    return _task_guard


async def require_hr_write(
    current_user: Employee = Depends(require_task("hr:write_employees")),
) -> Employee:
    """FastAPI dependency enforcing HR employee write access (Manager & Admin)."""
    return current_user


async def require_hr_admin(
    current_user: Employee = Depends(require_task("hr:terminate_employee")),
) -> Employee:
    """FastAPI dependency enforcing Admin-only HR operations."""
    if current_user.role != EmployeeRole.ADMIN:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={
                "error_code": "PERMISSION_DENIED",
                "rbac_code": "RBAC_ROLE_VIOLATION",
                "role": current_user.effective_role,
                "message": "Only Admin may perform this HR operation.",
            },
        )
    return current_user


ROLE_SEAT_ORDER: tuple[EmployeeRole, ...] = (
    EmployeeRole.ADMIN,
    EmployeeRole.MANAGER,
    EmployeeRole.PURCHASING_OFFICER,
    EmployeeRole.STOREKEEPER,
    EmployeeRole.CASHIER,
)

ROLE_HUMAN_LABELS: dict[str, str] = {
    EmployeeRole.ADMIN.value: "Admin",
    EmployeeRole.MANAGER.value: "Manager",
    EmployeeRole.PURCHASING_OFFICER.value: "Purchasing Officer",
    EmployeeRole.STOREKEEPER.value: "Storekeeper",
    EmployeeRole.CASHIER.value: "Cashier",
}


async def compute_tenant_seat_quotas(
    db: AsyncSession,
    tenant_id: str,
    *,
    exclude_user_id: Optional[int] = None,
) -> TenantSeatQuotaSummary:
    """Compute per-role seat counts and Base Package limits for `tenant_id`."""
    settings = get_settings()
    tenant_row = (
        await db.execute(select(SaasTenant).where(SaasTenant.id == tenant_id))
    ).scalar_one_or_none()
    plan_code = (tenant_row.plan_code if tenant_row and tenant_row.plan_code else "core_full")
    unlimited = settings.is_platform_owner_tenant(tenant_id)
    caps = settings.get_tenant_role_seat_caps(tenant_id, plan_code=plan_code)

    role_defs = (
        await db.execute(select(RoleDefinition).where(RoleDefinition.tenant_id == tenant_id))
    ).scalars().all()
    role_base_map: dict[str, str] = {r.name: r.base_role.value for r in role_defs}

    employees = (
        await db.execute(select(Employee).where(Employee.tenant_id == tenant_id))
    ).scalars().all()

    counts: Counter[str] = Counter()
    for emp in employees:
        if exclude_user_id is not None and emp.id == exclude_user_id:
            continue
        eff = emp.effective_role
        bucket = role_base_map.get(eff, emp.role.value)
        counts[bucket] += 1

    role_quotas: dict[str, RoleSeatQuota] = {}
    total_used = 0
    total_max_accum = 0
    for r_enum in ROLE_SEAT_ORDER:
        r_key = r_enum.value
        used = int(counts.get(r_key, 0))
        total_used += used
        cap = caps.get(r_key)
        if unlimited or cap is None:
            role_quotas[r_key] = RoleSeatQuota(
                role=r_enum,
                used=used,
                max=None,
                remaining=None,
                unlimited=True,
                at_limit=False,
            )
        else:
            rem = max(0, int(cap) - used)
            total_max_accum += int(cap)
            role_quotas[r_key] = RoleSeatQuota(
                role=r_enum,
                used=used,
                max=int(cap),
                remaining=rem,
                unlimited=False,
                at_limit=used >= int(cap),
            )

    return TenantSeatQuotaSummary(
        tenant_id=tenant_id,
        plan_code=plan_code,
        unlimited=unlimited,
        total_used=total_used,
        total_max=None if unlimited else total_max_accum,
        role_quotas=role_quotas,
    )


async def enforce_role_seat_quota(
    db: AsyncSession,
    tenant_id: str,
    target_base_role: EmployeeRole,
    *,
    exclude_user_id: Optional[int] = None,
    additional_needed: int = 1,
) -> TenantSeatQuotaSummary:
    """Raise HTTP 409 `PLAN_SEAT_LIMIT_REACHED` if adding `additional_needed` seats exceeds tenant's role cap."""
    summary = await compute_tenant_seat_quotas(
        db, tenant_id, exclude_user_id=exclude_user_id
    )
    if summary.unlimited:
        return summary

    quota = summary.role_quotas.get(target_base_role.value)
    if quota is not None and not quota.unlimited and quota.max is not None:
        if quota.used + additional_needed > quota.max:
            human_label = ROLE_HUMAN_LABELS.get(target_base_role.value, target_base_role.value)
            plural = "" if quota.max == 1 else "s"
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail={
                    "code": "PLAN_SEAT_LIMIT_REACHED",
                    "error_code": "PLAN_SEAT_LIMIT_REACHED",
                    "role": target_base_role.value,
                    "used": quota.used,
                    "max": quota.max,
                    "plan_code": summary.plan_code,
                    "message": (
                        f"Base package allows at most {quota.max} {human_label} account{plural} "
                        f"per business tenant (currently {quota.used}/{quota.max})."
                    ),
                },
            )
    return summary
