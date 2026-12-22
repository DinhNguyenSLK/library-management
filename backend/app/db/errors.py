"""PostgreSQL error inspection and safe query helpers."""

from sqlalchemy.exc import DBAPIError

PG_UNIQUE_VIOLATION = "23505"
PG_FOREIGN_KEY_VIOLATION = "23503"
PG_CHECK_VIOLATION = "23514"
PG_NUMERIC_VALUE_OUT_OF_RANGE = "22003"
PG_STRING_DATA_RIGHT_TRUNCATION = "22001"
PG_CHARACTER_NOT_IN_REPERTOIRE = "22021"


def get_pg_error_code(exc: DBAPIError) -> str | None:
    """Extract the 5-character PostgreSQL SQLSTATE code from a `DBAPIError`."""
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


def get_pg_constraint_name(exc: DBAPIError) -> str | None:
    """Extract the PostgreSQL constraint or index name from a `DBAPIError`, if present."""
    orig = exc.orig
    if orig is None:
        return None
    for candidate in (orig, getattr(orig, "__cause__", None)):
        if candidate is None:
            continue
        constraint_name = getattr(candidate, "constraint_name", None)
        if isinstance(constraint_name, str) and constraint_name:
            return constraint_name
        diag = getattr(candidate, "diag", None)
        if diag is not None:
            diag_name = getattr(diag, "constraint_name", None)
            if isinstance(diag_name, str) and diag_name:
                return diag_name
    return None


def escape_like_pattern(value: str) -> str:
    """Escape SQL `LIKE`/`ILIKE` wildcards (`\\`, `%`, `_`) for literal substring matches."""
    return value.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
