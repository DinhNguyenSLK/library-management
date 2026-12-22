"""Regulation parameter endpoints (`/api/v1/settings`, MH19, YC11)."""

from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user, require_permissions
from app.core.constants import FunctionId
from app.db.session import get_db
from app.schemas.settings import SettingsUpdateRequest, SettingsUpdateResponse, SettingsValues
from app.services import settings_service
from app.services.auth_service import CurrentUser

router = APIRouter(prefix="/settings", tags=["Settings"])


@router.get("", response_model=SettingsValues)
async def read_settings(
    _user: CurrentUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> SettingsValues:
    """Return all 8 live regulation parameters from `thamso` (any logged-in user)."""
    return await settings_service.get_settings(db)


@router.put("", response_model=SettingsUpdateResponse)
async def write_settings(
    payload: SettingsUpdateRequest,
    _user: CurrentUser = Depends(require_permissions(FunctionId.CHANGE_REGULATIONS)),
    db: AsyncSession = Depends(get_db),
) -> SettingsUpdateResponse:
    """Validate and update `thamso.giatri` for modified parameters (YC11)."""
    return await settings_service.update_settings(db, payload)
