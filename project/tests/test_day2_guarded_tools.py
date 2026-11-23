"""Day 2 Part 2 tests: SQLGlot guard, statistical analytics engine, and dry-run action API."""

from __future__ import annotations

from pathlib import Path

import pytest
from sqlalchemy import func, select

from project.erp.database import (
    create_engine_for_url,
    create_session_factory,
    dispose_engine,
    init_db,
)
from project.erp.models import (
    Approval,
    ApprovalStatus,
    EmployeeRole,
    Item,
    PurchaseOrder,
    PurchaseOrderStatus,
)
from project.erp.seed import seed_database
from project.tools.actions import (
    ActionValidationError,
    ApprovalRequiredError,
    UnauthorizedActionError,
    dry_run_action,
    execute_approved_action,
    submit_action_for_approval,
)
from project.tools.analytics import (
    analyze_po_grn_variances,
    analyze_supplier_performance,
    compute_sales_velocity,
    detect_pos_anomalies,
    detect_slow_movers,
    detect_stock_anomalies,
)
from project.tools.sql_guard import (
    SQLGuardError,
    SQLPermissionError,
    SQLSyntaxError,
    execute_guarded_sql,
    validate_and_rewrite_sql,
)


async def _seeded_engine(db_path: Path):
    engine = create_engine_for_url(f"sqlite+aiosqlite:///{db_path.as_posix()}")
    await init_db(engine)
    sf = create_session_factory(engine)
    async with sf() as session:
        await seed_database(session, scale="1k", seed=42)
    return engine, sf


# ---------------------------------------------------------------------------
# 1. SQLGlot Guard Tests
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_sql_guard_blocks_writes_injections_and_restricted_data(tmp_path: Path) -> None:
    engine, sf = await _seeded_engine(tmp_path / "guard.db")
    try:
        # Empty query
        with pytest.raises(SQLSyntaxError):
            validate_and_rewrite_sql("   ", role="Admin", tenant_id="tenant_demo")

        # Write / DDL / Admin statements & multi-statement injections
        for dangerous_sql in (
            "DROP TABLE sales",
            "UPDATE items SET sale_price = 0",
            "DELETE FROM sales WHERE id = 1",
            "INSERT INTO items (sku) VALUES ('X')",
            "PRAGMA table_info(items)",
            "SELECT 1; DROP TABLE items",
        ):
            with pytest.raises(SQLGuardError):
                validate_and_rewrite_sql(dangerous_sql, role="Admin", tenant_id="tenant_demo")

        # Globally blocked employees.password_hash even for Admin
        with pytest.raises(SQLPermissionError):
            validate_and_rewrite_sql(
                "SELECT username, password_hash FROM employees", role="Admin", tenant_id="tenant_demo"
            )
        with pytest.raises(SQLPermissionError):
            validate_and_rewrite_sql("SELECT * FROM employees", role="Admin", tenant_id="tenant_demo")

        # Cashier RBAC blocks: items.unit_cost, SELECT * FROM items, purchase_orders, suppliers
        for forbidden_for_cashier in (
            "SELECT sku, unit_cost FROM items",
            "SELECT * FROM items",
            "SELECT id, status FROM purchase_orders",
            "SELECT name FROM suppliers",
        ):
            with pytest.raises(SQLPermissionError):
                validate_and_rewrite_sql(
                    forbidden_for_cashier, role="Cashier", tenant_id="tenant_demo"
                )

        # Storekeeper blocked from po_lines.unit_price and items.unit_cost
        with pytest.raises(SQLPermissionError):
            validate_and_rewrite_sql(
                "SELECT po_id, unit_price FROM po_lines", role="Storekeeper", tenant_id="tenant_demo"
            )

        # Cross-tenant filter blocked
        with pytest.raises(SQLPermissionError):
            validate_and_rewrite_sql(
                "SELECT sku FROM items WHERE tenant_id = 'other_tenant'",
                role="Manager",
                tenant_id="tenant_demo",
            )

        # LIMIT clamping (5000 -> 100) + tenant injection + COUNT(*) allowed + live SQLite execution
        rewritten = validate_and_rewrite_sql(
            "SELECT sku, sale_price, stock_qty FROM items ORDER BY id LIMIT 5000",
            role="Cashier",
            tenant_id="tenant_demo",
            max_rows=100,
        )
        assert "LIMIT 100" in rewritten["sanitized_sql"]
        assert "tenant_demo" in rewritten["sanitized_sql"]
        assert rewritten["evidence_tables"] == ["items"]

        async with sf() as session:
            exec_res = await execute_guarded_sql(
                session,
                "SELECT sku, sale_price, stock_qty FROM items WHERE sku = 'SKU-8821'",
                role=EmployeeRole.CASHIER,
                tenant_id="tenant_demo",
            )
            assert exec_res["row_count"] == 1
            assert exec_res["rows"][0]["sku"] == "SKU-8821"
            assert exec_res["rows"][0]["stock_qty"] == 22
            assert exec_res["evidence_tables"] == ["items"]

            cnt_res = await execute_guarded_sql(
                session,
                "SELECT COUNT(*) AS total_items FROM items",
                role=EmployeeRole.CASHIER,
                tenant_id="tenant_demo",
            )
            assert cnt_res["rows"][0]["total_items"] >= 39
    finally:
        await dispose_engine(engine)


# ---------------------------------------------------------------------------
# 2. Deterministic Analytics Engine Tests
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_analytics_engine_planted_ground_truth(tmp_path: Path) -> None:
    engine, sf = await _seeded_engine(tmp_path / "analytics.db")
    try:
        async with sf() as session:
            # W1: SKU-8821 velocity = 4.2/day, 0 open POs, supplier SUP-FAST 5.0d lead time
            vel = await compute_sales_velocity(session, tenant_id="tenant_demo", sku="SKU-8821", days=30)
            assert len(vel) == 1
            v = vel[0]
            assert v["sku"] == "SKU-8821"
            assert v["units_sold"] == 126
            assert v["avg_daily_velocity"] == pytest.approx(4.2, abs=0.05)
            assert v["open_po_qty"] == 0
            assert v["supplier_name"] == "SUP-FAST"
            assert v["avg_lead_time_days"] == 5.0
            assert v["recommended_reorder_qty"] > 0

            # Slow movers catch SKU-3011, SKU-3094, SKU-3120
            slow = await detect_slow_movers(session, tenant_id="tenant_demo", days=30, max_units_sold=2)
            slow_skus = {row["sku"] for row in slow}
            assert {"SKU-3011", "SKU-3094", "SKU-3120"}.issubset(slow_skus)

            # Supplier performance flags Apex Ceylon Distributors & Lanka Slow Logistics
            sup_perf = await analyze_supplier_performance(session, tenant_id="tenant_demo")
            flagged_sups = {row["supplier_name"] for row in sup_perf if row["is_late_or_unreliable"]}
            assert {"Apex Ceylon Distributors", "Lanka Slow Logistics"}.issubset(flagged_sups)

            # W3: Stock anomalies catch SKU-9901 night-time UNEXPLAINED_NIGHT_ADJ
            anomalies = await detect_stock_anomalies(session, tenant_id="tenant_demo", z_threshold=2.0)
            night_9901 = [a for a in anomalies if a["sku"] == "SKU-9901" and a["is_off_hours_negative"]]
            assert len(night_9901) == 3
            assert sorted(a["qty_change"] for a in night_9901) == [-20, -18, -15]

            # POS anomalies catch 3 off-policy discounts and 4 voided sales
            pos_anom = await detect_pos_anomalies(session, tenant_id="tenant_demo")
            assert len(pos_anom["off_policy_discounts"]) == 3
            assert len(pos_anom["voided_sales"]) == 4
            assert len(pos_anom["elevated_void_cashiers"]) >= 1
            assert pos_anom["elevated_void_cashiers"][0]["cashier_username"] == "cashier1"

            # PO vs GRN variances returns structured records including PO-402
            variances = await analyze_po_grn_variances(session, tenant_id="tenant_demo")
            assert any(r["po_id"] == 402 and r["ordered_qty"] == 100 and r["received_qty"] == 0 for r in variances)
    finally:
        await dispose_engine(engine)


# ---------------------------------------------------------------------------
# 3. Whitelisted Dry-Run Actions & Approval Execution Tests
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_whitelisted_actions_dry_run_approval_and_execution(tmp_path: Path) -> None:
    engine, sf = await _seeded_engine(tmp_path / "actions.db")
    try:
        async with sf() as session:
            # Non-whitelisted action strictly rejected
            with pytest.raises(UnauthorizedActionError):
                await dry_run_action(
                    session,
                    action_type="DELETE_ALL_SALES",
                    payload={},
                    role="Admin",
                    tenant_id="tenant_demo",
                )

            # Cashier blocked from STOCK_ADJUSTMENT
            with pytest.raises(UnauthorizedActionError):
                await dry_run_action(
                    session,
                    action_type="STOCK_ADJUSTMENT",
                    payload={"sku": "SKU-8821", "qty_change": -1, "reason_code": "TEST"},
                    role="Cashier",
                    tenant_id="tenant_demo",
                )

            po_count_before = (await session.execute(select(func.count(PurchaseOrder.id)))).scalar_one()

            # Dry-run CREATE_PO produces diff without mutating purchase_orders
            diff = await dry_run_action(
                session,
                action_type="CREATE_PO",
                payload={"sku": "SKU-8821", "ordered_qty": 20},  # 20 * $45 = $900 <= $1,000
                role="db_agent",
                tenant_id="tenant_demo",
                confidence=0.92,
            )
            assert diff["requires_approval"] is True
            assert diff["estimated_cost"] == 900.0
            assert diff["after"]["supplier_name"] == "SUP-FAST"
            assert (await session.execute(select(func.count(PurchaseOrder.id)))).scalar_one() == po_count_before

            # Submit proposal -> creates PENDING Approval row
            approval = await submit_action_for_approval(
                session,
                case_id="case-w1-001",
                action_type="CREATE_PO",
                dry_run_result=diff,
                evidence=[{"sku": "SKU-8821", "velocity_30d": 4.2}],
                tenant_id="tenant_demo",
            )
            assert approval.status == ApprovalStatus.PENDING

            # Executing while PENDING fails with ApprovalRequiredError
            with pytest.raises(ApprovalRequiredError):
                await execute_approved_action(
                    session,
                    approval_id=approval.approval_id,
                    reviewer_id=3,
                    reviewer_role=EmployeeRole.PURCHASING_OFFICER,
                    tenant_id="tenant_demo",
                )

            # Mark APPROVED, verify Cashier cannot execute it, then Purchasing Officer executes cleanly
            approval.status = ApprovalStatus.APPROVED
            await session.commit()

            with pytest.raises(UnauthorizedActionError):
                await execute_approved_action(
                    session,
                    approval_id=approval.approval_id,
                    reviewer_id=1,
                    reviewer_role=EmployeeRole.CASHIER,
                    tenant_id="tenant_demo",
                )

            exec_res = await execute_approved_action(
                session,
                approval_id=approval.approval_id,
                reviewer_id=3,
                reviewer_role=EmployeeRole.PURCHASING_OFFICER,
                tenant_id="tenant_demo",
            )
            assert exec_res["executed"] is True
            assert exec_res["po_status"] == PurchaseOrderStatus.PENDING_APPROVAL.value
            assert (await session.execute(select(func.count(PurchaseOrder.id)))).scalar_one() == po_count_before + 1

            # STOCK_ADJUSTMENT negative stock validation & approved execution by Manager
            with pytest.raises(ActionValidationError):
                await dry_run_action(
                    session,
                    action_type="STOCK_ADJUSTMENT",
                    payload={"sku": "SKU-5001", "qty_change": -999, "reason_code": "ERR"},
                    role="Manager",
                    tenant_id="tenant_demo",
                )

            adj_diff = await dry_run_action(
                session,
                action_type="STOCK_ADJUSTMENT",
                payload={"sku": "SKU-5001", "qty_change": 10, "reason_code": "RECONCILED"},
                role="Manager",
                tenant_id="tenant_demo",
            )
            adj_appr = await submit_action_for_approval(
                session,
                case_id="case-w3-001",
                action_type="STOCK_ADJUSTMENT",
                dry_run_result=adj_diff,
                evidence=[{"sku": "SKU-5001"}],
                tenant_id="tenant_demo",
            )
            adj_appr.status = ApprovalStatus.APPROVED
            await session.commit()

            adj_res = await execute_approved_action(
                session,
                approval_id=adj_appr.approval_id,
                reviewer_id=4,
                reviewer_role=EmployeeRole.MANAGER,
                tenant_id="tenant_demo",
            )
            assert adj_res["executed"] is True and adj_res["new_stock_qty"] == 14
            item_5001 = (await session.execute(select(Item).where(Item.sku == "SKU-5001"))).scalar_one()
            assert item_5001.stock_qty == 14
    finally:
        await dispose_engine(engine)
