"""Pydantic DTOs for authentication and password management (MH01–MH03)."""

from pydantic import BaseModel

from app.schemas.base import NfcText, RawPasswordText


class LoginRequest(BaseModel):
    """Request payload for `POST /api/v1/auth/login`."""

    username: NfcText
    password: RawPasswordText


class AuthUserResponse(BaseModel):
    """Authenticated user profile and live permissions list."""

    username: str
    full_name: str
    group_id: int
    group_name: str
    permissions: list[int]


class ChangePasswordRequest(BaseModel):
    """Request payload for `PUT /api/v1/auth/change-password`."""

    old_password: RawPasswordText
    new_password: RawPasswordText


class MessageResponse(BaseModel):
    """Generic single-message success payload."""

    message: str
