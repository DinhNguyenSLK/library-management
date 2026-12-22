"""Domain service for dynamic regulation parameters (`THAMSO`, MH19, YC11)."""

import math
import re
from decimal import Decimal, InvalidOperation
from typing import Any

from fastapi import status
from sqlalchemy import select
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
from app.core.text_utils import reject_control_chars
from app.models import SystemParameter
from app.schemas.settings import SettingsUpdateRequest, SettingsUpdateResponse, SettingsValues

_INTEGER_PATTERN = re.compile(r"^[+-]?\d+$", re.ASCII)
_ZERO = Decimal("0")
_TWO_DECIMALS = Decimal("0.01")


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
    )


async def get_settings_map(db: AsyncSession) -> dict[ParamKey, Decimal]:
    """Load all 8 live regulation parameter values from PostgreSQL `thamso`."""
    stmt = select(SystemParameter).order_by(SystemParameter.key.asc())
    rows = (await db.scalars(stmt)).all()
    by_key: dict[ParamKey, Decimal] = {}
    for row in rows:
        try:
            key = ParamKey(row.key)
        except ValueError:
            continue
        by_key[key] = Decimal(row.value)

    missing = [key.value for key in DEFAULT_PARAMETERS if key not in by_key]
    if missing:
        raise AppError(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            code="MISSING_SYSTEM_PARAMETERS",
            message=Messages.INTERNAL_SERVER_ERROR,
            details={"missing_keys": missing},
        )
    return by_key


async def get_settings(db: AsyncSession) -> SettingsValues:
    """Return the 8 live regulation parameters as structured response DTO."""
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

    missing = [key.value for key in DEFAULT_PARAMETERS if key not in current_values]
    if missing:
        await db.rollback()
        raise AppError(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            code="MISSING_SYSTEM_PARAMETERS",
            message=Messages.INTERNAL_SERVER_ERROR,
            details={"missing_keys": missing},
        )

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
        row_by_key[key].value = merged_values[key]

    await db.commit()
    return SettingsUpdateResponse(
        changed=True,
        message=Messages.SETTINGS_UPDATE_SUCCESS,
        settings=_rows_to_settings_values(merged_values),
    )
