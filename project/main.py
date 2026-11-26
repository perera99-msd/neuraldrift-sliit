"""Universal CLI entrypoint for Zentio ERP (--seed, --serve, --demo, --benchmark)."""

from __future__ import annotations

import argparse
import asyncio
import importlib
import os
from pathlib import Path
import sys
from typing import Optional

# Allow running directly via `python project/main.py` from repo root or inside `project/`.
_REPO_ROOT = Path(__file__).resolve().parent.parent
if str(_REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(_REPO_ROOT))

from sqlalchemy import select

from project.agents.orchestrator import (
    ZentioOrchestrator,
    resume_orchestrator,
    run_orchestrator,
)
from project.agents.trace_logger import get_trace_logger
from project.config import get_settings
from project.erp.database import (
    build_health_payload,
    connect_db_with_failover,
    create_session_factory,
    dispose_engine,
    emit_startup_banner_once,
    get_active_engine,
)
from project.erp.models import Employee, EmployeeRole
from project.erp.seed import seed_database


def build_parser() -> argparse.ArgumentParser:
    """Build the Zentio ERP universal CLI argument parser."""
    parser = argparse.ArgumentParser(
        prog="zentio",
        description="Zentio ERP — Multi-Agent AI ERP Platform (Team Neural Drift, SLIIT)",
    )
    parser.add_argument(
        "--seed",
        action="store_true",
        help="Initialize database schema and populate deterministic ERP seed data.",
    )
    parser.add_argument(
        "--scale",
        choices=["1k", "10k", "100k"],
        default="1k",
        help="Dataset scale preset for --seed or --benchmark (default: 1k).",
    )
    parser.add_argument(
        "--reset",
        action="store_true",
        help="Clear existing tenant rows before seeding.",
    )
    parser.add_argument(
        "--serve",
        action="store_true",
        help="Start FastAPI + static Next.js UI server via uvicorn.",
    )
    parser.add_argument(
        "--host",
        default="0.0.0.0",
        help="Bind host for --serve (default: 0.0.0.0).",
    )
    parser.add_argument(
        "--port",
        type=int,
        default=8000,
        help="Bind port for --serve (default: 8000).",
    )
    parser.add_argument(
        "--demo",
        action="store_true",
        help="Run an end-to-end CLI demonstration of Workflows W1, W2, and W3.",
    )
    parser.add_argument(
        "--benchmark",
        action="store_true",
        help="Execute the 90-case comparative benchmark suite.",
    )
    parser.add_argument(
        "--repeat",
        type=int,
        default=3,
        help="Number of benchmark repeats per case (default: 3).",
    )
    parser.add_argument(
        "--max-cases",
        type=int,
        default=None,
        help="Optional cap on number of benchmark cases to run (stratified across S1-S4).",
    )
    parser.add_argument(
        "--include-s5",
        action="store_true",
        help="Include Suite S5 scalability benchmark (1k/10k/100k x concurrency) in --benchmark.",
    )
    parser.add_argument(
        "--s5",
        action="store_true",
        help="Run standalone Suite S5 scalability benchmark (1k/10k/100k x 1/5/20 sessions).",
    )
    parser.add_argument(
        "--human-trials",
        type=Path,
        default=None,
        help="Optional JSON file containing recorded Human Baseline timed trials.",
    )
    return parser


async def _run_seed(scale: str, reset: bool, print_banner: bool = True) -> dict:
    settings = get_settings()
    db_status = await connect_db_with_failover(
        settings=settings, init_schema=True, raise_on_db_fail=True
    )
    eng = get_active_engine()
    try:
        if print_banner:
            emit_startup_banner_once(build_health_payload(db_status, settings=settings))
        sf = create_session_factory(eng)
        async with sf() as session:
            summary = await seed_database(session, scale=scale, seed=42, reset=reset)
            await session.commit()
        return summary
    finally:
        await dispose_engine(eng)


async def _run_demo(scale: str = "1k") -> None:
    settings = get_settings()
    db_status = await connect_db_with_failover(
        settings=settings, init_schema=True, raise_on_db_fail=True
    )
    eng = get_active_engine()
    orch = ZentioOrchestrator()
    try:
        emit_startup_banner_once(build_health_payload(db_status, settings=settings))
        sf = create_session_factory(eng)
        async with sf() as session:
            seed_info = await seed_database(session, scale=scale, seed=42, reset=False)
            if seed_info.get("seeded"):
                print(
                    f"[SEED] Seeded {seed_info['total_rows']} rows "
                    f"(scale={scale}, tenant={seed_info['tenant_id']})."
                )

        print("\n=== Zentio ERP End-to-End Multi-Agent Demo (W1 / W2 / W3) ===")

        # Workflow W1: Cashier sale -> low_stock -> DB Agent CREATE_PO -> Human Approval -> Resume
        async with sf() as session:
            w1_pause = await run_orchestrator(
                user_input="Sell 10 units of SKU-8821",
                initiator_role=EmployeeRole.CASHIER.value,
                tenant_id=settings.DEFAULT_TENANT_ID,
                db=session,
                orchestrator=orch,
            )
            mgr = (
                await session.execute(
                    select(Employee).where(
                        Employee.tenant_id == settings.DEFAULT_TENANT_ID,
                        Employee.role == EmployeeRole.MANAGER,
                    )
                )
            ).scalar_one()

        print(
            f"\n[W1] Pause: status={w1_pause['status']} | agents={w1_pause['agents_involved']} | "
            f"approval_id={w1_pause['pending_approval_id']}"
        )
        if w1_pause.get("pending_approval_id"):
            async with sf() as session:
                w1_done = await resume_orchestrator(
                    case_id=w1_pause["case_id"],
                    approval_id=w1_pause["pending_approval_id"],
                    decision="APPROVED",
                    reviewer_role=EmployeeRole.MANAGER.value,
                    reviewer_id=mgr.id,
                    decision_note="CLI demo Manager approval",
                    db=session,
                    tenant_id=settings.DEFAULT_TENANT_ID,
                    orchestrator=orch,
                )
            print(
                f"[W1] Resumed: status={w1_done['status']} | "
                f"execution_result={w1_done.get('execution_result')}"
            )

        # Workflow W2: Storekeeper GRN over-receipt troubleshooting (PO-402)
        async with sf() as session:
            w2_res = await run_orchestrator(
                user_input="Why can't I save this GRN for PO-402 with 110 units?",
                initiator_role=EmployeeRole.STOREKEEPER.value,
                tenant_id=settings.DEFAULT_TENANT_ID,
                db=session,
                orchestrator=orch,
            )
        print(
            f"\n[W2] Status={w2_res['status']} | agents={w2_res['agents_involved']} | "
            f"root_cause={w2_res['final_response'].get('root_cause_code')}"
        )
        print(f"     Answer: {w2_res['answer'][:220]}...")

        # Workflow W3: Manager night-time stock anomaly audit -> POS watch -> Help summary
        async with sf() as session:
            w3_res = await run_orchestrator(
                user_input="Run Workflow W3 night-time stock anomaly audit and alert POS watch",
                initiator_role=EmployeeRole.MANAGER.value,
                tenant_id=settings.DEFAULT_TENANT_ID,
                db=session,
                orchestrator=orch,
            )
        print(
            f"\n[W3] Status={w3_res['status']} | agents={w3_res['agents_involved']} | "
            f"flagged={w3_res['shared_context'].get('flagged_anomaly_skus')} | "
            f"root_cause={w3_res['final_response'].get('root_cause_code')}"
        )

        trace_count = len(get_trace_logger().read_case_traces(w1_pause["case_id"])) + len(
            get_trace_logger().read_case_traces(w2_res["case_id"])
        ) + len(get_trace_logger().read_case_traces(w3_res["case_id"]))
        print(f"\n[TRACES] Recorded {trace_count} JSONL trace entries in {settings.TRACE_LOG_PATH}")
    finally:
        await dispose_engine(eng)


def _run_benchmark(
    scale: str,
    repeat: int,
    max_cases: Optional[int] = None,
    include_s5: bool = False,
    human_trials_path: Optional[Path] = None,
) -> None:
    try:
        runner_mod = importlib.import_module("project.benchmarks.runner")
        run_benchmarks = getattr(runner_mod, "run_benchmarks")
    except (ImportError, AttributeError):
        print(
            "[BENCHMARK] `project.benchmarks.runner.run_benchmarks` is not yet implemented "
            "(scheduled for Day 4 Task 4.3)."
        )
        return

    res = run_benchmarks(
        scale=scale,
        repeat=repeat,
        max_cases=max_cases,
        include_s5=include_s5,
        human_trials_path=human_trials_path,
    )
    if asyncio.iscoroutine(res):
        asyncio.run(res)


def _run_s5() -> None:
    runner_mod = importlib.import_module("project.benchmarks.runner")
    run_s5 = getattr(runner_mod, "run_s5_scalability")
    res = asyncio.run(run_s5())
    print(res["markdown_table"])


def main(argv: Optional[list[str]] = None) -> int:
    """Parse CLI arguments and dispatch seed, demo, benchmark, and serve commands."""
    parser = build_parser()
    args = parser.parse_args(argv)

    if not any((args.seed, args.serve, args.demo, args.benchmark, args.s5)):
        parser.print_help()
        return 0

    if args.seed:
        summary = asyncio.run(
            _run_seed(scale=args.scale, reset=args.reset, print_banner=not args.serve)
        )
        if summary.get("skipped"):
            print(
                f"[SEED] Skipped (tenant '{summary['tenant_id']}' already seeded; pass --reset to rebuild)."
            )
        else:
            print(
                f"[SEED] Seeded {summary['total_rows']} rows "
                f"(scale={summary['scale']}, seed={summary['seed']}, tenant={summary['tenant_id']})."
            )

    if args.demo:
        asyncio.run(_run_demo(scale=args.scale))

    if args.benchmark:
        _run_benchmark(
            scale=args.scale,
            repeat=args.repeat,
            max_cases=args.max_cases,
            include_s5=args.include_s5,
            human_trials_path=args.human_trials,
        )

    if args.s5:
        _run_s5()

    if args.serve:
        import uvicorn

        os.environ["ZENTIO_SERVING"] = "1"
        os.environ["ZENTIO_SERVE_HOST"] = str(args.host)
        os.environ["ZENTIO_SERVE_PORT"] = str(args.port)
        display_host = "localhost" if args.host in ("0.0.0.0", "::", "") else args.host
        print(
            f"[SERVE] Launching Uvicorn | bind={args.host}:{args.port} "
            f"| url=http://{display_host}:{args.port}",
            flush=True,
        )
        uvicorn.run("project.erp.app:app", host=args.host, port=args.port)

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
