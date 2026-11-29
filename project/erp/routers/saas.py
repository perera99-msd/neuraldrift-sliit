"""Public SaaS storefront plans, self-service tenant onboarding, full CRUD, monthly billing, WhatsApp + PayHere payments."""

from __future__ import annotations

import calendar
from datetime import datetime, timezone
import hashlib
from pathlib import Path
import re
from typing import Any, Optional
import uuid

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from fastapi.responses import FileResponse
from sqlalchemy import delete, func, select, update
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
from ..database import Base, get_db
from ..email_service import is_valid_email
from ..models import Employee, EmployeeRole, SaasTenant, utc_now
from ..rbac import (
    compute_tenant_seat_quotas,
    ensure_default_roles,
    get_user_tasks,
)
from ..schemas import (
    EmployeeResponse,
    SaasPayHereCheckoutResponse,
    SaasPaymentApproveRequest,
    SaasPlanOut,
    SaasRegisterResponse,
    SaasRegistrationDecisionRequest,
    SaasTenantDetailOut,
    SaasTenantOut,
    SaasTenantUpdateRequest,
)

router = APIRouter(prefix="/api/saas", tags=["saas"])

_REPO_ROOT = Path(__file__).resolve().parents[3]
SAAS_LOGOS_DIR = _REPO_ROOT / "logs" / "saas_logos"
SAAS_PAYMENT_PROOFS_DIR = _REPO_ROOT / "logs" / "saas_payment_proofs"
MAX_LOGO_BYTES = 2 * 1024 * 1024  # 2 MB
MAX_PROOF_BYTES = 5 * 1024 * 1024  # 5 MB

_ALLOWED_LOGO_EXTS: dict[str, str] = {
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
    ".svg": "image/svg+xml",
}
_ALLOWED_PROOF_EXTS: dict[str, str] = {
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
}
_CONTENT_TYPE_EXT_FALLBACK: dict[str, str] = {
    "image/png": ".png",
    "image/jpeg": ".jpg",
    "image/webp": ".webp",
    "image/svg+xml": ".svg",
}
_SAFE_FILE_NAME_RE = re.compile(r"^[a-z0-9_-]{1,80}\.(png|jpg|jpeg|webp|svg)$")
_SAFE_PROOF_NAME_RE = re.compile(r"^[a-z0-9_-]{1,80}\.(png|jpg|jpeg|webp)$")
_SLUG_CLEAN_RE = re.compile(r"[^a-z0-9]+")

VALID_TENANT_STATUSES = frozenset({"ACTIVE", "PENDING_APPROVAL", "SUSPENDED", "REJECTED"})
VALID_PAYMENT_STATUSES = frozenset({"UNPAID", "PENDING_VERIFICATION", "PAID", "OVERDUE"})
VALID_PAYMENT_METHODS = frozenset({"WHATSAPP_MANUAL", "PAYHERE_CARD"})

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


def add_one_month(dt: datetime, months: int = 1) -> datetime:
    """Return exact calendar day `+months` ahead (safely clamping e.g. Jan 31 -> Feb 28/29)."""
    base = dt if dt.tzinfo is not None else dt.replace(tzinfo=timezone.utc)
    month_index = (base.month - 1) + max(1, months)
    target_year = base.year + (month_index // 12)
    target_month = (month_index % 12) + 1
    last_day = calendar.monthrange(target_year, target_month)[1]
    target_day = min(base.day, last_day)
    return base.replace(year=target_year, month=target_month, day=target_day)


def _ensure_tz(dt: Optional[datetime]) -> Optional[datetime]:
    if dt is None:
        return None
    return dt if dt.tzinfo is not None else dt.replace(tzinfo=timezone.utc)


def _append_payment_history(
    tenant: SaasTenant,
    *,
    event: str,
    method: str,
    status_val: str,
    amount_lkr: float,
    actor: str,
    reference: Optional[str] = None,
    proof_url: Optional[str] = None,
    note: Optional[str] = None,
) -> None:
    history = list(getattr(tenant, "payment_history_json", None) or [])
    history.insert(
        0,
        {
            "id": uuid.uuid4().hex[:10],
            "timestamp": utc_now().isoformat(),
            "event": event,
            "method": method,
            "status": status_val,
            "amount_lkr": amount_lkr,
            "actor": actor,
            "reference": reference or "",
            "proof_url": proof_url or "",
            "note": note or "",
        },
    )
    tenant.payment_history_json = history[:40]


async def enforce_subscription_expiry(db: AsyncSession, tenant: SaasTenant) -> bool:
    """Auto-suspend non-main tenants whose next monthly payment due date has passed."""
    default_tenant = get_settings().DEFAULT_TENANT_ID
    if tenant.id == default_tenant:
        return False
    due_at = _ensure_tz(getattr(tenant, "next_payment_due_at", None))
    now = utc_now()
    if (tenant.status or "").upper() == "ACTIVE" and due_at is not None and now > due_at:
        tenant.status = "SUSPENDED"
        tenant.payment_status = "OVERDUE"
        msg = f"Auto-blocked: Monthly subscription payment overdue since {due_at.strftime('%Y-%m-%d')}."
        tenant.decision_note = msg if not tenant.decision_note else f"{tenant.decision_note} | {msg}"
        _append_payment_history(
            tenant,
            event="AUTO_BLOCKED_OVERDUE",
            method=tenant.payment_method or "WHATSAPP_MANUAL",
            status_val="OVERDUE",
            amount_lkr=get_settings().SAAS_MONTHLY_PRICE_LKR,
            actor="billing_scheduler",
            note=msg,
        )
        await db.commit()
        await db.refresh(tenant)
        return True
    return False


def _slugify(value: str, fallback: str = "workspace", max_len: int = 36) -> str:
    cleaned = _SLUG_CLEAN_RE.sub("-", (value or "").strip().lower()).strip("-")
    if not cleaned:
        cleaned = fallback
    return cleaned[:max_len].strip("-") or fallback


def _require_not_main_tenant(tenant_id: str, action: str = "modified") -> None:
    default_tenant = get_settings().DEFAULT_TENANT_ID
    if tenant_id == default_tenant:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={
                "code": "PROTECTED_PLATFORM_TENANT",
                "error_code": "PROTECTED_PLATFORM_TENANT",
                "message": f"The primary Main Zentio ERP workspace cannot be {action}.",
            },
        )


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
                "message": "Only Main Zentio Platform Admins can manage SaaS business tenants.",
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


async def _save_uploaded_payment_proof(upload: UploadFile, slug_prefix: str) -> str:
    """Validate and persist a payment slip screenshot under `logs/saas_payment_proofs/`."""
    orig_name = Path(upload.filename or "").name
    ext = Path(orig_name).suffix.lower()
    content_type = (upload.content_type or "").split(";")[0].strip().lower()
    if ext not in _ALLOWED_PROOF_EXTS:
        ext = _CONTENT_TYPE_EXT_FALLBACK.get(content_type, "")
        if ext == ".svg":
            ext = ""
    if ext not in _ALLOWED_PROOF_EXTS:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={
                "code": "INVALID_PAYMENT_PROOF_TYPE",
                "error_code": "INVALID_PAYMENT_PROOF_TYPE",
                "message": "Payment screenshot must be PNG, JPEG, or WEBP.",
            },
        )

    raw_bytes = await upload.read(MAX_PROOF_BYTES + 1)
    if not raw_bytes:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={
                "code": "EMPTY_PAYMENT_PROOF",
                "message": "Uploaded payment screenshot file is empty.",
            },
        )
    if len(raw_bytes) > MAX_PROOF_BYTES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={
                "code": "PAYMENT_PROOF_TOO_LARGE",
                "message": "Payment screenshot size must not exceed 5 MB.",
            },
        )

    SAAS_PAYMENT_PROOFS_DIR.mkdir(parents=True, exist_ok=True)
    safe_prefix = _slugify(slug_prefix, fallback="slip", max_len=28).replace("-", "_")
    filename = f"{safe_prefix}_{uuid.uuid4().hex[:8]}{ext}"
    dest = (SAAS_PAYMENT_PROOFS_DIR / filename).resolve()
    if dest.parent != SAAS_PAYMENT_PROOFS_DIR.resolve():
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid filename.")
    dest.write_bytes(raw_bytes)
    return f"/api/saas/payment-proofs/{filename}"


@router.get("/plans", response_model=list[SaasPlanOut])
async def list_saas_plans() -> list[SaasPlanOut]:
    """Return the 3 SaaS subscription tiers (1 active core plan + 2 coming-soon tiers)."""
    return SAAS_PLANS


@router.get("/logos/{filename}")
async def get_saas_logo(filename: str) -> FileResponse:
    """Serve a validated tenant company logo stored in `logs/saas_logos/`."""
    clean_name = (filename or "").strip()
    if not _SAFE_FILE_NAME_RE.match(clean_name):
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


@router.get("/payment-proofs/{filename}")
async def get_saas_payment_proof(filename: str) -> FileResponse:
    """Serve a validated payment slip screenshot stored in `logs/saas_payment_proofs/`."""
    clean_name = (filename or "").strip()
    if not _SAFE_PROOF_NAME_RE.match(clean_name):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Receipt not found.")

    base_dir = SAAS_PAYMENT_PROOFS_DIR.resolve()
    file_path = (base_dir / clean_name).resolve()
    if file_path.parent != base_dir or not file_path.is_file():
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Receipt not found.")

    ext = file_path.suffix.lower()
    media_type = _ALLOWED_PROOF_EXTS.get(ext, "application/octet-stream")
    return FileResponse(
        path=str(file_path),
        media_type=media_type,
        headers={"Cache-Control": "private, max-age=1800"},
    )


async def _parse_request_data_and_files(
    request: Request,
) -> tuple[dict[str, Any], Optional[UploadFile], Optional[UploadFile]]:
    content_type = (request.headers.get("content-type") or "").lower()
    logo_upload: Optional[UploadFile] = None
    proof_upload: Optional[UploadFile] = None
    data: dict[str, Any] = {}

    if "multipart/form-data" in content_type or "application/x-www-form-urlencoded" in content_type:
        form = await request.form()
        for key, val in form.multi_items():
            if key == "logo" and isinstance(val, UploadFile):
                if val.filename:
                    logo_upload = val
            elif key == "payment_proof" and isinstance(val, UploadFile):
                if val.filename:
                    proof_upload = val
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
                detail={"code": "INVALID_PAYLOAD", "message": "Malformed payload."},
            ) from exc
    return data, logo_upload, proof_upload


async def _build_tenant_out(db: AsyncSession, tenant: SaasTenant) -> SaasTenantOut:
    """Attach live per-role `seat_counts`, `seat_limits`, and overdue flag."""
    settings = get_settings()
    quota_summary = await compute_tenant_seat_quotas(db, tenant.id)
    seat_counts = {r_key: q.used for r_key, q in quota_summary.role_quotas.items()}
    seat_limits = {r_key: q.max for r_key, q in quota_summary.role_quotas.items()}
    base = SaasTenantOut.model_validate(tenant)
    due_at = _ensure_tz(getattr(tenant, "next_payment_due_at", None))
    is_overdue = bool(
        tenant.id != settings.DEFAULT_TENANT_ID
        and due_at is not None
        and utc_now() > due_at
        and (getattr(tenant, "payment_status", "UNPAID") or "").upper() != "PAID"
    )
    return base.model_copy(
        update={
            "monthly_fee_lkr": settings.SAAS_MONTHLY_PRICE_LKR,
            "is_overdue": is_overdue or (getattr(tenant, "payment_status", "") or "").upper() == "OVERDUE",
            "payment_history_json": list(getattr(tenant, "payment_history_json", None) or []),
            "seat_counts": seat_counts,
            "seat_limits": seat_limits,
            "unlimited_seats": quota_summary.unlimited,
            "total_users": quota_summary.total_used,
            "max_total_users": quota_summary.total_max,
        }
    )


async def _provision_tenant_and_owner(
    db: AsyncSession,
    *,
    owner_name: str,
    email: str,
    password: str,
    business_name: str,
    plan_code: str = "core_full",
    business_phone: Optional[str] = None,
    business_address: Optional[str] = None,
    industry: Optional[str] = None,
    logo_upload: Optional[UploadFile] = None,
    proof_upload: Optional[UploadFile] = None,
    payment_method: str = "WHATSAPP_MANUAL",
    payment_reference: Optional[str] = None,
    marked_paid: bool = False,
    initial_status: str = "PENDING_APPROVAL",
    initial_payment_status: Optional[str] = None,
    decision_note: Optional[str] = None,
    actor_name: Optional[str] = None,
) -> tuple[SaasTenant, Employee]:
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
            detail={"code": "WEAK_PASSWORD", "message": "Password must be at least 6 characters long."},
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
                "message": f"Plan '{plan.name}' is Coming Soon and not open for registration yet.",
            },
        )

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

    proof_url: Optional[str] = None
    if proof_upload is not None:
        proof_url = await _save_uploaded_payment_proof(proof_upload, base_slug)

    local_part = _slugify(email.split("@", 1)[0], fallback="owner", max_len=36).replace("-", "_")
    candidate_username = local_part
    existing_uname = (
        await db.execute(select(Employee.id).where(func.lower(Employee.username) == candidate_username))
    ).scalar_one_or_none()
    if existing_uname is not None:
        candidate_username = f"{local_part}_{hex6}"

    now = utc_now()
    next_due = add_one_month(now, 1)
    norm_method = (payment_method or "WHATSAPP_MANUAL").strip().upper()
    if norm_method not in VALID_PAYMENT_METHODS:
        norm_method = "WHATSAPP_MANUAL"

    if initial_payment_status and initial_payment_status.upper() in VALID_PAYMENT_STATUSES:
        pay_status = initial_payment_status.upper()
    elif proof_url or marked_paid:
        pay_status = "PENDING_VERIFICATION"
    else:
        pay_status = "UNPAID"

    norm_status = (initial_status or "PENDING_APPROVAL").strip().upper()
    if norm_status not in VALID_TENANT_STATUSES:
        norm_status = "PENDING_APPROVAL"
    emp_onboarding = "APPROVED" if norm_status == "ACTIVE" else norm_status

    history: list[dict[str, Any]] = []
    if proof_url or marked_paid or pay_status in ("PENDING_VERIFICATION", "PAID"):
        history.append(
            {
                "id": uuid.uuid4().hex[:10],
                "timestamp": now.isoformat(),
                "event": "PAYMENT_APPROVED" if pay_status == "PAID" else "WHATSAPP_PROOF_SUBMITTED",
                "method": norm_method,
                "status": pay_status,
                "amount_lkr": get_settings().SAAS_MONTHLY_PRICE_LKR,
                "actor": actor_name or email,
                "reference": payment_reference or "",
                "proof_url": proof_url or "",
                "note": "Submitted during onboarding",
            }
        )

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
        status=norm_status,
        decision_note=decision_note,
        approved_at=now if norm_status == "ACTIVE" else None,
        approved_by=actor_name if norm_status == "ACTIVE" else None,
        subscription_started_at=now,
        next_payment_due_at=next_due,
        last_payment_at=now if pay_status == "PAID" else None,
        payment_method=norm_method,
        payment_status=pay_status,
        payment_proof_url=proof_url,
        payment_reference=payment_reference,
        payment_history_json=history,
        created_at=now,
    )
    owner = Employee(
        tenant_id=tenant_id,
        username=candidate_username,
        role=EmployeeRole.ADMIN,
        assigned_role=EmployeeRole.ADMIN.value,
        onboarding_status=emp_onboarding,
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
    return tenant, owner


@router.post(
    "/register",
    response_model=SaasRegisterResponse,
    status_code=status.HTTP_201_CREATED,
)
async def register_saas_business(
    request: Request,
    db: AsyncSession = Depends(get_db),
) -> SaasRegisterResponse:
    """Self-service business onboarding supporting logo + WhatsApp payment screenshot upload."""
    data, logo_upload, proof_upload = await _parse_request_data_and_files(request)

    marked_raw = str(data.get("marked_paid") or "").strip().lower()
    marked_paid = marked_raw in ("1", "true", "yes", "on")

    tenant, owner = await _provision_tenant_and_owner(
        db,
        owner_name=str(data.get("owner_name") or "").strip(),
        email=str(data.get("email") or "").strip().lower(),
        password=str(data.get("password") or ""),
        business_name=str(data.get("business_name") or "").strip(),
        plan_code=str(data.get("plan_code") or "core_full").strip() or "core_full",
        business_phone=str(data.get("business_phone") or "").strip() or None,
        business_address=str(data.get("business_address") or "").strip() or None,
        industry=str(data.get("industry") or "").strip() or None,
        logo_upload=logo_upload,
        proof_upload=proof_upload,
        payment_method=str(data.get("payment_method") or "WHATSAPP_MANUAL").strip(),
        payment_reference=str(data.get("payment_reference") or "").strip() or None,
        marked_paid=marked_paid,
        initial_status="PENDING_APPROVAL",
    )

    permissions = await get_user_tasks(db, owner)
    token = create_access_token(owner)
    tenant_out = await _build_tenant_out(db, tenant)

    return SaasRegisterResponse(
        access_token=token,
        token_type="bearer",
        role=owner.role,
        assigned_role=owner.effective_role,
        permissions=permissions,
        tenant_id=tenant.id,
        username=owner.username,
        email=owner.email,
        onboarding_status=owner.onboarding_status,
        tenant_status=tenant.status,
        business_name=tenant.business_name,
        logo_url=tenant.logo_url,
        tenant=tenant_out,
    )


@router.get("/registrations", response_model=list[SaasTenantOut])
@router.get("/tenants", response_model=list[SaasTenantOut], include_in_schema=False)
async def list_saas_registrations(
    status_filter: Optional[str] = Query(default=None, alias="status"),
    _admin: Employee = Depends(require_platform_admin),
    db: AsyncSession = Depends(get_db),
) -> list[SaasTenantOut]:
    """List all SaaS business registrations (auto-suspending any overdue customer accounts)."""
    all_rows = (
        await db.execute(select(SaasTenant).order_by(SaasTenant.created_at.desc()))
    ).scalars().all()
    for row in all_rows:
        await enforce_subscription_expiry(db, row)

    want_status = status_filter.strip().upper() if status_filter and status_filter.strip().upper() != "ALL" else None
    results: list[SaasTenantOut] = []
    for row in all_rows:
        if want_status and (row.status or "").upper() != want_status:
            continue
        results.append(await _build_tenant_out(db, row))
    return results


@router.get("/registrations/{tenant_id}", response_model=SaasTenantDetailOut)
@router.get("/tenants/{tenant_id}", response_model=SaasTenantDetailOut, include_in_schema=False)
async def get_saas_tenant_detail(
    tenant_id: str,
    _admin: Employee = Depends(require_platform_admin),
    db: AsyncSession = Depends(get_db),
) -> SaasTenantDetailOut:
    """Return full tenant metadata, billing history, seat quotas, and user accounts."""
    tenant = (
        await db.execute(select(SaasTenant).where(SaasTenant.id == tenant_id))
    ).scalar_one_or_none()
    if tenant is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"code": "TENANT_NOT_FOUND", "tenant_id": tenant_id},
        )
    await enforce_subscription_expiry(db, tenant)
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


@router.post("/tenants", response_model=SaasTenantOut, status_code=status.HTTP_201_CREATED)
async def create_saas_tenant_admin(
    request: Request,
    current_admin: Employee = Depends(require_platform_admin),
    db: AsyncSession = Depends(get_db),
) -> SaasTenantOut:
    """Platform Admin Create a new customer tenant + owner account directly."""
    data, logo_upload, proof_upload = await _parse_request_data_and_files(request)
    marked_raw = str(data.get("marked_paid") or "").strip().lower()
    marked_paid = marked_raw in ("1", "true", "yes", "on")

    tenant, _owner = await _provision_tenant_and_owner(
        db,
        owner_name=str(data.get("owner_name") or "").strip(),
        email=str(data.get("email") or data.get("contact_email") or "").strip().lower(),
        password=str(data.get("password") or ""),
        business_name=str(data.get("business_name") or "").strip(),
        plan_code=str(data.get("plan_code") or "core_full").strip() or "core_full",
        business_phone=str(data.get("business_phone") or "").strip() or None,
        business_address=str(data.get("business_address") or "").strip() or None,
        industry=str(data.get("industry") or "").strip() or None,
        logo_upload=logo_upload,
        proof_upload=proof_upload,
        payment_method=str(data.get("payment_method") or "WHATSAPP_MANUAL").strip(),
        payment_reference=str(data.get("payment_reference") or "").strip() or None,
        marked_paid=marked_paid,
        initial_status=str(data.get("status") or "ACTIVE").strip().upper(),
        initial_payment_status=str(data.get("payment_status") or "").strip().upper() or None,
        decision_note=str(data.get("decision_note") or "").strip() or "Created by Platform Admin",
        actor_name=current_admin.username,
    )
    return await _build_tenant_out(db, tenant)


@router.put("/tenants/{tenant_id}", response_model=SaasTenantOut)
async def update_saas_tenant_admin(
    tenant_id: str,
    payload: SaasTenantUpdateRequest,
    current_admin: Employee = Depends(require_platform_admin),
    db: AsyncSession = Depends(get_db),
) -> SaasTenantOut:
    """Platform Admin Edit tenant metadata, manual status, payment status, or due date."""
    _require_not_main_tenant(tenant_id, "edited")
    tenant = (
        await db.execute(select(SaasTenant).where(SaasTenant.id == tenant_id))
    ).scalar_one_or_none()
    if tenant is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"code": "TENANT_NOT_FOUND", "tenant_id": tenant_id},
        )

    if payload.business_name is not None:
        clean_biz = payload.business_name.strip()
        dup = (
            await db.execute(
                select(SaasTenant.id).where(
                    func.lower(SaasTenant.business_name) == clean_biz.lower(),
                    SaasTenant.id != tenant_id,
                )
            )
        ).scalar_one_or_none()
        if dup is not None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail={"code": "BUSINESS_ALREADY_REGISTERED", "message": f"Business '{clean_biz}' already exists."},
            )
        tenant.business_name = clean_biz
    if payload.owner_name is not None:
        tenant.owner_name = payload.owner_name.strip()
    if payload.contact_email is not None:
        clean_email = payload.contact_email.strip().lower()
        if not is_valid_email(clean_email):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail={"code": "INVALID_EMAIL", "message": "Invalid email address."},
            )
        tenant.contact_email = clean_email
    if payload.business_phone is not None:
        tenant.business_phone = payload.business_phone.strip() or None
    if payload.business_address is not None:
        tenant.business_address = payload.business_address.strip() or None
    if payload.industry is not None:
        tenant.industry = payload.industry.strip() or None
    if payload.plan_code is not None and payload.plan_code in _PLANS_BY_CODE:
        tenant.plan_code = payload.plan_code
    if payload.payment_method is not None:
        pm = payload.payment_method.strip().upper()
        if pm in VALID_PAYMENT_METHODS:
            tenant.payment_method = pm
    if payload.payment_reference is not None:
        tenant.payment_reference = payload.payment_reference.strip() or None
    if payload.decision_note is not None:
        tenant.decision_note = payload.decision_note.strip() or None
    if payload.next_payment_due_at is not None:
        tenant.next_payment_due_at = _ensure_tz(payload.next_payment_due_at)

    if payload.payment_status is not None:
        ps = payload.payment_status.strip().upper()
        if ps not in VALID_PAYMENT_STATUSES:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail={"code": "INVALID_PAYMENT_STATUS", "message": f"Invalid payment status '{ps}'."},
            )
        tenant.payment_status = ps
        if ps == "PAID":
            tenant.last_payment_at = utc_now()

    if payload.status is not None:
        st = payload.status.strip().upper()
        if st not in VALID_TENANT_STATUSES:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail={"code": "INVALID_STATUS", "message": f"Invalid tenant status '{st}'."},
            )
        tenant.status = st
        tenant.approved_by = current_admin.username
        if st == "ACTIVE":
            if tenant.approved_at is None:
                tenant.approved_at = utc_now()
            await db.execute(
                update(Employee)
                .where(Employee.tenant_id == tenant_id)
                .values(onboarding_status="APPROVED")
            )
        elif st in ("PENDING_APPROVAL", "REJECTED"):
            await db.execute(
                update(Employee)
                .where(Employee.tenant_id == tenant_id)
                .values(onboarding_status=st)
            )

    await db.commit()
    await db.refresh(tenant)
    return await _build_tenant_out(db, tenant)


@router.post("/tenants/{tenant_id}/payment-proof", response_model=SaasTenantOut)
async def upload_tenant_payment_proof_admin(
    tenant_id: str,
    request: Request,
    current_admin: Employee = Depends(require_platform_admin),
    db: AsyncSession = Depends(get_db),
) -> SaasTenantOut:
    """Platform Admin attaches/replaces a payment screenshot on a customer tenant."""
    _require_not_main_tenant(tenant_id, "modified")
    tenant = (
        await db.execute(select(SaasTenant).where(SaasTenant.id == tenant_id))
    ).scalar_one_or_none()
    if tenant is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail={"code": "TENANT_NOT_FOUND"})

    data, _, proof_upload = await _parse_request_data_and_files(request)
    if proof_upload is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={"code": "MISSING_PAYMENT_PROOF", "message": "Please select a receipt image file."},
        )

    proof_url = await _save_uploaded_payment_proof(proof_upload, tenant.slug or tenant.id)
    ref = str(data.get("payment_reference") or "").strip() or None
    note = str(data.get("note") or "").strip() or "Screenshot attached by Platform Admin"
    mark_paid = str(data.get("mark_paid") or "").strip().lower() in ("1", "true", "yes")

    tenant.payment_proof_url = proof_url
    if ref:
        tenant.payment_reference = ref
    tenant.payment_method = "WHATSAPP_MANUAL"
    if mark_paid:
        now = utc_now()
        tenant.payment_status = "PAID"
        tenant.status = "ACTIVE"
        tenant.last_payment_at = now
        tenant.approved_at = tenant.approved_at or now
        tenant.approved_by = current_admin.username
        base_due = _ensure_tz(tenant.next_payment_due_at)
        tenant.next_payment_due_at = add_one_month(max(now, base_due) if base_due else now, 1)
        await db.execute(
            update(Employee).where(Employee.tenant_id == tenant_id).values(onboarding_status="APPROVED")
        )
    else:
        tenant.payment_status = "PENDING_VERIFICATION"

    _append_payment_history(
        tenant,
        event="ADMIN_ATTACHED_PROOF" + ("_AND_PAID" if mark_paid else ""),
        method="WHATSAPP_MANUAL",
        status_val=tenant.payment_status,
        amount_lkr=get_settings().SAAS_MONTHLY_PRICE_LKR,
        actor=current_admin.username,
        reference=tenant.payment_reference,
        proof_url=proof_url,
        note=note,
    )
    await db.commit()
    await db.refresh(tenant)
    return await _build_tenant_out(db, tenant)


@router.post("/tenants/{tenant_id}/approve-payment", response_model=SaasTenantOut)
async def approve_tenant_payment(
    tenant_id: str,
    payload: SaasPaymentApproveRequest,
    current_admin: Employee = Depends(require_platform_admin),
    db: AsyncSession = Depends(get_db),
) -> SaasTenantOut:
    """Platform Admin verifies WhatsApp bank deposit -> marks PAID, activates tenant & extends due date +1 month."""
    _require_not_main_tenant(tenant_id, "billed")
    tenant = (
        await db.execute(select(SaasTenant).where(SaasTenant.id == tenant_id))
    ).scalar_one_or_none()
    if tenant is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail={"code": "TENANT_NOT_FOUND"})

    now = utc_now()
    base_due = _ensure_tz(tenant.next_payment_due_at)
    # If overdue or first payment, renew cleanly starting from today or extend from active due date
    anchor = base_due if (base_due and base_due > now and tenant.last_payment_at is not None) else now
    new_due = add_one_month(anchor, payload.extend_months)

    tenant.payment_status = "PAID"
    tenant.status = "ACTIVE"
    tenant.last_payment_at = now
    if tenant.subscription_started_at is None:
        tenant.subscription_started_at = now
    tenant.next_payment_due_at = new_due
    tenant.approved_at = tenant.approved_at or now
    tenant.approved_by = current_admin.username
    if payload.note is not None:
        tenant.decision_note = payload.note.strip() or None

    amount = payload.amount_lkr or get_settings().SAAS_MONTHLY_PRICE_LKR
    _append_payment_history(
        tenant,
        event="WHATSAPP_PAYMENT_APPROVED",
        method=tenant.payment_method or "WHATSAPP_MANUAL",
        status_val="PAID",
        amount_lkr=amount,
        actor=current_admin.username,
        reference=tenant.payment_reference,
        proof_url=tenant.payment_proof_url,
        note=payload.note or f"Approved +{payload.extend_months} month(s), next due {new_due.strftime('%Y-%m-%d')}",
    )

    await db.execute(
        update(Employee).where(Employee.tenant_id == tenant_id).values(onboarding_status="APPROVED")
    )
    await db.commit()
    await db.refresh(tenant)
    return await _build_tenant_out(db, tenant)


@router.delete("/tenants/{tenant_id}", status_code=status.HTTP_200_OK)
async def delete_saas_tenant_admin(
    tenant_id: str,
    _current_admin: Employee = Depends(require_platform_admin),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Permanently delete a non-main customer tenant and all tenant-scoped data."""
    _require_not_main_tenant(tenant_id, "deleted")
    tenant = (
        await db.execute(select(SaasTenant).where(SaasTenant.id == tenant_id))
    ).scalar_one_or_none()
    if tenant is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"code": "TENANT_NOT_FOUND", "tenant_id": tenant_id},
        )
    deleted_name = tenant.business_name

    # Delete child tenant-scoped rows in reverse dependency order
    for tbl in reversed(Base.metadata.sorted_tables):
        if tbl.name == SaasTenant.__tablename__:
            continue
        if "tenant_id" in tbl.c:
            await db.execute(delete(tbl).where(tbl.c.tenant_id == tenant_id))

    await db.execute(delete(SaasTenant).where(SaasTenant.id == tenant_id))
    await db.commit()
    return {"deleted": True, "tenant_id": tenant_id, "business_name": deleted_name}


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
            _require_not_main_tenant(tenant_id, "rejected")
        new_tenant_status = "REJECTED"
        new_emp_status = "REJECTED"
    elif raw_dec in ("DISABLE", "DISABLED", "SUSPEND", "SUSPENDED"):
        if tenant_id == default_tenant:
            _require_not_main_tenant(tenant_id, "suspended or disabled")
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
        if tenant.subscription_started_at is None:
            tenant.subscription_started_at = now
        if tenant.next_payment_due_at is None:
            tenant.next_payment_due_at = add_one_month(now, 1)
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


# ---------------------------------------------------------------------------
# Tenant Self-Service Billing & Settings Endpoints
# ---------------------------------------------------------------------------


@router.get("/my-subscription")
async def get_my_subscription(
    current_user: Employee = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Return signed-in workspace's subscription status, due date, and payment options."""
    settings = get_settings()
    tenant = (
        await db.execute(select(SaasTenant).where(SaasTenant.id == current_user.tenant_id))
    ).scalar_one_or_none()
    if tenant is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail={"code": "TENANT_NOT_FOUND"})

    await enforce_subscription_expiry(db, tenant)
    tenant_out = await _build_tenant_out(db, tenant)
    return {
        "tenant": tenant_out.model_dump(),
        "is_main_platform": current_user.tenant_id == settings.DEFAULT_TENANT_ID,
        "whatsapp_number": settings.SAAS_WHATSAPP_NUMBER,
        "monthly_fee_lkr": settings.SAAS_MONTHLY_PRICE_LKR,
        "payhere": {
            "enabled": settings.PAYHERE_ENABLED,
            "sandbox": settings.PAYHERE_SANDBOX,
            "coming_soon": not settings.PAYHERE_ENABLED,
            "notify_url_configured": bool(settings.PAYHERE_NOTIFY_URL.strip()),
            "message": (
                "PayHere Card Payment is ready for checkout."
                if settings.PAYHERE_ENABLED
                else "PayHere Card Payment is under final deployment integration (pending live public webhook URL)."
            ),
        },
    }


@router.post("/my-subscription/whatsapp-payment", response_model=SaasTenantOut)
async def submit_my_whatsapp_payment(
    request: Request,
    current_user: Employee = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> SaasTenantOut:
    """Allow a tenant workspace user/admin to upload WhatsApp bank deposit proof & mark as paid."""
    _require_not_main_tenant(current_user.tenant_id, "billed")
    tenant = (
        await db.execute(select(SaasTenant).where(SaasTenant.id == current_user.tenant_id))
    ).scalar_one_or_none()
    if tenant is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail={"code": "TENANT_NOT_FOUND"})

    data, _, proof_upload = await _parse_request_data_and_files(request)
    if proof_upload is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={
                "code": "MISSING_PAYMENT_PROOF",
                "message": "Please attach your bank deposit / WhatsApp slip screenshot before marking as paid.",
            },
        )

    proof_url = await _save_uploaded_payment_proof(proof_upload, tenant.slug or tenant.id)
    ref = str(data.get("payment_reference") or "").strip() or None
    note = str(data.get("note") or "").strip() or f"Submitted by {current_user.username} & marked paid"

    tenant.payment_method = "WHATSAPP_MANUAL"
    tenant.payment_status = "PENDING_VERIFICATION"
    tenant.payment_proof_url = proof_url
    if ref:
        tenant.payment_reference = ref
    _append_payment_history(
        tenant,
        event="WHATSAPP_PROOF_SUBMITTED",
        method="WHATSAPP_MANUAL",
        status_val="PENDING_VERIFICATION",
        amount_lkr=get_settings().SAAS_MONTHLY_PRICE_LKR,
        actor=current_user.username,
        reference=ref,
        proof_url=proof_url,
        note=note,
    )
    await db.commit()
    await db.refresh(tenant)
    return await _build_tenant_out(db, tenant)


# ---------------------------------------------------------------------------
# PayHere Card Payment Integration (Auto-Verified Webhook Scaffold)
# ---------------------------------------------------------------------------


@router.post("/payhere/checkout", response_model=SaasPayHereCheckoutResponse)
async def create_payhere_checkout(
    current_user: Employee = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> SaasPayHereCheckoutResponse:
    """Generate signed PayHere checkout params when deployed; reports coming_soon while blocked."""
    _require_not_main_tenant(current_user.tenant_id, "charged")
    settings = get_settings()
    if not settings.PAYHERE_ENABLED or not settings.PAYHERE_MERCHANT_ID or not settings.PAYHERE_MERCHANT_SECRET:
        return SaasPayHereCheckoutResponse(
            enabled=False,
            sandbox=settings.PAYHERE_SANDBOX,
            coming_soon=True,
            message=(
                "PayHere Online Card Payments are currently under development until live deployment URLs "
                "(notify_url, return_url, cancel_url) are connected. Please use WhatsApp Bank Deposit."
            ),
            checkout_url="",
            payload={},
        )

    tenant = (
        await db.execute(select(SaasTenant).where(SaasTenant.id == current_user.tenant_id))
    ).scalar_one_or_none()
    if tenant is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail={"code": "TENANT_NOT_FOUND"})

    order_id = f"{tenant.id}__{uuid.uuid4().hex[:8]}"
    amount_str = f"{settings.SAAS_MONTHLY_PRICE_LKR:.2f}"
    currency = "LKR"
    secret_hash = hashlib.md5(settings.PAYHERE_MERCHANT_SECRET.encode("utf-8")).hexdigest().upper()
    hash_sig = hashlib.md5(
        f"{settings.PAYHERE_MERCHANT_ID}{order_id}{amount_str}{currency}{secret_hash}".encode("utf-8")
    ).hexdigest().upper()
    checkout_url = (
        "https://sandbox.payhere.lk/pay/checkout"
        if settings.PAYHERE_SANDBOX
        else "https://www.payhere.lk/pay/checkout"
    )
    return SaasPayHereCheckoutResponse(
        enabled=True,
        sandbox=settings.PAYHERE_SANDBOX,
        coming_soon=False,
        message="Signed PayHere checkout payload ready.",
        checkout_url=checkout_url,
        payload={
            "merchant_id": settings.PAYHERE_MERCHANT_ID,
            "return_url": settings.PAYHERE_RETURN_URL,
            "cancel_url": settings.PAYHERE_CANCEL_URL,
            "notify_url": settings.PAYHERE_NOTIFY_URL,
            "order_id": order_id,
            "items": f"Zentio ERP Monthly Subscription ({tenant.business_name})",
            "currency": currency,
            "amount": amount_str,
            "first_name": tenant.owner_name.split(" ", 1)[0],
            "last_name": tenant.owner_name.split(" ", 1)[-1] if " " in tenant.owner_name else "Owner",
            "email": tenant.contact_email,
            "phone": tenant.business_phone or "+94766055480",
            "address": tenant.business_address or "Sri Lanka",
            "city": "Colombo",
            "country": "Sri Lanka",
            "hash": hash_sig,
        },
    )


@router.post("/payhere/notify")
async def payhere_webhook_notify(
    request: Request,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """PayHere IPN webhook: auto-activates & extends subscription when card payment succeeds (zero admin approval)."""
    settings = get_settings()
    form = await request.form()
    merchant_id = str(form.get("merchant_id") or "").strip()
    order_id = str(form.get("order_id") or "").strip()
    payhere_amount = str(form.get("payhere_amount") or "").strip()
    payhere_currency = str(form.get("payhere_currency") or "").strip()
    status_code = str(form.get("status_code") or "").strip()
    md5sig = str(form.get("md5sig") or "").strip().upper()
    payment_id = str(form.get("payment_id") or "").strip()

    if not settings.PAYHERE_MERCHANT_SECRET:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="PayHere secret not configured.")

    local_secret_md5 = hashlib.md5(settings.PAYHERE_MERCHANT_SECRET.encode("utf-8")).hexdigest().upper()
    expected_sig = hashlib.md5(
        f"{merchant_id}{order_id}{payhere_amount}{payhere_currency}{status_code}{local_secret_md5}".encode("utf-8")
    ).hexdigest().upper()
    if md5sig != expected_sig:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid PayHere md5sig.")

    tenant_id = order_id.split("__", 1)[0]
    tenant = (
        await db.execute(select(SaasTenant).where(SaasTenant.id == tenant_id))
    ).scalar_one_or_none()
    if tenant is None or tenant.id == settings.DEFAULT_TENANT_ID:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Tenant not found.")

    if status_code == "2":
        now = utc_now()
        base_due = _ensure_tz(tenant.next_payment_due_at)
        anchor = base_due if (base_due and base_due > now and tenant.last_payment_at is not None) else now
        new_due = add_one_month(anchor, 1)

        tenant.payment_method = "PAYHERE_CARD"
        tenant.payment_status = "PAID"
        tenant.status = "ACTIVE"
        tenant.last_payment_at = now
        if tenant.subscription_started_at is None:
            tenant.subscription_started_at = now
        tenant.next_payment_due_at = new_due
        tenant.payment_reference = payment_id or order_id
        tenant.approved_at = tenant.approved_at or now
        tenant.approved_by = "payhere_auto"
        _append_payment_history(
            tenant,
            event="PAYHERE_CARD_AUTO_PAID",
            method="PAYHERE_CARD",
            status_val="PAID",
            amount_lkr=float(payhere_amount or settings.SAAS_MONTHLY_PRICE_LKR),
            actor="payhere_webhook",
            reference=payment_id or order_id,
            note=f"Auto-verified via PayHere card payment. Next due {new_due.strftime('%Y-%m-%d')}",
        )
        await db.execute(
            update(Employee).where(Employee.tenant_id == tenant_id).values(onboarding_status="APPROVED")
        )
        await db.commit()
        return {"ok": True, "auto_approved": True, "tenant_id": tenant_id, "status": "ACTIVE"}

    return {"ok": True, "auto_approved": False, "status_code": status_code}
