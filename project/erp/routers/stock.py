"""Inventory stock, audit movement, and Manager-gated adjustment REST endpoints."""

from __future__ import annotations

from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from ..auth import can_view_cost, get_current_user, require_approved_onboarding, require_roles
from ..database import get_db
from ..rbac import require_task, user_has_task
from ..models import (
    Employee,
    EmployeeRole,
    GRNLine,
    Item,
    ItemCategory,
    MovementType,
    POLine,
    SaleLine,
    StockMovement,
)
from ..schemas import (
    ItemCashierResponse,
    ItemCreate,
    ItemResponse,
    ItemUpdate,
    StockAdjustmentCreate,
    StockMovementResponse,
)

router = APIRouter(prefix="/api/stock", tags=["stock"])


@router.get("/items")
async def list_stock_items(
    low_stock_only: bool = Query(default=False),
    search: Optional[str] = Query(default=None),
    category: Optional[str] = Query(default=None),
    limit: int = Query(default=500, ge=1, le=2000),
    offset: int = Query(default=0, ge=0),
    current_user: Employee = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[ItemResponse | ItemCashierResponse]:
    """List inventory items scoped to tenant and role (omits `unit_cost` for Cashiers)."""
    stmt = select(Item).where(Item.tenant_id == current_user.tenant_id)
    if low_stock_only:
        stmt = stmt.where(Item.stock_qty <= Item.reorder_point)
    if category and category.strip() and category.strip().upper() != "ALL":
        stmt = stmt.where(func.lower(Item.category) == category.strip().lower())
    if search and search.strip():
        q = f"%{search.strip()}%"
        stmt = stmt.where(
            or_(Item.sku.ilike(q), Item.name.ilike(q), Item.category.ilike(q))
        )
    stmt = stmt.order_by(Item.id).offset(offset).limit(limit)
    items = (await db.execute(stmt)).scalars().all()

    if await user_has_task(db, current_user, "inventory:view_cost"):
        return [ItemResponse.model_validate(item) for item in items]
    return [ItemCashierResponse.model_validate(item) for item in items]


async def _ensure_category(db: AsyncSession, tenant_id: str, category_name: str) -> str:
    clean = (category_name or "General").strip() or "General"
    existing = (
        await db.execute(
            select(ItemCategory).where(
                ItemCategory.tenant_id == tenant_id,
                func.lower(ItemCategory.name) == clean.lower(),
            )
        )
    ).scalar_one_or_none()
    if existing is None:
        db.add(ItemCategory(tenant_id=tenant_id, name=clean[:120]))
        await db.flush()
    return clean[:120]


@router.post("/items", response_model=ItemResponse, status_code=status.HTTP_201_CREATED)
async def create_stock_item(
    payload: ItemCreate,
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
) -> Item:
    """Create a new inventory item directly in the stock catalog."""
    clean_sku = payload.sku.strip().upper()
    dup = (
        await db.execute(
            select(Item).where(Item.tenant_id == current_user.tenant_id, Item.sku == clean_sku)
        )
    ).scalar_one_or_none()
    if dup is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={"error_code": "SKU_ALREADY_EXISTS", "message": f"SKU '{clean_sku}' already exists."},
        )
    cat_name = await _ensure_category(db, current_user.tenant_id, payload.category)
    item = Item(
        tenant_id=current_user.tenant_id,
        sku=clean_sku,
        name=payload.name.strip(),
        category=cat_name,
        unit_cost=payload.unit_cost,
        sale_price=payload.sale_price,
        extra_prices_json=[t.model_dump() for t in payload.extra_prices_json],
        stock_qty=payload.stock_qty,
        reorder_point=payload.reorder_point,
        safety_stock=payload.safety_stock,
    )
    db.add(item)
    await db.commit()
    await db.refresh(item)
    return item


@router.put("/items/{item_id}", response_model=ItemResponse)
async def update_stock_item(
    item_id: int,
    payload: ItemUpdate,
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
) -> Item:
    """Edit full details of an existing inventory item."""
    item = (
        await db.execute(
            select(Item).where(Item.id == item_id, Item.tenant_id == current_user.tenant_id)
        )
    ).scalar_one_or_none()
    if item is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"error_code": "ITEM_NOT_FOUND", "item_id": item_id},
        )
    if payload.sku is not None:
        clean_sku = payload.sku.strip().upper()
        if clean_sku != item.sku:
            dup = (
                await db.execute(
                    select(Item).where(
                        Item.tenant_id == current_user.tenant_id,
                        Item.sku == clean_sku,
                        Item.id != item_id,
                    )
                )
            ).scalar_one_or_none()
            if dup is not None:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail={"error_code": "SKU_ALREADY_EXISTS", "message": f"SKU '{clean_sku}' already exists."},
                )
            item.sku = clean_sku
    if payload.name is not None:
        item.name = payload.name.strip()
    if payload.category is not None:
        item.category = await _ensure_category(db, current_user.tenant_id, payload.category)
    if payload.unit_cost is not None:
        item.unit_cost = payload.unit_cost
    if payload.sale_price is not None:
        item.sale_price = payload.sale_price
    if payload.extra_prices_json is not None:
        item.extra_prices_json = [t.model_dump() for t in payload.extra_prices_json]
    if payload.reorder_point is not None:
        item.reorder_point = payload.reorder_point
    if payload.safety_stock is not None:
        item.safety_stock = payload.safety_stock
    if payload.stock_qty is not None and payload.stock_qty != item.stock_qty:
        delta = payload.stock_qty - item.stock_qty
        item.stock_qty = payload.stock_qty
        db.add(
            StockMovement(
                tenant_id=current_user.tenant_id,
                item_id=item.id,
                movement_type=MovementType.ADJUSTMENT,
                qty_change=delta,
                actor_id=current_user.id,
                reason_code="ITEM_EDIT_STOCK_UPDATE",
            )
        )
    await db.commit()
    await db.refresh(item)
    return item


@router.delete("/items/{item_id}")
async def delete_stock_item(
    item_id: int,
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
) -> dict[str, str | int]:
    """Delete an inventory item if it has no linked sales, POs, GRNs, or stock movements."""
    item = (
        await db.execute(
            select(Item).where(Item.id == item_id, Item.tenant_id == current_user.tenant_id)
        )
    ).scalar_one_or_none()
    if item is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"error_code": "ITEM_NOT_FOUND", "item_id": item_id},
        )
    for model_cls, label in (
        (SaleLine, "sales"),
        (POLine, "purchase orders"),
        (GRNLine, "GRNs"),
        (StockMovement, "stock movements"),
    ):
        cnt = (
            await db.execute(
                select(func.count(model_cls.id)).where(model_cls.item_id == item.id)
            )
        ).scalar_one()
        if cnt > 0:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail={
                    "error_code": "ITEM_IN_USE",
                    "message": f"Cannot delete '{item.sku}' because it is referenced in {cnt} {label} record(s).",
                },
            )
    await db.delete(item)
    await db.commit()
    return {"status": "deleted", "item_id": item_id, "sku": item.sku}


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
    rows = list((await db.execute(stmt)).scalars().all())
    if not rows:
        return []
    item_ids = {r.item_id for r in rows}
    actor_ids = {r.actor_id for r in rows}
    items_map = {
        it.id: (it.sku, it.name)
        for it in (await db.execute(select(Item).where(Item.id.in_(item_ids)))).scalars().all()
    }
    actors_map = {
        emp.id: emp.username
        for emp in (await db.execute(select(Employee).where(Employee.id.in_(actor_ids)))).scalars().all()
    }
    out: list[StockMovementResponse] = []
    for r in rows:
        dto = StockMovementResponse.model_validate(r)
        if r.item_id in items_map:
            dto.sku, dto.item_name = items_map[r.item_id]
        dto.actor_username = actors_map.get(r.actor_id)
        out.append(dto)
    return out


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
