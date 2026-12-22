"""Aggregated `/api/v1` router."""

from fastapi import APIRouter

from app.api.v1 import (
    admin,
    auth,
    books,
    catalogs,
    circulation,
    dashboard,
    readers,
    reports,
    settings,
)

api_v1_router = APIRouter(prefix="/api/v1")
api_v1_router.include_router(auth.router)
api_v1_router.include_router(dashboard.router)
api_v1_router.include_router(readers.router)
api_v1_router.include_router(circulation.reader_context_router)
api_v1_router.include_router(books.books_router)
api_v1_router.include_router(books.book_titles_router)
api_v1_router.include_router(books.book_receipts_router)
api_v1_router.include_router(circulation.borrows_router)
api_v1_router.include_router(circulation.returns_router)
api_v1_router.include_router(circulation.loss_records_router)
api_v1_router.include_router(circulation.fines_router)
api_v1_router.include_router(reports.router)
api_v1_router.include_router(settings.router)
api_v1_router.include_router(catalogs.router)
api_v1_router.include_router(admin.accounts_router)
api_v1_router.include_router(admin.groups_router)
api_v1_router.include_router(admin.functions_router)
