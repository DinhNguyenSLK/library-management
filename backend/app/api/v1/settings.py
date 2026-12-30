"""Regulation parameter & damage tier endpoints (`/api/v1/settings`, MH19, YC11)."""

from fastapi import APIRouter, Depends, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user, require_permissions
from app.core.constants import FunctionId
from app.db.session import get_db
from app.schemas.auth import MessageResponse
from app.schemas.settings import (
    DamageLevelListResponse,
    DamageLevelResponse,
    DamageLevelUpsertRequest,
    SettingsUpdateRequest,
    SettingsUpdateResponse,
    SettingsValues,
)
from app.services import settings_service
from app.services.auth_service import CurrentUser

router = APIRouter(prefix="/settings", tags=["Settings"])


@router.get("", response_model=SettingsValues)
async def read_settings(
    _user: CurrentUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> SettingsValues:
    """Return live regulation parameters and policy toggles from `thamso` (any logged-in user)."""
    return await settings_service.get_settings(db)


@router.put("", response_model=SettingsUpdateResponse)
async def write_settings(
    payload: SettingsUpdateRequest,
    _user: CurrentUser = Depends(require_permissions(FunctionId.CHANGE_REGULATIONS)),
    db: AsyncSession = Depends(get_db),
) -> SettingsUpdateResponse:
    """Validate and update `thamso.giatri` for modified parameters (YC11)."""
    return await settings_service.update_settings(db, payload)


@router.get("/damage-levels", response_model=DamageLevelListResponse)
async def list_damage_levels(
    _user: CurrentUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> DamageLevelListResponse:
    """List configurable damage percentage -> compensation tiers (any logged-in user)."""
    return await settings_service.list_damage_levels(db)


@router.post(
    "/damage-levels",
    response_model=DamageLevelResponse,
    status_code=status.HTTP_201_CREATED,
)
async def create_damage_level(
    payload: DamageLevelUpsertRequest,
    _user: CurrentUser = Depends(require_permissions(FunctionId.CHANGE_REGULATIONS)),
    db: AsyncSession = Depends(get_db),
) -> DamageLevelResponse:
    """Create a new damage tier mapping damage % -> compensation rate (MH19, YC11)."""
    return await settings_service.create_damage_level(db, payload)


@router.put("/damage-levels/{level_id}", response_model=DamageLevelResponse)
async def update_damage_level(
    level_id: int,
    payload: DamageLevelUpsertRequest,
    _user: CurrentUser = Depends(require_permissions(FunctionId.CHANGE_REGULATIONS)),
    db: AsyncSession = Depends(get_db),
) -> DamageLevelResponse:
    """Update an existing damage tier (MH19, YC11)."""
    return await settings_service.update_damage_level(db, level_id, payload)


@router.delete("/damage-levels/{level_id}", response_model=MessageResponse)
async def delete_damage_level(
    level_id: int,
    _user: CurrentUser = Depends(require_permissions(FunctionId.CHANGE_REGULATIONS)),
    db: AsyncSession = Depends(get_db),
) -> MessageResponse:
    """Delete a damage tier without affecting historical BM9 records (MH19, YC11)."""
    message = await settings_service.delete_damage_level(db, level_id)
    return MessageResponse(message=message)
