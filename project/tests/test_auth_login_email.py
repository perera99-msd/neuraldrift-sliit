"""Tests for username/email/tenant sign-in and DB-backed login notification email dispatch."""

from __future__ import annotations

import json
import os
from pathlib import Path
from unittest.mock import MagicMock, patch

import httpx
import pytest

from project.config import get_settings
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


@pytest.mark.asyncio
async def test_sign_in_by_email_tenant_and_db_saved_email_audit(tmp_path: Path) -> None:
    log_file = tmp_path / "login_emails.jsonl"
    prev_log = os.environ.get("LOGIN_EMAIL_LOG_PATH")
    prev_enabled = os.environ.get("LOGIN_EMAIL_ENABLED")
    os.environ["LOGIN_EMAIL_LOG_PATH"] = str(log_file)
    os.environ["LOGIN_EMAIL_ENABLED"] = "true"
    get_settings.cache_clear()

    app, engine, _sf = await _make_env(tmp_path / "auth_email.db")
    try:
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app),
            base_url="http://test",
        ) as client:
            # 1. Tenants endpoint lists tenant_demo
            tenants_resp = await client.get("/api/auth/tenants")
            assert tenants_resp.status_code == 200
            assert "tenant_demo" in tenants_resp.json()["tenants"]

            # 2. Wrong tenant rejected cleanly with 401
            wrong_tenant = await client.post(
                "/api/auth/login",
                json={
                    "username": "manager1@zentio-erp.io",
                    "password": "password123",
                    "tenant_id": "tenant_other",
                },
            )
            assert wrong_tenant.status_code == 401

            # 3. Sign in by email — recipient email is fetched automatically from DB (`manager1@zentio-erp.io`)
            ok_resp = await client.post(
                "/api/auth/login",
                json={
                    "username": "manager1@zentio-erp.io",
                    "password": "password123",
                    "tenant_id": "tenant_demo",
                },
            )
            assert ok_resp.status_code == 200, ok_resp.text
            body = ok_resp.json()
            assert body["username"] == "manager1"
            assert body["role"] == "Manager"
            assert body["tenant_id"] == "tenant_demo"
            assert body["email"] == "manager1@zentio-erp.io"
            notif = body["email_notification"]
            assert notif["status"] == "logged_local"
            assert notif["recipient"] == "manager1@zentio-erp.io"
            assert "Sign-In Confirmation" in notif["subject"]

            assert log_file.is_file()
            records = [
                json.loads(line)
                for line in log_file.read_text(encoding="utf-8").splitlines()
                if line.strip()
            ]
            assert len(records) == 1
            assert records[0]["recipient"] == "manager1@zentio-erp.io"
            assert records[0]["login_method"] == "Email + Password"
            assert "password123" not in json.dumps(records[0])
            assert "password_hash" not in json.dumps(records[0])

            # 4. Authenticated /api/auth/login-emails returns sanitized audit log
            logs_resp = await client.get(
                "/api/auth/login-emails",
                headers={"Authorization": f"Bearer {body['access_token']}"},
            )
            assert logs_resp.status_code == 200
            assert len(logs_resp.json()) == 1

            # 5. Admin1 uses colombomc09@gmail.com from DB
            admin_resp = await client.post(
                "/api/auth/login",
                json={
                    "username": "colombomc09@gmail.com",
                    "password": "password123",
                    "tenant_id": "tenant_demo",
                },
            )
            assert admin_resp.status_code == 200, admin_resp.text
            admin_body = admin_resp.json()
            assert admin_body["username"] == "admin1"
            assert admin_body["role"] == "Admin"
            assert admin_body["email"] == "colombomc09@gmail.com"
            assert admin_body["email_notification"]["recipient"] == "colombomc09@gmail.com"
    finally:
        if prev_log is None:
            os.environ.pop("LOGIN_EMAIL_LOG_PATH", None)
        else:
            os.environ["LOGIN_EMAIL_LOG_PATH"] = prev_log
        if prev_enabled is None:
            os.environ.pop("LOGIN_EMAIL_ENABLED", None)
        else:
            os.environ["LOGIN_EMAIL_ENABLED"] = prev_enabled
        get_settings.cache_clear()
        await dispose_engine(engine)


@pytest.mark.asyncio
async def test_sign_in_sends_real_smtp_to_db_user_email(tmp_path: Path) -> None:
    log_file = tmp_path / "smtp_emails.jsonl"
    env_overrides = {
        "LOGIN_EMAIL_ENABLED": "true",
        "LOGIN_EMAIL_LOG_PATH": str(log_file),
        "SMTP_HOST": "smtp.example.com",
        "SMTP_PORT": "587",
        "SMTP_USERNAME": "alerts@example.com",
        "SMTP_PASSWORD": "app-secret-password",
        "SMTP_FROM_EMAIL": "alerts@example.com",
        "SMTP_USE_TLS": "true",
        "DISABLE_LIVE_EMAIL": "0",
    }
    prev = {k: os.environ.get(k) for k in env_overrides}
    os.environ.update(env_overrides)
    get_settings.cache_clear()

    app, engine, _sf = await _make_env(tmp_path / "auth_smtp.db")
    try:
        mock_smtp_instance = MagicMock()
        mock_smtp_cm = MagicMock()
        mock_smtp_cm.__enter__.return_value = mock_smtp_instance
        mock_smtp_cm.__exit__.return_value = False

        with patch("project.erp.email_service.smtplib.SMTP", return_value=mock_smtp_cm) as smtp_cls:
            async with httpx.AsyncClient(
                transport=httpx.ASGITransport(app=app),
                base_url="http://test",
            ) as client:
                resp = await client.post(
                    "/api/auth/login",
                    json={
                        "username": "cashier1",
                        "password": "password123",
                    },
                )
                assert resp.status_code == 200, resp.text
                body = resp.json()
                assert body["email"] == "cashier1@zentio-erp.io"
                assert body["email_notification"]["status"] == "sent"
                assert body["email_notification"]["sent"] is True
                assert body["email_notification"]["mode"] == "smtp"
                assert body["email_notification"]["recipient"] == "cashier1@zentio-erp.io"

                smtp_cls.assert_called_once_with("smtp.example.com", 587, timeout=15.0)
                mock_smtp_instance.starttls.assert_called_once()
                mock_smtp_instance.login.assert_called_once_with(
                    "alerts@example.com", "app-secret-password"
                )
                mock_smtp_instance.send_message.assert_called_once()
                sent_msg = mock_smtp_instance.send_message.call_args[0][0]
                assert sent_msg["To"] == "cashier1@zentio-erp.io"
                assert "cashier1" in sent_msg["Subject"]
                assert sent_msg["Message-ID"]
                assert sent_msg["Date"]
                assert "alerts@example.com" in sent_msg["From"]
                assert "Asia/Colombo" in sent_msg.as_string()
    finally:
        for k, v in prev.items():
            if v is None:
                os.environ.pop(k, None)
            else:
                os.environ[k] = v
        get_settings.cache_clear()
        await dispose_engine(engine)


@pytest.mark.asyncio
async def test_auth_tenants_hides_customer_tenants_and_login_auto_resolves_workspace(
    tmp_path: Path,
) -> None:
    app, engine, _sf = await _make_env(tmp_path / "auth_tenant_security.db")
    try:
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app),
            base_url="http://test",
        ) as client:
            # Register a private customer SaaS workspace
            reg_resp = await client.post(
                "/api/saas/register",
                data={
                    "owner_name": "Nimali Fernando",
                    "email": "nimali@acmesecret.lk",
                    "password": "StrongPassword123!",
                    "business_name": "Acme Secret Retail",
                    "plan_code": "core_full",
                },
            )
            assert reg_resp.status_code == 201, reg_resp.text
            reg_body = reg_resp.json()
            customer_tenant_id = reg_body["tenant_id"]
            assert customer_tenant_id != "tenant_demo"

            # Unauthenticated /api/auth/tenants must NEVER leak registered customer tenants
            tenants_resp = await client.get("/api/auth/tenants")
            assert tenants_resp.status_code == 200
            public_tenants = tenants_resp.json()["tenants"]
            assert "tenant_demo" in public_tenants
            assert customer_tenant_id not in public_tenants

            # Owner signs in using ONLY email + password (no tenant_id needed)
            login_resp = await client.post(
                "/api/auth/login",
                json={
                    "username": "nimali@acmesecret.lk",
                    "password": "StrongPassword123!",
                },
            )
            assert login_resp.status_code == 200, login_resp.text
            assert login_resp.json()["tenant_id"] == customer_tenant_id

            # Explicit wrong tenant_id is rejected cleanly with 401
            wrong_tenant_resp = await client.post(
                "/api/auth/login",
                json={
                    "username": "nimali@acmesecret.lk",
                    "password": "StrongPassword123!",
                    "tenant_id": "tenant_demo",
                },
            )
            assert wrong_tenant_resp.status_code == 401

            # Duplicate email rejected when Admin creates a staff account
            admin_login = await client.post(
                "/api/auth/login",
                json={"username": "admin1", "password": "password123", "tenant_id": "tenant_demo"},
            )
            assert admin_login.status_code == 200
            admin_token = admin_login.json()["access_token"]
            dup_email_resp = await client.post(
                "/api/rbac/users",
                headers={"Authorization": f"Bearer {admin_token}"},
                json={
                    "username": "duplicate_email_staff",
                    "password": "password123",
                    "assigned_role": "Cashier",
                    "email": "NIMALI@acmesecret.lk",
                },
            )
            assert dup_email_resp.status_code == 409
            assert dup_email_resp.json()["detail"]["error_code"] == "EMAIL_EXISTS"
    finally:
        await dispose_engine(engine)
