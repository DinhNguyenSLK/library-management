"""Live-DB authentication and RBAC FastAPI dependencies."""

from collections.abc import Callable, Coroutine
from typing import Any

from fastapi import Depends, Request, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.constants import FunctionId, Messages
from app.core.errors import AppError
from app.core.security import decode_access_token
from app.db.session import get_db
from app.services.auth_service import CurrentUser, get_live_user


async def get_current_user(
    request: Request,
    db: AsyncSession = Depends(get_db),
) -> CurrentUser:
    """Authenticate via HttpOnly JWT cookie and verify live DB account + permissions."""
    settings = get_settings()
    token = request.cookies.get(settings.cookie_name)
    if not token:
        raise AppError(
            status_code=status.HTTP_401_UNAUTHORIZED,
            code="UNAUTHORIZED",
            message=Messages.SESSION_EXPIRED,
            clear_cookie=True,
        )

    username = decode_access_token(token)
    if username is None:
        raise AppError(
            status_code=status.HTTP_401_UNAUTHORIZED,
            code="UNAUTHORIZED",
            message=Messages.SESSION_EXPIRED,
            clear_cookie=True,
        )

    user = await get_live_user(db, username)
    if user is None:
        raise AppError(
            status_code=status.HTTP_401_UNAUTHORIZED,
            code="UNAUTHORIZED",
            message=Messages.SESSION_EXPIRED,
            clear_cookie=True,
        )

    return user


def require_permissions(
    *function_ids: FunctionId | int,
) -> Callable[..., Coroutine[Any, Any, CurrentUser]]:
    """Require ALL specified `MaChucNang` permission IDs on the authenticated user."""
    required = frozenset(int(fid) for fid in function_ids)

    async def dependency(user: CurrentUser = Depends(get_current_user)) -> CurrentUser:
        if not required.issubset(user.permission_set):
            raise AppError(
                status_code=status.HTTP_403_FORBIDDEN,
                code="FORBIDDEN",
                message=Messages.FORBIDDEN,
            )
        return user

    return dependency


def require_any_permission(
    *function_ids: FunctionId | int,
) -> Callable[..., Coroutine[Any, Any, CurrentUser]]:
    """Require AT LEAST ONE of the specified `MaChucNang` permission IDs."""
    allowed = frozenset(int(fid) for fid in function_ids)

    async def dependency(user: CurrentUser = Depends(get_current_user)) -> CurrentUser:
        if not allowed.intersection(user.permission_set):
            raise AppError(
                status_code=status.HTTP_403_FORBIDDEN,
                code="FORBIDDEN",
                message=Messages.FORBIDDEN,
            )
        return user

    return dependency
