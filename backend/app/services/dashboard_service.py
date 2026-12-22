"""Dashboard KPI summary service (MH02)."""

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.constants import BookCopyStatus
from app.core.timezone import get_today
from app.models import BookCopy, BorrowDetail, BorrowSlip, Reader
from app.schemas.dashboard import DashboardSummaryResponse


async def get_dashboard_summary(db: AsyncSession) -> DashboardSummaryResponse:
    """Compute the four live MH02 KPI metrics in a single atomic SQL snapshot."""
    today = get_today()

    total_readers_subq = select(func.count()).select_from(Reader).scalar_subquery()
    overdue_copies_subq = (
        select(func.count())
        .select_from(BorrowDetail)
        .join(BorrowSlip, BorrowDetail.borrow_slip_id == BorrowSlip.id)
        .where(
            BorrowDetail.return_slip_id.is_(None),
            BorrowSlip.due_date < today,
        )
        .scalar_subquery()
    )

    stmt = select(
        total_readers_subq.label("total_readers"),
        func.count()
        .filter(BookCopy.status != BookCopyStatus.RETIRED.value)
        .label("circulating_copies"),
        func.count()
        .filter(BookCopy.status == BookCopyStatus.BORROWED.value)
        .label("borrowed_copies"),
        overdue_copies_subq.label("overdue_copies"),
    ).select_from(BookCopy)

    row = (await db.execute(stmt)).one()

    return DashboardSummaryResponse(
        total_readers=int(row.total_readers or 0),
        circulating_copies=int(row.circulating_copies or 0),
        borrowed_copies=int(row.borrowed_copies or 0),
        overdue_copies=int(row.overdue_copies or 0),
    )
