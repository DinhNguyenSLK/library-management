"""Auth & Session endpoints (`/api/v1/auth`, screens MH01–MH03)."""

from fastapi import APIRouter, Depends, Response
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user
from app.core.constants import Messages
from app.core.security import clear_auth_cookie, create_access_token, set_auth_cookie
from app.db.session import get_db
from app.schemas.auth import (
    AuthUserResponse,
    ChangePasswordRequest,
    LoginRequest,
    MessageResponse,
)
from app.services import auth_service
from app.services.auth_service import CurrentUser

router = APIRouter(prefix="/auth", tags=["Auth"])


def _to_auth_user_response(user: CurrentUser) -> AuthUserResponse:
    return AuthUserResponse(
        username=user.username,
        full_name=user.full_name,
        group_id=user.group_id,
        group_name=user.group_name,
        permissions=list(user.permissions),
    )


@router.post("/login", response_model=AuthUserResponse)
async def login(
    payload: LoginRequest,
    response: Response,
    db: AsyncSession = Depends(get_db),
) -> AuthUserResponse:
    """Authenticate staff credentials and issue an HttpOnly JWT session cookie."""
    user = await auth_service.authenticate_user(db, payload.username, payload.password)
    token = create_access_token(user.username)
    set_auth_cookie(response, token)
    return _to_auth_user_response(user)


@router.post("/logout", response_model=MessageResponse)
async def logout(
    response: Response,
    _user: CurrentUser = Depends(get_current_user),
) -> MessageResponse:
    """Clear the active HttpOnly JWT session cookie."""
    clear_auth_cookie(response)
    return MessageResponse(message=Messages.LOGOUT_SUCCESS)


@router.get("/me", response_model=AuthUserResponse)
async def get_me(user: CurrentUser = Depends(get_current_user)) -> AuthUserResponse:
    """Return live authenticated profile and current `phanquyen` function IDs."""
    return _to_auth_user_response(user)


@router.put("/change-password", response_model=MessageResponse)
async def change_password(
    payload: ChangePasswordRequest,
    user: CurrentUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> MessageResponse:
    """Change the currently logged-in user's own password (MH03)."""
    await auth_service.change_password(
        db=db,
        username=user.username,
        old_password=payload.old_password,
        new_password=payload.new_password,
    )
    return MessageResponse(message=Messages.CHANGE_PASSWORD_SUCCESS)
