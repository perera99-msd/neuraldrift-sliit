"""Async SQLAlchemy 2.0 engine, 3-tier `Neon -> Local -> DB_FAIL` failover & health probe."""

from __future__ import annotations

import asyncio
from collections.abc import AsyncGenerator
import logging
import os
from pathlib import Path
import time
from typing import Any
from urllib.parse import parse_qs, urlsplit, urlunsplit

from sqlalchemy import event, text
from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)
from sqlalchemy.orm import DeclarativeBase

try:
    from project.config import Settings, get_settings
except ImportError:  # pragma: no cover
    from config import Settings, get_settings  # type: ignore[no-redef]

logger = logging.getLogger("zentio.db")


class DatabaseConnectionFailedError(RuntimeError):
    """Raised when both primary (Neon) and local fallback databases fail (`DB_FAIL`)."""

    def __init__(self, message: str, attempts: list[dict[str, Any]] | None = None) -> None:
        super().__init__(message)
        self.state = "DB_FAIL"
        self.attempts = list(attempts or [])


class Base(DeclarativeBase):
    """Shared declarative base for all 18 core Zentio ERP ORM models."""


def _enable_sqlite_foreign_keys(dbapi_connection: object, _connection_record: object) -> None:
    """Enforce SQLite foreign key constraints on every DBAPI connection."""
    cursor = dbapi_connection.cursor()  # type: ignore[attr-defined]
    cursor.execute("PRAGMA foreign_keys=ON")
    cursor.close()


def normalize_database_url(database_url: str) -> tuple[str, dict[str, Any]]:
    """Normalize SQLite/PostgreSQL URLs for async drivers (`aiosqlite` / `asyncpg`).

    - Converts `postgres://` and `postgresql://` to `postgresql+asyncpg://`.
    - Strips query parameters such as `?sslmode=require&channel_binding=require`
      that `asyncpg` rejects in connection URLs, translating SSL requirements into
      `connect_args={"ssl": "require"}`.
    """
    raw = (database_url or "").strip()
    if not raw or raw.lower().startswith("sqlite"):
        url = raw or "sqlite+aiosqlite:///./zentio.db"
        return url, {"check_same_thread": False}

    parsed = urlsplit(raw)
    scheme_lower = parsed.scheme.lower()
    if scheme_lower in ("postgres", "postgresql"):
        new_scheme = "postgresql+asyncpg"
    else:
        new_scheme = parsed.scheme

    query_params = parse_qs(parsed.query)
    sslmode_vals = [v.lower() for v in query_params.get("sslmode", [])]

    # Strip all URL query parameters so asyncpg never fails on `sslmode` / `channel_binding`
    clean_url = urlunsplit((new_scheme, parsed.netloc, parsed.path, "", parsed.fragment))

    connect_args: dict[str, Any] = {}
    if "disable" not in sslmode_vals:
        connect_args["ssl"] = "require"

    return clean_url, connect_args


def create_engine_for_url(database_url: str) -> AsyncEngine:
    """Create an async SQLAlchemy engine configured for SQLite or PostgreSQL/Neon."""
    normalized_url, connect_args = normalize_database_url(database_url)
    if normalized_url.startswith("sqlite"):
        async_engine = create_async_engine(
            normalized_url,
            echo=False,
            connect_args=connect_args,
        )
        event.listen(async_engine.sync_engine, "connect", _enable_sqlite_foreign_keys)
        return async_engine

    return create_async_engine(
        normalized_url,
        echo=False,
        connect_args=connect_args,
        pool_pre_ping=True,
        pool_recycle=300,
    )


def create_session_factory(target_engine: AsyncEngine) -> async_sessionmaker[AsyncSession]:
    """Create an async sessionmaker with expire_on_commit disabled."""
    return async_sessionmaker(
        bind=target_engine,
        class_=AsyncSession,
        expire_on_commit=False,
        autoflush=False,
    )


engine: AsyncEngine = create_engine_for_url(get_settings().get_primary_db_url())
AsyncSessionLocal: async_sessionmaker[AsyncSession] = create_session_factory(engine)

# Runtime state updated by `connect_db_with_failover()` so FastAPI `get_db()`,
# `sql_guard`, and `/api/health` seamlessly track Neon -> Local -> DB_FAIL state.
_active_db_runtime: dict[str, Any] = {
    "engine": engine,
    "session_factory": AsyncSessionLocal,
    "configured_primary_url": None,
    "status_payload": None,
}


def get_active_engine() -> AsyncEngine:
    """Return the currently bound active `AsyncEngine` (primary or local fallback)."""
    return _active_db_runtime.get("engine") or engine


def get_active_dialect(settings: Settings | None = None) -> str:
    """Return `'postgres'` or `'sqlite'` reflecting active runtime failover or settings."""
    s = settings or get_settings()
    primary_url = s.get_primary_db_url()
    status_payload = _active_db_runtime.get("status_payload")
    if (
        isinstance(status_payload, dict)
        and status_payload.get("connected")
        and _active_db_runtime.get("configured_primary_url") == primary_url
    ):
        active_d = str(status_payload.get("dialect", "")).lower()
        return "postgres" if active_d.startswith("postgres") else "sqlite"

    return "postgres" if primary_url.lower().startswith("postgres") else "sqlite"


async def get_db() -> AsyncGenerator[AsyncSession, None]:
    """FastAPI dependency yielding an async database session from the active tier."""
    status_payload = _active_db_runtime.get("status_payload")
    if isinstance(status_payload, dict) and status_payload.get("state") == "DB_FAIL":
        raise DatabaseConnectionFailedError(
            "DB_FAIL: Both Neon primary and local fallback databases are unavailable.",
            attempts=status_payload.get("failover_attempts"),
        )
    factory: async_sessionmaker[AsyncSession] = (
        _active_db_runtime.get("session_factory") or AsyncSessionLocal
    )
    async with factory() as session:
        yield session


async def init_db(target_engine: AsyncEngine | None = None) -> None:
    """Import all ORM models and create missing database tables."""
    from . import models  # noqa: F401

    eng = target_engine or get_active_engine()
    async with eng.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
        # Ensure `employees.email` and `sales` payment columns exist on pre-existing databases.
        dialect_name = eng.url.get_backend_name()
        _SALE_PAYMENT_COLS = [
            ("payment_method", "VARCHAR(16) NOT NULL DEFAULT 'CASH'"),
            ("tender_amount", "FLOAT NOT NULL DEFAULT 0.0"),
            ("change_amount", "FLOAT NOT NULL DEFAULT 0.0"),
            ("card_last4", "VARCHAR(4) NOT NULL DEFAULT ''"),
            ("bank_name", "VARCHAR(120) NOT NULL DEFAULT ''"),
            ("transaction_ref", "VARCHAR(64) NOT NULL DEFAULT ''"),
        ]
        _EMPLOYEE_HR_COLS = [
            ("full_name", "VARCHAR(200)"),
            ("department", "VARCHAR(120)"),
            ("job_title", "VARCHAR(120)"),
            ("date_of_birth", "DATE"),
            ("hire_date", "DATE"),
            ("employment_status", "VARCHAR(32) NOT NULL DEFAULT 'ACTIVE'"),
            ("salary", "FLOAT"),
            ("national_id", "VARCHAR(64)"),
            ("address", "TEXT"),
            ("emergency_contact_name", "VARCHAR(200)"),
            ("emergency_contact_phone", "VARCHAR(64)"),
        ]
        if dialect_name.startswith("sqlite"):
            cols_res = await conn.execute(text("PRAGMA table_info(employees)"))
            col_names = {str(row[1]).lower() for row in cols_res.fetchall()}
            if "email" not in col_names:
                await conn.execute(
                    text("ALTER TABLE employees ADD COLUMN email VARCHAR(200) NOT NULL DEFAULT ''")
                )
            if "assigned_role" not in col_names:
                await conn.execute(
                    text("ALTER TABLE employees ADD COLUMN assigned_role VARCHAR(64) NOT NULL DEFAULT ''")
                )
            if "onboarding_status" not in col_names:
                await conn.execute(
                    text("ALTER TABLE employees ADD COLUMN onboarding_status VARCHAR(32) NOT NULL DEFAULT 'APPROVED'")
                )
            for col_name, col_def in _EMPLOYEE_HR_COLS:
                if col_name not in col_names:
                    await conn.execute(
                        text(f"ALTER TABLE employees ADD COLUMN {col_name} {col_def}")
                    )
            await conn.execute(
                text(
                    "UPDATE employees SET email = username || '@zentio-erp.io' "
                    "WHERE (email IS NULL OR email = '') "
                    "AND username IN ('cashier1', 'storekeeper1', 'purchasing1', 'manager1')"
                )
            )
            await conn.execute(
                text(
                    "UPDATE employees SET email = 'colombomc09@gmail.com' "
                    "WHERE username = 'admin1' AND (email IS NULL OR email = '' OR email = 'admin1@zentio-erp.io')"
                )
            )
            # Migrate new Sale payment columns on SQLite
            sales_cols_res = await conn.execute(text("PRAGMA table_info(sales)"))
            sales_col_names = {str(row[1]).lower() for row in sales_cols_res.fetchall()}
            for col_name, col_def in _SALE_PAYMENT_COLS:
                if col_name not in sales_col_names:
                    await conn.execute(
                        text(f"ALTER TABLE sales ADD COLUMN {col_name} {col_def}")
                    )
            # Migrate new PurchaseOrder columns on SQLite
            po_cols_res = await conn.execute(text("PRAGMA table_info(purchase_orders)"))
            po_col_names = {str(row[1]).lower() for row in po_cols_res.fetchall()}
            _PO_EXTRA_COLS = [
                ("po_number", "VARCHAR(48)"),
                ("notes", "TEXT NOT NULL DEFAULT ''"),
                ("expected_date", "VARCHAR(32)"),
                ("created_by", "INTEGER"),
            ]
            for col_name, col_def in _PO_EXTRA_COLS:
                if col_name not in po_col_names:
                    await conn.execute(
                        text(f"ALTER TABLE purchase_orders ADD COLUMN {col_name} {col_def}")
                    )
            await conn.execute(
                text(
                    "UPDATE purchase_orders SET po_number = 'PO-' || printf('%06d', id) "
                    "WHERE po_number IS NULL OR po_number = ''"
                )
            )
            await conn.execute(
                text(
                    "CREATE UNIQUE INDEX IF NOT EXISTS uq_po_tenant_number "
                    "ON purchase_orders (tenant_id, po_number)"
                )
            )
            # Migrate new Supplier contact columns on SQLite
            sup_cols_res = await conn.execute(text("PRAGMA table_info(suppliers)"))
            sup_col_names = {str(row[1]).lower() for row in sup_cols_res.fetchall()}
            _SUPPLIER_EXTRA_COLS = [
                ("contact_person", "VARCHAR(160) NOT NULL DEFAULT ''"),
                ("address", "VARCHAR(255) NOT NULL DEFAULT ''"),
                ("email", "VARCHAR(200) NOT NULL DEFAULT ''"),
                ("phone", "VARCHAR(64) NOT NULL DEFAULT ''"),
                ("landline", "VARCHAR(64) NOT NULL DEFAULT ''"),
            ]
            for col_name, col_def in _SUPPLIER_EXTRA_COLS:
                if col_name not in sup_col_names:
                    await conn.execute(
                        text(f"ALTER TABLE suppliers ADD COLUMN {col_name} {col_def}")
                    )
            # Migrate extra_prices_json on items (SQLite)
            item_cols_res = await conn.execute(text("PRAGMA table_info(items)"))
            item_col_names = {str(row[1]).lower() for row in item_cols_res.fetchall()}
            if "extra_prices_json" not in item_col_names:
                await conn.execute(
                    text("ALTER TABLE items ADD COLUMN extra_prices_json TEXT NOT NULL DEFAULT '[]'")
                )
            rn_cols_res = await conn.execute(text("PRAGMA table_info(return_notes)"))
            rn_col_names = {str(row[1]).lower() for row in rn_cols_res.fetchall()}
            if "status" not in rn_col_names:
                await conn.execute(
                    text("ALTER TABLE return_notes ADD COLUMN status VARCHAR(32) NOT NULL DEFAULT 'PENDING_CREDIT'")
                )
            # Migrate SaaS subscription & billing columns on SQLite
            saas_cols_res = await conn.execute(text("PRAGMA table_info(saas_tenants)"))
            saas_col_names = {str(row[1]).lower() for row in saas_cols_res.fetchall()}
            _SAAS_BILLING_COLS = [
                ("subscription_started_at", "DATETIME"),
                ("next_payment_due_at", "DATETIME"),
                ("last_payment_at", "DATETIME"),
                ("payment_method", "VARCHAR(32) NOT NULL DEFAULT 'WHATSAPP_MANUAL'"),
                ("payment_status", "VARCHAR(32) NOT NULL DEFAULT 'UNPAID'"),
                ("payment_proof_url", "VARCHAR(255)"),
                ("payment_reference", "VARCHAR(120)"),
                ("payment_history_json", "TEXT NOT NULL DEFAULT '[]'"),
            ]
            for col_name, col_def in _SAAS_BILLING_COLS:
                if col_name not in saas_col_names:
                    await conn.execute(
                        text(f"ALTER TABLE saas_tenants ADD COLUMN {col_name} {col_def}")
                    )
        elif dialect_name.startswith("postgres"):
            await conn.execute(
                text(
                    "ALTER TABLE employees ADD COLUMN IF NOT EXISTS email VARCHAR(200) NOT NULL DEFAULT ''"
                )
            )
            await conn.execute(
                text(
                    "ALTER TABLE employees ADD COLUMN IF NOT EXISTS assigned_role VARCHAR(64) NOT NULL DEFAULT ''"
                )
            )
            await conn.execute(
                text(
                    "ALTER TABLE employees ADD COLUMN IF NOT EXISTS onboarding_status VARCHAR(32) NOT NULL DEFAULT 'APPROVED'"
                )
            )
            for col_name, col_def in _EMPLOYEE_HR_COLS:
                await conn.execute(
                    text(f"ALTER TABLE employees ADD COLUMN IF NOT EXISTS {col_name} {col_def}")
                )
            await conn.execute(
                text(
                    "UPDATE employees SET email = CONCAT(username, '@zentio-erp.io') "
                    "WHERE (email IS NULL OR email = '') "
                    "AND username IN ('cashier1', 'storekeeper1', 'purchasing1', 'manager1')"
                )
            )
            await conn.execute(
                text(
                    "UPDATE employees SET email = 'colombomc09@gmail.com' "
                    "WHERE username = 'admin1' AND (email IS NULL OR email = '' OR email = 'admin1@zentio-erp.io')"
                )
            )
            # Migrate new Sale payment columns on PostgreSQL
            for col_name, col_def in _SALE_PAYMENT_COLS:
                await conn.execute(
                    text(f"ALTER TABLE sales ADD COLUMN IF NOT EXISTS {col_name} {col_def}")
                )
            # Migrate new PurchaseOrder columns on PostgreSQL
            await conn.execute(
                text("ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS po_number VARCHAR(48)")
            )
            await conn.execute(
                text("ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS notes TEXT NOT NULL DEFAULT ''")
            )
            await conn.execute(
                text("ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS expected_date VARCHAR(32)")
            )
            await conn.execute(
                text("ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS created_by INTEGER")
            )
            await conn.execute(
                text(
                    "UPDATE purchase_orders SET po_number = CONCAT('PO-', LPAD(id::text, 6, '0')) "
                    "WHERE po_number IS NULL OR po_number = ''"
                )
            )
            await conn.execute(
                text(
                    "CREATE UNIQUE INDEX IF NOT EXISTS uq_po_tenant_number "
                    "ON purchase_orders (tenant_id, po_number)"
                )
            )
            # Migrate new Supplier contact columns on PostgreSQL
            for col_name, col_def in [
                ("contact_person", "VARCHAR(160) NOT NULL DEFAULT ''"),
                ("address", "VARCHAR(255) NOT NULL DEFAULT ''"),
                ("email", "VARCHAR(200) NOT NULL DEFAULT ''"),
                ("phone", "VARCHAR(64) NOT NULL DEFAULT ''"),
                ("landline", "VARCHAR(64) NOT NULL DEFAULT ''"),
            ]:
                await conn.execute(
                    text(f"ALTER TABLE suppliers ADD COLUMN IF NOT EXISTS {col_name} {col_def}")
                )
            await conn.execute(
                text("ALTER TABLE items ADD COLUMN IF NOT EXISTS extra_prices_json JSON NOT NULL DEFAULT '[]'")
            )
            await conn.execute(
                text("ALTER TABLE return_notes ADD COLUMN IF NOT EXISTS status VARCHAR(32) NOT NULL DEFAULT 'PENDING_CREDIT'")
            )
            for col_name, col_def in [
                ("subscription_started_at", "TIMESTAMPTZ"),
                ("next_payment_due_at", "TIMESTAMPTZ"),
                ("last_payment_at", "TIMESTAMPTZ"),
                ("payment_method", "VARCHAR(32) NOT NULL DEFAULT 'WHATSAPP_MANUAL'"),
                ("payment_status", "VARCHAR(32) NOT NULL DEFAULT 'UNPAID'"),
                ("payment_proof_url", "VARCHAR(255)"),
                ("payment_reference", "VARCHAR(120)"),
                ("payment_history_json", "JSON NOT NULL DEFAULT '[]'"),
            ]:
                await conn.execute(
                    text(f"ALTER TABLE saas_tenants ADD COLUMN IF NOT EXISTS {col_name} {col_def}")
                )


async def dispose_engine(target_engine: AsyncEngine | None = None) -> None:
    """Dispose database connection pools so file/socket handles are cleanly released."""
    eng = target_engine or get_active_engine()
    await eng.dispose()


def _sanitize_db_error(err_text: str, *raw_urls: str) -> str:
    """Strip any DB password from exception strings before logging or returning."""
    cleaned = str(err_text or "")
    for raw_url in raw_urls:
        try:
            parsed = urlsplit(raw_url or "")
            if parsed.password and parsed.password in cleaned:
                cleaned = cleaned.replace(parsed.password, "[REDACTED_DB_PASSWORD]")
        except Exception:
            pass
    return cleaned


def _inspect_engine_info(eng: AsyncEngine, fallback_settings: Settings) -> dict[str, str]:
    """Extract sanitized dialect/provider/host/database from `eng.url`."""
    dialect_name = eng.url.get_backend_name()
    if dialect_name.startswith("sqlite"):
        db_part = eng.url.database or ""
        if not db_part or db_part == ":memory:":
            return {
                "dialect": "sqlite",
                "provider": "sqlite",
                "host": "in_memory",
                "database": ":memory:",
            }
        return {
            "dialect": "sqlite",
            "provider": "sqlite",
            "host": "local_file",
            "database": Path(db_part).name,
        }

    hostname = eng.url.host or fallback_settings.get_db_info().get("host", "localhost")
    db_name = (eng.url.database or "").lstrip("/") or "postgres"
    provider = "neon" if "neon.tech" in hostname.lower() else "postgresql"
    return {
        "dialect": "postgresql",
        "provider": provider,
        "host": hostname,
        "database": db_name,
    }


async def verify_db_connection(
    target_engine: AsyncEngine | None = None,
    settings: Settings | None = None,
    raw_url_for_scrub: str = "",
) -> dict[str, Any]:
    """Execute bounded `SELECT 1` + version probe and return sanitized telemetry."""
    s = settings or get_settings()
    eng = target_engine or get_active_engine()
    info = _inspect_engine_info(eng, s)
    timeout_sec = max(0.5, float(s.DB_CONNECT_TIMEOUT_SEC))
    t0 = time.perf_counter()
    try:
        async def _probe() -> str:
            async with eng.connect() as conn:
                await conn.execute(text("SELECT 1"))
                if info["dialect"] == "postgresql":
                    ver_row = (await conn.execute(text("SELECT version()"))).first()
                else:
                    ver_row = (await conn.execute(text("SELECT sqlite_version()"))).first()
            return str(ver_row[0]) if ver_row and ver_row[0] is not None else "unknown"

        version_str = await asyncio.wait_for(_probe(), timeout=timeout_sec)
        latency_ms = round((time.perf_counter() - t0) * 1000.0, 2)
        return {
            "connected": True,
            "state": "CONNECTED",
            "active_tier": info["provider"],
            "failover_used": False,
            "dialect": info["dialect"],
            "provider": info["provider"],
            "host": info["host"],
            "database": info["database"],
            "version": version_str,
            "latency_ms": latency_ms,
            "failover_attempts": [],
        }
    except Exception as exc:  # noqa: BLE001
        latency_ms = round((time.perf_counter() - t0) * 1000.0, 2)
        err_name = "TimeoutError" if isinstance(exc, asyncio.TimeoutError) else type(exc).__name__
        safe_err = _sanitize_db_error(
            f"{err_name}: {exc}",
            raw_url_for_scrub,
            s.NEON_DATABASE_URL,
            s.DATABASE_URL,
            s.LOCAL_DATABASE_URL,
        )
        return {
            "connected": False,
            "state": "DB_FAIL",
            "active_tier": "db_fail",
            "failover_used": False,
            "dialect": info["dialect"],
            "provider": info["provider"],
            "host": info["host"],
            "database": info["database"],
            "latency_ms": latency_ms,
            "error": safe_err,
            "failover_attempts": [],
        }


def _emit_db_log(msg: str, level: int = logging.INFO) -> None:
    if logger.hasHandlers():
        logger.log(level, msg)
    print(msg, flush=True)


def _shorten_db_version(version_str: Any) -> str:
    """Shorten verbose PostgreSQL/SQLite version strings for clean console output."""
    raw = str(version_str or "unknown").strip()
    if not raw or raw == "unknown":
        return "unknown"
    # e.g. "PostgreSQL 16.4 (Debian 16.4-1...) on x86_64..." -> "PostgreSQL 16.4"
    if "(" in raw:
        raw = raw.split("(", 1)[0].strip()
    if "," in raw:
        raw = raw.split(",", 1)[0].strip()
    if len(raw) > 48:
        raw = raw[:45].rstrip() + "..."
    return raw


_WEB_OUT_INDEX = Path(__file__).resolve().parent.parent / "web" / "out" / "index.html"
_last_printed_banner_sig: str | None = None


def build_network_info(
    host: str | None = None,
    port: int | None = None,
    serving: bool | None = None,
) -> dict[str, Any]:
    """Return sanitized bind host, port, and endpoint URLs for runtime startup logs."""
    is_serving = (
        serving
        if serving is not None
        else os.environ.get("ZENTIO_SERVING", "").strip().lower() in ("1", "true", "yes")
    )
    bind_host = (host or os.environ.get("ZENTIO_SERVE_HOST") or "0.0.0.0").strip()
    raw_port = port if port is not None else (os.environ.get("ZENTIO_SERVE_PORT") or os.environ.get("PORT") or "8000")
    try:
        bind_port = int(raw_port)
    except (TypeError, ValueError):
        bind_port = 8000
    display_host = "localhost" if bind_host in ("0.0.0.0", "::", "") else bind_host
    local_url = f"http://{display_host}:{bind_port}"
    return {
        "serving": is_serving,
        "host": bind_host,
        "port": bind_port,
        "local_url": local_url,
        "health_url": f"{local_url}/api/health",
        "docs_url": f"{local_url}/docs",
    }


async def connect_db_with_failover(
    target_engine: AsyncEngine | None = None,
    settings: Settings | None = None,
    init_schema: bool = True,
    seed_local_on_failover: bool = False,
    raise_on_db_fail: bool = False,
) -> dict[str, Any]:
    """Connect using strict 3-step failover: `1st Neon/Primary -> 2nd Local -> 3rd DB_FAIL`.

    When Tier 1 (Neon) fails and Tier 2 (Local) succeeds, automatically rebinds
    `engine` and `AsyncSessionLocal` so FastAPI routes, `sql_guard`, and `db_agent`
    transparently switch to the local database & dialect.
    """
    global engine, AsyncSessionLocal

    s = settings or get_settings()

    # Explicit engine override path (used by isolated unit-test fixtures)
    if target_engine is not None:
        probe = await verify_db_connection(target_engine, settings=s)
        if probe["connected"]:
            if init_schema:
                await init_db(target_engine)
            return probe
        if raise_on_db_fail:
            raise DatabaseConnectionFailedError(
                f"DB_FAIL: Explicit target engine failed ({probe.get('error')})"
            )
        return probe

    candidates = s.get_db_candidates()
    failover_attempts: list[dict[str, Any]] = []
    timeout_sec = max(0.5, float(s.DB_CONNECT_TIMEOUT_SEC))

    for idx, cand in enumerate(candidates):
        tier = str(cand["tier"])
        cand_url = str(cand["url"])
        cand_engine = create_engine_for_url(cand_url)

        probe = await verify_db_connection(
            cand_engine, settings=s, raw_url_for_scrub=cand_url
        )
        if probe["connected"]:
            try:
                if init_schema:
                    await asyncio.wait_for(
                        init_db(cand_engine), timeout=max(10.0, timeout_sec * 4)
                    )

                is_failover = idx > 0
                new_factory = create_session_factory(cand_engine)

                # Dispose previous module-level engine if swapping to a new instance
                old_eng = _active_db_runtime.get("engine")
                if old_eng is not None and old_eng is not cand_engine:
                    try:
                        await old_eng.dispose()
                    except Exception:
                        pass

                engine = cand_engine
                AsyncSessionLocal = new_factory

                # Auto-seed local fallback DB in DEMO_MODE when Neon went down on an empty local DB
                auto_seed_status = "off"
                if is_failover and seed_local_on_failover and s.DEMO_MODE:
                    from .seed import seed_database

                    async with new_factory() as seed_sess:
                        seed_res = await seed_database(
                            seed_sess, scale="1k", seed=42, reset=False
                        )
                        await seed_sess.commit()
                    if seed_res.get("skipped"):
                        auto_seed_status = "existing"
                    else:
                        auto_seed_status = f"seeded({seed_res.get('total_rows', 0)})"

                state_str = "CONNECTED_LOCAL_FALLBACK" if is_failover else "CONNECTED"
                status_payload: dict[str, Any] = {
                    **probe,
                    "connected": True,
                    "state": state_str,
                    "active_tier": tier,
                    "failover_used": is_failover,
                    "auto_seed": auto_seed_status,
                    "failover_attempts": list(failover_attempts),
                }
                _active_db_runtime.update(
                    {
                        "engine": cand_engine,
                        "session_factory": new_factory,
                        "configured_primary_url": s.get_primary_db_url(),
                        "status_payload": status_payload,
                    }
                )
                auto_seed_part = f" | auto_seed={auto_seed_status}" if is_failover else ""
                _emit_db_log(
                    f"[DB CONNECT]  state={state_str} | tier={tier} | provider={probe['provider']} "
                    f"| dialect={probe['dialect']} | host={probe['host']} | db={probe['database']} "
                    f"| latency_ms={probe['latency_ms']}{auto_seed_part}"
                )
                return status_payload
            except Exception as schema_exc:  # noqa: BLE001
                safe_schema_err = _sanitize_db_error(
                    f"{type(schema_exc).__name__}: {schema_exc}",
                    cand_url,
                    s.NEON_DATABASE_URL,
                    s.DATABASE_URL,
                    s.LOCAL_DATABASE_URL,
                )
                probe["connected"] = False
                probe["error"] = safe_schema_err

        # Candidate failed -> dispose & record attempt before falling back
        try:
            await cand_engine.dispose()
        except Exception:
            pass

        err_reason = str(probe.get("error", "ConnectionFailed"))
        failover_attempts.append(
            {
                "tier": tier,
                "priority": cand["priority"],
                "provider": cand["provider"],
                "dialect": cand["dialect"],
                "host": cand["host"],
                "database": cand["database"],
                "status": "FAILED",
                "latency_ms": probe.get("latency_ms", 0.0),
                "reason": err_reason,
            }
        )
        next_label = candidates[idx + 1]["tier"] if (idx + 1) < len(candidates) else "DB_FAIL"
        _emit_db_log(
            f"[DB FAILOVER] tier={tier} | provider={cand['provider']} | host={cand['host']} "
            f"| status=FAILED | reason={err_reason} -> next={next_label}",
            level=logging.WARNING,
        )

    # All tiers failed -> DB_FAIL
    last_info = candidates[-1] if candidates else s.get_db_info()
    fail_payload: dict[str, Any] = {
        "connected": False,
        "state": "DB_FAIL",
        "active_tier": "db_fail",
        "failover_used": len(failover_attempts) > 0,
        "dialect": last_info.get("dialect", "unknown"),
        "provider": last_info.get("provider", "unknown"),
        "host": last_info.get("host", "unknown"),
        "database": last_info.get("database", "unknown"),
        "latency_ms": round(sum(a.get("latency_ms", 0.0) for a in failover_attempts), 2),
        "error": "DB_FAIL: Both primary (Neon) and local fallback database connections failed.",
        "failover_attempts": failover_attempts,
    }
    _active_db_runtime.update(
        {
            "configured_primary_url": s.get_primary_db_url(),
            "status_payload": fail_payload,
        }
    )
    _emit_db_log(
        f"[DB FAIL]     state=DB_FAIL | tried_tiers={[a['tier'] for a in failover_attempts]} "
        "| all database connections failed",
        level=logging.ERROR,
    )
    if raise_on_db_fail:
        raise DatabaseConnectionFailedError(
            fail_payload["error"], attempts=failover_attempts
        )
    return fail_payload


def build_health_payload(
    db_status: dict[str, Any],
    settings: Settings | None = None,
    network: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Build sanitized health & runtime configuration payload (zero secrets)."""
    s = settings or get_settings()
    chain = s.get_ordered_key_chain()
    sanitized_chain = [
        {
            "slot": e["slot"],
            "priority": e["priority"],
            "provider": e["provider"],
            "provider_slot_index": e.get("provider_slot_index", 1),
            "model": e["model"],
            "backup_models": e.get("backup_models", []),
            "tier": e.get("tier", "free"),
            "selection_mode": e.get("selection_mode", "auto_pool_rotation"),
        }
        for e in chain
    ]
    key_count = len(sanitized_chain)
    is_connected = bool(db_status.get("connected"))
    overall_status = "ok" if is_connected else "db_fail"
    net_info = network if network is not None else build_network_info()

    return {
        "status": overall_status,
        "service": "zentio-erp",
        "default_tenant_id": s.DEFAULT_TENANT_ID,
        "database": {
            **db_status,
            "state": db_status.get("state", "CONNECTED" if is_connected else "DB_FAIL"),
            "version_short": _shorten_db_version(db_status.get("version")) if is_connected else None,
            "failover_policy": "neon -> local -> db_fail" if s.DB_FAILOVER_ENABLED else "primary_only -> db_fail",
        },
        "llm": {
            "mode": "LIVE_MULTI_KEY_FAILOVER" if key_count > 0 else "OFFLINE_RULE_FALLBACK",
            "configured_key_count": key_count,
            "max_key_slots": 10,
            "selection_strategy": s.LLM_MODEL_SELECTION_STRATEGY,
            "models_per_key": s.LLM_MODELS_PER_KEY,
            "ordered_chain": sanitized_chain,
            "catalog": s.get_model_catalog_summary(),
            "final_fallback": "deterministic_rules",
        },
        "runtime": {
            "profile": s.get_runtime_profile(),
            "demo_mode": s.DEMO_MODE,
            "default_tenant_id": s.DEFAULT_TENANT_ID,
            "cors_origins": s.CORS_ORIGINS,
            "static_ui_mounted": _WEB_OUT_INDEX.is_file(),
            "version": "1.0.0",
        },
        "network": net_info,
    }


def format_startup_banner(health_payload: dict[str, Any]) -> str:
    """Format a structured 72-char, zero-secret startup banner for console & logs."""
    db = health_payload["database"]
    llm = health_payload["llm"]
    rt = health_payload["runtime"]
    net = health_payload.get("network") or build_network_info()

    bar = "=" * 72
    db_state = db.get("state") or ("CONNECTED" if db.get("connected") else "DB_FAIL")
    profile = rt.get("profile") or ("DEMO / DEV" if rt.get("demo_mode") else "PRODUCTION")
    ui_mounted = bool(rt.get("static_ui_mounted", _WEB_OUT_INDEX.is_file()))

    lines = [
        bar,
        " ZENTIO ERP — RUNTIME STARTUP SUMMARY (ZERO SECRETS LOGGED)",
        bar,
        (
            f" [ENV]  profile={profile} | demo_mode={rt['demo_mode']} "
            f"| tenant={rt['default_tenant_id']}"
        ),
        (
            f"        cors_origins={rt['cors_origins']} | "
            f"static_ui_mounted={ui_mounted}"
        ),
    ]

    if net.get("serving"):
        lines.append(
            f" [NET]  bind={net['host']}:{net['port']} | url={net['local_url']}"
        )
        lines.append(
            f"        health={net['health_url']} | docs={net['docs_url']}"
        )
    else:
        lines.append(
            f" [NET]  bind={net['host']}:{net['port']} (CLI / non-serving) "
            "| health=/api/health | docs=/docs"
        )

    lines.append(
        f" [DB]   status={db_state} | tier={db.get('active_tier', db.get('provider'))} "
        f"| provider={db.get('provider')} | dialect={db.get('dialect')}"
    )
    lines.append(
        f"        host={db.get('host')} | database={db.get('database')} "
        f"| latency_ms={db.get('latency_ms')}"
    )
    if db.get("connected"):
        short_ver = db.get("version_short") or _shorten_db_version(db.get("version"))
        auto_seed_suffix = (
            f" | auto_seed={db.get('auto_seed')}"
            if db.get("failover_used") and db.get("auto_seed")
            else ""
        )
        lines.append(
            f"        version={short_ver} | policy={db.get('failover_policy')}{auto_seed_suffix}"
        )
    else:
        lines.append(
            f"        error={db.get('error')} | policy={db.get('failover_policy')}"
        )

    for att in db.get("failover_attempts") or []:
        lines.append(
            f"        failover: tier={att.get('tier')} ({att.get('provider')}@{att.get('host')}) "
            f"-> {att.get('status')} ({att.get('reason')})"
        )

    lines.append(
        f" [LLM]  mode={llm['mode']} | total_configured_keys={llm['configured_key_count']}/{llm['max_key_slots']}"
    )
    lines.append(
        f"        strategy={llm.get('selection_strategy')} | final_fallback={llm['final_fallback']}"
    )
    for item in llm["ordered_chain"]:
        backups = item.get("backup_models") or []
        b_suffix = f" (backup={backups[0]})" if backups else ""
        lines.append(
            f"        #{item['priority']} {item['slot']} -> {item['provider']} / {item['model']}"
            f"{b_suffix} [{item.get('tier', 'free')}:{item.get('selection_mode', 'auto')}]"
        )
    lines.append(bar)
    return "\n".join(lines)


def emit_startup_banner_once(
    health_payload: dict[str, Any],
    *,
    force: bool = False,
) -> bool:
    """Print the startup banner cleanly once per unique runtime state (no duplicate spam)."""
    global _last_printed_banner_sig
    banner = format_startup_banner(health_payload)
    if not force and banner == _last_printed_banner_sig:
        return False
    _last_printed_banner_sig = banner
    if logger.hasHandlers():
        logger.info("\n%s", banner)
    print(banner, flush=True)
    return True
