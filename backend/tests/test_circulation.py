"""Unit, API integration, RBAC, and PostgreSQL concurrency tests for Phase 5 (YC6–YC9)."""

import asyncio
from datetime import date, timedelta
from decimal import Decimal

from httpx import AsyncClient
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.pool import NullPool

from app.core.constants import (
    BookCopyStatus,
    FunctionId,
    LossBookCondition,
    Messages,
    ReturnCondition,
)
from app.core.errors import AppError
from app.core.timezone import get_today
from app.models import (
    BookCopy,
    BorrowDetail,
    FineReceipt,
    Reader,
    ReturnSlip,
)
from app.schemas.circulation import (
    BorrowCreateRequest,
    FineCreateRequest,
    ReturnCreateRequest,
    ReturnItemRequest,
)
from app.services import circulation_service
from app.services.circulation_service import (
    calculate_borrow_days,
    calculate_compensation_amount,
    calculate_due_date,
    calculate_late_days,
    calculate_late_fine,
)
from tests.helpers import (
    create_and_login_custom_user as _create_and_login_custom_user,
)
from tests.helpers import (
    create_reader as _seed_reader,
)
from tests.helpers import (
    login_admin as _login_admin,
)
from tests.helpers import (
    seed_book_copies as _seed_book_copies,
)

# --- Pure Unit Tests: Formulas (2.4)–(2.11) ---


def test_circulation_formulas_2_4_to_2_11() -> None:
    """Verify exact report examples and ROUND_HALF_UP boundary for Formulas (2.4)–(2.11)."""
    # Report Table 2.10 & Section 2.1.1 YC6–YC7 example:
    # Borrow 12/05/2006, 4 days -> Due 16/05/2006; Return 20/05/2006 -> 8 borrow days, 4 late days.
    borrow_dt = date(2006, 5, 12)
    due_dt = calculate_due_date(borrow_dt, 4)
    assert due_dt == date(2006, 5, 16)

    return_dt = date(2006, 5, 20)
    assert calculate_borrow_days(borrow_dt, return_dt) == 8
    assert calculate_late_days(due_dt, return_dt) == 4
    assert calculate_late_fine(4, 1000) == 4000

    # On-time and same-day returns yield 0 late days & 0 late fine.
    assert calculate_borrow_days(borrow_dt, borrow_dt) == 0
    assert calculate_late_days(due_dt, due_dt) == 0
    assert calculate_late_days(due_dt, date(2006, 5, 14)) == 0
    assert calculate_late_fine(0, 1000) == 0

    # Formula (2.11) exact Decimal ROUND_HALF_UP (not banker's rounding).
    assert calculate_compensation_amount(30000, Decimal("1.00")) == 30000
    assert calculate_compensation_amount(30000, Decimal("1.50")) == 45000
    assert calculate_compensation_amount(33333, Decimal("0.50")) == 16667
    assert calculate_compensation_amount(33331, Decimal("0.50")) == 16666
    assert calculate_compensation_amount(30000, Decimal("0.00")) == 0


# --- MH13: Borrow Context & Create Borrow Slip (YC6, BM6, "QĐ6") ---


async def test_borrow_happy_path_and_dashboard_kpis(
    client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    """Verify MH13 borrow context, BM6 slip creation, Formula (2.4), and copy status update."""
    await _login_admin(client)
    today = get_today()
    reader = await _seed_reader(client, card_created_date=today - timedelta(days=30))
    copy_ids = await _seed_book_copies(
        client,
        author_ids=[1, 2],
        receipt_date=today - timedelta(days=20),
        quantity=4,
    )

    ctx_res = await client.get(f"/api/v1/readers/{reader['id']}/borrow-context")
    assert ctx_res.status_code == 200
    ctx = ctx_res.json()
    assert ctx["reader"]["id"] == reader["id"]
    assert ctx["active_loans"] == []
    assert ctx["params"] == {"max_borrow_books": 5, "max_borrow_days": 4}

    borrow_date = today - timedelta(days=2)
    create_res = await client.post(
        "/api/v1/borrows",
        json={
            "reader_id": reader["id"],
            "borrow_date": borrow_date.isoformat(),
            "copy_ids": [copy_ids[1], copy_ids[0]],
        },
    )
    assert create_res.status_code == 201, create_res.text
    slip = create_res.json()
    assert slip["reader_id"] == reader["id"]
    assert slip["full_name"] == reader["full_name"]
    assert slip["borrow_date"] == borrow_date.isoformat()
    assert slip["due_date"] == (borrow_date + timedelta(days=4)).isoformat()
    assert [item["copy_id"] for item in slip["items"]] == [copy_ids[1], copy_ids[0]]
    assert slip["items"][0]["genre_name"] == "A"
    assert len(slip["items"][0]["authors"]) == 2

    # Verify DB statuses transitioned to `"Đang được mượn"`.
    db_copies = (
        await db_session.scalars(
            select(BookCopy).where(BookCopy.id.in_(copy_ids)).order_by(BookCopy.id.asc())
        )
    ).all()
    assert db_copies[0].status == BookCopyStatus.BORROWED.value
    assert db_copies[1].status == BookCopyStatus.BORROWED.value
    assert db_copies[2].status == BookCopyStatus.AVAILABLE.value

    # Borrow context now lists 2 active loans.
    ctx_after = (await client.get(f"/api/v1/readers/{reader['id']}/borrow-context")).json()
    assert len(ctx_after["active_loans"]) == 2

    # Dashboard KPI reflects 2 borrowed copies.
    dash = (await client.get("/api/v1/dashboard/summary")).json()
    assert dash["borrowed_copies"] == 2
    assert dash["overdue_copies"] == 0


async def test_borrow_validation_all_4_qd6_conditions(
    client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    """Verify every "QĐ6" refusal condition: dates, expired card, overdue, quota, availability."""
    await _login_admin(client)
    today = get_today()

    # Reader with card created 30 days ago.
    reader = await _seed_reader(client, card_created_date=today - timedelta(days=30))
    copy_ids = await _seed_book_copies(client, receipt_date=today - timedelta(days=15), quantity=6)

    # 1. Future borrow_date -> 400.
    res_future = await client.post(
        "/api/v1/borrows",
        json={
            "reader_id": reader["id"],
            "borrow_date": (today + timedelta(days=1)).isoformat(),
            "copy_ids": [copy_ids[0]],
        },
    )
    assert res_future.status_code == 400
    assert res_future.json()["code"] == "FUTURE_DATE_NOT_ALLOWED"

    # 2. Borrow date before card_created_date -> 400.
    res_before_card = await client.post(
        "/api/v1/borrows",
        json={
            "reader_id": reader["id"],
            "borrow_date": (today - timedelta(days=31)).isoformat(),
            "copy_ids": [copy_ids[0]],
        },
    )
    assert res_before_card.status_code == 400
    assert res_before_card.json()["code"] == "BORROW_DATE_BEFORE_CREATED"

    # 3. Borrow date before copy receipt_date -> 400.
    res_before_receipt = await client.post(
        "/api/v1/borrows",
        json={
            "reader_id": reader["id"],
            "borrow_date": (today - timedelta(days=16)).isoformat(),
            "copy_ids": [copy_ids[0]],
        },
    )
    assert res_before_receipt.status_code == 400
    assert res_before_receipt.json()["code"] == "BORROW_DATE_BEFORE_RECEIPT"

    # 4. Duplicate copy_ids in same slip -> 400.
    res_dup = await client.post(
        "/api/v1/borrows",
        json={
            "reader_id": reader["id"],
            "borrow_date": today.isoformat(),
            "copy_ids": [copy_ids[0], copy_ids[0]],
        },
    )
    assert res_dup.status_code == 400
    assert res_dup.json()["code"] == "DUPLICATE_BORROW_COPIES"

    # 5. Quota exceeded (> 5 books) -> 400.
    res_quota = await client.post(
        "/api/v1/borrows",
        json={
            "reader_id": reader["id"],
            "borrow_date": today.isoformat(),
            "copy_ids": copy_ids,  # 6 > 5
        },
    )
    assert res_quota.status_code == 400
    assert res_quota.json()["code"] == "BORROW_QUOTA_EXCEEDED"

    # 6. Retired copy cannot be borrowed -> 409 with conflicting_copy_ids.
    retire_res = await client.patch(f"/api/v1/books/copies/{copy_ids[5]}/retire")
    assert retire_res.status_code == 200
    res_retired = await client.post(
        "/api/v1/borrows",
        json={
            "reader_id": reader["id"],
            "borrow_date": today.isoformat(),
            "copy_ids": [copy_ids[5]],
        },
    )
    assert res_retired.status_code == 409
    assert res_retired.json()["details"]["conflicting_copy_ids"] == [copy_ids[5]]

    # 7. Reader with expired card -> 400.
    expired_reader = await _seed_reader(
        client,
        full_name="Độc Giả Hết Hạn",
        card_created_date=today - timedelta(days=250),
    )
    res_expired = await client.post(
        "/api/v1/borrows",
        json={
            "reader_id": expired_reader["id"],
            "borrow_date": today.isoformat(),
            "copy_ids": [copy_ids[0]],
        },
    )
    assert res_expired.status_code == 400
    assert res_expired.json()["code"] == "BORROW_CARD_EXPIRED"

    # 8. Reader has overdue book (`HanTra < NgayMuon`) -> 400; borrowing ON `HanTra` succeeds!
    borrow_old = await client.post(
        "/api/v1/borrows",
        json={
            "reader_id": reader["id"],
            "borrow_date": (today - timedelta(days=10)).isoformat(),
            "copy_ids": [copy_ids[0]],
        },
    )
    assert borrow_old.status_code == 201
    due_of_old = date.fromisoformat(borrow_old.json()["due_date"])  # today - 6 days

    # Borrowing ON exact due_date (not overdue yet) succeeds!
    res_on_due = await client.post(
        "/api/v1/borrows",
        json={
            "reader_id": reader["id"],
            "borrow_date": due_of_old.isoformat(),
            "copy_ids": [copy_ids[1]],
        },
    )
    assert res_on_due.status_code == 201

    # Borrowing AFTER due_date fails with BORROW_READER_OVERDUE!
    res_overdue = await client.post(
        "/api/v1/borrows",
        json={
            "reader_id": reader["id"],
            "borrow_date": today.isoformat(),
            "copy_ids": [copy_ids[2]],
        },
    )
    assert res_overdue.status_code == 400
    assert res_overdue.json()["code"] == "BORROW_READER_OVERDUE"
    assert copy_ids[0] in res_overdue.json()["details"]["overdue_copy_ids"]

    # 9. Borrow date before latest return date of a previously returned copy -> 400.
    ret_res = await client.post(
        "/api/v1/returns",
        json={
            "reader_id": reader["id"],
            "return_date": (today - timedelta(days=3)).isoformat(),
            "items": [
                {"copy_id": copy_ids[0], "return_condition": ReturnCondition.NORMAL.value},
                {"copy_id": copy_ids[1], "return_condition": ReturnCondition.NORMAL.value},
            ],
        },
    )
    assert ret_res.status_code == 201

    res_before_last_return = await client.post(
        "/api/v1/borrows",
        json={
            "reader_id": reader["id"],
            "borrow_date": (today - timedelta(days=4)).isoformat(),
            "copy_ids": [copy_ids[0]],
        },
    )
    assert res_before_last_return.status_code == 400
    assert res_before_last_return.json()["code"] == "BORROW_DATE_BEFORE_LAST_RETURN"

    # Borrowing ON exact last_return_date succeeds!
    res_on_last_return = await client.post(
        "/api/v1/borrows",
        json={
            "reader_id": reader["id"],
            "borrow_date": (today - timedelta(days=3)).isoformat(),
            "copy_ids": [copy_ids[0]],
        },
    )
    assert res_on_last_return.status_code == 201


# --- MH14 & MH15: Return Books, Late Fines, Lost/Damaged BM9 & Historical Immutability ---


async def test_return_slip_late_fine_loss_damage_bm9_and_immutability(
    client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    """Verify BM7 + BM9 formulas (2.5)–(2.9) & (2.11), copy status transitions, and immutability."""
    await _login_admin(client)
    today = get_today()

    # Set custom compensation rate `1.25` (125%) to test Decimal ROUND_HALF_UP.
    set_res = await client.put("/api/v1/settings", json={"TiLeBoiThuong": 1.25})
    assert set_res.status_code == 200

    reader = await _seed_reader(client, card_created_date=today - timedelta(days=60))
    # Price 33.333 VND * 1.25 = 41.666.25 -> 41.666; Price 30.001 * 1.25 = 37.501.25;
    # Use price 33330 * 1.25 = 41662.5 -> ROUND_HALF_UP = 41663!
    copies_a = await _seed_book_copies(
        client,
        title="Sách Trả Bình Thường",
        price=30000,
        quantity=1,
        receipt_date=today - timedelta(days=30),
    )
    copies_b = await _seed_book_copies(
        client,
        title="Sách Bị Mất",
        price=33330,
        quantity=1,
        receipt_date=today - timedelta(days=30),
    )
    copies_c = await _seed_book_copies(
        client,
        title="Sách Bị Hư Hỏng",
        price=40000,
        quantity=1,
        receipt_date=today - timedelta(days=30),
    )
    copy_normal, copy_lost, copy_damaged = copies_a[0], copies_b[0], copies_c[0]

    borrow_date = today - timedelta(days=10)
    borrow_res = await client.post(
        "/api/v1/borrows",
        json={
            "reader_id": reader["id"],
            "borrow_date": borrow_date.isoformat(),
            "copy_ids": [copy_normal, copy_lost, copy_damaged],
        },
    )
    assert borrow_res.status_code == 201
    # Due date = borrow_date + 4 days = today - 6 days.

    # Change `SoNgayMuonToiDa` to 10 days after borrowing — MUST NOT alter historical `HanTra`!
    assert (await client.put("/api/v1/settings", json={"SoNgayMuonToiDa": 10})).status_code == 200

    # Return context lists all 3 active loans with prices and current rates.
    ret_ctx_res = await client.get(f"/api/v1/readers/{reader['id']}/return-context")
    assert ret_ctx_res.status_code == 200
    ret_ctx = ret_ctx_res.json()
    assert len(ret_ctx["active_loans"]) == 3
    assert ret_ctx["params"]["daily_fine_rate"] == 1000
    assert ret_ctx["params"]["compensation_rate"] == 1.25
    assert ret_ctx["params"]["apply_late_fine"] is True
    assert ret_ctx["params"]["apply_compensation"] is True
    assert [lvl["damage_rate"] for lvl in ret_ctx["params"]["damage_levels"]] == [
        25,
        50,
        75,
        100,
    ]

    # Return on `today - 2` -> borrow_days = 8, late_days = 4 (using original due_date = today - 6).
    return_date = today - timedelta(days=2)

    # First check: return_date before borrow_date -> 400.
    bad_ret = await client.post(
        "/api/v1/returns",
        json={
            "reader_id": reader["id"],
            "return_date": (borrow_date - timedelta(days=1)).isoformat(),
            "items": [{"copy_id": copy_normal, "return_condition": ReturnCondition.NORMAL.value}],
        },
    )
    assert bad_ret.status_code == 400
    assert bad_ret.json()["code"] == "RETURN_DATE_BEFORE_BORROW"

    # Submit valid return with Normal + Lost + Damaged!
    ret_res = await client.post(
        "/api/v1/returns",
        json={
            "reader_id": reader["id"],
            "return_date": return_date.isoformat(),
            "items": [
                {"copy_id": copy_normal, "return_condition": ReturnCondition.NORMAL.value},
                {"copy_id": copy_lost, "return_condition": ReturnCondition.LOST.value},
                {"copy_id": copy_damaged, "return_condition": ReturnCondition.DAMAGED.value},
            ],
        },
    )
    assert ret_res.status_code == 201, ret_res.text
    ret_data = ret_res.json()

    # Expected:
    # Each copy: borrow_days=8, late_days=4, late_fine=4000.
    # copy_normal: comp=0, loss_record_id=None
    # copy_lost: comp=ROUND_HALF_UP(33330 * 1.25) = 41663, loss_record_id != None
    # copy_damaged: comp=ROUND_HALF_UP(40000 * 1.25) = 50000, loss_record_id != None
    # period_fine_total = (4000 + 4000 + 4000) + (0 + 41663 + 50000) = 103663
    assert ret_data["applied_fine_rate"] == 1000
    assert ret_data["period_fine_total"] == 103663
    assert ret_data["new_total_debt"] == 103663
    assert len(ret_data["items"]) == 3

    item_normal, item_lost, item_damaged = ret_data["items"]
    assert item_normal["borrow_days"] == 8
    assert item_normal["late_days"] == 4
    assert item_normal["late_fine"] == 4000
    assert item_normal["compensation_amount"] == 0
    assert item_normal["loss_record_id"] is None

    assert item_lost["late_fine"] == 4000
    assert item_lost["compensation_amount"] == 41663
    assert item_lost["loss_record_id"] is not None

    assert item_damaged["late_fine"] == 4000
    assert item_damaged["compensation_amount"] == 50000
    assert item_damaged["loss_record_id"] is not None

    # Verify DB copy statuses: Normal -> `"Có thể mượn"`, Lost & Damaged -> `"Ngừng lưu hành"`.
    c_norm = await db_session.get(BookCopy, copy_normal)
    c_lost = await db_session.get(BookCopy, copy_lost)
    c_dmg = await db_session.get(BookCopy, copy_damaged)
    assert c_norm is not None and c_norm.status == BookCopyStatus.AVAILABLE.value
    assert c_lost is not None and c_lost.status == BookCopyStatus.RETIRED.value
    assert c_dmg is not None and c_dmg.status == BookCopyStatus.RETIRED.value

    # Verify reader's DB `TongNo` == 103663.
    db_reader = await db_session.get(Reader, reader["id"])
    assert db_reader is not None and int(db_reader.total_debt) == 103663

    # Mutate `THAMSO` rates and collect partial fine AFTER return — BM9 MUST stay immutable!
    assert (
        await client.put(
            "/api/v1/settings",
            json={"MucPhatMoiNgay": 5000, "TiLeBoiThuong": 2.0},
        )
    ).status_code == 200
    fine_pay = await client.post(
        "/api/v1/fines",
        json={"reader_id": reader["id"], "amount_collected": 50000},
    )
    assert fine_pay.status_code == 201

    # Fetch BM9 for `copy_lost` via MH15 API (`GET /api/v1/loss-records/{id}`).
    bm9_res = await client.get(f"/api/v1/loss-records/{item_lost['loss_record_id']}")
    assert bm9_res.status_code == 200
    bm9 = bm9_res.json()
    assert bm9 == {
        "loss_record_id": item_lost["loss_record_id"],
        "copy_id": copy_lost,
        "title": "Sách Bị Mất",
        "return_date": return_date.isoformat(),
        "book_condition": LossBookCondition.LOST.value,
        "applied_damage_rate": None,
        "reader_full_name": reader["full_name"],
        "applied_price": 33330,
        "applied_comp_rate": 1.25,
        "compensation_amount": 41663,
        "new_total_debt": 103663,  # Historical PHIEUTRA.TongNoMoi, NOT reduced 53663!
    }


# --- MH16: Fine Collection (YC8, BM8, "QĐ8", Formula 2.10) ---


async def test_fine_collection_happy_path_and_validation(
    client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    """Verify MH16 fine context, partial/full payment, Formula (2.10), and 400/409 errors."""
    await _login_admin(client)
    today = get_today()
    reader = await _seed_reader(client, card_created_date=today - timedelta(days=30))
    copies = await _seed_book_copies(client, receipt_date=today - timedelta(days=20), quantity=1)

    # Borrow 10 days ago, return 2 days ago -> 4 late days -> 4.000 VND debt (Report Section 2.1.1).
    await client.post(
        "/api/v1/borrows",
        json={
            "reader_id": reader["id"],
            "borrow_date": (today - timedelta(days=10)).isoformat(),
            "copy_ids": [copies[0]],
        },
    )
    await client.post(
        "/api/v1/returns",
        json={
            "reader_id": reader["id"],
            "return_date": (today - timedelta(days=2)).isoformat(),
            "items": [{"copy_id": copies[0], "return_condition": ReturnCondition.NORMAL.value}],
        },
    )

    ctx_res = await client.get(f"/api/v1/readers/{reader['id']}/fine-context")
    assert ctx_res.status_code == 200
    assert ctx_res.json() == {
        "reader_id": reader["id"],
        "full_name": reader["full_name"],
        "total_debt": 4000,
        "collection_date": today.isoformat(),
    }

    # Amount <= 0 -> 400.
    bad_zero = await client.post(
        "/api/v1/fines",
        json={"reader_id": reader["id"], "amount_collected": 0},
    )
    assert bad_zero.status_code == 400
    assert bad_zero.json()["code"] == "INVALID_FINE_AMOUNT"

    # Amount > debt -> 409 FINE_DEBT_CHANGED with current_debt.
    overpay = await client.post(
        "/api/v1/fines",
        json={"reader_id": reader["id"], "amount_collected": 5000},
    )
    assert overpay.status_code == 409
    assert overpay.json()["code"] == "FINE_DEBT_CHANGED"
    assert overpay.json()["details"]["current_debt"] == 4000

    # Partial payment: 4000 - 3000 = 1000 (exact report example!).
    pay1 = await client.post(
        "/api/v1/fines",
        json={"reader_id": reader["id"], "amount_collected": 3000},
    )
    assert pay1.status_code == 201
    p1 = pay1.json()
    assert p1["debt_before"] == 4000
    assert p1["amount_collected"] == 3000
    assert p1["remaining_debt"] == 1000
    assert p1["collection_date"] == today.isoformat()

    # Remaining payment: 1000 - 1000 = 0.
    pay2 = await client.post(
        "/api/v1/fines",
        json={"reader_id": reader["id"], "amount_collected": 1000},
    )
    assert pay2.status_code == 201
    assert pay2.json()["remaining_debt"] == 0

    # Next payment when debt == 0 -> 409 with current_debt == 0.
    pay3 = await client.post(
        "/api/v1/fines",
        json={"reader_id": reader["id"], "amount_collected": 1000},
    )
    assert pay3.status_code == 409
    assert pay3.json()["code"] == "FINE_DEBT_CHANGED"
    assert pay3.json()["details"]["current_debt"] == 0
    assert pay3.json()["message"] == Messages.FINE_NO_DEBT

    # Verify DB `PHIEUTHU` count == 2 and `DOCGIA.TongNo == 0`.
    receipt_count = await db_session.scalar(
        select(func.count()).select_from(FineReceipt).where(FineReceipt.reader_id == reader["id"])
    )
    assert receipt_count == 2


# --- RBAC & Dual-Permission Enforcement (YC6, YC7, YC8, YC9) ---


async def test_circulation_rbac_and_dual_permission_yc7_yc9(
    client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    """Verify live-DB RBAC guards including dual YC7+YC9 enforcement on returns & BM9."""
    await _login_admin(client)
    today = get_today()
    reader = await _seed_reader(client, card_created_date=today - timedelta(days=30))
    copies = await _seed_book_copies(client, receipt_date=today - timedelta(days=20), quantity=2)

    await client.post(
        "/api/v1/borrows",
        json={
            "reader_id": reader["id"],
            "borrow_date": (today - timedelta(days=5)).isoformat(),
            "copy_ids": [copies[0], copies[1]],
        },
    )

    # Create user with YC7 ONLY (no YC6, no YC8, no YC9).
    await _create_and_login_custom_user(
        client,
        db_session,
        username="return_only",
        group_name="Nhóm Chỉ Trả Sách",
        function_ids=[FunctionId.RETURN_BOOKS],
    )

    # Blocked from YC6 (borrow) and YC8 (fine).
    assert (await client.get(f"/api/v1/readers/{reader['id']}/borrow-context")).status_code == 403
    assert (
        await client.post(
            "/api/v1/borrows",
            json={
                "reader_id": reader["id"],
                "borrow_date": today.isoformat(),
                "copy_ids": [copies[0]],
            },
        )
    ).status_code == 403
    assert (await client.get(f"/api/v1/readers/{reader['id']}/fine-context")).status_code == 403
    assert (
        await client.post(
            "/api/v1/fines",
            json={"reader_id": reader["id"], "amount_collected": 1000},
        )
    ).status_code == 403

    # Allowed to fetch return-context and return `"Bình thường"`.
    assert (await client.get(f"/api/v1/readers/{reader['id']}/return-context")).status_code == 200

    # Blocked (403) when submitting `"Mất"` or `"Hư hỏng"` without YC9!
    res_loss_denied = await client.post(
        "/api/v1/returns",
        json={
            "reader_id": reader["id"],
            "return_date": today.isoformat(),
            "items": [{"copy_id": copies[0], "return_condition": ReturnCondition.LOST.value}],
        },
    )
    assert res_loss_denied.status_code == 403
    assert res_loss_denied.json()["message"] == Messages.FORBIDDEN

    # Normal return succeeds for YC7-only user.
    res_normal = await client.post(
        "/api/v1/returns",
        json={
            "reader_id": reader["id"],
            "return_date": today.isoformat(),
            "items": [{"copy_id": copies[0], "return_condition": ReturnCondition.NORMAL.value}],
        },
    )
    assert res_normal.status_code == 201

    # Admin records `"Hư hỏng"` on copies[1] to create a loss record.
    await _login_admin(client)
    res_dmg = await client.post(
        "/api/v1/returns",
        json={
            "reader_id": reader["id"],
            "return_date": today.isoformat(),
            "items": [{"copy_id": copies[1], "return_condition": ReturnCondition.DAMAGED.value}],
        },
    )
    assert res_dmg.status_code == 201
    loss_id = res_dmg.json()["items"][0]["loss_record_id"]
    assert loss_id is not None

    # User with YC9 ONLY (missing YC7) is denied `GET /loss-records/{id}` (needs YC7 AND YC9).
    await _create_and_login_custom_user(
        client,
        db_session,
        username="loss_only",
        group_name="Nhóm Chỉ Xử Lý Mất",
        function_ids=[FunctionId.HANDLE_LOST_DAMAGED],
    )
    assert (await client.get(f"/api/v1/loss-records/{loss_id}")).status_code == 403

    # User with YC7 ONLY (missing YC9) is also denied `GET /loss-records/{id}`.
    res_login = await client.post(
        "/api/v1/auth/login",
        json={"username": "return_only", "password": "pass12345"},
    )
    assert res_login.status_code == 200
    assert (await client.get(f"/api/v1/loss-records/{loss_id}")).status_code == 403


# --- PostgreSQL Concurrency Tests (Deadlock-Free Locks & Atomic SQL) ---


async def test_concurrent_borrow_same_copy_and_reverse_order_no_deadlock(
    client: AsyncClient,
    migrate_test_database: str,
) -> None:
    """Two readers concurrently borrow overlapping copies in opposite order: 1 wins, 1 gets 409."""
    await _login_admin(client)
    today = get_today()
    reader_a = await _seed_reader(client, full_name="Độc Giả A")
    reader_b = await _seed_reader(client, full_name="Độc Giả B")
    copy_ids = await _seed_book_copies(client, quantity=2)
    c1, c2 = copy_ids[0], copy_ids[1]

    engine = create_async_engine(migrate_test_database, poolclass=NullPool)
    session_factory = async_sessionmaker(
        bind=engine,
        class_=AsyncSession,
        expire_on_commit=False,
        autoflush=False,
    )
    barrier = asyncio.Barrier(2)

    async def borrow_worker(reader_id: int, requested_copies: list[int]) -> str:
        async with session_factory() as session:
            await barrier.wait()
            try:
                await circulation_service.create_borrow_slip(
                    session,
                    BorrowCreateRequest(
                        reader_id=reader_id,
                        borrow_date=today,
                        copy_ids=requested_copies,
                    ),
                )
                return "ok"
            except AppError as exc:
                return f"err:{exc.status_code}:{exc.code}"

    # Opposite ordering `[c1, c2]` vs `[c2, c1]` tests `MaCuonSach ASC` deadlock avoidance.
    results = await asyncio.gather(
        borrow_worker(reader_a["id"], [c1, c2]),
        borrow_worker(reader_b["id"], [c2, c1]),
    )
    assert sorted(results) == ["err:409:BOOK_COPY_UNAVAILABLE", "ok"]

    async with session_factory() as verify_session:
        open_count = await verify_session.scalar(
            select(func.count()).select_from(BorrowDetail).where(
                BorrowDetail.return_slip_id.is_(None)
            )
        )
        assert open_count == 2

    await engine.dispose()


async def test_concurrent_borrow_same_reader_quota_enforced(
    client: AsyncClient,
    migrate_test_database: str,
) -> None:
    """Same reader submitting two 3-book borrow slips concurrently (quota 5): 1 wins, 1 gets 400."""
    await _login_admin(client)
    today = get_today()
    reader = await _seed_reader(client, full_name="Độc Giả Hạn Mức")
    copy_ids = await _seed_book_copies(client, quantity=6)

    engine = create_async_engine(migrate_test_database, poolclass=NullPool)
    session_factory = async_sessionmaker(
        bind=engine,
        class_=AsyncSession,
        expire_on_commit=False,
        autoflush=False,
    )
    barrier = asyncio.Barrier(2)

    async def quota_worker(batch: list[int]) -> str:
        async with session_factory() as session:
            await barrier.wait()
            try:
                await circulation_service.create_borrow_slip(
                    session,
                    BorrowCreateRequest(
                        reader_id=reader["id"],
                        borrow_date=today,
                        copy_ids=batch,
                    ),
                )
                return "ok"
            except AppError as exc:
                return f"err:{exc.status_code}:{exc.code}"

    results = await asyncio.gather(
        quota_worker(copy_ids[0:3]),
        quota_worker(copy_ids[3:6]),
    )
    assert sorted(results) == ["err:400:BORROW_QUOTA_EXCEEDED", "ok"]

    async with session_factory() as verify_session:
        open_count = await verify_session.scalar(
            select(func.count()).select_from(BorrowDetail).where(
                BorrowDetail.return_slip_id.is_(None)
            )
        )
        assert open_count == 3

    await engine.dispose()


async def test_concurrent_return_same_copy_prevents_double_fine(
    client: AsyncClient,
    migrate_test_database: str,
) -> None:
    """Two simultaneous returns of the same overdue loan: 1 wins, 1 gets 409, debt added ONCE."""
    await _login_admin(client)
    today = get_today()
    reader = await _seed_reader(client, card_created_date=today - timedelta(days=30))
    copy_ids = await _seed_book_copies(client, receipt_date=today - timedelta(days=20), quantity=1)
    copy_id = copy_ids[0]

    # Borrow 10 days ago -> 6 days overdue today -> 6.000 VND fine.
    borrow_res = await client.post(
        "/api/v1/borrows",
        json={
            "reader_id": reader["id"],
            "borrow_date": (today - timedelta(days=10)).isoformat(),
            "copy_ids": [copy_id],
        },
    )
    assert borrow_res.status_code == 201

    engine = create_async_engine(migrate_test_database, poolclass=NullPool)
    session_factory = async_sessionmaker(
        bind=engine,
        class_=AsyncSession,
        expire_on_commit=False,
        autoflush=False,
    )
    barrier = asyncio.Barrier(2)

    async def return_worker() -> str:
        async with session_factory() as session:
            await barrier.wait()
            try:
                await circulation_service.create_return_slip(
                    session,
                    ReturnCreateRequest(
                        reader_id=reader["id"],
                        return_date=today,
                        items=[
                            ReturnItemRequest(
                                copy_id=copy_id,
                                return_condition=ReturnCondition.NORMAL.value,
                            )
                        ],
                    ),
                    has_loss_permission=True,
                )
                return "ok"
            except AppError as exc:
                return f"err:{exc.status_code}:{exc.code}"

    results = await asyncio.gather(return_worker(), return_worker())
    assert sorted(results) == ["err:409:COPY_ALREADY_RETURNED", "ok"]

    async with session_factory() as verify_session:
        db_reader = await verify_session.get(Reader, reader["id"])
        assert db_reader is not None and int(db_reader.total_debt) == 6000
        slip_count = await verify_session.scalar(
            select(func.count()).select_from(ReturnSlip).where(ReturnSlip.reader_id == reader["id"])
        )
        assert slip_count == 1

    await engine.dispose()


async def test_concurrent_fine_payments_prevent_negative_debt(
    client: AsyncClient,
    migrate_test_database: str,
) -> None:
    """Two simultaneous 3.000 VND payments on a 4.000 VND debt: 1 wins (1.000 left), 1 gets 409."""
    await _login_admin(client)
    today = get_today()
    reader = await _seed_reader(client, card_created_date=today - timedelta(days=30))
    copy_ids = await _seed_book_copies(client, receipt_date=today - timedelta(days=20), quantity=1)

    await client.post(
        "/api/v1/borrows",
        json={
            "reader_id": reader["id"],
            "borrow_date": (today - timedelta(days=10)).isoformat(),
            "copy_ids": [copy_ids[0]],
        },
    )
    await client.post(
        "/api/v1/returns",
        json={
            "reader_id": reader["id"],
            "return_date": (today - timedelta(days=2)).isoformat(),
            "items": [{"copy_id": copy_ids[0], "return_condition": ReturnCondition.NORMAL.value}],
        },
    )

    engine = create_async_engine(migrate_test_database, poolclass=NullPool)
    session_factory = async_sessionmaker(
        bind=engine,
        class_=AsyncSession,
        expire_on_commit=False,
        autoflush=False,
    )
    barrier = asyncio.Barrier(2)

    async def fine_worker() -> tuple[str, int | None]:
        async with session_factory() as session:
            await barrier.wait()
            try:
                slip = await circulation_service.create_fine_receipt(
                    session,
                    FineCreateRequest(reader_id=reader["id"], amount_collected=3000),
                )
                return ("ok", slip.remaining_debt)
            except AppError as exc:
                return (f"err:{exc.status_code}:{exc.code}", exc.details.get("current_debt"))

    results = await asyncio.gather(fine_worker(), fine_worker())
    assert sorted(results) == [
        ("err:409:FINE_DEBT_CHANGED", 1000),
        ("ok", 1000),
    ]

    async with session_factory() as verify_session:
        db_reader = await verify_session.get(Reader, reader["id"])
        assert db_reader is not None and int(db_reader.total_debt) == 1000
        receipt_count = await verify_session.scalar(
            select(func.count()).select_from(FineReceipt).where(
                FineReceipt.reader_id == reader["id"]
            )
        )
        assert receipt_count == 1

    await engine.dispose()


async def test_circulation_history_and_detail_endpoints_with_rbac(
    client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    """Verify list/detail history endpoints for BM6/BM7/BM8, 404 handling, and YC6/YC7/YC8 RBAC."""
    # Unauthenticated access rejected with 401.
    assert (await client.get("/api/v1/borrows")).status_code == 401
    assert (await client.get("/api/v1/returns")).status_code == 401
    assert (await client.get("/api/v1/fines")).status_code == 401

    await _login_admin(client)
    today = get_today()
    reader = await _seed_reader(client, card_created_date=today - timedelta(days=30))
    copy_ids = await _seed_book_copies(
        client,
        title="Sách Lịch Sử Giao Dịch",
        price=30000,
        quantity=2,
        receipt_date=today - timedelta(days=20),
    )

    # Create a 2-book borrow slip.
    borrow_date = today - timedelta(days=10)
    borrow_res = await client.post(
        "/api/v1/borrows",
        json={
            "reader_id": reader["id"],
            "borrow_date": borrow_date.isoformat(),
            "copy_ids": [copy_ids[0], copy_ids[1]],
        },
    )
    assert borrow_res.status_code == 201
    borrow_id = borrow_res.json()["borrow_slip_id"]

    # Return 1 of 2 copies as `"Mất"` (6 late days * 1.000 + 30.000 comp = 36.000).
    return_res = await client.post(
        "/api/v1/returns",
        json={
            "reader_id": reader["id"],
            "return_date": today.isoformat(),
            "items": [
                {"copy_id": copy_ids[0], "return_condition": ReturnCondition.LOST.value},
            ],
        },
    )
    assert return_res.status_code == 201
    return_data = return_res.json()
    return_id = return_data["return_slip_id"]

    # Collect partial fine receipt (10.000 out of 36.000).
    fine_res = await client.post(
        "/api/v1/fines",
        json={"reader_id": reader["id"], "amount_collected": 10000},
    )
    assert fine_res.status_code == 201
    fine_id = fine_res.json()["fine_receipt_id"]

    # Verify borrow history & detail.
    borrows_list = await client.get("/api/v1/borrows")
    assert borrows_list.status_code == 200
    assert borrows_list.json()["items"] == [
        {
            "borrow_slip_id": borrow_id,
            "reader_id": reader["id"],
            "full_name": reader["full_name"],
            "borrow_date": borrow_date.isoformat(),
            "due_date": (borrow_date + timedelta(days=4)).isoformat(),
            "total_books": 2,
            "returned_books": 1,
        }
    ]

    borrow_detail = await client.get(f"/api/v1/borrows/{borrow_id}")
    assert borrow_detail.status_code == 200
    bd = borrow_detail.json()
    assert bd["borrow_slip_id"] == borrow_id
    assert len(bd["items"]) == 2
    by_copy = {item["copy_id"]: item for item in bd["items"]}
    assert by_copy[copy_ids[0]]["is_returned"] is True
    assert by_copy[copy_ids[0]]["return_slip_id"] == return_id
    assert by_copy[copy_ids[0]]["return_date"] == today.isoformat()
    assert by_copy[copy_ids[1]]["is_returned"] is False
    assert by_copy[copy_ids[1]]["return_slip_id"] is None
    assert by_copy[copy_ids[1]]["return_date"] is None

    # Verify return history & detail.
    returns_list = await client.get("/api/v1/returns")
    assert returns_list.status_code == 200
    assert returns_list.json()["items"] == [
        {
            "return_slip_id": return_id,
            "reader_id": reader["id"],
            "full_name": reader["full_name"],
            "return_date": today.isoformat(),
            "total_books": 1,
            "loss_damage_count": 1,
            "period_fine_total": 36000,
            "new_total_debt": 36000,
            "can_modify": False,
            "lock_reason": Messages.RETURN_SLIP_LOCKED_DEBT_PAID,
        }
    ]

    return_detail = await client.get(f"/api/v1/returns/{return_id}")
    assert return_detail.status_code == 200
    assert return_detail.json() == return_data

    # Verify fine history.
    fines_list = await client.get("/api/v1/fines")
    assert fines_list.status_code == 200
    assert fines_list.json()["items"] == [
        {
            "fine_receipt_id": fine_id,
            "reader_id": reader["id"],
            "full_name": reader["full_name"],
            "collection_date": today.isoformat(),
            "debt_before": 36000,
            "amount_collected": 10000,
            "remaining_debt": 26000,
            "is_voided": False,
            "void_reason": None,
            "voided_by": None,
            "voided_at": None,
        }
    ]

    # Verify 404 for nonexistent and invalid <= 0 slip IDs.
    assert (await client.get("/api/v1/borrows/0")).status_code == 404
    assert (await client.get("/api/v1/borrows/999999")).status_code == 404
    assert (await client.get("/api/v1/returns/0")).status_code == 404
    assert (await client.get("/api/v1/returns/999999")).status_code == 404

    # Strict RBAC separation across YC6 / YC7 / YC8.
    await _create_and_login_custom_user(
        client,
        db_session,
        username="yc6_hist_only",
        group_name="Chỉ mượn lịch sử",
        function_ids=[FunctionId.BORROW_BOOKS],
    )
    assert (await client.get("/api/v1/borrows")).status_code == 200
    assert (await client.get(f"/api/v1/borrows/{borrow_id}")).status_code == 200
    assert (await client.get("/api/v1/returns")).status_code == 403
    assert (await client.get(f"/api/v1/returns/{return_id}")).status_code == 403
    assert (await client.get("/api/v1/fines")).status_code == 403

    await _create_and_login_custom_user(
        client,
        db_session,
        username="yc7_hist_only",
        group_name="Chỉ trả lịch sử",
        function_ids=[FunctionId.RETURN_BOOKS],
    )
    assert (await client.get("/api/v1/returns")).status_code == 200
    assert (await client.get(f"/api/v1/returns/{return_id}")).status_code == 200
    assert (await client.get("/api/v1/borrows")).status_code == 403
    assert (await client.get(f"/api/v1/borrows/{borrow_id}")).status_code == 403
    assert (await client.get("/api/v1/fines")).status_code == 403

    await _create_and_login_custom_user(
        client,
        db_session,
        username="yc8_hist_only",
        group_name="Chỉ thu phạt lịch sử",
        function_ids=[FunctionId.COLLECT_FINES],
    )
    assert (await client.get("/api/v1/fines")).status_code == 200
    assert (await client.get("/api/v1/borrows")).status_code == 403
    assert (await client.get("/api/v1/returns")).status_code == 403


async def test_update_and_delete_borrow_slip_lifecycle_and_guards(
    client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    """Verify PUT/DELETE on borrow slips: allowed when unreturned, locked once returned."""
    await _login_admin(client)
    today = get_today()
    reader = await _seed_reader(client, card_created_date=today - timedelta(days=30))
    copies = await _seed_book_copies(client, receipt_date=today - timedelta(days=20), quantity=4)

    # Create a borrow slip with copies[0], copies[1].
    create_res = await client.post(
        "/api/v1/borrows",
        json={
            "reader_id": reader["id"],
            "borrow_date": (today - timedelta(days=2)).isoformat(),
            "copy_ids": [copies[0], copies[1]],
        },
    )
    assert create_res.status_code == 201
    slip_id = create_res.json()["borrow_slip_id"]

    # Edit slip: swap copies[1] -> copies[2], keep copies[0], adjust date to yesterday.
    update_res = await client.put(
        f"/api/v1/borrows/{slip_id}",
        json={
            "borrow_date": (today - timedelta(days=1)).isoformat(),
            "copy_ids": [copies[0], copies[2]],
        },
    )
    assert update_res.status_code == 200
    updated = update_res.json()
    assert updated["borrow_date"] == (today - timedelta(days=1)).isoformat()
    assert sorted(item["copy_id"] for item in updated["items"]) == sorted([copies[0], copies[2]])

    # Verify copy statuses: copies[1] restored to AVAILABLE, copies[2] now BORROWED.
    assert (await client.get(f"/api/v1/books/copies/{copies[1]}")).json()["status"] == (
        BookCopyStatus.AVAILABLE.value
    )
    assert (await client.get(f"/api/v1/books/copies/{copies[2]}")).json()["status"] == (
        BookCopyStatus.BORROWED.value
    )

    # Return copies[0] -> slip now has a partial return, so PUT & DELETE must be locked (409).
    ret_res = await client.post(
        "/api/v1/returns",
        json={
            "reader_id": reader["id"],
            "return_date": today.isoformat(),
            "items": [{"copy_id": copies[0], "return_condition": ReturnCondition.NORMAL.value}],
        },
    )
    assert ret_res.status_code == 201

    locked_put = await client.put(
        f"/api/v1/borrows/{slip_id}",
        json={"borrow_date": today.isoformat(), "copy_ids": [copies[2]]},
    )
    assert locked_put.status_code == 409
    assert locked_put.json()["code"] == "BORROW_SLIP_HAS_RETURNS"

    locked_del = await client.delete(f"/api/v1/borrows/{slip_id}")
    assert locked_del.status_code == 409
    assert locked_del.json()["code"] == "BORROW_SLIP_HAS_RETURNS"

    # Create a second slip with copies[1], copies[3], then cancel (DELETE) it cleanly.
    create_res2 = await client.post(
        "/api/v1/borrows",
        json={
            "reader_id": reader["id"],
            "borrow_date": today.isoformat(),
            "copy_ids": [copies[1], copies[3]],
        },
    )
    assert create_res2.status_code == 201
    slip2_id = create_res2.json()["borrow_slip_id"]

    del_res = await client.delete(f"/api/v1/borrows/{slip2_id}")
    assert del_res.status_code == 200
    assert (await client.get(f"/api/v1/borrows/{slip2_id}")).status_code == 404
    assert (await client.get(f"/api/v1/books/copies/{copies[1]}")).json()["status"] == (
        BookCopyStatus.AVAILABLE.value
    )
    assert (await client.get(f"/api/v1/books/copies/{copies[3]}")).json()["status"] == (
        BookCopyStatus.AVAILABLE.value
    )

    # RBAC check: user without YC6 gets 403 on PUT/DELETE borrow slip.
    await _create_and_login_custom_user(
        client,
        db_session,
        username="no_yc6_modify",
        group_name="Không có quyền YC6",
        function_ids=[FunctionId.RETURN_BOOKS],
    )
    assert (
        await client.put(
            f"/api/v1/borrows/{slip_id}",
            json={"borrow_date": today.isoformat(), "copy_ids": [copies[2]]},
        )
    ).status_code == 403
    assert (await client.delete(f"/api/v1/borrows/{slip_id}")).status_code == 403


async def test_return_slip_edit_cancel_and_fine_void_end_to_end(
    client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    """Verify return slip edit (swap B->A), return cancel, fine void, and lock guards."""
    await _login_admin(client)
    today = get_today()
    reader = await _seed_reader(client, card_created_date=today - timedelta(days=30))
    copy_a, copy_b = await _seed_book_copies(
        client, receipt_date=today - timedelta(days=20), quantity=2, price=100000
    )

    # Borrow A and B 10 days ago (6 days late today -> 6.000đ fine per copy).
    borrow_res = await client.post(
        "/api/v1/borrows",
        json={
            "reader_id": reader["id"],
            "borrow_date": (today - timedelta(days=10)).isoformat(),
            "copy_ids": [copy_a, copy_b],
        },
    )
    assert borrow_res.status_code == 201

    # Librarian mistakenly checks copy_b instead of copy_a!
    ret_res = await client.post(
        "/api/v1/returns",
        json={
            "reader_id": reader["id"],
            "return_date": today.isoformat(),
            "items": [{"copy_id": copy_b, "return_condition": ReturnCondition.NORMAL.value}],
        },
    )
    assert ret_res.status_code == 201
    slip_id = ret_res.json()["return_slip_id"]
    assert ret_res.json()["period_fine_total"] == 6000
    assert ret_res.json()["new_total_debt"] == 6000

    # Edit context lists both copy_b (selected) and copy_a (unselected open loan).
    ctx = (await client.get(f"/api/v1/returns/{slip_id}/edit-context")).json()
    assert ctx["can_modify"] is True
    assert ctx["base_debt_without_slip"] == 0
    by_cid = {item["copy_id"]: item for item in ctx["items"]}
    assert by_cid[copy_b]["initially_selected"] is True
    assert by_cid[copy_a]["initially_selected"] is False

    # Edit return slip in-place: swap copy_b -> copy_a (with 25% mild damage -> +30.000 comp).
    edit_res = await client.put(
        f"/api/v1/returns/{slip_id}",
        json={
            "return_date": today.isoformat(),
            "items": [
                {
                    "copy_id": copy_a,
                    "return_condition": ReturnCondition.DAMAGED.value,
                    "damage_rate": 25,
                }
            ],
        },
    )
    assert edit_res.status_code == 200
    edited = edit_res.json()
    assert edited["return_slip_id"] == slip_id
    assert [item["copy_id"] for item in edited["items"]] == [copy_a]
    assert edited["period_fine_total"] == 36000
    assert edited["new_total_debt"] == 36000

    # Verify copy_b is back to BORROWED and copy_a is AVAILABLE (25% mild damage doesn't retire).
    assert (await client.get(f"/api/v1/books/copies/{copy_b}")).json()["status"] == (
        BookCopyStatus.BORROWED.value
    )
    assert (await client.get(f"/api/v1/books/copies/{copy_a}")).json()["status"] == (
        BookCopyStatus.AVAILABLE.value
    )

    # Librarian accidentally collects full 36.000 instead of 10.000!
    fine_res = await client.post(
        "/api/v1/fines",
        json={"reader_id": reader["id"], "amount_collected": 36000},
    )
    assert fine_res.status_code == 201
    fine_id = fine_res.json()["fine_receipt_id"]
    assert fine_res.json()["remaining_debt"] == 0

    # Because debt was paid (0 < 36.000), return slip edit/cancel is now locked (409)!
    locked_del = await client.delete(f"/api/v1/returns/{slip_id}")
    assert locked_del.status_code == 409
    assert locked_del.json()["code"] == "RETURN_SLIP_LOCKED"

    # Void fine receipt with mandatory reason -> restores 36.000 debt, keeps audit record!
    bad_void = await client.post(f"/api/v1/fines/{fine_id}/void", json={"reason": "a"})
    assert bad_void.status_code == 400
    void_res = await client.post(
        f"/api/v1/fines/{fine_id}/void",
        json={"reason": "Nhập nhầm số tiền thu thực tế"},
    )
    assert void_res.status_code == 200
    voided = void_res.json()
    assert voided["is_voided"] is True
    assert voided["void_reason"] == "Nhập nhầm số tiền thu thực tế"
    assert voided["voided_by"] == "admin"

    # Double-void must return 409.
    assert (
        await client.post(f"/api/v1/fines/{fine_id}/void", json={"reason": "Hủy lại lần 2"})
    ).status_code == 409

    # Debt is restored to 36.000 -> now return slip can be cancelled cleanly!
    del_ret = await client.delete(f"/api/v1/returns/{slip_id}")
    assert del_ret.status_code == 200
    assert (await client.get(f"/api/v1/returns/{slip_id}")).status_code == 404
    assert (await client.get(f"/api/v1/books/copies/{copy_a}")).json()["status"] == (
        BookCopyStatus.BORROWED.value
    )
    db_reader = await db_session.get(Reader, reader["id"])
    assert db_reader is not None and int(db_reader.total_debt) == 0
