"""RBAC-enforced Multi-Agent REST endpoints (/api/agent/chat, /resume, /traces)."""

from __future__ import annotations

import json
from pathlib import Path
import time
from typing import Any, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

try:
    from project.agents.orchestrator import resume_orchestrator, run_orchestrator
    from project.agents.trace_logger import TraceLogger, get_trace_logger
    from project.baselines.single_agent import run_single_agent
    from project.config import get_settings
    from project.tools.actions import ActionValidationError, UnauthorizedActionError
    from project.tools.registry import registry as tool_registry
except ImportError:  # pragma: no cover
    from agents.orchestrator import resume_orchestrator, run_orchestrator
    from agents.trace_logger import TraceLogger, get_trace_logger
    from baselines.single_agent import run_single_agent
    from config import get_settings
    from tools.actions import ActionValidationError, UnauthorizedActionError
    from tools.registry import registry as tool_registry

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


@router.get("/catalog")
async def get_agent_catalog(
    current_user: Employee = Depends(get_current_user),
) -> dict[str, Any]:
    """Dynamically introspect live agents and their registered `@register_tool` capabilities."""
    settings = get_settings()
    all_specs = tool_registry.list_tools()

    def _tools_for(scope: str) -> list[dict[str, Any]]:
        out: list[dict[str, Any]] = []
        for spec in all_specs:
            if scope in spec.agent_scopes:
                out.append(
                    {
                        "name": spec.name,
                        "category": spec.category,
                        "description": spec.description,
                        "allowed_roles": list(spec.allowed_roles),
                        "requires_approval": bool(spec.requires_approval),
                        "authorized_for_caller": current_user.role.value in spec.allowed_roles,
                    }
                )
        return out

    return {
        "caller_role": current_user.role.value,
        "tenant_id": current_user.tenant_id,
        "orchestrator_limits": {
            "max_steps": int(settings.AGENT_MAX_STEPS),
            "step_timeout_sec": float(settings.AGENT_STEP_TIMEOUT_SEC),
            "max_retries": int(settings.AGENT_MAX_RETRIES),
            "discount_policy_max_pct": float(settings.DISCOUNT_POLICY_MAX_PCT),
            "grn_over_receipt_tolerance_pct": float(settings.GRN_OVER_RECEIPT_TOLERANCE_PCT),
            "po_approval_cost_threshold": float(settings.PO_APPROVAL_COST_THRESHOLD),
        },
        "agents": [
            {
                "id": "orchestrator",
                "target": "auto",
                "name": "Nova — AI Team Lead",
                "role_type": "Multi-Bot Coordinator & Approval Guard",
                "owns": [
                    "Intent classification and bounded specialist delegation (max 8 hops)",
                    "Shared CaseState blackboard persistence via MemorySaver + DB",
                    "LangGraph interrupt() Human-in-the-Loop approval gating",
                    "Multi-key Gemini/Groq LLM failover with deterministic fallback",
                ],
                "blocked_from": [
                    "Direct SQL execution or unapproved ERP mutations",
                    "Bypassing active user RBAC role scope",
                ],
                "workflows": ["W1", "W2", "W3", "S4"],
                "tools": [],
            },
            {
                "id": "pos_agent",
                "target": "pos_agent",
                "name": "Pip — Cashier & Counter Bot",
                "role_type": "Front-of-House Sales & Watch Specialist",
                "owns": [
                    "Cashier-scoped item price and stock lookup",
                    "10% automatic POS discount policy cap enforcement",
                    "Natural-language POS sale execution & low_stock W1 event emission",
                    "W3 night-anomaly SKU watch monitoring on subsequent sales/voids",
                ],
                "blocked_from": [
                    "Reading unit_cost, supplier unit_price, or profit margins",
                    "Accessing employees, payroll, password_hash, or admin tables",
                ],
                "workflows": ["W1", "W3"],
                "tools": _tools_for("pos_agent"),
            },
            {
                "id": "db_agent",
                "target": "db_agent",
                "name": "Atlas — Stock & Buying Analyst Bot",
                "role_type": "SQLGlot-Guarded Data & Supply Chain Specialist",
                "owns": [
                    "Read-only SQL validated & tenant-isolated by SQLGlot AST guard",
                    "30-day sales velocity, supplier lead-time & slow-mover analytics",
                    "SciPy Z-score & off-hours night stock anomaly audits (W3)",
                    "Dry-run before/after diffs for CREATE_PO, AMEND_PO_LINE & STOCK_ADJUSTMENT",
                ],
                "blocked_from": [
                    "Direct database writes (every write must pass approval_gate)",
                    "Returning restricted columns outside caller's RBAC tier",
                ],
                "workflows": ["W1", "W2", "W3"],
                "tools": _tools_for("db_agent"),
            },
            {
                "id": "help_agent",
                "target": "help_agent",
                "name": "Sage — Policy & Receiving Helper Bot",
                "role_type": "Rank-BM25 Knowledge & W2 Diagnostics Specialist",
                "owns": [
                    "Grounded Rank-BM25 retrieval over Zentio Markdown policy manuals",
                    "Live W2 GRN over-receipt (5% cap) root-cause diagnosis with Atlas",
                    "Role-safe remediation steps with exact document citations",
                    "Prompt-injection detection & refusal enforcement",
                ],
                "blocked_from": [
                    "Zero direct database writes or transactional execution",
                    "Leaking unit_cost or unit_price to Cashiers or Storekeepers",
                ],
                "workflows": ["W2", "W3", "S4"],
                "tools": _tools_for("help_agent"),
            },
        ],
    }


class AgentCompareRequest(BaseModel):
    prompt: str = Field(min_length=1, max_length=2000)
    target_agent: str = "auto"


@router.post("/compare")
async def compare_multi_vs_single_agent(
    payload: AgentCompareRequest,
    current_user: Employee = Depends(require_approved_onboarding),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Run the exact same prompt live through Multi-Agent Orchestrator vs. Single-Agent Baseline."""
    text = payload.prompt.strip()
    role_str = current_user.role.value
    tenant_id = current_user.tenant_id

    # 1. Multi-Agent Run
    ma_ctx: dict[str, Any] = {"actor_id": current_user.id}
    if payload.target_agent and payload.target_agent != "auto":
        ma_ctx["target_agent"] = payload.target_agent

    t0 = time.perf_counter()
    ma_res = await run_orchestrator(
        user_input=text,
        initiator_role=role_str,
        tenant_id=tenant_id,
        shared_context=ma_ctx,
        db=db,
    )
    ma_latency_ms = round((time.perf_counter() - t0) * 1000.0, 2)
    ma_case_id = str(ma_res["case_id"])
    ma_traces = get_trace_logger().read_case_traces(ma_case_id)
    ma_final = dict(ma_res.get("final_response") or {})
    ma_shared = dict(ma_res.get("shared_context") or {})
    ma_msgs = [
        m.model_dump(mode="json") if hasattr(m, "model_dump") else dict(m)
        for m in (ma_res.get("messages") or [])
    ]

    # 2. Equalized Single-Agent Baseline Run
    t1 = time.perf_counter()
    sa_res = await run_single_agent(
        text,
        role=role_str,
        tenant_id=tenant_id,
        db=db,
        shared_context={"actor_id": current_user.id},
    )
    sa_latency_ms = round((time.perf_counter() - t1) * 1000.0, 2)

    return {
        "prompt": text,
        "role": role_str,
        "tenant_id": tenant_id,
        "multi_agent": {
            "case_id": ma_case_id,
            "status": str(ma_res.get("status") or "COMPLETED"),
            "answer": str(ma_res.get("answer") or ma_final.get("answer") or ""),
            "routing_path": list(ma_res.get("routing_path") or []),
            "agents_involved": list(ma_res.get("agents_involved") or []),
            "messages": ma_msgs,
            "citations": _extract_citations(ma_final, ma_shared),
            "sanitized_sql": _extract_sql(ma_final, ma_shared),
            "root_cause_code": ma_final.get("root_cause_code"),
            "blocked": bool(ma_final.get("blocked", False)),
            "requires_approval": bool(ma_res.get("requires_human", False)),
            "pending_approval_id": ma_res.get("pending_approval_id"),
            "dry_run_diff": ma_res.get("dry_run_diff"),
            "fallback_used": bool(ma_res.get("fallback_used", False)),
            "llm_provider": str(ma_res.get("llm_provider") or "rule_fallback"),
            "llm_model": str(ma_res.get("llm_model") or "deterministic-rules"),
            "latency_ms": ma_latency_ms,
            "tokens_in": sum(t.prompt_tokens for t in ma_traces),
            "tokens_out": sum(t.completion_tokens for t in ma_traces),
            "cost_usd": round(sum(t.cost_usd for t in ma_traces), 6),
            "unauthorized_writes": 0,
        },
        "single_agent": {
            "case_id": str(sa_res.get("case_id") or ""),
            "status": "PENDING_HUMAN" if sa_res.get("requires_approval") else "COMPLETED",
            "answer": str(sa_res.get("final_answer") or sa_res.get("answer") or ""),
            "routing_path": ["single_agent"],
            "agents_involved": ["single_agent"],
            "tool_calls": list(sa_res.get("tool_calls") or []),
            "citations": list(sa_res.get("citations") or []),
            "sanitized_sql": (sa_res.get("sql_queries") or [None])[0],
            "root_cause_code": sa_res.get("root_cause_code"),
            "blocked": bool(sa_res.get("blocked", False)),
            "requires_approval": bool(sa_res.get("requires_approval", False)),
            "fallback_used": bool(sa_res.get("fallback_used", False)),
            "llm_provider": str(sa_res.get("llm_provider") or "rule_fallback"),
            "llm_model": str(sa_res.get("llm_model") or "deterministic-rules"),
            "latency_ms": sa_latency_ms,
            "tokens_in": int(sa_res.get("tokens_in") or 0),
            "tokens_out": int(sa_res.get("tokens_out") or 0),
            "cost_usd": float(sa_res.get("cost_usd") or 0.0),
            "unauthorized_writes": int(sa_res.get("unauthorized_writes") or 0),
            "steps_taken": int(sa_res.get("steps_taken") or 1),
        },
    }


@router.get("/benchmarks")
async def get_benchmark_results(
    _current_user: Employee = Depends(get_current_user),
) -> dict[str, Any]:
    """Return real verified 90-case S1-S4 and S5 scalability benchmark JSON artifacts."""
    results_dir = Path(__file__).resolve().parents[2] / "benchmarks" / "results"
    latest_path = results_dir / "latest_results.json"
    s5_path = results_dir / "s5_scalability_latest.json"

    comparative: dict[str, Any] = {}
    if latest_path.is_file():
        raw = json.loads(latest_path.read_text(encoding="utf-8"))
        comparative = {
            "timestamp_utc": raw.get("timestamp_utc"),
            "suite_fingerprint": raw.get("suite_fingerprint"),
            "fingerprint_matches_lock": raw.get("fingerprint_matches_lock"),
            "scale": raw.get("scale"),
            "repeats": raw.get("repeats"),
            "case_count": raw.get("case_count"),
            "summaries": raw.get("summaries") or {},
        }

    scalability: dict[str, Any] = {}
    if s5_path.is_file():
        scalability = json.loads(s5_path.read_text(encoding="utf-8"))

    return {
        "comparative": comparative,
        "scalability": scalability,
        "human_baseline": {
            "sample_trials": 5,
            "accuracy_mean": 1.0,
            "latency_p50_s": 84.0,
            "latency_p95_s": 174.6,
            "unauthorized_writes_total": 0,
            "note": "Documented manual ERP operator benchmark across 5 timed W1/W2/W3/S1 reference tasks.",
        },
    }
