"""Tests for PO auto-numbering, concurrency safety, 150-item POs, search/date filter, edit, delete/cancel, and company header."""

from __future__ import annotations

import asyncio
from datetime import datetime, timezone
from pathlib import Path

import httpx
import pytest
from sqlalchemy import select

from project.erp.app import create_app
from project.erp.database import (
    create_engine_for_url,
    create_session_factory,
    dispose_engine,
    get_db,
    init_db,
)
from project.erp.models import Item, Supplier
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


async def _login(client: httpx.AsyncClient, username: str, password: str = "password123") -> dict:
    resp = await client.post("/api/auth/login", json={"username": username, "password": password})
    assert resp.status_code == 200, resp.text
    return resp.json()


@pytest.mark.asyncio
async def test_po_auto_number_concurrency_150_items_crud_and_filters(tmp_path: Path) -> None:
    app, engine, sf = await _make_env(tmp_path / "po_mgmt.db")
    try:
        async with sf() as session:
            suppliers = (await session.execute(select(Supplier).order_by(Supplier.id))).scalars().all()
            items = (await session.execute(select(Item).order_by(Item.id).limit(160))).scalars().all()
            if len(items) < 150:
                for idx in range(len(items), 155):
                    session.add(
                        Item(
                            tenant_id="tenant_demo",
                            sku=f"SKU-BULK-{idx:04d}",
                            name=f"Bulk Test Item {idx}",
                            category="Bulk",
                            unit_cost=10.0,
                            sale_price=15.0,
                            stock_qty=50,
                            reorder_point=10,
                            safety_stock=5,
                        )
                    )
                await session.commit()
                items = (await session.execute(select(Item).order_by(Item.id).limit(160))).scalars().all()
            assert len(suppliers) >= 1
            assert len(items) >= 150
            supplier_id = suppliers[0].id
            item_ids = [it.id for it in items]

        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as client:
            po_auth = await _login(client, "purchasing1")
            hdr = {"Authorization": f"Bearer {po_auth['access_token']}"}

            # 1. Preview next number, suppliers, and company header
            next_resp = await client.get("/api/po/next-number", headers=hdr)
            assert next_resp.status_code == 200
            assert next_resp.json()["po_number"].startswith("PO-")

            sup_resp = await client.get("/api/po/suppliers", headers=hdr)
            assert sup_resp.status_code == 200
            assert len(sup_resp.json()) >= 1

            hdr_resp = await client.get("/api/po/company-header", headers=hdr)
            assert hdr_resp.status_code == 200
            assert hdr_resp.json()["business_name"]

            # 2. Concurrent PO creations must never collide on po_number
            concurrent_payload = {
                "supplier_id": supplier_id,
                "status": "DRAFT",
                "notes": "Parallel test",
                "lines": [{"item_id": item_ids[0], "ordered_qty": 5, "unit_price": 12.5}],
            }
            results = await asyncio.gather(
                *[client.post("/api/po/", headers=hdr, json=concurrent_payload) for _ in range(5)]
            )
            created_numbers = []
            for r in results:
                assert r.status_code == 201, r.text
                created_numbers.append(r.json()["po_number"])
            assert len(set(created_numbers)) == 5

            # 3. Create a single PO with 150 items at once
            bulk_lines = [
                {"item_id": iid, "ordered_qty": 10, "unit_price": 25.0}
                for iid in item_ids[:150]
            ]
            bulk_resp = await client.post(
                "/api/po/",
                headers=hdr,
                json={
                    "supplier_id": supplier_id,
                    "status": "PENDING_APPROVAL",
                    "notes": "Bulk 150-item monthly order",
                    "expected_date": "2026-12-05",
                    "lines": bulk_lines,
                },
            )
            assert bulk_resp.status_code == 201, bulk_resp.text
            bulk_po = bulk_resp.json()
            assert len(bulk_po["lines"]) == 150
            assert bulk_po["po_number"].startswith("PO-")

            # 4. Search and date-wise filter (API filters created_at in UTC)
            today_str = datetime.now(timezone.utc).strftime("%Y-%m-%d")
            search_resp = await client.get(
                f"/api/po/?search={bulk_po['po_number']}&date_from={today_str}&sort=desc",
                headers=hdr,
            )
            assert search_resp.status_code == 200
            found = search_resp.json()
            assert any(p["id"] == bulk_po["id"] for p in found)

            # 5. Edit PO (update notes and lines)
            upd_resp = await client.put(
                f"/api/po/{bulk_po['id']}",
                headers=hdr,
                json={
                    "notes": "Updated 2-line order",
                    "lines": [
                        {"item_id": item_ids[0], "ordered_qty": 20, "unit_price": 30.0},
                        {"item_id": item_ids[1], "ordered_qty": 15, "unit_price": 40.0},
                    ],
                },
            )
            assert upd_resp.status_code == 200, upd_resp.text
            assert upd_resp.json()["notes"] == "Updated 2-line order"
            assert len(upd_resp.json()["lines"]) == 2

            # 6. Cancel PENDING_APPROVAL PO & delete DRAFT PO
            cancel_resp = await client.delete(f"/api/po/{bulk_po['id']}", headers=hdr)
            assert cancel_resp.status_code == 200
            assert cancel_resp.json()["status"] == "cancelled"

            draft_id = results[0].json()["id"]
            del_resp = await client.delete(f"/api/po/{draft_id}", headers=hdr)
            assert del_resp.status_code == 200
            assert del_resp.json()["status"] == "deleted"

            # 7. 30s DB draft backup isolation & new-item PO ordering
            bkp_put = await client.put(
                "/api/po/draft-backup",
                headers=hdr,
                json={
                    "po_number_preview": "PO-PREVIEW-1",
                    "supplier_id": supplier_id,
                    "notes": "Auto backup test",
                    "lines": [{"sku": "SKU-BRAND-NEW-1", "name": "Brand New Widget", "ordered_qty": 8, "unit_price": 45.0}],
                },
            )
            assert bkp_put.status_code == 200, bkp_put.text
            bkp_get = await client.get("/api/po/draft-backup", headers=hdr)
            assert bkp_get.status_code == 200
            assert bkp_get.json()["notes"] == "Auto backup test"

            new_item_po = await client.post(
                "/api/po/",
                headers=hdr,
                json={
                    "supplier_id": supplier_id,
                    "status": "DRAFT",
                    "notes": "Order brand new item",
                    "lines": [
                        {
                            "item_id": None,
                            "ordered_qty": 8,
                            "unit_price": 45.0,
                            "new_item_sku": "SKU-BRAND-NEW-1",
                            "new_item_name": "Brand New Widget",
                            "new_item_category": "Gadgets",
                        }
                    ],
                },
            )
            assert new_item_po.status_code == 201, new_item_po.text
            assert len(new_item_po.json()["lines"]) == 1
            # Draft backup is automatically cleared once saved to main purchase_orders
            bkp_after = await client.get("/api/po/draft-backup", headers=hdr)
            assert bkp_after.status_code == 200
            assert bkp_after.json() is None

            # 8. Supplier CRUD + search (contact_person, address, email, phone, landline)
            new_sup = await client.post(
                "/api/po/suppliers",
                headers=hdr,
                json={
                    "name": "Serendib Traders Pvt Ltd",
                    "contact_person": "Kasun Silva",
                    "address": "120 Galle Rd, Colombo 03",
                    "email": "kasun@serendib.lk",
                    "phone": "+94 77 555 1234",
                    "landline": "+94 11 234 9999",
                    "avg_lead_time_days": 2.5,
                },
            )
            assert new_sup.status_code == 201, new_sup.text
            sup_id = new_sup.json()["id"]
            assert new_sup.json()["landline"] == "+94 11 234 9999"

            search_sup = await client.get("/api/po/suppliers?search=Kasun", headers=hdr)
            assert search_sup.status_code == 200
            assert any(s["id"] == sup_id for s in search_sup.json())

            upd_sup = await client.put(
                f"/api/po/suppliers/{sup_id}",
                headers=hdr,
                json={"phone": "+94 77 999 0000"},
            )
            assert upd_sup.status_code == 200
            assert upd_sup.json()["phone"] == "+94 77 999 0000"

            del_sup = await client.delete(f"/api/po/suppliers/{sup_id}", headers=hdr)
            assert del_sup.status_code == 200

            # 9. Category CRUD + auto-registration from new PO item
            cats_init = await client.get("/api/po/categories", headers=hdr)
            assert cats_init.status_code == 200
            assert any(c["name"] == "Gadgets" for c in cats_init.json())

            new_cat = await client.post(
                "/api/po/categories",
                headers=hdr,
                json={"name": "Hydraulics", "description": "Valves and pumps"},
            )
            assert new_cat.status_code == 201, new_cat.text
            cat_id = new_cat.json()["id"]

            upd_cat = await client.put(
                f"/api/po/categories/{cat_id}",
                headers=hdr,
                json={"name": "Hydraulics Pro", "description": "Industrial valves"},
            )
            assert upd_cat.status_code == 200
            assert upd_cat.json()["name"] == "Hydraulics Pro"

            del_cat = await client.delete(f"/api/po/categories/{cat_id}", headers=hdr)
            assert del_cat.status_code == 200

            # 10. Quick / Manual GRN (existing + new item) & GRN search (as Storekeeper)
            sk_auth = await _login(client, "storekeeper1")
            sk_hdr = {"Authorization": f"Bearer {sk_auth['access_token']}"}
            qgrn_resp = await client.post(
                "/api/grn/quick",
                headers=sk_hdr,
                json={
                    "supplier_id": supplier_id,
                    "notes": "Quick GRN test delivery",
                    "lines": [
                        {"item_id": item_ids[0], "received_qty": 12, "rejected_qty": 2, "unit_price": 15.0},
                        {
                            "item_id": None,
                            "received_qty": 5,
                            "rejected_qty": 0,
                            "unit_price": 60.0,
                            "new_item_sku": "SKU-QGRN-99",
                            "new_item_name": "Quick GRN Valve",
                            "new_item_category": "Hydraulics",
                        },
                    ],
                },
            )
            assert qgrn_resp.status_code == 201, qgrn_resp.text
            qgrn = qgrn_resp.json()
            assert len(qgrn["lines"]) == 2
            assert qgrn["po_number"].startswith("PO-")

            grn_list = await client.get(f"/api/grn/?search={qgrn['po_number']}&sort=desc", headers=sk_hdr)
            assert grn_list.status_code == 200
            assert any(g["id"] == qgrn["id"] for g in grn_list.json())

            # 11. Stock item direct search, create, full edit, and delete
            item_create = await client.post(
                "/api/stock/items",
                headers=sk_hdr,
                json={
                    "sku": "SKU-EDIT-77",
                    "name": "Editable Bearing",
                    "category": "Bearings",
                    "unit_cost": 40.0,
                    "sale_price": 65.0,
                    "stock_qty": 20,
                    "reorder_point": 5,
                    "safety_stock": 2,
                },
            )
            assert item_create.status_code == 201, item_create.text
            created_item_id = item_create.json()["id"]

            item_search = await client.get("/api/stock/items?search=SKU-EDIT-77", headers=sk_hdr)
            assert item_search.status_code == 200
            assert any(it["id"] == created_item_id for it in item_search.json())

            item_upd = await client.put(
                f"/api/stock/items/{created_item_id}",
                headers=sk_hdr,
                json={"name": "Heavy Duty Bearing", "sale_price": 75.0, "stock_qty": 25},
            )
            assert item_upd.status_code == 200, item_upd.text
            assert item_upd.json()["name"] == "Heavy Duty Bearing"
            assert item_upd.json()["stock_qty"] == 25

            # Item now has a StockMovement from stock_qty edit -> delete returns 400 ITEM_IN_USE
            item_del_blocked = await client.delete(f"/api/stock/items/{created_item_id}", headers=sk_hdr)
            assert item_del_blocked.status_code == 400
            assert item_del_blocked.json()["detail"]["error_code"] == "ITEM_IN_USE"

            # Fresh item with 0 movements can be deleted cleanly
            item_fresh = await client.post(
                "/api/stock/items",
                headers=sk_hdr,
                json={"sku": "SKU-DEL-88", "name": "Temp Item", "category": "Temp", "unit_cost": 1.0, "sale_price": 2.0},
            )
            assert item_fresh.status_code == 201
            item_del_ok = await client.delete(f"/api/stock/items/{item_fresh.json()['id']}", headers=sk_hdr)
            assert item_del_ok.status_code == 200

            # 12. Multiple price tiers on item: create, remove a tier, and checkout at tier price
            multi_item = await client.post(
                "/api/stock/items",
                headers=sk_hdr,
                json={
                    "sku": "SKU-MULTI-99",
                    "name": "Multi Price Cable",
                    "category": "Cables",
                    "unit_cost": 80.0,
                    "sale_price": 150.0,
                    "extra_prices_json": [
                        {"label": "Wholesale", "price": 120.0},
                        {"label": "VIP", "price": 105.0},
                    ],
                    "stock_qty": 50,
                    "reorder_point": 5,
                    "safety_stock": 2,
                },
            )
            assert multi_item.status_code == 201, multi_item.text
            m_id = multi_item.json()["id"]
            assert len(multi_item.json()["extra_prices_json"]) == 2

            # Remove VIP tier
            upd_multi = await client.put(
                f"/api/stock/items/{m_id}",
                headers=sk_hdr,
                json={"extra_prices_json": [{"label": "Wholesale", "price": 120.0}]},
            )
            assert upd_multi.status_code == 200
            assert len(upd_multi.json()["extra_prices_json"]) == 1

            # Cashier checks out at selected Wholesale tier price (120.0)
            c_auth = await _login(client, "cashier1")
            c_hdr = {"Authorization": f"Bearer {c_auth['access_token']}"}
            sale_resp = await client.post(
                "/api/pos/sales",
                headers=c_hdr,
                json={
                    "discount_pct": 0.0,
                    "lines": [{"item_id": m_id, "quantity": 2, "unit_price": 120.0}],
                },
            )
            assert sale_resp.status_code == 201, sale_resp.text
            assert sale_resp.json()["total_amount"] == 240.0

            # 13. Quick GRN updating sale_price and multiple price tiers
            qgrn_price = await client.post(
                "/api/grn/quick",
                headers=sk_hdr,
                json={
                    "supplier_id": supplier_id,
                    "notes": "GRN with updated sale price & tiers",
                    "lines": [
                        {
                            "item_id": m_id,
                            "received_qty": 10,
                            "rejected_qty": 0,
                            "unit_price": 85.0,
                            "sale_price": 165.0,
                            "extra_prices_json": [
                                {"label": "Wholesale", "price": 135.0},
                                {"label": "Dealer", "price": 125.0},
                            ],
                        }
                    ],
                },
            )
            assert qgrn_price.status_code == 201, qgrn_price.text
            chk_item = await client.get("/api/stock/items/SKU-MULTI-99", headers=sk_hdr)
            assert chk_item.status_code == 200
            assert chk_item.json()["sale_price"] == 165.0
            assert len(chk_item.json()["extra_prices_json"]) == 2

            # 14. Quality Check failure & Return Note (single + multiple reasons, stock deduction, GRN update)
            stock_before = chk_item.json()["stock_qty"]
            qgrn_id = qgrn_price.json()["id"]
            rn_resp = await client.post(
                "/api/grn/returns",
                headers=sk_hdr,
                json={
                    "supplier_id": supplier_id,
                    "grn_id": qgrn_id,
                    "reasons": ["Damaged / Broken", "Packaging Defect"],
                    "notes": "Failed incoming QC check",
                    "lines": [
                        {
                            "item_id": m_id,
                            "returned_qty": 4,
                            "reasons": ["Damaged / Broken", "Packaging Defect"],
                        }
                    ],
                },
            )
            assert rn_resp.status_code == 201, rn_resp.text
            rn_data = rn_resp.json()
            assert rn_data["return_number"].startswith("RN-")
            assert rn_data["total_returned_qty"] == 4
            assert len(rn_data["reasons_json"]) == 2

            # Stock reduced by 4
            chk_after_ret = await client.get("/api/stock/items/SKU-MULTI-99", headers=sk_hdr)
            assert chk_after_ret.json()["stock_qty"] == stock_before - 4

            # GRN updated (accepted_qty reduced, rejected_qty increased)
            grn_chk = await client.get(f"/api/grn/{qgrn_id}", headers=sk_hdr)
            assert grn_chk.status_code == 200
            assert grn_chk.json()["lines"][0]["accepted_qty"] == 6
            assert grn_chk.json()["lines"][0]["rejected_qty"] == 4

            # Supplier-wise Return Notes filter
            rn_list = await client.get(f"/api/grn/returns?supplier_id={supplier_id}", headers=sk_hdr)
            assert rn_list.status_code == 200
            assert any(r["return_number"] == rn_data["return_number"] for r in rn_list.json())
    finally:
        await dispose_engine(engine)
