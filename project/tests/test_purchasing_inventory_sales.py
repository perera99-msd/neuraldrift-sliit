"""End-to-end tests for the separated Inventory, Purchasing (P2P), and Sales (O2C) suites."""

from __future__ import annotations

from pathlib import Path

import httpx
import pytest

from project.erp.app import create_app
from project.erp.database import (
    create_engine_for_url,
    create_session_factory,
    dispose_engine,
    get_db,
    init_db,
)
from project.erp.seed import seed_database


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
        "/api/auth/login", json={"username": username, "password": "password123"}
    )
    assert resp.status_code == 200, resp.text
    return resp.json()["access_token"]


@pytest.mark.asyncio
async def test_warehouses_transfers_and_enriched_movements(tmp_path: Path) -> None:
    """Verify Warehouses CRUD, per-warehouse balances, inter-warehouse transfers, and movement ledger."""
    app, engine, _ = await _make_env(tmp_path / "wh_suite.db")
    try:
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app), base_url="http://test"
        ) as client:
            sk_token = await _login(client, "storekeeper1")
            headers = {"Authorization": f"Bearer {sk_token}"}

            # 1. Default warehouses auto-seeded and synced with existing items
            wh_resp = await client.get("/api/warehouses/", headers=headers)
            assert wh_resp.status_code == 200, wh_resp.text
            whs = wh_resp.json()
            assert len(whs) >= 2
            main_wh = next(w for w in whs if w["is_default"])
            floor_wh = next(w for w in whs if not w["is_default"])
            assert main_wh["total_units"] > 0

            # 2. Create, update, and delete a custom warehouse
            new_wh = await client.post(
                "/api/warehouses/",
                headers=headers,
                json={
                    "code": "wh-kandy",
                    "name": "Kandy Regional Hub",
                    "address": "Peradeniya Rd",
                    "capacity": 3000,
                },
            )
            assert new_wh.status_code == 201, new_wh.text
            wh_id = new_wh.json()["id"]
            assert new_wh.json()["code"] == "WH-KANDY"

            upd_wh = await client.put(
                f"/api/warehouses/{wh_id}",
                headers=headers,
                json={"name": "Kandy Central Hub", "capacity": 4000},
            )
            assert upd_wh.status_code == 200
            assert upd_wh.json()["name"] == "Kandy Central Hub"

            del_wh = await client.delete(f"/api/warehouses/{wh_id}", headers=headers)
            assert del_wh.status_code == 200

            # 3. Transfer stock from WH-MAIN -> WH-FLOOR and verify StockMovement TRANSFER entry
            stocks = (await client.get("/api/warehouses/stocks", headers=headers)).json()
            stocked_row = next(r for r in stocks if r["warehouse_id"] == main_wh["id"] and r["quantity"] >= 5)

            trf_resp = await client.post(
                "/api/warehouses/transfers",
                headers=headers,
                json={
                    "from_warehouse_id": main_wh["id"],
                    "to_warehouse_id": floor_wh["id"],
                    "item_id": stocked_row["item_id"],
                    "quantity": 3,
                    "notes": "Restock retail counter",
                },
            )
            assert trf_resp.status_code == 201, trf_resp.text
            assert trf_resp.json()["transfer_number"].startswith("TRF-")

            mov_resp = await client.get(
                "/api/stock/movements?movement_type=TRANSFER", headers=headers
            )
            assert mov_resp.status_code == 200
            movs = mov_resp.json()
            assert len(movs) >= 1
            assert movs[0]["sku"] == stocked_row["sku"]
    finally:
        await dispose_engine(engine)


@pytest.mark.asyncio
async def test_purchasing_supplier_bills_three_way_match_and_rbac(tmp_path: Path) -> None:
    """Verify Supplier Bills CRUD, 3-way PO match detection, payment recording, and RBAC."""
    app, engine, _ = await _make_env(tmp_path / "purch_suite.db")
    try:
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app), base_url="http://test"
        ) as client:
            po_token = await _login(client, "purchasing1")
            cashier_token = await _login(client, "cashier1")
            po_hdr = {"Authorization": f"Bearer {po_token}"}

            # Cashier is strictly blocked from viewing supplier bills
            denied = await client.get(
                "/api/purchasing/bills",
                headers={"Authorization": f"Bearer {cashier_token}"},
            )
            assert denied.status_code == 403

            # Fetch an existing PO to test 3-Way Match
            pos = (await client.get("/api/po/", headers=po_hdr)).json()
            target_po = pos[0]
            expected_sub = round(
                sum(ln["ordered_qty"] * ln["unit_price"] for ln in target_po["lines"]), 2
            )

            bill_resp = await client.post(
                "/api/purchasing/bills",
                headers=po_hdr,
                json={
                    "supplier_id": target_po["supplier_id"],
                    "po_id": target_po["id"],
                    "vendor_invoice_ref": "VINV-2026-01",
                    "subtotal": expected_sub,
                    "tax_amount": 50.0,
                },
            )
            assert bill_resp.status_code == 201, bill_resp.text
            bill = bill_resp.json()
            assert bill["match_status"] == "MATCHED"
            assert bill["balance_due"] == round(expected_sub + 50.0, 2)

            # Partial payment -> PARTIALLY_PAID, then remaining -> PAID
            pay1 = await client.post(
                f"/api/purchasing/bills/{bill['id']}/pay",
                headers=po_hdr,
                json={"amount": 25.0, "payment_method": "BANK_TRANSFER", "payment_reference": "REF1"},
            )
            assert pay1.status_code == 200
            assert pay1.json()["status"] == "PARTIALLY_PAID"

            rem = pay1.json()["balance_due"]
            pay2 = await client.post(
                f"/api/purchasing/bills/{bill['id']}/pay",
                headers=po_hdr,
                json={"amount": rem, "payment_method": "BANK_TRANSFER", "payment_reference": "REF2"},
            )
            assert pay2.status_code == 200
            assert pay2.json()["status"] == "PAID"
            assert pay2.json()["balance_due"] == 0.0
    finally:
        await dispose_engine(engine)


@pytest.mark.asyncio
async def test_sales_order_to_cash_full_lifecycle(tmp_path: Path) -> None:
    """Verify Customer -> Quotation -> Sales Order -> Dispatch (stock -) -> Invoice -> Payment -> Return."""
    app, engine, _ = await _make_env(tmp_path / "sales_o2c.db")
    try:
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app), base_url="http://test"
        ) as client:
            mgr_token = await _login(client, "manager1")
            cashier_token = await _login(client, "cashier1")
            mgr_hdr = {"Authorization": f"Bearer {mgr_token}"}

            items = (await client.get("/api/stock/items?limit=20", headers=mgr_hdr)).json()
            item = next(it for it in items if it["stock_qty"] >= 10)
            opening_qty = item["stock_qty"]

            # 1. Create B2B Customer
            cust_resp = await client.post(
                "/api/sales/customers",
                headers=mgr_hdr,
                json={
                    "name": "Apex Wholesale Lanka",
                    "customer_type": "WHOLESALE",
                    "contact_person": "Ruwan",
                    "phone": "+94-77-111-2222",
                    "credit_limit": 500000.0,
                    "payment_terms_days": 30,
                },
            )
            assert cust_resp.status_code == 201, cust_resp.text
            cust_id = cust_resp.json()["id"]

            # Cashier >10% discount on quotation must be blocked
            bad_qtn = await client.post(
                "/api/sales/quotations",
                headers={"Authorization": f"Bearer {cashier_token}"},
                json={
                    "customer_id": cust_id,
                    "discount_pct": 15.0,
                    "lines": [{"item_id": item["id"], "quantity": 2}],
                },
            )
            assert bad_qtn.status_code == 403

            # 2. Create Quotation -> Convert to Sales Order
            qtn_resp = await client.post(
                "/api/sales/quotations",
                headers=mgr_hdr,
                json={
                    "customer_id": cust_id,
                    "discount_pct": 5.0,
                    "tax_pct": 0.0,
                    "lines": [{"item_id": item["id"], "quantity": 4, "unit_price": 100.0}],
                },
            )
            assert qtn_resp.status_code == 201, qtn_resp.text
            qtn_id = qtn_resp.json()["id"]
            assert qtn_resp.json()["total_amount"] == 380.0

            ord_resp = await client.post(
                f"/api/sales/quotations/{qtn_id}/convert-to-order", headers=mgr_hdr
            )
            assert ord_resp.status_code == 201, ord_resp.text
            ord_id = ord_resp.json()["id"]

            # 3. Dispatch Sales Order -> Deducts 4 units from stock
            disp_resp = await client.post(f"/api/sales/orders/{ord_id}/dispatch", headers=mgr_hdr)
            assert disp_resp.status_code == 200, disp_resp.text
            assert disp_resp.json()["status"] == "DISPATCHED"

            after_disp = (
                await client.get(f"/api/stock/items/{item['sku']}", headers=mgr_hdr)
            ).json()
            assert after_disp["stock_qty"] == opening_qty - 4

            # 4. Generate Invoice & Record Partial Payment
            inv_resp = await client.post(
                f"/api/sales/orders/{ord_id}/convert-to-invoice", headers=mgr_hdr
            )
            assert inv_resp.status_code == 201, inv_resp.text
            inv = inv_resp.json()
            assert inv["total_amount"] == 380.0

            pay_resp = await client.post(
                f"/api/sales/invoices/{inv['id']}/record-payment",
                headers=mgr_hdr,
                json={"amount": 180.0, "payment_method": "CARD", "payment_reference": "AUTH-01"},
            )
            assert pay_resp.status_code == 200
            assert pay_resp.json()["status"] == "PARTIALLY_PAID"
            assert pay_resp.json()["balance_due"] == 200.0

            # 5. Customer Return of 1 unit with RESTOCK -> Restores 1 unit & credits invoice
            ret_resp = await client.post(
                "/api/sales/returns",
                headers=mgr_hdr,
                json={
                    "customer_id": cust_id,
                    "invoice_id": inv["id"],
                    "disposition": "RESTOCK",
                    "reason": "Box dented",
                    "lines": [{"item_id": item["id"], "quantity": 1, "unit_price": 95.0}],
                },
            )
            assert ret_resp.status_code == 201, ret_resp.text
            ret_id = ret_resp.json()["id"]

            app_ret = await client.post(f"/api/sales/returns/{ret_id}/approve", headers=mgr_hdr)
            assert app_ret.status_code == 200, app_ret.text
            assert app_ret.json()["status"] == "CREDITED"

            after_ret = (
                await client.get(f"/api/stock/items/{item['sku']}", headers=mgr_hdr)
            ).json()
            assert after_ret["stock_qty"] == opening_qty - 3
    finally:
        await dispose_engine(engine)
