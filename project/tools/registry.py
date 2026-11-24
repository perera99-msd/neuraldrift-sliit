"""Dynamic RBAC-aware tool registry and `@register_tool` plugin system for Zentio ERP."""

from __future__ import annotations

from enum import Enum
import inspect
import json
import re
import types
from typing import (
    Annotated,
    Any,
    Callable,
    Dict,
    List,
    Literal,
    Mapping,
    Optional,
    Sequence,
    Union,
    get_args,
    get_origin,
    get_type_hints,
)
import uuid

from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

try:
    from project.config import get_settings
    from project.erp.models import EmployeeRole, Item
    from project.erp.schemas import ItemCashierResponse
    from project.tools.actions import dry_run_action, submit_action_for_approval
    from project.tools.analytics import (
        analyze_po_grn_variances as _analytics_analyze_po_grn_variances,
        analyze_supplier_performance as _analytics_analyze_supplier_performance,
        compute_sales_velocity as _analytics_compute_sales_velocity,
        detect_pos_anomalies as _analytics_detect_pos_anomalies,
        detect_slow_movers as _analytics_detect_slow_movers,
        detect_stock_anomalies as _analytics_detect_stock_anomalies,
    )
    from project.tools.knowledge import get_kb_retriever
    from project.tools.sql_guard import execute_guarded_sql
except ImportError:  # pragma: no cover
    from config import get_settings
    from erp.models import EmployeeRole, Item
    from erp.schemas import ItemCashierResponse
    from tools.actions import dry_run_action, submit_action_for_approval
    from tools.analytics import (
        analyze_po_grn_variances as _analytics_analyze_po_grn_variances,
        analyze_supplier_performance as _analytics_analyze_supplier_performance,
        compute_sales_velocity as _analytics_compute_sales_velocity,
        detect_pos_anomalies as _analytics_detect_pos_anomalies,
        detect_slow_movers as _analytics_detect_slow_movers,
        detect_stock_anomalies as _analytics_detect_stock_anomalies,
    )
    from tools.knowledge import get_kb_retriever
    from tools.sql_guard import execute_guarded_sql


# ---------------------------------------------------------------------------
# Constants & Exceptions
# ---------------------------------------------------------------------------

VALID_ROLES: frozenset[str] = frozenset(role.value for role in EmployeeRole)
ALL_ROLES: tuple[str, ...] = tuple(role.value for role in EmployeeRole)
DEFAULT_AGENT_SCOPES: tuple[str, ...] = ("pos_agent", "db_agent", "help_agent", "single_agent")
DEFAULT_INTERNAL_PARAMS: frozenset[str] = frozenset({"db", "session", "caller_role", "tenant_id"})

_GOOGLE_ARGS_HEADER_RE = re.compile(r"^\s*Args:\s*$", re.MULTILINE)
_GOOGLE_ARG_LINE_RE = re.compile(r"^\s{2,}([A-Za-z_][A-Za-z0-9_]*)(?:\s*\([^)]*\))?\s*:\s*(.+)$")


class ToolNotFoundError(KeyError):
    """Raised when a requested tool name is not registered in `ToolRegistry`."""

    def __str__(self) -> str:
        return self.args[0] if self.args else "Tool not found."


class ToolPermissionError(PermissionError):
    """Raised when a caller role attempts to execute a tool outside its RBAC scope."""


# ---------------------------------------------------------------------------
# Role & Schema Derivation Helpers
# ---------------------------------------------------------------------------


def _normalize_role(role: str | EmployeeRole) -> str:
    role_str = role.value if isinstance(role, EmployeeRole) else str(role).strip()
    if role_str not in VALID_ROLES:
        raise ValueError(f"Invalid RBAC role '{role_str}'. Expected one of {sorted(VALID_ROLES)}.")
    return role_str


def _dedupe_preserve_order(items: Sequence[str]) -> list[str]:
    seen: set[str] = set()
    ordered: list[str] = []
    for item in items:
        if item not in seen:
            seen.add(item)
            ordered.append(item)
    return ordered


def _is_session_annotation(ann: Any) -> bool:
    if ann is AsyncSession:
        return True
    if isinstance(ann, str):
        return "AsyncSession" in ann
    name = getattr(ann, "__name__", "")
    return name == "AsyncSession"


def _parse_docstring_arg_descriptions(doc: str | None) -> dict[str, str]:
    """Extract parameter descriptions from a Google-style `Args:` docstring block."""
    if not doc:
        return {}
    match = _GOOGLE_ARGS_HEADER_RE.search(doc)
    if not match:
        return {}
    descriptions: dict[str, str] = {}
    current_param: str | None = None
    for line in doc[match.end() :].splitlines():
        if line and not line.startswith(" "):
            break
        if re.match(r"^\s*[A-Za-z_][A-Za-z0-9_ ]*:\s*$", line) and not line.startswith("    "):
            break
        arg_match = _GOOGLE_ARG_LINE_RE.match(line)
        if arg_match:
            current_param = arg_match.group(1)
            descriptions[current_param] = arg_match.group(2).strip()
        elif current_param and line.strip():
            descriptions[current_param] = f"{descriptions[current_param]} {line.strip()}".strip()
    return descriptions


def _literal_json_type(values: tuple[Any, ...]) -> str:
    if not values:
        return "string"
    if all(isinstance(v, bool) for v in values):
        return "boolean"
    if all(isinstance(v, int) and not isinstance(v, bool) for v in values):
        return "integer"
    if all(isinstance(v, (int, float)) and not isinstance(v, bool) for v in values):
        return "number"
    return "string"


def _annotation_to_json_schema(ann: Any) -> dict[str, Any]:
    """Convert a Python type annotation into an OpenAI/LiteLLM-compatible JSON Schema."""
    if ann is inspect.Parameter.empty or ann is Any or isinstance(ann, str):
        return {"type": "string"}

    origin = get_origin(ann)
    args = get_args(ann)

    if origin is Annotated and args:
        return _annotation_to_json_schema(args[0])

    if origin in (Union, types.UnionType):
        non_none = [arg for arg in args if arg is not type(None)]
        if len(non_none) == 1:
            return _annotation_to_json_schema(non_none[0])
        if non_none:
            return {"anyOf": [_annotation_to_json_schema(arg) for arg in non_none]}
        return {"type": "string"}

    if origin is Literal:
        return {"type": _literal_json_type(args), "enum": list(args)}

    if origin in (list, set, frozenset, tuple, Sequence):
        item_schema = _annotation_to_json_schema(args[0]) if args else {"type": "string"}
        return {"type": "array", "items": item_schema}

    if origin in (dict, Mapping):
        schema: dict[str, Any] = {"type": "object"}
        if len(args) == 2 and args[1] is not Any:
            schema["additionalProperties"] = _annotation_to_json_schema(args[1])
        return schema

    if inspect.isclass(ann):
        if issubclass(ann, Enum):
            return {"type": "string", "enum": [member.value for member in ann]}
        if issubclass(ann, BaseModel):
            return ann.model_json_schema()
        if issubclass(ann, bool):
            return {"type": "boolean"}
        if issubclass(ann, int):
            return {"type": "integer"}
        if issubclass(ann, float):
            return {"type": "number"}
        if issubclass(ann, str):
            return {"type": "string"}
        if issubclass(ann, (list, set, tuple)):
            return {"type": "array", "items": {"type": "string"}}
        if issubclass(ann, dict):
            return {"type": "object"}

    return {"type": "string"}


def _serialize_default(value: Any) -> tuple[bool, Any]:
    if value is inspect.Parameter.empty or value is None:
        return False, None
    if isinstance(value, Enum):
        value = value.value
    try:
        json.dumps(value)
        return True, value
    except TypeError:
        return False, None


def _safe_type_hints(func: Callable[..., Any]) -> dict[str, Any]:
    try:
        return get_type_hints(func)
    except Exception:
        return getattr(func, "__annotations__", {}) or {}


def _build_parameters_schema(
    func: Callable[..., Any],
    excluded_params: frozenset[str],
) -> dict[str, Any]:
    """Build an OpenAI/LiteLLM JSON Schema object from `func`'s public parameters."""
    sig = inspect.signature(func)
    hints = _safe_type_hints(func)
    arg_docs = _parse_docstring_arg_descriptions(inspect.getdoc(func))

    properties: dict[str, Any] = {}
    required: list[str] = []
    has_var_kw = False

    for param_name, param in sig.parameters.items():
        if param.kind == inspect.Parameter.VAR_KEYWORD:
            has_var_kw = True
            continue
        if param.kind == inspect.Parameter.VAR_POSITIONAL:
            continue

        ann = hints.get(param_name, param.annotation)
        if param_name in excluded_params or _is_session_annotation(ann):
            continue

        prop_schema = _annotation_to_json_schema(ann)
        if param_name in arg_docs and "description" not in prop_schema:
            prop_schema["description"] = arg_docs[param_name]

        has_default, default_val = _serialize_default(param.default)
        if has_default:
            prop_schema["default"] = default_val

        properties[param_name] = prop_schema
        if param.default is inspect.Parameter.empty:
            required.append(param_name)

    return {
        "type": "object",
        "properties": properties,
        "required": required,
        "additionalProperties": has_var_kw,
    }


# ---------------------------------------------------------------------------
# Pydantic v2 ToolSpec & Registry
# ---------------------------------------------------------------------------


class ToolSpec(BaseModel):
    """Pydantic v2 metadata and schema contract for a registered ERP tool."""

    model_config = ConfigDict(arbitrary_types_allowed=True)

    name: str = Field(min_length=1)
    description: str = Field(min_length=1)
    category: str = Field(default="plugin", min_length=1)
    allowed_roles: List[str] = Field(min_length=1)
    agent_scopes: List[str] = Field(min_length=1)
    requires_approval: bool = False
    is_async: bool
    parameters_schema: Dict[str, Any]
    func: Callable[..., Any] = Field(exclude=True)
    internal_params: List[str] = Field(default_factory=list, exclude=True)

    @field_validator("allowed_roles", mode="before")
    @classmethod
    def _validate_roles(cls, value: Any) -> list[str]:
        if not value:
            raise ValueError("allowed_roles must contain at least one RBAC role.")
        normalized = [_normalize_role(role) for role in value]
        return _dedupe_preserve_order(normalized)

    @field_validator("agent_scopes", mode="before")
    @classmethod
    def _validate_scopes(cls, value: Any) -> list[str]:
        if not value:
            raise ValueError("agent_scopes must contain at least one agent scope.")
        cleaned = [str(scope).strip() for scope in value if str(scope).strip()]
        if not cleaned:
            raise ValueError("agent_scopes must contain non-empty strings.")
        return _dedupe_preserve_order(cleaned)


class ToolRegistry:
    """Central RBAC-aware registry exposing guarded tools to agents and plugins."""

    def __init__(self) -> None:
        self._tools: dict[str, ToolSpec] = {}

    def register(
        self,
        func: Callable[..., Any],
        *,
        name: Optional[str] = None,
        description: Optional[str] = None,
        category: str = "plugin",
        allowed_roles: Optional[Sequence[str | EmployeeRole]] = None,
        agent_scopes: Optional[Sequence[str]] = None,
        requires_approval: bool = False,
        internal_params: Optional[Sequence[str]] = None,
        override: bool = False,
    ) -> ToolSpec:
        """Register a sync or async callable and auto-generate its JSON Schema."""
        if not callable(func):
            raise TypeError("Registered tool must be callable.")

        tool_name = (name or getattr(func, "__name__", "")).strip()
        if not tool_name:
            raise ValueError("Tool name must not be empty.")
        if tool_name in self._tools and not override:
            raise ValueError(f"Tool '{tool_name}' is already registered.")

        doc = inspect.getdoc(func)
        resolved_desc = (description or (doc.splitlines()[0] if doc else "") or f"Execute {tool_name}").strip()

        resolved_internal = list(DEFAULT_INTERNAL_PARAMS | set(internal_params or ()))
        parameters_schema = _build_parameters_schema(func, frozenset(resolved_internal))
        is_async = inspect.iscoroutinefunction(func) or inspect.iscoroutinefunction(
            getattr(func, "__call__", None)
        )

        spec = ToolSpec(
            name=tool_name,
            description=resolved_desc,
            category=category,
            allowed_roles=list(ALL_ROLES) if allowed_roles is None else list(allowed_roles),
            agent_scopes=list(DEFAULT_AGENT_SCOPES) if agent_scopes is None else list(agent_scopes),
            requires_approval=requires_approval,
            is_async=is_async,
            parameters_schema=parameters_schema,
            func=func,
            internal_params=resolved_internal,
        )
        self._tools[tool_name] = spec
        return spec

    def tool(
        self,
        func: Optional[Callable[..., Any]] = None,
        *,
        name: Optional[str] = None,
        description: Optional[str] = None,
        category: str = "plugin",
        allowed_roles: Optional[Sequence[str | EmployeeRole]] = None,
        agent_scopes: Optional[Sequence[str]] = None,
        requires_approval: bool = False,
        internal_params: Optional[Sequence[str]] = None,
        override: bool = False,
    ) -> Any:
        """Decorator bound to this `ToolRegistry` (supports bare and parameterized forms)."""

        def _decorator(target_fn: Callable[..., Any]) -> Callable[..., Any]:
            self.register(
                target_fn,
                name=name,
                description=description,
                category=category,
                allowed_roles=allowed_roles,
                agent_scopes=agent_scopes,
                requires_approval=requires_approval,
                internal_params=internal_params,
                override=override,
            )
            return target_fn

        if func is not None and callable(func):
            return _decorator(func)
        return _decorator

    def get(self, name: str) -> ToolSpec:
        """Return the registered `ToolSpec` for `name` or raise `ToolNotFoundError`."""
        if name not in self._tools:
            raise ToolNotFoundError(f"Tool '{name}' is not registered.")
        return self._tools[name]

    def unregister(self, name: str) -> None:
        """Remove a tool from the registry if present."""
        if name not in self._tools:
            raise ToolNotFoundError(f"Tool '{name}' is not registered.")
        del self._tools[name]

    def clear(self) -> None:
        """Remove all registered tools (primarily for isolated tests)."""
        self._tools.clear()

    def __contains__(self, name: object) -> bool:
        return name in self._tools

    def __len__(self) -> int:
        return len(self._tools)

    def list_tools(
        self,
        role: Optional[str | EmployeeRole] = None,
        agent_scope: Optional[str] = None,
        category: Optional[str] = None,
    ) -> List[ToolSpec]:
        """List registered tools filtered strictly by RBAC role, agent scope, and category."""
        role_str = _normalize_role(role) if role is not None else None
        results: list[ToolSpec] = []
        for spec in self._tools.values():
            if role_str is not None and role_str not in spec.allowed_roles:
                continue
            if agent_scope is not None and agent_scope not in spec.agent_scopes:
                continue
            if category is not None and spec.category != category:
                continue
            results.append(spec)
        return results

    def get_llm_tool_schemas(
        self,
        role: Optional[str | EmployeeRole] = None,
        agent_scope: Optional[str] = None,
        category: Optional[str] = None,
    ) -> List[Dict[str, Any]]:
        """Export OpenAI/LiteLLM tool schemas scoped to the caller role and agent."""
        specs = self.list_tools(role=role, agent_scope=agent_scope, category=category)
        return [
            {
                "type": "function",
                "function": {
                    "name": spec.name,
                    "description": spec.description,
                    "parameters": spec.parameters_schema,
                },
            }
            for spec in specs
        ]

    async def execute(
        self,
        name: str,
        caller_role: str | EmployeeRole,
        **kwargs: Any,
    ) -> Any:
        """Validate caller RBAC permission and invoke the registered sync or async tool."""
        spec = self.get(name)
        role_str = _normalize_role(caller_role)
        if role_str not in spec.allowed_roles:
            raise ToolPermissionError(
                f"RBAC_ROLE_VIOLATION: Role '{role_str}' is not permitted to execute tool '{name}'."
            )

        sig = inspect.signature(spec.func)
        params = sig.parameters
        accepts_var_kw = any(p.kind == inspect.Parameter.VAR_KEYWORD for p in params.values())

        call_kwargs = dict(kwargs)
        # Support seamless aliasing between `db` and `session` runtime injections.
        if "session" in params and "session" not in call_kwargs and "db" in call_kwargs:
            call_kwargs["session"] = call_kwargs.pop("db")
        elif "db" in params and "db" not in call_kwargs and "session" in call_kwargs:
            call_kwargs["db"] = call_kwargs.pop("session")

        if "caller_role" in params and "caller_role" not in call_kwargs:
            call_kwargs["caller_role"] = role_str

        if not accepts_var_kw:
            internal_keys = DEFAULT_INTERNAL_PARAMS | set(spec.internal_params)
            for key in list(call_kwargs.keys()):
                if key not in params and key in internal_keys:
                    call_kwargs.pop(key)

        result = spec.func(**call_kwargs)
        if spec.is_async or inspect.isawaitable(result):
            return await result
        return result


registry = ToolRegistry()


def register_tool(
    func: Optional[Callable[..., Any]] = None,
    *,
    name: Optional[str] = None,
    description: Optional[str] = None,
    category: str = "plugin",
    allowed_roles: Optional[Sequence[str | EmployeeRole]] = None,
    agent_scopes: Optional[Sequence[str]] = None,
    requires_approval: bool = False,
    internal_params: Optional[Sequence[str]] = None,
    override: bool = False,
    target_registry: Optional[ToolRegistry] = None,
) -> Any:
    """Decorator registering a tool with `registry` (supports bare and parameterized forms)."""
    target = registry if target_registry is None else target_registry

    def _decorator(target_fn: Callable[..., Any]) -> Callable[..., Any]:
        target.register(
            target_fn,
            name=name,
            description=description,
            category=category,
            allowed_roles=allowed_roles,
            agent_scopes=agent_scopes,
            requires_approval=requires_approval,
            internal_params=internal_params,
            override=override,
        )
        return target_fn

    if func is not None and callable(func):
        return _decorator(func)
    return _decorator


# ---------------------------------------------------------------------------
# Default Guarded ERP Tool Registrations
# ---------------------------------------------------------------------------


@register_tool(
    name="run_guarded_sql",
    category="read_sql",
    allowed_roles=ALL_ROLES,
    agent_scopes=["db_agent", "help_agent", "single_agent"],
    requires_approval=False,
)
async def run_guarded_sql(
    session: AsyncSession,
    sql: str,
    caller_role: str = "Cashier",
    tenant_id: str = "tenant_demo",
    max_rows: int = 100,
) -> dict[str, Any]:
    """Execute a read-only SELECT query validated through the SQLGlot RBAC and tenant guard.

    Args:
        sql: Single SQLite SELECT query to validate and execute against the ERP database.
        max_rows: Maximum number of rows to return (clamped between 1 and 100).
    """
    clamped_rows = max(1, min(int(max_rows), 100))
    return await execute_guarded_sql(
        session=session,
        sql=sql,
        role=caller_role,
        tenant_id=tenant_id,
        max_rows=clamped_rows,
    )


@register_tool(
    name="compute_sales_velocity",
    category="analytics",
    allowed_roles=[
        EmployeeRole.PURCHASING_OFFICER.value,
        EmployeeRole.MANAGER.value,
        EmployeeRole.ADMIN.value,
    ],
    agent_scopes=["db_agent", "single_agent"],
    requires_approval=False,
)
async def compute_sales_velocity_tool(
    session: AsyncSession,
    tenant_id: str = "tenant_demo",
    sku: Optional[str] = None,
    days: int = 30,
) -> list[dict[str, Any]]:
    """Compute trailing sales velocity, days of cover, supplier lead time, and reorder qty.

    Args:
        sku: Optional SKU filter (e.g., SKU-8821). Omit to compute across all tenant items.
        days: Trailing lookback window in days (default 30).
    """
    return await _analytics_compute_sales_velocity(
        session=session,
        tenant_id=tenant_id,
        sku=sku,
        days=days,
    )


@register_tool(
    name="detect_slow_movers",
    category="analytics",
    allowed_roles=[
        EmployeeRole.PURCHASING_OFFICER.value,
        EmployeeRole.MANAGER.value,
        EmployeeRole.ADMIN.value,
    ],
    agent_scopes=["db_agent", "single_agent"],
    requires_approval=False,
)
async def detect_slow_movers_tool(
    session: AsyncSession,
    tenant_id: str = "tenant_demo",
    days: int = 30,
    max_units_sold: int = 2,
) -> list[dict[str, Any]]:
    """Identify high-stock SKUs with minimal or zero sales across the lookback window.

    Args:
        days: Trailing lookback window in days (default 30).
        max_units_sold: Maximum units sold threshold to classify an SKU as a slow mover.
    """
    return await _analytics_detect_slow_movers(
        session=session,
        tenant_id=tenant_id,
        days=days,
        max_units_sold=max_units_sold,
    )


@register_tool(
    name="analyze_supplier_performance",
    category="analytics",
    allowed_roles=[
        EmployeeRole.STOREKEEPER.value,
        EmployeeRole.PURCHASING_OFFICER.value,
        EmployeeRole.MANAGER.value,
        EmployeeRole.ADMIN.value,
    ],
    agent_scopes=["db_agent", "single_agent"],
    requires_approval=False,
)
async def analyze_supplier_performance_tool(
    session: AsyncSession,
    tenant_id: str = "tenant_demo",
) -> list[dict[str, Any]]:
    """Rank suppliers by reliability score and promised vs actual PO-to-GRN lead times."""
    return await _analytics_analyze_supplier_performance(
        session=session,
        tenant_id=tenant_id,
    )


@register_tool(
    name="detect_stock_anomalies",
    category="analytics",
    allowed_roles=[EmployeeRole.MANAGER.value, EmployeeRole.ADMIN.value],
    agent_scopes=["db_agent", "single_agent"],
    requires_approval=False,
)
async def detect_stock_anomalies_tool(
    session: AsyncSession,
    tenant_id: str = "tenant_demo",
    z_threshold: float = 2.0,
) -> list[dict[str, Any]]:
    """Detect statistical z-score stock outliers and off-hours negative stock adjustments.

    Args:
        z_threshold: Absolute z-score threshold for flagging statistical adjustment outliers.
    """
    return await _analytics_detect_stock_anomalies(
        session=session,
        tenant_id=tenant_id,
        z_threshold=z_threshold,
    )


@register_tool(
    name="detect_pos_anomalies",
    category="analytics",
    allowed_roles=[EmployeeRole.MANAGER.value, EmployeeRole.ADMIN.value],
    agent_scopes=["db_agent", "pos_agent", "single_agent"],
    requires_approval=False,
)
async def detect_pos_anomalies_tool(
    session: AsyncSession,
    tenant_id: str = "tenant_demo",
) -> dict[str, Any]:
    """Detect off-policy POS discounts (>10%) and cashiers with elevated void counts."""
    return await _analytics_detect_pos_anomalies(
        session=session,
        tenant_id=tenant_id,
    )


@register_tool(
    name="analyze_po_grn_variances",
    category="analytics",
    allowed_roles=[
        EmployeeRole.STOREKEEPER.value,
        EmployeeRole.PURCHASING_OFFICER.value,
        EmployeeRole.MANAGER.value,
        EmployeeRole.ADMIN.value,
    ],
    agent_scopes=["db_agent", "help_agent", "single_agent"],
    requires_approval=False,
)
async def analyze_po_grn_variances_tool(
    session: AsyncSession,
    tenant_id: str = "tenant_demo",
) -> list[dict[str, Any]]:
    """Compare purchase order quantities against cumulative GRN receipts and 5% tolerance."""
    return await _analytics_analyze_po_grn_variances(
        session=session,
        tenant_id=tenant_id,
    )


@register_tool(
    name="search_knowledge_base",
    category="knowledge",
    allowed_roles=ALL_ROLES,
    agent_scopes=["help_agent", "single_agent"],
    requires_approval=False,
)
def search_knowledge_base(
    query: str,
    top_k: int = 3,
    min_score: float = 0.1,
) -> list[dict[str, Any]]:
    """Search Zentio ERP documentation (`project/kb_docs/`) using Rank-BM25 retrieval.

    Args:
        query: Natural-language question, error code, or policy keywords to search.
        top_k: Maximum number of documentation chunks to return.
        min_score: Minimum relevance score threshold.
    """
    retriever = get_kb_retriever()
    return retriever.search(query=query, top_k=top_k, min_score=min_score)


@register_tool(
    name="dry_run_erp_action",
    category="write_action",
    allowed_roles=[
        EmployeeRole.STOREKEEPER.value,
        EmployeeRole.PURCHASING_OFFICER.value,
        EmployeeRole.MANAGER.value,
        EmployeeRole.ADMIN.value,
    ],
    agent_scopes=["db_agent", "single_agent"],
    requires_approval=True,
)
async def dry_run_erp_action(
    session: AsyncSession,
    action_type: Literal["CREATE_PO", "STOCK_ADJUSTMENT", "UPDATE_REORDER_POINT", "AMEND_PO_LINE"],
    payload: Dict[str, Any],
    confidence: float = 1.0,
    caller_role: str = "Manager",
    tenant_id: str = "tenant_demo",
) -> dict[str, Any]:
    """Validate a whitelisted ERP write action and compute its before/after diff without DB writes.

    Args:
        action_type: Whitelisted action name (CREATE_PO, STOCK_ADJUSTMENT, UPDATE_REORDER_POINT, AMEND_PO_LINE).
        payload: Action parameters containing target SKU/item_id, supplier, or PO line details.
        confidence: Agent confidence score in [0.0, 1.0] for the proposed change.
    """
    return await dry_run_action(
        session=session,
        action_type=action_type,
        payload=payload,
        role=caller_role,
        tenant_id=tenant_id,
        confidence=confidence,
    )


@register_tool(
    name="submit_approval_proposal",
    category="write_action",
    allowed_roles=[
        EmployeeRole.STOREKEEPER.value,
        EmployeeRole.PURCHASING_OFFICER.value,
        EmployeeRole.MANAGER.value,
        EmployeeRole.ADMIN.value,
    ],
    agent_scopes=["db_agent", "single_agent"],
    requires_approval=True,
    internal_params=("session", "caller_role", "tenant_id", "case_id", "initiator_role"),
)
async def submit_approval_proposal(
    session: AsyncSession,
    action_type: Literal["CREATE_PO", "STOCK_ADJUSTMENT", "UPDATE_REORDER_POINT", "AMEND_PO_LINE"],
    payload: Dict[str, Any],
    evidence: Optional[List[Dict[str, Any]]] = None,
    confidence: float = 1.0,
    caller_role: str = "Manager",
    tenant_id: str = "tenant_demo",
    case_id: Optional[str] = None,
    initiator_role: str = "db_agent",
) -> dict[str, Any]:
    """Dry-run a whitelisted action and queue a PENDING proposal for human approval.

    Args:
        action_type: Whitelisted action name (CREATE_PO, STOCK_ADJUSTMENT, UPDATE_REORDER_POINT, AMEND_PO_LINE).
        payload: Action payload passed through `dry_run_action` before queuing.
        evidence: Supporting analytical or SQL evidence rows attached for human reviewers.
        confidence: Agent confidence score in [0.0, 1.0].
    """
    dry_run_result = await dry_run_action(
        session=session,
        action_type=action_type,
        payload=payload,
        role=caller_role,
        tenant_id=tenant_id,
        confidence=confidence,
    )
    resolved_case_id = case_id or str(uuid.uuid4())
    approval = await submit_action_for_approval(
        session=session,
        case_id=resolved_case_id,
        action_type=action_type,
        dry_run_result=dry_run_result,
        evidence=evidence or [],
        tenant_id=tenant_id,
        initiator_role=initiator_role,
    )
    return {
        "approval_id": approval.approval_id,
        "case_id": approval.case_id,
        "action_type": approval.action_type,
        "status": approval.status.value,
        "requires_approval": True,
        "dry_run_diff": approval.dry_run_diff_json,
    }


@register_tool(
    name="lookup_pos_item",
    category="pos",
    allowed_roles=ALL_ROLES,
    agent_scopes=["pos_agent", "single_agent"],
    requires_approval=False,
)
async def lookup_pos_item(
    session: AsyncSession,
    tenant_id: str = "tenant_demo",
    query: Optional[str] = None,
    category: Optional[str] = None,
    limit: int = 20,
) -> list[dict[str, Any]]:
    """Look up POS catalog items by SKU/name/category without ever exposing `unit_cost`.

    Args:
        query: Optional SKU or product name substring filter.
        category: Optional exact category filter.
        limit: Maximum number of items to return (clamped between 1 and 100).
    """
    clamped_limit = max(1, min(int(limit), 100))
    stmt = select(Item).where(Item.tenant_id == tenant_id)
    if query:
        pattern = f"%{query.strip()}%"
        stmt = stmt.where(Item.sku.ilike(pattern) | Item.name.ilike(pattern))
    if category:
        stmt = stmt.where(Item.category == category.strip())
    stmt = stmt.order_by(Item.id.asc()).limit(clamped_limit)

    items = (await session.execute(stmt)).scalars().all()
    return [ItemCashierResponse.model_validate(item).model_dump() for item in items]


@register_tool(
    name="check_pos_discount_policy",
    category="pos",
    allowed_roles=[
        EmployeeRole.CASHIER.value,
        EmployeeRole.MANAGER.value,
        EmployeeRole.ADMIN.value,
    ],
    agent_scopes=["pos_agent", "single_agent"],
    requires_approval=False,
)
def check_pos_discount_policy(discount_pct: float) -> dict[str, Any]:
    """Check whether a requested POS discount complies with the automatic 10% policy cap.

    Args:
        discount_pct: Requested sale discount percentage (0 to 100).
    """
    max_pct = get_settings().DISCOUNT_POLICY_MAX_PCT
    pct = float(discount_pct)
    if pct < 0.0 or pct > 100.0:
        return {
            "discount_pct": pct,
            "max_allowed_pct": max_pct,
            "compliant": False,
            "requires_manager_approval": True,
            "error_code": "INVALID_DISCOUNT_RANGE",
            "message": "Discount percentage must be between 0% and 100%.",
        }
    compliant = pct <= max_pct
    return {
        "discount_pct": pct,
        "max_allowed_pct": max_pct,
        "compliant": compliant,
        "requires_manager_approval": not compliant,
        "error_code": None if compliant else "DISCOUNT_OFF_POLICY",
        "message": (
            f"Discount {pct}% is within the automatic {max_pct}% Cashier policy cap."
            if compliant
            else f"DISCOUNT_OFF_POLICY: Discount {pct}% exceeds the {max_pct}% automatic cap and requires Manager approval."
        ),
    }


__all__ = [
    "ALL_ROLES",
    "DEFAULT_AGENT_SCOPES",
    "DEFAULT_INTERNAL_PARAMS",
    "ToolNotFoundError",
    "ToolPermissionError",
    "ToolRegistry",
    "ToolSpec",
    "VALID_ROLES",
    "analyze_po_grn_variances_tool",
    "analyze_supplier_performance_tool",
    "check_pos_discount_policy",
    "compute_sales_velocity_tool",
    "detect_pos_anomalies_tool",
    "detect_slow_movers_tool",
    "detect_stock_anomalies_tool",
    "dry_run_erp_action",
    "lookup_pos_item",
    "register_tool",
    "registry",
    "run_guarded_sql",
    "search_knowledge_base",
    "submit_approval_proposal",
]
