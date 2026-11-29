"""Release 3 tests: SaaS plans, tenant registration + logo upload, view-only lock & Admin unlock."""

from __future__ import annotations

from pathlib import Path
from typing import Any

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
from project.erp.routers import saas as saas_mod
from project.erp.seed import seed_database

# Minimal valid 1x1 transparent PNG (67 bytes)
_TINY_PNG = (
    b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01"
    b"\x08\x06\x00\x00\x00\x1f\x15\xc4\x89\x00\x00\x00\nIDATx\x9cc\x00\x01"
    b"\x00\x00\x05\x00\x01\r\n-\xb4\x00\x00\x00\x00IEND\xaeB`\x82"
)


async def _make_env(db_path: Path):
    eng = create_engine_for_url(f"sqlite+aiosqlite:///{db_path.as_posix()}")
    await init_db(eng)
    sf = create_session_factory(eng)
    async with sf() as session:
        await seed_database(session, scale="1k", seed=42)

    app = create_app(target_engine=eng)

    async def _override_db():
        async with sf() as session:
            yield session

    app.dependency_overrides[get_db] = _override_db
    return app, eng


async def _login(
    client: httpx.AsyncClient, username: str, password: str = "password123"
) -> dict[str, Any]:
    resp = await client.post(
        "/api/auth/login", json={"username": username, "password": password}
    )
    assert resp.status_code == 200, resp.text
    return resp.json()


@pytest.mark.asyncio
async def test_saas_plans_active_core_and_two_coming_soon(tmp_path: Path) -> None:
    app, eng = await _make_env(tmp_path / "saas_plans.db")
    try:
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app), base_url="http://test"
        ) as client:
            resp = await client.get("/api/saas/plans")
            assert resp.status_code == 200, resp.text
            plans = resp.json()
            assert len(plans) == 3

            by_code = {p["code"]: p for p in plans}
            assert set(by_code) == {
                "core_full",
                "growth_multi_branch",
                "enterprise_ai_cluster",
            }
            assert by_code["core_full"]["available"] is True
            assert by_code["core_full"]["coming_soon"] is False

            assert by_code["growth_multi_branch"]["available"] is False
            assert by_code["growth_multi_branch"]["coming_soon"] is True
            assert by_code["enterprise_ai_cluster"]["available"] is False
            assert by_code["enterprise_ai_cluster"]["coming_soon"] is True

            # Attempting to self-register on a coming_soon plan is rejected with 400
            bad_plan = await client.post(
                "/api/saas/register",
                json={
                    "owner_name": "Test Owner",
                    "email": "soon@example.lk",
                    "password": "password123",
                    "business_name": "Soon Retail",
                    "plan_code": "growth_multi_branch",
                },
            )
            assert bad_plan.status_code == 400
            assert bad_plan.json()["detail"]["code"] == "PLAN_COMING_SOON"
    finally:
        await dispose_engine(eng)


@pytest.mark.asyncio
async def test_saas_register_logo_upload_pending_lock_and_admin_approval_unlock(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    logos_dir = tmp_path / "saas_logos"
    monkeypatch.setattr(saas_mod, "SAAS_LOGOS_DIR", logos_dir)

    app, eng = await _make_env(tmp_path / "saas_e2e.db")
    try:
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app), base_url="http://test"
        ) as client:
            # 1. Multipart self-registration with PNG company logo
            reg_resp = await client.post(
                "/api/saas/register",
                data={
                    "owner_name": "Kasun Jayasuriya",
                    "email": "kasun@lankafresh.lk",
                    "password": "securePassword99",
                    "business_name": "Lanka Fresh Mart",
                    "plan_code": "core_full",
                    "industry": "Retail & Supermarket",
                    "business_phone": "+94 11 555 0199",
                    "business_address": "120 Galle Rd, Colombo 04",
                },
                files={"logo": ("lanka-fresh-logo.png", _TINY_PNG, "image/png")},
            )
            assert reg_resp.status_code == 201, reg_resp.text
            reg = reg_resp.json()
            owner_token = reg["access_token"]
            new_tenant_id = reg["tenant_id"]
            logo_url = reg["logo_url"]

            assert new_tenant_id.startswith("tenant_lanka_fresh_mart_")
            assert reg["onboarding_status"] == "PENDING_APPROVAL"
            assert reg["tenant_status"] == "PENDING_APPROVAL"
            assert reg["business_name"] == "Lanka Fresh Mart"
            assert logo_url.startswith("/api/saas/logos/")
            assert reg["tenant"]["status"] == "PENDING_APPROVAL"

            # Uploaded logo is served publicly with image/png content-type
            logo_resp = await client.get(logo_url)
            assert logo_resp.status_code == 200
            assert logo_resp.headers["content-type"].startswith("image/png")
            assert logo_resp.content == _TINY_PNG

            # Path traversal / invalid logo filename rejected
            bad_logo = await client.get("/api/saas/logos/..%2Fsecret.png")
            assert bad_logo.status_code in (400, 404)

            # Duplicate email or business name returns 409 Conflict
            dup_resp = await client.post(
                "/api/saas/register",
                json={
                    "owner_name": "Duplicate User",
                    "email": "kasun@lankafresh.lk",
                    "password": "securePassword99",
                    "business_name": "Another Shop",
                    "plan_code": "core_full",
                },
            )
            assert dup_resp.status_code == 409

            # 2. Pending owner can also sign in via POST /api/auth/login with email + password
            relogin = await client.post(
                "/api/auth/login",
                json={"username": "kasun@lankafresh.lk", "password": "securePassword99"},
            )
            assert relogin.status_code == 200, relogin.text
            relogin_body = relogin.json()
            assert relogin_body["tenant_id"] == new_tenant_id
            assert relogin_body["onboarding_status"] == "PENDING_APPROVAL"
            assert relogin_body["tenant_status"] == "PENDING_APPROVAL"
            assert relogin_body["business_name"] == "Lanka Fresh Mart"

            owner_headers = {"Authorization": f"Bearer {owner_token}"}

            # 3. Pending owner CAN read GET endpoints across all modules (view-only preview mode)
            for get_url in (
                "/api/auth/me",
                "/api/pos/items",
                "/api/stock/items",
                "/api/po/",
                "/api/grn/",
                "/api/approvals/",
                "/api/rbac/roles",
                "/api/rbac/users",
                "/api/agent/traces",
            ):
                g_resp = await client.get(get_url, headers=owner_headers)
                assert g_resp.status_code == 200, f"GET {get_url} failed: {g_resp.text}"

            # 4. ALL mutation/action endpoints return 403 ONBOARDING_PENDING_APPROVAL
            blocked_mutations: list[tuple[str, str, dict[str, Any]]] = [
                ("POST", "/api/pos/sales", {"discount_pct": 0, "lines": [{"item_id": 1, "quantity": 1}]}),
                ("POST", "/api/pos/sales/1/void", {}),
                (
                    "POST",
                    "/api/po/",
                    {"supplier_id": 1, "status": "DRAFT", "lines": [{"item_id": 1, "ordered_qty": 5, "unit_price": 10.0}]},
                ),
                ("PATCH", "/api/po/1/status", {"status": "APPROVED"}),
                (
                    "POST",
                    "/api/grn/",
                    {"po_id": 1, "lines": [{"item_id": 1, "received_qty": 5, "rejected_qty": 0}]},
                ),
                ("POST", "/api/stock/adjustments", {"item_id": 1, "qty_change": 2, "reason_code": "COUNT"}),
                ("POST", "/api/approvals/nonexistent/decision", {"decision": "APPROVED", "decision_note": "ok"}),
                ("POST", "/api/approvals/nonexistent/decide", {"decision": "APPROVED", "decision_note": "ok"}),
                ("POST", "/api/rbac/roles", {"name": "shift_lead", "description": "test", "base_role": "Cashier", "tasks": []}),
                ("PUT", "/api/rbac/roles/1", {"description": "updated"}),
                ("DELETE", "/api/rbac/roles/999", {}),
                (
                    "POST",
                    "/api/rbac/users",
                    {"username": "staff_x", "password": "password123", "role": "Cashier"},
                ),
                ("PUT", "/api/rbac/users/1", {"masked_contact": "+94-000"}),
                ("PATCH", "/api/rbac/users/1/role", {"role_name": "Cashier"}),
                ("DELETE", "/api/rbac/users/999", {}),
                ("POST", "/api/agent/chat", {"message": "Which items are low on stock?"}),
                (
                    "POST",
                    "/api/agent/resume",
                    {"case_id": "case-1", "approval_id": "app-1", "decision": "APPROVED"},
                ),
            ]
            for method, url, body in blocked_mutations:
                m_resp = await client.request(
                    method, url, json=body if method != "DELETE" else None, headers=owner_headers
                )
                assert m_resp.status_code == 403, f"{method} {url} expected 403, got {m_resp.status_code}: {m_resp.text}"
                detail = m_resp.json()["detail"]
                assert detail["code"] == "ONBOARDING_PENDING_APPROVAL", f"{method} {url}: {detail}"

            # 5. Non-platform-admin users (cashier1, manager1, and external tenant's own Admin) CANNOT list/decide SaaS registrations
            cashier_login = await _login(client, "cashier1")
            manager_login = await _login(client, "manager1")
            for non_admin_tok in (
                cashier_login["access_token"],
                manager_login["access_token"],
                owner_token,
            ):
                na_headers = {"Authorization": f"Bearer {non_admin_tok}"}
                assert (await client.get("/api/saas/registrations", headers=na_headers)).status_code == 403
                assert (
                    await client.post(
                        f"/api/saas/registrations/{new_tenant_id}/decide",
                        json={"decision": "APPROVE"},
                        headers=na_headers,
                    )
                ).status_code == 403

            # 6. Platform Admin (`admin1` in `tenant_demo`) reviews and APPROVES the registration
            admin_login = await _login(client, "admin1")
            admin_headers = {"Authorization": f"Bearer {admin_login['access_token']}"}

            list_resp = await client.get(
                "/api/saas/registrations?status=PENDING_APPROVAL", headers=admin_headers
            )
            assert list_resp.status_code == 200, list_resp.text
            pending_list = list_resp.json()
            pending_ids = [r["id"] for r in pending_list]
            assert new_tenant_id in pending_ids
            reg_item = next(r for r in pending_list if r["id"] == new_tenant_id)
            assert reg_item["seat_counts"]["Admin"] == 1
            assert reg_item["seat_limits"] == {
                "Admin": 1,
                "Manager": 2,
                "Purchasing_Officer": 2,
                "Storekeeper": 2,
                "Cashier": 3,
            }
            assert reg_item["unlimited_seats"] is False

            # Inspect tenant detail endpoint returns users and quotas
            detail_resp = await client.get(
                f"/api/saas/registrations/{new_tenant_id}", headers=admin_headers
            )
            assert detail_resp.status_code == 200, detail_resp.text
            assert len(detail_resp.json()["users"]) == 1

            decide_resp = await client.post(
                f"/api/saas/registrations/{new_tenant_id}/decide",
                json={"decision": "APPROVE", "note": "Verified Lanka Fresh Mart BRN"},
                headers=admin_headers,
            )
            assert decide_resp.status_code == 200, decide_resp.text
            decided = decide_resp.json()
            assert decided["status"] == "ACTIVE"
            assert decided["approved_by"] == "admin1"
            assert decided["approved_at"] is not None

            # 7. Owner workspace immediately unlocks on GET /api/auth/me and write/action endpoints succeed!
            me_unlocked = await client.get("/api/auth/me", headers=owner_headers)
            assert me_unlocked.status_code == 200
            assert me_unlocked.json()["onboarding_status"] == "APPROVED"
            assert me_unlocked.json()["tenant_status"] == "ACTIVE"

            role_create_ok = await client.post(
                "/api/rbac/roles",
                json={
                    "name": "floor_supervisor",
                    "description": "Approved tenant custom role",
                    "base_role": "Manager",
                    "tasks": ["dashboard:view", "pos:checkout"],
                },
                headers=owner_headers,
            )
            assert role_create_ok.status_code == 201, role_create_ok.text

            chat_ok = await client.post(
                "/api/agent/chat",
                json={"message": "Explain the 5% GRN over-receipt tolerance rule"},
                headers=owner_headers,
            )
            assert chat_ok.status_code == 200, chat_ok.text
            assert chat_ok.json()["answer"]

            # External tenant Admin STILL cannot call platform-level /api/saas/registrations even after approval
            still_forbidden = await client.get("/api/saas/registrations", headers=owner_headers)
            assert still_forbidden.status_code == 403
    finally:
        await dispose_engine(eng)


@pytest.mark.asyncio
async def test_saas_tenant_suspend_enable_and_reject_lifecycle(tmp_path: Path) -> None:
    """Verify Disable/Suspend and Reject block login & bearer access, while Enable/Activate restores full access."""
    app, eng = await _make_env(tmp_path / "saas_lifecycle.db")
    try:
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app), base_url="http://test"
        ) as client:
            admin_login = await _login(client, "admin1")
            admin_headers = {"Authorization": f"Bearer {admin_login['access_token']}"}

            # Platform owner workspace (`tenant_demo`) cannot be suspended or rejected
            for protected_action in ("SUSPEND", "DISABLE", "REJECT"):
                prot_resp = await client.post(
                    "/api/saas/registrations/tenant_demo/decide",
                    headers=admin_headers,
                    json={"decision": protected_action},
                )
                assert prot_resp.status_code == 400
                assert prot_resp.json()["detail"]["code"] == "PROTECTED_PLATFORM_TENANT"

            # Register & approve a customer tenant
            reg1 = (
                await client.post(
                    "/api/saas/register",
                    json={
                        "owner_name": "Ruwan Perera",
                        "email": "ruwan@kandyhardware.lk",
                        "password": "password123",
                        "business_name": "Kandy Hardware Hub",
                        "plan_code": "core_full",
                    },
                )
            ).json()
            t1_id = reg1["tenant_id"]
            t1_headers = {"Authorization": f"Bearer {reg1['access_token']}"}

            app_resp = await client.post(
                f"/api/saas/registrations/{t1_id}/decide",
                headers=admin_headers,
                json={"decision": "APPROVE", "note": "Initial onboarding approved"},
            )
            assert app_resp.status_code == 200
            assert app_resp.json()["status"] == "ACTIVE"

            # Suspend / Disable the active tenant
            susp_resp = await client.post(
                f"/api/saas/registrations/{t1_id}/decide",
                headers=admin_headers,
                json={"decision": "SUSPEND", "note": "Subscription paused"},
            )
            assert susp_resp.status_code == 200, susp_resp.text
            assert susp_resp.json()["status"] == "SUSPENDED"

            # Suspended tenant cannot log in (403 TENANT_SUSPENDED)
            blocked_login = await client.post(
                "/api/auth/login",
                json={"username": "ruwan@kandyhardware.lk", "password": "password123"},
            )
            assert blocked_login.status_code == 403
            assert blocked_login.json()["detail"]["code"] == "TENANT_SUSPENDED"

            # Existing bearer token is also blocked (403 TENANT_SUSPENDED)
            blocked_me = await client.get("/api/auth/me", headers=t1_headers)
            assert blocked_me.status_code == 403
            assert blocked_me.json()["detail"]["code"] == "TENANT_SUSPENDED"

            # Re-enable / Activate via `/api/saas/tenants/{id}/status`
            enable_resp = await client.post(
                f"/api/saas/tenants/{t1_id}/status",
                headers=admin_headers,
                json={"decision": "ACTIVATE", "note": "Subscription renewed"},
            )
            assert enable_resp.status_code == 200, enable_resp.text
            assert enable_resp.json()["status"] == "ACTIVE"

            # Login & API access immediately work again
            ok_login = await client.post(
                "/api/auth/login",
                json={"username": "ruwan@kandyhardware.lk", "password": "password123"},
            )
            assert ok_login.status_code == 200
            ok_me = await client.get("/api/auth/me", headers=t1_headers)
            assert ok_me.status_code == 200
            assert ok_me.json()["tenant_status"] == "ACTIVE"

            # Register a second tenant and Reject it -> blocks login & bearer access with TENANT_REJECTED
            reg2 = (
                await client.post(
                    "/api/saas/register",
                    json={
                        "owner_name": "Fake Applicant",
                        "email": "rejectme@invalidshop.lk",
                        "password": "password123",
                        "business_name": "Unverified Outlet",
                        "plan_code": "core_full",
                    },
                )
            ).json()
            t2_id = reg2["tenant_id"]
            t2_headers = {"Authorization": f"Bearer {reg2['access_token']}"}

            rej_resp = await client.post(
                f"/api/saas/registrations/{t2_id}/decide",
                headers=admin_headers,
                json={"decision": "REJECT", "note": "Missing business registration"},
            )
            assert rej_resp.status_code == 200
            assert rej_resp.json()["status"] == "REJECTED"

            rej_login = await client.post(
                "/api/auth/login",
                json={"username": "rejectme@invalidshop.lk", "password": "password123"},
            )
            assert rej_login.status_code == 403
            assert rej_login.json()["detail"]["code"] == "TENANT_REJECTED"

            rej_me = await client.get("/api/auth/me", headers=t2_headers)
            assert rej_me.status_code == 403
            assert rej_me.json()["detail"]["code"] == "TENANT_REJECTED"
    finally:
        await dispose_engine(eng)


@pytest.mark.asyncio
async def test_saas_crud_whatsapp_payment_auto_overdue_and_payhere(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Verify Tenant CRUD, Main ERP protection, WhatsApp slip -> Admin approve, overdue auto-block, and PayHere IPN."""
    import hashlib
    from datetime import timedelta
    from sqlalchemy import update
    from project.config import get_settings
    from project.erp.models import SaasTenant, utc_now

    monkeypatch.setenv("PAYHERE_MERCHANT_ID", "1211149")
    monkeypatch.setenv("PAYHERE_MERCHANT_SECRET", "test_secret_payhere_key")
    monkeypatch.setattr(saas_mod, "SAAS_PAYMENT_PROOFS_DIR", tmp_path / "proofs")
    get_settings.cache_clear()

    app, eng = await _make_env(tmp_path / "saas_crud_billing.db")
    sf = create_session_factory(eng)
    try:
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app),
            base_url="http://test",
        ) as client:
            admin_login = await client.post(
                "/api/auth/login", json={"username": "admin1", "password": "password123"}
            )
            assert admin_login.status_code == 200
            admin_headers = {"Authorization": f"Bearer {admin_login.json()['access_token']}"}

            # 1. Main Zentio ERP (`tenant_demo`) is protected from Edit / Delete / Suspend
            edit_main = await client.put(
                "/api/saas/tenants/tenant_demo",
                headers=admin_headers,
                json={"business_name": "Hacked Main ERP"},
            )
            assert edit_main.status_code == 400
            assert edit_main.json()["detail"]["code"] == "PROTECTED_PLATFORM_TENANT"

            del_main = await client.delete("/api/saas/tenants/tenant_demo", headers=admin_headers)
            assert del_main.status_code == 400

            # 2. Admin Create Tenant directly (Create CRUD)
            create_resp = await client.post(
                "/api/saas/tenants",
                headers=admin_headers,
                data={
                    "business_name": "Colombo Spice Co",
                    "owner_name": "Ruwan Silva",
                    "email": "ruwan@colombospice.lk",
                    "password": "password123",
                    "status": "ACTIVE",
                    "payment_status": "UNPAID",
                },
            )
            assert create_resp.status_code == 201, create_resp.text
            created_tenant = create_resp.json()
            t_id = created_tenant["id"]
            assert created_tenant["subscription_started_at"] is not None
            assert created_tenant["next_payment_due_at"] is not None

            # Login as tenant owner & verify WhatsApp +94766055480 in Settings /my-subscription
            t_login = await client.post(
                "/api/auth/login",
                json={"username": "ruwan@colombospice.lk", "password": "password123"},
            )
            assert t_login.status_code == 200, t_login.text
            t_headers = {"Authorization": f"Bearer {t_login.json()['access_token']}"}

            sub_resp = await client.get("/api/saas/my-subscription", headers=t_headers)
            assert sub_resp.status_code == 200
            sub_data = sub_resp.json()
            assert sub_data["whatsapp_number"] == "+94766055480"
            assert sub_data["payhere"]["coming_soon"] is True

            # 3. Tenant uploads WhatsApp bank deposit screenshot & marks as paid
            fake_png = b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01\x08\x02\x00\x00\x00\x90wS\xde"
            slip_resp = await client.post(
                "/api/saas/my-subscription/whatsapp-payment",
                headers=t_headers,
                data={"payment_reference": "BOC-778899", "note": "Sent on WhatsApp"},
                files={"payment_proof": ("slip.png", fake_png, "image/png")},
            )
            assert slip_resp.status_code == 200, slip_resp.text
            slip_json = slip_resp.json()
            assert slip_json["payment_status"] == "PENDING_VERIFICATION"
            assert slip_json["payment_proof_url"].startswith("/api/saas/payment-proofs/")

            # 4. Admin inspects receipt & approves payment (+1 month)
            approve_pay = await client.post(
                f"/api/saas/tenants/{t_id}/approve-payment",
                headers=admin_headers,
                json={"extend_months": 1, "note": "Verified on WhatsApp"},
            )
            assert approve_pay.status_code == 200, approve_pay.text
            assert approve_pay.json()["payment_status"] == "PAID"
            assert approve_pay.json()["status"] == "ACTIVE"

            # 5. Admin edits tenant details & manual status (Update CRUD)
            upd_resp = await client.put(
                f"/api/saas/tenants/{t_id}",
                headers=admin_headers,
                json={
                    "business_name": "Colombo Spice Holdings",
                    "status": "ACTIVE",
                },
            )
            assert upd_resp.status_code == 200
            assert upd_resp.json()["business_name"] == "Colombo Spice Holdings"

            # 6. Auto-block when monthly due date passes without renewal
            past_due = utc_now() - timedelta(days=2)
            async with sf() as session:
                await session.execute(
                    update(SaasTenant)
                    .where(SaasTenant.id == t_id)
                    .values(next_payment_due_at=past_due, payment_status="UNPAID", status="ACTIVE")
                )
                await session.commit()

            blocked_login = await client.post(
                "/api/auth/login",
                json={"username": "ruwan@colombospice.lk", "password": "password123"},
            )
            assert blocked_login.status_code == 403
            assert blocked_login.json()["detail"]["code"] == "TENANT_SUSPENDED"

            # 7. PayHere IPN Webhook auto-activates without manual admin approval when signed properly
            merchant_id = "1211149"
            order_id = f"{t_id}__ph01"
            amount = "14900.00"
            currency = "LKR"
            status_code = "2"
            sec_md5 = hashlib.md5(b"test_secret_payhere_key").hexdigest().upper()
            sig = hashlib.md5(
                f"{merchant_id}{order_id}{amount}{currency}{status_code}{sec_md5}".encode("utf-8")
            ).hexdigest().upper()

            ph_resp = await client.post(
                "/api/saas/payhere/notify",
                data={
                    "merchant_id": merchant_id,
                    "order_id": order_id,
                    "payhere_amount": amount,
                    "payhere_currency": currency,
                    "status_code": status_code,
                    "md5sig": sig,
                    "payment_id": "PH-AUTO-999",
                },
            )
            assert ph_resp.status_code == 200, ph_resp.text
            assert ph_resp.json()["auto_approved"] is True

            # Tenant is auto-re-enabled!
            re_login = await client.post(
                "/api/auth/login",
                json={"username": "ruwan@colombospice.lk", "password": "password123"},
            )
            assert re_login.status_code == 200

            # 8. Admin Delete Tenant (Delete CRUD)
            del_resp = await client.delete(f"/api/saas/tenants/{t_id}", headers=admin_headers)
            assert del_resp.status_code == 200
            assert del_resp.json()["deleted"] is True
    finally:
        get_settings.cache_clear()
        await dispose_engine(eng)

