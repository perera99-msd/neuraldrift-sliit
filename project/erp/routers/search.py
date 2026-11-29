"""Universal AI & ERP Search Router (`GET /api/search`).

Searches across all tenant-scoped ERP database entities (Products, Employees,
Categories, Suppliers, Customers, Warehouses, Purchase Orders, Sales Orders,
Sales Invoices), plus registered AI Agents and ERP Modules, returning
one-click navigation targets and module breadcrumbs.
"""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, Query
from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

try:
    from project.config import get_settings
except ImportError:  # pragma: no cover
    from config import get_settings  # type: ignore[no-redef]

from ..auth import get_current_user
from ..database import get_db
from ..models import (
    Customer,
    Employee,
    EmployeeRole,
    Item,
    ItemCategory,
    PurchaseOrder,
    SalesInvoice,
    SalesOrder,
    Supplier,
    Warehouse,
)
from ..rbac import get_user_tasks

router = APIRouter(prefix="/api/search", tags=["Universal Search"])

_AI_AGENTS_INDEX = [
    {
        "id": "agent:orchestrator",
        "title": "Nova — AI Team Lead",
        "subtitle": "Coordinates Pip, Atlas & Sage and pauses orders for your approval",
        "category": "AI Agent",
        "module_path": "AI Agents → Watch Bots Team Up",
        "target_tab": "ai_agents",
        "badge": "Team Lead",
        "keywords": "nova orchestrator langgraph multi agent hitl workflow w1 w2 w3 s4 router coordinator team lead",
    },
    {
        "id": "agent:pos_agent",
        "title": "Pip — Cashier & Counter Bot",
        "subtitle": "Live shelf prices, stock checks, POS sales & 10% discount rule",
        "category": "AI Agent",
        "module_path": "AI Agents → Work With a Bot",
        "target_tab": "ai_agents",
        "badge": "Sales Counter",
        "keywords": "pip pos_agent pos agent checkout cashier discount sale sku counter bot",
    },
    {
        "id": "agent:db_agent",
        "title": "Atlas — Stock & Buying Analyst Bot",
        "subtitle": "Restock forecasts, slow movers, supplier scores & draft Purchase Orders",
        "category": "AI Agent",
        "module_path": "AI Agents → Work With a Bot",
        "target_tab": "ai_agents",
        "badge": "Analytics & Buying",
        "keywords": "atlas db_agent db agent sql sqlglot velocity anomaly w3 reorder procurement analytics stock buying bot",
    },
    {
        "id": "agent:help_agent",
        "title": "Sage — Policy & Receiving Helper Bot",
        "subtitle": "Store handbook answers, 5% GRN overage fixes & privacy shield",
        "category": "AI Agent",
        "module_path": "AI Agents → Work With a Bot",
        "target_tab": "ai_agents",
        "badge": "Support Bot",
        "keywords": "sage help_agent help agent support bot rag bm25 policy grn w2 tolerance manual",
    },
]

_MODULES_INDEX = [
    {"id": "mod:dashboard", "title": "Overview Dashboard", "subtitle": "KPIs, sales velocity & store health", "module_path": "Overview", "target_tab": "dashboard", "keywords": "overview dashboard home kpi"},
    {"id": "mod:ai_agents", "title": "AI Agents Command & Collaboration Hub", "subtitle": "Fleet, Studios, Collaboration Theater & Benchmarks", "module_path": "AI Agents", "target_tab": "ai_agents", "keywords": "ai agents hub studio theater arena benchmark"},
    {"id": "mod:pos", "title": "POS Checkout", "subtitle": "Point of sale terminal & barcode checkout", "module_path": "Operations → POS Checkout", "target_tab": "pos", "keywords": "pos checkout cashier terminal sale"},
    {"id": "mod:inventory", "title": "Products Catalog", "subtitle": "Manage SKUs, stock levels & pricing", "module_path": "Inventory → Products", "target_tab": "inventory", "keywords": "inventory products items sku stock"},
    {"id": "mod:inv_movements", "title": "Stock Movements", "subtitle": "Stock ledger & manual adjustments", "module_path": "Inventory → Stock Movements", "target_tab": "inv_movements", "keywords": "stock movements adjustments ledger"},
    {"id": "mod:inv_warehouses", "title": "Warehouses & Transfers", "subtitle": "Multi-warehouse storage & transfers", "module_path": "Inventory → Warehouses", "target_tab": "inv_warehouses", "keywords": "warehouses locations transfers"},
    {"id": "mod:inv_categories", "title": "Product Categories", "subtitle": "Organize inventory taxonomy", "module_path": "Inventory → Product Categories", "target_tab": "inv_categories", "keywords": "categories taxonomy groups"},
    {"id": "mod:approvals", "title": "Purchase Orders & Approvals", "subtitle": "PO management & HITL approval queue", "module_path": "Purchasing → Purchase Orders", "target_tab": "approvals", "keywords": "purchase orders po approvals hitl queue"},
    {"id": "mod:purchasing_grn", "title": "Goods Receiving (GRN)", "subtitle": "Receive supplier deliveries & 5% tolerance checks", "module_path": "Purchasing → Goods Receiving", "target_tab": "purchasing_grn", "keywords": "grn goods receiving delivery"},
    {"id": "mod:purchasing_suppliers", "title": "Suppliers Directory", "subtitle": "Vendor lead times & reliability", "module_path": "Purchasing → Suppliers", "target_tab": "purchasing_suppliers", "keywords": "suppliers vendors"},
    {"id": "mod:purchasing_bills", "title": "Supplier Bills", "subtitle": "3-way match & vendor payables", "module_path": "Purchasing → Supplier Bills", "target_tab": "purchasing_bills", "keywords": "supplier bills payables"},
    {"id": "mod:purchasing_returns", "title": "Supplier Returns", "subtitle": "Return notes & vendor credits", "module_path": "Purchasing → Supplier Returns", "target_tab": "purchasing_returns", "keywords": "supplier returns debit notes"},
    {"id": "mod:sales_customers", "title": "Customers Directory", "subtitle": "B2B/Retail accounts & credit limits", "module_path": "Sales → Customers", "target_tab": "sales_customers", "keywords": "customers clients crm"},
    {"id": "mod:sales_quotations", "title": "Sales Quotations", "subtitle": "Draft & convert customer quotes", "module_path": "Sales → Quotations", "target_tab": "sales_quotations", "keywords": "quotations quotes estimates"},
    {"id": "mod:sales_orders", "title": "Sales Orders", "subtitle": "Confirm & dispatch orders", "module_path": "Sales → Sales Orders", "target_tab": "sales_orders", "keywords": "sales orders fulfillment"},
    {"id": "mod:sales_invoices", "title": "Invoices & Payments", "subtitle": "Billing & payment collections", "module_path": "Sales → Invoices & Payments", "target_tab": "sales_invoices", "keywords": "invoices billing payments"},
    {"id": "mod:sales_returns", "title": "Customer Returns", "subtitle": "Credit notes & restock returns", "module_path": "Sales → Customer Returns", "target_tab": "sales_returns", "keywords": "customer returns credit notes"},
    {"id": "mod:hr", "title": "Human Resources", "subtitle": "Employees, attendance & leave", "module_path": "Operations → Human Resources", "target_tab": "hr", "keywords": "hr human resources employees staff attendance leave"},
    {"id": "mod:reports", "title": "Reports & Analytics", "subtitle": "Sales, stock & financial reports", "module_path": "Operations → Reports & Analytics", "target_tab": "reports", "keywords": "reports analytics charts"},
    {"id": "mod:rbac", "title": "Role & Access (RBAC)", "subtitle": "5-tier roles & permissions", "module_path": "Administration → Role & Access", "target_tab": "rbac", "keywords": "rbac roles permissions access security"},
    {"id": "mod:traces", "title": "System & Traces", "subtitle": "Agent traces, LLM routing & health", "module_path": "System → System & Traces", "target_tab": "traces", "keywords": "traces logs system diagnostics health"},
]


@router.get("")
async def universal_search(
    q: str = Query("", min_length=0, max_length=120, description="Search text"),
    limit: int = Query(25, ge=5, le=60),
    current_user: Employee = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Search across all tenant-scoped ERP records, AI agents, and modules."""
    query_text = q.strip()
    tenant_id = current_user.tenant_id
    user_tasks = set(await get_user_tasks(db, current_user))
    settings = get_settings()
    is_platform_admin = (
        current_user.role == EmployeeRole.ADMIN
        and settings.is_platform_owner_tenant(tenant_id)
    )
    can_view_hub = "agents:hub_view" in user_tasks

    def _agent_allowed(agent_entry_id: str) -> bool:
        if agent_entry_id == "agent:help_agent":
            return "agents:use_sage" in user_tasks
        if not can_view_hub:
            return False
        if agent_entry_id == "agent:orchestrator":
            return "agents:use_nova" in user_tasks
        if agent_entry_id == "agent:pos_agent":
            return "agents:use_pip" in user_tasks
        if agent_entry_id == "agent:db_agent":
            return "agents:use_atlas" in user_tasks
        return False

    _MODULE_REQ_TASKS: dict[str, list[str]] = {
        "dashboard": ["dashboard:view"],
        "ai_agents": ["agents:hub_view"],
        "pos": ["pos:checkout", "pos:void_sale", "pos:view_sales"],
        "inventory": ["inventory:view", "inventory:edit_items"],
        "inv_movements": ["inventory:view", "inventory:adjust_stock", "inventory:grn_receive"],
        "inv_warehouses": ["inventory:view", "inventory:manage_warehouses"],
        "inv_categories": ["inventory:view", "inventory:edit_items", "inventory:manage_categories"],
        "approvals": ["po:view", "po:create", "po:approve"],
        "purchasing_grn": ["inventory:grn_receive", "po:view"],
        "purchasing_suppliers": ["po:view", "po:create", "purchasing:manage_suppliers"],
        "purchasing_bills": ["po:create", "po:approve", "purchasing:manage_bills"],
        "purchasing_returns": ["inventory:returns", "inventory:grn_receive", "po:create"],
        "sales_customers": ["sales:view", "sales:manage_customers", "pos:checkout"],
        "sales_quotations": ["sales:view", "sales:manage_quotations", "pos:checkout"],
        "sales_orders": ["sales:view", "sales:manage_orders"],
        "sales_invoices": ["sales:view", "sales:manage_invoices"],
        "sales_returns": ["sales:view", "sales:manage_returns"],
        "hr": ["hr:view_employees", "hr:manage_attendance", "hr:approve_leave"],
        "reports": ["reports:view"],
        "rbac": ["rbac:manage_roles", "rbac:manage_users"],
    }

    def _module_allowed(tab_id: str) -> bool:
        if tab_id == "traces":
            return is_platform_admin
        reqs = _MODULE_REQ_TASKS.get(tab_id, [])
        if not reqs:
            return True
        return any(t in user_tasks for t in reqs)

    results: list[dict[str, Any]] = []

    if not query_text:
        for ag in _AI_AGENTS_INDEX:
            if _agent_allowed(ag["id"]):
                item = {k: v for k, v in ag.items() if k != "keywords"}
                if not can_view_hub and ag["id"] == "agent:help_agent":
                    item["target_tab"] = "dashboard"
                    item["module_path"] = "Support Bot (Bottom-Right)"
                results.append(item)
        for mod in _MODULES_INDEX[:8]:
            if _module_allowed(mod["target_tab"]):
                results.append(
                    {
                        "id": mod["id"],
                        "title": mod["title"],
                        "subtitle": mod["subtitle"],
                        "category": "Module",
                        "module_path": mod["module_path"],
                        "target_tab": mod["target_tab"],
                        "badge": "Module",
                    }
                )
        return {"query": "", "total": len(results), "results": results[:limit]}

    ql = query_text.lower()
    pattern = f"%{query_text}%"
    per_table = 5

    # 1. AI Agents (filtered by role's allowed bots)
    for ag in _AI_AGENTS_INDEX:
        if not _agent_allowed(ag["id"]):
            continue
        if ql in ag["title"].lower() or ql in ag["subtitle"].lower() or ql in ag["keywords"]:
            item = {k: v for k, v in ag.items() if k != "keywords"}
            if not can_view_hub and ag["id"] == "agent:help_agent":
                item["target_tab"] = "dashboard"
                item["module_path"] = "Support Bot (Bottom-Right)"
            results.append(item)

    # 2. Modules (filtered by role's allowed modules & platformAdminOnly for traces)
    for mod in _MODULES_INDEX:
        if not _module_allowed(mod["target_tab"]):
            continue
        if ql in mod["title"].lower() or ql in mod["subtitle"].lower() or ql in mod["keywords"]:
            results.append(
                {
                    "id": mod["id"],
                    "title": mod["title"],
                    "subtitle": mod["subtitle"],
                    "category": "Module",
                    "module_path": mod["module_path"],
                    "target_tab": mod["target_tab"],
                    "badge": "Module",
                }
            )

    # 3. Products (Items)
    items_rows = (
        await db.execute(
            select(Item)
            .where(
                Item.tenant_id == tenant_id,
                or_(
                    Item.name.ilike(pattern),
                    Item.sku.ilike(pattern),
                    Item.category.ilike(pattern),
                ),
            )
            .limit(per_table)
        )
    ).scalars().all()
    for it in items_rows:
        results.append(
            {
                "id": f"item:{it.id}",
                "title": it.name,
                "subtitle": f"{it.sku} · {it.category} · Price {float(it.sale_price):,.2f}",
                "category": "Product",
                "module_path": "Inventory → Products",
                "target_tab": "inventory",
                "badge": f"Stock: {it.stock_qty}",
            }
        )

    # 4. Employees / Users (never expose password_hash)
    emp_rows = (
        await db.execute(
            select(Employee)
            .where(
                Employee.tenant_id == tenant_id,
                or_(
                    Employee.username.ilike(pattern),
                    Employee.full_name.ilike(pattern),
                    Employee.email.ilike(pattern),
                    Employee.assigned_role.ilike(pattern),
                ),
            )
            .limit(per_table)
        )
    ).scalars().all()
    for emp in emp_rows:
        display_name = emp.full_name or emp.username
        role_val = emp.assigned_role or (emp.role.value if hasattr(emp.role, "value") else str(emp.role))
        results.append(
            {
                "id": f"emp:{emp.id}",
                "title": display_name,
                "subtitle": f"@{emp.username}" + (f" · {emp.email}" if emp.email else ""),
                "category": "Employee",
                "module_path": "Operations → Human Resources",
                "target_tab": "hr",
                "badge": role_val,
            }
        )

    # 5. Categories
    cat_rows = (
        await db.execute(
            select(ItemCategory)
            .where(
                ItemCategory.tenant_id == tenant_id,
                or_(ItemCategory.name.ilike(pattern), ItemCategory.description.ilike(pattern)),
            )
            .limit(per_table)
        )
    ).scalars().all()
    for cat in cat_rows:
        results.append(
            {
                "id": f"cat:{cat.id}",
                "title": cat.name,
                "subtitle": cat.description or "Product category",
                "category": "Category",
                "module_path": "Inventory → Product Categories",
                "target_tab": "inv_categories",
                "badge": "Category",
            }
        )

    # 6. Suppliers
    sup_rows = (
        await db.execute(
            select(Supplier)
            .where(
                Supplier.tenant_id == tenant_id,
                Supplier.name.ilike(pattern),
            )
            .limit(per_table)
        )
    ).scalars().all()
    for sup in sup_rows:
        results.append(
            {
                "id": f"sup:{sup.id}",
                "title": sup.name,
                "subtitle": f"Lead time {sup.avg_lead_time_days}d",
                "category": "Supplier",
                "module_path": "Purchasing → Suppliers",
                "target_tab": "purchasing_suppliers",
                "badge": f"{int(round(float(sup.reliability_score or 0) * 100))}% rel",
            }
        )

    # 7. Customers
    cust_rows = (
        await db.execute(
            select(Customer)
            .where(
                Customer.tenant_id == tenant_id,
                or_(
                    Customer.name.ilike(pattern),
                    Customer.customer_code.ilike(pattern),
                    Customer.email.ilike(pattern),
                    Customer.phone.ilike(pattern),
                ),
            )
            .limit(per_table)
        )
    ).scalars().all()
    for c in cust_rows:
        results.append(
            {
                "id": f"cust:{c.id}",
                "title": c.name,
                "subtitle": f"{c.customer_code} · {c.customer_type}" + (f" · {c.email}" if c.email else ""),
                "category": "Customer",
                "module_path": "Sales → Customers",
                "target_tab": "sales_customers",
                "badge": c.price_tier or "RETAIL",
            }
        )

    # 8. Warehouses
    wh_rows = (
        await db.execute(
            select(Warehouse)
            .where(
                Warehouse.tenant_id == tenant_id,
                or_(Warehouse.name.ilike(pattern), Warehouse.code.ilike(pattern)),
            )
            .limit(per_table)
        )
    ).scalars().all()
    for wh in wh_rows:
        results.append(
            {
                "id": f"wh:{wh.id}",
                "title": wh.name,
                "subtitle": f"{wh.code}" + (f" · {wh.address}" if wh.address else ""),
                "category": "Warehouse",
                "module_path": "Inventory → Warehouses",
                "target_tab": "inv_warehouses",
                "badge": "Default" if wh.is_default else "Warehouse",
            }
        )

    # 9. Purchase Orders
    po_rows = (
        await db.execute(
            select(PurchaseOrder)
            .where(
                PurchaseOrder.tenant_id == tenant_id,
                or_(PurchaseOrder.po_number.ilike(pattern), PurchaseOrder.notes.ilike(pattern)),
            )
            .limit(per_table)
        )
    ).scalars().all()
    for po in po_rows:
        st = po.status.value if hasattr(po.status, "value") else str(po.status)
        results.append(
            {
                "id": f"po:{po.id}",
                "title": po.po_number or f"PO-{po.id}",
                "subtitle": po.notes or "Purchase Order",
                "category": "Purchase Order",
                "module_path": "Purchasing → Purchase Orders",
                "target_tab": "approvals",
                "badge": st,
            }
        )

    # 10. Sales Orders & Invoices
    so_rows = (
        await db.execute(
            select(SalesOrder)
            .where(SalesOrder.tenant_id == tenant_id, SalesOrder.order_number.ilike(pattern))
            .limit(3)
        )
    ).scalars().all()
    for so in so_rows:
        results.append(
            {
                "id": f"so:{so.id}",
                "title": so.order_number,
                "subtitle": f"Total {float(so.total_amount):,.2f}",
                "category": "Sales Order",
                "module_path": "Sales → Sales Orders",
                "target_tab": "sales_orders",
                "badge": so.status,
            }
        )

    inv_rows = (
        await db.execute(
            select(SalesInvoice)
            .where(SalesInvoice.tenant_id == tenant_id, SalesInvoice.invoice_number.ilike(pattern))
            .limit(3)
        )
    ).scalars().all()
    for inv in inv_rows:
        results.append(
            {
                "id": f"inv:{inv.id}",
                "title": inv.invoice_number,
                "subtitle": f"Total {float(inv.total_amount):,.2f} · Paid {float(inv.amount_paid):,.2f}",
                "category": "Sales Invoice",
                "module_path": "Sales → Invoices & Payments",
                "target_tab": "sales_invoices",
                "badge": inv.status,
            }
        )

    return {
        "query": query_text,
        "total": len(results),
        "results": results[:limit],
    }
