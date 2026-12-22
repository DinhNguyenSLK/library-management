"""Pydantic DTOs for master catalogs (`LOAIDOCGIA`, `THELOAI`, `TACGIA`, MH20–MH28)."""

from pydantic import BaseModel

from app.schemas.base import NfcCollapsibleText


class CatalogItemResponse(BaseModel):
    """Summary representation of a master catalog entry."""

    id: int
    name: str


class CatalogListResponse(BaseModel):
    """List envelope for master catalog collections."""

    items: list[CatalogItemResponse]


class CatalogItemDetailResponse(BaseModel):
    """Detail representation including FK reference count for Edit/Delete screens."""

    id: int
    name: str
    reference_count: int


class CatalogNameRequest(BaseModel):
    """Create/Update payload for Reader Types, Genres, and Authors."""

    name: NfcCollapsibleText
