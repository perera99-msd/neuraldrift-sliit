"""Human-in-the-loop Approval Queue REST endpoints."""

from __future__ import annotations

from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

try:
    from project.config import get_settings
except ImportError:  # pragma: no cover
    from config import get_settings

from ..auth import require_approved_onboarding, require_roles
from ..database import get_db
from ..rbac import require_task
from ..models import AgentCase, AgentCaseStatus, Approval, ApprovalStatus, Employee, EmployeeRole
from ..schemas import ApprovalDecisionRequest, ApprovalResponse

router = APIRouter(prefix="/api/approvals", tags=["approvals"])

_PO_ACTIONS = {"CREATE_PO", "AMEND_PO_LINE", "PO_LINE_AMENDMENT"}


@router.get("/", response_model=list[ApprovalResponse])
async def list_approvals(
    approval_status: Optional[ApprovalStatus] = Query(default=None, alias="status"),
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
) -> list[Approval]:
    """List approval queue items for the active tenant, optionally filtered by status."""
    stmt = select(Approval).where(Approval.tenant_id == current_user.tenant_id)
    if approval_status is not None:
        stmt = stmt.where(Approval.status == approval_status)
    stmt = stmt.order_by(Approval.created_at.desc()).offset(offset).limit(limit)
    return list((await db.execute(stmt)).scalars().all())


@router.get("/{approval_id}", response_model=ApprovalResponse)
async def get_approval(
    approval_id: str,
    current_user: Employee = Depends(
        require_roles(
            EmployeeRole.STOREKEEPER,
            EmployeeRole.PURCHASING_OFFICER,
            EmployeeRole.MANAGER,
            EmployeeRole.ADMIN,
        )
    ),
    db: AsyncSession = Depends(get_db),
) -> Approval:
    """Inspect a queued approval's dry-run diff and supporting evidence."""
    approval = (
        await db.execute(
            select(Approval).where(
                Approval.approval_id == approval_id,
                Approval.tenant_id == current_user.tenant_id,
            )
        )
    ).scalar_one_or_none()
    if approval is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"error_code": "APPROVAL_NOT_FOUND", "approval_id": approval_id},
        )
    return approval


@router.post("/{approval_id}/decision", response_model=ApprovalResponse)
@router.post("/{approval_id}/decide", response_model=ApprovalResponse, include_in_schema=False)
async def decide_approval(
    approval_id: str,
    payload: ApprovalDecisionRequest,
    _onboarding: Employee = Depends(require_approved_onboarding),
    current_user: Employee = Depends(require_task("po:approve")),
    db: AsyncSession = Depends(get_db),
) -> Approval:
    """Approve or reject a pending proposal while recording reviewer_id and decision_note."""
    if payload.decision not in (ApprovalStatus.APPROVED, ApprovalStatus.REJECTED):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail={
                "error_code": "INVALID_DECISION",
                "message": "Decision must be APPROVED or REJECTED.",
            },
        )

    approval = (
        await db.execute(
            select(Approval).where(
                Approval.approval_id == approval_id,
                Approval.tenant_id == current_user.tenant_id,
            )
        )
    ).scalar_one_or_none()
    if approval is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"error_code": "APPROVAL_NOT_FOUND", "approval_id": approval_id},
        )

    if approval.status != ApprovalStatus.PENDING:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={
                "error_code": "APPROVAL_ALREADY_DECIDED",
                "current_status": approval.status.value,
            },
        )

    threshold = get_settings().PO_APPROVAL_COST_THRESHOLD
    estimated_cost = float(approval.dry_run_diff_json.get("estimated_cost", 0.0) or 0.0)
    if current_user.role == EmployeeRole.PURCHASING_OFFICER and (
        approval.action_type not in _PO_ACTIONS or estimated_cost > threshold
    ):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={
                "error_code": "PERMISSION_DENIED",
                "rbac_code": "RBAC_ROLE_VIOLATION",
                "message": (
                    f"Purchasing_Officer cannot decide '{approval.action_type}' "
                    f"(estimated_cost=${estimated_cost:.2f}); Manager or Admin required."
                ),
            },
        )

    approval.status = payload.decision
    approval.reviewer_id = current_user.id
    approval.decision_note = payload.decision_note

    linked_case = (
        await db.execute(
            select(AgentCase).where(
                AgentCase.case_id == approval.case_id,
                AgentCase.tenant_id == current_user.tenant_id,
            )
        )
    ).scalar_one_or_none()
    if linked_case is not None and linked_case.status == AgentCaseStatus.PENDING_HUMAN:
        linked_case.status = AgentCaseStatus.COMPLETED

    await db.commit()
    await db.refresh(approval)
    return approval
