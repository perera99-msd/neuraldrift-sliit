"""Purchasing Suite REST endpoints: Supplier Bills (3-Way Match), Payments & Return Note Status."""

from __future__ import annotations

from datetime import timedelta
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from ..auth import require_approved_onboarding, require_roles
from ..database import get_db
from ..email_service import get_colombo_now
from ..models import (
    Employee,
    EmployeeRole,
    GoodsReceivedNote,
    PurchaseOrder,
    ReturnNote,
    Supplier,
    SupplierBill,
)
from ..rbac import require_task
from ..schemas import (
    ReturnNoteResponse,
    ReturnNoteStatusUpdate,
    SupplierBillCreate,
    SupplierBillPaymentPayload,
    SupplierBillResponse,
    SupplierBillUpdate,
)

router = APIRouter(prefix="/api/purchasing", tags=["purchasing"])


async def _next_bill_number(db: AsyncSession, tenant_id: str) -> str:
    prefix = f"BILL-{get_colombo_now().strftime('%Y%m%d')}-"
    codes = (
        await db.execute(
            select(SupplierBill.bill_number).where(
                SupplierBill.tenant_id == tenant_id,
                SupplierBill.bill_number.like(f"{prefix}%"),
            )
        )
    ).scalars().all()
    seq = 0
    for c in codes:
        tail = c[len(prefix):]
        if tail.isdigit():
            seq = max(seq, int(tail))
    return f"{prefix}{seq + 1:04d}"


async def _compute_three_way_match(
    db: AsyncSession,
    tenant_id: str,
    po_id: Optional[int],
    grn_id: Optional[int],
    subtotal: float,
) -> str:
    """Compare billed subtotal against linked PO / accepted GRN valuation."""
    if po_id is None:
        return "DIRECT"
    po = (
        await db.execute(
            select(PurchaseOrder)
            .options(selectinload(PurchaseOrder.lines))
            .where(PurchaseOrder.id == po_id, PurchaseOrder.tenant_id == tenant_id)
        )
    ).scalar_one_or_none()
    if po is None:
        return "DIRECT"

    price_by_item = {ln.item_id: float(ln.unit_price) for ln in po.lines}
    po_expected = sum(float(ln.ordered_qty) * float(ln.unit_price) for ln in po.lines)

    if grn_id is not None:
        grn = (
            await db.execute(
                select(GoodsReceivedNote)
                .options(selectinload(GoodsReceivedNote.lines))
                .where(GoodsReceivedNote.id == grn_id, GoodsReceivedNote.tenant_id == tenant_id)
            )
        ).scalar_one_or_none()
        if grn is not None:
            grn_expected = sum(
                float(gl.accepted_qty) * price_by_item.get(gl.item_id, 0.0) for gl in grn.lines
            )
            return "MATCHED" if abs(subtotal - grn_expected) <= max(1.0, grn_expected * 0.01) else "VARIANCE"

    return "MATCHED" if abs(subtotal - po_expected) <= max(1.0, po_expected * 0.01) else "VARIANCE"


async def _enrich_bills(
    db: AsyncSession, tenant_id: str, rows: list[SupplierBill]
) -> list[SupplierBillResponse]:
    if not rows:
        return []
    sup_ids = {r.supplier_id for r in rows}
    po_ids = {r.po_id for r in rows if r.po_id is not None}
    sup_map = {
        s.id: s.name
        for s in (
            await db.execute(select(Supplier).where(Supplier.id.in_(sup_ids), Supplier.tenant_id == tenant_id))
        )
        .scalars()
        .all()
    }
    po_map: dict[int, str] = {}
    if po_ids:
        for pid, pnum in (
            await db.execute(
                select(PurchaseOrder.id, PurchaseOrder.po_number).where(
                    PurchaseOrder.id.in_(po_ids), PurchaseOrder.tenant_id == tenant_id
                )
            )
        ).all():
            po_map[pid] = pnum or f"PO-{pid:06d}"

    out: list[SupplierBillResponse] = []
    for r in rows:
        dto = SupplierBillResponse.model_validate(r)
        dto.supplier_name = sup_map.get(r.supplier_id, "")
        dto.po_number = po_map.get(r.po_id) if r.po_id else None
        dto.balance_due = round(max(0.0, float(r.total_amount) - float(r.amount_paid)), 2)
        out.append(dto)
    return out


@router.get("/bills", response_model=list[SupplierBillResponse])
async def list_supplier_bills(
    supplier_id: Optional[int] = Query(default=None),
    status_filter: Optional[str] = Query(default=None),
    search: Optional[str] = Query(default=None),
    limit: int = Query(default=200, ge=1, le=1000),
    current_user: Employee = Depends(
        require_roles(
            EmployeeRole.PURCHASING_OFFICER,
            EmployeeRole.MANAGER,
            EmployeeRole.ADMIN,
        )
    ),
    db: AsyncSession = Depends(get_db),
) -> list[SupplierBillResponse]:
    """List vendor bills and payables (restricted from Cashier and Storekeeper)."""
    stmt = select(SupplierBill).where(SupplierBill.tenant_id == current_user.tenant_id)
    if supplier_id is not None:
        stmt = stmt.where(SupplierBill.supplier_id == supplier_id)
    if status_filter and status_filter.upper() != "ALL":
        stmt = stmt.where(func.upper(SupplierBill.status) == status_filter.upper())
    if search and search.strip():
        q = f"%{search.strip()}%"
        stmt = stmt.outerjoin(Supplier, Supplier.id == SupplierBill.supplier_id).where(
            or_(
                SupplierBill.bill_number.ilike(q),
                SupplierBill.vendor_invoice_ref.ilike(q),
                Supplier.name.ilike(q),
            )
        )
    rows = list((await db.execute(stmt.order_by(SupplierBill.id.desc()).limit(limit))).scalars().all())
    return await _enrich_bills(db, current_user.tenant_id, rows)


@router.post("/bills", response_model=SupplierBillResponse, status_code=status.HTTP_201_CREATED)
async def create_supplier_bill(
    payload: SupplierBillCreate,
    _onboarding: Employee = Depends(require_approved_onboarding),
    current_user: Employee = Depends(require_task("purchasing:manage_bills")),
    db: AsyncSession = Depends(get_db),
) -> SupplierBillResponse:
    """Create a new supplier bill with automatic PO/GRN 3-way match verification."""
    sup = (
        await db.execute(
            select(Supplier).where(
                Supplier.id == payload.supplier_id,
                Supplier.tenant_id == current_user.tenant_id,
            )
        )
    ).scalar_one_or_none()
    if sup is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"error_code": "SUPPLIER_NOT_FOUND", "supplier_id": payload.supplier_id},
        )
    now_dt = get_colombo_now()
    issue_dt = payload.issue_date.strip() or now_dt.strftime("%Y-%m-%d")
    due_dt = payload.due_date.strip() or (now_dt + timedelta(days=30)).strftime("%Y-%m-%d")
    total_amount = round(float(payload.subtotal) + float(payload.tax_amount), 2)
    match_status = await _compute_three_way_match(
        db, current_user.tenant_id, payload.po_id, payload.grn_id, payload.subtotal
    )

    bill = SupplierBill(
        tenant_id=current_user.tenant_id,
        bill_number=await _next_bill_number(db, current_user.tenant_id),
        vendor_invoice_ref=payload.vendor_invoice_ref.strip(),
        supplier_id=sup.id,
        po_id=payload.po_id,
        grn_id=payload.grn_id,
        issue_date=issue_dt,
        due_date=due_dt,
        subtotal=round(float(payload.subtotal), 2),
        tax_amount=round(float(payload.tax_amount), 2),
        total_amount=total_amount,
        amount_paid=0.0,
        match_status=match_status,
        status=payload.status.strip().upper() or "POSTED",
        notes=payload.notes.strip(),
        created_by=current_user.id,
    )
    db.add(bill)
    await db.commit()
    await db.refresh(bill)
    return (await _enrich_bills(db, current_user.tenant_id, [bill]))[0]


@router.put("/bills/{bill_id}", response_model=SupplierBillResponse)
async def update_supplier_bill(
    bill_id: int,
    payload: SupplierBillUpdate,
    _onboarding: Employee = Depends(require_approved_onboarding),
    current_user: Employee = Depends(require_task("purchasing:manage_bills")),
    db: AsyncSession = Depends(get_db),
) -> SupplierBillResponse:
    """Update supplier bill details or void an unpaid bill."""
    bill = (
        await db.execute(
            select(SupplierBill).where(
                SupplierBill.id == bill_id, SupplierBill.tenant_id == current_user.tenant_id
            )
        )
    ).scalar_one_or_none()
    if bill is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"error_code": "BILL_NOT_FOUND", "bill_id": bill_id},
        )
    if payload.vendor_invoice_ref is not None:
        bill.vendor_invoice_ref = payload.vendor_invoice_ref.strip()
    if payload.issue_date is not None:
        bill.issue_date = payload.issue_date.strip()
    if payload.due_date is not None:
        bill.due_date = payload.due_date.strip()
    if payload.subtotal is not None:
        bill.subtotal = round(float(payload.subtotal), 2)
    if payload.tax_amount is not None:
        bill.tax_amount = round(float(payload.tax_amount), 2)
    bill.total_amount = round(float(bill.subtotal) + float(bill.tax_amount), 2)
    if payload.subtotal is not None:
        bill.match_status = await _compute_three_way_match(
            db, current_user.tenant_id, bill.po_id, bill.grn_id, bill.subtotal
        )
    if payload.notes is not None:
        bill.notes = payload.notes.strip()
    if payload.status is not None:
        bill.status = payload.status.strip().upper()
    await db.commit()
    await db.refresh(bill)
    return (await _enrich_bills(db, current_user.tenant_id, [bill]))[0]


@router.post("/bills/{bill_id}/pay", response_model=SupplierBillResponse)
async def record_supplier_bill_payment(
    bill_id: int,
    payload: SupplierBillPaymentPayload,
    _onboarding: Employee = Depends(require_approved_onboarding),
    current_user: Employee = Depends(require_task("purchasing:manage_bills")),
    db: AsyncSession = Depends(get_db),
) -> SupplierBillResponse:
    """Record a partial or full outgoing payment against a supplier bill."""
    bill = (
        await db.execute(
            select(SupplierBill).where(
                SupplierBill.id == bill_id, SupplierBill.tenant_id == current_user.tenant_id
            )
        )
    ).scalar_one_or_none()
    if bill is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"error_code": "BILL_NOT_FOUND", "bill_id": bill_id},
        )
    if bill.status == "VOID":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={"error_code": "BILL_VOIDED", "message": "Cannot pay a voided supplier bill."},
        )
    remaining = round(max(0.0, float(bill.total_amount) - float(bill.amount_paid)), 2)
    if payload.amount > remaining + 0.01:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={
                "error_code": "OVERPAYMENT_NOT_ALLOWED",
                "message": f"Payment ({payload.amount:.2f}) exceeds remaining balance ({remaining:.2f}).",
            },
        )
    bill.amount_paid = round(min(float(bill.total_amount), float(bill.amount_paid) + float(payload.amount)), 2)
    bill.payment_method = payload.payment_method.strip().upper()
    bill.payment_reference = payload.payment_reference.strip()
    bill.status = "PAID" if bill.amount_paid >= float(bill.total_amount) - 0.01 else "PARTIALLY_PAID"
    await db.commit()
    await db.refresh(bill)
    return (await _enrich_bills(db, current_user.tenant_id, [bill]))[0]


@router.delete("/bills/{bill_id}")
async def delete_supplier_bill(
    bill_id: int,
    _onboarding: Employee = Depends(require_approved_onboarding),
    current_user: Employee = Depends(require_task("purchasing:manage_bills")),
    db: AsyncSession = Depends(get_db),
) -> dict[str, str | int]:
    """Delete an unpaid DRAFT/VOID supplier bill."""
    bill = (
        await db.execute(
            select(SupplierBill).where(
                SupplierBill.id == bill_id, SupplierBill.tenant_id == current_user.tenant_id
            )
        )
    ).scalar_one_or_none()
    if bill is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"error_code": "BILL_NOT_FOUND", "bill_id": bill_id},
        )
    if float(bill.amount_paid) > 0:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={"error_code": "BILL_HAS_PAYMENTS", "message": "Cannot delete a bill with recorded payments."},
        )
    await db.delete(bill)
    await db.commit()
    return {"status": "deleted", "bill_id": bill_id}


@router.put("/returns/{return_id}/status", response_model=ReturnNoteResponse)
async def update_return_note_status(
    return_id: int,
    payload: ReturnNoteStatusUpdate,
    _onboarding: Employee = Depends(require_approved_onboarding),
    current_user: Employee = Depends(
        require_roles(
            EmployeeRole.STOREKEEPER,
            EmployeeRole.PURCHASING_OFFICER,
            EmployeeRole.MANAGER,
            EmployeeRole.ADMIN,
        )
    ),
    db: AsyncSession = Depends(get_db),
) -> ReturnNoteResponse:
    """Update supplier credit/replacement resolution status on a Supplier Return Note."""
    rn = (
        await db.execute(
            select(ReturnNote)
            .options(selectinload(ReturnNote.lines), selectinload(ReturnNote.supplier))
            .where(ReturnNote.id == return_id, ReturnNote.tenant_id == current_user.tenant_id)
        )
    ).scalar_one_or_none()
    if rn is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"error_code": "RETURN_NOTE_NOT_FOUND", "return_id": return_id},
        )
    allowed = {"PENDING_CREDIT", "CREDITED", "REPLACED", "CANCELLED"}
    clean_st = payload.status.strip().upper()
    if clean_st not in allowed:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail={"error_code": "INVALID_RETURN_STATUS", "allowed": sorted(allowed)},
        )
    rn.status = clean_st
    if payload.notes is not None:
        rn.notes = payload.notes.strip()
    await db.commit()
    await db.refresh(rn)

    res = ReturnNoteResponse.model_validate(rn)
    if getattr(rn, "supplier", None) is not None:
        res.supplier_name = rn.supplier.name
    if rn.po_id:
        res.po_number = f"PO-{rn.po_id:06d}"
    return res
