"""Domain service for master catalogs (`LOAIDOCGIA`, `THELOAI`, `TACGIA`, MH20–MH28)."""

from dataclasses import dataclass
from typing import Any

from fastapi import status
from sqlalchemy import and_, delete, func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.constants import (
    MAX_AUTHOR_NAME_LENGTH,
    MAX_CATALOG_SHORT_NAME_LENGTH,
    MAX_PG_INT32,
    Messages,
)
from app.core.errors import AppError
from app.core.text_utils import (
    has_vietnamese_accents,
    normalize_collapsed,
    sql_unaccent_lower,
    strip_vietnamese_accents,
)
from app.db.errors import (
    PG_FOREIGN_KEY_VIOLATION,
    PG_UNIQUE_VIOLATION,
    escape_like_pattern,
    get_pg_error_code,
)
from app.models import Author, BookTitle, BookTitleAuthor, Genre, Reader, ReaderType
from app.schemas.catalogs import CatalogItemDetailResponse, CatalogItemResponse


@dataclass(frozen=True, slots=True)
class CatalogSpec:
    """Declarative specification mapping a master catalog table to its FK rules and copy."""

    model: type[ReaderType] | type[Genre] | type[Author]
    max_length: int
    ref_column: Any
    not_found_message: str
    gone_message: str
    name_invalid_message: str
    duplicate_message: str
    delete_restricted_message: str
    delete_success_message: str


READER_TYPE_SPEC = CatalogSpec(
    model=ReaderType,
    max_length=MAX_CATALOG_SHORT_NAME_LENGTH,
    ref_column=Reader.reader_type_id,
    not_found_message=Messages.READER_TYPE_NOT_FOUND,
    gone_message=Messages.READER_TYPE_GONE,
    name_invalid_message=Messages.READER_TYPE_NAME_INVALID,
    duplicate_message=Messages.READER_TYPE_DUPLICATE,
    delete_restricted_message=Messages.READER_TYPE_DELETE_RESTRICTED,
    delete_success_message=Messages.READER_TYPE_DELETE_SUCCESS,
)

GENRE_SPEC = CatalogSpec(
    model=Genre,
    max_length=MAX_CATALOG_SHORT_NAME_LENGTH,
    ref_column=BookTitle.genre_id,
    not_found_message=Messages.GENRE_NOT_FOUND,
    gone_message=Messages.GENRE_GONE,
    name_invalid_message=Messages.GENRE_NAME_INVALID,
    duplicate_message=Messages.GENRE_DUPLICATE,
    delete_restricted_message=Messages.GENRE_DELETE_RESTRICTED,
    delete_success_message=Messages.GENRE_DELETE_SUCCESS,
)

AUTHOR_SPEC = CatalogSpec(
    model=Author,
    max_length=MAX_AUTHOR_NAME_LENGTH,
    ref_column=BookTitleAuthor.author_id,
    not_found_message=Messages.AUTHOR_NOT_FOUND,
    gone_message=Messages.AUTHOR_GONE,
    name_invalid_message=Messages.AUTHOR_NAME_INVALID,
    duplicate_message=Messages.AUTHOR_DUPLICATE,
    delete_restricted_message=Messages.AUTHOR_DELETE_RESTRICTED,
    delete_success_message=Messages.AUTHOR_DELETE_SUCCESS,
)


def _normalize_catalog_name(raw_name: str, spec: CatalogSpec) -> str:
    normalized = normalize_collapsed(raw_name)
    if not normalized or len(normalized) > spec.max_length:
        raise AppError(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="INVALID_CATALOG_NAME",
            message=spec.name_invalid_message,
        )
    return normalized


def _validate_positive_int32(item_id: int, not_found_message: str) -> None:
    if item_id < 1 or item_id > MAX_PG_INT32:
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="NOT_FOUND",
            message=not_found_message,
        )


async def list_catalog_items(
    db: AsyncSession,
    spec: CatalogSpec,
    *,
    q: str | None = None,
) -> list[CatalogItemResponse]:
    """List catalog items ordered by primary key ascending, optionally filtered by substring."""
    stmt = select(spec.model).order_by(spec.model.id.asc())
    if q is not None:
        normalized_q = normalize_collapsed(q)
        if normalized_q:
            clauses = []
            for tok in normalized_q.split():
                if has_vietnamese_accents(tok):
                    escaped = escape_like_pattern(tok)
                    clauses.append(spec.model.name.ilike(f"%{escaped}%", escape="\\"))
                else:
                    folded = escape_like_pattern(strip_vietnamese_accents(tok).lower())
                    clauses.append(
                        sql_unaccent_lower(spec.model.name).like(f"%{folded}%", escape="\\")
                    )
            if clauses:
                stmt = stmt.where(and_(*clauses) if len(clauses) > 1 else clauses[0])
    rows = (await db.scalars(stmt)).all()
    return [CatalogItemResponse(id=row.id, name=row.name) for row in rows]


async def get_catalog_item_detail(
    db: AsyncSession,
    spec: CatalogSpec,
    item_id: int,
) -> CatalogItemDetailResponse:
    """Return one catalog item alongside its live referencing row count."""
    _validate_positive_int32(item_id, spec.not_found_message)
    row = await db.get(spec.model, item_id)
    if row is None:
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="NOT_FOUND",
            message=spec.not_found_message,
        )
    ref_count = (
        await db.scalar(select(func.count()).where(spec.ref_column == item_id)) or 0
    )
    return CatalogItemDetailResponse(id=row.id, name=row.name, reference_count=int(ref_count))


async def create_catalog_item(
    db: AsyncSession,
    spec: CatalogSpec,
    raw_name: str,
) -> CatalogItemResponse:
    """Trim, check case-insensitive uniqueness, and insert a new master catalog entry."""
    name = _normalize_catalog_name(raw_name, spec)

    duplicate = await db.scalar(
        select(spec.model.id).where(func.lower(spec.model.name) == name.lower())
    )
    if duplicate is not None:
        raise AppError(
            status_code=status.HTTP_409_CONFLICT,
            code="DUPLICATE_CATALOG_NAME",
            message=spec.duplicate_message,
        )

    item = spec.model(name=name)
    db.add(item)
    try:
        await db.commit()
    except IntegrityError as exc:
        await db.rollback()
        if get_pg_error_code(exc) == PG_UNIQUE_VIOLATION:
            raise AppError(
                status_code=status.HTTP_409_CONFLICT,
                code="DUPLICATE_CATALOG_NAME",
                message=spec.duplicate_message,
            ) from exc
        raise
    await db.refresh(item)
    return CatalogItemResponse(id=item.id, name=item.name)


async def update_catalog_item(
    db: AsyncSession,
    spec: CatalogSpec,
    item_id: int,
    raw_name: str,
) -> CatalogItemResponse:
    """Rename an existing catalog entry with case-insensitive uniqueness protection."""
    _validate_positive_int32(item_id, spec.gone_message)
    name = _normalize_catalog_name(raw_name, spec)

    stmt = select(spec.model).where(spec.model.id == item_id).with_for_update()
    item = await db.scalar(stmt)
    if item is None:
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="NOT_FOUND",
            message=spec.gone_message,
        )

    duplicate = await db.scalar(
        select(spec.model.id).where(
            func.lower(spec.model.name) == name.lower(),
            spec.model.id != item_id,
        )
    )
    if duplicate is not None:
        await db.rollback()
        raise AppError(
            status_code=status.HTTP_409_CONFLICT,
            code="DUPLICATE_CATALOG_NAME",
            message=spec.duplicate_message,
        )

    item.name = name
    try:
        await db.commit()
    except IntegrityError as exc:
        await db.rollback()
        if get_pg_error_code(exc) == PG_UNIQUE_VIOLATION:
            raise AppError(
                status_code=status.HTTP_409_CONFLICT,
                code="DUPLICATE_CATALOG_NAME",
                message=spec.duplicate_message,
            ) from exc
        raise
    await db.refresh(item)
    return CatalogItemResponse(id=item.id, name=item.name)


async def delete_catalog_item(
    db: AsyncSession,
    spec: CatalogSpec,
    item_id: int,
) -> str:
    """Hard-delete a catalog entry relying on PostgreSQL `ON DELETE RESTRICT`."""
    _validate_positive_int32(item_id, spec.gone_message)

    stmt = select(spec.model).where(spec.model.id == item_id).with_for_update()
    item = await db.scalar(stmt)
    if item is None:
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="NOT_FOUND",
            message=spec.gone_message,
        )

    try:
        await db.execute(delete(spec.model).where(spec.model.id == item_id))
        await db.commit()
    except IntegrityError as exc:
        await db.rollback()
        if get_pg_error_code(exc) == PG_FOREIGN_KEY_VIOLATION:
            ref_count = (
                await db.scalar(select(func.count()).where(spec.ref_column == item_id)) or 0
            )
            raise AppError(
                status_code=status.HTTP_409_CONFLICT,
                code="CATALOG_IN_USE",
                message=spec.delete_restricted_message,
                details={"reference_count": int(ref_count)},
            ) from exc
        raise

    return spec.delete_success_message
