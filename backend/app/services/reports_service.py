"""Domain service and Excel (.xlsx) builders for Statistical Reports (YC10, MH17–MH18)."""

from datetime import date, timedelta
from decimal import ROUND_HALF_UP, Decimal
from io import BytesIO
from urllib.parse import quote

from fastapi import status
from fastapi.responses import Response
from openpyxl import Workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from sqlalchemy import and_, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.constants import (
    MAX_REPORT_YEAR,
    MIN_REPORT_YEAR,
    XLSX_MEDIA_TYPE,
    Messages,
    ReturnCondition,
)
from app.core.errors import AppError
from app.core.timezone import get_today
from app.models import (
    BookCopy,
    BookEdition,
    BookTitle,
    BorrowDetail,
    BorrowSlip,
    Genre,
    LossDamageRecord,
    Reader,
    ReturnSlip,
)
from app.schemas.books import BookCopyListResponse
from app.schemas.readers import ReaderListResponse
from app.schemas.reports import (
    BorrowsByGenreReportResponse,
    GenreBorrowDetailItem,
    GenreBorrowDetailsResponse,
    GenreBorrowStatItem,
    GenreReportPeriodType,
    OverdueBookItem,
    OverdueBooksReportResponse,
    OverdueReportPeriodType,
)

_HUNDRED = Decimal("100")
_TWO_DECIMALS = Decimal("0.01")
_ZERO_PERCENT = Decimal("0.00")
_EXCEL_FORMULA_LEADING_CHARS = ("=", "+", "-", "@", "\t", "\r")
_EXCEL_FORMULA_STRIPPED_PREFIXES = ("=", "+", "-", "@")

# Shared Excel workbook styling palette matching Forest Emerald (`#2D7A62`) system theme.
_FONT_FAMILY = "Arial"
_THIN_BORDER_SIDE = Side(style="thin", color="CBD5E1")
_HEADER_BORDER_SIDE = Side(style="thin", color="2D7A62")
_CELL_BORDER = Border(
    left=_THIN_BORDER_SIDE,
    right=_THIN_BORDER_SIDE,
    top=_THIN_BORDER_SIDE,
    bottom=_THIN_BORDER_SIDE,
)
_HEADER_BORDER = Border(
    left=_HEADER_BORDER_SIDE,
    right=_HEADER_BORDER_SIDE,
    top=_HEADER_BORDER_SIDE,
    bottom=_HEADER_BORDER_SIDE,
)
_HEADER_FILL = PatternFill(fill_type="solid", start_color="2D7A62", end_color="2D7A62")
_FOOTER_FILL = PatternFill(fill_type="solid", start_color="F1F5F9", end_color="F1F5F9")
_LIBRARY_HEADER_FONT = Font(name=_FONT_FAMILY, size=10, bold=True, color="334155")
_REPORT_TITLE_FONT = Font(name=_FONT_FAMILY, size=13, bold=True, color="0F172A")
_SUBTITLE_FONT = Font(name=_FONT_FAMILY, size=11, italic=True, color="334155")
_TABLE_HEADER_FONT = Font(name=_FONT_FAMILY, size=11, bold=True, color="FFFFFF")
_BODY_FONT = Font(name=_FONT_FAMILY, size=11, color="0F172A")
_FOOTER_FONT = Font(name=_FONT_FAMILY, size=11, bold=True, color="0F172A")
_EMPTY_NOTICE_FONT = Font(name=_FONT_FAMILY, size=11, italic=True, color="64748B")


# --- Pure Deterministic Formula Helpers (Formulas 2.12 & 2.13) ---


def calculate_genre_ratio_decimal(borrow_count: int, total_borrows: int) -> Decimal:
    """Compute Formula (2.12): `TiLe = (SoLuotMuonTheLoai / TongSoLuotMuon) * 100%`.

    Returns `Decimal("0.00")` when `total_borrows <= 0`; otherwise rounds to 2 decimal places
    using `ROUND_HALF_UP` (on the `0.00..100.00` percentage scale).
    """
    if total_borrows <= 0 or borrow_count <= 0:
        return _ZERO_PERCENT
    raw = (Decimal(borrow_count) * _HUNDRED) / Decimal(total_borrows)
    return raw.quantize(_TWO_DECIMALS, rounding=ROUND_HALF_UP)


def calculate_overdue_days(report_date: date, due_date: date) -> int:
    """Compute Formula (2.13): `SoNgayTraTre = NgayBaoCao - HanTra` in days."""
    return (report_date - due_date).days


def _resolve_genre_period(
    *,
    period_type: GenreReportPeriodType,
    year: int,
    month: int | None = None,
    start_month: int | None = None,
    end_month: int | None = None,
) -> tuple[date, date, int, int, str]:
    """Validate `(period_type, year, month/range)` and return bounds, months, and label."""
    if year < MIN_REPORT_YEAR or year > MAX_REPORT_YEAR:
        raise AppError(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="INVALID_REPORT_PERIOD",
            message=Messages.REPORT_YEAR_INVALID,
        )

    if period_type == "year":
        resolved_start, resolved_end = 1, 12
        period_label = f"Năm {year:04d}"
    elif period_type == "range":
        s_month = start_month if start_month is not None else month
        e_month = end_month if end_month is not None else s_month
        if (
            s_month is None
            or e_month is None
            or s_month < 1
            or s_month > 12
            or e_month < 1
            or e_month > 12
        ):
            raise AppError(
                status_code=status.HTTP_400_BAD_REQUEST,
                code="INVALID_REPORT_PERIOD",
                message=Messages.REPORT_MONTH_INVALID,
            )
        if s_month > e_month:
            raise AppError(
                status_code=status.HTTP_400_BAD_REQUEST,
                code="INVALID_REPORT_PERIOD",
                message="Tháng bắt đầu không được lớn hơn tháng kết thúc",
            )
        resolved_start, resolved_end = s_month, e_month
        if resolved_start == resolved_end:
            period_label = f"Tháng {resolved_start:02d} / {year:04d}"
        else:
            period_label = f"Tháng {resolved_start:02d} – {resolved_end:02d} / {year:04d}"
    else:
        if month is None or month < 1 or month > 12:
            raise AppError(
                status_code=status.HTTP_400_BAD_REQUEST,
                code="INVALID_REPORT_PERIOD",
                message=Messages.REPORT_MONTH_INVALID,
            )
        resolved_start = resolved_end = month
        period_label = f"Tháng {month:02d} / {year:04d}"

    period_start = date(year, resolved_start, 1)
    next_period_start = (
        date(year + 1, 1, 1) if resolved_end == 12 else date(year, resolved_end + 1, 1)
    )
    return period_start, next_period_start, resolved_start, resolved_end, period_label


# --- Read-Only Report Queries (Stream D4 Empty — No Persisted Report Tables) ---


async def get_borrows_by_genre_report(
    db: AsyncSession,
    *,
    month: int | None = None,
    year: int,
    period_type: GenreReportPeriodType = "month",
    start_month: int | None = None,
    end_month: int | None = None,
) -> BorrowsByGenreReportResponse:
    """Aggregate borrow counts & ratios per genre for month, range, or full year (BM10.1)."""
    period_start, next_period_start, resolved_start, resolved_end, period_label = (
        _resolve_genre_period(
            period_type=period_type,
            year=year,
            month=month,
            start_month=start_month,
            end_month=end_month,
        )
    )

    period_borrows_subq = (
        select(
            BookTitle.genre_id.label("genre_id"),
            func.count(BorrowDetail.id).label("borrow_count"),
        )
        .select_from(BorrowDetail)
        .join(BorrowSlip, BorrowDetail.borrow_slip_id == BorrowSlip.id)
        .join(BookCopy, BorrowDetail.copy_id == BookCopy.id)
        .join(BookEdition, BookCopy.edition_id == BookEdition.id)
        .join(BookTitle, BookEdition.book_title_id == BookTitle.id)
        .where(
            BorrowSlip.borrow_date >= period_start,
            BorrowSlip.borrow_date < next_period_start,
        )
        .group_by(BookTitle.genre_id)
        .subquery()
    )

    stmt = (
        select(
            Genre.id,
            Genre.name,
            func.coalesce(period_borrows_subq.c.borrow_count, 0).label("borrow_count"),
        )
        .outerjoin(period_borrows_subq, Genre.id == period_borrows_subq.c.genre_id)
        .order_by(Genre.id.asc())
    )

    rows = (await db.execute(stmt)).all()
    total_borrows = sum(int(row.borrow_count) for row in rows)

    items = [
        GenreBorrowStatItem(
            genre_id=row.id,
            genre_name=row.name,
            borrow_count=int(row.borrow_count),
            ratio=float(calculate_genre_ratio_decimal(int(row.borrow_count), total_borrows)),
        )
        for row in rows
    ]

    return BorrowsByGenreReportResponse(
        period_type=period_type,
        month=resolved_start,
        start_month=resolved_start,
        end_month=resolved_end,
        year=year,
        period_label=period_label,
        total_borrows=total_borrows,
        items=items,
    )


async def get_borrows_by_genre_details(
    db: AsyncSession,
    *,
    month: int | None = None,
    year: int,
    period_type: GenreReportPeriodType = "month",
    start_month: int | None = None,
    end_month: int | None = None,
    genre_id: int | None = None,
    include_reader_identity: bool = False,
) -> GenreBorrowDetailsResponse:
    """List exact borrow detail rows behind BM10.1 counts (MH17 drill-down, YC10)."""
    period_start, next_period_start, resolved_start, resolved_end, period_label = (
        _resolve_genre_period(
            period_type=period_type,
            year=year,
            month=month,
            start_month=start_month,
            end_month=end_month,
        )
    )

    resolved_genre_name: str | None = None
    if genre_id is not None:
        genre = await db.get(Genre, genre_id)
        if genre is None:
            raise AppError(
                status_code=status.HTTP_404_NOT_FOUND,
                code="GENRE_NOT_FOUND",
                message=Messages.GENRE_NOT_FOUND,
            )
        resolved_genre_name = genre.name

    stmt = (
        select(
            BorrowSlip.id.label("borrow_slip_id"),
            BorrowSlip.borrow_date,
            BorrowSlip.due_date,
            BorrowDetail.copy_id,
            BookTitle.title,
            Genre.id.label("genre_id"),
            Genre.name.label("genre_name"),
            Reader.id.label("reader_id"),
            Reader.full_name.label("reader_name"),
            ReturnSlip.return_date,
            LossDamageRecord.book_condition.label("loss_condition"),
        )
        .select_from(BorrowDetail)
        .join(BorrowSlip, BorrowDetail.borrow_slip_id == BorrowSlip.id)
        .join(Reader, BorrowSlip.reader_id == Reader.id)
        .outerjoin(ReturnSlip, BorrowDetail.return_slip_id == ReturnSlip.id)
        .outerjoin(LossDamageRecord, LossDamageRecord.borrow_detail_id == BorrowDetail.id)
        .join(BookCopy, BorrowDetail.copy_id == BookCopy.id)
        .join(BookEdition, BookCopy.edition_id == BookEdition.id)
        .join(BookTitle, BookEdition.book_title_id == BookTitle.id)
        .join(Genre, BookTitle.genre_id == Genre.id)
        .where(
            BorrowSlip.borrow_date >= period_start,
            BorrowSlip.borrow_date < next_period_start,
        )
    )
    if genre_id is not None:
        stmt = stmt.where(BookTitle.genre_id == genre_id)

    stmt = stmt.order_by(
        BorrowSlip.borrow_date.desc(),
        BorrowSlip.id.desc(),
        BorrowDetail.id.desc(),
    )

    rows = (await db.execute(stmt)).all()
    today = get_today()
    items = [
        GenreBorrowDetailItem(
            borrow_slip_id=row.borrow_slip_id,
            borrow_date=row.borrow_date,
            due_date=row.due_date,
            copy_id=row.copy_id,
            title=row.title,
            genre_id=row.genre_id,
            genre_name=row.genre_name,
            reader_id=row.reader_id if include_reader_identity else None,
            reader_name=row.reader_name if include_reader_identity else None,
            return_date=row.return_date,
            return_condition=(
                (row.loss_condition or ReturnCondition.NORMAL.value)
                if row.return_date is not None
                else None
            ),
            is_overdue=row.return_date is None and row.due_date < today,
        )
        for row in rows
    ]

    return GenreBorrowDetailsResponse(
        period_type=period_type,
        month=resolved_start,
        start_month=resolved_start,
        end_month=resolved_end,
        year=year,
        period_label=period_label,
        genre_id=genre_id,
        genre_name=resolved_genre_name,
        total=len(items),
        items=items,
    )


async def get_overdue_books_report(
    db: AsyncSession,
    *,
    report_date: date | None = None,
    period_type: OverdueReportPeriodType = "day",
    month: int | None = None,
    year: int | None = None,
    include_reader_identity: bool = False,
) -> OverdueBooksReportResponse:
    """List overdue books as a point-in-time snapshot (`day`) or period summary (`month`/`year`).

    - `period_type == "day"` (standard Form BM10.2): unreturned loans strictly past `due_date`
      as of `report_date`.
    - `period_type in ("month", "year")`: combines (1) books returned late within the period
      (`period_start <= return_date < next_period_start` and `return_date > due_date`) and
      (2) books still unreturned and overdue as of `min(period_end, today)`.
    """
    if period_type == "day":
        if report_date is None:
            raise AppError(
                status_code=status.HTTP_400_BAD_REQUEST,
                code="INVALID_REPORT_PERIOD",
                message="Vui lòng chọn ngày báo cáo hợp lệ",
            )
        stmt = (
            select(
                BorrowSlip.id.label("borrow_slip_id"),
                BorrowDetail.copy_id,
                BookTitle.title,
                BorrowSlip.borrow_date,
                BorrowSlip.due_date,
                Reader.id.label("reader_id"),
                Reader.full_name.label("reader_name"),
            )
            .select_from(BorrowDetail)
            .join(BorrowSlip, BorrowDetail.borrow_slip_id == BorrowSlip.id)
            .join(Reader, BorrowSlip.reader_id == Reader.id)
            .outerjoin(ReturnSlip, BorrowDetail.return_slip_id == ReturnSlip.id)
            .join(BookCopy, BorrowDetail.copy_id == BookCopy.id)
            .join(BookEdition, BookCopy.edition_id == BookEdition.id)
            .join(BookTitle, BookEdition.book_title_id == BookTitle.id)
            .where(
                BorrowSlip.borrow_date <= report_date,
                or_(
                    BorrowDetail.return_slip_id.is_(None),
                    ReturnSlip.return_date > report_date,
                ),
                BorrowSlip.due_date < report_date,
            )
            .order_by(
                BorrowSlip.due_date.asc(),
                BorrowSlip.borrow_date.asc(),
                BorrowDetail.id.asc(),
            )
        )

        rows = (await db.execute(stmt)).all()
        items = [
            OverdueBookItem(
                borrow_slip_id=row.borrow_slip_id,
                copy_id=row.copy_id,
                title=row.title,
                borrow_date=row.borrow_date,
                due_date=row.due_date,
                overdue_days=calculate_overdue_days(report_date, row.due_date),
                reader_id=row.reader_id if include_reader_identity else None,
                reader_name=row.reader_name if include_reader_identity else None,
                return_date=None,
                late_fine=0,
                is_returned=False,
            )
            for row in rows
        ]

        return OverdueBooksReportResponse(
            period_type="day",
            report_date=report_date,
            month=None,
            year=None,
            period_label=f"Ngày: {report_date.strftime('%d/%m/%Y')}",
            total_overdue=len(items),
            returned_late_count=0,
            still_overdue_count=len(items),
            total_late_fine=0,
            items=items,
        )

    # Monthly or Yearly Overdue Summary Report
    if year is None or year < MIN_REPORT_YEAR or year > MAX_REPORT_YEAR:
        raise AppError(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="INVALID_REPORT_PERIOD",
            message=Messages.REPORT_YEAR_INVALID,
        )

    if period_type == "month":
        if month is None or month < 1 or month > 12:
            raise AppError(
                status_code=status.HTTP_400_BAD_REQUEST,
                code="INVALID_REPORT_PERIOD",
                message=Messages.REPORT_MONTH_INVALID,
            )
        period_start = date(year, month, 1)
        next_period_start = date(year + 1, 1, 1) if month == 12 else date(year, month + 1, 1)
        period_label = f"Tháng {month:02d} / {year:04d}"
    else:
        month = None
        period_start = date(year, 1, 1)
        next_period_start = date(year + 1, 1, 1)
        period_label = f"Năm {year:04d}"

    period_end = next_period_start - timedelta(days=1)
    today = get_today()
    effective_cutoff = min(period_end, today)

    if period_start > today:
        return OverdueBooksReportResponse(
            period_type=period_type,
            report_date=period_end,
            month=month,
            year=year,
            period_label=period_label,
            total_overdue=0,
            returned_late_count=0,
            still_overdue_count=0,
            total_late_fine=0,
            items=[],
        )

    returned_late_cond = and_(
        BorrowDetail.return_slip_id.is_not(None),
        ReturnSlip.return_date >= period_start,
        ReturnSlip.return_date < next_period_start,
        ReturnSlip.return_date > BorrowSlip.due_date,
    )
    still_overdue_cond = and_(
        BorrowSlip.borrow_date <= effective_cutoff,
        or_(
            BorrowDetail.return_slip_id.is_(None),
            ReturnSlip.return_date > effective_cutoff,
        ),
        BorrowSlip.due_date < effective_cutoff,
    )

    stmt = (
        select(
            BorrowSlip.id.label("borrow_slip_id"),
            BorrowDetail.copy_id,
            BookTitle.title,
            BorrowSlip.borrow_date,
            BorrowSlip.due_date,
            Reader.id.label("reader_id"),
            Reader.full_name.label("reader_name"),
            ReturnSlip.return_date,
            BorrowDetail.late_fine,
        )
        .select_from(BorrowDetail)
        .join(BorrowSlip, BorrowDetail.borrow_slip_id == BorrowSlip.id)
        .join(Reader, BorrowSlip.reader_id == Reader.id)
        .outerjoin(ReturnSlip, BorrowDetail.return_slip_id == ReturnSlip.id)
        .join(BookCopy, BorrowDetail.copy_id == BookCopy.id)
        .join(BookEdition, BookCopy.edition_id == BookEdition.id)
        .join(BookTitle, BookEdition.book_title_id == BookTitle.id)
        .where(or_(returned_late_cond, still_overdue_cond))
        .order_by(
            BorrowSlip.due_date.asc(),
            BorrowSlip.borrow_date.asc(),
            BorrowDetail.id.asc(),
        )
    )

    rows = (await db.execute(stmt)).all()
    items: list[OverdueBookItem] = []
    returned_late_count = 0
    still_overdue_count = 0
    total_late_fine = 0

    for row in rows:
        is_returned_in_period = (
            row.return_date is not None
            and period_start <= row.return_date < next_period_start
            and row.return_date > row.due_date
        )
        if is_returned_in_period:
            overdue_days = calculate_overdue_days(row.return_date, row.due_date)
            late_fine = int(row.late_fine or 0)
            returned_late_count += 1
            total_late_fine += late_fine
            items.append(
                OverdueBookItem(
                    borrow_slip_id=row.borrow_slip_id,
                    copy_id=row.copy_id,
                    title=row.title,
                    borrow_date=row.borrow_date,
                    due_date=row.due_date,
                    overdue_days=overdue_days,
                    reader_id=row.reader_id if include_reader_identity else None,
                    reader_name=row.reader_name if include_reader_identity else None,
                    return_date=row.return_date,
                    late_fine=late_fine,
                    is_returned=True,
                )
            )
        else:
            overdue_days = calculate_overdue_days(effective_cutoff, row.due_date)
            still_overdue_count += 1
            items.append(
                OverdueBookItem(
                    borrow_slip_id=row.borrow_slip_id,
                    copy_id=row.copy_id,
                    title=row.title,
                    borrow_date=row.borrow_date,
                    due_date=row.due_date,
                    overdue_days=overdue_days,
                    reader_id=row.reader_id if include_reader_identity else None,
                    reader_name=row.reader_name if include_reader_identity else None,
                    return_date=None,
                    late_fine=0,
                    is_returned=False,
                )
            )

    return OverdueBooksReportResponse(
        period_type=period_type,
        report_date=effective_cutoff,
        month=month,
        year=year,
        period_label=period_label,
        total_overdue=len(items),
        returned_late_count=returned_late_count,
        still_overdue_count=still_overdue_count,
        total_late_fine=total_late_fine,
        items=items,
    )


# --- Vietnamese Unicode Excel (.xlsx) Workbook Builders (Table 2.18 #4) ---


def _write_safe_excel_text(cell, value: str) -> None:
    """Write a literal string cell protected against Excel formula interpretation."""
    cell.value = value
    if value.startswith(_EXCEL_FORMULA_LEADING_CHARS) or value.lstrip().startswith(
        _EXCEL_FORMULA_STRIPPED_PREFIXES
    ):
        cell.data_type = "s"
        cell.quotePrefix = True


def _configure_a4_sheet(ws, *, header_row: int = 5) -> None:
    """Configure A4 page setup, sticky scroll pane, and repeating print header rows (Slide 25)."""
    ws.page_setup.paperSize = ws.PAPERSIZE_A4
    ws.page_setup.orientation = ws.ORIENTATION_PORTRAIT
    ws.sheet_properties.pageSetUpPr.fitToPage = True
    ws.page_setup.fitToWidth = 1
    ws.page_setup.fitToHeight = 0
    ws.freeze_panes = f"A{header_row + 1}"
    ws.print_title_rows = f"1:{header_row}"


def build_xlsx_download_response(content: bytes, filename: str) -> Response:
    """Wrap binary `.xlsx` bytes with RFC 5987 UTF-8 `Content-Disposition` header."""
    encoded_filename = quote(filename)
    return Response(
        content=content,
        media_type=XLSX_MEDIA_TYPE,
        headers={
            "Content-Disposition": (
                f"attachment; filename=\"{filename}\"; filename*=UTF-8''{encoded_filename}"
            ),
            "Cache-Control": "no-store",
        },
    )


def build_borrows_by_genre_xlsx(report: BorrowsByGenreReportResponse) -> tuple[bytes, str]:
    """Generate an in-memory UTF-8 `.xlsx` workbook for Form BM10.1 (MH17)."""
    wb = Workbook()
    ws = wb.active
    ws.title = Messages.REPORT_BM10_1_SHEET_NAME
    _configure_a4_sheet(ws)

    # Report header block (Rows 1–3)
    ws.merge_cells("A1:D1")
    ws["A1"] = Messages.REPORT_LIBRARY_HEADER
    ws["A1"].font = _LIBRARY_HEADER_FONT
    ws["A1"].alignment = Alignment(horizontal="center", vertical="center")
    ws.row_dimensions[1].height = 20

    ws.merge_cells("A2:D2")
    ws["A2"] = f"{Messages.REPORT_BM10_1_TITLE} (BM10.1)"
    ws["A2"].font = _REPORT_TITLE_FONT
    ws["A2"].alignment = Alignment(horizontal="center", vertical="center")
    ws.row_dimensions[2].height = 26

    ws.merge_cells("A3:D3")
    ws["A3"] = report.period_label or f"Tháng {report.month:02d} / {report.year:04d}"
    ws["A3"].font = _SUBTITLE_FONT
    ws["A3"].alignment = Alignment(horizontal="center", vertical="center")
    ws.row_dimensions[3].height = 22

    # Table header row (Row 5)
    header_row = 5
    headers = (
        Messages.REPORT_COL_STT,
        Messages.REPORT_COL_GENRE_NAME,
        Messages.REPORT_COL_BORROW_COUNT,
        Messages.REPORT_COL_RATIO,
    )
    ws.row_dimensions[header_row].height = 24
    for col_idx, header_text in enumerate(headers, start=1):
        cell = ws.cell(row=header_row, column=col_idx, value=header_text)
        cell.font = _TABLE_HEADER_FONT
        cell.fill = _HEADER_FILL
        cell.border = _HEADER_BORDER
        cell.alignment = Alignment(horizontal="center", vertical="center")

    # Data rows (Row 6+)
    current_row = header_row + 1
    if report.items:
        for idx, item in enumerate(report.items, start=1):
            ws.row_dimensions[current_row].height = 20

            stt_cell = ws.cell(row=current_row, column=1, value=idx)
            stt_cell.font = _BODY_FONT
            stt_cell.border = _CELL_BORDER
            stt_cell.alignment = Alignment(horizontal="center", vertical="center")
            stt_cell.number_format = "#,##0"

            name_cell = ws.cell(row=current_row, column=2)
            _write_safe_excel_text(name_cell, item.genre_name)
            name_cell.font = _BODY_FONT
            name_cell.border = _CELL_BORDER
            name_cell.alignment = Alignment(horizontal="left", vertical="center")

            count_cell = ws.cell(row=current_row, column=3, value=item.borrow_count)
            count_cell.font = _BODY_FONT
            count_cell.border = _CELL_BORDER
            count_cell.alignment = Alignment(horizontal="right", vertical="center")
            count_cell.number_format = "#,##0"

            # Excel's `0.00%` format multiplies the stored fraction by 100.
            ratio_fraction = float(
                calculate_genre_ratio_decimal(item.borrow_count, report.total_borrows) / _HUNDRED
            )
            ratio_cell = ws.cell(row=current_row, column=4, value=ratio_fraction)
            ratio_cell.font = _BODY_FONT
            ratio_cell.border = _CELL_BORDER
            ratio_cell.alignment = Alignment(horizontal="right", vertical="center")
            ratio_cell.number_format = "0.00%"

            current_row += 1
    else:
        ws.merge_cells(start_row=current_row, start_column=1, end_row=current_row, end_column=4)
        empty_cell = ws.cell(row=current_row, column=1, value=Messages.REPORT_NO_GENRES)
        empty_cell.font = _EMPTY_NOTICE_FONT
        empty_cell.alignment = Alignment(horizontal="center", vertical="center")
        for col_idx in range(1, 5):
            ws.cell(row=current_row, column=col_idx).border = _CELL_BORDER
        ws.row_dimensions[current_row].height = 22
        current_row += 1

    # Footer row: `"Tổng số lượt mượn"`
    ws.row_dimensions[current_row].height = 24
    ws.merge_cells(start_row=current_row, start_column=1, end_row=current_row, end_column=2)
    footer_label_cell = ws.cell(
        row=current_row, column=1, value=Messages.REPORT_TOTAL_BORROWS_LABEL
    )
    footer_label_cell.font = _FOOTER_FONT
    footer_label_cell.alignment = Alignment(horizontal="right", vertical="center")

    footer_total_cell = ws.cell(row=current_row, column=3, value=report.total_borrows)
    footer_total_cell.font = _FOOTER_FONT
    footer_total_cell.alignment = Alignment(horizontal="right", vertical="center")
    footer_total_cell.number_format = "#,##0"

    footer_ratio_cell = ws.cell(
        row=current_row,
        column=4,
        value=1.0 if report.total_borrows > 0 else "",
    )
    footer_ratio_cell.font = _FOOTER_FONT
    footer_ratio_cell.alignment = Alignment(horizontal="right", vertical="center")
    if report.total_borrows > 0:
        footer_ratio_cell.number_format = "0.00%"

    for col_idx in range(1, 5):
        cell = ws.cell(row=current_row, column=col_idx)
        cell.fill = _FOOTER_FILL
        cell.border = _CELL_BORDER

    # Column widths sized for comfortable Vietnamese display
    ws.column_dimensions["A"].width = 10
    ws.column_dimensions["B"].width = 36
    ws.column_dimensions["C"].width = 20
    ws.column_dimensions["D"].width = 18

    buffer = BytesIO()
    wb.save(buffer)
    if report.period_type == "year":
        filename = f"BM10_1_MuonSachTheoTheLoai_Nam_{report.year:04d}.xlsx"
    elif report.period_type == "range" and report.start_month != report.end_month:
        filename = (
            f"BM10_1_MuonSachTheoTheLoai_T{report.start_month:02d}_T{report.end_month:02d}"
            f"_{report.year:04d}.xlsx"
        )
    else:
        filename = f"BM10_1_MuonSachTheoTheLoai_{report.month:02d}_{report.year:04d}.xlsx"
    return buffer.getvalue(), filename


def build_overdue_books_xlsx(report: OverdueBooksReportResponse) -> tuple[bytes, str]:
    """Generate an in-memory UTF-8 `.xlsx` workbook for Form BM10.2 (MH18, day/month/year)."""
    is_period_mode = report.period_type in ("month", "year")
    max_col = 6 if is_period_mode else 4
    last_col_letter = "F" if is_period_mode else "D"

    wb = Workbook()
    ws = wb.active
    ws.title = Messages.REPORT_BM10_2_SHEET_NAME
    _configure_a4_sheet(ws)

    # Report header block (Rows 1–3)
    ws.merge_cells(f"A1:{last_col_letter}1")
    ws["A1"] = Messages.REPORT_LIBRARY_HEADER
    ws["A1"].font = _LIBRARY_HEADER_FONT
    ws["A1"].alignment = Alignment(horizontal="center", vertical="center")
    ws.row_dimensions[1].height = 20

    ws.merge_cells(f"A2:{last_col_letter}2")
    ws["A2"] = f"{Messages.REPORT_BM10_2_TITLE} (BM10.2)"
    ws["A2"].font = _REPORT_TITLE_FONT
    ws["A2"].alignment = Alignment(horizontal="center", vertical="center")
    ws.row_dimensions[2].height = 26

    ws.merge_cells(f"A3:{last_col_letter}3")
    ws["A3"] = report.period_label or f"Ngày: {report.report_date.strftime('%d/%m/%Y')}"
    ws["A3"].font = _SUBTITLE_FONT
    ws["A3"].alignment = Alignment(horizontal="center", vertical="center")
    ws.row_dimensions[3].height = 22

    # Table header row (Row 5)
    header_row = 5
    headers = (
        (
            Messages.REPORT_COL_STT,
            Messages.REPORT_COL_BOOK_TITLE,
            Messages.REPORT_COL_BORROW_DATE,
            "Trạng Thái / Ngày Trả",
            Messages.REPORT_COL_OVERDUE_DAYS,
            "Tiền Phạt (đồng)",
        )
        if is_period_mode
        else (
            Messages.REPORT_COL_STT,
            Messages.REPORT_COL_BOOK_TITLE,
            Messages.REPORT_COL_BORROW_DATE,
            Messages.REPORT_COL_OVERDUE_DAYS,
        )
    )
    ws.row_dimensions[header_row].height = 24
    for col_idx, header_text in enumerate(headers, start=1):
        cell = ws.cell(row=header_row, column=col_idx, value=header_text)
        cell.font = _TABLE_HEADER_FONT
        cell.fill = _HEADER_FILL
        cell.border = _HEADER_BORDER
        cell.alignment = Alignment(horizontal="center", vertical="center")

    # Data rows (Row 6+)
    current_row = header_row + 1
    if report.items:
        for idx, item in enumerate(report.items, start=1):
            ws.row_dimensions[current_row].height = 20

            stt_cell = ws.cell(row=current_row, column=1, value=idx)
            stt_cell.font = _BODY_FONT
            stt_cell.border = _CELL_BORDER
            stt_cell.alignment = Alignment(horizontal="center", vertical="center")
            stt_cell.number_format = "#,##0"

            title_cell = ws.cell(row=current_row, column=2)
            _write_safe_excel_text(title_cell, item.title)
            title_cell.font = _BODY_FONT
            title_cell.border = _CELL_BORDER
            title_cell.alignment = Alignment(horizontal="left", vertical="center")

            borrow_date_cell = ws.cell(row=current_row, column=3, value=item.borrow_date)
            borrow_date_cell.font = _BODY_FONT
            borrow_date_cell.border = _CELL_BORDER
            borrow_date_cell.alignment = Alignment(horizontal="center", vertical="center")
            borrow_date_cell.number_format = "dd/mm/yyyy"

            if is_period_mode:
                status_text = (
                    f"Đã trả ({item.return_date.strftime('%d/%m/%Y')})"
                    if item.is_returned and item.return_date is not None
                    else "Đang quá hạn (chưa trả)"
                )
                status_cell = ws.cell(row=current_row, column=4, value=status_text)
                status_cell.font = _BODY_FONT
                status_cell.border = _CELL_BORDER
                status_cell.alignment = Alignment(horizontal="center", vertical="center")

                overdue_cell = ws.cell(row=current_row, column=5, value=item.overdue_days)
                overdue_cell.font = _BODY_FONT
                overdue_cell.border = _CELL_BORDER
                overdue_cell.alignment = Alignment(horizontal="right", vertical="center")
                overdue_cell.number_format = "#,##0"

                fine_cell = ws.cell(row=current_row, column=6, value=item.late_fine)
                fine_cell.font = _BODY_FONT
                fine_cell.border = _CELL_BORDER
                fine_cell.alignment = Alignment(horizontal="right", vertical="center")
                fine_cell.number_format = "#,##0"
            else:
                overdue_cell = ws.cell(row=current_row, column=4, value=item.overdue_days)
                overdue_cell.font = _BODY_FONT
                overdue_cell.border = _CELL_BORDER
                overdue_cell.alignment = Alignment(horizontal="right", vertical="center")
                overdue_cell.number_format = "#,##0"

            current_row += 1

        # Summary footer row
        ws.row_dimensions[current_row].height = 24
        if is_period_mode:
            ws.merge_cells(
                start_row=current_row, start_column=1, end_row=current_row, end_column=4
            )
            footer_label_cell = ws.cell(
                row=current_row, column=1, value=Messages.REPORT_TOTAL_OVERDUE_LABEL
            )
            footer_label_cell.font = _FOOTER_FONT
            footer_label_cell.alignment = Alignment(horizontal="right", vertical="center")

            footer_count_cell = ws.cell(row=current_row, column=5, value=report.total_overdue)
            footer_count_cell.font = _FOOTER_FONT
            footer_count_cell.alignment = Alignment(horizontal="right", vertical="center")
            footer_count_cell.number_format = "#,##0"

            footer_fine_cell = ws.cell(row=current_row, column=6, value=report.total_late_fine)
            footer_fine_cell.font = _FOOTER_FONT
            footer_fine_cell.alignment = Alignment(horizontal="right", vertical="center")
            footer_fine_cell.number_format = "#,##0"
        else:
            ws.merge_cells(
                start_row=current_row, start_column=1, end_row=current_row, end_column=3
            )
            footer_label_cell = ws.cell(
                row=current_row, column=1, value=Messages.REPORT_TOTAL_OVERDUE_LABEL
            )
            footer_label_cell.font = _FOOTER_FONT
            footer_label_cell.alignment = Alignment(horizontal="right", vertical="center")

            footer_count_cell = ws.cell(row=current_row, column=4, value=report.total_overdue)
            footer_count_cell.font = _FOOTER_FONT
            footer_count_cell.alignment = Alignment(horizontal="right", vertical="center")
            footer_count_cell.number_format = "#,##0"

        for col_idx in range(1, max_col + 1):
            cell = ws.cell(row=current_row, column=col_idx)
            cell.fill = _FOOTER_FILL
            cell.border = _CELL_BORDER
    else:
        ws.merge_cells(
            start_row=current_row, start_column=1, end_row=current_row, end_column=max_col
        )
        empty_cell = ws.cell(row=current_row, column=1, value=Messages.REPORT_NO_OVERDUE_BOOKS)
        empty_cell.font = _EMPTY_NOTICE_FONT
        empty_cell.alignment = Alignment(horizontal="center", vertical="center")
        for col_idx in range(1, max_col + 1):
            ws.cell(row=current_row, column=col_idx).border = _CELL_BORDER
        ws.row_dimensions[current_row].height = 22

    # Column widths sized for comfortable Vietnamese display
    ws.column_dimensions["A"].width = 10
    ws.column_dimensions["B"].width = 44
    ws.column_dimensions["C"].width = 18
    if is_period_mode:
        ws.column_dimensions["D"].width = 26
        ws.column_dimensions["E"].width = 18
        ws.column_dimensions["F"].width = 20
    else:
        ws.column_dimensions["D"].width = 22

    buffer = BytesIO()
    wb.save(buffer)
    if report.period_type == "year" and report.year is not None:
        filename = f"BM10_2_SachTraTre_Nam_{report.year:04d}.xlsx"
    elif report.period_type == "month" and report.month is not None and report.year is not None:
        filename = f"BM10_2_SachTraTre_T{report.month:02d}_{report.year:04d}.xlsx"
    else:
        filename = f"BM10_2_SachTraTre_{report.report_date.strftime('%d_%m_%Y')}.xlsx"
    return buffer.getvalue(), filename


def build_readers_bm3_xlsx(
    report: ReaderListResponse,
    *,
    export_date: date,
    filter_summary: str,
) -> tuple[bytes, str]:
    """Generate an in-memory UTF-8 `.xlsx` workbook for Form BM3 (MH04)."""
    wb = Workbook()
    ws = wb.active
    ws.title = Messages.REPORT_BM3_SHEET_NAME
    _configure_a4_sheet(ws, header_row=5)

    ws.merge_cells("A1:F1")
    ws["A1"] = Messages.REPORT_LIBRARY_HEADER
    ws["A1"].font = _LIBRARY_HEADER_FONT
    ws["A1"].alignment = Alignment(horizontal="center", vertical="center")
    ws.row_dimensions[1].height = 20

    ws.merge_cells("A2:F2")
    ws["A2"] = f"{Messages.REPORT_BM3_TITLE} (BM3)"
    ws["A2"].font = _REPORT_TITLE_FONT
    ws["A2"].alignment = Alignment(horizontal="center", vertical="center")
    ws.row_dimensions[2].height = 26

    ws.merge_cells("A3:F3")
    ws["A3"] = (
        f"Ngày xuất: {export_date.strftime('%d/%m/%Y')} — "
        f"{filter_summary} — Tổng số: {report.total} độc giả"
    )
    ws["A3"].font = _SUBTITLE_FONT
    ws["A3"].alignment = Alignment(horizontal="center", vertical="center")
    ws.row_dimensions[3].height = 22

    header_row = 5
    headers = (
        Messages.REPORT_COL_STT,
        "Mã Độc Giả",
        "Họ Và Tên",
        "Loại Độc Giả",
        "Ngày Hết Hạn",
        "Tổng Nợ",
    )
    ws.row_dimensions[header_row].height = 24
    for col_idx, header_text in enumerate(headers, start=1):
        cell = ws.cell(row=header_row, column=col_idx, value=header_text)
        cell.font = _TABLE_HEADER_FONT
        cell.fill = _HEADER_FILL
        cell.border = _HEADER_BORDER
        cell.alignment = Alignment(horizontal="center", vertical="center")

    current_row = header_row + 1
    if report.items:
        total_debt_sum = 0
        for idx, item in enumerate(report.items, start=1):
            ws.row_dimensions[current_row].height = 20
            total_debt_sum += int(item.total_debt)

            stt_cell = ws.cell(row=current_row, column=1, value=idx)
            stt_cell.font = _BODY_FONT
            stt_cell.border = _CELL_BORDER
            stt_cell.alignment = Alignment(horizontal="center", vertical="center")
            stt_cell.number_format = "#,##0"

            id_cell = ws.cell(row=current_row, column=2, value=item.id)
            id_cell.font = _BODY_FONT
            id_cell.border = _CELL_BORDER
            id_cell.alignment = Alignment(horizontal="center", vertical="center")
            id_cell.number_format = "#,##0"

            name_cell = ws.cell(row=current_row, column=3)
            _write_safe_excel_text(name_cell, item.full_name)
            name_cell.font = _BODY_FONT
            name_cell.border = _CELL_BORDER
            name_cell.alignment = Alignment(horizontal="left", vertical="center")

            type_cell = ws.cell(row=current_row, column=4)
            _write_safe_excel_text(type_cell, item.reader_type_name)
            type_cell.font = _BODY_FONT
            type_cell.border = _CELL_BORDER
            type_cell.alignment = Alignment(horizontal="center", vertical="center")

            exp_cell = ws.cell(row=current_row, column=5, value=item.card_expiry_date)
            exp_cell.font = _BODY_FONT
            exp_cell.border = _CELL_BORDER
            exp_cell.alignment = Alignment(horizontal="center", vertical="center")
            exp_cell.number_format = "dd/mm/yyyy"

            debt_cell = ws.cell(row=current_row, column=6, value=int(item.total_debt))
            debt_cell.font = _BODY_FONT
            debt_cell.border = _CELL_BORDER
            debt_cell.alignment = Alignment(horizontal="right", vertical="center")
            debt_cell.number_format = '#,##0" đồng"'

            current_row += 1

        ws.row_dimensions[current_row].height = 24
        ws.merge_cells(start_row=current_row, start_column=1, end_row=current_row, end_column=5)
        footer_label = ws.cell(
            row=current_row,
            column=1,
            value=f"{Messages.REPORT_BM3_TOTAL_LABEL} ({report.total} độc giả)",
        )
        footer_label.font = _FOOTER_FONT
        footer_label.alignment = Alignment(horizontal="right", vertical="center")

        footer_debt = ws.cell(row=current_row, column=6, value=total_debt_sum)
        footer_debt.font = _FOOTER_FONT
        footer_debt.alignment = Alignment(horizontal="right", vertical="center")
        footer_debt.number_format = '#,##0" đồng"'

        for col_idx in range(1, 7):
            cell = ws.cell(row=current_row, column=col_idx)
            cell.fill = _FOOTER_FILL
            cell.border = _CELL_BORDER
    else:
        ws.merge_cells(start_row=current_row, start_column=1, end_row=current_row, end_column=6)
        empty_cell = ws.cell(row=current_row, column=1, value=Messages.REPORT_BM3_EMPTY)
        empty_cell.font = _EMPTY_NOTICE_FONT
        empty_cell.alignment = Alignment(horizontal="center", vertical="center")
        for col_idx in range(1, 7):
            ws.cell(row=current_row, column=col_idx).border = _CELL_BORDER
        ws.row_dimensions[current_row].height = 22

    ws.column_dimensions["A"].width = 8
    ws.column_dimensions["B"].width = 16
    ws.column_dimensions["C"].width = 32
    ws.column_dimensions["D"].width = 18
    ws.column_dimensions["E"].width = 18
    ws.column_dimensions["F"].width = 22

    buffer = BytesIO()
    wb.save(buffer)
    filename = f"BM3_DanhSachDocGia_{export_date.strftime('%d_%m_%Y')}.xlsx"
    return buffer.getvalue(), filename


def build_book_copies_bm5_xlsx(
    report: BookCopyListResponse,
    *,
    export_date: date,
    filter_summary: str,
) -> tuple[bytes, str]:
    """Generate an in-memory UTF-8 `.xlsx` workbook for Form BM5 (MH09)."""
    wb = Workbook()
    ws = wb.active
    ws.title = Messages.REPORT_BM5_SHEET_NAME
    _configure_a4_sheet(ws, header_row=5)

    ws.merge_cells("A1:F1")
    ws["A1"] = Messages.REPORT_LIBRARY_HEADER
    ws["A1"].font = _LIBRARY_HEADER_FONT
    ws["A1"].alignment = Alignment(horizontal="center", vertical="center")
    ws.row_dimensions[1].height = 20

    ws.merge_cells("A2:F2")
    ws["A2"] = f"{Messages.REPORT_BM5_TITLE} (BM5)"
    ws["A2"].font = _REPORT_TITLE_FONT
    ws["A2"].alignment = Alignment(horizontal="center", vertical="center")
    ws.row_dimensions[2].height = 26

    ws.merge_cells("A3:F3")
    ws["A3"] = (
        f"Ngày xuất: {export_date.strftime('%d/%m/%Y')} — "
        f"{filter_summary} — Tổng số: {report.total} cuốn sách"
    )
    ws["A3"].font = _SUBTITLE_FONT
    ws["A3"].alignment = Alignment(horizontal="center", vertical="center")
    ws.row_dimensions[3].height = 22

    header_row = 5
    headers = (
        Messages.REPORT_COL_STT,
        "Mã Cuốn Sách",
        "Tên Sách",
        "Thể Loại",
        "Tác Giả",
        "Tình Trạng",
    )
    ws.row_dimensions[header_row].height = 24
    for col_idx, header_text in enumerate(headers, start=1):
        cell = ws.cell(row=header_row, column=col_idx, value=header_text)
        cell.font = _TABLE_HEADER_FONT
        cell.fill = _HEADER_FILL
        cell.border = _HEADER_BORDER
        cell.alignment = Alignment(horizontal="center", vertical="center")

    current_row = header_row + 1
    if report.items:
        for idx, item in enumerate(report.items, start=1):
            ws.row_dimensions[current_row].height = 20

            stt_cell = ws.cell(row=current_row, column=1, value=idx)
            stt_cell.font = _BODY_FONT
            stt_cell.border = _CELL_BORDER
            stt_cell.alignment = Alignment(horizontal="center", vertical="center")
            stt_cell.number_format = "#,##0"

            id_cell = ws.cell(row=current_row, column=2, value=item.copy_id)
            id_cell.font = _BODY_FONT
            id_cell.border = _CELL_BORDER
            id_cell.alignment = Alignment(horizontal="center", vertical="center")
            id_cell.number_format = "#,##0"

            title_cell = ws.cell(row=current_row, column=3)
            _write_safe_excel_text(title_cell, item.title)
            title_cell.font = _BODY_FONT
            title_cell.border = _CELL_BORDER
            title_cell.alignment = Alignment(horizontal="left", vertical="center")

            genre_cell = ws.cell(row=current_row, column=4)
            _write_safe_excel_text(genre_cell, item.genre_name)
            genre_cell.font = _BODY_FONT
            genre_cell.border = _CELL_BORDER
            genre_cell.alignment = Alignment(horizontal="center", vertical="center")

            authors_cell = ws.cell(row=current_row, column=5)
            _write_safe_excel_text(authors_cell, ", ".join(item.authors))
            authors_cell.font = _BODY_FONT
            authors_cell.border = _CELL_BORDER
            authors_cell.alignment = Alignment(horizontal="left", vertical="center")

            status_cell = ws.cell(row=current_row, column=6)
            _write_safe_excel_text(status_cell, item.status)
            status_cell.font = _BODY_FONT
            status_cell.border = _CELL_BORDER
            status_cell.alignment = Alignment(horizontal="center", vertical="center")

            current_row += 1

        ws.row_dimensions[current_row].height = 24
        ws.merge_cells(start_row=current_row, start_column=1, end_row=current_row, end_column=5)
        footer_label = ws.cell(
            row=current_row,
            column=1,
            value=Messages.REPORT_BM5_TOTAL_LABEL,
        )
        footer_label.font = _FOOTER_FONT
        footer_label.alignment = Alignment(horizontal="right", vertical="center")

        footer_total = ws.cell(row=current_row, column=6, value=report.total)
        footer_total.font = _FOOTER_FONT
        footer_total.alignment = Alignment(horizontal="right", vertical="center")
        footer_total.number_format = "#,##0"

        for col_idx in range(1, 7):
            cell = ws.cell(row=current_row, column=col_idx)
            cell.fill = _FOOTER_FILL
            cell.border = _CELL_BORDER
    else:
        ws.merge_cells(start_row=current_row, start_column=1, end_row=current_row, end_column=6)
        empty_cell = ws.cell(row=current_row, column=1, value=Messages.REPORT_BM5_EMPTY)
        empty_cell.font = _EMPTY_NOTICE_FONT
        empty_cell.alignment = Alignment(horizontal="center", vertical="center")
        for col_idx in range(1, 7):
            ws.cell(row=current_row, column=col_idx).border = _CELL_BORDER
        ws.row_dimensions[current_row].height = 22

    ws.column_dimensions["A"].width = 8
    ws.column_dimensions["B"].width = 16
    ws.column_dimensions["C"].width = 38
    ws.column_dimensions["D"].width = 20
    ws.column_dimensions["E"].width = 32
    ws.column_dimensions["F"].width = 20

    buffer = BytesIO()
    wb.save(buffer)
    filename = f"BM5_DanhSachSach_{export_date.strftime('%d_%m_%Y')}.xlsx"
    return buffer.getvalue(), filename
