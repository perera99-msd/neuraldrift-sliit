"""Provider-agnostic async LLM client (litellm) with 10-slot sequential key failover."""

from __future__ import annotations

import asyncio
import json
import logging
import re
import time
from typing import Any, Dict, List, Optional, Sequence, Tuple, Type, TypeVar

import litellm
from pydantic import BaseModel, Field, ValidationError

try:
    from project.config import Settings, get_settings
except ImportError:  # pragma: no cover
    from config import Settings, get_settings  # type: ignore[no-redef]

logger = logging.getLogger("zentio.llm")

T = TypeVar("T", bound=BaseModel)

# Errors that will not be fixed by retrying on the same single-key legacy path.
_NON_RETRYABLE = {
    "AuthenticationError",
    "BadRequestError",
    "NotFoundError",
    "PermissionDeniedError",
    "InvalidRequestError",
}


def _emit_runtime_log(line: str, level: int = logging.INFO) -> None:
    """Emit structured non-secret telemetry to logger and stdout."""
    logger.log(level, line)
    print(line, flush=True)


def _scrub_secrets(text: str, secrets: Sequence[str]) -> str:
    """Ensure raw API keys never appear in error messages or logs."""
    cleaned = str(text or "")
    for sec in secrets:
        s = (sec or "").strip()
        if len(s) >= 6 and s in cleaned:
            cleaned = cleaned.replace(s, "[REDACTED_KEY]")
    return cleaned


class LLMCallError(Exception):
    """Raised after retries or all configured failover keys are exhausted."""

    def __init__(
        self,
        message: str,
        attempts: int = 0,
        last_error: Optional[str] = None,
        failover_attempts: Optional[List[Dict[str, Any]]] = None,
    ) -> None:
        super().__init__(message)
        self.attempts = attempts
        self.last_error = last_error or message
        self.failover_attempts: List[Dict[str, Any]] = list(failover_attempts or [])


class LLMResponse(BaseModel):
    content: str = ""
    tool_calls: List[Dict[str, Any]] = Field(default_factory=list)
    model: str = ""
    active_key_slot: str = "none"
    llm_provider: str = "rule_fallback"
    llm_model: str = ""
    actual_model: str = ""
    failover_attempts: List[Dict[str, Any]] = Field(default_factory=list)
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
    """Async wrapper over `litellm.acompletion` supporting up to 10 ordered failover keys."""

    def __init__(
        self,
        model: Optional[str] = None,
        api_key: Optional[str] = None,
        temperature: Optional[float] = None,
        timeout_sec: Optional[float] = None,
        max_retries: Optional[int] = None,
        max_tokens: Optional[int] = None,
        backoff_base_sec: float = 0.5,
        settings: Optional[Settings] = None,
        key_chain: Optional[Sequence[Dict[str, Any]]] = None,
    ) -> None:
        s = settings or get_settings()
        self._settings = s
        self._explicit_model = model
        self.model = model or s.LLM_MODEL
        self.api_key = api_key if api_key is not None else s.LLM_API_KEY
        self.temperature = s.LLM_TEMPERATURE if temperature is None else temperature
        self.timeout_sec = s.AGENT_STEP_TIMEOUT_SEC if timeout_sec is None else timeout_sec
        self.max_retries = s.AGENT_MAX_RETRIES if max_retries is None else max_retries
        self.max_tokens = s.LLM_MAX_TOKENS if max_tokens is None else max_tokens
        self.backoff_base_sec = backoff_base_sec

        if key_chain is not None:
            self.key_chain: List[Dict[str, Any]] = [dict(e) for e in key_chain]
        elif api_key is not None and api_key.strip():
            prov, inferred_mod = s.infer_provider_and_model(api_key.strip(), model or "")
            self.key_chain = [
                {
                    "slot": "key_1",
                    "priority": 1,
                    "provider": prov,
                    "model": model or inferred_mod,
                    "api_key": api_key.strip(),
                }
            ]
        else:
            self.key_chain = s.get_ordered_key_chain()

        if self.key_chain and model is None:
            self.model = self.key_chain[0]["model"]

        self.last_call_meta: Dict[str, Any] = {
            "active_key_slot": "none",
            "llm_provider": "rule_fallback",
            "llm_model": "deterministic-rules",
            "actual_model": "deterministic-rules",
            "failover_attempts": [],
            "latency_ms": 0.0,
        }

    # ------------------------------------------------------------------ helpers
    def _build_messages(
        self, messages: List[Dict[str, Any]], system_prompt: Optional[str]
    ) -> List[Dict[str, Any]]:
        built: List[Dict[str, Any]] = []
        if system_prompt:
            built.append({"role": "system", "content": system_prompt})
        built.extend(messages)
        return built

    async def _call_once(
        self, kwargs: Dict[str, Any], provider: str = ""
    ) -> Tuple[Any, float]:
        start = time.perf_counter()
        call_kwargs = dict(kwargs)
        call_kwargs.setdefault("num_retries", 0)
        try:
            raw = await asyncio.wait_for(
                litellm.acompletion(**call_kwargs), timeout=self.timeout_sec
            )
            return raw, (time.perf_counter() - start) * 1000.0
        except Exception as exc:
            err_str = str(exc).lower()
            # OpenRouter free router model ID is literally `openrouter/free`, which LiteLLM
            # strips to `free` unless prefixed as `openrouter/openrouter/free`.
            if (
                provider == "openrouter"
                and call_kwargs.get("model") == "openrouter/free"
                and ("valid model" in err_str or "not found" in err_str or "badrequest" in type(exc).__name__.lower())
            ):
                retry_kw = dict(call_kwargs)
                retry_kw["model"] = "openrouter/openrouter/free"
                if "response_format" in retry_kw:
                    retry_kw.pop("response_format", None)
                start_retry = time.perf_counter()
                raw = await asyncio.wait_for(
                    litellm.acompletion(**retry_kw), timeout=self.timeout_sec
                )
                return raw, (time.perf_counter() - start_retry) * 1000.0

            # Handle LiteLLM `UnsupportedParamsError` (e.g. `response_format` or `temperature`
            # on Gemini 3.5+ / Gemini 4 models) by retrying once with `drop_params=True`.
            if "unsupportedparams" in type(exc).__name__.lower() or (
                "response_format" in call_kwargs
                and ("response_format" in err_str or "json_object" in err_str)
            ):
                retry_kw = dict(call_kwargs)
                retry_kw.pop("response_format", None)
                retry_kw["drop_params"] = True
                start_retry = time.perf_counter()
                raw = await asyncio.wait_for(
                    litellm.acompletion(**retry_kw), timeout=self.timeout_sec
                )
                return raw, (time.perf_counter() - start_retry) * 1000.0
            raise

    def _to_response(
        self,
        raw: Any,
        configured_model: str,
        latency_ms: float,
        slot: str = "none",
        provider: str = "openai",
        failover_attempts: Optional[List[Dict[str, Any]]] = None,
    ) -> LLMResponse:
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
        actual_model = str(_get(raw, "model", None) or configured_model)
        return LLMResponse(
            content=_get(message, "content", "") or "",
            tool_calls=_parse_tool_calls(_get(message, "tool_calls", None)),
            model=actual_model,
            active_key_slot=slot,
            llm_provider=provider,
            llm_model=configured_model,
            actual_model=actual_model,
            failover_attempts=list(failover_attempts or []),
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
        """Execute completion using ordered multi-key failover (`key_1..key_N`) or legacy retries."""
        built_messages = self._build_messages(messages, system_prompt)

        # Path 1: Multi-key ordered failover chain (1..10 configured slots)
        if self.key_chain:
            all_secrets = [e.get("api_key", "") for e in self.key_chain]
            failover_attempts: List[Dict[str, Any]] = []
            last_error = "unknown error"

            for entry in self.key_chain:
                slot = str(entry["slot"])
                provider = str(entry["provider"])
                primary_slot_model = str(model or self._explicit_model or entry["model"])
                backup_models: List[str] = (
                    []
                    if (model or self._explicit_model)
                    else [str(m) for m in (entry.get("backup_models") or []) if str(m)]
                )
                candidate_models = [primary_slot_model, *backup_models]

                for m_idx, slot_model in enumerate(candidate_models):
                    kwargs: Dict[str, Any] = {
                        "model": slot_model,
                        "messages": built_messages,
                        "temperature": self.temperature,
                        "max_tokens": self.max_tokens,
                        "api_key": entry["api_key"],
                        **extra,
                    }
                    if tools:
                        kwargs["tools"] = tools

                    try:
                        raw, latency_ms = await self._call_once(kwargs, provider=provider)
                        resp = self._to_response(
                            raw,
                            configured_model=slot_model,
                            latency_ms=latency_ms,
                            slot=slot,
                            provider=provider,
                            failover_attempts=failover_attempts,
                        )
                        self.last_call_meta = {
                            "active_key_slot": slot,
                            "llm_provider": provider,
                            "llm_model": slot_model,
                            "actual_model": resp.actual_model,
                            "failover_attempts": list(failover_attempts),
                            "latency_ms": round(latency_ms, 2),
                        }
                        _emit_runtime_log(
                            f"[LLM CALL] slot={slot} provider={provider} model={slot_model} "
                            f"actual_model={resp.actual_model} status=SUCCESS "
                            f"latency_ms={latency_ms:.2f} tokens={resp.total_tokens} "
                            f"failover_count={len(failover_attempts)}"
                        )
                        return resp
                    except asyncio.TimeoutError:
                        reason = "TimeoutError"
                        last_error = f"TimeoutError: timeout after {self.timeout_sec}s"
                    except Exception as exc:  # noqa: BLE001
                        reason = type(exc).__name__
                        last_error = _scrub_secrets(f"{reason}: {exc}", all_secrets)

                    failover_attempts.append(
                        {
                            "slot": slot,
                            "provider": provider,
                            "model": slot_model,
                            "status": "FAILED",
                            "reason": reason,
                        }
                    )

                    # Only try a backup free model on the SAME key when the failure is an
                    # endpoint/model availability error (503/404/502). On 429 quota, timeout,
                    # or auth errors, jump immediately to the next configured API key slot!
                    has_more_models_on_key = (m_idx + 1) < len(candidate_models)
                    is_model_endpoint_err = any(
                        tok in reason.lower()
                        for tok in ("serviceunavailable", "notfound", "badgateway", "internalserver")
                    )
                    if has_more_models_on_key and is_model_endpoint_err:
                        next_m = candidate_models[m_idx + 1]
                        _emit_runtime_log(
                            f"[LLM MODEL SWITCH] slot={slot} provider={provider} "
                            f"failed_model={slot_model} reason={reason} -> trying backup_model={next_m}",
                            level=logging.WARNING,
                        )
                        continue

                    _emit_runtime_log(
                        f"[LLM FAILOVER] slot={slot} provider={provider} model={slot_model} "
                        f"status=FAILED reason={reason} -> trying next configured key",
                        level=logging.WARNING,
                    )
                    break

            _emit_runtime_log(
                f"[LLM FALLBACK] all_configured_keys_exhausted (tried={len(self.key_chain)}) "
                "-> activating deterministic rule_fallback",
                level=logging.WARNING,
            )
            self.last_call_meta = {
                "active_key_slot": "none",
                "llm_provider": "rule_fallback",
                "llm_model": "deterministic-rules",
                "actual_model": "deterministic-rules",
                "failover_attempts": list(failover_attempts),
                "latency_ms": 0.0,
            }
            raise LLMCallError(
                f"LLM call failed across {len(self.key_chain)} configured key(s): {last_error}",
                attempts=len(self.key_chain),
                last_error=last_error,
                failover_attempts=failover_attempts,
            )

        # Path 2: Unkeyed / mocked unit-test single-model path with bounded retries
        use_model = model or self.model
        use_provider = use_model.split("/")[0] if "/" in use_model else "openai"
        kwargs = {
            "model": use_model,
            "messages": built_messages,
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
                raw, latency_ms = await self._call_once(kwargs, provider=use_provider)
                resp = self._to_response(
                    raw,
                    configured_model=use_model,
                    latency_ms=latency_ms,
                    slot="mock_or_env",
                    provider=use_provider,
                    failover_attempts=[],
                )
                self.last_call_meta = {
                    "active_key_slot": resp.active_key_slot,
                    "llm_provider": resp.llm_provider,
                    "llm_model": resp.llm_model,
                    "actual_model": resp.actual_model,
                    "failover_attempts": [],
                    "latency_ms": round(latency_ms, 2),
                }
                return resp
            except asyncio.TimeoutError:
                last_error = f"timeout after {self.timeout_sec}s"
            except Exception as exc:  # noqa: BLE001
                last_error = _scrub_secrets(
                    f"{type(exc).__name__}: {exc}",
                    [self.api_key] if self.api_key else [],
                )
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
        """Completion forced to valid JSON matching `response_model`."""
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
                    failover_attempts=exc.failover_attempts,
                ) from exc

            totals.model = resp.model
            totals.active_key_slot = resp.active_key_slot
            totals.llm_provider = resp.llm_provider
            totals.llm_model = resp.llm_model
            totals.actual_model = resp.actual_model
            totals.failover_attempts = list(resp.failover_attempts)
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
            failover_attempts=totals.failover_attempts,
        )


def resolve_runtime_llm_client(
    llm_client: Optional[Any] = None,
    settings: Optional[Settings] = None,
) -> Optional[Any]:
    """Return `llm_client` if explicitly supplied, else auto-instantiate when live keys exist."""
    if llm_client is False:
        return None
    if llm_client is not None:
        return llm_client
    s = settings or get_settings()
    if s.is_live_llm_enabled():
        return LLMClient(settings=s)
    return None
