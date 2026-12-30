"""Domain service for Circulation, Loss/Damage Handling & Fines (YC6–YC9, MH13–MH16)."""

from collections import defaultdict
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from decimal import ROUND_HALF_UP, Decimal

from fastapi import status
from sqlalchemy import case, delete, func, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.constants import (
    MAX_BOOK_PRICE,
    MAX_PG_INT32,
    BookCopyStatus,
    Messages,
    ParamKey,
    ReturnCondition,
)
from app.core.errors import AppError
from app.core.text_utils import normalize_collapsed, normalize_single_line
from app.core.timezone import get_today
from app.db.errors import PG_UNIQUE_VIOLATION, get_pg_error_code
from app.models import (
    Author,
    BookCopy,
    BookEdition,
    BookReceiptSlip,
    BookTitle,
    BookTitleAuthor,
    BorrowDetail,
    BorrowSlip,
    DamageLevel,
    FineReceipt,
    Genre,
    LossDamageRecord,
    Reader,
    ReturnSlip,
)
from app.schemas.circulation import (
    BorrowContextActiveLoan,
    BorrowContextReader,
    BorrowContextResponse,
    BorrowCreateRequest,
    BorrowPolicyParams,
    BorrowSlipDetailItemResponse,
    BorrowSlipDetailResponse,
    BorrowSlipItemResponse,
    BorrowSlipListResponse,
    BorrowSlipResponse,
    BorrowSlipSummaryResponse,
    BorrowUpdateRequest,
    FineContextResponse,
    FineCreateRequest,
    FineReceiptListResponse,
    FineReceiptResponse,
    FineVoidRequest,
    LossRecordResponse,
    ReturnContextActiveLoan,
    ReturnContextReader,
    ReturnContextResponse,
    ReturnCreateRequest,
    ReturnDamageLevelOption,
    ReturnEditContextResponse,
    ReturnEditLoanOption,
    ReturnPolicyParams,
    ReturnSlipItemResponse,
    ReturnSlipListResponse,
    ReturnSlipResponse,
    ReturnSlipSummaryResponse,
    ReturnUpdateRequest,
)
from app.services.settings_service import get_settings_map

_ONE_VND = Decimal("1")
_TWO_DECIMALS = Decimal("0.01")


# --- Pure Deterministic Formula Helpers (Formulas 2.4–2.11) ---


def calculate_due_date(borrow_date: date, max_borrow_days: int) -> date:
    """Compute due date via Formula (2.4): `HanTra = NgayMuon + SoNgayMuonToiDa`."""
    try:
        return borrow_date + timedelta(days=max_borrow_days)
    except OverflowError as exc:
        raise AppError(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="DATE_OVERFLOW",
            message=Messages.DATE_OVERFLOW,
        ) from exc


def calculate_borrow_days(borrow_date: date, return_date: date) -> int:
    """Compute borrow duration via Formula (2.5): `SoNgayMuon = NgayTra - NgayMuon`."""
    return (return_date - borrow_date).days


def calculate_late_days(due_date: date, return_date: date) -> int:
    """Compute overdue days via Formula (2.6): `SoNgayTraTre = max(0, NgayTra - HanTra)`."""
    return max(0, (return_date - due_date).days)


def calculate_late_fine(late_days: int, daily_fine_rate: int) -> int:
    """Compute copy late fine via Formula (2.7): `TienPhat = SoNgayTraTre * MucPhatMoiNgay`."""
    return late_days * daily_fine_rate


def calculate_compensation_amount(price: Decimal | int, compensation_rate: Decimal) -> int:
    """Compute lost/damaged compensation via Formula (2.11) using exact Decimal `ROUND_HALF_UP`."""
    raw = Decimal(price) * Decimal(compensation_rate)
    return int(raw.quantize(_ONE_VND, rounding=ROUND_HALF_UP))


def _format_date_vn(value: date) -> str:
    return value.strftime("%d/%m/%Y")


def _format_vnd_vn(amount: int) -> str:
    return f"{amount:,}".replace(",", ".")


def _validate_positive_int32(value: int, not_found_message: str) -> None:
    if value < 1 or value > MAX_PG_INT32:
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="NOT_FOUND",
            message=not_found_message,
        )


async def _load_author_names_by_title_ids(
    db: AsyncSession,
    title_ids: set[int],
) -> dict[int, list[str]]:
    """Batch-load author names grouped by `madausach` in `matacgia ASC` order."""
    if not title_ids:
        return {}
    stmt = (
        select(BookTitleAuthor.book_title_id, Author.name)
        .join(Author, BookTitleAuthor.author_id == Author.id)
        .where(BookTitleAuthor.book_title_id.in_(title_ids))
        .order_by(BookTitleAuthor.book_title_id.asc(), Author.id.asc())
    )
    rows = (await db.execute(stmt)).all()
    grouped: dict[int, list[str]] = defaultdict(list)
    for title_id, author_name in rows:
        grouped[title_id].append(author_name)
    return grouped


# --- MH13: Borrow Context & Create Borrow Slip (YC6, BM6, "QĐ6") ---


async def get_borrow_context(db: AsyncSession, reader_id: int) -> BorrowContextResponse:
    """Load reader card validity, currently open loans, and live "QĐ6" params for MH13."""
    _validate_positive_int32(reader_id, Messages.READER_NOT_FOUND)

    reader = await db.get(Reader, reader_id)
    if reader is None:
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="NOT_FOUND",
            message=Messages.READER_NOT_FOUND,
        )

    open_loans_stmt = (
        select(
            BorrowDetail.id,
            BorrowDetail.copy_id,
            BookTitle.title,
            BorrowSlip.borrow_date,
            BorrowSlip.due_date,
        )
        .join(BorrowSlip, BorrowDetail.borrow_slip_id == BorrowSlip.id)
        .join(BookCopy, BorrowDetail.copy_id == BookCopy.id)
        .join(BookEdition, BookCopy.edition_id == BookEdition.id)
        .join(BookTitle, BookEdition.book_title_id == BookTitle.id)
        .where(
            BorrowSlip.reader_id == reader.id,
            BorrowDetail.return_slip_id.is_(None),
        )
        .order_by(BorrowSlip.borrow_date.asc(), BorrowDetail.id.asc())
    )
    loan_rows = (await db.execute(open_loans_stmt)).all()
    params = await get_settings_map(db)

    return BorrowContextResponse(
        reader=BorrowContextReader(
            id=reader.id,
            full_name=reader.full_name,
            card_created_date=reader.card_created_date,
            card_expiry_date=reader.card_expiry_date,
        ),
        active_loans=[
            BorrowContextActiveLoan(
                borrow_detail_id=detail_id,
                copy_id=copy_id,
                title=title,
                borrow_date=borrow_date,
                due_date=due_date,
            )
            for detail_id, copy_id, title, borrow_date, due_date in loan_rows
        ],
        params=BorrowPolicyParams(
            max_borrow_books=int(params[ParamKey.MAX_BORROW_BOOKS]),
            max_borrow_days=int(params[ParamKey.MAX_BORROW_DAYS]),
        ),
    )


@dataclass(frozen=True)
class _CopyBorrowMeta:
    copy_id: int
    status: str
    title_id: int
    title: str
    genre_name: str
    receipt_date: date
    last_return_date: date | None


async def create_borrow_slip(
    db: AsyncSession,
    payload: BorrowCreateRequest,
) -> BorrowSlipResponse:
    """Create a borrow slip enforcing all 4 "QĐ6" rules and deadlock-free concurrency.

    Locking protocol (Section 2.2.7 B11, Section 4.1.6, Table 5.27 #6):
    1. Lock `DOCGIA` row (`FOR UPDATE`) FIRST to serialize quota/overdue checks per reader.
    2. Validate card window, overdue loans at `borrow_date`, and open-loan quota.
    3. Sort requested `MaCuonSach` in ascending order (`ASC`) before conditionally updating
       `CUONSACH.TinhTrang` from `"Có thể mượn"` to `"Đang được mượn"` (`rowcount == 1`),
       eliminating deadlocks across concurrent borrow/return transactions.
    """
    _validate_positive_int32(payload.reader_id, Messages.READER_NOT_FOUND)

    today = get_today()
    if payload.borrow_date > today:
        raise AppError(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="FUTURE_DATE_NOT_ALLOWED",
            message=Messages.BORROW_DATE_FUTURE,
        )

    if not payload.copy_ids:
        raise AppError(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="EMPTY_BORROW_COPIES",
            message=Messages.BORROW_COPIES_REQUIRED,
        )

    seen_copy_ids: set[int] = set()
    for copy_id in payload.copy_ids:
        if copy_id < 1 or copy_id > MAX_PG_INT32:
            raise AppError(
                status_code=status.HTTP_400_BAD_REQUEST,
                code="INVALID_BOOK_COPY",
                message=Messages.BORROW_COPY_NOT_FOUND,
                details={"invalid_copy_id": copy_id},
            )
        if copy_id in seen_copy_ids:
            raise AppError(
                status_code=status.HTTP_400_BAD_REQUEST,
                code="DUPLICATE_BORROW_COPIES",
                message=Messages.BORROW_COPIES_DUPLICATE,
                details={"duplicate_copy_id": copy_id},
            )
        seen_copy_ids.add(copy_id)

    # Step 1: Lock `DOCGIA` row FIRST (`FOR UPDATE`), then read live `THAMSO`.
    reader = await db.scalar(
        select(Reader).where(Reader.id == payload.reader_id).with_for_update()
    )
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
    max_borrow_books = int(params[ParamKey.MAX_BORROW_BOOKS])
    max_borrow_days = int(params[ParamKey.MAX_BORROW_DAYS])

    reader_id = reader.id
    reader_full_name = reader.full_name
    card_created_date = reader.card_created_date
    card_expiry_date = reader.card_expiry_date

    # Step 2: Condition 1 — Card window (`NgayLapThe <= NgayMuon <= NgayHetHan`).
    if payload.borrow_date < card_created_date:
        await db.rollback()
        raise AppError(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="BORROW_DATE_BEFORE_CREATED",
            message=(
                f"{Messages.BORROW_DATE_BEFORE_CREATED} "
                f"({_format_date_vn(card_created_date)})"
            ),
        )
    if payload.borrow_date > card_expiry_date:
        await db.rollback()
        raise AppError(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="BORROW_CARD_EXPIRED",
            message=(
                f"{Messages.BORROW_CARD_EXPIRED} "
                f"(ngày hết hạn: {_format_date_vn(card_expiry_date)})"
            ),
        )

    # Step 3: Condition 2 (no overdue loans at `NgayMuon`) & Condition 4 (quota).
    open_loans = (
        await db.execute(
            select(BorrowDetail.copy_id, BorrowSlip.due_date)
            .join(BorrowSlip, BorrowDetail.borrow_slip_id == BorrowSlip.id)
            .where(
                BorrowSlip.reader_id == reader_id,
                BorrowDetail.return_slip_id.is_(None),
            )
        )
    ).all()

    overdue_copy_ids = sorted(
        int(copy_id) for copy_id, due_date in open_loans if due_date < payload.borrow_date
    )
    if overdue_copy_ids:
        await db.rollback()
        copies_text = ", ".join(str(cid) for cid in overdue_copy_ids)
        raise AppError(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="BORROW_READER_OVERDUE",
            message=f"{Messages.BORROW_READER_OVERDUE} (mã cuốn sách quá hạn: {copies_text})",
            details={"overdue_copy_ids": overdue_copy_ids},
        )

    current_open_count = len(open_loans)
    if current_open_count + len(payload.copy_ids) > max_borrow_books:
        await db.rollback()
        raise AppError(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="BORROW_QUOTA_EXCEEDED",
            message=(
                f"Tổng số sách mượn ({current_open_count} đang mượn + "
                f"{len(payload.copy_ids)} trên phiếu) vượt quá mức tối đa "
                f"{max_borrow_books} quyển theo QĐ6"
            ),
            details={
                "current_open_count": current_open_count,
                "requested_count": len(payload.copy_ids),
                "max_borrow_books": max_borrow_books,
            },
        )

    # Step 4: Sort requested copies in ascending `MaCuonSach ASC` order.
    sorted_copy_ids = sorted(seen_copy_ids)

    copy_rows = (
        await db.execute(
            select(
                BookCopy.id,
                BookCopy.status,
                BookTitle.id,
                BookTitle.title,
                Genre.name,
                BookReceiptSlip.receipt_date,
            )
            .join(BookEdition, BookCopy.edition_id == BookEdition.id)
            .join(BookTitle, BookEdition.book_title_id == BookTitle.id)
            .join(Genre, BookTitle.genre_id == Genre.id)
            .join(BookReceiptSlip, BookCopy.receipt_id == BookReceiptSlip.id)
            .where(BookCopy.id.in_(sorted_copy_ids))
            .order_by(BookCopy.id.asc())
        )
    ).all()

    last_return_rows = (
        await db.execute(
            select(BorrowDetail.copy_id, func.max(ReturnSlip.return_date))
            .select_from(BorrowDetail)
            .join(ReturnSlip, BorrowDetail.return_slip_id == ReturnSlip.id)
            .where(BorrowDetail.copy_id.in_(sorted_copy_ids))
            .group_by(BorrowDetail.copy_id)
        )
    ).all()
    last_return_by_copy: dict[int, date] = {
        int(cid): ret_date for cid, ret_date in last_return_rows if ret_date is not None
    }

    meta_by_copy: dict[int, _CopyBorrowMeta] = {
        int(row_copy_id): _CopyBorrowMeta(
            copy_id=int(row_copy_id),
            status=row_status,
            title_id=int(row_title_id),
            title=row_title,
            genre_name=row_genre_name,
            receipt_date=row_receipt_date,
            last_return_date=last_return_by_copy.get(int(row_copy_id)),
        )
        for (
            row_copy_id,
            row_status,
            row_title_id,
            row_title,
            row_genre_name,
            row_receipt_date,
        ) in copy_rows
    }

    missing_copy_ids = [cid for cid in sorted_copy_ids if cid not in meta_by_copy]
    if missing_copy_ids:
        await db.rollback()
        missing_text = ", ".join(str(cid) for cid in missing_copy_ids)
        raise AppError(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="BOOK_COPY_NOT_FOUND",
            message=f"{Messages.BORROW_COPY_NOT_FOUND} (mã cuốn sách: {missing_text})",
            details={"missing_copy_ids": missing_copy_ids},
        )

    unavailable_copy_ids = [
        cid
        for cid in sorted_copy_ids
        if meta_by_copy[cid].status != BookCopyStatus.AVAILABLE.value
    ]
    if unavailable_copy_ids:
        await db.rollback()
        conflict_text = ", ".join(str(cid) for cid in unavailable_copy_ids)
        raise AppError(
            status_code=status.HTTP_409_CONFLICT,
            code="BOOK_COPY_UNAVAILABLE",
            message=f"{Messages.BORROW_COPY_UNAVAILABLE} (mã cuốn sách: {conflict_text})",
            details={"conflicting_copy_ids": unavailable_copy_ids},
        )

    for cid in sorted_copy_ids:
        meta = meta_by_copy[cid]
        if payload.borrow_date < meta.receipt_date:
            await db.rollback()
            raise AppError(
                status_code=status.HTTP_400_BAD_REQUEST,
                code="BORROW_DATE_BEFORE_RECEIPT",
                message=(
                    f"{Messages.BORROW_DATE_BEFORE_RECEIPT} mã {cid} "
                    f"(ngày nhập: {_format_date_vn(meta.receipt_date)})"
                ),
                details={"copy_id": cid, "receipt_date": meta.receipt_date.isoformat()},
            )
        if meta.last_return_date is not None and payload.borrow_date < meta.last_return_date:
            await db.rollback()
            raise AppError(
                status_code=status.HTTP_400_BAD_REQUEST,
                code="BORROW_DATE_BEFORE_LAST_RETURN",
                message=(
                    f"{Messages.BORROW_DATE_BEFORE_LAST_RETURN} mã {cid} "
                    f"(ngày trả gần nhất: {_format_date_vn(meta.last_return_date)})"
                ),
                details={
                    "copy_id": cid,
                    "last_return_date": meta.last_return_date.isoformat(),
                },
            )

    # Step 5: Compute due date via Formula (2.4) and create `PHIEUMUON`.
    try:
        due_date = calculate_due_date(payload.borrow_date, max_borrow_days)
    except AppError:
        await db.rollback()
        raise
    borrow_slip = BorrowSlip(
        reader_id=reader.id,
        borrow_date=payload.borrow_date,
        due_date=due_date,
    )
    db.add(borrow_slip)
    await db.flush()

    # Step 6: Conditionally update `CUONSACH` in `MaCuonSach ASC` order and insert `CTMUON`.
    try:
        for cid in sorted_copy_ids:
            update_res = await db.execute(
                update(BookCopy)
                .where(
                    BookCopy.id == cid,
                    BookCopy.status == BookCopyStatus.AVAILABLE.value,
                )
                .values(status=BookCopyStatus.BORROWED.value)
            )
            if update_res.rowcount != 1:
                await db.rollback()
                raise AppError(
                    status_code=status.HTTP_409_CONFLICT,
                    code="BOOK_COPY_UNAVAILABLE",
                    message=(
                        f"Cuốn sách mã {cid} đã bị mượn hoặc ngừng lưu hành đồng thời, "
                        "không thể lập phiếu mượn"
                    ),
                    details={"conflicting_copy_ids": [cid]},
                )

            # Re-check latest return date under the acquired row lock on `cuonsach`.
            latest_return_locked = await db.scalar(
                select(func.max(ReturnSlip.return_date))
                .select_from(BorrowDetail)
                .join(ReturnSlip, BorrowDetail.return_slip_id == ReturnSlip.id)
                .where(BorrowDetail.copy_id == cid)
            )
            if latest_return_locked is not None and payload.borrow_date < latest_return_locked:
                await db.rollback()
                raise AppError(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    code="BORROW_DATE_BEFORE_LAST_RETURN",
                    message=(
                        f"{Messages.BORROW_DATE_BEFORE_LAST_RETURN} mã {cid} "
                        f"(ngày trả gần nhất: {_format_date_vn(latest_return_locked)})"
                    ),
                    details={
                        "copy_id": cid,
                        "last_return_date": latest_return_locked.isoformat(),
                    },
                )

            db.add(
                BorrowDetail(
                    borrow_slip_id=borrow_slip.id,
                    copy_id=cid,
                    return_slip_id=None,
                    late_fine=Decimal("0"),
                )
            )

        await db.flush()
    except IntegrityError as exc:
        await db.rollback()
        if get_pg_error_code(exc) == PG_UNIQUE_VIOLATION:
            raise AppError(
                status_code=status.HTTP_409_CONFLICT,
                code="BOOK_COPY_UNAVAILABLE",
                message=Messages.BORROW_COPY_UNAVAILABLE,
                details={"conflicting_copy_ids": sorted_copy_ids},
            ) from exc
        raise

    title_ids = {meta_by_copy[cid].title_id for cid in sorted_copy_ids}
    authors_by_title = await _load_author_names_by_title_ids(db, title_ids)
    borrow_slip_id = borrow_slip.id
    borrow_slip_date = borrow_slip.borrow_date
    borrow_slip_due_date = borrow_slip.due_date

    await db.commit()

    return BorrowSlipResponse(
        borrow_slip_id=borrow_slip_id,
        reader_id=reader_id,
        full_name=reader_full_name,
        borrow_date=borrow_slip_date,
        due_date=borrow_slip_due_date,
        items=[
            BorrowSlipItemResponse(
                copy_id=cid,
                title=meta_by_copy[cid].title,
                genre_name=meta_by_copy[cid].genre_name,
                authors=authors_by_title.get(meta_by_copy[cid].title_id, []),
            )
            for cid in payload.copy_ids
        ],
    )


# --- MH14: Return Context & Create Return Slip (YC7 & YC9, BM7 & BM9, "QĐ7", "QĐ9") ---


async def get_return_context(db: AsyncSession, reader_id: int) -> ReturnContextResponse:
    """Load reader current debt, open loans with cover prices, and live "QĐ7"/"QĐ9" params."""
    _validate_positive_int32(reader_id, Messages.READER_NOT_FOUND)

    reader = await db.get(Reader, reader_id)
    if reader is None:
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="NOT_FOUND",
            message=Messages.READER_NOT_FOUND,
        )

    open_loans_stmt = (
        select(
            BorrowDetail.id,
            BorrowDetail.copy_id,
            BookTitle.title,
            BorrowSlip.borrow_date,
            BorrowSlip.due_date,
            BookEdition.price,
        )
        .join(BorrowSlip, BorrowDetail.borrow_slip_id == BorrowSlip.id)
        .join(BookCopy, BorrowDetail.copy_id == BookCopy.id)
        .join(BookEdition, BookCopy.edition_id == BookEdition.id)
        .join(BookTitle, BookEdition.book_title_id == BookTitle.id)
        .where(
            BorrowSlip.reader_id == reader.id,
            BorrowDetail.return_slip_id.is_(None),
        )
        .order_by(BorrowSlip.borrow_date.asc(), BorrowDetail.id.asc())
    )
    loan_rows = (await db.execute(open_loans_stmt)).all()
    params = await get_settings_map(db)
    damage_rows = (
        await db.scalars(select(DamageLevel).order_by(DamageLevel.damage_rate.asc()))
    ).all()

    return ReturnContextResponse(
        reader=ReturnContextReader(
            id=reader.id,
            full_name=reader.full_name,
            total_debt=int(reader.total_debt),
        ),
        active_loans=[
            ReturnContextActiveLoan(
                borrow_detail_id=detail_id,
                copy_id=copy_id,
                title=title,
                borrow_date=borrow_date,
                due_date=due_date,
                price=int(price),
            )
            for detail_id, copy_id, title, borrow_date, due_date, price in loan_rows
        ],
        params=ReturnPolicyParams(
            daily_fine_rate=int(params[ParamKey.DAILY_FINE_RATE]),
            compensation_rate=float(
                params[ParamKey.COMPENSATION_RATE].quantize(_TWO_DECIMALS)
            ),
            apply_late_fine=params[ParamKey.APPLY_LATE_FINE] != Decimal("0"),
            apply_compensation=params[ParamKey.APPLY_COMPENSATION] != Decimal("0"),
            damage_levels=[
                ReturnDamageLevelOption(
                    id=int(lvl.id),
                    damage_rate=int(lvl.damage_rate),
                    compensation_rate=float(
                        Decimal(lvl.compensation_rate).quantize(_TWO_DECIMALS)
                    ),
                    retires_book=bool(lvl.retires_book),
                    description=lvl.description,
                )
                for lvl in damage_rows
            ],
        ),
    )


@dataclass(frozen=True)
class _ComputedReturnLine:
    borrow_detail_id: int
    copy_id: int
    title: str
    borrow_date: date
    due_date: date
    edition_price: Decimal
    borrow_days: int
    late_days: int
    return_condition: ReturnCondition
    applied_damage_rate: int | None
    applied_comp_rate: Decimal
    retires_book: bool
    late_fine: int
    compensation_amount: int


async def create_return_slip(
    db: AsyncSession,
    payload: ReturnCreateRequest,
    *,
    has_loss_permission: bool,
) -> ReturnSlipResponse:
    """Create a return slip (BM7) and optional loss/damage records (BM9) atomically.

    Locking & concurrency protocol (Section 2.2.8 B10, Section 4.1.7, Table 5.29 #5):
    1. Enforce dual permission: YC9 is required whenever any item is `"Mất"` or `"Hư hỏng"`.
    2. Lock `DOCGIA` row (`FOR UPDATE`) FIRST (matching YC6 lock order to prevent deadlocks).
    3. Load open loans for requested copies and verify `NgayTra >= NgayMuon`.
    4. Atomically add `TienPhatKyNay` to `DOCGIA.TongNo` via SQL `RETURNING tongno` (2.9).
    5. Insert `PHIEUTRA`, then conditionally update `CTMUON` (`WHERE MaPhieuTra IS NULL`) and
       `CUONSACH` (`WHERE TinhTrang = 'Đang được mượn'`) in `MaCuonSach ASC` order, inserting
       `PHIEUXULY` for every `"Mất"`/`"Hư hỏng"` copy.
    """
    _validate_positive_int32(payload.reader_id, Messages.READER_NOT_FOUND)

    today = get_today()
    if payload.return_date > today:
        raise AppError(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="FUTURE_DATE_NOT_ALLOWED",
            message=Messages.RETURN_DATE_FUTURE,
        )

    if not payload.items:
        raise AppError(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="EMPTY_RETURN_ITEMS",
            message=Messages.RETURN_ITEMS_REQUIRED,
        )

    parsed_conditions: dict[int, ReturnCondition] = {}
    requested_damage_rates: dict[int, int | None] = {}
    ordered_copy_ids: list[int] = []
    requires_loss_perm = False

    for raw_item in payload.items:
        if raw_item.copy_id < 1 or raw_item.copy_id > MAX_PG_INT32:
            raise AppError(
                status_code=status.HTTP_400_BAD_REQUEST,
                code="INVALID_BOOK_COPY",
                message=Messages.BORROW_COPY_NOT_FOUND,
                details={"invalid_copy_id": raw_item.copy_id},
            )
        if raw_item.copy_id in parsed_conditions:
            raise AppError(
                status_code=status.HTTP_400_BAD_REQUEST,
                code="DUPLICATE_RETURN_COPIES",
                message=Messages.RETURN_COPIES_DUPLICATE,
                details={"duplicate_copy_id": raw_item.copy_id},
            )
        normalized_condition = normalize_single_line(raw_item.return_condition)
        try:
            condition = ReturnCondition(normalized_condition)
        except ValueError as exc:
            raise AppError(
                status_code=status.HTTP_400_BAD_REQUEST,
                code="INVALID_RETURN_CONDITION",
                message=Messages.RETURN_CONDITION_INVALID,
                details={"copy_id": raw_item.copy_id, "value": raw_item.return_condition},
            ) from exc

        if condition in (ReturnCondition.LOST, ReturnCondition.DAMAGED):
            requires_loss_perm = True

        if raw_item.damage_rate is not None:
            if condition != ReturnCondition.DAMAGED:
                raise AppError(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    code="INVALID_DAMAGE_LEVEL",
                    message=Messages.RETURN_DAMAGE_LEVEL_INVALID,
                    details={"copy_id": raw_item.copy_id},
                )
            if raw_item.damage_rate < 1 or raw_item.damage_rate > 100:
                raise AppError(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    code="INVALID_DAMAGE_LEVEL",
                    message=Messages.DAMAGE_LEVEL_RATE_INVALID,
                    details={"copy_id": raw_item.copy_id, "damage_rate": raw_item.damage_rate},
                )

        parsed_conditions[raw_item.copy_id] = condition
        requested_damage_rates[raw_item.copy_id] = raw_item.damage_rate
        ordered_copy_ids.append(raw_item.copy_id)

    if requires_loss_perm and not has_loss_permission:
        raise AppError(
            status_code=status.HTTP_403_FORBIDDEN,
            code="FORBIDDEN",
            message=Messages.FORBIDDEN,
        )

    # Step 1: Lock `DOCGIA` row FIRST (`FOR UPDATE`), then read live `THAMSO`.
    reader = await db.scalar(
        select(Reader).where(Reader.id == payload.reader_id).with_for_update()
    )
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
    apply_late_fine = params[ParamKey.APPLY_LATE_FINE] != Decimal("0")
    apply_compensation = params[ParamKey.APPLY_COMPENSATION] != Decimal("0")
    daily_fine_rate = int(params[ParamKey.DAILY_FINE_RATE]) if apply_late_fine else 0
    default_comp_rate = (
        Decimal(params[ParamKey.COMPENSATION_RATE]).quantize(_TWO_DECIMALS)
        if apply_compensation
        else Decimal("0.00")
    )

    damage_tier_by_rate: dict[int, tuple[Decimal, bool]] = {}
    if any(rate is not None for rate in requested_damage_rates.values()):
        damage_rows = (await db.scalars(select(DamageLevel))).all()
        damage_tier_by_rate = {
            int(lvl.damage_rate): (
                Decimal(lvl.compensation_rate).quantize(_TWO_DECIMALS),
                bool(lvl.retires_book),
            )
            for lvl in damage_rows
        }

    reader_id = reader.id
    reader_full_name = reader.full_name
    sorted_copy_ids = sorted(parsed_conditions.keys())

    # Step 2: Load matching open loans of this reader (`MaPhieuTra IS NULL`).
    open_rows = (
        await db.execute(
            select(
                BorrowDetail.id,
                BorrowDetail.copy_id,
                BookTitle.title,
                BorrowSlip.borrow_date,
                BorrowSlip.due_date,
                BookEdition.price,
            )
            .join(BorrowSlip, BorrowDetail.borrow_slip_id == BorrowSlip.id)
            .join(BookCopy, BorrowDetail.copy_id == BookCopy.id)
            .join(BookEdition, BookCopy.edition_id == BookEdition.id)
            .join(BookTitle, BookEdition.book_title_id == BookTitle.id)
            .where(
                BorrowSlip.reader_id == reader.id,
                BorrowDetail.return_slip_id.is_(None),
                BorrowDetail.copy_id.in_(sorted_copy_ids),
            )
            .order_by(BorrowDetail.copy_id.asc())
        )
    ).all()

    open_by_copy = {int(row[1]): row for row in open_rows}
    missing_open_ids = [cid for cid in sorted_copy_ids if cid not in open_by_copy]
    if missing_open_ids:
        await db.rollback()
        missing_text = ", ".join(str(cid) for cid in missing_open_ids)
        raise AppError(
            status_code=status.HTTP_409_CONFLICT,
            code="COPY_ALREADY_RETURNED",
            message=f"{Messages.RETURN_COPY_NOT_BORROWED} (mã cuốn sách: {missing_text})",
            details={"conflicting_copy_ids": missing_open_ids},
        )

    # Step 3: Validate `NgayTra >= NgayMuon` and compute Formulas (2.5)–(2.8), (2.11).
    computed_by_copy: dict[int, _ComputedReturnLine] = {}
    period_fine_total = 0

    for cid in sorted_copy_ids:
        detail_id, _copy_id, title, borrow_date, due_date, edition_price = open_by_copy[cid]
        if payload.return_date < borrow_date:
            await db.rollback()
            raise AppError(
                status_code=status.HTTP_400_BAD_REQUEST,
                code="RETURN_DATE_BEFORE_BORROW",
                message=(
                    f"{Messages.RETURN_DATE_BEFORE_BORROW} mã {cid} "
                    f"(ngày mượn: {_format_date_vn(borrow_date)})"
                ),
                details={"copy_id": cid, "borrow_date": borrow_date.isoformat()},
            )

        condition = parsed_conditions[cid]
        req_damage_rate = requested_damage_rates[cid]
        borrow_days = calculate_borrow_days(borrow_date, payload.return_date)
        late_days = calculate_late_days(due_date, payload.return_date)
        late_fine = calculate_late_fine(late_days, daily_fine_rate)

        applied_damage_rate: int | None = None
        if condition == ReturnCondition.LOST:
            line_comp_rate = default_comp_rate
            line_retires_book = True
        elif condition == ReturnCondition.DAMAGED:
            if req_damage_rate is not None:
                if req_damage_rate not in damage_tier_by_rate:
                    await db.rollback()
                    raise AppError(
                        status_code=status.HTTP_400_BAD_REQUEST,
                        code="INVALID_DAMAGE_LEVEL",
                        message=f"{Messages.RETURN_DAMAGE_LEVEL_INVALID} ({req_damage_rate}%)",
                        details={"copy_id": cid, "damage_rate": req_damage_rate},
                    )
                tier_comp_rate, tier_retires_book = damage_tier_by_rate[req_damage_rate]
                applied_damage_rate = req_damage_rate
                line_comp_rate = tier_comp_rate if apply_compensation else Decimal("0.00")
                line_retires_book = tier_retires_book
            else:
                line_comp_rate = default_comp_rate
                line_retires_book = True
        else:
            line_comp_rate = Decimal("0.00")
            line_retires_book = False

        compensation_amount = (
            calculate_compensation_amount(edition_price, line_comp_rate)
            if condition in (ReturnCondition.LOST, ReturnCondition.DAMAGED)
            else 0
        )
        if (
            late_fine > MAX_BOOK_PRICE
            or compensation_amount > MAX_BOOK_PRICE
            or period_fine_total + late_fine + compensation_amount > MAX_BOOK_PRICE
        ):
            await db.rollback()
            raise AppError(
                status_code=status.HTTP_400_BAD_REQUEST,
                code="FINE_AMOUNT_OVERFLOW",
                message=Messages.FINE_AMOUNT_OVERFLOW,
                details={"copy_id": cid},
            )
        period_fine_total += late_fine + compensation_amount

        computed_by_copy[cid] = _ComputedReturnLine(
            borrow_detail_id=int(detail_id),
            copy_id=cid,
            title=title,
            borrow_date=borrow_date,
            due_date=due_date,
            edition_price=Decimal(edition_price),
            borrow_days=borrow_days,
            late_days=late_days,
            return_condition=condition,
            applied_damage_rate=applied_damage_rate,
            applied_comp_rate=line_comp_rate,
            retires_book=line_retires_book,
            late_fine=late_fine,
            compensation_amount=compensation_amount,
        )

    if int(reader.total_debt) + period_fine_total > MAX_BOOK_PRICE:
        await db.rollback()
        raise AppError(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="DEBT_AMOUNT_OVERFLOW",
            message=Messages.DEBT_AMOUNT_OVERFLOW,
        )

    # Step 4: Atomic SQL debt update — Formula (2.9) (`UPDATE ... RETURNING tongno`).
    new_total_debt_raw = await db.scalar(
        update(Reader)
        .where(Reader.id == reader.id)
        .values(total_debt=Reader.total_debt + Decimal(period_fine_total))
        .returning(Reader.total_debt)
    )
    if new_total_debt_raw is None:
        await db.rollback()
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="NOT_FOUND",
            message=Messages.READER_NOT_FOUND,
        )
    new_total_debt = int(new_total_debt_raw)

    # Step 5: Insert `PHIEUTRA`.
    return_slip = ReturnSlip(
        reader_id=reader.id,
        return_date=payload.return_date,
        applied_fine_rate=Decimal(daily_fine_rate),
        period_fine_total=Decimal(period_fine_total),
        new_total_debt=Decimal(new_total_debt),
    )
    db.add(return_slip)
    await db.flush()

    # Step 6: Conditionally close `CTMUON`, update `CUONSACH` (`MaCuonSach ASC`), add `PHIEUXULY`.
    loss_record_ids_by_copy: dict[int, int | None] = {}
    for cid in sorted_copy_ids:
        line = computed_by_copy[cid]

        ct_res = await db.execute(
            update(BorrowDetail)
            .where(
                BorrowDetail.id == line.borrow_detail_id,
                BorrowDetail.return_slip_id.is_(None),
            )
            .values(
                return_slip_id=return_slip.id,
                late_fine=Decimal(line.late_fine),
            )
        )
        if ct_res.rowcount != 1:
            await db.rollback()
            raise AppError(
                status_code=status.HTTP_409_CONFLICT,
                code="COPY_ALREADY_RETURNED",
                message=f"Cuốn sách mã {cid} đã được trả bởi một giao dịch khác",
                details={"conflicting_copy_ids": [cid]},
            )

        target_status = (
            BookCopyStatus.RETIRED.value
            if line.retires_book
            else BookCopyStatus.AVAILABLE.value
        )
        copy_res = await db.execute(
            update(BookCopy)
            .where(
                BookCopy.id == cid,
                BookCopy.status == BookCopyStatus.BORROWED.value,
            )
            .values(status=target_status)
        )
        if copy_res.rowcount != 1:
            await db.rollback()
            raise AppError(
                status_code=status.HTTP_409_CONFLICT,
                code="COPY_ALREADY_RETURNED",
                message=f"Cuốn sách mã {cid} không còn ở trạng thái Đang được mượn",
                details={"conflicting_copy_ids": [cid]},
            )

        if line.return_condition in (ReturnCondition.LOST, ReturnCondition.DAMAGED):
            loss_record = LossDamageRecord(
                borrow_detail_id=line.borrow_detail_id,
                book_condition=line.return_condition.value,
                applied_damage_rate=line.applied_damage_rate,
                applied_price=line.edition_price,
                applied_comp_rate=line.applied_comp_rate,
                compensation_amount=Decimal(line.compensation_amount),
            )
            db.add(loss_record)
            await db.flush()
            loss_record_ids_by_copy[cid] = loss_record.id
        else:
            loss_record_ids_by_copy[cid] = None

    return_slip_id = return_slip.id
    return_slip_date = return_slip.return_date
    await db.commit()

    return ReturnSlipResponse(
        return_slip_id=return_slip_id,
        reader_id=reader_id,
        full_name=reader_full_name,
        return_date=return_slip_date,
        applied_fine_rate=daily_fine_rate,
        period_fine_total=period_fine_total,
        new_total_debt=new_total_debt,
        items=[
            ReturnSlipItemResponse(
                borrow_detail_id=computed_by_copy[cid].borrow_detail_id,
                copy_id=cid,
                title=computed_by_copy[cid].title,
                borrow_date=computed_by_copy[cid].borrow_date,
                due_date=computed_by_copy[cid].due_date,
                borrow_days=computed_by_copy[cid].borrow_days,
                late_days=computed_by_copy[cid].late_days,
                return_condition=computed_by_copy[cid].return_condition.value,
                applied_damage_rate=computed_by_copy[cid].applied_damage_rate,
                applied_comp_rate=(
                    float(computed_by_copy[cid].applied_comp_rate)
                    if computed_by_copy[cid].return_condition
                    in (ReturnCondition.LOST, ReturnCondition.DAMAGED)
                    else None
                ),
                late_fine=computed_by_copy[cid].late_fine,
                compensation_amount=computed_by_copy[cid].compensation_amount,
                loss_record_id=loss_record_ids_by_copy[cid],
            )
            for cid in ordered_copy_ids
        ],
    )


# --- MH15: Lost / Damaged Book Record Snapshot (BM9, YC7 & YC9) ---


async def get_loss_record(db: AsyncSession, record_id: int) -> LossRecordResponse:
    """Fetch persisted BM9 historical snapshot from `PHIEUXULY` & `PHIEUTRA` (MH15)."""
    _validate_positive_int32(record_id, Messages.LOSS_RECORD_NOT_FOUND)

    stmt = (
        select(
            LossDamageRecord.id,
            BorrowDetail.copy_id,
            BookTitle.title,
            ReturnSlip.return_date,
            LossDamageRecord.book_condition,
            LossDamageRecord.applied_damage_rate,
            Reader.full_name,
            LossDamageRecord.applied_price,
            LossDamageRecord.applied_comp_rate,
            LossDamageRecord.compensation_amount,
            ReturnSlip.new_total_debt,
        )
        .join(BorrowDetail, LossDamageRecord.borrow_detail_id == BorrowDetail.id)
        .join(ReturnSlip, BorrowDetail.return_slip_id == ReturnSlip.id)
        .join(Reader, ReturnSlip.reader_id == Reader.id)
        .join(BookCopy, BorrowDetail.copy_id == BookCopy.id)
        .join(BookEdition, BookCopy.edition_id == BookEdition.id)
        .join(BookTitle, BookEdition.book_title_id == BookTitle.id)
        .where(LossDamageRecord.id == record_id)
    )
    row = (await db.execute(stmt)).first()
    if row is None:
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="NOT_FOUND",
            message=Messages.LOSS_RECORD_NOT_FOUND,
        )

    (
        loss_record_id,
        copy_id,
        title,
        return_date,
        book_condition,
        applied_damage_rate,
        reader_full_name,
        applied_price,
        applied_comp_rate,
        compensation_amount,
        new_total_debt,
    ) = row

    return LossRecordResponse(
        loss_record_id=int(loss_record_id),
        copy_id=int(copy_id),
        title=title,
        return_date=return_date,
        book_condition=book_condition,
        applied_damage_rate=int(applied_damage_rate) if applied_damage_rate is not None else None,
        reader_full_name=reader_full_name,
        applied_price=int(applied_price),
        applied_comp_rate=float(Decimal(applied_comp_rate).quantize(_TWO_DECIMALS)),
        compensation_amount=int(compensation_amount),
        new_total_debt=int(new_total_debt),
    )


# --- MH16: Fine Context & Create Fine Receipt (YC8, BM8, "QĐ8", Formula 2.10) ---


async def get_fine_context(db: AsyncSession, reader_id: int) -> FineContextResponse:
    """Load reader current debt and today's `Asia/Ho_Chi_Minh` collection date (MH16)."""
    _validate_positive_int32(reader_id, Messages.READER_NOT_FOUND)

    reader = await db.get(Reader, reader_id)
    if reader is None:
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="NOT_FOUND",
            message=Messages.READER_NOT_FOUND,
        )

    return FineContextResponse(
        reader_id=reader.id,
        full_name=reader.full_name,
        total_debt=int(reader.total_debt),
        collection_date=get_today(),
    )


async def create_fine_receipt(
    db: AsyncSession,
    payload: FineCreateRequest,
) -> FineReceiptResponse:
    """Create a fine payment receipt with atomic conditional debt subtraction (BM8, "QĐ8").

    Follows Section 2.2.9 B6, Section 4.1.8, Formula (2.10), and Table 5.33 #4:
    Executes `UPDATE docgia SET tongno = tongno - :amt WHERE madocgia = :id AND tongno >= :amt
    RETURNING tongno` so concurrent payments can never drive debt negative or lose updates.
    """
    _validate_positive_int32(payload.reader_id, Messages.READER_NOT_FOUND)

    if payload.amount_collected < 1 or payload.amount_collected > MAX_BOOK_PRICE:
        raise AppError(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="INVALID_FINE_AMOUNT",
            message=Messages.FINE_AMOUNT_INVALID,
        )

    amount_dec = Decimal(payload.amount_collected)
    updated_row = (
        await db.execute(
            update(Reader)
            .where(
                Reader.id == payload.reader_id,
                Reader.total_debt >= amount_dec,
            )
            .values(total_debt=Reader.total_debt - amount_dec)
            .returning(Reader.total_debt, Reader.full_name)
        )
    ).first()

    if updated_row is None:
        await db.rollback()
        existing = await db.get(Reader, payload.reader_id)
        if existing is None:
            raise AppError(
                status_code=status.HTTP_404_NOT_FOUND,
                code="NOT_FOUND",
                message=Messages.READER_NOT_FOUND,
            )
        current_debt = int(existing.total_debt)
        conflict_message = (
            Messages.FINE_NO_DEBT
            if current_debt == 0
            else (
                f"{Messages.FINE_EXCEEDS_DEBT} "
                f"(tổng nợ hiện tại: {_format_vnd_vn(current_debt)} đồng)"
            )
        )
        raise AppError(
            status_code=status.HTTP_409_CONFLICT,
            code="FINE_DEBT_CHANGED",
            message=conflict_message,
            details={"current_debt": current_debt},
        )

    remaining_debt = int(updated_row[0])
    reader_full_name = str(updated_row[1])
    debt_before = remaining_debt + payload.amount_collected
    collection_date = get_today()

    fine_receipt = FineReceipt(
        reader_id=payload.reader_id,
        collection_date=collection_date,
        debt_before=Decimal(debt_before),
        amount_collected=amount_dec,
        remaining_debt=Decimal(remaining_debt),
    )
    db.add(fine_receipt)
    await db.commit()
    await db.refresh(fine_receipt)

    return FineReceiptResponse(
        fine_receipt_id=fine_receipt.id,
        reader_id=fine_receipt.reader_id,
        full_name=reader_full_name,
        collection_date=fine_receipt.collection_date,
        debt_before=debt_before,
        amount_collected=payload.amount_collected,
        remaining_debt=remaining_debt,
        is_voided=bool(fine_receipt.is_voided),
        void_reason=fine_receipt.void_reason,
        voided_by=fine_receipt.voided_by,
        voided_at=fine_receipt.voided_at,
    )


async def void_fine_receipt(
    db: AsyncSession,
    fine_receipt_id: int,
    payload: FineVoidRequest,
    *,
    actor_username: str,
) -> FineReceiptResponse:
    """Void a fine receipt with mandatory audit reason and restore reader debt (MH16, YC8)."""
    _validate_positive_int32(fine_receipt_id, Messages.FINE_RECEIPT_NOT_FOUND)

    reason = normalize_collapsed(payload.reason)
    if len(reason) < 3 or len(reason) > 255:
        raise AppError(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="INVALID_VOID_REASON",
            message=Messages.FINE_VOID_REASON_INVALID,
        )

    existing_reader_id = await db.scalar(
        select(FineReceipt.reader_id).where(FineReceipt.id == fine_receipt_id)
    )
    if existing_reader_id is None:
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="NOT_FOUND",
            message=Messages.FINE_RECEIPT_NOT_FOUND,
        )

    # Lock DOCGIA first (matching circulation lock order), then PHIEUTHU.
    reader = await db.scalar(
        select(Reader).where(Reader.id == int(existing_reader_id)).with_for_update()
    )
    receipt = await db.scalar(
        select(FineReceipt).where(FineReceipt.id == fine_receipt_id).with_for_update()
    )
    if reader is None or receipt is None:
        await db.rollback()
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="NOT_FOUND",
            message=Messages.FINE_RECEIPT_NOT_FOUND,
        )

    if receipt.is_voided:
        await db.rollback()
        raise AppError(
            status_code=status.HTTP_409_CONFLICT,
            code="FINE_RECEIPT_ALREADY_VOIDED",
            message=Messages.FINE_RECEIPT_ALREADY_VOIDED,
        )

    refund_amount = int(receipt.amount_collected)
    if int(reader.total_debt) + refund_amount > MAX_BOOK_PRICE:
        await db.rollback()
        raise AppError(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="DEBT_AMOUNT_OVERFLOW",
            message=Messages.DEBT_AMOUNT_OVERFLOW,
        )

    await db.execute(
        update(Reader)
        .where(Reader.id == reader.id)
        .values(total_debt=Reader.total_debt + Decimal(refund_amount))
    )
    receipt.is_voided = True
    receipt.void_reason = reason
    receipt.voided_by = actor_username
    receipt.voided_at = datetime.now(UTC)

    reader_full_name = reader.full_name
    await db.commit()
    await db.refresh(receipt)

    return FineReceiptResponse(
        fine_receipt_id=receipt.id,
        reader_id=receipt.reader_id,
        full_name=reader_full_name,
        collection_date=receipt.collection_date,
        debt_before=int(receipt.debt_before),
        amount_collected=int(receipt.amount_collected),
        remaining_debt=int(receipt.remaining_debt),
        is_voided=bool(receipt.is_voided),
        void_reason=receipt.void_reason,
        voided_by=receipt.voided_by,
        voided_at=receipt.voided_at,
    )


# --- History & Detail Queries for MH13, MH14, MH16 ---


async def list_borrow_slips(db: AsyncSession) -> BorrowSlipListResponse:
    """List persisted borrow slips ordered newest first (`MaPhieuMuon DESC`, MH13)."""
    stmt = (
        select(
            BorrowSlip.id,
            BorrowSlip.reader_id,
            Reader.full_name,
            BorrowSlip.borrow_date,
            BorrowSlip.due_date,
            func.count(BorrowDetail.id),
            func.coalesce(
                func.sum(case((BorrowDetail.return_slip_id.is_not(None), 1), else_=0)),
                0,
            ),
        )
        .join(Reader, BorrowSlip.reader_id == Reader.id)
        .outerjoin(BorrowDetail, BorrowDetail.borrow_slip_id == BorrowSlip.id)
        .group_by(
            BorrowSlip.id,
            BorrowSlip.reader_id,
            Reader.full_name,
            BorrowSlip.borrow_date,
            BorrowSlip.due_date,
        )
        .order_by(BorrowSlip.id.desc())
    )
    rows = (await db.execute(stmt)).all()
    items = [
        BorrowSlipSummaryResponse(
            borrow_slip_id=int(slip_id),
            reader_id=int(reader_id),
            full_name=full_name,
            borrow_date=borrow_date,
            due_date=due_date,
            total_books=int(total_books),
            returned_books=int(returned_books),
        )
        for (
            slip_id,
            reader_id,
            full_name,
            borrow_date,
            due_date,
            total_books,
            returned_books,
        ) in rows
    ]
    return BorrowSlipListResponse(items=items)


async def get_borrow_slip_detail(
    db: AsyncSession,
    borrow_slip_id: int,
) -> BorrowSlipDetailResponse:
    """Fetch complete BM6 borrow slip detail with per-copy return status (MH13)."""
    _validate_positive_int32(borrow_slip_id, Messages.BORROW_SLIP_NOT_FOUND)

    header = (
        await db.execute(
            select(BorrowSlip, Reader.full_name)
            .join(Reader, BorrowSlip.reader_id == Reader.id)
            .where(BorrowSlip.id == borrow_slip_id)
        )
    ).first()
    if header is None:
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="NOT_FOUND",
            message=Messages.BORROW_SLIP_NOT_FOUND,
        )
    slip, full_name = header

    detail_rows = (
        await db.execute(
            select(
                BorrowDetail.copy_id,
                BorrowDetail.return_slip_id,
                ReturnSlip.return_date,
                BookTitle.id,
                BookTitle.title,
                Genre.name,
            )
            .join(BookCopy, BorrowDetail.copy_id == BookCopy.id)
            .join(BookEdition, BookCopy.edition_id == BookEdition.id)
            .join(BookTitle, BookEdition.book_title_id == BookTitle.id)
            .join(Genre, BookTitle.genre_id == Genre.id)
            .outerjoin(ReturnSlip, BorrowDetail.return_slip_id == ReturnSlip.id)
            .where(BorrowDetail.borrow_slip_id == slip.id)
            .order_by(BorrowDetail.copy_id.asc())
        )
    ).all()

    title_ids = {int(row[3]) for row in detail_rows}
    authors_by_title = await _load_author_names_by_title_ids(db, title_ids)

    items = [
        BorrowSlipDetailItemResponse(
            copy_id=int(copy_id),
            title=title,
            genre_name=genre_name,
            authors=authors_by_title.get(int(title_id), []),
            is_returned=return_slip_id is not None,
            return_slip_id=int(return_slip_id) if return_slip_id is not None else None,
            return_date=return_date,
        )
        for copy_id, return_slip_id, return_date, title_id, title, genre_name in detail_rows
    ]
    return BorrowSlipDetailResponse(
        borrow_slip_id=slip.id,
        reader_id=slip.reader_id,
        full_name=full_name,
        borrow_date=slip.borrow_date,
        due_date=slip.due_date,
        items=items,
    )


async def update_borrow_slip(
    db: AsyncSession,
    borrow_slip_id: int,
    payload: BorrowUpdateRequest,
) -> BorrowSlipDetailResponse:
    """Update borrow date and/or borrowed copy list when zero copies have been returned (MH13)."""
    _validate_positive_int32(borrow_slip_id, Messages.BORROW_SLIP_NOT_FOUND)

    today = get_today()
    if payload.borrow_date > today:
        raise AppError(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="FUTURE_DATE_NOT_ALLOWED",
            message=Messages.BORROW_DATE_FUTURE,
        )

    if not payload.copy_ids:
        raise AppError(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="EMPTY_BORROW_COPIES",
            message=Messages.BORROW_COPIES_REQUIRED,
        )

    seen_copy_ids: set[int] = set()
    for copy_id in payload.copy_ids:
        if copy_id < 1 or copy_id > MAX_PG_INT32:
            raise AppError(
                status_code=status.HTTP_400_BAD_REQUEST,
                code="INVALID_BOOK_COPY",
                message=Messages.BORROW_COPY_NOT_FOUND,
                details={"invalid_copy_id": copy_id},
            )
        if copy_id in seen_copy_ids:
            raise AppError(
                status_code=status.HTTP_400_BAD_REQUEST,
                code="DUPLICATE_BORROW_COPIES",
                message=Messages.BORROW_COPIES_DUPLICATE,
                details={"duplicate_copy_id": copy_id},
            )
        seen_copy_ids.add(copy_id)

    reader_id_preview = await db.scalar(
        select(BorrowSlip.reader_id).where(BorrowSlip.id == borrow_slip_id)
    )
    if reader_id_preview is None:
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="NOT_FOUND",
            message=Messages.BORROW_SLIP_NOT_FOUND,
        )

    # Lock `DOCGIA` first, then `PHIEUMUON`, matching the deadlock-free lock hierarchy.
    reader = await db.scalar(
        select(Reader).where(Reader.id == reader_id_preview).with_for_update()
    )
    slip = await db.scalar(
        select(BorrowSlip).where(BorrowSlip.id == borrow_slip_id).with_for_update()
    )
    if reader is None or slip is None:
        await db.rollback()
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="NOT_FOUND",
            message=Messages.BORROW_SLIP_NOT_FOUND,
        )

    existing_details = (
        await db.scalars(
            select(BorrowDetail)
            .where(BorrowDetail.borrow_slip_id == slip.id)
            .order_by(BorrowDetail.copy_id.asc())
        )
    ).all()

    if any(detail.return_slip_id is not None for detail in existing_details):
        await db.rollback()
        raise AppError(
            status_code=status.HTTP_409_CONFLICT,
            code="BORROW_SLIP_HAS_RETURNS",
            message=Messages.BORROW_SLIP_HAS_RETURNS,
        )

    try:
        params = await get_settings_map(db)
    except AppError:
        await db.rollback()
        raise
    max_borrow_books = int(params[ParamKey.MAX_BORROW_BOOKS])
    max_borrow_days = int(params[ParamKey.MAX_BORROW_DAYS])

    if payload.borrow_date < reader.card_created_date:
        await db.rollback()
        raise AppError(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="BORROW_DATE_BEFORE_CREATED",
            message=(
                f"{Messages.BORROW_DATE_BEFORE_CREATED} "
                f"({_format_date_vn(reader.card_created_date)})"
            ),
        )
    if payload.borrow_date > reader.card_expiry_date:
        await db.rollback()
        raise AppError(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="BORROW_CARD_EXPIRED",
            message=(
                f"{Messages.BORROW_CARD_EXPIRED} "
                f"(ngày hết hạn: {_format_date_vn(reader.card_expiry_date)})"
            ),
        )

    other_open_loans = (
        await db.execute(
            select(BorrowDetail.copy_id, BorrowSlip.due_date)
            .join(BorrowSlip, BorrowDetail.borrow_slip_id == BorrowSlip.id)
            .where(
                BorrowSlip.reader_id == reader.id,
                BorrowSlip.id != slip.id,
                BorrowDetail.return_slip_id.is_(None),
            )
        )
    ).all()

    overdue_copy_ids = sorted(
        int(cid) for cid, due_date in other_open_loans if due_date < payload.borrow_date
    )
    if overdue_copy_ids:
        await db.rollback()
        copies_text = ", ".join(str(cid) for cid in overdue_copy_ids)
        raise AppError(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="BORROW_READER_OVERDUE",
            message=f"{Messages.BORROW_READER_OVERDUE} (mã cuốn sách quá hạn: {copies_text})",
            details={"overdue_copy_ids": overdue_copy_ids},
        )

    other_open_count = len(other_open_loans)
    if other_open_count + len(seen_copy_ids) > max_borrow_books:
        await db.rollback()
        raise AppError(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="BORROW_QUOTA_EXCEEDED",
            message=(
                f"Tổng số sách mượn ({other_open_count} đang mượn ở phiếu khác + "
                f"{len(seen_copy_ids)} trên phiếu này) vượt quá mức tối đa "
                f"{max_borrow_books} quyển theo QĐ6"
            ),
            details={
                "other_open_count": other_open_count,
                "requested_count": len(seen_copy_ids),
                "max_borrow_books": max_borrow_books,
            },
        )

    current_copy_ids = {int(d.copy_id) for d in existing_details}
    to_remove_ids = current_copy_ids - seen_copy_ids
    to_add_ids = seen_copy_ids - current_copy_ids
    sorted_requested_ids = sorted(seen_copy_ids)
    all_affected_ids = sorted(current_copy_ids | seen_copy_ids)

    copy_rows = (
        await db.execute(
            select(BookCopy.id, BookCopy.status, BookReceiptSlip.receipt_date)
            .join(BookReceiptSlip, BookCopy.receipt_id == BookReceiptSlip.id)
            .where(BookCopy.id.in_(sorted_requested_ids))
            .order_by(BookCopy.id.asc())
        )
    ).all()
    copy_meta = {
        int(cid): (row_status, row_receipt_date)
        for cid, row_status, row_receipt_date in copy_rows
    }

    missing_copy_ids = [cid for cid in sorted_requested_ids if cid not in copy_meta]
    if missing_copy_ids:
        await db.rollback()
        missing_text = ", ".join(str(cid) for cid in missing_copy_ids)
        raise AppError(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="BOOK_COPY_NOT_FOUND",
            message=f"{Messages.BORROW_COPY_NOT_FOUND} (mã cuốn sách: {missing_text})",
            details={"missing_copy_ids": missing_copy_ids},
        )

    unavailable_add_ids = [
        cid for cid in sorted(to_add_ids) if copy_meta[cid][0] != BookCopyStatus.AVAILABLE.value
    ]
    if unavailable_add_ids:
        await db.rollback()
        conflict_text = ", ".join(str(cid) for cid in unavailable_add_ids)
        raise AppError(
            status_code=status.HTTP_409_CONFLICT,
            code="BOOK_COPY_UNAVAILABLE",
            message=f"{Messages.BORROW_COPY_UNAVAILABLE} (mã cuốn sách: {conflict_text})",
            details={"conflicting_copy_ids": unavailable_add_ids},
        )

    last_return_rows = (
        await db.execute(
            select(BorrowDetail.copy_id, func.max(ReturnSlip.return_date))
            .select_from(BorrowDetail)
            .join(ReturnSlip, BorrowDetail.return_slip_id == ReturnSlip.id)
            .where(BorrowDetail.copy_id.in_(sorted_requested_ids))
            .group_by(BorrowDetail.copy_id)
        )
    ).all()
    last_return_by_copy = {
        int(cid): ret_date for cid, ret_date in last_return_rows if ret_date is not None
    }

    for cid in sorted_requested_ids:
        receipt_date = copy_meta[cid][1]
        if payload.borrow_date < receipt_date:
            await db.rollback()
            raise AppError(
                status_code=status.HTTP_400_BAD_REQUEST,
                code="BORROW_DATE_BEFORE_RECEIPT",
                message=(
                    f"{Messages.BORROW_DATE_BEFORE_RECEIPT} mã {cid} "
                    f"(ngày nhập: {_format_date_vn(receipt_date)})"
                ),
                details={"copy_id": cid, "receipt_date": receipt_date.isoformat()},
            )
        last_ret = last_return_by_copy.get(cid)
        if last_ret is not None and payload.borrow_date < last_ret:
            await db.rollback()
            raise AppError(
                status_code=status.HTTP_400_BAD_REQUEST,
                code="BORROW_DATE_BEFORE_LAST_RETURN",
                message=(
                    f"{Messages.BORROW_DATE_BEFORE_LAST_RETURN} mã {cid} "
                    f"(ngày trả gần nhất: {_format_date_vn(last_ret)})"
                ),
                details={"copy_id": cid, "last_return_date": last_ret.isoformat()},
            )

    try:
        new_due_date = calculate_due_date(payload.borrow_date, max_borrow_days)
    except AppError:
        await db.rollback()
        raise

    # Apply copy locks & mutations in deterministic `copy_id ASC` order to prevent deadlocks.
    try:
        for cid in all_affected_ids:
            if cid in to_remove_ids:
                await db.execute(
                    delete(BorrowDetail).where(
                        BorrowDetail.borrow_slip_id == slip.id,
                        BorrowDetail.copy_id == cid,
                    )
                )
                await db.execute(
                    update(BookCopy)
                    .where(BookCopy.id == cid)
                    .values(status=BookCopyStatus.AVAILABLE.value)
                )
            elif cid in to_add_ids:
                update_res = await db.execute(
                    update(BookCopy)
                    .where(
                        BookCopy.id == cid,
                        BookCopy.status == BookCopyStatus.AVAILABLE.value,
                    )
                    .values(status=BookCopyStatus.BORROWED.value)
                )
                if update_res.rowcount != 1:
                    await db.rollback()
                    raise AppError(
                        status_code=status.HTTP_409_CONFLICT,
                        code="BOOK_COPY_UNAVAILABLE",
                        message=(
                            f"Cuốn sách mã {cid} đã bị mượn hoặc ngừng lưu hành đồng thời, "
                            "không thể cập nhật phiếu mượn"
                        ),
                        details={"conflicting_copy_ids": [cid]},
                    )
                latest_return_locked = await db.scalar(
                    select(func.max(ReturnSlip.return_date))
                    .select_from(BorrowDetail)
                    .join(ReturnSlip, BorrowDetail.return_slip_id == ReturnSlip.id)
                    .where(BorrowDetail.copy_id == cid)
                )
                if latest_return_locked is not None and payload.borrow_date < latest_return_locked:
                    await db.rollback()
                    raise AppError(
                        status_code=status.HTTP_400_BAD_REQUEST,
                        code="BORROW_DATE_BEFORE_LAST_RETURN",
                        message=(
                            f"{Messages.BORROW_DATE_BEFORE_LAST_RETURN} mã {cid} "
                            f"(ngày trả gần nhất: {_format_date_vn(latest_return_locked)})"
                        ),
                        details={
                            "copy_id": cid,
                            "last_return_date": latest_return_locked.isoformat(),
                        },
                    )
                db.add(
                    BorrowDetail(
                        borrow_slip_id=slip.id,
                        copy_id=cid,
                        return_slip_id=None,
                        late_fine=Decimal("0"),
                    )
                )

        slip.borrow_date = payload.borrow_date
        slip.due_date = new_due_date
        await db.flush()
    except IntegrityError as exc:
        await db.rollback()
        if get_pg_error_code(exc) == PG_UNIQUE_VIOLATION:
            raise AppError(
                status_code=status.HTTP_409_CONFLICT,
                code="BOOK_COPY_UNAVAILABLE",
                message=Messages.BORROW_COPY_UNAVAILABLE,
                details={"conflicting_copy_ids": sorted(to_add_ids)},
            ) from exc
        raise

    await db.commit()
    return await get_borrow_slip_detail(db, borrow_slip_id)


async def delete_borrow_slip(db: AsyncSession, borrow_slip_id: int) -> str:
    """Cancel a borrow slip with zero returned copies and restore all copies to available (MH13)."""
    _validate_positive_int32(borrow_slip_id, Messages.BORROW_SLIP_NOT_FOUND)

    reader_id_preview = await db.scalar(
        select(BorrowSlip.reader_id).where(BorrowSlip.id == borrow_slip_id)
    )
    if reader_id_preview is None:
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="NOT_FOUND",
            message=Messages.BORROW_SLIP_NOT_FOUND,
        )

    reader = await db.scalar(
        select(Reader).where(Reader.id == reader_id_preview).with_for_update()
    )
    slip = await db.scalar(
        select(BorrowSlip).where(BorrowSlip.id == borrow_slip_id).with_for_update()
    )
    if reader is None or slip is None:
        await db.rollback()
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="NOT_FOUND",
            message=Messages.BORROW_SLIP_NOT_FOUND,
        )

    details = (
        await db.scalars(
            select(BorrowDetail)
            .where(BorrowDetail.borrow_slip_id == slip.id)
            .order_by(BorrowDetail.copy_id.asc())
        )
    ).all()

    if any(detail.return_slip_id is not None for detail in details):
        await db.rollback()
        raise AppError(
            status_code=status.HTTP_409_CONFLICT,
            code="BORROW_SLIP_HAS_RETURNS",
            message=Messages.BORROW_SLIP_HAS_RETURNS,
        )

    copy_ids = sorted(int(detail.copy_id) for detail in details)
    await db.execute(delete(BorrowDetail).where(BorrowDetail.borrow_slip_id == slip.id))
    for cid in copy_ids:
        await db.execute(
            update(BookCopy)
            .where(BookCopy.id == cid)
            .values(status=BookCopyStatus.AVAILABLE.value)
        )
    await db.execute(delete(BorrowSlip).where(BorrowSlip.id == slip.id))
    await db.commit()

    return Messages.BORROW_SLIP_DELETE_SUCCESS


async def _evaluate_return_slip_lock_reason(
    db: AsyncSession,
    *,
    return_slip_id: int,
    period_fine_total: int,
    reader_total_debt: int,
) -> str | None:
    """Evaluate whether a return slip can safely be edited or cancelled."""
    if reader_total_debt < period_fine_total:
        return Messages.RETURN_SLIP_LOCKED_DEBT_PAID

    slip_lines = (
        await db.execute(
            select(
                BorrowDetail.id,
                BorrowDetail.copy_id,
                BookCopy.status,
                LossDamageRecord.id,
            )
            .join(BookCopy, BorrowDetail.copy_id == BookCopy.id)
            .outerjoin(LossDamageRecord, LossDamageRecord.borrow_detail_id == BorrowDetail.id)
            .where(BorrowDetail.return_slip_id == return_slip_id)
        )
    ).all()

    if not slip_lines:
        return None

    copy_ids = [int(row[1]) for row in slip_lines]
    max_detail_by_copy = {
        int(cid): int(max_id)
        for cid, max_id in (
            await db.execute(
                select(BorrowDetail.copy_id, func.max(BorrowDetail.id))
                .where(BorrowDetail.copy_id.in_(copy_ids))
                .group_by(BorrowDetail.copy_id)
            )
        ).all()
    }
    open_borrow_copies = {
        int(cid)
        for cid in (
            await db.scalars(
                select(BorrowDetail.copy_id)
                .where(
                    BorrowDetail.copy_id.in_(copy_ids),
                    BorrowDetail.return_slip_id.is_(None),
                )
                .distinct()
            )
        ).all()
    }

    for detail_id, copy_id, copy_status, loss_id in slip_lines:
        cid = int(copy_id)
        if (
            copy_status == BookCopyStatus.BORROWED.value
            or cid in open_borrow_copies
            or max_detail_by_copy.get(cid, int(detail_id)) > int(detail_id)
        ):
            return f"{Messages.RETURN_SLIP_LOCKED_REBORROWED} (mã cuốn sách: #{cid})"
        if loss_id is None and copy_status == BookCopyStatus.RETIRED.value:
            return f"{Messages.RETURN_SLIP_LOCKED_RETIRED} (mã cuốn sách: #{cid})"

    return None


async def list_return_slips(db: AsyncSession) -> ReturnSlipListResponse:
    """List persisted return slips ordered newest first (`MaPhieuTra DESC`, MH14)."""
    stmt = (
        select(
            ReturnSlip.id,
            ReturnSlip.reader_id,
            Reader.full_name,
            Reader.total_debt,
            ReturnSlip.return_date,
            func.count(BorrowDetail.id),
            func.count(LossDamageRecord.id),
            ReturnSlip.period_fine_total,
            ReturnSlip.new_total_debt,
        )
        .join(Reader, ReturnSlip.reader_id == Reader.id)
        .outerjoin(BorrowDetail, BorrowDetail.return_slip_id == ReturnSlip.id)
        .outerjoin(LossDamageRecord, LossDamageRecord.borrow_detail_id == BorrowDetail.id)
        .group_by(
            ReturnSlip.id,
            ReturnSlip.reader_id,
            Reader.full_name,
            Reader.total_debt,
            ReturnSlip.return_date,
            ReturnSlip.period_fine_total,
            ReturnSlip.new_total_debt,
        )
        .order_by(ReturnSlip.id.desc())
    )
    rows = (await db.execute(stmt)).all()

    # Batch-load copy statuses & latest borrow detail IDs for fast lock checks.
    slip_ids = [int(row[0]) for row in rows]
    lines_by_slip: dict[int, list[tuple[int, int, str, int | None]]] = defaultdict(list)
    all_copy_ids: set[int] = set()
    if slip_ids:
        line_rows = (
            await db.execute(
                select(
                    BorrowDetail.return_slip_id,
                    BorrowDetail.id,
                    BorrowDetail.copy_id,
                    BookCopy.status,
                    LossDamageRecord.id,
                )
                .join(BookCopy, BorrowDetail.copy_id == BookCopy.id)
                .outerjoin(
                    LossDamageRecord, LossDamageRecord.borrow_detail_id == BorrowDetail.id
                )
                .where(BorrowDetail.return_slip_id.in_(slip_ids))
            )
        ).all()
        for r_slip_id, detail_id, copy_id, copy_status, loss_id in line_rows:
            cid = int(copy_id)
            all_copy_ids.add(cid)
            lines_by_slip[int(r_slip_id)].append(
                (int(detail_id), cid, str(copy_status), int(loss_id) if loss_id else None)
            )

    max_detail_by_copy: dict[int, int] = {}
    open_borrow_copies: set[int] = set()
    if all_copy_ids:
        max_detail_by_copy = {
            int(cid): int(max_id)
            for cid, max_id in (
                await db.execute(
                    select(BorrowDetail.copy_id, func.max(BorrowDetail.id))
                    .where(BorrowDetail.copy_id.in_(all_copy_ids))
                    .group_by(BorrowDetail.copy_id)
                )
            ).all()
        }
        open_borrow_copies = {
            int(cid)
            for cid in (
                await db.scalars(
                    select(BorrowDetail.copy_id)
                    .where(
                        BorrowDetail.copy_id.in_(all_copy_ids),
                        BorrowDetail.return_slip_id.is_(None),
                    )
                    .distinct()
                )
            ).all()
        }

    items: list[ReturnSlipSummaryResponse] = []
    for (
        slip_id,
        reader_id,
        full_name,
        reader_total_debt,
        return_date,
        total_books,
        loss_damage_count,
        period_fine_total,
        new_total_debt,
    ) in rows:
        sid = int(slip_id)
        lock_reason: str | None = None
        if int(reader_total_debt) < int(period_fine_total):
            lock_reason = Messages.RETURN_SLIP_LOCKED_DEBT_PAID
        else:
            for detail_id, cid, copy_status, loss_id in lines_by_slip.get(sid, []):
                if (
                    copy_status == BookCopyStatus.BORROWED.value
                    or cid in open_borrow_copies
                    or max_detail_by_copy.get(cid, detail_id) > detail_id
                ):
                    lock_reason = (
                        f"{Messages.RETURN_SLIP_LOCKED_REBORROWED} (mã cuốn sách: #{cid})"
                    )
                    break
                if loss_id is None and copy_status == BookCopyStatus.RETIRED.value:
                    lock_reason = (
                        f"{Messages.RETURN_SLIP_LOCKED_RETIRED} (mã cuốn sách: #{cid})"
                    )
                    break

        items.append(
            ReturnSlipSummaryResponse(
                return_slip_id=sid,
                reader_id=int(reader_id),
                full_name=full_name,
                return_date=return_date,
                total_books=int(total_books),
                loss_damage_count=int(loss_damage_count),
                period_fine_total=int(period_fine_total),
                new_total_debt=int(new_total_debt),
                can_modify=lock_reason is None,
                lock_reason=lock_reason,
            )
        )
    return ReturnSlipListResponse(items=items)


async def get_return_slip_edit_context(
    db: AsyncSession,
    return_slip_id: int,
) -> ReturnEditContextResponse:
    """Load return slip lines + reader's other open loans for guarded editing (MH14)."""
    _validate_positive_int32(return_slip_id, Messages.RETURN_SLIP_NOT_FOUND)

    header = (
        await db.execute(
            select(ReturnSlip, Reader)
            .join(Reader, ReturnSlip.reader_id == Reader.id)
            .where(ReturnSlip.id == return_slip_id)
        )
    ).first()
    if header is None:
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="NOT_FOUND",
            message=Messages.RETURN_SLIP_NOT_FOUND,
        )
    slip, reader = header

    lock_reason = await _evaluate_return_slip_lock_reason(
        db,
        return_slip_id=slip.id,
        period_fine_total=int(slip.period_fine_total),
        reader_total_debt=int(reader.total_debt),
    )

    slip_rows = (
        await db.execute(
            select(
                BorrowDetail.id,
                BorrowDetail.copy_id,
                BookTitle.title,
                BorrowSlip.borrow_date,
                BorrowSlip.due_date,
                BookEdition.price,
                LossDamageRecord.book_condition,
                LossDamageRecord.applied_damage_rate,
            )
            .join(BorrowSlip, BorrowDetail.borrow_slip_id == BorrowSlip.id)
            .join(BookCopy, BorrowDetail.copy_id == BookCopy.id)
            .join(BookEdition, BookCopy.edition_id == BookEdition.id)
            .join(BookTitle, BookEdition.book_title_id == BookTitle.id)
            .outerjoin(LossDamageRecord, LossDamageRecord.borrow_detail_id == BorrowDetail.id)
            .where(BorrowDetail.return_slip_id == slip.id)
            .order_by(BorrowSlip.borrow_date.asc(), BorrowDetail.id.asc())
        )
    ).all()

    open_rows = (
        await db.execute(
            select(
                BorrowDetail.id,
                BorrowDetail.copy_id,
                BookTitle.title,
                BorrowSlip.borrow_date,
                BorrowSlip.due_date,
                BookEdition.price,
            )
            .join(BorrowSlip, BorrowDetail.borrow_slip_id == BorrowSlip.id)
            .join(BookCopy, BorrowDetail.copy_id == BookCopy.id)
            .join(BookEdition, BookCopy.edition_id == BookEdition.id)
            .join(BookTitle, BookEdition.book_title_id == BookTitle.id)
            .where(
                BorrowSlip.reader_id == reader.id,
                BorrowDetail.return_slip_id.is_(None),
            )
            .order_by(BorrowSlip.borrow_date.asc(), BorrowDetail.id.asc())
        )
    ).all()

    params = await get_settings_map(db)
    damage_rows = (
        await db.scalars(select(DamageLevel).order_by(DamageLevel.damage_rate.asc()))
    ).all()

    options: list[ReturnEditLoanOption] = [
        ReturnEditLoanOption(
            borrow_detail_id=int(detail_id),
            copy_id=int(copy_id),
            title=title,
            borrow_date=borrow_date,
            due_date=due_date,
            price=int(price),
            initially_selected=True,
            return_condition=loss_cond or ReturnCondition.NORMAL.value,
            applied_damage_rate=(
                int(applied_dmg_rate) if applied_dmg_rate is not None else None
            ),
        )
        for (
            detail_id,
            copy_id,
            title,
            borrow_date,
            due_date,
            price,
            loss_cond,
            applied_dmg_rate,
        ) in slip_rows
    ]
    options.extend(
        ReturnEditLoanOption(
            borrow_detail_id=int(detail_id),
            copy_id=int(copy_id),
            title=title,
            borrow_date=borrow_date,
            due_date=due_date,
            price=int(price),
            initially_selected=False,
            return_condition=ReturnCondition.NORMAL.value,
            applied_damage_rate=None,
        )
        for detail_id, copy_id, title, borrow_date, due_date, price in open_rows
    )

    return ReturnEditContextResponse(
        return_slip_id=slip.id,
        reader_id=reader.id,
        full_name=reader.full_name,
        return_date=slip.return_date,
        period_fine_total=int(slip.period_fine_total),
        reader_current_debt=int(reader.total_debt),
        base_debt_without_slip=max(0, int(reader.total_debt) - int(slip.period_fine_total)),
        can_modify=lock_reason is None,
        lock_reason=lock_reason,
        items=options,
        params=ReturnPolicyParams(
            daily_fine_rate=int(params[ParamKey.DAILY_FINE_RATE]),
            compensation_rate=float(
                params[ParamKey.COMPENSATION_RATE].quantize(_TWO_DECIMALS)
            ),
            apply_late_fine=params[ParamKey.APPLY_LATE_FINE] != Decimal("0"),
            apply_compensation=params[ParamKey.APPLY_COMPENSATION] != Decimal("0"),
            damage_levels=[
                ReturnDamageLevelOption(
                    id=int(lvl.id),
                    damage_rate=int(lvl.damage_rate),
                    compensation_rate=float(
                        Decimal(lvl.compensation_rate).quantize(_TWO_DECIMALS)
                    ),
                    retires_book=bool(lvl.retires_book),
                    description=lvl.description,
                )
                for lvl in damage_rows
            ],
        ),
    )


async def update_return_slip(
    db: AsyncSession,
    return_slip_id: int,
    payload: ReturnUpdateRequest,
    *,
    has_loss_permission: bool,
) -> ReturnSlipResponse:
    """Atomically edit a return slip in-place (preserving `MaPhieuTra`) when safe (MH14)."""
    _validate_positive_int32(return_slip_id, Messages.RETURN_SLIP_NOT_FOUND)

    today = get_today()
    if payload.return_date > today:
        raise AppError(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="FUTURE_DATE_NOT_ALLOWED",
            message=Messages.RETURN_DATE_FUTURE,
        )
    if not payload.items:
        raise AppError(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="EMPTY_RETURN_ITEMS",
            message=Messages.RETURN_ITEMS_REQUIRED,
        )

    parsed_conditions: dict[int, ReturnCondition] = {}
    requested_damage_rates: dict[int, int | None] = {}
    ordered_copy_ids: list[int] = []
    requires_loss_perm = False

    for raw_item in payload.items:
        if raw_item.copy_id < 1 or raw_item.copy_id > MAX_PG_INT32:
            raise AppError(
                status_code=status.HTTP_400_BAD_REQUEST,
                code="INVALID_BOOK_COPY",
                message=Messages.BORROW_COPY_NOT_FOUND,
                details={"invalid_copy_id": raw_item.copy_id},
            )
        if raw_item.copy_id in parsed_conditions:
            raise AppError(
                status_code=status.HTTP_400_BAD_REQUEST,
                code="DUPLICATE_RETURN_COPIES",
                message=Messages.RETURN_COPIES_DUPLICATE,
                details={"duplicate_copy_id": raw_item.copy_id},
            )
        normalized_condition = normalize_single_line(raw_item.return_condition)
        try:
            condition = ReturnCondition(normalized_condition)
        except ValueError as exc:
            raise AppError(
                status_code=status.HTTP_400_BAD_REQUEST,
                code="INVALID_RETURN_CONDITION",
                message=Messages.RETURN_CONDITION_INVALID,
                details={"copy_id": raw_item.copy_id, "value": raw_item.return_condition},
            ) from exc

        if condition in (ReturnCondition.LOST, ReturnCondition.DAMAGED):
            requires_loss_perm = True
        if raw_item.damage_rate is not None:
            if condition != ReturnCondition.DAMAGED:
                raise AppError(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    code="INVALID_DAMAGE_LEVEL",
                    message=Messages.RETURN_DAMAGE_LEVEL_INVALID,
                    details={"copy_id": raw_item.copy_id},
                )
            if raw_item.damage_rate < 1 or raw_item.damage_rate > 100:
                raise AppError(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    code="INVALID_DAMAGE_LEVEL",
                    message=Messages.DAMAGE_LEVEL_RATE_INVALID,
                    details={"copy_id": raw_item.copy_id, "damage_rate": raw_item.damage_rate},
                )

        parsed_conditions[raw_item.copy_id] = condition
        requested_damage_rates[raw_item.copy_id] = raw_item.damage_rate
        ordered_copy_ids.append(raw_item.copy_id)

    slip_reader_id = await db.scalar(
        select(ReturnSlip.reader_id).where(ReturnSlip.id == return_slip_id)
    )
    if slip_reader_id is None:
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="NOT_FOUND",
            message=Messages.RETURN_SLIP_NOT_FOUND,
        )

    # Lock DOCGIA first, then ReturnSlip.
    reader = await db.scalar(
        select(Reader).where(Reader.id == int(slip_reader_id)).with_for_update()
    )
    slip = await db.scalar(
        select(ReturnSlip).where(ReturnSlip.id == return_slip_id).with_for_update()
    )
    if reader is None or slip is None:
        await db.rollback()
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="NOT_FOUND",
            message=Messages.RETURN_SLIP_NOT_FOUND,
        )

    old_details = (
        await db.scalars(
            select(BorrowDetail)
            .where(BorrowDetail.return_slip_id == slip.id)
            .order_by(BorrowDetail.copy_id.asc())
        )
    ).all()
    old_detail_ids = [int(d.id) for d in old_details]
    old_copy_ids = sorted(int(d.copy_id) for d in old_details)

    existing_loss_count = 0
    if old_detail_ids:
        existing_loss_count = int(
            await db.scalar(
                select(func.count())
                .select_from(LossDamageRecord)
                .where(LossDamageRecord.borrow_detail_id.in_(old_detail_ids))
            )
            or 0
        )

    if (requires_loss_perm or existing_loss_count > 0) and not has_loss_permission:
        await db.rollback()
        raise AppError(
            status_code=status.HTTP_403_FORBIDDEN,
            code="FORBIDDEN",
            message=Messages.FORBIDDEN,
        )

    lock_reason = await _evaluate_return_slip_lock_reason(
        db,
        return_slip_id=slip.id,
        period_fine_total=int(slip.period_fine_total),
        reader_total_debt=int(reader.total_debt),
    )
    if lock_reason is not None:
        await db.rollback()
        raise AppError(
            status_code=status.HTTP_409_CONFLICT,
            code="RETURN_SLIP_LOCKED",
            message=lock_reason,
        )

    try:
        params = await get_settings_map(db)
    except AppError:
        await db.rollback()
        raise
    apply_late_fine = params[ParamKey.APPLY_LATE_FINE] != Decimal("0")
    apply_compensation = params[ParamKey.APPLY_COMPENSATION] != Decimal("0")
    daily_fine_rate = int(params[ParamKey.DAILY_FINE_RATE]) if apply_late_fine else 0
    default_comp_rate = (
        Decimal(params[ParamKey.COMPENSATION_RATE]).quantize(_TWO_DECIMALS)
        if apply_compensation
        else Decimal("0.00")
    )

    damage_tier_by_rate: dict[int, tuple[Decimal, bool]] = {}
    if any(rate is not None for rate in requested_damage_rates.values()):
        damage_rows = (await db.scalars(select(DamageLevel))).all()
        damage_tier_by_rate = {
            int(lvl.damage_rate): (
                Decimal(lvl.compensation_rate).quantize(_TWO_DECIMALS),
                bool(lvl.retires_book),
            )
            for lvl in damage_rows
        }

    # Phase A: Rewind old slip state in-place inside the transaction.
    base_debt = int(reader.total_debt) - int(slip.period_fine_total)
    if old_detail_ids:
        await db.execute(
            delete(LossDamageRecord).where(
                LossDamageRecord.borrow_detail_id.in_(old_detail_ids)
            )
        )
        await db.execute(
            update(BorrowDetail)
            .where(BorrowDetail.id.in_(old_detail_ids))
            .values(return_slip_id=None, late_fine=Decimal("0"))
        )
    for cid in old_copy_ids:
        await db.execute(
            update(BookCopy)
            .where(BookCopy.id == cid)
            .values(status=BookCopyStatus.BORROWED.value)
        )
    await db.flush()

    # Phase B: Re-apply edited items onto the SAME `ReturnSlip` row.
    sorted_copy_ids = sorted(parsed_conditions.keys())
    open_rows = (
        await db.execute(
            select(
                BorrowDetail.id,
                BorrowDetail.copy_id,
                BookTitle.title,
                BorrowSlip.borrow_date,
                BorrowSlip.due_date,
                BookEdition.price,
            )
            .join(BorrowSlip, BorrowDetail.borrow_slip_id == BorrowSlip.id)
            .join(BookCopy, BorrowDetail.copy_id == BookCopy.id)
            .join(BookEdition, BookCopy.edition_id == BookEdition.id)
            .join(BookTitle, BookEdition.book_title_id == BookTitle.id)
            .where(
                BorrowSlip.reader_id == reader.id,
                BorrowDetail.return_slip_id.is_(None),
                BorrowDetail.copy_id.in_(sorted_copy_ids),
            )
            .order_by(BorrowDetail.copy_id.asc())
        )
    ).all()

    open_by_copy = {int(row[1]): row for row in open_rows}
    missing_open_ids = [cid for cid in sorted_copy_ids if cid not in open_by_copy]
    if missing_open_ids:
        await db.rollback()
        missing_text = ", ".join(str(cid) for cid in missing_open_ids)
        raise AppError(
            status_code=status.HTTP_409_CONFLICT,
            code="COPY_ALREADY_RETURNED",
            message=f"{Messages.RETURN_COPY_NOT_BORROWED} (mã cuốn sách: {missing_text})",
            details={"conflicting_copy_ids": missing_open_ids},
        )

    computed_by_copy: dict[int, _ComputedReturnLine] = {}
    period_fine_total = 0

    for cid in sorted_copy_ids:
        detail_id, _copy_id, title, borrow_date, due_date, edition_price = open_by_copy[cid]
        if payload.return_date < borrow_date:
            await db.rollback()
            raise AppError(
                status_code=status.HTTP_400_BAD_REQUEST,
                code="RETURN_DATE_BEFORE_BORROW",
                message=(
                    f"{Messages.RETURN_DATE_BEFORE_BORROW} mã {cid} "
                    f"(ngày mượn: {_format_date_vn(borrow_date)})"
                ),
                details={"copy_id": cid, "borrow_date": borrow_date.isoformat()},
            )

        condition = parsed_conditions[cid]
        req_damage_rate = requested_damage_rates[cid]
        borrow_days = calculate_borrow_days(borrow_date, payload.return_date)
        late_days = calculate_late_days(due_date, payload.return_date)
        late_fine = calculate_late_fine(late_days, daily_fine_rate)

        applied_damage_rate: int | None = None
        if condition == ReturnCondition.LOST:
            line_comp_rate = default_comp_rate
            line_retires_book = True
        elif condition == ReturnCondition.DAMAGED:
            if req_damage_rate is not None:
                if req_damage_rate not in damage_tier_by_rate:
                    await db.rollback()
                    raise AppError(
                        status_code=status.HTTP_400_BAD_REQUEST,
                        code="INVALID_DAMAGE_LEVEL",
                        message=f"{Messages.RETURN_DAMAGE_LEVEL_INVALID} ({req_damage_rate}%)",
                        details={"copy_id": cid, "damage_rate": req_damage_rate},
                    )
                tier_comp_rate, tier_retires_book = damage_tier_by_rate[req_damage_rate]
                applied_damage_rate = req_damage_rate
                line_comp_rate = tier_comp_rate if apply_compensation else Decimal("0.00")
                line_retires_book = tier_retires_book
            else:
                line_comp_rate = default_comp_rate
                line_retires_book = True
        else:
            line_comp_rate = Decimal("0.00")
            line_retires_book = False

        compensation_amount = (
            calculate_compensation_amount(edition_price, line_comp_rate)
            if condition in (ReturnCondition.LOST, ReturnCondition.DAMAGED)
            else 0
        )
        if (
            late_fine > MAX_BOOK_PRICE
            or compensation_amount > MAX_BOOK_PRICE
            or period_fine_total + late_fine + compensation_amount > MAX_BOOK_PRICE
        ):
            await db.rollback()
            raise AppError(
                status_code=status.HTTP_400_BAD_REQUEST,
                code="FINE_AMOUNT_OVERFLOW",
                message=Messages.FINE_AMOUNT_OVERFLOW,
                details={"copy_id": cid},
            )
        period_fine_total += late_fine + compensation_amount
        computed_by_copy[cid] = _ComputedReturnLine(
            borrow_detail_id=int(detail_id),
            copy_id=cid,
            title=title,
            borrow_date=borrow_date,
            due_date=due_date,
            edition_price=Decimal(edition_price),
            borrow_days=borrow_days,
            late_days=late_days,
            return_condition=condition,
            applied_damage_rate=applied_damage_rate,
            applied_comp_rate=line_comp_rate,
            retires_book=line_retires_book,
            late_fine=late_fine,
            compensation_amount=compensation_amount,
        )

    new_total_debt = base_debt + period_fine_total
    if new_total_debt > MAX_BOOK_PRICE:
        await db.rollback()
        raise AppError(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="DEBT_AMOUNT_OVERFLOW",
            message=Messages.DEBT_AMOUNT_OVERFLOW,
        )

    await db.execute(
        update(Reader)
        .where(Reader.id == reader.id)
        .values(total_debt=Decimal(new_total_debt))
    )
    slip.return_date = payload.return_date
    slip.applied_fine_rate = Decimal(daily_fine_rate)
    slip.period_fine_total = Decimal(period_fine_total)
    slip.new_total_debt = Decimal(new_total_debt)

    for cid in sorted_copy_ids:
        line = computed_by_copy[cid]
        await db.execute(
            update(BorrowDetail)
            .where(BorrowDetail.id == line.borrow_detail_id)
            .values(return_slip_id=slip.id, late_fine=Decimal(line.late_fine))
        )
        target_status = (
            BookCopyStatus.RETIRED.value
            if line.retires_book
            else BookCopyStatus.AVAILABLE.value
        )
        await db.execute(
            update(BookCopy)
            .where(BookCopy.id == cid)
            .values(status=target_status)
        )
        if line.return_condition in (ReturnCondition.LOST, ReturnCondition.DAMAGED):
            db.add(
                LossDamageRecord(
                    borrow_detail_id=line.borrow_detail_id,
                    book_condition=line.return_condition.value,
                    applied_damage_rate=line.applied_damage_rate,
                    applied_price=line.edition_price,
                    applied_comp_rate=line.applied_comp_rate,
                    compensation_amount=Decimal(line.compensation_amount),
                )
            )

    await db.commit()
    return await get_return_slip_detail(db, slip.id)


async def delete_return_slip(
    db: AsyncSession,
    return_slip_id: int,
    *,
    has_loss_permission: bool,
) -> str:
    """Undo/cancel a return slip, restoring copies to borrowed & reversing period fine (MH14)."""
    _validate_positive_int32(return_slip_id, Messages.RETURN_SLIP_NOT_FOUND)

    slip_reader_id = await db.scalar(
        select(ReturnSlip.reader_id).where(ReturnSlip.id == return_slip_id)
    )
    if slip_reader_id is None:
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="NOT_FOUND",
            message=Messages.RETURN_SLIP_NOT_FOUND,
        )

    # Lock DOCGIA first, then ReturnSlip.
    reader = await db.scalar(
        select(Reader).where(Reader.id == int(slip_reader_id)).with_for_update()
    )
    slip = await db.scalar(
        select(ReturnSlip).where(ReturnSlip.id == return_slip_id).with_for_update()
    )
    if reader is None or slip is None:
        await db.rollback()
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="NOT_FOUND",
            message=Messages.RETURN_SLIP_NOT_FOUND,
        )

    details = (
        await db.scalars(
            select(BorrowDetail)
            .where(BorrowDetail.return_slip_id == slip.id)
            .order_by(BorrowDetail.copy_id.asc())
        )
    ).all()
    detail_ids = [int(d.id) for d in details]
    copy_ids = sorted(int(d.copy_id) for d in details)

    if detail_ids:
        loss_count = int(
            await db.scalar(
                select(func.count())
                .select_from(LossDamageRecord)
                .where(LossDamageRecord.borrow_detail_id.in_(detail_ids))
            )
            or 0
        )
        if loss_count > 0 and not has_loss_permission:
            await db.rollback()
            raise AppError(
                status_code=status.HTTP_403_FORBIDDEN,
                code="FORBIDDEN",
                message=Messages.FORBIDDEN,
            )

    lock_reason = await _evaluate_return_slip_lock_reason(
        db,
        return_slip_id=slip.id,
        period_fine_total=int(slip.period_fine_total),
        reader_total_debt=int(reader.total_debt),
    )
    if lock_reason is not None:
        await db.rollback()
        raise AppError(
            status_code=status.HTTP_409_CONFLICT,
            code="RETURN_SLIP_LOCKED",
            message=lock_reason,
        )

    if detail_ids:
        await db.execute(
            delete(LossDamageRecord).where(LossDamageRecord.borrow_detail_id.in_(detail_ids))
        )
        await db.execute(
            update(BorrowDetail)
            .where(BorrowDetail.id.in_(detail_ids))
            .values(return_slip_id=None, late_fine=Decimal("0"))
        )
    for cid in copy_ids:
        await db.execute(
            update(BookCopy)
            .where(BookCopy.id == cid)
            .values(status=BookCopyStatus.BORROWED.value)
        )

    if int(slip.period_fine_total) > 0:
        await db.execute(
            update(Reader)
            .where(Reader.id == reader.id)
            .values(total_debt=Reader.total_debt - Decimal(int(slip.period_fine_total)))
        )

    await db.execute(delete(ReturnSlip).where(ReturnSlip.id == slip.id))
    await db.commit()
    return Messages.RETURN_SLIP_DELETE_SUCCESS


async def get_return_slip_detail(
    db: AsyncSession,
    return_slip_id: int,
) -> ReturnSlipResponse:
    """Fetch complete BM7 return slip detail including fines and optional BM9 links (MH14)."""
    _validate_positive_int32(return_slip_id, Messages.RETURN_SLIP_NOT_FOUND)

    header = (
        await db.execute(
            select(ReturnSlip, Reader.full_name)
            .join(Reader, ReturnSlip.reader_id == Reader.id)
            .where(ReturnSlip.id == return_slip_id)
        )
    ).first()
    if header is None:
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="NOT_FOUND",
            message=Messages.RETURN_SLIP_NOT_FOUND,
        )
    slip, full_name = header

    detail_rows = (
        await db.execute(
            select(
                BorrowDetail.id,
                BorrowDetail.copy_id,
                BorrowDetail.late_fine,
                BorrowSlip.borrow_date,
                BorrowSlip.due_date,
                BookTitle.title,
                LossDamageRecord.id,
                LossDamageRecord.book_condition,
                LossDamageRecord.applied_damage_rate,
                LossDamageRecord.applied_comp_rate,
                LossDamageRecord.compensation_amount,
            )
            .join(BorrowSlip, BorrowDetail.borrow_slip_id == BorrowSlip.id)
            .join(BookCopy, BorrowDetail.copy_id == BookCopy.id)
            .join(BookEdition, BookCopy.edition_id == BookEdition.id)
            .join(BookTitle, BookEdition.book_title_id == BookTitle.id)
            .outerjoin(LossDamageRecord, LossDamageRecord.borrow_detail_id == BorrowDetail.id)
            .where(BorrowDetail.return_slip_id == slip.id)
            .order_by(BorrowDetail.copy_id.asc())
        )
    ).all()

    items: list[ReturnSlipItemResponse] = []
    for (
        detail_id,
        copy_id,
        late_fine,
        borrow_date,
        due_date,
        title,
        loss_id,
        loss_condition,
        applied_damage_rate,
        applied_comp_rate,
        compensation_amount,
    ) in detail_rows:
        borrow_days = calculate_borrow_days(borrow_date, slip.return_date)
        late_days = calculate_late_days(due_date, slip.return_date)
        items.append(
            ReturnSlipItemResponse(
                borrow_detail_id=int(detail_id),
                copy_id=int(copy_id),
                title=title,
                borrow_date=borrow_date,
                due_date=due_date,
                borrow_days=borrow_days,
                late_days=late_days,
                return_condition=loss_condition or ReturnCondition.NORMAL.value,
                applied_damage_rate=(
                    int(applied_damage_rate) if applied_damage_rate is not None else None
                ),
                applied_comp_rate=(
                    float(Decimal(applied_comp_rate).quantize(_TWO_DECIMALS))
                    if applied_comp_rate is not None
                    else None
                ),
                late_fine=int(late_fine),
                compensation_amount=int(compensation_amount) if compensation_amount else 0,
                loss_record_id=int(loss_id) if loss_id is not None else None,
            )
        )

    return ReturnSlipResponse(
        return_slip_id=slip.id,
        reader_id=slip.reader_id,
        full_name=full_name,
        return_date=slip.return_date,
        applied_fine_rate=int(slip.applied_fine_rate),
        period_fine_total=int(slip.period_fine_total),
        new_total_debt=int(slip.new_total_debt),
        items=items,
    )


async def list_fine_receipts(db: AsyncSession) -> FineReceiptListResponse:
    """List persisted fine receipts ordered newest first (`MaPhieuThu DESC`, MH16)."""
    stmt = (
        select(FineReceipt, Reader.full_name)
        .join(Reader, FineReceipt.reader_id == Reader.id)
        .order_by(FineReceipt.id.desc())
    )
    rows = (await db.execute(stmt)).all()
    items = [
        FineReceiptResponse(
            fine_receipt_id=receipt.id,
            reader_id=receipt.reader_id,
            full_name=full_name,
            collection_date=receipt.collection_date,
            debt_before=int(receipt.debt_before),
            amount_collected=int(receipt.amount_collected),
            remaining_debt=int(receipt.remaining_debt),
            is_voided=bool(receipt.is_voided),
            void_reason=receipt.void_reason,
            voided_by=receipt.voided_by,
            voided_at=receipt.voided_at,
        )
        for receipt, full_name in rows
    ]
    return FineReceiptListResponse(items=items)
