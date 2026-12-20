"""Pydantic DTOs for dynamic regulation parameters (`THAMSO`, MH19, YC11)."""

from typing import Any

from pydantic import BaseModel, ConfigDict


class SettingsValues(BaseModel):
    """Exact 8 regulation parameter keys matching Table 4.23 (`thamso`)."""

    TuoiToiThieu: int
    TuoiToiDa: int
    ThoiHanThe: int
    KhoangCachNamXuatBanToiDa: int
    SoSachMuonToiDa: int
    SoNgayMuonToiDa: int
    MucPhatMoiNgay: int
    TiLeBoiThuong: float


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


class SettingsUpdateResponse(BaseModel):
    """Response payload for `PUT /api/v1/settings`."""

    changed: bool
    message: str
    settings: SettingsValues
