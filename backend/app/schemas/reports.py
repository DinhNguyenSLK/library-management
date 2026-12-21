"""Pydantic v2 DTOs for Statistical Reports (YC10, MH17–MH18, BM10.1–BM10.2)."""

from datetime import date

from pydantic import BaseModel, Field


class GenreBorrowStatItem(BaseModel):
    """Single genre row in Form BM10.1 (MH17, Table 2.14)."""

    genre_id: int
    genre_name: str
    borrow_count: int = Field(ge=0)
    ratio: float = Field(ge=0.0, le=100.0)


class BorrowsByGenreReportResponse(BaseModel):
    """Response payload for `GET /api/v1/reports/borrows-by-genre` (BM10.1, Formula 2.12)."""

    month: int = Field(ge=1, le=12)
    year: int = Field(ge=1900, le=2100)
    total_borrows: int = Field(ge=0)
    items: list[GenreBorrowStatItem]


class OverdueBookItem(BaseModel):
    """Single overdue loan row in Form BM10.2 (MH18, Table 2.15, Formula 2.13)."""

    copy_id: int
    title: str
    borrow_date: date
    due_date: date
    overdue_days: int = Field(gt=0)


class OverdueBooksReportResponse(BaseModel):
    """Response payload for `GET /api/v1/reports/overdue-books` (BM10.2, Formula 2.13)."""

    report_date: date
    total_overdue: int = Field(ge=0)
    items: list[OverdueBookItem]
