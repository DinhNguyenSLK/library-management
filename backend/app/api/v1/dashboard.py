"""Dashboard endpoints (`/api/v1/dashboard`, screen MH02)."""

from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user
from app.db.session import get_db
from app.schemas.dashboard import DashboardSummaryResponse
from app.services import dashboard_service
from app.services.auth_service import CurrentUser

router = APIRouter(prefix="/dashboard", tags=["Dashboard"])


@router.get("/summary", response_model=DashboardSummaryResponse)
async def get_dashboard_summary(
    _user: CurrentUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> DashboardSummaryResponse:
    """Return live KPI counts for the MH02 main dashboard."""
    return await dashboard_service.get_dashboard_summary(db)
