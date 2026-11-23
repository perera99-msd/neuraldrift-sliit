"""JWT authentication, bcrypt password helpers, and 5-tier RBAC dependencies."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any, Callable, Optional

import bcrypt
import jwt
from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

try:
    from project.config import get_settings
except ImportError:  # pragma: no cover
    from config import get_settings

from .database import get_db
from .models import Employee, EmployeeRole
from .schemas import EmployeeResponse, LoginRequest, TokenResponse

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


@router.post("/login", response_model=TokenResponse)
async def login(payload: LoginRequest, db: AsyncSession = Depends(get_db)) -> TokenResponse:
    """Authenticate an employee by username/password and return a signed JWT."""
    stmt = select(Employee).where(Employee.username == payload.username)
    employee = (await db.execute(stmt)).scalar_one_or_none()
    if employee is None or not verify_password(payload.password, employee.password_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail={"error_code": "INVALID_CREDENTIALS", "message": "Invalid username or password."},
        )

    token = create_access_token(employee)
    return TokenResponse(
        access_token=token,
        token_type="bearer",
        role=employee.role,
        tenant_id=employee.tenant_id,
        username=employee.username,
    )


@router.get("/me", response_model=EmployeeResponse)
async def get_me(current_user: Employee = Depends(get_current_user)) -> Employee:
    """Return the authenticated employee profile without sensitive fields."""
    return current_user
