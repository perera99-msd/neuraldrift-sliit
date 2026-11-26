"""Provider-agnostic async LLM client (litellm) with timeout, retries, and JSON validation."""

from __future__ import annotations

import asyncio
import json
import re
import time
from typing import Any, Dict, List, Optional, Tuple, Type, TypeVar

import litellm
from pydantic import BaseModel, ValidationError

try:
    from project.config import get_settings
except ImportError:  # pragma: no cover
    from config import get_settings

T = TypeVar("T", bound=BaseModel)

# Errors that will not be fixed by retrying.
_NON_RETRYABLE = {
    "AuthenticationError",
    "BadRequestError",
    "NotFoundError",
    "PermissionDeniedError",
    "InvalidRequestError",
}


class LLMCallError(Exception):
    """Raised after retries are exhausted; the orchestrator should use rule-based fallback."""

    def __init__(self, message: str, attempts: int = 0, last_error: Optional[str] = None) -> None:
        super().__init__(message)
        self.attempts = attempts
        self.last_error = last_error or message


class LLMResponse(BaseModel):
    content: str = ""
    tool_calls: List[Dict[str, Any]] = []
    model: str = ""
    prompt_tokens: int = 0
    completion_tokens: int = 0
    total_tokens: int = 0
    cost_usd: float = 0.0
    latency_ms: float = 0.0
    raw_error: Optional[str] = None


def _get(obj: Any, key: str, default: Any = None) -> Any:
    if isinstance(obj, dict):
        return obj.get(key, default)
    return getattr(obj, key, default)


def _parse_tool_calls(raw_calls: Any) -> List[Dict[str, Any]]:
    calls: List[Dict[str, Any]] = []
    for tc in raw_calls or []:
        fn = _get(tc, "function", {})
        args = _get(fn, "arguments", "{}")
        if isinstance(args, str):
            try:
                args = json.loads(args) if args else {}
            except json.JSONDecodeError:
                args = {"_raw": args}
        calls.append({"id": _get(tc, "id"), "name": _get(fn, "name"), "arguments": args})
    return calls


def _strip_code_fence(text: str) -> str:
    text = text.strip()
    match = re.match(r"^```(?:json)?\s*(.*?)\s*```$", text, re.DOTALL)
    return match.group(1) if match else text


class LLMClient:
    """Async wrapper over `litellm.acompletion`; switch providers via `.env` only."""

    def __init__(
        self,
        model: Optional[str] = None,
        api_key: Optional[str] = None,
        temperature: Optional[float] = None,
        timeout_sec: Optional[float] = None,
        max_retries: Optional[int] = None,
        max_tokens: Optional[int] = None,
        backoff_base_sec: float = 0.5,
    ) -> None:
        s = get_settings()
        self.model = model or s.LLM_MODEL
        self.api_key = api_key if api_key is not None else s.LLM_API_KEY
        self.temperature = s.LLM_TEMPERATURE if temperature is None else temperature
        self.timeout_sec = s.AGENT_STEP_TIMEOUT_SEC if timeout_sec is None else timeout_sec
        self.max_retries = s.AGENT_MAX_RETRIES if max_retries is None else max_retries
        self.max_tokens = s.LLM_MAX_TOKENS if max_tokens is None else max_tokens
        self.backoff_base_sec = backoff_base_sec

    # ------------------------------------------------------------------ helpers
    def _build_messages(
        self, messages: List[Dict[str, Any]], system_prompt: Optional[str]
    ) -> List[Dict[str, Any]]:
        built: List[Dict[str, Any]] = []
        if system_prompt:
            built.append({"role": "system", "content": system_prompt})
        built.extend(messages)
        return built

    async def _call_once(self, kwargs: Dict[str, Any]) -> Tuple[Any, float]:
        start = time.perf_counter()
        raw = await asyncio.wait_for(litellm.acompletion(**kwargs), timeout=self.timeout_sec)
        return raw, (time.perf_counter() - start) * 1000.0

    def _to_response(self, raw: Any, model: str, latency_ms: float) -> LLMResponse:
        choices = _get(raw, "choices", []) or []
        message = _get(choices[0], "message", {}) if choices else {}
        usage = _get(raw, "usage", {}) or {}
        prompt_tokens = int(_get(usage, "prompt_tokens", 0) or 0)
        completion_tokens = int(_get(usage, "completion_tokens", 0) or 0)
        total_tokens = int(_get(usage, "total_tokens", 0) or (prompt_tokens + completion_tokens))
        try:
            cost = float(litellm.completion_cost(completion_response=raw) or 0.0)
        except Exception:
            cost = 0.0
        return LLMResponse(
            content=_get(message, "content", "") or "",
            tool_calls=_parse_tool_calls(_get(message, "tool_calls", None)),
            model=_get(raw, "model", None) or model,
            prompt_tokens=prompt_tokens,
            completion_tokens=completion_tokens,
            total_tokens=total_tokens,
            cost_usd=cost,
            latency_ms=latency_ms,
        )

    async def _backoff(self, attempt: int) -> None:
        await asyncio.sleep(self.backoff_base_sec * (2**attempt))

    # --------------------------------------------------------------- public API
    async def complete(
        self,
        messages: List[Dict[str, Any]],
        system_prompt: Optional[str] = None,
        tools: Optional[List[Dict[str, Any]]] = None,
        model: Optional[str] = None,
        **extra: Any,
    ) -> LLMResponse:
        """One chat completion with hard timeout and bounded retries."""
        use_model = model or self.model
        kwargs: Dict[str, Any] = {
            "model": use_model,
            "messages": self._build_messages(messages, system_prompt),
            "temperature": self.temperature,
            "max_tokens": self.max_tokens,
            **extra,
        }
        if self.api_key:
            kwargs["api_key"] = self.api_key
        if tools:
            kwargs["tools"] = tools

        attempts = self.max_retries + 1
        last_error = "unknown error"
        for attempt in range(attempts):
            try:
                raw, latency_ms = await self._call_once(kwargs)
                return self._to_response(raw, use_model, latency_ms)
            except asyncio.TimeoutError:
                last_error = f"timeout after {self.timeout_sec}s"
            except Exception as exc:  # noqa: BLE001 - provider errors vary widely
                last_error = f"{type(exc).__name__}: {exc}"
                if type(exc).__name__ in _NON_RETRYABLE:
                    raise LLMCallError(
                        f"LLM call failed (non-retryable): {last_error}",
                        attempts=attempt + 1,
                        last_error=last_error,
                    ) from exc
            if attempt < attempts - 1:
                await self._backoff(attempt)
        raise LLMCallError(
            f"LLM call failed after {attempts} attempts: {last_error}",
            attempts=attempts,
            last_error=last_error,
        )

    async def complete_structured(
        self,
        messages: List[Dict[str, Any]],
        response_model: Type[T],
        system_prompt: Optional[str] = None,
        model: Optional[str] = None,
        **extra: Any,
    ) -> Tuple[T, LLMResponse]:
        """Completion forced to valid JSON matching `response_model`.

        On invalid JSON / schema mismatch, retries with the validation error fed back
        to the model. Token and cost usage is accumulated across attempts.
        """
        schema = json.dumps(response_model.model_json_schema())
        sys_prompt = (
            (system_prompt + "\n\n" if system_prompt else "")
            + "Respond ONLY with a single valid JSON object matching this JSON schema. "
            + f"No prose, no markdown fences.\nSchema: {schema}"
        )
        convo = list(messages)
        attempts = self.max_retries + 1
        totals = LLMResponse()
        last_error = "unknown error"

        for attempt in range(attempts):
            try:
                resp = await self.complete(
                    convo,
                    system_prompt=sys_prompt,
                    model=model,
                    response_format={"type": "json_object"},
                    **extra,
                )
            except LLMCallError as exc:
                raise LLMCallError(
                    f"Structured call failed: {exc.last_error}",
                    attempts=attempt + exc.attempts,
                    last_error=exc.last_error,
                ) from exc

            totals.model = resp.model
            totals.prompt_tokens += resp.prompt_tokens
            totals.completion_tokens += resp.completion_tokens
            totals.total_tokens += resp.total_tokens
            totals.cost_usd += resp.cost_usd
            totals.latency_ms += resp.latency_ms
            totals.content = resp.content
            totals.tool_calls = resp.tool_calls

            try:
                parsed = response_model.model_validate_json(_strip_code_fence(resp.content))
                return parsed, totals
            except (ValidationError, ValueError) as exc:
                last_error = f"{type(exc).__name__}: {exc}"
                totals.raw_error = last_error
                convo = convo + [
                    {"role": "assistant", "content": resp.content},
                    {
                        "role": "user",
                        "content": "Your previous reply was invalid. Fix it and reply with "
                        f"ONLY valid JSON matching the schema.\nError: {last_error}",
                    },
                ]
                if attempt < attempts - 1:
                    await self._backoff(attempt)

        raise LLMCallError(
            f"Structured output invalid after {attempts} attempts: {last_error}",
            attempts=attempts,
            last_error=last_error,
        )
