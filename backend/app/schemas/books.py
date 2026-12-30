"""Pydantic DTOs for Book Management & Stock Retirement (YC4, YC5, YC9-Stock, MH09–MH12)."""

from datetime import date
from typing import Literal

from pydantic import BaseModel, ConfigDict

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
    publisher: str
    publish_year: int
    price: int
    receipt_date: date
    status: str


class BookCopyListResponse(BaseModel):
    """List envelope for `GET /api/v1/books/copies` (MH09)."""

    items: list[BookCopySummaryResponse]
    total: int


class BookCopyLookupItemResponse(BaseModel):
    """Autocomplete suggestion row returned by `GET /api/v1/books/copies/lookup` (MH13)."""

    copy_id: int
    title: str
    genre_name: str
    authors: list[str]
    publisher: str
    publish_year: int
    status: str


class BookCopyLookupListResponse(BaseModel):
    """List envelope for `GET /api/v1/books/copies/lookup` (MH13)."""

    items: list[BookCopyLookupItemResponse]


class BookCopyActiveLoanResponse(BaseModel):
    """Active loan and borrower metadata returned on `BookCopyDetailResponse` when authorized."""

    borrow_slip_id: int
    reader_id: int
    reader_full_name: str
    borrow_date: date
    due_date: date
    overdue_days: int


class BookCopyRetirementInfoResponse(BaseModel):
    """Retirement reason metadata for a physical copy in `"Ngừng lưu hành"` status."""

    reason_type: str
    book_condition: str | None = None
    return_date: date | None = None
    loss_record_id: int | None = None
    compensation_amount: int | None = None
    reader_id: int | None = None
    reader_full_name: str | None = None


class BookCopyLoanHistoryItemResponse(BaseModel):
    """Single circulation turn of a physical copy, masking reader identity unless authorized."""

    borrow_slip_id: int
    reader_id: int | None = None
    reader_full_name: str | None = None
    borrow_date: date
    due_date: date
    return_date: date | None = None
    return_condition: str | None = None
    late_fine: int = 0
    compensation_amount: int = 0
    loss_record_id: int | None = None


class BookCopyDetailResponse(BaseModel):
    """Full copy, edition, intake, latest return, retirement reason, and circulation history."""

    copy_id: int
    edition_id: int
    title_id: int
    receipt_id: int | None = None
    title: str
    genre_name: str
    authors: list[str]
    publisher: str
    publish_year: int
    price: int
    receipt_date: date
    last_return_date: date | None
    status: str
    current_loan: BookCopyActiveLoanResponse | None = None
    retirement_info: BookCopyRetirementInfoResponse | None = None
    loan_history: list[BookCopyLoanHistoryItemResponse] = []


class BookCopyRetireResponse(BaseModel):
    """Response returned by `PATCH /api/v1/books/copies/{copy_id}/retire` (MH10, "QĐ9")."""

    copy_id: int
    status: str
    message: str


class BookTitleResponse(BaseModel):
    """Book title (`DAUSACH`) with genre, co-authors (`CTTACGIA`), and usage guards (MH11/MH12)."""

    id: int
    title: str
    genre_id: int
    genre_name: str
    authors: list[AuthorRefResponse]
    edition_count: int = 0
    has_borrows: bool = False


class BookTitleListResponse(BaseModel):
    """List envelope for `GET /api/v1/book-titles` (MH11/MH12)."""

    items: list[BookTitleResponse]


class BookTitleCreateRequest(BaseModel):
    """Request payload for `POST /api/v1/book-titles` (MH11, BM4 title part, "QĐ4")."""

    title: NfcCollapsibleText
    genre_id: StrictJsonInt
    author_ids: list[StrictJsonInt]


class BookTitleUpdateRequest(BaseModel):
    """Request payload for `PUT /api/v1/book-titles/{title_id}` (MH11)."""

    model_config = ConfigDict(extra="forbid")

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


class BookReceiptUpdateItemRequest(BaseModel):
    """Single edition adjustment on `PUT /api/v1/book-receipts/{receipt_id}`."""

    model_config = ConfigDict(extra="forbid")

    edition_id: StrictJsonInt
    quantity: StrictJsonInt
    publisher: NfcCollapsibleText | None = None
    publish_year: StrictJsonInt | None = None
    price: StrictJsonInt | None = None


class BookReceiptUpdateRequest(BaseModel):
    """Request payload for `PUT /api/v1/book-receipts/{receipt_id}` (MH12, BM4)."""

    model_config = ConfigDict(extra="forbid")

    receipt_date: StrictIsoDate
    items: list[BookReceiptUpdateItemRequest]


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
    locked_copy_count: int = 0
    removable_copy_count: int = 0
    shared_receipt_count: int = 1


class BookReceiptResponse(BaseModel):
    """Persisted book receipt slip returned by `POST/GET/PUT /api/v1/book-receipts` (MH12, BM4)."""

    receipt_id: int
    receipt_date: date
    total_copies_created: int
    locked_copies: int = 0
    can_delete: bool = True
    items: list[BookReceiptItemResponse]


class BookReceiptSummaryResponse(BaseModel):
    """Single receipt history row returned by `GET /api/v1/book-receipts` (MH12)."""

    receipt_id: int
    receipt_date: date
    edition_count: int
    total_copies: int
    total_value: int
    locked_copies: int = 0
    can_delete: bool = True


class BookReceiptListResponse(BaseModel):
    """List envelope for `GET /api/v1/book-receipts` (MH12)."""

    items: list[BookReceiptSummaryResponse]


BookStockStatusFilter = Literal["in_stock", "out_of_stock"]


class BookEditionInventoryItemResponse(BaseModel):
    """Aggregated stock inventory row per published book edition (`SACH`, MH09)."""

    edition_id: int
    book_title_id: int
    title: str
    genre_name: str
    authors: list[str]
    publisher: str
    publish_year: int
    price: int
    total_copies: int
    available_copies: int
    borrowed_copies: int
    retired_copies: int
    locked_copies: int = 0
    can_delete: bool = True
    earliest_receipt_date: date | None = None


class BookEditionInventoryListResponse(BaseModel):
    """Envelope for `GET /api/v1/books/editions` with aggregated stock KPIs."""

    items: list[BookEditionInventoryItemResponse]
    total_editions: int
    total_copies: int
    total_available: int
    total_borrowed: int
    total_retired: int


class BookEditionUpdateRequest(BaseModel):
    """Request payload for `PUT /api/v1/books/editions/{edition_id}` (MH09, YC4)."""

    model_config = ConfigDict(extra="forbid")

    publisher: NfcCollapsibleText
    publish_year: StrictJsonInt
    price: StrictJsonInt
