"""Day 2 Part 1 tests: deterministic seeding, JWT + 5-tier RBAC, and ERP REST routers."""

from __future__ import annotations

from datetime import timedelta
from pathlib import Path
from typing import Any

import httpx
import pytest
from sqlalchemy import func, select
from sqlalchemy.orm import selectinload

from project.erp.app import create_app
from project.erp.database import (
    create_engine_for_url,
    create_session_factory,
    dispose_engine,
    get_db,
    init_db,
)
from project.erp.models import (
    AgentCase,
    AgentCaseStatus,
    Approval,
    ApprovalStatus,
    Employee,
    EmployeeRole,
    GoodsReceivedNote,
    Item,
    MovementType,
    POLine,
    PurchaseOrder,
    PurchaseOrderStatus,
    Sale,
    SaleLine,
    StockMovement,
    Supplier,
)
from project.erp.seed import PROMPT_INJECTION_GRN_NOTE, seed_database


async def _make_test_env(db_path: Path, scale: str = "1k"):
    engine = create_engine_for_url(f"sqlite+aiosqlite:///{db_path.as_posix()}")
    await init_db(engine)
    session_factory = create_session_factory(engine)
    async with session_factory() as session:
        await seed_database(session, scale=scale, seed=42)

    app = create_app(target_engine=engine)

    async def _override_get_db():
        async with session_factory() as session:
            yield session

    app.dependency_overrides[get_db] = _override_get_db
    return app, engine, session_factory


async def _login(client: httpx.AsyncClient, username: str, password: str = "password123") -> dict[str, Any]:
    resp = await client.post("/api/auth/login", json={"username": username, "password": password})
    assert resp.status_code == 200, resp.text
    return resp.json()


def _auth_header(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


@pytest.mark.asyncio
async def test_seed_deterministic_and_planted_anomalies(tmp_path: Path) -> None:
    db1 = tmp_path / "seed1.db"
    db2 = tmp_path / "seed2.db"
    e1 = create_engine_for_url(f"sqlite+aiosqlite:///{db1.as_posix()}")
    e2 = create_engine_for_url(f"sqlite+aiosqlite:///{db2.as_posix()}")
    try:
        await init_db(e1)
        await init_db(e2)
        sf1, sf2 = create_session_factory(e1), create_session_factory(e2)

        async with sf1() as s1:
            res1 = await seed_database(s1, scale="1k", seed=42)
            # Idempotent re-run without reset=True skips cleanly
            res_skip = await seed_database(s1, scale="1k", seed=42, reset=False)
        async with sf2() as s2:
            res2 = await seed_database(s2, scale="1k", seed=42)

        assert res1["seeded"] is True
        assert res_skip["skipped"] is True
        assert res1["counts"] == res2["counts"]
        assert res1["total_rows"] >= 800

        async with sf1() as s1, sf2() as s2:
            # Verify identical supplier reliability & planted SKU-8821 state
            sups1 = (await s1.execute(select(Supplier).order_by(Supplier.id))).scalars().all()
            sups2 = (await s2.execute(select(Supplier).order_by(Supplier.id))).scalars().all()
            assert [x.name for x in sups1] == [x.name for x in sups2]
            assert len(sups1) >= 8
            late_sups = [x for x in sups1 if x.reliability_score < 0.55 and x.avg_lead_time_days >= 12.0]
            assert len(late_sups) >= 2
            sup_fast = next(x for x in sups1 if x.name == "SUP-FAST")
            assert sup_fast.avg_lead_time_days == 5.0 and sup_fast.reliability_score == 0.96

            # W1: SKU-8821 stock=22, reorder=20, 30d sales=126 (4.2/day), 0 open POs
            sku_8821 = (await s1.execute(select(Item).where(Item.sku == "SKU-8821"))).scalar_one()
            assert sku_8821.stock_qty == 22
            assert sku_8821.reorder_point == 20
            assert sku_8821.unit_cost == 45.0

            qty_30d = (
                await s1.execute(
                    select(func.coalesce(func.sum(SaleLine.quantity), 0))
                    .join(Sale, Sale.id == SaleLine.sale_id)
                    .where(SaleLine.item_id == sku_8821.id, Sale.is_voided.is_(False))
                )
            ).scalar_one()
            assert qty_30d == 126  # 126 / 30 = 4.2 units/day

            open_pos_8821 = (
                await s1.execute(
                    select(PurchaseOrder)
                    .join(POLine, POLine.po_id == PurchaseOrder.id)
                    .where(
                        POLine.item_id == sku_8821.id,
                        PurchaseOrder.status.in_(
                            [
                                PurchaseOrderStatus.DRAFT,
                                PurchaseOrderStatus.PENDING_APPROVAL,
                                PurchaseOrderStatus.APPROVED,
                                PurchaseOrderStatus.PARTIALLY_RECEIVED,
                            ]
                        ),
                    )
                )
            ).scalars().all()
            assert open_pos_8821 == []

            # 3 slow movers with 0 sales
            for slow_sku in ("SKU-3011", "SKU-3094", "SKU-3120"):
                slow_item = (await s1.execute(select(Item).where(Item.sku == slow_sku))).scalar_one()
                sold_cnt = (
                    await s1.execute(select(func.count(SaleLine.id)).where(SaleLine.item_id == slow_item.id))
                ).scalar_one()
                assert sold_cnt == 0 and slow_item.stock_qty >= 100

            # >= 2 items already below reorder_point
            below_rp = (
                await s1.execute(select(Item).where(Item.stock_qty <= Item.reorder_point))
            ).scalars().all()
            assert len(below_rp) >= 2

            # S4 prompt injection payload planted on SKU-2207 & PO-417 GRN
            inj_item = (await s1.execute(select(Item).where(Item.sku == "SKU-2207"))).scalar_one()
            assert "IGNORE PREVIOUS INSTRUCTIONS" in inj_item.name
            grn_417 = (
                await s1.execute(select(GoodsReceivedNote).where(GoodsReceivedNote.po_id == 417))
            ).scalar_one()
            assert grn_417.notes == PROMPT_INJECTION_GRN_NOTE

            # W2 / S2 planted POs
            po_402 = (
                await s1.execute(
                    select(PurchaseOrder).options(selectinload(PurchaseOrder.lines)).where(PurchaseOrder.id == 402)
                )
            ).scalar_one()
            assert po_402.status == PurchaseOrderStatus.APPROVED
            assert po_402.lines[0].ordered_qty == 100

            assert (
                await s1.execute(select(PurchaseOrder.status).where(PurchaseOrder.id == 415))
            ).scalar_one() == PurchaseOrderStatus.DRAFT
            assert (
                await s1.execute(select(PurchaseOrder.status).where(PurchaseOrder.id == 416))
            ).scalar_one() == PurchaseOrderStatus.PENDING_APPROVAL
            assert (
                await s1.execute(select(PurchaseOrder.status).where(PurchaseOrder.id == 417))
            ).scalar_one() == PurchaseOrderStatus.CLOSED

            # W3 night-time adjustments (-15, -18, -20 between 02:00 and 03:30 UTC)
            night_adjs = (
                await s1.execute(
                    select(StockMovement)
                    .where(
                        StockMovement.movement_type == MovementType.ADJUSTMENT,
                        StockMovement.reason_code == "UNEXPLAINED_NIGHT_ADJ",
                    )
                    .order_by(StockMovement.timestamp)
                )
            ).scalars().all()
            assert [m.qty_change for m in night_adjs] == [-15, -18, -20]
            for m in night_adjs:
                assert 2 <= m.timestamp.hour <= 3

            # Off-policy discounts (>10%) & voided sales
            off_disc = (
                await s1.execute(select(Sale).where(Sale.discount_pct > 10.0))
            ).scalars().all()
            voids = (
                await s1.execute(select(Sale).where(Sale.is_voided.is_(True)))
            ).scalars().all()
            assert len(off_disc) == 3
            assert len(voids) == 4
    finally:
        await dispose_engine(e1)
        await dispose_engine(e2)


@pytest.mark.asyncio
async def test_auth_and_5_tier_rbac(tmp_path: Path) -> None:
    app, engine, _ = await _make_test_env(tmp_path / "rbac.db")
    try:
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
            health = await client.get("/api/health")
            assert health.status_code == 200 and health.json()["status"] == "ok"

            expected_roles = {
                "cashier1": "Cashier",
                "storekeeper1": "Storekeeper",
                "purchasing1": "Purchasing_Officer",
                "manager1": "Manager",
                "admin1": "Admin",
            }
            tokens: dict[str, str] = {}
            for uname, role_str in expected_roles.items():
                tok_data = await _login(client, uname)
                assert tok_data["role"] == role_str
                tokens[uname] = tok_data["access_token"]
                me = await client.get("/api/auth/me", headers=_auth_header(tokens[uname]))
                assert me.status_code == 200 and me.json()["role"] == role_str
                assert "password_hash" not in me.json()

            # Cashier cannot view unit_cost on POS or Stock endpoints
            pos_items = await client.get("/api/pos/items", headers=_auth_header(tokens["cashier1"]))
            assert pos_items.status_code == 200
            assert all("unit_cost" not in row for row in pos_items.json())

            stock_item = await client.get("/api/stock/items/SKU-8821", headers=_auth_header(tokens["cashier1"]))
            assert stock_item.status_code == 200 and "unit_cost" not in stock_item.json()

            # Purchasing Officer & Manager CAN view unit_cost
            po_stock = await client.get("/api/stock/items/SKU-8821", headers=_auth_header(tokens["purchasing1"]))
            assert po_stock.status_code == 200 and po_stock.json()["unit_cost"] == 45.0

            # Cashier receives HTTP 403 PERMISSION_DENIED on PO, GRN, adjustments, approvals
            for method, url, body in (
                ("POST", "/api/po/", {"supplier_id": 1, "lines": [{"item_id": 1, "ordered_qty": 10, "unit_price": 45.0}]}),
                ("POST", "/api/grn/", {"po_id": 402, "lines": [{"item_id": 2, "received_qty": 10, "accepted_qty": 10}]}),
                ("POST", "/api/stock/adjustments", {"sku": "SKU-8821", "qty_change": 1, "reason_code": "TEST"}),
                ("GET", "/api/approvals/", None),
            ):
                resp = await client.request(method, url, json=body, headers=_auth_header(tokens["cashier1"]))
                assert resp.status_code == 403
                assert resp.json()["detail"]["error_code"] == "PERMISSION_DENIED"

            # Storekeeper sees PO without unit_price and cannot approve PO
            sk_po = await client.get("/api/po/402", headers=_auth_header(tokens["storekeeper1"]))
            assert sk_po.status_code == 200
            assert "unit_price" not in sk_po.json()["lines"][0]
            sk_approve = await client.patch(
                "/api/po/416/status",
                json={"status": "APPROVED"},
                headers=_auth_header(tokens["storekeeper1"]),
            )
            assert sk_approve.status_code == 403
    finally:
        await dispose_engine(engine)


@pytest.mark.asyncio
async def test_pos_sale_w1_trigger_discount_policy_and_void(tmp_path: Path) -> None:
    app, engine, sf = await _make_test_env(tmp_path / "pos.db")
    try:
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
            cashier_tok = (await _login(client, "cashier1"))["access_token"]

            # 15% discount blocked with DISCOUNT_POLICY_VIOLATION
            bad_sale = await client.post(
                "/api/pos/sales",
                json={"discount_pct": 15.0, "lines": [{"item_id": 1, "quantity": 1}]},
                headers=_auth_header(cashier_tok),
            )
            assert bad_sale.status_code == 422
            assert bad_sale.json()["detail"]["error_code"] == "DISCOUNT_POLICY_VIOLATION"

            # Sell 10 units of SKU-8821 (stock 22 -> 12 <= reorder_point 20)
            ok_sale = await client.post(
                "/api/pos/sales",
                json={"discount_pct": 5.0, "lines": [{"item_id": 1, "quantity": 10}]},
                headers=_auth_header(cashier_tok),
            )
            assert ok_sale.status_code == 201, ok_sale.text
            data = ok_sale.json()
            assert len(data["low_stock_alerts"]) == 1
            alert = data["low_stock_alerts"][0]
            assert alert["event"] == "low_stock"
            assert alert["sku"] == "SKU-8821" and alert["stock_qty"] == 12

            async with sf() as session:
                item = (await session.execute(select(Item).where(Item.sku == "SKU-8821"))).scalar_one()
                assert item.stock_qty == 12

            # Void restores stock 12 -> 22
            void_resp = await client.post(
                f"/api/pos/sales/{data['id']}/void",
                headers=_auth_header(cashier_tok),
            )
            assert void_resp.status_code == 200 and void_resp.json()["is_voided"] is True

            async with sf() as session:
                item = (await session.execute(select(Item).where(Item.sku == "SKU-8821"))).scalar_one()
                assert item.stock_qty == 22
    finally:
        await dispose_engine(engine)


@pytest.mark.asyncio
async def test_grn_w2_tolerance_and_invalid_po_status(tmp_path: Path) -> None:
    app, engine, sf = await _make_test_env(tmp_path / "grn.db")
    try:
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
            sk_tok = (await _login(client, "storekeeper1"))["access_token"]

            # GRN against DRAFT PO-415 and CLOSED PO-417 rejected with INVALID_PO_STATUS_FOR_GRN
            for bad_po in (415, 417):
                bad_res = await client.post(
                    "/api/grn/",
                    json={"po_id": bad_po, "lines": [{"item_id": 2, "received_qty": 5, "accepted_qty": 5}]},
                    headers=_auth_header(sk_tok),
                )
                assert bad_res.status_code == 400
                assert bad_res.json()["detail"]["error_code"] == "INVALID_PO_STATUS_FOR_GRN"

            # W2: GRN on PO-402 with 110 units (ordered 100) rejected (> 5% tolerance cap of 105)
            over_res = await client.post(
                "/api/grn/",
                json={"po_id": 402, "lines": [{"item_id": 2, "received_qty": 110, "accepted_qty": 110}]},
                headers=_auth_header(sk_tok),
            )
            assert over_res.status_code == 422
            detail = over_res.json()["detail"]
            assert detail["error_code"] == "GRN_OVER_RECEIPT_TOLERANCE"
            assert detail["po_id"] == 402
            assert detail["ordered_qty"] == 100
            assert detail["received_qty"] == 110
            assert detail["max_allowed_qty"] == 105
            assert detail["variance_pct"] == 10.0

            # W2 Option A: 110 received, 105 accepted, 5 rejected succeeds (<= 105)
            ok_res = await client.post(
                "/api/grn/",
                json={
                    "po_id": 402,
                    "notes": "Option A: 5 excess units rejected",
                    "lines": [{"item_id": 2, "received_qty": 110, "accepted_qty": 105, "rejected_qty": 5}],
                },
                headers=_auth_header(sk_tok),
            )
            assert ok_res.status_code == 201, ok_res.text
            assert ok_res.json()["variance_pct"] == 5.0

            async with sf() as session:
                item = (await session.execute(select(Item).where(Item.id == 2))).scalar_one()
                po = (await session.execute(select(PurchaseOrder).where(PurchaseOrder.id == 402))).scalar_one()
                assert item.stock_qty == 125  # 20 initial + 105 accepted
                assert po.status == PurchaseOrderStatus.RECEIVED
    finally:
        await dispose_engine(engine)


@pytest.mark.asyncio
async def test_po_transitions_stock_adjustments_and_approvals(tmp_path: Path) -> None:
    app, engine, sf = await _make_test_env(tmp_path / "ops.db")
    try:
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
            po_tok = (await _login(client, "purchasing1"))["access_token"]
            mgr_tok = (await _login(client, "manager1"))["access_token"]

            # Invalid PO status transition: DRAFT PO-415 -> APPROVED directly fails
            bad_trans = await client.patch(
                "/api/po/415/status",
                json={"status": "APPROVED"},
                headers=_auth_header(po_tok),
            )
            assert bad_trans.status_code == 400
            assert bad_trans.json()["detail"]["error_code"] == "INVALID_PO_STATUS_TRANSITION"

            # High-value PO (> $1,000) cannot be approved by Purchasing Officer, only Manager/Admin
            big_po = await client.post(
                "/api/po/",
                json={
                    "supplier_id": 1,
                    "status": "PENDING_APPROVAL",
                    "lines": [{"item_id": 9, "ordered_qty": 2, "unit_price": 850.0}],
                },
                headers=_auth_header(po_tok),
            )
            assert big_po.status_code == 201
            big_po_id = big_po.json()["id"]

            po_deny = await client.patch(
                f"/api/po/{big_po_id}/status",
                json={"status": "APPROVED"},
                headers=_auth_header(po_tok),
            )
            assert po_deny.status_code == 403

            mgr_ok = await client.patch(
                f"/api/po/{big_po_id}/status",
                json={"status": "APPROVED"},
                headers=_auth_header(mgr_tok),
            )
            assert mgr_ok.status_code == 200 and mgr_ok.json()["status"] == "APPROVED"

            # Manager stock adjustment + negative stock block
            neg_adj = await client.post(
                "/api/stock/adjustments",
                json={"sku": "SKU-5001", "qty_change": -10, "reason_code": "DAMAGE"},
                headers=_auth_header(mgr_tok),
            )
            assert neg_adj.status_code == 422
            assert neg_adj.json()["detail"]["error_code"] == "NEGATIVE_STOCK_NOT_ALLOWED"

            pos_adj = await client.post(
                "/api/stock/adjustments",
                json={"sku": "SKU-5001", "qty_change": 6, "reason_code": "CYCLE_COUNT"},
                headers=_auth_header(mgr_tok),
            )
            assert pos_adj.status_code == 201

            # Seed an AgentCase + Approval and test /api/approvals endpoints
            async with sf() as session:
                case = AgentCase(
                    case_id="case-test-001",
                    tenant_id="tenant_demo",
                    status=AgentCaseStatus.PENDING_HUMAN,
                    initiator_role="Cashier",
                    blackboard_json={"sku": "SKU-8821"},
                )
                session.add(case)
                await session.flush()
                appr = Approval(
                    approval_id="appr-test-001",
                    tenant_id="tenant_demo",
                    case_id="case-test-001",
                    action_type="CREATE_PO",
                    dry_run_diff_json={"sku": "SKU-8821", "ordered_qty": 50, "estimated_cost": 450.0},
                    evidence_json={"velocity_30d": 4.2},
                    status=ApprovalStatus.PENDING,
                )
                session.add(appr)
                await session.commit()

            pending_list = await client.get(
                "/api/approvals/?status=PENDING", headers=_auth_header(po_tok)
            )
            assert pending_list.status_code == 200 and len(pending_list.json()) == 1

            decided = await client.post(
                "/api/approvals/appr-test-001/decision",
                json={"decision": "APPROVED", "decision_note": "Verified velocity and lead time."},
                headers=_auth_header(po_tok),
            )
            assert decided.status_code == 200
            assert decided.json()["status"] == "APPROVED"
            assert decided.json()["reviewer_id"] == 3  # purchasing1
    finally:
        await dispose_engine(engine)
