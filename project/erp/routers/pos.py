"""POS REST endpoints for item lookup, sales checkout (W1 trigger), and sale voids."""

from __future__ import annotations

from collections import defaultdict
from datetime import datetime, time, timezone
import re
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import String, cast, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

try:
    from project.config import get_settings
except ImportError:  # pragma: no cover
    from config import get_settings

from ..auth import can_view_cost, get_current_user, require_approved_onboarding, require_roles
from ..rbac import require_task
from ..database import get_db
from ..email_service import get_colombo_now
from ..models import Employee, EmployeeRole, Item, MovementType, Sale, SaleLine, StockMovement, utc_now
from ..schemas import (
    ItemCashierResponse,
    ItemResponse,
    LowStockAlert,
    POSSaleResponse,
    PaginatedPosItemsResponse,
    PaginatedPosSalesResponse,
    SaleSummaryRow,
    SaleCreate,
    SaleReceiptLineResponse,
    SaleReceiptResponse,
    SaleResponse,
)

router = APIRouter(prefix="/api/pos", tags=["pos"])


@router.get("/items")
async def list_pos_items(
    q: Optional[str] = Query(default=None, description="Optional SKU or name substring filter"),
    category: Optional[str] = Query(default=None),
    limit: int = Query(default=100, ge=1, le=500),
    offset: int = Query(default=0, ge=0),
    current_user: Employee = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[ItemResponse | ItemCashierResponse]:
    """List tenant items; strictly omits `unit_cost` for Cashiers and Storekeepers."""
    stmt = select(Item).where(Item.tenant_id == current_user.tenant_id)
    if q:
        pattern = f"%{q}%"
        stmt = stmt.where(Item.sku.ilike(pattern) | Item.name.ilike(pattern))
    if category:
        stmt = stmt.where(Item.category == category)
    stmt = stmt.order_by(Item.id).offset(offset).limit(limit)

    items = (await db.execute(stmt)).scalars().all()
    if can_view_cost(current_user.role):
        return [ItemResponse.model_validate(item) for item in items]
    return [ItemCashierResponse.model_validate(item) for item in items]


_INVOICE_ID_RE = re.compile(r"^(?:INV-\d{8}-)?#?(\d+)$", re.IGNORECASE)


def _parse_utc_date(raw: Optional[str], end_of_day: bool = False) -> Optional[datetime]:
    if not raw or not raw.strip():
        return None
    try:
        d = datetime.strptime(raw.strip(), "%Y-%m-%d").date()
        return datetime.combine(d, time.max if end_of_day else time.min, tzinfo=timezone.utc)
    except ValueError:
        return None


@router.get("/items/paginated", response_model=PaginatedPosItemsResponse)
async def list_pos_items_paginated(
    q: Optional[str] = Query(default=None, description="Search SKU, item name, or category"),
    category: Optional[str] = Query(default=None),
    in_stock_only: bool = Query(default=False),
    low_stock_only: bool = Query(default=False),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=25, ge=1, le=200),
    current_user: Employee = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> PaginatedPosItemsResponse:
    """Server-side paginated & filtered POS item catalog supporting 10,000+ SKUs."""
    filters = [Item.tenant_id == current_user.tenant_id]
    if q and q.strip():
        pattern = f"%{q.strip()}%"
        filters.append(
            or_(
                Item.sku.ilike(pattern),
                Item.name.ilike(pattern),
                Item.category.ilike(pattern),
            )
        )
    if category and category.strip() and category.strip().upper() != "ALL":
        filters.append(Item.category == category.strip())
    if in_stock_only:
        filters.append(Item.stock_qty > 0)
    if low_stock_only:
        filters.append(Item.stock_qty <= Item.reorder_point)

    total = int(
        (await db.execute(select(func.count(Item.id)).where(*filters))).scalar_one() or 0
    )
    total_pages = max(1, (total + page_size - 1) // page_size)
    safe_page = min(page, total_pages)
    offset = (safe_page - 1) * page_size

    rows = (
        await db.execute(
            select(Item).where(*filters).order_by(Item.id.asc()).offset(offset).limit(page_size)
        )
    ).scalars().all()

    categories = list(
        (
            await db.execute(
                select(Item.category)
                .where(Item.tenant_id == current_user.tenant_id)
                .distinct()
                .order_by(Item.category.asc())
            )
        )
        .scalars()
        .all()
    )

    if can_view_cost(current_user.role):
        serialized: list[ItemResponse | ItemCashierResponse] = [
            ItemResponse.model_validate(item) for item in rows
        ]
    else:
        serialized = [ItemCashierResponse.model_validate(item) for item in rows]

    return PaginatedPosItemsResponse(
        items=serialized,
        total=total,
        page=safe_page,
        page_size=page_size,
        total_pages=total_pages,
        categories=categories,
    )


@router.get("/items/by-sku/{sku}")
async def lookup_pos_item_by_sku(
    sku: str,
    current_user: Employee = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ItemResponse | ItemCashierResponse:
    """Fast indexed single-SKU lookup for barcode scanning across 10,000+ catalog items."""
    clean_sku = sku.strip().upper()
    stmt = select(Item).where(
        Item.tenant_id == current_user.tenant_id,
        func.upper(Item.sku) == clean_sku,
    )
    item = (await db.execute(stmt)).scalar_one_or_none()
    if item is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"error_code": "ITEM_NOT_FOUND", "sku": clean_sku},
        )
    if can_view_cost(current_user.role):
        return ItemResponse.model_validate(item)
    return ItemCashierResponse.model_validate(item)


@router.get("/sales", response_model=list[SaleResponse])
async def list_sales(
    limit: int = Query(default=50, ge=1, le=500),
    offset: int = Query(default=0, ge=0),
    current_user: Employee = Depends(
        require_roles(
            EmployeeRole.CASHIER,
            EmployeeRole.PURCHASING_OFFICER,
            EmployeeRole.MANAGER,
            EmployeeRole.ADMIN,
        )
    ),
    db: AsyncSession = Depends(get_db),
) -> list[Sale]:
    """List sales in the active tenant (Cashiers see only their own sales)."""
    stmt = (
        select(Sale)
        .options(selectinload(Sale.lines))
        .where(Sale.tenant_id == current_user.tenant_id)
    )
    if current_user.role == EmployeeRole.CASHIER:
        stmt = stmt.where(Sale.cashier_id == current_user.id)
    stmt = stmt.order_by(Sale.id.desc()).offset(offset).limit(limit)
    return list((await db.execute(stmt)).scalars().all())


@router.get("/sales/paginated", response_model=PaginatedPosSalesResponse)
async def list_sales_paginated(
    q: Optional[str] = Query(default=None, description="Search invoice number, sale ID, or cashier"),
    date_from: Optional[str] = Query(default=None, description="YYYY-MM-DD start date (UTC)"),
    date_to: Optional[str] = Query(default=None, description="YYYY-MM-DD end date (UTC)"),
    status_filter: str = Query(default="all", pattern="^(all|active|voided)$"),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=15, ge=1, le=100),
    before_id: Optional[int] = Query(default=None, ge=1),
    current_user: Employee = Depends(
        require_roles(
            EmployeeRole.CASHIER,
            EmployeeRole.PURCHASING_OFFICER,
            EmployeeRole.MANAGER,
            EmployeeRole.ADMIN,
        )
    ),
    db: AsyncSession = Depends(get_db),
) -> PaginatedPosSalesResponse:
    """Server-side paginated & searchable sales listing designed for 100,000+ DB bills."""
    filters = [Sale.tenant_id == current_user.tenant_id]
    if current_user.role == EmployeeRole.CASHIER:
        filters.append(Sale.cashier_id == current_user.id)

    if status_filter == "active":
        filters.append(Sale.is_voided.is_(False))
    elif status_filter == "voided":
        filters.append(Sale.is_voided.is_(True))

    start_dt = _parse_utc_date(date_from, end_of_day=False)
    end_dt = _parse_utc_date(date_to, end_of_day=True)
    if start_dt is not None:
        filters.append(Sale.timestamp >= start_dt)
    if end_dt is not None:
        filters.append(Sale.timestamp <= end_dt)

    if q and q.strip():
        clean_q = q.strip()
        inv_match = _INVOICE_ID_RE.match(clean_q)
        if inv_match:
            filters.append(Sale.id == int(inv_match.group(1)))
        else:
            pattern = f"%{clean_q}%"
            filters.append(
                or_(
                    cast(Sale.id, String).ilike(pattern),
                    Sale.cashier.has(Employee.username.ilike(pattern)),
                )
            )

    total = int(
        (await db.execute(select(func.count(Sale.id)).where(*filters))).scalar_one() or 0
    )
    total_pages = max(1, (total + page_size - 1) // page_size)
    safe_page = min(page, total_pages)

    query_filters = list(filters)
    if before_id is not None:
        query_filters.append(Sale.id < before_id)
        offset = 0
    else:
        offset = (safe_page - 1) * page_size

    rows = (
        await db.execute(
            select(Sale)
            .options(selectinload(Sale.cashier), selectinload(Sale.lines))
            .where(*query_filters)
            .order_by(Sale.id.desc())
            .offset(offset)
            .limit(page_size)
        )
    ).scalars().all()

    summaries = [
        SaleSummaryRow(
            id=sale.id,
            invoice_number=f"INV-{sale.timestamp.strftime('%Y%m%d')}-{sale.id:05d}",
            tenant_id=sale.tenant_id,
            cashier_id=sale.cashier_id,
            cashier_username=sale.cashier.username if sale.cashier else f"employee_{sale.cashier_id}",
            timestamp=sale.timestamp,
            subtotal=round(float(sale.subtotal), 2),
            discount_pct=round(float(sale.discount_pct), 2),
            total_amount=round(float(sale.total_amount), 2),
            is_voided=sale.is_voided,
            payment_method=getattr(sale, "payment_method", "CASH") or "CASH",
            line_count=len(sale.lines),
            total_units=sum(ln.quantity for ln in sale.lines),
        )
        for sale in rows
    ]
    next_cursor_id = summaries[-1].id if len(summaries) == page_size else None

    return PaginatedPosSalesResponse(
        sales=summaries,
        total=total,
        page=safe_page,
        page_size=page_size,
        total_pages=total_pages,
        next_cursor_id=next_cursor_id,
    )


@router.get("/sales/{sale_id}/receipt", response_model=SaleReceiptResponse)
async def get_sale_receipt(
    sale_id: int,
    bill_type: Optional[str] = Query(default=None, max_length=40),
    current_user: Employee = Depends(
        require_roles(
            EmployeeRole.CASHIER,
            EmployeeRole.PURCHASING_OFFICER,
            EmployeeRole.MANAGER,
            EmployeeRole.ADMIN,
        )
    ),
    db: AsyncSession = Depends(get_db),
) -> SaleReceiptResponse:
    """Build a DB-backed thermal X-Printer receipt payload for a persisted POS sale."""
    stmt = (
        select(Sale)
        .options(
            selectinload(Sale.lines).selectinload(SaleLine.item),
            selectinload(Sale.cashier),
        )
        .where(Sale.id == sale_id, Sale.tenant_id == current_user.tenant_id)
    )
    sale = (await db.execute(stmt)).scalar_one_or_none()
    if sale is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"error_code": "SALE_NOT_FOUND", "sale_id": sale_id},
        )
    if current_user.role == EmployeeRole.CASHIER and sale.cashier_id != current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={
                "error_code": "PERMISSION_DENIED",
                "rbac_code": "RBAC_ROLE_VIOLATION",
                "message": "Cashiers can only view or print their own sale receipts.",
            },
        )

    settings = get_settings()
    sale_ts = sale.timestamp
    invoice_number = f"INV-{sale_ts.strftime('%Y%m%d')}-{sale.id:05d}"
    if sale.is_voided:
        tx_type = "VOIDED SALE"
    elif bill_type and bill_type.strip():
        tx_type = bill_type.strip().upper()
    else:
        tx_type = "POS SALE"

    receipt_lines = [
        SaleReceiptLineResponse(
            id=line.id,
            item_id=line.item_id,
            sku=line.item.sku if line.item else f"ITEM-{line.item_id}",
            item_name=line.item.name if line.item else f"Item #{line.item_id}",
            quantity=line.quantity,
            unit_price=round(float(line.unit_price), 2),
            line_total=round(float(line.unit_price) * line.quantity, 2),
        )
        for line in sale.lines
    ]

    cashier_username = sale.cashier.username if sale.cashier else f"employee_{sale.cashier_id}"
    cashier_role = sale.cashier.role.value if sale.cashier else EmployeeRole.CASHIER.value
    discount_amount = round(max(0.0, float(sale.subtotal) - float(sale.total_amount)), 2)

    return SaleReceiptResponse(
        sale_id=sale.id,
        invoice_number=invoice_number,
        tenant_id=sale.tenant_id,
        transaction_type=tx_type,
        sale_timestamp=sale_ts,
        printed_at=get_colombo_now(),
        cashier_id=sale.cashier_id,
        cashier_username=cashier_username,
        cashier_role=cashier_role,
        printed_by_username=current_user.username,
        printed_by_role=current_user.role.value,
        company_name=settings.COMPANY_NAME,
        company_address=settings.COMPANY_ADDRESS,
        company_phone=settings.COMPANY_PHONE,
        company_email=settings.COMPANY_EMAIL,
        subtotal=round(float(sale.subtotal), 2),
        discount_pct=round(float(sale.discount_pct), 2),
        discount_amount=discount_amount,
        total_amount=round(float(sale.total_amount), 2),
        is_voided=sale.is_voided,
        payment_method=getattr(sale, "payment_method", "CASH") or "CASH",
        tender_amount=round(float(getattr(sale, "tender_amount", 0.0) or 0.0), 2),
        change_amount=round(float(getattr(sale, "change_amount", 0.0) or 0.0), 2),
        card_last4=getattr(sale, "card_last4", "") or "",
        bank_name=getattr(sale, "bank_name", "") or "",
        transaction_ref=getattr(sale, "transaction_ref", "") or "",
        lines=receipt_lines,
    )


@router.post("/sales", response_model=POSSaleResponse, status_code=status.HTTP_201_CREATED)
async def create_sale(
    payload: SaleCreate,
    _onboarding: Employee = Depends(require_approved_onboarding),
    current_user: Employee = Depends(
        require_task("pos:checkout")
    ),
    db: AsyncSession = Depends(get_db),
) -> POSSaleResponse:
    """Create a POS sale, enforce discount & stock rules, and emit low_stock alerts."""
    settings = get_settings()
    if payload.discount_pct > settings.DISCOUNT_POLICY_MAX_PCT:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail={
                "error_code": "DISCOUNT_POLICY_VIOLATION",
                "policy_code": "DISCOUNT_OFF_POLICY",
                "discount_pct": payload.discount_pct,
                "max_allowed_pct": settings.DISCOUNT_POLICY_MAX_PCT,
                "message": (
                    f"Discount {payload.discount_pct}% exceeds automatic policy cap of "
                    f"{settings.DISCOUNT_POLICY_MAX_PCT}%."
                ),
            },
        )

    item_ids = sorted({line.item_id for line in payload.lines})
    items_res = await db.execute(
        select(Item).where(Item.tenant_id == current_user.tenant_id, Item.id.in_(item_ids))
    )
    items_by_id = {item.id: item for item in items_res.scalars().all()}

    requested_qty_by_item: dict[int, int] = defaultdict(int)
    for line in payload.lines:
        if line.item_id not in items_by_id:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail={"error_code": "ITEM_NOT_FOUND", "item_id": line.item_id},
            )
        requested_qty_by_item[line.item_id] += line.quantity

    for item_id, req_qty in requested_qty_by_item.items():
        item = items_by_id[item_id]
        if item.stock_qty < req_qty:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail={
                    "error_code": "INSUFFICIENT_STOCK",
                    "item_id": item.id,
                    "sku": item.sku,
                    "available_qty": item.stock_qty,
                    "requested_qty": req_qty,
                },
            )

    subtotal = 0.0
    resolved_lines: list[tuple[Item, int, float]] = []
    for line in payload.lines:
        item = items_by_id[line.item_id]
        unit_price = item.sale_price if line.unit_price is None else line.unit_price
        subtotal += unit_price * line.quantity
        resolved_lines.append((item, line.quantity, unit_price))

    subtotal = round(subtotal, 2)
    total_amount = round(subtotal * (1.0 - payload.discount_pct / 100.0), 2)

    cashier_id = (
        payload.cashier_id
        if (payload.cashier_id is not None and current_user.role in (EmployeeRole.MANAGER, EmployeeRole.ADMIN))
        else current_user.id
    )

    # Compute change for cash payments
    _change_amount = 0.0
    if payload.payment_method.upper() == "CASH" and payload.tender_amount > 0:
        _change_amount = max(0.0, round(payload.tender_amount - total_amount, 2))

    sale = Sale(
        tenant_id=current_user.tenant_id,
        cashier_id=cashier_id,
        timestamp=get_colombo_now(),
        subtotal=subtotal,
        discount_pct=payload.discount_pct,
        total_amount=total_amount,
        is_voided=False,
        payment_method=payload.payment_method.upper()[:16],
        tender_amount=round(payload.tender_amount, 2),
        change_amount=_change_amount,
        card_last4=payload.card_last4[:4] if payload.card_last4 else "",
        bank_name=payload.bank_name[:120] if payload.bank_name else "",
        transaction_ref=payload.transaction_ref[:64] if payload.transaction_ref else "",
    )
    db.add(sale)
    await db.flush()

    for item, qty, unit_price in resolved_lines:
        db.add(
            SaleLine(
                tenant_id=current_user.tenant_id,
                sale_id=sale.id,
                item_id=item.id,
                quantity=qty,
                unit_price=unit_price,
            )
        )
        item.stock_qty -= qty
        db.add(
            StockMovement(
                tenant_id=current_user.tenant_id,
                item_id=item.id,
                movement_type=MovementType.SALE,
                qty_change=-qty,
                actor_id=current_user.id,
                reason_code=f"POS_SALE_{sale.id}",
            )
        )

    low_stock_alerts: list[LowStockAlert] = []
    for item_id in sorted(requested_qty_by_item):
        item = items_by_id[item_id]
        if item.stock_qty <= item.reorder_point:
            low_stock_alerts.append(
                LowStockAlert(
                    item_id=item.id,
                    sku=item.sku,
                    name=item.name,
                    stock_qty=item.stock_qty,
                    reorder_point=item.reorder_point,
                    safety_stock=item.safety_stock,
                )
            )

    await db.commit()
    loaded_sale = (
        await db.execute(
            select(Sale).options(selectinload(Sale.lines)).where(Sale.id == sale.id)
        )
    ).scalar_one()
    sale_data = SaleResponse.model_validate(loaded_sale).model_dump()
    return POSSaleResponse(**sale_data, low_stock_alerts=low_stock_alerts)


@router.post("/sales/{sale_id}/void", response_model=SaleResponse)
async def void_sale(
    sale_id: int,
    _onboarding: Employee = Depends(require_approved_onboarding),
    current_user: Employee = Depends(
        require_task("pos:void_sale")
    ),
    db: AsyncSession = Depends(get_db),
) -> Sale:
    """Void an existing POS sale, restore stock, and log RETURN stock movements."""
    sale = (
        await db.execute(
            select(Sale)
            .options(selectinload(Sale.lines))
            .where(Sale.id == sale_id, Sale.tenant_id == current_user.tenant_id)
        )
    ).scalar_one_or_none()
    if sale is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"error_code": "SALE_NOT_FOUND", "sale_id": sale_id},
        )
    if current_user.role == EmployeeRole.CASHIER and sale.cashier_id != current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={
                "error_code": "PERMISSION_DENIED",
                "rbac_code": "RBAC_ROLE_VIOLATION",
                "message": "Cashiers can only void their own sales.",
            },
        )
    if sale.is_voided:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={"error_code": "SALE_ALREADY_VOIDED", "sale_id": sale_id},
        )

    item_ids = [line.item_id for line in sale.lines]
    items_res = await db.execute(
        select(Item).where(Item.tenant_id == current_user.tenant_id, Item.id.in_(item_ids))
    )
    items_by_id = {item.id: item for item in items_res.scalars().all()}

    sale.is_voided = True
    for line in sale.lines:
        item = items_by_id[line.item_id]
        item.stock_qty += line.quantity
        db.add(
            StockMovement(
                tenant_id=current_user.tenant_id,
                item_id=item.id,
                movement_type=MovementType.RETURN,
                qty_change=line.quantity,
                actor_id=current_user.id,
                reason_code=f"POS_VOID_{sale.id}",
            )
        )

    await db.commit()
    return (
        await db.execute(
            select(Sale).options(selectinload(Sale.lines)).where(Sale.id == sale.id)
        )
    ).scalar_one()
