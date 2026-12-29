"""Statistical Reports & Excel Export endpoints (`/api/v1/reports`, YC10, MH17–MH18)."""

from datetime import date

from fastapi import APIRouter, Depends, Query
from fastapi.responses import Response
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import require_permissions
from app.core.constants import FunctionId
from app.db.session import get_db
from app.schemas.reports import (
    BorrowsByGenreReportResponse,
    GenreBorrowDetailsResponse,
    GenreReportPeriodType,
    OverdueBooksReportResponse,
    OverdueReportPeriodType,
)
from app.services import reports_service
from app.services.auth_service import CurrentUser

router = APIRouter(prefix="/reports", tags=["Reports"])

_READER_IDENTITY_PERMISSIONS = frozenset(
    {
        FunctionId.MANAGE_READERS,
        FunctionId.BORROW_BOOKS,
        FunctionId.RETURN_BOOKS,
    }
)


def _can_view_reader_identity(user: CurrentUser) -> bool:
    return bool(set(user.permissions) & _READER_IDENTITY_PERMISSIONS)


@router.get("/borrows-by-genre", response_model=BorrowsByGenreReportResponse)
async def get_borrows_by_genre_report(
    year: int = Query(...),
    month: int | None = Query(default=None),
    period_type: GenreReportPeriodType = Query(default="month"),
    start_month: int | None = Query(default=None),
    end_month: int | None = Query(default=None),
    _user: CurrentUser = Depends(require_permissions(FunctionId.GENERATE_REPORTS)),
    db: AsyncSession = Depends(get_db),
) -> BorrowsByGenreReportResponse:
    """Borrowing statistics by genre for a month, month range, or full year (BM10.1, MH17)."""
    return await reports_service.get_borrows_by_genre_report(
        db,
        month=month,
        year=year,
        period_type=period_type,
        start_month=start_month,
        end_month=end_month,
    )


@router.get("/borrows-by-genre/details", response_model=GenreBorrowDetailsResponse)
async def get_borrows_by_genre_details(
    year: int = Query(...),
    month: int | None = Query(default=None),
    period_type: GenreReportPeriodType = Query(default="month"),
    start_month: int | None = Query(default=None),
    end_month: int | None = Query(default=None),
    genre_id: int | None = Query(default=None, ge=1),
    user: CurrentUser = Depends(require_permissions(FunctionId.GENERATE_REPORTS)),
    db: AsyncSession = Depends(get_db),
) -> GenreBorrowDetailsResponse:
    """Drill-down borrow records underlying BM10.1 counts (MH17, YC10 with RBAC masking)."""
    return await reports_service.get_borrows_by_genre_details(
        db,
        month=month,
        year=year,
        period_type=period_type,
        start_month=start_month,
        end_month=end_month,
        genre_id=genre_id,
        include_reader_identity=_can_view_reader_identity(user),
    )


@router.get("/borrows-by-genre/export")
async def export_borrows_by_genre_report(
    year: int = Query(...),
    month: int | None = Query(default=None),
    period_type: GenreReportPeriodType = Query(default="month"),
    start_month: int | None = Query(default=None),
    end_month: int | None = Query(default=None),
    _user: CurrentUser = Depends(require_permissions(FunctionId.GENERATE_REPORTS)),
    db: AsyncSession = Depends(get_db),
) -> Response:
    """Export borrowing statistics by genre (BM10.1) as UTF-8 `.xlsx` (MH17, YC10)."""
    report = await reports_service.get_borrows_by_genre_report(
        db,
        month=month,
        year=year,
        period_type=period_type,
        start_month=start_month,
        end_month=end_month,
    )
    xlsx_bytes, filename = reports_service.build_borrows_by_genre_xlsx(report)
    return reports_service.build_xlsx_download_response(xlsx_bytes, filename)


@router.get("/overdue-books", response_model=OverdueBooksReportResponse)
async def get_overdue_books_report(
    report_date: date | None = Query(default=None),
    period_type: OverdueReportPeriodType = Query(default="day"),
    month: int | None = Query(default=None),
    year: int | None = Query(default=None),
    user: CurrentUser = Depends(require_permissions(FunctionId.GENERATE_REPORTS)),
    db: AsyncSession = Depends(get_db),
) -> OverdueBooksReportResponse:
    """Overdue books report by snapshot day, or monthly/yearly summary (BM10.2, MH18)."""
    return await reports_service.get_overdue_books_report(
        db,
        report_date=report_date,
        period_type=period_type,
        month=month,
        year=year,
        include_reader_identity=_can_view_reader_identity(user),
    )


@router.get("/overdue-books/export")
async def export_overdue_books_report(
    report_date: date | None = Query(default=None),
    period_type: OverdueReportPeriodType = Query(default="day"),
    month: int | None = Query(default=None),
    year: int | None = Query(default=None),
    _user: CurrentUser = Depends(require_permissions(FunctionId.GENERATE_REPORTS)),
    db: AsyncSession = Depends(get_db),
) -> Response:
    """Export overdue books report (BM10.2) as UTF-8 `.xlsx` (MH18, YC10)."""
    report = await reports_service.get_overdue_books_report(
        db,
        report_date=report_date,
        period_type=period_type,
        month=month,
        year=year,
    )
    xlsx_bytes, filename = reports_service.build_overdue_books_xlsx(report)
    return reports_service.build_xlsx_download_response(xlsx_bytes, filename)
