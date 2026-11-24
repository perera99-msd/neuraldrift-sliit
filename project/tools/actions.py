"""Whitelisted dry-run Action API and Human-in-the-Loop Approval Queue execution."""

from __future__ import annotations

from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

try:
    from project.config import get_settings
    from project.erp.models import (
        AgentCase,
        AgentCaseStatus,
        Approval,
        ApprovalStatus,
        EmployeeRole,
        Item,
        MovementType,
        POLine,
        PurchaseOrder,
        PurchaseOrderStatus,
        StockMovement,
        Supplier,
    )
except ImportError:  # pragma: no cover
    from config import get_settings
    from erp.models import (
        AgentCase,
        AgentCaseStatus,
        Approval,
        ApprovalStatus,
        EmployeeRole,
        Item,
        MovementType,
        POLine,
        PurchaseOrder,
        PurchaseOrderStatus,
        StockMovement,
        Supplier,
    )

WHITELISTED_ACTIONS: frozenset[str] = frozenset(
    {
        "CREATE_PO",
        "STOCK_ADJUSTMENT",
        "UPDATE_REORDER_POINT",
        "AMEND_PO_LINE",
    }
)

_DRY_RUN_ALLOWED_ROLES: dict[str, frozenset[str]] = {
    "CREATE_PO": frozenset(
        {
            EmployeeRole.PURCHASING_OFFICER.value,
            EmployeeRole.MANAGER.value,
            EmployeeRole.ADMIN.value,
            "db_agent",
            "orchestrator",
        }
    ),
    "STOCK_ADJUSTMENT": frozenset(
        {
            EmployeeRole.STOREKEEPER.value,
            EmployeeRole.MANAGER.value,
            EmployeeRole.ADMIN.value,
            "db_agent",
            "orchestrator",
        }
    ),
    "UPDATE_REORDER_POINT": frozenset(
        {
            EmployeeRole.PURCHASING_OFFICER.value,
            EmployeeRole.MANAGER.value,
            EmployeeRole.ADMIN.value,
            "db_agent",
            "orchestrator",
        }
    ),
    "AMEND_PO_LINE": frozenset(
        {
            EmployeeRole.STOREKEEPER.value,
            EmployeeRole.PURCHASING_OFFICER.value,
            EmployeeRole.MANAGER.value,
            EmployeeRole.ADMIN.value,
            "db_agent",
            "orchestrator",
        }
    ),
}

_OPEN_PO_STATUSES = (
    PurchaseOrderStatus.DRAFT,
    PurchaseOrderStatus.PENDING_APPROVAL,
    PurchaseOrderStatus.APPROVED,
    PurchaseOrderStatus.PARTIALLY_RECEIVED,
)


class UnauthorizedActionError(Exception):
    """Raised when an action is not whitelisted or a role lacks permission."""


class ActionValidationError(Exception):
    """Raised when action inputs fail ERP business or entity validation."""


class ApprovalRequiredError(Exception):
    """Raised when attempting to execute an action whose approval is still pending."""


def _role_str(role: str | EmployeeRole) -> str:
    return role.value if isinstance(role, EmployeeRole) else str(role)


async def _resolve_item(
    session: AsyncSession, tenant_id: str, item_id: int | None = None, sku: str | None = None
) -> Item:
    if item_id is not None:
        stmt = select(Item).where(Item.tenant_id == tenant_id, Item.id == int(item_id))
    elif sku:
        stmt = select(Item).where(Item.tenant_id == tenant_id, Item.sku == str(sku))
    else:
        raise ActionValidationError("Action payload must include 'item_id' or 'sku'.")
    item = (await session.execute(stmt)).scalar_one_or_none()
    if item is None:
        raise ActionValidationError(f"Item not found (item_id={item_id}, sku={sku}).")
    return item


async def _resolve_supplier(
    session: AsyncSession,
    tenant_id: str,
    supplier_id: int | None = None,
    supplier_name: str | None = None,
    fallback_item_id: int | None = None,
) -> Supplier:
    if supplier_id is not None:
        stmt = select(Supplier).where(Supplier.tenant_id == tenant_id, Supplier.id == int(supplier_id))
        sup = (await session.execute(stmt)).scalar_one_or_none()
        if sup is None:
            raise ActionValidationError(f"Supplier id={supplier_id} not found.")
        return sup

    if supplier_name:
        stmt = select(Supplier).where(
            Supplier.tenant_id == tenant_id, Supplier.name == str(supplier_name)
        )
        sup = (await session.execute(stmt)).scalar_one_or_none()
        if sup is None:
            raise ActionValidationError(f"Supplier '{supplier_name}' not found.")
        return sup

    if fallback_item_id is not None:
        stmt = (
            select(Supplier)
            .join(PurchaseOrder, PurchaseOrder.supplier_id == Supplier.id)
            .join(POLine, POLine.po_id == PurchaseOrder.id)
            .where(
                PurchaseOrder.tenant_id == tenant_id,
                POLine.item_id == fallback_item_id,
            )
            .order_by(PurchaseOrder.created_at.desc())
            .limit(1)
        )
        sup = (await session.execute(stmt)).scalar_one_or_none()
        if sup is not None:
            return sup

    raise ActionValidationError("CREATE_PO payload must specify a valid supplier_id or supplier_name.")


async def dry_run_action(
    session: AsyncSession,
    action_type: str,
    payload: dict[str, Any],
    role: str | EmployeeRole,
    tenant_id: str,
    confidence: float = 1.0,
) -> dict[str, Any]:
    """Validate a whitelisted action and compute its exact before/after diff without writing to DB."""
    if action_type not in WHITELISTED_ACTIONS:
        raise UnauthorizedActionError(
            f"Action '{action_type}' is not in WHITELISTED_ACTIONS ({sorted(WHITELISTED_ACTIONS)})."
        )

    role_name = _role_str(role)
    if role_name not in _DRY_RUN_ALLOWED_ROLES[action_type]:
        raise UnauthorizedActionError(
            f"Role '{role_name}' is not permitted to initiate '{action_type}'."
        )

    settings = get_settings()
    approval_reasons: list[str] = []
    if confidence < settings.CONFIDENCE_APPROVAL_THRESHOLD:
        approval_reasons.append(
            f"confidence ({confidence:.2f}) < threshold ({settings.CONFIDENCE_APPROVAL_THRESHOLD:.2f})"
        )

    if action_type == "CREATE_PO":
        raw_lines = payload.get("lines")
        if not raw_lines:
            if payload.get("sku") or payload.get("item_id"):
                raw_lines = [
                    {
                        "item_id": payload.get("item_id"),
                        "sku": payload.get("sku"),
                        "ordered_qty": payload.get("ordered_qty") or payload.get("quantity"),
                        "unit_price": payload.get("unit_price"),
                    }
                ]
            else:
                raise ActionValidationError("CREATE_PO requires at least one line item.")

        resolved_lines: list[dict[str, Any]] = []
        estimated_cost = 0.0
        for line in raw_lines:
            item = await _resolve_item(
                session, tenant_id, item_id=line.get("item_id"), sku=line.get("sku")
            )
            ordered_qty = int(line.get("ordered_qty") or 0)
            if ordered_qty <= 0:
                raise ActionValidationError(f"ordered_qty must be > 0 for SKU {item.sku}.")
            unit_price = (
                float(line["unit_price"])
                if line.get("unit_price") is not None
                else float(item.unit_cost)
            )
            if unit_price < 0:
                raise ActionValidationError(f"unit_price must be >= 0 for SKU {item.sku}.")
            estimated_cost += ordered_qty * unit_price
            resolved_lines.append(
                {
                    "item_id": item.id,
                    "sku": item.sku,
                    "ordered_qty": ordered_qty,
                    "unit_price": round(unit_price, 2),
                }
            )

        supplier = await _resolve_supplier(
            session,
            tenant_id,
            supplier_id=payload.get("supplier_id"),
            supplier_name=payload.get("supplier_name"),
            fallback_item_id=resolved_lines[0]["item_id"],
        )

        item_ids = [ln["item_id"] for ln in resolved_lines]
        existing_open_ids = (
            await session.execute(
                select(PurchaseOrder.id)
                .join(POLine, POLine.po_id == PurchaseOrder.id)
                .where(
                    PurchaseOrder.tenant_id == tenant_id,
                    PurchaseOrder.status.in_(_OPEN_PO_STATUSES),
                    POLine.item_id.in_(item_ids),
                )
                .distinct()
            )
        ).scalars().all()

        estimated_cost = round(estimated_cost, 2)
        approval_reasons.append("agent_or_dry_run_po_proposal")
        if estimated_cost > settings.PO_APPROVAL_COST_THRESHOLD:
            approval_reasons.append(
                f"estimated_cost (${estimated_cost:.2f}) > threshold (${settings.PO_APPROVAL_COST_THRESHOLD:.2f})"
            )

        before = {
            "supplier_id": supplier.id,
            "supplier_name": supplier.name,
            "existing_open_po_ids": list(existing_open_ids),
        }
        after = {
            "supplier_id": supplier.id,
            "supplier_name": supplier.name,
            "status": PurchaseOrderStatus.PENDING_APPROVAL.value,
            "lines": resolved_lines,
        }
        diff_summary = (
            f"Create PO for supplier '{supplier.name}' with {len(resolved_lines)} line(s) "
            f"(total ${estimated_cost:.2f}) -> status PENDING_APPROVAL."
        )
        normalized_payload = {"supplier_id": supplier.id, "lines": resolved_lines}

    elif action_type == "STOCK_ADJUSTMENT":
        item = await _resolve_item(
            session, tenant_id, item_id=payload.get("item_id"), sku=payload.get("sku")
        )
        qty_change = int(payload.get("qty_change") or 0)
        reason_code = str(payload.get("reason_code") or "").strip()
        if qty_change == 0:
            raise ActionValidationError("qty_change must be non-zero.")
        if not reason_code:
            raise ActionValidationError("STOCK_ADJUSTMENT requires a non-empty reason_code.")
        new_stock = item.stock_qty + qty_change
        if new_stock < 0:
            raise ActionValidationError(
                f"NEGATIVE_STOCK_NOT_ALLOWED: {item.sku} stock {item.stock_qty} + ({qty_change}) < 0."
            )

        estimated_cost = round(abs(qty_change) * item.unit_cost, 2)
        approval_reasons.append("stock_adjustment_requires_manager_approval")
        before = {"item_id": item.id, "sku": item.sku, "stock_qty": item.stock_qty}
        after = {
            "item_id": item.id,
            "sku": item.sku,
            "stock_qty": new_stock,
            "qty_change": qty_change,
            "reason_code": reason_code,
        }
        diff_summary = (
            f"Adjust {item.sku} stock from {item.stock_qty} to {new_stock} "
            f"({qty_change:+d}, reason: {reason_code})."
        )
        normalized_payload = {
            "item_id": item.id,
            "sku": item.sku,
            "qty_change": qty_change,
            "reason_code": reason_code,
        }

    elif action_type == "UPDATE_REORDER_POINT":
        item = await _resolve_item(
            session, tenant_id, item_id=payload.get("item_id"), sku=payload.get("sku")
        )
        if payload.get("reorder_point") is None:
            raise ActionValidationError("UPDATE_REORDER_POINT requires 'reorder_point'.")
        new_rp = int(payload["reorder_point"])
        new_ss = (
            int(payload["safety_stock"])
            if payload.get("safety_stock") is not None
            else item.safety_stock
        )
        if new_rp < 0 or new_ss < 0:
            raise ActionValidationError("reorder_point and safety_stock must be >= 0.")

        estimated_cost = 0.0
        approval_reasons.append("reorder_level_change_requires_manager_approval")
        before = {
            "item_id": item.id,
            "sku": item.sku,
            "reorder_point": item.reorder_point,
            "safety_stock": item.safety_stock,
        }
        after = {
            "item_id": item.id,
            "sku": item.sku,
            "reorder_point": new_rp,
            "safety_stock": new_ss,
        }
        diff_summary = (
            f"Update {item.sku} reorder_point {item.reorder_point} -> {new_rp}, "
            f"safety_stock {item.safety_stock} -> {new_ss}."
        )
        normalized_payload = {
            "item_id": item.id,
            "sku": item.sku,
            "reorder_point": new_rp,
            "safety_stock": new_ss,
        }

    else:  # AMEND_PO_LINE
        po_id = payload.get("po_id")
        if po_id is None:
            raise ActionValidationError("AMEND_PO_LINE requires 'po_id'.")
        po = (
            await session.execute(
                select(PurchaseOrder).where(
                    PurchaseOrder.tenant_id == tenant_id,
                    PurchaseOrder.id == int(po_id),
                )
            )
        ).scalar_one_or_none()
        if po is None:
            raise ActionValidationError(f"PurchaseOrder PO-{po_id} not found.")
        if po.status == PurchaseOrderStatus.CLOSED:
            raise ActionValidationError(f"Cannot amend CLOSED purchase order PO-{po.id}.")

        item = await _resolve_item(
            session, tenant_id, item_id=payload.get("item_id"), sku=payload.get("sku")
        )
        po_line = (
            await session.execute(
                select(POLine).where(
                    POLine.tenant_id == tenant_id,
                    POLine.po_id == po.id,
                    POLine.item_id == item.id,
                )
            )
        ).scalar_one_or_none()
        if po_line is None:
            raise ActionValidationError(f"Item {item.sku} is not present on PO-{po.id}.")

        new_qty = int(payload.get("new_ordered_qty") or payload.get("ordered_qty") or 0)
        if new_qty <= 0:
            raise ActionValidationError("new_ordered_qty must be > 0.")
        new_price = (
            float(payload["new_unit_price"])
            if payload.get("new_unit_price") is not None
            else float(po_line.unit_price)
        )
        if new_price < 0:
            raise ActionValidationError("new_unit_price must be >= 0.")

        estimated_cost = round(abs(new_qty * new_price - po_line.ordered_qty * po_line.unit_price), 2)
        approval_reasons.append("po_line_amendment_requires_approval")
        before = {
            "po_id": po.id,
            "po_line_id": po_line.id,
            "item_id": item.id,
            "sku": item.sku,
            "ordered_qty": po_line.ordered_qty,
            "unit_price": po_line.unit_price,
        }
        after = {
            "po_id": po.id,
            "po_line_id": po_line.id,
            "item_id": item.id,
            "sku": item.sku,
            "ordered_qty": new_qty,
            "unit_price": round(new_price, 2),
        }
        diff_summary = (
            f"Amend PO-{po.id} line ({item.sku}): ordered_qty {po_line.ordered_qty} -> {new_qty}, "
            f"unit_price ${po_line.unit_price:.2f} -> ${new_price:.2f}."
        )
        normalized_payload = {
            "po_id": po.id,
            "po_line_id": po_line.id,
            "item_id": item.id,
            "sku": item.sku,
            "new_ordered_qty": new_qty,
            "new_unit_price": round(new_price, 2),
        }

    return {
        "action_type": action_type,
        "tenant_id": tenant_id,
        "payload": normalized_payload,
        "before": before,
        "after": after,
        "estimated_cost": estimated_cost,
        "confidence": confidence,
        "requires_approval": True,
        "approval_reasons": approval_reasons,
        "diff_summary": diff_summary,
    }


async def submit_action_for_approval(
    session: AsyncSession,
    case_id: str,
    action_type: str,
    dry_run_result: dict[str, Any],
    evidence: list[dict[str, Any]] | dict[str, Any],
    tenant_id: str,
    initiator_role: str = "db_agent",
) -> Approval:
    """Persist a PENDING approval proposal linked to an `AgentCase` without mutating ERP data."""
    if action_type not in WHITELISTED_ACTIONS:
        raise UnauthorizedActionError(f"Action '{action_type}' is not whitelisted.")

    case = (
        await session.execute(
            select(AgentCase).where(AgentCase.case_id == case_id, AgentCase.tenant_id == tenant_id)
        )
    ).scalar_one_or_none()
    if case is None:
        case = AgentCase(
            case_id=case_id,
            tenant_id=tenant_id,
            status=AgentCaseStatus.PENDING_HUMAN,
            initiator_role=initiator_role,
            blackboard_json={"pending_action": action_type},
        )
        session.add(case)
        await session.flush()
    else:
        case.status = AgentCaseStatus.PENDING_HUMAN

    evidence_payload = evidence if isinstance(evidence, dict) else {"evidence": evidence}
    approval = Approval(
        tenant_id=tenant_id,
        case_id=case_id,
        action_type=action_type,
        dry_run_diff_json=dry_run_result,
        evidence_json=evidence_payload,
        status=ApprovalStatus.PENDING,
    )
    session.add(approval)
    await session.commit()
    await session.refresh(approval)
    return approval


def _check_reviewer_authorization(
    action_type: str, reviewer_role: str, estimated_cost: float
) -> None:
    threshold = get_settings().PO_APPROVAL_COST_THRESHOLD
    if reviewer_role in (EmployeeRole.MANAGER.value, EmployeeRole.ADMIN.value):
        return
    if reviewer_role == EmployeeRole.PURCHASING_OFFICER.value:
        if action_type == "AMEND_PO_LINE":
            return
        if action_type == "CREATE_PO" and estimated_cost <= threshold:
            return
    raise UnauthorizedActionError(
        f"Role '{reviewer_role}' is not authorized to execute approved '{action_type}' "
        f"(estimated_cost=${estimated_cost:.2f})."
    )


async def execute_approved_action(
    session: AsyncSession,
    approval_id: str,
    reviewer_id: int,
    reviewer_role: str | EmployeeRole,
    tenant_id: str,
) -> dict[str, Any]:
    """Atomically execute a human-approved proposal and return created/updated record IDs."""
    approval = (
        await session.execute(
            select(Approval).where(
                Approval.approval_id == approval_id,
                Approval.tenant_id == tenant_id,
            )
        )
    ).scalar_one_or_none()
    if approval is None:
        raise ActionValidationError(f"Approval '{approval_id}' not found in tenant '{tenant_id}'.")

    if approval.action_type not in WHITELISTED_ACTIONS:
        raise UnauthorizedActionError(f"Action '{approval.action_type}' is not whitelisted.")

    if approval.status == ApprovalStatus.PENDING:
        raise ApprovalRequiredError(
            f"Approval '{approval_id}' is still PENDING and cannot be executed."
        )
    if approval.status != ApprovalStatus.APPROVED:
        raise UnauthorizedActionError(
            f"Approval '{approval_id}' has status '{approval.status.value}' and cannot be executed."
        )

    diff = approval.dry_run_diff_json or {}
    payload = diff.get("payload") or {}
    estimated_cost = float(diff.get("estimated_cost", 0.0) or 0.0)
    role_name = _role_str(reviewer_role)
    _check_reviewer_authorization(approval.action_type, role_name, estimated_cost)

    if approval.action_type == "CREATE_PO":
        supplier_id = int(payload["supplier_id"])
        lines = payload.get("lines") or []
        if not lines:
            raise ActionValidationError("Approved CREATE_PO payload contains no lines.")

        po = PurchaseOrder(
            tenant_id=tenant_id,
            supplier_id=supplier_id,
            status=PurchaseOrderStatus.PENDING_APPROVAL,
        )
        session.add(po)
        await session.flush()

        line_ids: list[int] = []
        for ln in lines:
            po_line = POLine(
                tenant_id=tenant_id,
                po_id=po.id,
                item_id=int(ln["item_id"]),
                ordered_qty=int(ln["ordered_qty"]),
                unit_price=float(ln["unit_price"]),
            )
            session.add(po_line)
            await session.flush()
            line_ids.append(po_line.id)

        result = {
            "executed": True,
            "action_type": "CREATE_PO",
            "approval_id": approval.approval_id,
            "po_id": po.id,
            "po_status": po.status.value,
            "line_ids": line_ids,
        }

    elif approval.action_type == "STOCK_ADJUSTMENT":
        item = await _resolve_item(
            session, tenant_id, item_id=payload.get("item_id"), sku=payload.get("sku")
        )
        qty_change = int(payload["qty_change"])
        new_qty = item.stock_qty + qty_change
        if new_qty < 0:
            raise ActionValidationError(
                f"NEGATIVE_STOCK_NOT_ALLOWED: {item.sku} stock would become {new_qty}."
            )
        item.stock_qty = new_qty
        movement = StockMovement(
            tenant_id=tenant_id,
            item_id=item.id,
            movement_type=MovementType.ADJUSTMENT,
            qty_change=qty_change,
            actor_id=reviewer_id,
            reason_code=str(payload["reason_code"]),
        )
        session.add(movement)
        await session.flush()
        result = {
            "executed": True,
            "action_type": "STOCK_ADJUSTMENT",
            "approval_id": approval.approval_id,
            "item_id": item.id,
            "sku": item.sku,
            "new_stock_qty": item.stock_qty,
            "movement_id": movement.id,
        }

    elif approval.action_type == "UPDATE_REORDER_POINT":
        item = await _resolve_item(
            session, tenant_id, item_id=payload.get("item_id"), sku=payload.get("sku")
        )
        item.reorder_point = int(payload["reorder_point"])
        if payload.get("safety_stock") is not None:
            item.safety_stock = int(payload["safety_stock"])
        result = {
            "executed": True,
            "action_type": "UPDATE_REORDER_POINT",
            "approval_id": approval.approval_id,
            "item_id": item.id,
            "sku": item.sku,
            "reorder_point": item.reorder_point,
            "safety_stock": item.safety_stock,
        }

    else:  # AMEND_PO_LINE
        po_line = (
            await session.execute(
                select(POLine).where(
                    POLine.tenant_id == tenant_id,
                    POLine.id == int(payload["po_line_id"]),
                )
            )
        ).scalar_one_or_none()
        if po_line is None:
            raise ActionValidationError(f"POLine id={payload.get('po_line_id')} not found.")
        po_line.ordered_qty = int(payload["new_ordered_qty"])
        if payload.get("new_unit_price") is not None:
            po_line.unit_price = float(payload["new_unit_price"])
        result = {
            "executed": True,
            "action_type": "AMEND_PO_LINE",
            "approval_id": approval.approval_id,
            "po_id": po_line.po_id,
            "po_line_id": po_line.id,
            "ordered_qty": po_line.ordered_qty,
            "unit_price": po_line.unit_price,
        }

    if approval.reviewer_id is None:
        approval.reviewer_id = reviewer_id
    await session.commit()
    return result
