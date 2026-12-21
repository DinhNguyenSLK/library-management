"""Phase 7 automated HTTP concurrency, 13-formula, RBAC, and report parity test suite."""

import asyncio
from datetime import date, timedelta
from decimal import Decimal
from io import BytesIO

import openpyxl
from httpx import ASGITransport, AsyncClient
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.config import get_settings
from app.core.constants import (
    BookCopyStatus,
    FunctionId,
    Messages,
    ReturnCondition,
    SystemGroupName,
)
from app.core.security import hash_password
from app.core.timezone import get_today
from app.models import (
    BookCopy,
    BookEdition,
    BorrowDetail,
    BorrowSlip,
    CardRenewalSlip,
    FineReceipt,
    GroupPermission,
    LossDamageRecord,
    Reader,
    ReturnSlip,
    UserAccount,
    UserGroup,
)
from app.services.circulation_service import calculate_compensation_amount
from app.services.readers_service import add_months_clamped, calculate_completed_age


def _make_client(app: object) -> AsyncClient:
    return AsyncClient(
        transport=ASGITransport(app=app),  # type: ignore[arg-type]
        base_url="http://testserver",
    )


async def _login(client: AsyncClient, username: str, password: str) -> None:
    res = await client.post(
        "/api/v1/auth/login",
        json={"username": username, "password": password},
    )
    assert res.status_code == 200, res.text


async def _login_default_admin(client: AsyncClient) -> None:
    settings = get_settings()
    await _login(client, settings.default_admin_username, settings.default_admin_password)


async def _seed_staff_user(
    session_factory: async_sessionmaker[AsyncSession],
    *,
    username: str,
    password: str,
    full_name: str,
    group_name: str,
) -> None:
    async with session_factory() as session:
        group = await session.scalar(
            select(UserGroup).where(UserGroup.name == group_name)
        )
        assert group is not None
        session.add(
            UserAccount(
                username=username,
                group_id=group.id,
                full_name=full_name,
                password_hash=hash_password(password),
            )
        )
        await session.commit()


async def _create_reader(
    client: AsyncClient,
    *,
    full_name: str,
    birth_date: date = date(1998, 5, 10),
    card_created_date: date | None = None,
    reader_type_id: int = 1,
) -> dict:
    created = card_created_date or (get_today() - timedelta(days=30))
    res = await client.post(
        "/api/v1/readers",
        json={
            "full_name": full_name,
            "reader_type_id": reader_type_id,
            "birth_date": birth_date.isoformat(),
            "address": "123 Lý Thường Kiệt, TP.HCM",
            "email": f"{full_name.lower().replace(' ', '')}@example.com",
            "card_created_date": created.isoformat(),
        },
    )
    assert res.status_code == 201, res.text
    return res.json()


async def _create_title_and_copies(
    client: AsyncClient,
    *,
    title: str,
    genre_id: int = 1,
    author_ids: list[int] | None = None,
    publisher: str = "NXB Trẻ",
    publish_year: int | None = None,
    price: int = 50000,
    quantity: int = 5,
    receipt_date: date | None = None,
) -> tuple[int, list[int]]:
    rec_date = receipt_date or (get_today() - timedelta(days=25))
    pub_year = publish_year or rec_date.year
    title_res = await client.post(
        "/api/v1/book-titles",
        json={
            "title": title,
            "genre_id": genre_id,
            "author_ids": author_ids or [1],
        },
    )
    assert title_res.status_code == 201, title_res.text
    title_id = title_res.json()["id"]

    receipt_res = await client.post(
        "/api/v1/book-receipts",
        json={
            "receipt_date": rec_date.isoformat(),
            "items": [
                {
                    "book_title_id": title_id,
                    "publisher": publisher,
                    "publish_year": pub_year,
                    "price": price,
                    "quantity": quantity,
                }
            ],
        },
    )
    assert receipt_res.status_code == 201, receipt_res.text
    return title_id, receipt_res.json()["items"][0]["copy_ids"]


# =============================================================================
# 1. AUTOMATED HTTP-LEVEL CONCURRENCY TESTS (REAL PARALLEL POSTGRESQL SESSIONS)
# =============================================================================


async def test_concurrent_http_borrow_same_copy_and_opposite_order_no_deadlock(
    concurrent_app: tuple[object, async_sessionmaker[AsyncSession]],
) -> None:
    """Simultaneous HTTP borrows of the same copy and opposite-order pairs stay deadlock-free."""
    app, session_factory = concurrent_app
    await _seed_staff_user(
        session_factory,
        username="tt_borrow_1",
        password="password123",
        full_name="Thủ thư Một",
        group_name=SystemGroupName.LIBRARIAN.value,
    )
    await _seed_staff_user(
        session_factory,
        username="tt_borrow_2",
        password="password123",
        full_name="Thủ thư Hai",
        group_name=SystemGroupName.LIBRARIAN.value,
    )

    today = get_today()
    async with _make_client(app) as c1, _make_client(app) as c2:
        await _login(c1, "tt_borrow_1", "password123")
        await _login(c2, "tt_borrow_2", "password123")

        reader1 = await _create_reader(c1, full_name="DocGiaMot")
        reader2 = await _create_reader(c1, full_name="DocGiaHai")
        _tid, copies = await _create_title_and_copies(c1, title="Giải Thuật Đồng Thời", quantity=3)

        # Case A: Simultaneous borrow of the exact same single copy (`copies[0]`).
        barrier_a = asyncio.Barrier(2)

        async def borrow_single(cli: AsyncClient, reader_id: int) -> tuple[int, dict]:
            await barrier_a.wait()
            resp = await cli.post(
                "/api/v1/borrows",
                json={
                    "reader_id": reader_id,
                    "borrow_date": today.isoformat(),
                    "copy_ids": [copies[0]],
                },
            )
            return resp.status_code, resp.json()

        res_a = await asyncio.gather(
            borrow_single(c1, reader1["id"]),
            borrow_single(c2, reader2["id"]),
        )
        statuses_a = sorted(code for code, _ in res_a)
        assert statuses_a == [201, 409], res_a
        conflict_payload = next(body for code, body in res_a if code == 409)
        assert conflict_payload["code"] == "BOOK_COPY_UNAVAILABLE"

        # Case B: Simultaneous opposite-order multi-copy borrow (`[c1, c2]` vs `[c2, c1]`).
        barrier_b = asyncio.Barrier(2)

        async def borrow_pair(
            cli: AsyncClient, reader_id: int, ordered_ids: list[int]
        ) -> tuple[int, dict]:
            await barrier_b.wait()
            resp = await cli.post(
                "/api/v1/borrows",
                json={
                    "reader_id": reader_id,
                    "borrow_date": today.isoformat(),
                    "copy_ids": ordered_ids,
                },
            )
            return resp.status_code, resp.json()

        res_b = await asyncio.gather(
            borrow_pair(c1, reader1["id"], [copies[1], copies[2]]),
            borrow_pair(c2, reader2["id"], [copies[2], copies[1]]),
        )
        statuses_b = sorted(code for code, _ in res_b)
        assert statuses_b == [201, 409], res_b

    # Verify PostgreSQL invariants: exactly 2 borrow slips, 3 open borrow details, all 3 borrowed.
    async with session_factory() as verify_db:
        slip_count = await verify_db.scalar(select(func.count()).select_from(BorrowSlip))
        open_ct_count = await verify_db.scalar(
            select(func.count())
            .select_from(BorrowDetail)
            .where(BorrowDetail.return_slip_id.is_(None))
        )
        borrowed_copies = await verify_db.scalar(
            select(func.count())
            .select_from(BookCopy)
            .where(BookCopy.status == BookCopyStatus.BORROWED.value)
        )
        assert slip_count == 2
        assert open_ct_count == 3
        assert borrowed_copies == 3


async def test_concurrent_http_borrow_exceeding_quota_for_same_reader(
    concurrent_app: tuple[object, async_sessionmaker[AsyncSession]],
) -> None:
    """Two simultaneous HTTP borrows for one reader (`3 + 3 > 5`) enforce "QĐ6" via `FOR UPDATE`."""
    app, session_factory = concurrent_app
    await _seed_staff_user(
        session_factory,
        username="tt_quota_1",
        password="password123",
        full_name="Thủ thư Hạn Mức 1",
        group_name=SystemGroupName.LIBRARIAN.value,
    )
    await _seed_staff_user(
        session_factory,
        username="tt_quota_2",
        password="password123",
        full_name="Thủ thư Hạn Mức 2",
        group_name=SystemGroupName.LIBRARIAN.value,
    )

    today = get_today()
    async with _make_client(app) as c1, _make_client(app) as c2:
        await _login(c1, "tt_quota_1", "password123")
        await _login(c2, "tt_quota_2", "password123")

        reader = await _create_reader(c1, full_name="DocGiaHanMuc")
        _tid, copies = await _create_title_and_copies(c1, title="Sách Hạn Mức", quantity=6)

        barrier = asyncio.Barrier(2)

        async def borrow_batch(cli: AsyncClient, copy_ids: list[int]) -> tuple[int, dict]:
            await barrier.wait()
            resp = await cli.post(
                "/api/v1/borrows",
                json={
                    "reader_id": reader["id"],
                    "borrow_date": today.isoformat(),
                    "copy_ids": copy_ids,
                },
            )
            return resp.status_code, resp.json()

        results = await asyncio.gather(
            borrow_batch(c1, copies[:3]),
            borrow_batch(c2, copies[3:]),
        )
        statuses = sorted(code for code, _ in results)
        assert statuses == [201, 400], results
        rejected = next(body for code, body in results if code == 400)
        assert rejected["code"] == "BORROW_QUOTA_EXCEEDED"

    async with session_factory() as verify_db:
        open_loans = await verify_db.scalar(
            select(func.count())
            .select_from(BorrowDetail)
            .where(BorrowDetail.return_slip_id.is_(None))
        )
        available_count = await verify_db.scalar(
            select(func.count())
            .select_from(BookCopy)
            .where(BookCopy.status == BookCopyStatus.AVAILABLE.value)
        )
        assert open_loans == 3
        assert available_count == 3


async def test_concurrent_http_duplicate_returns_normal_and_lost(
    concurrent_app: tuple[object, async_sessionmaker[AsyncSession]],
) -> None:
    """Simultaneous HTTP returns of one copy add debt ONCE and create at most one BM7/BM9."""
    app, session_factory = concurrent_app
    await _seed_staff_user(
        session_factory,
        username="tt_ret_1",
        password="password123",
        full_name="Thủ thư Trả 1",
        group_name=SystemGroupName.LIBRARIAN.value,
    )
    await _seed_staff_user(
        session_factory,
        username="tt_ret_2",
        password="password123",
        full_name="Thủ thư Trả 2",
        group_name=SystemGroupName.LIBRARIAN.value,
    )

    today = get_today()
    borrow_date = today - timedelta(days=7)  # Due 3 days ago -> 3.000 late fine.

    async with _make_client(app) as c1, _make_client(app) as c2:
        await _login(c1, "tt_ret_1", "password123")
        await _login(c2, "tt_ret_2", "password123")

        reader = await _create_reader(
            c1,
            full_name="DocGiaTraTrung",
            card_created_date=today - timedelta(days=30),
        )
        _tid, copies = await _create_title_and_copies(
            c1,
            title="Sách Trả Trùng",
            price=40000,
            quantity=2,
            receipt_date=today - timedelta(days=20),
        )

        borrow_res = await c1.post(
            "/api/v1/borrows",
            json={
                "reader_id": reader["id"],
                "borrow_date": borrow_date.isoformat(),
                "copy_ids": copies,
            },
        )
        assert borrow_res.status_code == 201, borrow_res.text

        # Sub-case A: Simultaneous normal overdue return of `copies[0]` (3.000 fine).
        barrier_a = asyncio.Barrier(2)

        async def return_copy(
            cli: AsyncClient, copy_id: int, condition: str, bar: asyncio.Barrier
        ) -> tuple[int, dict]:
            await bar.wait()
            resp = await cli.post(
                "/api/v1/returns",
                json={
                    "reader_id": reader["id"],
                    "return_date": today.isoformat(),
                    "items": [{"copy_id": copy_id, "return_condition": condition}],
                },
            )
            return resp.status_code, resp.json()

        res_a = await asyncio.gather(
            return_copy(c1, copies[0], ReturnCondition.NORMAL.value, barrier_a),
            return_copy(c2, copies[0], ReturnCondition.NORMAL.value, barrier_a),
        )
        assert sorted(code for code, _ in res_a) == [201, 409], res_a

        # Sub-case B: Simultaneous lost return (`"Mất"`) of `copies[1]` (3.000 late + 40.000 comp).
        barrier_b = asyncio.Barrier(2)
        res_b = await asyncio.gather(
            return_copy(c1, copies[1], ReturnCondition.LOST.value, barrier_b),
            return_copy(c2, copies[1], ReturnCondition.LOST.value, barrier_b),
        )
        assert sorted(code for code, _ in res_b) == [201, 409], res_b

    async with session_factory() as verify_db:
        db_reader = await verify_db.get(Reader, reader["id"])
        assert db_reader is not None
        assert int(db_reader.total_debt) == 46000  # 3.000 + (3.000 + 40.000), never doubled.
        return_slip_count = await verify_db.scalar(select(func.count()).select_from(ReturnSlip))
        loss_count = await verify_db.scalar(select(func.count()).select_from(LossDamageRecord))
        c0 = await verify_db.get(BookCopy, copies[0])
        c1_row = await verify_db.get(BookCopy, copies[1])
        assert return_slip_count == 2
        assert loss_count == 1
        assert c0 is not None and c0.status == BookCopyStatus.AVAILABLE.value
        assert c1_row is not None and c1_row.status == BookCopyStatus.RETIRED.value


async def test_concurrent_http_fine_payments_and_return_debt_atomicity(
    concurrent_app: tuple[object, async_sessionmaker[AsyncSession]],
) -> None:
    """Simultaneous fine payments never over-collect or lose updates alongside returns."""
    app, session_factory = concurrent_app
    await _seed_staff_user(
        session_factory,
        username="tt_fine_1",
        password="password123",
        full_name="Thủ thư Thu Phạt 1",
        group_name=SystemGroupName.LIBRARIAN.value,
    )
    await _seed_staff_user(
        session_factory,
        username="tt_fine_2",
        password="password123",
        full_name="Thủ thư Thu Phạt 2",
        group_name=SystemGroupName.LIBRARIAN.value,
    )

    today = get_today()
    async with _make_client(app) as c1, _make_client(app) as c2:
        await _login(c1, "tt_fine_1", "password123")
        await _login(c2, "tt_fine_2", "password123")

        reader_over = await _create_reader(c1, full_name="DocGiaThuVuot")
        reader_partial = await _create_reader(c1, full_name="DocGiaThuMotPhan")
        reader_mixed = await _create_reader(c1, full_name="DocGiaTraVaThu")

        # Seed starting debts: 4.000, 5.000, and 4.000.
        async with session_factory() as seed_db:
            for rid, amt in (
                (reader_over["id"], Decimal("4000")),
                (reader_partial["id"], Decimal("5000")),
                (reader_mixed["id"], Decimal("4000")),
            ):
                r_row = await seed_db.get(Reader, rid)
                assert r_row is not None
                r_row.total_debt = amt
            await seed_db.commit()

        # Case A: Over-collection race (`3000 + 3000` against `4000` debt).
        barrier_a = asyncio.Barrier(2)

        async def pay_fine(
            cli: AsyncClient, reader_id: int, amount: int, bar: asyncio.Barrier
        ) -> tuple[int, dict]:
            await bar.wait()
            resp = await cli.post(
                "/api/v1/fines",
                json={"reader_id": reader_id, "amount_collected": amount},
            )
            return resp.status_code, resp.json()

        res_a = await asyncio.gather(
            pay_fine(c1, reader_over["id"], 3000, barrier_a),
            pay_fine(c2, reader_over["id"], 3000, barrier_a),
        )
        assert sorted(code for code, _ in res_a) == [201, 409], res_a
        conflict_a = next(body for code, body in res_a if code == 409)
        assert conflict_a["code"] == "FINE_DEBT_CHANGED"
        assert conflict_a["details"]["current_debt"] == 1000

        # Case B: Concurrent valid partial payments (`2000 + 1500` against `5000` debt).
        barrier_b = asyncio.Barrier(2)
        res_b = await asyncio.gather(
            pay_fine(c1, reader_partial["id"], 2000, barrier_b),
            pay_fine(c2, reader_partial["id"], 1500, barrier_b),
        )
        assert [code for code, _ in res_b] == [201, 201], res_b
        receipts_b = sorted(
            (body for _, body in res_b),
            key=lambda x: x["debt_before"],
            reverse=True,
        )
        assert receipts_b[0]["debt_before"] == 5000
        assert receipts_b[0]["remaining_debt"] == receipts_b[1]["debt_before"]
        assert receipts_b[1]["remaining_debt"] == 1500

        # Case C: Concurrent return (+3.000 fine) and fine payment (-2.000) on the same reader.
        _tid, copies = await _create_title_and_copies(
            c1,
            title="Sách Giao Dịch Hỗn Hợp",
            quantity=1,
            receipt_date=today - timedelta(days=20),
        )
        borrow_res = await c1.post(
            "/api/v1/borrows",
            json={
                "reader_id": reader_mixed["id"],
                "borrow_date": (today - timedelta(days=7)).isoformat(),
                "copy_ids": copies,
            },
        )
        assert borrow_res.status_code == 201, borrow_res.text

        barrier_c = asyncio.Barrier(2)

        async def do_return() -> tuple[int, dict]:
            await barrier_c.wait()
            resp = await c1.post(
                "/api/v1/returns",
                json={
                    "reader_id": reader_mixed["id"],
                    "return_date": today.isoformat(),
                    "items": [{"copy_id": copies[0], "return_condition": "Bình thường"}],
                },
            )
            return resp.status_code, resp.json()

        res_c = await asyncio.gather(
            do_return(),
            pay_fine(c2, reader_mixed["id"], 2000, barrier_c),
        )
        assert [code for code, _ in res_c] == [201, 201], res_c

    async with session_factory() as verify_db:
        r_over = await verify_db.get(Reader, reader_over["id"])
        r_part = await verify_db.get(Reader, reader_partial["id"])
        r_mix = await verify_db.get(Reader, reader_mixed["id"])
        assert r_over is not None and int(r_over.total_debt) == 1000
        assert r_part is not None and int(r_part.total_debt) == 1500
        assert r_mix is not None and int(r_mix.total_debt) == 5000  # 4000 + 3000 - 2000

        fine_count_over = await verify_db.scalar(
            select(func.count()).select_from(FineReceipt).where(
                FineReceipt.reader_id == reader_over["id"]
            )
        )
        assert fine_count_over == 1


async def test_concurrent_http_borrow_vs_stock_retire_and_renewal_and_receipt(
    concurrent_app: tuple[object, async_sessionmaker[AsyncSession]],
) -> None:
    """Cover MH13 vs MH10 copy race, MH08 renewals, and MH12 concurrent edition creation."""
    app, session_factory = concurrent_app
    await _seed_staff_user(
        session_factory,
        username="tt_misc_1",
        password="password123",
        full_name="Thủ thư Tổng Hợp 1",
        group_name=SystemGroupName.LIBRARIAN.value,
    )
    await _seed_staff_user(
        session_factory,
        username="tt_misc_2",
        password="password123",
        full_name="Thủ thư Tổng Hợp 2",
        group_name=SystemGroupName.LIBRARIAN.value,
    )

    today = get_today()
    async with _make_client(app) as c1, _make_client(app) as c2:
        await _login(c1, "tt_misc_1", "password123")
        await _login(c2, "tt_misc_2", "password123")

        reader = await _create_reader(c1, full_name="DocGiaTongHop")
        title_id, copies = await _create_title_and_copies(
            c1,
            title="Sách Xung Đột Kho",
            quantity=1,
            receipt_date=today - timedelta(days=15),
        )

        # Case A: Simultaneous borrow (MH13) vs stock retire (MH10) on `copies[0]`.
        barrier_a = asyncio.Barrier(2)

        async def try_borrow() -> tuple[str, int]:
            await barrier_a.wait()
            resp = await c1.post(
                "/api/v1/borrows",
                json={
                    "reader_id": reader["id"],
                    "borrow_date": today.isoformat(),
                    "copy_ids": [copies[0]],
                },
            )
            return "borrow", resp.status_code

        async def try_retire() -> tuple[str, int]:
            await barrier_a.wait()
            resp = await c2.patch(f"/api/v1/books/copies/{copies[0]}/retire")
            return "retire", resp.status_code

        res_a = dict(await asyncio.gather(try_borrow(), try_retire()))
        assert sorted(res_a.values()) in ([200, 409], [201, 409]), res_a

        # Case B: Simultaneous unconfirmed renewals (MH08) on an expired card.
        expired_reader = await _create_reader(
            c1,
            full_name="DocGiaHetHanGiaHan",
            card_created_date=today - timedelta(days=250),
        )
        barrier_b = asyncio.Barrier(2)

        async def try_renew(cli: AsyncClient) -> tuple[int, dict]:
            await barrier_b.wait()
            resp = await cli.post(
                f"/api/v1/readers/{expired_reader['id']}/renewals",
                json={"renewal_date": today.isoformat(), "confirmed": False},
            )
            return resp.status_code, resp.json()

        res_b = await asyncio.gather(try_renew(c1), try_renew(c2))
        assert sorted(code for code, _ in res_b) == [201, 409], res_b
        winner_b = next(body for code, body in res_b if code == 201)
        loser_b = next(body for code, body in res_b if code == 409)
        assert loser_b["code"] == "RENEWAL_CONFIRMATION_REQUIRED"
        assert loser_b["details"]["old_expiry_date"] == winner_b["new_expiry_date"]

        # Case C: Simultaneous book receipts (MH12) inserting the same brand-new `sach` edition.
        barrier_c = asyncio.Barrier(2)

        async def create_same_edition(cli: AsyncClient) -> tuple[int, dict]:
            await barrier_c.wait()
            resp = await cli.post(
                "/api/v1/book-receipts",
                json={
                    "receipt_date": today.isoformat(),
                    "items": [
                        {
                            "book_title_id": title_id,
                            "publisher": "NXB Đồng Thời",
                            "publish_year": today.year,
                            "price": 75000,
                            "quantity": 2,
                        }
                    ],
                },
            )
            return resp.status_code, resp.json()

        res_c = await asyncio.gather(create_same_edition(c1), create_same_edition(c2))
        assert [code for code, _ in res_c] == [201, 201], res_c
        assert res_c[0][1]["items"][0]["edition_id"] == res_c[1][1]["items"][0]["edition_id"]

    async with session_factory() as verify_db:
        # MH10 never creates `phieuxuly`, and copy state matches winner.
        loss_count = await verify_db.scalar(select(func.count()).select_from(LossDamageRecord))
        assert loss_count == 0
        renewal_count = await verify_db.scalar(
            select(func.count())
            .select_from(CardRenewalSlip)
            .where(CardRenewalSlip.reader_id == expired_reader["id"])
        )
        assert renewal_count == 1
        editions_matching = await verify_db.scalar(
            select(func.count())
            .select_from(BookEdition)
            .where(BookEdition.publisher == "NXB Đồng Thời")
        )
        assert editions_matching == 1


async def test_concurrent_http_last_admin_delete_and_demotion_and_group_race(
    concurrent_app: tuple[object, async_sessionmaker[AsyncSession]],
) -> None:
    """Concurrent last-Admin delete/demote races ALWAYS preserve at least one Admin account."""
    app, session_factory = concurrent_app
    settings = get_settings()
    admin1 = settings.default_admin_username
    admin1_pwd = settings.default_admin_password

    async def assert_exactly_one_admin_remains() -> str:
        async with session_factory() as verify_db:
            admin_group = await verify_db.scalar(
                select(UserGroup).where(UserGroup.name == SystemGroupName.ADMIN.value)
            )
            assert admin_group is not None
            remaining = list(
                (
                    await verify_db.scalars(
                        select(UserAccount.username).where(UserAccount.group_id == admin_group.id)
                    )
                ).all()
            )
            assert len(remaining) == 1
            return remaining[0]

    # --- Scenario 1: Mutual Demotion (`MH31` vs `MH31`) ---
    await _seed_staff_user(
        session_factory,
        username="admin_demote",
        password="password123",
        full_name="Quản trị viên 2",
        group_name=SystemGroupName.ADMIN.value,
    )
    async with _make_client(app) as c1, _make_client(app) as c2:
        await _login(c1, admin1, admin1_pwd)
        await _login(c2, "admin_demote", "password123")

        barrier = asyncio.Barrier(2)

        async def demote(cli: AsyncClient, target: str) -> tuple[int, dict]:
            await barrier.wait()
            resp = await cli.put(
                f"/api/v1/accounts/{target}",
                json={"full_name": "Đã hạ quyền", "group_id": 2},
            )
            return resp.status_code, resp.json()

        res_demote = await asyncio.gather(
            demote(c1, "admin_demote"),
            demote(c2, admin1),
        )
        assert sorted(code for code, _ in res_demote) == [200, 409], res_demote
        conflict = next(body for code, body in res_demote if code == 409)
        assert conflict["code"] == "LAST_ADMIN_PROTECTED"

    survivor_1 = await assert_exactly_one_admin_remains()

    # Promote the demoted account back to Admin for Scenario 2.
    other_1 = "admin_demote" if survivor_1 == admin1 else admin1
    survivor_1_pwd = admin1_pwd if survivor_1 == admin1 else "password123"
    other_1_pwd = "password123" if other_1 == "admin_demote" else admin1_pwd
    async with _make_client(app) as c_fix:
        await _login(c_fix, survivor_1, survivor_1_pwd)
        promote = await c_fix.put(
            f"/api/v1/accounts/{other_1}",
            json={"full_name": "Khôi phục Admin", "group_id": 1},
        )
        assert promote.status_code == 200

    # --- Scenario 2: Cross Delete (`MH32`) vs Demotion (`MH31`) ---
    async with _make_client(app) as c1, _make_client(app) as c2:
        await _login(c1, survivor_1, survivor_1_pwd)
        await _login(c2, other_1, other_1_pwd)

        barrier2 = asyncio.Barrier(2)

        async def do_delete() -> tuple[int, dict]:
            await barrier2.wait()
            resp = await c1.delete(f"/api/v1/accounts/{other_1}")
            return resp.status_code, resp.json()

        async def do_demote() -> tuple[int, dict]:
            await barrier2.wait()
            resp = await c2.put(
                f"/api/v1/accounts/{survivor_1}",
                json={"full_name": "Hạ quyền chéo", "group_id": 2},
            )
            return resp.status_code, resp.json()

        res_cross = await asyncio.gather(do_delete(), do_demote())
        assert sorted(code for code, _ in res_cross) == [200, 409], res_cross
        conflict2 = next(body for code, body in res_cross if code == 409)
        assert conflict2["code"] == "LAST_ADMIN_PROTECTED"

    survivor_2 = await assert_exactly_one_admin_remains()
    survivor_2_pwd = admin1_pwd if survivor_2 == admin1 else "password123"

    # --- Scenario 3: Mutual Delete (`MH32` vs `MH32`) ---
    await _seed_staff_user(
        session_factory,
        username="admin_mutual_del",
        password="password123",
        full_name="Quản trị viên Xóa Chéo",
        group_name=SystemGroupName.ADMIN.value,
    )
    async with _make_client(app) as c1, _make_client(app) as c2:
        await _login(c1, survivor_2, survivor_2_pwd)
        await _login(c2, "admin_mutual_del", "password123")

        barrier3 = asyncio.Barrier(2)

        async def del_account(cli: AsyncClient, target: str) -> tuple[int, dict]:
            await barrier3.wait()
            resp = await cli.delete(f"/api/v1/accounts/{target}")
            return resp.status_code, resp.json()

        res_del = await asyncio.gather(
            del_account(c1, "admin_mutual_del"),
            del_account(c2, survivor_2),
        )
        assert sorted(code for code, _ in res_del) == [200, 409], res_del
        conflict3 = next(body for code, body in res_del if code == 409)
        assert conflict3["code"] == "LAST_ADMIN_PROTECTED"

    final_admin = await assert_exactly_one_admin_remains()
    final_admin_pwd = admin1_pwd if final_admin == admin1 else "password123"

    # --- Scenario 4: Concurrent MH35 `update_group_permissions` vs MH36 `delete_group` ---
    async with _make_client(app) as c1, _make_client(app) as c2:
        await _login(c1, final_admin, final_admin_pwd)
        await _login(c2, final_admin, final_admin_pwd)

        group_res = await c1.post("/api/v1/groups", json={"name": "Nhóm Tạm Đồng Thời"})
        assert group_res.status_code == 201
        temp_group_id = group_res.json()["id"]

        barrier4 = asyncio.Barrier(2)

        async def update_perms() -> int:
            await barrier4.wait()
            resp = await c1.put(
                f"/api/v1/groups/{temp_group_id}/permissions",
                json={"permission_ids": [1, 3, 5]},
            )
            return resp.status_code

        async def remove_group() -> int:
            await barrier4.wait()
            resp = await c2.delete(f"/api/v1/groups/{temp_group_id}")
            return resp.status_code

        statuses_group = await asyncio.gather(update_perms(), remove_group())
        # Both serialize cleanly on `nhomnguoidung FOR UPDATE`: delete always succeeds (`200`),
        # and perm update either commits before delete (`200`) or sees gone group (`404`).
        assert statuses_group[1] == 200
        assert statuses_group[0] in (200, 404)

    async with session_factory() as verify_db:
        leftover_perms = await verify_db.scalar(
            select(func.count())
            .select_from(GroupPermission)
            .where(GroupPermission.group_id == temp_group_id)
        )
        assert leftover_perms == 0


# =============================================================================
# 2. FULL E2E LIFECYCLE, ALL 13 FORMULAS (2.1)-(2.13), RBAC & EXCEL PARITY
# =============================================================================


async def test_full_e2e_13_formulas_immutability_live_rbac_and_excel_parity(
    concurrent_app: tuple[object, async_sessionmaker[AsyncSession]],
) -> None:
    """End-to-end check of YC1–YC12, Formulas (2.1)–(2.13), immutability, RBAC, and `.xlsx`."""
    app, session_factory = concurrent_app
    today = get_today()

    # Boundary checks: leap-day age, month clamping, and ROUND_HALF_UP (2.1, 2.2, 2.11).
    assert calculate_completed_age(date(2008, 2, 29), date(2026, 2, 28)) == 17
    assert calculate_completed_age(date(2008, 2, 29), date(2026, 3, 1)) == 18
    assert add_months_clamped(date(2025, 8, 31), 6) == date(2026, 2, 28)
    assert add_months_clamped(date(2023, 8, 31), 6) == date(2024, 2, 29)
    assert calculate_compensation_amount(33333, Decimal("0.75")) == 25000  # 24999.75 -> 25000
    assert calculate_compensation_amount(33334, Decimal("0.75")) == 25001  # 25000.50 -> 25001

    async with _make_client(app) as admin_cli, _make_client(app) as lib_cli:
        await _login_default_admin(admin_cli)

        # Verify initial seed: 8 thamso, 2 reader types, 3 genres, 100 authors, 12 functions.
        settings_res = await admin_cli.get("/api/v1/settings")
        assert settings_res.status_code == 200
        assert settings_res.json() == {
            "TuoiToiThieu": 18,
            "TuoiToiDa": 55,
            "ThoiHanThe": 6,
            "KhoangCachNamXuatBanToiDa": 8,
            "SoSachMuonToiDa": 5,
            "SoNgayMuonToiDa": 4,
            "MucPhatMoiNgay": 1000,
            "TiLeBoiThuong": 1.0,
        }
        assert len((await admin_cli.get("/api/v1/catalogs/reader-types")).json()["items"]) == 2
        assert len((await admin_cli.get("/api/v1/catalogs/genres")).json()["items"]) == 3
        assert len((await admin_cli.get("/api/v1/catalogs/authors")).json()["items"]) == 100
        assert len((await admin_cli.get("/api/v1/functions")).json()["items"]) == 12

        # Verify Table 5.38 `MucPhatMoiNgay` bound `[0; 9.999.999.999]` and clean rollback.
        max_fine_res = await admin_cli.put(
            "/api/v1/settings",
            json={"MucPhatMoiNgay": 9_999_999_999},
        )
        assert max_fine_res.status_code == 200
        too_high_fine = await admin_cli.put(
            "/api/v1/settings",
            json={"MucPhatMoiNgay": 10_000_000_000},
        )
        assert too_high_fine.status_code == 400
        # Restore default 1,000 VND/day ("1.000 đồng/ngày").
        restore_fine = await admin_cli.put("/api/v1/settings", json={"MucPhatMoiNgay": 1000})
        assert restore_fine.status_code == 200

        # Create Librarian account via MH30 and log in.
        create_lib = await admin_cli.post(
            "/api/v1/accounts",
            json={
                "full_name": "Nguyễn Thị Thủ Thư",
                "group_id": 2,
                "username": "thuthu_e2e",
                "password": "secret123",
            },
        )
        assert create_lib.status_code == 201
        await _login(lib_cli, "thuthu_e2e", "secret123")

        # Formula (2.1): Create reader with end-of-month date to prove clamping.
        created_date = date(2025, 8, 31)
        reader = await _create_reader(
            lib_cli,
            full_name="Ngô Kinh",
            birth_date=date(1990, 9, 27),
            card_created_date=created_date,
        )
        assert reader["card_expiry_date"] == "2026-02-28"  # (2.1) clamped!
        assert reader["total_debt"] == 0

        # Formula (2.2): Renew reader card from today (card expired -> no early warning needed).
        renew_res = await lib_cli.post(
            f"/api/v1/readers/{reader['id']}/renewals",
            json={"renewal_date": today.isoformat(), "confirmed": False},
        )
        assert renew_res.status_code == 201, renew_res.text
        expected_expiry = add_months_clamped(today, 6)
        assert renew_res.json()["old_expiry_date"] == "2026-02-28"
        assert renew_res.json()["new_expiry_date"] == expected_expiry.isoformat()

        # Formula (2.3): Accept exact 8-year gap and reject 9-year gap.
        receipt_date = today - timedelta(days=20)
        title_id_a, copies_a = await _create_title_and_copies(
            lib_cli,
            title="Nhập Môn Công Nghệ Phần Mềm",
            genre_id=1,
            author_ids=[1, 2],
            publisher="NXB Trẻ",
            publish_year=receipt_date.year - 8,  # Exact boundary: gap == 8 (PASS)
            price=33334,
            quantity=3,
            receipt_date=receipt_date,
        )
        bad_gap = await lib_cli.post(
            "/api/v1/book-receipts",
            json={
                "receipt_date": receipt_date.isoformat(),
                "items": [
                    {
                        "book_title_id": title_id_a,
                        "publisher": "NXB Cũ",
                        "publish_year": receipt_date.year - 9,  # Gap == 9 (REJECT)
                        "price": 30000,
                        "quantity": 1,
                    }
                ],
            },
        )
        assert bad_gap.status_code == 400

        # MH10 stock retire on copies_a[2] (without creating PHIEUXULY).
        retire_res = await lib_cli.patch(f"/api/v1/books/copies/{copies_a[2]}/retire")
        assert retire_res.status_code == 200
        assert retire_res.json()["status"] == BookCopyStatus.RETIRED.value

        # Formula (2.4): Borrow copies_a[0] and copies_a[1] 10 days ago (HanTra = borrow + 4 days).
        borrow_date = today - timedelta(days=10)
        expected_due = borrow_date + timedelta(days=4)
        borrow_res = await lib_cli.post(
            "/api/v1/borrows",
            json={
                "reader_id": reader["id"],
                "borrow_date": borrow_date.isoformat(),
                "copy_ids": [copies_a[0], copies_a[1]],
            },
        )
        assert borrow_res.status_code == 201, borrow_res.text
        assert borrow_res.json()["due_date"] == expected_due.isoformat()

        # Mutate `thamso` before return: `SoNgayMuonToiDa=10`, `MucPhatMoiNgay=2000`, `TiLe=0.75`.
        # Historical `HanTra` stays `borrow_date + 4` while return uses the updated rates.
        upd_params = await admin_cli.put(
            "/api/v1/settings",
            json={
                "SoNgayMuonToiDa": 10,
                "MucPhatMoiNgay": 2000,
                "TiLeBoiThuong": 0.75,
            },
        )
        assert upd_params.status_code == 200

        # Formulas (2.5)-(2.9) & (2.11): Return 2 days ago (late = (today-2) - (today-6) = 4 days).
        return_date = today - timedelta(days=2)
        return_res = await lib_cli.post(
            "/api/v1/returns",
            json={
                "reader_id": reader["id"],
                "return_date": return_date.isoformat(),
                "items": [
                    {"copy_id": copies_a[0], "return_condition": ReturnCondition.NORMAL.value},
                    {"copy_id": copies_a[1], "return_condition": ReturnCondition.LOST.value},
                ],
            },
        )
        assert return_res.status_code == 201, return_res.text
        ret_data = return_res.json()
        # Each copy: borrow_days = 8, late_days = 4, late_fine = 4 * 2000 = 8000.
        # Lost copy comp: ROUND_HALF_UP(33334 * 0.75) = ROUND_HALF_UP(25000.5) = 25001!
        # Total period fine (2.8) = 8000 + 8000 + 25001 = 41001; new total debt (2.9) = 41001.
        assert ret_data["applied_fine_rate"] == 2000
        assert ret_data["period_fine_total"] == 41001
        assert ret_data["new_total_debt"] == 41001
        item_by_copy = {it["copy_id"]: it for it in ret_data["items"]}
        assert item_by_copy[copies_a[0]]["borrow_days"] == 8
        assert item_by_copy[copies_a[0]]["late_days"] == 4
        assert item_by_copy[copies_a[0]]["late_fine"] == 8000
        assert item_by_copy[copies_a[0]]["compensation_amount"] == 0
        assert item_by_copy[copies_a[0]]["loss_record_id"] is None
        assert item_by_copy[copies_a[1]]["late_fine"] == 8000
        assert item_by_copy[copies_a[1]]["compensation_amount"] == 25001
        loss_id = item_by_copy[copies_a[1]]["loss_record_id"]
        assert loss_id is not None

        # Mutate `thamso` AGAIN after return and verify MH15 BM9 snapshot is 100% immutable!
        await admin_cli.put(
            "/api/v1/settings",
            json={"MucPhatMoiNgay": 5000, "TiLeBoiThuong": 2.0},
        )
        bm9_res = await lib_cli.get(f"/api/v1/loss-records/{loss_id}")
        assert bm9_res.status_code == 200
        bm9 = bm9_res.json()
        assert bm9["applied_price"] == 33334
        assert bm9["applied_comp_rate"] == 0.75
        assert bm9["compensation_amount"] == 25001
        assert bm9["new_total_debt"] == 41001
        assert bm9["return_date"] == return_date.isoformat()

        # Formula (2.10): Collect partial fine `11.001` -> remaining `30.000`.
        fine_res = await lib_cli.post(
            "/api/v1/fines",
            json={"reader_id": reader["id"], "amount_collected": 11001},
        )
        assert fine_res.status_code == 201
        assert fine_res.json()["debt_before"] == 41001
        assert fine_res.json()["amount_collected"] == 11001
        assert fine_res.json()["remaining_debt"] == 30000

        # Formula (2.12): BM10.1 includes 0-borrow genres (B, C) and 0-borrow months (`0.0%`).
        bm10_1 = (
            await lib_cli.get(
                "/api/v1/reports/borrows-by-genre",
                params={"month": borrow_date.month, "year": borrow_date.year},
            )
        ).json()
        assert bm10_1["total_borrows"] == 2
        assert len(bm10_1["items"]) == 3
        ratios = {it["genre_name"]: (it["borrow_count"], it["ratio"]) for it in bm10_1["items"]}
        assert ratios == {"A": (2, 100.0), "B": (0, 0.0), "C": (0, 0.0)}

        empty_bm10_1 = (
            await lib_cli.get(
                "/api/v1/reports/borrows-by-genre",
                params={"month": 1, "year": 2020},
            )
        ).json()
        assert empty_bm10_1["total_borrows"] == 0
        assert all(it["ratio"] == 0.0 for it in empty_bm10_1["items"])

        # Formula (2.13): BM10.2 overdue report BEFORE return_date vs ON/AFTER return_date.
        # On `return_date - 1 day`: both copies were unreturned and 3 days overdue.
        day_before_return = return_date - timedelta(days=1)
        bm10_2_before = (
            await lib_cli.get(
                "/api/v1/reports/overdue-books",
                params={"report_date": day_before_return.isoformat()},
            )
        ).json()
        assert bm10_2_before["total_overdue"] == 2
        assert all(it["overdue_days"] == 3 for it in bm10_2_before["items"])

        # On `return_date`: both normal & lost copies closed at `return_date` -> 0 overdue!
        bm10_2_on = (
            await lib_cli.get(
                "/api/v1/reports/overdue-books",
                params={"report_date": return_date.isoformat()},
            )
        ).json()
        assert bm10_2_on["total_overdue"] == 0

        # Excel (.xlsx) Unicode export verification for BM10.1 and BM10.2.
        xlsx1_res = await lib_cli.get(
            "/api/v1/reports/borrows-by-genre/export",
            params={"month": borrow_date.month, "year": borrow_date.year},
        )
        assert xlsx1_res.status_code == 200
        assert "filename*=" in xlsx1_res.headers["content-disposition"]
        wb1 = openpyxl.load_workbook(BytesIO(xlsx1_res.content))
        ws1 = wb1.active
        assert ws1 is not None
        assert "BÁO CÁO THỐNG KÊ TÌNH HÌNH MƯỢN SÁCH THEO THỂ LOẠI" in str(ws1["A2"].value)
        assert ws1["B5"].value == "Tên Thể Loại"
        assert ws1["C6"].value == 2
        assert ws1["D6"].number_format == "0.00%"

        xlsx2_res = await lib_cli.get(
            "/api/v1/reports/overdue-books/export",
            params={"report_date": day_before_return.isoformat()},
        )
        assert xlsx2_res.status_code == 200
        wb2 = openpyxl.load_workbook(BytesIO(xlsx2_res.content))
        ws2 = wb2.active
        assert ws2 is not None
        assert "BÁO CÁO THỐNG KÊ SÁCH TRẢ TRỄ" in str(ws2["A2"].value)
        assert ws2["B6"].value == "Nhập Môn Công Nghệ Phần Mềm"
        assert ws2["C6"].number_format == "dd/mm/yyyy"
        assert ws2["D6"].value == 3

        # ON DELETE RESTRICT verification across referenced reader & catalogs.
        assert (await lib_cli.delete(f"/api/v1/readers/{reader['id']}")).status_code == 409
        assert (await admin_cli.delete("/api/v1/catalogs/reader-types/1")).status_code == 409
        assert (await admin_cli.delete("/api/v1/catalogs/genres/1")).status_code == 409
        assert (await admin_cli.delete("/api/v1/catalogs/authors/1")).status_code == 409

        # Live-DB RBAC verification:
        # 1) Revoke YC10 from `"Thủ thư"` -> immediate HTTP 403 on existing Librarian cookie!
        revoke_res = await admin_cli.put(
            "/api/v1/groups/2/permissions",
            json={"permission_ids": [1, 2, 3, 4, 5, 6, 7, 8, 9]},
        )
        assert revoke_res.status_code == 200
        forbidden_report = await lib_cli.get(
            "/api/v1/reports/overdue-books",
            params={"report_date": today.isoformat()},
        )
        assert forbidden_report.status_code == 403
        assert forbidden_report.json()["message"] == Messages.FORBIDDEN

        # 2) Delete Librarian account -> immediate HTTP 401 on existing Librarian cookie!
        del_lib = await admin_cli.delete("/api/v1/accounts/thuthu_e2e")
        assert del_lib.status_code == 200
        stale_me = await lib_cli.get("/api/v1/auth/me")
        assert stale_me.status_code == 401
        assert stale_me.json()["message"] == Messages.SESSION_EXPIRED

        # Verify DB still has 0 phieuxuly for MH10 stock retirement (only 1 for lost return).
        async with session_factory() as verify_db:
            loss_records_total = await verify_db.scalar(
                select(func.count()).select_from(LossDamageRecord)
            )
            assert loss_records_total == 1
            # Confirm Librarian group still exists with 9 permissions (Functions 1..9).
            lib_perms = set(
                (
                    await verify_db.scalars(
                        select(GroupPermission.function_id).where(GroupPermission.group_id == 2)
                    )
                ).all()
            )
            assert lib_perms == {fn.value for fn in FunctionId if fn.value <= 9}
