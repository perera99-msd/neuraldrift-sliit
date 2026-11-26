"""Goods Received Note (GRN) endpoints enforcing the 5% over-receipt tolerance cap (W2)."""

from __future__ import annotations

from collections import defaultdict
import math

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

try:
    from project.config import get_settings
except ImportError:  # pragma: no cover
    from config import get_settings

from ..auth import require_approved_onboarding, require_roles
from ..database import get_db
from ..rbac import require_task
from ..models import (
    Employee,
    EmployeeRole,
    GRNLine,
    GoodsReceivedNote,
    Item,
    MovementType,
    PurchaseOrder,
    PurchaseOrderStatus,
    StockMovement,
)
from ..schemas import GRNCreate, GRNResponse

router = APIRouter(prefix="/api/grn", tags=["grn"])


@router.get("/", response_model=list[GRNResponse])
async def list_grns(
    po_id: int | None = Query(default=None),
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
) -> list[GoodsReceivedNote]:
    """List Goods Received Notes within the active tenant."""
    stmt = (
        select(GoodsReceivedNote)
        .options(selectinload(GoodsReceivedNote.lines))
        .where(GoodsReceivedNote.tenant_id == current_user.tenant_id)
    )
    if po_id is not None:
        stmt = stmt.where(GoodsReceivedNote.po_id == po_id)
    stmt = stmt.order_by(GoodsReceivedNote.id).offset(offset).limit(limit)
    return list((await db.execute(stmt)).scalars().all())


@router.get("/{grn_id}", response_model=GRNResponse)
async def get_grn(
    grn_id: int,
    current_user: Employee = Depends(
        require_roles(
            EmployeeRole.STOREKEEPER,
            EmployeeRole.PURCHASING_OFFICER,
            EmployeeRole.MANAGER,
            EmployeeRole.ADMIN,
        )
    ),
    db: AsyncSession = Depends(get_db),
) -> GoodsReceivedNote:
    """Retrieve a single GRN with its line items."""
    grn = (
        await db.execute(
            select(GoodsReceivedNote)
            .options(selectinload(GoodsReceivedNote.lines))
            .where(
                GoodsReceivedNote.id == grn_id,
                GoodsReceivedNote.tenant_id == current_user.tenant_id,
            )
        )
    ).scalar_one_or_none()
    if grn is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"error_code": "GRN_NOT_FOUND", "grn_id": grn_id},
        )
    return grn


@router.post("/", response_model=GRNResponse, status_code=status.HTTP_201_CREATED)
async def create_grn(
    payload: GRNCreate,
    _onboarding: Employee = Depends(require_approved_onboarding),
    current_user: Employee = Depends(require_task("inventory:grn_receive")),
    db: AsyncSession = Depends(get_db),
) -> GoodsReceivedNote:
    """Record a GRN against an approved PO while enforcing the 5% over-receipt tolerance."""
    po = (
        await db.execute(
            select(PurchaseOrder)
            .options(selectinload(PurchaseOrder.lines))
            .where(
                PurchaseOrder.id == payload.po_id,
                PurchaseOrder.tenant_id == current_user.tenant_id,
            )
        )
    ).scalar_one_or_none()
    if po is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"error_code": "PO_NOT_FOUND", "po_id": payload.po_id},
        )

    if po.status not in (PurchaseOrderStatus.APPROVED, PurchaseOrderStatus.PARTIALLY_RECEIVED):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={
                "error_code": "INVALID_PO_STATUS_FOR_GRN",
                "policy_code": "PO_INVALID_STATUS",
                "po_id": po.id,
                "current_status": po.status.value,
                "message": (
                    f"Cannot receive goods against PO-{po.id} with status {po.status.value}. "
                    "PO must be APPROVED or PARTIALLY_RECEIVED."
                ),
            },
        )

    ordered_by_item: dict[int, int] = defaultdict(int)
    for po_line in po.lines:
        ordered_by_item[po_line.item_id] += po_line.ordered_qty

    prior_stmt = (
        select(GRNLine.item_id, func.coalesce(func.sum(GRNLine.accepted_qty), 0))
        .join(GoodsReceivedNote, GoodsReceivedNote.id == GRNLine.grn_id)
        .where(
            GoodsReceivedNote.po_id == po.id,
            GoodsReceivedNote.tenant_id == current_user.tenant_id,
        )
        .group_by(GRNLine.item_id)
    )
    prior_accepted_by_item: dict[int, int] = defaultdict(
        int, {row[0]: int(row[1]) for row in (await db.execute(prior_stmt)).all()}
    )

    tolerance_pct = get_settings().GRN_OVER_RECEIPT_TOLERANCE_PCT
    incoming_accepted_by_item: dict[int, int] = defaultdict(int)
    resolved_lines: list[tuple[int, int, int, int]] = []

    for line in payload.lines:
        if line.item_id not in ordered_by_item:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail={
                    "error_code": "ITEM_NOT_IN_PO",
                    "po_id": po.id,
                    "item_id": line.item_id,
                },
            )
        accepted_qty = (
            line.accepted_qty
            if line.accepted_qty is not None
            else (line.received_qty - line.rejected_qty)
        )
        if accepted_qty < 0 or accepted_qty + line.rejected_qty != line.received_qty:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail={
                    "error_code": "GRN_QUANTITY_MISMATCH",
                    "item_id": line.item_id,
                    "received_qty": line.received_qty,
                    "accepted_qty": accepted_qty,
                    "rejected_qty": line.rejected_qty,
                    "message": "accepted_qty + rejected_qty must equal received_qty.",
                },
            )

        ordered_qty = ordered_by_item[line.item_id]
        incoming_accepted_by_item[line.item_id] += accepted_qty
        cumulative_accepted = prior_accepted_by_item[line.item_id] + incoming_accepted_by_item[line.item_id]
        max_allowed_qty = int(math.floor(ordered_qty * (1.0 + tolerance_pct / 100.0) + 1e-9))

        if cumulative_accepted > max_allowed_qty:
            variance_pct = round(((cumulative_accepted - ordered_qty) / ordered_qty) * 100.0, 2)
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail={
                    "error_code": "GRN_OVER_RECEIPT_TOLERANCE",
                    "po_id": po.id,
                    "item_id": line.item_id,
                    "ordered_qty": ordered_qty,
                    "received_qty": line.received_qty,
                    "accepted_qty": accepted_qty,
                    "max_allowed_qty": max_allowed_qty,
                    "variance_pct": variance_pct,
                    "tolerance_pct": tolerance_pct,
                    "message": (
                        f"Received/accepted quantity ({cumulative_accepted}) exceeds maximum allowed "
                        f"tolerance of {max_allowed_qty} units ({tolerance_pct:g}% over ordered "
                        f"quantity of {ordered_qty})."
                    ),
                },
            )

        resolved_lines.append((line.item_id, line.received_qty, accepted_qty, line.rejected_qty))

    total_ordered_for_lines = sum(ordered_by_item[iid] for iid in incoming_accepted_by_item)
    total_cum_accepted = sum(
        prior_accepted_by_item[iid] + incoming_accepted_by_item[iid]
        for iid in incoming_accepted_by_item
    )
    overall_variance_pct = (
        round(((total_cum_accepted - total_ordered_for_lines) / total_ordered_for_lines) * 100.0, 2)
        if total_ordered_for_lines > 0
        else 0.0
    )

    received_by = current_user.id
    if payload.received_by is not None and current_user.role in (
        EmployeeRole.MANAGER,
        EmployeeRole.ADMIN,
    ):
        received_by = payload.received_by

    grn = GoodsReceivedNote(
        tenant_id=current_user.tenant_id,
        po_id=po.id,
        received_by=received_by,
        variance_pct=overall_variance_pct,
        notes=payload.notes,
    )
    db.add(grn)
    await db.flush()

    item_ids = list(incoming_accepted_by_item.keys())
    items_res = await db.execute(
        select(Item).where(Item.tenant_id == current_user.tenant_id, Item.id.in_(item_ids))
    )
    items_by_id = {item.id: item for item in items_res.scalars().all()}

    for item_id, received_qty, accepted_qty, rejected_qty in resolved_lines:
        db.add(
            GRNLine(
                tenant_id=current_user.tenant_id,
                grn_id=grn.id,
                item_id=item_id,
                received_qty=received_qty,
                accepted_qty=accepted_qty,
                rejected_qty=rejected_qty,
            )
        )
        if accepted_qty > 0:
            item = items_by_id[item_id]
            item.stock_qty += accepted_qty
            db.add(
                StockMovement(
                    tenant_id=current_user.tenant_id,
                    item_id=item.id,
                    movement_type=MovementType.GRN,
                    qty_change=accepted_qty,
                    actor_id=current_user.id,
                    reason_code=f"GRN_{grn.id}_PO_{po.id}",
                )
            )

    all_lines_fulfilled = all(
        (prior_accepted_by_item[iid] + incoming_accepted_by_item[iid]) >= ordered_qty
        for iid, ordered_qty in ordered_by_item.items()
    )
    po.status = (
        PurchaseOrderStatus.RECEIVED
        if all_lines_fulfilled
        else PurchaseOrderStatus.PARTIALLY_RECEIVED
    )

    await db.commit()
    return (
        await db.execute(
            select(GoodsReceivedNote)
            .options(selectinload(GoodsReceivedNote.lines))
            .where(GoodsReceivedNote.id == grn.id)
        )
    ).scalar_one()
