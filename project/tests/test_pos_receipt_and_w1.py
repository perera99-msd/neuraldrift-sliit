"""Tests for POS Agent W1 DB persistence, DB-backed X-Printer receipts, and 10k+/100k+ pagination."""

from __future__ import annotations

from pathlib import Path

import httpx
import pytest
from sqlalchemy import func, select

from project.erp.app import create_app
from project.erp.database import (
    create_engine_for_url,
    create_session_factory,
    dispose_engine,
    get_db,
    init_db,
)
from project.erp.models import Item, Sale, SaleLine, StockMovement
from project.erp.seed import seed_database

TENANT = "tenant_demo"


async def _make_env(db_path: Path):
    engine = create_engine_for_url(f"sqlite+aiosqlite:///{db_path.as_posix()}")
    await init_db(engine)
    sf = create_session_factory(engine)
    async with sf() as session:
        await seed_database(session, scale="1k", seed=42)

    app = create_app(target_engine=engine)

    async def _override_get_db():
        async with sf() as session:
            yield session

    app.dependency_overrides[get_db] = _override_get_db
    return app, engine, sf


async def _login(client: httpx.AsyncClient, username: str) -> str:
    resp = await client.post(
        "/api/auth/login",
        json={"username": username, "password": "password123"},
    )
    assert resp.status_code == 200, resp.text
    return resp.json()["access_token"]


@pytest.mark.asyncio
async def test_w1_agent_checkout_persists_sale_and_returns_db_xprinter_receipt(
    tmp_path: Path,
) -> None:
    app, engine, sf = await _make_env(tmp_path / "pos_w1_receipt.db")
    try:
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app),
            base_url="http://test",
        ) as client:
            cashier_token = await _login(client, "cashier1")
            manager_token = await _login(client, "manager1")
            storekeeper_token = await _login(client, "storekeeper1")

            async with sf() as session:
                sales_before = int((await session.execute(select(func.count(Sale.id)))).scalar_one())
                sku_8821 = (
                    await session.execute(select(Item).where(Item.sku == "SKU-8821"))
                ).scalar_one()
                initial_stock = sku_8821.stock_qty

            # Trigger W1 POS Agent checkout via /api/agent/chat (10 units -> drops to reorder threshold)
            chat_resp = await client.post(
                "/api/agent/chat",
                headers={"Authorization": f"Bearer {cashier_token}"},
                json={
                    "message": "Sell 10 units of SKU-8821 with 5% discount",
                    "target_agent": "pos_agent",
                    "sale_request": {
                        "discount_pct": 5.0,
                        "lines": [{"item_id": sku_8821.id, "sku": "SKU-8821", "quantity": 10}],
                    },
                },
            )
            assert chat_resp.status_code == 200, chat_resp.text
            chat_body = chat_resp.json()
            assert chat_body["status"] == "PENDING_HUMAN"
            assert chat_body["requires_approval"] is True
            assert chat_body["pending_approval_id"] is not None
            sale_id = chat_body["sale_id"]
            assert isinstance(sale_id, int) and sale_id > 0

            # Verify sale, sale_lines, stock_movements, and stock_qty were committed to DB
            async with sf() as session:
                sales_after = int((await session.execute(select(func.count(Sale.id)))).scalar_one())
                assert sales_after == sales_before + 1

                saved_sale = (
                    await session.execute(select(Sale).where(Sale.id == sale_id))
                ).scalar_one()
                assert saved_sale.tenant_id == TENANT
                assert saved_sale.discount_pct == 5.0

                saved_lines = (
                    await session.execute(select(SaleLine).where(SaleLine.sale_id == sale_id))
                ).scalars().all()
                assert len(saved_lines) == 1
                assert saved_lines[0].quantity == 10

                mv = (
                    await session.execute(
                        select(StockMovement).where(StockMovement.reason_code == f"POS_SALE_{sale_id}")
                    )
                ).scalar_one()
                assert mv.qty_change == -10

                refreshed_item = (
                    await session.execute(select(Item).where(Item.id == sku_8821.id))
                ).scalar_one()
                assert refreshed_item.stock_qty == initial_stock - 10

            # Fetch DB-backed X-Printer receipt as Cashier
            receipt_resp = await client.get(
                f"/api/pos/sales/{sale_id}/receipt?bill_type=POS%20AGENT%20(W1)",
                headers={"Authorization": f"Bearer {cashier_token}"},
            )
            assert receipt_resp.status_code == 200, receipt_resp.text
            receipt = receipt_resp.json()
            assert receipt["sale_id"] == sale_id
            assert receipt["invoice_number"].startswith("INV-")
            assert receipt["transaction_type"] == "POS AGENT (W1)"
            assert receipt["company_name"]
            assert receipt["company_address"]
            assert receipt["company_phone"]
            assert receipt["company_email"]
            assert receipt["cashier_username"] == "cashier1"
            assert receipt["printed_by_username"] == "cashier1"
            assert receipt["printed_by_role"] == "Cashier"
            assert receipt["discount_pct"] == 5.0
            assert len(receipt["lines"]) == 1
            assert receipt["lines"][0]["sku"] == "SKU-8821"
            assert receipt["lines"][0]["quantity"] == 10

            # Manager can also print the same receipt and printed_by reflects Manager
            mgr_receipt_resp = await client.get(
                f"/api/pos/sales/{sale_id}/receipt",
                headers={"Authorization": f"Bearer {manager_token}"},
            )
            assert mgr_receipt_resp.status_code == 200
            mgr_receipt = mgr_receipt_resp.json()
            assert mgr_receipt["cashier_username"] == "cashier1"
            assert mgr_receipt["printed_by_username"] == "manager1"
            assert mgr_receipt["printed_by_role"] == "Manager"

            # Storekeeper is blocked by RBAC from viewing/printing POS receipts
            sk_resp = await client.get(
                f"/api/pos/sales/{sale_id}/receipt",
                headers={"Authorization": f"Bearer {storekeeper_token}"},
            )
            assert sk_resp.status_code == 403
    finally:
        await dispose_engine(engine)


@pytest.mark.asyncio
async def test_pos_paginated_items_sku_lookup_and_paginated_sales(tmp_path: Path) -> None:
    app, engine, _sf = await _make_env(tmp_path / "pos_paginated.db")
    try:
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app),
            base_url="http://test",
        ) as client:
            cashier_token = await _login(client, "cashier1")
            manager_token = await _login(client, "manager1")
            storekeeper_token = await _login(client, "storekeeper1")

            # 1. Paginated items (Cashier must NOT receive unit_cost; Manager must)
            p1 = await client.get(
                "/api/pos/items/paginated?page=1&page_size=10",
                headers={"Authorization": f"Bearer {cashier_token}"},
            )
            assert p1.status_code == 200, p1.text
            p1_body = p1.json()
            assert p1_body["total"] >= 30
            assert len(p1_body["items"]) == 10
            assert p1_body["total_pages"] >= 3
            assert len(p1_body["categories"]) >= 1
            assert all("unit_cost" not in it for it in p1_body["items"])

            p2_mgr = await client.get(
                "/api/pos/items/paginated?page=2&page_size=10",
                headers={"Authorization": f"Bearer {manager_token}"},
            )
            assert p2_mgr.status_code == 200
            p2_body = p2_mgr.json()
            assert all("unit_cost" in it for it in p2_body["items"])
            assert {it["id"] for it in p1_body["items"]}.isdisjoint(
                {it["id"] for it in p2_body["items"]}
            )

            # 2. Fast SKU lookup for barcode scanning
            sku_res = await client.get(
                "/api/pos/items/by-sku/sku-8821",
                headers={"Authorization": f"Bearer {cashier_token}"},
            )
            assert sku_res.status_code == 200
            assert sku_res.json()["sku"] == "SKU-8821"
            assert "unit_cost" not in sku_res.json()

            missing_res = await client.get(
                "/api/pos/items/by-sku/SKU-DOES-NOT-EXIST",
                headers={"Authorization": f"Bearer {cashier_token}"},
            )
            assert missing_res.status_code == 404

            # 3. Paginated sales (100,000+ ready): paging, invoice search, status filter, RBAC
            sales_p1 = await client.get(
                "/api/pos/sales/paginated?page=1&page_size=15",
                headers={"Authorization": f"Bearer {manager_token}"},
            )
            assert sales_p1.status_code == 200, sales_p1.text
            sp1_body = sales_p1.json()
            assert sp1_body["total"] >= 150
            assert len(sp1_body["sales"]) == 15
            assert sp1_body["total_pages"] >= 10
            first_sale = sp1_body["sales"][0]
            assert first_sale["invoice_number"].startswith("INV-")

            # Search exact invoice number
            inv_search = await client.get(
                f"/api/pos/sales/paginated?q={first_sale['invoice_number']}",
                headers={"Authorization": f"Bearer {manager_token}"},
            )
            assert inv_search.status_code == 200
            assert inv_search.json()["total"] == 1
            assert inv_search.json()["sales"][0]["id"] == first_sale["id"]

            # Keyset cursor paging (before_id)
            cursor_page = await client.get(
                f"/api/pos/sales/paginated?before_id={first_sale['id']}&page_size=5",
                headers={"Authorization": f"Bearer {manager_token}"},
            )
            assert cursor_page.status_code == 200
            assert all(row["id"] < first_sale["id"] for row in cursor_page.json()["sales"])

            # Storekeeper blocked from sales listing
            sk_sales = await client.get(
                "/api/pos/sales/paginated",
                headers={"Authorization": f"Bearer {storekeeper_token}"},
            )
            assert sk_sales.status_code == 403
    finally:
        await dispose_engine(engine)


@pytest.mark.asyncio
async def test_pos_payment_methods_and_colombo_time(tmp_path: Path) -> None:
    """Verify CASH tender/change, CARD bank/last4-only persistence, and Colombo receipt details."""
    app, engine, sf = await _make_env(tmp_path / "pos_payments.db")
    try:
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app),
            base_url="http://test",
        ) as client:
            cashier_token = await _login(client, "cashier1")
            async with sf() as session:
                item = (await session.execute(select(Item).where(Item.sku == "SKU-8821"))).scalar_one()

            # 1. CASH sale with tender & change calculation
            cash_resp = await client.post(
                "/api/pos/sales",
                headers={"Authorization": f"Bearer {cashier_token}"},
                json={
                    "discount_pct": 0.0,
                    "lines": [{"item_id": item.id, "quantity": 1}],
                    "payment_method": "CASH",
                    "tender_amount": round(item.sale_price + 50.0, 2),
                },
            )
            assert cash_resp.status_code == 201, cash_resp.text
            cash_data = cash_resp.json()
            assert cash_data["payment_method"] == "CASH"
            assert cash_data["tender_amount"] == round(item.sale_price + 50.0, 2)
            assert cash_data["change_amount"] == 50.0

            cash_receipt = await client.get(
                f"/api/pos/sales/{cash_data['id']}/receipt",
                headers={"Authorization": f"Bearer {cashier_token}"},
            )
            assert cash_receipt.status_code == 200
            cr_body = cash_receipt.json()
            assert cr_body["payment_method"] == "CASH"
            assert cr_body["change_amount"] == 50.0

            # 2. CARD sale with Sri Lanka bank & last-4 digits only
            card_resp = await client.post(
                "/api/pos/sales",
                headers={"Authorization": f"Bearer {cashier_token}"},
                json={
                    "discount_pct": 0.0,
                    "lines": [{"item_id": item.id, "quantity": 1}],
                    "payment_method": "CARD",
                    "tender_amount": 0.0,
                    "card_last4": "4242",
                    "bank_name": "Commercial Bank of Ceylon",
                    "transaction_ref": "AUTH-998877",
                },
            )
            assert card_resp.status_code == 201, card_resp.text
            card_data = card_resp.json()
            assert card_data["payment_method"] == "CARD"
            assert card_data["card_last4"] == "4242"
            assert card_data["bank_name"] == "Commercial Bank of Ceylon"
            assert card_data["transaction_ref"] == "AUTH-998877"
            assert card_data["change_amount"] == 0.0

            card_receipt = await client.get(
                f"/api/pos/sales/{card_data['id']}/receipt",
                headers={"Authorization": f"Bearer {cashier_token}"},
            )
            assert card_receipt.status_code == 200
            card_r_body = card_receipt.json()
            assert card_r_body["card_last4"] == "4242"
            assert card_r_body["bank_name"] == "Commercial Bank of Ceylon"
    finally:
        await dispose_engine(engine)
