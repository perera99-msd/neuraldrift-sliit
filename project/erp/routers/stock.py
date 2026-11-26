"""Inventory stock, audit movement, and Manager-gated adjustment REST endpoints."""

from __future__ import annotations

from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from ..auth import can_view_cost, get_current_user, require_approved_onboarding, require_roles
from ..database import get_db
from ..rbac import require_task, user_has_task
from ..models import Employee, EmployeeRole, Item, MovementType, StockMovement
from ..schemas import (
    ItemCashierResponse,
    ItemResponse,
    StockAdjustmentCreate,
    StockMovementResponse,
)

router = APIRouter(prefix="/api/stock", tags=["stock"])


@router.get("/items")
async def list_stock_items(
    low_stock_only: bool = Query(default=False),
    limit: int = Query(default=100, ge=1, le=500),
    offset: int = Query(default=0, ge=0),
    current_user: Employee = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[ItemResponse | ItemCashierResponse]:
    """List inventory items scoped to tenant and role (omits `unit_cost` for Cashiers)."""
    stmt = select(Item).where(Item.tenant_id == current_user.tenant_id)
    if low_stock_only:
        stmt = stmt.where(Item.stock_qty <= Item.reorder_point)
    stmt = stmt.order_by(Item.id).offset(offset).limit(limit)
    items = (await db.execute(stmt)).scalars().all()

    if await user_has_task(db, current_user, "inventory:view_cost"):
        return [ItemResponse.model_validate(item) for item in items]
    return [ItemCashierResponse.model_validate(item) for item in items]


@router.get("/items/{sku}")
async def get_stock_item_by_sku(
    sku: str,
    current_user: Employee = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ItemResponse | ItemCashierResponse:
    """Retrieve a single inventory SKU while enforcing RBAC cost-price masking."""
    item = (
        await db.execute(
            select(Item).where(Item.tenant_id == current_user.tenant_id, Item.sku == sku)
        )
    ).scalar_one_or_none()
    if item is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"error_code": "ITEM_NOT_FOUND", "sku": sku},
        )
    if await user_has_task(db, current_user, "inventory:view_cost"):
        return ItemResponse.model_validate(item)
    return ItemCashierResponse.model_validate(item)


@router.get("/movements", response_model=list[StockMovementResponse])
async def list_stock_movements(
    sku: Optional[str] = Query(default=None),
    movement_type: Optional[MovementType] = Query(default=None),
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
) -> list[StockMovement]:
    """List stock movements filtered optionally by SKU or movement_type."""
    stmt = select(StockMovement).where(StockMovement.tenant_id == current_user.tenant_id)
    if sku is not None:
        stmt = stmt.join(Item, Item.id == StockMovement.item_id).where(Item.sku == sku)
    if movement_type is not None:
        stmt = stmt.where(StockMovement.movement_type == movement_type)
    stmt = stmt.order_by(StockMovement.id.desc()).offset(offset).limit(limit)
    return list((await db.execute(stmt)).scalars().all())


@router.post(
    "/adjustments",
    response_model=StockMovementResponse,
    status_code=status.HTTP_201_CREATED,
)
async def create_stock_adjustment(
    payload: StockAdjustmentCreate,
    _onboarding: Employee = Depends(require_approved_onboarding),
    current_user: Employee = Depends(require_task("inventory:adjust_stock")),
    db: AsyncSession = Depends(get_db),
) -> StockMovement:
    """Apply a Manager/Admin stock adjustment while blocking negative resulting stock."""
    if payload.qty_change == 0:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail={
                "error_code": "INVALID_ADJUSTMENT_QTY",
                "message": "qty_change must be non-zero.",
            },
        )

    if payload.item_id is not None:
        stmt = select(Item).where(
            Item.tenant_id == current_user.tenant_id, Item.id == payload.item_id
        )
    elif payload.sku:
        stmt = select(Item).where(
            Item.tenant_id == current_user.tenant_id, Item.sku == payload.sku
        )
    else:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail={"error_code": "MISSING_ITEM_IDENTIFIER", "message": "Provide sku or item_id."},
        )

    item = (await db.execute(stmt)).scalar_one_or_none()
    if item is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"error_code": "ITEM_NOT_FOUND", "sku": payload.sku, "item_id": payload.item_id},
        )

    new_qty = item.stock_qty + payload.qty_change
    if new_qty < 0:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail={
                "error_code": "NEGATIVE_STOCK_NOT_ALLOWED",
                "policy_code": "NEGATIVE_STOCK_ADJUSTMENT",
                "sku": item.sku,
                "current_stock": item.stock_qty,
                "qty_change": payload.qty_change,
                "message": (
                    f"Adjustment of {payload.qty_change} would drive {item.sku} stock to {new_qty}."
                ),
            },
        )

    item.stock_qty = new_qty
    movement = StockMovement(
        tenant_id=current_user.tenant_id,
        item_id=item.id,
        movement_type=MovementType.ADJUSTMENT,
        qty_change=payload.qty_change,
        actor_id=current_user.id,
        reason_code=payload.reason_code,
    )
    db.add(movement)
    await db.commit()
    await db.refresh(movement)
    return movement
