"""PostgreSQL error inspection and safe query helpers."""

from sqlalchemy.exc import IntegrityError

PG_UNIQUE_VIOLATION = "23505"
PG_FOREIGN_KEY_VIOLATION = "23503"


def get_pg_error_code(exc: IntegrityError) -> str | None:
    """Extract the 5-character PostgreSQL SQLSTATE code from an `IntegrityError`."""
    orig = exc.orig
    if orig is None:
        return None
    for candidate in (orig, getattr(orig, "__cause__", None)):
        if candidate is None:
            continue
        code = getattr(candidate, "sqlstate", None) or getattr(candidate, "pgcode", None)
        if isinstance(code, str):
            return code
    return None


def escape_like_pattern(value: str) -> str:
    """Escape SQL `LIKE`/`ILIKE` wildcards (`\\`, `%`, `_`) for literal substring matches."""
    return value.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
