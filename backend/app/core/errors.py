"""Unified domain exception hierarchy and FastAPI error envelope handlers."""

import logging
from typing import Any

from fastapi import FastAPI, HTTPException, Request, status
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from sqlalchemy.exc import DataError, IntegrityError

from app.core.config import get_settings
from app.core.constants import Messages
from app.core.security import clear_auth_cookie
from app.db.errors import (
    PG_CHARACTER_NOT_IN_REPERTOIRE,
    PG_CHECK_VIOLATION,
    PG_FOREIGN_KEY_VIOLATION,
    PG_NUMERIC_VALUE_OUT_OF_RANGE,
    PG_STRING_DATA_RIGHT_TRUNCATION,
    PG_UNIQUE_VIOLATION,
    get_pg_error_code,
)

logger = logging.getLogger(__name__)


class AppError(Exception):
    """Structured domain exception mapped to `{ code, message, details }`."""

    def __init__(
        self,
        *,
        status_code: int,
        code: str,
        message: str,
        details: dict[str, Any] | None = None,
        clear_cookie: bool = False,
    ) -> None:
        super().__init__(message)
        self.status_code = status_code
        self.code = code
        self.message = message
        self.details = details or {}
        self.clear_cookie = clear_cookie


def register_exception_handlers(app: FastAPI) -> None:
    """Register global exception handlers enforcing the standard JSON error envelope."""

    @app.exception_handler(AppError)
    async def handle_app_error(_request: Request, exc: AppError) -> JSONResponse:
        response = JSONResponse(
            status_code=exc.status_code,
            content={
                "code": exc.code,
                "message": exc.message,
                "details": exc.details,
            },
        )
        if exc.clear_cookie:
            clear_auth_cookie(response)
        return response

    @app.exception_handler(RequestValidationError)
    async def handle_validation_error(
        _request: Request, exc: RequestValidationError
    ) -> JSONResponse:
        errors = [
            {
                "loc": list(err.get("loc", ())),
                "msg": err.get("msg", ""),
                "type": err.get("type", ""),
            }
            for err in exc.errors()
        ]
        return JSONResponse(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            content={
                "code": "VALIDATION_ERROR",
                "message": Messages.VALIDATION_ERROR,
                "details": {"errors": errors},
            },
        )

    @app.exception_handler(DataError)
    async def handle_data_error(request: Request, exc: DataError) -> JSONResponse:
        pg_code = get_pg_error_code(exc)
        logger.warning(
            "Database DataError (%s) on %s %s",
            pg_code,
            request.method,
            request.url.path,
        )
        if pg_code == PG_CHARACTER_NOT_IN_REPERTOIRE:
            message = Messages.INVALID_CHARACTERS
        elif pg_code in (PG_NUMERIC_VALUE_OUT_OF_RANGE, PG_STRING_DATA_RIGHT_TRUNCATION):
            message = Messages.VALIDATION_ERROR
        else:
            message = Messages.VALIDATION_ERROR
        return JSONResponse(
            status_code=status.HTTP_400_BAD_REQUEST,
            content={
                "code": "VALIDATION_ERROR",
                "message": message,
                "details": {},
            },
        )

    @app.exception_handler(IntegrityError)
    async def handle_integrity_error(request: Request, exc: IntegrityError) -> JSONResponse:
        pg_code = get_pg_error_code(exc)
        logger.warning(
            "Unhandled IntegrityError (%s) on %s %s",
            pg_code,
            request.method,
            request.url.path,
        )
        if pg_code == PG_CHECK_VIOLATION:
            return JSONResponse(
                status_code=status.HTTP_400_BAD_REQUEST,
                content={
                    "code": "CHECK_VIOLATION",
                    "message": Messages.VALIDATION_ERROR,
                    "details": {},
                },
            )
        if pg_code in (PG_UNIQUE_VIOLATION, PG_FOREIGN_KEY_VIOLATION):
            return JSONResponse(
                status_code=status.HTTP_409_CONFLICT,
                content={
                    "code": "CONFLICT",
                    "message": Messages.CONFLICT,
                    "details": {},
                },
            )
        return JSONResponse(
            status_code=status.HTTP_409_CONFLICT,
            content={
                "code": "CONFLICT",
                "message": Messages.CONFLICT,
                "details": {},
            },
        )

    @app.exception_handler(HTTPException)
    async def handle_http_exception(_request: Request, exc: HTTPException) -> JSONResponse:
        message = exc.detail if isinstance(exc.detail, str) else Messages.INTERNAL_SERVER_ERROR
        return JSONResponse(
            status_code=exc.status_code,
            content={
                "code": f"HTTP_{exc.status_code}",
                "message": message,
                "details": {},
            },
        )

    @app.exception_handler(Exception)
    async def handle_unexpected_error(request: Request, exc: Exception) -> JSONResponse:
        logger.exception(
            "Unhandled exception on %s %s",
            request.method,
            request.url.path,
            exc_info=exc,
        )
        response = JSONResponse(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            content={
                "code": "INTERNAL_SERVER_ERROR",
                "message": Messages.INTERNAL_SERVER_ERROR,
                "details": {},
            },
        )
        # Starlette's ServerErrorMiddleware wraps outside CORSMiddleware, so attach
        # CORS headers here to prevent cross-origin 500 responses from masking as network errors.
        origin = request.headers.get("origin")
        allowed_origins = get_settings().cors_origin_list
        if origin and (origin in allowed_origins or "*" in allowed_origins):
            response.headers["Access-Control-Allow-Origin"] = origin
            response.headers["Access-Control-Allow-Credentials"] = "true"
            response.headers["Vary"] = "Origin"
        return response
