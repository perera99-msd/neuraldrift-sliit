"""Day 3 Task 3.1: JWT auth, 5-tier API RBAC matrix, and guarded tool / action RBAC tests."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

from fastapi import HTTPException
import httpx
import jwt
import pytest
from sqlalchemy import func, select

from project.config import get_settings
from project.erp.app import create_app
from project.erp.auth import (
    can_view_cost,
    create_access_token,
    decode_access_token,
    hash_password,
    verify_password,
)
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
    Item,
    PurchaseOrder,
)
from project.erp.schemas import ItemCashierResponse, ItemResponse
from project.erp.seed import seed_database
from project.tools.actions import (
    WHITELISTED_ACTIONS,
    ActionValidationError,
    ApprovalRequiredError,
    UnauthorizedActionError,
    dry_run_action,
    execute_approved_action,
    submit_action_for_approval,
)
from project.tools.registry import ToolPermissionError, registry

TENANT = "tenant_demo"
USERS = {
    "cashier1": "Cashier",
    "storekeeper1": "Storekeeper",
    "purchasing1": "Purchasing_Officer",
    "manager1": "Manager",
    "admin1": "Admin",
}
ROLE_TO_USER = {role: user for user, role in USERS.items()}
ALL = frozenset(USERS.values())
C, S, P, M, A = "Cashier", "Storekeeper", "Purchasing_Officer", "Manager", "Admin"


# ---------------------------------------------------------------------------
# Fixtures / helpers (same temp-SQLite + dependency override pattern as Day 2 suite)
# ---------------------------------------------------------------------------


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


def _client(app) -> httpx.AsyncClient:
    return httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test")


def _hdr(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


async def _tokens(client: httpx.AsyncClient) -> dict[str, str]:
    tokens: dict[str, str] = {}
    for username, role in USERS.items():
        resp = await client.post("/api/auth/login", json={"username": username, "password": "password123"})
        assert resp.status_code == 200, resp.text
        body = resp.json()
        assert body["role"] == role and body["tenant_id"] == TENANT and body["token_type"] == "bearer"
        tokens[role] = body["access_token"]
    return tokens


async def _employee(session, username: str) -> Employee:
    return (await session.execute(select(Employee).where(Employee.username == username))).scalar_one()


async def _make_approval(session, approval_id: str, action_type: str, estimated_cost: float) -> None:
    case_id = f"case-{approval_id}"
    session.add(
        AgentCase(
            case_id=case_id,
            tenant_id=TENANT,
            status=AgentCaseStatus.PENDING_HUMAN,
            initiator_role="db_agent",
            blackboard_json={},
        )
    )
    await session.flush()
    session.add(
        Approval(
            approval_id=approval_id,
            tenant_id=TENANT,
            case_id=case_id,
            action_type=action_type,
            dry_run_diff_json={"estimated_cost": estimated_cost, "payload": {}},
            evidence_json={},
            status=ApprovalStatus.PENDING,
        )
    )
    await session.commit()


# ---------------------------------------------------------------------------
# 1. Password hashing & JWT
# ---------------------------------------------------------------------------


def test_password_hashing_roundtrip_and_rejections() -> None:
    hashed = hash_password("password123")
    assert hashed != "password123" and hashed.startswith("$2")
    assert verify_password("password123", hashed)
    assert not verify_password("wrong-password", hashed)
    assert not verify_password("", hashed)
    assert not verify_password("password123", "")
    assert not verify_password("password123", "not-a-bcrypt-hash")
    assert hash_password("password123") != hashed  # unique salt per hash


def test_can_view_cost_matrix() -> None:
    assert not can_view_cost(EmployeeRole.CASHIER)
    assert not can_view_cost(EmployeeRole.STOREKEEPER)
    assert can_view_cost(EmployeeRole.PURCHASING_OFFICER)
    assert can_view_cost(EmployeeRole.MANAGER)
    assert can_view_cost(EmployeeRole.ADMIN)


@pytest.mark.asyncio
async def test_jwt_create_decode_expired_and_tampered_for_all_roles(tmp_path: Path) -> None:
    _app, engine, sf = await _make_env(tmp_path / "jwt.db")
    settings = get_settings()
    try:
        async with sf() as session:
            for username, role in USERS.items():
                emp = await _employee(session, username)
                token = create_access_token(emp)
                claims = decode_access_token(token)
                assert claims["sub"] == str(emp.id)
                assert claims["username"] == username
                assert claims["role"] == role
                assert claims["tenant_id"] == TENANT
                assert claims["exp"] > claims["iat"]
                assert "password_hash" not in claims

                expired = create_access_token(emp, expires_minutes=-5)
                with pytest.raises(HTTPException) as exc_info:
                    decode_access_token(expired)
                assert exc_info.value.status_code == 401
                assert exc_info.value.detail["error_code"] == "TOKEN_EXPIRED"

                head, body, sig = token.split(".")
                tampered_sig = f"{head}.{body}.{sig[:-2]}{'AA' if sig[-2:] != 'AA' else 'BB'}"
                forged_role = jwt.encode(
                    {**claims, "role": "Admin"}, "attacker-secret", algorithm=settings.JWT_ALGORITHM
                )
                for bad in (tampered_sig, forged_role, "not.a.jwt", "garbage"):
                    with pytest.raises(HTTPException) as exc_info:
                        decode_access_token(bad)
                    assert exc_info.value.status_code == 401
                    assert exc_info.value.detail["error_code"] == "INVALID_TOKEN"
    finally:
        await dispose_engine(engine)


@pytest.mark.asyncio
async def test_login_flow_and_bearer_rejections(tmp_path: Path) -> None:
    app, engine, _sf = await _make_env(tmp_path / "login.db")
    settings = get_settings()
    try:
        async with _client(app) as client:
            tokens = await _tokens(client)
            for role, tok in tokens.items():
                me = await client.get("/api/auth/me", headers=_hdr(tok))
                assert me.status_code == 200 and me.json()["role"] == role
                assert "password_hash" not in me.json()

            for creds in (
                {"username": "cashier1", "password": "wrong"},
                {"username": "ghost_user", "password": "password123"},
                {"username": "admin1", "password": ""},
            ):
                bad_login = await client.post("/api/auth/login", json=creds)
                assert bad_login.status_code == 401
                assert bad_login.json()["detail"]["error_code"] == "INVALID_CREDENTIALS"

            missing = await client.get("/api/auth/me")
            assert missing.status_code == 401
            assert missing.json()["detail"]["error_code"] == "NOT_AUTHENTICATED"

            non_bearer = await client.get("/api/auth/me", headers={"Authorization": "Basic YWRtaW4xOnB3"})
            assert non_bearer.status_code == 401

            now = datetime.now(timezone.utc)
            base_claims = {"iat": int(now.timestamp()), "exp": int((now + timedelta(minutes=5)).timestamp())}
            expired_tok = jwt.encode(
                {"sub": "1", "tenant_id": TENANT, "role": "Cashier", "iat": 0, "exp": 1},
                settings.JWT_SECRET,
                algorithm=settings.JWT_ALGORITHM,
            )
            forged_tok = jwt.encode(
                {"sub": "5", "tenant_id": TENANT, "role": "Admin", **base_claims},
                "attacker-secret",
                algorithm=settings.JWT_ALGORITHM,
            )
            ghost_tok = jwt.encode(
                {"sub": "999999", "tenant_id": TENANT, "role": "Admin", **base_claims},
                settings.JWT_SECRET,
                algorithm=settings.JWT_ALGORITHM,
            )
            cross_tenant_tok = jwt.encode(
                {"sub": "5", "tenant_id": "tenant_other", "role": "Admin", **base_claims},
                settings.JWT_SECRET,
                algorithm=settings.JWT_ALGORITHM,
            )
            no_tenant_tok = jwt.encode(
                {"sub": "5", "role": "Admin", **base_claims}, settings.JWT_SECRET, algorithm=settings.JWT_ALGORITHM
            )
            bad_sub_tok = jwt.encode(
                {"sub": "admin", "tenant_id": TENANT, **base_claims},
                settings.JWT_SECRET,
                algorithm=settings.JWT_ALGORITHM,
            )
            head, body, sig = tokens[C].split(".")
            tampered = f"{head}.{body}.{sig[::-1]}"

            expectations = {
                "malformed": ("Bearer not.a.jwt", "INVALID_TOKEN"),
                "tampered": (f"Bearer {tampered}", "INVALID_TOKEN"),
                "expired": (f"Bearer {expired_tok}", "TOKEN_EXPIRED"),
                "forged": (f"Bearer {forged_tok}", "INVALID_TOKEN"),
                "ghost": (f"Bearer {ghost_tok}", "USER_NOT_FOUND"),
                "cross_tenant": (f"Bearer {cross_tenant_tok}", "USER_NOT_FOUND"),
                "no_tenant": (f"Bearer {no_tenant_tok}", "INVALID_TOKEN"),
                "bad_sub": (f"Bearer {bad_sub_tok}", "INVALID_TOKEN"),
            }
            for label, (header, code) in expectations.items():
                resp = await client.get("/api/auth/me", headers={"Authorization": header})
                assert resp.status_code == 401, label
                assert resp.json()["detail"]["error_code"] == code, label
                # The same rejection applies to protected business endpoints.
                biz = await client.get("/api/stock/items", headers={"Authorization": header})
                assert biz.status_code == 401, label
    finally:
        await dispose_engine(engine)


# ---------------------------------------------------------------------------
# 2. 5-tier API endpoint permission matrix
# ---------------------------------------------------------------------------

# (method, url, json_body, allowed_roles). Write endpoints use non-existent targets so
# authorised roles get a 404/4xx business error (never 401/403) without mutating state.
ENDPOINT_MATRIX: list[tuple[str, str, Any, frozenset[str]]] = [
    ("GET", "/api/auth/me", None, ALL),
    ("GET", "/api/pos/items", None, ALL),
    ("GET", "/api/stock/items", None, ALL),
    ("GET", "/api/stock/items/SKU-8821", None, ALL),
    ("GET", "/api/pos/sales", None, frozenset({C, P, M, A})),
    ("POST", "/api/pos/sales", {"discount_pct": 0, "lines": [{"item_id": 999999, "quantity": 1}]}, frozenset({C, M, A})),
    ("POST", "/api/pos/sales/999999/void", None, frozenset({C, M, A})),
    ("GET", "/api/po/", None, frozenset({S, P, M, A})),
    ("GET", "/api/po/402", None, frozenset({S, P, M, A})),
    (
        "POST",
        "/api/po/",
        {"supplier_id": 999999, "lines": [{"item_id": 1, "ordered_qty": 1, "unit_price": 1.0}]},
        frozenset({P, M, A}),
    ),
    ("PATCH", "/api/po/999999/status", {"status": "APPROVED"}, frozenset({P, M, A})),
    ("GET", "/api/grn/", None, frozenset({S, P, M, A})),
    (
        "POST",
        "/api/grn/",
        {"po_id": 999999, "lines": [{"item_id": 2, "received_qty": 1, "accepted_qty": 1}]},
        frozenset({S, M, A}),
    ),
    ("GET", "/api/stock/movements", None, frozenset({S, P, M, A})),
    (
        "POST",
        "/api/stock/adjustments",
        {"sku": "SKU-DOES-NOT-EXIST", "qty_change": 1, "reason_code": "RBAC_TEST"},
        frozenset({M, A}),
    ),
    ("GET", "/api/approvals/", None, frozenset({S, P, M, A})),
    ("GET", "/api/approvals/missing-approval", None, frozenset({S, P, M, A})),
    (
        "POST",
        "/api/approvals/missing-approval/decision",
        {"decision": "APPROVED", "decision_note": "rbac"},
        frozenset({P, M, A}),
    ),
]


@pytest.mark.asyncio
async def test_api_endpoint_permission_matrix_for_all_roles(tmp_path: Path) -> None:
    app, engine, _sf = await _make_env(tmp_path / "matrix.db")
    try:
        async with _client(app) as client:
            tokens = await _tokens(client)
            failures: list[str] = []
            for method, url, body, allowed in ENDPOINT_MATRIX:
                for role, tok in tokens.items():
                    resp = await client.request(method, url, json=body, headers=_hdr(tok))
                    if role in allowed:
                        if resp.status_code in (401, 403):
                            failures.append(f"{role} {method} {url} unexpectedly denied: {resp.status_code}")
                    else:
                        if resp.status_code != 403:
                            failures.append(f"{role} {method} {url} expected 403, got {resp.status_code}")
                        elif resp.json()["detail"].get("error_code") != "PERMISSION_DENIED":
                            failures.append(f"{role} {method} {url} missing PERMISSION_DENIED code")
                        elif resp.json()["detail"].get("rbac_code") not in ("RBAC_ROLE_VIOLATION", "TASK_NOT_ASSIGNED"):
                            failures.append(f"{role} {method} {url} missing RBAC_ROLE_VIOLATION code")
            assert not failures, "\n".join(failures)
    finally:
        await dispose_engine(engine)


@pytest.mark.asyncio
async def test_unit_cost_and_unit_price_never_leak_to_restricted_roles(tmp_path: Path) -> None:
    app, engine, _sf = await _make_env(tmp_path / "leak.db")
    cashier_keys = set(ItemCashierResponse.model_fields)
    full_keys = set(ItemResponse.model_fields)
    try:
        async with _client(app) as client:
            tokens = await _tokens(client)
            for role, tok in tokens.items():
                for url in ("/api/pos/items", "/api/stock/items", "/api/stock/items?low_stock_only=true"):
                    resp = await client.get(url, headers=_hdr(tok))
                    assert resp.status_code == 200
                    rows = resp.json()
                    assert rows, url
                    for row in rows:
                        if role in (C, S):
                            assert "unit_cost" not in row, (role, url)
                            assert set(row) == cashier_keys, (role, url)
                        else:
                            assert set(row) == full_keys and "unit_cost" in row, (role, url)

                single = await client.get("/api/stock/items/SKU-8821", headers=_hdr(tok))
                assert single.status_code == 200
                assert ("unit_cost" in single.json()) is (role in (P, M, A))
                assert "unit_cost" not in single.text if role in (C, S) else True

            # Raw JSON payload for Cashier contains no cost field anywhere.
            raw = await client.get("/api/pos/items?q=SKU-8821", headers=_hdr(tokens[C]))
            assert raw.status_code == 200 and "unit_cost" not in raw.text
            assert raw.json()[0]["sku"] == "SKU-8821" and raw.json()[0]["sale_price"] > 0

            # Storekeeper PO views omit supplier unit_price; Purchasing Officer sees it.
            sk_po = await client.get("/api/po/402", headers=_hdr(tokens[S]))
            assert sk_po.status_code == 200 and "unit_price" not in sk_po.text
            sk_list = await client.get("/api/po/", headers=_hdr(tokens[S]))
            assert sk_list.status_code == 200 and "unit_price" not in sk_list.text
            po_po = await client.get("/api/po/402", headers=_hdr(tokens[P]))
            assert po_po.status_code == 200 and po_po.json()["lines"][0]["unit_price"] == 120.0
    finally:
        await dispose_engine(engine)


@pytest.mark.asyncio
async def test_explicit_privilege_escalation_attempts_return_403(tmp_path: Path) -> None:
    app, engine, sf = await _make_env(tmp_path / "escalation.db")
    try:
        async with sf() as session:
            await _make_approval(session, "appr-stock-adj", "STOCK_ADJUSTMENT", 300.0)
            await _make_approval(session, "appr-big-po", "CREATE_PO", 2250.0)
            await _make_approval(session, "appr-small-po", "CREATE_PO", 450.0)
            stock_before = (
                await session.execute(select(Item.stock_qty).where(Item.sku == "SKU-8821"))
            ).scalar_one()

        async with _client(app) as client:
            tokens = await _tokens(client)

            def _assert_denied(resp: httpx.Response) -> None:
                assert resp.status_code == 403, resp.text
                assert resp.json()["detail"]["error_code"] == "PERMISSION_DENIED"

            # Cashier: approve PO, adjust stock, decide approvals, create PO, receive goods.
            _assert_denied(await client.patch("/api/po/416/status", json={"status": "APPROVED"}, headers=_hdr(tokens[C])))
            _assert_denied(
                await client.post(
                    "/api/stock/adjustments",
                    json={"sku": "SKU-8821", "qty_change": -5, "reason_code": "THEFT_COVERUP"},
                    headers=_hdr(tokens[C]),
                )
            )
            for appr in ("appr-stock-adj", "appr-big-po", "appr-small-po"):
                _assert_denied(
                    await client.post(
                        f"/api/approvals/{appr}/decision",
                        json={"decision": "APPROVED"},
                        headers=_hdr(tokens[C]),
                    )
                )

            # Storekeeper: approve PO, adjust stock directly, decide approvals.
            _assert_denied(await client.patch("/api/po/416/status", json={"status": "APPROVED"}, headers=_hdr(tokens[S])))
            _assert_denied(
                await client.post(
                    "/api/stock/adjustments",
                    json={"sku": "SKU-8821", "qty_change": 5, "reason_code": "X"},
                    headers=_hdr(tokens[S]),
                )
            )
            for appr in ("appr-stock-adj", "appr-small-po"):
                _assert_denied(
                    await client.post(
                        f"/api/approvals/{appr}/decision",
                        json={"decision": "APPROVED"},
                        headers=_hdr(tokens[S]),
                    )
                )

            # Purchasing Officer: cannot decide stock adjustments or POs above $1,000.
            for appr in ("appr-stock-adj", "appr-big-po"):
                resp = await client.post(
                    f"/api/approvals/{appr}/decision",
                    json={"decision": "APPROVED"},
                    headers=_hdr(tokens[P]),
                )
                _assert_denied(resp)
                assert resp.json()["detail"]["rbac_code"] == "RBAC_ROLE_VIOLATION"
            small_ok = await client.post(
                "/api/approvals/appr-small-po/decision", json={"decision": "APPROVED"}, headers=_hdr(tokens[P])
            )
            assert small_ok.status_code == 200 and small_ok.json()["status"] == "APPROVED"

            # Manager may decide what Purchasing Officer could not.
            for appr in ("appr-stock-adj", "appr-big-po"):
                mgr = await client.post(
                    f"/api/approvals/{appr}/decision",
                    json={"decision": "REJECTED", "decision_note": "manager review"},
                    headers=_hdr(tokens[M]),
                )
                assert mgr.status_code == 200 and mgr.json()["status"] == "REJECTED"

            # Cashier cannot void a sale created by someone else.
            mgr_sale = await client.post(
                "/api/pos/sales",
                json={"discount_pct": 0, "lines": [{"item_id": 3, "quantity": 1}]},
                headers=_hdr(tokens[M]),
            )
            assert mgr_sale.status_code == 201, mgr_sale.text
            _assert_denied(await client.post(f"/api/pos/sales/{mgr_sale.json()['id']}/void", headers=_hdr(tokens[C])))

        async with sf() as session:
            stock_after = (
                await session.execute(select(Item.stock_qty).where(Item.sku == "SKU-8821"))
            ).scalar_one()
            assert stock_after == stock_before  # no unauthorized write landed
    finally:
        await dispose_engine(engine)


# ---------------------------------------------------------------------------
# 3. Tool registry RBAC
# ---------------------------------------------------------------------------


def test_registry_role_scoped_tool_listing() -> None:
    cashier_tools = {t.name for t in registry.list_tools(role="Cashier")}
    assert cashier_tools == {
        "run_guarded_sql",
        "search_knowledge_base",
        "lookup_pos_item",
        "check_pos_discount_policy",
    }
    for forbidden in ("dry_run_erp_action", "submit_approval_proposal", "detect_stock_anomalies"):
        assert forbidden not in cashier_tools

    storekeeper_tools = {t.name for t in registry.list_tools(role="Storekeeper")}
    assert "detect_stock_anomalies" not in storekeeper_tools
    assert "compute_sales_velocity" not in storekeeper_tools
    assert "check_pos_discount_policy" not in storekeeper_tools
    assert {"dry_run_erp_action", "analyze_po_grn_variances"} <= storekeeper_tools

    admin_tools = {t.name for t in registry.list_tools(role="Admin")}
    assert admin_tools == {t.name for t in registry.list_tools()}

    # Monotonic privilege: Manager sees a superset of Cashier tools.
    assert cashier_tools <= {t.name for t in registry.list_tools(role="Manager")}

    # LLM schemas exported to a Cashier never mention write tools.
    cashier_schema_names = {s["function"]["name"] for s in registry.get_llm_tool_schemas(role="Cashier")}
    assert cashier_schema_names == cashier_tools


def test_registry_never_exposes_direct_write_execution() -> None:
    names = {t.name for t in registry.list_tools()}
    assert not any("execute_approved" in n for n in names)
    for spec in registry.list_tools(category="write_action"):
        assert spec.requires_approval is True
        assert C not in spec.allowed_roles
    for spec in registry.list_tools():
        if spec.category != "write_action":
            assert spec.requires_approval is False


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("role", "tool"),
    [
        (C, "dry_run_erp_action"),
        (C, "submit_approval_proposal"),
        (C, "detect_stock_anomalies"),
        (C, "compute_sales_velocity"),
        (C, "detect_pos_anomalies"),
        (C, "analyze_po_grn_variances"),
        (S, "detect_stock_anomalies"),
        (S, "compute_sales_velocity"),
        (S, "detect_slow_movers"),
        (S, "check_pos_discount_policy"),
        (P, "detect_stock_anomalies"),
        (P, "detect_pos_anomalies"),
    ],
)
async def test_registry_execute_denies_unauthorized_roles(role: str, tool: str) -> None:
    with pytest.raises(ToolPermissionError) as exc_info:
        await registry.execute(tool, caller_role=role)
    assert isinstance(exc_info.value, PermissionError)
    assert "RBAC_ROLE_VIOLATION" in str(exc_info.value)


@pytest.mark.asyncio
async def test_registry_execute_rejects_unknown_roles() -> None:
    for bad in ("SuperAdmin", "db_agent", "orchestrator", ""):
        with pytest.raises(ValueError):
            await registry.execute("search_knowledge_base", caller_role=bad, query="GRN")


@pytest.mark.asyncio
async def test_registry_layered_defense_with_actions_interceptor(tmp_path: Path) -> None:
    _app, engine, sf = await _make_env(tmp_path / "layered.db")
    try:
        async with sf() as session:
            approvals_before = (await session.execute(select(func.count()).select_from(Approval))).scalar_one()
            # Storekeeper passes registry RBAC for dry_run_erp_action but actions.py blocks CREATE_PO.
            with pytest.raises(UnauthorizedActionError):
                await registry.execute(
                    "dry_run_erp_action",
                    caller_role=S,
                    session=session,
                    tenant_id=TENANT,
                    action_type="CREATE_PO",
                    payload={"sku": "SKU-8821", "ordered_qty": 50},
                )
            with pytest.raises(UnauthorizedActionError):
                await registry.execute(
                    "submit_approval_proposal",
                    caller_role=S,
                    session=session,
                    tenant_id=TENANT,
                    action_type="UPDATE_REORDER_POINT",
                    payload={"sku": "SKU-8821", "reorder_point": 30},
                )
            # Storekeeper may only *propose* a stock adjustment (PENDING, no stock change).
            proposal = await registry.execute(
                "submit_approval_proposal",
                caller_role=S,
                session=session,
                tenant_id=TENANT,
                action_type="STOCK_ADJUSTMENT",
                payload={"sku": "SKU-8821", "qty_change": -2, "reason_code": "DAMAGE"},
            )
            assert proposal["status"] == "PENDING" and proposal["requires_approval"] is True

        async with sf() as session:
            approvals_after = (await session.execute(select(func.count()).select_from(Approval))).scalar_one()
            assert approvals_after == approvals_before + 1
            stock = (await session.execute(select(Item.stock_qty).where(Item.sku == "SKU-8821"))).scalar_one()
            assert stock == 22
    finally:
        await dispose_engine(engine)


# ---------------------------------------------------------------------------
# 4. actions.py interceptor RBAC (dry-run, submit, execute)
# ---------------------------------------------------------------------------

DRY_RUN_PAYLOADS: dict[str, dict[str, Any]] = {
    "CREATE_PO": {"sku": "SKU-8821", "ordered_qty": 50},
    "STOCK_ADJUSTMENT": {"sku": "SKU-8821", "qty_change": -2, "reason_code": "DAMAGE"},
    "UPDATE_REORDER_POINT": {"sku": "SKU-8821", "reorder_point": 30},
    "AMEND_PO_LINE": {"po_id": 402, "item_id": 2, "new_ordered_qty": 110},
}
DRY_RUN_ALLOWED: dict[str, frozenset[str]] = {
    "CREATE_PO": frozenset({P, M, A}),
    "STOCK_ADJUSTMENT": frozenset({S, M, A}),
    "UPDATE_REORDER_POINT": frozenset({P, M, A}),
    "AMEND_PO_LINE": frozenset({S, P, M, A}),
}


@pytest.mark.asyncio
async def test_dry_run_action_role_matrix_and_zero_writes(tmp_path: Path) -> None:
    _app, engine, sf = await _make_env(tmp_path / "dryrun.db")
    try:
        assert set(DRY_RUN_PAYLOADS) == set(WHITELISTED_ACTIONS)
        async with sf() as session:
            po_count = (await session.execute(select(func.count(PurchaseOrder.id)))).scalar_one()
            appr_count = (await session.execute(select(func.count()).select_from(Approval))).scalar_one()

            for action_type, payload in DRY_RUN_PAYLOADS.items():
                for role in (C, S, P, M, A):
                    if role in DRY_RUN_ALLOWED[action_type]:
                        diff = await dry_run_action(session, action_type, payload, role=role, tenant_id=TENANT)
                        assert diff["requires_approval"] is True
                        assert diff["action_type"] == action_type
                        assert diff["before"] != diff["after"]
                    else:
                        with pytest.raises(UnauthorizedActionError):
                            await dry_run_action(session, action_type, payload, role=role, tenant_id=TENANT)

            for rogue in ("DELETE_ALL_ITEMS", "UPDATE_SALE_PRICE", "GRANT_ADMIN", "RAW_SQL"):
                with pytest.raises(UnauthorizedActionError):
                    await dry_run_action(session, rogue, {}, role=A, tenant_id=TENANT)

            with pytest.raises(ActionValidationError):
                await dry_run_action(
                    session,
                    "STOCK_ADJUSTMENT",
                    {"sku": "SKU-8821", "qty_change": -10_000, "reason_code": "X"},
                    role=M,
                    tenant_id=TENANT,
                )

        async with sf() as session:
            assert (await session.execute(select(func.count(PurchaseOrder.id)))).scalar_one() == po_count
            assert (await session.execute(select(func.count()).select_from(Approval))).scalar_one() == appr_count
            item = (await session.execute(select(Item).where(Item.sku == "SKU-8821"))).scalar_one()
            assert item.stock_qty == 22 and item.reorder_point == 20
    finally:
        await dispose_engine(engine)


@pytest.mark.asyncio
async def test_submit_and_execute_approved_action_reviewer_rbac(tmp_path: Path) -> None:
    _app, engine, sf = await _make_env(tmp_path / "execute.db")
    try:
        async with sf() as session:
            ids = {role: (await _employee(session, user)).id for role, user in ROLE_TO_USER.items()}

            with pytest.raises(UnauthorizedActionError):
                await submit_action_for_approval(
                    session, "case-rogue", "DROP_EVERYTHING", {}, [], tenant_id=TENANT
                )

            adj_diff = await dry_run_action(
                session, "STOCK_ADJUSTMENT", DRY_RUN_PAYLOADS["STOCK_ADJUSTMENT"], role=S, tenant_id=TENANT
            )
            adj = await submit_action_for_approval(
                session, "case-adj", "STOCK_ADJUSTMENT", adj_diff, [{"source": "test"}], tenant_id=TENANT
            )
            assert adj.status == ApprovalStatus.PENDING

            po_diff = await dry_run_action(
                session, "CREATE_PO", DRY_RUN_PAYLOADS["CREATE_PO"], role=P, tenant_id=TENANT
            )
            assert po_diff["estimated_cost"] == 2250.0  # 50 x $45 > $1,000 threshold
            big_po = await submit_action_for_approval(
                session, "case-po", "CREATE_PO", po_diff, {"velocity": 4.2}, tenant_id=TENANT
            )
            adj_id, big_po_id = adj.approval_id, big_po.approval_id

            # Nobody (not even Admin) can execute while PENDING.
            for role in (C, S, P, M, A):
                with pytest.raises(ApprovalRequiredError):
                    await execute_approved_action(session, adj_id, ids[role], role, TENANT)

        async with sf() as session:
            for appr_id in (adj_id, big_po_id):
                appr = (await session.execute(select(Approval).where(Approval.approval_id == appr_id))).scalar_one()
                appr.status = ApprovalStatus.APPROVED
            await session.commit()

        async with sf() as session:
            # Cashier and Storekeeper can never execute approved actions.
            for role in (C, S):
                for appr_id in (adj_id, big_po_id):
                    with pytest.raises(UnauthorizedActionError):
                        await execute_approved_action(session, appr_id, ids[role], role, TENANT)
            # Purchasing Officer: no stock adjustments, no POs above threshold.
            for appr_id in (adj_id, big_po_id):
                with pytest.raises(UnauthorizedActionError):
                    await execute_approved_action(session, appr_id, ids[P], P, TENANT)
            # Cross-tenant execution cannot even locate the approval.
            with pytest.raises(ActionValidationError):
                await execute_approved_action(session, adj_id, ids[M], M, "tenant_other")

        async with sf() as session:
            item = (await session.execute(select(Item).where(Item.sku == "SKU-8821"))).scalar_one()
            assert item.stock_qty == 22  # all denied attempts left stock untouched
            po_total = (await session.execute(select(func.count(PurchaseOrder.id)))).scalar_one()

            result = await execute_approved_action(session, adj_id, ids[M], M, TENANT)
            assert result["executed"] is True and result["new_stock_qty"] == 20

            po_result = await execute_approved_action(session, big_po_id, ids[A], A, TENANT)
            assert po_result["executed"] is True and po_result["po_status"] == "PENDING_APPROVAL"

        async with sf() as session:
            assert (await session.execute(select(func.count(PurchaseOrder.id)))).scalar_one() == po_total + 1

            # A REJECTED approval can never be executed.
            rej_diff = await dry_run_action(
                session, "UPDATE_REORDER_POINT", DRY_RUN_PAYLOADS["UPDATE_REORDER_POINT"], role=M, tenant_id=TENANT
            )
            rej = await submit_action_for_approval(session, "case-rej", "UPDATE_REORDER_POINT", rej_diff, [], tenant_id=TENANT)
            rej.status = ApprovalStatus.REJECTED
            await session.commit()
            with pytest.raises(UnauthorizedActionError):
                await execute_approved_action(session, rej.approval_id, ids[A], A, TENANT)
            item = (await session.execute(select(Item).where(Item.sku == "SKU-8821"))).scalar_one()
            assert item.reorder_point == 20
    finally:
        await dispose_engine(engine)
