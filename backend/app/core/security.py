"""Password hashing (Argon2id), JWT signing/verification, and HttpOnly cookie helpers."""

from datetime import UTC, datetime, timedelta
from typing import Any

import anyio
import jwt
from fastapi import Response
from pwdlib import PasswordHash
from pwdlib.exceptions import UnknownHashError
from pwdlib.hashers.argon2 import Argon2Hasher

from app.core.config import get_settings
from app.core.constants import MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH

_password_hasher = PasswordHash((Argon2Hasher(),))
# Precomputed dummy Argon2id hash used to reduce timing side channels on missing usernames.
_DUMMY_PASSWORD_HASH = _password_hasher.hash("dummy-password-for-timing-parity")


def hash_password(password: str) -> str:
    """Hash a raw (untrimmed) password with Argon2id and a random salt."""
    return _password_hasher.hash(password)


def verify_password(password: str, password_hash: str) -> bool:
    """Verify a raw (untrimmed) password against an Argon2id hash."""
    try:
        return _password_hasher.verify(password, password_hash)
    except UnknownHashError:
        return False


def verify_dummy_password(password: str) -> None:
    """Run a dummy Argon2id verification to keep missing-user latency consistent."""
    _password_hasher.verify(password, _DUMMY_PASSWORD_HASH)


async def hash_password_async(password: str) -> str:
    """Hash a raw (untrimmed) password off the event loop via a worker thread."""
    return await anyio.to_thread.run_sync(hash_password, password)


async def verify_password_async(password: str, password_hash: str) -> bool:
    """Verify a raw (untrimmed) password off the event loop via a worker thread."""
    return await anyio.to_thread.run_sync(verify_password, password, password_hash)


async def verify_dummy_password_async(password: str) -> None:
    """Run a dummy Argon2id verification off the event loop for timing parity."""
    await anyio.to_thread.run_sync(verify_dummy_password, password)


def is_valid_new_password(password: str) -> bool:
    """Enforce password rule: 6..128 characters, untrimmed, no NUL, not solely whitespace."""
    return (
        MIN_PASSWORD_LENGTH <= len(password) <= MAX_PASSWORD_LENGTH
        and "\x00" not in password
        and password.strip() != ""
    )


def create_access_token(username: str) -> str:
    """Create a signed compact JWT carrying `sub`, `iat`, and `exp`."""
    settings = get_settings()
    now = datetime.now(UTC)
    payload: dict[str, Any] = {
        "sub": username,
        "iat": int(now.timestamp()),
        "exp": int((now + timedelta(minutes=settings.jwt_expire_minutes)).timestamp()),
    }
    return jwt.encode(payload, settings.jwt_secret_key, algorithm=settings.jwt_algorithm)


def decode_access_token(token: str) -> str | None:
    """Decode JWT and return `sub` username if valid and unexpired, else `None`."""
    settings = get_settings()
    try:
        payload = jwt.decode(
            token,
            settings.jwt_secret_key,
            algorithms=[settings.jwt_algorithm],
            options={"require": ["sub", "exp", "iat"]},
        )
    except jwt.PyJWTError:
        return None
    subject = payload.get("sub")
    return subject if isinstance(subject, str) and subject else None


def set_auth_cookie(response: Response, token: str) -> None:
    """Attach the HttpOnly JWT session cookie to the outgoing response."""
    settings = get_settings()
    response.set_cookie(
        key=settings.cookie_name,
        value=token,
        max_age=settings.jwt_expire_minutes * 60,
        path="/",
        httponly=True,
        secure=settings.cookie_secure,
        samesite=settings.cookie_samesite,
    )


def clear_auth_cookie(response: Response) -> None:
    """Clear the HttpOnly JWT session cookie on logout or `401` invalidation."""
    settings = get_settings()
    response.delete_cookie(
        key=settings.cookie_name,
        path="/",
        httponly=True,
        secure=settings.cookie_secure,
        samesite=settings.cookie_samesite,
    )
