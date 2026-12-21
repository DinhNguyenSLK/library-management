"""Statistical Reports & Excel Export endpoints (`/api/v1/reports`, YC10, MH17–MH18)."""

from datetime import date
from urllib.parse import quote

from fastapi import APIRouter, Depends, Query
from fastapi.responses import Response
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import require_permissions
from app.core.constants import (
    MAX_REPORT_YEAR,
    MIN_REPORT_YEAR,
    XLSX_MEDIA_TYPE,
    FunctionId,
)
from app.db.session import get_db
from app.schemas.reports import BorrowsByGenreReportResponse, OverdueBooksReportResponse
from app.services import reports_service
from app.services.auth_service import CurrentUser

router = APIRouter(prefix="/reports", tags=["Reports"])


def _build_xlsx_download_response(content: bytes, filename: str) -> Response:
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


@router.get("/borrows-by-genre", response_model=BorrowsByGenreReportResponse)
async def get_borrows_by_genre_report(
    month: int = Query(..., ge=1, le=12),
    year: int = Query(..., ge=MIN_REPORT_YEAR, le=MAX_REPORT_YEAR),
    _user: CurrentUser = Depends(require_permissions(FunctionId.GENERATE_REPORTS)),
    db: AsyncSession = Depends(get_db),
) -> BorrowsByGenreReportResponse:
    """Monthly borrowing statistics by genre (BM10.1, Formula 2.12, MH17, YC10)."""
    return await reports_service.get_borrows_by_genre_report(db, month=month, year=year)


@router.get("/borrows-by-genre/export")
async def export_borrows_by_genre_report(
    month: int = Query(..., ge=1, le=12),
    year: int = Query(..., ge=MIN_REPORT_YEAR, le=MAX_REPORT_YEAR),
    _user: CurrentUser = Depends(require_permissions(FunctionId.GENERATE_REPORTS)),
    db: AsyncSession = Depends(get_db),
) -> Response:
    """Export monthly borrowing statistics by genre (BM10.1) as UTF-8 `.xlsx` (MH17, YC10)."""
    report = await reports_service.get_borrows_by_genre_report(db, month=month, year=year)
    xlsx_bytes, filename = reports_service.build_borrows_by_genre_xlsx(report)
    return _build_xlsx_download_response(xlsx_bytes, filename)


@router.get("/overdue-books", response_model=OverdueBooksReportResponse)
async def get_overdue_books_report(
    report_date: date = Query(...),
    _user: CurrentUser = Depends(require_permissions(FunctionId.GENERATE_REPORTS)),
    db: AsyncSession = Depends(get_db),
) -> OverdueBooksReportResponse:
    """Daily overdue books report as of `report_date` (BM10.2, Formula 2.13, MH18, YC10)."""
    return await reports_service.get_overdue_books_report(db, report_date=report_date)


@router.get("/overdue-books/export")
async def export_overdue_books_report(
    report_date: date = Query(...),
    _user: CurrentUser = Depends(require_permissions(FunctionId.GENERATE_REPORTS)),
    db: AsyncSession = Depends(get_db),
) -> Response:
    """Export daily overdue books report (BM10.2) as UTF-8 `.xlsx` (MH18, YC10)."""
    report = await reports_service.get_overdue_books_report(db, report_date=report_date)
    xlsx_bytes, filename = reports_service.build_overdue_books_xlsx(report)
    return _build_xlsx_download_response(xlsx_bytes, filename)
