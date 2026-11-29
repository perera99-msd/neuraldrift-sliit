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


@pytest.mark.asyncio
async def test_base_package_role_seat_quotas_vs_unlimited_platform_owner(
    tmp_path: Path,
) -> None:
    """Enforce 1 Admin, 2 Manager, 2 Purchasing_Officer, 2 Storekeeper, 3 Cashier on customer tenants while keeping tenant_demo unlimited."""
    app, engine, _sf = await _make_env(tmp_path / "rbac_quotas.db")
    try:
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app),
            base_url="http://test",
        ) as client:
            # 1. Zentio Platform Owner (`tenant_demo`) has UNLIMITED role seats
            platform_admin = await _login(client, "admin1")
            platform_headers = {"Authorization": f"Bearer {platform_admin['access_token']}"}

            demo_users_resp = await client.get("/api/rbac/users", headers=platform_headers)
            assert demo_users_resp.status_code == 200, demo_users_resp.text
            demo_payload = demo_users_resp.json()
            assert demo_payload["unlimited"] is True
            assert demo_payload["total_max"] is None
            for r_key in ("Admin", "Manager", "Purchasing_Officer", "Storekeeper", "Cashier"):
                assert demo_payload["role_quotas"][r_key]["unlimited"] is True
                assert demo_payload["role_quotas"][r_key]["max"] is None

            # Create 2 extra Admins and 4 extra Cashiers in `tenant_demo` -> all succeed
            for i in range(1, 3):
                r = await client.post(
                    "/api/rbac/users",
                    headers=platform_headers,
                    json={
                        "username": f"zentio_owner_admin_extra_{i}",
                        "password": "password123",
                        "email": f"admin_extra_{i}@zentio-erp.io",
                        "assigned_role": "Admin",
                    },
                )
                assert r.status_code == 201, r.text

            for i in range(1, 5):
                r = await client.post(
                    "/api/rbac/users",
                    headers=platform_headers,
                    json={
                        "username": f"zentio_owner_cashier_extra_{i}",
                        "password": "password123",
                        "email": f"cashier_extra_{i}@zentio-erp.io",
                        "assigned_role": "Cashier",
                    },
                )
                assert r.status_code == 201, r.text

            # 2. Self-registered Base Package (`core_full`) business tenant has strict per-role caps
            reg_resp = await client.post(
                "/api/saas/register",
                json={
                    "owner_name": "Nimali Silva",
                    "email": "nimali@ceylongrocers.lk",
                    "password": "password123",
                    "business_name": "Ceylon Grocers Pvt Ltd",
                    "plan_code": "core_full",
                },
            )
            assert reg_resp.status_code == 201, reg_resp.text
            reg_data = reg_resp.json()
            tenant_id = reg_data["tenant_id"]
            owner_headers = {"Authorization": f"Bearer {reg_data['access_token']}"}

            # Approve tenant via Platform Admin so RBAC mutations unlock
            approve_resp = await client.post(
                f"/api/saas/registrations/{tenant_id}/decide",
                headers=platform_headers,
                json={"decision": "APPROVE", "note": "Approved for quota test"},
            )
            assert approve_resp.status_code == 200, approve_resp.text

            # Inspect initial quotas: Admin is already 1/1 (the registered owner)
            t_users_resp = await client.get("/api/rbac/users", headers=owner_headers)
            assert t_users_resp.status_code == 200
            t_body = t_users_resp.json()
            assert t_body["unlimited"] is False
            assert t_body["total_used"] == 1
            assert t_body["total_max"] == 10
            assert t_body["role_quotas"]["Admin"]["used"] == 1
            assert t_body["role_quotas"]["Admin"]["max"] == 1
            assert t_body["role_quotas"]["Admin"]["at_limit"] is True
            assert t_body["role_quotas"]["Manager"]["max"] == 2
            assert t_body["role_quotas"]["Purchasing_Officer"]["max"] == 2
            assert t_body["role_quotas"]["Storekeeper"]["max"] == 2
            assert t_body["role_quotas"]["Cashier"]["max"] == 3

            owner_user_id = t_body["users"][0]["id"]

            # 2nd Admin is rejected (max 1)
            extra_admin = await client.post(
                "/api/rbac/users",
                headers=owner_headers,
                json={
                    "username": "cg_admin_2",
                    "password": "password123",
                    "assigned_role": "Admin",
                },
            )
            assert extra_admin.status_code in (400, 409)
            assert extra_admin.json()["detail"]["code"] == "PLAN_SEAT_LIMIT_REACHED"

            # Custom role with `base_role="Admin"` ALSO counts against the 1-Admin cap
            custom_admin_role = await client.post(
                "/api/rbac/roles",
                headers=owner_headers,
                json={
                    "name": "Co_Owner_Admin",
                    "description": "Custom Admin-tier role",
                    "base_role": "Admin",
                    "tasks": ["dashboard:view", "rbac:manage_users"],
                },
            )
            assert custom_admin_role.status_code == 201
            custom_admin_user = await client.post(
                "/api/rbac/users",
                headers=owner_headers,
                json={
                    "username": "cg_co_owner",
                    "password": "password123",
                    "assigned_role": "Co_Owner_Admin",
                },
            )
            assert custom_admin_user.status_code in (400, 409)
            assert custom_admin_user.json()["detail"]["code"] == "PLAN_SEAT_LIMIT_REACHED"

            # Owner CAN still update their own Admin profile without false-positive cap error
            self_upd = await client.put(
                f"/api/rbac/users/{owner_user_id}",
                headers=owner_headers,
                json={"masked_contact": "+94-77-123-4567", "assigned_role": "Admin"},
            )
            assert self_upd.status_code == 200, self_upd.text

            # Fill exact caps for Manager (2), Purchasing_Officer (2), Storekeeper (2), Cashier (3)
            role_caps = [
                ("Manager", 2),
                ("Purchasing_Officer", 2),
                ("Storekeeper", 2),
                ("Cashier", 3),
            ]
            created_cashier_id: int | None = None
            for role_name, cap in role_caps:
                for idx in range(1, cap + 1):
                    ok_resp = await client.post(
                        "/api/rbac/users",
                        headers=owner_headers,
                        json={
                            "username": f"cg_{role_name.lower()}_{idx}",
                            "password": "password123",
                            "assigned_role": role_name,
                        },
                    )
                    assert ok_resp.status_code == 201, f"{role_name} #{idx} failed: {ok_resp.text}"
                    if role_name == "Cashier" and created_cashier_id is None:
                        created_cashier_id = ok_resp.json()["id"]

                # Exceeding cap by 1 must fail with PLAN_SEAT_LIMIT_REACHED
                over_resp = await client.post(
                    "/api/rbac/users",
                    headers=owner_headers,
                    json={
                        "username": f"cg_{role_name.lower()}_overflow",
                        "password": "password123",
                        "assigned_role": role_name,
                    },
                )
                assert over_resp.status_code in (400, 409), over_resp.text
                assert over_resp.json()["detail"]["code"] == "PLAN_SEAT_LIMIT_REACHED"

            # Reassigning an existing Cashier into a full role (`Manager` 2/2) is also blocked
            assert created_cashier_id is not None
            reassign_over = await client.patch(
                f"/api/rbac/users/{created_cashier_id}/role",
                headers=owner_headers,
                json={"role_name": "Manager"},
            )
            assert reassign_over.status_code in (400, 409)
            assert reassign_over.json()["detail"]["code"] == "PLAN_SEAT_LIMIT_REACHED"
    finally:
        await dispose_engine(engine)


@pytest.mark.asyncio
async def test_user_rename_username_full_name_and_fk_safe_delete(tmp_path: Path) -> None:
    """Verify full user CRUD: creating with full_name, renaming username & full_name, uniqueness validation, and FK-safe delete."""
    from datetime import date as dt_date
    from project.erp.models import AttendanceRecord, AttendanceStatus, PODraftBackup

    app, engine, sf = await _make_env(tmp_path / "rbac_user_rename.db")
    try:
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app),
            base_url="http://test",
        ) as client:
            admin_login = await _login(client, "admin1")
            admin_headers = {"Authorization": f"Bearer {admin_login['access_token']}"}

            # 1. Create user with full_name + username
            create_resp = await client.post(
                "/api/rbac/users",
                headers=admin_headers,
                json={
                    "username": "nimal_cashier",
                    "full_name": "Nimal Perera",
                    "password": "password123",
                    "email": "nimal@zentio-erp.io",
                    "masked_contact": "+94-77-***-2200",
                    "assigned_role": "Cashier",
                },
            )
            assert create_resp.status_code == 201, create_resp.text
            created = create_resp.json()
            assert created["username"] == "nimal_cashier"
            assert created["full_name"] == "Nimal Perera"
            user_id = created["id"]

            list_resp = await client.get("/api/rbac/users", headers=admin_headers)
            assert list_resp.status_code == 200
            matched = [u for u in list_resp.json()["users"] if u["id"] == user_id]
            assert len(matched) == 1
            assert matched[0]["full_name"] == "Nimal Perera"

            # 2. Rename both username and full_name via PUT /api/rbac/users/{id}
            upd_resp = await client.put(
                f"/api/rbac/users/{user_id}",
                headers=admin_headers,
                json={
                    "username": "nimal_lead",
                    "full_name": "Nimal K. Perera",
                    "email": "nimal.lead@zentio-erp.io",
                    "assigned_role": "Cashier",
                },
            )
            assert upd_resp.status_code == 200, upd_resp.text
            updated = upd_resp.json()
            assert updated["username"] == "nimal_lead"
            assert updated["full_name"] == "Nimal K. Perera"

            # Old username can no longer log in; new username works and /api/auth/me reflects both
            old_login = await client.post(
                "/api/auth/login",
                json={"username": "nimal_cashier", "password": "password123"},
            )
            assert old_login.status_code == 401

            new_login = await _login(client, "nimal_lead")
            assert new_login["username"] == "nimal_lead"
            me_resp = await client.get(
                "/api/auth/me",
                headers={"Authorization": f"Bearer {new_login['access_token']}"},
            )
            assert me_resp.status_code == 200
            assert me_resp.json()["username"] == "nimal_lead"
            assert me_resp.json()["full_name"] == "Nimal K. Perera"

            # 3. Duplicate username (case-insensitive) & blank/short username validation
            dup_resp = await client.put(
                f"/api/rbac/users/{user_id}",
                headers=admin_headers,
                json={"username": "ADMIN1"},
            )
            assert dup_resp.status_code == 409
            assert dup_resp.json()["detail"]["error_code"] == "USERNAME_EXISTS"

            bad_resp = await client.put(
                f"/api/rbac/users/{user_id}",
                headers=admin_headers,
                json={"username": "  x  "},
            )
            assert bad_resp.status_code == 422
            assert bad_resp.json()["detail"]["error_code"] == "INVALID_USERNAME"

            # 4. FK-safe delete when user owns PODraftBackup & recorded AttendanceRecord
            async with sf() as session:
                session.add(
                    PODraftBackup(
                        tenant_id="tenant_demo",
                        employee_id=user_id,
                        po_number_preview="PO-DRAFT-1",
                        lines_json=[],
                    )
                )
                session.add(
                    AttendanceRecord(
                        tenant_id="tenant_demo",
                        employee_id=user_id,
                        date=dt_date(2026, 11, 28),
                        status=AttendanceStatus.PRESENT,
                        recorded_by=user_id,
                    )
                )
                await session.commit()

            del_resp = await client.delete(
                f"/api/rbac/users/{user_id}",
                headers=admin_headers,
            )
            assert del_resp.status_code == 200, del_resp.text
            assert del_resp.json()["status"] == "deleted"
    finally:
        await dispose_engine(engine)
