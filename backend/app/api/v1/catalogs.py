"""Master catalog endpoints (`/api/v1/catalogs`, MH20–MH28, YC11)."""

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user, require_any_permission, require_permissions
from app.core.constants import FunctionId
from app.db.session import get_db
from app.schemas.auth import MessageResponse
from app.schemas.catalogs import (
    CatalogItemDetailResponse,
    CatalogItemResponse,
    CatalogListResponse,
    CatalogNameRequest,
)
from app.services import catalogs_service
from app.services.auth_service import CurrentUser
from app.services.catalogs_service import AUTHOR_SPEC, GENRE_SPEC, READER_TYPE_SPEC

router = APIRouter(prefix="/catalogs", tags=["Catalogs"])


# --- Reader Types (`LOAIDOCGIA`, MH20–MH22) ---


@router.get("/reader-types", response_model=CatalogListResponse)
async def list_reader_types(
    _user: CurrentUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> CatalogListResponse:
    """List all reader types for dropdowns and MH20 (any logged-in user)."""
    items = await catalogs_service.list_catalog_items(db, READER_TYPE_SPEC)
    return CatalogListResponse(items=items)


@router.get("/reader-types/{item_id}", response_model=CatalogItemDetailResponse)
async def get_reader_type(
    item_id: int,
    _user: CurrentUser = Depends(require_permissions(FunctionId.CHANGE_REGULATIONS)),
    db: AsyncSession = Depends(get_db),
) -> CatalogItemDetailResponse:
    """Retrieve reader type details and referencing `docgia` count (MH21/MH22)."""
    return await catalogs_service.get_catalog_item_detail(db, READER_TYPE_SPEC, item_id)


@router.post(
    "/reader-types",
    response_model=CatalogItemResponse,
    status_code=status.HTTP_201_CREATED,
)
async def create_reader_type(
    payload: CatalogNameRequest,
    _user: CurrentUser = Depends(require_permissions(FunctionId.CHANGE_REGULATIONS)),
    db: AsyncSession = Depends(get_db),
) -> CatalogItemResponse:
    """Add a new reader type to `loaidocgia` (MH20)."""
    return await catalogs_service.create_catalog_item(db, READER_TYPE_SPEC, payload.name)


@router.put("/reader-types/{item_id}", response_model=CatalogItemResponse)
async def update_reader_type(
    item_id: int,
    payload: CatalogNameRequest,
    _user: CurrentUser = Depends(require_permissions(FunctionId.CHANGE_REGULATIONS)),
    db: AsyncSession = Depends(get_db),
) -> CatalogItemResponse:
    """Rename a reader type in `loaidocgia` (MH21)."""
    return await catalogs_service.update_catalog_item(db, READER_TYPE_SPEC, item_id, payload.name)


@router.delete("/reader-types/{item_id}", response_model=MessageResponse)
async def delete_reader_type(
    item_id: int,
    _user: CurrentUser = Depends(require_permissions(FunctionId.CHANGE_REGULATIONS)),
    db: AsyncSession = Depends(get_db),
) -> MessageResponse:
    """Hard-delete an unreferenced reader type (MH22, `ON DELETE RESTRICT`)."""
    message = await catalogs_service.delete_catalog_item(db, READER_TYPE_SPEC, item_id)
    return MessageResponse(message=message)


# --- Genres (`THELOAI`, MH23–MH25) ---


@router.get("/genres", response_model=CatalogListResponse)
async def list_genres(
    _user: CurrentUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> CatalogListResponse:
    """List all book genres for dropdowns and MH23 (any logged-in user)."""
    items = await catalogs_service.list_catalog_items(db, GENRE_SPEC)
    return CatalogListResponse(items=items)


@router.get("/genres/{item_id}", response_model=CatalogItemDetailResponse)
async def get_genre(
    item_id: int,
    _user: CurrentUser = Depends(require_permissions(FunctionId.CHANGE_REGULATIONS)),
    db: AsyncSession = Depends(get_db),
) -> CatalogItemDetailResponse:
    """Retrieve genre details and referencing `dausach` count (MH24/MH25)."""
    return await catalogs_service.get_catalog_item_detail(db, GENRE_SPEC, item_id)


@router.post(
    "/genres",
    response_model=CatalogItemResponse,
    status_code=status.HTTP_201_CREATED,
)
async def create_genre(
    payload: CatalogNameRequest,
    _user: CurrentUser = Depends(require_permissions(FunctionId.CHANGE_REGULATIONS)),
    db: AsyncSession = Depends(get_db),
) -> CatalogItemResponse:
    """Add a new book genre to `theloai` (MH23)."""
    return await catalogs_service.create_catalog_item(db, GENRE_SPEC, payload.name)


@router.put("/genres/{item_id}", response_model=CatalogItemResponse)
async def update_genre(
    item_id: int,
    payload: CatalogNameRequest,
    _user: CurrentUser = Depends(require_permissions(FunctionId.CHANGE_REGULATIONS)),
    db: AsyncSession = Depends(get_db),
) -> CatalogItemResponse:
    """Rename a book genre in `theloai` (MH24)."""
    return await catalogs_service.update_catalog_item(db, GENRE_SPEC, item_id, payload.name)


@router.delete("/genres/{item_id}", response_model=MessageResponse)
async def delete_genre(
    item_id: int,
    _user: CurrentUser = Depends(require_permissions(FunctionId.CHANGE_REGULATIONS)),
    db: AsyncSession = Depends(get_db),
) -> MessageResponse:
    """Hard-delete an unreferenced book genre (MH25, `ON DELETE RESTRICT`)."""
    message = await catalogs_service.delete_catalog_item(db, GENRE_SPEC, item_id)
    return MessageResponse(message=message)


# --- Authors (`TACGIA`, MH26–MH28) ---


@router.get("/authors", response_model=CatalogListResponse)
async def list_authors(
    q: str | None = Query(default=None, max_length=100),
    _user: CurrentUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> CatalogListResponse:
    """List authors with optional case-insensitive substring search (any logged-in user)."""
    items = await catalogs_service.list_catalog_items(db, AUTHOR_SPEC, q=q)
    return CatalogListResponse(items=items)


@router.get("/authors/{item_id}", response_model=CatalogItemDetailResponse)
async def get_author(
    item_id: int,
    _user: CurrentUser = Depends(require_permissions(FunctionId.CHANGE_REGULATIONS)),
    db: AsyncSession = Depends(get_db),
) -> CatalogItemDetailResponse:
    """Retrieve author details and referencing `cttacgia` count (MH27/MH28)."""
    return await catalogs_service.get_catalog_item_detail(db, AUTHOR_SPEC, item_id)


@router.post(
    "/authors",
    response_model=CatalogItemResponse,
    status_code=status.HTTP_201_CREATED,
)
async def create_author(
    payload: CatalogNameRequest,
    _user: CurrentUser = Depends(
        require_any_permission(FunctionId.CHANGE_REGULATIONS, FunctionId.RECEIVE_BOOKS)
    ),
    db: AsyncSession = Depends(get_db),
) -> CatalogItemResponse:
    """Add a new author to `tacgia` (MH26 for Admin `YC11`, or quick-add in MH11 for `YC4`)."""
    return await catalogs_service.create_catalog_item(db, AUTHOR_SPEC, payload.name)


@router.put("/authors/{item_id}", response_model=CatalogItemResponse)
async def update_author(
    item_id: int,
    payload: CatalogNameRequest,
    _user: CurrentUser = Depends(require_permissions(FunctionId.CHANGE_REGULATIONS)),
    db: AsyncSession = Depends(get_db),
) -> CatalogItemResponse:
    """Rename an author in `tacgia` (MH27)."""
    return await catalogs_service.update_catalog_item(db, AUTHOR_SPEC, item_id, payload.name)


@router.delete("/authors/{item_id}", response_model=MessageResponse)
async def delete_author(
    item_id: int,
    _user: CurrentUser = Depends(require_permissions(FunctionId.CHANGE_REGULATIONS)),
    db: AsyncSession = Depends(get_db),
) -> MessageResponse:
    """Hard-delete an unreferenced author (MH28, `ON DELETE RESTRICT`)."""
    message = await catalogs_service.delete_catalog_item(db, AUTHOR_SPEC, item_id)
    return MessageResponse(message=message)
