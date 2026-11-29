"""RBAC Role, Task Assignment, and User CRUD REST endpoints."""

from __future__ import annotations

from collections import Counter

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import delete, func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from ..auth import get_current_user, hash_password, require_approved_onboarding
from ..database import get_db
from ..email_service import get_colombo_now
from ..models import (
    Approval,
    AttendanceRecord,
    Department,
    Employee,
    EmployeeRole,
    GoodsReceivedNote,
    LeaveRequest,
    PODraftBackup,
    PurchaseOrder,
    ReturnNote,
    RoleDefinition,
    Sale,
    StockMovement,
)
from ..rbac import (
    TASK_CATALOG,
    compute_tenant_seat_quotas,
    enforce_role_seat_quota,
    ensure_default_roles,
    require_task,
    sanitize_tasks,
)
from ..schemas import (
    EmployeeCreate,
    EmployeeResponse,
    EmployeeRoleAssign,
    EmployeeUpdate,
    RbacUsersListResponse,
    RoleCreate,
    RoleResponse,
    RoleUpdate,
    TaskCatalogItem,
    TenantSeatQuotaSummary,
)

router = APIRouter(prefix="/api/rbac", tags=["rbac"])


async def _resolve_role_assignment(
    db: AsyncSession,
    tenant_id: str,
    role_name: str,
) -> tuple[EmployeeRole, str]:
    """Resolve a role name (built-in or custom) into `(base_role_enum, assigned_role_str)`."""
    clean_name = (role_name or "").strip()
    if not clean_name:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail={"error_code": "INVALID_ROLE", "message": "Role name cannot be empty."},
        )
    await ensure_default_roles(db, tenant_id)
    role_def = (
        await db.execute(
            select(RoleDefinition).where(
                RoleDefinition.tenant_id == tenant_id,
                RoleDefinition.name == clean_name,
            )
        )
    ).scalar_one_or_none()
    if role_def is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"error_code": "ROLE_NOT_FOUND", "role_name": clean_name},
        )
    return role_def.base_role, role_def.name


@router.get("/tasks", response_model=list[TaskCatalogItem])
async def list_task_catalog(
    _current_user: Employee = Depends(get_current_user),
) -> list[TaskCatalogItem]:
    """Return all assignable RBAC action tasks grouped by module."""
    return [TaskCatalogItem(**item) for item in TASK_CATALOG]


@router.get("/roles", response_model=list[RoleResponse])
async def list_roles(
    current_user: Employee = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[RoleResponse]:
    """List all system and custom roles for the current tenant with user counts."""
    roles = await ensure_default_roles(db, current_user.tenant_id)
    employees = (
        await db.execute(
            select(Employee).where(Employee.tenant_id == current_user.tenant_id)
        )
    ).scalars().all()
    counts = Counter(emp.effective_role for emp in employees)

    return [
        RoleResponse(
            id=r.id,
            tenant_id=r.tenant_id,
            name=r.name,
            description=r.description,
            base_role=r.base_role,
            is_system=r.is_system,
            tasks_json=list(r.tasks_json or []),
            user_count=int(counts.get(r.name, 0)),
            created_at=r.created_at,
            updated_at=r.updated_at,
        )
        for r in roles
    ]


@router.post("/roles", response_model=RoleResponse, status_code=status.HTTP_201_CREATED)
async def create_role(
    payload: RoleCreate,
    _onboarding: Employee = Depends(require_approved_onboarding),
    current_user: Employee = Depends(require_task("rbac:manage_roles")),
    db: AsyncSession = Depends(get_db),
) -> RoleResponse:
    """Create a new custom role with assigned tasks."""
    await ensure_default_roles(db, current_user.tenant_id)
    if payload.base_role == EmployeeRole.ADMIN and current_user.role != EmployeeRole.ADMIN:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={
                "error_code": "ADMIN_ONLY_ADMIN_ROLE",
                "message": "Only Admin users can create Admin-tier roles.",
            },
        )
    clean_name = payload.name.strip()
    existing = (
        await db.execute(
            select(RoleDefinition).where(
                RoleDefinition.tenant_id == current_user.tenant_id,
                RoleDefinition.name == clean_name,
            )
        )
    ).scalar_one_or_none()
    if existing is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={"error_code": "ROLE_EXISTS", "message": f"Role '{clean_name}' already exists."},
        )

    now = get_colombo_now()
    role_def = RoleDefinition(
        tenant_id=current_user.tenant_id,
        name=clean_name,
        description=payload.description.strip(),
        base_role=payload.base_role,
        is_system=False,
        tasks_json=sanitize_tasks(payload.tasks),
        created_at=now,
        updated_at=now,
    )
    db.add(role_def)
    await db.commit()
    await db.refresh(role_def)

    return RoleResponse(
        id=role_def.id,
        tenant_id=role_def.tenant_id,
        name=role_def.name,
        description=role_def.description,
        base_role=role_def.base_role,
        is_system=role_def.is_system,
        tasks_json=list(role_def.tasks_json or []),
        user_count=0,
        created_at=role_def.created_at,
        updated_at=role_def.updated_at,
    )


@router.put("/roles/{role_id}", response_model=RoleResponse)
async def update_role(
    role_id: int,
    payload: RoleUpdate,
    _onboarding: Employee = Depends(require_approved_onboarding),
    current_user: Employee = Depends(require_task("rbac:manage_roles")),
    db: AsyncSession = Depends(get_db),
) -> RoleResponse:
    """Update a role's description, base tier, or assigned task permissions."""
    await ensure_default_roles(db, current_user.tenant_id)
    role_def = (
        await db.execute(
            select(RoleDefinition).where(
                RoleDefinition.id == role_id,
                RoleDefinition.tenant_id == current_user.tenant_id,
            )
        )
    ).scalar_one_or_none()
    if role_def is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"error_code": "ROLE_NOT_FOUND", "role_id": role_id},
        )

    if payload.description is not None:
        role_def.description = payload.description.strip()
    if (role_def.base_role == EmployeeRole.ADMIN or payload.base_role == EmployeeRole.ADMIN) and current_user.role != EmployeeRole.ADMIN:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={
                "error_code": "ADMIN_ONLY_ADMIN_ROLE",
                "message": "Only Admin users can modify or assign Admin-tier roles.",
            },
        )
    if payload.base_role is not None and not role_def.is_system and payload.base_role != role_def.base_role:
        assigned_emps = (
            await db.execute(
                select(Employee).where(
                    Employee.tenant_id == current_user.tenant_id,
                    Employee.assigned_role == role_def.name,
                )
            )
        ).scalars().all()
        if assigned_emps:
            summary = await compute_tenant_seat_quotas(db, current_user.tenant_id)
            if not summary.unlimited:
                target_q = summary.role_quotas.get(payload.base_role.value)
                if target_q and target_q.max is not None and target_q.used + len(assigned_emps) > target_q.max:
                    await enforce_role_seat_quota(
                        db,
                        current_user.tenant_id,
                        payload.base_role,
                        additional_needed=len(assigned_emps),
                    )
            for a_emp in assigned_emps:
                a_emp.role = payload.base_role
        role_def.base_role = payload.base_role
    if payload.tasks is not None:
        cleaned = sanitize_tasks(payload.tasks)
        # Prevent Admin from locking itself out of role/user management
        if role_def.name == EmployeeRole.ADMIN.value:
            for required in ("rbac:manage_roles", "rbac:manage_users"):
                if required not in cleaned:
                    cleaned.append(required)
        role_def.tasks_json = cleaned

    role_def.updated_at = get_colombo_now()
    await db.commit()
    await db.refresh(role_def)

    employees = (
        await db.execute(
            select(Employee).where(Employee.tenant_id == current_user.tenant_id)
        )
    ).scalars().all()
    user_count = sum(1 for emp in employees if emp.effective_role == role_def.name)

    return RoleResponse(
        id=role_def.id,
        tenant_id=role_def.tenant_id,
        name=role_def.name,
        description=role_def.description,
        base_role=role_def.base_role,
        is_system=role_def.is_system,
        tasks_json=list(role_def.tasks_json or []),
        user_count=user_count,
        created_at=role_def.created_at,
        updated_at=role_def.updated_at,
    )


@router.delete("/roles/{role_id}")
async def delete_role(
    role_id: int,
    _onboarding: Employee = Depends(require_approved_onboarding),
    current_user: Employee = Depends(require_task("rbac:manage_roles")),
    db: AsyncSession = Depends(get_db),
) -> dict[str, str | int]:
    """Delete a custom role (system roles and roles with active users cannot be deleted)."""
    role_def = (
        await db.execute(
            select(RoleDefinition).where(
                RoleDefinition.id == role_id,
                RoleDefinition.tenant_id == current_user.tenant_id,
            )
        )
    ).scalar_one_or_none()
    if role_def is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"error_code": "ROLE_NOT_FOUND", "role_id": role_id},
        )
    if role_def.is_system:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={"error_code": "SYSTEM_ROLE_PROTECTED", "message": "Built-in system roles cannot be deleted."},
        )

    employees = (
        await db.execute(
            select(Employee).where(Employee.tenant_id == current_user.tenant_id)
        )
    ).scalars().all()
    if any(emp.effective_role == role_def.name for emp in employees):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={
                "error_code": "ROLE_IN_USE",
                "message": f"Reassign users off '{role_def.name}' before deleting this role.",
            },
        )

    await db.delete(role_def)
    await db.commit()
    return {"status": "deleted", "role_id": role_id}


# ---------------------------------------------------------------------------
# User CRUD, Seat Quotas & Role Assignment
# ---------------------------------------------------------------------------


@router.get("/quotas", response_model=TenantSeatQuotaSummary)
async def get_seat_quotas(
    current_user: Employee = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> TenantSeatQuotaSummary:
    """Return live role seat usage and Base Package caps for the authenticated tenant."""
    await ensure_default_roles(db, current_user.tenant_id)
    return await compute_tenant_seat_quotas(db, current_user.tenant_id)


@router.get("/users", response_model=RbacUsersListResponse)
async def list_users(
    current_user: Employee = Depends(require_task("rbac:manage_users")),
    db: AsyncSession = Depends(get_db),
) -> RbacUsersListResponse:
    """List all employees in the current tenant along with live per-role seat quotas."""
    await ensure_default_roles(db, current_user.tenant_id)
    rows = (
        await db.execute(
            select(Employee)
            .where(Employee.tenant_id == current_user.tenant_id)
            .order_by(Employee.id.asc())
        )
    ).scalars().all()
    quota_summary = await compute_tenant_seat_quotas(db, current_user.tenant_id)
    return RbacUsersListResponse(
        users=[
            EmployeeResponse(
                id=u.id,
                tenant_id=u.tenant_id,
                username=u.username,
                full_name=u.full_name,
                role=u.role,
                assigned_role=u.effective_role,
                email=u.email,
                masked_contact=u.masked_contact,
                onboarding_status=getattr(u, "onboarding_status", None) or "APPROVED",
            )
            for u in rows
        ],
        tenant_id=quota_summary.tenant_id,
        plan_code=quota_summary.plan_code,
        unlimited=quota_summary.unlimited,
        total_used=quota_summary.total_used,
        total_max=quota_summary.total_max,
        role_quotas=quota_summary.role_quotas,
    )


@router.post("/users", response_model=EmployeeResponse, status_code=status.HTTP_201_CREATED)
async def create_user(
    payload: EmployeeCreate,
    _onboarding: Employee = Depends(require_approved_onboarding),
    current_user: Employee = Depends(require_task("rbac:manage_users")),
    db: AsyncSession = Depends(get_db),
) -> EmployeeResponse:
    """Create a new employee account, enforcing Base Package per-role seat caps."""
    clean_username = payload.username.strip()
    if len(clean_username) < 2:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail={
                "error_code": "INVALID_USERNAME",
                "message": "Username must be at least 2 characters.",
            },
        )
    existing = (
        await db.execute(
            select(Employee.id).where(func.lower(Employee.username) == clean_username.lower())
        )
    ).scalar_one_or_none()
    if existing is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={"error_code": "USERNAME_EXISTS", "message": f"Username '{clean_username}' already exists."},
        )

    clean_email = (payload.email or "").strip()
    if clean_email:
        dup_email = (
            await db.execute(
                select(Employee.id).where(func.lower(Employee.email) == clean_email.lower())
            )
        ).scalar_one_or_none()
        if dup_email is not None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail={
                    "error_code": "EMAIL_EXISTS",
                    "message": "Email address is already registered to another account.",
                },
            )

    target_role_name = (payload.assigned_role or payload.role.value).strip()
    base_role, resolved_name = await _resolve_role_assignment(
        db, current_user.tenant_id, target_role_name
    )
    if base_role == EmployeeRole.ADMIN and current_user.role != EmployeeRole.ADMIN:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={
                "error_code": "ADMIN_ONLY_CREATE_ADMIN",
                "message": "Only Admin users can create another Admin account.",
            },
        )
    await enforce_role_seat_quota(db, current_user.tenant_id, base_role)

    clean_full_name = (payload.full_name or "").strip() or None
    emp = Employee(
        tenant_id=current_user.tenant_id,
        username=clean_username,
        full_name=clean_full_name,
        role=base_role,
        assigned_role=resolved_name,
        onboarding_status="APPROVED",
        password_hash=hash_password(payload.password),
        email=clean_email,
        masked_contact=(payload.masked_contact or "").strip(),
    )
    db.add(emp)
    await db.commit()
    await db.refresh(emp)

    return EmployeeResponse(
        id=emp.id,
        tenant_id=emp.tenant_id,
        username=emp.username,
        full_name=emp.full_name,
        role=emp.role,
        assigned_role=emp.effective_role,
        email=emp.email,
        masked_contact=emp.masked_contact,
        onboarding_status=emp.onboarding_status,
    )


@router.put("/users/{user_id}", response_model=EmployeeResponse)
async def update_user(
    user_id: int,
    payload: EmployeeUpdate,
    _onboarding: Employee = Depends(require_approved_onboarding),
    current_user: Employee = Depends(require_task("rbac:manage_users")),
    db: AsyncSession = Depends(get_db),
) -> EmployeeResponse:
    """Update an existing employee's username, full name, contact details, password, or assigned role."""
    emp = (
        await db.execute(
            select(Employee).where(
                Employee.id == user_id,
                Employee.tenant_id == current_user.tenant_id,
            )
        )
    ).scalar_one_or_none()
    if emp is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"error_code": "USER_NOT_FOUND", "user_id": user_id},
        )

    if emp.role == EmployeeRole.ADMIN and current_user.role != EmployeeRole.ADMIN:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={
                "error_code": "ADMIN_ONLY_MANAGE_ADMIN",
                "message": "Only Admin users can modify Admin accounts.",
            },
        )

    if payload.username is not None:
        clean_username = payload.username.strip()
        if len(clean_username) < 2:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail={
                    "error_code": "INVALID_USERNAME",
                    "message": "Username must be at least 2 characters.",
                },
            )
        dup_username = (
            await db.execute(
                select(Employee.id).where(
                    func.lower(Employee.username) == clean_username.lower(),
                    Employee.id != emp.id,
                )
            )
        ).scalar_one_or_none()
        if dup_username is not None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail={
                    "error_code": "USERNAME_EXISTS",
                    "message": f"Username '{clean_username}' is already taken.",
                },
            )
        emp.username = clean_username

    if payload.full_name is not None:
        emp.full_name = payload.full_name.strip() or None

    if payload.assigned_role is not None:
        base_role, resolved_name = await _resolve_role_assignment(
            db, current_user.tenant_id, payload.assigned_role
        )
        if base_role == EmployeeRole.ADMIN and current_user.role != EmployeeRole.ADMIN:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail={
                    "error_code": "ADMIN_ONLY_MANAGE_ADMIN",
                    "message": "Only Admin users can assign the Admin role.",
                },
            )
        await enforce_role_seat_quota(
            db, current_user.tenant_id, base_role, exclude_user_id=emp.id
        )
        emp.role = base_role
        emp.assigned_role = resolved_name
    if payload.email is not None:
        clean_email = payload.email.strip()
        if clean_email:
            dup_email = (
                await db.execute(
                    select(Employee.id).where(
                        func.lower(Employee.email) == clean_email.lower(),
                        Employee.id != emp.id,
                    )
                )
            ).scalar_one_or_none()
            if dup_email is not None:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail={
                        "error_code": "EMAIL_EXISTS",
                        "message": "Email address is already registered to another account.",
                    },
                )
        emp.email = clean_email
    if payload.masked_contact is not None:
        emp.masked_contact = payload.masked_contact.strip()
    if payload.password:
        emp.password_hash = hash_password(payload.password)

    await db.commit()
    await db.refresh(emp)
    return EmployeeResponse(
        id=emp.id,
        tenant_id=emp.tenant_id,
        username=emp.username,
        full_name=emp.full_name,
        role=emp.role,
        assigned_role=emp.effective_role,
        email=emp.email,
        masked_contact=emp.masked_contact,
        onboarding_status=getattr(emp, "onboarding_status", None) or "APPROVED",
    )


@router.put("/users/{user_id}/role", response_model=EmployeeResponse)
@router.patch("/users/{user_id}/role", response_model=EmployeeResponse, include_in_schema=False)
async def assign_user_role(
    user_id: int,
    payload: EmployeeRoleAssign,
    _onboarding: Employee = Depends(require_approved_onboarding),
    current_user: Employee = Depends(require_task("rbac:manage_users")),
    db: AsyncSession = Depends(get_db),
) -> EmployeeResponse:
    """Assign a system or custom role to an employee."""
    return await update_user(
        user_id=user_id,
        payload=EmployeeUpdate(assigned_role=payload.role_name),
        _onboarding=_onboarding,
        current_user=current_user,
        db=db,
    )


@router.delete("/users/{user_id}")
async def delete_user(
    user_id: int,
    _onboarding: Employee = Depends(require_approved_onboarding),
    current_user: Employee = Depends(require_task("rbac:manage_users")),
    db: AsyncSession = Depends(get_db),
) -> dict[str, str | int]:
    """Delete an employee account (blocks deleting self or the last Admin)."""
    if user_id == current_user.id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={"error_code": "CANNOT_DELETE_SELF", "message": "You cannot delete your own active account."},
        )

    emp = (
        await db.execute(
            select(Employee).where(
                Employee.id == user_id,
                Employee.tenant_id == current_user.tenant_id,
            )
        )
    ).scalar_one_or_none()
    if emp is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"error_code": "USER_NOT_FOUND", "user_id": user_id},
        )

    if emp.role == EmployeeRole.ADMIN and current_user.role != EmployeeRole.ADMIN:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={
                "error_code": "ADMIN_ONLY_MANAGE_ADMIN",
                "message": "Only Admin users can delete Admin accounts.",
            },
        )
    if emp.effective_role == EmployeeRole.ADMIN.value:
        admins = (
            await db.execute(
                select(Employee).where(
                    Employee.tenant_id == current_user.tenant_id,
                    Employee.role == EmployeeRole.ADMIN,
                )
            )
        ).scalars().all()
        if len(admins) <= 1:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail={"error_code": "LAST_ADMIN_PROTECTED", "message": "Cannot delete the last Admin account."},
            )

    # Reassign historical audit/transaction FKs and remove user-owned drafts/HR records before deleting
    await db.execute(
        update(Sale)
        .where(Sale.cashier_id == emp.id)
        .values(cashier_id=current_user.id)
    )
    await db.execute(
        update(GoodsReceivedNote)
        .where(GoodsReceivedNote.received_by == emp.id)
        .values(received_by=current_user.id)
    )
    await db.execute(
        update(StockMovement)
        .where(StockMovement.actor_id == emp.id)
        .values(actor_id=current_user.id)
    )
    await db.execute(
        update(AttendanceRecord)
        .where(AttendanceRecord.recorded_by == emp.id)
        .values(recorded_by=current_user.id)
    )
    await db.execute(
        update(Approval)
        .where(Approval.reviewer_id == emp.id)
        .values(reviewer_id=None)
    )
    await db.execute(
        update(PurchaseOrder)
        .where(PurchaseOrder.created_by == emp.id)
        .values(created_by=None)
    )
    await db.execute(
        update(ReturnNote)
        .where(ReturnNote.created_by == emp.id)
        .values(created_by=None)
    )
    await db.execute(
        update(Department)
        .where(Department.head_id == emp.id)
        .values(head_id=None)
    )
    await db.execute(
        update(LeaveRequest)
        .where(LeaveRequest.reviewer_id == emp.id)
        .values(reviewer_id=None)
    )
    await db.execute(delete(PODraftBackup).where(PODraftBackup.employee_id == emp.id))
    await db.execute(delete(AttendanceRecord).where(AttendanceRecord.employee_id == emp.id))
    await db.execute(delete(LeaveRequest).where(LeaveRequest.employee_id == emp.id))

    await db.delete(emp)
    await db.commit()
    return {"status": "deleted", "user_id": user_id}
