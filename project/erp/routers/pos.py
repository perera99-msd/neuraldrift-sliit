"""POS REST endpoints for item lookup, sales checkout (W1 trigger), and sale voids."""

from __future__ import annotations

from collections import defaultdict
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

try:
    from project.config import get_settings
except ImportError:  # pragma: no cover
    from config import get_settings

from ..auth import can_view_cost, get_current_user, require_roles
from ..database import get_db
from ..models import Employee, EmployeeRole, Item, MovementType, Sale, SaleLine, StockMovement
from ..schemas import (
    ItemCashierResponse,
    ItemResponse,
    LowStockAlert,
    POSSaleResponse,
    SaleCreate,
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


@router.post("/sales", response_model=POSSaleResponse, status_code=status.HTTP_201_CREATED)
async def create_sale(
    payload: SaleCreate,
    current_user: Employee = Depends(
        require_roles(EmployeeRole.CASHIER, EmployeeRole.MANAGER, EmployeeRole.ADMIN)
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

    sale = Sale(
        tenant_id=current_user.tenant_id,
        cashier_id=cashier_id,
        subtotal=subtotal,
        discount_pct=payload.discount_pct,
        total_amount=total_amount,
        is_voided=False,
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
    current_user: Employee = Depends(
        require_roles(EmployeeRole.CASHIER, EmployeeRole.MANAGER, EmployeeRole.ADMIN)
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
