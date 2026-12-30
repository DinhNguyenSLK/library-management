"""Domain service for Reader Management (YC1–YC3, MH04–MH08, `DOCGIA` & `PHIEUGIAHAN`)."""

import re
from datetime import date
from decimal import Decimal

from dateutil.relativedelta import relativedelta
from email_validator import EmailNotValidError, validate_email
from fastapi import status
from sqlalchemy import and_, case, delete, func, or_, select, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.constants import (
    MAX_ADDRESS_LENGTH,
    MAX_EMAIL_LENGTH,
    MAX_FULL_NAME_LENGTH,
    MAX_INTEGER_STR_LEN,
    MAX_PG_INT32,
    FunctionId,
    Messages,
    ParamKey,
    ReturnCondition,
)
from app.core.errors import AppError
from app.core.text_utils import (
    has_vietnamese_accents,
    normalize_single_line,
    sql_unaccent_lower,
    strip_vietnamese_accents,
)
from app.core.timezone import get_today
from app.db.errors import (
    PG_FOREIGN_KEY_VIOLATION,
    escape_like_pattern,
    get_pg_error_code,
)
from app.models import (
    BookCopy,
    BookEdition,
    BookTitle,
    BorrowDetail,
    BorrowSlip,
    CardRenewalSlip,
    FineReceipt,
    LossDamageRecord,
    Reader,
    ReaderType,
    ReturnSlip,
)
from app.schemas.readers import (
    BorrowStatusFilter,
    CardStatusFilter,
    DebtStatusFilter,
    ReaderActiveLoanItemResponse,
    ReaderCreateRequest,
    ReaderDetailResponse,
    ReaderDuplicateCheckRequest,
    ReaderDuplicateCheckResponse,
    ReaderDuplicateMatchResponse,
    ReaderFineHistoryItemResponse,
    ReaderListResponse,
    ReaderLoanHistoryItemResponse,
    ReaderLookupItemResponse,
    ReaderLookupListResponse,
    ReaderRenewalHistoryItemResponse,
    ReaderResponse,
    ReaderSummaryResponse,
    ReaderTransactionCounts,
    ReaderUpdateRequest,
    RenewalContextReader,
    RenewalContextResponse,
    RenewalCreateRequest,
    RenewalDetailResponse,
    RenewalListResponse,
    RenewalPolicyParams,
    RenewalResponse,
    RenewalUpdateRequest,
)
from app.services.settings_service import get_settings_map

_DIGITS_ONLY_PATTERN = re.compile(r"^(?:DG)?([0-9]+)$", re.IGNORECASE | re.ASCII)
_LOOKUP_LIMIT = 50
_DUPLICATE_CHECK_LIMIT = 10


def calculate_completed_age(birth_date: date, reference_date: date) -> int:
    """Compute completed-year age ("số năm tròn") from `birth_date` to `reference_date`.

    For leap-day birthdays (Feb 29) in a non-leap year, Feb 28 has `(2, 28) < (2, 29)` so the
    completed year increments on Mar 1.
    """
    before_birthday = (reference_date.month, reference_date.day) < (
        birth_date.month,
        birth_date.day,
    )
    return reference_date.year - birth_date.year - (1 if before_birthday else 0)


def add_months_clamped(base_date: date, months: int) -> date:
    """Add calendar months with end-of-month clamping (Formulas 2.1 and 2.2)."""
    try:
        return base_date + relativedelta(months=months)
    except (OverflowError, ValueError) as exc:
        raise AppError(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="DATE_OVERFLOW",
            message=Messages.DATE_OVERFLOW,
        ) from exc


def _validate_positive_int32(reader_id: int, not_found_message: str) -> None:
    if reader_id < 1 or reader_id > MAX_PG_INT32:
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="NOT_FOUND",
            message=not_found_message,
        )


def _normalize_full_name(raw: str) -> str:
    trimmed = normalize_single_line(raw)
    if not trimmed or len(trimmed) > MAX_FULL_NAME_LENGTH:
        raise AppError(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="INVALID_FULL_NAME",
            message=Messages.FULL_NAME_INVALID,
        )
    return trimmed


def _normalize_address(raw: str) -> str:
    trimmed = normalize_single_line(raw)
    if not trimmed or len(trimmed) > MAX_ADDRESS_LENGTH:
        raise AppError(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="INVALID_ADDRESS",
            message=Messages.READER_ADDRESS_INVALID,
        )
    return trimmed


def _normalize_email(raw: str) -> str:
    trimmed = normalize_single_line(raw)
    if not trimmed or len(trimmed) > MAX_EMAIL_LENGTH:
        raise AppError(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="INVALID_EMAIL",
            message=Messages.READER_EMAIL_INVALID,
        )
    try:
        validate_email(trimmed, check_deliverability=False, test_environment=True)
    except EmailNotValidError as exc:
        raise AppError(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="INVALID_EMAIL",
            message=Messages.READER_EMAIL_INVALID,
        ) from exc
    return trimmed


def _validate_age_bounds(
    *,
    birth_date: date,
    reference_date: date,
    min_age: int,
    max_age: int,
    for_renewal: bool = False,
) -> None:
    age = calculate_completed_age(birth_date, reference_date)
    if age < min_age or age > max_age:
        context_label = "ngày gia hạn" if for_renewal else "ngày lập thẻ"
        raise AppError(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="INVALID_READER_AGE",
            message=(
                f"Tuổi độc giả tại {context_label} phải từ {min_age} đến {max_age} tuổi "
                f"(hiện tính: {age} tuổi)"
            ),
            details={"age": age, "min_age": min_age, "max_age": max_age},
        )


async def _get_reader_type_or_400(db: AsyncSession, reader_type_id: int) -> ReaderType:
    if reader_type_id < 1 or reader_type_id > MAX_PG_INT32:
        raise AppError(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="INVALID_READER_TYPE",
            message=Messages.READER_TYPE_INVALID,
        )
    reader_type = await db.get(ReaderType, reader_type_id)
    if reader_type is None:
        raise AppError(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="INVALID_READER_TYPE",
            message=Messages.READER_TYPE_INVALID,
        )
    return reader_type


async def _get_transaction_counts(db: AsyncSession, reader_id: int) -> ReaderTransactionCounts:
    renewals = (
        await db.scalar(
            select(func.count()).select_from(CardRenewalSlip).where(
                CardRenewalSlip.reader_id == reader_id
            )
        )
        or 0
    )
    borrows = (
        await db.scalar(
            select(func.count()).select_from(BorrowSlip).where(BorrowSlip.reader_id == reader_id)
        )
        or 0
    )
    returns = (
        await db.scalar(
            select(func.count()).select_from(ReturnSlip).where(ReturnSlip.reader_id == reader_id)
        )
        or 0
    )
    fines = (
        await db.scalar(
            select(func.count()).select_from(FineReceipt).where(
                FineReceipt.reader_id == reader_id
            )
        )
        or 0
    )
    return ReaderTransactionCounts(
        renewals=int(renewals),
        borrows=int(borrows),
        returns=int(returns),
        fines=int(fines),
    )


def _build_reader_keyword_predicate(keyword: str):
    """Match reader name per-token (mixed accented/unaccented) or email substring."""
    tokens = keyword.split()
    name_clauses = []
    for tok in tokens:
        if has_vietnamese_accents(tok):
            escaped_tok = escape_like_pattern(tok)
            name_clauses.append(Reader.full_name.ilike(f"%{escaped_tok}%", escape="\\"))
        else:
            folded_tok = escape_like_pattern(strip_vietnamese_accents(tok).lower())
            name_clauses.append(
                sql_unaccent_lower(Reader.full_name).like(f"%{folded_tok}%", escape="\\")
            )
    name_predicate = and_(*name_clauses) if len(name_clauses) > 1 else name_clauses[0]

    escaped_email = escape_like_pattern(keyword.lower())
    email_predicate = func.lower(Reader.email).like(f"%{escaped_email}%", escape="\\")
    return or_(name_predicate, email_predicate)


def _to_reader_response(reader: Reader, reader_type_name: str) -> ReaderResponse:
    return ReaderResponse(
        id=reader.id,
        full_name=reader.full_name,
        reader_type_id=reader.reader_type_id,
        reader_type_name=reader_type_name,
        birth_date=reader.birth_date,
        address=reader.address,
        email=reader.email,
        card_created_date=reader.card_created_date,
        card_expiry_date=reader.card_expiry_date,
        total_debt=int(reader.total_debt),
    )


async def search_readers(
    db: AsyncSession,
    *,
    reader_id: int | None = None,
    full_name: str | None = None,
    reader_type_id: int | None = None,
    card_status: CardStatusFilter | None = None,
    debt_status: DebtStatusFilter | None = None,
    borrow_status: BorrowStatusFilter | None = None,
    include_borrow_counts: bool = False,
) -> ReaderListResponse:
    """Search readers using AND filters for MH04 / Form BM3 with RBAC-gated borrow counts."""
    today = get_today()

    if include_borrow_counts:
        borrow_counts_subq = (
            select(
                BorrowSlip.reader_id.label("reader_id"),
                func.count(BorrowDetail.id).label("active_borrow_count"),
                func.coalesce(
                    func.sum(case((BorrowSlip.due_date < today, 1), else_=0)),
                    0,
                ).label("overdue_borrow_count"),
            )
            .select_from(BorrowDetail)
            .join(BorrowSlip, BorrowDetail.borrow_slip_id == BorrowSlip.id)
            .where(BorrowDetail.return_slip_id.is_(None))
            .group_by(BorrowSlip.reader_id)
            .subquery()
        )
        active_cnt_expr = func.coalesce(borrow_counts_subq.c.active_borrow_count, 0)
        overdue_cnt_expr = func.coalesce(borrow_counts_subq.c.overdue_borrow_count, 0)
        stmt = (
            select(
                Reader,
                ReaderType.name,
                active_cnt_expr.label("active_borrow_count"),
                overdue_cnt_expr.label("overdue_borrow_count"),
            )
            .join(ReaderType, Reader.reader_type_id == ReaderType.id)
            .outerjoin(borrow_counts_subq, Reader.id == borrow_counts_subq.c.reader_id)
            .order_by(Reader.id.asc())
        )
        if borrow_status == "borrowing":
            stmt = stmt.where(active_cnt_expr > 0)
        elif borrow_status == "overdue":
            stmt = stmt.where(overdue_cnt_expr > 0)
        elif borrow_status == "none":
            stmt = stmt.where(active_cnt_expr == 0)
    else:
        stmt = (
            select(Reader, ReaderType.name)
            .join(ReaderType, Reader.reader_type_id == ReaderType.id)
            .order_by(Reader.id.asc())
        )

    if reader_id is not None:
        stmt = stmt.where(Reader.id == reader_id)
    if full_name is not None:
        trimmed_name = normalize_single_line(full_name)
        if trimmed_name:
            stmt = stmt.where(_build_reader_keyword_predicate(trimmed_name))
    if reader_type_id is not None:
        stmt = stmt.where(Reader.reader_type_id == reader_type_id)
    if card_status == "valid":
        stmt = stmt.where(Reader.card_expiry_date >= today)
    elif card_status == "expired":
        stmt = stmt.where(Reader.card_expiry_date < today)
    if debt_status == "has_debt":
        stmt = stmt.where(Reader.total_debt > 0)
    elif debt_status == "no_debt":
        stmt = stmt.where(Reader.total_debt == 0)

    rows = (await db.execute(stmt)).all()
    if include_borrow_counts:
        items = [
            ReaderSummaryResponse(
                id=reader.id,
                full_name=reader.full_name,
                reader_type_id=reader.reader_type_id,
                reader_type_name=type_name,
                birth_date=reader.birth_date,
                email=reader.email,
                card_expiry_date=reader.card_expiry_date,
                total_debt=int(reader.total_debt),
                active_borrow_count=int(active_cnt),
                overdue_borrow_count=int(overdue_cnt),
            )
            for reader, type_name, active_cnt, overdue_cnt in rows
        ]
    else:
        items = [
            ReaderSummaryResponse(
                id=reader.id,
                full_name=reader.full_name,
                reader_type_id=reader.reader_type_id,
                reader_type_name=type_name,
                birth_date=reader.birth_date,
                email=reader.email,
                card_expiry_date=reader.card_expiry_date,
                total_debt=int(reader.total_debt),
            )
            for reader, type_name in rows
        ]
    return ReaderListResponse(items=items, total=len(items))


async def lookup_readers(db: AsyncSession, *, q: str) -> ReaderLookupListResponse:
    """Lookup readers by exact `MaDocGia` (digits or `DG`-prefixed) or substring `HoTen`."""
    trimmed = normalize_single_line(q)
    if not trimmed:
        return ReaderLookupListResponse(items=[])

    stmt = select(Reader).order_by(Reader.id.asc()).limit(_LOOKUP_LIMIT)
    match = _DIGITS_ONLY_PATTERN.match(trimmed)
    if match is not None:
        digits = match.group(1)
        if len(digits) > MAX_INTEGER_STR_LEN:
            return ReaderLookupListResponse(items=[])
        numeric_id = int(digits)
        if numeric_id < 1 or numeric_id > MAX_PG_INT32:
            return ReaderLookupListResponse(items=[])
        stmt = stmt.where(Reader.id == numeric_id)
    else:
        stmt = stmt.where(_build_reader_keyword_predicate(trimmed))

    rows = sorted(
        (await db.scalars(stmt)).all(),
        key=lambda r: (
            strip_vietnamese_accents(r.full_name).lower(),
            r.full_name.lower(),
            r.id,
        ),
    )
    return ReaderLookupListResponse(
        items=[
            ReaderLookupItemResponse(
                id=reader.id,
                full_name=reader.full_name,
                birth_date=reader.birth_date,
                email=reader.email,
                card_created_date=reader.card_created_date,
                card_expiry_date=reader.card_expiry_date,
                total_debt=int(reader.total_debt),
            )
            for reader in rows
        ]
    )


async def check_duplicate_readers(
    db: AsyncSession,
    payload: ReaderDuplicateCheckRequest,
) -> ReaderDuplicateCheckResponse:
    """Find existing readers sharing normalized email or (full name + birth date) (MH05)."""
    full_name = _normalize_full_name(payload.full_name)
    email = _normalize_email(payload.email)
    full_name_lower = full_name.lower()
    email_lower = email.lower()

    match_condition = or_(
        func.lower(Reader.email) == email_lower,
        (func.lower(Reader.full_name) == full_name_lower)
        & (Reader.birth_date == payload.birth_date),
    )

    total = int(
        (await db.scalar(select(func.count()).select_from(Reader).where(match_condition))) or 0
    )
    if total == 0:
        return ReaderDuplicateCheckResponse(items=[], total=0)

    stmt = (
        select(Reader, ReaderType.name)
        .join(ReaderType, Reader.reader_type_id == ReaderType.id)
        .where(match_condition)
        .order_by(Reader.id.asc())
        .limit(_DUPLICATE_CHECK_LIMIT)
    )
    rows = (await db.execute(stmt)).all()
    items = [
        ReaderDuplicateMatchResponse(
            id=reader.id,
            full_name=reader.full_name,
            reader_type_name=type_name,
            birth_date=reader.birth_date,
            email=reader.email,
            card_expiry_date=reader.card_expiry_date,
            matched_email=reader.email.lower() == email_lower,
            matched_name_and_birth_date=(
                reader.full_name.lower() == full_name_lower
                and reader.birth_date == payload.birth_date
            ),
        )
        for reader, type_name in rows
    ]
    return ReaderDuplicateCheckResponse(items=items, total=total)


async def _ensure_unique_reader_email(
    db: AsyncSession,
    email: str,
    *,
    exclude_reader_id: int | None = None,
) -> None:
    """Enforce case-insensitive email uniqueness across `DOCGIA` with advisory lock."""
    email_lower = email.lower()
    await db.execute(
        text("SELECT pg_advisory_xact_lock(hashtextextended(:lock_key, 0))"),
        {"lock_key": f"docgia_email:{email_lower}"},
    )
    stmt = select(Reader.id, Reader.full_name).where(func.lower(Reader.email) == email_lower)
    if exclude_reader_id is not None:
        stmt = stmt.where(Reader.id != exclude_reader_id)
    existing = (await db.execute(stmt.limit(1))).first()
    if existing is not None:
        dup_id, dup_name = existing
        await db.rollback()
        raise AppError(
            status_code=status.HTTP_409_CONFLICT,
            code="DUPLICATE_READER_EMAIL",
            message=(
                f"Email '{email}' đã được đăng ký cho độc giả khác "
                f"(#{dup_id} – {dup_name}), không thể sử dụng trùng lặp"
            ),
            details={"existing_reader_id": int(dup_id), "existing_reader_name": dup_name},
        )


async def create_reader(db: AsyncSession, payload: ReaderCreateRequest) -> ReaderResponse:
    """Create a new reader card (YC1, MH05, BM1, "QĐ1", Formula 2.1)."""
    full_name = _normalize_full_name(payload.full_name)
    address = _normalize_address(payload.address)
    email = _normalize_email(payload.email)

    today = get_today()
    if payload.card_created_date > today:
        raise AppError(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="FUTURE_DATE_NOT_ALLOWED",
            message=Messages.READER_CARD_CREATED_FUTURE,
        )
    if payload.birth_date > payload.card_created_date:
        raise AppError(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="BIRTH_DATE_AFTER_CREATED",
            message=Messages.READER_BIRTH_AFTER_CREATED,
        )

    reader_type = await _get_reader_type_or_400(db, payload.reader_type_id)
    try:
        params = await get_settings_map(db)
    except AppError:
        await db.rollback()
        raise
    min_age = int(params[ParamKey.MIN_AGE])
    max_age = int(params[ParamKey.MAX_AGE])
    card_months = int(params[ParamKey.CARD_VALIDITY_MONTHS])

    _validate_age_bounds(
        birth_date=payload.birth_date,
        reference_date=payload.card_created_date,
        min_age=min_age,
        max_age=max_age,
        for_renewal=False,
    )

    await _ensure_unique_reader_email(db, email)

    expiry_date = add_months_clamped(payload.card_created_date, card_months)
    reader = Reader(
        full_name=full_name,
        reader_type_id=reader_type.id,
        birth_date=payload.birth_date,
        address=address,
        email=email,
        card_created_date=payload.card_created_date,
        card_expiry_date=expiry_date,
        total_debt=Decimal("0"),
    )
    db.add(reader)
    try:
        await db.commit()
    except IntegrityError as exc:
        await db.rollback()
        if get_pg_error_code(exc) == PG_FOREIGN_KEY_VIOLATION:
            raise AppError(
                status_code=status.HTTP_400_BAD_REQUEST,
                code="INVALID_READER_TYPE",
                message=Messages.READER_TYPE_INVALID,
            ) from exc
        raise
    await db.refresh(reader)
    return _to_reader_response(reader, reader_type.name)


READER_ACTIVE_LOANS_PERMISSION_IDS: frozenset[int] = frozenset(
    {
        int(FunctionId.SEARCH_BOOKS),
        int(FunctionId.BORROW_BOOKS),
        int(FunctionId.RETURN_BOOKS),
    }
)


async def get_reader_detail(
    db: AsyncSession,
    reader_id: int,
    *,
    include_active_loans: bool = False,
    include_renewal_history: bool = False,
    include_fine_history: bool = False,
) -> ReaderDetailResponse:
    """Fetch full reader details plus `can_delete`, tx counts, and RBAC-gated activity."""
    _validate_positive_int32(reader_id, Messages.READER_NOT_FOUND)

    stmt = (
        select(Reader, ReaderType.name)
        .join(ReaderType, Reader.reader_type_id == ReaderType.id)
        .where(Reader.id == reader_id)
    )
    row = (await db.execute(stmt)).first()
    if row is None:
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="NOT_FOUND",
            message=Messages.READER_NOT_FOUND,
        )
    reader, type_name = row
    counts = await _get_transaction_counts(db, reader.id)
    can_delete = (counts.renewals + counts.borrows + counts.returns + counts.fines) == 0

    active_loans: list[ReaderActiveLoanItemResponse] | None = None
    loan_history: list[ReaderLoanHistoryItemResponse] | None = None
    if include_active_loans:
        today = get_today()
        loan_rows = (
            await db.execute(
                select(
                    BorrowSlip.id,
                    BookCopy.id,
                    BookTitle.title,
                    BorrowSlip.borrow_date,
                    BorrowSlip.due_date,
                )
                .select_from(BorrowDetail)
                .join(BorrowSlip, BorrowDetail.borrow_slip_id == BorrowSlip.id)
                .join(BookCopy, BorrowDetail.copy_id == BookCopy.id)
                .join(BookEdition, BookCopy.edition_id == BookEdition.id)
                .join(BookTitle, BookEdition.book_title_id == BookTitle.id)
                .where(
                    BorrowSlip.reader_id == reader.id,
                    BorrowDetail.return_slip_id.is_(None),
                )
                .order_by(BorrowSlip.due_date.asc(), BookCopy.id.asc())
            )
        ).all()
        active_loans = [
            ReaderActiveLoanItemResponse(
                borrow_slip_id=int(slip_id),
                copy_id=int(copy_id),
                title=title,
                borrow_date=borrow_date,
                due_date=due_date,
                overdue_days=max(0, (today - due_date).days),
            )
            for slip_id, copy_id, title, borrow_date, due_date in loan_rows
        ]

        history_rows = (
            await db.execute(
                select(
                    BorrowSlip.id,
                    BookCopy.id,
                    BookTitle.title,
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
                .join(BookCopy, BorrowDetail.copy_id == BookCopy.id)
                .join(BookEdition, BookCopy.edition_id == BookEdition.id)
                .join(BookTitle, BookEdition.book_title_id == BookTitle.id)
                .outerjoin(ReturnSlip, BorrowDetail.return_slip_id == ReturnSlip.id)
                .outerjoin(
                    LossDamageRecord,
                    LossDamageRecord.borrow_detail_id == BorrowDetail.id,
                )
                .where(BorrowSlip.reader_id == reader.id)
                .order_by(
                    BorrowSlip.borrow_date.desc(),
                    BorrowSlip.id.desc(),
                    BorrowDetail.id.asc(),
                )
            )
        ).all()
        loan_history = []
        for (
            slip_id,
            copy_id,
            title,
            borrow_date,
            due_date,
            return_slip_id,
            return_date,
            late_fine,
            loss_id,
            loss_condition,
            comp_amount,
        ) in history_rows:
            if return_slip_id is None:
                ret_cond = None
                overdue_days = max(0, (today - due_date).days)
            else:
                ret_cond = (
                    loss_condition
                    if loss_condition is not None
                    else ReturnCondition.NORMAL.value
                )
                overdue_days = (
                    max(0, (return_date - due_date).days)
                    if return_date is not None
                    else 0
                )
            loan_history.append(
                ReaderLoanHistoryItemResponse(
                    borrow_slip_id=int(slip_id),
                    copy_id=int(copy_id),
                    title=title,
                    borrow_date=borrow_date,
                    due_date=due_date,
                    return_slip_id=(
                        int(return_slip_id) if return_slip_id is not None else None
                    ),
                    return_date=return_date,
                    return_condition=ret_cond,
                    overdue_days=overdue_days,
                    late_fine=int(late_fine or 0),
                    compensation_amount=int(comp_amount or 0),
                    loss_record_id=int(loss_id) if loss_id is not None else None,
                )
            )

    renewal_history: list[ReaderRenewalHistoryItemResponse] | None = None
    if include_renewal_history:
        renewal_rows = (
            await db.scalars(
                select(CardRenewalSlip)
                .where(CardRenewalSlip.reader_id == reader.id)
                .order_by(
                    CardRenewalSlip.renewal_date.desc(),
                    CardRenewalSlip.id.desc(),
                )
            )
        ).all()
        renewal_history = [
            ReaderRenewalHistoryItemResponse(
                renewal_slip_id=int(item.id),
                renewal_date=item.renewal_date,
                old_expiry_date=item.old_expiry_date,
                new_expiry_date=item.new_expiry_date,
            )
            for item in renewal_rows
        ]

    fine_history: list[ReaderFineHistoryItemResponse] | None = None
    if include_fine_history:
        fine_rows = (
            await db.scalars(
                select(FineReceipt)
                .where(FineReceipt.reader_id == reader.id)
                .order_by(
                    FineReceipt.collection_date.desc(),
                    FineReceipt.id.desc(),
                )
            )
        ).all()
        fine_history = [
            ReaderFineHistoryItemResponse(
                fine_receipt_id=int(item.id),
                collection_date=item.collection_date,
                debt_before=int(item.debt_before),
                amount_collected=int(item.amount_collected),
                remaining_debt=int(item.remaining_debt),
            )
            for item in fine_rows
        ]

    return ReaderDetailResponse(
        id=reader.id,
        full_name=reader.full_name,
        reader_type_id=reader.reader_type_id,
        reader_type_name=type_name,
        birth_date=reader.birth_date,
        address=reader.address,
        email=reader.email,
        card_created_date=reader.card_created_date,
        card_expiry_date=reader.card_expiry_date,
        total_debt=int(reader.total_debt),
        can_delete=can_delete,
        transaction_counts=counts,
        active_loans=active_loans,
        loan_history=loan_history,
        renewal_history=renewal_history,
        fine_history=fine_history,
    )


async def update_reader(
    db: AsyncSession,
    reader_id: int,
    payload: ReaderUpdateRequest,
) -> ReaderResponse:
    """Update editable reader fields while enforcing "QĐ1", "QĐ11", and Formula (2.1).

    Allows changing `card_created_date` (`NgayLapThe`) ONLY when the reader has zero
    referencing transactions across `phieugiahan`, `phieumuon`, `phieutra`, and `phieuthu`
    (`can_delete == true`), serialized under `DOCGIA FOR UPDATE`. When `card_created_date`
    changes, `card_expiry_date` (`NgayHetHan`) is recalculated via Formula (2.1) using the
    current `ThoiHanThe` parameter and age is validated against current "QĐ1" bounds.
    """
    _validate_positive_int32(reader_id, Messages.READER_NOT_FOUND)

    full_name = _normalize_full_name(payload.full_name)
    address = _normalize_address(payload.address)
    email = _normalize_email(payload.email)

    stmt = select(Reader).where(Reader.id == reader_id).with_for_update()
    reader = await db.scalar(stmt)
    if reader is None:
        await db.rollback()
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="NOT_FOUND",
            message=Messages.READER_NOT_FOUND,
        )

    target_card_created_date = (
        payload.card_created_date
        if payload.card_created_date is not None
        else reader.card_created_date
    )
    card_created_date_changed = target_card_created_date != reader.card_created_date
    new_expiry_date: date | None = None

    try:
        if card_created_date_changed:
            counts = await _get_transaction_counts(db, reader.id)
            if (counts.renewals + counts.borrows + counts.returns + counts.fines) > 0:
                raise AppError(
                    status_code=status.HTTP_409_CONFLICT,
                    code="READER_CARD_CREATED_DATE_LOCKED",
                    message=Messages.READER_CARD_CREATED_DATE_LOCKED,
                    details={"transaction_counts": counts.model_dump()},
                )
            if target_card_created_date > get_today():
                raise AppError(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    code="FUTURE_DATE_NOT_ALLOWED",
                    message=Messages.READER_CARD_CREATED_FUTURE,
                )

        if payload.birth_date > target_card_created_date:
            raise AppError(
                status_code=status.HTTP_400_BAD_REQUEST,
                code="BIRTH_DATE_AFTER_CREATED",
                message=Messages.READER_BIRTH_AFTER_CREATED,
            )

        reader_type = await _get_reader_type_or_400(db, payload.reader_type_id)

        # Honor "QĐ11" forward-only policy:
        # - Only re-validate age bounds when `NgaySinh` or `NgayLapThe` changes.
        # - Only recalculate `NgayHetHan` via Formula (2.1) when `NgayLapThe` changes.
        birth_date_changed = payload.birth_date != reader.birth_date
        if birth_date_changed or card_created_date_changed:
            params = await get_settings_map(db)
            min_age = int(params[ParamKey.MIN_AGE])
            max_age = int(params[ParamKey.MAX_AGE])

            _validate_age_bounds(
                birth_date=payload.birth_date,
                reference_date=target_card_created_date,
                min_age=min_age,
                max_age=max_age,
                for_renewal=False,
            )

            if card_created_date_changed:
                card_months = int(params[ParamKey.CARD_VALIDITY_MONTHS])
                new_expiry_date = add_months_clamped(target_card_created_date, card_months)
            else:
                renewal_dates = (
                    await db.scalars(
                        select(CardRenewalSlip.renewal_date)
                        .where(CardRenewalSlip.reader_id == reader.id)
                        .order_by(CardRenewalSlip.renewal_date.asc())
                    )
                ).all()
                for renewal_date in renewal_dates:
                    age = calculate_completed_age(payload.birth_date, renewal_date)
                    if age < min_age or age > max_age:
                        raise AppError(
                            status_code=status.HTTP_400_BAD_REQUEST,
                            code="INVALID_READER_AGE",
                            message=(
                                "Tuổi độc giả tại ngày gia hạn "
                                f"{renewal_date.strftime('%d/%m/%Y')} phải từ {min_age} "
                                f"đến {max_age} tuổi (hiện tính: {age} tuổi)"
                            ),
                            details={
                                "age": age,
                                "min_age": min_age,
                                "max_age": max_age,
                                "reference_date": renewal_date.isoformat(),
                            },
                        )
    except AppError:
        await db.rollback()
        raise

    await _ensure_unique_reader_email(db, email, exclude_reader_id=reader.id)

    reader.full_name = full_name
    reader.reader_type_id = reader_type.id
    reader.birth_date = payload.birth_date
    reader.address = address
    reader.email = email
    if card_created_date_changed and new_expiry_date is not None:
        reader.card_created_date = target_card_created_date
        reader.card_expiry_date = new_expiry_date

    try:
        await db.commit()
    except IntegrityError as exc:
        await db.rollback()
        if get_pg_error_code(exc) == PG_FOREIGN_KEY_VIOLATION:
            raise AppError(
                status_code=status.HTTP_400_BAD_REQUEST,
                code="INVALID_READER_TYPE",
                message=Messages.READER_TYPE_INVALID,
            ) from exc
        raise
    await db.refresh(reader)
    return _to_reader_response(reader, reader_type.name)


async def delete_reader(db: AsyncSession, reader_id: int) -> str:
    """Hard-delete a reader relying on PostgreSQL `ON DELETE RESTRICT` across slip tables."""
    _validate_positive_int32(reader_id, Messages.READER_GONE)

    stmt = select(Reader).where(Reader.id == reader_id).with_for_update()
    reader = await db.scalar(stmt)
    if reader is None:
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="NOT_FOUND",
            message=Messages.READER_GONE,
        )

    try:
        await db.execute(delete(Reader).where(Reader.id == reader_id))
        await db.commit()
    except IntegrityError as exc:
        await db.rollback()
        if get_pg_error_code(exc) == PG_FOREIGN_KEY_VIOLATION:
            counts = await _get_transaction_counts(db, reader_id)
            raise AppError(
                status_code=status.HTTP_409_CONFLICT,
                code="READER_HAS_TRANSACTIONS",
                message=Messages.READER_DELETE_RESTRICTED,
                details={"transaction_counts": counts.model_dump()},
            ) from exc
        raise

    return Messages.READER_DELETE_SUCCESS


async def get_renewal_context(db: AsyncSession, reader_id: int) -> RenewalContextResponse:
    """Return reader info, latest renewal date, and live "QĐ1"/"QĐ2" params for MH08."""
    _validate_positive_int32(reader_id, Messages.READER_NOT_FOUND)

    reader = await db.get(Reader, reader_id)
    if reader is None:
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="NOT_FOUND",
            message=Messages.READER_NOT_FOUND,
        )

    last_renewal_date = await db.scalar(
        select(func.max(CardRenewalSlip.renewal_date)).where(
            CardRenewalSlip.reader_id == reader.id
        )
    )
    params = await get_settings_map(db)

    return RenewalContextResponse(
        reader=RenewalContextReader(
            id=reader.id,
            full_name=reader.full_name,
            birth_date=reader.birth_date,
            card_created_date=reader.card_created_date,
            card_expiry_date=reader.card_expiry_date,
        ),
        last_renewal_date=last_renewal_date,
        params=RenewalPolicyParams(
            min_age=int(params[ParamKey.MIN_AGE]),
            max_age=int(params[ParamKey.MAX_AGE]),
            card_validity_months=int(params[ParamKey.CARD_VALIDITY_MONTHS]),
        ),
    )


async def renew_reader_card(
    db: AsyncSession,
    reader_id: int,
    payload: RenewalCreateRequest,
) -> RenewalResponse:
    """Renew reader card with `DOCGIA FOR UPDATE` lock and early-renewal confirmation handshake.

    Follows Section 2.2.3 (B4–B8), Section 4.1.2, Formula (2.2), and Table 5.17 (#5).
    """
    _validate_positive_int32(reader_id, Messages.READER_NOT_FOUND)

    today = get_today()
    if payload.renewal_date > today:
        raise AppError(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="FUTURE_DATE_NOT_ALLOWED",
            message=Messages.RENEWAL_DATE_FUTURE,
        )

    # Lock `docgia` row FIRST before reading live `thamso` & authoritative renewal history.
    stmt = select(Reader).where(Reader.id == reader_id).with_for_update()
    reader = await db.scalar(stmt)
    if reader is None:
        await db.rollback()
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="NOT_FOUND",
            message=Messages.READER_NOT_FOUND,
        )

    try:
        params = await get_settings_map(db)
    except AppError:
        await db.rollback()
        raise
    min_age = int(params[ParamKey.MIN_AGE])
    max_age = int(params[ParamKey.MAX_AGE])
    card_months = int(params[ParamKey.CARD_VALIDITY_MONTHS])

    old_expiry_date = reader.card_expiry_date
    last_renewal_date = await db.scalar(
        select(func.max(CardRenewalSlip.renewal_date)).where(
            CardRenewalSlip.reader_id == reader.id
        )
    )

    if payload.renewal_date < reader.card_created_date:
        await db.rollback()
        raise AppError(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="RENEWAL_BEFORE_CREATED",
            message=Messages.RENEWAL_DATE_BEFORE_CREATED,
        )

    if last_renewal_date is not None and payload.renewal_date < last_renewal_date:
        await db.rollback()
        raise AppError(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="RENEWAL_BEFORE_LAST",
            message=Messages.RENEWAL_DATE_BEFORE_LAST,
        )

    try:
        _validate_age_bounds(
            birth_date=reader.birth_date,
            reference_date=payload.renewal_date,
            min_age=min_age,
            max_age=max_age,
            for_renewal=True,
        )
        # Stacked renewal logic: renewing before/on old expiry extends from old_expiry_date;
        # renewing after old expiry extends from renewal_date.
        anchor_date = max(payload.renewal_date, old_expiry_date)
        new_expiry_date = add_months_clamped(anchor_date, card_months)
    except AppError:
        await db.rollback()
        raise

    if new_expiry_date <= old_expiry_date:
        await db.rollback()
        raise AppError(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="RENEWAL_NOT_EXTENDING",
            message=(
                f"Ngày hết hạn mới ({new_expiry_date.strftime('%d/%m/%Y')}) phải sau "
                f"ngày hết hạn hiện tại ({old_expiry_date.strftime('%d/%m/%Y')})"
            ),
            details={
                "old_expiry_date": old_expiry_date.isoformat(),
                "new_expiry_date": new_expiry_date.isoformat(),
            },
        )

    if (
        payload.expected_old_expiry_date is not None
        and payload.expected_old_expiry_date != old_expiry_date
    ):
        await db.rollback()
        raise AppError(
            status_code=status.HTTP_409_CONFLICT,
            code="RENEWAL_CONFIRMATION_REQUIRED",
            message=Messages.RENEWAL_CONFIRMATION_REQUIRED,
            details={
                "old_expiry_date": old_expiry_date.isoformat(),
                "new_expiry_date": new_expiry_date.isoformat(),
                "days_lost": 0,
                "last_renewal_date": (
                    last_renewal_date.isoformat() if last_renewal_date is not None else None
                ),
            },
        )

    slip = CardRenewalSlip(
        reader_id=reader.id,
        renewal_date=payload.renewal_date,
        old_expiry_date=old_expiry_date,
        new_expiry_date=new_expiry_date,
    )
    db.add(slip)
    reader.card_expiry_date = new_expiry_date

    max_borrow_date = await db.scalar(
        select(func.max(BorrowSlip.borrow_date)).where(BorrowSlip.reader_id == reader.id)
    )

    await db.commit()
    await db.refresh(slip)

    return _to_renewal_response(
        slip,
        full_name=reader.full_name,
        is_latest=True,
        max_borrow_date=max_borrow_date,
    )


def _to_renewal_response(
    slip: CardRenewalSlip,
    *,
    full_name: str,
    is_latest: bool,
    max_borrow_date: date | None,
) -> RenewalResponse:
    can_edit = is_latest
    can_delete = is_latest and (
        max_borrow_date is None or max_borrow_date <= slip.old_expiry_date
    )
    return RenewalResponse(
        id=slip.id,
        reader_id=slip.reader_id,
        full_name=full_name,
        renewal_date=slip.renewal_date,
        old_expiry_date=slip.old_expiry_date,
        new_expiry_date=slip.new_expiry_date,
        is_latest=is_latest,
        can_edit=can_edit,
        can_delete=can_delete,
        max_borrow_date=max_borrow_date,
    )


async def list_renewals(db: AsyncSession) -> RenewalListResponse:
    """List persisted card renewal slips ordered newest first (`MaPhieuGiaHan DESC`, MH08)."""
    latest_renewal_subq = (
        select(
            CardRenewalSlip.reader_id.label("reader_id"),
            func.max(CardRenewalSlip.id).label("latest_id"),
        )
        .group_by(CardRenewalSlip.reader_id)
        .subquery()
    )
    max_borrow_subq = (
        select(
            BorrowSlip.reader_id.label("reader_id"),
            func.max(BorrowSlip.borrow_date).label("max_borrow_date"),
        )
        .group_by(BorrowSlip.reader_id)
        .subquery()
    )
    stmt = (
        select(
            CardRenewalSlip,
            Reader.full_name,
            Reader.card_expiry_date,
            latest_renewal_subq.c.latest_id,
            max_borrow_subq.c.max_borrow_date,
        )
        .join(Reader, CardRenewalSlip.reader_id == Reader.id)
        .join(latest_renewal_subq, CardRenewalSlip.reader_id == latest_renewal_subq.c.reader_id)
        .outerjoin(max_borrow_subq, CardRenewalSlip.reader_id == max_borrow_subq.c.reader_id)
        .order_by(CardRenewalSlip.id.desc())
    )
    rows = (await db.execute(stmt)).all()
    items = [
        _to_renewal_response(
            slip,
            full_name=full_name,
            is_latest=(
                latest_id is not None
                and slip.id == int(latest_id)
                and slip.new_expiry_date == reader_expiry
            ),
            max_borrow_date=max_borrow_date,
        )
        for slip, full_name, reader_expiry, latest_id, max_borrow_date in rows
    ]
    return RenewalListResponse(items=items)


async def get_renewal_detail(
    db: AsyncSession,
    renewal_id: int,
) -> RenewalDetailResponse:
    """Fetch complete card renewal slip context and live edit/delete guards (MH08, YC2)."""
    _validate_positive_int32(renewal_id, Messages.RENEWAL_SLIP_NOT_FOUND)

    stmt = (
        select(CardRenewalSlip, Reader)
        .join(Reader, CardRenewalSlip.reader_id == Reader.id)
        .where(CardRenewalSlip.id == renewal_id)
    )
    row = (await db.execute(stmt)).first()
    if row is None:
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="NOT_FOUND",
            message=Messages.RENEWAL_SLIP_NOT_FOUND,
        )
    slip, reader = row

    latest_id = await db.scalar(
        select(func.max(CardRenewalSlip.id)).where(CardRenewalSlip.reader_id == reader.id)
    )
    previous_renewal_date = await db.scalar(
        select(func.max(CardRenewalSlip.renewal_date)).where(
            CardRenewalSlip.reader_id == reader.id,
            CardRenewalSlip.id < slip.id,
        )
    )
    max_borrow_date = await db.scalar(
        select(func.max(BorrowSlip.borrow_date)).where(BorrowSlip.reader_id == reader.id)
    )
    params = await get_settings_map(db)

    is_latest = (
        latest_id is not None
        and slip.id == int(latest_id)
        and slip.new_expiry_date == reader.card_expiry_date
    )
    can_edit = is_latest
    can_delete = is_latest and (
        max_borrow_date is None or max_borrow_date <= slip.old_expiry_date
    )

    return RenewalDetailResponse(
        id=slip.id,
        reader_id=reader.id,
        full_name=reader.full_name,
        renewal_date=slip.renewal_date,
        old_expiry_date=slip.old_expiry_date,
        new_expiry_date=slip.new_expiry_date,
        is_latest=is_latest,
        can_edit=can_edit,
        can_delete=can_delete,
        max_borrow_date=max_borrow_date,
        birth_date=reader.birth_date,
        card_created_date=reader.card_created_date,
        card_expiry_date=reader.card_expiry_date,
        previous_renewal_date=previous_renewal_date,
        params=RenewalPolicyParams(
            min_age=int(params[ParamKey.MIN_AGE]),
            max_age=int(params[ParamKey.MAX_AGE]),
            card_validity_months=int(params[ParamKey.CARD_VALIDITY_MONTHS]),
        ),
    )


async def update_renewal_slip(
    db: AsyncSession,
    renewal_id: int,
    payload: RenewalUpdateRequest,
) -> RenewalResponse:
    """Update the latest card renewal slip's date while enforcing QĐ2, QĐ6, and QĐ11 (MH08).

    Lock order: `DOCGIA FOR UPDATE` FIRST, then `PHIEUGIAHAN FOR UPDATE` SECOND to match
    all circulation and reader write paths and avoid deadlocks.
    """
    _validate_positive_int32(renewal_id, Messages.RENEWAL_SLIP_NOT_FOUND)

    today = get_today()
    if payload.renewal_date > today:
        raise AppError(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="FUTURE_DATE_NOT_ALLOWED",
            message=Messages.RENEWAL_DATE_FUTURE,
        )

    reader_id_preview = await db.scalar(
        select(CardRenewalSlip.reader_id).where(CardRenewalSlip.id == renewal_id)
    )
    if reader_id_preview is None:
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="NOT_FOUND",
            message=Messages.RENEWAL_SLIP_NOT_FOUND,
        )

    # Lock `DOCGIA` first, then `PHIEUGIAHAN`, matching the deadlock-free lock hierarchy.
    reader = await db.scalar(
        select(Reader).where(Reader.id == reader_id_preview).with_for_update()
    )
    slip = await db.scalar(
        select(CardRenewalSlip).where(CardRenewalSlip.id == renewal_id).with_for_update()
    )
    if reader is None or slip is None:
        await db.rollback()
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="NOT_FOUND",
            message=Messages.RENEWAL_SLIP_NOT_FOUND,
        )

    old_expiry_date = slip.old_expiry_date
    reader_full_name = reader.full_name

    latest_id = await db.scalar(
        select(func.max(CardRenewalSlip.id)).where(CardRenewalSlip.reader_id == reader.id)
    )
    if (
        latest_id is None
        or slip.id != int(latest_id)
        or slip.new_expiry_date != reader.card_expiry_date
    ):
        await db.rollback()
        raise AppError(
            status_code=status.HTTP_409_CONFLICT,
            code="RENEWAL_NOT_LATEST",
            message=Messages.RENEWAL_NOT_LATEST,
            details={
                "latest_renewal_id": int(latest_id) if latest_id is not None else None,
            },
        )

    max_borrow_date = await db.scalar(
        select(func.max(BorrowSlip.borrow_date)).where(BorrowSlip.reader_id == reader.id)
    )

    # Preserve historical `new_expiry_date` & age per QĐ11 when `renewal_date` is unchanged.
    if payload.renewal_date == slip.renewal_date:
        response = _to_renewal_response(
            slip,
            full_name=reader_full_name,
            is_latest=True,
            max_borrow_date=max_borrow_date,
        )
        await db.rollback()
        return response

    if payload.renewal_date < reader.card_created_date:
        await db.rollback()
        raise AppError(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="RENEWAL_BEFORE_CREATED",
            message=Messages.RENEWAL_DATE_BEFORE_CREATED,
        )

    previous_renewal_date = await db.scalar(
        select(func.max(CardRenewalSlip.renewal_date)).where(
            CardRenewalSlip.reader_id == reader.id,
            CardRenewalSlip.id < slip.id,
        )
    )
    if previous_renewal_date is not None and payload.renewal_date < previous_renewal_date:
        await db.rollback()
        raise AppError(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="RENEWAL_BEFORE_PREVIOUS",
            message=(
                f"{Messages.RENEWAL_DATE_BEFORE_PREVIOUS} "
                f"({previous_renewal_date.strftime('%d/%m/%Y')})"
            ),
            details={"previous_renewal_date": previous_renewal_date.isoformat()},
        )

    try:
        params = await get_settings_map(db)
        min_age = int(params[ParamKey.MIN_AGE])
        max_age = int(params[ParamKey.MAX_AGE])
        card_months = int(params[ParamKey.CARD_VALIDITY_MONTHS])

        _validate_age_bounds(
            birth_date=reader.birth_date,
            reference_date=payload.renewal_date,
            min_age=min_age,
            max_age=max_age,
            for_renewal=True,
        )
        anchor_date = max(payload.renewal_date, old_expiry_date)
        new_expiry_date = add_months_clamped(anchor_date, card_months)
    except AppError:
        await db.rollback()
        raise

    if new_expiry_date <= old_expiry_date:
        await db.rollback()
        raise AppError(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="RENEWAL_NOT_EXTENDING",
            message=(
                f"Ngày hết hạn mới ({new_expiry_date.strftime('%d/%m/%Y')}) phải sau "
                f"ngày hết hạn cũ ({old_expiry_date.strftime('%d/%m/%Y')})"
            ),
            details={
                "old_expiry_date": old_expiry_date.isoformat(),
                "new_expiry_date": new_expiry_date.isoformat(),
            },
        )

    if max_borrow_date is not None and new_expiry_date < max_borrow_date:
        await db.rollback()
        raise AppError(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="RENEWAL_EXPIRY_BEFORE_BORROW",
            message=(
                f"Ngày hết hạn mới ({new_expiry_date.strftime('%d/%m/%Y')}) không được "
                f"trước ngày mượn gần nhất của độc giả ({max_borrow_date.strftime('%d/%m/%Y')})"
            ),
            details={
                "new_expiry_date": new_expiry_date.isoformat(),
                "max_borrow_date": max_borrow_date.isoformat(),
            },
        )

    slip.renewal_date = payload.renewal_date
    slip.new_expiry_date = new_expiry_date
    reader.card_expiry_date = new_expiry_date

    await db.commit()
    await db.refresh(slip)

    return _to_renewal_response(
        slip,
        full_name=reader_full_name,
        is_latest=True,
        max_borrow_date=max_borrow_date,
    )


async def delete_renewal_slip(db: AsyncSession, renewal_id: int) -> str:
    """Cancel the latest card renewal slip and revert `DOCGIA.NgayHetHan` to `NgayHetHanCu`.

    Blocked with `409 Conflict` if a newer renewal slip exists (`RENEWAL_NOT_LATEST`) or
    if the reader already has a borrow slip dated after `old_expiry_date`
    (`RENEWAL_LOCKED_BY_BORROW`).
    """
    _validate_positive_int32(renewal_id, Messages.RENEWAL_SLIP_NOT_FOUND)

    reader_id_preview = await db.scalar(
        select(CardRenewalSlip.reader_id).where(CardRenewalSlip.id == renewal_id)
    )
    if reader_id_preview is None:
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="NOT_FOUND",
            message=Messages.RENEWAL_SLIP_NOT_FOUND,
        )

    # Lock `DOCGIA` first, then `PHIEUGIAHAN`, matching the deadlock-free lock hierarchy.
    reader = await db.scalar(
        select(Reader).where(Reader.id == reader_id_preview).with_for_update()
    )
    slip = await db.scalar(
        select(CardRenewalSlip).where(CardRenewalSlip.id == renewal_id).with_for_update()
    )
    if reader is None or slip is None:
        await db.rollback()
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="NOT_FOUND",
            message=Messages.RENEWAL_SLIP_NOT_FOUND,
        )

    old_expiry_date = slip.old_expiry_date
    slip_id = slip.id

    latest_id = await db.scalar(
        select(func.max(CardRenewalSlip.id)).where(CardRenewalSlip.reader_id == reader.id)
    )
    if (
        latest_id is None
        or slip_id != int(latest_id)
        or slip.new_expiry_date != reader.card_expiry_date
    ):
        await db.rollback()
        raise AppError(
            status_code=status.HTTP_409_CONFLICT,
            code="RENEWAL_NOT_LATEST",
            message=Messages.RENEWAL_NOT_LATEST,
            details={
                "latest_renewal_id": int(latest_id) if latest_id is not None else None,
            },
        )

    max_borrow_date = await db.scalar(
        select(func.max(BorrowSlip.borrow_date)).where(BorrowSlip.reader_id == reader.id)
    )
    if max_borrow_date is not None and max_borrow_date > old_expiry_date:
        await db.rollback()
        raise AppError(
            status_code=status.HTTP_409_CONFLICT,
            code="RENEWAL_LOCKED_BY_BORROW",
            message=(
                f"Không thể hủy phiếu gia hạn vì độc giả đã mượn sách vào ngày "
                f"{max_borrow_date.strftime('%d/%m/%Y')} "
                f"(sau ngày hết hạn cũ {old_expiry_date.strftime('%d/%m/%Y')})"
            ),
            details={
                "max_borrow_date": max_borrow_date.isoformat(),
                "old_expiry_date": old_expiry_date.isoformat(),
            },
        )

    reader.card_expiry_date = old_expiry_date
    await db.execute(delete(CardRenewalSlip).where(CardRenewalSlip.id == slip_id))
    await db.commit()

    return Messages.RENEWAL_DELETE_SUCCESS
