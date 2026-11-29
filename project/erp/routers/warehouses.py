"""Inventory Warehouses, Per-Warehouse Stock Balances, and Stock Transfer REST endpoints."""

from __future__ import annotations

from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import delete, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from ..auth import get_current_user, require_approved_onboarding
from ..database import get_db
from ..email_service import get_colombo_now
from ..models import (
    Employee,
    Item,
    MovementType,
    StockMovement,
    StockTransfer,
    Warehouse,
    WarehouseStock,
    utc_now,
)
from ..rbac import require_task
from ..schemas import (
    StockTransferCreate,
    StockTransferResponse,
    WarehouseCreate,
    WarehouseResponse,
    WarehouseStockRow,
    WarehouseUpdate,
)

router = APIRouter(prefix="/api/warehouses", tags=["warehouses"])


async def ensure_default_warehouses(db: AsyncSession, tenant_id: str) -> list[Warehouse]:
    """Ensure every tenant has a Main Central Warehouse synced with catalog item quantities."""
    existing = list(
        (
            await db.execute(
                select(Warehouse)
                .where(Warehouse.tenant_id == tenant_id)
                .order_by(Warehouse.is_default.desc(), Warehouse.id.asc())
            )
        )
        .scalars()
        .all()
    )
    if not existing:
        main_wh = Warehouse(
            tenant_id=tenant_id,
            code="WH-MAIN",
            name="Main Central Warehouse",
            address="Head Office & Distribution Hub",
            contact_person="Storekeeper Lead",
            phone="+94-11-200-1000",
            capacity=10000,
            is_default=True,
            is_active=True,
        )
        floor_wh = Warehouse(
            tenant_id=tenant_id,
            code="WH-FLOOR",
            name="Retail Sales Floor",
            address="Front Showroom & POS Counter",
            contact_person="Retail Supervisor",
            phone="+94-11-200-1001",
            capacity=2500,
            is_default=False,
            is_active=True,
        )
        db.add_all([main_wh, floor_wh])
        await db.flush()
        items = (await db.execute(select(Item).where(Item.tenant_id == tenant_id))).scalars().all()
        for it in items:
            if it.stock_qty > 0:
                db.add(
                    WarehouseStock(
                        tenant_id=tenant_id,
                        warehouse_id=main_wh.id,
                        item_id=it.id,
                        quantity=it.stock_qty,
                    )
                )
        await db.commit()
        existing = [main_wh, floor_wh]
    else:
        # Backfill any newly created items that have no warehouse_stocks row yet into default warehouse
        default_wh = next((w for w in existing if w.is_default), existing[0])
        stocked_item_ids = set(
            (
                await db.execute(
                    select(WarehouseStock.item_id)
                    .where(WarehouseStock.tenant_id == tenant_id)
                    .distinct()
                )
            )
            .scalars()
            .all()
        )
        missing_items = (
            await db.execute(
                select(Item).where(
                    Item.tenant_id == tenant_id,
                    Item.stock_qty > 0,
                )
            )
        ).scalars().all()
        added = False
        for it in missing_items:
            if it.id not in stocked_item_ids:
                db.add(
                    WarehouseStock(
                        tenant_id=tenant_id,
                        warehouse_id=default_wh.id,
                        item_id=it.id,
                        quantity=it.stock_qty,
                    )
                )
                added = True
        if added:
            await db.commit()
    return existing


async def _enrich_warehouses(db: AsyncSession, tenant_id: str, rows: list[Warehouse]) -> list[WarehouseResponse]:
    agg_rows = (
        await db.execute(
            select(
                WarehouseStock.warehouse_id,
                func.count(WarehouseStock.item_id),
                func.coalesce(func.sum(WarehouseStock.quantity), 0),
            )
            .where(WarehouseStock.tenant_id == tenant_id, WarehouseStock.quantity > 0)
            .group_by(WarehouseStock.warehouse_id)
        )
    ).all()
    stats = {wid: (int(skus), int(units)) for wid, skus, units in agg_rows}
    out: list[WarehouseResponse] = []
    for w in rows:
        dto = WarehouseResponse.model_validate(w)
        dto.total_skus, dto.total_units = stats.get(w.id, (0, 0))
        out.append(dto)
    return out


@router.get("/", response_model=list[WarehouseResponse])
async def list_warehouses(
    search: Optional[str] = Query(default=None),
    current_user: Employee = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[WarehouseResponse]:
    """List all storage warehouses in the active tenant with live unit counts."""
    await ensure_default_warehouses(db, current_user.tenant_id)
    stmt = select(Warehouse).where(Warehouse.tenant_id == current_user.tenant_id)
    if search and search.strip():
        q = f"%{search.strip()}%"
        stmt = stmt.where(
            or_(
                Warehouse.code.ilike(q),
                Warehouse.name.ilike(q),
                Warehouse.address.ilike(q),
                Warehouse.contact_person.ilike(q),
            )
        )
    rows = list(
        (await db.execute(stmt.order_by(Warehouse.is_default.desc(), Warehouse.id.asc())))
        .scalars()
        .all()
    )
    return await _enrich_warehouses(db, current_user.tenant_id, rows)


@router.post("/", response_model=WarehouseResponse, status_code=status.HTTP_201_CREATED)
async def create_warehouse(
    payload: WarehouseCreate,
    _onboarding: Employee = Depends(require_approved_onboarding),
    current_user: Employee = Depends(require_task("inventory:manage_warehouses")),
    db: AsyncSession = Depends(get_db),
) -> WarehouseResponse:
    """Create a new storage warehouse or branch location."""
    clean_code = payload.code.strip().upper()
    dup = (
        await db.execute(
            select(Warehouse).where(
                Warehouse.tenant_id == current_user.tenant_id,
                func.lower(Warehouse.code) == clean_code.lower(),
            )
        )
    ).scalar_one_or_none()
    if dup is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={"error_code": "WAREHOUSE_CODE_EXISTS", "message": f"Warehouse '{clean_code}' already exists."},
        )
    if payload.is_default:
        existing_defs = (
            await db.execute(
                select(Warehouse).where(
                    Warehouse.tenant_id == current_user.tenant_id, Warehouse.is_default.is_(True)
                )
            )
        ).scalars().all()
        for w in existing_defs:
            w.is_default = False

    wh = Warehouse(
        tenant_id=current_user.tenant_id,
        code=clean_code,
        name=payload.name.strip(),
        address=payload.address.strip(),
        contact_person=payload.contact_person.strip(),
        phone=payload.phone.strip(),
        capacity=payload.capacity,
        is_default=payload.is_default,
        is_active=payload.is_active,
    )
    db.add(wh)
    await db.commit()
    await db.refresh(wh)
    return (await _enrich_warehouses(db, current_user.tenant_id, [wh]))[0]


@router.put("/{warehouse_id}", response_model=WarehouseResponse)
async def update_warehouse(
    warehouse_id: int,
    payload: WarehouseUpdate,
    _onboarding: Employee = Depends(require_approved_onboarding),
    current_user: Employee = Depends(require_task("inventory:manage_warehouses")),
    db: AsyncSession = Depends(get_db),
) -> WarehouseResponse:
    """Update an existing warehouse profile."""
    wh = (
        await db.execute(
            select(Warehouse).where(
                Warehouse.id == warehouse_id, Warehouse.tenant_id == current_user.tenant_id
            )
        )
    ).scalar_one_or_none()
    if wh is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"error_code": "WAREHOUSE_NOT_FOUND", "warehouse_id": warehouse_id},
        )
    if payload.code is not None:
        clean_code = payload.code.strip().upper()
        if clean_code != wh.code:
            dup = (
                await db.execute(
                    select(Warehouse).where(
                        Warehouse.tenant_id == current_user.tenant_id,
                        func.lower(Warehouse.code) == clean_code.lower(),
                        Warehouse.id != warehouse_id,
                    )
                )
            ).scalar_one_or_none()
            if dup is not None:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail={"error_code": "WAREHOUSE_CODE_EXISTS", "message": f"Code '{clean_code}' already exists."},
                )
            wh.code = clean_code
    for attr in ("name", "address", "contact_person", "phone"):
        val = getattr(payload, attr)
        if val is not None:
            setattr(wh, attr, val.strip())
    if payload.capacity is not None:
        wh.capacity = payload.capacity
    if payload.is_active is not None:
        wh.is_active = payload.is_active
    if payload.is_default is True:
        others = (
            await db.execute(
                select(Warehouse).where(
                    Warehouse.tenant_id == current_user.tenant_id, Warehouse.id != warehouse_id
                )
            )
        ).scalars().all()
        for other in others:
            other.is_default = False
        wh.is_default = True
    elif payload.is_default is False:
        wh.is_default = False

    await db.commit()
    await db.refresh(wh)
    return (await _enrich_warehouses(db, current_user.tenant_id, [wh]))[0]


@router.delete("/{warehouse_id}")
async def delete_warehouse(
    warehouse_id: int,
    _onboarding: Employee = Depends(require_approved_onboarding),
    current_user: Employee = Depends(require_task("inventory:manage_warehouses")),
    db: AsyncSession = Depends(get_db),
) -> dict[str, str | int]:
    """Delete an empty non-default warehouse."""
    wh = (
        await db.execute(
            select(Warehouse).where(
                Warehouse.id == warehouse_id, Warehouse.tenant_id == current_user.tenant_id
            )
        )
    ).scalar_one_or_none()
    if wh is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"error_code": "WAREHOUSE_NOT_FOUND", "warehouse_id": warehouse_id},
        )
    if wh.is_default:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={"error_code": "CANNOT_DELETE_DEFAULT_WAREHOUSE", "message": "Assign another default warehouse before deleting this one."},
        )
    units = (
        await db.execute(
            select(func.coalesce(func.sum(WarehouseStock.quantity), 0)).where(
                WarehouseStock.warehouse_id == warehouse_id,
                WarehouseStock.tenant_id == current_user.tenant_id,
            )
        )
    ).scalar_one()
    if int(units) > 0:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={
                "error_code": "WAREHOUSE_HAS_STOCK",
                "message": f"Transfer the {int(units)} unit(s) out of '{wh.name}' before deleting it.",
            },
        )
    t_cnt = (
        await db.execute(
            select(func.count(StockTransfer.id)).where(
                StockTransfer.tenant_id == current_user.tenant_id,
                or_(
                    StockTransfer.from_warehouse_id == warehouse_id,
                    StockTransfer.to_warehouse_id == warehouse_id,
                ),
            )
        )
    ).scalar_one()
    if int(t_cnt) > 0:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={
                "error_code": "WAREHOUSE_IN_TRANSFERS",
                "message": f"Warehouse '{wh.name}' has {int(t_cnt)} historical transfer record(s); mark it inactive instead.",
            },
        )
    await db.execute(delete(WarehouseStock).where(WarehouseStock.warehouse_id == warehouse_id))
    await db.delete(wh)
    await db.commit()
    return {"status": "deleted", "warehouse_id": warehouse_id}


@router.get("/stocks", response_model=list[WarehouseStockRow])
async def list_warehouse_stocks(
    warehouse_id: Optional[int] = Query(default=None),
    search: Optional[str] = Query(default=None),
    current_user: Employee = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[WarehouseStockRow]:
    """List item stock allocations across warehouses."""
    await ensure_default_warehouses(db, current_user.tenant_id)
    stmt = (
        select(WarehouseStock, Warehouse, Item)
        .join(Warehouse, Warehouse.id == WarehouseStock.warehouse_id)
        .join(Item, Item.id == WarehouseStock.item_id)
        .where(WarehouseStock.tenant_id == current_user.tenant_id)
    )
    if warehouse_id is not None:
        stmt = stmt.where(WarehouseStock.warehouse_id == warehouse_id)
    if search and search.strip():
        q = f"%{search.strip()}%"
        stmt = stmt.where(or_(Item.sku.ilike(q), Item.name.ilike(q), Warehouse.name.ilike(q)))
    rows = (await db.execute(stmt.order_by(Warehouse.id.asc(), Item.sku.asc()))).all()
    return [
        WarehouseStockRow(
            warehouse_id=wh.id,
            warehouse_code=wh.code,
            warehouse_name=wh.name,
            item_id=it.id,
            sku=it.sku,
            item_name=it.name,
            category=it.category,
            quantity=ws.quantity,
            reorder_point=it.reorder_point,
        )
        for ws, wh, it in rows
    ]


async def _next_transfer_number(db: AsyncSession, tenant_id: str) -> str:
    prefix = f"TRF-{get_colombo_now().strftime('%Y%m%d')}-"
    codes = (
        await db.execute(
            select(StockTransfer.transfer_number).where(
                StockTransfer.tenant_id == tenant_id,
                StockTransfer.transfer_number.like(f"{prefix}%"),
            )
        )
    ).scalars().all()
    seq = 0
    for c in codes:
        tail = c[len(prefix):]
        if tail.isdigit():
            seq = max(seq, int(tail))
    return f"{prefix}{seq + 1:04d}"


@router.get("/transfers", response_model=list[StockTransferResponse])
async def list_stock_transfers(
    limit: int = Query(default=100, ge=1, le=500),
    current_user: Employee = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[StockTransferResponse]:
    """List inter-warehouse stock transfer orders."""
    rows = list(
        (
            await db.execute(
                select(StockTransfer)
                .where(StockTransfer.tenant_id == current_user.tenant_id)
                .order_by(StockTransfer.id.desc())
                .limit(limit)
            )
        )
        .scalars()
        .all()
    )
    if not rows:
        return []
    wh_map = {
        w.id: w.name
        for w in (
            await db.execute(select(Warehouse).where(Warehouse.tenant_id == current_user.tenant_id))
        )
        .scalars()
        .all()
    }
    it_map = {
        it.id: (it.sku, it.name)
        for it in (
            await db.execute(select(Item).where(Item.tenant_id == current_user.tenant_id))
        )
        .scalars()
        .all()
    }
    out: list[StockTransferResponse] = []
    for r in rows:
        dto = StockTransferResponse.model_validate(r)
        dto.from_warehouse_name = wh_map.get(r.from_warehouse_id, "")
        dto.to_warehouse_name = wh_map.get(r.to_warehouse_id, "")
        if r.item_id in it_map:
            dto.sku, dto.item_name = it_map[r.item_id]
        out.append(dto)
    return out


@router.post("/transfers", response_model=StockTransferResponse, status_code=status.HTTP_201_CREATED)
async def create_stock_transfer(
    payload: StockTransferCreate,
    _onboarding: Employee = Depends(require_approved_onboarding),
    current_user: Employee = Depends(require_task("inventory:manage_warehouses")),
    db: AsyncSession = Depends(get_db),
) -> StockTransferResponse:
    """Atomically transfer item stock from source warehouse to destination warehouse."""
    if payload.from_warehouse_id == payload.to_warehouse_id:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail={"error_code": "SAME_WAREHOUSE", "message": "Source and destination warehouses must be different."},
        )
    await ensure_default_warehouses(db, current_user.tenant_id)
    from_wh = (
        await db.execute(
            select(Warehouse).where(
                Warehouse.id == payload.from_warehouse_id,
                Warehouse.tenant_id == current_user.tenant_id,
            )
        )
    ).scalar_one_or_none()
    to_wh = (
        await db.execute(
            select(Warehouse).where(
                Warehouse.id == payload.to_warehouse_id,
                Warehouse.tenant_id == current_user.tenant_id,
            )
        )
    ).scalar_one_or_none()
    if from_wh is None or to_wh is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"error_code": "WAREHOUSE_NOT_FOUND", "message": "Source or destination warehouse not found."},
        )
    item = (
        await db.execute(
            select(Item).where(Item.id == payload.item_id, Item.tenant_id == current_user.tenant_id)
        )
    ).scalar_one_or_none()
    if item is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"error_code": "ITEM_NOT_FOUND", "item_id": payload.item_id},
        )

    src_stock = (
        await db.execute(
            select(WarehouseStock).where(
                WarehouseStock.tenant_id == current_user.tenant_id,
                WarehouseStock.warehouse_id == from_wh.id,
                WarehouseStock.item_id == item.id,
            )
        )
    ).scalar_one_or_none()
    available = src_stock.quantity if src_stock is not None else 0
    if available < payload.quantity:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={
                "error_code": "INSUFFICIENT_WAREHOUSE_STOCK",
                "message": f"'{from_wh.name}' only has {available} unit(s) of {item.sku} available.",
            },
        )

    src_stock.quantity = available - payload.quantity
    src_stock.updated_at = utc_now()

    dst_stock = (
        await db.execute(
            select(WarehouseStock).where(
                WarehouseStock.tenant_id == current_user.tenant_id,
                WarehouseStock.warehouse_id == to_wh.id,
                WarehouseStock.item_id == item.id,
            )
        )
    ).scalar_one_or_none()
    if dst_stock is None:
        dst_stock = WarehouseStock(
            tenant_id=current_user.tenant_id,
            warehouse_id=to_wh.id,
            item_id=item.id,
            quantity=payload.quantity,
        )
        db.add(dst_stock)
    else:
        dst_stock.quantity += payload.quantity
        dst_stock.updated_at = utc_now()

    t_num = await _next_transfer_number(db, current_user.tenant_id)
    trf = StockTransfer(
        tenant_id=current_user.tenant_id,
        transfer_number=t_num,
        from_warehouse_id=from_wh.id,
        to_warehouse_id=to_wh.id,
        item_id=item.id,
        quantity=payload.quantity,
        status="COMPLETED",
        notes=payload.notes.strip(),
        created_by=current_user.id,
    )
    db.add(trf)
    db.add(
        StockMovement(
            tenant_id=current_user.tenant_id,
            item_id=item.id,
            movement_type=MovementType.TRANSFER,
            qty_change=payload.quantity,
            actor_id=current_user.id,
            reason_code=f"{t_num}:{from_wh.code}->{to_wh.code}"[:120],
        )
    )
    await db.commit()
    await db.refresh(trf)

    dto = StockTransferResponse.model_validate(trf)
    dto.from_warehouse_name = from_wh.name
    dto.to_warehouse_name = to_wh.name
    dto.sku = item.sku
    dto.item_name = item.name
    return dto
