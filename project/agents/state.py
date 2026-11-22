"""LangGraph shared state (blackboard) with append-only history and reducers."""

from __future__ import annotations

import operator
from typing import Annotated, Any, Dict, List, Optional, TypedDict

try:
    from project.config import get_settings
    from project.erp.schemas import AgentMessage, CaseState, MessageIntent
except ImportError:  # pragma: no cover
    from config import get_settings
    from erp.schemas import AgentMessage, CaseState, MessageIntent


def merge_context(left: Optional[Dict[str, Any]], right: Optional[Dict[str, Any]]) -> Dict[str, Any]:
    """Shallow-merge shared_context; newer keys win."""
    return {**(left or {}), **(right or {})}


def latest(left: Any, right: Any) -> Any:
    """Last-write-wins reducer."""
    return right if right is not None else left


def logical_or(left: Optional[bool], right: Optional[bool]) -> bool:
    """Sticky flag: once True it stays True."""
    return bool(left) or bool(right)


class GraphState(TypedDict, total=False):
    """LangGraph-compatible mirror of `CaseState`.

    Nodes return partial dicts; `step_count` is a delta (e.g. {"step_count": 1}).
    """

    case_id: str
    tenant_id: str
    initiator_role: str
    user_input: str
    max_steps: int
    messages: Annotated[List[AgentMessage], operator.add]
    shared_context: Annotated[Dict[str, Any], merge_context]
    current_agent: Annotated[str, latest]
    step_count: Annotated[int, operator.add]
    status: Annotated[str, latest]
    requires_human: Annotated[bool, logical_or]
    pending_approval_id: Annotated[Optional[str], latest]
    fallback_used: Annotated[bool, logical_or]
    final_response: Annotated[Optional[Dict[str, Any]], latest]


def create_initial_state(
    case_id: str, tenant_id: str, initiator_role: str, user_input: str
) -> GraphState:
    """Build the starting state with the user's request as the first event message."""
    first = AgentMessage(
        case_id=case_id,
        sender=initiator_role,
        receiver="orchestrator",
        intent=MessageIntent.EVENT,
        payload={"user_input": user_input},
        confidence=1.0,
    )
    return GraphState(
        case_id=case_id,
        tenant_id=tenant_id,
        initiator_role=initiator_role,
        user_input=user_input,
        max_steps=get_settings().AGENT_MAX_STEPS,
        messages=[first],
        shared_context={"user_input": user_input},
        current_agent="orchestrator",
        step_count=0,
        status="ACTIVE",
        requires_human=False,
        pending_approval_id=None,
        fallback_used=False,
        final_response=None,
    )


def state_to_case_schema(state: GraphState) -> CaseState:
    """Project graph state onto `CaseState` (fallback flag and final response go in shared_context)."""
    context = dict(state.get("shared_context") or {})
    context["fallback_used"] = bool(state.get("fallback_used", False))
    if state.get("final_response") is not None:
        context["final_response"] = state["final_response"]
    return CaseState(
        case_id=state["case_id"],
        tenant_id=state["tenant_id"],
        initiator_role=state["initiator_role"],
        messages=list(state.get("messages") or []),
        shared_context=context,
        current_agent=state.get("current_agent", "orchestrator"),
        step_count=state.get("step_count", 0),
        max_steps=state.get("max_steps", get_settings().AGENT_MAX_STEPS),
        status=state.get("status", "ACTIVE"),
        requires_human=bool(state.get("requires_human", False)),
        pending_approval_id=state.get("pending_approval_id"),
    )


def state_to_blackboard_json(state: GraphState) -> Dict[str, Any]:
    """JSON-safe dict for the `agent_cases.blackboard_json` column."""
    return state_to_case_schema(state).model_dump(mode="json")
