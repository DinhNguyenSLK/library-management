"""Unicode NFC normalization, control-character guards, and ID prefix parsers."""

import re
import unicodedata
from typing import Any

from fastapi import status
from sqlalchemy import func

from app.core.constants import MAX_INTEGER_STR_LEN, Messages
from app.core.errors import AppError

_ALLOWED_WHITESPACE_CONTROLS = frozenset({"\t", "\n", "\r"})
_READER_ID_PATTERN = re.compile(r"^(?:DG)?([0-9]+)$", re.IGNORECASE | re.ASCII)
_COPY_ID_PATTERN = re.compile(r"^(?:CS|MS)?([0-9]+)$", re.IGNORECASE | re.ASCII)

_RAW_VN_CHAR_GROUPS: tuple[tuple[str, str], ...] = (
    ("a", "àáảãạăằắẳẵặâầấẩẫậ"),
    ("e", "èéẻẽẹêềếểễệ"),
    ("i", "ìíỉĩị"),
    ("o", "òóỏõọôồốổỗộơờớởỡợ"),
    ("u", "ùúủũụưừứửữự"),
    ("y", "ỳýỷỹỵ"),
    ("d", "đ"),
)

VN_TRANSLATE_SRC = "".join(
    chars + chars.upper() for _, chars in _RAW_VN_CHAR_GROUPS
)
VN_TRANSLATE_DST = "".join(
    (base * len(chars)) + (base.upper() * len(chars.upper()))
    for base, chars in _RAW_VN_CHAR_GROUPS
)
_VN_TRANS_TABLE = str.maketrans(VN_TRANSLATE_SRC, VN_TRANSLATE_DST)
_VN_ACCENTED_SET = frozenset(VN_TRANSLATE_SRC)


def strip_vietnamese_accents(value: str) -> str:
    """Fold NFC Vietnamese diacritics (including `đ`/`Đ`) into plain ASCII characters."""
    return normalize_nfc(value).translate(_VN_TRANS_TABLE)


def has_vietnamese_accents(value: str) -> bool:
    """Return True if `value` contains any explicit Vietnamese diacritic character."""
    normalized = normalize_nfc(value)
    return any(ch in _VN_ACCENTED_SET for ch in normalized)


def sql_unaccent_lower(column: Any) -> Any:
    """Build a locale-independent PostgreSQL expression folding Vietnamese accents to lowercase."""
    return func.lower(func.translate(column, VN_TRANSLATE_SRC, VN_TRANSLATE_DST))


def contains_disallowed_control_chars(
    value: str,
    *,
    allow_whitespace_controls: bool = False,
) -> bool:
    """Return True if `value` contains NUL, DEL, or disallowed C0 control characters."""
    for ch in value:
        code = ord(ch)
        if code == 0x7F or code < 0x20:
            if allow_whitespace_controls and ch in _ALLOWED_WHITESPACE_CONTROLS:
                continue
            return True
    return False


def reject_control_chars(
    value: str,
    *,
    allow_whitespace_controls: bool = False,
    message: str = Messages.VALIDATION_ERROR,
) -> str:
    """Validate that `value` contains no disallowed control characters, else raise 400."""
    if contains_disallowed_control_chars(
        value,
        allow_whitespace_controls=allow_whitespace_controls,
    ):
        raise AppError(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="INVALID_CHARACTERS",
            message=message,
        )
    return value


def normalize_nfc(value: str) -> str:
    """Normalize a Unicode string to Canonical Composition (NFC)."""
    return unicodedata.normalize("NFC", value)


def normalize_single_line(value: str) -> str:
    """Reject control chars, normalize to NFC, and trim surrounding whitespace."""
    reject_control_chars(value, message=Messages.INVALID_CHARACTERS)
    return normalize_nfc(value).strip()


def normalize_collapsed(value: str) -> str:
    """Reject non-whitespace control chars, normalize to NFC, and collapse whitespace."""
    reject_control_chars(
        value,
        allow_whitespace_controls=True,
        message=Messages.INVALID_CHARACTERS,
    )
    return " ".join(normalize_nfc(value).split())


def _strip_prefixed_id(raw: Any, pattern: re.Pattern[str], label: str) -> int:
    if isinstance(raw, bool):
        raise ValueError("Integer required")
    if isinstance(raw, int):
        return raw
    if isinstance(raw, str):
        if contains_disallowed_control_chars(raw):
            raise ValueError(Messages.INVALID_CHARACTERS)
        cleaned = normalize_nfc(raw).strip()
        match = pattern.match(cleaned)
        if match is not None:
            digits = match.group(1)
            if len(digits) <= MAX_INTEGER_STR_LEN:
                return int(digits)
        raise ValueError(f"Invalid {label} identifier")
    raise ValueError("Integer required")


def strip_reader_id_prefix(raw: Any) -> int:
    """Parse an integer reader ID or prefixed code like `'DG12'` into an `int`."""
    return _strip_prefixed_id(raw, _READER_ID_PATTERN, "reader")


def strip_copy_id_prefix(raw: Any) -> int:
    """Parse an integer copy ID or prefixed code like `'CS12'` / `'MS12'` into an `int`."""
    return _strip_prefixed_id(raw, _COPY_ID_PATTERN, "copy")
