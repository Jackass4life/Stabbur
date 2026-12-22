"""Composition root: samler kernen og de aktive moduler til én app. Her og kun her kendes modulerne."""
import logging
import os
from contextlib import asynccontextmanager

import anyio.to_thread
from fastapi import FastAPI, Request
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles

from .core import api as core_api
from .core import context
from .core.config import Config, config
from .core.db import configure, tx
from .core.errors import DomainError
from .core.loader import discover, migrate, select
from .core.registry import Registry, registry

STATIC = os.path.join(os.path.dirname(__file__), "static")
logging.basicConfig(level=logging.INFO)


def create_app(cfg: Config = config, reg: Registry = registry) -> FastAPI:
    configure(cfg.db_path)
    modules = select(discover(), cfg)
    reg.reset()
    reg.modules = {m.name: m for m in modules}
    for m in modules:
        if m.setup:
            m.setup(reg)

    @asynccontextmanager
    async def lifespan(_app):
        # Få tråde til databasekald (standard er 40). På 1 CPU giver flere tråde kun mere RAM, ikke mere fart.
        anyio.to_thread.current_default_thread_limiter().total_tokens = max(1, cfg.threads)
        migrate(modules)
        reg.emit("startup")
        yield

    app = FastAPI(title="Stabbur", version="0.6.0", lifespan=lifespan)
    public = set(core_api.PUBLIC)
    for m in modules:
        public |= set(m.public_paths)

    @app.exception_handler(DomainError)
    async def domain_error(_req, exc: DomainError):
        return JSONResponse({"detail": exc.message}, status_code=exc.status)

    @app.middleware("http")
    async def request_context(request: Request, call_next):
        """CSRF-værn + modulernes kontekst-hooks (login, husstand). Et hook kan afbryde med et svar."""
        if not request.url.path.startswith("/api/"):
            resp = await call_next(request)
            # Statiske filer: biblioteker caches en uge, egne filer valideres (billige 304-svar ved uændret fil)
            resp.headers.setdefault("Cache-Control", "public, max-age=604800" if "/vendor/" in request.url.path else "no-cache")
            return resp
        if request.method not in ("GET", "HEAD") and request.headers.get("x-requested-with") != "stabbur":
            return JSONResponse({"detail": "Manglende X-Requested-With-header"}, status_code=403)
        tokens = []
        try:
            with tx() as c:
                for hook in reg.listeners("request.context"):
                    r = hook(request, c, request.url.path in public)
                    if isinstance(r, list):
                        tokens.extend(r)
                    elif r is not None:
                        return r
            return await call_next(request)
        finally:
            context.reset(tokens)

    if cfg.gzip:
        app.add_middleware(GZipMiddleware, minimum_size=1400, compresslevel=5)
    app.include_router(core_api.router)
    for m in modules:
        if m.router:
            app.include_router(m.router)
    app.mount("/", StaticFiles(directory=STATIC, html=True), name="static")
    return app


app = create_app()
