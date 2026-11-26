"""Centralized Pydantic Settings configuration for Zentio ERP."""

from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

_ROOT_ENV = Path(__file__).resolve().parent.parent / ".env"


class Settings(BaseSettings):
    """Runtime settings loaded from environment variables and root `.env`."""

    model_config = SettingsConfigDict(
        env_file=(_ROOT_ENV, ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    # Database & Multi-Tenancy
    DATABASE_URL: str = "sqlite+aiosqlite:///./zentio.db"
    DEFAULT_TENANT_ID: str = "tenant_demo"

    # LLM Configuration
    LLM_API_KEY: str = ""
    LLM_MODEL: str = "gemini/gemini-2.5-flash"
    LLM_TEMPERATURE: float = 0.0
    LLM_MAX_TOKENS: int = 2048
    MAX_COST_USD_PER_CASE: float = 0.25

    # Agent Orchestrator Limits
    AGENT_STEP_TIMEOUT_SEC: int = 20
    AGENT_MAX_RETRIES: int = 2
    AGENT_MAX_STEPS: int = 8

    # ERP Business Rules & Safety Thresholds
    DISCOUNT_POLICY_MAX_PCT: float = 10.0
    GRN_OVER_RECEIPT_TOLERANCE_PCT: float = 5.0
    PO_APPROVAL_COST_THRESHOLD: float = 1000.0
    CONFIDENCE_APPROVAL_THRESHOLD: float = 0.75

    # Observability & Logging
    TRACE_LOG_PATH: str = "logs/traces.jsonl"
    LOG_LEVEL: str = "INFO"

    # Authentication & JWT
    JWT_SECRET: str = "change_me_in_prod"
    JWT_ALGORITHM: str = "HS256"
    JWT_EXPIRE_MINUTES: int = 480


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    """Return a cached singleton `Settings` instance."""
    return Settings()
