"""Dashboard KPI summary service (MH02)."""

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.constants import BookCopyStatus
from app.core.timezone import get_today
from app.models import BookCopy, BorrowDetail, BorrowSlip, Reader
from app.schemas.dashboard import DashboardSummaryResponse


async def get_dashboard_summary(db: AsyncSession) -> DashboardSummaryResponse:
    """Compute the four live MH02 KPI metrics from PostgreSQL."""
    today = get_today()

    total_readers = await db.scalar(select(func.count()).select_from(Reader)) or 0
    circulating_copies = (
        await db.scalar(
            select(func.count())
            .select_from(BookCopy)
            .where(BookCopy.status != BookCopyStatus.RETIRED.value)
        )
        or 0
    )
    borrowed_copies = (
        await db.scalar(
            select(func.count())
            .select_from(BookCopy)
            .where(BookCopy.status == BookCopyStatus.BORROWED.value)
        )
        or 0
    )
    overdue_copies = (
        await db.scalar(
            select(func.count())
            .select_from(BorrowDetail)
            .join(BorrowSlip, BorrowDetail.borrow_slip_id == BorrowSlip.id)
            .where(
                BorrowDetail.return_slip_id.is_(None),
                BorrowSlip.due_date < today,
            )
        )
        or 0
    )

    return DashboardSummaryResponse(
        total_readers=int(total_readers),
        circulating_copies=int(circulating_copies),
        borrowed_copies=int(borrowed_copies),
        overdue_copies=int(overdue_copies),
    )
