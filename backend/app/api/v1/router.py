"""Aggregated `/api/v1` router."""

from fastapi import APIRouter

from app.api.v1 import admin, auth, catalogs, dashboard, readers, settings

api_v1_router = APIRouter(prefix="/api/v1")
api_v1_router.include_router(auth.router)
api_v1_router.include_router(dashboard.router)
api_v1_router.include_router(readers.router)
api_v1_router.include_router(settings.router)
api_v1_router.include_router(catalogs.router)
api_v1_router.include_router(admin.accounts_router)
api_v1_router.include_router(admin.groups_router)
api_v1_router.include_router(admin.functions_router)
