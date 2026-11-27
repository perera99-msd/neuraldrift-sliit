"""Purchase Order REST endpoints with lifecycle validation, concurrency-safe PO numbering, CRUD, and cost thresholds."""

from __future__ import annotations

from datetime import datetime, time, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import delete, func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

try:
    from project.config import get_settings
except ImportError:  # pragma: no cover
    from config import get_settings

from ..auth import can_view_cost, get_current_user, require_approved_onboarding, require_roles
from ..database import get_db
from ..email_service import get_colombo_now
from ..models import (
    Employee,
    EmployeeRole,
    GoodsReceivedNote,
    Item,
    ItemCategory,
    PODraftBackup,
    POLine,
    PurchaseOrder,
    PurchaseOrderStatus,
    SaasTenant,
    Supplier,
    utc_now,
)
from ..schemas import (
    CategoryCreate,
    CategoryOut,
    CategoryUpdate,
    CompanyHeaderInfo,
    PODraftBackupPayload,
    PODraftBackupResponse,
    POLineCreate,
    PurchaseOrderCreate,
    PurchaseOrderResponse,
    PurchaseOrderStatusUpdate,
    PurchaseOrderStorekeeperResponse,
    PurchaseOrderUpdate,
    SupplierCreate,
    SupplierOut,
    SupplierUpdate,
)

router = APIRouter(prefix="/api/po", tags=["purchase_orders"])

VALID_PO_TRANSITIONS: dict[PurchaseOrderStatus, set[PurchaseOrderStatus]] = {
    PurchaseOrderStatus.DRAFT: {
        PurchaseOrderStatus.PENDING_APPROVAL,
        PurchaseOrderStatus.CANCELLED,
    },
    PurchaseOrderStatus.PENDING_APPROVAL: {
        PurchaseOrderStatus.APPROVED,
        PurchaseOrderStatus.DRAFT,
        PurchaseOrderStatus.CANCELLED,
    },
    PurchaseOrderStatus.APPROVED: {
        PurchaseOrderStatus.PARTIALLY_RECEIVED,
        PurchaseOrderStatus.RECEIVED,
        PurchaseOrderStatus.CANCELLED,
    },
    PurchaseOrderStatus.PARTIALLY_RECEIVED: {
        PurchaseOrderStatus.RECEIVED,
        PurchaseOrderStatus.CLOSED,
    },
    PurchaseOrderStatus.RECEIVED: {PurchaseOrderStatus.CLOSED},
    PurchaseOrderStatus.CLOSED: set(),
    PurchaseOrderStatus.CANCELLED: set(),
}


def _serialize_po(
    po: PurchaseOrder, role: EmployeeRole
) -> PurchaseOrderResponse | PurchaseOrderStorekeeperResponse:
    supplier_name = po.supplier.name if getattr(po, "supplier", None) is not None else ""
    po_number = po.po_number or f"PO-{po.id:06d}"
    if can_view_cost(role):
        model = PurchaseOrderResponse.model_validate(po)
        model.supplier_name = supplier_name
        model.po_number = po_number
        return model
    model_sk = PurchaseOrderStorekeeperResponse.model_validate(po)
    model_sk.supplier_name = supplier_name
    model_sk.po_number = po_number
    return model_sk


async def _next_po_number_candidate(db: AsyncSession, tenant_id: str, offset: int = 0) -> str:
    """Compute the next sequential PO number `PO-YYYYMMDD-XXXX` for a tenant."""
    date_prefix = f"PO-{get_colombo_now().strftime('%Y%m%d')}-"
    existing = (
        await db.execute(
            select(PurchaseOrder.po_number).where(
                PurchaseOrder.tenant_id == tenant_id,
                PurchaseOrder.po_number.like(f"{date_prefix}%"),
            )
        )
    ).scalars().all()
    max_seq = 0
    for code in existing:
        if not code or not code.startswith(date_prefix):
            continue
        tail = code[len(date_prefix):]
        if tail.isdigit():
            max_seq = max(max_seq, int(tail))
    return f"{date_prefix}{max_seq + 1 + offset:04d}"


@router.get("/suppliers", response_model=list[SupplierOut])
async def list_suppliers(
    search: Optional[str] = Query(default=None),
    current_user: Employee = Depends(
        require_roles(
            EmployeeRole.STOREKEEPER,
            EmployeeRole.PURCHASING_OFFICER,
            EmployeeRole.MANAGER,
            EmployeeRole.ADMIN,
        )
    ),
    db: AsyncSession = Depends(get_db),
) -> list[Supplier]:
    """List suppliers available in the active tenant with optional search."""
    stmt = select(Supplier).where(Supplier.tenant_id == current_user.tenant_id)
    if search and search.strip():
        q = f"%{search.strip()}%"
        stmt = stmt.where(
            or_(
                Supplier.name.ilike(q),
                Supplier.contact_person.ilike(q),
                Supplier.email.ilike(q),
                Supplier.phone.ilike(q),
                Supplier.landline.ilike(q),
            )
        )
    res = await db.execute(stmt.order_by(Supplier.name.asc()))
    return list(res.scalars().all())


@router.post("/suppliers", response_model=SupplierOut, status_code=status.HTTP_201_CREATED)
async def create_supplier(
    payload: SupplierCreate,
    _onboarding: Employee = Depends(require_approved_onboarding),
    current_user: Employee = Depends(
        require_roles(EmployeeRole.PURCHASING_OFFICER, EmployeeRole.MANAGER, EmployeeRole.ADMIN)
    ),
    db: AsyncSession = Depends(get_db),
) -> Supplier:
    """Create a new supplier with contact person, address, email, phone, and landline."""
    sup = Supplier(
        tenant_id=current_user.tenant_id,
        name=payload.name.strip(),
        contact_person=payload.contact_person.strip(),
        address=payload.address.strip(),
        email=payload.email.strip(),
        phone=payload.phone.strip(),
        landline=payload.landline.strip(),
        avg_lead_time_days=payload.avg_lead_time_days,
        reliability_score=payload.reliability_score,
    )
    db.add(sup)
    await db.commit()
    await db.refresh(sup)
    return sup


@router.put("/suppliers/{supplier_id}", response_model=SupplierOut)
async def update_supplier(
    supplier_id: int,
    payload: SupplierUpdate,
    _onboarding: Employee = Depends(require_approved_onboarding),
    current_user: Employee = Depends(
        require_roles(EmployeeRole.PURCHASING_OFFICER, EmployeeRole.MANAGER, EmployeeRole.ADMIN)
    ),
    db: AsyncSession = Depends(get_db),
) -> Supplier:
    """Update an existing supplier's contact details."""
    sup = (
        await db.execute(
            select(Supplier).where(
                Supplier.id == supplier_id,
                Supplier.tenant_id == current_user.tenant_id,
            )
        )
    ).scalar_one_or_none()
    if sup is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"error_code": "SUPPLIER_NOT_FOUND", "supplier_id": supplier_id},
        )
    for field in ("name", "contact_person", "address", "email", "phone", "landline"):
        val = getattr(payload, field)
        if val is not None:
            setattr(sup, field, val.strip())
    if payload.avg_lead_time_days is not None:
        sup.avg_lead_time_days = payload.avg_lead_time_days
    if payload.reliability_score is not None:
        sup.reliability_score = payload.reliability_score
    await db.commit()
    await db.refresh(sup)
    return sup


@router.delete("/suppliers/{supplier_id}")
async def delete_supplier(
    supplier_id: int,
    _onboarding: Employee = Depends(require_approved_onboarding),
    current_user: Employee = Depends(
        require_roles(EmployeeRole.PURCHASING_OFFICER, EmployeeRole.MANAGER, EmployeeRole.ADMIN)
    ),
    db: AsyncSession = Depends(get_db),
) -> dict[str, str | int]:
    """Delete a supplier if it has no linked purchase orders."""
    sup = (
        await db.execute(
            select(Supplier).where(
                Supplier.id == supplier_id,
                Supplier.tenant_id == current_user.tenant_id,
            )
        )
    ).scalar_one_or_none()
    if sup is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"error_code": "SUPPLIER_NOT_FOUND", "supplier_id": supplier_id},
        )
    po_count = (
        await db.execute(
            select(func.count(PurchaseOrder.id)).where(
                PurchaseOrder.supplier_id == sup.id,
                PurchaseOrder.tenant_id == current_user.tenant_id,
            )
        )
    ).scalar_one()
    if po_count > 0:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={
                "error_code": "SUPPLIER_IN_USE",
                "message": f"Cannot delete '{sup.name}' because {po_count} purchase order(s) reference it.",
            },
        )
    await db.delete(sup)
    await db.commit()
    return {"status": "deleted", "supplier_id": supplier_id}


@router.get("/categories", response_model=list[CategoryOut])
async def list_categories(
    search: Optional[str] = Query(default=None),
    current_user: Employee = Depends(
        require_roles(
            EmployeeRole.STOREKEEPER,
            EmployeeRole.PURCHASING_OFFICER,
            EmployeeRole.MANAGER,
            EmployeeRole.ADMIN,
        )
    ),
    db: AsyncSession = Depends(get_db),
) -> list[ItemCategory]:
    """List categories in the active tenant (auto-syncing existing item categories on first load)."""
    existing_names = set(
        (
            await db.execute(
                select(ItemCategory.name).where(ItemCategory.tenant_id == current_user.tenant_id)
            )
        ).scalars().all()
    )
    item_cats = (
        await db.execute(
            select(Item.category).where(Item.tenant_id == current_user.tenant_id).distinct()
        )
    ).scalars().all()
    added_any = False
    for cat_name in item_cats:
        clean = (cat_name or "").strip()
        if clean and clean not in existing_names:
            db.add(ItemCategory(tenant_id=current_user.tenant_id, name=clean))
            existing_names.add(clean)
            added_any = True
    if added_any:
        await db.commit()

    stmt = select(ItemCategory).where(ItemCategory.tenant_id == current_user.tenant_id)
    if search and search.strip():
        q = f"%{search.strip()}%"
        stmt = stmt.where(
            or_(ItemCategory.name.ilike(q), ItemCategory.description.ilike(q))
        )
    return list((await db.execute(stmt.order_by(ItemCategory.name.asc()))).scalars().all())


@router.post("/categories", response_model=CategoryOut, status_code=status.HTTP_201_CREATED)
async def create_category(
    payload: CategoryCreate,
    _onboarding: Employee = Depends(require_approved_onboarding),
    current_user: Employee = Depends(
        require_roles(EmployeeRole.PURCHASING_OFFICER, EmployeeRole.MANAGER, EmployeeRole.ADMIN)
    ),
    db: AsyncSession = Depends(get_db),
) -> ItemCategory:
    """Create a new item category."""
    clean_name = payload.name.strip()
    dup = (
        await db.execute(
            select(ItemCategory).where(
                ItemCategory.tenant_id == current_user.tenant_id,
                func.lower(ItemCategory.name) == clean_name.lower(),
            )
        )
    ).scalar_one_or_none()
    if dup is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={"error_code": "CATEGORY_EXISTS", "message": f"Category '{clean_name}' already exists."},
        )
    cat = ItemCategory(
        tenant_id=current_user.tenant_id,
        name=clean_name,
        description=payload.description.strip(),
    )
    db.add(cat)
    await db.commit()
    await db.refresh(cat)
    return cat


@router.put("/categories/{category_id}", response_model=CategoryOut)
async def update_category(
    category_id: int,
    payload: CategoryUpdate,
    _onboarding: Employee = Depends(require_approved_onboarding),
    current_user: Employee = Depends(
        require_roles(EmployeeRole.PURCHASING_OFFICER, EmployeeRole.MANAGER, EmployeeRole.ADMIN)
    ),
    db: AsyncSession = Depends(get_db),
) -> ItemCategory:
    """Update an existing category."""
    cat = (
        await db.execute(
            select(ItemCategory).where(
                ItemCategory.id == category_id,
                ItemCategory.tenant_id == current_user.tenant_id,
            )
        )
    ).scalar_one_or_none()
    if cat is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"error_code": "CATEGORY_NOT_FOUND", "category_id": category_id},
        )
    if payload.name is not None:
        clean_name = payload.name.strip()
        dup = (
            await db.execute(
                select(ItemCategory).where(
                    ItemCategory.tenant_id == current_user.tenant_id,
                    func.lower(ItemCategory.name) == clean_name.lower(),
                    ItemCategory.id != category_id,
                )
            )
        ).scalar_one_or_none()
        if dup is not None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail={"error_code": "CATEGORY_EXISTS", "message": f"Category '{clean_name}' already exists."},
            )
        cat.name = clean_name
    if payload.description is not None:
        cat.description = payload.description.strip()
    await db.commit()
    await db.refresh(cat)
    return cat


@router.delete("/categories/{category_id}")
async def delete_category(
    category_id: int,
    _onboarding: Employee = Depends(require_approved_onboarding),
    current_user: Employee = Depends(
        require_roles(EmployeeRole.PURCHASING_OFFICER, EmployeeRole.MANAGER, EmployeeRole.ADMIN)
    ),
    db: AsyncSession = Depends(get_db),
) -> dict[str, str | int]:
    """Delete a category if no items currently use it."""
    cat = (
        await db.execute(
            select(ItemCategory).where(
                ItemCategory.id == category_id,
                ItemCategory.tenant_id == current_user.tenant_id,
            )
        )
    ).scalar_one_or_none()
    if cat is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"error_code": "CATEGORY_NOT_FOUND", "category_id": category_id},
        )
    used_count = (
        await db.execute(
            select(func.count(Item.id)).where(
                Item.tenant_id == current_user.tenant_id,
                func.lower(Item.category) == cat.name.lower(),
            )
        )
    ).scalar_one()
    if used_count > 0:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={
                "error_code": "CATEGORY_IN_USE",
                "message": f"Cannot delete '{cat.name}' because {used_count} item(s) use this category.",
            },
        )
    await db.delete(cat)
    await db.commit()
    return {"status": "deleted", "category_id": category_id}


@router.get("/company-header", response_model=CompanyHeaderInfo)
async def get_company_header(
    current_user: Employee = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> CompanyHeaderInfo:
    """Return logged-in company details for A4 Purchase Order printing."""
    tenant = (
        await db.execute(
            select(SaasTenant).where(SaasTenant.id == current_user.tenant_id)
        )
    ).scalar_one_or_none()
    if tenant is not None:
        return CompanyHeaderInfo(
            tenant_id=tenant.id,
            business_name=tenant.business_name,
            owner_name=tenant.owner_name,
            contact_email=tenant.contact_email,
            business_phone=tenant.business_phone or "",
            business_address=tenant.business_address or "",
            logo_url=tenant.logo_url,
        )
    return CompanyHeaderInfo(
        tenant_id=current_user.tenant_id,
        business_name="Zentio ERP Solutions",
        owner_name=current_user.username,
        contact_email=current_user.email or "procurement@zentio-erp.io",
        business_phone="+94 11 234 5678",
        business_address="Level 14, World Trade Center, Colombo 01, Sri Lanka",
        logo_url=None,
    )


@router.get("/next-number")
async def preview_next_po_number(
    current_user: Employee = Depends(
        require_roles(
            EmployeeRole.PURCHASING_OFFICER,
            EmployeeRole.MANAGER,
            EmployeeRole.ADMIN,
        )
    ),
    db: AsyncSession = Depends(get_db),
) -> dict[str, str]:
    """Preview the next auto-generated PO number (final uniqueness enforced atomically on save)."""
    candidate = await _next_po_number_candidate(db, current_user.tenant_id)
    return {"po_number": candidate}


@router.get("/draft-backup", response_model=Optional[PODraftBackupResponse])
async def get_po_draft_backup(
    current_user: Employee = Depends(
        require_roles(
            EmployeeRole.PURCHASING_OFFICER,
            EmployeeRole.MANAGER,
            EmployeeRole.ADMIN,
        )
    ),
    db: AsyncSession = Depends(get_db),
) -> PODraftBackup | None:
    """Return the user's latest 30s auto-saved PO draft backup from `po_draft_backups`."""
    return (
        await db.execute(
            select(PODraftBackup).where(
                PODraftBackup.tenant_id == current_user.tenant_id,
                PODraftBackup.employee_id == current_user.id,
            )
        )
    ).scalar_one_or_none()


@router.put("/draft-backup", response_model=PODraftBackupResponse)
async def upsert_po_draft_backup(
    payload: PODraftBackupPayload,
    current_user: Employee = Depends(
        require_roles(
            EmployeeRole.PURCHASING_OFFICER,
            EmployeeRole.MANAGER,
            EmployeeRole.ADMIN,
        )
    ),
    db: AsyncSession = Depends(get_db),
) -> PODraftBackup:
    """Save or update the 30-second auto-backup PO draft in `po_draft_backups` (never `purchase_orders`)."""
    backup = (
        await db.execute(
            select(PODraftBackup).where(
                PODraftBackup.tenant_id == current_user.tenant_id,
                PODraftBackup.employee_id == current_user.id,
            )
        )
    ).scalar_one_or_none()
    if backup is None:
        backup = PODraftBackup(
            tenant_id=current_user.tenant_id,
            employee_id=current_user.id,
        )
        db.add(backup)
    backup.editing_po_id = payload.editing_po_id
    backup.po_number_preview = payload.po_number_preview
    backup.supplier_id = payload.supplier_id
    backup.expected_date = payload.expected_date
    backup.notes = payload.notes
    backup.lines_json = payload.lines
    backup.updated_at = utc_now()
    await db.commit()
    await db.refresh(backup)
    return backup


@router.delete("/draft-backup")
async def delete_po_draft_backup(
    current_user: Employee = Depends(
        require_roles(
            EmployeeRole.PURCHASING_OFFICER,
            EmployeeRole.MANAGER,
            EmployeeRole.ADMIN,
        )
    ),
    db: AsyncSession = Depends(get_db),
) -> dict[str, str]:
    """Clear the user's temporary PO draft backup after save or discard."""
    await db.execute(
        delete(PODraftBackup).where(
            PODraftBackup.tenant_id == current_user.tenant_id,
            PODraftBackup.employee_id == current_user.id,
        )
    )
    await db.commit()
    return {"status": "cleared"}


@router.get("/")
async def list_purchase_orders(
    po_status: Optional[PurchaseOrderStatus] = Query(default=None, alias="status"),
    search: Optional[str] = Query(default=None),
    date_from: Optional[str] = Query(default=None),
    date_to: Optional[str] = Query(default=None),
    supplier_id: Optional[int] = Query(default=None),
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
) -> list[PurchaseOrderResponse | PurchaseOrderStorekeeperResponse]:
    """List purchase orders in the active tenant with optional search and date filters."""
    stmt = (
        select(PurchaseOrder)
        .options(selectinload(PurchaseOrder.lines), selectinload(PurchaseOrder.supplier))
        .where(PurchaseOrder.tenant_id == current_user.tenant_id)
    )
    if po_status is not None:
        stmt = stmt.where(PurchaseOrder.status == po_status)
    if supplier_id is not None:
        stmt = stmt.where(PurchaseOrder.supplier_id == supplier_id)
    if search and search.strip():
        q = f"%{search.strip()}%"
        stmt = stmt.outerjoin(Supplier, PurchaseOrder.supplier_id == Supplier.id).where(
            or_(
                PurchaseOrder.po_number.ilike(q),
                PurchaseOrder.notes.ilike(q),
                Supplier.name.ilike(q),
            )
        )
    if date_from:
        try:
            start_dt = datetime.combine(datetime.strptime(date_from, "%Y-%m-%d").date(), time.min, tzinfo=timezone.utc)
            stmt = stmt.where(PurchaseOrder.created_at >= start_dt)
        except ValueError:
            pass
    if date_to:
        try:
            end_dt = datetime.combine(datetime.strptime(date_to, "%Y-%m-%d").date(), time.max, tzinfo=timezone.utc)
            stmt = stmt.where(PurchaseOrder.created_at <= end_dt)
        except ValueError:
            pass

    if sort.lower() == "desc":
        stmt = stmt.order_by(PurchaseOrder.id.desc())
    else:
        stmt = stmt.order_by(PurchaseOrder.id.asc())

    stmt = stmt.offset(offset).limit(limit)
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
            .options(selectinload(PurchaseOrder.lines), selectinload(PurchaseOrder.supplier))
            .where(PurchaseOrder.id == po_id, PurchaseOrder.tenant_id == current_user.tenant_id)
        )
    ).scalar_one_or_none()
    if po is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"error_code": "PO_NOT_FOUND", "po_id": po_id},
        )
    return _serialize_po(po, current_user.role)


async def _resolve_po_lines(
    db: AsyncSession,
    tenant_id: str,
    lines: list[POLineCreate],
) -> list[tuple[int, int, float]]:
    """Validate existing item_ids and auto-create any new items not yet in the catalog."""
    existing_ids = sorted({line.item_id for line in lines if line.item_id is not None})
    found_item_ids: set[int] = set()
    if existing_ids:
        found_item_ids = set(
            (
                await db.execute(
                    select(Item.id).where(Item.tenant_id == tenant_id, Item.id.in_(existing_ids))
                )
            ).scalars().all()
        )
        missing = [iid for iid in existing_ids if iid not in found_item_ids]
        if missing:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail={"error_code": "ITEM_NOT_FOUND", "item_ids": missing},
            )

    sku_cache: dict[str, int] = {}
    resolved: list[tuple[int, int, float]] = []
    for idx, line in enumerate(lines):
        if line.item_id is not None:
            resolved.append((line.item_id, line.ordered_qty, line.unit_price))
            continue

        raw_name = (line.new_item_name or "").strip()
        if not raw_name:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail={
                    "error_code": "INVALID_NEW_ITEM",
                    "message": "New PO items without an item_id must provide new_item_name.",
                },
            )
        raw_sku = (line.new_item_sku or "").strip().upper()
        if not raw_sku:
            raw_sku = f"NEW-{get_colombo_now().strftime('%y%m%d%H%M%S')}-{idx + 1}"

        if raw_sku in sku_cache:
            resolved.append((sku_cache[raw_sku], line.ordered_qty, line.unit_price))
            continue

        existing_by_sku = (
            await db.execute(
                select(Item).where(Item.tenant_id == tenant_id, Item.sku == raw_sku)
            )
        ).scalar_one_or_none()
        if existing_by_sku is not None:
            sku_cache[raw_sku] = existing_by_sku.id
            resolved.append((existing_by_sku.id, line.ordered_qty, line.unit_price))
            continue

        cat_name = ((line.new_item_category or "New Item").strip() or "New Item")[:120]
        existing_cat = (
            await db.execute(
                select(ItemCategory).where(
                    ItemCategory.tenant_id == tenant_id,
                    func.lower(ItemCategory.name) == cat_name.lower(),
                )
            )
        ).scalar_one_or_none()
        if existing_cat is None:
            db.add(ItemCategory(tenant_id=tenant_id, name=cat_name))
            await db.flush()

        new_item = Item(
            tenant_id=tenant_id,
            sku=raw_sku[:64],
            name=raw_name[:200],
            category=cat_name,
            unit_cost=float(line.unit_price),
            sale_price=float(
                line.new_item_sale_price
                if line.new_item_sale_price is not None
                else round(float(line.unit_price) * 1.25, 2)
            ),
            stock_qty=0,
            reorder_point=10,
            safety_stock=5,
        )
        db.add(new_item)
        await db.flush()
        sku_cache[raw_sku] = new_item.id
        resolved.append((new_item.id, line.ordered_qty, line.unit_price))

    return resolved


@router.post("/", response_model=PurchaseOrderResponse, status_code=status.HTTP_201_CREATED)
async def create_purchase_order(
    payload: PurchaseOrderCreate,
    _onboarding: Employee = Depends(require_approved_onboarding),
    current_user: Employee = Depends(
        require_roles(EmployeeRole.PURCHASING_OFFICER, EmployeeRole.MANAGER, EmployeeRole.ADMIN)
    ),
    db: AsyncSession = Depends(get_db),
) -> PurchaseOrderResponse:
    """Create a new purchase order with concurrency-safe auto-generated PO number."""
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

    resolved_lines = await _resolve_po_lines(db, current_user.tenant_id, payload.lines)

    requested_number = (payload.po_number or "").strip()
    po: PurchaseOrder | None = None
    for attempt in range(10):
        candidate_no = (
            requested_number
            if (requested_number and attempt == 0)
            else await _next_po_number_candidate(db, current_user.tenant_id, offset=attempt)
        )
        try:
            async with db.begin_nested():
                po = PurchaseOrder(
                    tenant_id=current_user.tenant_id,
                    po_number=candidate_no,
                    supplier_id=payload.supplier_id,
                    status=payload.status,
                    notes=(payload.notes or "").strip(),
                    expected_date=payload.expected_date or None,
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
            detail={
                "error_code": "PO_NUMBER_CONFLICT",
                "message": "Could not allocate a unique PO number due to concurrent writes. Please retry.",
            },
        )

    for r_item_id, r_qty, r_price in resolved_lines:
        db.add(
            POLine(
                tenant_id=current_user.tenant_id,
                po_id=po.id,
                item_id=r_item_id,
                ordered_qty=r_qty,
                unit_price=r_price,
            )
        )

    await db.execute(
        delete(PODraftBackup).where(
            PODraftBackup.tenant_id == current_user.tenant_id,
            PODraftBackup.employee_id == current_user.id,
        )
    )
    await db.commit()
    loaded = (
        await db.execute(
            select(PurchaseOrder)
            .options(selectinload(PurchaseOrder.lines), selectinload(PurchaseOrder.supplier))
            .where(PurchaseOrder.id == po.id)
            .execution_options(populate_existing=True)
        )
    ).scalar_one()
    res = PurchaseOrderResponse.model_validate(loaded)
    res.supplier_name = loaded.supplier.name if loaded.supplier else ""
    res.po_number = loaded.po_number or f"PO-{loaded.id:06d}"
    return res


@router.put("/{po_id}", response_model=PurchaseOrderResponse)
async def update_purchase_order(
    po_id: int,
    payload: PurchaseOrderUpdate,
    _onboarding: Employee = Depends(require_approved_onboarding),
    current_user: Employee = Depends(
        require_roles(EmployeeRole.PURCHASING_OFFICER, EmployeeRole.MANAGER, EmployeeRole.ADMIN)
    ),
    db: AsyncSession = Depends(get_db),
) -> PurchaseOrderResponse:
    """Edit an existing DRAFT, PENDING_APPROVAL, or APPROVED PO (before GRN receiving)."""
    po = (
        await db.execute(
            select(PurchaseOrder)
            .options(selectinload(PurchaseOrder.lines), selectinload(PurchaseOrder.supplier))
            .where(PurchaseOrder.id == po_id, PurchaseOrder.tenant_id == current_user.tenant_id)
        )
    ).scalar_one_or_none()
    if po is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"error_code": "PO_NOT_FOUND", "po_id": po_id},
        )

    if po.status in (
        PurchaseOrderStatus.PARTIALLY_RECEIVED,
        PurchaseOrderStatus.RECEIVED,
        PurchaseOrderStatus.CLOSED,
        PurchaseOrderStatus.CANCELLED,
    ):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={
                "error_code": "PO_LOCKED",
                "message": f"PO {po.po_number or po.id} cannot be edited in status {po.status.value}.",
            },
        )

    if payload.supplier_id is not None:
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
        po.supplier_id = payload.supplier_id

    if payload.notes is not None:
        po.notes = payload.notes.strip()
    if payload.expected_date is not None:
        po.expected_date = payload.expected_date or None
    if payload.status is not None:
        if payload.status not in (PurchaseOrderStatus.DRAFT, PurchaseOrderStatus.PENDING_APPROVAL):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail={
                    "error_code": "INVALID_PO_STATUS_TRANSITION",
                    "message": "Edited POs can only be set to DRAFT or PENDING_APPROVAL.",
                },
            )
        po.status = payload.status

    if payload.lines is not None:
        if len(payload.lines) == 0:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail={"error_code": "EMPTY_PO_LINES", "message": "At least one line item is required."},
            )
        resolved_lines = await _resolve_po_lines(db, current_user.tenant_id, payload.lines)
        await db.execute(delete(POLine).where(POLine.po_id == po.id))
        for r_item_id, r_qty, r_price in resolved_lines:
            db.add(
                POLine(
                    tenant_id=current_user.tenant_id,
                    po_id=po.id,
                    item_id=r_item_id,
                    ordered_qty=r_qty,
                    unit_price=r_price,
                )
            )

    await db.execute(
        delete(PODraftBackup).where(
            PODraftBackup.tenant_id == current_user.tenant_id,
            PODraftBackup.employee_id == current_user.id,
        )
    )
    await db.commit()
    loaded = (
        await db.execute(
            select(PurchaseOrder)
            .options(selectinload(PurchaseOrder.lines), selectinload(PurchaseOrder.supplier))
            .where(PurchaseOrder.id == po.id)
            .execution_options(populate_existing=True)
        )
    ).scalar_one()
    res = PurchaseOrderResponse.model_validate(loaded)
    res.supplier_name = loaded.supplier.name if loaded.supplier else ""
    res.po_number = loaded.po_number or f"PO-{loaded.id:06d}"
    return res


@router.delete("/{po_id}")
async def delete_or_cancel_purchase_order(
    po_id: int,
    hard: bool = Query(default=False),
    _onboarding: Employee = Depends(require_approved_onboarding),
    current_user: Employee = Depends(
        require_roles(EmployeeRole.PURCHASING_OFFICER, EmployeeRole.MANAGER, EmployeeRole.ADMIN)
    ),
    db: AsyncSession = Depends(get_db),
) -> dict[str, str | int]:
    """Delete a DRAFT PO (or cancel/delete a non-received PO with no GRNs)."""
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

    grn_count = (
        await db.execute(
            select(func.count(GoodsReceivedNote.id)).where(
                GoodsReceivedNote.po_id == po.id,
                GoodsReceivedNote.tenant_id == current_user.tenant_id,
            )
        )
    ).scalar_one()
    if grn_count > 0 or po.status in (
        PurchaseOrderStatus.PARTIALLY_RECEIVED,
        PurchaseOrderStatus.RECEIVED,
        PurchaseOrderStatus.CLOSED,
    ):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={
                "error_code": "PO_HAS_GRN",
                "message": "Cannot delete or cancel a purchase order that already has Goods Received Notes.",
            },
        )

    po_number = po.po_number or f"PO-{po.id:06d}"
    if po.status == PurchaseOrderStatus.DRAFT or hard:
        await db.delete(po)
        await db.commit()
        return {"status": "deleted", "po_id": po_id, "po_number": po_number}

    po.status = PurchaseOrderStatus.CANCELLED
    await db.commit()
    return {"status": "cancelled", "po_id": po_id, "po_number": po_number}


@router.patch("/{po_id}/status", response_model=PurchaseOrderResponse)
async def update_purchase_order_status(
    po_id: int,
    payload: PurchaseOrderStatusUpdate,
    _onboarding: Employee = Depends(require_approved_onboarding),
    current_user: Employee = Depends(
        require_roles(EmployeeRole.PURCHASING_OFFICER, EmployeeRole.MANAGER, EmployeeRole.ADMIN)
    ),
    db: AsyncSession = Depends(get_db),
) -> PurchaseOrderResponse:
    """Transition a purchase order status while enforcing lifecycle and approval thresholds."""
    po = (
        await db.execute(
            select(PurchaseOrder)
            .options(selectinload(PurchaseOrder.lines), selectinload(PurchaseOrder.supplier))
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
    loaded = (
        await db.execute(
            select(PurchaseOrder)
            .options(selectinload(PurchaseOrder.lines), selectinload(PurchaseOrder.supplier))
            .where(PurchaseOrder.id == po.id)
            .execution_options(populate_existing=True)
        )
    ).scalar_one()
    res = PurchaseOrderResponse.model_validate(loaded)
    res.supplier_name = loaded.supplier.name if loaded.supplier else ""
    res.po_number = loaded.po_number or f"PO-{loaded.id:06d}"
    return res
