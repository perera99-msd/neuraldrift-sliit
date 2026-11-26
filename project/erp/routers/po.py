"""Purchase Order REST endpoints with lifecycle validation and cost thresholds."""

from __future__ import annotations

from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

try:
    from project.config import get_settings
except ImportError:  # pragma: no cover
    from config import get_settings

from ..auth import can_view_cost, require_approved_onboarding, require_roles
from ..database import get_db
from ..models import (
    Employee,
    EmployeeRole,
    Item,
    POLine,
    PurchaseOrder,
    PurchaseOrderStatus,
    Supplier,
)
from ..schemas import (
    PurchaseOrderCreate,
    PurchaseOrderResponse,
    PurchaseOrderStatusUpdate,
    PurchaseOrderStorekeeperResponse,
)

router = APIRouter(prefix="/api/po", tags=["purchase_orders"])

VALID_PO_TRANSITIONS: dict[PurchaseOrderStatus, set[PurchaseOrderStatus]] = {
    PurchaseOrderStatus.DRAFT: {PurchaseOrderStatus.PENDING_APPROVAL},
    PurchaseOrderStatus.PENDING_APPROVAL: {
        PurchaseOrderStatus.APPROVED,
        PurchaseOrderStatus.DRAFT,
    },
    PurchaseOrderStatus.APPROVED: {
        PurchaseOrderStatus.PARTIALLY_RECEIVED,
        PurchaseOrderStatus.RECEIVED,
    },
    PurchaseOrderStatus.PARTIALLY_RECEIVED: {
        PurchaseOrderStatus.RECEIVED,
        PurchaseOrderStatus.CLOSED,
    },
    PurchaseOrderStatus.RECEIVED: {PurchaseOrderStatus.CLOSED},
    PurchaseOrderStatus.CLOSED: set(),
}


def _serialize_po(
    po: PurchaseOrder, role: EmployeeRole
) -> PurchaseOrderResponse | PurchaseOrderStorekeeperResponse:
    if can_view_cost(role):
        return PurchaseOrderResponse.model_validate(po)
    return PurchaseOrderStorekeeperResponse.model_validate(po)


@router.get("/")
async def list_purchase_orders(
    po_status: Optional[PurchaseOrderStatus] = Query(default=None, alias="status"),
    limit: int = Query(default=100, ge=1, le=500),
    offset: int = Query(default=0, ge=0),
    current_user: Employee = Depends(
        require_roles(
            EmployeeRole.STOREKEEPER,
            EmployeeRole.PURCHASING_OFFICER,
            EmployeeRole.MANAGER,
            EmployeeRole.ADMIN,
        )
    ),
    db: AsyncSession = Depends(get_db),
) -> list[PurchaseOrderResponse | PurchaseOrderStorekeeperResponse]:
    """List purchase orders in the active tenant."""
    stmt = (
        select(PurchaseOrder)
        .options(selectinload(PurchaseOrder.lines))
        .where(PurchaseOrder.tenant_id == current_user.tenant_id)
    )
    if po_status is not None:
        stmt = stmt.where(PurchaseOrder.status == po_status)
    stmt = stmt.order_by(PurchaseOrder.id).offset(offset).limit(limit)
    orders = (await db.execute(stmt)).scalars().all()
    return [_serialize_po(po, current_user.role) for po in orders]


@router.get("/{po_id}")
async def get_purchase_order(
    po_id: int,
    current_user: Employee = Depends(
        require_roles(
            EmployeeRole.STOREKEEPER,
            EmployeeRole.PURCHASING_OFFICER,
            EmployeeRole.MANAGER,
            EmployeeRole.ADMIN,
        )
    ),
    db: AsyncSession = Depends(get_db),
) -> PurchaseOrderResponse | PurchaseOrderStorekeeperResponse:
    """Retrieve a single purchase order with its line items."""
    po = (
        await db.execute(
            select(PurchaseOrder)
            .options(selectinload(PurchaseOrder.lines))
            .where(PurchaseOrder.id == po_id, PurchaseOrder.tenant_id == current_user.tenant_id)
        )
    ).scalar_one_or_none()
    if po is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"error_code": "PO_NOT_FOUND", "po_id": po_id},
        )
    return _serialize_po(po, current_user.role)


@router.post("/", response_model=PurchaseOrderResponse, status_code=status.HTTP_201_CREATED)
async def create_purchase_order(
    payload: PurchaseOrderCreate,
    _onboarding: Employee = Depends(require_approved_onboarding),
    current_user: Employee = Depends(
        require_roles(EmployeeRole.PURCHASING_OFFICER, EmployeeRole.MANAGER, EmployeeRole.ADMIN)
    ),
    db: AsyncSession = Depends(get_db),
) -> PurchaseOrder:
    """Create a new purchase order in DRAFT or PENDING_APPROVAL status."""
    if payload.status not in (PurchaseOrderStatus.DRAFT, PurchaseOrderStatus.PENDING_APPROVAL):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={
                "error_code": "INVALID_PO_STATUS_TRANSITION",
                "policy_code": "PO_INVALID_STATUS",
                "message": "New purchase orders must start in DRAFT or PENDING_APPROVAL status.",
            },
        )

    supplier = (
        await db.execute(
            select(Supplier).where(
                Supplier.id == payload.supplier_id,
                Supplier.tenant_id == current_user.tenant_id,
            )
        )
    ).scalar_one_or_none()
    if supplier is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"error_code": "SUPPLIER_NOT_FOUND", "supplier_id": payload.supplier_id},
        )

    item_ids = sorted({line.item_id for line in payload.lines})
    items_res = await db.execute(
        select(Item.id).where(Item.tenant_id == current_user.tenant_id, Item.id.in_(item_ids))
    )
    found_item_ids = set(items_res.scalars().all())
    missing = [iid for iid in item_ids if iid not in found_item_ids]
    if missing:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"error_code": "ITEM_NOT_FOUND", "item_ids": missing},
        )

    po = PurchaseOrder(
        tenant_id=current_user.tenant_id,
        supplier_id=payload.supplier_id,
        status=payload.status,
    )
    db.add(po)
    await db.flush()

    for line in payload.lines:
        db.add(
            POLine(
                tenant_id=current_user.tenant_id,
                po_id=po.id,
                item_id=line.item_id,
                ordered_qty=line.ordered_qty,
                unit_price=line.unit_price,
            )
        )

    await db.commit()
    return (
        await db.execute(
            select(PurchaseOrder)
            .options(selectinload(PurchaseOrder.lines))
            .where(PurchaseOrder.id == po.id)
        )
    ).scalar_one()


@router.patch("/{po_id}/status", response_model=PurchaseOrderResponse)
async def update_purchase_order_status(
    po_id: int,
    payload: PurchaseOrderStatusUpdate,
    _onboarding: Employee = Depends(require_approved_onboarding),
    current_user: Employee = Depends(
        require_roles(EmployeeRole.PURCHASING_OFFICER, EmployeeRole.MANAGER, EmployeeRole.ADMIN)
    ),
    db: AsyncSession = Depends(get_db),
) -> PurchaseOrder:
    """Transition a purchase order status while enforcing lifecycle and approval thresholds."""
    po = (
        await db.execute(
            select(PurchaseOrder)
            .options(selectinload(PurchaseOrder.lines))
            .where(PurchaseOrder.id == po_id, PurchaseOrder.tenant_id == current_user.tenant_id)
        )
    ).scalar_one_or_none()
    if po is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"error_code": "PO_NOT_FOUND", "po_id": po_id},
        )

    allowed_next = VALID_PO_TRANSITIONS.get(po.status, set())
    if payload.status not in allowed_next:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={
                "error_code": "INVALID_PO_STATUS_TRANSITION",
                "policy_code": "PO_INVALID_STATUS",
                "po_id": po.id,
                "current_status": po.status.value,
                "target_status": payload.status.value,
                "allowed_statuses": sorted(s.value for s in allowed_next),
                "message": (
                    f"Cannot transition PO-{po.id} from {po.status.value} to {payload.status.value}."
                ),
            },
        )

    if (
        po.status == PurchaseOrderStatus.PENDING_APPROVAL
        and payload.status == PurchaseOrderStatus.APPROVED
    ):
        po_total = sum(line.ordered_qty * line.unit_price for line in po.lines)
        threshold = get_settings().PO_APPROVAL_COST_THRESHOLD
        if po_total > threshold and current_user.role == EmployeeRole.PURCHASING_OFFICER:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail={
                    "error_code": "PERMISSION_DENIED",
                    "rbac_code": "RBAC_ROLE_VIOLATION",
                    "po_total": round(po_total, 2),
                    "threshold": threshold,
                    "message": (
                        f"PO-{po.id} total (${po_total:.2f}) exceeds ${threshold:.2f}; "
                        "Manager or Admin approval is required."
                    ),
                },
            )

    po.status = payload.status
    await db.commit()
    return (
        await db.execute(
            select(PurchaseOrder)
            .options(selectinload(PurchaseOrder.lines))
            .where(PurchaseOrder.id == po.id)
        )
    ).scalar_one()
