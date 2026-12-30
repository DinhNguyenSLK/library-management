"""Pydantic DTOs for dynamic regulation parameters (`THAMSO`) and damage tiers (`MUCHUHONG`)."""

from typing import Any

from pydantic import BaseModel, ConfigDict

from app.schemas.base import NfcCollapsibleText, StrictJsonInt


class SettingsValues(BaseModel):
    """Regulation parameter keys matching Table 4.23 (`thamso`) + fine/compensation toggles."""

    TuoiToiThieu: int
    TuoiToiDa: int
    ThoiHanThe: int
    KhoangCachNamXuatBanToiDa: int
    SoSachMuonToiDa: int
    SoNgayMuonToiDa: int
    MucPhatMoiNgay: int
    TiLeBoiThuong: float
    ApDungPhatTraTre: bool = True
    ApDungBoiThuong: bool = True


class SettingsUpdateRequest(BaseModel):
    """Partial or full update payload for `PUT /api/v1/settings` (rejects unknown keys)."""

    model_config = ConfigDict(extra="forbid")

    TuoiToiThieu: Any = None
    TuoiToiDa: Any = None
    ThoiHanThe: Any = None
    KhoangCachNamXuatBanToiDa: Any = None
    SoSachMuonToiDa: Any = None
    SoNgayMuonToiDa: Any = None
    MucPhatMoiNgay: Any = None
    TiLeBoiThuong: Any = None
    ApDungPhatTraTre: Any = None
    ApDungBoiThuong: Any = None


class SettingsUpdateResponse(BaseModel):
    """Response payload for `PUT /api/v1/settings`."""

    changed: bool
    message: str
    settings: SettingsValues


class DamageLevelResponse(BaseModel):
    """Single configurable damage tier (`MUCHUHONG`) mapping damage % -> compensation rate."""

    id: int
    damage_rate: int
    compensation_rate: float
    retires_book: bool = True
    description: str


class DamageLevelListResponse(BaseModel):
    """List envelope for `GET /api/v1/settings/damage-levels`."""

    items: list[DamageLevelResponse]


class DamageLevelUpsertRequest(BaseModel):
    """Request payload for creating or updating a damage tier on MH19."""

    model_config = ConfigDict(extra="forbid")

    damage_rate: StrictJsonInt
    compensation_rate: Any
    retires_book: bool = True
    description: NfcCollapsibleText = ""
