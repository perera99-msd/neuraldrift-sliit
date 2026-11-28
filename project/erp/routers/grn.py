"""Goods Received Note (GRN) endpoints enforcing the 5% over-receipt tolerance cap (W2)."""

from __future__ import annotations

from collections import defaultdict
from datetime import datetime, time, timezone
import math
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

try:
    from project.config import get_settings
except ImportError:  # pragma: no cover
    from config import get_settings

from ..auth import require_approved_onboarding, require_roles
from ..database import get_db
from ..email_service import get_colombo_now
from ..rbac import require_task
from ..models import (
    Employee,
    EmployeeRole,
    GRNLine,
    GoodsReceivedNote,
    Item,
    MovementType,
    POLine,
    PurchaseOrder,
    PurchaseOrderStatus,
    ReturnNote,
    ReturnNoteLine,
    StockMovement,
    Supplier,
)
from ..schemas import (
    GRNCreate,
    GRNResponse,
    POLineCreate,
    QuickGRNCreate,
    ReturnNoteCreate,
    ReturnNoteResponse,
)
from .po import _next_po_number_candidate, _resolve_po_lines

router = APIRouter(prefix="/api/grn", tags=["grn"])


def _serialize_grn(grn: GoodsReceivedNote) -> GRNResponse:
    res = GRNResponse.model_validate(grn)
    if getattr(grn, "purchase_order", None) is not None:
        res.po_number = grn.purchase_order.po_number or f"PO-{grn.purchase_order.id:06d}"
        if getattr(grn.purchase_order, "supplier", None) is not None:
            res.supplier_name = grn.purchase_order.supplier.name
    return res


@router.get("/", response_model=list[GRNResponse])
async def list_grns(
    po_id: int | None = Query(default=None),
    search: Optional[str] = Query(default=None),
    date_from: Optional[str] = Query(default=None),
    date_to: Optional[str] = Query(default=None),
    sort: str = Query(default="asc"),
    limit: int = Query(default=100, ge=1, le=2000),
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
) -> list[GRNResponse]:
    """List Goods Received Notes within the active tenant with optional search and date filters."""
    stmt = (
        select(GoodsReceivedNote)
        .options(
            selectinload(GoodsReceivedNote.lines),
            selectinload(GoodsReceivedNote.purchase_order).selectinload(PurchaseOrder.supplier),
        )
        .where(GoodsReceivedNote.tenant_id == current_user.tenant_id)
    )
    if po_id is not None:
        stmt = stmt.where(GoodsReceivedNote.po_id == po_id)
    if search and search.strip():
        q = f"%{search.strip()}%"
        stmt = stmt.outerjoin(
            PurchaseOrder, GoodsReceivedNote.po_id == PurchaseOrder.id
        ).outerjoin(
            Supplier, PurchaseOrder.supplier_id == Supplier.id
        ).where(
            or_(
                PurchaseOrder.po_number.ilike(q),
                GoodsReceivedNote.notes.ilike(q),
                Supplier.name.ilike(q),
            )
        )
    if date_from:
        try:
            start_dt = datetime.combine(
                datetime.strptime(date_from, "%Y-%m-%d").date(), time.min, tzinfo=timezone.utc
            )
            stmt = stmt.where(GoodsReceivedNote.received_at >= start_dt)
        except ValueError:
            pass
    if date_to:
        try:
            end_dt = datetime.combine(
                datetime.strptime(date_to, "%Y-%m-%d").date(), time.max, tzinfo=timezone.utc
            )
            stmt = stmt.where(GoodsReceivedNote.received_at <= end_dt)
        except ValueError:
            pass

    if sort.lower() == "desc":
        stmt = stmt.order_by(GoodsReceivedNote.id.desc())
    else:
        stmt = stmt.order_by(GoodsReceivedNote.id.asc())

    stmt = stmt.offset(offset).limit(limit)
    rows = (await db.execute(stmt)).scalars().all()
    return [_serialize_grn(g) for g in rows]


async def _next_return_number(db: AsyncSession, tenant_id: str, offset: int = 0) -> str:
    prefix = f"RN-{get_colombo_now().strftime('%Y%m%d')}-"
    existing = (
        await db.execute(
            select(ReturnNote.return_number).where(
                ReturnNote.tenant_id == tenant_id,
                ReturnNote.return_number.like(f"{prefix}%"),
            )
        )
    ).scalars().all()
    max_seq = 0
    for code in existing:
        if code and code.startswith(prefix):
            tail = code[len(prefix):]
            if tail.isdigit():
                max_seq = max(max_seq, int(tail))
    return f"{prefix}{max_seq + 1 + offset:04d}"


def _serialize_return_note(rn: ReturnNote, po_number: Optional[str] = None) -> ReturnNoteResponse:
    res = ReturnNoteResponse.model_validate(rn)
    if getattr(rn, "supplier", None) is not None:
        res.supplier_name = rn.supplier.name
    if po_number:
        res.po_number = po_number
    elif rn.po_id:
        res.po_number = f"PO-{rn.po_id:06d}"
    return res


@router.get("/returns", response_model=list[ReturnNoteResponse])
async def list_return_notes(
    supplier_id: Optional[int] = Query(default=None),
    search: Optional[str] = Query(default=None),
    date_from: Optional[str] = Query(default=None),
    date_to: Optional[str] = Query(default=None),
    limit: int = Query(default=200, ge=1, le=2000),
    current_user: Employee = Depends(
        require_roles(
            EmployeeRole.STOREKEEPER,
            EmployeeRole.PURCHASING_OFFICER,
            EmployeeRole.MANAGER,
            EmployeeRole.ADMIN,
        )
    ),
    db: AsyncSession = Depends(get_db),
) -> list[ReturnNoteResponse]:
    """List supplier-wise Quality Check Return Notes."""
    stmt = (
        select(ReturnNote)
        .options(selectinload(ReturnNote.lines), selectinload(ReturnNote.supplier))
        .where(ReturnNote.tenant_id == current_user.tenant_id)
    )
    if supplier_id is not None:
        stmt = stmt.where(ReturnNote.supplier_id == supplier_id)
    if search and search.strip():
        q = f"%{search.strip()}%"
        stmt = stmt.outerjoin(Supplier, ReturnNote.supplier_id == Supplier.id).where(
            or_(
                ReturnNote.return_number.ilike(q),
                ReturnNote.notes.ilike(q),
                Supplier.name.ilike(q),
            )
        )
    if date_from:
        try:
            start_dt = datetime.combine(
                datetime.strptime(date_from, "%Y-%m-%d").date(), time.min, tzinfo=timezone.utc
            )
            stmt = stmt.where(ReturnNote.created_at >= start_dt)
        except ValueError:
            pass
    if date_to:
        try:
            end_dt = datetime.combine(
                datetime.strptime(date_to, "%Y-%m-%d").date(), time.max, tzinfo=timezone.utc
            )
            stmt = stmt.where(ReturnNote.created_at <= end_dt)
        except ValueError:
            pass

    rows = (await db.execute(stmt.order_by(ReturnNote.id.desc()).limit(limit))).scalars().all()
    po_ids = [r.po_id for r in rows if r.po_id is not None]
    po_num_map: dict[int, str] = {}
    if po_ids:
        po_rows = (
            await db.execute(select(PurchaseOrder.id, PurchaseOrder.po_number).where(PurchaseOrder.id.in_(po_ids)))
        ).all()
        for pid, pnum in po_rows:
            po_num_map[pid] = pnum or f"PO-{pid:06d}"
    return [_serialize_return_note(r, po_num_map.get(r.po_id) if r.po_id else None) for r in rows]


@router.post("/returns", response_model=ReturnNoteResponse, status_code=status.HTTP_201_CREATED)
async def create_return_note(
    payload: ReturnNoteCreate,
    _onboarding: Employee = Depends(require_approved_onboarding),
    current_user: Employee = Depends(require_task("inventory:grn_receive")),
    db: AsyncSession = Depends(get_db),
) -> ReturnNoteResponse:
    """Record a Quality Check failure: reduce stock, update GRN, and create supplier Return Note."""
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

    grn: GoodsReceivedNote | None = None
    if payload.grn_id is not None:
        grn = (
            await db.execute(
                select(GoodsReceivedNote)
                .options(selectinload(GoodsReceivedNote.lines))
                .where(
                    GoodsReceivedNote.id == payload.grn_id,
                    GoodsReceivedNote.tenant_id == current_user.tenant_id,
                )
            )
        ).scalar_one_or_none()
        if grn is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail={"error_code": "GRN_NOT_FOUND", "grn_id": payload.grn_id},
            )

    item_ids = sorted({ln.item_id for ln in payload.lines})
    items_by_id = {
        it.id: it
        for it in (
            await db.execute(
                select(Item).where(Item.tenant_id == current_user.tenant_id, Item.id.in_(item_ids))
            )
        ).scalars().all()
    }
    missing = [iid for iid in item_ids if iid not in items_by_id]
    if missing:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"error_code": "ITEM_NOT_FOUND", "item_ids": missing},
        )

    req_by_item: dict[int, int] = defaultdict(int)
    for ln in payload.lines:
        req_by_item[ln.item_id] += ln.returned_qty
    for iid, qty in req_by_item.items():
        it = items_by_id[iid]
        if it.stock_qty < qty:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail={
                    "error_code": "INSUFFICIENT_STOCK_FOR_RETURN",
                    "sku": it.sku,
                    "available_qty": it.stock_qty,
                    "requested_return": qty,
                    "message": f"Cannot return {qty} of {it.sku}; only {it.stock_qty} in stock.",
                },
            )

    all_reasons = list(dict.fromkeys([r.strip() for r in payload.reasons if r.strip()]))
    for ln in payload.lines:
        for r in ln.reasons:
            if r.strip() and r.strip() not in all_reasons:
                all_reasons.append(r.strip())

    total_qty = sum(ln.returned_qty for ln in payload.lines)
    rn: ReturnNote | None = None
    for attempt in range(10):
        cand_no = await _next_return_number(db, current_user.tenant_id, offset=attempt)
        try:
            async with db.begin_nested():
                rn = ReturnNote(
                    tenant_id=current_user.tenant_id,
                    return_number=cand_no,
                    supplier_id=supplier.id,
                    grn_id=grn.id if grn else None,
                    po_id=grn.po_id if grn else None,
                    reasons_json=all_reasons,
                    notes=payload.notes.strip(),
                    total_returned_qty=total_qty,
                    created_by=current_user.id,
                )
                db.add(rn)
                await db.flush()
            break
        except IntegrityError:
            rn = None
            continue

    if rn is None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={"error_code": "RETURN_NUMBER_CONFLICT", "message": "Could not allocate Return Note number."},
        )

    grn_line_by_item = {gl.item_id: gl for gl in grn.lines} if grn else {}

    for ln in payload.lines:
        it = items_by_id[ln.item_id]
        line_reasons = [r.strip() for r in ln.reasons if r.strip()] or all_reasons
        db.add(
            ReturnNoteLine(
                tenant_id=current_user.tenant_id,
                return_note_id=rn.id,
                item_id=it.id,
                returned_qty=ln.returned_qty,
                unit_cost=it.unit_cost,
                reasons_json=line_reasons,
            )
        )
        # Reduce stock and log RETURN movement
        it.stock_qty -= ln.returned_qty
        db.add(
            StockMovement(
                tenant_id=current_user.tenant_id,
                item_id=it.id,
                movement_type=MovementType.RETURN,
                qty_change=-ln.returned_qty,
                actor_id=current_user.id,
                reason_code=f"QC_RETURN_{rn.return_number}",
            )
        )
        # Update linked GRN line if present
        if it.id in grn_line_by_item:
            gl = grn_line_by_item[it.id]
            deduct = min(gl.accepted_qty, ln.returned_qty)
            gl.accepted_qty -= deduct
            gl.rejected_qty += deduct

    if grn is not None:
        tag = f"[QC Return {rn.return_number}: {', '.join(all_reasons) or 'Quality Fail'}]"
        grn.notes = f"{grn.notes or ''} {tag}".strip()

    await db.commit()
    loaded = (
        await db.execute(
            select(ReturnNote)
            .options(selectinload(ReturnNote.lines), selectinload(ReturnNote.supplier))
            .where(ReturnNote.id == rn.id)
        )
    ).scalar_one()
    po_num = None
    if loaded.po_id:
        po_num = (
            await db.execute(select(PurchaseOrder.po_number).where(PurchaseOrder.id == loaded.po_id))
        ).scalar_one_or_none()
    return _serialize_return_note(loaded, po_num)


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

    for idx, (item_id, received_qty, accepted_qty, rejected_qty) in enumerate(resolved_lines):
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
        item = items_by_id[item_id]
        src_line = payload.lines[idx]
        if src_line.sale_price is not None:
            item.sale_price = src_line.sale_price
        if src_line.extra_prices_json is not None:
            item.extra_prices_json = [t.model_dump() for t in src_line.extra_prices_json]
        if accepted_qty > 0:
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
    loaded = (
        await db.execute(
            select(GoodsReceivedNote)
            .options(
                selectinload(GoodsReceivedNote.lines),
                selectinload(GoodsReceivedNote.purchase_order).selectinload(PurchaseOrder.supplier),
            )
            .where(GoodsReceivedNote.id == grn.id)
        )
    ).scalar_one()
    return _serialize_grn(loaded)


@router.post("/quick", response_model=GRNResponse, status_code=status.HTTP_201_CREATED)
async def create_quick_grn(
    payload: QuickGRNCreate,
    _onboarding: Employee = Depends(require_approved_onboarding),
    current_user: Employee = Depends(require_task("inventory:grn_receive")),
    db: AsyncSession = Depends(get_db),
) -> GRNResponse:
    """Create a Manual / Quick GRN (supports existing & new items) without a prior PO."""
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

    po_line_inputs = [
        POLineCreate(
            item_id=ln.item_id,
            ordered_qty=ln.received_qty,
            unit_price=ln.unit_price,
            new_item_sku=ln.new_item_sku,
            new_item_name=ln.new_item_name,
            new_item_category=ln.new_item_category,
            new_item_sale_price=ln.sale_price,
        )
        for ln in payload.lines
    ]
    resolved_po_lines = await _resolve_po_lines(db, current_user.tenant_id, po_line_inputs)

    po: PurchaseOrder | None = None
    for attempt in range(10):
        candidate_no = await _next_po_number_candidate(db, current_user.tenant_id, offset=attempt)
        try:
            async with db.begin_nested():
                po = PurchaseOrder(
                    tenant_id=current_user.tenant_id,
                    po_number=candidate_no,
                    supplier_id=supplier.id,
                    status=PurchaseOrderStatus.RECEIVED,
                    notes=f"[Quick GRN] {(payload.notes or '').strip()}".strip(),
                    created_by=current_user.id,
                )
                db.add(po)
                await db.flush()
            break
        except IntegrityError:
            po = None
            continue

    if po is None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={"error_code": "PO_NUMBER_CONFLICT", "message": "Could not allocate PO number."},
        )

    for r_item_id, r_qty, r_price in resolved_po_lines:
        db.add(
            POLine(
                tenant_id=current_user.tenant_id,
                po_id=po.id,
                item_id=r_item_id,
                ordered_qty=r_qty,
                unit_price=r_price,
            )
        )

    grn = GoodsReceivedNote(
        tenant_id=current_user.tenant_id,
        po_id=po.id,
        received_by=current_user.id,
        variance_pct=0.0,
        notes=(payload.notes or "Quick GRN").strip(),
    )
    db.add(grn)
    await db.flush()

    item_ids = list({r[0] for r in resolved_po_lines})
    items_by_id = {
        it.id: it
        for it in (
            await db.execute(
                select(Item).where(Item.tenant_id == current_user.tenant_id, Item.id.in_(item_ids))
            )
        ).scalars().all()
    }

    for idx, (r_item_id, r_qty, _r_price) in enumerate(resolved_po_lines):
        rej = max(0, min(r_qty, payload.lines[idx].rejected_qty))
        acc = r_qty - rej
        db.add(
            GRNLine(
                tenant_id=current_user.tenant_id,
                grn_id=grn.id,
                item_id=r_item_id,
                received_qty=r_qty,
                accepted_qty=acc,
                rejected_qty=rej,
            )
        )
        src_qline = payload.lines[idx]
        item = items_by_id[r_item_id]
        if src_qline.sale_price is not None:
            item.sale_price = src_qline.sale_price
        if src_qline.extra_prices_json is not None:
            item.extra_prices_json = [t.model_dump() for t in src_qline.extra_prices_json]
        if acc > 0:
            item.stock_qty += acc
            db.add(
                StockMovement(
                    tenant_id=current_user.tenant_id,
                    item_id=item.id,
                    movement_type=MovementType.GRN,
                    qty_change=acc,
                    actor_id=current_user.id,
                    reason_code=f"QUICK_GRN_{grn.id}_PO_{po.id}",
                )
            )

    await db.commit()
    loaded = (
        await db.execute(
            select(GoodsReceivedNote)
            .options(
                selectinload(GoodsReceivedNote.lines),
                selectinload(GoodsReceivedNote.purchase_order).selectinload(PurchaseOrder.supplier),
            )
            .where(GoodsReceivedNote.id == grn.id)
        )
    ).scalar_one()
    return _serialize_grn(loaded)
