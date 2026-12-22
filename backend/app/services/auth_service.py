"""Authentication, live-DB RBAC resolution, and self-service password service."""

from dataclasses import dataclass

from fastapi import status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.constants import MAX_PASSWORD_LENGTH, MAX_USERNAME_LENGTH, Messages
from app.core.errors import AppError
from app.core.security import (
    hash_password_async,
    is_valid_new_password,
    verify_dummy_password_async,
    verify_password_async,
)
from app.core.text_utils import normalize_nfc, normalize_single_line
from app.models import GroupPermission, UserAccount, UserGroup


@dataclass(frozen=True, slots=True)
class CurrentUser:
    """Resolved live user identity and granted `MaChucNang` permission IDs."""

    username: str
    full_name: str
    group_id: int
    group_name: str
    permissions: tuple[int, ...]

    @property
    def permission_set(self) -> frozenset[int]:
        return frozenset(self.permissions)


async def get_live_user(db: AsyncSession, username: str) -> CurrentUser | None:
    """Fetch user account, group name, and current granted function IDs from PostgreSQL."""
    normalized_username = normalize_nfc(username)
    stmt = (
        select(
            UserAccount.username,
            UserAccount.full_name,
            UserAccount.group_id,
            UserGroup.name.label("group_name"),
        )
        .join(UserGroup, UserAccount.group_id == UserGroup.id)
        .where(UserAccount.username == normalized_username)
    )
    row = (await db.execute(stmt)).one_or_none()
    if row is None:
        return None

    perm_stmt = (
        select(GroupPermission.function_id)
        .where(GroupPermission.group_id == row.group_id)
        .order_by(GroupPermission.function_id.asc())
    )
    permissions = tuple((await db.scalars(perm_stmt)).all())

    return CurrentUser(
        username=row.username,
        full_name=row.full_name,
        group_id=row.group_id,
        group_name=row.group_name,
        permissions=permissions,
    )


async def authenticate_user(db: AsyncSession, username: str, password: str) -> CurrentUser:
    """Validate credentials against `taikhoan` and return live user + permissions."""
    trimmed_username = normalize_single_line(username)
    if not trimmed_username or len(trimmed_username) > MAX_USERNAME_LENGTH:
        raise AppError(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="INVALID_USERNAME",
            message=Messages.USERNAME_REQUIRED,
        )
    if not password:
        raise AppError(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="PASSWORD_REQUIRED",
            message=Messages.PASSWORD_REQUIRED,
        )
    if "\x00" in password:
        raise AppError(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="INVALID_CHARACTERS",
            message=Messages.INVALID_CHARACTERS,
        )
    if len(password) > MAX_PASSWORD_LENGTH:
        raise AppError(
            status_code=status.HTTP_401_UNAUTHORIZED,
            code="INVALID_CREDENTIALS",
            message=Messages.INVALID_CREDENTIALS,
        )

    stmt = (
        select(UserAccount, UserGroup.name.label("group_name"))
        .join(UserGroup, UserAccount.group_id == UserGroup.id)
        .where(UserAccount.username == trimmed_username)
    )
    result = (await db.execute(stmt)).one_or_none()

    if result is None:
        await verify_dummy_password_async(password)
        raise AppError(
            status_code=status.HTTP_401_UNAUTHORIZED,
            code="INVALID_CREDENTIALS",
            message=Messages.INVALID_CREDENTIALS,
        )

    account, group_name = result
    if not await verify_password_async(password, account.password_hash):
        raise AppError(
            status_code=status.HTTP_401_UNAUTHORIZED,
            code="INVALID_CREDENTIALS",
            message=Messages.INVALID_CREDENTIALS,
        )

    perm_stmt = (
        select(GroupPermission.function_id)
        .where(GroupPermission.group_id == account.group_id)
        .order_by(GroupPermission.function_id.asc())
    )
    permissions = tuple((await db.scalars(perm_stmt)).all())

    return CurrentUser(
        username=account.username,
        full_name=account.full_name,
        group_id=account.group_id,
        group_name=group_name,
        permissions=permissions,
    )


async def change_password(
    db: AsyncSession,
    username: str,
    old_password: str,
    new_password: str,
) -> None:
    """Verify current password and persist a new Argon2id hash (untrimmed)."""
    normalized_username = normalize_nfc(username)
    if not old_password:
        raise AppError(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="OLD_PASSWORD_REQUIRED",
            message=Messages.OLD_PASSWORD_REQUIRED,
        )
    if "\x00" in old_password or "\x00" in new_password:
        raise AppError(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="INVALID_CHARACTERS",
            message=Messages.INVALID_CHARACTERS,
        )
    if len(new_password) > MAX_PASSWORD_LENGTH:
        raise AppError(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="PASSWORD_TOO_LONG",
            message=Messages.PASSWORD_TOO_LONG,
        )
    if not is_valid_new_password(new_password):
        raise AppError(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="INVALID_NEW_PASSWORD",
            message=Messages.PASSWORD_TOO_SHORT,
        )

    stmt = (
        select(UserAccount)
        .where(UserAccount.username == normalized_username)
        .with_for_update()
    )
    account = await db.scalar(stmt)
    if account is None:
        await db.rollback()
        raise AppError(
            status_code=status.HTTP_401_UNAUTHORIZED,
            code="UNAUTHORIZED",
            message=Messages.SESSION_EXPIRED,
            clear_cookie=True,
        )

    if len(old_password) > MAX_PASSWORD_LENGTH or not await verify_password_async(
        old_password, account.password_hash
    ):
        await db.rollback()
        raise AppError(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="INVALID_OLD_PASSWORD",
            message=Messages.OLD_PASSWORD_INCORRECT,
        )

    account.password_hash = await hash_password_async(new_password)
    await db.commit()
