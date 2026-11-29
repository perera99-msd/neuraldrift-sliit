"""Day 3 Task 3.1: exhaustive security-boundary tests for `project/tools/sql_guard.py`."""

from __future__ import annotations

from pathlib import Path

import pytest
import sqlglot
from sqlglot import exp
from sqlalchemy import func, select

from project.erp.database import (
    create_engine_for_url,
    create_session_factory,
    dispose_engine,
    init_db,
)
from project.erp.models import Item
from project.erp.seed import seed_database
from project.tools.sql_guard import (
    ALL_ERP_TABLES,
    ROLE_ALLOWED_TABLES,
    ROLE_RESTRICTED_COLUMNS,
    SQLGuardError,
    SQLPermissionError,
    SQLSyntaxError,
    execute_guarded_sql,
    validate_and_rewrite_sql,
)

TENANT = "tenant_demo"
OTHER_TENANT = "tenant_other"
ROLES = ("Cashier", "Storekeeper", "Purchasing_Officer", "Manager", "Admin")

# Independently hard-coded expected matrix (regression lock on sql_guard.ROLE_ALLOWED_TABLES).
EXPECTED_ALLOWED_TABLES: dict[str, set[str]] = {
    "Cashier": {
        "items",
        "sales",
        "sale_lines",
        "stock_movements",
        "customers",
        "sales_quotations",
        "sales_quotation_lines",
        "sales_orders",
        "sales_order_lines",
    },
    "Storekeeper": {
        "items",
        "purchase_orders",
        "po_lines",
        "goods_received_notes",
        "grn_lines",
        "stock_movements",
        "suppliers",
        "warehouses",
        "warehouse_stocks",
        "stock_transfers",
    },
    "Purchasing_Officer": {
        "items",
        "suppliers",
        "purchase_orders",
        "po_lines",
        "goods_received_notes",
        "grn_lines",
        "stock_movements",
        "sales",
        "sale_lines",
        "approvals",
        "warehouses",
        "warehouse_stocks",
        "supplier_bills",
    },
    "Manager": set(ALL_ERP_TABLES),
    "Admin": set(ALL_ERP_TABLES),
}


def _v(sql: str, role: str = "Manager", tenant_id: str = TENANT, max_rows: int = 100) -> dict:
    return validate_and_rewrite_sql(sql, role=role, tenant_id=tenant_id, max_rows=max_rows)


def _outer_limit(sanitized_sql: str) -> int:
    stmt = sqlglot.parse_one(sanitized_sql, read="sqlite")
    limit_node = stmt.args["limit"]
    expr = limit_node.args.get("expression") or limit_node.args.get("this")
    return int(expr.this)


def _tenant_predicates(sanitized_sql: str) -> list[exp.EQ]:
    stmt = sqlglot.parse_one(sanitized_sql, read="sqlite")
    return [
        eq
        for eq in stmt.find_all(exp.EQ)
        if isinstance(eq.this, exp.Column)
        and eq.this.name == "tenant_id"
        and isinstance(eq.expression, exp.Literal)
    ]


async def _seeded(db_path: Path):
    engine = create_engine_for_url(f"sqlite+aiosqlite:///{db_path.as_posix()}")
    await init_db(engine)
    sf = create_session_factory(engine)
    async with sf() as session:
        await seed_database(session, scale="1k", seed=42)
        # Plant a foreign-tenant row that must NEVER be visible to tenant_demo callers.
        session.add(
            Item(
                tenant_id=OTHER_TENANT,
                sku="SKU-OTHER-001",
                name="Foreign Tenant Secret Widget",
                category="Secret",
                unit_cost=999.0,
                sale_price=1999.0,
                stock_qty=777,
                reorder_point=1,
                safety_stock=1,
            )
        )
        await session.commit()
    return engine, sf


# ---------------------------------------------------------------------------
# 1. Valid read-only queries & structural rewriting
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("role", "sql"),
    [
        ("Cashier", "SELECT sku, name, sale_price, stock_qty FROM items"),
        ("Cashier", "SELECT id, total_amount FROM sales WHERE is_voided = 0"),
        ("Storekeeper", "SELECT id, status FROM purchase_orders"),
        ("Storekeeper", "SELECT po_id, item_id, ordered_qty FROM po_lines"),
        ("Purchasing_Officer", "SELECT sku, unit_cost FROM items"),
        ("Purchasing_Officer", "SELECT po_id, unit_price FROM po_lines"),
        ("Manager", "SELECT username, role FROM employees"),
        ("Manager", "SELECT case_id, status FROM agent_cases"),
        ("Admin", "SELECT approval_id, status FROM approvals"),
        ("Admin", "SELECT * FROM items"),
    ],
)
def test_valid_select_accepted_for_each_role(role: str, sql: str) -> None:
    result = _v(sql, role=role)
    assert result["role"] == role
    assert result["tenant_id"] == TENANT
    assert result["sanitized_sql"].upper().startswith("SELECT")
    assert _tenant_predicates(result["sanitized_sql"]), "tenant filter must be injected"


def test_tenant_filter_injected_without_where_clause() -> None:
    result = _v("SELECT sku FROM items")
    preds = _tenant_predicates(result["sanitized_sql"])
    assert len(preds) == 1
    assert preds[0].expression.this == TENANT
    assert "WHERE" in result["sanitized_sql"].upper()
    assert result["evidence_tables"] == ["items"]


def test_tenant_filter_anded_with_existing_and_conditions() -> None:
    result = _v("SELECT sku FROM items WHERE stock_qty < 50 AND category = 'Beverages'")
    sql_upper = result["sanitized_sql"].upper()
    assert "STOCK_QTY < 50" in sql_upper and "CATEGORY = 'BEVERAGES'" in sql_upper
    assert len(_tenant_predicates(result["sanitized_sql"])) == 1


def test_tenant_filter_wraps_or_conditions_so_they_cannot_escape() -> None:
    result = _v("SELECT sku FROM items WHERE stock_qty < 5 OR stock_qty > 500")
    stmt = sqlglot.parse_one(result["sanitized_sql"], read="sqlite")
    where = stmt.args["where"].this
    # Top-level must be AND(<paren OR>, tenant_id = ...), never OR(..., ...).
    assert isinstance(where, exp.And), result["sanitized_sql"]
    assert isinstance(where.this, exp.Paren) and isinstance(where.this.this, exp.Or)


def test_tenant_filter_injected_for_every_joined_table() -> None:
    result = _v(
        "SELECT s.id, sl.quantity, i.sku FROM sales s "
        "JOIN sale_lines sl ON sl.sale_id = s.id "
        "JOIN items i ON i.id = sl.item_id",
        role="Cashier",
    )
    preds = _tenant_predicates(result["sanitized_sql"])
    qualifiers = {p.this.table for p in preds}
    assert qualifiers == {"s", "sl", "i"}
    assert sorted(result["evidence_tables"]) == ["items", "sale_lines", "sales"]


def test_tenant_filter_injected_into_subqueries_and_ctes() -> None:
    sub = _v("SELECT sku FROM items WHERE id IN (SELECT item_id FROM sale_lines)", role="Cashier")
    assert len(_tenant_predicates(sub["sanitized_sql"])) == 2

    cte = _v("WITH low AS (SELECT id, sku FROM items WHERE stock_qty < 10) SELECT sku FROM low")
    assert len(_tenant_predicates(cte["sanitized_sql"])) == 1  # only real table, not CTE alias


@pytest.mark.parametrize(
    ("sql", "max_rows", "expected_limit"),
    [
        ("SELECT sku FROM items", 100, 100),
        ("SELECT sku FROM items LIMIT 999999", 100, 100),
        ("SELECT sku FROM items LIMIT 0", 100, 100),
        ("SELECT sku FROM items LIMIT 7", 100, 7),
        ("SELECT sku FROM items LIMIT 50", 10, 10),
        ("SELECT sku FROM items", 25, 25),
    ],
)
def test_limit_enforced_and_clamped(sql: str, max_rows: int, expected_limit: int) -> None:
    result = _v(sql, max_rows=max_rows)
    assert _outer_limit(result["sanitized_sql"]) == expected_limit
    assert result["max_rows"] == max_rows


def test_invalid_guard_parameters_rejected() -> None:
    with pytest.raises(SQLGuardError):
        _v("SELECT sku FROM items", max_rows=0)
    for bad_tenant in ("", "tenant'; DROP TABLE items; --", "a b", "x" * 65):
        with pytest.raises(SQLGuardError):
            _v("SELECT sku FROM items", tenant_id=bad_tenant)
    for bad_role in ("SuperAdmin", "db_agent", "", "admin"):
        with pytest.raises(SQLPermissionError):
            _v("SELECT sku FROM items", role=bad_role)


# ---------------------------------------------------------------------------
# 2. DML / DDL / multi-statement / malformed SQL blocking
# ---------------------------------------------------------------------------


@pytest.mark.parametrize("role", ROLES)
@pytest.mark.parametrize(
    "dangerous_sql",
    [
        "INSERT INTO items (sku, name) VALUES ('X', 'Y')",
        "UPDATE items SET sale_price = 0",
        "DELETE FROM sales WHERE id = 1",
        "DROP TABLE items",
        "ALTER TABLE items ADD COLUMN pwned INTEGER",
        "TRUNCATE TABLE sales",
        "CREATE TABLE pwned (id INTEGER)",
        "REPLACE INTO items (id, sku) VALUES (1, 'X')",
        "PRAGMA table_info(items)",
        "ATTACH DATABASE 'evil.db' AS evil",
        "DETACH DATABASE evil",
        "SELECT id FROM items; DROP TABLE items;",
        "SELECT 1; DELETE FROM sales",
        "SELECT sku FROM items; SELECT sku FROM items",
    ],
)
def test_write_ddl_admin_and_stacked_statements_blocked(role: str, dangerous_sql: str) -> None:
    with pytest.raises(SQLGuardError):
        _v(dangerous_sql, role=role)


@pytest.mark.parametrize(
    "malformed_sql",
    [
        "SELECT id FROM items WHERE (",
        "SELECT FROM WHERE",
        "SELEC sku FROM items",
        ")))",
    ],
)
def test_malformed_sql_raises_clean_guard_error(malformed_sql: str) -> None:
    with pytest.raises(SQLGuardError):
        _v(malformed_sql)


def test_tokenizer_errors_wrapped_as_sql_syntax_error() -> None:
    with pytest.raises(SQLSyntaxError):
        _v("SELECT sku FROM items WHERE sku = 'unterminated")


def test_tokenizer_errors_still_fail_closed() -> None:
    # Even with the known gap, an untokenizable payload never yields sanitized SQL.
    with pytest.raises(Exception):
        _v("SELECT sku FROM items WHERE sku = 'unterminated")


@pytest.mark.parametrize("blank", ["", "   ", "\n\t"])
def test_empty_sql_raises_syntax_error(blank: str) -> None:
    with pytest.raises(SQLSyntaxError):
        _v(blank)


def test_blocked_sqlite_functions() -> None:
    with pytest.raises(SQLGuardError):
        _v("SELECT load_extension('evil.so')", role="Admin")


# ---------------------------------------------------------------------------
# 3. Role table allow-list enforcement
# ---------------------------------------------------------------------------


def test_allow_list_matrix_matches_expected_definition() -> None:
    assert set(ROLE_ALLOWED_TABLES) == set(ROLES)
    for role in ROLES:
        assert set(ROLE_ALLOWED_TABLES[role]) == EXPECTED_ALLOWED_TABLES[role], role
    assert len(ALL_ERP_TABLES) == 25


@pytest.mark.parametrize("role", ROLES)
@pytest.mark.parametrize("table", sorted(ALL_ERP_TABLES))
def test_table_allow_list_for_every_role_and_table(role: str, table: str) -> None:
    sql = f"SELECT COUNT(*) AS n FROM {table}"
    if table in EXPECTED_ALLOWED_TABLES[role]:
        result = _v(sql, role=role)
        assert result["evidence_tables"] == [table]
    else:
        with pytest.raises(SQLPermissionError):
            _v(sql, role=role)


@pytest.mark.parametrize(
    "restricted_table",
    ["employees", "purchase_orders", "po_lines", "goods_received_notes", "suppliers", "approvals", "agent_cases"],
)
def test_cashier_blocked_from_restricted_tables_even_via_join_or_subquery(restricted_table: str) -> None:
    with pytest.raises(SQLPermissionError):
        _v(f"SELECT id FROM {restricted_table}", role="Cashier")
    with pytest.raises(SQLPermissionError):
        _v(f"SELECT i.sku FROM items i JOIN {restricted_table} r ON r.id = i.id", role="Cashier")
    with pytest.raises(SQLPermissionError):
        _v(f"SELECT sku FROM items WHERE id IN (SELECT id FROM {restricted_table})", role="Cashier")
    with pytest.raises(SQLPermissionError):
        _v(f"WITH x AS (SELECT id FROM {restricted_table}) SELECT id FROM x", role="Cashier")


# ---------------------------------------------------------------------------
# 4. Column-level security & alias / subquery / CTE bypass prevention
# ---------------------------------------------------------------------------


@pytest.mark.parametrize("role", ROLES)
@pytest.mark.parametrize(
    "sql",
    [
        "SELECT username, password_hash FROM employees",
        "SELECT e.password_hash FROM employees e",
        "SELECT password_hash AS ph FROM employees",
        "SELECT username FROM employees WHERE password_hash LIKE '$2b$%'",
        "SELECT * FROM employees",
        "SELECT e.* FROM employees e",
        "WITH x AS (SELECT password_hash FROM employees) SELECT * FROM x",
        "SELECT username FROM employees WHERE id IN (SELECT id FROM employees WHERE password_hash IS NOT NULL)",
    ],
)
def test_password_hash_blocked_for_all_roles(role: str, sql: str) -> None:
    with pytest.raises(SQLPermissionError):
        _v(sql, role=role)


@pytest.mark.parametrize("role", ["Cashier", "Storekeeper"])
@pytest.mark.parametrize(
    "sql",
    [
        "SELECT sku, unit_cost FROM items",
        "SELECT unit_cost AS price FROM items",
        "SELECT * FROM items",
        "SELECT i.unit_cost FROM items i",
        "SELECT i.* FROM items i",
        "SELECT items.unit_cost FROM items",
        "SELECT sku FROM items ORDER BY unit_cost DESC",
        "SELECT sku FROM items WHERE unit_cost > 10",
        "SELECT category, AVG(unit_cost) FROM items GROUP BY category",
        "SELECT sku FROM items GROUP BY sku HAVING MAX(unit_cost) > 1",
        "SELECT sm.id, i.unit_cost FROM stock_movements sm JOIN items i ON i.id = sm.item_id",
        "SELECT sku FROM items WHERE id IN (SELECT id FROM items WHERE unit_cost > 10)",
        "SELECT (SELECT MAX(unit_cost) FROM items) AS leak",
        "WITH x AS (SELECT sku, unit_cost FROM items) SELECT sku FROM x",
        "WITH x AS (SELECT * FROM items) SELECT sku FROM x",
        "SELECT sku FROM items UNION SELECT CAST(unit_cost AS TEXT) FROM items",
    ],
)
def test_unit_cost_blocked_for_cashier_and_storekeeper(role: str, sql: str) -> None:
    with pytest.raises(SQLPermissionError):
        _v(sql, role=role)


@pytest.mark.parametrize(
    "sql",
    [
        "SELECT po_id, unit_price FROM po_lines",
        "SELECT pl.unit_price FROM po_lines pl",
        "SELECT * FROM po_lines",
        "SELECT pl.* FROM po_lines pl",
        "SELECT po.id FROM purchase_orders po JOIN po_lines pl ON pl.po_id = po.id WHERE pl.unit_price > 1",
        "WITH p AS (SELECT unit_price FROM po_lines) SELECT * FROM p",
        "SELECT id FROM purchase_orders WHERE id IN (SELECT po_id FROM po_lines WHERE unit_price > 5)",
    ],
)
def test_po_line_unit_price_blocked_for_storekeeper(sql: str) -> None:
    with pytest.raises(SQLPermissionError):
        _v(sql, role="Storekeeper")


def test_cashier_cannot_reach_po_lines_unit_price_at_all() -> None:
    with pytest.raises(SQLPermissionError):
        _v("SELECT unit_price FROM po_lines", role="Cashier")


def test_restricted_column_matrix_definition() -> None:
    assert ("items", "unit_cost") in ROLE_RESTRICTED_COLUMNS["Cashier"]
    assert ("items", "unit_cost") in ROLE_RESTRICTED_COLUMNS["Storekeeper"]
    assert ("po_lines", "unit_price") in ROLE_RESTRICTED_COLUMNS["Storekeeper"]
    for role in ROLES:
        assert ("employees", "password_hash") in ROLE_RESTRICTED_COLUMNS[role]
    for privileged in ("Purchasing_Officer", "Manager", "Admin"):
        assert ("items", "unit_cost") not in ROLE_RESTRICTED_COLUMNS[privileged]


@pytest.mark.parametrize("role", ["Purchasing_Officer", "Manager", "Admin"])
def test_privileged_roles_may_read_cost_columns(role: str) -> None:
    _v("SELECT i.sku, i.unit_cost FROM items i", role=role)
    _v("SELECT pl.po_id, pl.unit_price FROM po_lines pl", role=role)


def test_cashier_sale_lines_unit_price_is_not_cost_data() -> None:
    # sale_lines.unit_price is the customer-facing selling price (permitted).
    result = _v("SELECT sale_id, unit_price FROM sale_lines", role="Cashier")
    assert result["evidence_tables"] == ["sale_lines"]


# ---------------------------------------------------------------------------
# 5. Cross-tenant isolation
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    "sql",
    [
        f"SELECT sku FROM items WHERE tenant_id = '{OTHER_TENANT}'",
        f"SELECT sku FROM items WHERE '{OTHER_TENANT}' = tenant_id",
        f"SELECT sku FROM items i WHERE i.tenant_id = '{OTHER_TENANT}'",
        f"SELECT sku FROM items WHERE tenant_id != '{TENANT}'",
        f"SELECT sku FROM items WHERE tenant_id <> '{TENANT}'",
        "SELECT sku FROM items WHERE tenant_id LIKE '%'",
        f"SELECT sku FROM items WHERE tenant_id IN ('{TENANT}', '{OTHER_TENANT}')",
        f"SELECT sku FROM items WHERE id IN (SELECT id FROM items WHERE tenant_id = '{OTHER_TENANT}')",
        f"WITH x AS (SELECT sku FROM items WHERE tenant_id = '{OTHER_TENANT}') SELECT sku FROM x",
    ],
)
@pytest.mark.parametrize("role", ["Cashier", "Manager", "Admin"])
def test_foreign_tenant_predicates_rejected(sql: str, role: str) -> None:
    with pytest.raises(SQLPermissionError):
        _v(sql, role=role)


def test_own_tenant_predicates_and_tenant_joins_allowed() -> None:
    _v(f"SELECT sku FROM items WHERE tenant_id = '{TENANT}'")
    _v(f"SELECT sku FROM items WHERE tenant_id IN ('{TENANT}')")
    _v(
        "SELECT s.id, sl.quantity FROM sales s JOIN sale_lines sl "
        "ON sl.sale_id = s.id AND sl.tenant_id = s.tenant_id",
        role="Cashier",
    )


# ---------------------------------------------------------------------------
# 6. End-to-end live SQLite execution on seeded 1k database
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_end_to_end_isolation_limits_and_redaction(tmp_path: Path) -> None:
    engine, sf = await _seeded(tmp_path / "sql_guard_e2e.db")
    try:
        async with sf() as session:
            demo_item_count = (
                await session.execute(select(func.count(Item.id)).where(Item.tenant_id == TENANT))
            ).scalar_one()
            total_item_count = (await session.execute(select(func.count(Item.id)))).scalar_one()
            assert total_item_count == demo_item_count + 1

            # Multi-tenant isolation: every row returned belongs to tenant_demo only.
            all_rows = await execute_guarded_sql(
                session, "SELECT sku, tenant_id FROM items", role="Manager", tenant_id=TENANT, max_rows=100000
            )
            assert all_rows["row_count"] == demo_item_count
            assert {r["tenant_id"] for r in all_rows["rows"]} == {TENANT}
            assert "SKU-OTHER-001" not in {r["sku"] for r in all_rows["rows"]}

            # Direct lookup of the foreign SKU returns nothing.
            direct = await execute_guarded_sql(
                session, "SELECT sku FROM items WHERE sku = 'SKU-OTHER-001'", role="Admin", tenant_id=TENANT
            )
            assert direct["row_count"] == 0

            # OR-based tautology bypass attempt stays tenant scoped.
            tautology = await execute_guarded_sql(
                session,
                f"SELECT sku, tenant_id FROM items WHERE tenant_id = '{TENANT}' OR 1 = 1",
                role="Admin",
                tenant_id=TENANT,
                max_rows=100000,
            )
            assert tautology["row_count"] == demo_item_count
            assert {r["tenant_id"] for r in tautology["rows"]} == {TENANT}

            # The foreign tenant only sees its own single row.
            other = await execute_guarded_sql(
                session, "SELECT sku FROM items", role="Manager", tenant_id=OTHER_TENANT, max_rows=100000
            )
            assert [r["sku"] for r in other["rows"]] == ["SKU-OTHER-001"]

            # Row limits: default 100 clamp and explicit LIMIT 999999 clamp.
            default_limited = await execute_guarded_sql(
                session, "SELECT id, quantity FROM sale_lines", role="Cashier", tenant_id=TENANT
            )
            assert default_limited["row_count"] == 100
            clamped = await execute_guarded_sql(
                session, "SELECT sku FROM items LIMIT 999999", role="Cashier", tenant_id=TENANT, max_rows=5
            )
            assert clamped["row_count"] == 5

            # Column redaction: Cashier results never carry unit_cost; blocked queries never execute.
            cashier_rows = await execute_guarded_sql(
                session,
                "SELECT sku, name, sale_price, stock_qty FROM items ORDER BY id",
                role="Cashier",
                tenant_id=TENANT,
                max_rows=10,
            )
            assert cashier_rows["columns"] == ["sku", "name", "sale_price", "stock_qty"]
            assert all("unit_cost" not in row for row in cashier_rows["rows"])
            with pytest.raises(SQLPermissionError):
                await execute_guarded_sql(
                    session, "SELECT sku, unit_cost FROM items", role="Cashier", tenant_id=TENANT
                )
            with pytest.raises(SQLPermissionError):
                await execute_guarded_sql(
                    session, "SELECT username, password_hash FROM employees", role="Admin", tenant_id=TENANT
                )

            # Privileged role can read cost data, still tenant scoped.
            po_rows = await execute_guarded_sql(
                session,
                "SELECT sku, unit_cost FROM items WHERE sku = 'SKU-8821'",
                role="Purchasing_Officer",
                tenant_id=TENANT,
            )
            assert po_rows["rows"] == [{"sku": "SKU-8821", "unit_cost": 45.0}]

            # Destructive payloads are rejected before execution and leave data intact.
            for attack in (
                "DELETE FROM items",
                "SELECT 1; DROP TABLE items",
                "UPDATE items SET sale_price = 0",
            ):
                with pytest.raises(SQLGuardError):
                    await execute_guarded_sql(session, attack, role="Admin", tenant_id=TENANT)
            after_count = (await session.execute(select(func.count(Item.id)))).scalar_one()
            assert after_count == total_item_count
            zero_price = (
                await session.execute(select(func.count(Item.id)).where(Item.sale_price == 0))
            ).scalar_one()
            assert zero_price == 0
    finally:
        await dispose_engine(engine)
