"""Centralized Pydantic Settings, 3-tier DB failover config & 10-slot free-model selector."""

from __future__ import annotations

from functools import lru_cache
import os
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit

from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

_ROOT_ENV = Path(__file__).resolve().parent.parent / ".env"

_PLACEHOLDER_KEYS = frozenset(
    {
        "",
        "your_key_here",
        "changeme",
        "change_me",
        "none",
        "null",
        "disabled",
    }
)

# ============================================================================
# Curated Multi-Provider Free-Tier & Paid Model Catalogs (Nov 2026 Verified)
# ============================================================================
# Google AI Studio Free Tier text/agentic models (excludes paid-only Gemini 4
# Carbon/Argon/Neon, Gemini 3.1 Pro, Genie 4, Omni video, TTS/Audio/Image, and
# deprecated 2.0 / 2.5 endpoints).
PROVIDER_FREE_MODEL_POOLS: dict[str, tuple[str, ...]] = {
    "gemini": (
        "gemini/gemini-3.5-flash-lite",  # Fast high-throughput agentic Flash-Lite (Free Tier)
        "gemini/gemini-4-hydrogen",      # Frontier Gemini 4 coding & agentic model (Free Tier, 1M ctx)
        "gemini/gemini-3.8-flash",       # Autonomous enterprise agent Flash (Free Tier)
        "gemini/gemini-3.1-flash-lite",  # Cost-efficient high-volume Flash-Lite (Free Tier)
        "gemini/gemini-3.6-flash",       # Stable general agentic Flash (Free Tier)
        "gemini/gemini-3-flash-preview", # Gemini 3 Flash baseline (Free Tier)
        "gemini/gemma-4-31b-it",         # Open Gemma 4 31B IT on AI Studio (Free Tier)
        "gemini/gemma-4-26b-a4b-it",     # Open Gemma 4 26B MoE IT on AI Studio (Free Tier)
    ),
    "groq": (
        "groq/openai/gpt-oss-120b",      # Flagship 120B open reasoning/coding model
        "groq/qwen/qwen3.8-27b",         # Ultra-low-latency Qwen 3.8 27B agentic model
        "groq/openai/gpt-oss-20b",       # Fast 20B open model
        "groq/allam-2-7b",               # Lightweight 7B fallback
    ),
    "openrouter": (
        "openrouter/nvidia/nemotron-3.5-lightning:free",      # Fast Nemotron 3.5 Lightning Free
        "openrouter/google/gemma-4-26b-a4b-it:free",          # Gemma 4 26B MoE Free
        "openrouter/nvidia/nemotron-3-ultra-550b-a55b:free",  # Nemotron 3 Ultra 550B MoE Free
        "openrouter/google/gemma-4-31b-it:free",              # Gemma 4 31B IT Free
        "openrouter/inclusionai/ling-3.2-flash:free",         # Ling 3.2 Flash Free
        "openrouter/baidu/ernie-5.5-flash-preview:free",      # ERNIE 5.5 Flash Free
        "openrouter/free",                                    # OpenRouter dynamic free router
    ),
    "anthropic": (
        "anthropic/claude-3-5-haiku-latest",
        "anthropic/claude-3-5-sonnet-latest",
    ),
    "openai": (
        "gpt-4o-mini",
        "gpt-4o",
    ),
}

PROVIDER_PAID_MODEL_POOLS: dict[str, tuple[str, ...]] = {
    "gemini": (
        "gemini/gemini-4-carbon",
        "gemini/gemini-4-neon",
        "gemini/gemini-4-argon",
        "gemini/gemini-3.1-pro-preview",
    ),
    "anthropic": (
        "anthropic/claude-3-5-sonnet-latest",
        "anthropic/claude-3-5-haiku-latest",
    ),
    "openai": (
        "gpt-4o",
        "gpt-4o-mini",
    ),
}

# Paid-only model identifiers (not available on Google AI Studio Free Tier or free routers)
PAID_ONLY_MODELS: frozenset[str] = frozenset(
    {
        "gemini/gemini-4-carbon",
        "gemini/gemini-4-neon",
        "gemini/gemini-4-argon",
        "gemini/gemini-3.1-pro-preview",
        "gemini/gemini-3.1-pro-preview-customtools",
        "gemini/genie-4",
        "gemini/gemini-omni-1.2-flash",
        "gemini/gemini-omni-1.1-flash",
        "anthropic/claude-3-5-sonnet-latest",
        "anthropic/claude-3-5-haiku-latest",
        "gpt-4o",
        "gpt-4o-mini",
    }
)

# Official Gemini deprecation & shutdown migration map (effective Dec 2026)
DEPRECATED_MODEL_MIGRATIONS: dict[str, str] = {
    "gemini/gemini-2.5-flash": "gemini/gemini-3.5-flash-lite",
    "gemini-2.5-flash": "gemini/gemini-3.5-flash-lite",
    "gemini/gemini-2.5-pro": "gemini/gemini-3.8-flash",
    "gemini-2.5-pro": "gemini/gemini-3.8-flash",
    "gemini/gemini-2.0-flash": "gemini/gemini-3.5-flash-lite",
    "gemini-2.0-flash": "gemini/gemini-3.5-flash-lite",
    "gemini/gemini-2.0-flash-lite": "gemini/gemini-3.5-flash-lite",
    "gemini-2.0-flash-lite": "gemini/gemini-3.5-flash-lite",
    "gemini/gemini-3.1-flash-lite-preview": "gemini/gemini-3.1-flash-lite",
    "gemini-3.1-flash-lite-preview": "gemini/gemini-3.1-flash-lite",
    "gemini/gemini-3-pro-preview": "gemini/gemini-3.8-flash",
    "gemini-3-pro-preview": "gemini/gemini-3.8-flash",
    "groq/llama-3.3-70b-versatile": "groq/openai/gpt-oss-120b",
}

# Smart per-slot profile aliases usable in `LLM_MODEL_1..10`
PROVIDER_PROFILE_ALIASES: dict[str, dict[str, str]] = {
    "free-fast": {
        "gemini": "gemini/gemini-3.5-flash-lite",
        "groq": "groq/qwen/qwen3.8-27b",
        "openrouter": "openrouter/nvidia/nemotron-3.5-lightning:free",
        "anthropic": "anthropic/claude-3-5-haiku-latest",
        "openai": "gpt-4o-mini",
    },
    "free-smart": {
        "gemini": "gemini/gemini-4-hydrogen",
        "groq": "groq/openai/gpt-oss-120b",
        "openrouter": "openrouter/nvidia/nemotron-3-ultra-550b-a55b:free",
        "anthropic": "anthropic/claude-3-5-sonnet-latest",
        "openai": "gpt-4o",
    },
    "free-reasoning": {
        "gemini": "gemini/gemini-4-hydrogen",
        "groq": "groq/openai/gpt-oss-120b",
        "openrouter": "openrouter/nvidia/nemotron-3-ultra-550b-a55b:free",
        "anthropic": "anthropic/claude-3-5-sonnet-latest",
        "openai": "gpt-4o",
    },
    "free-agent": {
        "gemini": "gemini/gemini-3.8-flash",
        "groq": "groq/openai/gpt-oss-120b",
        "openrouter": "openrouter/google/gemma-4-31b-it:free",
        "anthropic": "anthropic/claude-3-5-sonnet-latest",
        "openai": "gpt-4o-mini",
    },
    "paid-frontier": {
        "gemini": "gemini/gemini-4-carbon",
        "groq": "groq/openai/gpt-oss-120b",
        "openrouter": "openrouter/nvidia/nemotron-3-ultra-550b-a55b:free",
        "anthropic": "anthropic/claude-3-5-sonnet-latest",
        "openai": "gpt-4o",
    },
    "paid-fast": {
        "gemini": "gemini/gemini-4-argon",
        "groq": "groq/qwen/qwen3.8-27b",
        "openrouter": "openrouter/nvidia/nemotron-3.5-lightning:free",
        "anthropic": "anthropic/claude-3-5-haiku-latest",
        "openai": "gpt-4o-mini",
    },
}


def _is_placeholder_key(raw: str) -> bool:
    val = (raw or "").strip()
    if not val:
        return True
    if val.lower() in _PLACEHOLDER_KEYS:
        return True
    if val.startswith("<") or val.endswith(">"):
        return True
    return False


def parse_db_url_info(raw_url: str) -> dict[str, str]:
    """Parse any SQLite or PostgreSQL URL safely without exposing credentials."""
    cleaned = (raw_url or "").strip()
    lower_url = cleaned.lower()
    if lower_url.startswith("sqlite") or not cleaned:
        if ":memory:" in lower_url:
            db_name = ":memory:"
            host = "in_memory"
        else:
            path_part = cleaned.split("///", 1)[-1].split("?", 1)[0]
            db_name = Path(path_part).name if path_part else "zentio.db"
            host = "local_file"
        return {
            "dialect": "sqlite",
            "provider": "sqlite",
            "host": host,
            "database": db_name,
        }

    parsed = urlsplit(cleaned)
    hostname = parsed.hostname or "localhost"
    db_name = (parsed.path or "").lstrip("/") or "postgres"
    provider = "neon" if "neon.tech" in hostname.lower() else "postgresql"
    return {
        "dialect": "postgresql",
        "provider": provider,
        "host": hostname,
        "database": db_name,
    }


def detect_provider_from_key(api_key: str, default_model: str = "gemini/gemini-3.5-flash-lite") -> str:
    """Detect LLM provider identifier strictly from API key prefix (zero secret leakage)."""
    key = (api_key or "").strip()
    if key.startswith("gsk_"):
        return "groq"
    if key.startswith("sk-or-"):
        return "openrouter"
    if key.startswith("AIza") or key.startswith("AQ."):
        return "gemini"
    if key.startswith("sk-ant-"):
        return "anthropic"
    if key.startswith("sk-"):
        return "openai"
    return default_model.split("/")[0] if "/" in default_model else "openai"


def infer_provider_from_model(model_str: str) -> str:
    """Infer provider identifier from a LiteLLM model string."""
    lower_m = (model_str or "").strip().lower()
    for prefix in ("gemini/", "groq/", "openrouter/", "anthropic/", "openai/"):
        if lower_m.startswith(prefix):
            return prefix.rstrip("/")
    if lower_m.startswith("gpt-"):
        return "openai"
    if lower_m.startswith("gemini-") or lower_m.startswith("gemma-"):
        return "gemini"
    return model_str.split("/")[0] if "/" in model_str else "openai"


class Settings(BaseSettings):
    """Runtime settings loaded from environment variables and root `.env`."""

    model_config = SettingsConfigDict(
        env_file=(_ROOT_ENV, ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    # 1. 3-Tier Database Failover Chain: 1st Neon -> 2nd Local -> 3rd DB_FAIL
    NEON_DATABASE_URL: str = ""
    DATABASE_URL: str = "sqlite+aiosqlite:///./zentio.db"
    LOCAL_DATABASE_URL: str = "sqlite+aiosqlite:///./zentio.db"
    DB_FAILOVER_ENABLED: bool = True
    DB_CONNECT_TIMEOUT_SEC: float = 8.0
    DEFAULT_TENANT_ID: str = "tenant_demo"

    # 2. Ordered 10-Slot Multi-Provider LLM Key Chain & Per-Slot Model / Alias Selectors
    LLM_API_KEY_1: str = ""
    LLM_API_KEY_2: str = ""
    LLM_API_KEY_3: str = ""
    LLM_API_KEY_4: str = ""
    LLM_API_KEY_5: str = ""
    LLM_API_KEY_6: str = ""
    LLM_API_KEY_7: str = ""
    LLM_API_KEY_8: str = ""
    LLM_API_KEY_9: str = ""
    LLM_API_KEY_10: str = ""

    LLM_MODEL_1: str = ""
    LLM_MODEL_2: str = ""
    LLM_MODEL_3: str = ""
    LLM_MODEL_4: str = ""
    LLM_MODEL_5: str = ""
    LLM_MODEL_6: str = ""
    LLM_MODEL_7: str = ""
    LLM_MODEL_8: str = ""
    LLM_MODEL_9: str = ""
    LLM_MODEL_10: str = ""

    # Model Selection Strategy across Slots 1..10:
    # - `provider_round_robin` (default): 1st key of a provider gets pool[0], 2nd key of same
    #   provider gets pool[1], ..., distributing up to 10 keys across distinct free models!
    # - `primary_first`: every auto-configured key of a provider starts with pool[0].
    LLM_MODEL_SELECTION_STRATEGY: str = "provider_round_robin"
    LLM_AUTO_MIGRATE_DEPRECATED: bool = True
    LLM_MODELS_PER_KEY: int = 2

    # Backward-Compatible Provider Keys & Default LLM Configuration
    GEMINI_API_KEY: str = ""
    GROQ_API_KEY: str = ""
    OPENROUTER_API_KEY: str = ""
    LLM_API_KEY: str = ""
    LLM_MODEL: str = "gemini/gemini-3.5-flash-lite"
    LLM_FALLBACK_MODELS: str = (
        "groq/openai/gpt-oss-120b,groq/qwen/qwen3.8-27b,"
        "openrouter/nvidia/nemotron-3.5-lightning:free"
    )
    LLM_TEMPERATURE: float = 0.0
    LLM_MAX_TOKENS: int = 2048
    MAX_COST_USD_PER_CASE: float = 0.25

    # SaaS Runtime & CORS
    APP_ENV: str = ""
    ENVIRONMENT: str = ""
    DEMO_MODE: bool = True
    CORS_ORIGINS: str = "*"

    # Agent Orchestrator Limits
    AGENT_STEP_TIMEOUT_SEC: int = 20
    AGENT_MAX_RETRIES: int = 2
    AGENT_MAX_STEPS: int = 8

    # ERP Business Rules & Safety Thresholds
    DISCOUNT_POLICY_MAX_PCT: float = 10.0
    GRN_OVER_RECEIPT_TOLERANCE_PCT: float = 5.0
    PO_APPROVAL_COST_THRESHOLD: float = 1000.0
    CONFIDENCE_APPROVAL_THRESHOLD: float = 0.75

    # SaaS Base Package (`core_full`) Per-Role Seat Quotas
    # Zentio Platform Owner (`DEFAULT_TENANT_ID`) has unlimited seats across all roles.
    BASE_PLAN_MAX_ADMIN: int = 1
    BASE_PLAN_MAX_MANAGER: int = 2
    BASE_PLAN_MAX_PURCHASING_OFFICER: int = 2
    BASE_PLAN_MAX_STOREKEEPER: int = 2
    BASE_PLAN_MAX_CASHIER: int = 3

    # SaaS Subscription Billing, WhatsApp Manual Deposit & PayHere Integration
    SAAS_WHATSAPP_NUMBER: str = "+94766055480"
    SAAS_MONTHLY_PRICE_LKR: float = 14900.0
    PAYHERE_ENABLED: bool = False
    PAYHERE_SANDBOX: bool = True
    PAYHERE_MERCHANT_ID: str = ""
    PAYHERE_MERCHANT_SECRET: str = ""
    PAYHERE_NOTIFY_URL: str = ""
    PAYHERE_RETURN_URL: str = ""
    PAYHERE_CANCEL_URL: str = ""

    # Observability & Logging
    TRACE_LOG_PATH: str = "logs/traces.jsonl"
    LOG_LEVEL: str = "INFO"

    # Authentication & JWT
    JWT_SECRET: str = "change_me_in_prod"
    JWT_ALGORITHM: str = "HS256"
    JWT_EXPIRE_MINUTES: int = 480

    # POS / X-Printer Receipt Company Metadata
    COMPANY_NAME: str = "Zentio ERP Retail Solutions"
    COMPANY_ADDRESS: str = "No. 42, Innovation Way, Colombo 03, Sri Lanka"
    COMPANY_PHONE: str = "+94 11 234 5678"
    COMPANY_EMAIL: str = "zentioerp@gmail.com"

    # Email / SMTP Login Notification Settings
    SMTP_HOST: str = ""
    SMTP_PORT: int = 587
    SMTP_USERNAME: str = ""
    SMTP_PASSWORD: str = ""
    SMTP_FROM_EMAIL: str = "noreply@zentio-erp.io"
    SMTP_FROM_NAME: str = "Zentio ERP Security"
    SMTP_USE_TLS: bool = True
    LOGIN_EMAIL_ENABLED: bool = True
    LOGIN_EMAIL_LOG_PATH: str = "logs/login_emails.jsonl"

    @field_validator(
        "DB_FAILOVER_ENABLED",
        "LLM_AUTO_MIGRATE_DEPRECATED",
        "DEMO_MODE",
        "SMTP_USE_TLS",
        "LOGIN_EMAIL_ENABLED",
        "PAYHERE_ENABLED",
        "PAYHERE_SANDBOX",
        mode="before",
    )
    @classmethod
    def _clean_bool_env(cls, value: Any) -> Any:
        """Strip whitespace and stray trailing punctuation (e.g. 'true.') on boolean env vars."""
        if isinstance(value, str):
            return value.strip().rstrip(".,;").strip()
        return value

    # ------------------------------------------------------------------ DB helpers
    def get_primary_db_url(self) -> str:
        """Return Tier-1 primary DB URL (`NEON_DATABASE_URL` if set, else `DATABASE_URL`)."""
        neon_url = (self.NEON_DATABASE_URL or "").strip()
        if not _is_placeholder_key(neon_url):
            return neon_url
        return (self.DATABASE_URL or "").strip()

    def get_db_candidates(self) -> list[dict[str, Any]]:
        """Build ordered DB failover candidates: `1st Neon/Primary -> 2nd Local -> DB_FAIL`."""
        candidates: list[dict[str, Any]] = []
        seen_urls: set[str] = set()

        primary_url = self.get_primary_db_url()
        if not _is_placeholder_key(primary_url):
            info = parse_db_url_info(primary_url)
            tier_name = (
                "neon"
                if info["provider"] == "neon" or not _is_placeholder_key(self.NEON_DATABASE_URL)
                else ("local" if info["dialect"] == "sqlite" else "primary")
            )
            seen_urls.add(primary_url)
            candidates.append(
                {
                    "tier": tier_name,
                    "priority": 1,
                    "url": primary_url,
                    **info,
                }
            )

        local_url = (self.LOCAL_DATABASE_URL or "").strip()
        if (
            self.DB_FAILOVER_ENABLED
            and not _is_placeholder_key(local_url)
            and local_url not in seen_urls
        ):
            local_info = parse_db_url_info(local_url)
            candidates.append(
                {
                    "tier": "local",
                    "priority": len(candidates) + 1,
                    "url": local_url,
                    **local_info,
                }
            )

        return candidates

    def get_db_info(self) -> dict[str, str]:
        """Parse primary configured DB URL safely without exposing any credentials."""
        return parse_db_url_info(self.get_primary_db_url())

    # --------------------------------------------------------------- Model selector
    def _normalize_or_migrate_model(self, raw_model: str, provider_hint: str) -> tuple[str, bool]:
        """Normalize bare Gemini model names and optionally migrate deprecated endpoints."""
        cleaned = (raw_model or "").strip()
        if cleaned.lower().startswith(("gemini-", "gemma-")):
            cleaned = f"gemini/{cleaned}"
        if self.LLM_AUTO_MIGRATE_DEPRECATED and cleaned in DEPRECATED_MODEL_MIGRATIONS:
            return DEPRECATED_MODEL_MIGRATIONS[cleaned], True
        if "/" not in cleaned and provider_hint in ("gemini", "groq", "openrouter", "anthropic"):
            cleaned = f"{provider_hint}/{cleaned}"
        return cleaned, False

    def select_slot_model_spec(
        self,
        api_key: str,
        explicit_model: str = "",
        provider_occurrence_index: int = 0,
    ) -> dict[str, Any]:
        """Resolve `(provider, model, backup_models, tier, selection_mode)` for a key slot.

        Selection Hierarchy for Slots `1..10`:
        1. Smart Profile Alias (`free-fast`, `free-smart`, `free-agent`, `paid-frontier`, `paid-fast`)
        2. Explicit Model Override (`LLM_MODEL_N`, with optional deprecated-endpoint auto-migration)
        3. Provider-Aware Free-Model Pool Rotation (`provider_round_robin` or `primary_first`),
           distributing multiple keys of the same provider across distinct verified free models
           and attaching intra-key backup free models for 503/404 resilience.
        """
        detected_provider = detect_provider_from_key(
            api_key, default_model=self.LLM_MODEL or "gemini/gemini-3.5-flash-lite"
        )
        raw_spec = (explicit_model or "").strip()
        spec_lower = raw_spec.lower()

        # Case 1: Smart profile alias
        if spec_lower in PROVIDER_PROFILE_ALIASES:
            alias_map = PROVIDER_PROFILE_ALIASES[spec_lower]
            chosen = alias_map.get(detected_provider, PROVIDER_FREE_MODEL_POOLS["gemini"][0])
            provider = infer_provider_from_model(chosen)
            selection_mode = f"profile_alias:{spec_lower}"
        # Case 2: Explicit LiteLLM model override (when not blank / `auto`)
        elif raw_spec and spec_lower != "auto":
            normalized, migrated = self._normalize_or_migrate_model(raw_spec, detected_provider)
            provider = infer_provider_from_model(normalized)
            chosen = normalized
            selection_mode = "deprecated_migrated" if migrated else "explicit_override"
        # Case 3: Automatic Free-Model Pool selection across 1..10 slots
        else:
            provider = detected_provider
            pool = PROVIDER_FREE_MODEL_POOLS.get(provider)
            if pool:
                strategy = (self.LLM_MODEL_SELECTION_STRATEGY or "provider_round_robin").strip().lower()
                idx = (provider_occurrence_index % len(pool)) if strategy == "provider_round_robin" else 0
                chosen = pool[idx]
                selection_mode = (
                    "auto_pool_rotation" if strategy == "provider_round_robin" else "auto_primary_first"
                )
            else:
                chosen, _ = self._normalize_or_migrate_model(
                    self.LLM_MODEL or "gemini/gemini-3.5-flash-lite", provider
                )
                selection_mode = "default_model"

        # Attach secondary free backup models from the same provider (excluding primary)
        free_pool = list(PROVIDER_FREE_MODEL_POOLS.get(provider, ()))
        max_backups = max(0, int(self.LLM_MODELS_PER_KEY) - 1)
        backup_models = [m for m in free_pool if m != chosen][:max_backups]
        tier = "paid" if chosen in PAID_ONLY_MODELS or provider in ("anthropic", "openai") else "free"

        return {
            "provider": provider,
            "model": chosen,
            "backup_models": backup_models,
            "tier": tier,
            "selection_mode": selection_mode,
        }

    def infer_provider_and_model(
        self,
        api_key: str,
        explicit_model: str = "",
        provider_occurrence_index: int = 0,
    ) -> tuple[str, str]:
        """Infer `(provider, litellm_model)` from an explicit override, alias, or API key prefix."""
        spec = self.select_slot_model_spec(
            api_key=api_key,
            explicit_model=explicit_model,
            provider_occurrence_index=provider_occurrence_index,
        )
        return (spec["provider"], spec["model"])

    def get_ordered_key_chain(self) -> list[dict[str, Any]]:
        """Return ordered list of populated LLM key slots (`key_1..key_10`, or legacy keys)."""
        chain: list[dict[str, Any]] = []
        provider_counts: dict[str, int] = {}

        for slot_num in range(1, 11):
            raw_key = getattr(self, f"LLM_API_KEY_{slot_num}", "") or ""
            key = raw_key.strip()
            if _is_placeholder_key(key):
                continue
            explicit_model = (getattr(self, f"LLM_MODEL_{slot_num}", "") or "").strip()
            detected_prov = detect_provider_from_key(
                key, default_model=self.LLM_MODEL or "gemini/gemini-3.5-flash-lite"
            )
            occ_idx = provider_counts.get(detected_prov, 0)
            spec = self.select_slot_model_spec(
                api_key=key,
                explicit_model=explicit_model,
                provider_occurrence_index=occ_idx,
            )
            provider = spec["provider"]
            provider_counts[provider] = provider_counts.get(provider, 0) + 1

            chain.append(
                {
                    "slot": f"key_{slot_num}",
                    "priority": len(chain) + 1,
                    "provider": provider,
                    "provider_slot_index": provider_counts[provider],
                    "model": spec["model"],
                    "backup_models": spec["backup_models"],
                    "tier": spec["tier"],
                    "selection_mode": spec["selection_mode"],
                    "api_key": key,
                }
            )

        if chain:
            return chain

        # Legacy fallback chain when 0 numbered slots (LLM_API_KEY_1..10) are set
        legacy_candidates = [
            ("legacy_gemini", self.GEMINI_API_KEY, "gemini/gemini-3.5-flash-lite"),
            ("legacy_groq", self.GROQ_API_KEY, "groq/openai/gpt-oss-120b"),
            ("legacy_openrouter", self.OPENROUTER_API_KEY, "openrouter/nvidia/nemotron-3.5-lightning:free"),
            ("legacy_default", self.LLM_API_KEY, ""),
        ]
        seen_keys: set[str] = set()
        for slot_label, raw_key, fallback_model in legacy_candidates:
            key = (raw_key or "").strip()
            if _is_placeholder_key(key) or key in seen_keys:
                continue
            seen_keys.add(key)
            explicit_m = (
                fallback_model
                if fallback_model
                and not key.startswith(("gsk_", "sk-or-", "AIza", "AQ.", "sk-ant-", "sk-"))
                else ""
            )
            occ_idx = provider_counts.get(detect_provider_from_key(key), 0)
            spec = self.select_slot_model_spec(
                api_key=key,
                explicit_model=explicit_m,
                provider_occurrence_index=occ_idx,
            )
            prov = spec["provider"]
            provider_counts[prov] = provider_counts.get(prov, 0) + 1
            chain.append(
                {
                    "slot": slot_label,
                    "priority": len(chain) + 1,
                    "provider": prov,
                    "provider_slot_index": provider_counts[prov],
                    "model": spec["model"],
                    "backup_models": spec["backup_models"],
                    "tier": spec["tier"],
                    "selection_mode": spec["selection_mode"],
                    "api_key": key,
                }
            )
        return chain

    def get_model_catalog_summary(self) -> dict[str, Any]:
        """Return sanitized catalog summary of curated free-tier model pools & aliases."""
        return {
            "selection_strategy": self.LLM_MODEL_SELECTION_STRATEGY,
            "models_per_key": self.LLM_MODELS_PER_KEY,
            "auto_migrate_deprecated": self.LLM_AUTO_MIGRATE_DEPRECATED,
            "supported_profile_aliases": sorted(PROVIDER_PROFILE_ALIASES.keys()),
            "free_model_pools": {
                prov: list(models)
                for prov, models in PROVIDER_FREE_MODEL_POOLS.items()
                if prov in ("gemini", "groq", "openrouter")
            },
        }

    def has_live_llm_keys(self) -> bool:
        """Return True if at least one non-placeholder LLM API key is configured."""
        return len(self.get_ordered_key_chain()) > 0

    def is_live_llm_enabled(self) -> bool:
        """Return True when live keys exist and `DISABLE_LIVE_LLM` is not active."""
        disabled = os.environ.get("DISABLE_LIVE_LLM", "").strip().lower() in {
            "1",
            "true",
            "yes",
        }
        return (not disabled) and self.has_live_llm_keys()

    def get_cors_origins_list(self) -> list[str]:
        """Parse `CORS_ORIGINS` comma-separated string into a list of origins."""
        raw = (self.CORS_ORIGINS or "*").strip()
        if raw == "*" or not raw:
            return ["*"]
        return [o.strip() for o in raw.split(",") if o.strip()]

    def get_runtime_profile(self) -> str:
        """Detect active runtime environment profile (`TEST (PYTEST)` / `PRODUCTION` / `DEMO / DEV`)."""
        env_label = (
            os.environ.get("APP_ENV")
            or os.environ.get("ENVIRONMENT")
            or self.APP_ENV
            or self.ENVIRONMENT
            or ""
        ).strip().lower()
        disable_live = os.environ.get("DISABLE_LIVE_LLM", "").strip().lower() in {
            "1",
            "true",
            "yes",
        }
        if (
            os.environ.get("PYTEST_CURRENT_TEST")
            or disable_live
            or env_label in ("test", "testing")
        ):
            return "TEST (PYTEST)"
        if env_label in ("prod", "production") or not self.DEMO_MODE:
            return "PRODUCTION"
        return "DEMO / DEV"

    # -------------------------------------------------------- SaaS Seat Quotas
    def is_platform_owner_tenant(self, tenant_id: str) -> bool:
        """Return True if `tenant_id` is the Zentio platform owner workspace (`unlimited` seats)."""
        return (tenant_id or "").strip() == self.DEFAULT_TENANT_ID

    def get_base_package_role_caps(self) -> dict[str, int]:
        """Return per-role maximum seat caps for Base Package (`core_full`) business tenants."""
        return {
            "Admin": int(self.BASE_PLAN_MAX_ADMIN),
            "Manager": int(self.BASE_PLAN_MAX_MANAGER),
            "Purchasing_Officer": int(self.BASE_PLAN_MAX_PURCHASING_OFFICER),
            "Storekeeper": int(self.BASE_PLAN_MAX_STOREKEEPER),
            "Cashier": int(self.BASE_PLAN_MAX_CASHIER),
        }

    def get_tenant_role_seat_caps(
        self, tenant_id: str, plan_code: str = "core_full"
    ) -> dict[str, int | None]:
        """Return role -> max seat cap for `tenant_id` (`None` means unlimited for platform owner)."""
        if self.is_platform_owner_tenant(tenant_id):
            return {
                "Admin": None,
                "Manager": None,
                "Purchasing_Officer": None,
                "Storekeeper": None,
                "Cashier": None,
            }
        # Base package (`core_full`) and standard self-registered tenants use per-role seat caps
        _ = plan_code
        caps = self.get_base_package_role_caps()
        return {role_name: cap for role_name, cap in caps.items()}


BASE_PACKAGE_ROLE_SEAT_CAPS: dict[str, int] = {
    "Admin": 1,
    "Manager": 2,
    "Purchasing_Officer": 2,
    "Storekeeper": 2,
    "Cashier": 3,
}


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    """Return a cached singleton `Settings` instance."""
    return Settings()
