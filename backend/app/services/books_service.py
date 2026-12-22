"""Domain service for Book Management & Stock Retirement (YC4, YC5, YC9-Stock, MH09–MH12)."""

from collections import defaultdict
from dataclasses import dataclass
from datetime import date
from decimal import Decimal

from fastapi import status
from sqlalchemy import exists, func, insert, or_, select, text, update
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.constants import (
    BOOK_COPY_INSERT_BATCH_SIZE,
    MAX_BOOK_PRICE,
    MAX_BOOK_TITLE_LENGTH,
    MAX_PG_INT32,
    MAX_PUBLISHER_LENGTH,
    BookCopyStatus,
    Messages,
    ParamKey,
)
from app.core.errors import AppError
from app.core.text_utils import normalize_collapsed
from app.core.timezone import get_today
from app.db.errors import (
    PG_FOREIGN_KEY_VIOLATION,
    escape_like_pattern,
    get_pg_constraint_name,
    get_pg_error_code,
)
from app.models import (
    Author,
    BookCopy,
    BookEdition,
    BookReceiptDetail,
    BookReceiptSlip,
    BookTitle,
    BookTitleAuthor,
    BorrowDetail,
    Genre,
    ReturnSlip,
)
from app.schemas.books import (
    AuthorRefResponse,
    BookCopyDetailResponse,
    BookCopyListResponse,
    BookCopyRetireResponse,
    BookCopySummaryResponse,
    BookReceiptCreateRequest,
    BookReceiptItemResponse,
    BookReceiptResponse,
    BookTitleCreateRequest,
    BookTitleListResponse,
    BookTitleResponse,
)
from app.services.settings_service import get_settings_map


@dataclass(frozen=True)
class _NormalizedReceiptLine:
    line_number: int
    book_title_id: int
    publisher: str
    publish_year: int
    price: int
    quantity: int


def normalize_collapsed_whitespace(raw: str) -> str:
    """Reject non-whitespace control chars, normalize to NFC, and collapse whitespace."""
    return normalize_collapsed(raw)


def validate_publish_year_rule(
    *,
    publish_year: int,
    receipt_year: int,
    max_publish_year_gap: int,
    line_number: int | None = None,
) -> None:
    """Enforce "QĐ4" and Formula (2.3): `0 < NamXuatBan <= Year(NgayNhap)` and gap bound."""
    prefix = f"Dòng {line_number}: " if line_number is not None else ""
    if publish_year < 1 or publish_year > MAX_PG_INT32:
        raise AppError(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="INVALID_PUBLISH_YEAR",
            message=f"{prefix}{Messages.BOOK_RECEIPT_PUBLISH_YEAR_INVALID}",
        )
    if publish_year > receipt_year:
        raise AppError(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="PUBLISH_YEAR_AFTER_RECEIPT",
            message=(
                f"{prefix}Năm xuất bản ({publish_year}) không được lớn hơn "
                f"năm nhập ({receipt_year})"
            ),
            details={"publish_year": publish_year, "receipt_year": receipt_year},
        )
    gap = receipt_year - publish_year
    if gap > max_publish_year_gap:
        raise AppError(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="PUBLISH_YEAR_GAP_EXCEEDED",
            message=(
                f"{prefix}Chỉ nhận sách xuất bản trong vòng {max_publish_year_gap} năm "
                f"tính đến năm nhập {receipt_year} "
                f"(năm xuất bản {publish_year} cách {gap} năm)"
            ),
            details={
                "publish_year": publish_year,
                "receipt_year": receipt_year,
                "gap": gap,
                "max_publish_year_gap": max_publish_year_gap,
            },
        )


def _validate_positive_int32(value: int, not_found_message: str) -> None:
    if value < 1 or value > MAX_PG_INT32:
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="NOT_FOUND",
            message=not_found_message,
        )


async def _load_authors_by_title_ids(
    db: AsyncSession,
    title_ids: set[int],
) -> dict[int, list[AuthorRefResponse]]:
    """Batch-load authors grouped by `madausach` in deterministic `matacgia ASC` order."""
    if not title_ids:
        return {}
    stmt = (
        select(BookTitleAuthor.book_title_id, Author.id, Author.name)
        .join(Author, BookTitleAuthor.author_id == Author.id)
        .where(BookTitleAuthor.book_title_id.in_(title_ids))
        .order_by(BookTitleAuthor.book_title_id.asc(), Author.id.asc())
    )
    rows = (await db.execute(stmt)).all()
    grouped: dict[int, list[AuthorRefResponse]] = defaultdict(list)
    for title_id, author_id, author_name in rows:
        grouped[title_id].append(AuthorRefResponse(id=author_id, name=author_name))
    return grouped


async def search_book_copies(
    db: AsyncSession,
    *,
    copy_id: int | None = None,
    title: str | None = None,
    genre_id: int | None = None,
    author_id: int | None = None,
    copy_status: BookCopyStatus | None = None,
) -> BookCopyListResponse:
    """Search physical book copies with 5 AND filters for MH09 / Form BM5 (YC5).

    Filters `author_id` via `EXISTS` on `cttacgia` so multi-author titles never produce
    duplicate rows and still display all co-authors in the result set.
    """
    stmt = (
        select(
            BookCopy.id,
            BookCopy.status,
            BookTitle.id,
            BookTitle.title,
            Genre.name,
        )
        .join(BookEdition, BookCopy.edition_id == BookEdition.id)
        .join(BookTitle, BookEdition.book_title_id == BookTitle.id)
        .join(Genre, BookTitle.genre_id == Genre.id)
        .order_by(BookCopy.id.asc())
    )

    if copy_id is not None:
        stmt = stmt.where(BookCopy.id == copy_id)
    if title is not None:
        trimmed = normalize_collapsed_whitespace(title)
        if trimmed:
            escaped = escape_like_pattern(trimmed)
            stmt = stmt.where(BookTitle.title.ilike(f"%{escaped}%", escape="\\"))
    if genre_id is not None:
        stmt = stmt.where(BookTitle.genre_id == genre_id)
    if author_id is not None:
        author_exists = exists(
            select(1).where(
                BookTitleAuthor.book_title_id == BookTitle.id,
                BookTitleAuthor.author_id == author_id,
            )
        )
        stmt = stmt.where(author_exists)
    if copy_status is not None:
        stmt = stmt.where(BookCopy.status == copy_status.value)

    rows = (await db.execute(stmt)).all()
    title_ids = {row[2] for row in rows}
    authors_by_title = await _load_authors_by_title_ids(db, title_ids)

    items = [
        BookCopySummaryResponse(
            copy_id=row_copy_id,
            title=row_title,
            genre_name=row_genre_name,
            authors=[author.name for author in authors_by_title.get(row_title_id, [])],
            status=row_status,
        )
        for row_copy_id, row_status, row_title_id, row_title, row_genre_name in rows
    ]
    return BookCopyListResponse(items=items, total=len(items))


async def get_book_copy_detail(db: AsyncSession, copy_id: int) -> BookCopyDetailResponse:
    """Fetch complete copy, edition, intake date, and latest return date (MH10 / MH13)."""
    _validate_positive_int32(copy_id, Messages.BOOK_COPY_NOT_FOUND)

    stmt = (
        select(
            BookCopy.id,
            BookCopy.status,
            BookEdition.id,
            BookEdition.publisher,
            BookEdition.publish_year,
            BookEdition.price,
            BookTitle.id,
            BookTitle.title,
            Genre.name,
            BookReceiptSlip.receipt_date,
        )
        .join(BookEdition, BookCopy.edition_id == BookEdition.id)
        .join(BookTitle, BookEdition.book_title_id == BookTitle.id)
        .join(Genre, BookTitle.genre_id == Genre.id)
        .join(BookReceiptSlip, BookCopy.receipt_id == BookReceiptSlip.id)
        .where(BookCopy.id == copy_id)
    )
    row = (await db.execute(stmt)).first()
    if row is None:
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="NOT_FOUND",
            message=Messages.BOOK_COPY_NOT_FOUND,
        )

    (
        row_copy_id,
        row_status,
        edition_id,
        publisher,
        publish_year,
        price,
        title_id,
        title,
        genre_name,
        receipt_date,
    ) = row

    authors_by_title = await _load_authors_by_title_ids(db, {title_id})
    last_return_date: date | None = await db.scalar(
        select(func.max(ReturnSlip.return_date))
        .select_from(BorrowDetail)
        .join(ReturnSlip, BorrowDetail.return_slip_id == ReturnSlip.id)
        .where(BorrowDetail.copy_id == copy_id)
    )

    return BookCopyDetailResponse(
        copy_id=row_copy_id,
        edition_id=edition_id,
        title_id=title_id,
        title=title,
        genre_name=genre_name,
        authors=[author.name for author in authors_by_title.get(title_id, [])],
        publisher=publisher,
        publish_year=publish_year,
        price=int(price),
        receipt_date=receipt_date,
        last_return_date=last_return_date,
        status=row_status,
    )


async def retire_book_copy_in_stock(
    db: AsyncSession,
    copy_id: int,
) -> BookCopyRetireResponse:
    """Conditionally retire a damaged book copy in stock without creating `phieuxuly` (MH10).

    Follows Section 4.1.9 & Table 5.21 (#2): only transitions `cuonsach.tinhtrang` from
    `"Có thể mượn"` to `"Ngừng lưu hành"`. Never inserts into `phieuxuly`.
    """
    _validate_positive_int32(copy_id, Messages.BOOK_COPY_GONE)

    result = await db.execute(
        update(BookCopy)
        .where(
            BookCopy.id == copy_id,
            BookCopy.status == BookCopyStatus.AVAILABLE.value,
        )
        .values(status=BookCopyStatus.RETIRED.value)
    )

    if result.rowcount == 1:
        await db.commit()
        return BookCopyRetireResponse(
            copy_id=copy_id,
            status=BookCopyStatus.RETIRED.value,
            message=Messages.BOOK_COPY_RETIRE_SUCCESS,
        )

    await db.rollback()
    existing = await db.get(BookCopy, copy_id)
    if existing is None:
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="NOT_FOUND",
            message=Messages.BOOK_COPY_GONE,
        )

    conflict_message = (
        Messages.BOOK_COPY_RETIRE_BORROWED
        if existing.status == BookCopyStatus.BORROWED.value
        else Messages.BOOK_COPY_RETIRE_ALREADY
    )
    raise AppError(
        status_code=status.HTTP_409_CONFLICT,
        code="BOOK_COPY_NOT_AVAILABLE",
        message=conflict_message,
        details={"status": existing.status},
    )


async def list_book_titles(
    db: AsyncSession,
    *,
    q: str | None = None,
) -> BookTitleListResponse:
    """List existing book titles (`DAUSACH`) with genre and co-authors for MH11 & MH12."""
    stmt = (
        select(BookTitle.id, BookTitle.title, BookTitle.genre_id, Genre.name)
        .join(Genre, BookTitle.genre_id == Genre.id)
        .order_by(BookTitle.id.asc())
    )

    if q is not None:
        trimmed = normalize_collapsed_whitespace(q)
        if trimmed:
            escaped = escape_like_pattern(trimmed)
            pattern = f"%{escaped}%"
            author_match = exists(
                select(1)
                .select_from(BookTitleAuthor)
                .join(Author, BookTitleAuthor.author_id == Author.id)
                .where(
                    BookTitleAuthor.book_title_id == BookTitle.id,
                    Author.name.ilike(pattern, escape="\\"),
                )
            )
            stmt = stmt.where(
                or_(
                    BookTitle.title.ilike(pattern, escape="\\"),
                    Genre.name.ilike(pattern, escape="\\"),
                    author_match,
                )
            )

    rows = (await db.execute(stmt)).all()
    title_ids = {row[0] for row in rows}
    authors_by_title = await _load_authors_by_title_ids(db, title_ids)

    items = [
        BookTitleResponse(
            id=row_id,
            title=row_title,
            genre_id=row_genre_id,
            genre_name=row_genre_name,
            authors=authors_by_title.get(row_id, []),
        )
        for row_id, row_title, row_genre_id, row_genre_name in rows
    ]
    return BookTitleListResponse(items=items)


async def create_book_title(
    db: AsyncSession,
    payload: BookTitleCreateRequest,
) -> BookTitleResponse:
    """Create a new book title (`DAUSACH` + `CTTACGIA`) with multi-author duplicate check (MH11).

    Follows Section 2.2.5.1 (B4–B9) and Table 5.23 (#6):
    - Normalizes `TenDauSach` whitespace (`" ".join(s.split())`).
    - Verifies `MaTheLoai` exists in `theloai`, `author_ids` is non-empty without duplicates,
      and every author exists in `tacgia`.
    - Acquires a transaction-scoped advisory lock on `(genre_id, lower_title)` so concurrent
      requests cannot bypass the multi-author set duplicate check.
    """
    normalized_title = normalize_collapsed_whitespace(payload.title)
    if not normalized_title or len(normalized_title) > MAX_BOOK_TITLE_LENGTH:
        raise AppError(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="INVALID_BOOK_TITLE",
            message=Messages.BOOK_TITLE_NAME_INVALID,
        )

    if payload.genre_id < 1 or payload.genre_id > MAX_PG_INT32:
        raise AppError(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="INVALID_GENRE",
            message=Messages.BOOK_TITLE_GENRE_INVALID,
        )

    if not payload.author_ids:
        raise AppError(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="AUTHORS_REQUIRED",
            message=Messages.BOOK_TITLE_AUTHORS_REQUIRED,
        )

    seen_authors: set[int] = set()
    for author_id in payload.author_ids:
        if author_id < 1 or author_id > MAX_PG_INT32:
            raise AppError(
                status_code=status.HTTP_400_BAD_REQUEST,
                code="INVALID_AUTHOR",
                message=Messages.BOOK_TITLE_AUTHOR_INVALID,
            )
        if author_id in seen_authors:
            raise AppError(
                status_code=status.HTTP_400_BAD_REQUEST,
                code="DUPLICATE_AUTHORS_IN_REQUEST",
                message=Messages.BOOK_TITLE_AUTHORS_DUPLICATE,
            )
        seen_authors.add(author_id)

    genre = await db.get(Genre, payload.genre_id)
    if genre is None:
        raise AppError(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="INVALID_GENRE",
            message=Messages.BOOK_TITLE_GENRE_INVALID,
        )

    authors = list(
        (
            await db.scalars(
                select(Author).where(Author.id.in_(seen_authors)).order_by(Author.id.asc())
            )
        ).all()
    )
    if len(authors) != len(seen_authors):
        raise AppError(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="INVALID_AUTHOR",
            message=Messages.BOOK_TITLE_AUTHOR_INVALID,
        )

    # Serialize duplicate checks for the same `(genre_id, normalized_title.lower())` key.
    lock_key = f"dausach:{genre.id}:{normalized_title.lower()}"
    await db.execute(
        text("SELECT pg_advisory_xact_lock(hashtextextended(:lock_key, 0))"),
        {"lock_key": lock_key},
    )

    candidate_stmt = select(BookTitle.id, BookTitle.title).where(
        BookTitle.genre_id == genre.id,
        func.lower(func.regexp_replace(func.btrim(BookTitle.title), r"\s+", " ", "g"))
        == normalized_title.lower(),
    )
    candidate_ids = [row[0] for row in (await db.execute(candidate_stmt)).all()]

    if candidate_ids:
        existing_links = (
            await db.execute(
                select(BookTitleAuthor.book_title_id, BookTitleAuthor.author_id).where(
                    BookTitleAuthor.book_title_id.in_(candidate_ids)
                )
            )
        ).all()
        authors_by_candidate: dict[int, set[int]] = defaultdict(set)
        for existing_title_id, existing_author_id in existing_links:
            authors_by_candidate[existing_title_id].add(existing_author_id)

        for existing_title_id in candidate_ids:
            if authors_by_candidate.get(existing_title_id, set()) == seen_authors:
                await db.rollback()
                raise AppError(
                    status_code=status.HTTP_409_CONFLICT,
                    code="DUPLICATE_BOOK_TITLE",
                    message=Messages.BOOK_TITLE_DUPLICATE,
                    details={"existing_title_id": existing_title_id},
                )

    book_title = BookTitle(title=normalized_title, genre_id=genre.id)
    db.add(book_title)
    try:
        await db.flush()

        for author in authors:
            db.add(BookTitleAuthor(book_title_id=book_title.id, author_id=author.id))

        await db.commit()
    except IntegrityError as exc:
        await db.rollback()
        if get_pg_error_code(exc) == PG_FOREIGN_KEY_VIOLATION:
            constraint_name = (get_pg_constraint_name(exc) or "").lower()
            if "matheloai" in constraint_name or "theloai" in constraint_name:
                raise AppError(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    code="INVALID_GENRE",
                    message=Messages.BOOK_TITLE_GENRE_INVALID,
                ) from exc
            raise AppError(
                status_code=status.HTTP_400_BAD_REQUEST,
                code="INVALID_AUTHOR",
                message=Messages.BOOK_TITLE_AUTHOR_INVALID,
            ) from exc
        raise
    await db.refresh(book_title)

    return BookTitleResponse(
        id=book_title.id,
        title=book_title.title,
        genre_id=genre.id,
        genre_name=genre.name,
        authors=[AuthorRefResponse(id=a.id, name=a.name) for a in authors],
    )


async def create_book_receipt(
    db: AsyncSession,
    payload: BookReceiptCreateRequest,
) -> BookReceiptResponse:
    """Create a book intake receipt slip with concurrency-safe edition reuse (MH12, BM4, "QĐ4").

    Follows Section 2.2.5.2 (B4–B8), Formula (2.3), and Table 5.25 (#7):
    - Validates `NgayNhap <= today`, non-empty items, normalized `NhaXuatBan`, positive bounds,
      Formula (2.3) against live `KhoangCachNamXuatBanToiDa`, and no duplicate edition tuples
      within the same receipt slip.
    - Uses `INSERT INTO sach ... ON CONFLICT DO NOTHING` + case-insensitive `SELECT masach`
      inside a single transaction to safely reuse or create edition records under concurrent
      requests.
    - Inserts `ctphieunhap` and generates `SoLuongNhap` physical `cuonsach` copies in
      `"Có thể mượn"` status in bounded batches.
    """
    today = get_today()
    if payload.receipt_date > today:
        raise AppError(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="FUTURE_DATE_NOT_ALLOWED",
            message=Messages.BOOK_RECEIPT_DATE_FUTURE,
        )

    if not payload.items:
        raise AppError(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="EMPTY_RECEIPT_ITEMS",
            message=Messages.BOOK_RECEIPT_ITEMS_REQUIRED,
        )

    params = await get_settings_map(db)
    max_publish_year_gap = int(params[ParamKey.MAX_PUBLISH_YEAR_GAP])
    receipt_year = payload.receipt_date.year

    normalized_lines: list[_NormalizedReceiptLine] = []
    seen_editions: set[tuple[int, str, int, int]] = set()
    canonical_publisher_by_key: dict[tuple[int, str, int, int], str] = {}
    requested_title_ids: set[int] = set()

    for idx, raw_item in enumerate(payload.items, start=1):
        if raw_item.book_title_id < 1 or raw_item.book_title_id > MAX_PG_INT32:
            raise AppError(
                status_code=status.HTTP_400_BAD_REQUEST,
                code="INVALID_BOOK_TITLE",
                message=f"Dòng {idx}: {Messages.BOOK_RECEIPT_TITLE_INVALID}",
            )

        normalized_publisher = normalize_collapsed_whitespace(raw_item.publisher)
        if not normalized_publisher or len(normalized_publisher) > MAX_PUBLISHER_LENGTH:
            raise AppError(
                status_code=status.HTTP_400_BAD_REQUEST,
                code="INVALID_PUBLISHER",
                message=f"Dòng {idx}: {Messages.BOOK_RECEIPT_PUBLISHER_INVALID}",
            )

        validate_publish_year_rule(
            publish_year=raw_item.publish_year,
            receipt_year=receipt_year,
            max_publish_year_gap=max_publish_year_gap,
            line_number=idx,
        )

        if raw_item.price < 1 or raw_item.price > MAX_BOOK_PRICE:
            raise AppError(
                status_code=status.HTTP_400_BAD_REQUEST,
                code="INVALID_PRICE",
                message=f"Dòng {idx}: {Messages.BOOK_RECEIPT_PRICE_INVALID}",
            )

        if raw_item.quantity < 1 or raw_item.quantity > MAX_PG_INT32:
            raise AppError(
                status_code=status.HTTP_400_BAD_REQUEST,
                code="INVALID_QUANTITY",
                message=f"Dòng {idx}: {Messages.BOOK_RECEIPT_QUANTITY_INVALID}",
            )

        edition_key = (
            raw_item.book_title_id,
            normalized_publisher.lower(),
            raw_item.publish_year,
            raw_item.price,
        )
        if edition_key in seen_editions:
            raise AppError(
                status_code=status.HTTP_400_BAD_REQUEST,
                code="DUPLICATE_EDITION_IN_RECEIPT",
                message=Messages.BOOK_RECEIPT_DUPLICATE_EDITION,
            )
        seen_editions.add(edition_key)
        canonical_publisher_by_key[edition_key] = normalized_publisher
        requested_title_ids.add(raw_item.book_title_id)

        normalized_lines.append(
            _NormalizedReceiptLine(
                line_number=idx,
                book_title_id=raw_item.book_title_id,
                publisher=normalized_publisher,
                publish_year=raw_item.publish_year,
                price=raw_item.price,
                quantity=raw_item.quantity,
            )
        )

    # Verify all referenced `DAUSACH` titles exist and load their genre + authors for BM4 output.
    title_rows = (
        await db.execute(
            select(BookTitle.id, BookTitle.title, Genre.name)
            .join(Genre, BookTitle.genre_id == Genre.id)
            .where(BookTitle.id.in_(requested_title_ids))
        )
    ).all()
    titles_by_id: dict[int, tuple[str, str]] = {
        row_id: (row_title, row_genre) for row_id, row_title, row_genre in title_rows
    }
    if len(titles_by_id) != len(requested_title_ids):
        missing = sorted(requested_title_ids - set(titles_by_id.keys()))
        raise AppError(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="INVALID_BOOK_TITLE",
            message=Messages.BOOK_RECEIPT_TITLE_INVALID,
            details={"missing_title_ids": missing},
        )

    authors_by_title = await _load_authors_by_title_ids(db, requested_title_ids)

    # Atomic transaction: PHIEUNHAP -> SACH (ON CONFLICT DO NOTHING) -> CTPHIEUNHAP -> CUONSACH
    receipt = BookReceiptSlip(receipt_date=payload.receipt_date)
    db.add(receipt)
    await db.flush()

    # Resolve editions in deterministic sorted key order to eliminate lock-order inversions.
    edition_ids_by_key: dict[tuple[int, str, int, int], int] = {}
    for edition_key in sorted(seen_editions):
        b_title_id, pub_lower, pub_year, price_val = edition_key
        canonical_pub = canonical_publisher_by_key[edition_key]
        price_decimal = Decimal(price_val)
        insert_edition_stmt = (
            pg_insert(BookEdition)
            .values(
                book_title_id=b_title_id,
                publisher=canonical_pub,
                publish_year=pub_year,
                price=price_decimal,
            )
            .on_conflict_do_nothing()
        )
        await db.execute(insert_edition_stmt)

        resolved_edition_id = await db.scalar(
            select(BookEdition.id).where(
                BookEdition.book_title_id == b_title_id,
                func.lower(BookEdition.publisher) == pub_lower,
                BookEdition.publish_year == pub_year,
                BookEdition.price == price_decimal,
            )
        )
        if resolved_edition_id is None:
            await db.rollback()
            raise AppError(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                code="EDITION_RESOLUTION_FAILED",
                message=Messages.INTERNAL_SERVER_ERROR,
            )
        edition_ids_by_key[edition_key] = int(resolved_edition_id)

    response_items: list[BookReceiptItemResponse] = []
    total_copies_created = 0

    for line in normalized_lines:
        edition_key = (
            line.book_title_id,
            line.publisher.lower(),
            line.publish_year,
            line.price,
        )
        edition_id = edition_ids_by_key[edition_key]

        db.add(
            BookReceiptDetail(
                receipt_id=receipt.id,
                edition_id=edition_id,
                quantity=line.quantity,
            )
        )
        await db.flush()

        inserted_copy_ids: list[int] = []
        remaining = line.quantity
        while remaining > 0:
            batch_size = min(remaining, BOOK_COPY_INSERT_BATCH_SIZE)
            batch_rows = [
                {
                    "edition_id": edition_id,
                    "receipt_id": receipt.id,
                    "status": BookCopyStatus.AVAILABLE.value,
                }
                for _ in range(batch_size)
            ]
            batch_ids = (
                await db.scalars(insert(BookCopy).values(batch_rows).returning(BookCopy.id))
            ).all()
            inserted_copy_ids.extend(int(cid) for cid in batch_ids)
            remaining -= batch_size
        inserted_copy_ids.sort()
        total_copies_created += len(inserted_copy_ids)

        title_text, genre_name = titles_by_id[line.book_title_id]
        author_names = [a.name for a in authors_by_title.get(line.book_title_id, [])]

        response_items.append(
            BookReceiptItemResponse(
                book_title_id=line.book_title_id,
                title=title_text,
                genre_name=genre_name,
                authors=author_names,
                publisher=line.publisher,
                publish_year=line.publish_year,
                price=line.price,
                quantity=line.quantity,
                edition_id=edition_id,
                copy_ids=inserted_copy_ids,
            )
        )

    await db.commit()

    return BookReceiptResponse(
        receipt_id=receipt.id,
        receipt_date=receipt.receipt_date,
        total_copies_created=total_copies_created,
        items=response_items,
    )
