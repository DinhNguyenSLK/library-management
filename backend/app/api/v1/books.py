"""Book Management & Stock Retirement endpoints (YC4, YC5, YC9-Stock, MH09–MH12)."""

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import require_any_permission, require_permissions
from app.core.constants import MAX_PG_INT32, BookCopyStatus, FunctionId
from app.db.session import get_db
from app.schemas.base import CopyIdParam
from app.schemas.books import (
    BookCopyDetailResponse,
    BookCopyListResponse,
    BookCopyRetireResponse,
    BookReceiptCreateRequest,
    BookReceiptResponse,
    BookTitleCreateRequest,
    BookTitleListResponse,
    BookTitleResponse,
)
from app.services import books_service
from app.services.auth_service import CurrentUser

books_router = APIRouter(prefix="/books", tags=["Books"])
book_titles_router = APIRouter(prefix="/book-titles", tags=["Book Titles"])
book_receipts_router = APIRouter(prefix="/book-receipts", tags=["Book Receipts"])


# --- Physical Book Copies (`/api/v1/books/copies`, MH09–MH10, YC5 & YC9-Stock) ---


@books_router.get("/copies", response_model=BookCopyListResponse)
async def list_book_copies(
    copy_id: CopyIdParam | None = Query(default=None, ge=1, le=MAX_PG_INT32),
    title: str | None = Query(default=None, max_length=200),
    genre_id: int | None = Query(default=None, ge=1, le=MAX_PG_INT32),
    author_id: int | None = Query(default=None, ge=1, le=MAX_PG_INT32),
    status_filter: BookCopyStatus | None = Query(default=None, alias="status"),
    _user: CurrentUser = Depends(require_permissions(FunctionId.SEARCH_BOOKS)),
    db: AsyncSession = Depends(get_db),
) -> BookCopyListResponse:
    """Search physical book copies with 5 AND filters for MH09 / Form BM5 (YC5)."""
    return await books_service.search_book_copies(
        db,
        copy_id=copy_id,
        title=title,
        genre_id=genre_id,
        author_id=author_id,
        copy_status=status_filter,
    )


@books_router.get("/copies/{copy_id}", response_model=BookCopyDetailResponse)
async def get_book_copy(
    copy_id: CopyIdParam,
    _user: CurrentUser = Depends(
        require_any_permission(
            FunctionId.SEARCH_BOOKS,
            FunctionId.BORROW_BOOKS,
            FunctionId.HANDLE_LOST_DAMAGED,
        )
    ),
    db: AsyncSession = Depends(get_db),
) -> BookCopyDetailResponse:
    """Fetch complete metadata for a physical copy including intake & last return dates."""
    return await books_service.get_book_copy_detail(db, copy_id)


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


# --- Book Receipts (`/api/v1/book-receipts`, MH12, YC4) ---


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
