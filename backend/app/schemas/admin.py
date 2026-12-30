"""Pydantic DTOs for account, user group, and RBAC management (MH29–MH36, YC12)."""

from pydantic import BaseModel, Field

from app.schemas.base import NfcCollapsibleText, NfcText, RawPasswordText, StrictJsonInt


class AccountSummaryResponse(BaseModel):
    """Account row returned by `GET /api/v1/accounts` (MH29)."""

    username: str
    full_name: str
    group_id: int
    group_name: str
    is_self: bool


class AccountListResponse(BaseModel):
    """List envelope for `GET /api/v1/accounts`."""

    items: list[AccountSummaryResponse]


class AccountResponse(BaseModel):
    """Account representation returned after create/update (MH30/MH31)."""

    username: str
    full_name: str
    group_id: int
    group_name: str


class AccountDetailResponse(BaseModel):
    """Detailed account representation with self & last-Admin flags (MH31/MH32)."""

    username: str
    full_name: str
    group_id: int
    group_name: str
    is_self: bool
    is_last_admin: bool


class AccountCreateRequest(BaseModel):
    """Request payload for `POST /api/v1/accounts` (MH30, BM12)."""

    full_name: NfcText
    group_id: StrictJsonInt
    username: NfcText
    password: RawPasswordText


class AccountUpdateRequest(BaseModel):
    """Request payload for `PUT /api/v1/accounts/{username}` (MH31)."""

    full_name: NfcText
    group_id: StrictJsonInt
    new_password: RawPasswordText | None = None


class UserGroupSummaryResponse(BaseModel):
    """Group row returned by `GET /api/v1/groups` (MH29–MH33)."""

    id: int
    name: str
    account_count: int
    is_admin_group: bool


class UserGroupListResponse(BaseModel):
    """List envelope for `GET /api/v1/groups`."""

    items: list[UserGroupSummaryResponse]


class UserGroupCreateRequest(BaseModel):
    """Request payload for `POST /api/v1/groups` (MH34)."""

    name: NfcCollapsibleText
    permission_ids: list[StrictJsonInt] = Field(default_factory=list, max_length=100)


class UserGroupCreateResponse(BaseModel):
    """Response payload for `POST /api/v1/groups` (MH34)."""

    id: int
    name: str
    account_count: int
    permission_ids: list[int] = Field(default_factory=list)


class UserGroupDetailResponse(BaseModel):
    """Detailed group view with account count, flags, and granted permissions (MH35/MH36)."""

    id: int
    name: str
    account_count: int
    is_admin_group: bool
    is_current_user_group: bool
    permission_ids: list[int]


class GroupPermissionsUpdateRequest(BaseModel):
    """Request payload for `PUT /api/v1/groups/{group_id}/permissions` (MH35)."""

    permission_ids: list[StrictJsonInt]


class GroupPermissionsUpdateResponse(BaseModel):
    """Response payload for `PUT /api/v1/groups/{group_id}/permissions` (MH35)."""

    id: int
    name: str
    permission_ids: list[int]
    message: str


class SystemFunctionResponse(BaseModel):
    """System function entry from `chucnang` (Table 2.20)."""

    id: int
    name: str


class SystemFunctionListResponse(BaseModel):
    """List envelope for `GET /api/v1/functions` (MH35)."""

    items: list[SystemFunctionResponse]
