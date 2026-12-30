"""Account, user group, and RBAC endpoints (`/api/v1/accounts`, `/groups`, `/functions`, YC12)."""

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import require_permissions
from app.core.constants import FunctionId
from app.db.session import get_db
from app.schemas.admin import (
    AccountCreateRequest,
    AccountDetailResponse,
    AccountListResponse,
    AccountResponse,
    AccountUpdateRequest,
    GroupPermissionsUpdateRequest,
    GroupPermissionsUpdateResponse,
    SystemFunctionListResponse,
    UserGroupCreateRequest,
    UserGroupCreateResponse,
    UserGroupDetailResponse,
    UserGroupListResponse,
)
from app.schemas.auth import MessageResponse
from app.services import admin_service
from app.services.auth_service import CurrentUser

accounts_router = APIRouter(prefix="/accounts", tags=["Accounts"])
groups_router = APIRouter(prefix="/groups", tags=["User Groups"])
functions_router = APIRouter(prefix="/functions", tags=["Functions"])


# --- Accounts (`TAIKHOAN`, MH29–MH32) ---


@accounts_router.get("", response_model=AccountListResponse)
async def list_accounts(
    q: str | None = Query(default=None, max_length=100),
    group_id: int | None = Query(default=None),
    user: CurrentUser = Depends(require_permissions(FunctionId.MANAGE_ACCOUNTS_RBAC)),
    db: AsyncSession = Depends(get_db),
) -> AccountListResponse:
    """List user accounts with optional keyword and group filter (MH29)."""
    items = await admin_service.list_accounts(db, user, q=q, group_id=group_id)
    return AccountListResponse(items=items)


@accounts_router.post(
    "",
    response_model=AccountResponse,
    status_code=status.HTTP_201_CREATED,
)
async def create_account(
    payload: AccountCreateRequest,
    _user: CurrentUser = Depends(require_permissions(FunctionId.MANAGE_ACCOUNTS_RBAC)),
    db: AsyncSession = Depends(get_db),
) -> AccountResponse:
    """Create a new user account following BM12 & "QĐ12" (MH30)."""
    return await admin_service.create_account(db, payload)


@accounts_router.get("/{username}", response_model=AccountDetailResponse)
async def get_account(
    username: str,
    user: CurrentUser = Depends(require_permissions(FunctionId.MANAGE_ACCOUNTS_RBAC)),
    db: AsyncSession = Depends(get_db),
) -> AccountDetailResponse:
    """Retrieve single account details with `is_self` and `is_last_admin` flags (MH31/MH32)."""
    return await admin_service.get_account_detail(db, username, user)


@accounts_router.put("/{username}", response_model=AccountResponse)
async def update_account(
    username: str,
    payload: AccountUpdateRequest,
    user: CurrentUser = Depends(require_permissions(FunctionId.MANAGE_ACCOUNTS_RBAC)),
    db: AsyncSession = Depends(get_db),
) -> AccountResponse:
    """Update full name, group, or reset password for another account (MH31)."""
    return await admin_service.update_account(db, username, payload, user)


@accounts_router.delete("/{username}", response_model=MessageResponse)
async def delete_account(
    username: str,
    user: CurrentUser = Depends(require_permissions(FunctionId.MANAGE_ACCOUNTS_RBAC)),
    db: AsyncSession = Depends(get_db),
) -> MessageResponse:
    """Hard-delete a non-self, non-last-Admin account (MH32)."""
    message = await admin_service.delete_account(db, username, user)
    return MessageResponse(message=message)


# --- User Groups (`NHOMNGUOIDUNG` & `PHANQUYEN`, MH33–MH36) ---


@groups_router.get("", response_model=UserGroupListResponse)
async def list_groups(
    _user: CurrentUser = Depends(require_permissions(FunctionId.MANAGE_ACCOUNTS_RBAC)),
    db: AsyncSession = Depends(get_db),
) -> UserGroupListResponse:
    """List all user groups ordered by `MaNhom ASC` with account counts (MH29–MH33)."""
    items = await admin_service.list_groups(db)
    return UserGroupListResponse(items=items)


@groups_router.post(
    "",
    response_model=UserGroupCreateResponse,
    status_code=status.HTTP_201_CREATED,
)
async def create_group(
    payload: UserGroupCreateRequest,
    _user: CurrentUser = Depends(require_permissions(FunctionId.MANAGE_ACCOUNTS_RBAC)),
    db: AsyncSession = Depends(get_db),
) -> UserGroupCreateResponse:
    """Create a new user group with optional initial permissions (MH34)."""
    return await admin_service.create_group(db, payload.name, payload.permission_ids)


@groups_router.get("/{group_id}", response_model=UserGroupDetailResponse)
async def get_group(
    group_id: int,
    user: CurrentUser = Depends(require_permissions(FunctionId.MANAGE_ACCOUNTS_RBAC)),
    db: AsyncSession = Depends(get_db),
) -> UserGroupDetailResponse:
    """Retrieve group details, account count, and assigned `phanquyen` IDs (MH35/MH36)."""
    return await admin_service.get_group_detail(db, group_id, user)


@groups_router.put("/{group_id}/permissions", response_model=GroupPermissionsUpdateResponse)
async def update_group_permissions(
    group_id: int,
    payload: GroupPermissionsUpdateRequest,
    user: CurrentUser = Depends(require_permissions(FunctionId.MANAGE_ACCOUNTS_RBAC)),
    db: AsyncSession = Depends(get_db),
) -> GroupPermissionsUpdateResponse:
    """Atomically replace a group's granted functions in `phanquyen` (MH35)."""
    return await admin_service.update_group_permissions(
        db, group_id, payload.permission_ids, user
    )


@groups_router.delete("/{group_id}", response_model=MessageResponse)
async def delete_group(
    group_id: int,
    _user: CurrentUser = Depends(require_permissions(FunctionId.MANAGE_ACCOUNTS_RBAC)),
    db: AsyncSession = Depends(get_db),
) -> MessageResponse:
    """Hard-delete an empty non-Admin group (`CASCADE` perms, `RESTRICT` accounts, MH36)."""
    message = await admin_service.delete_group(db, group_id)
    return MessageResponse(message=message)


# --- Functions (`CHUCNANG`, MH35) ---


@functions_router.get("", response_model=SystemFunctionListResponse)
async def list_functions(
    _user: CurrentUser = Depends(require_permissions(FunctionId.MANAGE_ACCOUNTS_RBAC)),
    db: AsyncSession = Depends(get_db),
) -> SystemFunctionListResponse:
    """List all 12 system functions (`chucnang`) ordered 1..12 for MH35."""
    items = await admin_service.list_functions(db)
    return SystemFunctionListResponse(items=items)
