"""FastAPI application factory assembling all Zentio ERP routers, agent API & static UI."""

from __future__ import annotations

from contextlib import asynccontextmanager
from pathlib import Path
from typing import AsyncIterator, Optional

from fastapi import FastAPI, HTTPException, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from sqlalchemy.ext.asyncio import AsyncEngine

try:
    from project.config import get_settings
except ImportError:  # pragma: no cover
    from config import get_settings

from .auth import router as auth_router
from .database import dispose_engine, init_db
from .routers.agent_api import router as agent_api_router
from .routers.approvals import router as approvals_router
from .routers.grn import router as grn_router
from .routers.po import router as po_router
from .routers.pos import router as pos_router
from .routers.stock import router as stock_router

_WEB_OUT_DIR = Path(__file__).resolve().parent.parent / "web" / "out"


def create_app(target_engine: Optional[AsyncEngine] = None) -> FastAPI:
    """Create and configure the FastAPI application instance."""
    settings = get_settings()

    @asynccontextmanager
    async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
        await init_db(target_engine)
        yield
        if target_engine is not None:
            await dispose_engine(target_engine)

    application = FastAPI(
        title="Zentio ERP API",
        version="0.5.0",
        description="Multi-Agent AI ERP Core Engine for Team Neural Drift",
        lifespan=lifespan,
    )

    application.add_middleware(
        CORSMiddleware,
        allow_origins=["*"],
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @application.get("/api/health", tags=["health"])
    async def health_check() -> dict[str, str]:
        return {
            "status": "ok",
            "service": "zentio-erp",
            "default_tenant_id": settings.DEFAULT_TENANT_ID,
        }

    application.include_router(auth_router)
    application.include_router(pos_router)
    application.include_router(po_router)
    application.include_router(grn_router)
    application.include_router(stock_router)
    application.include_router(approvals_router)
    application.include_router(agent_api_router)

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

    # Mount compiled Next.js 15 static export at `/` AFTER all API & docs routes.
    if _WEB_OUT_DIR.is_dir():
        application.mount(
            "/",
            StaticFiles(directory=str(_WEB_OUT_DIR), html=True),
            name="zentio_static_ui",
        )

    return application


app = create_app()
