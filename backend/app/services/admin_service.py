"""Domain service for Accounts, User Groups, and RBAC (`TAIKHOAN`, `NHOMNGUOIDUNG`, `PHANQUYEN`)."""

from fastapi import status
from sqlalchemy import delete, func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.constants import (
    FORBIDDEN_USERNAME_CHARS,
    MAX_FULL_NAME_LENGTH,
    MAX_GROUP_NAME_LENGTH,
    MAX_PASSWORD_LENGTH,
    MAX_PG_INT32,
    MAX_USERNAME_LENGTH,
    RESERVED_USERNAMES,
    FunctionId,
    Messages,
    SystemGroupName,
)
from app.core.errors import AppError
from app.core.security import hash_password_async, is_valid_new_password
from app.core.text_utils import (
    normalize_collapsed,
    normalize_nfc,
    normalize_single_line,
    reject_control_chars,
)
from app.db.errors import (
    PG_FOREIGN_KEY_VIOLATION,
    PG_UNIQUE_VIOLATION,
    escape_like_pattern,
    get_pg_error_code,
)
from app.models import GroupPermission, SystemFunction, UserAccount, UserGroup
from app.schemas.admin import (
    AccountCreateRequest,
    AccountDetailResponse,
    AccountResponse,
    AccountSummaryResponse,
    AccountUpdateRequest,
    GroupPermissionsUpdateResponse,
    SystemFunctionResponse,
    UserGroupCreateResponse,
    UserGroupDetailResponse,
    UserGroupSummaryResponse,
)
from app.services.auth_service import CurrentUser


def validate_new_username(username: str) -> str:
    """Validate `TenDangNhap` per MH30: NFC, 1..50 chars, no controls/whitespace/reserved."""
    reject_control_chars(username, message=Messages.INVALID_CHARACTERS)
    normalized = normalize_nfc(username)
    if (
        not normalized
        or len(normalized) > MAX_USERNAME_LENGTH
        or normalized in RESERVED_USERNAMES
        or any(ch.isspace() for ch in normalized)
        or any(ch in FORBIDDEN_USERNAME_CHARS for ch in normalized)
    ):
        raise AppError(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="INVALID_USERNAME",
            message=Messages.USERNAME_INVALID,
        )
    return normalized


def validate_full_name(raw_name: str) -> str:
    """Normalize (NFC, no controls), trim, and validate staff `HoTen` (1..100 chars)."""
    trimmed = normalize_single_line(raw_name)
    if not trimmed or len(trimmed) > MAX_FULL_NAME_LENGTH:
        raise AppError(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="INVALID_FULL_NAME",
            message=Messages.FULL_NAME_INVALID,
        )
    return trimmed


def validate_group_name(raw_name: str) -> str:
    """Normalize (NFC, collapsed whitespace) and validate `TenNhom` (1..50 chars)."""
    normalized = normalize_collapsed(raw_name)
    if not normalized or len(normalized) > MAX_GROUP_NAME_LENGTH:
        raise AppError(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="INVALID_GROUP_NAME",
            message=Messages.GROUP_NAME_INVALID,
        )
    return normalized


def _is_valid_pg_int32(value: int) -> bool:
    return 1 <= value <= MAX_PG_INT32


async def _lock_admin_group_and_accounts(db: AsyncSession) -> tuple[int | None, list[str]]:
    """Acquire strict lock hierarchy (`nhomnguoidung` -> `taikhoan ASC`) for Last-Admin safety."""
    admin_group = await db.scalar(
        select(UserGroup)
        .where(UserGroup.name == SystemGroupName.ADMIN.value)
        .with_for_update()
    )
    if admin_group is None:
        return None, []
    admin_usernames = list(
        (
            await db.scalars(
                select(UserAccount.username)
                .where(UserAccount.group_id == admin_group.id)
                .order_by(UserAccount.username.asc())
                .with_for_update()
            )
        ).all()
    )
    return admin_group.id, admin_usernames


# --- Accounts (`TAIKHOAN`, MH29–MH32) ---


async def list_accounts(
    db: AsyncSession,
    current_user: CurrentUser,
    *,
    q: str | None = None,
    group_id: int | None = None,
) -> list[AccountSummaryResponse]:
    """List user accounts with optional keyword (`TenDangNhap`/`HoTen`) and group filters."""
    stmt = (
        select(
            UserAccount.username,
            UserAccount.full_name,
            UserAccount.group_id,
            UserGroup.name.label("group_name"),
        )
        .join(UserGroup, UserAccount.group_id == UserGroup.id)
        .order_by(UserAccount.username.asc())
    )
    if q is not None:
        normalized_q = normalize_single_line(q)
        if normalized_q:
            pattern = f"%{escape_like_pattern(normalized_q)}%"
            stmt = stmt.where(
                or_(
                    UserAccount.username.ilike(pattern, escape="\\"),
                    UserAccount.full_name.ilike(pattern, escape="\\"),
                )
            )
    if group_id is not None:
        if not _is_valid_pg_int32(group_id):
            return []
        stmt = stmt.where(UserAccount.group_id == group_id)

    rows = (await db.execute(stmt)).all()
    return [
        AccountSummaryResponse(
            username=row.username,
            full_name=row.full_name,
            group_id=row.group_id,
            group_name=row.group_name,
            is_self=row.username == current_user.username,
        )
        for row in rows
    ]


async def create_account(
    db: AsyncSession,
    payload: AccountCreateRequest,
) -> AccountResponse:
    """Create a new staff account with Argon2id password hashing (MH30, BM12)."""
    full_name = validate_full_name(payload.full_name)
    username = validate_new_username(payload.username)
    if "\x00" in payload.password:
        raise AppError(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="INVALID_CHARACTERS",
            message=Messages.INVALID_CHARACTERS,
        )
    if len(payload.password) > MAX_PASSWORD_LENGTH:
        raise AppError(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="PASSWORD_TOO_LONG",
            message=Messages.PASSWORD_TOO_LONG,
        )
    if not is_valid_new_password(payload.password):
        raise AppError(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="INVALID_PASSWORD",
            message=Messages.ACCOUNT_PASSWORD_INVALID,
        )
    if not _is_valid_pg_int32(payload.group_id):
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="GROUP_NOT_FOUND",
            message=Messages.GROUP_NOT_FOUND,
        )

    group = await db.get(UserGroup, payload.group_id)
    if group is None:
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="GROUP_NOT_FOUND",
            message=Messages.GROUP_NOT_FOUND,
        )

    existing = await db.get(UserAccount, username)
    if existing is not None:
        raise AppError(
            status_code=status.HTTP_409_CONFLICT,
            code="DUPLICATE_USERNAME",
            message=Messages.ACCOUNT_DUPLICATE,
        )

    password_hash = await hash_password_async(payload.password)
    account = UserAccount(
        username=username,
        group_id=group.id,
        full_name=full_name,
        password_hash=password_hash,
    )
    db.add(account)
    try:
        await db.commit()
    except IntegrityError as exc:
        await db.rollback()
        pg_code = get_pg_error_code(exc)
        if pg_code == PG_UNIQUE_VIOLATION:
            raise AppError(
                status_code=status.HTTP_409_CONFLICT,
                code="DUPLICATE_USERNAME",
                message=Messages.ACCOUNT_DUPLICATE,
            ) from exc
        if pg_code == PG_FOREIGN_KEY_VIOLATION:
            raise AppError(
                status_code=status.HTTP_404_NOT_FOUND,
                code="GROUP_NOT_FOUND",
                message=Messages.GROUP_NOT_FOUND,
            ) from exc
        raise

    return AccountResponse(
        username=account.username,
        full_name=account.full_name,
        group_id=group.id,
        group_name=group.name,
    )


async def get_account_detail(
    db: AsyncSession,
    username: str,
    current_user: CurrentUser,
) -> AccountDetailResponse:
    """Load account details plus `is_self` and `is_last_admin` guards (MH31/MH32)."""
    reject_control_chars(username, message=Messages.INVALID_CHARACTERS)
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
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="ACCOUNT_NOT_FOUND",
            message=Messages.ACCOUNT_NOT_FOUND,
        )

    is_last_admin = False
    if row.group_name == SystemGroupName.ADMIN.value:
        admin_count = (
            await db.scalar(
                select(func.count()).where(UserAccount.group_id == row.group_id)
            )
            or 0
        )
        is_last_admin = int(admin_count) <= 1

    return AccountDetailResponse(
        username=row.username,
        full_name=row.full_name,
        group_id=row.group_id,
        group_name=row.group_name,
        is_self=row.username == current_user.username,
        is_last_admin=is_last_admin,
    )


async def update_account(
    db: AsyncSession,
    username: str,
    payload: AccountUpdateRequest,
    current_user: CurrentUser,
) -> AccountResponse:
    """Update account profile/group/password with self-protection and Last-Admin locking (MH31)."""
    reject_control_chars(username, message=Messages.INVALID_CHARACTERS)
    normalized_username = normalize_nfc(username)
    full_name = validate_full_name(payload.full_name)
    is_self = normalized_username == current_user.username

    has_new_password = payload.new_password is not None and payload.new_password != ""
    if has_new_password:
        assert payload.new_password is not None
        if is_self:
            raise AppError(
                status_code=status.HTTP_400_BAD_REQUEST,
                code="SELF_PASSWORD_RESET_FORBIDDEN",
                message=Messages.ACCOUNT_SELF_PASSWORD_RESET,
            )
        if "\x00" in payload.new_password:
            raise AppError(
                status_code=status.HTTP_400_BAD_REQUEST,
                code="INVALID_CHARACTERS",
                message=Messages.INVALID_CHARACTERS,
            )
        if len(payload.new_password) > MAX_PASSWORD_LENGTH:
            raise AppError(
                status_code=status.HTTP_400_BAD_REQUEST,
                code="PASSWORD_TOO_LONG",
                message=Messages.PASSWORD_TOO_LONG,
            )
        if not is_valid_new_password(payload.new_password):
            raise AppError(
                status_code=status.HTTP_400_BAD_REQUEST,
                code="INVALID_NEW_PASSWORD",
                message=Messages.PASSWORD_TOO_SHORT,
            )

    if not _is_valid_pg_int32(payload.group_id):
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="GROUP_NOT_FOUND",
            message=Messages.GROUP_NOT_FOUND,
        )

    # Lock Admin group + Admin accounts FIRST (strict lock order prevents deadlocks).
    admin_group_id, admin_usernames = await _lock_admin_group_and_accounts(db)

    account = await db.scalar(
        select(UserAccount)
        .where(UserAccount.username == normalized_username)
        .with_for_update()
    )
    if account is None:
        await db.rollback()
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="ACCOUNT_NOT_FOUND",
            message=Messages.ACCOUNT_GONE,
        )

    target_group = await db.get(UserGroup, payload.group_id)
    if target_group is None:
        await db.rollback()
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="GROUP_NOT_FOUND",
            message=Messages.GROUP_NOT_FOUND,
        )

    if is_self and payload.group_id != account.group_id:
        await db.rollback()
        raise AppError(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="SELF_GROUP_CHANGE_FORBIDDEN",
            message=Messages.ACCOUNT_SELF_GROUP_CHANGE,
        )

    if (
        admin_group_id is not None
        and account.group_id == admin_group_id
        and payload.group_id != admin_group_id
        and len(admin_usernames) <= 1
    ):
        await db.rollback()
        raise AppError(
            status_code=status.HTTP_409_CONFLICT,
            code="LAST_ADMIN_PROTECTED",
            message=Messages.ACCOUNT_LAST_ADMIN_DEMOTE,
        )

    account.full_name = full_name
    account.group_id = target_group.id
    if has_new_password and payload.new_password is not None:
        account.password_hash = await hash_password_async(payload.new_password)

    try:
        await db.commit()
    except IntegrityError as exc:
        await db.rollback()
        if get_pg_error_code(exc) == PG_FOREIGN_KEY_VIOLATION:
            raise AppError(
                status_code=status.HTTP_404_NOT_FOUND,
                code="GROUP_NOT_FOUND",
                message=Messages.GROUP_NOT_FOUND,
            ) from exc
        raise

    return AccountResponse(
        username=account.username,
        full_name=account.full_name,
        group_id=target_group.id,
        group_name=target_group.name,
    )


async def delete_account(
    db: AsyncSession,
    username: str,
    current_user: CurrentUser,
) -> str:
    """Hard-delete an account while preventing self-deletion and last-Admin removal (MH32)."""
    reject_control_chars(username, message=Messages.INVALID_CHARACTERS)
    normalized_username = normalize_nfc(username)
    if normalized_username == current_user.username:
        raise AppError(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="SELF_DELETE_FORBIDDEN",
            message=Messages.ACCOUNT_SELF_DELETE,
        )

    admin_group_id, admin_usernames = await _lock_admin_group_and_accounts(db)

    account = await db.scalar(
        select(UserAccount)
        .where(UserAccount.username == normalized_username)
        .with_for_update()
    )
    if account is None:
        await db.rollback()
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="ACCOUNT_NOT_FOUND",
            message=Messages.ACCOUNT_GONE,
        )

    if (
        admin_group_id is not None
        and account.group_id == admin_group_id
        and len(admin_usernames) <= 1
    ):
        await db.rollback()
        raise AppError(
            status_code=status.HTTP_409_CONFLICT,
            code="LAST_ADMIN_PROTECTED",
            message=Messages.ACCOUNT_LAST_ADMIN_DELETE,
        )

    await db.execute(delete(UserAccount).where(UserAccount.username == normalized_username))
    await db.commit()
    return Messages.ACCOUNT_DELETE_SUCCESS


# --- User Groups & Permissions (`NHOMNGUOIDUNG`, `CHUCNANG`, `PHANQUYEN`, MH33–MH36) ---


async def list_groups(db: AsyncSession) -> list[UserGroupSummaryResponse]:
    """List all user groups ordered by `MaNhom ASC` with account counts (MH29–MH33)."""
    stmt = (
        select(
            UserGroup.id,
            UserGroup.name,
            func.count(UserAccount.username).label("account_count"),
        )
        .outerjoin(UserAccount, UserAccount.group_id == UserGroup.id)
        .group_by(UserGroup.id, UserGroup.name)
        .order_by(UserGroup.id.asc())
    )
    rows = (await db.execute(stmt)).all()
    return [
        UserGroupSummaryResponse(
            id=row.id,
            name=row.name,
            account_count=int(row.account_count),
            is_admin_group=row.name == SystemGroupName.ADMIN.value,
        )
        for row in rows
    ]


async def create_group(
    db: AsyncSession,
    raw_name: str,
    raw_permission_ids: list[int] | None = None,
) -> UserGroupCreateResponse:
    """Create a new user group with optional initial permissions atomically (MH34)."""
    name = validate_group_name(raw_name)
    unique_permission_ids = sorted(set(raw_permission_ids or []))

    if unique_permission_ids:
        valid_function_ids = set((await db.scalars(select(SystemFunction.id))).all())
        if not set(unique_permission_ids).issubset(valid_function_ids):
            raise AppError(
                status_code=status.HTTP_400_BAD_REQUEST,
                code="INVALID_FUNCTION_IDS",
                message=Messages.GROUP_FUNCTIONS_INVALID,
            )

    duplicate = await db.scalar(
        select(UserGroup.id).where(func.lower(UserGroup.name) == name.lower())
    )
    if duplicate is not None:
        raise AppError(
            status_code=status.HTTP_409_CONFLICT,
            code="DUPLICATE_GROUP_NAME",
            message=Messages.GROUP_DUPLICATE,
        )

    group = UserGroup(name=name)
    db.add(group)
    try:
        await db.flush()
        if unique_permission_ids:
            db.add_all(
                [
                    GroupPermission(group_id=group.id, function_id=func_id)
                    for func_id in unique_permission_ids
                ]
            )
        await db.commit()
    except IntegrityError as exc:
        await db.rollback()
        pg_code = get_pg_error_code(exc)
        if pg_code == PG_UNIQUE_VIOLATION:
            raise AppError(
                status_code=status.HTTP_409_CONFLICT,
                code="DUPLICATE_GROUP_NAME",
                message=Messages.GROUP_DUPLICATE,
            ) from exc
        if pg_code == PG_FOREIGN_KEY_VIOLATION:
            raise AppError(
                status_code=status.HTTP_400_BAD_REQUEST,
                code="INVALID_FUNCTION_IDS",
                message=Messages.GROUP_FUNCTIONS_INVALID,
            ) from exc
        raise
    await db.refresh(group)
    return UserGroupCreateResponse(
        id=group.id,
        name=group.name,
        account_count=0,
        permission_ids=unique_permission_ids,
    )


async def get_group_detail(
    db: AsyncSession,
    group_id: int,
    current_user: CurrentUser,
) -> UserGroupDetailResponse:
    """Return group metadata, account count, lock flags, and assigned permission IDs (MH35/MH36)."""
    if not _is_valid_pg_int32(group_id):
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="GROUP_NOT_FOUND",
            message=Messages.GROUP_NOT_FOUND,
        )

    group = await db.get(UserGroup, group_id)
    if group is None:
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="GROUP_NOT_FOUND",
            message=Messages.GROUP_NOT_FOUND,
        )

    account_count = (
        await db.scalar(select(func.count()).where(UserAccount.group_id == group_id)) or 0
    )
    permission_ids = list(
        (
            await db.scalars(
                select(GroupPermission.function_id)
                .where(GroupPermission.group_id == group_id)
                .order_by(GroupPermission.function_id.asc())
            )
        ).all()
    )

    return UserGroupDetailResponse(
        id=group.id,
        name=group.name,
        account_count=int(account_count),
        is_admin_group=group.name == SystemGroupName.ADMIN.value,
        is_current_user_group=group.id == current_user.group_id,
        permission_ids=permission_ids,
    )


async def update_group_permissions(
    db: AsyncSession,
    group_id: int,
    raw_permission_ids: list[int],
    current_user: CurrentUser,
) -> GroupPermissionsUpdateResponse:
    """Atomically replace a group's `phanquyen` entries under a row lock (MH35)."""
    if not _is_valid_pg_int32(group_id):
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="GROUP_NOT_FOUND",
            message=Messages.GROUP_GONE,
        )

    unique_ids = sorted(set(raw_permission_ids))

    group = await db.scalar(
        select(UserGroup).where(UserGroup.id == group_id).with_for_update()
    )
    if group is None:
        await db.rollback()
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="GROUP_NOT_FOUND",
            message=Messages.GROUP_GONE,
        )

    valid_function_ids = set((await db.scalars(select(SystemFunction.id))).all())
    if not set(unique_ids).issubset(valid_function_ids):
        await db.rollback()
        raise AppError(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="INVALID_FUNCTION_IDS",
            message=Messages.GROUP_FUNCTIONS_INVALID,
        )

    yc12_id = FunctionId.MANAGE_ACCOUNTS_RBAC.value
    if group.name == SystemGroupName.ADMIN.value and yc12_id not in unique_ids:
        await db.rollback()
        raise AppError(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="ADMIN_YC12_REQUIRED",
            message=Messages.GROUP_ADMIN_YC12_REQUIRED,
        )
    if group.id == current_user.group_id and yc12_id not in unique_ids:
        await db.rollback()
        raise AppError(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="SELF_GROUP_YC12_REQUIRED",
            message=Messages.GROUP_SELF_YC12_REQUIRED,
        )

    await db.execute(delete(GroupPermission).where(GroupPermission.group_id == group_id))
    if unique_ids:
        db.add_all(
            [
                GroupPermission(group_id=group_id, function_id=func_id)
                for func_id in unique_ids
            ]
        )

    await db.commit()
    return GroupPermissionsUpdateResponse(
        id=group.id,
        name=group.name,
        permission_ids=unique_ids,
        message=Messages.GROUP_PERMISSIONS_UPDATE_SUCCESS,
    )


async def delete_group(db: AsyncSession, group_id: int) -> str:
    """Hard-delete an empty non-Admin group (`RESTRICT` on accounts, `CASCADE` on perms)."""
    if not _is_valid_pg_int32(group_id):
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="GROUP_NOT_FOUND",
            message=Messages.GROUP_GONE,
        )

    group = await db.scalar(
        select(UserGroup).where(UserGroup.id == group_id).with_for_update()
    )
    if group is None:
        await db.rollback()
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="GROUP_NOT_FOUND",
            message=Messages.GROUP_GONE,
        )

    if group.name == SystemGroupName.ADMIN.value:
        await db.rollback()
        raise AppError(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="ADMIN_GROUP_PROTECTED",
            message=Messages.GROUP_DELETE_ADMIN_FORBIDDEN,
        )

    try:
        await db.execute(delete(UserGroup).where(UserGroup.id == group_id))
        await db.commit()
    except IntegrityError as exc:
        await db.rollback()
        if get_pg_error_code(exc) == PG_FOREIGN_KEY_VIOLATION:
            account_count = (
                await db.scalar(select(func.count()).where(UserAccount.group_id == group_id)) or 0
            )
            raise AppError(
                status_code=status.HTTP_409_CONFLICT,
                code="GROUP_IN_USE",
                message=Messages.GROUP_DELETE_RESTRICTED,
                details={"account_count": int(account_count)},
            ) from exc
        raise

    return Messages.GROUP_DELETE_SUCCESS


async def list_functions(db: AsyncSession) -> list[SystemFunctionResponse]:
    """List all 12 system functions from `chucnang` ordered 1..12 (MH35)."""
    rows = (
        await db.scalars(select(SystemFunction).order_by(SystemFunction.id.asc()))
    ).all()
    return [SystemFunctionResponse(id=row.id, name=row.name) for row in rows]
