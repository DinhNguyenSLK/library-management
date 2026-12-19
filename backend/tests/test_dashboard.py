"""Dashboard summary endpoint tests (`GET /api/v1/dashboard/summary`, MH02)."""

from datetime import timedelta
from decimal import Decimal

from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.constants import BookCopyStatus
from app.core.timezone import get_today
from app.models import (
    BookCopy,
    BookEdition,
    BookReceiptDetail,
    BookReceiptSlip,
    BookTitle,
    BorrowDetail,
    BorrowSlip,
    Genre,
    Reader,
    ReaderType,
    ReturnSlip,
)


async def test_dashboard_summary_requires_auth(client: AsyncClient) -> None:
    """Dashboard summary returns 401 when unauthenticated."""
    res = await client.get("/api/v1/dashboard/summary")
    assert res.status_code == 401


async def test_dashboard_summary_counts_accurate(
    client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    """Verify all 4 MH02 KPI metrics across active, retired, returned, and overdue copies."""
    settings = get_settings()
    login_res = await client.post(
        "/api/v1/auth/login",
        json={
            "username": settings.default_admin_username,
            "password": settings.default_admin_password,
        },
    )
    assert login_res.status_code == 200

    empty_res = await client.get("/api/v1/dashboard/summary")
    assert empty_res.status_code == 200
    assert empty_res.json() == {
        "total_readers": 0,
        "circulating_copies": 0,
        "borrowed_copies": 0,
        "overdue_copies": 0,
    }

    today = get_today()
    reader_type_id = await db_session.scalar(select(ReaderType.id).limit(1))
    genre_id = await db_session.scalar(select(Genre.id).limit(1))
    assert reader_type_id is not None and genre_id is not None

    reader = Reader(
        full_name="Phạm Minh Tuấn",
        reader_type_id=reader_type_id,
        birth_date=today - timedelta(days=365 * 22),
        address="Quận 1, TP.HCM",
        email="tuan@example.com",
        card_created_date=today - timedelta(days=30),
        card_expiry_date=today + timedelta(days=150),
        total_debt=Decimal("0"),
    )
    title = BookTitle(title="Nhập môn Công nghệ Phần mềm", genre_id=genre_id)
    db_session.add_all([reader, title])
    await db_session.flush()

    edition = BookEdition(
        book_title_id=title.id,
        publisher="NXB ĐHQG TP.HCM",
        publish_year=today.year - 1,
        price=Decimal("85000"),
    )
    receipt = BookReceiptSlip(receipt_date=today - timedelta(days=20))
    db_session.add_all([edition, receipt])
    await db_session.flush()

    db_session.add(BookReceiptDetail(receipt_id=receipt.id, edition_id=edition.id, quantity=4))
    await db_session.flush()

    # 4 copies: 1 available, 2 borrowed (1 overdue + 1 due today), 1 retired.
    copy_avail = BookCopy(
        edition_id=edition.id,
        receipt_id=receipt.id,
        status=BookCopyStatus.AVAILABLE.value,
    )
    copy_borrowed_overdue = BookCopy(
        edition_id=edition.id,
        receipt_id=receipt.id,
        status=BookCopyStatus.BORROWED.value,
    )
    copy_borrowed_ontime = BookCopy(
        edition_id=edition.id,
        receipt_id=receipt.id,
        status=BookCopyStatus.BORROWED.value,
    )
    copy_retired = BookCopy(
        edition_id=edition.id,
        receipt_id=receipt.id,
        status=BookCopyStatus.RETIRED.value,
    )
    db_session.add_all([copy_avail, copy_borrowed_overdue, copy_borrowed_ontime, copy_retired])
    await db_session.flush()

    overdue_slip = BorrowSlip(
        reader_id=reader.id,
        borrow_date=today - timedelta(days=10),
        due_date=today - timedelta(days=2),
    )
    ontime_slip = BorrowSlip(
        reader_id=reader.id,
        borrow_date=today - timedelta(days=1),
        due_date=today + timedelta(days=3),
    )
    closed_overdue_slip = BorrowSlip(
        reader_id=reader.id,
        borrow_date=today - timedelta(days=15),
        due_date=today - timedelta(days=11),
    )
    return_slip = ReturnSlip(
        reader_id=reader.id,
        return_date=today - timedelta(days=9),
        applied_fine_rate=Decimal("1000"),
        period_fine_total=Decimal("2000"),
        new_total_debt=Decimal("2000"),
    )
    db_session.add_all([overdue_slip, ontime_slip, closed_overdue_slip, return_slip])
    await db_session.flush()

    db_session.add_all(
        [
            BorrowDetail(
                borrow_slip_id=overdue_slip.id,
                copy_id=copy_borrowed_overdue.id,
                return_slip_id=None,
            ),
            BorrowDetail(
                borrow_slip_id=ontime_slip.id,
                copy_id=copy_borrowed_ontime.id,
                return_slip_id=None,
            ),
            # Already returned historical late loan MUST NOT count as currently overdue.
            BorrowDetail(
                borrow_slip_id=closed_overdue_slip.id,
                copy_id=copy_avail.id,
                return_slip_id=return_slip.id,
                late_fine=Decimal("2000"),
            ),
        ]
    )
    await db_session.commit()

    populated_res = await client.get("/api/v1/dashboard/summary")
    assert populated_res.status_code == 200
    assert populated_res.json() == {
        "total_readers": 1,
        "circulating_copies": 3,
        "borrowed_copies": 2,
        "overdue_copies": 1,
    }
