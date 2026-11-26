"""Pytest configuration isolating unit tests from local `.env` secrets & cloud DBs."""

from __future__ import annotations

import os
import tempfile
from pathlib import Path

# Isolate unit tests BEFORE any `project.*` module initializes its default SQLAlchemy engine
# or reads live `.env` API keys. Individual tests can override via `monkeypatch.setenv` +
# `get_settings.cache_clear()`.
_TEST_DEFAULT_DB = Path(tempfile.gettempdir()) / "zentio_pytest_default.db"
os.environ["NEON_DATABASE_URL"] = ""
os.environ["DATABASE_URL"] = f"sqlite+aiosqlite:///{_TEST_DEFAULT_DB.as_posix()}"
os.environ["LOCAL_DATABASE_URL"] = f"sqlite+aiosqlite:///{_TEST_DEFAULT_DB.as_posix()}"
os.environ["DISABLE_LIVE_LLM"] = "1"
os.environ["DISABLE_LIVE_EMAIL"] = "1"
os.environ["SMTP_HOST"] = ""

for _slot in range(1, 11):
    os.environ[f"LLM_API_KEY_{_slot}"] = ""
    os.environ[f"LLM_MODEL_{_slot}"] = ""

for _legacy_var in ("GEMINI_API_KEY", "GROQ_API_KEY", "OPENROUTER_API_KEY", "LLM_API_KEY"):
    os.environ[_legacy_var] = ""

from project.config import get_settings  # noqa: E402

get_settings.cache_clear()
