"""Tests for 3-tier DB failover (`Neon -> Local -> DB_FAIL`), 10-slot free-model selector & LLM failover."""

from __future__ import annotations

import asyncio
import json
from pathlib import Path
from types import SimpleNamespace

import httpx
import pytest

from project.agents import llm_client as llm_mod
from project.agents.llm_client import LLMClient
from project.agents.orchestrator import ZentioOrchestrator, run_orchestrator
from project.agents.trace_logger import TraceLogger
from project.baselines.single_agent import run_single_agent
from project.config import PROVIDER_FREE_MODEL_POOLS, Settings, get_settings
from project.erp.app import create_app
from project.erp.database import (
    DatabaseConnectionFailedError,
    _active_db_runtime,
    build_health_payload,
    build_network_info,
    connect_db_with_failover,
    create_engine_for_url,
    create_session_factory,
    dispose_engine,
    emit_startup_banner_once,
    format_startup_banner,
    get_db,
    init_db,
    normalize_database_url,
    verify_db_connection,
)
from project.erp.seed import seed_database
from project.tools.sql_guard import validate_and_rewrite_sql


class FakeRateLimitError(Exception):
    """Simulated HTTP 429 provider rate-limit error."""


class FakeServiceUnavailableError(Exception):
    """Simulated HTTP 503 model-endpoint overload error."""


def _fake_llm_raw(content: str, model: str) -> SimpleNamespace:
    return SimpleNamespace(
        model=model,
        choices=[SimpleNamespace(message=SimpleNamespace(content=content, tool_calls=None))],
        usage=SimpleNamespace(prompt_tokens=25, completion_tokens=15, total_tokens=40),
    )


def test_ordered_key_chain_3_of_10_and_10_of_10_free_model_rotation() -> None:
    # Case 1: 3 slots populated; slots 4..10 blank or placeholder
    s3 = Settings(
        _env_file=None,
        LLM_API_KEY_1="AQ.FakeGeminiSlotOneKey111",
        LLM_API_KEY_2="gsk_FakeGroqSlotTwoKey222",
        LLM_API_KEY_3="sk-or-v1-FakeOpenRouterSlotThreeKey333",
        LLM_API_KEY_4="your_key_here",
        LLM_API_KEY_5="<placeholder>",
        LLM_API_KEY_6="",
    )
    chain3 = s3.get_ordered_key_chain()
    assert len(chain3) == 3
    assert [c["slot"] for c in chain3] == ["key_1", "key_2", "key_3"]
    assert [c["priority"] for c in chain3] == [1, 2, 3]
    assert [c["provider"] for c in chain3] == ["gemini", "groq", "openrouter"]
    assert chain3[0]["model"] == "gemini/gemini-3.5-flash-lite"
    assert chain3[1]["model"] == "groq/openai/gpt-oss-120b"
    assert chain3[2]["model"] == "openrouter/nvidia/nemotron-3.5-lightning:free"
    assert all(c["tier"] == "free" for c in chain3)
    assert all(len(c["backup_models"]) == 1 for c in chain3)
    assert s3.has_live_llm_keys() is True

    # Case 2: All 10 slots populated (4 Gemini + 3 Groq + 3 OpenRouter) -> automatic pool diversity!
    s10 = Settings(
        _env_file=None,
        LLM_API_KEY_1="AIzaFakeGem1",
        LLM_API_KEY_2="gsk_FakeGroq1",
        LLM_API_KEY_3="sk-or-v1-FakeOR1",
        LLM_API_KEY_4="AIzaFakeGem2",
        LLM_API_KEY_5="gsk_FakeGroq2",
        LLM_API_KEY_6="sk-or-v1-FakeOR2",
        LLM_API_KEY_7="AIzaFakeGem3",
        LLM_API_KEY_8="gsk_FakeGroq3",
        LLM_API_KEY_9="sk-or-v1-FakeOR3",
        LLM_API_KEY_10="AIzaFakeGem4",
    )
    chain10 = s10.get_ordered_key_chain()
    assert len(chain10) == 10
    gem_models = [c["model"] for c in chain10 if c["provider"] == "gemini"]
    groq_models = [c["model"] for c in chain10 if c["provider"] == "groq"]
    or_models = [c["model"] for c in chain10 if c["provider"] == "openrouter"]

    # Every Gemini key (1..4) gets a DISTINCT verified free-tier Gemini model!
    assert gem_models == list(PROVIDER_FREE_MODEL_POOLS["gemini"][:4])
    assert len(set(gem_models)) == 4
    # Every Groq key (1..3) gets a DISTINCT verified free-tier Groq model!
    assert groq_models == list(PROVIDER_FREE_MODEL_POOLS["groq"][:3])
    assert len(set(groq_models)) == 3
    # Every OpenRouter key (1..3) gets a DISTINCT `:free` OpenRouter model!
    assert or_models == list(PROVIDER_FREE_MODEL_POOLS["openrouter"][:3])
    assert len(set(or_models)) == 3


def test_profile_aliases_explicit_overrides_and_deprecated_migration() -> None:
    s = Settings(_env_file=None)
    assert s.infer_provider_and_model("AIzaSyTest123") == ("gemini", "gemini/gemini-3.5-flash-lite")
    assert s.infer_provider_and_model("AQ.TestVertexOrAIStudio") == (
        "gemini",
        "gemini/gemini-3.5-flash-lite",
    )
    assert s.infer_provider_and_model("gsk_TestGroqKey") == ("groq", "groq/openai/gpt-oss-120b")
    assert s.infer_provider_and_model("sk-or-v1-TestOR") == (
        "openrouter",
        "openrouter/nvidia/nemotron-3.5-lightning:free",
    )
    assert s.infer_provider_and_model("sk-ant-api03-Test") == (
        "anthropic",
        "anthropic/claude-3-5-haiku-latest",
    )
    assert s.infer_provider_and_model("sk-proj-TestOpenAI") == ("openai", "gpt-4o-mini")

    # Smart profile aliases (`free-smart`, `free-fast`, `free-agent`, `paid-frontier`) + deprecated migration
    s_profiles = Settings(
        _env_file=None,
        LLM_API_KEY_1="AIzaSlot1",
        LLM_MODEL_1="free-smart",
        LLM_API_KEY_2="gsk_Slot2",
        LLM_MODEL_2="free-fast",
        LLM_API_KEY_3="AIzaSlot3",
        LLM_MODEL_3="gemini/gemini-2.5-flash",  # Deprecated -> auto-migrates to 3.5-flash-lite!
        LLM_API_KEY_4="AIzaSlot4",
        LLM_MODEL_4="paid-frontier",
        LLM_API_KEY_5="AIzaSlot5",
        LLM_MODEL_5="free-agent",
    )
    chain = s_profiles.get_ordered_key_chain()
    assert chain[0]["model"] == "gemini/gemini-4-hydrogen"
    assert chain[0]["tier"] == "free"
    assert chain[0]["selection_mode"] == "profile_alias:free-smart"

    assert chain[1]["model"] == "groq/qwen/qwen3.8-27b"
    assert chain[1]["tier"] == "free"
    assert chain[1]["selection_mode"] == "profile_alias:free-fast"

    assert chain[2]["model"] == "gemini/gemini-3.5-flash-lite"
    assert chain[2]["selection_mode"] == "deprecated_migrated"

    assert chain[3]["model"] == "gemini/gemini-4-carbon"
    assert chain[3]["tier"] == "paid"
    assert chain[3]["selection_mode"] == "profile_alias:paid-frontier"

    assert chain[4]["model"] == "gemini/gemini-3.8-flash"
    assert chain[4]["tier"] == "free"


@pytest.mark.asyncio
async def test_sequential_failover_429_timeout_and_503_intra_key_backup(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    fake_k1 = "AQ.UnitSecretKeySlotOne999111"
    fake_k2 = "gsk_UnitSecretKeySlotTwo999222"
    fake_k3 = "sk-or-v1-UnitSecretKeySlotThree999333"
    s = Settings(
        _env_file=None,
        LLM_API_KEY_1=fake_k1,
        LLM_API_KEY_2=fake_k2,
        LLM_API_KEY_3=fake_k3,
    )

    seen_calls: list[tuple[str, str]] = []

    async def fake_acompletion(**kwargs):
        seen_calls.append((kwargs["model"], kwargs["api_key"]))
        if kwargs["api_key"] == fake_k1:
            # 429 quota error on key_1 -> must jump immediately to key_2 (no wasted intra-key retry)
            raise FakeRateLimitError(f"429 quota exceeded for {fake_k1}")
        if kwargs["api_key"] == fake_k2:
            await asyncio.sleep(2.0)
        return _fake_llm_raw('{"ok": true}', model="nvidia/nemotron-3.5-lightning:free")

    monkeypatch.setattr(llm_mod.litellm, "acompletion", fake_acompletion)
    client = LLMClient(settings=s, timeout_sec=0.05)
    resp = await client.complete([{"role": "user", "content": "ping"}])

    assert [m for m, _k in seen_calls] == [
        "gemini/gemini-3.5-flash-lite",
        "groq/openai/gpt-oss-120b",
        "openrouter/nvidia/nemotron-3.5-lightning:free",
    ]
    assert resp.active_key_slot == "key_3"
    assert resp.llm_provider == "openrouter"
    assert len(resp.failover_attempts) == 2
    assert resp.failover_attempts[0]["reason"] == "FakeRateLimitError"
    assert resp.failover_attempts[1]["reason"] == "TimeoutError"

    # Now verify 503 ServiceUnavailableError triggers intra-slot backup free model on key_1!
    seen_503: list[tuple[str, str]] = []

    async def fake_503_then_backup(**kwargs):
        seen_503.append((kwargs["model"], kwargs["api_key"]))
        if kwargs["model"] == "gemini/gemini-3.5-flash-lite":
            raise FakeServiceUnavailableError("503 model overloaded")
        return _fake_llm_raw("Recovered on backup", model=kwargs["model"])

    monkeypatch.setattr(llm_mod.litellm, "acompletion", fake_503_then_backup)
    resp2 = await client.complete([{"role": "user", "content": "ping"}])
    assert seen_503 == [
        ("gemini/gemini-3.5-flash-lite", fake_k1),
        ("gemini/gemini-4-hydrogen", fake_k1),
    ]
    assert resp2.active_key_slot == "key_1"
    assert resp2.llm_model == "gemini/gemini-4-hydrogen"

    captured = capsys.readouterr().out
    assert "[LLM MODEL SWITCH] slot=key_1 provider=gemini" in captured
    for secret in (fake_k1, fake_k2, fake_k3):
        assert secret not in captured
        assert secret not in json.dumps(client.last_call_meta)


@pytest.mark.asyncio
async def test_all_keys_exhausted_activates_deterministic_fallback_in_agents(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    fake_k1 = "AQ.ExhaustKeyOneSecret12345"
    fake_k2 = "gsk_ExhaustKeyTwoSecret67890"
    s = Settings(_env_file=None, LLM_API_KEY_1=fake_k1, LLM_API_KEY_2=fake_k2)

    async def always_fail(**kwargs):
        raise FakeRateLimitError(f"429 rate limited ({kwargs.get('api_key')})")

    monkeypatch.setattr(llm_mod.litellm, "acompletion", always_fail)

    db_path = tmp_path / "failover_exhausted.db"
    eng = create_engine_for_url(f"sqlite+aiosqlite:///{db_path.as_posix()}")
    await init_db(eng)
    sf = create_session_factory(eng)
    trace_file = tmp_path / "traces.jsonl"
    tlogger = TraceLogger(path=trace_file)
    client = LLMClient(settings=s, timeout_sec=0.2)

    try:
        async with sf() as session:
            await seed_database(session, scale="1k", seed=42)

        async with sf() as session:
            ma_res = await run_orchestrator(
                user_input="Why can't I save this GRN for PO-402 with 110 units?",
                initiator_role="Storekeeper",
                tenant_id="tenant_demo",
                db=session,
                llm_client=client,
                orchestrator=ZentioOrchestrator(trace_logger=tlogger),
            )
            sa_res = await run_single_agent(
                "Why can't I save this GRN for PO-402 with 110 units?",
                role="Storekeeper",
                tenant_id="tenant_demo",
                session=session,
                llm_client=client,
                trace_logger=tlogger,
            )

        assert ma_res["status"] == "COMPLETED"
        assert ma_res["fallback_used"] is True
        assert ma_res["active_key_slot"] == "none"
        assert ma_res["llm_provider"] == "rule_fallback"
        assert ma_res["llm_model"] == "deterministic-rules"
        assert len(ma_res["failover_attempts"]) == 2

        assert sa_res["fallback_used"] is True
        assert sa_res["active_key_slot"] == "none"
        assert sa_res["llm_provider"] == "rule_fallback"
        assert len(sa_res["failover_attempts"]) == 2

        raw_traces = trace_file.read_text(encoding="utf-8")
        assert fake_k1 not in raw_traces
        assert fake_k2 not in raw_traces
    finally:
        await dispose_engine(eng)


@pytest.mark.asyncio
async def test_db_3_tier_failover_neon_to_local_to_db_fail(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    fake_neon_pw = "SuperSecretNeonPassword999888"
    unreachable_neon = (
        f"postgresql://neondb_owner:{fake_neon_pw}@127.0.0.1:1/neondb?sslmode=disable"
    )
    local_sqlite_file = tmp_path / "local_fallback.db"
    local_sqlite_url = f"sqlite+aiosqlite:///{local_sqlite_file.as_posix()}"

    saved_runtime = dict(_active_db_runtime)
    try:
        # Scenario A: Neon fails -> automatically connects to Local SQLite fallback!
        s_fallback = Settings(
            _env_file=None,
            NEON_DATABASE_URL=unreachable_neon,
            LOCAL_DATABASE_URL=local_sqlite_url,
            DB_FAILOVER_ENABLED=True,
            DB_CONNECT_TIMEOUT_SEC=1.5,
        )
        monkeypatch.setenv("NEON_DATABASE_URL", unreachable_neon)
        monkeypatch.setenv("LOCAL_DATABASE_URL", local_sqlite_url)
        get_settings.cache_clear()

        status_local = await connect_db_with_failover(
            settings=s_fallback,
            init_schema=True,
            seed_local_on_failover=False,
            raise_on_db_fail=True,
        )
        assert status_local["connected"] is True
        assert status_local["state"] == "CONNECTED_LOCAL_FALLBACK"
        assert status_local["active_tier"] == "local"
        assert status_local["dialect"] == "sqlite"
        assert status_local["failover_used"] is True
        assert len(status_local["failover_attempts"]) == 1
        assert status_local["failover_attempts"][0]["tier"] == "neon"
        assert status_local["failover_attempts"][0]["status"] == "FAILED"
        assert fake_neon_pw not in json.dumps(status_local)

        # Verify SQL Guard dynamically switched from `postgres` to `sqlite` after failover!
        rewritten_after_failover = validate_and_rewrite_sql(
            "SELECT i.sku FROM items i", role="Manager", tenant_id="tenant_demo"
        )
        assert rewritten_after_failover["dialect"] == "sqlite"
        await dispose_engine()

        # Scenario B: Neon fails AND Local ALSO fails -> state = DB_FAIL!
        invalid_local_dir = tmp_path / "nonexistent_dir_xyz" / "nested_missing" / "bad.db"
        broken_local_url = f"sqlite+aiosqlite:///{invalid_local_dir.as_posix()}"
        s_dbfail = Settings(
            _env_file=None,
            NEON_DATABASE_URL=unreachable_neon,
            LOCAL_DATABASE_URL=broken_local_url,
            DB_FAILOVER_ENABLED=True,
            DB_CONNECT_TIMEOUT_SEC=1.5,
        )
        status_fail = await connect_db_with_failover(
            settings=s_dbfail, init_schema=True, raise_on_db_fail=False
        )
        assert status_fail["connected"] is False
        assert status_fail["state"] == "DB_FAIL"
        assert status_fail["active_tier"] == "db_fail"
        assert len(status_fail["failover_attempts"]) == 2
        assert [a["tier"] for a in status_fail["failover_attempts"]] == ["neon", "local"]

        health_fail = build_health_payload(status_fail, settings=s_dbfail)
        assert health_fail["status"] == "db_fail"
        banner_fail = format_startup_banner(health_fail)
        assert "status=DB_FAIL" in banner_fail
        assert fake_neon_pw not in (json.dumps(health_fail) + banner_fail)

        with pytest.raises(DatabaseConnectionFailedError) as exc_info:
            await connect_db_with_failover(
                settings=s_dbfail, init_schema=True, raise_on_db_fail=True
            )
        assert exc_info.value.state == "DB_FAIL"
    finally:
        _active_db_runtime.clear()
        _active_db_runtime.update(saved_runtime)
        monkeypatch.setenv("NEON_DATABASE_URL", "")
        get_settings.cache_clear()


@pytest.mark.asyncio
async def test_verify_db_connection_health_endpoint_and_banner_zero_secrets(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    fake_k1 = "AQ.HealthCheckSecretKeyOne"
    fake_k2 = "gsk_HealthCheckSecretKeyTwo"
    fake_k3 = "sk-or-v1-HealthCheckSecretKeyThree"
    fake_jwt = "super_secret_jwt_signing_key_at_least_32_bytes_long_999"

    monkeypatch.setenv("LLM_API_KEY_1", fake_k1)
    monkeypatch.setenv("LLM_API_KEY_2", fake_k2)
    monkeypatch.setenv("LLM_API_KEY_3", fake_k3)
    monkeypatch.setenv("JWT_SECRET", fake_jwt)
    get_settings.cache_clear()

    db_path = tmp_path / "health_check.db"
    eng = create_engine_for_url(f"sqlite+aiosqlite:///{db_path.as_posix()}")
    await init_db(eng)
    sf = create_session_factory(eng)
    app = create_app(target_engine=eng)

    async def _override_db():
        async with sf() as session:
            yield session

    app.dependency_overrides[get_db] = _override_db

    try:
        db_status = await verify_db_connection(eng, settings=get_settings())
        assert db_status["connected"] is True
        assert db_status["dialect"] == "sqlite"

        banner = format_startup_banner(build_health_payload(db_status, settings=get_settings()))
        assert "status=CONNECTED" in banner
        assert "total_configured_keys=3/10" in banner
        assert "key_1 -> gemini / gemini/gemini-3.5-flash-lite" in banner
        assert "key_2 -> groq / groq/openai/gpt-oss-120b" in banner
        assert "key_3 -> openrouter / openrouter/nvidia/nemotron-3.5-lightning:free" in banner

        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            resp = await client.get("/api/health")
            assert resp.status_code == 200
            body = resp.json()
            assert body["status"] == "ok"
            assert body["database"]["connected"] is True
            assert body["database"]["failover_policy"] == "neon -> local -> db_fail"
            assert body["llm"]["mode"] == "LIVE_MULTI_KEY_FAILOVER"
            assert body["llm"]["configured_key_count"] == 3
            assert body["llm"]["max_key_slots"] == 10
            assert "gemini" in body["llm"]["catalog"]["free_model_pools"]
            assert body["llm"]["final_fallback"] == "deterministic_rules"

            serialized = json.dumps(body) + "\n" + banner
            for secret in (fake_k1, fake_k2, fake_k3, fake_jwt):
                assert secret not in serialized
    finally:
        await dispose_engine(eng)
        get_settings.cache_clear()


def test_postgres_url_normalization_and_sql_guard_dual_dialect(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    fake_pw = "FakeNeonPasswordDoNotLeak987"
    raw_neon_url = (
        f"postgresql://neondb_owner:{fake_pw}@ep-unit-test-pooler.ap-southeast-1.aws.neon.tech"
        "/neondb?sslmode=require&channel_binding=require"
    )
    norm_url, connect_args = normalize_database_url(raw_neon_url)
    assert norm_url.startswith("postgresql+asyncpg://neondb_owner:")
    assert "sslmode" not in norm_url
    assert "channel_binding" not in norm_url
    assert connect_args == {"ssl": "require"}

    s_pg = Settings(_env_file=None, DATABASE_URL=raw_neon_url)
    db_info = s_pg.get_db_info()
    assert db_info == {
        "dialect": "postgresql",
        "provider": "neon",
        "host": "ep-unit-test-pooler.ap-southeast-1.aws.neon.tech",
        "database": "neondb",
    }
    assert fake_pw not in json.dumps(db_info)

    monkeypatch.setenv("DATABASE_URL", raw_neon_url)
    get_settings.cache_clear()
    try:
        rewritten = validate_and_rewrite_sql(
            "SELECT i.sku FROM items i JOIN sales s ON s.id = 1 WHERE s.is_voided = 0",
            role="Manager",
            tenant_id="tenant_demo",
        )
        assert rewritten["dialect"] == "postgres"
        assert "FALSE" in rewritten["sanitized_sql"].upper()
        assert "tenant_demo" in rewritten["sanitized_sql"]
    finally:
        get_settings.cache_clear()


def test_startup_banner_profiles_network_and_dedup_zero_secrets(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    fake_api_key = "AIzaSyBannerSecretTestKey999999999"
    fake_db_pw = "SuperSecretNeonPass777"
    fake_jwt = "BannerJwtSecretKeyAtLeast32BytesLongXYZ"

    # 1) TEST (PYTEST) profile (PYTEST_CURRENT_TEST is set by pytest)
    s_test = Settings(
        _env_file=None,
        DEMO_MODE=True,
        LLM_API_KEY_1=fake_api_key,
        JWT_SECRET=fake_jwt,
        NEON_DATABASE_URL=f"postgresql://owner:{fake_db_pw}@ep-demo.aws.neon.tech/neondb?sslmode=require",
    )
    assert s_test.get_runtime_profile() == "TEST (PYTEST)"

    # 2) PRODUCTION & DEMO / DEV profiles when pytest env vars are absent
    monkeypatch.delenv("PYTEST_CURRENT_TEST", raising=False)
    monkeypatch.delenv("DISABLE_LIVE_LLM", raising=False)
    monkeypatch.delenv("APP_ENV", raising=False)
    monkeypatch.delenv("ENVIRONMENT", raising=False)

    s_prod = Settings(_env_file=None, DEMO_MODE=False, LLM_API_KEY_1=fake_api_key, JWT_SECRET=fake_jwt)
    assert s_prod.get_runtime_profile() == "PRODUCTION"

    s_prod_env = Settings(
        _env_file=None, DEMO_MODE=True, APP_ENV="production", LLM_API_KEY_1=fake_api_key
    )
    assert s_prod_env.get_runtime_profile() == "PRODUCTION"

    s_demo = Settings(_env_file=None, DEMO_MODE=True, LLM_API_KEY_1=fake_api_key)
    assert s_demo.get_runtime_profile() == "DEMO / DEV"

    # 3) Banner includes 72-char frame, [ENV], [NET], [DB], [LLM], shortened version, and zero secrets
    db_status = {
        "connected": True,
        "state": "CONNECTED",
        "active_tier": "neon",
        "failover_used": False,
        "dialect": "postgresql",
        "provider": "neon",
        "host": "ep-demo.aws.neon.tech",
        "database": "neondb",
        "version": "PostgreSQL 16.4 (Debian 16.4-1.pgdg120+1) on x86_64-pc-linux-gnu",
        "latency_ms": 42.5,
        "failover_attempts": [],
    }
    net = build_network_info(host="0.0.0.0", port=8080, serving=True)
    payload = build_health_payload(db_status, settings=s_prod, network=net)
    banner = format_startup_banner(payload)

    assert ("=" * 72) in banner
    assert "profile=PRODUCTION" in banner
    assert "static_ui_mounted=" in banner
    assert "bind=0.0.0.0:8080 | url=http://localhost:8080" in banner
    assert "health=http://localhost:8080/api/health | docs=http://localhost:8080/docs" in banner
    assert "status=CONNECTED | tier=neon | provider=neon | dialect=postgresql" in banner
    assert "version=PostgreSQL 16.4 | policy=neon -> local -> db_fail" in banner
    assert "total_configured_keys=1/10" in banner
    assert "key_1 -> gemini / gemini/gemini-3.5-flash-lite" in banner

    for secret in (fake_api_key, fake_db_pw, fake_jwt):
        assert secret not in banner
        assert secret not in json.dumps(payload)

    # 4) emit_startup_banner_once suppresses identical back-to-back banners
    capsys.readouterr()
    assert emit_startup_banner_once(payload, force=True) is True
    first_out = capsys.readouterr().out
    assert "ZENTIO ERP" in first_out
    assert emit_startup_banner_once(payload) is False
    second_out = capsys.readouterr().out
    assert second_out == ""
