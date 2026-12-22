"""Domain service and Excel (.xlsx) builders for Statistical Reports (YC10, MH17–MH18)."""

from datetime import date
from decimal import ROUND_HALF_UP, Decimal
from io import BytesIO

from fastapi import status
from openpyxl import Workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.constants import MAX_REPORT_YEAR, MIN_REPORT_YEAR, Messages
from app.core.errors import AppError
from app.models import (
    BookCopy,
    BookEdition,
    BookTitle,
    BorrowDetail,
    BorrowSlip,
    Genre,
    ReturnSlip,
)
from app.schemas.reports import (
    BorrowsByGenreReportResponse,
    GenreBorrowStatItem,
    OverdueBookItem,
    OverdueBooksReportResponse,
)

_HUNDRED = Decimal("100")
_TWO_DECIMALS = Decimal("0.01")
_ZERO_PERCENT = Decimal("0.00")
_EXCEL_FORMULA_LEADING_CHARS = ("=", "+", "-", "@", "\t", "\r")
_EXCEL_FORMULA_STRIPPED_PREFIXES = ("=", "+", "-", "@")

# Shared Excel workbook styling palette matching DESIGN_SYSTEM.md (`#1E3A5F` Deep Library Navy).
_FONT_FAMILY = "Arial"
_THIN_BORDER_SIDE = Side(style="thin", color="CBD5E1")
_HEADER_BORDER_SIDE = Side(style="thin", color="1E3A5F")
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
_HEADER_FILL = PatternFill(fill_type="solid", start_color="1E3A5F", end_color="1E3A5F")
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


def _validate_month_year(month: int, year: int) -> tuple[date, date]:
    """Validate `(month, year)` bounds and return half-open `[start, next_start)` month range."""
    if month < 1 or month > 12:
        raise AppError(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="INVALID_REPORT_PERIOD",
            message=Messages.REPORT_MONTH_INVALID,
        )
    if year < MIN_REPORT_YEAR or year > MAX_REPORT_YEAR:
        raise AppError(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="INVALID_REPORT_PERIOD",
            message=Messages.REPORT_YEAR_INVALID,
        )
    month_start = date(year, month, 1)
    next_month_start = date(year + 1, 1, 1) if month == 12 else date(year, month + 1, 1)
    return month_start, next_month_start


# --- Read-Only Report Queries (Stream D4 Empty — No Persisted Report Tables) ---


async def get_borrows_by_genre_report(
    db: AsyncSession,
    *,
    month: int,
    year: int,
) -> BorrowsByGenreReportResponse:
    """Aggregate monthly borrow counts and ratios for every genre (BM10.1, MH17, Section 2.2.10.1).

    Uses a half-open date predicate on `phieumuon.ngaymuon` so PostgreSQL can leverage
    `idx_phieumuon_ngaymuon`, and `LEFT JOIN`s from `theloai` so 0-borrow genres are always
    included. Retired (`"Ngừng lưu hành"`) copies remain counted for historical accuracy.
    """
    month_start, next_month_start = _validate_month_year(month, year)

    monthly_borrows_subq = (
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
            BorrowSlip.borrow_date >= month_start,
            BorrowSlip.borrow_date < next_month_start,
        )
        .group_by(BookTitle.genre_id)
        .subquery()
    )

    stmt = (
        select(
            Genre.id,
            Genre.name,
            func.coalesce(monthly_borrows_subq.c.borrow_count, 0).label("borrow_count"),
        )
        .outerjoin(monthly_borrows_subq, Genre.id == monthly_borrows_subq.c.genre_id)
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
        month=month,
        year=year,
        total_borrows=total_borrows,
        items=items,
    )


async def get_overdue_books_report(
    db: AsyncSession,
    *,
    report_date: date,
) -> OverdueBooksReportResponse:
    """List books overdue as of `report_date` (BM10.2, MH18, Section 2.2.10.2).

    Includes loans where:
    - `phieumuon.ngaymuon <= report_date`
    - Unreturned as of `report_date`: `ctmuon.maphieutra IS NULL OR phieutra.ngaytra > report_date`
    - Strictly past due date: `phieumuon.hantra < report_date` (`SoNgayTraTre > 0`, Formula 2.13)

    Uses persisted `phieumuon.hantra` so later changes to `SoNgayMuonToiDa` never distort
    historical reports (Section 4.1.10.b). Lost/damaged books closed on `NgayTra` have
    `maphieutra IS NOT NULL` and stop appearing for any `report_date >= NgayTra`.
    """
    stmt = (
        select(
            BorrowDetail.copy_id,
            BookTitle.title,
            BorrowSlip.borrow_date,
            BorrowSlip.due_date,
        )
        .select_from(BorrowDetail)
        .join(BorrowSlip, BorrowDetail.borrow_slip_id == BorrowSlip.id)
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
            copy_id=row.copy_id,
            title=row.title,
            borrow_date=row.borrow_date,
            due_date=row.due_date,
            overdue_days=calculate_overdue_days(report_date, row.due_date),
        )
        for row in rows
    ]

    return OverdueBooksReportResponse(
        report_date=report_date,
        total_overdue=len(items),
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


def _configure_a4_sheet(ws) -> None:
    """Configure standard A4 portrait page setup for clean spreadsheet printing."""
    ws.page_setup.paperSize = ws.PAPERSIZE_A4
    ws.page_setup.orientation = ws.ORIENTATION_PORTRAIT
    ws.sheet_properties.pageSetUpPr.fitToPage = True
    ws.page_setup.fitToWidth = 1
    ws.page_setup.fitToHeight = 0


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
    ws["A3"] = f"Tháng {report.month:02d} / {report.year:04d}"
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

    footer_ratio_cell = ws.cell(row=current_row, column=4, value="")
    footer_ratio_cell.font = _FOOTER_FONT
    footer_ratio_cell.alignment = Alignment(horizontal="right", vertical="center")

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
    filename = f"BM10_1_MuonSachTheoTheLoai_{report.month:02d}_{report.year:04d}.xlsx"
    return buffer.getvalue(), filename


def build_overdue_books_xlsx(report: OverdueBooksReportResponse) -> tuple[bytes, str]:
    """Generate an in-memory UTF-8 `.xlsx` workbook for Form BM10.2 (MH18)."""
    wb = Workbook()
    ws = wb.active
    ws.title = Messages.REPORT_BM10_2_SHEET_NAME
    _configure_a4_sheet(ws)

    # Report header block (Rows 1–3)
    ws.merge_cells("A1:D1")
    ws["A1"] = Messages.REPORT_LIBRARY_HEADER
    ws["A1"].font = _LIBRARY_HEADER_FONT
    ws["A1"].alignment = Alignment(horizontal="center", vertical="center")
    ws.row_dimensions[1].height = 20

    ws.merge_cells("A2:D2")
    ws["A2"] = f"{Messages.REPORT_BM10_2_TITLE} (BM10.2)"
    ws["A2"].font = _REPORT_TITLE_FONT
    ws["A2"].alignment = Alignment(horizontal="center", vertical="center")
    ws.row_dimensions[2].height = 26

    ws.merge_cells("A3:D3")
    ws["A3"] = f"Ngày: {report.report_date.strftime('%d/%m/%Y')}"
    ws["A3"].font = _SUBTITLE_FONT
    ws["A3"].alignment = Alignment(horizontal="center", vertical="center")
    ws.row_dimensions[3].height = 22

    # Table header row (Row 5)
    header_row = 5
    headers = (
        Messages.REPORT_COL_STT,
        Messages.REPORT_COL_BOOK_TITLE,
        Messages.REPORT_COL_BORROW_DATE,
        Messages.REPORT_COL_OVERDUE_DAYS,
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

            overdue_cell = ws.cell(row=current_row, column=4, value=item.overdue_days)
            overdue_cell.font = _BODY_FONT
            overdue_cell.border = _CELL_BORDER
            overdue_cell.alignment = Alignment(horizontal="right", vertical="center")
            overdue_cell.number_format = "#,##0"

            current_row += 1

        # Summary footer row
        ws.row_dimensions[current_row].height = 24
        ws.merge_cells(start_row=current_row, start_column=1, end_row=current_row, end_column=3)
        footer_label_cell = ws.cell(
            row=current_row, column=1, value=Messages.REPORT_TOTAL_OVERDUE_LABEL
        )
        footer_label_cell.font = _FOOTER_FONT
        footer_label_cell.alignment = Alignment(horizontal="right", vertical="center")

        footer_count_cell = ws.cell(row=current_row, column=4, value=report.total_overdue)
        footer_count_cell.font = _FOOTER_FONT
        footer_count_cell.alignment = Alignment(horizontal="right", vertical="center")
        footer_count_cell.number_format = "#,##0"

        for col_idx in range(1, 5):
            cell = ws.cell(row=current_row, column=col_idx)
            cell.fill = _FOOTER_FILL
            cell.border = _CELL_BORDER
    else:
        ws.merge_cells(start_row=current_row, start_column=1, end_row=current_row, end_column=4)
        empty_cell = ws.cell(row=current_row, column=1, value=Messages.REPORT_NO_OVERDUE_BOOKS)
        empty_cell.font = _EMPTY_NOTICE_FONT
        empty_cell.alignment = Alignment(horizontal="center", vertical="center")
        for col_idx in range(1, 5):
            ws.cell(row=current_row, column=col_idx).border = _CELL_BORDER
        ws.row_dimensions[current_row].height = 22

    # Column widths sized for comfortable Vietnamese display
    ws.column_dimensions["A"].width = 10
    ws.column_dimensions["B"].width = 46
    ws.column_dimensions["C"].width = 18
    ws.column_dimensions["D"].width = 22

    buffer = BytesIO()
    wb.save(buffer)
    filename = f"BM10_2_SachTraTre_{report.report_date.strftime('%d_%m_%Y')}.xlsx"
    return buffer.getvalue(), filename
