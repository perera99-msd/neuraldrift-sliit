"""Dynamic Role-Based Action Management (RBAC) task catalog and enforcement."""

from __future__ import annotations

from typing import Any, Callable

from fastapi import Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from .database import get_db
from .email_service import get_colombo_now
from .models import Employee, EmployeeRole, RoleDefinition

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
]

ALL_TASK_KEYS: frozenset[str] = frozenset(t["key"] for t in TASK_CATALOG)

DEFAULT_ROLE_DESCRIPTIONS: dict[str, str] = {
    EmployeeRole.CASHIER.value: "POS sales & stock check only (unit_cost hidden, 10% max discount)",
    EmployeeRole.STOREKEEPER.value: "Warehouse GRN receiving & PO quantities (unit_cost & unit_price hidden)",
    EmployeeRole.PURCHASING_OFFICER.value: "Suppliers, cost prices, POs & approvals <= $1,000 + PO amendments",
    EmployeeRole.MANAGER.value: "Full operational visibility, W3 anomaly audits & high-value approvals",
    EmployeeRole.ADMIN.value: "Full tenant control, user/role management & audit oversight",
}

DEFAULT_ROLE_TASKS: dict[str, list[str]] = {
    EmployeeRole.CASHIER.value: [
        "dashboard:view",
        "pos:checkout",
        "pos:void_sale",
        "pos:view_sales",
        "pos:agent",
        "inventory:view",
    ],
    EmployeeRole.STOREKEEPER.value: [
        "dashboard:view",
        "inventory:view",
        "inventory:grn_receive",
        "po:view",
    ],
    EmployeeRole.PURCHASING_OFFICER.value: [
        "dashboard:view",
        "pos:view_sales",
        "inventory:view",
        "inventory:view_cost",
        "po:view",
        "po:create",
        "po:approve",
        "traces:view",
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
        "po:view",
        "po:create",
        "po:approve",
        "traces:view",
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
        return list(row.tasks_json or [])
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
