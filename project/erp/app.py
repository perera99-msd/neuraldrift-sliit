"""FastAPI application factory assembling all Zentio ERP routers and health check."""

from __future__ import annotations

from contextlib import asynccontextmanager
from typing import AsyncIterator, Optional

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy.ext.asyncio import AsyncEngine

try:
    from project.config import get_settings
except ImportError:  # pragma: no cover
    from config import get_settings

from .auth import router as auth_router
from .database import dispose_engine, init_db
from .routers.approvals import router as approvals_router
from .routers.grn import router as grn_router
from .routers.po import router as po_router
from .routers.pos import router as pos_router
from .routers.stock import router as stock_router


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
        version="0.2.0",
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

    return application


app = create_app()
