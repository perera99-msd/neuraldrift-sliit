"""Sales Module (Order-to-Cash) REST endpoints: Customers, Quotations, Orders, Invoices & Returns."""

from __future__ import annotations

from datetime import timedelta
import os
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

try:
    from project.config import get_settings
except ImportError:  # pragma: no cover
    from config import get_settings  # type: ignore[no-redef]

from ..auth import get_current_user, require_approved_onboarding
from ..database import get_db
from ..email_service import get_colombo_now
from ..models import (
    Customer,
    CustomerReturn,
    CustomerReturnLine,
    Employee,
    EmployeeRole,
    Item,
    MovementType,
    SalesInvoice,
    SalesInvoiceLine,
    SalesOrder,
    SalesOrderLine,
    SalesQuotation,
    SalesQuotationLine,
    StockMovement,
    Warehouse,
    WarehouseStock,
    utc_now,
)
from ..rbac import require_task
from ..schemas import (
    CustomerCreate,
    CustomerResponse,
    CustomerReturnCreate,
    CustomerReturnResponse,
    CustomerReturnUpdate,
    CustomerUpdate,
    SalesDocLineInput,
    SalesDocLineResponse,
    SalesInvoiceCreate,
    SalesInvoicePaymentPayload,
    SalesInvoiceResponse,
    SalesInvoiceUpdate,
    SalesOrderCreate,
    SalesOrderResponse,
    SalesOrderUpdate,
    SalesQuotationCreate,
    SalesQuotationResponse,
    SalesQuotationUpdate,
)
from .warehouses import ensure_default_warehouses

router = APIRouter(prefix="/api/sales", tags=["sales"])


async def _next_seq_code(db: AsyncSession, model_cls: type, col_attr, tenant_id: str, prefix_tag: str) -> str:
    prefix = f"{prefix_tag}-{get_colombo_now().strftime('%Y%m%d')}-"
    codes = (
        await db.execute(
            select(col_attr).where(
                model_cls.tenant_id == tenant_id,
                col_attr.like(f"{prefix}%"),
            )
        )
    ).scalars().all()
    seq = 0
    for c in codes:
        if c and c.startswith(prefix):
            tail = c[len(prefix):]
            if tail.isdigit():
                seq = max(seq, int(tail))
    return f"{prefix}{seq + 1:04d}"


async def _next_customer_code(db: AsyncSession, tenant_id: str) -> str:
    codes = (
        await db.execute(select(Customer.customer_code).where(Customer.tenant_id == tenant_id))
    ).scalars().all()
    seq = 0
    for c in codes:
        if c and c.startswith("CUST-"):
            tail = c[5:]
            if tail.isdigit():
                seq = max(seq, int(tail))
    return f"CUST-{seq + 1:04d}"


def _resolve_item_tier_price(item: Item, price_tier: str) -> float:
    """Use customer's configured price tier if present on the item, else retail `sale_price`."""
    clean_tier = (price_tier or "").strip().lower()
    if clean_tier and isinstance(item.extra_prices_json, list):
        for entry in item.extra_prices_json:
            if isinstance(entry, dict) and str(entry.get("label", "")).strip().lower() == clean_tier:
                try:
                    return float(entry.get("price", item.sale_price))
                except (TypeError, ValueError):
                    pass
    return float(item.sale_price)


def _enforce_cashier_discount(user: Employee, discount_pct: float) -> None:
    max_pct = get_settings().DISCOUNT_POLICY_MAX_PCT
    if user.role == EmployeeRole.CASHIER and discount_pct > max_pct:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={
                "error_code": "DISCOUNT_OFF_POLICY",
                "message": f"Cashier discount ({discount_pct}%) cannot exceed {max_pct}%. Manager/Admin required.",
            },
        )


def _calc_totals(lines: list[tuple[int, float]], discount_pct: float, tax_pct: float) -> tuple[float, float]:
    subtotal = round(sum(qty * price for qty, price in lines), 2)
    after_disc = subtotal * (1.0 - max(0.0, min(100.0, discount_pct)) / 100.0)
    total = round(after_disc * (1.0 + max(0.0, tax_pct) / 100.0), 2)
    return subtotal, total


async def _resolve_lines(
    db: AsyncSession,
    tenant_id: str,
    raw_lines: list[SalesDocLineInput],
    price_tier: str = "",
) -> list[tuple[Item, int, float]]:
    item_ids = {ln.item_id for ln in raw_lines}
    items_map = {
        it.id: it
        for it in (
            await db.execute(
                select(Item).where(Item.tenant_id == tenant_id, Item.id.in_(item_ids))
            )
        )
        .scalars()
        .all()
    }
    resolved: list[tuple[Item, int, float]] = []
    for ln in raw_lines:
        it = items_map.get(ln.item_id)
        if it is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail={"error_code": "ITEM_NOT_FOUND", "item_id": ln.item_id},
            )
        u_price = float(ln.unit_price) if ln.unit_price is not None else _resolve_item_tier_price(it, price_tier)
        resolved.append((it, int(ln.quantity), round(u_price, 2)))
    return resolved


async def _item_meta_map(db: AsyncSession, tenant_id: str, item_ids: set[int]) -> dict[int, tuple[str, str]]:
    if not item_ids:
        return {}
    return {
        it.id: (it.sku, it.name)
        for it in (
            await db.execute(select(Item).where(Item.tenant_id == tenant_id, Item.id.in_(item_ids)))
        )
        .scalars()
        .all()
    }


async def _maybe_seed_demo_customers(db: AsyncSession, tenant_id: str) -> None:
    if tenant_id != "tenant_demo" or os.environ.get("PYTEST_CURRENT_TEST"):
        return
    cnt = (
        await db.execute(select(func.count(Customer.id)).where(Customer.tenant_id == tenant_id))
    ).scalar_one()
    if int(cnt) == 0:
        db.add_all(
            [
                Customer(
                    tenant_id=tenant_id,
                    customer_code="CUST-0001",
                    name="Colombo Metro Supermart (B2B)",
                    customer_type="WHOLESALE",
                    contact_person="Kasun Perera",
                    email="procurement@colombometro.lk",
                    phone="+94-77-410-2200",
                    address="42 Galle Road, Colombo 03",
                    tax_id="VAT-LK-88412",
                    price_tier="Wholesale",
                    credit_limit=250000.0,
                    payment_terms_days=30,
                ),
                Customer(
                    tenant_id=tenant_id,
                    customer_code="CUST-0002",
                    name="Southern Island Distributors",
                    customer_type="DISTRIBUTOR",
                    contact_person="Nimali Silva",
                    email="orders@southerndist.lk",
                    phone="+94-71-890-3311",
                    address="18 Wakwella Road, Galle",
                    tax_id="VAT-LK-55209",
                    price_tier="Distributor",
                    credit_limit=500000.0,
                    payment_terms_days=45,
                ),
            ]
        )
        await db.commit()


# ---------------------------------------------------------------------------
# 1. Customers CRUD
# ---------------------------------------------------------------------------


async def _enrich_customers(db: AsyncSession, tenant_id: str, rows: list[Customer]) -> list[CustomerResponse]:
    if not rows:
        return []
    inv_agg = {
        cid: (float(tot), float(tot) - float(paid))
        for cid, tot, paid in (
            await db.execute(
                select(
                    SalesInvoice.customer_id,
                    func.coalesce(func.sum(SalesInvoice.total_amount), 0.0),
                    func.coalesce(func.sum(SalesInvoice.amount_paid), 0.0),
                )
                .where(SalesInvoice.tenant_id == tenant_id, SalesInvoice.status != "VOID")
                .group_by(SalesInvoice.customer_id)
            )
        ).all()
    }
    ord_agg = {
        cid: int(cnt)
        for cid, cnt in (
            await db.execute(
                select(SalesOrder.customer_id, func.count(SalesOrder.id))
                .where(SalesOrder.tenant_id == tenant_id)
                .group_by(SalesOrder.customer_id)
            )
        ).all()
    }
    out: list[CustomerResponse] = []
    for c in rows:
        dto = CustomerResponse.model_validate(c)
        tot_inv, out_bal = inv_agg.get(c.id, (0.0, 0.0))
        dto.total_invoiced = round(tot_inv, 2)
        dto.outstanding_balance = round(max(0.0, out_bal), 2)
        dto.order_count = ord_agg.get(c.id, 0)
        out.append(dto)
    return out


@router.get("/customers", response_model=list[CustomerResponse])
async def list_customers(
    search: Optional[str] = Query(default=None),
    customer_type: Optional[str] = Query(default=None),
    current_user: Employee = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[CustomerResponse]:
    await _maybe_seed_demo_customers(db, current_user.tenant_id)
    stmt = select(Customer).where(Customer.tenant_id == current_user.tenant_id)
    if customer_type and customer_type.upper() != "ALL":
        stmt = stmt.where(func.upper(Customer.customer_type) == customer_type.upper())
    if search and search.strip():
        q = f"%{search.strip()}%"
        stmt = stmt.where(
            or_(
                Customer.name.ilike(q),
                Customer.customer_code.ilike(q),
                Customer.contact_person.ilike(q),
                Customer.email.ilike(q),
                Customer.phone.ilike(q),
            )
        )
    rows = list((await db.execute(stmt.order_by(Customer.name.asc()))).scalars().all())
    return await _enrich_customers(db, current_user.tenant_id, rows)


@router.post("/customers", response_model=CustomerResponse, status_code=status.HTTP_201_CREATED)
async def create_customer(
    payload: CustomerCreate,
    _onboarding: Employee = Depends(require_approved_onboarding),
    current_user: Employee = Depends(require_task("sales:manage_customers")),
    db: AsyncSession = Depends(get_db),
) -> CustomerResponse:
    code = (
        payload.customer_code.strip().upper()
        if payload.customer_code and payload.customer_code.strip()
        else await _next_customer_code(db, current_user.tenant_id)
    )
    dup = (
        await db.execute(
            select(Customer).where(
                Customer.tenant_id == current_user.tenant_id,
                func.lower(Customer.customer_code) == code.lower(),
            )
        )
    ).scalar_one_or_none()
    if dup is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={"error_code": "CUSTOMER_CODE_EXISTS", "message": f"Customer code '{code}' already exists."},
        )
    cust = Customer(
        tenant_id=current_user.tenant_id,
        customer_code=code,
        name=payload.name.strip(),
        customer_type=payload.customer_type.strip().upper() or "WHOLESALE",
        contact_person=payload.contact_person.strip(),
        email=payload.email.strip(),
        phone=payload.phone.strip(),
        address=payload.address.strip(),
        tax_id=payload.tax_id.strip(),
        price_tier=payload.price_tier.strip(),
        credit_limit=payload.credit_limit,
        payment_terms_days=payload.payment_terms_days,
        is_active=payload.is_active,
        notes=payload.notes.strip(),
    )
    db.add(cust)
    await db.commit()
    await db.refresh(cust)
    return (await _enrich_customers(db, current_user.tenant_id, [cust]))[0]


@router.put("/customers/{customer_id}", response_model=CustomerResponse)
async def update_customer(
    customer_id: int,
    payload: CustomerUpdate,
    _onboarding: Employee = Depends(require_approved_onboarding),
    current_user: Employee = Depends(require_task("sales:manage_customers")),
    db: AsyncSession = Depends(get_db),
) -> CustomerResponse:
    cust = (
        await db.execute(
            select(Customer).where(
                Customer.id == customer_id, Customer.tenant_id == current_user.tenant_id
            )
        )
    ).scalar_one_or_none()
    if cust is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"error_code": "CUSTOMER_NOT_FOUND", "customer_id": customer_id},
        )
    for attr in ("name", "contact_person", "email", "phone", "address", "tax_id", "price_tier", "notes"):
        val = getattr(payload, attr)
        if val is not None:
            setattr(cust, attr, val.strip())
    if payload.customer_type is not None:
        cust.customer_type = payload.customer_type.strip().upper()
    if payload.credit_limit is not None:
        cust.credit_limit = payload.credit_limit
    if payload.payment_terms_days is not None:
        cust.payment_terms_days = payload.payment_terms_days
    if payload.is_active is not None:
        cust.is_active = payload.is_active
    await db.commit()
    await db.refresh(cust)
    return (await _enrich_customers(db, current_user.tenant_id, [cust]))[0]


@router.delete("/customers/{customer_id}")
async def delete_customer(
    customer_id: int,
    _onboarding: Employee = Depends(require_approved_onboarding),
    current_user: Employee = Depends(require_task("sales:manage_customers")),
    db: AsyncSession = Depends(get_db),
) -> dict[str, str | int]:
    cust = (
        await db.execute(
            select(Customer).where(
                Customer.id == customer_id, Customer.tenant_id == current_user.tenant_id
            )
        )
    ).scalar_one_or_none()
    if cust is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"error_code": "CUSTOMER_NOT_FOUND", "customer_id": customer_id},
        )
    for model_cls, label in (
        (SalesQuotation, "quotations"),
        (SalesOrder, "sales orders"),
        (SalesInvoice, "sales invoices"),
    ):
        cnt = (
            await db.execute(
                select(func.count(model_cls.id)).where(
                    model_cls.customer_id == cust.id, model_cls.tenant_id == current_user.tenant_id
                )
            )
        ).scalar_one()
        if int(cnt) > 0:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail={
                    "error_code": "CUSTOMER_IN_USE",
                    "message": f"Cannot delete '{cust.name}' because {int(cnt)} {label} reference it.",
                },
            )
    await db.delete(cust)
    await db.commit()
    return {"status": "deleted", "customer_id": customer_id}


# ---------------------------------------------------------------------------
# 2. Sales Quotations CRUD + Convert to Sales Order
# ---------------------------------------------------------------------------


async def _serialize_quotations(
    db: AsyncSession, tenant_id: str, rows: list[SalesQuotation]
) -> list[SalesQuotationResponse]:
    if not rows:
        return []
    cust_map = {
        c.id: c.name
        for c in (
            await db.execute(
                select(Customer).where(
                    Customer.tenant_id == tenant_id,
                    Customer.id.in_({r.customer_id for r in rows}),
                )
            )
        )
        .scalars()
        .all()
    }
    item_ids = {ln.item_id for r in rows for ln in r.lines}
    it_map = await _item_meta_map(db, tenant_id, item_ids)
    out: list[SalesQuotationResponse] = []
    for r in rows:
        out.append(
            SalesQuotationResponse(
                id=r.id,
                tenant_id=r.tenant_id,
                quote_number=r.quote_number,
                customer_id=r.customer_id,
                customer_name=cust_map.get(r.customer_id, ""),
                valid_until=r.valid_until,
                subtotal=r.subtotal,
                discount_pct=r.discount_pct,
                tax_pct=r.tax_pct,
                total_amount=r.total_amount,
                status=r.status,
                notes=r.notes,
                converted_order_id=r.converted_order_id,
                created_by=r.created_by,
                created_at=r.created_at,
                lines=[
                    SalesDocLineResponse(
                        id=ln.id,
                        item_id=ln.item_id,
                        sku=it_map.get(ln.item_id, ("", ""))[0],
                        item_name=it_map.get(ln.item_id, ("", ""))[1],
                        quantity=ln.quantity,
                        unit_price=ln.unit_price,
                        line_total=round(ln.quantity * ln.unit_price, 2),
                    )
                    for ln in r.lines
                ],
            )
        )
    return out


@router.get("/quotations", response_model=list[SalesQuotationResponse])
async def list_quotations(
    status_filter: Optional[str] = Query(default=None),
    search: Optional[str] = Query(default=None),
    current_user: Employee = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[SalesQuotationResponse]:
    stmt = (
        select(SalesQuotation)
        .options(selectinload(SalesQuotation.lines))
        .where(SalesQuotation.tenant_id == current_user.tenant_id)
    )
    if status_filter and status_filter.upper() != "ALL":
        stmt = stmt.where(func.upper(SalesQuotation.status) == status_filter.upper())
    if search and search.strip():
        q = f"%{search.strip()}%"
        stmt = stmt.outerjoin(Customer, Customer.id == SalesQuotation.customer_id).where(
            or_(SalesQuotation.quote_number.ilike(q), Customer.name.ilike(q), SalesQuotation.notes.ilike(q))
        )
    rows = list((await db.execute(stmt.order_by(SalesQuotation.id.desc()))).scalars().all())
    return await _serialize_quotations(db, current_user.tenant_id, rows)


@router.post("/quotations", response_model=SalesQuotationResponse, status_code=status.HTTP_201_CREATED)
async def create_quotation(
    payload: SalesQuotationCreate,
    _onboarding: Employee = Depends(require_approved_onboarding),
    current_user: Employee = Depends(require_task("sales:manage_quotations")),
    db: AsyncSession = Depends(get_db),
) -> SalesQuotationResponse:
    _enforce_cashier_discount(current_user, payload.discount_pct)
    cust = (
        await db.execute(
            select(Customer).where(
                Customer.id == payload.customer_id, Customer.tenant_id == current_user.tenant_id
            )
        )
    ).scalar_one_or_none()
    if cust is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"error_code": "CUSTOMER_NOT_FOUND", "customer_id": payload.customer_id},
        )
    resolved = await _resolve_lines(db, current_user.tenant_id, payload.lines, cust.price_tier)
    subtotal, total = _calc_totals([(q, p) for _, q, p in resolved], payload.discount_pct, payload.tax_pct)
    valid_until = payload.valid_until.strip() or (get_colombo_now() + timedelta(days=14)).strftime("%Y-%m-%d")

    qtn = SalesQuotation(
        tenant_id=current_user.tenant_id,
        quote_number=await _next_seq_code(db, SalesQuotation, SalesQuotation.quote_number, current_user.tenant_id, "QTN"),
        customer_id=cust.id,
        valid_until=valid_until,
        subtotal=subtotal,
        discount_pct=payload.discount_pct,
        tax_pct=payload.tax_pct,
        total_amount=total,
        status=payload.status.strip().upper() or "DRAFT",
        notes=payload.notes.strip(),
        created_by=current_user.id,
    )
    db.add(qtn)
    await db.flush()
    for it, qty, price in resolved:
        db.add(
            SalesQuotationLine(
                tenant_id=current_user.tenant_id,
                quotation_id=qtn.id,
                item_id=it.id,
                quantity=qty,
                unit_price=price,
            )
        )
    await db.commit()
    loaded = (
        await db.execute(
            select(SalesQuotation).options(selectinload(SalesQuotation.lines)).where(SalesQuotation.id == qtn.id)
        )
    ).scalar_one()
    return (await _serialize_quotations(db, current_user.tenant_id, [loaded]))[0]


@router.put("/quotations/{quote_id}", response_model=SalesQuotationResponse)
async def update_quotation(
    quote_id: int,
    payload: SalesQuotationUpdate,
    _onboarding: Employee = Depends(require_approved_onboarding),
    current_user: Employee = Depends(require_task("sales:manage_quotations")),
    db: AsyncSession = Depends(get_db),
) -> SalesQuotationResponse:
    qtn = (
        await db.execute(
            select(SalesQuotation)
            .options(selectinload(SalesQuotation.lines))
            .where(SalesQuotation.id == quote_id, SalesQuotation.tenant_id == current_user.tenant_id)
        )
    ).scalar_one_or_none()
    if qtn is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"error_code": "QUOTATION_NOT_FOUND", "quote_id": quote_id},
        )
    if payload.discount_pct is not None:
        _enforce_cashier_discount(current_user, payload.discount_pct)
        qtn.discount_pct = payload.discount_pct
    if payload.tax_pct is not None:
        qtn.tax_pct = payload.tax_pct
    if payload.customer_id is not None:
        qtn.customer_id = payload.customer_id
    if payload.valid_until is not None:
        qtn.valid_until = payload.valid_until.strip()
    if payload.status is not None:
        qtn.status = payload.status.strip().upper()
    if payload.notes is not None:
        qtn.notes = payload.notes.strip()

    if payload.lines is not None:
        cust = (
            await db.execute(select(Customer).where(Customer.id == qtn.customer_id))
        ).scalar_one_or_none()
        resolved = await _resolve_lines(
            db, current_user.tenant_id, payload.lines, cust.price_tier if cust else ""
        )
        qtn.lines.clear()
        await db.flush()
        for it, qty, price in resolved:
            qtn.lines.append(
                SalesQuotationLine(
                    tenant_id=current_user.tenant_id,
                    quotation_id=qtn.id,
                    item_id=it.id,
                    quantity=qty,
                    unit_price=price,
                )
            )
    subtotal, total = _calc_totals([(ln.quantity, ln.unit_price) for ln in qtn.lines], qtn.discount_pct, qtn.tax_pct)
    qtn.subtotal = subtotal
    qtn.total_amount = total
    await db.commit()
    loaded = (
        await db.execute(
            select(SalesQuotation).options(selectinload(SalesQuotation.lines)).where(SalesQuotation.id == qtn.id)
        )
    ).scalar_one()
    return (await _serialize_quotations(db, current_user.tenant_id, [loaded]))[0]


@router.delete("/quotations/{quote_id}")
async def delete_quotation(
    quote_id: int,
    _onboarding: Employee = Depends(require_approved_onboarding),
    current_user: Employee = Depends(require_task("sales:manage_quotations")),
    db: AsyncSession = Depends(get_db),
) -> dict[str, str | int]:
    qtn = (
        await db.execute(
            select(SalesQuotation).where(
                SalesQuotation.id == quote_id, SalesQuotation.tenant_id == current_user.tenant_id
            )
        )
    ).scalar_one_or_none()
    if qtn is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"error_code": "QUOTATION_NOT_FOUND", "quote_id": quote_id},
        )
    if qtn.status == "CONVERTED":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={"error_code": "QUOTATION_CONVERTED", "message": "Converted quotations cannot be deleted."},
        )
    await db.delete(qtn)
    await db.commit()
    return {"status": "deleted", "quote_id": quote_id}


# ---------------------------------------------------------------------------
# 3. Sales Orders CRUD + Confirm + Dispatch (Stock -) + Convert to Invoice
# ---------------------------------------------------------------------------


async def _serialize_orders(
    db: AsyncSession, tenant_id: str, rows: list[SalesOrder]
) -> list[SalesOrderResponse]:
    if not rows:
        return []
    cust_map = {
        c.id: c.name
        for c in (
            await db.execute(
                select(Customer).where(
                    Customer.tenant_id == tenant_id,
                    Customer.id.in_({r.customer_id for r in rows}),
                )
            )
        )
        .scalars()
        .all()
    }
    wh_ids = {r.warehouse_id for r in rows if r.warehouse_id is not None}
    wh_map = (
        {
            w.id: w.name
            for w in (await db.execute(select(Warehouse).where(Warehouse.id.in_(wh_ids)))).scalars().all()
        }
        if wh_ids
        else {}
    )
    item_ids = {ln.item_id for r in rows for ln in r.lines}
    it_map = await _item_meta_map(db, tenant_id, item_ids)
    out: list[SalesOrderResponse] = []
    for r in rows:
        out.append(
            SalesOrderResponse(
                id=r.id,
                tenant_id=r.tenant_id,
                order_number=r.order_number,
                customer_id=r.customer_id,
                customer_name=cust_map.get(r.customer_id, ""),
                quotation_id=r.quotation_id,
                warehouse_id=r.warehouse_id,
                warehouse_name=wh_map.get(r.warehouse_id, "") if r.warehouse_id else "",
                delivery_date=r.delivery_date,
                shipping_address=r.shipping_address,
                subtotal=r.subtotal,
                discount_pct=r.discount_pct,
                tax_pct=r.tax_pct,
                total_amount=r.total_amount,
                status=r.status,
                notes=r.notes,
                created_by=r.created_by,
                created_at=r.created_at,
                lines=[
                    SalesDocLineResponse(
                        id=ln.id,
                        item_id=ln.item_id,
                        sku=it_map.get(ln.item_id, ("", ""))[0],
                        item_name=it_map.get(ln.item_id, ("", ""))[1],
                        quantity=ln.quantity,
                        unit_price=ln.unit_price,
                        line_total=round(ln.quantity * ln.unit_price, 2),
                    )
                    for ln in r.lines
                ],
            )
        )
    return out


@router.post("/quotations/{quote_id}/convert-to-order", response_model=SalesOrderResponse, status_code=status.HTTP_201_CREATED)
async def convert_quotation_to_order(
    quote_id: int,
    _onboarding: Employee = Depends(require_approved_onboarding),
    current_user: Employee = Depends(require_task("sales:manage_orders")),
    db: AsyncSession = Depends(get_db),
) -> SalesOrderResponse:
    """Convert an open quotation into a Sales Order in one click."""
    qtn = (
        await db.execute(
            select(SalesQuotation)
            .options(selectinload(SalesQuotation.lines))
            .where(SalesQuotation.id == quote_id, SalesQuotation.tenant_id == current_user.tenant_id)
        )
    ).scalar_one_or_none()
    if qtn is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"error_code": "QUOTATION_NOT_FOUND", "quote_id": quote_id},
        )
    if qtn.status == "CONVERTED" and qtn.converted_order_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={"error_code": "ALREADY_CONVERTED", "order_id": qtn.converted_order_id},
        )
    cust = (await db.execute(select(Customer).where(Customer.id == qtn.customer_id))).scalar_one_or_none()
    whs = await ensure_default_warehouses(db, current_user.tenant_id)
    default_wh = next((w for w in whs if w.is_default), whs[0])

    order = SalesOrder(
        tenant_id=current_user.tenant_id,
        order_number=await _next_seq_code(db, SalesOrder, SalesOrder.order_number, current_user.tenant_id, "SO"),
        customer_id=qtn.customer_id,
        quotation_id=qtn.id,
        warehouse_id=default_wh.id,
        delivery_date=(get_colombo_now() + timedelta(days=3)).strftime("%Y-%m-%d"),
        shipping_address=cust.address if cust else "",
        subtotal=qtn.subtotal,
        discount_pct=qtn.discount_pct,
        tax_pct=qtn.tax_pct,
        total_amount=qtn.total_amount,
        status="CONFIRMED",
        notes=f"Converted from {qtn.quote_number}. {qtn.notes}".strip(),
        created_by=current_user.id,
    )
    db.add(order)
    await db.flush()
    for ln in qtn.lines:
        db.add(
            SalesOrderLine(
                tenant_id=current_user.tenant_id,
                order_id=order.id,
                item_id=ln.item_id,
                quantity=ln.quantity,
                unit_price=ln.unit_price,
            )
        )
    qtn.status = "CONVERTED"
    qtn.converted_order_id = order.id
    await db.commit()
    loaded = (
        await db.execute(
            select(SalesOrder).options(selectinload(SalesOrder.lines)).where(SalesOrder.id == order.id)
        )
    ).scalar_one()
    return (await _serialize_orders(db, current_user.tenant_id, [loaded]))[0]


@router.get("/orders", response_model=list[SalesOrderResponse])
async def list_sales_orders(
    status_filter: Optional[str] = Query(default=None),
    search: Optional[str] = Query(default=None),
    current_user: Employee = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[SalesOrderResponse]:
    stmt = (
        select(SalesOrder)
        .options(selectinload(SalesOrder.lines))
        .where(SalesOrder.tenant_id == current_user.tenant_id)
    )
    if status_filter and status_filter.upper() != "ALL":
        stmt = stmt.where(func.upper(SalesOrder.status) == status_filter.upper())
    if search and search.strip():
        q = f"%{search.strip()}%"
        stmt = stmt.outerjoin(Customer, Customer.id == SalesOrder.customer_id).where(
            or_(SalesOrder.order_number.ilike(q), Customer.name.ilike(q), SalesOrder.notes.ilike(q))
        )
    rows = list((await db.execute(stmt.order_by(SalesOrder.id.desc()))).scalars().all())
    return await _serialize_orders(db, current_user.tenant_id, rows)


@router.post("/orders", response_model=SalesOrderResponse, status_code=status.HTTP_201_CREATED)
async def create_sales_order(
    payload: SalesOrderCreate,
    _onboarding: Employee = Depends(require_approved_onboarding),
    current_user: Employee = Depends(require_task("sales:manage_orders")),
    db: AsyncSession = Depends(get_db),
) -> SalesOrderResponse:
    _enforce_cashier_discount(current_user, payload.discount_pct)
    cust = (
        await db.execute(
            select(Customer).where(
                Customer.id == payload.customer_id, Customer.tenant_id == current_user.tenant_id
            )
        )
    ).scalar_one_or_none()
    if cust is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"error_code": "CUSTOMER_NOT_FOUND", "customer_id": payload.customer_id},
        )
    whs = await ensure_default_warehouses(db, current_user.tenant_id)
    wh_id = payload.warehouse_id or next((w.id for w in whs if w.is_default), whs[0].id)
    resolved = await _resolve_lines(db, current_user.tenant_id, payload.lines, cust.price_tier)
    subtotal, total = _calc_totals([(q, p) for _, q, p in resolved], payload.discount_pct, payload.tax_pct)

    order = SalesOrder(
        tenant_id=current_user.tenant_id,
        order_number=await _next_seq_code(db, SalesOrder, SalesOrder.order_number, current_user.tenant_id, "SO"),
        customer_id=cust.id,
        quotation_id=payload.quotation_id,
        warehouse_id=wh_id,
        delivery_date=payload.delivery_date.strip() or (get_colombo_now() + timedelta(days=3)).strftime("%Y-%m-%d"),
        shipping_address=payload.shipping_address.strip() or cust.address,
        subtotal=subtotal,
        discount_pct=payload.discount_pct,
        tax_pct=payload.tax_pct,
        total_amount=total,
        status=payload.status.strip().upper() or "DRAFT",
        notes=payload.notes.strip(),
        created_by=current_user.id,
    )
    db.add(order)
    await db.flush()
    for it, qty, price in resolved:
        db.add(
            SalesOrderLine(
                tenant_id=current_user.tenant_id,
                order_id=order.id,
                item_id=it.id,
                quantity=qty,
                unit_price=price,
            )
        )
    await db.commit()
    loaded = (
        await db.execute(
            select(SalesOrder).options(selectinload(SalesOrder.lines)).where(SalesOrder.id == order.id)
        )
    ).scalar_one()
    return (await _serialize_orders(db, current_user.tenant_id, [loaded]))[0]


@router.put("/orders/{order_id}", response_model=SalesOrderResponse)
async def update_sales_order(
    order_id: int,
    payload: SalesOrderUpdate,
    _onboarding: Employee = Depends(require_approved_onboarding),
    current_user: Employee = Depends(require_task("sales:manage_orders")),
    db: AsyncSession = Depends(get_db),
) -> SalesOrderResponse:
    order = (
        await db.execute(
            select(SalesOrder)
            .options(selectinload(SalesOrder.lines))
            .where(SalesOrder.id == order_id, SalesOrder.tenant_id == current_user.tenant_id)
        )
    ).scalar_one_or_none()
    if order is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"error_code": "ORDER_NOT_FOUND", "order_id": order_id},
        )
    if order.status in ("DISPATCHED", "INVOICED") and payload.lines is not None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={"error_code": "ORDER_LOCKED", "message": "Dispatched or invoiced order lines cannot be modified."},
        )
    if payload.discount_pct is not None:
        _enforce_cashier_discount(current_user, payload.discount_pct)
        order.discount_pct = payload.discount_pct
    if payload.tax_pct is not None:
        order.tax_pct = payload.tax_pct
    if payload.customer_id is not None:
        order.customer_id = payload.customer_id
    if payload.warehouse_id is not None:
        order.warehouse_id = payload.warehouse_id
    if payload.delivery_date is not None:
        order.delivery_date = payload.delivery_date.strip()
    if payload.shipping_address is not None:
        order.shipping_address = payload.shipping_address.strip()
    if payload.status is not None:
        order.status = payload.status.strip().upper()
    if payload.notes is not None:
        order.notes = payload.notes.strip()

    if payload.lines is not None:
        cust = (await db.execute(select(Customer).where(Customer.id == order.customer_id))).scalar_one_or_none()
        resolved = await _resolve_lines(
            db, current_user.tenant_id, payload.lines, cust.price_tier if cust else ""
        )
        order.lines.clear()
        await db.flush()
        for it, qty, price in resolved:
            order.lines.append(
                SalesOrderLine(
                    tenant_id=current_user.tenant_id,
                    order_id=order.id,
                    item_id=it.id,
                    quantity=qty,
                    unit_price=price,
                )
            )
    subtotal, total = _calc_totals([(ln.quantity, ln.unit_price) for ln in order.lines], order.discount_pct, order.tax_pct)
    order.subtotal = subtotal
    order.total_amount = total
    await db.commit()
    loaded = (
        await db.execute(
            select(SalesOrder).options(selectinload(SalesOrder.lines)).where(SalesOrder.id == order.id)
        )
    ).scalar_one()
    return (await _serialize_orders(db, current_user.tenant_id, [loaded]))[0]


@router.post("/orders/{order_id}/dispatch", response_model=SalesOrderResponse)
async def dispatch_sales_order(
    order_id: int,
    _onboarding: Employee = Depends(require_approved_onboarding),
    current_user: Employee = Depends(require_task("sales:manage_orders")),
    db: AsyncSession = Depends(get_db),
) -> SalesOrderResponse:
    """Fulfill and dispatch a Sales Order: validate stock, deduct inventory, and log StockMovements."""
    order = (
        await db.execute(
            select(SalesOrder)
            .options(selectinload(SalesOrder.lines))
            .where(SalesOrder.id == order_id, SalesOrder.tenant_id == current_user.tenant_id)
        )
    ).scalar_one_or_none()
    if order is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"error_code": "ORDER_NOT_FOUND", "order_id": order_id},
        )
    if order.status in ("DISPATCHED", "INVOICED"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={"error_code": "ALREADY_DISPATCHED", "message": "Order has already been dispatched."},
        )
    if order.status == "CANCELLED":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={"error_code": "ORDER_CANCELLED", "message": "Cancelled orders cannot be dispatched."},
        )

    item_ids = {ln.item_id for ln in order.lines}
    items_map = {
        it.id: it
        for it in (
            await db.execute(select(Item).where(Item.tenant_id == current_user.tenant_id, Item.id.in_(item_ids)))
        )
        .scalars()
        .all()
    }
    for ln in order.lines:
        it = items_map.get(ln.item_id)
        if it is None or it.stock_qty < ln.quantity:
            avail = it.stock_qty if it else 0
            sku = it.sku if it else str(ln.item_id)
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail={
                    "error_code": "INSUFFICIENT_STOCK",
                    "sku": sku,
                    "available": avail,
                    "requested": ln.quantity,
                    "message": f"Insufficient stock for {sku}: available {avail}, requested {ln.quantity}.",
                },
            )

    await ensure_default_warehouses(db, current_user.tenant_id)
    for ln in order.lines:
        it = items_map[ln.item_id]
        it.stock_qty -= ln.quantity
        if order.warehouse_id:
            ws = (
                await db.execute(
                    select(WarehouseStock).where(
                        WarehouseStock.tenant_id == current_user.tenant_id,
                        WarehouseStock.warehouse_id == order.warehouse_id,
                        WarehouseStock.item_id == it.id,
                    )
                )
            ).scalar_one_or_none()
            if ws is not None:
                ws.quantity = max(0, ws.quantity - ln.quantity)
                ws.updated_at = utc_now()
        db.add(
            StockMovement(
                tenant_id=current_user.tenant_id,
                item_id=it.id,
                movement_type=MovementType.SALE,
                qty_change=-ln.quantity,
                actor_id=current_user.id,
                reason_code=f"SO_DISPATCH:{order.order_number}"[:120],
            )
        )
    order.status = "DISPATCHED"
    await db.commit()
    loaded = (
        await db.execute(
            select(SalesOrder).options(selectinload(SalesOrder.lines)).where(SalesOrder.id == order.id)
        )
    ).scalar_one()
    return (await _serialize_orders(db, current_user.tenant_id, [loaded]))[0]


@router.delete("/orders/{order_id}")
async def delete_sales_order(
    order_id: int,
    _onboarding: Employee = Depends(require_approved_onboarding),
    current_user: Employee = Depends(require_task("sales:manage_orders")),
    db: AsyncSession = Depends(get_db),
) -> dict[str, str | int]:
    order = (
        await db.execute(
            select(SalesOrder).where(
                SalesOrder.id == order_id, SalesOrder.tenant_id == current_user.tenant_id
            )
        )
    ).scalar_one_or_none()
    if order is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"error_code": "ORDER_NOT_FOUND", "order_id": order_id},
        )
    if order.status in ("DISPATCHED", "INVOICED"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={"error_code": "ORDER_DISPATCHED", "message": "Dispatched or invoiced orders cannot be deleted."},
        )
    await db.delete(order)
    await db.commit()
    return {"status": "deleted", "order_id": order_id}


# ---------------------------------------------------------------------------
# 4. Sales Invoices CRUD + Order Conversion + Record Payment
# ---------------------------------------------------------------------------


async def _serialize_invoices(
    db: AsyncSession, tenant_id: str, rows: list[SalesInvoice]
) -> list[SalesInvoiceResponse]:
    if not rows:
        return []
    cust_map = {
        c.id: c.name
        for c in (
            await db.execute(
                select(Customer).where(
                    Customer.tenant_id == tenant_id,
                    Customer.id.in_({r.customer_id for r in rows}),
                )
            )
        )
        .scalars()
        .all()
    }
    ord_ids = {r.order_id for r in rows if r.order_id is not None}
    ord_map = (
        {
            oid: onum
            for oid, onum in (
                await db.execute(select(SalesOrder.id, SalesOrder.order_number).where(SalesOrder.id.in_(ord_ids)))
            ).all()
        }
        if ord_ids
        else {}
    )
    item_ids = {ln.item_id for r in rows for ln in r.lines}
    it_map = await _item_meta_map(db, tenant_id, item_ids)
    out: list[SalesInvoiceResponse] = []
    for r in rows:
        bal = round(max(0.0, float(r.total_amount) - float(r.amount_paid)), 2)
        out.append(
            SalesInvoiceResponse(
                id=r.id,
                tenant_id=r.tenant_id,
                invoice_number=r.invoice_number,
                customer_id=r.customer_id,
                customer_name=cust_map.get(r.customer_id, ""),
                order_id=r.order_id,
                order_number=ord_map.get(r.order_id) if r.order_id else None,
                issue_date=r.issue_date,
                due_date=r.due_date,
                subtotal=r.subtotal,
                discount_pct=r.discount_pct,
                tax_pct=r.tax_pct,
                total_amount=r.total_amount,
                amount_paid=r.amount_paid,
                balance_due=bal,
                payment_method=r.payment_method,
                payment_reference=r.payment_reference,
                status=r.status,
                notes=r.notes,
                created_by=r.created_by,
                created_at=r.created_at,
                lines=[
                    SalesDocLineResponse(
                        id=ln.id,
                        item_id=ln.item_id,
                        sku=it_map.get(ln.item_id, ("", ""))[0],
                        item_name=it_map.get(ln.item_id, ("", ""))[1],
                        quantity=ln.quantity,
                        unit_price=ln.unit_price,
                        line_total=round(ln.quantity * ln.unit_price, 2),
                    )
                    for ln in r.lines
                ],
            )
        )
    return out


@router.post("/orders/{order_id}/convert-to-invoice", response_model=SalesInvoiceResponse, status_code=status.HTTP_201_CREATED)
async def convert_order_to_invoice(
    order_id: int,
    _onboarding: Employee = Depends(require_approved_onboarding),
    current_user: Employee = Depends(require_task("sales:manage_invoices")),
    db: AsyncSession = Depends(get_db),
) -> SalesInvoiceResponse:
    """Generate a commercial Sales Invoice from a Sales Order."""
    order = (
        await db.execute(
            select(SalesOrder)
            .options(selectinload(SalesOrder.lines))
            .where(SalesOrder.id == order_id, SalesOrder.tenant_id == current_user.tenant_id)
        )
    ).scalar_one_or_none()
    if order is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"error_code": "ORDER_NOT_FOUND", "order_id": order_id},
        )
    existing_inv = (
        await db.execute(
            select(SalesInvoice).where(
                SalesInvoice.order_id == order.id,
                SalesInvoice.tenant_id == current_user.tenant_id,
                SalesInvoice.status != "VOID",
            )
        )
    ).scalar_one_or_none()
    if existing_inv is not None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={"error_code": "ALREADY_INVOICED", "invoice_number": existing_inv.invoice_number},
        )
    cust = (await db.execute(select(Customer).where(Customer.id == order.customer_id))).scalar_one_or_none()
    terms = cust.payment_terms_days if cust else 30
    now_dt = get_colombo_now()

    inv = SalesInvoice(
        tenant_id=current_user.tenant_id,
        invoice_number=await _next_seq_code(db, SalesInvoice, SalesInvoice.invoice_number, current_user.tenant_id, "INV"),
        customer_id=order.customer_id,
        order_id=order.id,
        issue_date=now_dt.strftime("%Y-%m-%d"),
        due_date=(now_dt + timedelta(days=terms)).strftime("%Y-%m-%d"),
        subtotal=order.subtotal,
        discount_pct=order.discount_pct,
        tax_pct=order.tax_pct,
        total_amount=order.total_amount,
        amount_paid=0.0,
        status="ISSUED",
        notes=f"Generated from {order.order_number}. {order.notes}".strip(),
        created_by=current_user.id,
    )
    db.add(inv)
    await db.flush()
    for ln in order.lines:
        db.add(
            SalesInvoiceLine(
                tenant_id=current_user.tenant_id,
                invoice_id=inv.id,
                item_id=ln.item_id,
                quantity=ln.quantity,
                unit_price=ln.unit_price,
            )
        )
    if order.status == "DISPATCHED":
        order.status = "INVOICED"
    await db.commit()
    loaded = (
        await db.execute(
            select(SalesInvoice).options(selectinload(SalesInvoice.lines)).where(SalesInvoice.id == inv.id)
        )
    ).scalar_one()
    return (await _serialize_invoices(db, current_user.tenant_id, [loaded]))[0]


@router.get("/invoices", response_model=list[SalesInvoiceResponse])
async def list_sales_invoices(
    status_filter: Optional[str] = Query(default=None),
    search: Optional[str] = Query(default=None),
    current_user: Employee = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[SalesInvoiceResponse]:
    stmt = (
        select(SalesInvoice)
        .options(selectinload(SalesInvoice.lines))
        .where(SalesInvoice.tenant_id == current_user.tenant_id)
    )
    if status_filter and status_filter.upper() != "ALL":
        stmt = stmt.where(func.upper(SalesInvoice.status) == status_filter.upper())
    if search and search.strip():
        q = f"%{search.strip()}%"
        stmt = stmt.outerjoin(Customer, Customer.id == SalesInvoice.customer_id).where(
            or_(SalesInvoice.invoice_number.ilike(q), Customer.name.ilike(q), SalesInvoice.notes.ilike(q))
        )
    rows = list((await db.execute(stmt.order_by(SalesInvoice.id.desc()))).scalars().all())
    return await _serialize_invoices(db, current_user.tenant_id, rows)


@router.post("/invoices", response_model=SalesInvoiceResponse, status_code=status.HTTP_201_CREATED)
async def create_sales_invoice(
    payload: SalesInvoiceCreate,
    _onboarding: Employee = Depends(require_approved_onboarding),
    current_user: Employee = Depends(require_task("sales:manage_invoices")),
    db: AsyncSession = Depends(get_db),
) -> SalesInvoiceResponse:
    _enforce_cashier_discount(current_user, payload.discount_pct)
    cust = (
        await db.execute(
            select(Customer).where(
                Customer.id == payload.customer_id, Customer.tenant_id == current_user.tenant_id
            )
        )
    ).scalar_one_or_none()
    if cust is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"error_code": "CUSTOMER_NOT_FOUND", "customer_id": payload.customer_id},
        )
    resolved = await _resolve_lines(db, current_user.tenant_id, payload.lines, cust.price_tier)
    subtotal, total = _calc_totals([(q, p) for _, q, p in resolved], payload.discount_pct, payload.tax_pct)
    now_dt = get_colombo_now()
    issue_dt = payload.issue_date.strip() or now_dt.strftime("%Y-%m-%d")
    due_dt = payload.due_date.strip() or (now_dt + timedelta(days=cust.payment_terms_days)).strftime("%Y-%m-%d")

    inv = SalesInvoice(
        tenant_id=current_user.tenant_id,
        invoice_number=await _next_seq_code(db, SalesInvoice, SalesInvoice.invoice_number, current_user.tenant_id, "INV"),
        customer_id=cust.id,
        order_id=payload.order_id,
        issue_date=issue_dt,
        due_date=due_dt,
        subtotal=subtotal,
        discount_pct=payload.discount_pct,
        tax_pct=payload.tax_pct,
        total_amount=total,
        amount_paid=0.0,
        status=payload.status.strip().upper() or "ISSUED",
        notes=payload.notes.strip(),
        created_by=current_user.id,
    )
    db.add(inv)
    await db.flush()
    for it, qty, price in resolved:
        db.add(
            SalesInvoiceLine(
                tenant_id=current_user.tenant_id,
                invoice_id=inv.id,
                item_id=it.id,
                quantity=qty,
                unit_price=price,
            )
        )
    await db.commit()
    loaded = (
        await db.execute(
            select(SalesInvoice).options(selectinload(SalesInvoice.lines)).where(SalesInvoice.id == inv.id)
        )
    ).scalar_one()
    return (await _serialize_invoices(db, current_user.tenant_id, [loaded]))[0]


@router.put("/invoices/{invoice_id}", response_model=SalesInvoiceResponse)
async def update_sales_invoice(
    invoice_id: int,
    payload: SalesInvoiceUpdate,
    _onboarding: Employee = Depends(require_approved_onboarding),
    current_user: Employee = Depends(require_task("sales:manage_invoices")),
    db: AsyncSession = Depends(get_db),
) -> SalesInvoiceResponse:
    inv = (
        await db.execute(
            select(SalesInvoice)
            .options(selectinload(SalesInvoice.lines))
            .where(SalesInvoice.id == invoice_id, SalesInvoice.tenant_id == current_user.tenant_id)
        )
    ).scalar_one_or_none()
    if inv is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"error_code": "INVOICE_NOT_FOUND", "invoice_id": invoice_id},
        )
    if payload.issue_date is not None:
        inv.issue_date = payload.issue_date.strip()
    if payload.due_date is not None:
        inv.due_date = payload.due_date.strip()
    if payload.status is not None:
        inv.status = payload.status.strip().upper()
    if payload.notes is not None:
        inv.notes = payload.notes.strip()
    await db.commit()
    loaded = (
        await db.execute(
            select(SalesInvoice).options(selectinload(SalesInvoice.lines)).where(SalesInvoice.id == inv.id)
        )
    ).scalar_one()
    return (await _serialize_invoices(db, current_user.tenant_id, [loaded]))[0]


@router.post("/invoices/{invoice_id}/record-payment", response_model=SalesInvoiceResponse)
async def record_sales_invoice_payment(
    invoice_id: int,
    payload: SalesInvoicePaymentPayload,
    _onboarding: Employee = Depends(require_approved_onboarding),
    current_user: Employee = Depends(require_task("sales:manage_invoices")),
    db: AsyncSession = Depends(get_db),
) -> SalesInvoiceResponse:
    """Record a partial or full customer payment against a Sales Invoice."""
    inv = (
        await db.execute(
            select(SalesInvoice)
            .options(selectinload(SalesInvoice.lines))
            .where(SalesInvoice.id == invoice_id, SalesInvoice.tenant_id == current_user.tenant_id)
        )
    ).scalar_one_or_none()
    if inv is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"error_code": "INVOICE_NOT_FOUND", "invoice_id": invoice_id},
        )
    if inv.status == "VOID":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={"error_code": "INVOICE_VOIDED", "message": "Cannot record payment on a voided invoice."},
        )
    remaining = round(max(0.0, float(inv.total_amount) - float(inv.amount_paid)), 2)
    if payload.amount > remaining + 0.01:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={
                "error_code": "OVERPAYMENT_NOT_ALLOWED",
                "message": f"Payment ({payload.amount:.2f}) exceeds remaining balance ({remaining:.2f}).",
            },
        )
    inv.amount_paid = round(min(float(inv.total_amount), float(inv.amount_paid) + float(payload.amount)), 2)
    inv.payment_method = payload.payment_method.strip().upper()
    inv.payment_reference = payload.payment_reference.strip()
    inv.status = "PAID" if inv.amount_paid >= float(inv.total_amount) - 0.01 else "PARTIALLY_PAID"
    await db.commit()
    loaded = (
        await db.execute(
            select(SalesInvoice).options(selectinload(SalesInvoice.lines)).where(SalesInvoice.id == inv.id)
        )
    ).scalar_one()
    return (await _serialize_invoices(db, current_user.tenant_id, [loaded]))[0]


@router.delete("/invoices/{invoice_id}")
async def delete_sales_invoice(
    invoice_id: int,
    _onboarding: Employee = Depends(require_approved_onboarding),
    current_user: Employee = Depends(require_task("sales:manage_invoices")),
    db: AsyncSession = Depends(get_db),
) -> dict[str, str | int]:
    inv = (
        await db.execute(
            select(SalesInvoice).where(
                SalesInvoice.id == invoice_id, SalesInvoice.tenant_id == current_user.tenant_id
            )
        )
    ).scalar_one_or_none()
    if inv is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"error_code": "INVOICE_NOT_FOUND", "invoice_id": invoice_id},
        )
    if float(inv.amount_paid) > 0:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={"error_code": "INVOICE_HAS_PAYMENTS", "message": "Cannot delete an invoice with recorded payments."},
        )
    await db.delete(inv)
    await db.commit()
    return {"status": "deleted", "invoice_id": invoice_id}


# ---------------------------------------------------------------------------
# 5. Customer Returns & Credit Notes (RESTOCK vs DAMAGED_SCRAP)
# ---------------------------------------------------------------------------


async def _serialize_returns(
    db: AsyncSession, tenant_id: str, rows: list[CustomerReturn]
) -> list[CustomerReturnResponse]:
    if not rows:
        return []
    cust_map = {
        c.id: c.name
        for c in (
            await db.execute(
                select(Customer).where(
                    Customer.tenant_id == tenant_id,
                    Customer.id.in_({r.customer_id for r in rows}),
                )
            )
        )
        .scalars()
        .all()
    }
    inv_ids = {r.invoice_id for r in rows if r.invoice_id is not None}
    inv_map = (
        {
            iid: inum
            for iid, inum in (
                await db.execute(select(SalesInvoice.id, SalesInvoice.invoice_number).where(SalesInvoice.id.in_(inv_ids)))
            ).all()
        }
        if inv_ids
        else {}
    )
    item_ids = {ln.item_id for r in rows for ln in r.lines}
    it_map = await _item_meta_map(db, tenant_id, item_ids)
    out: list[CustomerReturnResponse] = []
    for r in rows:
        out.append(
            CustomerReturnResponse(
                id=r.id,
                tenant_id=r.tenant_id,
                credit_note_number=r.credit_note_number,
                customer_id=r.customer_id,
                customer_name=cust_map.get(r.customer_id, ""),
                invoice_id=r.invoice_id,
                invoice_number=inv_map.get(r.invoice_id) if r.invoice_id else None,
                pos_sale_id=r.pos_sale_id,
                disposition=r.disposition,
                total_refund=r.total_refund,
                reason=r.reason,
                status=r.status,
                notes=r.notes,
                created_by=r.created_by,
                created_at=r.created_at,
                lines=[
                    SalesDocLineResponse(
                        id=ln.id,
                        item_id=ln.item_id,
                        sku=it_map.get(ln.item_id, ("", ""))[0],
                        item_name=it_map.get(ln.item_id, ("", ""))[1],
                        quantity=ln.quantity,
                        unit_price=ln.unit_price,
                        line_total=round(ln.quantity * ln.unit_price, 2),
                    )
                    for ln in r.lines
                ],
            )
        )
    return out


@router.get("/returns", response_model=list[CustomerReturnResponse])
async def list_customer_returns(
    status_filter: Optional[str] = Query(default=None),
    current_user: Employee = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[CustomerReturnResponse]:
    stmt = (
        select(CustomerReturn)
        .options(selectinload(CustomerReturn.lines))
        .where(CustomerReturn.tenant_id == current_user.tenant_id)
    )
    if status_filter and status_filter.upper() != "ALL":
        stmt = stmt.where(func.upper(CustomerReturn.status) == status_filter.upper())
    rows = list((await db.execute(stmt.order_by(CustomerReturn.id.desc()))).scalars().all())
    return await _serialize_returns(db, current_user.tenant_id, rows)


@router.post("/returns", response_model=CustomerReturnResponse, status_code=status.HTTP_201_CREATED)
async def create_customer_return(
    payload: CustomerReturnCreate,
    _onboarding: Employee = Depends(require_approved_onboarding),
    current_user: Employee = Depends(require_task("sales:manage_returns")),
    db: AsyncSession = Depends(get_db),
) -> CustomerReturnResponse:
    cust = (
        await db.execute(
            select(Customer).where(
                Customer.id == payload.customer_id, Customer.tenant_id == current_user.tenant_id
            )
        )
    ).scalar_one_or_none()
    if cust is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"error_code": "CUSTOMER_NOT_FOUND", "customer_id": payload.customer_id},
        )
    disp = payload.disposition.strip().upper()
    if disp not in ("RESTOCK", "DAMAGED_SCRAP"):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail={"error_code": "INVALID_DISPOSITION", "message": "Disposition must be RESTOCK or DAMAGED_SCRAP."},
        )
    resolved = await _resolve_lines(db, current_user.tenant_id, payload.lines, cust.price_tier)
    total_refund = round(sum(qty * price for _, qty, price in resolved), 2)

    crn = CustomerReturn(
        tenant_id=current_user.tenant_id,
        credit_note_number=await _next_seq_code(
            db, CustomerReturn, CustomerReturn.credit_note_number, current_user.tenant_id, "CRN"
        ),
        customer_id=cust.id,
        invoice_id=payload.invoice_id,
        pos_sale_id=payload.pos_sale_id,
        disposition=disp,
        total_refund=total_refund,
        reason=payload.reason.strip(),
        status="DRAFT",
        notes=payload.notes.strip(),
        created_by=current_user.id,
    )
    db.add(crn)
    await db.flush()
    for it, qty, price in resolved:
        db.add(
            CustomerReturnLine(
                tenant_id=current_user.tenant_id,
                customer_return_id=crn.id,
                item_id=it.id,
                quantity=qty,
                unit_price=price,
            )
        )
    await db.commit()
    loaded = (
        await db.execute(
            select(CustomerReturn).options(selectinload(CustomerReturn.lines)).where(CustomerReturn.id == crn.id)
        )
    ).scalar_one()
    return (await _serialize_returns(db, current_user.tenant_id, [loaded]))[0]


@router.put("/returns/{return_id}", response_model=CustomerReturnResponse)
async def update_customer_return(
    return_id: int,
    payload: CustomerReturnUpdate,
    _onboarding: Employee = Depends(require_approved_onboarding),
    current_user: Employee = Depends(require_task("sales:manage_returns")),
    db: AsyncSession = Depends(get_db),
) -> CustomerReturnResponse:
    crn = (
        await db.execute(
            select(CustomerReturn)
            .options(selectinload(CustomerReturn.lines))
            .where(CustomerReturn.id == return_id, CustomerReturn.tenant_id == current_user.tenant_id)
        )
    ).scalar_one_or_none()
    if crn is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"error_code": "CUSTOMER_RETURN_NOT_FOUND", "return_id": return_id},
        )
    if crn.status in ("APPROVED", "CREDITED") and payload.disposition is not None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={"error_code": "RETURN_LOCKED", "message": "Approved return disposition cannot be changed."},
        )
    if payload.disposition is not None:
        crn.disposition = payload.disposition.strip().upper()
    if payload.reason is not None:
        crn.reason = payload.reason.strip()
    if payload.status is not None:
        crn.status = payload.status.strip().upper()
    if payload.notes is not None:
        crn.notes = payload.notes.strip()
    await db.commit()
    loaded = (
        await db.execute(
            select(CustomerReturn).options(selectinload(CustomerReturn.lines)).where(CustomerReturn.id == crn.id)
        )
    ).scalar_one()
    return (await _serialize_returns(db, current_user.tenant_id, [loaded]))[0]


@router.post("/returns/{return_id}/approve", response_model=CustomerReturnResponse)
async def approve_customer_return(
    return_id: int,
    _onboarding: Employee = Depends(require_approved_onboarding),
    current_user: Employee = Depends(require_task("sales:manage_returns")),
    db: AsyncSession = Depends(get_db),
) -> CustomerReturnResponse:
    """Approve a Customer Return: restock sellable items if RESTOCK, and credit linked invoice."""
    crn = (
        await db.execute(
            select(CustomerReturn)
            .options(selectinload(CustomerReturn.lines))
            .where(CustomerReturn.id == return_id, CustomerReturn.tenant_id == current_user.tenant_id)
        )
    ).scalar_one_or_none()
    if crn is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"error_code": "CUSTOMER_RETURN_NOT_FOUND", "return_id": return_id},
        )
    if crn.status in ("APPROVED", "CREDITED"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={"error_code": "ALREADY_APPROVED", "message": "Customer return is already approved."},
        )

    if crn.disposition == "RESTOCK":
        whs = await ensure_default_warehouses(db, current_user.tenant_id)
        default_wh = next((w for w in whs if w.is_default), whs[0])
        for ln in crn.lines:
            it = (
                await db.execute(
                    select(Item).where(Item.id == ln.item_id, Item.tenant_id == current_user.tenant_id)
                )
            ).scalar_one_or_none()
            if it is not None:
                it.stock_qty += ln.quantity
                ws = (
                    await db.execute(
                        select(WarehouseStock).where(
                            WarehouseStock.tenant_id == current_user.tenant_id,
                            WarehouseStock.warehouse_id == default_wh.id,
                            WarehouseStock.item_id == it.id,
                        )
                    )
                ).scalar_one_or_none()
                if ws is None:
                    db.add(
                        WarehouseStock(
                            tenant_id=current_user.tenant_id,
                            warehouse_id=default_wh.id,
                            item_id=it.id,
                            quantity=ln.quantity,
                        )
                    )
                else:
                    ws.quantity += ln.quantity
                    ws.updated_at = utc_now()
                db.add(
                    StockMovement(
                        tenant_id=current_user.tenant_id,
                        item_id=it.id,
                        movement_type=MovementType.RETURN,
                        qty_change=ln.quantity,
                        actor_id=current_user.id,
                        reason_code=f"CUST_RETURN:{crn.credit_note_number}"[:120],
                    )
                )

    if crn.invoice_id:
        inv = (
            await db.execute(
                select(SalesInvoice).where(
                    SalesInvoice.id == crn.invoice_id, SalesInvoice.tenant_id == current_user.tenant_id
                )
            )
        ).scalar_one_or_none()
        if inv is not None and inv.status != "VOID":
            inv.amount_paid = round(min(float(inv.total_amount), float(inv.amount_paid) + float(crn.total_refund)), 2)
            inv.status = "PAID" if inv.amount_paid >= float(inv.total_amount) - 0.01 else "PARTIALLY_PAID"

    crn.status = "CREDITED"
    await db.commit()
    loaded = (
        await db.execute(
            select(CustomerReturn).options(selectinload(CustomerReturn.lines)).where(CustomerReturn.id == crn.id)
        )
    ).scalar_one()
    return (await _serialize_returns(db, current_user.tenant_id, [loaded]))[0]


@router.delete("/returns/{return_id}")
async def delete_customer_return(
    return_id: int,
    _onboarding: Employee = Depends(require_approved_onboarding),
    current_user: Employee = Depends(require_task("sales:manage_returns")),
    db: AsyncSession = Depends(get_db),
) -> dict[str, str | int]:
    crn = (
        await db.execute(
            select(CustomerReturn).where(
                CustomerReturn.id == return_id, CustomerReturn.tenant_id == current_user.tenant_id
            )
        )
    ).scalar_one_or_none()
    if crn is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"error_code": "CUSTOMER_RETURN_NOT_FOUND", "return_id": return_id},
        )
    if crn.status in ("APPROVED", "CREDITED"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={"error_code": "RETURN_CREDITED", "message": "Approved/credited returns cannot be deleted."},
        )
    await db.delete(crn)
    await db.commit()
    return {"status": "deleted", "return_id": return_id}
