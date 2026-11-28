"""HR Module — Employee profiles, attendance, leave requests, and departments."""

from __future__ import annotations

from datetime import date, datetime, timedelta, timezone
from typing import Any, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import and_, func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from ..auth import get_current_user, hash_password, require_approved_onboarding
from ..database import get_db
from ..email_service import get_colombo_now
from ..models import (
    AttendanceRecord,
    AttendanceStatus,
    Department,
    Employee,
    EmployeeRole,
    EmploymentStatus,
    LeaveRequest,
    LeaveStatus,
    LeaveType,
)
from ..rbac import (
    enforce_role_seat_quota,
    require_hr_admin,
    require_hr_write,
    require_task,
    user_has_task,
)
from ..schemas import (
    AttendanceCreate,
    AttendanceResponse,
    AttendanceSummaryResponse,
    AttendanceUpdate,
    DepartmentCreate,
    DepartmentResponse,
    DepartmentUpdate,
    EmployeeHRCreate,
    EmployeeHRResponse,
    EmployeeHRUpdate,
    LeaveDecision,
    LeaveRequestCreate,
    LeaveRequestResponse,
)

router = APIRouter(prefix="/api/hr", tags=["hr"])

# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

_ADMIN_ONLY_ROLES = {EmployeeRole.ADMIN}
_MANAGER_AND_ABOVE = {EmployeeRole.MANAGER, EmployeeRole.ADMIN}


def _assert_manager_or_admin(user: Employee) -> None:
    if user.role not in _MANAGER_AND_ABOVE:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={
                "error_code": "PERMISSION_DENIED",
                "rbac_code": "RBAC_ROLE_VIOLATION",
                "role": user.effective_role,
                "message": "Only Manager or Admin may perform this action.",
            },
        )


def _assert_admin(user: Employee) -> None:
    if user.role not in _ADMIN_ONLY_ROLES:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={
                "error_code": "PERMISSION_DENIED",
                "rbac_code": "RBAC_ROLE_VIOLATION",
                "role": user.effective_role,
                "message": "Only Admin may perform this action.",
            },
        )


def _serialize_employee(
    emp: Employee,
    *,
    can_see_salary: bool,
    can_see_national_id: bool,
) -> EmployeeHRResponse:
    """Build an EmployeeHRResponse, masking sensitive fields based on the viewer's permissions."""
    return EmployeeHRResponse(
        id=emp.id,
        tenant_id=emp.tenant_id,
        username=emp.username,
        email=emp.email,
        masked_contact=emp.masked_contact,
        role=emp.role,
        assigned_role=emp.effective_role,
        full_name=emp.full_name,
        department=emp.department,
        job_title=emp.job_title,
        date_of_birth=emp.date_of_birth,
        hire_date=emp.hire_date,
        employment_status=emp.employment_status,
        salary=emp.salary if can_see_salary else None,
        national_id=emp.national_id if can_see_national_id else None,
        address=emp.address,
        emergency_contact_name=emp.emergency_contact_name,
        emergency_contact_phone=emp.emergency_contact_phone,
    )


async def _serialize_employee_for_viewer(
    db: AsyncSession,
    emp: Employee,
    viewer: Employee,
) -> EmployeeHRResponse:
    """Resolve viewer HR field permissions and serialize a single employee."""
    can_see_salary = await user_has_task(db, viewer, "hr:view_salary")
    can_see_national_id = await user_has_task(db, viewer, "hr:view_national_id")
    return _serialize_employee(
        emp,
        can_see_salary=can_see_salary,
        can_see_national_id=can_see_national_id,
    )


def _assert_hr_field_permissions(
    current_user: Employee,
    *,
    salary: Optional[float] = None,
    national_id: Optional[str] = None,
    role_changed: bool = False,
) -> None:
    """Enforce Phase 3 field-level RBAC for HR employee writes."""
    if current_user.role in _ADMIN_ONLY_ROLES:
        return
    if role_changed:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={
                "error_code": "PERMISSION_DENIED",
                "rbac_code": "RBAC_ROLE_VIOLATION",
                "message": "Only Admin may change an employee's role.",
            },
        )
    if national_id is not None:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={
                "error_code": "PERMISSION_DENIED",
                "rbac_code": "RBAC_ROLE_VIOLATION",
                "message": "Only Admin may set the national_id field.",
            },
        )
    if salary is not None:
        if current_user.salary is None or salary > current_user.salary:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail={
                    "error_code": "PERMISSION_DENIED",
                    "rbac_code": "RBAC_ROLE_VIOLATION",
                    "message": "Managers cannot set a salary above their own.",
                },
            )


def _calc_work_hours(check_in: Optional[datetime], check_out: Optional[datetime]) -> Optional[float]:
    if check_in and check_out and check_out > check_in:
        return round((check_out - check_in).total_seconds() / 3600, 2)
    return None


def _calc_leave_days(start: date, end: date) -> float:
    delta = (end - start).days + 1
    return max(0.0, float(delta))


# ===========================================================================
# Employee HR Profile CRUD
# ===========================================================================


@router.get("/employees", response_model=List[EmployeeHRResponse])
async def list_hr_employees(
    department: Optional[str] = Query(default=None),
    employment_status: Optional[str] = Query(default=None),
    q: Optional[str] = Query(default=None, description="Search by username, full_name, or email"),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    current_user: Employee = Depends(require_task("hr:view_employees")),
    db: AsyncSession = Depends(get_db),
) -> List[EmployeeHRResponse]:
    """List all employees with HR profiles (Manager & Admin only)."""
    stmt = select(Employee).where(Employee.tenant_id == current_user.tenant_id)
    if department:
        stmt = stmt.where(Employee.department == department)
    if employment_status:
        stmt = stmt.where(Employee.employment_status == employment_status)
    if q:
        term = f"%{q.strip()}%"
        stmt = stmt.where(
            Employee.username.ilike(term)
            | Employee.email.ilike(term)
            | (Employee.full_name.ilike(term))
        )
    stmt = stmt.order_by(Employee.id.asc()).offset((page - 1) * page_size).limit(page_size)
    rows = (await db.execute(stmt)).scalars().all()
    can_see_salary = await user_has_task(db, current_user, "hr:view_salary")
    can_see_national_id = await user_has_task(db, current_user, "hr:view_national_id")
    return [
        _serialize_employee(
            emp,
            can_see_salary=can_see_salary,
            can_see_national_id=can_see_national_id,
        )
        for emp in rows
    ]


@router.get("/employees/{employee_id}", response_model=EmployeeHRResponse)
async def get_hr_employee(
    employee_id: int,
    current_user: Employee = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> EmployeeHRResponse:
    """Get a single employee's HR profile. Managers/Admins see any employee; others see only themselves."""
    # Non-manager can only view their own profile
    if current_user.role not in _MANAGER_AND_ABOVE and current_user.id != employee_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={
                "error_code": "PERMISSION_DENIED",
                "rbac_code": "RBAC_ROLE_VIOLATION",
                "message": "You can only view your own HR profile.",
            },
        )
    emp = (
        await db.execute(
            select(Employee).where(
                Employee.id == employee_id,
                Employee.tenant_id == current_user.tenant_id,
            )
        )
    ).scalar_one_or_none()
    if emp is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"error_code": "EMPLOYEE_NOT_FOUND", "employee_id": employee_id},
        )
    return await _serialize_employee_for_viewer(db, emp, current_user)


@router.post("/employees", response_model=EmployeeHRResponse, status_code=status.HTTP_201_CREATED)
async def create_hr_employee(
    payload: EmployeeHRCreate,
    _onboarding: Employee = Depends(require_approved_onboarding),
    current_user: Employee = Depends(require_hr_write),
    db: AsyncSession = Depends(get_db),
) -> EmployeeHRResponse:
    """Create a new employee account with an HR profile (Manager & Admin)."""
    if current_user.role not in _ADMIN_ONLY_ROLES and payload.role in _MANAGER_AND_ABOVE:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={
                "error_code": "PERMISSION_DENIED",
                "rbac_code": "RBAC_ROLE_VIOLATION",
                "message": "Only Admin may create Manager or Admin accounts.",
            },
        )
    _assert_hr_field_permissions(
        current_user,
        salary=payload.salary,
        national_id=payload.national_id,
        role_changed=False,
    )

    clean_username = payload.username.strip()
    existing = (
        await db.execute(select(Employee).where(Employee.username == clean_username))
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
                detail={"error_code": "EMAIL_EXISTS", "message": "Email address is already registered."},
            )

    await enforce_role_seat_quota(db, current_user.tenant_id, payload.role)

    emp = Employee(
        tenant_id=current_user.tenant_id,
        username=clean_username,
        role=payload.role,
        assigned_role=(payload.assigned_role or payload.role.value).strip(),
        onboarding_status="APPROVED",
        password_hash=hash_password(payload.password),
        email=clean_email,
        masked_contact=(payload.masked_contact or "").strip(),
        full_name=payload.full_name,
        department=payload.department,
        job_title=payload.job_title,
        date_of_birth=payload.date_of_birth,
        hire_date=payload.hire_date,
        employment_status=payload.employment_status or EmploymentStatus.ACTIVE,
        salary=payload.salary,
        national_id=payload.national_id,
        address=payload.address,
        emergency_contact_name=payload.emergency_contact_name,
        emergency_contact_phone=payload.emergency_contact_phone,
    )
    db.add(emp)
    await db.commit()
    await db.refresh(emp)
    return await _serialize_employee_for_viewer(db, emp, current_user)


@router.put("/employees/{employee_id}", response_model=EmployeeHRResponse)
async def update_hr_employee(
    employee_id: int,
    payload: EmployeeHRUpdate,
    _onboarding: Employee = Depends(require_approved_onboarding),
    current_user: Employee = Depends(require_hr_write),
    db: AsyncSession = Depends(get_db),
) -> EmployeeHRResponse:
    """Update an employee's HR profile fields (Manager & Admin only)."""
    emp = (
        await db.execute(
            select(Employee).where(
                Employee.id == employee_id,
                Employee.tenant_id == current_user.tenant_id,
            )
        )
    ).scalar_one_or_none()
    if emp is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"error_code": "EMPLOYEE_NOT_FOUND", "employee_id": employee_id},
        )

    update_data = payload.model_dump(exclude_unset=True)
    _assert_hr_field_permissions(
        current_user,
        salary=update_data.get("salary"),
        national_id=update_data.get("national_id"),
        role_changed=("role" in update_data or "assigned_role" in update_data),
    )

    if "role" in update_data and "assigned_role" not in update_data and update_data["role"] is not None:
        update_data["assigned_role"] = update_data["role"].value

    for field, value in update_data.items():
        setattr(emp, field, value)

    await db.commit()
    await db.refresh(emp)
    return await _serialize_employee_for_viewer(db, emp, current_user)


async def _terminate_employee_impl(
    employee_id: int,
    current_user: Employee,
    db: AsyncSession,
) -> EmployeeHRResponse:
    """Shared soft-termination logic for DELETE and PATCH terminate endpoints."""
    _assert_admin(current_user)
    if employee_id == current_user.id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={"error_code": "CANNOT_TERMINATE_SELF", "message": "You cannot terminate your own account."},
        )
    emp = (
        await db.execute(
            select(Employee).where(
                Employee.id == employee_id,
                Employee.tenant_id == current_user.tenant_id,
            )
        )
    ).scalar_one_or_none()
    if emp is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"error_code": "EMPLOYEE_NOT_FOUND", "employee_id": employee_id},
        )
    emp.employment_status = EmploymentStatus.TERMINATED
    await db.commit()
    await db.refresh(emp)
    return await _serialize_employee_for_viewer(db, emp, current_user)


@router.patch("/employees/{employee_id}/terminate", response_model=EmployeeHRResponse)
async def terminate_employee(
    employee_id: int,
    _onboarding: Employee = Depends(require_approved_onboarding),
    current_user: Employee = Depends(require_hr_admin),
    db: AsyncSession = Depends(get_db),
) -> EmployeeHRResponse:
    """Soft-terminate an employee (Admin only). Sets employment_status to TERMINATED."""
    return await _terminate_employee_impl(employee_id, current_user, db)


@router.delete("/employees/{employee_id}", response_model=EmployeeHRResponse)
async def delete_hr_employee(
    employee_id: int,
    _onboarding: Employee = Depends(require_approved_onboarding),
    current_user: Employee = Depends(require_hr_admin),
    db: AsyncSession = Depends(get_db),
) -> EmployeeHRResponse:
    """Soft-delete / terminate an employee (Admin only)."""
    return await _terminate_employee_impl(employee_id, current_user, db)


# ===========================================================================
# Attendance Records
# ===========================================================================


@router.get("/attendance", response_model=List[AttendanceResponse])
async def list_attendance(
    employee_id: Optional[int] = Query(default=None),
    date_from: Optional[date] = Query(default=None),
    date_to: Optional[date] = Query(default=None),
    att_status: Optional[str] = Query(default=None, alias="status"),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=30, ge=1, le=200),
    current_user: Employee = Depends(require_task("hr:manage_attendance")),
    db: AsyncSession = Depends(get_db),
) -> List[AttendanceResponse]:
    """List attendance records with optional filters (Manager & Admin only)."""
    stmt = select(AttendanceRecord).where(AttendanceRecord.tenant_id == current_user.tenant_id)
    if employee_id:
        stmt = stmt.where(AttendanceRecord.employee_id == employee_id)
    if date_from:
        stmt = stmt.where(AttendanceRecord.date >= date_from)
    if date_to:
        stmt = stmt.where(AttendanceRecord.date <= date_to)
    if att_status:
        stmt = stmt.where(AttendanceRecord.status == att_status)
    stmt = stmt.order_by(AttendanceRecord.date.desc()).offset((page - 1) * page_size).limit(page_size)
    rows = (await db.execute(stmt)).scalars().all()

    # Enrich with employee username
    emp_ids = list({r.employee_id for r in rows})
    emp_map: dict[int, str] = {}
    if emp_ids:
        emps = (
            await db.execute(select(Employee).where(Employee.id.in_(emp_ids)))
        ).scalars().all()
        emp_map = {e.id: e.username for e in emps}

    return [
        AttendanceResponse(
            id=r.id,
            tenant_id=r.tenant_id,
            employee_id=r.employee_id,
            employee_username=emp_map.get(r.employee_id),
            date=r.date,
            check_in=r.check_in,
            check_out=r.check_out,
            status=r.status,
            work_hours=r.work_hours,
            notes=r.notes,
            recorded_by=r.recorded_by,
            created_at=r.created_at,
            updated_at=r.updated_at,
        )
        for r in rows
    ]


@router.get("/attendance/summary", response_model=List[AttendanceSummaryResponse])
async def get_attendance_summary(
    month: str = Query(description="Month in YYYY-MM format"),
    employee_id: Optional[int] = Query(default=None),
    current_user: Employee = Depends(require_task("hr:manage_attendance")),
    db: AsyncSession = Depends(get_db),
) -> List[AttendanceSummaryResponse]:
    """Return monthly attendance summary per employee (Manager & Admin only)."""
    try:
        year, mo = int(month[:4]), int(month[5:7])
        month_start = date(year, mo, 1)
        # Last day of month
        if mo == 12:
            month_end = date(year + 1, 1, 1) - timedelta(days=1)
        else:
            month_end = date(year, mo + 1, 1) - timedelta(days=1)
    except Exception:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail={"error_code": "INVALID_MONTH", "message": "Use YYYY-MM format."},
        )

    stmt = select(AttendanceRecord).where(
        AttendanceRecord.tenant_id == current_user.tenant_id,
        AttendanceRecord.date >= month_start,
        AttendanceRecord.date <= month_end,
    )
    if employee_id:
        stmt = stmt.where(AttendanceRecord.employee_id == employee_id)
    rows = (await db.execute(stmt)).scalars().all()

    # Group by employee
    from collections import defaultdict
    grouped: dict[int, list[AttendanceRecord]] = defaultdict(list)
    for r in rows:
        grouped[r.employee_id].append(r)

    result = []
    for eid, records in grouped.items():
        result.append(
            AttendanceSummaryResponse(
                employee_id=eid,
                month=month,
                present_days=sum(1 for r in records if r.status == AttendanceStatus.PRESENT),
                absent_days=sum(1 for r in records if r.status == AttendanceStatus.ABSENT),
                late_days=sum(1 for r in records if r.status == AttendanceStatus.LATE),
                half_days=sum(1 for r in records if r.status == AttendanceStatus.HALF_DAY),
                leave_days=sum(1 for r in records if r.status == AttendanceStatus.ON_LEAVE),
                total_work_hours=round(sum(r.work_hours or 0.0 for r in records), 2),
            )
        )
    return result


@router.get("/attendance/{record_id}", response_model=AttendanceResponse)
async def get_attendance_record(
    record_id: int,
    current_user: Employee = Depends(require_task("hr:manage_attendance")),
    db: AsyncSession = Depends(get_db),
) -> AttendanceResponse:
    """Get a single attendance record (Manager & Admin only)."""
    rec = (
        await db.execute(
            select(AttendanceRecord).where(
                AttendanceRecord.id == record_id,
                AttendanceRecord.tenant_id == current_user.tenant_id,
            )
        )
    ).scalar_one_or_none()
    if rec is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"error_code": "ATTENDANCE_NOT_FOUND", "record_id": record_id},
        )
    return AttendanceResponse(
        id=rec.id,
        tenant_id=rec.tenant_id,
        employee_id=rec.employee_id,
        date=rec.date,
        check_in=rec.check_in,
        check_out=rec.check_out,
        status=rec.status,
        work_hours=rec.work_hours,
        notes=rec.notes,
        recorded_by=rec.recorded_by,
        created_at=rec.created_at,
        updated_at=rec.updated_at,
    )


@router.post("/attendance", response_model=AttendanceResponse, status_code=status.HTTP_201_CREATED)
async def create_attendance(
    payload: AttendanceCreate,
    _onboarding: Employee = Depends(require_approved_onboarding),
    current_user: Employee = Depends(require_task("hr:manage_attendance")),
    db: AsyncSession = Depends(get_db),
) -> AttendanceResponse:
    """Create a daily attendance record (Manager & Admin only)."""
    # Verify target employee belongs to same tenant
    target_emp = (
        await db.execute(
            select(Employee).where(
                Employee.id == payload.employee_id,
                Employee.tenant_id == current_user.tenant_id,
            )
        )
    ).scalar_one_or_none()
    if target_emp is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"error_code": "EMPLOYEE_NOT_FOUND", "employee_id": payload.employee_id},
        )

    # Enforce unique constraint gracefully
    existing = (
        await db.execute(
            select(AttendanceRecord).where(
                AttendanceRecord.tenant_id == current_user.tenant_id,
                AttendanceRecord.employee_id == payload.employee_id,
                AttendanceRecord.date == payload.date,
            )
        )
    ).scalar_one_or_none()
    if existing is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={
                "error_code": "ATTENDANCE_EXISTS",
                "message": f"Attendance already recorded for employee {payload.employee_id} on {payload.date}.",
            },
        )

    work_hours = payload.work_hours or _calc_work_hours(payload.check_in, payload.check_out)
    now = get_colombo_now()
    rec = AttendanceRecord(
        tenant_id=current_user.tenant_id,
        employee_id=payload.employee_id,
        date=payload.date,
        check_in=payload.check_in,
        check_out=payload.check_out,
        status=payload.status,
        work_hours=work_hours,
        notes=payload.notes,
        recorded_by=current_user.id,
        created_at=now,
        updated_at=now,
    )
    db.add(rec)
    await db.commit()
    await db.refresh(rec)
    return AttendanceResponse(
        id=rec.id,
        tenant_id=rec.tenant_id,
        employee_id=rec.employee_id,
        date=rec.date,
        check_in=rec.check_in,
        check_out=rec.check_out,
        status=rec.status,
        work_hours=rec.work_hours,
        notes=rec.notes,
        recorded_by=rec.recorded_by,
        created_at=rec.created_at,
        updated_at=rec.updated_at,
    )


@router.put("/attendance/{record_id}", response_model=AttendanceResponse)
async def update_attendance(
    record_id: int,
    payload: AttendanceUpdate,
    _onboarding: Employee = Depends(require_approved_onboarding),
    current_user: Employee = Depends(require_task("hr:manage_attendance")),
    db: AsyncSession = Depends(get_db),
) -> AttendanceResponse:
    """Update a daily attendance record (Manager & Admin only)."""
    rec = (
        await db.execute(
            select(AttendanceRecord).where(
                AttendanceRecord.id == record_id,
                AttendanceRecord.tenant_id == current_user.tenant_id,
            )
        )
    ).scalar_one_or_none()
    if rec is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"error_code": "ATTENDANCE_NOT_FOUND", "record_id": record_id},
        )

    update_data = payload.model_dump(exclude_unset=True)
    for field, value in update_data.items():
        setattr(rec, field, value)

    # Recompute work_hours if times changed and not explicitly provided
    if ("work_hours" not in update_data) and ("check_in" in update_data or "check_out" in update_data):
        rec.work_hours = _calc_work_hours(rec.check_in, rec.check_out)

    rec.updated_at = get_colombo_now()
    await db.commit()
    await db.refresh(rec)
    return AttendanceResponse(
        id=rec.id,
        tenant_id=rec.tenant_id,
        employee_id=rec.employee_id,
        date=rec.date,
        check_in=rec.check_in,
        check_out=rec.check_out,
        status=rec.status,
        work_hours=rec.work_hours,
        notes=rec.notes,
        recorded_by=rec.recorded_by,
        created_at=rec.created_at,
        updated_at=rec.updated_at,
    )


@router.delete("/attendance/{record_id}", status_code=status.HTTP_200_OK)
async def delete_attendance(
    record_id: int,
    _onboarding: Employee = Depends(require_approved_onboarding),
    current_user: Employee = Depends(require_task("hr:manage_attendance")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    """Delete a daily attendance record (Manager & Admin only)."""
    rec = (
        await db.execute(
            select(AttendanceRecord).where(
                AttendanceRecord.id == record_id,
                AttendanceRecord.tenant_id == current_user.tenant_id,
            )
        )
    ).scalar_one_or_none()
    if rec is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"error_code": "ATTENDANCE_NOT_FOUND", "record_id": record_id},
        )
    await db.delete(rec)
    await db.commit()
    return {"status": "deleted", "record_id": record_id}


# ===========================================================================
# Leave Requests
# ===========================================================================


@router.get("/leave", response_model=List[LeaveRequestResponse])
async def list_leave_requests(
    emp_id: Optional[int] = Query(default=None, alias="employee_id"),
    leave_status: Optional[str] = Query(default=None, alias="status"),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    current_user: Employee = Depends(require_task("hr:approve_leave")),
    db: AsyncSession = Depends(get_db),
) -> List[LeaveRequestResponse]:
    """List all leave requests for the tenant (Manager & Admin only)."""
    stmt = select(LeaveRequest).where(LeaveRequest.tenant_id == current_user.tenant_id)
    if emp_id:
        stmt = stmt.where(LeaveRequest.employee_id == emp_id)
    if leave_status:
        stmt = stmt.where(LeaveRequest.status == leave_status)
    stmt = stmt.order_by(LeaveRequest.created_at.desc()).offset((page - 1) * page_size).limit(page_size)
    rows = (await db.execute(stmt)).scalars().all()

    emp_ids = list({r.employee_id for r in rows})
    emp_map: dict[int, str] = {}
    if emp_ids:
        emps = (await db.execute(select(Employee).where(Employee.id.in_(emp_ids)))).scalars().all()
        emp_map = {e.id: e.username for e in emps}

    return [_leave_to_response(r, emp_map) for r in rows]


@router.get("/leave/my", response_model=List[LeaveRequestResponse])
async def list_my_leave_requests(
    current_user: Employee = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> List[LeaveRequestResponse]:
    """List the authenticated employee's own leave requests (all roles)."""
    rows = (
        await db.execute(
            select(LeaveRequest)
            .where(
                LeaveRequest.tenant_id == current_user.tenant_id,
                LeaveRequest.employee_id == current_user.id,
            )
            .order_by(LeaveRequest.created_at.desc())
        )
    ).scalars().all()
    emp_map = {current_user.id: current_user.username}
    return [_leave_to_response(r, emp_map) for r in rows]


@router.post("/leave", response_model=LeaveRequestResponse, status_code=status.HTTP_201_CREATED)
async def create_leave_request(
    payload: LeaveRequestCreate,
    _onboarding: Employee = Depends(require_approved_onboarding),
    current_user: Employee = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> LeaveRequestResponse:
    """Submit a leave request (all roles — applies to self only)."""
    if payload.end_date < payload.start_date:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail={"error_code": "INVALID_DATE_RANGE", "message": "end_date must be >= start_date."},
        )
    days = _calc_leave_days(payload.start_date, payload.end_date)
    now = get_colombo_now()
    leave = LeaveRequest(
        tenant_id=current_user.tenant_id,
        employee_id=current_user.id,
        leave_type=payload.leave_type,
        start_date=payload.start_date,
        end_date=payload.end_date,
        days_count=days,
        reason=payload.reason,
        status=LeaveStatus.PENDING,
        created_at=now,
        updated_at=now,
    )
    db.add(leave)
    await db.commit()
    await db.refresh(leave)
    return _leave_to_response(leave, {current_user.id: current_user.username})


@router.put("/leave/{leave_id}/decision", response_model=LeaveRequestResponse)
async def decide_leave_request(
    leave_id: int,
    payload: LeaveDecision,
    _onboarding: Employee = Depends(require_approved_onboarding),
    current_user: Employee = Depends(require_task("hr:approve_leave")),
    db: AsyncSession = Depends(get_db),
) -> LeaveRequestResponse:
    """Approve or reject a leave request (Manager & Admin only)."""
    leave = (
        await db.execute(
            select(LeaveRequest).where(
                LeaveRequest.id == leave_id,
                LeaveRequest.tenant_id == current_user.tenant_id,
            )
        )
    ).scalar_one_or_none()
    if leave is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"error_code": "LEAVE_NOT_FOUND", "leave_id": leave_id},
        )
    if leave.status != LeaveStatus.PENDING:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={
                "error_code": "LEAVE_ALREADY_DECIDED",
                "current_status": leave.status.value,
                "message": "Only PENDING leave requests can be decided.",
            },
        )

    leave.status = LeaveStatus(payload.decision)
    leave.reviewer_id = current_user.id
    leave.decision_note = payload.decision_note
    leave.updated_at = get_colombo_now()
    await db.commit()
    await db.refresh(leave)

    emp = (await db.execute(select(Employee).where(Employee.id == leave.employee_id))).scalar_one_or_none()
    emp_map = {leave.employee_id: emp.username} if emp else {}
    return _leave_to_response(leave, emp_map)


@router.delete("/leave/{leave_id}", status_code=status.HTTP_200_OK)
async def cancel_leave_request(
    leave_id: int,
    current_user: Employee = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict:
    """Cancel a pending leave request. Employees can cancel their own; Admin can cancel any."""
    leave = (
        await db.execute(
            select(LeaveRequest).where(
                LeaveRequest.id == leave_id,
                LeaveRequest.tenant_id == current_user.tenant_id,
            )
        )
    ).scalar_one_or_none()
    if leave is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"error_code": "LEAVE_NOT_FOUND", "leave_id": leave_id},
        )
    # Only own record or Admin
    if leave.employee_id != current_user.id and current_user.role not in _ADMIN_ONLY_ROLES:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={
                "error_code": "PERMISSION_DENIED",
                "rbac_code": "RBAC_ROLE_VIOLATION",
                "message": "You can only cancel your own leave requests.",
            },
        )
    if leave.status != LeaveStatus.PENDING:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={
                "error_code": "LEAVE_NOT_CANCELLABLE",
                "current_status": leave.status.value,
                "message": "Only PENDING leave requests can be cancelled.",
            },
        )
    leave.status = LeaveStatus.CANCELLED
    leave.updated_at = get_colombo_now()
    await db.commit()
    return {"status": "cancelled", "leave_id": leave_id}


# ===========================================================================
# Departments
# ===========================================================================


@router.get("/departments", response_model=List[DepartmentResponse])
async def list_departments(
    current_user: Employee = Depends(require_task("hr:view_employees")),
    db: AsyncSession = Depends(get_db),
) -> List[DepartmentResponse]:
    """List all departments for the tenant (Manager & Admin)."""
    rows = (
        await db.execute(
            select(Department)
            .where(Department.tenant_id == current_user.tenant_id)
            .order_by(Department.name.asc())
        )
    ).scalars().all()

    head_ids = [r.head_id for r in rows if r.head_id]
    head_map: dict[int, str] = {}
    if head_ids:
        heads = (await db.execute(select(Employee).where(Employee.id.in_(head_ids)))).scalars().all()
        head_map = {e.id: e.username for e in heads}

    return [
        DepartmentResponse(
            id=d.id,
            tenant_id=d.tenant_id,
            name=d.name,
            description=d.description,
            head_id=d.head_id,
            head_username=head_map.get(d.head_id) if d.head_id else None,
            created_at=d.created_at,
        )
        for d in rows
    ]


@router.post("/departments", response_model=DepartmentResponse, status_code=status.HTTP_201_CREATED)
async def create_department(
    payload: DepartmentCreate,
    _onboarding: Employee = Depends(require_approved_onboarding),
    current_user: Employee = Depends(require_task("hr:manage_departments")),
    db: AsyncSession = Depends(get_db),
) -> DepartmentResponse:
    """Create a new department (Admin only)."""
    existing = (
        await db.execute(
            select(Department).where(
                Department.tenant_id == current_user.tenant_id,
                Department.name == payload.name.strip(),
            )
        )
    ).scalar_one_or_none()
    if existing is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={"error_code": "DEPARTMENT_EXISTS", "name": payload.name},
        )

    head_username: Optional[str] = None
    if payload.head_id is not None:
        head_emp = (
            await db.execute(
                select(Employee).where(
                    Employee.id == payload.head_id,
                    Employee.tenant_id == current_user.tenant_id,
                )
            )
        ).scalar_one_or_none()
        if head_emp is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail={"error_code": "EMPLOYEE_NOT_FOUND", "employee_id": payload.head_id},
            )
        head_username = head_emp.username

    dept = Department(
        tenant_id=current_user.tenant_id,
        name=payload.name.strip(),
        description=payload.description,
        head_id=payload.head_id,
        created_at=get_colombo_now(),
    )
    db.add(dept)
    await db.commit()
    await db.refresh(dept)
    return DepartmentResponse(
        id=dept.id,
        tenant_id=dept.tenant_id,
        name=dept.name,
        description=dept.description,
        head_id=dept.head_id,
        head_username=head_username,
        created_at=dept.created_at,
    )


@router.put("/departments/{dept_id}", response_model=DepartmentResponse)
async def update_department(
    dept_id: int,
    payload: DepartmentUpdate,
    _onboarding: Employee = Depends(require_approved_onboarding),
    current_user: Employee = Depends(require_task("hr:manage_departments")),
    db: AsyncSession = Depends(get_db),
) -> DepartmentResponse:
    """Update a department's name, description, or head (Admin only)."""
    dept = (
        await db.execute(
            select(Department).where(
                Department.id == dept_id,
                Department.tenant_id == current_user.tenant_id,
            )
        )
    ).scalar_one_or_none()
    if dept is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"error_code": "DEPARTMENT_NOT_FOUND", "dept_id": dept_id},
        )
    update_data = payload.model_dump(exclude_unset=True)
    if "head_id" in update_data and update_data["head_id"] is not None:
        head_emp = (
            await db.execute(
                select(Employee).where(
                    Employee.id == update_data["head_id"],
                    Employee.tenant_id == current_user.tenant_id,
                )
            )
        ).scalar_one_or_none()
        if head_emp is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail={"error_code": "EMPLOYEE_NOT_FOUND", "employee_id": update_data["head_id"]},
            )

    for field, value in update_data.items():
        setattr(dept, field, value)
    await db.commit()
    await db.refresh(dept)

    head_username: Optional[str] = None
    if dept.head_id is not None:
        head_emp = (
            await db.execute(select(Employee).where(Employee.id == dept.head_id))
        ).scalar_one_or_none()
        head_username = head_emp.username if head_emp else None

    return DepartmentResponse(
        id=dept.id,
        tenant_id=dept.tenant_id,
        name=dept.name,
        description=dept.description,
        head_id=dept.head_id,
        head_username=head_username,
        created_at=dept.created_at,
    )


# ---------------------------------------------------------------------------
# Private serialisation helpers
# ---------------------------------------------------------------------------

def _leave_to_response(leave: LeaveRequest, emp_map: dict[int, str]) -> LeaveRequestResponse:
    return LeaveRequestResponse(
        id=leave.id,
        tenant_id=leave.tenant_id,
        employee_id=leave.employee_id,
        employee_username=emp_map.get(leave.employee_id),
        leave_type=leave.leave_type,
        start_date=leave.start_date,
        end_date=leave.end_date,
        days_count=leave.days_count,
        reason=leave.reason,
        status=leave.status,
        reviewer_id=leave.reviewer_id,
        decision_note=leave.decision_note,
        created_at=leave.created_at,
        updated_at=leave.updated_at,
    )
