"""Public SaaS storefront plans, self-service tenant registration, logo upload & admin approval."""

from __future__ import annotations

from pathlib import Path
import re
from typing import Any, Optional
import uuid

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from fastapi.responses import FileResponse
from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession
from starlette.datastructures import UploadFile

try:
    from project.config import get_settings
except ImportError:  # pragma: no cover
    from config import get_settings  # type: ignore[no-redef]

from ..auth import (
    create_access_token,
    ensure_approved_onboarding,
    get_current_user,
    hash_password,
)
from ..database import get_db
from ..email_service import is_valid_email
from ..models import Employee, EmployeeRole, SaasTenant, utc_now
from ..rbac import (
    compute_tenant_seat_quotas,
    ensure_default_roles,
    get_user_tasks,
)
from ..schemas import (
    EmployeeResponse,
    SaasPlanOut,
    SaasRegisterResponse,
    SaasRegistrationDecisionRequest,
    SaasTenantDetailOut,
    SaasTenantOut,
)

router = APIRouter(prefix="/api/saas", tags=["saas"])

_REPO_ROOT = Path(__file__).resolve().parents[3]
SAAS_LOGOS_DIR = _REPO_ROOT / "logs" / "saas_logos"
MAX_LOGO_BYTES = 2 * 1024 * 1024  # 2 MB

_ALLOWED_LOGO_EXTS: dict[str, str] = {
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
    ".svg": "image/svg+xml",
}
_CONTENT_TYPE_EXT_FALLBACK: dict[str, str] = {
    "image/png": ".png",
    "image/jpeg": ".jpg",
    "image/webp": ".webp",
    "image/svg+xml": ".svg",
}
_SAFE_LOGO_NAME_RE = re.compile(r"^[a-z0-9_-]{1,80}\.(png|jpg|jpeg|webp|svg)$")
_SLUG_CLEAN_RE = re.compile(r"[^a-z0-9]+")

SAAS_PLANS: list[SaasPlanOut] = [
    SaasPlanOut(
        code="core_full",
        name="Zentio Core — Full System",
        tagline="Complete AI-native retail, inventory, procurement & multi-agent control suite.",
        price_label="LKR 14,900 / mo",
        billing_period="monthly",
        badge="Available Now",
        available=True,
        coming_soon=False,
        highlighted=True,
        features=[
            "POS Checkout, Barcode Scan, Hold/Recall Bills & X-Printer Thermal Receipts",
            "Inventory Ledger & 5% Warehouse GRN Over-Receipt Tolerance Control",
            "Purchase Orders & Human-in-the-Loop Dry-Run Approval Gates",
            "SQLGlot Read-Only AST Guard & Dynamic 5-Tier RBAC Task Security",
            "10-Slot Multi-Provider LLM Failover Chain + Deterministic Fallback",
            "Role-Aware Tri-Agent AI Copilot (POS, DB & System, Help Agents)",
            "Includes 10 Staff Seats (1 Admin, 2 Managers, 2 Purchasing, 2 Storekeepers, 3 Cashiers)",
        ],
    ),
    SaasPlanOut(
        code="growth_multi_branch",
        name="Zentio Growth — Multi-Branch Pro",
        tagline="Unified multi-warehouse stock routing, inter-branch transfers & consolidated P&L.",
        price_label="LKR 39,900 / mo",
        billing_period="monthly",
        badge="Coming Soon",
        available=False,
        coming_soon=True,
        highlighted=False,
        features=[
            "Everything in Zentio Core — Full System",
            "Multi-Warehouse & Cross-Branch Stock Transfer Workflows",
            "Automated Regional Supplier Allocation & Consolidated Forecasting",
            "Branch-Level Manager Approval Hierarchies & Audit Exports",
        ],
    ),
    SaasPlanOut(
        code="enterprise_ai_cluster",
        name="Zentio Enterprise — Custom AI & ERP",
        tagline="Dedicated VPC isolation, custom ERP/SAP connectors & 99.95% SLA telemetry.",
        price_label="Custom Pricing",
        billing_period="annual",
        badge="Coming Soon",
        available=False,
        coming_soon=True,
        highlighted=False,
        features=[
            "Dedicated Single-Tenant PostgreSQL & Private LLM Gateway",
            "Custom ERP / Accounting / Payment Gateway Connectors",
            "Custom Domain Branding, SSO/SAML & Dedicated Solutions Architect",
            "24/7 Priority Incident SLA & Real-Time Compliance Streaming",
        ],
    ),
]
_PLANS_BY_CODE: dict[str, SaasPlanOut] = {p.code: p for p in SAAS_PLANS}


def _slugify(value: str, fallback: str = "workspace", max_len: int = 36) -> str:
    cleaned = _SLUG_CLEAN_RE.sub("-", (value or "").strip().lower()).strip("-")
    if not cleaned:
        cleaned = fallback
    return cleaned[:max_len].strip("-") or fallback


async def require_platform_admin(
    current_user: Employee = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> Employee:
    """Allow only approved Zentio Platform Admins (`Admin` role in `DEFAULT_TENANT_ID`)."""
    await ensure_approved_onboarding(current_user, db)
    default_tenant = get_settings().DEFAULT_TENANT_ID
    if current_user.role != EmployeeRole.ADMIN or current_user.tenant_id != default_tenant:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={
                "code": "PLATFORM_ADMIN_REQUIRED",
                "error_code": "PERMISSION_DENIED",
                "rbac_code": "RBAC_ROLE_VIOLATION",
                "message": "Only Zentio Platform Admins can view or decide SaaS registrations.",
            },
        )
    return current_user


async def _save_uploaded_logo(upload: UploadFile, slug_prefix: str) -> str:
    """Validate and persist an uploaded company logo safely under `logs/saas_logos/`."""
    orig_name = Path(upload.filename or "").name
    ext = Path(orig_name).suffix.lower()
    content_type = (upload.content_type or "").split(";")[0].strip().lower()
    if ext not in _ALLOWED_LOGO_EXTS:
        ext = _CONTENT_TYPE_EXT_FALLBACK.get(content_type, "")
    if ext not in _ALLOWED_LOGO_EXTS:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={
                "code": "INVALID_LOGO_TYPE",
                "error_code": "INVALID_LOGO_TYPE",
                "message": "Logo must be PNG, JPEG, WEBP, or SVG.",
            },
        )

    raw_bytes = await upload.read(MAX_LOGO_BYTES + 1)
    if not raw_bytes:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={
                "code": "EMPTY_LOGO_FILE",
                "error_code": "EMPTY_LOGO_FILE",
                "message": "Uploaded logo file is empty.",
            },
        )
    if len(raw_bytes) > MAX_LOGO_BYTES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={
                "code": "LOGO_TOO_LARGE",
                "error_code": "LOGO_TOO_LARGE",
                "message": "Logo file size must not exceed 2 MB.",
            },
        )

    SAAS_LOGOS_DIR.mkdir(parents=True, exist_ok=True)
    safe_prefix = _slugify(slug_prefix, fallback="logo", max_len=28).replace("-", "_")
    filename = f"{safe_prefix}_{uuid.uuid4().hex[:8]}{ext}"
    dest = (SAAS_LOGOS_DIR / filename).resolve()
    if dest.parent != SAAS_LOGOS_DIR.resolve():
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid filename.")
    dest.write_bytes(raw_bytes)
    return f"/api/saas/logos/{filename}"


@router.get("/plans", response_model=list[SaasPlanOut])
async def list_saas_plans() -> list[SaasPlanOut]:
    """Return the 3 SaaS subscription tiers (1 active core plan + 2 coming-soon tiers)."""
    return SAAS_PLANS


@router.get("/logos/{filename}")
async def get_saas_logo(filename: str) -> FileResponse:
    """Serve a validated tenant company logo stored in `logs/saas_logos/`."""
    clean_name = (filename or "").strip()
    if not _SAFE_LOGO_NAME_RE.match(clean_name):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Logo not found.")

    base_dir = SAAS_LOGOS_DIR.resolve()
    file_path = (base_dir / clean_name).resolve()
    if file_path.parent != base_dir or not file_path.is_file():
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Logo not found.")

    ext = file_path.suffix.lower()
    media_type = _ALLOWED_LOGO_EXTS.get(ext, "application/octet-stream")
    headers: dict[str, str] = {"Cache-Control": "public, max-age=3600"}
    if ext == ".svg":
        headers["Content-Security-Policy"] = "default-src 'none'; style-src 'unsafe-inline';"
    return FileResponse(path=str(file_path), media_type=media_type, headers=headers)


@router.post(
    "/register",
    response_model=SaasRegisterResponse,
    status_code=status.HTTP_201_CREATED,
)
async def register_saas_business(
    request: Request,
    db: AsyncSession = Depends(get_db),
) -> SaasRegisterResponse:
    """Self-service business onboarding supporting `multipart/form-data` (with logo) and JSON."""
    content_type = (request.headers.get("content-type") or "").lower()
    logo_upload: Optional[UploadFile] = None
    data: dict[str, Any] = {}

    if "multipart/form-data" in content_type or "application/x-www-form-urlencoded" in content_type:
        form = await request.form()
        for key, val in form.multi_items():
            if key == "logo" and isinstance(val, UploadFile):
                if val.filename:
                    logo_upload = val
            elif not isinstance(val, UploadFile):
                data[key] = str(val)
    else:
        try:
            parsed = await request.json()
            if isinstance(parsed, dict):
                data = parsed
        except Exception as exc:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail={"code": "INVALID_PAYLOAD", "message": "Malformed registration payload."},
            ) from exc

    owner_name = str(data.get("owner_name") or "").strip()
    email = str(data.get("email") or "").strip().lower()
    password = str(data.get("password") or "")
    business_name = str(data.get("business_name") or "").strip()
    plan_code = str(data.get("plan_code") or "core_full").strip() or "core_full"
    business_phone = str(data.get("business_phone") or "").strip() or None
    business_address = str(data.get("business_address") or "").strip() or None
    industry = str(data.get("industry") or "").strip() or None

    if not owner_name:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={"code": "MISSING_OWNER_NAME", "message": "Owner full name is required."},
        )
    if not email or not is_valid_email(email):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={"code": "INVALID_EMAIL", "message": "A valid work email address is required."},
        )
    if len(password) < 6:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={
                "code": "WEAK_PASSWORD",
                "message": "Password must be at least 6 characters long.",
            },
        )
    if not business_name:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={"code": "MISSING_BUSINESS_NAME", "message": "Business name is required."},
        )

    plan = _PLANS_BY_CODE.get(plan_code)
    if plan is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={"code": "INVALID_PLAN", "message": f"Unknown plan '{plan_code}'."},
        )
    if plan.coming_soon or not plan.available:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={
                "code": "PLAN_COMING_SOON",
                "error_code": "PLAN_COMING_SOON",
                "message": f"Plan '{plan.name}' is Coming Soon and not open for self-registration yet.",
            },
        )

    # Check duplicate email or business name
    dup_emp = (
        await db.execute(select(Employee.id).where(func.lower(Employee.email) == email))
    ).scalar_one_or_none()
    dup_tenant_email = (
        await db.execute(
            select(SaasTenant.id).where(func.lower(SaasTenant.contact_email) == email)
        )
    ).scalar_one_or_none()
    if dup_emp is not None or dup_tenant_email is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={
                "code": "EMAIL_ALREADY_REGISTERED",
                "error_code": "EMAIL_ALREADY_REGISTERED",
                "message": f"Email '{email}' is already registered.",
            },
        )

    dup_biz = (
        await db.execute(
            select(SaasTenant.id).where(
                func.lower(SaasTenant.business_name) == business_name.lower()
            )
        )
    ).scalar_one_or_none()
    if dup_biz is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={
                "code": "BUSINESS_ALREADY_REGISTERED",
                "error_code": "BUSINESS_ALREADY_REGISTERED",
                "message": f"Business '{business_name}' is already registered.",
            },
        )

    base_slug = _slugify(business_name, fallback="biz", max_len=32)
    hex6 = uuid.uuid4().hex[:6]
    unique_slug = f"{base_slug}-{hex6}"
    tenant_id = f"tenant_{base_slug.replace('-', '_')[:32]}_{hex6}"

    logo_url = "/zentio-mark.svg"
    if logo_upload is not None:
        logo_url = await _save_uploaded_logo(logo_upload, base_slug)

    local_part = _slugify(email.split("@", 1)[0], fallback="owner", max_len=36).replace("-", "_")
    candidate_username = local_part
    existing_uname = (
        await db.execute(select(Employee.id).where(func.lower(Employee.username) == candidate_username))
    ).scalar_one_or_none()
    if existing_uname is not None:
        candidate_username = f"{local_part}_{hex6}"

    now = utc_now()
    tenant = SaasTenant(
        id=tenant_id,
        slug=unique_slug,
        business_name=business_name,
        owner_name=owner_name,
        contact_email=email,
        business_phone=business_phone,
        business_address=business_address,
        industry=industry,
        logo_url=logo_url,
        plan_code=plan.code,
        status="PENDING_APPROVAL",
        created_at=now,
    )
    owner = Employee(
        tenant_id=tenant_id,
        username=candidate_username,
        role=EmployeeRole.ADMIN,
        assigned_role=EmployeeRole.ADMIN.value,
        onboarding_status="PENDING_APPROVAL",
        password_hash=hash_password(password),
        email=email,
        masked_contact=business_phone or "",
    )
    db.add(tenant)
    db.add(owner)
    await db.commit()
    await db.refresh(tenant)
    await db.refresh(owner)

    await ensure_default_roles(db, tenant_id)
    permissions = await get_user_tasks(db, owner)
    token = create_access_token(owner)
    tenant_out = await _build_tenant_out(db, tenant)

    return SaasRegisterResponse(
        access_token=token,
        token_type="bearer",
        role=owner.role,
        assigned_role=owner.effective_role,
        permissions=permissions,
        tenant_id=tenant_id,
        username=owner.username,
        email=owner.email,
        onboarding_status="PENDING_APPROVAL",
        tenant_status="PENDING_APPROVAL",
        business_name=tenant.business_name,
        logo_url=tenant.logo_url,
        tenant=tenant_out,
    )


async def _build_tenant_out(db: AsyncSession, tenant: SaasTenant) -> SaasTenantOut:
    """Attach live per-role `seat_counts` and `seat_limits` to a `SaasTenantOut` record."""
    quota_summary = await compute_tenant_seat_quotas(db, tenant.id)
    seat_counts = {r_key: q.used for r_key, q in quota_summary.role_quotas.items()}
    seat_limits = {r_key: q.max for r_key, q in quota_summary.role_quotas.items()}
    base = SaasTenantOut.model_validate(tenant)
    return base.model_copy(
        update={
            "seat_counts": seat_counts,
            "seat_limits": seat_limits,
            "unlimited_seats": quota_summary.unlimited,
            "total_users": quota_summary.total_used,
            "max_total_users": quota_summary.total_max,
        }
    )


@router.get("/registrations", response_model=list[SaasTenantOut])
@router.get("/tenants", response_model=list[SaasTenantOut], include_in_schema=False)
async def list_saas_registrations(
    status_filter: Optional[str] = Query(default=None, alias="status"),
    _admin: Employee = Depends(require_platform_admin),
    db: AsyncSession = Depends(get_db),
) -> list[SaasTenantOut]:
    """List all SaaS business registrations with live seat counts and caps for Platform Admin."""
    stmt = select(SaasTenant).order_by(SaasTenant.created_at.desc())
    if status_filter and status_filter.strip().upper() != "ALL":
        stmt = stmt.where(func.upper(SaasTenant.status) == status_filter.strip().upper())
    rows = (await db.execute(stmt)).scalars().all()
    results: list[SaasTenantOut] = []
    for row in rows:
        results.append(await _build_tenant_out(db, row))
    return results


@router.get("/registrations/{tenant_id}", response_model=SaasTenantDetailOut)
@router.get("/tenants/{tenant_id}", response_model=SaasTenantDetailOut, include_in_schema=False)
async def get_saas_tenant_detail(
    tenant_id: str,
    _admin: Employee = Depends(require_platform_admin),
    db: AsyncSession = Depends(get_db),
) -> SaasTenantDetailOut:
    """Return full tenant metadata, audit trail, seat quotas, and employee list for Platform Admin."""
    tenant = (
        await db.execute(select(SaasTenant).where(SaasTenant.id == tenant_id))
    ).scalar_one_or_none()
    if tenant is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"code": "TENANT_NOT_FOUND", "tenant_id": tenant_id},
        )
    quota_summary = await compute_tenant_seat_quotas(db, tenant.id)
    emp_rows = (
        await db.execute(
            select(Employee)
            .where(Employee.tenant_id == tenant.id)
            .order_by(Employee.id.asc())
        )
    ).scalars().all()
    tenant_out = await _build_tenant_out(db, tenant)
    return SaasTenantDetailOut(
        **tenant_out.model_dump(),
        role_quotas=quota_summary.role_quotas,
        users=[
            EmployeeResponse(
                id=u.id,
                tenant_id=u.tenant_id,
                username=u.username,
                role=u.role,
                assigned_role=u.effective_role,
                email=u.email,
                masked_contact=u.masked_contact,
                onboarding_status=getattr(u, "onboarding_status", None) or "APPROVED",
                tenant_status=(tenant.status or "ACTIVE").upper(),
                business_name=tenant.business_name,
                logo_url=tenant.logo_url,
            )
            for u in emp_rows
        ],
    )


@router.post("/registrations/{tenant_id}/decide", response_model=SaasTenantOut)
@router.post("/tenants/{tenant_id}/status", response_model=SaasTenantOut)
async def decide_saas_registration(
    tenant_id: str,
    payload: SaasRegistrationDecisionRequest,
    current_admin: Employee = Depends(require_platform_admin),
    db: AsyncSession = Depends(get_db),
) -> SaasTenantOut:
    """Approve, reject, disable/suspend, or enable/activate a SaaS business tenant."""
    raw_dec = (payload.decision or "").strip().upper()
    default_tenant = get_settings().DEFAULT_TENANT_ID

    if raw_dec in ("APPROVE", "APPROVED", "ENABLE", "ENABLED", "ACTIVATE", "ACTIVE"):
        new_tenant_status = "ACTIVE"
        new_emp_status: Optional[str] = "APPROVED"
    elif raw_dec in ("REJECT", "REJECTED"):
        if tenant_id == default_tenant:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail={
                    "code": "PROTECTED_PLATFORM_TENANT",
                    "error_code": "PROTECTED_PLATFORM_TENANT",
                    "message": "The primary Zentio platform workspace cannot be rejected.",
                },
            )
        new_tenant_status = "REJECTED"
        new_emp_status = "REJECTED"
    elif raw_dec in ("DISABLE", "DISABLED", "SUSPEND", "SUSPENDED"):
        if tenant_id == default_tenant:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail={
                    "code": "PROTECTED_PLATFORM_TENANT",
                    "error_code": "PROTECTED_PLATFORM_TENANT",
                    "message": "The primary Zentio platform workspace cannot be suspended or disabled.",
                },
            )
        new_tenant_status = "SUSPENDED"
        new_emp_status = None
    else:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail={
                "code": "INVALID_DECISION",
                "error_code": "INVALID_DECISION",
                "message": "Decision must be one of APPROVE, REJECT, DISABLE, SUSPEND, ENABLE, or ACTIVATE.",
            },
        )

    tenant = (
        await db.execute(select(SaasTenant).where(SaasTenant.id == tenant_id))
    ).scalar_one_or_none()
    if tenant is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"code": "TENANT_NOT_FOUND", "tenant_id": tenant_id},
        )

    now = utc_now()
    tenant.status = new_tenant_status
    if payload.note is not None:
        tenant.decision_note = payload.note.strip() or None
    if new_tenant_status == "ACTIVE":
        if raw_dec in ("APPROVE", "APPROVED") or tenant.approved_at is None:
            tenant.approved_at = now
        tenant.approved_by = current_admin.username
    else:
        tenant.approved_by = current_admin.username

    if new_emp_status is not None:
        await db.execute(
            update(Employee)
            .where(Employee.tenant_id == tenant_id)
            .values(onboarding_status=new_emp_status)
        )
    await db.commit()
    await db.refresh(tenant)
    return await _build_tenant_out(db, tenant)
