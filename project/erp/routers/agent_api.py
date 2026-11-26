"""RBAC-enforced Multi-Agent REST endpoints (/api/agent/chat, /resume, /traces)."""

from __future__ import annotations

import time
from typing import Any, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

try:
    from project.agents.orchestrator import resume_orchestrator, run_orchestrator
    from project.agents.trace_logger import TraceLogger, get_trace_logger
    from project.config import get_settings
    from project.tools.actions import ActionValidationError, UnauthorizedActionError
except ImportError:  # pragma: no cover
    from agents.orchestrator import resume_orchestrator, run_orchestrator
    from agents.trace_logger import TraceLogger, get_trace_logger
    from config import get_settings
    from tools.actions import ActionValidationError, UnauthorizedActionError

from ..auth import get_current_user, require_approved_onboarding, require_roles
from ..database import get_db
from ..models import AgentCase, ApprovalStatus, Employee, EmployeeRole

router = APIRouter(prefix="/api/agent", tags=["agent"])


class AgentChatRequest(BaseModel):
    """Inbound chat / workflow payload aligned with Next.js frontend and API clients."""

    prompt: Optional[str] = None
    message: Optional[str] = None
    query: Optional[str] = None
    target_agent: str = "auto"
    case_id: Optional[str] = None
    sale_request: Optional[dict[str, Any]] = None
    context: Optional[dict[str, Any]] = None


class AgentChatResponse(BaseModel):
    """Structured multi-agent response aligned with `project/web/src/lib/api.ts`."""

    case_id: str
    status: str
    reply: str
    answer: str
    final_answer: str
    final_response: dict[str, Any] = Field(default_factory=dict)
    routing_path: list[str] = Field(default_factory=list)
    agents_involved: list[str] = Field(default_factory=list)
    messages: list[dict[str, Any]] = Field(default_factory=list)
    citations: list[str] = Field(default_factory=list)
    sanitized_sql: Optional[str] = None
    evidence: list[dict[str, Any]] = Field(default_factory=list)
    root_cause_code: Optional[str] = None
    blocked: bool = False
    requires_approval: bool = False
    pending_approval_id: Optional[str] = None
    dry_run_diff: Optional[dict[str, Any]] = None
    fallback_used: bool = False
    active_key_slot: str = "none"
    llm_provider: str = "rule_fallback"
    llm_model: str = "deterministic-rules"
    failover_attempts: list[dict[str, Any]] = Field(default_factory=list)
    latency_ms: float = 0.0
    tokens_in: int = 0
    tokens_out: int = 0
    cost_usd: float = 0.0
    sale_id: Optional[int] = None


class AgentResumeRequest(BaseModel):
    """Human-in-the-loop resume request for a paused PENDING_HUMAN case."""

    case_id: str
    approval_id: str
    decision: ApprovalStatus | str
    decision_note: str = ""


class AgentResumeResponse(BaseModel):
    """Structured response after resuming a paused case."""

    case_id: str
    approval_id: str
    status: str
    decision: str
    answer: str
    execution_result: Optional[dict[str, Any]] = None
    final_response: dict[str, Any] = Field(default_factory=dict)


def _extract_citations(
    final_response: dict[str, Any], shared_context: dict[str, Any]
) -> list[str]:
    citations: list[str] = []
    for src in (
        final_response.get("kb_sources")
        or (shared_context.get("help_response") or {}).get("kb_sources")
        or []
    ):
        s = str(src)
        if s and s not in citations:
            citations.append(s)
    return citations


def _extract_sql(
    final_response: dict[str, Any], shared_context: dict[str, Any]
) -> Optional[str]:
    if final_response.get("sanitized_sql"):
        return str(final_response["sanitized_sql"])
    db_resp = shared_context.get("db_response")
    if isinstance(db_resp, dict) and db_resp.get("sanitized_sql"):
        return str(db_resp["sanitized_sql"])
    return None


@router.post("/chat", response_model=AgentChatResponse)
async def agent_chat(
    payload: AgentChatRequest,
    current_user: Employee = Depends(require_approved_onboarding),
    db: AsyncSession = Depends(get_db),
) -> AgentChatResponse:
    """Execute a role- and tenant-scoped multi-agent workflow through LangGraph."""
    user_text = (payload.prompt or payload.message or payload.query or "").strip()
    if not user_text and not payload.sale_request:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail={
                "error_code": "EMPTY_PROMPT",
                "message": "Provide a non-empty prompt/message/query or sale_request.",
            },
        )

    shared_ctx: dict[str, Any] = dict(payload.context or {})
    shared_ctx["actor_id"] = current_user.id
    if payload.sale_request:
        shared_ctx["sale_request"] = dict(payload.sale_request)
    if payload.target_agent and payload.target_agent != "auto":
        shared_ctx["target_agent"] = payload.target_agent

    t0 = time.perf_counter()
    result = await run_orchestrator(
        user_input=user_text or "Process POS sale request",
        initiator_role=current_user.role.value,
        tenant_id=current_user.tenant_id,
        case_id=payload.case_id,
        shared_context=shared_ctx,
        db=db,
    )
    latency_ms = round((time.perf_counter() - t0) * 1000.0, 2)

    case_id = str(result["case_id"])
    traces = get_trace_logger().read_case_traces(case_id)
    tokens_in = sum(t.prompt_tokens for t in traces)
    tokens_out = sum(t.completion_tokens for t in traces)
    cost_usd = round(sum(t.cost_usd for t in traces), 6)

    final_resp = dict(result.get("final_response") or {})
    shared = dict(result.get("shared_context") or {})
    last_sale = shared.get("last_sale") or final_resp.get("sale") or {}
    raw_sale_id = last_sale.get("sale_id") if isinstance(last_sale, dict) else None
    sale_id = int(raw_sale_id) if raw_sale_id is not None else None
    answer_text = str(result.get("answer") or final_resp.get("answer") or "")
    serialized_msgs = [
        m.model_dump(mode="json") if hasattr(m, "model_dump") else dict(m)
        for m in (result.get("messages") or [])
    ]

    return AgentChatResponse(
        case_id=case_id,
        status=str(result.get("status") or "COMPLETED"),
        reply=answer_text,
        answer=answer_text,
        final_answer=answer_text,
        final_response=final_resp,
        routing_path=list(result.get("routing_path") or []),
        agents_involved=list(result.get("agents_involved") or []),
        messages=serialized_msgs,
        citations=_extract_citations(final_resp, shared),
        sanitized_sql=_extract_sql(final_resp, shared),
        evidence=list(result.get("evidence") or []),
        root_cause_code=final_resp.get("root_cause_code"),
        blocked=bool(final_resp.get("blocked", False)),
        requires_approval=bool(result.get("requires_human", False)),
        pending_approval_id=result.get("pending_approval_id"),
        dry_run_diff=result.get("dry_run_diff"),
        fallback_used=bool(result.get("fallback_used", False)),
        active_key_slot=str(result.get("active_key_slot") or "none"),
        llm_provider=str(result.get("llm_provider") or "rule_fallback"),
        llm_model=str(result.get("llm_model") or "deterministic-rules"),
        failover_attempts=list(result.get("failover_attempts") or []),
        latency_ms=latency_ms,
        tokens_in=tokens_in,
        tokens_out=tokens_out,
        cost_usd=cost_usd,
        sale_id=sale_id,
    )


@router.post("/resume", response_model=AgentResumeResponse)
async def agent_resume(
    payload: AgentResumeRequest,
    _onboarding: Employee = Depends(require_approved_onboarding),
    current_user: Employee = Depends(
        require_roles(
            EmployeeRole.PURCHASING_OFFICER,
            EmployeeRole.MANAGER,
            EmployeeRole.ADMIN,
        )
    ),
    db: AsyncSession = Depends(get_db),
) -> AgentResumeResponse:
    """Resume a paused PENDING_HUMAN multi-agent case after authorized review."""
    decision_str = (
        payload.decision.value
        if isinstance(payload.decision, ApprovalStatus)
        else str(payload.decision).strip().upper()
    )
    try:
        resumed = await resume_orchestrator(
            case_id=payload.case_id,
            approval_id=payload.approval_id,
            decision=decision_str,
            reviewer_role=current_user.role.value,
            reviewer_id=current_user.id,
            decision_note=payload.decision_note,
            db=db,
            tenant_id=current_user.tenant_id,
        )
    except UnauthorizedActionError as exc:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={
                "error_code": "PERMISSION_DENIED",
                "rbac_code": "RBAC_ROLE_VIOLATION",
                "message": str(exc),
            },
        ) from exc
    except ActionValidationError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={"error_code": "INVALID_RESUME_REQUEST", "message": str(exc)},
        ) from exc

    return AgentResumeResponse(
        case_id=str(resumed["case_id"]),
        approval_id=payload.approval_id,
        status=str(resumed.get("status") or "COMPLETED"),
        decision=decision_str,
        answer=str(resumed.get("answer") or ""),
        execution_result=resumed.get("execution_result"),
        final_response=dict(resumed.get("final_response") or {}),
    )


@router.get("/traces")
async def get_agent_traces(
    case_id: Optional[str] = Query(default=None),
    sender: Optional[str] = Query(default=None),
    intent: Optional[str] = Query(default=None),
    fallback_only: bool = Query(default=False),
    limit: int = Query(default=100, ge=1, le=1000),
    current_user: Employee = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[dict[str, Any]]:
    """Return tenant-scoped structured execution traces from `TRACE_LOG_PATH`."""
    trace_path = get_settings().TRACE_LOG_PATH
    logger = TraceLogger(path=trace_path)
    entries = logger.read_case_traces(case_id=case_id)
    if not entries:
        return []

    # Strictly scope traces to the authenticated user's tenant via persisted AgentCase records.
    case_rows = (
        await db.execute(select(AgentCase.case_id, AgentCase.tenant_id))
    ).all()
    case_tenant_map = {str(cid): str(tid) for cid, tid in case_rows}

    filtered: list[dict[str, Any]] = []
    for entry in reversed(entries):
        entry_tenant = case_tenant_map.get(entry.case_id)
        if entry_tenant is not None:
            if entry_tenant != current_user.tenant_id:
                continue
        else:
            payload_tenant = (entry.payload_summary or {}).get("tenant_id")
            if payload_tenant and str(payload_tenant) != current_user.tenant_id:
                continue
            if not payload_tenant and current_user.tenant_id != get_settings().DEFAULT_TENANT_ID:
                continue

        if sender and entry.sender != sender:
            continue
        if intent and entry.intent != intent:
            continue
        if fallback_only and not entry.fallback_used:
            continue

        filtered.append(entry.model_dump(mode="json"))
        if len(filtered) >= limit:
            break

    return filtered
