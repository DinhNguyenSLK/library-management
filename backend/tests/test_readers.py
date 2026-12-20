"""Unit, integration, RBAC, and concurrency tests for Phase 3 Reader Management (YC1–YC3)."""

import asyncio
from datetime import date, timedelta
from decimal import Decimal

from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.pool import NullPool

from app.core.config import get_settings
from app.core.constants import FunctionId, Messages, SystemGroupName
from app.core.errors import AppError
from app.core.security import hash_password
from app.core.timezone import get_today
from app.models import (
    BorrowSlip,
    CardRenewalSlip,
    FineReceipt,
    GroupPermission,
    Reader,
    ReturnSlip,
    UserAccount,
    UserGroup,
)
from app.schemas.readers import RenewalCreateRequest
from app.services import readers_service
from app.services.readers_service import add_months_clamped, calculate_completed_age


async def _login_admin(client: AsyncClient) -> None:
    settings = get_settings()
    res = await client.post(
        "/api/v1/auth/login",
        json={
            "username": settings.default_admin_username,
            "password": settings.default_admin_password,
        },
    )
    assert res.status_code == 200


async def _create_and_login_custom_user(
    client: AsyncClient,
    db_session: AsyncSession,
    *,
    username: str,
    group_name: str,
    function_ids: list[FunctionId],
) -> None:
    group = UserGroup(name=group_name)
    db_session.add(group)
    await db_session.flush()
    for fid in function_ids:
        db_session.add(GroupPermission(group_id=group.id, function_id=fid.value))
    db_session.add(
        UserAccount(
            username=username,
            group_id=group.id,
            full_name=f"Nhân viên {username}",
            password_hash=hash_password("pass12345"),
        )
    )
    await db_session.commit()

    res = await client.post(
        "/api/v1/auth/login",
        json={"username": username, "password": "pass12345"},
    )
    assert res.status_code == 200


# --- Pure Unit Tests: Formulas (2.1), (2.2) & Completed-Year Age ---


def test_calculate_completed_age_exact_and_leap_day_boundaries() -> None:
    """Verify completed-year age ("số năm tròn") including Feb 29 leap-day rules."""
    # Report Table 2.3 example: born 27/09/1978, card created 22/10/2004 -> 26 years.
    assert calculate_completed_age(date(1978, 9, 27), date(2004, 10, 22)) == 26

    # Day before 18th birthday vs exact 18th birthday.
    assert calculate_completed_age(date(2008, 5, 10), date(2026, 5, 9)) == 17
    assert calculate_completed_age(date(2008, 5, 10), date(2026, 5, 10)) == 18

    # Leap-day birthday (Feb 29, 2008) in non-leap year 2026: Feb 28 -> 17, Mar 1 -> 18.
    assert calculate_completed_age(date(2008, 2, 29), date(2026, 2, 28)) == 17
    assert calculate_completed_age(date(2008, 2, 29), date(2026, 3, 1)) == 18
    # Leap year 2024: Feb 29 completes 16 years.
    assert calculate_completed_age(date(2008, 2, 29), date(2024, 2, 29)) == 16


def test_add_months_clamped_formulas_2_1_and_2_2() -> None:
    """Verify calendar-month addition and end-of-month clamping."""
    # Report Table 2.3 example: 22/10/2004 + 6 months = 22/04/2005.
    assert add_months_clamped(date(2004, 10, 22), 6) == date(2005, 4, 22)

    # End-of-month clamping into non-leap February and leap February.
    assert add_months_clamped(date(2026, 8, 31), 6) == date(2027, 2, 28)
    assert add_months_clamped(date(2023, 8, 31), 6) == date(2024, 2, 29)
    assert add_months_clamped(date(2026, 1, 31), 1) == date(2026, 2, 28)


# --- Integration Tests: RBAC Permissions (YC1, YC2, YC3, Lookup) ---


async def test_readers_endpoints_enforce_live_rbac(
    client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    """Verify 401 when logged out and strict YC1/YC2/YC3/lookup RBAC boundaries."""
    assert (await client.get("/api/v1/readers")).status_code == 401
    assert (await client.get("/api/v1/readers/lookup", params={"q": "a"})).status_code == 401

    # YC1-only user can create readers, but cannot search/edit/delete (YC3) or renew (YC2).
    await _create_and_login_custom_user(
        client,
        db_session,
        username="yc1_only",
        group_name="Chỉ lập thẻ",
        function_ids=[FunctionId.CREATE_READER],
    )
    created = await client.post(
        "/api/v1/readers",
        json={
            "full_name": "Ngô Kinh",
            "reader_type_id": 1,
            "birth_date": "1978-09-27",
            "address": "98 Yên Đỗ",
            "email": "nmkhang@yahoo.com",
            "card_created_date": "2004-10-22",
        },
    )
    assert created.status_code == 201
    reader_id = created.json()["id"]

    assert (await client.get("/api/v1/readers")).status_code == 403
    assert (await client.get(f"/api/v1/readers/{reader_id}")).status_code == 403
    assert (await client.get("/api/v1/readers/lookup", params={"q": "Ngô"})).status_code == 403
    assert (
        await client.get(f"/api/v1/readers/{reader_id}/renewal-context")
    ).status_code == 403

    # YC2-only user can lookup and renew, but gets 403 on YC1 and YC3 routes.
    await _create_and_login_custom_user(
        client,
        db_session,
        username="yc2_only",
        group_name="Chỉ gia hạn",
        function_ids=[FunctionId.RENEW_READER],
    )
    assert (await client.get("/api/v1/readers/lookup", params={"q": "Ngô"})).status_code == 200
    assert (
        await client.get(f"/api/v1/readers/{reader_id}/renewal-context")
    ).status_code == 200
    assert (await client.get("/api/v1/readers")).status_code == 403
    assert (
        await client.post(
            "/api/v1/readers",
            json={
                "full_name": "Bị chặn",
                "reader_type_id": 1,
                "birth_date": "2000-01-01",
                "address": "TP.HCM",
                "email": "block@example.com",
                "card_created_date": "2026-01-01",
            },
        )
    ).status_code == 403

    # YC8-only user can access /readers/lookup (needed by MH16).
    await _create_and_login_custom_user(
        client,
        db_session,
        username="yc8_only",
        group_name="Chỉ thu phạt",
        function_ids=[FunctionId.COLLECT_FINES],
    )
    assert (
        await client.get("/api/v1/readers/lookup", params={"q": str(reader_id)})
    ).status_code == 200

    # Default Librarian group has YC1, YC2, YC3 -> full Reader Management access.
    librarian_group = await db_session.scalar(
        select(UserGroup).where(UserGroup.name == SystemGroupName.LIBRARIAN.value)
    )
    assert librarian_group is not None
    db_session.add(
        UserAccount(
            username="thuthu_readers",
            group_id=librarian_group.id,
            full_name="Trần Thị Mai",
            password_hash=hash_password("lib12345"),
        )
    )
    await db_session.commit()
    await client.post(
        "/api/v1/auth/login",
        json={"username": "thuthu_readers", "password": "lib12345"},
    )
    assert (await client.get("/api/v1/readers")).status_code == 200


# --- Integration Tests: MH05 Create Reader (YC1, BM1, "QĐ1") ---


async def test_create_reader_validation_and_dynamic_thamso(client: AsyncClient) -> None:
    """Verify Table 2.3 example, "QĐ1" boundaries, validation errors, and dynamic THAMSO."""
    await _login_admin(client)
    today = get_today()

    # Exact Table 2.3 report example.
    res = await client.post(
        "/api/v1/readers",
        json={
            "full_name": "  Ngô Kinh  ",
            "reader_type_id": 1,
            "birth_date": "1978-09-27",
            "address": "  98 Yên Đỗ  ",
            "email": "  nmkhang@yahoo.com  ",
            "card_created_date": "2004-10-22",
        },
    )
    assert res.status_code == 201
    body = res.json()
    assert body["full_name"] == "Ngô Kinh"
    assert body["reader_type_name"] == "X"
    assert body["address"] == "98 Yên Đỗ"
    assert body["email"] == "nmkhang@yahoo.com"
    assert body["card_created_date"] == "2004-10-22"
    assert body["card_expiry_date"] == "2005-04-22"
    assert body["total_debt"] == 0
    first_reader_id = body["id"]

    # Boundary age 17 (day before 18th birthday) rejected; exact 18 accepted; exact 55 accepted;
    # 56 rejected.
    base_created = date(2026, 3, 15)
    assert (
        await client.post(
            "/api/v1/readers",
            json={
                "full_name": "Chưa đủ tuổi",
                "reader_type_id": 1,
                "birth_date": "2008-03-16",
                "address": "123 Lê Lợi",
                "email": "young@example.com",
                "card_created_date": base_created.isoformat(),
            },
        )
    ).status_code == 400

    age_18_res = await client.post(
        "/api/v1/readers",
        json={
            "full_name": "Đủ 18 tuổi",
            "reader_type_id": 2,
            "birth_date": "2008-03-15",
            "address": "123 Lê Lợi",
            "email": "age18@example.com",
            "card_created_date": base_created.isoformat(),
        },
    )
    assert age_18_res.status_code == 201

    age_55_res = await client.post(
        "/api/v1/readers",
        json={
            "full_name": "Đủ 55 tuổi",
            "reader_type_id": 1,
            "birth_date": "1971-03-15",
            "address": "123 Lê Lợi",
            "email": "age55@example.com",
            "card_created_date": base_created.isoformat(),
        },
    )
    assert age_55_res.status_code == 201

    assert (
        await client.post(
            "/api/v1/readers",
            json={
                "full_name": "Quá 55 tuổi",
                "reader_type_id": 1,
                "birth_date": "1970-03-15",
                "address": "123 Lê Lợi",
                "email": "age56@example.com",
                "card_created_date": base_created.isoformat(),
            },
        )
    ).status_code == 400

    # Future card_created_date, birth_date > card_created_date, invalid email, unknown type -> 400.
    tomorrow = (today + timedelta(days=1)).isoformat()
    for bad_payload in (
        {
            "full_name": "Ngày tương lai",
            "reader_type_id": 1,
            "birth_date": "2000-01-01",
            "address": "TP.HCM",
            "email": "future@example.com",
            "card_created_date": tomorrow,
        },
        {
            "full_name": "Sinh sau lập thẻ",
            "reader_type_id": 1,
            "birth_date": "2026-03-20",
            "address": "TP.HCM",
            "email": "after@example.com",
            "card_created_date": "2026-03-15",
        },
        {
            "full_name": "Email sai",
            "reader_type_id": 1,
            "birth_date": "2000-01-01",
            "address": "TP.HCM",
            "email": "not-an-email",
            "card_created_date": "2026-03-15",
        },
        {
            "full_name": "Loại không tồn tại",
            "reader_type_id": 9999,
            "birth_date": "2000-01-01",
            "address": "TP.HCM",
            "email": "type@example.com",
            "card_created_date": "2026-03-15",
        },
        {
            "full_name": "   ",
            "reader_type_id": 1,
            "birth_date": "2000-01-01",
            "address": "TP.HCM",
            "email": "blank@example.com",
            "card_created_date": "2026-03-15",
        },
    ):
        assert (await client.post("/api/v1/readers", json=bad_payload)).status_code == 400

    # Update live THAMSO: TuoiToiThieu=16, ThoiHanThe=12 -> applies to new card, old card untouched.
    assert (
        await client.put(
            "/api/v1/settings",
            json={"TuoiToiThieu": 16, "ThoiHanThe": 12},
        )
    ).status_code == 200

    age_16_res = await client.post(
        "/api/v1/readers",
        json={
            "full_name": "Học sinh 16 tuổi",
            "reader_type_id": 1,
            "birth_date": "2010-01-01",
            "address": "TP.HCM",
            "email": "hs16@example.com",
            "card_created_date": "2026-01-15",
        },
    )
    assert age_16_res.status_code == 201
    assert age_16_res.json()["card_expiry_date"] == "2027-01-15"

    # Historical card expiry remains untouched (2005-04-22).
    old_detail = await client.get(f"/api/v1/readers/{first_reader_id}")
    assert old_detail.json()["card_expiry_date"] == "2005-04-22"


# --- Integration Tests: MH04 Search (5 AND Filters) & Lookup ---


async def test_search_readers_five_and_filters_and_lookup(
    client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    """Verify all 5 AND filters on GET /readers and exact-ID/name rules on GET /readers/lookup."""
    await _login_admin(client)
    today = get_today()

    r_valid_debt = Reader(
        full_name="Nguyễn Văn An",
        reader_type_id=1,
        birth_date=date(2000, 1, 1),
        address="Quận 1",
        email="an@example.com",
        card_created_date=today - timedelta(days=10),
        card_expiry_date=today,  # Boundary: expiry == today is still "valid" ("Còn hạn").
        total_debt=Decimal("5000"),
    )
    r_expired_nodebt = Reader(
        full_name="Nguyễn Thị Bình 100%",
        reader_type_id=2,
        birth_date=date(1998, 6, 15),
        address="Quận 3",
        email="binh@example.com",
        card_created_date=today - timedelta(days=200),
        card_expiry_date=today - timedelta(days=1),  # Expired.
        total_debt=Decimal("0"),
    )
    r_valid_nodebt = Reader(
        full_name="Trần Minh Châu",
        reader_type_id=1,
        birth_date=date(1995, 4, 20),
        address="Quận 5",
        email="chau@example.com",
        card_created_date=today - timedelta(days=5),
        card_expiry_date=today + timedelta(days=175),
        total_debt=Decimal("0"),
    )
    db_session.add_all([r_valid_debt, r_expired_nodebt, r_valid_nodebt])
    await db_session.commit()

    # Empty filters return all 3 readers.
    all_res = await client.get("/api/v1/readers")
    assert all_res.status_code == 200
    assert all_res.json()["total"] == 3

    # Filter by card_status = valid (includes expiry == today) vs expired.
    valid_res = await client.get("/api/v1/readers", params={"card_status": "valid"})
    assert {item["id"] for item in valid_res.json()["items"]} == {
        r_valid_debt.id,
        r_valid_nodebt.id,
    }
    expired_res = await client.get("/api/v1/readers", params={"card_status": "expired"})
    assert [item["id"] for item in expired_res.json()["items"]] == [r_expired_nodebt.id]

    # Filter by debt_status.
    debt_res = await client.get("/api/v1/readers", params={"debt_status": "has_debt"})
    assert [item["id"] for item in debt_res.json()["items"]] == [r_valid_debt.id]
    nodebt_res = await client.get("/api/v1/readers", params={"debt_status": "no_debt"})
    assert {item["id"] for item in nodebt_res.json()["items"]} == {
        r_expired_nodebt.id,
        r_valid_nodebt.id,
    }

    # Case-insensitive substring + literal `%` wildcard escaping.
    pct_res = await client.get("/api/v1/readers", params={"full_name": "100%"})
    assert [item["id"] for item in pct_res.json()["items"]] == [r_expired_nodebt.id]

    # Combined 5-criteria AND filter.
    combo_res = await client.get(
        "/api/v1/readers",
        params={
            "reader_id": r_valid_debt.id,
            "full_name": "nguyễn",
            "reader_type_id": 1,
            "card_status": "valid",
            "debt_status": "has_debt",
        },
    )
    assert combo_res.json()["total"] == 1
    assert combo_res.json()["items"][0]["id"] == r_valid_debt.id

    # Invalid integer range on reader_id returns 422.
    assert (await client.get("/api/v1/readers", params={"reader_id": 0})).status_code == 422
    assert (
        await client.get("/api/v1/readers", params={"reader_id": 2_147_483_648})
    ).status_code == 422

    # Lookup: numeric query matches exact MaDocGia only; text matches HoTen substring; blank -> [].
    by_id = await client.get("/api/v1/readers/lookup", params={"q": str(r_valid_debt.id)})
    assert [item["id"] for item in by_id.json()["items"]] == [r_valid_debt.id]

    by_name = await client.get("/api/v1/readers/lookup", params={"q": "nguyễn"})
    assert len(by_name.json()["items"]) == 2

    blank_lookup = await client.get("/api/v1/readers/lookup", params={"q": "   "})
    assert blank_lookup.json()["items"] == []


# --- Integration Tests: MH06 Update & MH07 Hard Delete with ON DELETE RESTRICT ---


async def test_update_reader_and_delete_on_delete_restrict(
    client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    """Verify MH06 immutable-field protection and MH07 RESTRICT checks across all 4 slip tables."""
    await _login_admin(client)

    created = await client.post(
        "/api/v1/readers",
        json={
            "full_name": "Lê Quốc Hùng",
            "reader_type_id": 1,
            "birth_date": "1995-05-05",
            "address": "10 Hai Bà Trưng",
            "email": "hung@example.com",
            "card_created_date": "2025-01-10",
        },
    )
    assert created.status_code == 201
    rid = created.json()["id"]

    # Detail shows can_delete=True with zero transaction counts.
    detail = await client.get(f"/api/v1/readers/{rid}")
    assert detail.status_code == 200
    assert detail.json()["can_delete"] is True
    assert detail.json()["transaction_counts"] == {
        "renewals": 0,
        "borrows": 0,
        "returns": 0,
        "fines": 0,
    }

    # MH06: Update 5 editable fields; card_created_date, card_expiry_date, total_debt preserved.
    updated = await client.put(
        f"/api/v1/readers/{rid}",
        json={
            "full_name": "  Lê Quốc Hùng (Sửa) ",
            "reader_type_id": 2,
            "birth_date": "1996-06-06",
            "address": "20 Nguyễn Huệ",
            "email": "hung.new@example.com",
        },
    )
    assert updated.status_code == 200
    assert updated.json()["full_name"] == "Lê Quốc Hùng (Sửa)"
    assert updated.json()["reader_type_id"] == 2
    assert updated.json()["reader_type_name"] == "Y"
    assert updated.json()["card_created_date"] == "2025-01-10"
    assert updated.json()["card_expiry_date"] == "2025-07-10"
    assert updated.json()["total_debt"] == 0

    # MH06 "QĐ1" check against card_created_date (2025-01-10): birth 2010 -> age 14 -> 400.
    bad_age_put = await client.put(
        f"/api/v1/readers/{rid}",
        json={
            "full_name": "Lê Quốc Hùng",
            "reader_type_id": 2,
            "birth_date": "2010-01-01",
            "address": "20 Nguyễn Huệ",
            "email": "hung.new@example.com",
        },
    )
    assert bad_age_put.status_code == 400

    # MH07: Unreferenced reader deletes cleanly.
    deleted = await client.delete(f"/api/v1/readers/{rid}")
    assert deleted.status_code == 200
    assert deleted.json()["message"] == Messages.READER_DELETE_SUCCESS
    assert (await client.get(f"/api/v1/readers/{rid}")).status_code == 404
    assert (await client.delete(f"/api/v1/readers/{rid}")).status_code == 404

    # Verify ON DELETE RESTRICT blocks deletion for a reader with transactions in all 4 tables.
    r_tx = Reader(
        full_name="Độc giả có giao dịch",
        reader_type_id=1,
        birth_date=date(1995, 1, 1),
        address="TP.HCM",
        email="tx@example.com",
        card_created_date=date(2025, 1, 1),
        card_expiry_date=date(2025, 7, 1),
        total_debt=Decimal("1000"),
    )
    db_session.add(r_tx)
    await db_session.flush()
    db_session.add_all(
        [
            CardRenewalSlip(
                reader_id=r_tx.id,
                renewal_date=date(2025, 8, 1),
                old_expiry_date=date(2025, 7, 1),
                new_expiry_date=date(2026, 2, 1),
            ),
            BorrowSlip(
                reader_id=r_tx.id,
                borrow_date=date(2025, 8, 2),
                due_date=date(2025, 8, 6),
            ),
            ReturnSlip(
                reader_id=r_tx.id,
                return_date=date(2025, 8, 8),
                applied_fine_rate=Decimal("1000"),
                period_fine_total=Decimal("2000"),
                new_total_debt=Decimal("2000"),
            ),
            FineReceipt(
                reader_id=r_tx.id,
                collection_date=date(2025, 8, 9),
                debt_before=Decimal("2000"),
                amount_collected=Decimal("1000"),
                remaining_debt=Decimal("1000"),
            ),
        ]
    )
    await db_session.commit()

    tx_detail = await client.get(f"/api/v1/readers/{r_tx.id}")
    assert tx_detail.status_code == 200
    assert tx_detail.json()["can_delete"] is False
    assert tx_detail.json()["transaction_counts"] == {
        "renewals": 1,
        "borrows": 1,
        "returns": 1,
        "fines": 1,
    }

    blocked = await client.delete(f"/api/v1/readers/{r_tx.id}")
    assert blocked.status_code == 409
    assert blocked.json()["code"] == "READER_HAS_TRANSACTIONS"
    assert blocked.json()["message"] == Messages.READER_DELETE_RESTRICTED
    assert blocked.json()["details"]["transaction_counts"] == {
        "renewals": 1,
        "borrows": 1,
        "returns": 1,
        "fines": 1,
    }


# --- Integration & Concurrency Tests: MH08 Renew Reader Card (YC2, BM2, "QĐ2") ---


async def test_renew_reader_card_flows_and_validations(client: AsyncClient) -> None:
    """Verify MH08 context, "QĐ2" age/date checks, early-renewal 409 handshake, and BM2."""
    await _login_admin(client)
    today = get_today()

    # Create a reader born 1971-02-01 with card created 2025-01-15 (expired 2025-07-15).
    created = await client.post(
        "/api/v1/readers",
        json={
            "full_name": "Phạm Văn Cường",
            "reader_type_id": 1,
            "birth_date": "1971-02-01",
            "address": "45 Pasteur",
            "email": "cuong@example.com",
            "card_created_date": "2025-01-15",
        },
    )
    assert created.status_code == 201
    rid = created.json()["id"]

    ctx = await client.get(f"/api/v1/readers/{rid}/renewal-context")
    assert ctx.status_code == 200
    assert ctx.json()["reader"]["card_expiry_date"] == "2025-07-15"
    assert ctx.json()["last_renewal_date"] is None
    assert ctx.json()["params"] == {
        "min_age": 18,
        "max_age": 55,
        "card_validity_months": 6,
    }

    # Date checks: before card_created_date -> 400; future -> 400.
    assert (
        await client.post(
            f"/api/v1/readers/{rid}/renewals",
            json={"renewal_date": "2025-01-14", "confirmed": False},
        )
    ).status_code == 400
    assert (
        await client.post(
            f"/api/v1/readers/{rid}/renewals",
            json={"renewal_date": (today + timedelta(days=1)).isoformat(), "confirmed": False},
        )
    ).status_code == 400

    # Expired card renewal (2025-08-31 > 2025-07-15) succeeds without confirmation + clamps to Feb!
    r1 = await client.post(
        f"/api/v1/readers/{rid}/renewals",
        json={"renewal_date": "2025-08-31", "confirmed": False},
    )
    assert r1.status_code == 201
    assert r1.json()["old_expiry_date"] == "2025-07-15"
    assert r1.json()["new_expiry_date"] == "2026-02-28"

    # Cannot renew with a date earlier than last_renewal_date (2025-08-31).
    assert (
        await client.post(
            f"/api/v1/readers/{rid}/renewals",
            json={"renewal_date": "2025-08-30", "confirmed": True},
        )
    ).status_code == 400

    # Early renewal (2025-12-01 <= 2026-02-28) without confirmed=True returns 409 + days_lost!
    early_unconfirmed = await client.post(
        f"/api/v1/readers/{rid}/renewals",
        json={"renewal_date": "2025-12-01", "confirmed": False},
    )
    assert early_unconfirmed.status_code == 409
    assert early_unconfirmed.json()["code"] == "RENEWAL_CONFIRMATION_REQUIRED"
    assert early_unconfirmed.json()["details"]["old_expiry_date"] == "2026-02-28"
    assert early_unconfirmed.json()["details"]["new_expiry_date"] == "2026-06-01"
    assert early_unconfirmed.json()["details"]["days_lost"] == (
        date(2026, 2, 28) - date(2025, 12, 1)
    ).days

    # Confirming early renewal succeeds and updates DOCGIA.NgayHetHan.
    early_confirmed = await client.post(
        f"/api/v1/readers/{rid}/renewals",
        json={"renewal_date": "2025-12-01", "confirmed": True},
    )
    assert early_confirmed.status_code == 201
    assert early_confirmed.json()["old_expiry_date"] == "2026-02-28"
    assert early_confirmed.json()["new_expiry_date"] == "2026-06-01"

    # Boundary: renewal_date == old_expiry_date still requires confirmation (days_lost=0).
    same_day = await client.post(
        f"/api/v1/readers/{rid}/renewals",
        json={"renewal_date": "2026-06-01", "confirmed": False},
    )
    assert same_day.status_code == 409
    assert same_day.json()["details"]["days_lost"] == 0

    # "QĐ2" age bound check: lower max_age to 54 so reader born 1971-02-01 (age 55 on 2026-06-01)
    # is rejected on renewal!
    assert (await client.put("/api/v1/settings", json={"TuoiToiDa": 54})).status_code == 200
    age_rejected = await client.post(
        f"/api/v1/readers/{rid}/renewals",
        json={"renewal_date": "2026-06-01", "confirmed": True},
    )
    assert age_rejected.status_code == 400
    assert age_rejected.json()["code"] == "INVALID_READER_AGE"


async def test_concurrent_card_renewals_serialize_and_detect_early_renewal(
    migrate_test_database: str,
    db_session: AsyncSession,
) -> None:
    """Two simultaneous unconfirmed renewals on an expired card must allow ONLY one directly.

    The second transaction blocks on `DOCGIA FOR UPDATE`, reads the first worker's updated
    `NgayHetHan`, detects `NgayGiaHan <= NgayHetHanCu`, and returns 409 confirmation required.
    """
    reader = Reader(
        full_name="Độc giả gia hạn đồng thời",
        reader_type_id=1,
        birth_date=date(1998, 5, 10),
        address="TP.HCM",
        email="concurrent@example.com",
        card_created_date=date(2025, 1, 1),
        card_expiry_date=date(2025, 7, 1),
        total_debt=Decimal("0"),
    )
    db_session.add(reader)
    await db_session.commit()
    reader_id = reader.id

    engine = create_async_engine(migrate_test_database, poolclass=NullPool)
    session_factory = async_sessionmaker(
        bind=engine,
        class_=AsyncSession,
        expire_on_commit=False,
        autoflush=False,
    )

    async def attempt_unconfirmed_renewal() -> tuple[str, str]:
        async with session_factory() as session:
            try:
                res = await readers_service.renew_reader_card(
                    session,
                    reader_id,
                    RenewalCreateRequest(renewal_date=date(2026, 2, 1), confirmed=False),
                )
                return ("created", res.new_expiry_date.isoformat())
            except AppError as exc:
                assert exc.status_code == 409
                assert exc.code == "RENEWAL_CONFIRMATION_REQUIRED"
                return ("needs_confirm", str(exc.details["old_expiry_date"]))

    try:
        outcomes = await asyncio.gather(
            attempt_unconfirmed_renewal(),
            attempt_unconfirmed_renewal(),
        )
        assert sorted(outcomes) == [
            ("created", "2026-08-01"),
            ("needs_confirm", "2026-08-01"),
        ]

        # Exactly 1 renewal slip persisted, and DOCGIA.NgayHetHan == 2026-08-01.
        async with session_factory() as verify_session:
            slips = (
                await verify_session.scalars(
                    select(CardRenewalSlip).where(CardRenewalSlip.reader_id == reader_id)
                )
            ).all()
            assert len(slips) == 1
            assert slips[0].old_expiry_date == date(2025, 7, 1)
            assert slips[0].new_expiry_date == date(2026, 8, 1)

            refreshed = await verify_session.get(Reader, reader_id)
            assert refreshed is not None
            assert refreshed.card_expiry_date == date(2026, 8, 1)
    finally:
        await engine.dispose()
