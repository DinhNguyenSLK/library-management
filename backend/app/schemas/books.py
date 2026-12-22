"""Pydantic DTOs for Book Management & Stock Retirement (YC4, YC5, YC9-Stock, MH09–MH12)."""

from datetime import date

from pydantic import BaseModel

from app.schemas.base import NfcCollapsibleText, StrictIsoDate, StrictJsonInt


class AuthorRefResponse(BaseModel):
    """Author ID + name pair embedded in book title responses (MH11/MH12)."""

    id: int
    name: str


class BookCopySummaryResponse(BaseModel):
    """Single physical copy row matching Form BM5 returned by `GET /api/v1/books/copies` (MH09)."""

    copy_id: int
    title: str
    genre_name: str
    authors: list[str]
    status: str


class BookCopyListResponse(BaseModel):
    """List envelope for `GET /api/v1/books/copies` (MH09)."""

    items: list[BookCopySummaryResponse]
    total: int


class BookCopyDetailResponse(BaseModel):
    """Full copy, edition, intake, and latest return metadata for MH10 and MH13."""

    copy_id: int
    edition_id: int
    title_id: int
    title: str
    genre_name: str
    authors: list[str]
    publisher: str
    publish_year: int
    price: int
    receipt_date: date
    last_return_date: date | None
    status: str


class BookCopyRetireResponse(BaseModel):
    """Response returned by `PATCH /api/v1/books/copies/{copy_id}/retire` (MH10, "QĐ9")."""

    copy_id: int
    status: str
    message: str


class BookTitleResponse(BaseModel):
    """Book title (`DAUSACH`) with genre and co-authors (`CTTACGIA`) for MH11/MH12."""

    id: int
    title: str
    genre_id: int
    genre_name: str
    authors: list[AuthorRefResponse]


class BookTitleListResponse(BaseModel):
    """List envelope for `GET /api/v1/book-titles` (MH11/MH12)."""

    items: list[BookTitleResponse]


class BookTitleCreateRequest(BaseModel):
    """Request payload for `POST /api/v1/book-titles` (MH11, BM4 title part, "QĐ4")."""

    title: NfcCollapsibleText
    genre_id: StrictJsonInt
    author_ids: list[StrictJsonInt]


class BookReceiptItemRequest(BaseModel):
    """Single edition intake line on `POST /api/v1/book-receipts` (MH12, BM4)."""

    book_title_id: StrictJsonInt
    publisher: NfcCollapsibleText
    publish_year: StrictJsonInt
    price: StrictJsonInt
    quantity: StrictJsonInt


class BookReceiptCreateRequest(BaseModel):
    """Request payload for `POST /api/v1/book-receipts` (MH12, BM4, "QĐ4")."""

    receipt_date: StrictIsoDate
    items: list[BookReceiptItemRequest]


class BookReceiptItemResponse(BaseModel):
    """Persisted edition & generated physical copy IDs per receipt line (MH12, BM4)."""

    book_title_id: int
    title: str
    genre_name: str
    authors: list[str]
    publisher: str
    publish_year: int
    price: int
    quantity: int
    edition_id: int
    copy_ids: list[int]


class BookReceiptResponse(BaseModel):
    """Persisted book receipt slip returned by `POST /api/v1/book-receipts` (MH12, BM4)."""

    receipt_id: int
    receipt_date: date
    total_copies_created: int
    items: list[BookReceiptItemResponse]
