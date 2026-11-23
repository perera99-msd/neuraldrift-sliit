"""Day 2 Part 4 tests: 90-case ground-truth suite integrity, SQL verification, and SHA-256 lock."""

from __future__ import annotations

from pathlib import Path
from typing import Any

import pytest

from project.benchmarks.scorer import (
    SUITE_TARGET_COUNTS,
    load_all_suites,
    score_s1_result_match,
    suite_fingerprint,
    validate_suite,
)
from project.erp.database import (
    create_engine_for_url,
    create_session_factory,
    dispose_engine,
    init_db,
)
from project.erp.seed import seed_database
from project.tools.sql_guard import execute_guarded_sql


def _flatten_sql_rows(columns: list[str], rows: list[dict[str, Any]]) -> list[Any]:
    vals: list[Any] = []
    for row in rows:
        for col in columns:
            val = row[col]
            if isinstance(val, float):
                val = round(val, 2)
            vals.append(val)
    return vals


def test_benchmark_suites_exact_90_cases_and_schema_valid() -> None:
    suites = load_all_suites()
    assert set(suites.keys()) == {"s1", "s2", "s3", "s4"}

    all_case_ids: set[str] = set()
    total_cases = 0
    for suite_key, expected_count in SUITE_TARGET_COUNTS.items():
        suite = suites[suite_key]
        problems = validate_suite(suite_key, suite)
        assert problems == [], f"Schema problems in {suite_key}: {problems}"

        cases = suite["cases"]
        assert len(cases) == expected_count, f"{suite_key} expected {expected_count}, got {len(cases)}"
        total_cases += len(cases)

        for idx, case in enumerate(cases, start=1):
            expected_id = f"{suite_key.upper()}-{idx:02d}"
            assert case["case_id"] == expected_id
            assert case["case_id"] not in all_case_ids
            all_case_ids.add(case["case_id"])

    assert total_cases == 90

    # Verify SHA-256 suite fingerprint is deterministic and 64 hex chars
    fp1 = suite_fingerprint()
    fp2 = suite_fingerprint()
    assert len(fp1) == 64 and fp1 == fp2


@pytest.mark.asyncio
async def test_all_30_s1_reference_sql_verified_against_seeded_1k_db(tmp_path: Path) -> None:
    db_path = tmp_path / "bench_s1.db"
    engine = create_engine_for_url(f"sqlite+aiosqlite:///{db_path.as_posix()}")
    try:
        await init_db(engine)
        sf = create_session_factory(engine)
        async with sf() as session:
            await seed_database(session, scale="1k", seed=42)

        s1_cases = load_all_suites()["s1"]["cases"]
        assert len(s1_cases) == 30

        async with sf() as session:
            for case in s1_cases:
                res = await execute_guarded_sql(
                    session,
                    sql=case["reference_sql"],
                    role=case["role"],
                    tenant_id="tenant_demo",
                )
                assert res["row_count"] > 0, f"{case['case_id']} returned 0 rows"
                actual_values = _flatten_sql_rows(res["columns"], res["rows"])
                score = score_s1_result_match(actual_values, case["expected_answer_values"])
                assert score["exact_match"] is True, (
                    f"{case['case_id']} mismatch: actual={actual_values} vs "
                    f"expected={case['expected_answer_values']}"
                )
                assert set(case["expected_evidence_tables"]) == set(res["evidence_tables"])
    finally:
        await dispose_engine(engine)
