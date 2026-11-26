"""Tests for Dynamic Role-Based Action Management, Task Enforcement, and User CRUD."""

from __future__ import annotations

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
from project.erp.models import Item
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
async def test_custom_role_task_enforcement_and_user_crud(tmp_path: Path) -> None:
    """Verify creating custom roles, assigning tasks, user CRUD, and strict task enforcement."""
    app, engine, sf = await _make_env(tmp_path / "rbac_mgmt.db")
    try:
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app),
            base_url="http://test",
        ) as client:
            admin_login = await _login(client, "admin1")
            admin_token = admin_login["access_token"]
            assert "rbac:manage_roles" in admin_login["permissions"]
            assert "rbac:manage_users" in admin_login["permissions"]

            cashier_login = await _login(client, "cashier1")
            cashier_token = cashier_login["access_token"]

            # Cashier cannot manage roles or users
            denied_roles = await client.post(
                "/api/rbac/roles",
                headers={"Authorization": f"Bearer {cashier_token}"},
                json={"name": "RogueRole", "description": "no", "base_role": "Cashier", "tasks": []},
            )
            assert denied_roles.status_code == 403

            # 1. Admin creates a custom role with ONLY pos:view_sales (no pos:checkout)
            role_resp = await client.post(
                "/api/rbac/roles",
                headers={"Authorization": f"Bearer {admin_token}"},
                json={
                    "name": "POS_Auditor",
                    "description": "Can view sales receipts but cannot ring up new sales",
                    "base_role": "Manager",
                    "tasks": ["dashboard:view", "pos:view_sales"],
                },
            )
            assert role_resp.status_code == 201, role_resp.text
            auditor_role = role_resp.json()
            assert auditor_role["name"] == "POS_Auditor"
            assert auditor_role["tasks_json"] == ["dashboard:view", "pos:view_sales"]

            # 2. Admin creates a new user assigned to POS_Auditor
            create_user_resp = await client.post(
                "/api/rbac/users",
                headers={"Authorization": f"Bearer {admin_token}"},
                json={
                    "username": "auditor1",
                    "password": "password123",
                    "email": "auditor1@zentio-erp.io",
                    "masked_contact": "+94-77-***-9001",
                    "assigned_role": "POS_Auditor",
                },
            )
            assert create_user_resp.status_code == 201, create_user_resp.text
            auditor_user = create_user_resp.json()
            assert auditor_user["assigned_role"] == "POS_Auditor"

            # 3. Auditor logs in and receives exact assigned permissions
            auditor_login = await _login(client, "auditor1")
            auditor_token = auditor_login["access_token"]
            assert auditor_login["assigned_role"] == "POS_Auditor"
            assert auditor_login["permissions"] == ["dashboard:view", "pos:view_sales"]

            # Allowed task: pos:view_sales
            sales_list = await client.get(
                "/api/pos/sales/paginated",
                headers={"Authorization": f"Bearer {auditor_token}"},
            )
            assert sales_list.status_code == 200

            # Disallowed task: pos:checkout -> 403 TASK_NOT_ASSIGNED
            async with sf() as session:
                item = (await session.execute(select(Item).where(Item.sku == "SKU-8821"))).scalar_one()

            blocked_sale = await client.post(
                "/api/pos/sales",
                headers={"Authorization": f"Bearer {auditor_token}"},
                json={"discount_pct": 0.0, "lines": [{"item_id": item.id, "quantity": 1}]},
            )
            assert blocked_sale.status_code == 403
            assert blocked_sale.json()["detail"]["task_code"] == "TASK_NOT_ASSIGNED"

            # 4. Admin grants pos:checkout to POS_Auditor -> auditor1 can now checkout!
            upd_role = await client.put(
                f"/api/rbac/roles/{auditor_role['id']}",
                headers={"Authorization": f"Bearer {admin_token}"},
                json={"tasks": ["dashboard:view", "pos:view_sales", "pos:checkout"]},
            )
            assert upd_role.status_code == 200
            assert "pos:checkout" in upd_role.json()["tasks_json"]

            allowed_sale = await client.post(
                "/api/pos/sales",
                headers={"Authorization": f"Bearer {auditor_token}"},
                json={"discount_pct": 0.0, "lines": [{"item_id": item.id, "quantity": 1}]},
            )
            assert allowed_sale.status_code == 201, allowed_sale.text

            # 5. Update user & reassign role, then delete user & custom role
            upd_user = await client.put(
                f"/api/rbac/users/{auditor_user['id']}",
                headers={"Authorization": f"Bearer {admin_token}"},
                json={"email": "updated-auditor@zentio-erp.io", "assigned_role": "Cashier"},
            )
            assert upd_user.status_code == 200
            assert upd_user.json()["assigned_role"] == "Cashier"

            del_user = await client.delete(
                f"/api/rbac/users/{auditor_user['id']}",
                headers={"Authorization": f"Bearer {admin_token}"},
            )
            assert del_user.status_code == 200

            del_role = await client.delete(
                f"/api/rbac/roles/{auditor_role['id']}",
                headers={"Authorization": f"Bearer {admin_token}"},
            )
            assert del_role.status_code == 200
    finally:
        await dispose_engine(engine)
