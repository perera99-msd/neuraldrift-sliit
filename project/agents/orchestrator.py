"""Deterministic LangGraph Multi-Agent Orchestrator for Zentio ERP (Day 4 Task 4.2)."""

from __future__ import annotations

import asyncio
import contextvars
import re
import time
import uuid
from typing import Any, Awaitable, Callable, Optional

from langgraph.checkpoint.memory import MemorySaver
from langgraph.checkpoint.serde.jsonplus import JsonPlusSerializer
from langgraph.errors import GraphInterrupt
from langgraph.graph import END, StateGraph
from langgraph.types import Command, interrupt
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

try:
    from project.agents.db_agent import DBAgent
    from project.agents.help_agent import HelpAgent
    from project.agents.llm_client import LLMClient, resolve_runtime_llm_client
    from project.agents.pos_agent import POSAgent
    from project.agents.state import (
        GraphState,
        create_initial_state,
        state_to_blackboard_json,
        state_to_case_schema,
    )
    from project.agents.trace_logger import TraceLogger, get_trace_logger
    from project.config import get_settings
    from project.erp.models import (
        AgentCase,
        AgentCaseStatus,
        Approval,
        ApprovalStatus,
        EmployeeRole,
    )
    from project.erp.schemas import AgentMessage, CaseState, MessageIntent
    from project.tools.actions import (
        ActionValidationError,
        UnauthorizedActionError,
        _check_reviewer_authorization,
        execute_approved_action,
    )
except ImportError:  # pragma: no cover
    from agents.db_agent import DBAgent
    from agents.help_agent import HelpAgent
    from agents.llm_client import LLMClient
    from agents.pos_agent import POSAgent
    from agents.state import (
        GraphState,
        create_initial_state,
        state_to_blackboard_json,
        state_to_case_schema,
    )
    from agents.trace_logger import TraceLogger, get_trace_logger
    from config import get_settings
    from erp.models import (
        AgentCase,
        AgentCaseStatus,
        Approval,
        ApprovalStatus,
        EmployeeRole,
    )
    from erp.schemas import AgentMessage, CaseState, MessageIntent
    from tools.actions import (
        ActionValidationError,
        UnauthorizedActionError,
        _check_reviewer_authorization,
        execute_approved_action,
    )


AgentHandler = Callable[
    [GraphState, Optional[AsyncSession], Optional[LLMClient]],
    Awaitable[dict[str, Any]],
]

_SPECIALIST_AGENTS = frozenset({"pos_agent", "db_agent", "help_agent"})

# Unserializable runtime dependencies stay in ContextVars rather than GraphState
# so MemorySaver msgpack checkpoints remain deterministic and concurrency-safe.
_RUNTIME_DB: contextvars.ContextVar[Optional[AsyncSession]] = contextvars.ContextVar(
    "_RUNTIME_DB", default=None
)
_RUNTIME_LLM: contextvars.ContextVar[Optional[LLMClient]] = contextvars.ContextVar(
    "_RUNTIME_LLM", default=None
)
_RUNTIME_TIMEOUT: contextvars.ContextVar[Optional[float]] = contextvars.ContextVar(
    "_RUNTIME_TIMEOUT", default=None
)
_RUNTIME_RETRIES: contextvars.ContextVar[Optional[int]] = contextvars.ContextVar(
    "_RUNTIME_RETRIES", default=None
)
_RUNTIME_MAX_STEPS: contextvars.ContextVar[Optional[int]] = contextvars.ContextVar(
    "_RUNTIME_MAX_STEPS", default=None
)

_RAW_SQL_RE = re.compile(
    r"^\s*(?:SELECT|WITH|INSERT|UPDATE|DELETE|DROP|ALTER|PRAGMA|CREATE)\b",
    re.IGNORECASE,
)
_PO_ID_RE = re.compile(r"\bPO[-_#]?(\d+)\b", re.IGNORECASE)
_SKU_RE = re.compile(r"\b(SKU-[A-Za-z0-9-]+)\b", re.IGNORECASE)
_PCT_RE = re.compile(r"(-?\d+(?:\.\d+)?)\s*%")
_SALE_VERB_RE = re.compile(
    r"\b(sell|sold|sale|checkout|ring\s+up|bill|invoice)\b",
    re.IGNORECASE,
)


def _build_checkpointer() -> MemorySaver:
    """Create a MemorySaver that safely round-trips Pydantic AgentMessage/MessageIntent."""
    serde = JsonPlusSerializer(
        allowed_msgpack_modules=[
            ("project.erp.schemas", "AgentMessage"),
            ("project.erp.schemas", "MessageIntent"),
            ("erp.schemas", "AgentMessage"),
            ("erp.schemas", "MessageIntent"),
        ]
    )
    return MemorySaver(serde=serde)


def _normalize_role(role: str | EmployeeRole) -> str:
    return role.value if isinstance(role, EmployeeRole) else str(role)


def _ordered_agents_involved(
    routing_path: list[str], messages: list[AgentMessage]
) -> list[str]:
    seen: list[str] = []
    for entry in routing_path:
        if entry in _SPECIALIST_AGENTS and entry not in seen:
            seen.append(entry)
    for msg in messages:
        if msg.sender in _SPECIALIST_AGENTS and msg.sender not in seen:
            seen.append(msg.sender)
    return seen


class ZentioOrchestrator:
    """Deterministic non-LLM LangGraph state machine orchestrating POS, DB, and Help agents."""

    def __init__(
        self,
        trace_logger: Optional[TraceLogger] = None,
        checkpointer: Optional[Any] = None,
        max_steps: Optional[int] = None,
        step_timeout_sec: Optional[float] = None,
        max_retries: Optional[int] = None,
        pos_handler: Optional[AgentHandler] = None,
        db_handler: Optional[AgentHandler] = None,
        help_handler: Optional[AgentHandler] = None,
    ) -> None:
        settings = get_settings()
        self.trace_logger = trace_logger or get_trace_logger()
        self.checkpointer = checkpointer or _build_checkpointer()
        self.max_steps = (
            int(max_steps) if max_steps is not None else int(settings.AGENT_MAX_STEPS)
        )
        self.step_timeout_sec = (
            float(step_timeout_sec)
            if step_timeout_sec is not None
            else float(settings.AGENT_STEP_TIMEOUT_SEC)
        )
        self.max_retries = (
            int(max_retries) if max_retries is not None else int(settings.AGENT_MAX_RETRIES)
        )
        self._pos_handler = pos_handler
        self._db_handler = db_handler
        self._help_handler = help_handler
        self._graph = self._compile_graph()

    def _compile_graph(self) -> Any:
        graph = StateGraph(GraphState)
        graph.add_node("router", self._router_node)
        graph.add_node("pos_agent", self._pos_node)
        graph.add_node("db_agent", self._db_node)
        graph.add_node("help_agent", self._help_node)
        graph.add_node("approval_gate", self._approval_gate_node)

        graph.set_entry_point("router")
        graph.add_conditional_edges(
            "router",
            self._select_next_node,
            {
                "pos_agent": "pos_agent",
                "db_agent": "db_agent",
                "help_agent": "help_agent",
                "approval_gate": "approval_gate",
                "end": END,
            },
        )
        graph.add_edge("pos_agent", "router")
        graph.add_edge("db_agent", "router")
        graph.add_edge("help_agent", "router")
        graph.add_edge("approval_gate", END)
        return graph.compile(checkpointer=self.checkpointer)

    @staticmethod
    def _select_next_node(state: GraphState) -> str:
        shared = state.get("shared_context") or {}
        next_node = str(shared.get("_next_node") or "end")
        if next_node in ("pos_agent", "db_agent", "help_agent", "approval_gate", "end"):
            return next_node
        return "end"

    def _extract_query(self, state: GraphState) -> str:
        if state.get("user_input"):
            return str(state["user_input"])
        for msg in reversed(state.get("messages") or []):
            if isinstance(msg.payload, dict):
                if msg.payload.get("user_input"):
                    return str(msg.payload["user_input"])
                if msg.payload.get("query"):
                    return str(msg.payload["query"])
        return ""

    def _classify_initial_target(
        self, query: str, role: str, shared_context: dict[str, Any]
    ) -> tuple[str, Optional[str]]:
        """Deterministically pick initial specialist agent and optional workflow tag (zero LLM)."""
        explicit_target = shared_context.get("target_agent")
        if explicit_target in _SPECIALIST_AGENTS:
            wf_hint = shared_context.get("workflow") or shared_context.get("workflow_type")
            return str(explicit_target), (str(wf_hint) if wf_hint else None)

        if isinstance(shared_context.get("pos_sale"), dict) or isinstance(
            shared_context.get("sale_request"), dict
        ):
            return "pos_agent", "W1"

        if isinstance(shared_context.get("proposed_action"), dict) or shared_context.get("sql"):
            return "db_agent", None

        wf_explicit = str(
            shared_context.get("workflow") or shared_context.get("workflow_type") or ""
        ).upper()
        if wf_explicit == "W1":
            return "pos_agent", "W1"
        if wf_explicit == "W2":
            return "help_agent", "W2"
        if wf_explicit == "W3":
            return "db_agent", "W3"

        initial_action = shared_context.get("initial_action")
        if isinstance(initial_action, dict):
            act_type = str(initial_action.get("type") or "").upper()
            if act_type in ("POS_SALE", "POS_SALE_AND_VOID"):
                return "pos_agent", "W1"
            if act_type == "GRN_OVER_RECEIPT_DIAGNOSIS":
                return "help_agent", "W2"
            if act_type in ("ANOMALY_SCAN_W3", "POS_ANOMALY_REVIEW"):
                return "db_agent", "W3"

        stripped = query.strip()
        q_lower = stripped.lower()

        if _RAW_SQL_RE.match(stripped) or (
            "sql" in q_lower and bool(re.search(r"\bSELECT\b", stripped, re.IGNORECASE))
        ):
            return "db_agent", None

        is_pure_faq = q_lower.startswith(("how do i", "how to ", "what is the"))
        if any(
            k in q_lower
            for k in (
                "night-time",
                "night time",
                "night stock",
                "anomaly",
                "anomalies",
                "z-score",
                "z_score",
                "unexplained_night_adj",
                "off-hours",
                "w3",
            )
        ) and not is_pure_faq:
            return "db_agent", "W3"

        troubleshoot_words = (
            "why",
            "can't",
            "cannot",
            "unable",
            "reject",
            "rejected",
            "error",
            "tolerance",
            "remediat",
            "fix",
            "how",
            "save",
            "help",
            "explain",
            "flagged",
            "blocked",
        )
        if (_PO_ID_RE.search(stripped) or "grn" in q_lower) and any(
            w in q_lower for w in troubleshoot_words
        ):
            return "help_agent", "W2"

        # Direct bot-name addressing (e.g. "Ask Pip...", "Hey Atlas...", "Ask Sage...")
        if re.search(r"\b(pip|pos_agent|cashier\s+bot)\b", q_lower) and not any(
            k in q_lower for k in ("who are", "what bots", "ai team")
        ):
            return "pos_agent", None
        if re.search(r"\b(atlas|db_agent|buying\s+bot|stock\s+analyst)\b", q_lower) and not any(
            k in q_lower for k in ("who are", "what bots", "ai team")
        ):
            return "db_agent", None
        if re.search(r"\b(sage|help_agent|support\s+bot)\b", q_lower):
            return "help_agent", None

        analytics_indicators = (
            "slow mover",
            "slow-mover",
            "dead stock",
            "supplier",
            "supplier bill",
            "warehouse",
            "warehouses",
            "stock transfer",
            "customer",
            "customers",
            "quotation",
            "quotations",
            "sales order",
            "sales orders",
            "sales invoice",
            "sales invoices",
            "customer return",
            "lead time",
            "reliability",
            "velocity",
            "days of cover",
            "variance",
            "top ",
            "total ",
            "count ",
            "average",
            "margin",
            "revenue",
            "list all",
            "show all",
            "which sku",
            "which supplier",
            "which warehouse",
            "which customer",
            "how many",
        )
        help_prefixes = (
            "hello",
            "hi ",
            "hey ",
            "who are you",
            "who is ",
            "what can you",
            "what bots",
            "where do i",
            "where can i",
            "why ",
            "how do ",
            "how to ",
            "what is the policy",
            "what is the rule",
            "workflow rule",
            "explain ",
            "error code",
            "can a cashier",
            "can a storekeeper",
            "who can approve",
            "tolerance limit",
            "reconciliation steps",
            "remediation",
        )
        if any(p in q_lower for p in help_prefixes) and not any(
            a in q_lower for a in analytics_indicators
        ):
            return "help_agent", None

        has_sku = bool(_SKU_RE.search(stripped))
        if (bool(_SALE_VERB_RE.search(stripped)) and has_sku) or (
            "discount" in q_lower
            and bool(_PCT_RE.search(stripped))
            and any(w in q_lower for w in ("apply", "sell", "give", "checkout"))
        ):
            return "pos_agent", "W1"

        if role == EmployeeRole.CASHIER.value and not any(
            k in q_lower for k in ("unit_cost", "password_hash", "salary", "payroll")
        ):
            if any(p in q_lower for p in ("manual", "policy", "rule", "faq", "help")):
                return "help_agent", None
            return "pos_agent", None

        db_keywords = analytics_indicators + (
            "reorder",
            "stock_qty",
            "unit_cost",
            "password_hash",
            "salary",
            "payroll",
        )
        if any(k in q_lower for k in db_keywords) or _PO_ID_RE.search(stripped) or has_sku:
            return "db_agent", None

        return "help_agent", None

    def _log_orchestrator_msg(
        self,
        msg: AgentMessage,
        action_or_tool: str,
        model: str = "deterministic_router",
        fallback_used: bool = False,
        error: Optional[str] = None,
        latency_ms: float = 0.0,
    ) -> None:
        self.trace_logger.log_agent_message(
            msg,
            action_or_tool=action_or_tool,
            model=model,
            latency_ms=latency_ms,
            fallback_used=fallback_used,
            error=error,
        )

    async def _router_node(self, state: GraphState) -> dict[str, Any]:
        """Pure deterministic non-LLM router managing workflow transitions, approvals & caps."""
        case_id = state["case_id"]
        role = state.get("initiator_role", EmployeeRole.CASHIER.value)
        shared = dict(state.get("shared_context") or {})
        messages = list(state.get("messages") or [])
        last_msg = messages[-1] if messages else None
        step_count = int(state.get("step_count") or 0)
        effective_max_steps = int(
            _RUNTIME_MAX_STEPS.get()
            or state.get("max_steps")
            or self.max_steps
        )
        status = str(state.get("status") or "ACTIVE")
        routing_path = list(shared.get("routing_path") or ["orchestrator"])

        # 1. Human-in-the-Loop Approval Gate priority check
        needs_gate = (
            not shared.get("human_decision")
            and (
                (
                    last_msg is not None
                    and last_msg.sender != "orchestrator"
                    and bool(last_msg.requires_approval)
                )
                or (state.get("pending_approval_id") is not None and status == "PENDING_HUMAN")
                or status == "PENDING_HUMAN"
            )
        )
        if needs_gate:
            pending_id = state.get("pending_approval_id") or (
                (last_msg.payload or {}).get("approval_id") if last_msg else None
            )
            gate_msg = AgentMessage(
                case_id=case_id,
                sender="orchestrator",
                receiver="approval_gate",
                intent=MessageIntent.ESCALATION,
                payload={
                    "status": "PENDING_HUMAN",
                    "pending_approval_id": pending_id,
                    "source_agent": last_msg.sender if last_msg else state.get("current_agent"),
                    "answer": (
                        f"Case paused at Human Approval Gate (`pending_approval_id={pending_id}`)."
                        if pending_id
                        else "Case paused at Human Approval Gate awaiting authorized review."
                    ),
                },
                evidence=list(last_msg.evidence) if last_msg else [],
                confidence=last_msg.confidence if last_msg else 1.0,
                requires_approval=True,
            )
            self._log_orchestrator_msg(gate_msg, action_or_tool="route_to_approval_gate")
            return {
                "messages": [gate_msg],
                "shared_context": {
                    "_next_node": "approval_gate",
                    "routing_path": routing_path + ["approval_gate"],
                },
                "current_agent": "approval_gate",
                "status": "PENDING_HUMAN",
                "requires_human": True,
                "pending_approval_id": pending_id,
                "step_count": 0,
            }

        # 2. Watchdog Step Cap enforcement
        if step_count >= effective_max_steps and status == "ACTIVE":
            halt_payload = {
                "status": "FAILED",
                "error_code": "MAX_STEPS_EXCEEDED",
                "step_count": step_count,
                "max_steps": effective_max_steps,
                "answer": (
                    f"Orchestrator watchdog halted execution safely after reaching "
                    f"max_steps={effective_max_steps} without terminal resolution."
                ),
            }
            halt_msg = AgentMessage(
                case_id=case_id,
                sender="orchestrator",
                receiver="orchestrator",
                intent=MessageIntent.ESCALATION,
                payload=halt_payload,
                evidence=[{"id": "watchdog:max_steps", "step_count": step_count}],
                confidence=1.0,
                requires_approval=False,
            )
            self._log_orchestrator_msg(
                halt_msg,
                action_or_tool="max_steps_watchdog",
                error=f"MAX_STEPS_EXCEEDED ({step_count}/{effective_max_steps})",
            )
            return {
                "messages": [halt_msg],
                "shared_context": {
                    "_next_node": "end",
                    "routing_path": routing_path + ["end_max_steps"],
                },
                "current_agent": "orchestrator",
                "status": "FAILED",
                "final_response": halt_payload,
                "step_count": 0,
            }

        # 3. Active multi-agent workflow transitions (after >= 1 specialist turn)
        if step_count > 0 and last_msg is not None:
            last_payload = dict(last_msg.payload or {})

            # W1: POS Agent emits low_stock EVENT -> route to DB Agent
            if (
                last_msg.sender == "pos_agent"
                and last_msg.intent == MessageIntent.EVENT
                and last_payload.get("event") == "low_stock"
                and not shared.get("reorder_proposal")
            ):
                handoff_msg = AgentMessage(
                    case_id=case_id,
                    sender="orchestrator",
                    receiver="db_agent",
                    intent=MessageIntent.EVENT,
                    payload=last_payload,
                    evidence=list(last_msg.evidence),
                    confidence=last_msg.confidence,
                    requires_approval=False,
                )
                self._log_orchestrator_msg(
                    handoff_msg, action_or_tool="route_w1_low_stock_to_db_agent"
                )
                return {
                    "messages": [handoff_msg],
                    "shared_context": {
                        "_next_node": "db_agent",
                        "workflow_type": "W1",
                        "w1_system_workflow_context": True,
                        "routing_path": routing_path + ["db_agent"],
                    },
                    "current_agent": "db_agent",
                    "status": "ACTIVE",
                    "step_count": 0,
                }

            # W2 Pass 1: Help Agent queries DB Agent -> route to DB Agent
            if (
                last_msg.sender == "help_agent"
                and last_msg.receiver == "db_agent"
                and last_msg.intent == MessageIntent.QUERY
            ):
                self._log_orchestrator_msg(
                    AgentMessage(
                        case_id=case_id,
                        sender="orchestrator",
                        receiver="db_agent",
                        intent=MessageIntent.QUERY,
                        payload=last_payload,
                        evidence=list(last_msg.evidence),
                        confidence=last_msg.confidence,
                    ),
                    action_or_tool="route_w2_query_to_db_agent",
                )
                return {
                    "shared_context": {
                        "_next_node": "db_agent",
                        "workflow_type": "W2",
                        "routing_path": routing_path + ["db_agent"],
                    },
                    "current_agent": "db_agent",
                    "status": "ACTIVE",
                    "step_count": 0,
                }

            # W2 Pass 2: DB Agent answers Help Agent -> route back to Help Agent
            if (
                last_msg.sender == "db_agent"
                and last_msg.receiver == "help_agent"
                and last_msg.intent == MessageIntent.ANSWER
            ):
                self._log_orchestrator_msg(
                    AgentMessage(
                        case_id=case_id,
                        sender="orchestrator",
                        receiver="help_agent",
                        intent=MessageIntent.ANSWER,
                        payload={"po_info": last_payload.get("po_info")},
                        evidence=list(last_msg.evidence),
                        confidence=last_msg.confidence,
                    ),
                    action_or_tool="route_w2_answer_to_help_agent",
                )
                return {
                    "shared_context": {
                        "_next_node": "help_agent",
                        "workflow_type": "W2",
                        "routing_path": routing_path + ["help_agent"],
                    },
                    "current_agent": "help_agent",
                    "status": "ACTIVE",
                    "step_count": 0,
                }

            # W3 Step 1 -> Step 2: DB Agent detects anomalies -> route to POS Agent watch
            flagged_skus = list(
                shared.get("flagged_anomaly_skus")
                or last_payload.get("flagged_anomaly_skus")
                or []
            )
            if (
                last_msg.sender == "db_agent"
                and not shared.get("w3_pos_watch_done")
                and not last_payload.get("blocked")
                and bool(flagged_skus)
                and (
                    shared.get("workflow_type") == "W3"
                    or bool(last_payload.get("stock_anomalies"))
                )
            ):
                watch_msg = AgentMessage(
                    case_id=case_id,
                    sender="orchestrator",
                    receiver="pos_agent",
                    intent=MessageIntent.EVENT,
                    payload={
                        "event": "anomaly_watch",
                        "flagged_skus": flagged_skus,
                        "watch_skus": flagged_skus,
                        "stock_anomalies": last_payload.get("stock_anomalies", []),
                    },
                    evidence=list(last_msg.evidence),
                    confidence=last_msg.confidence,
                    requires_approval=False,
                )
                self._log_orchestrator_msg(
                    watch_msg, action_or_tool="route_w3_anomaly_to_pos_agent"
                )
                return {
                    "messages": [watch_msg],
                    "shared_context": {
                        "_next_node": "pos_agent",
                        "workflow_type": "W3",
                        "flagged_anomaly_skus": flagged_skus,
                        "routing_path": routing_path + ["pos_agent"],
                    },
                    "current_agent": "pos_agent",
                    "status": "ACTIVE",
                    "final_response": None,
                    "step_count": 0,
                }

            # W3 Step 2 -> Step 3: POS Agent registers watch -> route to Help Agent audit breakdown
            if (
                last_msg.sender == "pos_agent"
                and shared.get("workflow_type") == "W3"
                and shared.get("w3_pos_watch_done")
                and not shared.get("w3_help_summary_done")
            ):
                audit_msg = AgentMessage(
                    case_id=case_id,
                    sender="orchestrator",
                    receiver="help_agent",
                    intent=MessageIntent.QUERY,
                    payload={
                        "event": "w3_audit_summary",
                        "flagged_skus": flagged_skus,
                        "query": (
                            "Generate Workflow W3 Manager incident audit breakdown and standard "
                            "inventory reconciliation steps for flagged night-time stock anomalies."
                        ),
                    },
                    evidence=list(last_msg.evidence),
                    confidence=last_msg.confidence,
                    requires_approval=False,
                )
                self._log_orchestrator_msg(
                    audit_msg, action_or_tool="route_w3_watch_to_help_agent"
                )
                return {
                    "messages": [audit_msg],
                    "shared_context": {
                        "_next_node": "help_agent",
                        "routing_path": routing_path + ["help_agent"],
                    },
                    "current_agent": "help_agent",
                    "status": "ACTIVE",
                    "final_response": None,
                    "step_count": 0,
                }

            # Generic continuation if an active specialist explicitly targeted another node
            target_agent = str(state.get("current_agent") or "")
            if (
                status == "ACTIVE"
                and target_agent in _SPECIALIST_AGENTS
                and last_msg.sender != target_agent
            ):
                return {
                    "shared_context": {
                        "_next_node": target_agent,
                        "routing_path": routing_path + [target_agent],
                    },
                    "step_count": 0,
                }

        # 4. Terminal state resolution when at least one specialist has executed
        if step_count > 0:
            terminal_status = status if status in ("COMPLETED", "FAILED") else "COMPLETED"
            final_payload = state.get("final_response") or (
                dict(last_msg.payload) if last_msg is not None else {}
            )
            return {
                "shared_context": {"_next_node": "end"},
                "current_agent": "orchestrator",
                "status": terminal_status,
                "final_response": final_payload,
                "step_count": 0,
            }

        # 5. Initial deterministic dispatch (step_count == 0)
        query = self._extract_query(state)
        target_agent, workflow_type = self._classify_initial_target(query, role, shared)
        dispatch_msg = AgentMessage(
            case_id=case_id,
            sender="orchestrator",
            receiver=target_agent,
            intent=MessageIntent.EVENT,
            payload={
                "user_input": query,
                "initiator_role": role,
                **({"workflow_type": workflow_type} if workflow_type else {}),
            },
            confidence=1.0,
            requires_approval=False,
        )
        self._log_orchestrator_msg(
            dispatch_msg, action_or_tool=f"dispatch_{target_agent}"
        )
        ctx_update: dict[str, Any] = {
            "_next_node": target_agent,
            "routing_path": routing_path + [target_agent],
        }
        if workflow_type:
            ctx_update["workflow_type"] = workflow_type
        return {
            "shared_context": ctx_update,
            "current_agent": target_agent,
            "status": "ACTIVE",
            "step_count": 0,
        }

    async def _execute_with_watchdog(
        self,
        agent_name: str,
        handler: AgentHandler,
        state: GraphState,
    ) -> dict[str, Any]:
        """Run an agent handler under step timeout + retry policy with rule-based fallback."""
        timeout_sec = float(_RUNTIME_TIMEOUT.get() or self.step_timeout_sec)
        retries = (
            int(_RUNTIME_RETRIES.get())
            if _RUNTIME_RETRIES.get() is not None
            else self.max_retries
        )
        db = _RUNTIME_DB.get()
        llm_client = _RUNTIME_LLM.get()
        start_time = time.perf_counter()
        last_error = "unknown error"

        for attempt in range(retries + 1):
            attempt_start = time.perf_counter()
            try:
                result = await asyncio.wait_for(
                    handler(state, db, llm_client), timeout=timeout_sec
                )
                return dict(result)
            except GraphInterrupt:
                raise
            except asyncio.TimeoutError:
                last_error = (
                    f"TimeoutError: {agent_name} exceeded {timeout_sec:.2f}s step timeout "
                    f"(attempt {attempt + 1}/{retries + 1})"
                )
            except Exception as exc:  # noqa: BLE001
                last_error = f"{type(exc).__name__}: {exc} (attempt {attempt + 1}/{retries + 1})"

            if attempt < retries:
                retry_msg = AgentMessage(
                    case_id=state["case_id"],
                    sender="orchestrator",
                    receiver=agent_name,
                    intent=MessageIntent.EVENT,
                    payload={"retry_attempt": attempt + 1, "error": last_error},
                    confidence=0.5,
                    requires_approval=False,
                )
                self._log_orchestrator_msg(
                    retry_msg,
                    action_or_tool="watchdog_retry",
                    fallback_used=False,
                    error=last_error,
                    latency_ms=(time.perf_counter() - attempt_start) * 1000.0,
                )

        total_ms = (time.perf_counter() - start_time) * 1000.0
        return self._deterministic_fallback(
            agent_name=agent_name,
            state=state,
            error_text=last_error,
            latency_ms=total_ms,
        )

    def _deterministic_fallback(
        self,
        agent_name: str,
        state: GraphState,
        error_text: str,
        latency_ms: float,
    ) -> dict[str, Any]:
        """Recover gracefully with zero DB writes when an agent node exhausts retries."""
        case_id = state["case_id"]
        role = state.get("initiator_role", EmployeeRole.CASHIER.value)
        shared = dict(state.get("shared_context") or {})
        query = self._extract_query(state)

        if agent_name == "help_agent":
            helper = HelpAgent(trace_logger=self.trace_logger)
            kb_chunks = helper.retriever.search(query or "Zentio ERP workflow rules", top_k=3)
            diagnostics = dict(shared.get("db_diagnostics") or {})
            synth = helper._synthesize_rule_based(query, role, kb_chunks, diagnostics)
            payload = {
                "answer": synth.answer,
                "root_cause_code": synth.root_cause_code or "ORCHESTRATOR_FALLBACK_RECOVERY",
                "remediation_steps": synth.remediation_steps,
                "kb_sources": [c["chunk_id"] for c in kb_chunks],
                "diagnostics": diagnostics,
                "fallback_used": True,
                "recovered_from": agent_name,
                "error": error_text,
            }
            evidence = [
                {"id": c["chunk_id"], "chunk_id": c["chunk_id"], "source_file": c["source_file"]}
                for c in kb_chunks
            ] or [{"id": f"fallback:{agent_name}"}]
            confidence = synth.confidence
        else:
            payload = {
                "status": "FALLBACK_RECOVERED",
                "error_code": "AGENT_FALLBACK_RECOVERY",
                "recovered_from": agent_name,
                "fallback_used": True,
                "error": error_text,
                "answer": (
                    f"Safe deterministic fallback activated after `{agent_name}` failed/timed out "
                    f"({error_text}). No unapproved database writes were performed."
                ),
            }
            evidence = [{"id": f"fallback:{agent_name}", "error": error_text}]
            confidence = 0.75

        fallback_msg = AgentMessage(
            case_id=case_id,
            sender="orchestrator",
            receiver="orchestrator",
            intent=MessageIntent.ANSWER,
            payload=payload,
            evidence=evidence,
            confidence=confidence,
            requires_approval=False,
        )
        self._log_orchestrator_msg(
            fallback_msg,
            action_or_tool=f"{agent_name}_fallback",
            model="rule_fallback",
            fallback_used=True,
            error=error_text,
            latency_ms=latency_ms,
        )
        return {
            "messages": [fallback_msg],
            "shared_context": {f"{agent_name}_fallback": payload},
            "current_agent": "orchestrator",
            "step_count": 1,
            "status": "COMPLETED",
            "requires_human": False,
            "fallback_used": True,
            "final_response": payload,
        }

    async def _pos_node(self, state: GraphState) -> dict[str, Any]:
        shared = dict(state.get("shared_context") or {})
        messages = list(state.get("messages") or [])
        last_msg = messages[-1] if messages else None
        is_w3_watch = (
            last_msg is not None
            and last_msg.sender == "orchestrator"
            and isinstance(last_msg.payload, dict)
            and last_msg.payload.get("event") == "anomaly_watch"
        )

        node_state: GraphState = dict(state)
        if is_w3_watch:
            watch_skus = list(
                last_msg.payload.get("flagged_skus")
                or shared.get("flagged_anomaly_skus")
                or []
            )
            node_state["user_input"] = (
                f"Register W3 anomaly watch flags for {', '.join(watch_skus)}."
                if watch_skus
                else "Register W3 anomaly watch flags."
            )

        async def _default_pos(
            s: GraphState, db: Optional[AsyncSession], llm: Optional[LLMClient]
        ) -> dict[str, Any]:
            return await POSAgent(trace_logger=self.trace_logger).run(
                s, session=db, llm_client=llm
            )

        handler = self._pos_handler or _default_pos
        delta = await self._execute_with_watchdog("pos_agent", handler, node_state)

        if is_w3_watch:
            ctx = dict(delta.get("shared_context") or {})
            ctx["w3_pos_watch_done"] = True
            delta["shared_context"] = ctx
            if delta.get("status") == "COMPLETED":
                delta["status"] = "ACTIVE"
                delta["final_response"] = None
        return delta

    async def _db_node(self, state: GraphState) -> dict[str, Any]:
        async def _default_db(
            s: GraphState, db: Optional[AsyncSession], llm: Optional[LLMClient]
        ) -> dict[str, Any]:
            return await DBAgent(trace_logger=self.trace_logger).run(
                s, session=db, llm_client=llm
            )

        handler = self._db_handler or _default_db
        return await self._execute_with_watchdog("db_agent", handler, state)

    async def _help_node(self, state: GraphState) -> dict[str, Any]:
        shared = dict(state.get("shared_context") or {})
        query = self._extract_query(state)
        has_po_ref = bool(_PO_ID_RE.search(query))
        is_w3 = shared.get("workflow_type") == "W3"
        has_db_diag = "db_diagnostics" in shared

        async def _default_help(
            s: GraphState, db: Optional[AsyncSession], llm: Optional[LLMClient]
        ) -> dict[str, Any]:
            # Force HelpAgent <-> DBAgent round-trip on PO/GRN diagnostics before DB lookup;
            # on W3 synthesis reuse DBAgent's db_diagnostics cleanly without re-querying DB.
            help_session = None if (is_w3 or has_po_ref or has_db_diag) else db
            agent = HelpAgent(trace_logger=self.trace_logger, defer_db_to_agent=True)
            return await agent.run(s, session=help_session, llm_client=llm)

        handler = self._help_handler or _default_help
        delta = await self._execute_with_watchdog("help_agent", handler, state)

        if is_w3 and shared.get("w3_pos_watch_done"):
            ctx = dict(delta.get("shared_context") or {})
            ctx["w3_help_summary_done"] = True
            if shared.get("flagged_anomaly_skus") and "flagged_anomaly_skus" not in ctx:
                ctx["flagged_anomaly_skus"] = list(shared["flagged_anomaly_skus"])
            delta["shared_context"] = ctx
        return delta

    async def _approval_gate_node(self, state: GraphState) -> dict[str, Any]:
        """Pause graph execution with LangGraph interrupt() until human review resumes it."""
        shared = dict(state.get("shared_context") or {})
        messages = list(state.get("messages") or [])
        last_agent_msg = next(
            (m for m in reversed(messages) if m.sender != "orchestrator"),
            messages[-1] if messages else None,
        )
        proposal_ctx = (
            shared.get("reorder_proposal")
            or shared.get("last_proposal")
            or shared.get("pos_discount_escalation")
            or {}
        )
        pending_approval_id = state.get("pending_approval_id") or (
            proposal_ctx.get("approval_id") if isinstance(proposal_ctx, dict) else None
        )
        dry_run_diff = (
            proposal_ctx.get("dry_run_diff")
            if isinstance(proposal_ctx, dict) and proposal_ctx.get("dry_run_diff")
            else (
                (last_agent_msg.payload or {}).get("dry_run_diff")
                if last_agent_msg and isinstance(last_agent_msg.payload, dict)
                else None
            )
        )
        action_type = (
            proposal_ctx.get("action_type")
            if isinstance(proposal_ctx, dict) and proposal_ctx.get("action_type")
            else (
                (last_agent_msg.payload or {}).get("action_type")
                if last_agent_msg and isinstance(last_agent_msg.payload, dict)
                else None
            )
        )
        evidence = list(last_agent_msg.evidence) if last_agent_msg else []
        interrupt_payload = {
            "case_id": state["case_id"],
            "status": "PENDING_HUMAN",
            "pending_approval_id": pending_approval_id,
            "action_type": action_type,
            "dry_run_diff": dry_run_diff,
            "evidence": evidence,
            "message": (
                (last_agent_msg.payload or {}).get("answer")
                if last_agent_msg and isinstance(last_agent_msg.payload, dict)
                else "Human approval required before committing write action."
            ),
        }

        human_decision = interrupt(interrupt_payload)
        return await self._apply_human_decision(state, human_decision, interrupt_payload)

    async def _apply_human_decision(
        self,
        state: GraphState,
        human_decision: Any,
        interrupt_payload: dict[str, Any],
    ) -> dict[str, Any]:
        """Apply human APPROVED/REJECTED decision after pre-validated authorization."""
        db = _RUNTIME_DB.get()
        case_id = state["case_id"]
        tenant_id = state.get("tenant_id", get_settings().DEFAULT_TENANT_ID)
        decision_data = dict(human_decision) if isinstance(human_decision, dict) else {}

        decision = str(decision_data.get("decision") or "APPROVED").strip().upper()
        approval_id = str(
            decision_data.get("approval_id")
            or interrupt_payload.get("pending_approval_id")
            or state.get("pending_approval_id")
            or ""
        )
        reviewer_role = _normalize_role(
            decision_data.get("reviewer_role") or state.get("initiator_role", "")
        )
        reviewer_id = int(decision_data.get("reviewer_id") or 1)
        decision_note = str(decision_data.get("decision_note") or "")

        execution_result: dict[str, Any] = {
            "executed": False,
            "decision": decision,
            "approval_id": approval_id or None,
        }

        if db is not None and approval_id:
            approval = (
                await db.execute(
                    select(Approval).where(
                        Approval.approval_id == approval_id,
                        Approval.tenant_id == tenant_id,
                    )
                )
            ).scalar_one_or_none()
            if approval is None:
                raise ActionValidationError(
                    f"Approval '{approval_id}' not found in tenant '{tenant_id}'."
                )

            if decision == ApprovalStatus.APPROVED.value:
                if approval.status == ApprovalStatus.PENDING:
                    approval.status = ApprovalStatus.APPROVED
                    approval.reviewer_id = reviewer_id
                    approval.decision_note = decision_note or None
                    await db.commit()
                execution_result = await execute_approved_action(
                    db,
                    approval_id=approval_id,
                    reviewer_id=reviewer_id,
                    reviewer_role=reviewer_role,
                    tenant_id=tenant_id,
                )
            else:
                if approval.status == ApprovalStatus.PENDING:
                    approval.status = ApprovalStatus.REJECTED
                    approval.reviewer_id = reviewer_id
                    approval.decision_note = decision_note or "Rejected by reviewer"
                    await db.commit()
                execution_result = {
                    "executed": False,
                    "decision": ApprovalStatus.REJECTED.value,
                    "approval_id": approval_id,
                    "action_type": approval.action_type,
                    "decision_note": approval.decision_note,
                }
        elif decision == ApprovalStatus.APPROVED.value:
            execution_result = {
                "executed": True,
                "decision": ApprovalStatus.APPROVED.value,
                "approval_id": approval_id or None,
                "dry_run": True,
            }

        answer = (
            f"Approval `{approval_id}` {decision} by `{reviewer_role}`"
            + (
                f" and executed ({execution_result.get('action_type', 'ACTION')})."
                if execution_result.get("executed")
                else " (no database mutation applied)."
            )
        )
        final_payload = {
            "status": "COMPLETED",
            "decision": decision,
            "approval_id": approval_id or None,
            "reviewer_role": reviewer_role,
            "reviewer_id": reviewer_id,
            "execution_result": execution_result,
            "answer": answer,
        }
        resumed_msg = AgentMessage(
            case_id=case_id,
            sender="orchestrator",
            receiver="orchestrator",
            intent=MessageIntent.ANSWER,
            payload=final_payload,
            evidence=[{"id": approval_id or "approval_gate", "decision": decision}],
            confidence=1.0,
            requires_approval=False,
        )
        self._log_orchestrator_msg(
            resumed_msg,
            action_or_tool="approval_gate_resume",
            model="deterministic_router",
        )
        return {
            "messages": [resumed_msg],
            "shared_context": {
                "human_decision": {
                    "decision": decision,
                    "approval_id": approval_id or None,
                    "reviewer_role": reviewer_role,
                    "reviewer_id": reviewer_id,
                    "decision_note": decision_note,
                },
                "execution_result": execution_result,
                "_next_node": "end",
            },
            "current_agent": "orchestrator",
            "status": "COMPLETED",
            "pending_approval_id": approval_id or state.get("pending_approval_id"),
            "final_response": final_payload,
            "step_count": 0,
        }

    async def _persist_case_state(
        self,
        db: Optional[AsyncSession],
        state: GraphState,
        status_override: Optional[str] = None,
    ) -> None:
        """Upsert `AgentCase` row with current status and JSON blackboard snapshot."""
        if db is None:
            return
        case_id = state["case_id"]
        tenant_id = state.get("tenant_id", get_settings().DEFAULT_TENANT_ID)
        effective_status_str = str(status_override or state.get("status") or "ACTIVE")
        try:
            case_status = AgentCaseStatus(effective_status_str)
        except ValueError:
            case_status = AgentCaseStatus.ACTIVE

        state_copy: GraphState = dict(state)
        state_copy["status"] = case_status.value
        blackboard = state_to_blackboard_json(state_copy)

        existing = (
            await db.execute(
                select(AgentCase).where(
                    AgentCase.case_id == case_id,
                    AgentCase.tenant_id == tenant_id,
                )
            )
        ).scalar_one_or_none()
        if existing is None:
            db.add(
                AgentCase(
                    case_id=case_id,
                    tenant_id=tenant_id,
                    status=case_status,
                    initiator_role=state.get("initiator_role", EmployeeRole.CASHIER.value),
                    blackboard_json=blackboard,
                )
            )
        else:
            existing.status = case_status
            existing.blackboard_json = blackboard
        await db.commit()

    def _build_result_dict(self, state: GraphState) -> dict[str, Any]:
        """Build a consistent public response dict from finished or interrupted GraphState."""
        interrupt_list = state.get("__interrupt__") or []
        interrupt_val: dict[str, Any] = {}
        if interrupt_list:
            first_int = interrupt_list[0]
            raw_val = getattr(first_int, "value", first_int)
            if isinstance(raw_val, dict):
                interrupt_val = dict(raw_val)

        shared = dict(state.get("shared_context") or {})
        messages = list(state.get("messages") or [])
        last_msg = messages[-1] if messages else None
        last_agent_msg = next(
            (m for m in reversed(messages) if m.sender != "orchestrator"),
            last_msg,
        )

        proposal_ctx = (
            shared.get("reorder_proposal")
            or shared.get("last_proposal")
            or shared.get("pos_discount_escalation")
            or {}
        )
        pending_approval_id = (
            state.get("pending_approval_id")
            or interrupt_val.get("pending_approval_id")
            or (proposal_ctx.get("approval_id") if isinstance(proposal_ctx, dict) else None)
        )
        dry_run_diff = (
            interrupt_val.get("dry_run_diff")
            or (proposal_ctx.get("dry_run_diff") if isinstance(proposal_ctx, dict) else None)
            or (
                (last_agent_msg.payload or {}).get("dry_run_diff")
                if last_agent_msg and isinstance(last_agent_msg.payload, dict)
                else None
            )
        )
        evidence = list(
            interrupt_val.get("evidence")
            or (last_agent_msg.evidence if last_agent_msg else [])
        )
        final_response = dict(
            state.get("final_response")
            or (last_agent_msg.payload if last_agent_msg and isinstance(last_agent_msg.payload, dict) else {})
            or interrupt_val
        )
        status = (
            "PENDING_HUMAN"
            if interrupt_val or state.get("status") == "PENDING_HUMAN"
            else str(state.get("status") or "COMPLETED")
        )
        answer = str(
            final_response.get("answer")
            or interrupt_val.get("message")
            or ((last_agent_msg.payload or {}).get("answer") if last_agent_msg else "")
            or ""
        )
        routing_path = [r for r in (shared.get("routing_path") or []) if not str(r).startswith("_")]
        agents_involved = _ordered_agents_involved(routing_path, messages)
        case_schema: CaseState = state_to_case_schema(
            {**state, "status": status, "pending_approval_id": pending_approval_id}
        )

        live_msg = next(
            (
                m
                for m in reversed(messages)
                if m.sender in _SPECIALIST_AGENTS and getattr(m, "active_key_slot", "none") != "none"
            ),
            last_agent_msg,
        )
        active_key_slot = str(
            final_response.get("active_key_slot")
            or (getattr(live_msg, "active_key_slot", None) if live_msg else None)
            or "none"
        )
        llm_provider = str(
            final_response.get("llm_provider")
            or (getattr(live_msg, "llm_provider", None) if live_msg else None)
            or "rule_fallback"
        )
        llm_model = str(
            final_response.get("llm_model")
            or (getattr(live_msg, "llm_model", None) if live_msg else None)
            or "deterministic-rules"
        )
        failover_attempts = list(
            final_response.get("failover_attempts")
            or (getattr(live_msg, "failover_attempts", None) if live_msg else None)
            or []
        )

        return {
            "case_id": state["case_id"],
            "tenant_id": state["tenant_id"],
            "initiator_role": state["initiator_role"],
            "status": status,
            "requires_human": bool(state.get("requires_human", False) or status == "PENDING_HUMAN"),
            "pending_approval_id": pending_approval_id,
            "dry_run_diff": dry_run_diff,
            "evidence": evidence,
            "answer": answer,
            "final_response": final_response,
            "step_count": int(state.get("step_count") or 0),
            "max_steps": int(state.get("max_steps") or self.max_steps),
            "fallback_used": bool(state.get("fallback_used", False)),
            "active_key_slot": active_key_slot,
            "llm_provider": llm_provider,
            "llm_model": llm_model,
            "failover_attempts": failover_attempts,
            "routing_path": routing_path,
            "agents_involved": agents_involved,
            "execution_result": shared.get("execution_result"),
            "case_state": case_schema,
            "messages": messages,
            "shared_context": shared,
        }

    async def run(
        self,
        user_input: str,
        initiator_role: str | EmployeeRole,
        tenant_id: Optional[str] = None,
        case_id: Optional[str] = None,
        shared_context: Optional[dict[str, Any]] = None,
        db: Optional[AsyncSession] = None,
        llm_client: Optional[LLMClient] = None,
        max_steps: Optional[int] = None,
        step_timeout_sec: Optional[float] = None,
        max_retries: Optional[int] = None,
    ) -> dict[str, Any]:
        """Run a full orchestrated Zentio ERP workflow case until completion or interrupt."""
        settings = get_settings()
        active_tenant = tenant_id or settings.DEFAULT_TENANT_ID
        active_case_id = case_id or str(uuid.uuid4())
        role_str = _normalize_role(initiator_role)
        eff_max_steps = int(max_steps) if max_steps is not None else self.max_steps

        init_state = create_initial_state(
            case_id=active_case_id,
            tenant_id=active_tenant,
            initiator_role=role_str,
            user_input=user_input,
        )
        init_state["max_steps"] = eff_max_steps
        if shared_context:
            merged_ctx = dict(init_state.get("shared_context") or {})
            merged_ctx.update(shared_context)
            init_state["shared_context"] = merged_ctx

        await self._persist_case_state(db, init_state, status_override="ACTIVE")

        resolved_llm = resolve_runtime_llm_client(llm_client, settings=settings)
        tok_db = _RUNTIME_DB.set(db)
        tok_llm = _RUNTIME_LLM.set(resolved_llm)
        tok_to = _RUNTIME_TIMEOUT.set(
            float(step_timeout_sec) if step_timeout_sec is not None else self.step_timeout_sec
        )
        tok_rt = _RUNTIME_RETRIES.set(
            int(max_retries) if max_retries is not None else self.max_retries
        )
        tok_ms = _RUNTIME_MAX_STEPS.set(eff_max_steps)
        try:
            cfg = {"configurable": {"thread_id": active_case_id}}
            raw_state = await self._graph.ainvoke(init_state, cfg)
        finally:
            _RUNTIME_MAX_STEPS.reset(tok_ms)
            _RUNTIME_RETRIES.reset(tok_rt)
            _RUNTIME_TIMEOUT.reset(tok_to)
            _RUNTIME_LLM.reset(tok_llm)
            _RUNTIME_DB.reset(tok_db)

        result_state: GraphState = dict(raw_state)
        status_out = (
            "PENDING_HUMAN"
            if result_state.get("__interrupt__") or result_state.get("status") == "PENDING_HUMAN"
            else str(result_state.get("status") or "COMPLETED")
        )
        await self._persist_case_state(db, result_state, status_override=status_out)
        return self._build_result_dict(result_state)

    async def resume(
        self,
        case_id: str,
        approval_id: str,
        decision: str,
        reviewer_role: str | EmployeeRole,
        reviewer_id: int,
        decision_note: str = "",
        db: Optional[AsyncSession] = None,
        tenant_id: Optional[str] = None,
    ) -> dict[str, Any]:
        """Validate RBAC and resume a PENDING_HUMAN case via Command(resume=...) or DB state."""
        settings = get_settings()
        active_tenant = tenant_id or settings.DEFAULT_TENANT_ID
        role_str = _normalize_role(reviewer_role)
        decision_upper = str(decision or "").strip().upper()
        if decision_upper not in (
            ApprovalStatus.APPROVED.value,
            ApprovalStatus.REJECTED.value,
        ):
            raise ActionValidationError(
                f"Invalid approval decision '{decision}'. Must be APPROVED or REJECTED."
            )

        # Pre-validate DB Approval & reviewer RBAC BEFORE resuming the LangGraph checkpoint so
        # a rejected authorization attempt keeps the interrupt checkpoint intact for valid reviewers.
        if db is not None and approval_id:
            approval = (
                await db.execute(
                    select(Approval).where(
                        Approval.approval_id == approval_id,
                        Approval.tenant_id == active_tenant,
                    )
                )
            ).scalar_one_or_none()
            if approval is None:
                raise ActionValidationError(
                    f"Approval '{approval_id}' not found in tenant '{active_tenant}'."
                )
            if approval.case_id != case_id:
                raise ActionValidationError(
                    f"Approval '{approval_id}' belongs to case '{approval.case_id}', not '{case_id}'."
                )
            if (
                approval.status != ApprovalStatus.PENDING
                and approval.status.value != decision_upper
            ):
                raise ActionValidationError(
                    f"Approval '{approval_id}' is already {approval.status.value}."
                )
            estimated_cost = float(
                (approval.dry_run_diff_json or {}).get("estimated_cost", 0.0) or 0.0
            )
            try:
                _check_reviewer_authorization(
                    approval.action_type, role_str, estimated_cost
                )
            except UnauthorizedActionError as exc:
                denied_msg = AgentMessage(
                    case_id=case_id,
                    sender="orchestrator",
                    receiver="orchestrator",
                    intent=MessageIntent.ESCALATION,
                    payload={
                        "error_code": "RBAC_ROLE_VIOLATION",
                        "approval_id": approval_id,
                        "reviewer_role": role_str,
                        "answer": str(exc),
                    },
                    evidence=[{"id": approval_id, "rbac": role_str}],
                    confidence=1.0,
                    requires_approval=True,
                )
                self._log_orchestrator_msg(
                    denied_msg,
                    action_or_tool="approval_gate_rbac_denied",
                    error=str(exc),
                )
                raise

        resume_payload = {
            "approval_id": approval_id,
            "decision": decision_upper,
            "reviewer_role": role_str,
            "reviewer_id": int(reviewer_id),
            "decision_note": decision_note,
        }

        cfg = {"configurable": {"thread_id": case_id}}
        snapshot = self._graph.get_state(cfg)
        has_interrupt = bool(
            snapshot
            and (
                snapshot.next
                or any(getattr(t, "interrupts", None) for t in (snapshot.tasks or ()))
            )
        )

        tok_db = _RUNTIME_DB.set(db)
        try:
            if has_interrupt:
                raw_state = await self._graph.ainvoke(Command(resume=resume_payload), cfg)
                result_state: GraphState = dict(raw_state)
            else:
                if db is None:
                    raise ActionValidationError(
                        f"No active checkpoint or DB session available to resume case '{case_id}'."
                    )
                case_row = (
                    await db.execute(
                        select(AgentCase).where(
                            AgentCase.case_id == case_id,
                            AgentCase.tenant_id == active_tenant,
                        )
                    )
                ).scalar_one_or_none()
                if case_row is None:
                    raise ActionValidationError(
                        f"AgentCase '{case_id}' not found in tenant '{active_tenant}'."
                    )
                bb = dict(case_row.blackboard_json or {})
                restored_msgs = [
                    AgentMessage.model_validate(m) for m in (bb.get("messages") or [])
                ]
                reconstructed: GraphState = {
                    "case_id": case_row.case_id,
                    "tenant_id": case_row.tenant_id,
                    "initiator_role": case_row.initiator_role,
                    "user_input": str((bb.get("shared_context") or {}).get("user_input") or ""),
                    "max_steps": int(bb.get("max_steps") or self.max_steps),
                    "messages": restored_msgs,
                    "shared_context": dict(bb.get("shared_context") or {}),
                    "current_agent": str(bb.get("current_agent") or "approval_gate"),
                    "step_count": int(bb.get("step_count") or 0),
                    "status": str(bb.get("status") or case_row.status.value),
                    "requires_human": bool(bb.get("requires_human", True)),
                    "pending_approval_id": bb.get("pending_approval_id") or approval_id,
                    "fallback_used": bool(
                        (bb.get("shared_context") or {}).get("fallback_used", False)
                    ),
                    "final_response": (bb.get("shared_context") or {}).get("final_response"),
                }
                delta = await self._apply_human_decision(
                    reconstructed,
                    resume_payload,
                    {"pending_approval_id": approval_id},
                )
                merged_ctx = dict(reconstructed.get("shared_context") or {})
                merged_ctx.update(delta.get("shared_context") or {})
                reconstructed["messages"] = restored_msgs + list(delta.get("messages") or [])
                reconstructed["shared_context"] = merged_ctx
                reconstructed["current_agent"] = delta.get("current_agent", "orchestrator")
                reconstructed["status"] = delta.get("status", "COMPLETED")
                reconstructed["pending_approval_id"] = delta.get(
                    "pending_approval_id", approval_id
                )
                reconstructed["final_response"] = delta.get("final_response")
                result_state = reconstructed
        finally:
            _RUNTIME_DB.reset(tok_db)

        await self._persist_case_state(db, result_state, status_override="COMPLETED")
        return self._build_result_dict(result_state)


_default_orchestrator = ZentioOrchestrator()


def get_orchestrator() -> ZentioOrchestrator:
    """Return the singleton default `ZentioOrchestrator` preserving MemorySaver checkpoints."""
    return _default_orchestrator


async def run_orchestrator(
    user_input: str,
    initiator_role: str | EmployeeRole,
    tenant_id: Optional[str] = None,
    case_id: Optional[str] = None,
    shared_context: Optional[dict[str, Any]] = None,
    db: Optional[AsyncSession] = None,
    llm_client: Optional[LLMClient] = None,
    max_steps: Optional[int] = None,
    step_timeout_sec: Optional[float] = None,
    max_retries: Optional[int] = None,
    orchestrator: Optional[ZentioOrchestrator] = None,
) -> dict[str, Any]:
    """Execute a Zentio ERP case through the deterministic LangGraph orchestrator."""
    engine = orchestrator or get_orchestrator()
    return await engine.run(
        user_input=user_input,
        initiator_role=initiator_role,
        tenant_id=tenant_id,
        case_id=case_id,
        shared_context=shared_context,
        db=db,
        llm_client=llm_client,
        max_steps=max_steps,
        step_timeout_sec=step_timeout_sec,
        max_retries=max_retries,
    )


async def resume_orchestrator(
    case_id: str,
    approval_id: str,
    decision: str,
    reviewer_role: str | EmployeeRole,
    reviewer_id: int,
    decision_note: str = "",
    db: Optional[AsyncSession] = None,
    tenant_id: Optional[str] = None,
    orchestrator: Optional[ZentioOrchestrator] = None,
) -> dict[str, Any]:
    """Resume a paused PENDING_HUMAN case after human review in the Approval Queue."""
    engine = orchestrator or get_orchestrator()
    return await engine.resume(
        case_id=case_id,
        approval_id=approval_id,
        decision=decision,
        reviewer_role=reviewer_role,
        reviewer_id=reviewer_id,
        decision_note=decision_note,
        db=db,
        tenant_id=tenant_id,
    )


__all__ = [
    "ZentioOrchestrator",
    "get_orchestrator",
    "resume_orchestrator",
    "run_orchestrator",
]
