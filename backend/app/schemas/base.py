"""Reusable strict Pydantic v2 field types for Unicode, date, integer, and ID validation."""

import re
from datetime import date, datetime
from typing import Annotated, Any

from pydantic import BeforeValidator, StrictBool, StrictInt

from app.core.constants import Messages
from app.core.text_utils import (
    contains_disallowed_control_chars,
    normalize_nfc,
    strip_copy_id_prefix,
    strip_reader_id_prefix,
)

_ISO_DATE_PATTERN = re.compile(r"^\d{4}-\d{2}-\d{2}$")
# Upper bound at the Pydantic boundary to block multi-MB DoS payloads while still allowing
# domain services to return HTTP 400 `PASSWORD_TOO_LONG` for passwords > 128 chars.
_MAX_PASSWORD_PAYLOAD_LENGTH = 1024


def _parse_strict_iso_date(value: Any) -> date:
    """Accept only `date` instances (not `datetime`) or strict `YYYY-MM-DD` strings."""
    if isinstance(value, datetime):
        raise ValueError("Date must be in YYYY-MM-DD format without a time component")
    if isinstance(value, date):
        return value
    if isinstance(value, str):
        if contains_disallowed_control_chars(value):
            raise ValueError(Messages.INVALID_CHARACTERS)
        if not _ISO_DATE_PATTERN.match(value):
            raise ValueError("Date must be in YYYY-MM-DD format")
        return date.fromisoformat(value)
    raise ValueError("Date must be a YYYY-MM-DD string")


def _normalize_nfc_no_controls(value: Any) -> str:
    """Reject C0/DEL control characters and normalize Unicode text to NFC (untrimmed)."""
    if not isinstance(value, str):
        raise ValueError("String required")
    if contains_disallowed_control_chars(value, allow_whitespace_controls=False):
        raise ValueError(Messages.INVALID_CHARACTERS)
    return normalize_nfc(value)


def _normalize_nfc_collapsible(value: Any) -> str:
    """Allow whitespace controls (`\\t`, `\\n`, `\\r`), reject other controls, normalize to NFC."""
    if not isinstance(value, str):
        raise ValueError("String required")
    if contains_disallowed_control_chars(value, allow_whitespace_controls=True):
        raise ValueError(Messages.INVALID_CHARACTERS)
    return normalize_nfc(value)


def _validate_raw_password_chars(value: Any) -> str:
    """Keep password byte-exact (no trim, no NFC), rejecting NUL and oversized payloads."""
    if not isinstance(value, str):
        raise ValueError("String required")
    if "\x00" in value:
        raise ValueError(Messages.INVALID_CHARACTERS)
    if len(value) > _MAX_PASSWORD_PAYLOAD_LENGTH:
        raise ValueError(Messages.PASSWORD_TOO_LONG)
    return value


StrictIsoDate = Annotated[date, BeforeValidator(_parse_strict_iso_date)]
StrictJsonInt = StrictInt
StrictJsonBool = StrictBool
NfcText = Annotated[str, BeforeValidator(_normalize_nfc_no_controls)]
NfcCollapsibleText = Annotated[str, BeforeValidator(_normalize_nfc_collapsible)]
RawPasswordText = Annotated[str, BeforeValidator(_validate_raw_password_chars)]
ReaderIdParam = Annotated[int, BeforeValidator(strip_reader_id_prefix)]
CopyIdParam = Annotated[int, BeforeValidator(strip_copy_id_prefix)]
