"""SQLGlot AST-based read-only SQL validator, tenant isolator, and async executor."""

from __future__ import annotations

import re
from typing import Any

import sqlglot
from sqlglot import exp
from sqlglot.errors import SqlglotError
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

try:
    from project.config import get_settings
    from project.erp.models import EmployeeRole
except ImportError:  # pragma: no cover
    from config import get_settings  # type: ignore[no-redef]
    from erp.models import EmployeeRole


class SQLGuardError(Exception):
    """Base exception raised when a SQL query violates safety rules."""


class SQLPermissionError(SQLGuardError):
    """Raised when a role attempts to read disallowed tables, columns, or tenants."""


class SQLSyntaxError(SQLGuardError):
    """Raised when a SQL string is empty or cannot be parsed."""


ALL_ERP_TABLES: frozenset[str] = frozenset(
    {
        "employees",
        "suppliers",
        "items",
        "purchase_orders",
        "po_lines",
        "goods_received_notes",
        "grn_lines",
        "stock_movements",
        "sales",
        "sale_lines",
        "agent_cases",
        "approvals",
        "warehouses",
        "warehouse_stocks",
        "stock_transfers",
        "supplier_bills",
        "customers",
        "sales_quotations",
        "sales_quotation_lines",
        "sales_orders",
        "sales_order_lines",
        "sales_invoices",
        "sales_invoice_lines",
        "customer_returns",
        "customer_return_lines",
    }
)

ROLE_ALLOWED_TABLES: dict[str, frozenset[str]] = {
    EmployeeRole.CASHIER.value: frozenset(
        {
            "items",
            "sales",
            "sale_lines",
            "stock_movements",
            "customers",
            "sales_quotations",
            "sales_quotation_lines",
            "sales_orders",
            "sales_order_lines",
        }
    ),
    EmployeeRole.STOREKEEPER.value: frozenset(
        {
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
        }
    ),
    EmployeeRole.PURCHASING_OFFICER.value: frozenset(
        {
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
        }
    ),
    EmployeeRole.MANAGER.value: ALL_ERP_TABLES,
    EmployeeRole.ADMIN.value: ALL_ERP_TABLES,
}

# Columns blocked per role (in addition to globally blocked `employees.password_hash`).
ROLE_RESTRICTED_COLUMNS: dict[str, frozenset[tuple[str, str]]] = {
    EmployeeRole.CASHIER.value: frozenset({("items", "unit_cost"), ("employees", "password_hash")}),
    EmployeeRole.STOREKEEPER.value: frozenset(
        {("items", "unit_cost"), ("po_lines", "unit_price"), ("employees", "password_hash")}
    ),
    EmployeeRole.PURCHASING_OFFICER.value: frozenset({("employees", "password_hash")}),
    EmployeeRole.MANAGER.value: frozenset({("employees", "password_hash")}),
    EmployeeRole.ADMIN.value: frozenset({("employees", "password_hash")}),
}

GLOBALLY_BLOCKED_COLUMNS: frozenset[str] = frozenset({"password_hash"})
BLOCKED_FUNCTIONS: frozenset[str] = frozenset({"load_extension"})
_TENANT_ID_RE = re.compile(r"^[A-Za-z0-9_-]{1,64}$")

_FORBIDDEN_NODE_TYPES = tuple(
    cls
    for cls in (
        getattr(exp, name, None)
        for name in (
            "Insert",
            "Update",
            "Delete",
            "Drop",
            "Alter",
            "Create",
            "Command",
            "Pragma",
            "Attach",
            "Detach",
            "Merge",
            "Grant",
            "Revoke",
            "Transaction",
            "Commit",
            "Rollback",
            "TruncateTable",
            "Replace",
        )
    )
    if cls is not None
)


def _normalize_role(role: str | EmployeeRole) -> str:
    role_str = role.value if isinstance(role, EmployeeRole) else str(role)
    if role_str not in ROLE_ALLOWED_TABLES:
        raise SQLPermissionError(f"Unknown or unsupported role '{role_str}'.")
    return role_str


def _extract_limit_int(limit_node: exp.Limit) -> int | None:
    expr = limit_node.args.get("expression") or limit_node.args.get("this")
    if isinstance(expr, exp.Literal) and expr.is_int:
        try:
            return int(expr.this)
        except ValueError:
            return None
    return None


def _check_cross_tenant_predicates(stmt: exp.Expression, tenant_id: str) -> None:
    """Reject any explicit filter targeting a different tenant_id."""
    for eq in stmt.find_all(exp.EQ):
        left, right = eq.this, eq.expression
        for col_side, val_side in ((left, right), (right, left)):
            if isinstance(col_side, exp.Column) and col_side.name.lower() == "tenant_id":
                if isinstance(val_side, exp.Column) and val_side.name.lower() == "tenant_id":
                    continue  # Valid tenant join condition (a.tenant_id = b.tenant_id)
                if isinstance(val_side, exp.Literal) and str(val_side.this) == tenant_id:
                    continue
                raise SQLPermissionError(
                    f"Cross-tenant query predicate rejected; queries are restricted to tenant '{tenant_id}'."
                )

    for forbidden_cmp in (*stmt.find_all(exp.NEQ), *stmt.find_all(exp.Like), *stmt.find_all(exp.ILike)):
        for side in (forbidden_cmp.this, forbidden_cmp.expression):
            if isinstance(side, exp.Column) and side.name.lower() == "tenant_id":
                raise SQLPermissionError("Non-equality filters on tenant_id are prohibited.")

    for in_node in stmt.find_all(exp.In):
        if isinstance(in_node.this, exp.Column) and in_node.this.name.lower() == "tenant_id":
            exprs = in_node.expressions or []
            if not exprs or any(
                not (isinstance(item, exp.Literal) and str(item.this) == tenant_id)
                for item in exprs
            ):
                raise SQLPermissionError(
                    f"Cross-tenant IN predicate rejected; queries are restricted to tenant '{tenant_id}'."
                )


def _select_table_aliases(select_node: exp.Select, cte_names: set[str]) -> dict[str, str]:
    """Return mapping of alias_or_name -> real table name for a single SELECT scope."""
    mapping: dict[str, str] = {}
    from_expr = select_node.args.get("from_")
    if from_expr is not None and isinstance(from_expr.this, exp.Table):
        tbl = from_expr.this.name.lower()
        if tbl not in cte_names:
            mapping[from_expr.this.alias_or_name.lower()] = tbl

    for join in select_node.args.get("joins") or []:
        if isinstance(join.this, exp.Table):
            tbl = join.this.name.lower()
            if tbl not in cte_names:
                mapping[join.this.alias_or_name.lower()] = tbl
    return mapping


def _inject_tenant_filters(stmt: exp.Expression, tenant_id: str, cte_names: set[str]) -> None:
    """Inject `tenant_id = '<tenant_id>'` on every real ERP table reference."""
    for select_node in stmt.find_all(exp.Select):
        from_expr = select_node.args.get("from_")
        if from_expr is not None and isinstance(from_expr.this, exp.Table):
            tbl_name = from_expr.this.name.lower()
            if tbl_name in ALL_ERP_TABLES and tbl_name not in cte_names:
                alias = from_expr.this.alias_or_name
                pred = exp.EQ(
                    this=exp.column("tenant_id", table=alias),
                    expression=exp.Literal.string(tenant_id),
                )
                select_node.where(pred, copy=False)

        for join in select_node.args.get("joins") or []:
            if isinstance(join.this, exp.Table):
                tbl_name = join.this.name.lower()
                if tbl_name in ALL_ERP_TABLES and tbl_name not in cte_names:
                    alias = join.this.alias_or_name
                    pred = exp.EQ(
                        this=exp.column("tenant_id", table=alias),
                        expression=exp.Literal.string(tenant_id),
                    )
                    existing_on = join.args.get("on")
                    if existing_on is not None:
                        safe_on = exp.paren(existing_on) if isinstance(existing_on, exp.Or) else existing_on
                        join.set("on", exp.and_(safe_on, pred))
                    else:
                        select_node.where(pred, copy=False)


def _resolve_sqlglot_dialect(dialect: str | None = None) -> str:
    """Resolve `'postgres'` or `'sqlite'` from explicit override or active DB runtime."""
    if dialect:
        d = dialect.strip().lower()
        return "postgres" if d.startswith("postgres") else "sqlite"
    try:
        from project.erp.database import get_active_dialect

        return get_active_dialect()
    except Exception:
        url = (get_settings().get_primary_db_url() or "").strip().lower()
        return "postgres" if url.startswith("postgres") else "sqlite"


def _normalize_postgres_boolean_literals(stmt: exp.Expression) -> None:
    """Rewrite `is_voided = 0/1` into `is_voided = FALSE/TRUE` for PostgreSQL compatibility."""
    for eq in stmt.find_all(exp.EQ):
        left, right = eq.this, eq.expression
        if isinstance(left, exp.Column) and left.name.lower() == "is_voided":
            if isinstance(right, exp.Literal) and right.is_int:
                eq.set("expression", exp.Boolean(this=(int(right.this) != 0)))
        elif isinstance(right, exp.Column) and right.name.lower() == "is_voided":
            if isinstance(left, exp.Literal) and left.is_int:
                eq.set("this", exp.Boolean(this=(int(left.this) != 0)))


def validate_and_rewrite_sql(
    sql: str,
    role: str | EmployeeRole,
    tenant_id: str,
    max_rows: int = 100,
    dialect: str | None = None,
) -> dict[str, Any]:
    """Validate SQL AST against RBAC + read-only rules, inject tenant filter, and clamp LIMIT."""
    if not sql or not sql.strip():
        raise SQLSyntaxError("SQL query must not be empty.")
    if not tenant_id or not _TENANT_ID_RE.match(tenant_id):
        raise SQLGuardError(f"Invalid tenant_id '{tenant_id}'.")
    if max_rows < 1:
        raise SQLGuardError("max_rows must be >= 1.")

    target_dialect = _resolve_sqlglot_dialect(dialect)
    role_str = _normalize_role(role)
    allowed_tables = ROLE_ALLOWED_TABLES[role_str]
    restricted_cols = ROLE_RESTRICTED_COLUMNS[role_str]
    restricted_tables = {tbl for tbl, _col in restricted_cols}

    try:
        parsed = [node for node in sqlglot.parse(sql, read=target_dialect) if node is not None]
    except SqlglotError:
        try:
            fallback_read = "sqlite" if target_dialect == "postgres" else "postgres"
            parsed = [node for node in sqlglot.parse(sql, read=fallback_read) if node is not None]
        except SqlglotError as exc:
            raise SQLSyntaxError(f"Failed to parse SQL: {exc}") from exc

    if len(parsed) != 1:
        raise SQLGuardError("Only a single SQL SELECT statement is allowed.")

    stmt = parsed[0]
    if not isinstance(stmt, (exp.Select, exp.SetOperation)):
        raise SQLGuardError(
            f"Only read-only SELECT statements are permitted (received '{type(stmt).__name__}')."
        )

    for node in stmt.walk():
        if isinstance(node, _FORBIDDEN_NODE_TYPES):
            raise SQLGuardError(
                f"Write or administrative SQL operation '{type(node).__name__}' is strictly blocked."
            )
        if isinstance(node, exp.Anonymous) and node.name.lower() in BLOCKED_FUNCTIONS:
            raise SQLGuardError(f"SQL function '{node.name}' is blocked.")

    cte_names = {cte.alias.lower() for cte in stmt.find_all(exp.CTE) if cte.alias}

    # Validate all referenced tables across the entire AST (FROM, JOIN, subqueries, CTEs)
    global_alias_map: dict[str, str] = {}
    referenced_tables: set[str] = set()
    for table_node in stmt.find_all(exp.Table):
        tbl_name = table_node.name.lower()
        if not tbl_name or tbl_name in cte_names:
            continue
        if tbl_name not in allowed_tables:
            raise SQLPermissionError(
                f"Role '{role_str}' is not permitted to access table '{tbl_name}'."
            )
        referenced_tables.add(tbl_name)
        global_alias_map[table_node.alias_or_name.lower()] = tbl_name
        global_alias_map[tbl_name] = tbl_name

    # Validate SELECT * and table.* against restricted columns (while allowing COUNT(*))
    for select_node in stmt.find_all(exp.Select):
        scope_aliases = _select_table_aliases(select_node, cte_names)
        scope_tables = set(scope_aliases.values())
        for proj in select_node.expressions:
            if isinstance(proj, exp.Star):
                hit = scope_tables & restricted_tables
                if hit:
                    raise SQLPermissionError(
                        f"SELECT * is blocked for role '{role_str}' on tables with restricted columns: "
                        f"{sorted(hit)}."
                    )
            elif isinstance(proj, exp.Column) and isinstance(proj.this, exp.Star):
                qual = (proj.table or "").lower()
                target_tbl = scope_aliases.get(qual) or global_alias_map.get(qual)
                if target_tbl in restricted_tables:
                    raise SQLPermissionError(
                        f"SELECT {proj.table}.* is blocked for role '{role_str}' on table '{target_tbl}'."
                    )

    # Validate every column reference in SELECT, JOIN, WHERE, GROUP BY, HAVING, ORDER BY, subqueries
    for col in stmt.find_all(exp.Column):
        if isinstance(col.this, exp.Star):
            continue
        col_name = col.name.lower()
        if col_name in GLOBALLY_BLOCKED_COLUMNS:
            raise SQLPermissionError(
                f"Column '{col_name}' is globally restricted and cannot be queried."
            )
        qual = (col.table or "").lower()
        if qual:
            real_tbl = global_alias_map.get(qual, qual)
            if (real_tbl, col_name) in restricted_cols:
                raise SQLPermissionError(
                    f"Role '{role_str}' is not permitted to access column '{real_tbl}.{col_name}'."
                )
        else:
            for tbl in referenced_tables:
                if (tbl, col_name) in restricted_cols:
                    raise SQLPermissionError(
                        f"Role '{role_str}' is not permitted to access column '{tbl}.{col_name}'."
                    )

    # Enforce tenant isolation
    _check_cross_tenant_predicates(stmt, tenant_id)
    _inject_tenant_filters(stmt, tenant_id, cte_names)

    # Enforce or clamp LIMIT on the outer statement
    limit_node = stmt.args.get("limit")
    if limit_node is None:
        stmt.limit(max_rows, copy=False)
    else:
        existing_limit = _extract_limit_int(limit_node)
        if existing_limit is None or existing_limit <= 0 or existing_limit > max_rows:
            stmt.limit(max_rows, copy=False)

    if target_dialect == "postgres":
        _normalize_postgres_boolean_literals(stmt)

    sanitized_sql = stmt.sql(dialect=target_dialect)
    return {
        "sanitized_sql": sanitized_sql,
        "dialect": target_dialect,
        "evidence_tables": sorted(referenced_tables),
        "role": role_str,
        "tenant_id": tenant_id,
        "max_rows": max_rows,
    }


async def execute_guarded_sql(
    session: AsyncSession,
    sql: str,
    role: str | EmployeeRole,
    tenant_id: str,
    max_rows: int = 100,
    dialect: str | None = None,
) -> dict[str, Any]:
    """Validate, rewrite, and execute a read-only SQL query against `session`."""
    session_dialect = dialect
    if session_dialect is None:
        try:
            bind = session.get_bind()
            if bind is not None and getattr(bind, "dialect", None) is not None:
                session_dialect = bind.dialect.name
        except Exception:
            session_dialect = None

    validated = validate_and_rewrite_sql(
        sql=sql,
        role=role,
        tenant_id=tenant_id,
        max_rows=max_rows,
        dialect=session_dialect,
    )
    result = await session.execute(text(validated["sanitized_sql"]))
    columns = list(result.keys())
    rows = [dict(zip(columns, row)) for row in result.fetchall()]
    return {
        "sanitized_sql": validated["sanitized_sql"],
        "columns": columns,
        "rows": rows,
        "row_count": len(rows),
        "evidence_tables": validated["evidence_tables"],
    }
