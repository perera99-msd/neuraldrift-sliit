"""FastAPI application factory assembling all Zentio ERP routers, agent API & static UI."""

from __future__ import annotations

from contextlib import asynccontextmanager
import logging
from pathlib import Path
from typing import Any, AsyncIterator, Optional

from fastapi import FastAPI, HTTPException, Query, Response, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from sqlalchemy.ext.asyncio import AsyncEngine

try:
    from project.config import get_settings
except ImportError:  # pragma: no cover
    from config import get_settings  # type: ignore[no-redef]

from .auth import router as auth_router
from .database import (
    _active_db_runtime,
    build_health_payload,
    connect_db_with_failover,
    dispose_engine,
    emit_startup_banner_once,
    get_active_engine,
    verify_db_connection,
)
from .routers.agent_api import router as agent_api_router
from .routers.approvals import router as approvals_router
from .routers.grn import router as grn_router
from .routers.hr import router as hr_router
from .routers.po import router as po_router
from .routers.pos import router as pos_router
from .routers.purchasing import router as purchasing_router
from .routers.rbac import router as rbac_router
from .routers.saas import router as saas_router
from .routers.sales import router as sales_router
from .routers.search import router as search_router
from .routers.stock import router as stock_router
from .routers.warehouses import router as warehouses_router

logger = logging.getLogger("zentio.app")
_WEB_OUT_DIR = Path(__file__).resolve().parent.parent / "web" / "out"


def create_app(target_engine: Optional[AsyncEngine] = None) -> FastAPI:
    """Create and configure the FastAPI application instance."""
    settings = get_settings()

    @asynccontextmanager
    async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
        active_settings = get_settings()
        db_status = await connect_db_with_failover(
            target_engine=target_engine,
            settings=active_settings,
            init_schema=True,
            seed_local_on_failover=True,
            raise_on_db_fail=False,
        )
        health_payload = build_health_payload(db_status, settings=active_settings)
        emit_startup_banner_once(health_payload)
        yield
        if target_engine is not None:
            await dispose_engine(target_engine)

    application = FastAPI(
        title="Zentio ERP API",
        version="1.0.0",
        description="Multi-Agent AI ERP Core Engine for Team Neural Drift",
        lifespan=lifespan,
    )

    cors_origins = settings.get_cors_origins_list()
    application.add_middleware(
        CORSMiddleware,
        allow_origins=cors_origins,
        allow_credentials=(cors_origins != ["*"]),
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @application.get("/api/health", tags=["health"])
    async def health_check(
        response: Response,
        strict: bool = Query(default=False, description="Return HTTP 503 if status is db_fail"),
    ) -> dict[str, Any]:
        active_settings = get_settings()
        if target_engine is not None:
            db_status = await verify_db_connection(target_engine, settings=active_settings)
        else:
            cached = _active_db_runtime.get("status_payload")
            if (
                isinstance(cached, dict)
                and cached.get("connected")
                and _active_db_runtime.get("configured_primary_url")
                == active_settings.get_primary_db_url()
            ):
                live_probe = await verify_db_connection(
                    get_active_engine(), settings=active_settings
                )
                if live_probe["connected"]:
                    db_status = {
                        **live_probe,
                        "state": cached.get("state", "CONNECTED"),
                        "active_tier": cached.get("active_tier", live_probe["provider"]),
                        "failover_used": cached.get("failover_used", False),
                        "failover_attempts": cached.get("failover_attempts", []),
                    }
                else:
                    db_status = await connect_db_with_failover(
                        settings=active_settings,
                        init_schema=True,
                        seed_local_on_failover=True,
                        raise_on_db_fail=False,
                    )
            else:
                db_status = await connect_db_with_failover(
                    settings=active_settings,
                    init_schema=True,
                    seed_local_on_failover=True,
                    raise_on_db_fail=False,
                )

        payload = build_health_payload(db_status, settings=active_settings)
        if strict and payload["status"] == "db_fail":
            response.status_code = status.HTTP_503_SERVICE_UNAVAILABLE
        return payload

    application.include_router(auth_router)
    application.include_router(pos_router)
    application.include_router(po_router)
    application.include_router(grn_router)
    application.include_router(stock_router)
    application.include_router(approvals_router)
    application.include_router(agent_api_router)
    application.include_router(rbac_router)
    application.include_router(saas_router)
    application.include_router(hr_router)
    application.include_router(warehouses_router)
    application.include_router(purchasing_router)
    application.include_router(sales_router)
    application.include_router(search_router)

    # Guarantee unmatched /api/* routes always return JSON 404 rather than static index.html.
    @application.api_route(
        "/api/{full_path:path}",
        methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
        include_in_schema=False,
    )
    async def api_not_found(full_path: str) -> None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"error_code": "API_ENDPOINT_NOT_FOUND", "path": f"/api/{full_path}"},
        )

    # Prevent browsers from caching stale Next.js static HTML across rebuilds.
    @application.middleware("http")
    async def no_cache_html(request, call_next):
        resp = await call_next(request)
        if "text/html" in (resp.headers.get("content-type") or "").lower():
            resp.headers["Cache-Control"] = "no-store, no-cache, must-revalidate"
            resp.headers["Pragma"] = "no-cache"
            resp.headers["Expires"] = "0"
        return resp

    # Mount compiled Next.js 15 static export at `/` AFTER all API & docs routes.
    if _WEB_OUT_DIR.is_dir():
        application.mount(
            "/",
            StaticFiles(directory=str(_WEB_OUT_DIR), html=True),
            name="zentio_static_ui",
        )

    return application


app = create_app()
