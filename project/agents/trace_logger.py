"""Append-only structured JSONL trace logger for multi-agent observability."""

from __future__ import annotations

import asyncio
import json
import threading
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Union

from pydantic import BaseModel, Field

try:
    from project.config import get_settings
    from project.erp.schemas import AgentMessage
except ImportError:  # pragma: no cover - alternate import root (PYTHONPATH=project)
    from config import get_settings
    from erp.schemas import AgentMessage


def _utc_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


class TraceEntry(BaseModel):
    """One observable step (message, tool call, or LLM call) in a case."""

    timestamp: str = Field(default_factory=_utc_iso)
    case_id: str
    message_id: str = ""
    sender: str = ""
    receiver: str = ""
    intent: str = ""
    action_or_tool: Optional[str] = None
    payload_summary: Dict[str, Any] = Field(default_factory=dict)
    evidence_ids: List[str] = Field(default_factory=list)
    model: str = "rule_fallback"
    active_key_slot: str = "none"
    llm_provider: str = "rule_fallback"
    llm_model: str = "deterministic-rules"
    failover_attempts: List[Dict[str, Any]] = Field(default_factory=list)
    prompt_tokens: int = 0
    completion_tokens: int = 0
    total_tokens: int = 0
    cost_usd: float = 0.0
    latency_ms: float = 0.0
    confidence: float = 0.0
    requires_approval: bool = False
    fallback_used: bool = False
    error: Optional[str] = None


TraceRecord = TraceEntry


def _summarize_payload(payload: Dict[str, Any], max_len: int = 300) -> Dict[str, Any]:
    """Truncate long string values so trace lines stay compact."""
    summary: Dict[str, Any] = {}
    for key, value in payload.items():
        if isinstance(value, str) and len(value) > max_len:
            summary[key] = value[:max_len] + "...[truncated]"
        else:
            summary[key] = value
    return summary


def _extract_evidence_ids(evidence: List[Dict[str, Any]]) -> List[str]:
    ids: List[str] = []
    for item in evidence:
        for key in ("id", "evidence_id", "ref", "sku", "table"):
            if key in item and item[key] is not None:
                ids.append(str(item[key]))
                break
        else:
            ids.append(json.dumps(item, sort_keys=True, default=str)[:80])
    return ids


class TraceLogger:
    """Thread-safe and async-safe JSONL trace writer/reader."""

    def __init__(self, path: Optional[Union[str, Path]] = None) -> None:
        self._path_override = Path(path) if path is not None else None
        self._lock = threading.Lock()

    @property
    def path(self) -> Path:
        return self._path_override or Path(get_settings().TRACE_LOG_PATH)

    def log_trace(self, entry: TraceEntry) -> TraceEntry:
        """Append one entry as a single JSON line, creating the directory if needed."""
        line = entry.model_dump_json()
        with self._lock:
            self.path.parent.mkdir(parents=True, exist_ok=True)
            with self.path.open("a", encoding="utf-8", newline="\n") as fh:
                fh.write(line + "\n")
        return entry

    async def alog_trace(self, entry: TraceEntry) -> TraceEntry:
        """Async wrapper that keeps the event loop unblocked."""
        return await asyncio.to_thread(self.log_trace, entry)

    def build_entry_from_message(
        self,
        message: AgentMessage,
        action_or_tool: Optional[str] = None,
        model: str = "rule_fallback",
        active_key_slot: Optional[str] = None,
        llm_provider: Optional[str] = None,
        llm_model: Optional[str] = None,
        failover_attempts: Optional[List[Dict[str, Any]]] = None,
        prompt_tokens: int = 0,
        completion_tokens: int = 0,
        cost_usd: float = 0.0,
        latency_ms: float = 0.0,
        fallback_used: bool = False,
        error: Optional[str] = None,
    ) -> TraceEntry:
        non_llm_models = {
            "rule_fallback",
            "deterministic_router",
            "security_guard",
            "rbac_guard",
            "rule_router",
        }
        resolved_slot = active_key_slot or (
            "none" if (fallback_used or model in non_llm_models) else "key_1"
        )
        resolved_provider = llm_provider or (
            "rule_fallback"
            if fallback_used
            else (
                model
                if model in non_llm_models
                else (model.split("/")[0] if "/" in model else "openai")
            )
        )
        resolved_llm_model = llm_model or (
            "deterministic-rules" if fallback_used or model == "rule_fallback" else model
        )
        return TraceEntry(
            case_id=message.case_id,
            message_id=message.message_id,
            sender=message.sender,
            receiver=message.receiver,
            intent=message.intent.value,
            action_or_tool=action_or_tool,
            payload_summary=_summarize_payload(message.payload),
            evidence_ids=_extract_evidence_ids(message.evidence),
            model=model,
            active_key_slot=resolved_slot,
            llm_provider=resolved_provider,
            llm_model=resolved_llm_model,
            failover_attempts=list(failover_attempts or []),
            prompt_tokens=prompt_tokens,
            completion_tokens=completion_tokens,
            total_tokens=prompt_tokens + completion_tokens,
            cost_usd=cost_usd,
            latency_ms=latency_ms,
            confidence=message.confidence,
            requires_approval=message.requires_approval,
            fallback_used=fallback_used,
            error=error,
        )

    def log_agent_message(self, message: AgentMessage, **kwargs: Any) -> TraceEntry:
        """Build and append a trace entry from an AgentMessage."""
        return self.log_trace(self.build_entry_from_message(message, **kwargs))

    async def alog_agent_message(self, message: AgentMessage, **kwargs: Any) -> TraceEntry:
        return await asyncio.to_thread(self.log_agent_message, message, **kwargs)

    def read_case_traces(self, case_id: Optional[str] = None) -> List[TraceEntry]:
        """Return entries (in write order) for a case; all entries if case_id is None."""
        if not self.path.exists():
            return []
        entries: List[TraceEntry] = []
        with self._lock:
            lines = self.path.read_text(encoding="utf-8").splitlines()
        for line in lines:
            line = line.strip()
            if not line:
                continue
            try:
                entry = TraceEntry.model_validate_json(line)
            except ValueError:
                continue  # skip a corrupt/partial line rather than failing the viewer
            if case_id is None or entry.case_id == case_id:
                entries.append(entry)
        return entries


_default_logger = TraceLogger()


def get_trace_logger() -> TraceLogger:
    return _default_logger


def log_trace(entry: TraceEntry) -> TraceEntry:
    return _default_logger.log_trace(entry)


def log_agent_message(message: AgentMessage, **kwargs: Any) -> TraceEntry:
    return _default_logger.log_agent_message(message, **kwargs)


def read_case_traces(case_id: str) -> List[TraceEntry]:
    return _default_logger.read_case_traces(case_id)
