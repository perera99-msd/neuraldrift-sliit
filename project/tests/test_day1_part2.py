"""Day 1 Part 2: trace logger, LLM client, and graph state tests."""

import asyncio
import json
from types import SimpleNamespace

import pytest
from pydantic import BaseModel

from project.agents import llm_client as llm_mod
from project.agents.llm_client import LLMCallError, LLMClient
from project.agents.state import GraphState, create_initial_state, state_to_blackboard_json, state_to_case_schema
from project.agents.trace_logger import TraceEntry, TraceLogger
from project.erp.schemas import AgentMessage, MessageIntent


def _fake_response(content: str, model: str = "fake/model"):
    return SimpleNamespace(
        model=model,
        choices=[SimpleNamespace(message=SimpleNamespace(content=content, tool_calls=None))],
        usage=SimpleNamespace(prompt_tokens=10, completion_tokens=5, total_tokens=15),
    )


# ------------------------------------------------------------------ trace logger
def test_trace_logger_roundtrip(tmp_path):
    path = tmp_path / "nested" / "logs" / "traces.jsonl"
    logger = TraceLogger(path)
    msg = AgentMessage(
        case_id="case-1",
        sender="pos_agent",
        receiver="db_agent",
        intent=MessageIntent.QUERY,
        payload={"sku": "SKU-1", "note": "x" * 1000},
        evidence=[{"sku": "SKU-1"}],
        confidence=0.9,
        requires_approval=True,
    )
    logger.log_agent_message(msg, action_or_tool="read_sql", model="gemini/x", prompt_tokens=3, completion_tokens=4)
    logger.log_trace(TraceEntry(case_id="case-2", fallback_used=True, error="boom"))

    lines = path.read_text(encoding="utf-8").splitlines()
    assert len(lines) == 2
    raw = json.loads(lines[0])  # valid JSON per line
    assert raw["total_tokens"] == 7 and raw["intent"] == "query"

    got = logger.read_case_traces("case-1")
    assert len(got) == 1
    e = got[0]
    assert e.message_id == msg.message_id and e.evidence_ids == ["SKU-1"]
    assert e.requires_approval is True and e.confidence == 0.9
    assert e.payload_summary["note"].endswith("[truncated]")
    assert logger.read_case_traces("case-2")[0].fallback_used is True
    assert logger.read_case_traces("missing") == []


# -------------------------------------------------------------------- llm client
@pytest.mark.asyncio
async def test_llm_retries_then_raises(monkeypatch):
    calls = {"n": 0}

    async def failing(**kwargs):
        calls["n"] += 1
        raise RuntimeError("transient")

    monkeypatch.setattr(llm_mod.litellm, "acompletion", failing)
    client = LLMClient(max_retries=2, backoff_base_sec=0.001)
    with pytest.raises(LLMCallError) as ei:
        await client.complete([{"role": "user", "content": "hi"}])
    assert calls["n"] == 3  # 1 try + 2 retries
    assert ei.value.attempts == 3


@pytest.mark.asyncio
async def test_llm_timeout(monkeypatch):
    calls = {"n": 0}

    async def slow(**kwargs):
        calls["n"] += 1
        await asyncio.sleep(5)

    monkeypatch.setattr(llm_mod.litellm, "acompletion", slow)
    client = LLMClient(timeout_sec=0.05, max_retries=1, backoff_base_sec=0.001)
    with pytest.raises(LLMCallError) as ei:
        await client.complete([{"role": "user", "content": "hi"}])
    assert calls["n"] == 2
    assert "timeout" in ei.value.last_error


@pytest.mark.asyncio
async def test_llm_success_and_structured(monkeypatch):
    class Out(BaseModel):
        sku: str
        qty: int

    replies = iter(["not json at all", '```json\n{"sku": "A1", "qty": 5}\n```'])
    seen = []

    async def fake(**kwargs):
        seen.append(kwargs)
        return _fake_response(next(replies))

    monkeypatch.setattr(llm_mod.litellm, "acompletion", fake)
    client = LLMClient(max_retries=2, backoff_base_sec=0.001)
    parsed, resp = await client.complete_structured([{"role": "user", "content": "go"}], Out)
    assert parsed == Out(sku="A1", qty=5)
    assert resp.prompt_tokens == 20 and resp.total_tokens == 30  # accumulated over 2 attempts
    assert seen[0]["temperature"] == 0.0
    assert "Error:" in seen[1]["messages"][-1]["content"]  # validation error fed back

    async def one(**kwargs):
        return _fake_response("hello")

    monkeypatch.setattr(llm_mod.litellm, "acompletion", one)
    r = await client.complete([{"role": "user", "content": "hi"}], system_prompt="sys")
    assert r.content == "hello" and r.cost_usd >= 0.0 and r.latency_ms >= 0.0


@pytest.mark.asyncio
async def test_structured_exhausts(monkeypatch):
    class Out(BaseModel):
        x: int

    async def bad(**kwargs):
        return _fake_response("nope")

    monkeypatch.setattr(llm_mod.litellm, "acompletion", bad)
    client = LLMClient(max_retries=1, backoff_base_sec=0.001)
    with pytest.raises(LLMCallError):
        await client.complete_structured([{"role": "user", "content": "x"}], Out)


# ------------------------------------------------------------------------- state
def test_graph_state_reducers():
    from langgraph.graph import END, START, StateGraph

    state = create_initial_state("case-9", "tenant_demo", "Cashier", "sell 3 tea")
    assert state["step_count"] == 0 and len(state["messages"]) == 1 and state["max_steps"] == 8

    def mk(sender, receiver):
        return AgentMessage(case_id="case-9", sender=sender, receiver=receiver, intent=MessageIntent.ANSWER, confidence=0.8)

    def node_a(s):
        return {"messages": [mk("pos_agent", "db_agent")], "step_count": 1, "shared_context": {"a": 1}, "current_agent": "db_agent"}

    def node_b(s):
        return {"messages": [mk("db_agent", "orchestrator")], "step_count": 1, "shared_context": {"b": 2},
                "fallback_used": True, "final_response": {"ok": True}, "status": "COMPLETED"}

    g = StateGraph(GraphState)
    g.add_node("a", node_a)
    g.add_node("b", node_b)
    g.add_edge(START, "a")
    g.add_edge("a", "b")
    g.add_edge("b", END)
    out = g.compile().invoke(state)

    assert len(out["messages"]) == 3  # initial + 2 appended
    assert out["step_count"] == 2
    assert out["shared_context"] == {"user_input": "sell 3 tea", "a": 1, "b": 2}
    assert out["fallback_used"] is True and out["status"] == "COMPLETED"

    case = state_to_case_schema(out)
    assert case.step_count == 2 and len(case.messages) == 3
    assert case.shared_context["final_response"] == {"ok": True}
    bb = state_to_blackboard_json(out)
    json.dumps(bb)  # JSON-serializable for agent_cases.blackboard_json
    assert bb["case_id"] == "case-9"
