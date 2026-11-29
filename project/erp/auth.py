"""JWT authentication, bcrypt password helpers, and 5-tier RBAC dependencies."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any, Callable, Optional

import bcrypt
import jwt
from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

try:
    from project.config import get_settings
except ImportError:  # pragma: no cover
    from config import get_settings

from .database import get_db
from .email_service import (
    is_valid_email,
    read_login_email_logs,
    send_login_notification_email,
)
from .models import Employee, EmployeeRole, SaasTenant, utc_now
from .schemas import (
    EmployeeResponse,
    LoginEmailDispatchStatus,
    LoginRequest,
    TokenResponse,
)

router = APIRouter(prefix="/api/auth", tags=["auth"])
bearer_scheme = HTTPBearer(auto_error=False)


def hash_password(plain_password: str) -> str:
    """Hash a plaintext password using bcrypt."""
    salt = bcrypt.gensalt(rounds=10)
    return bcrypt.hashpw(plain_password.encode("utf-8"), salt).decode("utf-8")


def verify_password(plain_password: str, password_hash: str) -> bool:
    """Verify a plaintext password against a stored bcrypt hash."""
    if not plain_password or not password_hash:
        return False
    try:
        return bcrypt.checkpw(plain_password.encode("utf-8"), password_hash.encode("utf-8"))
    except ValueError:
        return False


def create_access_token(employee: Employee, expires_minutes: Optional[int] = None) -> str:
    """Mint a signed HS256 JWT containing employee identity, role, and tenant scope."""
    settings = get_settings()
    now = datetime.now(timezone.utc)
    ttl = settings.JWT_EXPIRE_MINUTES if expires_minutes is None else expires_minutes
    payload: dict[str, Any] = {
        "sub": str(employee.id),
        "username": employee.username,
        "role": employee.role.value,
        "tenant_id": employee.tenant_id,
        "iat": int(now.timestamp()),
        "exp": int((now + timedelta(minutes=ttl)).timestamp()),
    }
    return jwt.encode(payload, settings.JWT_SECRET, algorithm=settings.JWT_ALGORITHM)


def decode_access_token(token: str) -> dict[str, Any]:
    """Decode and verify a bearer JWT, raising HTTP 401 on expiry or tampering."""
    settings = get_settings()
    try:
        return jwt.decode(token, settings.JWT_SECRET, algorithms=[settings.JWT_ALGORITHM])
    except jwt.ExpiredSignatureError as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail={"error_code": "TOKEN_EXPIRED", "message": "Authentication token has expired."},
        ) from exc
    except jwt.InvalidTokenError as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail={"error_code": "INVALID_TOKEN", "message": "Invalid authentication token."},
        ) from exc


async def get_current_user(
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(bearer_scheme),
    db: AsyncSession = Depends(get_db),
) -> Employee:
    """Resolve and verify the authenticated `Employee` from a bearer JWT."""
    if credentials is None or not credentials.credentials:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail={"error_code": "NOT_AUTHENTICATED", "message": "Bearer token is required."},
        )

    payload = decode_access_token(credentials.credentials)
    sub = payload.get("sub")
    tenant_id = payload.get("tenant_id")
    if not sub or not tenant_id:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail={"error_code": "INVALID_TOKEN", "message": "Token missing subject or tenant scope."},
        )

    try:
        employee_id = int(sub)
    except (TypeError, ValueError) as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail={"error_code": "INVALID_TOKEN", "message": "Invalid subject identifier in token."},
        ) from exc

    stmt = select(Employee).where(Employee.id == employee_id, Employee.tenant_id == tenant_id)
    employee = (await db.execute(stmt)).scalar_one_or_none()
    if employee is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail={"error_code": "USER_NOT_FOUND", "message": "Authenticated user no longer exists."},
        )

    tenant_status, business_name, _ = await resolve_tenant_context(db, employee.tenant_id)
    user_onboarding = (getattr(employee, "onboarding_status", None) or "APPROVED").upper()
    if tenant_status == "SUSPENDED":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={
                "code": "TENANT_SUSPENDED",
                "error_code": "TENANT_SUSPENDED",
                "tenant_status": "SUSPENDED",
                "message": (
                    f"Business workspace '{business_name}' has been suspended/disabled by Zentio Admin. "
                    "Please contact Zentio Platform Support to re-enable access."
                ),
            },
        )
    if tenant_status == "REJECTED" or user_onboarding == "REJECTED":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={
                "code": "TENANT_REJECTED",
                "error_code": "TENANT_REJECTED",
                "tenant_status": tenant_status,
                "onboarding_status": user_onboarding,
                "message": (
                    f"Business registration for '{business_name}' was rejected by Zentio Admin."
                ),
            },
        )
    return employee


def require_roles(*allowed_roles: EmployeeRole) -> Callable[..., Any]:
    """FastAPI dependency enforcing 5-tier RBAC access control."""

    async def _role_guard(current_user: Employee = Depends(get_current_user)) -> Employee:
        if current_user.role not in allowed_roles:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail={
                    "error_code": "PERMISSION_DENIED",
                    "rbac_code": "RBAC_ROLE_VIOLATION",
                    "role": current_user.role.value,
                    "allowed_roles": [role.value for role in allowed_roles],
                    "message": (
                        f"Role '{current_user.role.value}' is not permitted to perform this action."
                    ),
                },
            )
        return current_user

    return _role_guard


def can_view_cost(role: EmployeeRole) -> bool:
    """Return True only for roles permitted to view `unit_cost` and PO pricing."""
    return role in (
        EmployeeRole.PURCHASING_OFFICER,
        EmployeeRole.MANAGER,
        EmployeeRole.ADMIN,
    )


ONBOARDING_PENDING_MESSAGE = (
    "Your business account is awaiting Zentio Admin approval. "
    "You can view the entire system, while action buttons remain locked until approved."
)


async def resolve_tenant_context(
    db: AsyncSession, tenant_id: str
) -> tuple[str, str, Optional[str]]:
    """Return `(tenant_status, business_name, logo_url)` and auto-block overdue subscriptions."""
    row = (
        await db.execute(select(SaasTenant).where(SaasTenant.id == tenant_id))
    ).scalar_one_or_none()
    if row is None:
        default_name = (
            "Zentio Demo Retail Enterprise"
            if tenant_id == get_settings().DEFAULT_TENANT_ID
            else tenant_id
        )
        return "ACTIVE", default_name, "/zentio-mark.svg"

    default_tenant = get_settings().DEFAULT_TENANT_ID
    now = utc_now()
    due_at = getattr(row, "next_payment_due_at", None)
    if (
        tenant_id != default_tenant
        and (row.status or "").upper() == "ACTIVE"
        and due_at is not None
    ):
        due_cmp = due_at if due_at.tzinfo is not None else due_at.replace(tzinfo=now.tzinfo)
        if now > due_cmp:
            row.status = "SUSPENDED"
            row.payment_status = "OVERDUE"
            note_prefix = f"Auto-blocked: Monthly subscription payment overdue since {due_cmp.strftime('%Y-%m-%d')}."
            row.decision_note = note_prefix if not row.decision_note else f"{row.decision_note} | {note_prefix}"
            await db.commit()
            await db.refresh(row)

    return (
        (row.status or "ACTIVE").upper(),
        row.business_name or tenant_id,
        row.logo_url or "/zentio-mark.svg",
    )


async def ensure_approved_onboarding(
    current_user: Employee, db: AsyncSession
) -> Employee:
    """Block write/mutation actions for accounts or tenants not yet approved."""
    user_onboarding = (getattr(current_user, "onboarding_status", None) or "APPROVED").upper()
    tenant_status, _, _ = await resolve_tenant_context(db, current_user.tenant_id)
    if user_onboarding != "APPROVED" or tenant_status != "ACTIVE":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={
                "code": "ONBOARDING_PENDING_APPROVAL",
                "error_code": "ONBOARDING_PENDING_APPROVAL",
                "onboarding_status": user_onboarding,
                "tenant_status": tenant_status,
                "message": ONBOARDING_PENDING_MESSAGE,
            },
        )
    return current_user


async def require_approved_onboarding(
    current_user: Employee = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> Employee:
    """FastAPI dependency blocking all write/action mutations until SaaS onboarding is approved."""
    return await ensure_approved_onboarding(current_user, db)


@router.post("/login", response_model=TokenResponse)
async def login(
    payload: LoginRequest,
    request: Request,
    db: AsyncSession = Depends(get_db),
) -> TokenResponse:
    """Authenticate an employee by username or email, verify optional tenant, and email login data."""
    ident = (payload.username or "").strip()
    if not ident or not payload.password:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail={"error_code": "INVALID_CREDENTIALS", "message": "Invalid username or password."},
        )

    ident_lower = ident.lower()
    filters = [
        or_(
            func.lower(Employee.username) == ident_lower,
            (Employee.email != "") & (func.lower(Employee.email) == ident_lower),
        )
    ]
    if payload.tenant_id and payload.tenant_id.strip():
        filters.append(Employee.tenant_id == payload.tenant_id.strip())

    stmt = select(Employee).where(*filters).order_by(Employee.id.asc())
    candidates = (await db.execute(stmt)).scalars().all()
    employee = next(
        (cand for cand in candidates if verify_password(payload.password, cand.password_hash)),
        None,
    )
    if employee is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail={"error_code": "INVALID_CREDENTIALS", "message": "Invalid username or password."},
        )

    tenant_status, business_name, logo_url = await resolve_tenant_context(db, employee.tenant_id)
    user_onboarding = (getattr(employee, "onboarding_status", None) or "APPROVED").upper()
    if tenant_status == "SUSPENDED":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={
                "code": "TENANT_SUSPENDED",
                "error_code": "TENANT_SUSPENDED",
                "tenant_status": "SUSPENDED",
                "message": (
                    f"Business workspace '{business_name}' is currently suspended/disabled by Zentio Admin. "
                    "Sign-in is blocked until your workspace is re-enabled."
                ),
            },
        )
    if tenant_status == "REJECTED" or user_onboarding == "REJECTED":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={
                "code": "TENANT_REJECTED",
                "error_code": "TENANT_REJECTED",
                "tenant_status": tenant_status,
                "onboarding_status": user_onboarding,
                "message": (
                    f"Business registration for '{business_name}' was rejected by Zentio Admin."
                ),
            },
        )

    settings = get_settings()
    login_method = "Email + Password" if ("@" in ident and employee.email.lower() == ident_lower) else "Username + Password"

    if employee.email and is_valid_email(employee.email):
        recipient_email = employee.email
    elif is_valid_email(ident):
        recipient_email = ident
    else:
        recipient_email = f"{employee.username}@zentio-erp.io"

    forwarded_for = request.headers.get("x-forwarded-for", "").split(",")[0].strip()
    ip_address = forwarded_for or (request.client.host if request.client else "unknown")
    user_agent = request.headers.get("user-agent", "unknown")

    email_result = await send_login_notification_email(
        recipient_email=recipient_email,
        username=employee.username,
        role=employee.role.value,
        tenant_id=employee.tenant_id,
        login_method=login_method,
        expires_minutes=settings.JWT_EXPIRE_MINUTES,
        ip_address=ip_address,
        user_agent=user_agent,
        settings=settings,
    )

    token = create_access_token(employee)
    from .rbac import get_user_tasks

    assigned_tasks = await get_user_tasks(db, employee)
    return TokenResponse(
        access_token=token,
        token_type="bearer",
        role=employee.role,
        assigned_role=employee.effective_role,
        permissions=assigned_tasks,
        tenant_id=employee.tenant_id,
        username=employee.username,
        full_name=employee.full_name,
        email=recipient_email,
        email_notification=LoginEmailDispatchStatus(**email_result),
        onboarding_status=user_onboarding,
        tenant_status=tenant_status,
        business_name=business_name,
        logo_url=logo_url,
    )


@router.get("/tenants")
async def list_tenants() -> dict[str, list[str]]:
    """Return only the public demo workspace (never enumerate registered customer tenants)."""
    settings = get_settings()
    tenants = [settings.DEFAULT_TENANT_ID] if settings.DEMO_MODE else []
    return {"tenants": tenants}


@router.get("/login-emails")
async def get_login_email_logs(
    limit: int = Query(default=20, ge=1, le=100),
    current_user: Employee = Depends(get_current_user),
) -> list[dict[str, Any]]:
    """Return sanitized login notification email records for the authenticated user (or tenant for Admin/Manager)."""
    settings = get_settings()
    username_filter = (
        None
        if current_user.role in (EmployeeRole.ADMIN, EmployeeRole.MANAGER)
        else current_user.username
    )
    return read_login_email_logs(
        log_path=settings.LOGIN_EMAIL_LOG_PATH,
        tenant_id=current_user.tenant_id,
        username=username_filter,
        limit=limit,
    )


@router.get("/me", response_model=EmployeeResponse)
async def get_me(
    current_user: Employee = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> EmployeeResponse:
    """Return the authenticated employee profile and live SaaS onboarding status."""
    tenant_status, business_name, logo_url = await resolve_tenant_context(
        db, current_user.tenant_id
    )
    user_onboarding = (getattr(current_user, "onboarding_status", None) or "APPROVED").upper()
    return EmployeeResponse(
        id=current_user.id,
        tenant_id=current_user.tenant_id,
        username=current_user.username,
        full_name=current_user.full_name,
        role=current_user.role,
        assigned_role=current_user.effective_role,
        email=current_user.email,
        masked_contact=current_user.masked_contact,
        onboarding_status=user_onboarding,
        tenant_status=tenant_status,
        business_name=business_name,
        logo_url=logo_url,
    )


@router.get("/me/permissions")
async def get_my_permissions(
    current_user: Employee = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Return the authenticated user's effective role, permissions, and onboarding state."""
    from .rbac import get_user_tasks

    tasks = await get_user_tasks(db, current_user)
    tenant_status, business_name, logo_url = await resolve_tenant_context(
        db, current_user.tenant_id
    )
    user_onboarding = (getattr(current_user, "onboarding_status", None) or "APPROVED").upper()
    return {
        "username": current_user.username,
        "role": current_user.role.value,
        "assigned_role": current_user.effective_role,
        "permissions": tasks,
        "onboarding_status": user_onboarding,
        "tenant_status": tenant_status,
        "business_name": business_name,
        "logo_url": logo_url,
    }
