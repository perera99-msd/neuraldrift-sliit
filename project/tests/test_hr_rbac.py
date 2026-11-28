"""Phase 2 & Phase 3 HR Module tests: endpoints, RBAC permission matrix, and field masking."""

from __future__ import annotations

from datetime import date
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
from project.erp.models import Employee
from project.erp.seed import seed_database

TENANT = "tenant_demo"
USERS = {
    "cashier1": "Cashier",
    "storekeeper1": "Storekeeper",
    "purchasing1": "Purchasing_Officer",
    "manager1": "Manager",
    "admin1": "Admin",
}


async def _setup_app(tmp_path: Path, name: str = "hr_rbac.db"):
    db_path = tmp_path / name
    engine = create_engine_for_url(f"sqlite+aiosqlite:///{db_path.as_posix()}")
    await init_db(engine)
    session_factory = create_session_factory(engine)

    async with session_factory() as session:
        await seed_database(session)
        # Populate salary & national_id on seeded manager1 and cashier1 for masking tests
        from sqlalchemy import select

        emps = (await session.execute(select(Employee))).scalars().all()
        for emp in emps:
            if emp.username == "manager1":
                emp.salary = 120000.0
                emp.national_id = "199012345678"
            elif emp.username == "cashier1":
                emp.salary = 45000.0
                emp.national_id = "199587654321"
        await session.commit()

    app = create_app(engine)

    async def _override_get_db():
        async with session_factory() as session:
            yield session

    app.dependency_overrides[get_db] = _override_get_db
    return app, engine, session_factory


async def _login_all(client: httpx.AsyncClient) -> dict[str, str]:
    tokens: dict[str, str] = {}
    for username in USERS:
        resp = await client.post(
            "/api/auth/login",
            json={"username": username, "password": "password123"},
        )
        assert resp.status_code == 200, f"Login failed for {username}: {resp.text}"
        tokens[username] = resp.json()["access_token"]
    return tokens


def _auth(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


@pytest.mark.asyncio
async def test_hr_employees_list_and_profile_masking(tmp_path: Path) -> None:
    app, engine, _ = await _setup_app(tmp_path)
    try:
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            tokens = await _login_all(client)

            # Non-managers cannot list all employees
            for uname in ("cashier1", "storekeeper1", "purchasing1"):
                r = await client.get("/api/hr/employees", headers=_auth(tokens[uname]))
                assert r.status_code == 403
                assert r.json()["detail"]["rbac_code"] == "RBAC_ROLE_VIOLATION"

            # Manager and Admin can list employees
            r_mgr = await client.get("/api/hr/employees", headers=_auth(tokens["manager1"]))
            assert r_mgr.status_code == 200
            mgr_rows = r_mgr.json()
            assert len(mgr_rows) >= 5
            cashier_row = next(x for x in mgr_rows if x["username"] == "cashier1")
            assert cashier_row["salary"] == 45000.0
            assert cashier_row["national_id"] is None  # Masked for Manager

            r_adm = await client.get("/api/hr/employees", headers=_auth(tokens["admin1"]))
            assert r_adm.status_code == 200
            adm_cashier = next(x for x in r_adm.json() if x["username"] == "cashier1")
            assert adm_cashier["salary"] == 45000.0
            assert adm_cashier["national_id"] == "199587654321"  # Visible to Admin

            # Cashier can view own profile, but salary & national_id are masked
            r_self = await client.get(
                f"/api/hr/employees/{cashier_row['id']}",
                headers=_auth(tokens["cashier1"]),
            )
            assert r_self.status_code == 200
            assert r_self.json()["salary"] is None
            assert r_self.json()["national_id"] is None

            # Cashier cannot view another employee's profile
            mgr_id = next(x["id"] for x in mgr_rows if x["username"] == "manager1")
            r_other = await client.get(
                f"/api/hr/employees/{mgr_id}",
                headers=_auth(tokens["cashier1"]),
            )
            assert r_other.status_code == 403
    finally:
        await dispose_engine(engine)


@pytest.mark.asyncio
async def test_hr_employee_create_update_terminate_rbac(tmp_path: Path) -> None:
    app, engine, _ = await _setup_app(tmp_path, "hr_emp_write.db")
    try:
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            tokens = await _login_all(client)

            # Cashier cannot create employee
            r_cashier = await client.post(
                "/api/hr/employees",
                headers=_auth(tokens["cashier1"]),
                json={
                    "username": "cashier_new",
                    "password": "password123",
                    "full_name": "Unauthorized User",
                },
            )
            assert r_cashier.status_code == 403

            # Manager cannot set national_id or salary above own (120000) or create Admin
            r_mgr_nid = await client.post(
                "/api/hr/employees",
                headers=_auth(tokens["manager1"]),
                json={
                    "username": "new_emp_nid",
                    "password": "password123",
                    "national_id": "999999999V",
                },
            )
            assert r_mgr_nid.status_code == 403

            r_mgr_sal = await client.post(
                "/api/hr/employees",
                headers=_auth(tokens["manager1"]),
                json={
                    "username": "new_emp_sal",
                    "password": "password123",
                    "salary": 200000.0,
                },
            )
            assert r_mgr_sal.status_code == 403

            r_mgr_role = await client.post(
                "/api/hr/employees",
                headers=_auth(tokens["manager1"]),
                json={
                    "username": "new_mgr",
                    "password": "password123",
                    "role": "Manager",
                },
            )
            assert r_mgr_role.status_code == 403

            # Manager CAN create a Cashier with salary <= manager's own
            r_mgr_ok = await client.post(
                "/api/hr/employees",
                headers=_auth(tokens["manager1"]),
                json={
                    "username": "cashier_hr_1",
                    "password": "password123",
                    "email": "cashier_hr_1@zentio.test",
                    "full_name": "HR Created Cashier",
                    "department": "Sales",
                    "job_title": "Junior Cashier",
                    "salary": 40000.0,
                },
            )
            assert r_mgr_ok.status_code == 201
            created = r_mgr_ok.json()
            assert created["username"] == "cashier_hr_1"
            assert created["salary"] == 40000.0
            emp_id = created["id"]

            # Manager can update profile fields, cannot change role or national_id
            r_upd_ok = await client.put(
                f"/api/hr/employees/{emp_id}",
                headers=_auth(tokens["manager1"]),
                json={"job_title": "Senior Cashier"},
            )
            assert r_upd_ok.status_code == 200
            assert r_upd_ok.json()["job_title"] == "Senior Cashier"

            r_upd_role = await client.put(
                f"/api/hr/employees/{emp_id}",
                headers=_auth(tokens["manager1"]),
                json={"role": "Admin"},
            )
            assert r_upd_role.status_code == 403

            # Admin can update national_id and salary
            r_adm_upd = await client.put(
                f"/api/hr/employees/{emp_id}",
                headers=_auth(tokens["admin1"]),
                json={"national_id": "200011223344", "salary": 55000.0},
            )
            assert r_adm_upd.status_code == 200
            assert r_adm_upd.json()["national_id"] == "200011223344"
            assert r_adm_upd.json()["salary"] == 55000.0

            # Manager cannot DELETE /api/hr/employees/{id}
            r_mgr_del = await client.delete(
                f"/api/hr/employees/{emp_id}",
                headers=_auth(tokens["manager1"]),
            )
            assert r_mgr_del.status_code == 403

            # Admin CAN DELETE /api/hr/employees/{id} (soft-terminate)
            r_adm_del = await client.delete(
                f"/api/hr/employees/{emp_id}",
                headers=_auth(tokens["admin1"]),
            )
            assert r_adm_del.status_code == 200
            assert r_adm_del.json()["employment_status"] == "TERMINATED"
    finally:
        await dispose_engine(engine)


@pytest.mark.asyncio
async def test_hr_attendance_leave_and_departments(tmp_path: Path) -> None:
    app, engine, _ = await _setup_app(tmp_path, "hr_att_leave.db")
    try:
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            tokens = await _login_all(client)

            emps = (await client.get("/api/hr/employees", headers=_auth(tokens["admin1"]))).json()
            cashier_id = next(e["id"] for e in emps if e["username"] == "cashier1")

            # --- Attendance ---
            # Cashier cannot view or create attendance
            assert (
                await client.get("/api/hr/attendance", headers=_auth(tokens["cashier1"]))
            ).status_code == 403
            assert (
                await client.post(
                    "/api/hr/attendance",
                    headers=_auth(tokens["cashier1"]),
                    json={"employee_id": cashier_id, "date": "2026-11-27", "status": "PRESENT"},
                )
            ).status_code == 403

            # Manager creates attendance
            r_att = await client.post(
                "/api/hr/attendance",
                headers=_auth(tokens["manager1"]),
                json={
                    "employee_id": cashier_id,
                    "date": "2026-11-27",
                    "check_in": "2026-11-27T08:00:00Z",
                    "check_out": "2026-11-27T17:00:00Z",
                    "status": "PRESENT",
                },
            )
            assert r_att.status_code == 201
            att_id = r_att.json()["id"]
            assert r_att.json()["work_hours"] == 9.0

            # Summary works for Manager
            r_sum = await client.get(
                "/api/hr/attendance/summary?month=2026-11",
                headers=_auth(tokens["manager1"]),
            )
            assert r_sum.status_code == 200
            assert any(s["employee_id"] == cashier_id and s["present_days"] >= 1 for s in r_sum.json())

            # Admin updates & deletes attendance
            r_att_upd = await client.put(
                f"/api/hr/attendance/{att_id}",
                headers=_auth(tokens["admin1"]),
                json={"status": "LATE", "notes": "Traffic"},
            )
            assert r_att_upd.status_code == 200
            assert r_att_upd.json()["status"] == "LATE"

            assert (
                await client.delete(f"/api/hr/attendance/{att_id}", headers=_auth(tokens["admin1"]))
            ).status_code == 200

            # --- Leave ---
            # Cashier submits own leave request
            r_lv = await client.post(
                "/api/hr/leave",
                headers=_auth(tokens["cashier1"]),
                json={
                    "leave_type": "ANNUAL",
                    "start_date": "2026-12-01",
                    "end_date": "2026-12-03",
                    "reason": "Family trip",
                },
            )
            assert r_lv.status_code == 201
            lv_id = r_lv.json()["id"]
            assert r_lv.json()["days_count"] == 3.0
            assert r_lv.json()["status"] == "PENDING"

            # Cashier can view own leaves, cannot view all or decide
            assert (
                await client.get("/api/hr/leave/my", headers=_auth(tokens["cashier1"]))
            ).status_code == 200
            assert (
                await client.get("/api/hr/leave", headers=_auth(tokens["cashier1"]))
            ).status_code == 403
            assert (
                await client.put(
                    f"/api/hr/leave/{lv_id}/decision",
                    headers=_auth(tokens["cashier1"]),
                    json={"decision": "APPROVED"},
                )
            ).status_code == 403

            # Manager approves leave
            r_dec = await client.put(
                f"/api/hr/leave/{lv_id}/decision",
                headers=_auth(tokens["manager1"]),
                json={"decision": "APPROVED", "decision_note": "Approved"},
            )
            assert r_dec.status_code == 200
            assert r_dec.json()["status"] == "APPROVED"

            # --- Departments ---
            assert (
                await client.post(
                    "/api/hr/departments",
                    headers=_auth(tokens["manager1"]),
                    json={"name": "Finance"},
                )
            ).status_code == 403

            r_dept = await client.post(
                "/api/hr/departments",
                headers=_auth(tokens["admin1"]),
                json={"name": "Finance", "description": "Retail & POS", "head_id": cashier_id},
            )
            assert r_dept.status_code == 201
            assert r_dept.json()["head_username"] == "cashier1"
    finally:
        await dispose_engine(engine)
