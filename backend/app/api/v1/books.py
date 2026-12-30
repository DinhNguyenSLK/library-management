"""Book Management & Stock Retirement endpoints (YC4, YC5, YC9-Stock, MH09–MH12)."""

from fastapi import APIRouter, Depends, Query, status
from fastapi.responses import Response
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import require_any_permission, require_permissions
from app.core.constants import MAX_PG_INT32, BookCopyStatus, FunctionId
from app.core.timezone import get_today
from app.db.session import get_db
from app.models import Author, Genre
from app.schemas.auth import MessageResponse
from app.schemas.base import CopyIdParam
from app.schemas.books import (
    BookCopyDetailResponse,
    BookCopyListResponse,
    BookCopyLookupListResponse,
    BookCopyRetireResponse,
    BookEditionInventoryItemResponse,
    BookEditionInventoryListResponse,
    BookEditionUpdateRequest,
    BookReceiptCreateRequest,
    BookReceiptListResponse,
    BookReceiptResponse,
    BookReceiptUpdateRequest,
    BookStockStatusFilter,
    BookTitleCreateRequest,
    BookTitleListResponse,
    BookTitleResponse,
    BookTitleUpdateRequest,
)
from app.services import books_service, reports_service
from app.services.auth_service import CurrentUser

books_router = APIRouter(prefix="/books", tags=["Books"])
book_titles_router = APIRouter(prefix="/book-titles", tags=["Book Titles"])
book_receipts_router = APIRouter(prefix="/book-receipts", tags=["Book Receipts"])


# --- Physical Book Copies (`/api/v1/books/copies`, MH09–MH10, YC5 & YC9-Stock) ---


@books_router.get("/copies", response_model=BookCopyListResponse)
async def list_book_copies(
    copy_id: CopyIdParam | None = Query(default=None, ge=1, le=MAX_PG_INT32),
    edition_id: int | None = Query(default=None, ge=1, le=MAX_PG_INT32),
    title: str | None = Query(default=None, max_length=200),
    genre_id: int | None = Query(default=None, ge=1, le=MAX_PG_INT32),
    author_id: int | None = Query(default=None, ge=1, le=MAX_PG_INT32),
    status_filter: BookCopyStatus | None = Query(default=None, alias="status"),
    _user: CurrentUser = Depends(require_permissions(FunctionId.SEARCH_BOOKS)),
    db: AsyncSession = Depends(get_db),
) -> BookCopyListResponse:
    """Search physical book copies with AND filters for MH09 / Form BM5 (YC5)."""
    return await books_service.search_book_copies(
        db,
        copy_id=copy_id,
        edition_id=edition_id,
        title=title,
        genre_id=genre_id,
        author_id=author_id,
        copy_status=status_filter,
    )


@books_router.get("/editions", response_model=BookEditionInventoryListResponse)
async def list_book_editions(
    edition_id: int | None = Query(default=None, ge=1, le=MAX_PG_INT32),
    title: str | None = Query(default=None, max_length=200),
    genre_id: int | None = Query(default=None, ge=1, le=MAX_PG_INT32),
    author_id: int | None = Query(default=None, ge=1, le=MAX_PG_INT32),
    stock_status: BookStockStatusFilter | None = Query(default=None),
    _user: CurrentUser = Depends(
        require_any_permission(FunctionId.SEARCH_BOOKS, FunctionId.RECEIVE_BOOKS)
    ),
    db: AsyncSession = Depends(get_db),
) -> BookEditionInventoryListResponse:
    """Aggregate real-time physical stock inventory per `SACH` edition (MH09/MH12, YC5/YC4)."""
    return await books_service.list_book_edition_inventory(
        db,
        edition_id=edition_id,
        title=title,
        genre_id=genre_id,
        author_id=author_id,
        stock_status=stock_status,
    )


@books_router.put("/editions/{edition_id}", response_model=BookEditionInventoryItemResponse)
async def update_book_edition(
    edition_id: int,
    payload: BookEditionUpdateRequest,
    _user: CurrentUser = Depends(require_permissions(FunctionId.RECEIVE_BOOKS)),
    db: AsyncSession = Depends(get_db),
) -> BookEditionInventoryItemResponse:
    """Update published `SACH` edition metadata obeying QĐ4 & duplicate guards (MH09, YC4)."""
    return await books_service.update_book_edition(db, edition_id, payload)


@books_router.delete("/editions/{edition_id}", response_model=MessageResponse)
async def delete_book_edition(
    edition_id: int,
    _user: CurrentUser = Depends(require_permissions(FunctionId.RECEIVE_BOOKS)),
    db: AsyncSession = Depends(get_db),
) -> MessageResponse:
    """Delete a published `SACH` edition when zero copies have been borrowed or retired (YC4)."""
    message = await books_service.delete_book_edition(db, edition_id)
    return MessageResponse(message=message)


@books_router.get("/copies/export")
async def export_book_copies_bm5(
    copy_id: CopyIdParam | None = Query(default=None, ge=1, le=MAX_PG_INT32),
    title: str | None = Query(default=None, max_length=200),
    genre_id: int | None = Query(default=None, ge=1, le=MAX_PG_INT32),
    author_id: int | None = Query(default=None, ge=1, le=MAX_PG_INT32),
    status_filter: BookCopyStatus | None = Query(default=None, alias="status"),
    _user: CurrentUser = Depends(require_permissions(FunctionId.SEARCH_BOOKS)),
    db: AsyncSession = Depends(get_db),
) -> Response:
    """Export filtered physical book copies (Form BM5) as UTF-8 `.xlsx` (MH09, YC5)."""
    report = await books_service.search_book_copies(
        db,
        copy_id=copy_id,
        title=title,
        genre_id=genre_id,
        author_id=author_id,
        copy_status=status_filter,
    )
    criteria: list[str] = []
    if copy_id is not None:
        criteria.append(f"Mã #{copy_id}")
    if title and title.strip():
        criteria.append(f"Tên sách: '{title.strip()}'")
    if genre_id is not None:
        genre = await db.get(Genre, genre_id)
        criteria.append(f"Thể loại: {genre.name if genre else genre_id}")
    if author_id is not None:
        author = await db.get(Author, author_id)
        criteria.append(f"Tác giả: {author.name if author else author_id}")
    if status_filter is not None:
        criteria.append(f"Tình trạng: {status_filter.value}")
    filter_summary = (
        "Điều kiện lọc: " + ", ".join(criteria) if criteria else "Điều kiện lọc: Tất cả"
    )
    xlsx_bytes, filename = reports_service.build_book_copies_bm5_xlsx(
        report,
        export_date=get_today(),
        filter_summary=filter_summary,
    )
    return reports_service.build_xlsx_download_response(xlsx_bytes, filename)


@books_router.get("/copies/lookup", response_model=BookCopyLookupListResponse)
async def lookup_book_copies(
    q: str = Query(default="", max_length=200),
    _user: CurrentUser = Depends(
        require_any_permission(
            FunctionId.SEARCH_BOOKS,
            FunctionId.BORROW_BOOKS,
            FunctionId.HANDLE_LOST_DAMAGED,
        )
    ),
    db: AsyncSession = Depends(get_db),
) -> BookCopyLookupListResponse:
    """Lookup physical book copies by ID prefix or title substring with status (MH13)."""
    return await books_service.lookup_book_copies(db, q=q)


@books_router.get("/copies/{copy_id}", response_model=BookCopyDetailResponse)
async def get_book_copy(
    copy_id: CopyIdParam,
    user: CurrentUser = Depends(
        require_any_permission(
            FunctionId.SEARCH_BOOKS,
            FunctionId.BORROW_BOOKS,
            FunctionId.HANDLE_LOST_DAMAGED,
        )
    ),
    db: AsyncSession = Depends(get_db),
) -> BookCopyDetailResponse:
    """Fetch complete metadata for a physical copy including intake & last return dates.

    Includes active borrower details (`current_loan`) only when the copy is currently
    borrowed and the caller also holds at least one reader/circulation permission
    (YC3, YC6, or YC7).
    """
    include_current_loan = bool(
        books_service.BORROWER_INFO_PERMISSION_IDS.intersection(user.permission_set)
    )
    return await books_service.get_book_copy_detail(
        db,
        copy_id,
        include_current_loan=include_current_loan,
    )


@books_router.patch("/copies/{copy_id}/retire", response_model=BookCopyRetireResponse)
async def retire_book_copy(
    copy_id: CopyIdParam,
    _user: CurrentUser = Depends(require_permissions(FunctionId.HANDLE_LOST_DAMAGED)),
    db: AsyncSession = Depends(get_db),
) -> BookCopyRetireResponse:
    """Retire a damaged book copy in stock without creating `phieuxuly` (MH10, "QĐ9")."""
    return await books_service.retire_book_copy_in_stock(db, copy_id)


# --- Book Titles (`/api/v1/book-titles`, MH11/MH12, YC4) ---


@book_titles_router.get("", response_model=BookTitleListResponse)
async def list_book_titles(
    q: str | None = Query(default=None, max_length=200),
    _user: CurrentUser = Depends(require_permissions(FunctionId.RECEIVE_BOOKS)),
    db: AsyncSession = Depends(get_db),
) -> BookTitleListResponse:
    """List existing book titles (`DAUSACH`) with genres and co-authors (MH11/MH12, YC4)."""
    return await books_service.list_book_titles(db, q=q)


@book_titles_router.post(
    "",
    response_model=BookTitleResponse,
    status_code=status.HTTP_201_CREATED,
)
async def create_book_title(
    payload: BookTitleCreateRequest,
    _user: CurrentUser = Depends(require_permissions(FunctionId.RECEIVE_BOOKS)),
    db: AsyncSession = Depends(get_db),
) -> BookTitleResponse:
    """Create a new book title with multi-author duplicate detection (MH11, YC4, "QĐ4")."""
    return await books_service.create_book_title(db, payload)


@book_titles_router.put("/{title_id}", response_model=BookTitleResponse)
async def update_book_title(
    title_id: int,
    payload: BookTitleUpdateRequest,
    _user: CurrentUser = Depends(require_permissions(FunctionId.RECEIVE_BOOKS)),
    db: AsyncSession = Depends(get_db),
) -> BookTitleResponse:
    """Update a book title (`DAUSACH` + `CTTACGIA`) with BM10.1 genre-lock & duplicate guards."""
    return await books_service.update_book_title(db, title_id, payload)


@book_titles_router.delete("/{title_id}", response_model=MessageResponse)
async def delete_book_title(
    title_id: int,
    _user: CurrentUser = Depends(require_permissions(FunctionId.RECEIVE_BOOKS)),
    db: AsyncSession = Depends(get_db),
) -> MessageResponse:
    """Hard-delete a book title without existing `SACH` editions (`ON DELETE RESTRICT`)."""
    message = await books_service.delete_book_title(db, title_id)
    return MessageResponse(message=message)


# --- Book Receipts (`/api/v1/book-receipts`, MH12, YC4) ---


@book_receipts_router.get("", response_model=BookReceiptListResponse)
async def list_book_receipts(
    _user: CurrentUser = Depends(require_permissions(FunctionId.RECEIVE_BOOKS)),
    db: AsyncSession = Depends(get_db),
) -> BookReceiptListResponse:
    """List persisted book intake receipts ordered newest first (MH12, YC4)."""
    return await books_service.list_book_receipts(db)


@book_receipts_router.get("/{receipt_id}", response_model=BookReceiptResponse)
async def get_book_receipt(
    receipt_id: int,
    _user: CurrentUser = Depends(require_permissions(FunctionId.RECEIVE_BOOKS)),
    db: AsyncSession = Depends(get_db),
) -> BookReceiptResponse:
    """Fetch complete BM4 details and generated `MaCuonSach` IDs for a book receipt (MH12, YC4)."""
    return await books_service.get_book_receipt_detail(db, receipt_id)


@book_receipts_router.post(
    "",
    response_model=BookReceiptResponse,
    status_code=status.HTTP_201_CREATED,
)
async def create_book_receipt(
    payload: BookReceiptCreateRequest,
    _user: CurrentUser = Depends(require_permissions(FunctionId.RECEIVE_BOOKS)),
    db: AsyncSession = Depends(get_db),
) -> BookReceiptResponse:
    """Create a book intake receipt slip with edition reuse & copy generation (MH12, BM4)."""
    return await books_service.create_book_receipt(db, payload)


@book_receipts_router.put("/{receipt_id}", response_model=BookReceiptResponse)
async def update_book_receipt(
    receipt_id: int,
    payload: BookReceiptUpdateRequest,
    _user: CurrentUser = Depends(require_permissions(FunctionId.RECEIVE_BOOKS)),
    db: AsyncSession = Depends(get_db),
) -> BookReceiptResponse:
    """Update book receipt date and per-edition quantities with historical copy guards (MH12)."""
    return await books_service.update_book_receipt(db, receipt_id, payload)


@book_receipts_router.delete("/{receipt_id}", response_model=MessageResponse)
async def delete_book_receipt(
    receipt_id: int,
    _user: CurrentUser = Depends(require_permissions(FunctionId.RECEIVE_BOOKS)),
    db: AsyncSession = Depends(get_db),
) -> MessageResponse:
    """Cancel a book intake receipt when all generated copies are unused & available (MH12)."""
    message = await books_service.delete_book_receipt(db, receipt_id)
    return MessageResponse(message=message)
