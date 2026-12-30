"""Domain service for dynamic regulation parameters (`THAMSO`, MH19, YC11)."""

import math
import re
from decimal import Decimal, InvalidOperation
from typing import Any

from fastapi import status
from sqlalchemy import delete, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.constants import (
    DEFAULT_PARAMETERS,
    MAX_COMPENSATION_RATE,
    MAX_DAILY_FINE_RATE,
    MAX_DECIMAL_STR_LEN,
    MAX_INTEGER_STR_LEN,
    MAX_PG_INT32,
    Messages,
    ParamKey,
)
from app.core.errors import AppError
from app.core.text_utils import normalize_collapsed, reject_control_chars
from app.db.errors import PG_UNIQUE_VIOLATION, get_pg_error_code
from app.models import DamageLevel, SystemParameter
from app.schemas.settings import (
    DamageLevelListResponse,
    DamageLevelResponse,
    DamageLevelUpsertRequest,
    SettingsUpdateRequest,
    SettingsUpdateResponse,
    SettingsValues,
)

_INTEGER_PATTERN = re.compile(r"^[+-]?\d+$", re.ASCII)
_ZERO = Decimal("0")
_ONE = Decimal("1")
_TWO_DECIMALS = Decimal("0.01")
_TOGGLE_KEYS: frozenset[ParamKey] = frozenset(
    {ParamKey.APPLY_LATE_FINE, ParamKey.APPLY_COMPENSATION}
)
_CORE_REQUIRED_KEYS: tuple[ParamKey, ...] = tuple(
    key for key in DEFAULT_PARAMETERS if key not in _TOGGLE_KEYS
)
_MAX_DAMAGE_DESC_LENGTH = 100


def parse_strict_integer(raw: Any, *, error_message: str) -> int:
    """Parse an exact integer value, rejecting booleans, nulls, control chars, and non-integers."""
    if raw is None or isinstance(raw, bool):
        raise AppError(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="INVALID_PARAMETER_VALUE",
            message=error_message,
        )
    if isinstance(raw, int):
        return raw
    if isinstance(raw, float):
        if not math.isfinite(raw) or not raw.is_integer():
            raise AppError(
                status_code=status.HTTP_400_BAD_REQUEST,
                code="INVALID_PARAMETER_VALUE",
                message=error_message,
            )
        return int(raw)
    if isinstance(raw, Decimal):
        try:
            if not raw.is_finite() or raw != raw.to_integral_value():
                raise ValueError
            return int(raw)
        except (InvalidOperation, ValueError, OverflowError) as exc:
            raise AppError(
                status_code=status.HTTP_400_BAD_REQUEST,
                code="INVALID_PARAMETER_VALUE",
                message=error_message,
            ) from exc
    if isinstance(raw, str):
        reject_control_chars(raw, message=Messages.INVALID_CHARACTERS)
        cleaned = raw.strip()
        if len(cleaned) > MAX_INTEGER_STR_LEN or not _INTEGER_PATTERN.match(cleaned):
            raise AppError(
                status_code=status.HTTP_400_BAD_REQUEST,
                code="INVALID_PARAMETER_VALUE",
                message=error_message,
            )
        try:
            return int(cleaned)
        except ValueError as exc:
            raise AppError(
                status_code=status.HTTP_400_BAD_REQUEST,
                code="INVALID_PARAMETER_VALUE",
                message=error_message,
            ) from exc
    raise AppError(
        status_code=status.HTTP_400_BAD_REQUEST,
        code="INVALID_PARAMETER_VALUE",
        message=error_message,
    )


def parse_compensation_rate(raw: Any) -> Decimal:
    """Parse `TiLeBoiThuong` within `[0, 999.99]` with at most 2 decimal places."""
    if raw is None or isinstance(raw, bool):
        raise AppError(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="INVALID_PARAMETER_VALUE",
            message=Messages.SETTINGS_COMPENSATION_INVALID,
        )
    if isinstance(raw, str):
        reject_control_chars(raw, message=Messages.INVALID_CHARACTERS)
    try:
        if isinstance(raw, Decimal):
            dec = raw
        elif isinstance(raw, int):
            dec = Decimal(raw)
        elif isinstance(raw, float):
            if not math.isfinite(raw):
                raise InvalidOperation
            dec = Decimal(str(raw))
        elif isinstance(raw, str):
            cleaned = raw.strip()
            if not cleaned or len(cleaned) > MAX_DECIMAL_STR_LEN:
                raise InvalidOperation
            dec = Decimal(cleaned)
        else:
            raise InvalidOperation
    except (InvalidOperation, ValueError) as exc:
        raise AppError(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="INVALID_PARAMETER_VALUE",
            message=Messages.SETTINGS_COMPENSATION_INVALID,
        ) from exc

    if not dec.is_finite():
        raise AppError(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="INVALID_PARAMETER_VALUE",
            message=Messages.SETTINGS_COMPENSATION_INVALID,
        )

    if dec < _ZERO or dec > MAX_COMPENSATION_RATE:
        raise AppError(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="INVALID_PARAMETER_VALUE",
            message=Messages.SETTINGS_COMPENSATION_INVALID,
        )

    try:
        normalized = dec.normalize()
    except (InvalidOperation, ValueError) as exc:
        raise AppError(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="INVALID_PARAMETER_VALUE",
            message=Messages.SETTINGS_COMPENSATION_INVALID,
        ) from exc

    exponent = normalized.as_tuple().exponent
    if isinstance(exponent, int) and exponent < -2:
        raise AppError(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="INVALID_PARAMETER_VALUE",
            message=Messages.SETTINGS_COMPENSATION_INVALID,
        )

    result = dec.quantize(_TWO_DECIMALS)
    return Decimal("0.00") if result == _ZERO else result


def parse_toggle_flag(raw: Any) -> Decimal:
    """Parse boolean policy toggle (`ApDungPhatTraTre` / `ApDungBoiThuong`) into `0` or `1`."""
    if isinstance(raw, bool):
        return _ONE if raw else _ZERO
    if isinstance(raw, int) and raw in (0, 1):
        return Decimal(raw)
    if isinstance(raw, Decimal) and raw in (_ZERO, _ONE):
        return _ONE if raw == _ONE else _ZERO
    raise AppError(
        status_code=status.HTTP_400_BAD_REQUEST,
        code="INVALID_PARAMETER_VALUE",
        message=Messages.SETTINGS_TOGGLE_INVALID,
    )


def validate_merged_settings(values: dict[ParamKey, Decimal]) -> None:
    """Validate all 8 regulation constraints from Table 2.16, Table 4.18, and Table 5.38."""
    min_age = parse_strict_integer(
        values[ParamKey.MIN_AGE], error_message=Messages.SETTINGS_MIN_AGE_INVALID
    )
    max_age = parse_strict_integer(
        values[ParamKey.MAX_AGE], error_message=Messages.SETTINGS_MAX_AGE_INVALID
    )
    card_months = parse_strict_integer(
        values[ParamKey.CARD_VALIDITY_MONTHS],
        error_message=Messages.SETTINGS_CARD_MONTHS_INVALID,
    )
    publish_gap = parse_strict_integer(
        values[ParamKey.MAX_PUBLISH_YEAR_GAP],
        error_message=Messages.SETTINGS_PUBLISH_GAP_INVALID,
    )
    max_books = parse_strict_integer(
        values[ParamKey.MAX_BORROW_BOOKS], error_message=Messages.SETTINGS_MAX_BOOKS_INVALID
    )
    max_days = parse_strict_integer(
        values[ParamKey.MAX_BORROW_DAYS], error_message=Messages.SETTINGS_MAX_DAYS_INVALID
    )
    daily_fine = parse_strict_integer(
        values[ParamKey.DAILY_FINE_RATE], error_message=Messages.SETTINGS_DAILY_FINE_INVALID
    )
    parse_compensation_rate(values[ParamKey.COMPENSATION_RATE])
    if ParamKey.APPLY_LATE_FINE in values:
        parse_toggle_flag(values[ParamKey.APPLY_LATE_FINE])
    if ParamKey.APPLY_COMPENSATION in values:
        parse_toggle_flag(values[ParamKey.APPLY_COMPENSATION])

    if min_age < 0 or min_age > MAX_PG_INT32:
        raise AppError(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="INVALID_PARAMETER_VALUE",
            message=Messages.SETTINGS_MIN_AGE_INVALID,
        )
    if max_age <= 0 or max_age > MAX_PG_INT32:
        raise AppError(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="INVALID_PARAMETER_VALUE",
            message=Messages.SETTINGS_MAX_AGE_INVALID,
        )
    if min_age >= max_age:
        raise AppError(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="INVALID_PARAMETER_VALUE",
            message=Messages.SETTINGS_MIN_AGE_INVALID,
        )
    if card_months <= 0 or card_months > MAX_PG_INT32:
        raise AppError(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="INVALID_PARAMETER_VALUE",
            message=Messages.SETTINGS_CARD_MONTHS_INVALID,
        )
    if publish_gap < 0 or publish_gap > MAX_PG_INT32:
        raise AppError(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="INVALID_PARAMETER_VALUE",
            message=Messages.SETTINGS_PUBLISH_GAP_INVALID,
        )
    if max_books <= 0 or max_books > MAX_PG_INT32:
        raise AppError(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="INVALID_PARAMETER_VALUE",
            message=Messages.SETTINGS_MAX_BOOKS_INVALID,
        )
    if max_days <= 0 or max_days > MAX_PG_INT32:
        raise AppError(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="INVALID_PARAMETER_VALUE",
            message=Messages.SETTINGS_MAX_DAYS_INVALID,
        )
    if daily_fine < 0 or daily_fine > MAX_DAILY_FINE_RATE:
        raise AppError(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="INVALID_PARAMETER_VALUE",
            message=Messages.SETTINGS_DAILY_FINE_INVALID,
        )


_INT_FIELD_ERRORS: dict[ParamKey, str] = {
    ParamKey.MIN_AGE: Messages.SETTINGS_MIN_AGE_INVALID,
    ParamKey.MAX_AGE: Messages.SETTINGS_MAX_AGE_INVALID,
    ParamKey.CARD_VALIDITY_MONTHS: Messages.SETTINGS_CARD_MONTHS_INVALID,
    ParamKey.MAX_PUBLISH_YEAR_GAP: Messages.SETTINGS_PUBLISH_GAP_INVALID,
    ParamKey.MAX_BORROW_BOOKS: Messages.SETTINGS_MAX_BOOKS_INVALID,
    ParamKey.MAX_BORROW_DAYS: Messages.SETTINGS_MAX_DAYS_INVALID,
    ParamKey.DAILY_FINE_RATE: Messages.SETTINGS_DAILY_FINE_INVALID,
}


def _rows_to_settings_values(rows_by_key: dict[ParamKey, Decimal]) -> SettingsValues:
    return SettingsValues(
        TuoiToiThieu=int(rows_by_key[ParamKey.MIN_AGE]),
        TuoiToiDa=int(rows_by_key[ParamKey.MAX_AGE]),
        ThoiHanThe=int(rows_by_key[ParamKey.CARD_VALIDITY_MONTHS]),
        KhoangCachNamXuatBanToiDa=int(rows_by_key[ParamKey.MAX_PUBLISH_YEAR_GAP]),
        SoSachMuonToiDa=int(rows_by_key[ParamKey.MAX_BORROW_BOOKS]),
        SoNgayMuonToiDa=int(rows_by_key[ParamKey.MAX_BORROW_DAYS]),
        MucPhatMoiNgay=int(rows_by_key[ParamKey.DAILY_FINE_RATE]),
        TiLeBoiThuong=float(rows_by_key[ParamKey.COMPENSATION_RATE].quantize(_TWO_DECIMALS)),
        ApDungPhatTraTre=rows_by_key.get(ParamKey.APPLY_LATE_FINE, _ONE) != _ZERO,
        ApDungBoiThuong=rows_by_key.get(ParamKey.APPLY_COMPENSATION, _ONE) != _ZERO,
    )


async def get_settings_map(db: AsyncSession) -> dict[ParamKey, Decimal]:
    """Load live regulation parameter values and policy toggles from PostgreSQL `thamso`."""
    stmt = select(SystemParameter).order_by(SystemParameter.key.asc())
    rows = (await db.scalars(stmt)).all()
    by_key: dict[ParamKey, Decimal] = {}
    for row in rows:
        try:
            key = ParamKey(row.key)
        except ValueError:
            continue
        by_key[key] = Decimal(row.value)

    missing = [key.value for key in _CORE_REQUIRED_KEYS if key not in by_key]
    if missing:
        raise AppError(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            code="MISSING_SYSTEM_PARAMETERS",
            message=Messages.INTERNAL_SERVER_ERROR,
            details={"missing_keys": missing},
        )
    for toggle_key in _TOGGLE_KEYS:
        by_key.setdefault(toggle_key, DEFAULT_PARAMETERS[toggle_key])
    return by_key


async def get_settings(db: AsyncSession) -> SettingsValues:
    """Return all live regulation parameters and toggles as structured response DTO."""
    by_key = await get_settings_map(db)
    return _rows_to_settings_values(by_key)


async def update_settings(
    db: AsyncSession,
    payload: SettingsUpdateRequest,
) -> SettingsUpdateResponse:
    """Validate and atomically update modified `thamso.giatri` rows in one transaction."""
    provided_fields = payload.model_fields_set

    # Parse all submitted fields before locking rows.
    parsed_updates: dict[ParamKey, Decimal] = {}
    for field_name in provided_fields:
        key = ParamKey(field_name)
        raw_val = getattr(payload, field_name)
        if key == ParamKey.COMPENSATION_RATE:
            parsed_updates[key] = parse_compensation_rate(raw_val)
        elif key in _TOGGLE_KEYS:
            parsed_updates[key] = parse_toggle_flag(raw_val)
        else:
            parsed_int = parse_strict_integer(raw_val, error_message=_INT_FIELD_ERRORS[key])
            parsed_updates[key] = Decimal(parsed_int)

    stmt = select(SystemParameter).order_by(SystemParameter.key.asc()).with_for_update()
    rows = (await db.scalars(stmt)).all()
    row_by_key: dict[ParamKey, SystemParameter] = {}
    current_values: dict[ParamKey, Decimal] = {}

    for row in rows:
        try:
            key = ParamKey(row.key)
        except ValueError:
            continue
        row_by_key[key] = row
        current_values[key] = Decimal(row.value)

    missing = [key.value for key in _CORE_REQUIRED_KEYS if key not in current_values]
    if missing:
        await db.rollback()
        raise AppError(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            code="MISSING_SYSTEM_PARAMETERS",
            message=Messages.INTERNAL_SERVER_ERROR,
            details={"missing_keys": missing},
        )
    for toggle_key in _TOGGLE_KEYS:
        current_values.setdefault(toggle_key, DEFAULT_PARAMETERS[toggle_key])

    merged_values = dict(current_values)
    merged_values.update(parsed_updates)

    try:
        validate_merged_settings(merged_values)
    except AppError:
        await db.rollback()
        raise

    changed_keys = [
        key
        for key in ParamKey
        if merged_values[key].quantize(_TWO_DECIMALS)
        != current_values[key].quantize(_TWO_DECIMALS)
    ]

    if not changed_keys:
        await db.rollback()
        return SettingsUpdateResponse(
            changed=False,
            message=Messages.SETTINGS_NO_CHANGE,
            settings=_rows_to_settings_values(current_values),
        )

    for key in changed_keys:
        if key in row_by_key:
            row_by_key[key].value = merged_values[key]
        else:
            db.add(SystemParameter(key=key.value, value=merged_values[key]))

    await db.commit()
    return SettingsUpdateResponse(
        changed=True,
        message=Messages.SETTINGS_UPDATE_SUCCESS,
        settings=_rows_to_settings_values(merged_values),
    )


# --- Configurable Damage Tiers (`MUCHUHONG`, MH19 & MH14/MH15) ---


def _to_damage_level_response(level: DamageLevel) -> DamageLevelResponse:
    return DamageLevelResponse(
        id=int(level.id),
        damage_rate=int(level.damage_rate),
        compensation_rate=float(Decimal(level.compensation_rate).quantize(_TWO_DECIMALS)),
        retires_book=bool(level.retires_book),
        description=level.description,
    )


def _validate_damage_level_payload(
    payload: DamageLevelUpsertRequest,
) -> tuple[int, Decimal, bool, str]:
    if payload.damage_rate < 1 or payload.damage_rate > 100:
        raise AppError(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="INVALID_DAMAGE_RATE",
            message=Messages.DAMAGE_LEVEL_RATE_INVALID,
        )
    comp_rate = parse_compensation_rate(payload.compensation_rate)
    desc = normalize_collapsed(payload.description)
    if len(desc) > _MAX_DAMAGE_DESC_LENGTH:
        raise AppError(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="INVALID_DAMAGE_DESCRIPTION",
            message=Messages.DAMAGE_LEVEL_DESC_INVALID,
        )
    return int(payload.damage_rate), comp_rate, bool(payload.retires_book), desc


async def list_damage_levels(db: AsyncSession) -> DamageLevelListResponse:
    """List all configured damage percentage -> compensation tiers ordered by `damage_rate ASC`."""
    rows = (
        await db.scalars(select(DamageLevel).order_by(DamageLevel.damage_rate.asc()))
    ).all()
    return DamageLevelListResponse(items=[_to_damage_level_response(row) for row in rows])


async def create_damage_level(
    db: AsyncSession,
    payload: DamageLevelUpsertRequest,
) -> DamageLevelResponse:
    """Insert a new damage percentage -> compensation rate tier (MH19, YC11)."""
    damage_rate, comp_rate, retires_book, desc = _validate_damage_level_payload(payload)

    existing = await db.scalar(
        select(DamageLevel.id).where(DamageLevel.damage_rate == damage_rate)
    )
    if existing is not None:
        raise AppError(
            status_code=status.HTTP_409_CONFLICT,
            code="DUPLICATE_DAMAGE_RATE",
            message=Messages.DAMAGE_LEVEL_DUPLICATE,
            details={"damage_rate": damage_rate},
        )

    level = DamageLevel(
        damage_rate=damage_rate,
        compensation_rate=comp_rate,
        retires_book=retires_book,
        description=desc,
    )
    db.add(level)
    try:
        await db.commit()
    except IntegrityError as exc:
        await db.rollback()
        if get_pg_error_code(exc) == PG_UNIQUE_VIOLATION:
            raise AppError(
                status_code=status.HTTP_409_CONFLICT,
                code="DUPLICATE_DAMAGE_RATE",
                message=Messages.DAMAGE_LEVEL_DUPLICATE,
                details={"damage_rate": damage_rate},
            ) from exc
        raise
    await db.refresh(level)
    return _to_damage_level_response(level)


async def update_damage_level(
    db: AsyncSession,
    level_id: int,
    payload: DamageLevelUpsertRequest,
) -> DamageLevelResponse:
    """Update an existing damage tier while preserving historical `PHIEUXULY` snapshots."""
    if level_id < 1 or level_id > MAX_PG_INT32:
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="NOT_FOUND",
            message=Messages.DAMAGE_LEVEL_NOT_FOUND,
        )
    damage_rate, comp_rate, retires_book, desc = _validate_damage_level_payload(payload)

    level = await db.scalar(
        select(DamageLevel).where(DamageLevel.id == level_id).with_for_update()
    )
    if level is None:
        await db.rollback()
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="NOT_FOUND",
            message=Messages.DAMAGE_LEVEL_NOT_FOUND,
        )

    duplicate = await db.scalar(
        select(DamageLevel.id).where(
            DamageLevel.damage_rate == damage_rate,
            DamageLevel.id != level_id,
        )
    )
    if duplicate is not None:
        await db.rollback()
        raise AppError(
            status_code=status.HTTP_409_CONFLICT,
            code="DUPLICATE_DAMAGE_RATE",
            message=Messages.DAMAGE_LEVEL_DUPLICATE,
            details={"damage_rate": damage_rate},
        )

    level.damage_rate = damage_rate
    level.compensation_rate = comp_rate
    level.retires_book = retires_book
    level.description = desc
    try:
        await db.commit()
    except IntegrityError as exc:
        await db.rollback()
        if get_pg_error_code(exc) == PG_UNIQUE_VIOLATION:
            raise AppError(
                status_code=status.HTTP_409_CONFLICT,
                code="DUPLICATE_DAMAGE_RATE",
                message=Messages.DAMAGE_LEVEL_DUPLICATE,
                details={"damage_rate": damage_rate},
            ) from exc
        raise
    await db.refresh(level)
    return _to_damage_level_response(level)


async def delete_damage_level(db: AsyncSession, level_id: int) -> str:
    """Delete a configured damage tier without affecting persisted historical BM9 records."""
    if level_id < 1 or level_id > MAX_PG_INT32:
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="NOT_FOUND",
            message=Messages.DAMAGE_LEVEL_NOT_FOUND,
        )
    level = await db.scalar(
        select(DamageLevel).where(DamageLevel.id == level_id).with_for_update()
    )
    if level is None:
        await db.rollback()
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="NOT_FOUND",
            message=Messages.DAMAGE_LEVEL_NOT_FOUND,
        )
    await db.execute(delete(DamageLevel).where(DamageLevel.id == level_id))
    await db.commit()
    return Messages.DAMAGE_LEVEL_DELETE_SUCCESS
