"""Domain service for Book Management & Stock Retirement (YC4, YC5, YC9-Stock, MH09–MH12)."""

import re
from collections import defaultdict
from dataclasses import dataclass
from datetime import date
from decimal import Decimal

from fastapi import status
from sqlalchemy import (
    String,
    and_,
    case,
    cast,
    delete,
    exists,
    func,
    insert,
    or_,
    select,
    text,
    update,
)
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
    FunctionId,
    Messages,
    ParamKey,
    ReturnCondition,
)
from app.core.errors import AppError
from app.core.text_utils import (
    has_vietnamese_accents,
    normalize_collapsed,
    sql_unaccent_lower,
    strip_vietnamese_accents,
)
from app.core.timezone import get_today
from app.db.errors import (
    PG_FOREIGN_KEY_VIOLATION,
    PG_UNIQUE_VIOLATION,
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
    BorrowSlip,
    Genre,
    LossDamageRecord,
    Reader,
    ReturnSlip,
)
from app.schemas.books import (
    AuthorRefResponse,
    BookCopyActiveLoanResponse,
    BookCopyDetailResponse,
    BookCopyListResponse,
    BookCopyLoanHistoryItemResponse,
    BookCopyLookupItemResponse,
    BookCopyLookupListResponse,
    BookCopyRetirementInfoResponse,
    BookCopyRetireResponse,
    BookCopySummaryResponse,
    BookEditionInventoryItemResponse,
    BookEditionInventoryListResponse,
    BookEditionUpdateRequest,
    BookReceiptCreateRequest,
    BookReceiptItemResponse,
    BookReceiptListResponse,
    BookReceiptResponse,
    BookReceiptSummaryResponse,
    BookReceiptUpdateRequest,
    BookTitleCreateRequest,
    BookTitleListResponse,
    BookTitleResponse,
    BookTitleUpdateRequest,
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


def _match_vietnamese_substring(column, keyword: str):
    """Match per-token: accented tokens use `ILIKE`, unaccented tokens use accent-folding.

    Allows mixed queries like `"Nguyen Nhật"` to match `"Nguyễn Nhật Ánh"`.
    """
    tokens = keyword.split()
    clauses = []
    for tok in tokens:
        if has_vietnamese_accents(tok):
            escaped = escape_like_pattern(tok)
            clauses.append(column.ilike(f"%{escaped}%", escape="\\"))
        else:
            folded = escape_like_pattern(strip_vietnamese_accents(tok).lower())
            clauses.append(sql_unaccent_lower(column).like(f"%{folded}%", escape="\\"))
    return and_(*clauses) if len(clauses) > 1 else clauses[0]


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
    edition_id: int | None = None,
    title: str | None = None,
    genre_id: int | None = None,
    author_id: int | None = None,
    copy_status: BookCopyStatus | None = None,
) -> BookCopyListResponse:
    """Search physical book copies with AND filters for MH09 / Form BM5 (YC5).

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
            BookEdition.publisher,
            BookEdition.publish_year,
            BookEdition.price,
            BookReceiptSlip.receipt_date,
        )
        .join(BookEdition, BookCopy.edition_id == BookEdition.id)
        .join(BookTitle, BookEdition.book_title_id == BookTitle.id)
        .join(Genre, BookTitle.genre_id == Genre.id)
        .join(BookReceiptSlip, BookCopy.receipt_id == BookReceiptSlip.id)
        .order_by(BookCopy.id.asc())
    )

    if copy_id is not None:
        stmt = stmt.where(BookCopy.id == copy_id)
    if edition_id is not None:
        stmt = stmt.where(BookCopy.edition_id == edition_id)
    if title is not None:
        trimmed = normalize_collapsed_whitespace(title)
        if trimmed:
            stmt = stmt.where(_match_vietnamese_substring(BookTitle.title, trimmed))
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
            publisher=row_publisher,
            publish_year=row_publish_year,
            price=int(row_price),
            receipt_date=row_receipt_date,
            status=row_status,
        )
        for (
            row_copy_id,
            row_status,
            row_title_id,
            row_title,
            row_genre_name,
            row_publisher,
            row_publish_year,
            row_price,
            row_receipt_date,
        ) in rows
    ]
    return BookCopyListResponse(items=items, total=len(items))


_COPY_LOOKUP_ID_PATTERN = re.compile(r"^(?:CS|MS)?([0-9]+)$", re.IGNORECASE | re.ASCII)
_COPY_LOOKUP_LIMIT = 20


async def lookup_book_copies(
    db: AsyncSession,
    *,
    q: str,
) -> BookCopyLookupListResponse:
    """Lookup physical copies by ID prefix (`10`, `CS010`, `MS010`) or title substring (MH13).

    Returns all matching statuses so the UI can display status badges, prioritizing exact ID
    matches and `"Có thể mượn"` copies first.
    """
    trimmed = normalize_collapsed_whitespace(q)
    if not trimmed:
        return BookCopyLookupListResponse(items=[])

    status_rank = case((BookCopy.status == BookCopyStatus.AVAILABLE.value, 0), else_=1)
    stmt = (
        select(
            BookCopy.id,
            BookCopy.status,
            BookTitle.id,
            BookTitle.title,
            Genre.name,
            BookEdition.publisher,
            BookEdition.publish_year,
        )
        .join(BookEdition, BookCopy.edition_id == BookEdition.id)
        .join(BookTitle, BookEdition.book_title_id == BookTitle.id)
        .join(Genre, BookTitle.genre_id == Genre.id)
    )

    match = _COPY_LOOKUP_ID_PATTERN.match(trimmed)
    if match is not None:
        digits_clean = match.group(1).lstrip("0") or "0"
        if digits_clean == "0":
            return BookCopyLookupListResponse(items=[])
        stmt = stmt.where(cast(BookCopy.id, String).like(f"{digits_clean}%"))
        if len(digits_clean) <= 10:
            numeric_id = int(digits_clean)
            if 1 <= numeric_id <= MAX_PG_INT32:
                exact_rank = case((BookCopy.id == numeric_id, 0), else_=1)
                stmt = stmt.order_by(exact_rank, status_rank, BookCopy.id.asc())
            else:
                stmt = stmt.order_by(status_rank, BookCopy.id.asc())
        else:
            stmt = stmt.order_by(status_rank, BookCopy.id.asc())
    else:
        stmt = stmt.where(
            _match_vietnamese_substring(BookTitle.title, trimmed)
        ).order_by(status_rank, BookCopy.id.asc())

    stmt = stmt.limit(_COPY_LOOKUP_LIMIT)
    rows = (await db.execute(stmt)).all()
    title_ids = {int(row[2]) for row in rows}
    authors_by_title = await _load_authors_by_title_ids(db, title_ids)

    items = [
        BookCopyLookupItemResponse(
            copy_id=int(row_copy_id),
            title=row_title,
            genre_name=row_genre_name,
            authors=[author.name for author in authors_by_title.get(int(row_title_id), [])],
            publisher=row_publisher,
            publish_year=int(row_publish_year),
            status=row_status,
        )
        for (
            row_copy_id,
            row_status,
            row_title_id,
            row_title,
            row_genre_name,
            row_publisher,
            row_publish_year,
        ) in rows
    ]
    return BookCopyLookupListResponse(items=items)


BORROWER_INFO_PERMISSION_IDS: frozenset[int] = frozenset(
    {
        int(FunctionId.MANAGE_READERS),
        int(FunctionId.BORROW_BOOKS),
        int(FunctionId.RETURN_BOOKS),
    }
)


async def get_book_copy_detail(
    db: AsyncSession,
    copy_id: int,
    *,
    include_current_loan: bool = False,
) -> BookCopyDetailResponse:
    """Fetch complete copy, edition, intake, retirement reason, and circulation history."""
    _validate_positive_int32(copy_id, Messages.BOOK_COPY_NOT_FOUND)

    stmt = (
        select(
            BookCopy.id,
            BookCopy.status,
            BookCopy.receipt_id,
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
        receipt_id,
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

    today = get_today()
    circulation_rows = (
        await db.execute(
            select(
                BorrowSlip.id,
                Reader.id,
                Reader.full_name,
                BorrowSlip.borrow_date,
                BorrowSlip.due_date,
                ReturnSlip.id,
                ReturnSlip.return_date,
                BorrowDetail.late_fine,
                LossDamageRecord.id,
                LossDamageRecord.book_condition,
                LossDamageRecord.compensation_amount,
            )
            .select_from(BorrowDetail)
            .join(BorrowSlip, BorrowDetail.borrow_slip_id == BorrowSlip.id)
            .join(Reader, BorrowSlip.reader_id == Reader.id)
            .outerjoin(ReturnSlip, BorrowDetail.return_slip_id == ReturnSlip.id)
            .outerjoin(
                LossDamageRecord,
                LossDamageRecord.borrow_detail_id == BorrowDetail.id,
            )
            .where(BorrowDetail.copy_id == copy_id)
            .order_by(BorrowSlip.borrow_date.desc(), BorrowDetail.id.desc())
        )
    ).all()

    current_loan: BookCopyActiveLoanResponse | None = None
    loan_history: list[BookCopyLoanHistoryItemResponse] = []
    latest_loss_info: BookCopyRetirementInfoResponse | None = None

    for (
        borrow_slip_id,
        reader_id,
        reader_full_name,
        borrow_date,
        due_date,
        return_slip_id,
        return_date,
        late_fine,
        loss_id,
        loss_condition,
        comp_amount,
    ) in circulation_rows:
        if (
            current_loan is None
            and include_current_loan
            and row_status == BookCopyStatus.BORROWED.value
            and return_slip_id is None
        ):
            current_loan = BookCopyActiveLoanResponse(
                borrow_slip_id=int(borrow_slip_id),
                reader_id=int(reader_id),
                reader_full_name=reader_full_name,
                borrow_date=borrow_date,
                due_date=due_date,
                overdue_days=max(0, (today - due_date).days),
            )

        if return_slip_id is None:
            ret_cond = None
        else:
            ret_cond = (
                loss_condition
                if loss_condition is not None
                else ReturnCondition.NORMAL.value
            )

        if latest_loss_info is None and loss_id is not None:
            latest_loss_info = BookCopyRetirementInfoResponse(
                reason_type="reader_loss_damage",
                book_condition=loss_condition,
                return_date=return_date,
                loss_record_id=int(loss_id),
                compensation_amount=int(comp_amount or 0),
                reader_id=int(reader_id) if include_current_loan else None,
                reader_full_name=reader_full_name if include_current_loan else None,
            )

        loan_history.append(
            BookCopyLoanHistoryItemResponse(
                borrow_slip_id=int(borrow_slip_id),
                reader_id=int(reader_id) if include_current_loan else None,
                reader_full_name=reader_full_name if include_current_loan else None,
                borrow_date=borrow_date,
                due_date=due_date,
                return_date=return_date,
                return_condition=ret_cond,
                late_fine=int(late_fine or 0),
                compensation_amount=int(comp_amount or 0),
                loss_record_id=int(loss_id) if loss_id is not None else None,
            )
        )

    retirement_info: BookCopyRetirementInfoResponse | None = None
    if row_status == BookCopyStatus.RETIRED.value:
        retirement_info = latest_loss_info or BookCopyRetirementInfoResponse(
            reason_type="stock_retired"
        )

    return BookCopyDetailResponse(
        copy_id=row_copy_id,
        edition_id=edition_id,
        title_id=title_id,
        receipt_id=int(receipt_id),
        title=title,
        genre_name=genre_name,
        authors=[author.name for author in authors_by_title.get(title_id, [])],
        publisher=publisher,
        publish_year=publish_year,
        price=int(price),
        receipt_date=receipt_date,
        last_return_date=last_return_date,
        status=row_status,
        current_loan=current_loan,
        retirement_info=retirement_info,
        loan_history=loan_history,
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
            author_match = exists(
                select(1)
                .select_from(BookTitleAuthor)
                .join(Author, BookTitleAuthor.author_id == Author.id)
                .where(
                    BookTitleAuthor.book_title_id == BookTitle.id,
                    _match_vietnamese_substring(Author.name, trimmed),
                )
            )
            stmt = stmt.where(
                or_(
                    _match_vietnamese_substring(BookTitle.title, trimmed),
                    _match_vietnamese_substring(Genre.name, trimmed),
                    author_match,
                )
            )

    rows = (await db.execute(stmt)).all()
    title_ids = {row[0] for row in rows}
    authors_by_title = await _load_authors_by_title_ids(db, title_ids)

    edition_counts: dict[int, int] = {}
    borrowed_title_ids: set[int] = set()
    if title_ids:
        edition_rows = (
            await db.execute(
                select(BookEdition.book_title_id, func.count(BookEdition.id))
                .where(BookEdition.book_title_id.in_(title_ids))
                .group_by(BookEdition.book_title_id)
            )
        ).all()
        edition_counts = {int(tid): int(cnt) for tid, cnt in edition_rows}

        borrowed_rows = (
            await db.scalars(
                select(BookEdition.book_title_id)
                .distinct()
                .join(BookCopy, BookCopy.edition_id == BookEdition.id)
                .join(BorrowDetail, BorrowDetail.copy_id == BookCopy.id)
                .where(BookEdition.book_title_id.in_(title_ids))
            )
        ).all()
        borrowed_title_ids = {int(tid) for tid in borrowed_rows}

    items = [
        BookTitleResponse(
            id=row_id,
            title=row_title,
            genre_id=row_genre_id,
            genre_name=row_genre_name,
            authors=authors_by_title.get(row_id, []),
            edition_count=edition_counts.get(row_id, 0),
            has_borrows=row_id in borrowed_title_ids,
        )
        for row_id, row_title, row_genre_id, row_genre_name in rows
    ]
    return BookTitleListResponse(items=items)


async def _validate_book_title_inputs(
    db: AsyncSession,
    *,
    raw_title: str,
    genre_id: int,
    author_ids: list[int],
) -> tuple[str, Genre, list[Author], set[int]]:
    """Validate and resolve normalized title, genre, and unique ordered authors."""
    normalized_title = normalize_collapsed_whitespace(raw_title)
    if not normalized_title or len(normalized_title) > MAX_BOOK_TITLE_LENGTH:
        raise AppError(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="INVALID_BOOK_TITLE",
            message=Messages.BOOK_TITLE_NAME_INVALID,
        )

    if genre_id < 1 or genre_id > MAX_PG_INT32:
        raise AppError(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="INVALID_GENRE",
            message=Messages.BOOK_TITLE_GENRE_INVALID,
        )

    if not author_ids:
        raise AppError(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="AUTHORS_REQUIRED",
            message=Messages.BOOK_TITLE_AUTHORS_REQUIRED,
        )

    seen_authors: set[int] = set()
    for author_id in author_ids:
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

    genre = await db.get(Genre, genre_id)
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

    return normalized_title, genre, authors, seen_authors


async def _ensure_no_duplicate_book_title(
    db: AsyncSession,
    *,
    genre_id: int,
    normalized_title: str,
    seen_authors: set[int],
    exclude_title_id: int | None = None,
) -> None:
    """Acquire advisory lock and reject duplicate `(title, genre, author_set)` titles."""
    lock_key = f"dausach:{genre_id}:{normalized_title.lower()}"
    await db.execute(
        text("SELECT pg_advisory_xact_lock(hashtextextended(:lock_key, 0))"),
        {"lock_key": lock_key},
    )

    candidate_stmt = select(BookTitle.id, BookTitle.title).where(
        BookTitle.genre_id == genre_id,
        func.lower(func.regexp_replace(func.btrim(BookTitle.title), r"\s+", " ", "g"))
        == normalized_title.lower(),
    )
    if exclude_title_id is not None:
        candidate_stmt = candidate_stmt.where(BookTitle.id != exclude_title_id)
    candidate_ids = [row[0] for row in (await db.execute(candidate_stmt)).all()]

    if not candidate_ids:
        return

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
    normalized_title, genre, authors, seen_authors = await _validate_book_title_inputs(
        db,
        raw_title=payload.title,
        genre_id=payload.genre_id,
        author_ids=payload.author_ids,
    )

    await _ensure_no_duplicate_book_title(
        db,
        genre_id=genre.id,
        normalized_title=normalized_title,
        seen_authors=seen_authors,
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
        edition_count=0,
        has_borrows=False,
    )


async def update_book_title(
    db: AsyncSession,
    title_id: int,
    payload: BookTitleUpdateRequest,
) -> BookTitleResponse:
    """Update `DAUSACH` and `CTTACGIA` while preserving BM10.1 historical genre integrity."""
    _validate_positive_int32(title_id, Messages.BOOK_TITLE_NOT_FOUND)

    normalized_title, genre, authors, seen_authors = await _validate_book_title_inputs(
        db,
        raw_title=payload.title,
        genre_id=payload.genre_id,
        author_ids=payload.author_ids,
    )

    book_title = await db.scalar(
        select(BookTitle).where(BookTitle.id == title_id).with_for_update()
    )
    if book_title is None:
        await db.rollback()
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="NOT_FOUND",
            message=Messages.BOOK_TITLE_NOT_FOUND,
        )

    has_borrows = (
        await db.scalar(
            select(BookEdition.id)
            .join(BookCopy, BookCopy.edition_id == BookEdition.id)
            .join(BorrowDetail, BorrowDetail.copy_id == BookCopy.id)
            .where(BookEdition.book_title_id == book_title.id)
            .limit(1)
        )
        is not None
    )

    if genre.id != book_title.genre_id and has_borrows:
        await db.rollback()
        raise AppError(
            status_code=status.HTTP_409_CONFLICT,
            code="BOOK_TITLE_GENRE_LOCKED",
            message=Messages.BOOK_TITLE_GENRE_LOCKED,
        )

    await _ensure_no_duplicate_book_title(
        db,
        genre_id=genre.id,
        normalized_title=normalized_title,
        seen_authors=seen_authors,
        exclude_title_id=book_title.id,
    )

    book_title.title = normalized_title
    book_title.genre_id = genre.id

    try:
        await db.execute(
            delete(BookTitleAuthor).where(BookTitleAuthor.book_title_id == book_title.id)
        )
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
    edition_count = int(
        (
            await db.scalar(
                select(func.count())
                .select_from(BookEdition)
                .where(BookEdition.book_title_id == book_title.id)
            )
        )
        or 0
    )

    return BookTitleResponse(
        id=book_title.id,
        title=book_title.title,
        genre_id=genre.id,
        genre_name=genre.name,
        authors=[AuthorRefResponse(id=a.id, name=a.name) for a in authors],
        edition_count=edition_count,
        has_borrows=has_borrows,
    )


async def delete_book_title(db: AsyncSession, title_id: int) -> str:
    """Hard-delete a `DAUSACH` with zero `SACH` editions (`ON DELETE RESTRICT` on `SACH`)."""
    _validate_positive_int32(title_id, Messages.BOOK_TITLE_GONE)

    book_title = await db.scalar(
        select(BookTitle).where(BookTitle.id == title_id).with_for_update()
    )
    if book_title is None:
        await db.rollback()
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="NOT_FOUND",
            message=Messages.BOOK_TITLE_GONE,
        )

    edition_count = int(
        (
            await db.scalar(
                select(func.count())
                .select_from(BookEdition)
                .where(BookEdition.book_title_id == title_id)
            )
        )
        or 0
    )
    if edition_count > 0:
        await db.rollback()
        raise AppError(
            status_code=status.HTTP_409_CONFLICT,
            code="BOOK_TITLE_IN_USE",
            message=Messages.BOOK_TITLE_DELETE_RESTRICTED,
            details={"edition_count": edition_count},
        )

    try:
        # Remove `CTTACGIA` links first inside the same transaction; if a concurrent receipt
        # inserts into `SACH`, PostgreSQL `ON DELETE RESTRICT` rolls back both deletes atomically.
        await db.execute(
            delete(BookTitleAuthor).where(BookTitleAuthor.book_title_id == title_id)
        )
        await db.execute(delete(BookTitle).where(BookTitle.id == title_id))
        await db.commit()
    except IntegrityError as exc:
        await db.rollback()
        if get_pg_error_code(exc) == PG_FOREIGN_KEY_VIOLATION:
            live_editions = int(
                (
                    await db.scalar(
                        select(func.count())
                        .select_from(BookEdition)
                        .where(BookEdition.book_title_id == title_id)
                    )
                )
                or 0
            )
            raise AppError(
                status_code=status.HTTP_409_CONFLICT,
                code="BOOK_TITLE_IN_USE",
                message=Messages.BOOK_TITLE_DELETE_RESTRICTED,
                details={"edition_count": live_editions},
            ) from exc
        raise

    return Messages.BOOK_TITLE_DELETE_SUCCESS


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
                locked_copy_count=0,
                removable_copy_count=line.quantity,
            )
        )

    await db.commit()

    return BookReceiptResponse(
        receipt_id=receipt.id,
        receipt_date=receipt.receipt_date,
        total_copies_created=total_copies_created,
        locked_copies=0,
        can_delete=True,
        items=response_items,
    )


async def list_book_receipts(db: AsyncSession) -> BookReceiptListResponse:
    """List persisted book intake receipts ordered newest first (`MaPhieuNhap DESC`) for MH12."""
    stmt = (
        select(
            BookReceiptSlip.id,
            BookReceiptSlip.receipt_date,
            func.count(BookReceiptDetail.edition_id),
            func.coalesce(func.sum(BookReceiptDetail.quantity), 0),
            func.coalesce(func.sum(BookReceiptDetail.quantity * BookEdition.price), 0),
        )
        .outerjoin(BookReceiptDetail, BookReceiptDetail.receipt_id == BookReceiptSlip.id)
        .outerjoin(BookEdition, BookEdition.id == BookReceiptDetail.edition_id)
        .group_by(BookReceiptSlip.id, BookReceiptSlip.receipt_date)
        .order_by(BookReceiptSlip.id.desc())
    )
    rows = (await db.execute(stmt)).all()

    has_borrow_history = exists(select(1).where(BorrowDetail.copy_id == BookCopy.id))
    locked_rows = (
        await db.execute(
            select(BookCopy.receipt_id, func.count(BookCopy.id))
            .where(
                or_(
                    BookCopy.status != BookCopyStatus.AVAILABLE.value,
                    has_borrow_history,
                )
            )
            .group_by(BookCopy.receipt_id)
        )
    ).all()
    locked_by_receipt = {int(rid): int(cnt) for rid, cnt in locked_rows}

    items = [
        BookReceiptSummaryResponse(
            receipt_id=int(row_id),
            receipt_date=row_date,
            edition_count=int(row_edition_count),
            total_copies=int(row_total_copies),
            total_value=int(row_total_value),
            locked_copies=locked_by_receipt.get(int(row_id), 0),
            can_delete=locked_by_receipt.get(int(row_id), 0) == 0,
        )
        for row_id, row_date, row_edition_count, row_total_copies, row_total_value in rows
    ]
    return BookReceiptListResponse(items=items)


async def get_book_receipt_detail(
    db: AsyncSession,
    receipt_id: int,
) -> BookReceiptResponse:
    """Fetch complete BM4 details and generated `MaCuonSach` IDs for a book receipt (MH12)."""
    _validate_positive_int32(receipt_id, Messages.BOOK_RECEIPT_NOT_FOUND)

    receipt = await db.get(BookReceiptSlip, receipt_id)
    if receipt is None:
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="NOT_FOUND",
            message=Messages.BOOK_RECEIPT_NOT_FOUND,
        )

    detail_stmt = (
        select(
            BookReceiptDetail.edition_id,
            BookReceiptDetail.quantity,
            BookEdition.book_title_id,
            BookEdition.publisher,
            BookEdition.publish_year,
            BookEdition.price,
            BookTitle.title,
            Genre.name,
        )
        .join(BookEdition, BookReceiptDetail.edition_id == BookEdition.id)
        .join(BookTitle, BookEdition.book_title_id == BookTitle.id)
        .join(Genre, BookTitle.genre_id == Genre.id)
        .where(BookReceiptDetail.receipt_id == receipt.id)
        .order_by(BookEdition.id.asc())
    )
    detail_rows = (await db.execute(detail_stmt)).all()

    title_ids = {int(row[2]) for row in detail_rows}
    authors_by_title = await _load_authors_by_title_ids(db, title_ids)

    copy_rows = (
        await db.execute(
            select(BookCopy.edition_id, BookCopy.id, BookCopy.status)
            .where(BookCopy.receipt_id == receipt.id)
            .order_by(BookCopy.id.asc())
        )
    ).all()
    all_copy_ids = [int(row[1]) for row in copy_rows]
    borrowed_copy_ids: set[int] = set()
    if all_copy_ids:
        borrowed_rows = (
            await db.scalars(
                select(BorrowDetail.copy_id)
                .where(BorrowDetail.copy_id.in_(all_copy_ids))
                .distinct()
            )
        ).all()
        borrowed_copy_ids = {int(cid) for cid in borrowed_rows}

    copies_by_edition: dict[int, list[int]] = defaultdict(list)
    locked_by_edition: dict[int, int] = defaultdict(int)
    for row_edition_id, row_copy_id, row_copy_status in copy_rows:
        eid = int(row_edition_id)
        cid = int(row_copy_id)
        copies_by_edition[eid].append(cid)
        if row_copy_status != BookCopyStatus.AVAILABLE.value or cid in borrowed_copy_ids:
            locked_by_edition[eid] += 1

    detail_edition_ids = [int(row[0]) for row in detail_rows]
    shared_counts: dict[int, int] = {}
    if detail_edition_ids:
        shared_rows = (
            await db.execute(
                select(BookReceiptDetail.edition_id, func.count(BookReceiptDetail.receipt_id))
                .where(BookReceiptDetail.edition_id.in_(detail_edition_ids))
                .group_by(BookReceiptDetail.edition_id)
            )
        ).all()
        shared_counts = {int(eid): int(cnt) for eid, cnt in shared_rows}

    items: list[BookReceiptItemResponse] = []
    total_copies_created = 0
    total_locked_copies = 0
    for (
        row_edition_id,
        row_quantity,
        row_title_id,
        row_publisher,
        row_publish_year,
        row_price,
        row_title,
        row_genre_name,
    ) in detail_rows:
        eid = int(row_edition_id)
        qty = int(row_quantity)
        locked_cnt = locked_by_edition.get(eid, 0)
        total_copies_created += qty
        total_locked_copies += locked_cnt
        items.append(
            BookReceiptItemResponse(
                book_title_id=int(row_title_id),
                title=row_title,
                genre_name=row_genre_name,
                authors=[a.name for a in authors_by_title.get(int(row_title_id), [])],
                publisher=row_publisher,
                publish_year=int(row_publish_year),
                price=int(row_price),
                quantity=qty,
                edition_id=eid,
                copy_ids=copies_by_edition.get(eid, []),
                locked_copy_count=locked_cnt,
                removable_copy_count=max(0, qty - locked_cnt),
                shared_receipt_count=shared_counts.get(eid, 1),
            )
        )

    return BookReceiptResponse(
        receipt_id=receipt.id,
        receipt_date=receipt.receipt_date,
        total_copies_created=total_copies_created,
        locked_copies=total_locked_copies,
        can_delete=total_locked_copies == 0,
        items=items,
    )


async def _cleanup_orphan_editions(db: AsyncSession, edition_ids: set[int]) -> None:
    """Remove `SACH` editions no longer referenced by any `CTPHIEUNHAP` row."""
    if not edition_ids:
        return
    referenced_ids = {
        int(eid)
        for eid in (
            await db.scalars(
                select(BookReceiptDetail.edition_id)
                .where(BookReceiptDetail.edition_id.in_(edition_ids))
                .distinct()
            )
        ).all()
    }
    orphan_ids = edition_ids - referenced_ids
    if orphan_ids:
        await db.execute(delete(BookEdition).where(BookEdition.id.in_(orphan_ids)))


async def update_book_receipt(
    db: AsyncSession,
    receipt_id: int,
    payload: BookReceiptUpdateRequest,
) -> BookReceiptResponse:
    """Adjust intake date and/or per-edition quantities while protecting historical copies."""
    _validate_positive_int32(receipt_id, Messages.BOOK_RECEIPT_NOT_FOUND)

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

    requested_qty_by_edition: dict[int, int] = {}
    requested_meta_by_edition: dict[int, tuple[str | None, int | None, int | None]] = {}
    for idx, item in enumerate(payload.items, start=1):
        if item.edition_id < 1 or item.edition_id > MAX_PG_INT32:
            raise AppError(
                status_code=status.HTTP_400_BAD_REQUEST,
                code="INVALID_EDITION",
                message=f"Dòng {idx}: {Messages.BOOK_RECEIPT_EDITION_NOT_IN_RECEIPT}",
            )
        if item.edition_id in requested_qty_by_edition:
            raise AppError(
                status_code=status.HTTP_400_BAD_REQUEST,
                code="DUPLICATE_EDITION_IN_RECEIPT",
                message=Messages.BOOK_RECEIPT_DUPLICATE_EDITION,
            )
        if item.quantity < 0 or item.quantity > MAX_PG_INT32:
            raise AppError(
                status_code=status.HTTP_400_BAD_REQUEST,
                code="INVALID_QUANTITY",
                message=f"Dòng {idx}: {Messages.BOOK_RECEIPT_QUANTITY_INVALID}",
            )
        norm_pub: str | None = None
        if item.publisher is not None:
            norm_pub = normalize_collapsed_whitespace(item.publisher)
            if not norm_pub or len(norm_pub) > MAX_PUBLISHER_LENGTH:
                raise AppError(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    code="INVALID_PUBLISHER",
                    message=f"Dòng {idx}: {Messages.BOOK_RECEIPT_PUBLISHER_INVALID}",
                )
        if item.price is not None and (item.price < 1 or item.price > MAX_BOOK_PRICE):
            raise AppError(
                status_code=status.HTTP_400_BAD_REQUEST,
                code="INVALID_PRICE",
                message=f"Dòng {idx}: {Messages.BOOK_RECEIPT_PRICE_INVALID}",
            )
        requested_qty_by_edition[item.edition_id] = item.quantity
        requested_meta_by_edition[item.edition_id] = (norm_pub, item.publish_year, item.price)

    receipt = await db.scalar(
        select(BookReceiptSlip).where(BookReceiptSlip.id == receipt_id).with_for_update()
    )
    if receipt is None:
        await db.rollback()
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="NOT_FOUND",
            message=Messages.BOOK_RECEIPT_NOT_FOUND,
        )

    detail_rows = (
        await db.execute(
            select(BookReceiptDetail, BookEdition)
            .join(BookEdition, BookReceiptDetail.edition_id == BookEdition.id)
            .where(BookReceiptDetail.receipt_id == receipt.id)
            .order_by(BookReceiptDetail.edition_id.asc())
        )
    ).all()
    details_by_edition: dict[int, tuple[BookReceiptDetail, BookEdition]] = {
        int(detail.edition_id): (detail, edition) for detail, edition in detail_rows
    }

    for eid in requested_qty_by_edition:
        if eid not in details_by_edition:
            await db.rollback()
            raise AppError(
                status_code=status.HTTP_400_BAD_REQUEST,
                code="EDITION_NOT_IN_RECEIPT",
                message=f"{Messages.BOOK_RECEIPT_EDITION_NOT_IN_RECEIPT} (mã sách: #{eid})",
            )

    final_qty_by_edition: dict[int, int] = {
        eid: requested_qty_by_edition.get(eid, int(detail.quantity))
        for eid, (detail, _edition) in details_by_edition.items()
    }
    if not any(qty > 0 for qty in final_qty_by_edition.values()):
        await db.rollback()
        raise AppError(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="EMPTY_RECEIPT_ITEMS",
            message=Messages.BOOK_RECEIPT_ITEMS_REQUIRED,
        )

    try:
        params = await get_settings_map(db)
    except AppError:
        await db.rollback()
        raise
    max_publish_year_gap = int(params[ParamKey.MAX_PUBLISH_YEAR_GAP])
    receipt_year = payload.receipt_date.year

    # Resolve target edition metadata updates, auto-merge (existing) & auto-split (shared -> new).
    edition_meta_updates: dict[int, tuple[str, int, Decimal]] = {}
    merge_target_by_edition: dict[int, int] = {}
    split_new_meta_by_edition: dict[int, tuple[int, str, int, Decimal]] = {}
    planned_keys: dict[tuple[int, str, int, Decimal], int] = {}

    # Seed unchanged positive-quantity lines first so edited lines can merge into them cleanly.
    for eid, (_detail, edition) in details_by_edition.items():
        if final_qty_by_edition[eid] <= 0:
            continue
        req_pub, req_year, req_price = requested_meta_by_edition.get(eid, (None, None, None))
        target_pub = req_pub if req_pub is not None else edition.publisher
        target_year = req_year if req_year is not None else int(edition.publish_year)
        target_price = Decimal(req_price) if req_price is not None else Decimal(edition.price)
        if (
            target_pub == edition.publisher
            and target_year == int(edition.publish_year)
            and target_price == Decimal(edition.price)
        ):
            key = (int(edition.book_title_id), target_pub.lower(), target_year, target_price)
            planned_keys[key] = eid

    for idx, (eid, (_detail, edition)) in enumerate(details_by_edition.items(), start=1):
        if final_qty_by_edition[eid] <= 0:
            continue
        req_pub, req_year, req_price = requested_meta_by_edition.get(eid, (None, None, None))
        target_pub = req_pub if req_pub is not None else edition.publisher
        target_year = req_year if req_year is not None else int(edition.publish_year)
        target_price = Decimal(req_price) if req_price is not None else Decimal(edition.price)

        try:
            validate_publish_year_rule(
                publish_year=target_year,
                receipt_year=receipt_year,
                max_publish_year_gap=max_publish_year_gap,
                line_number=idx,
            )
        except AppError:
            await db.rollback()
            raise

        meta_changed = (
            target_pub != edition.publisher
            or target_year != int(edition.publish_year)
            or target_price != Decimal(edition.price)
        )
        if not meta_changed:
            continue

        key = (int(edition.book_title_id), target_pub.lower(), target_year, target_price)
        if key in planned_keys and planned_keys[key] != eid:
            # Merge this receipt line into another line on the same receipt with identical tuple.
            merge_target_by_edition[eid] = planned_keys[key]
            continue

        existing_match_id = await db.scalar(
            select(BookEdition.id).where(
                BookEdition.book_title_id == edition.book_title_id,
                func.lower(BookEdition.publisher) == target_pub.lower(),
                BookEdition.publish_year == target_year,
                BookEdition.price == target_price,
                BookEdition.id != eid,
            )
        )
        if existing_match_id is not None and int(existing_match_id) not in edition_meta_updates:
            # Auto-merge receipt line & its copies into the existing matching `SACH` edition.
            merge_target_by_edition[eid] = int(existing_match_id)
            planned_keys[key] = int(existing_match_id)
            continue

        # Check if any OTHER receipt shares `eid`.
        # If shared -> split THIS receipt's line into a brand-new `SACH` edition so other
        # receipts remain untouched on the old edition!
        shared_other_receipt = await db.scalar(
            select(BookReceiptDetail.receipt_id)
            .where(
                BookReceiptDetail.edition_id == eid,
                BookReceiptDetail.receipt_id != receipt.id,
            )
            .limit(1)
        )
        if shared_other_receipt is not None:
            split_new_meta_by_edition[eid] = (
                int(edition.book_title_id),
                target_pub,
                target_year,
                target_price,
            )
            planned_keys[key] = eid
        else:
            planned_keys[key] = eid
            edition_meta_updates[eid] = (target_pub, target_year, target_price)

    locked_copies_rows = (
        await db.scalars(
            select(BookCopy)
            .where(BookCopy.receipt_id == receipt.id)
            .order_by(BookCopy.id.asc())
            .with_for_update()
        )
    ).all()

    all_copy_ids = [int(c.id) for c in locked_copies_rows]
    borrowed_copy_ids: set[int] = set()
    earliest_borrow_date: date | None = None
    if all_copy_ids:
        borrow_meta_rows = (
            await db.execute(
                select(BorrowDetail.copy_id, func.min(BorrowSlip.borrow_date))
                .join(BorrowSlip, BorrowDetail.borrow_slip_id == BorrowSlip.id)
                .where(BorrowDetail.copy_id.in_(all_copy_ids))
                .group_by(BorrowDetail.copy_id)
            )
        ).all()
        for cid, min_borrow_date in borrow_meta_rows:
            borrowed_copy_ids.add(int(cid))
            if min_borrow_date is not None and (
                earliest_borrow_date is None or min_borrow_date < earliest_borrow_date
            ):
                earliest_borrow_date = min_borrow_date

    if earliest_borrow_date is not None and payload.receipt_date > earliest_borrow_date:
        await db.rollback()
        raise AppError(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="BOOK_RECEIPT_DATE_AFTER_BORROW",
            message=(
                f"{Messages.BOOK_RECEIPT_DATE_AFTER_BORROW} "
                f"({earliest_borrow_date.strftime('%d/%m/%Y')})"
            ),
            details={"earliest_borrow_date": earliest_borrow_date.isoformat()},
        )

    copies_by_edition: dict[int, list[BookCopy]] = defaultdict(list)
    for copy_obj in locked_copies_rows:
        copies_by_edition[int(copy_obj.edition_id)].append(copy_obj)

    removed_edition_ids: set[int] = set()
    for eid, (detail, _edition) in details_by_edition.items():
        target_qty = final_qty_by_edition[eid]
        current_qty = int(detail.quantity)
        edition_copies = copies_by_edition.get(eid, [])
        removable = sorted(
            [
                c
                for c in edition_copies
                if c.status == BookCopyStatus.AVAILABLE.value and int(c.id) not in borrowed_copy_ids
            ],
            key=lambda c: int(c.id),
            reverse=True,
        )
        locked_count = len(edition_copies) - len(removable)

        if target_qty < locked_count:
            await db.rollback()
            raise AppError(
                status_code=status.HTTP_409_CONFLICT,
                code="BOOK_RECEIPT_QUANTITY_BELOW_LOCKED",
                message=(
                    f"Ấn bản #{eid} đã có {locked_count} cuốn phát sinh giao dịch mượn hoặc "
                    f"ngừng lưu hành, số lượng tối thiểu phải là {locked_count}"
                ),
                details={"edition_id": eid, "locked_copy_count": locked_count},
            )

        if target_qty == 0:
            to_delete_ids = [int(c.id) for c in removable]
            if to_delete_ids:
                await db.execute(delete(BookCopy).where(BookCopy.id.in_(to_delete_ids)))
            await db.execute(
                delete(BookReceiptDetail).where(
                    BookReceiptDetail.receipt_id == receipt.id,
                    BookReceiptDetail.edition_id == eid,
                )
            )
            removed_edition_ids.add(eid)
        elif target_qty < current_qty:
            shrink_count = current_qty - target_qty
            to_delete_ids = [int(c.id) for c in removable[:shrink_count]]
            await db.execute(delete(BookCopy).where(BookCopy.id.in_(to_delete_ids)))
            detail.quantity = target_qty
        elif target_qty > current_qty:
            add_count = target_qty - current_qty
            detail.quantity = target_qty
            remaining = add_count
            while remaining > 0:
                batch_size = min(remaining, BOOK_COPY_INSERT_BATCH_SIZE)
                batch_rows = [
                    {
                        "edition_id": eid,
                        "receipt_id": receipt.id,
                        "status": BookCopyStatus.AVAILABLE.value,
                    }
                    for _ in range(batch_size)
                ]
                await db.execute(insert(BookCopy).values(batch_rows))
                remaining -= batch_size

    for eid, (target_pub, target_year, target_price) in edition_meta_updates.items():
        _detail, edition = details_by_edition[eid]
        edition.publisher = target_pub
        edition.publish_year = target_year
        edition.price = target_price

    receipt.receipt_date = payload.receipt_date
    try:
        await db.flush()
    except IntegrityError as exc:
        await db.rollback()
        if get_pg_error_code(exc) == PG_UNIQUE_VIOLATION:
            raise AppError(
                status_code=status.HTTP_409_CONFLICT,
                code="DUPLICATE_BOOK_EDITION",
                message=Messages.BOOK_EDITION_DUPLICATE,
            ) from exc
        raise

    # Create brand-new `SACH` editions for shared lines split to new (NXB, NamXB, TriGia).
    for old_eid, (btitle_id, target_pub, target_year, target_price) in (
        split_new_meta_by_edition.items()
    ):
        new_edition = BookEdition(
            book_title_id=btitle_id,
            publisher=target_pub,
            publish_year=target_year,
            price=target_price,
        )
        db.add(new_edition)
        try:
            await db.flush()
        except IntegrityError as exc:
            await db.rollback()
            if get_pg_error_code(exc) == PG_UNIQUE_VIOLATION:
                raise AppError(
                    status_code=status.HTTP_409_CONFLICT,
                    code="DUPLICATE_BOOK_EDITION",
                    message=Messages.BOOK_EDITION_DUPLICATE,
                ) from exc
            raise
        merge_target_by_edition[old_eid] = int(new_edition.id)

    # Merge or split receipt lines into their target `SACH` editions.
    for old_eid, raw_target_eid in merge_target_by_edition.items():
        moved_qty = final_qty_by_edition.get(old_eid, 0)
        if moved_qty <= 0:
            continue
        target_eid = raw_target_eid
        seen_chain = {old_eid}
        while target_eid in merge_target_by_edition and target_eid not in seen_chain:
            seen_chain.add(target_eid)
            target_eid = merge_target_by_edition[target_eid]
        if target_eid == old_eid:
            continue

        # 1. Ensure target `(maphieunhap, masach)` exists in `ctphieunhap` FIRST (FK requirement).
        existing_target_detail = await db.scalar(
            select(BookReceiptDetail).where(
                BookReceiptDetail.receipt_id == receipt.id,
                BookReceiptDetail.edition_id == target_eid,
            )
        )
        if existing_target_detail is not None:
            existing_target_detail.quantity = int(existing_target_detail.quantity) + moved_qty
        else:
            db.add(
                BookReceiptDetail(
                    receipt_id=receipt.id,
                    edition_id=target_eid,
                    quantity=moved_qty,
                )
            )
        await db.flush()

        # 2. Move physical copies from `(receipt, old_eid)` -> `(receipt, target_eid)`.
        await db.execute(
            update(BookCopy)
            .where(BookCopy.receipt_id == receipt.id, BookCopy.edition_id == old_eid)
            .values(edition_id=target_eid)
        )
        await db.flush()

        # 3. Remove now-empty old `ctphieunhap` line so orphan `sach` can be cleaned up.
        await db.execute(
            delete(BookReceiptDetail).where(
                BookReceiptDetail.receipt_id == receipt.id,
                BookReceiptDetail.edition_id == old_eid,
            )
        )
        removed_edition_ids.add(old_eid)
        removed_edition_ids.discard(target_eid)
        await db.flush()

    await _cleanup_orphan_editions(db, removed_edition_ids)
    await db.commit()

    return await get_book_receipt_detail(db, receipt_id)


async def delete_book_receipt(db: AsyncSession, receipt_id: int) -> str:
    """Cancel a book intake receipt when all generated copies are unused & available (MH12)."""
    _validate_positive_int32(receipt_id, Messages.BOOK_RECEIPT_NOT_FOUND)

    receipt = await db.scalar(
        select(BookReceiptSlip).where(BookReceiptSlip.id == receipt_id).with_for_update()
    )
    if receipt is None:
        await db.rollback()
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="NOT_FOUND",
            message=Messages.BOOK_RECEIPT_NOT_FOUND,
        )

    copies = (
        await db.scalars(
            select(BookCopy)
            .where(BookCopy.receipt_id == receipt.id)
            .order_by(BookCopy.id.asc())
            .with_for_update()
        )
    ).all()

    all_copy_ids = [int(c.id) for c in copies]
    borrowed_copy_ids: set[int] = set()
    if all_copy_ids:
        borrowed_rows = (
            await db.scalars(
                select(BorrowDetail.copy_id)
                .where(BorrowDetail.copy_id.in_(all_copy_ids))
                .distinct()
            )
        ).all()
        borrowed_copy_ids = {int(cid) for cid in borrowed_rows}

    locked_count = sum(
        1
        for c in copies
        if c.status != BookCopyStatus.AVAILABLE.value or int(c.id) in borrowed_copy_ids
    )
    if locked_count > 0:
        await db.rollback()
        raise AppError(
            status_code=status.HTTP_409_CONFLICT,
            code="BOOK_RECEIPT_DELETE_RESTRICTED",
            message=(
                f"{Messages.BOOK_RECEIPT_DELETE_RESTRICTED} "
                f"({locked_count} cuốn đã sử dụng)"
            ),
            details={"locked_copies": locked_count},
        )

    edition_ids = {
        int(eid)
        for eid in (
            await db.scalars(
                select(BookReceiptDetail.edition_id).where(
                    BookReceiptDetail.receipt_id == receipt.id
                )
            )
        ).all()
    }

    await db.execute(delete(BookCopy).where(BookCopy.receipt_id == receipt.id))
    await db.flush()
    await db.execute(
        delete(BookReceiptDetail).where(BookReceiptDetail.receipt_id == receipt.id)
    )
    await db.flush()
    await db.execute(delete(BookReceiptSlip).where(BookReceiptSlip.id == receipt.id))
    await db.flush()
    await _cleanup_orphan_editions(db, edition_ids)
    await db.commit()

    return Messages.BOOK_RECEIPT_DELETE_SUCCESS


# --- Book Edition Stock Inventory & Update (`SACH`, MH09, YC5 & YC4) ---


async def list_book_edition_inventory(
    db: AsyncSession,
    *,
    edition_id: int | None = None,
    title: str | None = None,
    genre_id: int | None = None,
    author_id: int | None = None,
    stock_status: str | None = None,
) -> BookEditionInventoryListResponse:
    """Aggregate physical copy stock counts per published `SACH` edition (MH09, YC5)."""
    available_expr = func.coalesce(
        func.sum(case((BookCopy.status == BookCopyStatus.AVAILABLE.value, 1), else_=0)),
        0,
    )
    borrowed_expr = func.coalesce(
        func.sum(case((BookCopy.status == BookCopyStatus.BORROWED.value, 1), else_=0)),
        0,
    )
    retired_expr = func.coalesce(
        func.sum(case((BookCopy.status == BookCopyStatus.RETIRED.value, 1), else_=0)),
        0,
    )
    copy_borrowed_history = exists(
        select(1).where(BorrowDetail.copy_id == BookCopy.id)
    )
    locked_expr = func.coalesce(
        func.sum(
            case(
                (BookCopy.status != BookCopyStatus.AVAILABLE.value, 1),
                (copy_borrowed_history, 1),
                else_=0,
            )
        ),
        0,
    )
    total_expr = func.count(BookCopy.id)

    stmt = (
        select(
            BookEdition.id,
            BookTitle.id,
            BookTitle.title,
            Genre.name,
            BookEdition.publisher,
            BookEdition.publish_year,
            BookEdition.price,
            total_expr,
            available_expr,
            borrowed_expr,
            retired_expr,
            locked_expr,
            func.min(BookReceiptSlip.receipt_date),
        )
        .join(BookTitle, BookEdition.book_title_id == BookTitle.id)
        .join(Genre, BookTitle.genre_id == Genre.id)
        .outerjoin(BookCopy, BookCopy.edition_id == BookEdition.id)
        .outerjoin(BookReceiptSlip, BookCopy.receipt_id == BookReceiptSlip.id)
        .group_by(
            BookEdition.id,
            BookTitle.id,
            BookTitle.title,
            Genre.name,
            BookEdition.publisher,
            BookEdition.publish_year,
            BookEdition.price,
        )
        .order_by(BookEdition.id.asc())
    )

    if edition_id is not None:
        stmt = stmt.where(BookEdition.id == edition_id)
    if title is not None:
        trimmed = normalize_collapsed_whitespace(title)
        if trimmed:
            stmt = stmt.where(_match_vietnamese_substring(BookTitle.title, trimmed))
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
    if stock_status == "in_stock":
        stmt = stmt.having(available_expr > 0)
    elif stock_status == "out_of_stock":
        stmt = stmt.having(available_expr == 0)

    rows = (await db.execute(stmt)).all()
    title_ids = {int(row[1]) for row in rows}
    authors_by_title = await _load_authors_by_title_ids(db, title_ids)

    items: list[BookEditionInventoryItemResponse] = []
    sum_copies = 0
    sum_available = 0
    sum_borrowed = 0
    sum_retired = 0

    for (
        row_edition_id,
        row_title_id,
        row_title,
        row_genre_name,
        row_publisher,
        row_publish_year,
        row_price,
        row_total,
        row_available,
        row_borrowed,
        row_retired,
        row_locked,
        row_earliest_receipt,
    ) in rows:
        t_cnt = int(row_total)
        a_cnt = int(row_available)
        b_cnt = int(row_borrowed)
        r_cnt = int(row_retired)
        l_cnt = int(row_locked)
        sum_copies += t_cnt
        sum_available += a_cnt
        sum_borrowed += b_cnt
        sum_retired += r_cnt
        items.append(
            BookEditionInventoryItemResponse(
                edition_id=int(row_edition_id),
                book_title_id=int(row_title_id),
                title=row_title,
                genre_name=row_genre_name,
                authors=[a.name for a in authors_by_title.get(int(row_title_id), [])],
                publisher=row_publisher,
                publish_year=int(row_publish_year),
                price=int(row_price),
                total_copies=t_cnt,
                available_copies=a_cnt,
                borrowed_copies=b_cnt,
                retired_copies=r_cnt,
                locked_copies=l_cnt,
                can_delete=l_cnt == 0,
                earliest_receipt_date=row_earliest_receipt,
            )
        )

    return BookEditionInventoryListResponse(
        items=items,
        total_editions=len(items),
        total_copies=sum_copies,
        total_available=sum_available,
        total_borrowed=sum_borrowed,
        total_retired=sum_retired,
    )


async def update_book_edition(
    db: AsyncSession,
    edition_id: int,
    payload: BookEditionUpdateRequest,
) -> BookEditionInventoryItemResponse:
    """Update published `SACH` edition metadata obeying QĐ4 & duplicate-edition guards (YC4)."""
    _validate_positive_int32(edition_id, Messages.BOOK_EDITION_NOT_FOUND)

    normalized_publisher = normalize_collapsed_whitespace(payload.publisher)
    if not normalized_publisher or len(normalized_publisher) > MAX_PUBLISHER_LENGTH:
        raise AppError(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="INVALID_PUBLISHER",
            message=Messages.BOOK_RECEIPT_PUBLISHER_INVALID,
        )

    if payload.price < 1 or payload.price > MAX_BOOK_PRICE:
        raise AppError(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="INVALID_PRICE",
            message=Messages.BOOK_RECEIPT_PRICE_INVALID,
        )

    edition = await db.scalar(
        select(BookEdition).where(BookEdition.id == edition_id).with_for_update()
    )
    if edition is None:
        await db.rollback()
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="NOT_FOUND",
            message=Messages.BOOK_EDITION_NOT_FOUND,
        )

    earliest_receipt_date = await db.scalar(
        select(func.min(BookReceiptSlip.receipt_date))
        .join(BookReceiptDetail, BookReceiptDetail.receipt_id == BookReceiptSlip.id)
        .where(BookReceiptDetail.edition_id == edition.id)
    )
    reference_year = (
        earliest_receipt_date.year if earliest_receipt_date is not None else get_today().year
    )
    try:
        params = await get_settings_map(db)
        validate_publish_year_rule(
            publish_year=payload.publish_year,
            receipt_year=reference_year,
            max_publish_year_gap=int(params[ParamKey.MAX_PUBLISH_YEAR_GAP]),
        )
    except AppError:
        await db.rollback()
        raise

    price_decimal = Decimal(payload.price)
    duplicate_id = await db.scalar(
        select(BookEdition.id).where(
            BookEdition.book_title_id == edition.book_title_id,
            func.lower(BookEdition.publisher) == normalized_publisher.lower(),
            BookEdition.publish_year == payload.publish_year,
            BookEdition.price == price_decimal,
            BookEdition.id != edition.id,
        )
    )
    if duplicate_id is not None:
        await db.rollback()
        raise AppError(
            status_code=status.HTTP_409_CONFLICT,
            code="DUPLICATE_BOOK_EDITION",
            message=Messages.BOOK_EDITION_DUPLICATE,
            details={"existing_edition_id": int(duplicate_id)},
        )

    edition.publisher = normalized_publisher
    edition.publish_year = payload.publish_year
    edition.price = price_decimal

    try:
        await db.commit()
    except IntegrityError as exc:
        await db.rollback()
        if get_pg_error_code(exc) == PG_UNIQUE_VIOLATION:
            raise AppError(
                status_code=status.HTTP_409_CONFLICT,
                code="DUPLICATE_BOOK_EDITION",
                message=Messages.BOOK_EDITION_DUPLICATE,
            ) from exc
        raise

    refreshed = await list_book_edition_inventory(db, edition_id=edition.id)
    return refreshed.items[0]


async def delete_book_edition(db: AsyncSession, edition_id: int) -> str:
    """Hard-delete a `SACH` edition when zero copies have circulation/retirement history (YC4)."""
    _validate_positive_int32(edition_id, Messages.BOOK_EDITION_NOT_FOUND)

    edition = await db.scalar(
        select(BookEdition).where(BookEdition.id == edition_id).with_for_update()
    )
    if edition is None:
        await db.rollback()
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="NOT_FOUND",
            message=Messages.BOOK_EDITION_NOT_FOUND,
        )

    copies = (
        await db.scalars(
            select(BookCopy)
            .where(BookCopy.edition_id == edition.id)
            .order_by(BookCopy.id.asc())
            .with_for_update()
        )
    ).all()
    copy_ids = [int(c.id) for c in copies]
    borrowed_copy_ids: set[int] = set()
    if copy_ids:
        borrowed_rows = (
            await db.scalars(
                select(BorrowDetail.copy_id)
                .where(BorrowDetail.copy_id.in_(copy_ids))
                .distinct()
            )
        ).all()
        borrowed_copy_ids = {int(cid) for cid in borrowed_rows}

    locked_count = sum(
        1
        for c in copies
        if c.status != BookCopyStatus.AVAILABLE.value or int(c.id) in borrowed_copy_ids
    )
    if locked_count > 0:
        await db.rollback()
        raise AppError(
            status_code=status.HTTP_409_CONFLICT,
            code="BOOK_EDITION_DELETE_RESTRICTED",
            message=(
                f"{Messages.BOOK_EDITION_DELETE_RESTRICTED} "
                f"({locked_count} cuốn đã sử dụng)"
            ),
            details={"locked_copies": locked_count},
        )

    affected_receipt_ids = {
        int(rid)
        for rid in (
            await db.scalars(
                select(BookReceiptDetail.receipt_id)
                .where(BookReceiptDetail.edition_id == edition.id)
                .distinct()
            )
        ).all()
    }

    if copy_ids:
        await db.execute(delete(BookCopy).where(BookCopy.id.in_(copy_ids)))
        await db.flush()
    await db.execute(
        delete(BookReceiptDetail).where(BookReceiptDetail.edition_id == edition.id)
    )
    await db.flush()
    await db.execute(delete(BookEdition).where(BookEdition.id == edition.id))
    await db.flush()

    if affected_receipt_ids:
        still_used_receipts = {
            int(rid)
            for rid in (
                await db.scalars(
                    select(BookReceiptDetail.receipt_id)
                    .where(BookReceiptDetail.receipt_id.in_(affected_receipt_ids))
                    .distinct()
                )
            ).all()
        }
        empty_receipt_ids = affected_receipt_ids - still_used_receipts
        if empty_receipt_ids:
            await db.execute(
                delete(BookReceiptSlip).where(BookReceiptSlip.id.in_(empty_receipt_ids))
            )

    await db.commit()
    return Messages.BOOK_EDITION_DELETE_SUCCESS
