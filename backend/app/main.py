"""FastAPI application entrypoint for the Library Management System."""

from collections.abc import AsyncIterator, Awaitable, Callable
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request, Response, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.api.v1.router import api_v1_router
from app.core.config import get_settings
from app.core.constants import Messages
from app.core.errors import register_exception_handlers
from app.core.text_utils import contains_disallowed_control_chars
from app.db.session import engine


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    """Dispose the shared async SQLAlchemy engine cleanly on application shutdown."""
    yield
    await engine.dispose()


def create_app() -> FastAPI:
    """Construct and configure the FastAPI application instance."""
    settings = get_settings()
    app = FastAPI(
        title='Library Management System ("Quản lý thư viện")',
        version="0.1.0",
        lifespan=lifespan,
    )

    @app.middleware("http")
    async def reject_url_control_chars(
        request: Request,
        call_next: Callable[[Request], Awaitable[Response]],
    ) -> Response:
        if contains_disallowed_control_chars(request.url.path) or any(
            contains_disallowed_control_chars(key) or contains_disallowed_control_chars(val)
            for key, val in request.query_params.multi_items()
        ):
            return JSONResponse(
                status_code=status.HTTP_400_BAD_REQUEST,
                content={
                    "code": "INVALID_CHARACTERS",
                    "message": Messages.INVALID_CHARACTERS,
                    "details": {},
                },
            )
        return await call_next(request)

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origin_list,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
        expose_headers=["Content-Disposition"],
    )

    register_exception_handlers(app)
    app.include_router(api_v1_router)

    @app.get("/health", tags=["Health"])
    async def health_check() -> dict[str, str]:
        return {"status": "ok"}

    return app


app = create_app()
