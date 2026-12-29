"""Pydantic v2 DTOs for Statistical Reports (YC10, MH17–MH18, BM10.1–BM10.2)."""

from datetime import date
from typing import Literal

from pydantic import BaseModel, Field

GenreReportPeriodType = Literal["month", "range", "year"]
OverdueReportPeriodType = Literal["day", "month", "year"]


class GenreBorrowStatItem(BaseModel):
    """Single genre row in Form BM10.1 (MH17, Table 2.14)."""

    genre_id: int
    genre_name: str
    borrow_count: int = Field(ge=0)
    ratio: float = Field(ge=0.0, le=100.0)


class BorrowsByGenreReportResponse(BaseModel):
    """Response payload for `GET /api/v1/reports/borrows-by-genre` (BM10.1, Formula 2.12)."""

    period_type: GenreReportPeriodType = "month"
    month: int = Field(ge=1, le=12)
    start_month: int = Field(ge=1, le=12)
    end_month: int = Field(ge=1, le=12)
    year: int = Field(ge=1900, le=2100)
    period_label: str = ""
    total_borrows: int = Field(ge=0)
    items: list[GenreBorrowStatItem]


class GenreBorrowDetailItem(BaseModel):
    """Single underlying borrow record for BM10.1 drill-down (MH17, YC10)."""

    borrow_slip_id: int
    borrow_date: date
    due_date: date
    copy_id: int
    title: str
    genre_id: int
    genre_name: str
    reader_id: int | None = None
    reader_name: str | None = None
    return_date: date | None = None
    return_condition: str | None = None
    is_overdue: bool = False


class GenreBorrowDetailsResponse(BaseModel):
    """Response payload for `GET /api/v1/reports/borrows-by-genre/details` (MH17 drill-down)."""

    period_type: GenreReportPeriodType = "month"
    month: int = Field(ge=1, le=12)
    start_month: int = Field(ge=1, le=12)
    end_month: int = Field(ge=1, le=12)
    year: int = Field(ge=1900, le=2100)
    period_label: str = ""
    genre_id: int | None = None
    genre_name: str | None = None
    total: int = Field(ge=0)
    items: list[GenreBorrowDetailItem]


class OverdueBookItem(BaseModel):
    """Single overdue loan row in Form BM10.2 (MH18, Table 2.15, Formula 2.13)."""

    borrow_slip_id: int
    copy_id: int
    title: str
    borrow_date: date
    due_date: date
    overdue_days: int = Field(gt=0)
    reader_id: int | None = None
    reader_name: str | None = None
    return_date: date | None = None
    late_fine: int = Field(default=0, ge=0)
    is_returned: bool = False


class OverdueBooksReportResponse(BaseModel):
    """Response payload for `GET /api/v1/reports/overdue-books` (BM10.2, Formula 2.13)."""

    period_type: OverdueReportPeriodType = "day"
    report_date: date
    month: int | None = Field(default=None, ge=1, le=12)
    year: int | None = Field(default=None, ge=1900, le=2100)
    period_label: str = ""
    total_overdue: int = Field(ge=0)
    returned_late_count: int = Field(default=0, ge=0)
    still_overdue_count: int = Field(default=0, ge=0)
    total_late_fine: int = Field(default=0, ge=0)
    items: list[OverdueBookItem]
