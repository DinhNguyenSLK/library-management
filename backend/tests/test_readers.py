"""Unit, integration, RBAC, and concurrency tests for Phase 3 Reader Management (YC1–YC3)."""

import asyncio
from datetime import date, timedelta
from decimal import Decimal

from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.pool import NullPool

from app.core.constants import FunctionId, Messages, SystemGroupName
from app.core.errors import AppError
from app.core.security import hash_password
from app.core.timezone import get_today
from app.models import (
    BorrowSlip,
    CardRenewalSlip,
    FineReceipt,
    Reader,
    ReturnSlip,
    UserAccount,
    UserGroup,
)
from app.schemas.readers import (
    ReaderUpdateRequest,
    RenewalCreateRequest,
    RenewalUpdateRequest,
)
from app.services import readers_service
from app.services.readers_service import add_months_clamped, calculate_completed_age
from tests.helpers import (
    create_and_login_custom_user as _create_and_login_custom_user,
)
from tests.helpers import (
    login_admin as _login_admin,
)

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
    # 56 rejected. Use dynamic `ref_year = today.year - 1` so dates are always `<= today`.
    ref_year = today.year - 1
    base_created = date(ref_year, 3, 15)
    assert (
        await client.post(
            "/api/v1/readers",
            json={
                "full_name": "Chưa đủ tuổi",
                "reader_type_id": 1,
                "birth_date": date(ref_year - 18, 3, 16).isoformat(),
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
            "birth_date": date(ref_year - 18, 3, 15).isoformat(),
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
            "birth_date": date(ref_year - 55, 3, 15).isoformat(),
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
                "birth_date": date(ref_year - 56, 3, 15).isoformat(),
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
            "birth_date": date(ref_year - 25, 1, 1).isoformat(),
            "address": "TP.HCM",
            "email": "future@example.com",
            "card_created_date": tomorrow,
        },
        {
            "full_name": "Sinh sau lập thẻ",
            "reader_type_id": 1,
            "birth_date": date(ref_year, 3, 20).isoformat(),
            "address": "TP.HCM",
            "email": "after@example.com",
            "card_created_date": base_created.isoformat(),
        },
        {
            "full_name": "Email sai",
            "reader_type_id": 1,
            "birth_date": date(ref_year - 25, 1, 1).isoformat(),
            "address": "TP.HCM",
            "email": "not-an-email",
            "card_created_date": base_created.isoformat(),
        },
        {
            "full_name": "Loại không tồn tại",
            "reader_type_id": 9999,
            "birth_date": date(ref_year - 25, 1, 1).isoformat(),
            "address": "TP.HCM",
            "email": "type@example.com",
            "card_created_date": base_created.isoformat(),
        },
        {
            "full_name": "   ",
            "reader_type_id": 1,
            "birth_date": date(ref_year - 25, 1, 1).isoformat(),
            "address": "TP.HCM",
            "email": "blank@example.com",
            "card_created_date": base_created.isoformat(),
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

    age_16_created = date(ref_year, 1, 15)
    age_16_res = await client.post(
        "/api/v1/readers",
        json={
            "full_name": "Học sinh 16 tuổi",
            "reader_type_id": 1,
            "birth_date": date(ref_year - 16, 1, 1).isoformat(),
            "address": "TP.HCM",
            "email": "hs16@example.com",
            "card_created_date": age_16_created.isoformat(),
        },
    )
    assert age_16_res.status_code == 201
    assert age_16_res.json()["card_expiry_date"] == date(ref_year + 1, 1, 15).isoformat()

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

    # Anchor all test dates dynamically to `base_year = today.year - 2` so every date including
    # `date(base_year + 1, 6, 1)` is strictly `<= today` regardless of machine clock.
    base_year = today.year - 2
    birth_date = date(base_year - 54, 2, 1)  # Age 53 on base_year-01-15; age 55 on (base+1)-06-01
    created_date = date(base_year, 1, 15)
    initial_expiry = date(base_year, 7, 15)
    aug_31 = date(base_year, 8, 31)
    clamped_feb_expiry = add_months_clamped(aug_31, 6)
    dec_1 = date(base_year, 12, 1)
    june_1_next = date(base_year + 1, 6, 1)

    created = await client.post(
        "/api/v1/readers",
        json={
            "full_name": "Phạm Văn Cường",
            "reader_type_id": 1,
            "birth_date": birth_date.isoformat(),
            "address": "45 Pasteur",
            "email": "cuong@example.com",
            "card_created_date": created_date.isoformat(),
        },
    )
    assert created.status_code == 201
    rid = created.json()["id"]

    ctx = await client.get(f"/api/v1/readers/{rid}/renewal-context")
    assert ctx.status_code == 200
    assert ctx.json()["reader"]["card_expiry_date"] == initial_expiry.isoformat()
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
            json={
                "renewal_date": (created_date - timedelta(days=1)).isoformat(),
                "confirmed": False,
            },
        )
    ).status_code == 400
    assert (
        await client.post(
            f"/api/v1/readers/{rid}/renewals",
            json={"renewal_date": (today + timedelta(days=1)).isoformat(), "confirmed": False},
        )
    ).status_code == 400

    # Expired card renewal (Aug 31 > Jul 15) succeeds without confirmation + clamps to Feb!
    r1 = await client.post(
        f"/api/v1/readers/{rid}/renewals",
        json={"renewal_date": aug_31.isoformat(), "confirmed": False},
    )
    assert r1.status_code == 201
    assert r1.json()["old_expiry_date"] == initial_expiry.isoformat()
    assert r1.json()["new_expiry_date"] == clamped_feb_expiry.isoformat()

    # Cannot renew with a date earlier than last_renewal_date (Aug 31).
    assert (
        await client.post(
            f"/api/v1/readers/{rid}/renewals",
            json={"renewal_date": (aug_31 - timedelta(days=1)).isoformat(), "confirmed": True},
        )
    ).status_code == 400

    # Early renewal (Dec 1 <= Feb end) stacks from old_expiry_date (clamped_feb_expiry + 6 months)!
    stacked_after_feb = add_months_clamped(clamped_feb_expiry, 6)
    early_stacked = await client.post(
        f"/api/v1/readers/{rid}/renewals",
        json={
            "renewal_date": dec_1.isoformat(),
            "confirmed": True,
            "expected_old_expiry_date": clamped_feb_expiry.isoformat(),
        },
    )
    assert early_stacked.status_code == 201
    assert early_stacked.json()["old_expiry_date"] == clamped_feb_expiry.isoformat()
    assert early_stacked.json()["new_expiry_date"] == stacked_after_feb.isoformat()

    # Stale expected_old_expiry_date triggers 409 RENEWAL_CONFIRMATION_REQUIRED.
    stale_expected = await client.post(
        f"/api/v1/readers/{rid}/renewals",
        json={
            "renewal_date": june_1_next.isoformat(),
            "confirmed": True,
            "expected_old_expiry_date": clamped_feb_expiry.isoformat(),
        },
    )
    assert stale_expected.status_code == 409
    assert stale_expected.json()["code"] == "RENEWAL_CONFIRMATION_REQUIRED"
    assert stale_expected.json()["details"]["old_expiry_date"] == stacked_after_feb.isoformat()

    # "QĐ2" age bound check: lower max_age to 54 so reader (age 55 on june_1_next) is rejected!
    assert (await client.put("/api/v1/settings", json={"TuoiToiDa": 54})).status_code == 200
    age_rejected = await client.post(
        f"/api/v1/readers/{rid}/renewals",
        json={"renewal_date": june_1_next.isoformat(), "confirmed": True},
    )
    assert age_rejected.status_code == 400
    assert age_rejected.json()["code"] == "INVALID_READER_AGE"


async def test_concurrent_card_renewals_serialize_and_detect_non_extension(
    migrate_test_database: str,
    db_session: AsyncSession,
) -> None:
    """Two simultaneous renewals with same `expected_old_expiry_date` serialize on `FOR UPDATE`.

    The winner extends the expired card; the loser sees `old_expiry_date` changed and receives
    `409 RENEWAL_CONFIRMATION_REQUIRED` instead of accidentally double-stacking.
    """
    today = get_today()
    card_created = today - timedelta(days=300)
    initial_expiry = add_months_clamped(card_created, 6)
    renewal_day = today
    expected_new_expiry = add_months_clamped(renewal_day, 6)

    reader = Reader(
        full_name="Độc giả gia hạn đồng thời",
        reader_type_id=1,
        birth_date=date(today.year - 28, 5, 10),
        address="TP.HCM",
        email="concurrent@example.com",
        card_created_date=card_created,
        card_expiry_date=initial_expiry,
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
    barrier = asyncio.Barrier(2)

    async def attempt_same_day_renewal() -> tuple[str, str]:
        async with session_factory() as session:
            await barrier.wait()
            try:
                res = await readers_service.renew_reader_card(
                    session,
                    reader_id,
                    RenewalCreateRequest(
                        renewal_date=renewal_day,
                        confirmed=True,
                        expected_old_expiry_date=initial_expiry,
                    ),
                )
                return ("created", res.new_expiry_date.isoformat())
            except AppError as exc:
                assert exc.status_code == 409
                assert exc.code == "RENEWAL_CONFIRMATION_REQUIRED"
                return ("stale_conflict", str(exc.details["old_expiry_date"]))

    try:
        outcomes = await asyncio.gather(
            attempt_same_day_renewal(),
            attempt_same_day_renewal(),
        )
        assert sorted(outcomes) == [
            ("created", expected_new_expiry.isoformat()),
            ("stale_conflict", expected_new_expiry.isoformat()),
        ]

        # Exactly 1 renewal slip persisted, and DOCGIA.NgayHetHan == expected_new_expiry.
        async with session_factory() as verify_session:
            slips = (
                await verify_session.scalars(
                    select(CardRenewalSlip).where(CardRenewalSlip.reader_id == reader_id)
                )
            ).all()
            assert len(slips) == 1
            assert slips[0].old_expiry_date == initial_expiry
            assert slips[0].new_expiry_date == expected_new_expiry

            refreshed = await verify_session.get(Reader, reader_id)
            assert refreshed is not None
            assert refreshed.card_expiry_date == expected_new_expiry
    finally:
        await engine.dispose()


async def test_concurrent_card_renewals_detect_stale_confirmation_409(
    migrate_test_database: str,
    db_session: AsyncSession,
) -> None:
    """Concurrent renewal changing `old_expiry_date` forces `409 RENEWAL_CONFIRMATION_REQUIRED`."""
    today = get_today()
    card_created = today - timedelta(days=300)
    initial_expiry = add_months_clamped(card_created, 6)
    first_renewal_day = today - timedelta(days=15)
    first_new_expiry = add_months_clamped(first_renewal_day, 6)
    second_renewal_day = today
    # Under stacked logic, `second_renewal_day <= first_new_expiry` stacks from `first_new_expiry`.
    second_new_expiry = add_months_clamped(first_new_expiry, 6)

    reader = Reader(
        full_name="Độc giả xác nhận gia hạn đồng thời",
        reader_type_id=1,
        birth_date=date(today.year - 28, 5, 10),
        address="TP.HCM",
        email="concurrent_confirm@example.com",
        card_created_date=card_created,
        card_expiry_date=initial_expiry,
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
    lock_acquired = asyncio.Event()

    async def worker_first_locks_and_renews() -> str:
        async with session_factory() as session:
            # Acquire `DOCGIA FOR UPDATE` first so worker 2 genuinely blocks on the row lock.
            locked = await session.scalar(
                select(Reader).where(Reader.id == reader_id).with_for_update()
            )
            assert locked is not None
            lock_acquired.set()
            await asyncio.sleep(0.05)
            res = await readers_service.renew_reader_card(
                session,
                reader_id,
                RenewalCreateRequest(renewal_date=first_renewal_day, confirmed=False),
            )
            return res.new_expiry_date.isoformat()

    async def worker_stale_confirmed_renewal() -> tuple[int, str, dict]:
        await lock_acquired.wait()
        async with session_factory() as session:
            try:
                await readers_service.renew_reader_card(
                    session,
                    reader_id,
                    RenewalCreateRequest(
                        renewal_date=second_renewal_day,
                        confirmed=True,
                        expected_old_expiry_date=initial_expiry,
                    ),
                )
            except AppError as exc:
                return exc.status_code, exc.code, exc.details
            raise AssertionError("Expected stale confirmation to fail with 409")

    try:
        first_result, second_result = await asyncio.gather(
            worker_first_locks_and_renews(),
            worker_stale_confirmed_renewal(),
        )
        assert first_result == first_new_expiry.isoformat()
        status_code, err_code, details = second_result
        assert status_code == 409
        assert err_code == "RENEWAL_CONFIRMATION_REQUIRED"
        assert details["old_expiry_date"] == first_new_expiry.isoformat()
        assert details["new_expiry_date"] == second_new_expiry.isoformat()

        async with session_factory() as verify_session:
            slips = (
                await verify_session.scalars(
                    select(CardRenewalSlip).where(CardRenewalSlip.reader_id == reader_id)
                )
            ).all()
            assert len(slips) == 1
    finally:
        await engine.dispose()


async def test_check_duplicate_readers_and_disambiguation_fields(
    client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    """Verify `POST /readers/check-duplicate` RBAC/matching and `birth_date`/`email` fields."""
    today = get_today()
    birth_date = date(today.year - 24, 3, 15).isoformat()
    created_date = today.isoformat()

    # Unauthenticated check-duplicate is rejected with 401.
    assert (
        await client.post(
            "/api/v1/readers/check-duplicate",
            json={
                "full_name": "Nguyễn Văn An",
                "birth_date": birth_date,
                "email": "an.nguyen@example.com",
            },
        )
    ).status_code == 401

    # YC2-only user lacks YC1 (CREATE_READER) -> 403.
    await _create_and_login_custom_user(
        client,
        db_session,
        username="yc2_dup_check",
        group_name="Chỉ gia hạn trùng",
        function_ids=[FunctionId.RENEW_READER],
    )
    assert (
        await client.post(
            "/api/v1/readers/check-duplicate",
            json={
                "full_name": "Nguyễn Văn An",
                "birth_date": birth_date,
                "email": "an.nguyen@example.com",
            },
        )
    ).status_code == 403

    # YC1-only user can call check-duplicate and create readers.
    await _create_and_login_custom_user(
        client,
        db_session,
        username="yc1_dup_check",
        group_name="Chỉ lập thẻ trùng",
        function_ids=[FunctionId.CREATE_READER],
    )
    empty_res = await client.post(
        "/api/v1/readers/check-duplicate",
        json={
            "full_name": "Nguyễn Văn An",
            "birth_date": birth_date,
            "email": "an.nguyen@example.com",
        },
    )
    assert empty_res.status_code == 200
    assert empty_res.json() == {"items": [], "total": 0}

    first_res = await client.post(
        "/api/v1/readers",
        json={
            "full_name": "Nguyễn Văn An",
            "reader_type_id": 1,
            "birth_date": birth_date,
            "address": "123 Lý Thường Kiệt",
            "email": "an.nguyen@example.com",
            "card_created_date": created_date,
        },
    )
    assert first_res.status_code == 201
    first_id = first_res.json()["id"]

    # Case-insensitive match on both email and (full_name + birth_date).
    both_res = await client.post(
        "/api/v1/readers/check-duplicate",
        json={
            "full_name": "  nguyễn văn an  ",
            "birth_date": birth_date,
            "email": "AN.NGUYEN@EXAMPLE.COM",
        },
    )
    assert both_res.status_code == 200
    both_data = both_res.json()
    assert both_data["total"] == 1
    assert both_data["items"][0]["id"] == first_id
    assert both_data["items"][0]["matched_email"] is True
    assert both_data["items"][0]["matched_name_and_birth_date"] is True

    # Match on email only.
    email_only_res = await client.post(
        "/api/v1/readers/check-duplicate",
        json={
            "full_name": "Trần Thị Bình",
            "birth_date": date(today.year - 26, 7, 20).isoformat(),
            "email": "an.nguyen@example.com",
        },
    )
    assert email_only_res.status_code == 200
    email_only_items = email_only_res.json()["items"]
    assert len(email_only_items) == 1
    assert email_only_items[0]["matched_email"] is True
    assert email_only_items[0]["matched_name_and_birth_date"] is False

    # Match on (full_name + birth_date) only.
    identity_only_res = await client.post(
        "/api/v1/readers/check-duplicate",
        json={
            "full_name": "Nguyễn Văn An",
            "birth_date": birth_date,
            "email": "an.other@example.com",
        },
    )
    assert identity_only_res.status_code == 200
    identity_items = identity_only_res.json()["items"]
    assert len(identity_items) == 1
    assert identity_items[0]["matched_email"] is False
    assert identity_items[0]["matched_name_and_birth_date"] is True

    # Different birth date and different email -> no duplicate warning even with same name.
    no_dup_res = await client.post(
        "/api/v1/readers/check-duplicate",
        json={
            "full_name": "Nguyễn Văn An",
            "birth_date": date(today.year - 25, 3, 15).isoformat(),
            "email": "an.different@example.com",
        },
    )
    assert no_dup_res.status_code == 200
    assert no_dup_res.json() == {"items": [], "total": 0}

    # Duplicate email MUST be hard-blocked with 409 DUPLICATE_READER_EMAIL (case-insensitive).
    dup_email_res = await client.post(
        "/api/v1/readers",
        json={
            "full_name": "Nguyễn Văn An",
            "reader_type_id": 1,
            "birth_date": birth_date,
            "address": "123 Lý Thường Kiệt",
            "email": "AN.NGUYEN@EXAMPLE.COM",
            "card_created_date": created_date,
        },
    )
    assert dup_email_res.status_code == 409
    assert dup_email_res.json()["code"] == "DUPLICATE_READER_EMAIL"

    # Same full name + birth date with a distinct email succeeds (soft warning model).
    second_res = await client.post(
        "/api/v1/readers",
        json={
            "full_name": "Nguyễn Văn An",
            "reader_type_id": 1,
            "birth_date": birth_date,
            "address": "123 Lý Thường Kiệt",
            "email": "an.second@example.com",
            "card_created_date": created_date,
        },
    )
    assert second_res.status_code == 201
    second_id = second_res.json()["id"]
    assert second_id != first_id

    # Admin verifies PUT /readers/{second_id} also blocks changing email to first reader's email.
    await _login_admin(client)
    dup_update_res = await client.put(
        f"/api/v1/readers/{second_id}",
        json={
            "full_name": "Nguyễn Văn An",
            "reader_type_id": 1,
            "birth_date": birth_date,
            "address": "123 Lý Thường Kiệt",
            "email": "an.nguyen@example.com",
        },
    )
    assert dup_update_res.status_code == 409
    assert dup_update_res.json()["code"] == "DUPLICATE_READER_EMAIL"

    # Admin verifies GET /readers (MH04) and GET /readers/lookup include birth_date & email.
    list_res = await client.get("/api/v1/readers", params={"full_name": "Nguyễn Văn An"})
    assert list_res.status_code == 200
    list_items = list_res.json()["items"]
    assert len(list_items) == 2
    assert {item["email"] for item in list_items} == {
        "an.nguyen@example.com",
        "an.second@example.com",
    }

    lookup_res = await client.get("/api/v1/readers/lookup", params={"q": "Nguyễn Văn An"})
    assert lookup_res.status_code == 200
    lookup_items = lookup_res.json()["items"]
    assert len(lookup_items) == 2
    assert {item["email"] for item in lookup_items} == {
        "an.nguyen@example.com",
        "an.second@example.com",
    }


async def test_list_renewals_history_and_rbac(
    client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    """Verify `GET /readers/renewals` RBAC (YC2) and newest-first BM2 history items."""
    today = get_today()

    # Unauthenticated request rejected with 401.
    assert (await client.get("/api/v1/readers/renewals")).status_code == 401

    # YC1-only user lacks YC2 -> 403.
    await _create_and_login_custom_user(
        client,
        db_session,
        username="yc1_no_renew_hist",
        group_name="Chỉ lập thẻ không lịch sử",
        function_ids=[FunctionId.CREATE_READER],
    )
    assert (await client.get("/api/v1/readers/renewals")).status_code == 403

    # Admin creates a reader and performs two renewals.
    await _login_admin(client)
    base_year = today.year - 2
    created_res = await client.post(
        "/api/v1/readers",
        json={
            "full_name": "Lê Hoàng Minh",
            "reader_type_id": 1,
            "birth_date": date(base_year - 25, 4, 10).isoformat(),
            "address": "15 Đồng Khởi",
            "email": "minh.le@example.com",
            "card_created_date": date(base_year, 1, 10).isoformat(),
        },
    )
    assert created_res.status_code == 201
    rid = created_res.json()["id"]

    first_renew = await client.post(
        f"/api/v1/readers/{rid}/renewals",
        json={"renewal_date": date(base_year, 8, 10).isoformat(), "confirmed": False},
    )
    assert first_renew.status_code == 201

    second_renew = await client.post(
        f"/api/v1/readers/{rid}/renewals",
        json={"renewal_date": date(base_year + 1, 3, 10).isoformat(), "confirmed": False},
    )
    assert second_renew.status_code == 201

    # YC2-only user can inspect renewal history ordered newest-first.
    await _create_and_login_custom_user(
        client,
        db_session,
        username="yc2_renew_hist",
        group_name="Chỉ gia hạn lịch sử",
        function_ids=[FunctionId.RENEW_READER],
    )
    hist_res = await client.get("/api/v1/readers/renewals")
    assert hist_res.status_code == 200
    items = hist_res.json()["items"]
    assert len(items) == 2
    assert items[0]["id"] == second_renew.json()["id"]
    assert items[1]["id"] == first_renew.json()["id"]
    assert items[0]["reader_id"] == rid
    assert items[0]["full_name"] == "Lê Hoàng Minh"
    assert items[0]["renewal_date"] == date(base_year + 1, 3, 10).isoformat()
    assert items[0]["old_expiry_date"] == first_renew.json()["new_expiry_date"]
    assert items[0]["new_expiry_date"] == second_renew.json()["new_expiry_date"]


async def test_reader_detail_active_loans_rbac_and_overdue_ordering(
    client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    """Verify `GET /readers/{id}` gates `active_loans` by YC5/YC6/YC7 and excludes returned."""
    await _login_admin(client)
    today = get_today()

    # Create two readers: one with active/returned loans and one with zero loans.
    reader_with_loans = (
        await client.post(
            "/api/v1/readers",
            json={
                "full_name": "Nguyễn Thị Đang Mượn",
                "reader_type_id": 1,
                "birth_date": date(today.year - 23, 5, 10).isoformat(),
                "address": "10 Nguyễn Huệ",
                "email": "dangmuon_detail@example.com",
                "card_created_date": (today - timedelta(days=20)).isoformat(),
            },
        )
    ).json()
    reader_empty = (
        await client.post(
            "/api/v1/readers",
            json={
                "full_name": "Trần Văn Chưa Mượn",
                "reader_type_id": 1,
                "birth_date": date(today.year - 24, 6, 15).isoformat(),
                "address": "20 Lê Lợi",
                "email": "chuamuon_detail@example.com",
                "card_created_date": (today - timedelta(days=10)).isoformat(),
            },
        )
    ).json()

    # Create 2 book titles & intake 3 copies (1 returned, 1 overdue, 1 on-time).
    t_overdue = (
        await client.post(
            "/api/v1/book-titles",
            json={"title": "Lão Hạc", "genre_id": 1, "author_ids": [1]},
        )
    ).json()
    t_on_time = (
        await client.post(
            "/api/v1/book-titles",
            json={"title": "Công Nghệ Phần Mềm", "genre_id": 1, "author_ids": [2]},
        )
    ).json()
    receipt = (
        await client.post(
            "/api/v1/book-receipts",
            json={
                "receipt_date": (today - timedelta(days=20)).isoformat(),
                "items": [
                    {
                        "book_title_id": t_overdue["id"],
                        "publisher": "NXB Văn Học",
                        "publish_year": today.year,
                        "price": 50000,
                        "quantity": 2,
                    },
                    {
                        "book_title_id": t_on_time["id"],
                        "publisher": "NXB Trẻ",
                        "publish_year": today.year,
                        "price": 90000,
                        "quantity": 1,
                    },
                ],
            },
        )
    ).json()
    copy_returned, copy_overdue = receipt["items"][0]["copy_ids"]
    copy_on_time = receipt["items"][1]["copy_ids"][0]

    # Slip 1 at `today - 7d` (due `today - 3d`): borrow returned + overdue copies, return 1 copy.
    slip_1 = (
        await client.post(
            "/api/v1/borrows",
            json={
                "reader_id": reader_with_loans["id"],
                "borrow_date": (today - timedelta(days=7)).isoformat(),
                "copy_ids": [copy_returned, copy_overdue],
            },
        )
    ).json()
    assert (
        await client.post(
            "/api/v1/returns",
            json={
                "reader_id": reader_with_loans["id"],
                "return_date": (today - timedelta(days=6)).isoformat(),
                "items": [{"copy_id": copy_returned, "return_condition": "Bình thường"}],
            },
        )
    ).status_code == 201

    # Slip 2 at `today - 3d` (due `today + 1d`): still eligible on `today - 3d` under "QĐ6".
    slip_2 = (
        await client.post(
            "/api/v1/borrows",
            json={
                "reader_id": reader_with_loans["id"],
                "borrow_date": (today - timedelta(days=3)).isoformat(),
                "copy_ids": [copy_on_time],
            },
        )
    ).json()

    # Admin sees `active_loans: []` for reader with zero loans and 2 ordered loans for borrower.
    empty_detail = (await client.get(f"/api/v1/readers/{reader_empty['id']}")).json()
    assert empty_detail["active_loans"] == []

    borrower_detail = (await client.get(f"/api/v1/readers/{reader_with_loans['id']}")).json()
    assert borrower_detail["active_loans"] == [
        {
            "borrow_slip_id": slip_1["borrow_slip_id"],
            "copy_id": copy_overdue,
            "title": "Lão Hạc",
            "borrow_date": (today - timedelta(days=7)).isoformat(),
            "due_date": (today - timedelta(days=3)).isoformat(),
            "overdue_days": 3,
        },
        {
            "borrow_slip_id": slip_2["borrow_slip_id"],
            "copy_id": copy_on_time,
            "title": "Công Nghệ Phần Mềm",
            "borrow_date": (today - timedelta(days=3)).isoformat(),
            "due_date": (today + timedelta(days=1)).isoformat(),
            "overdue_days": 0,
        },
    ]

    # YC3-only user receives `active_loans: None` (hidden).
    await _create_and_login_custom_user(
        client,
        db_session,
        username="yc3_only_no_loans",
        group_name="Chỉ tra cứu độc giả không xem sách",
        function_ids=[FunctionId.MANAGE_READERS],
    )
    yc3_only_res = await client.get(f"/api/v1/readers/{reader_with_loans['id']}")
    assert yc3_only_res.status_code == 200
    assert yc3_only_res.json()["active_loans"] is None

    # YC3 + YC2 + YC8 (still lacks YC5/YC6/YC7) also receives `active_loans: None`.
    await _create_and_login_custom_user(
        client,
        db_session,
        username="yc3_yc2_yc8_no_loans",
        group_name="Độc giả và thu phạt",
        function_ids=[
            FunctionId.MANAGE_READERS,
            FunctionId.RENEW_READER,
            FunctionId.COLLECT_FINES,
        ],
    )
    yc3_extra_res = await client.get(f"/api/v1/readers/{reader_with_loans['id']}")
    assert yc3_extra_res.status_code == 200
    assert yc3_extra_res.json()["active_loans"] is None

    # Each of YC5, YC6, and YC7 (alongside YC3) unlocks `active_loans`.
    for username, group_name, fids in [
        (
            "yc3_yc5_loans",
            "Tra cứu độc giả và sách",
            [FunctionId.MANAGE_READERS, FunctionId.SEARCH_BOOKS],
        ),
        (
            "yc3_yc6_loans",
            "Tra cứu độc giả và cho mượn",
            [FunctionId.MANAGE_READERS, FunctionId.BORROW_BOOKS],
        ),
        (
            "yc3_yc7_loans",
            "Tra cứu độc giả và nhận trả",
            [FunctionId.MANAGE_READERS, FunctionId.RETURN_BOOKS],
        ),
    ]:
        await _create_and_login_custom_user(
            client,
            db_session,
            username=username,
            group_name=group_name,
            function_ids=fids,
        )
        res = await client.get(f"/api/v1/readers/{reader_with_loans['id']}")
        assert res.status_code == 200
        loans = res.json()["active_loans"]
        assert loans is not None
        assert [item["copy_id"] for item in loans] == [copy_overdue, copy_on_time]

    # Returning remaining copies clears `active_loans` back to `[]`.
    await _login_admin(client)
    assert (
        await client.post(
            "/api/v1/returns",
            json={
                "reader_id": reader_with_loans["id"],
                "return_date": today.isoformat(),
                "items": [
                    {"copy_id": copy_overdue, "return_condition": "Bình thường"},
                    {"copy_id": copy_on_time, "return_condition": "Bình thường"},
                ],
            },
        )
    ).status_code == 201
    after_return = (await client.get(f"/api/v1/readers/{reader_with_loans['id']}")).json()
    assert after_return["active_loans"] == []


async def test_readers_bm3_excel_export_accent_email_search_and_activity_history_rbac(
    client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    """Verify BM3 `.xlsx` export, accent/email search, and RBAC-masked activity history."""
    from io import BytesIO

    from openpyxl import load_workbook

    from app.core.constants import XLSX_MEDIA_TYPE

    # Unauthenticated export -> 401.
    assert (await client.get("/api/v1/readers/export")).status_code == 401

    await _login_admin(client)
    today = get_today()
    base_created = today - timedelta(days=200)

    reader = (
        await client.post(
            "/api/v1/readers",
            json={
                "full_name": "Nguyễn Nhật Minh",
                "reader_type_id": 1,
                "birth_date": date(today.year - 23, 4, 12).isoformat(),
                "address": "123 Điện Biên Phủ",
                "email": "nhatminh.uit@example.com",
                "card_created_date": base_created.isoformat(),
            },
        )
    ).json()
    rid = reader["id"]

    # Accent-insensitive search ("nguyen nhat") and email search ("nhatminh.uit") both match!
    unaccent_res = await client.get("/api/v1/readers", params={"full_name": "nguyen nhat"})
    assert [item["id"] for item in unaccent_res.json()["items"]] == [rid]

    email_res = await client.get("/api/v1/readers", params={"full_name": "nhatminh.uit"})
    assert [item["id"] for item in email_res.json()["items"]] == [rid]

    lookup_unaccent = await client.get("/api/v1/readers/lookup", params={"q": "nhat minh"})
    assert [item["id"] for item in lookup_unaccent.json()["items"]] == [rid]

    # Create 1 renewal, 1 borrow + lost return (generating debt), and 1 fine receipt.
    assert (
        await client.post(
            f"/api/v1/readers/{rid}/renewals",
            json={"renewal_date": (today - timedelta(days=5)).isoformat(), "confirmed": False},
        )
    ).status_code == 201

    title = (
        await client.post(
            "/api/v1/book-titles",
            json={"title": "Thiết Kế Giao Diện", "genre_id": 1, "author_ids": [1]},
        )
    ).json()
    receipt = (
        await client.post(
            "/api/v1/book-receipts",
            json={
                "receipt_date": (today - timedelta(days=20)).isoformat(),
                "items": [
                    {
                        "book_title_id": title["id"],
                        "publisher": "NXB ĐHQG",
                        "publish_year": today.year,
                        "price": 50000,
                        "quantity": 1,
                    }
                ],
            },
        )
    ).json()
    copy_id = receipt["items"][0]["copy_ids"][0]

    assert (
        await client.post(
            "/api/v1/borrows",
            json={
                "reader_id": rid,
                "borrow_date": (today - timedelta(days=4)).isoformat(),
                "copy_ids": [copy_id],
            },
        )
    ).status_code == 201
    assert (
        await client.post(
            "/api/v1/returns",
            json={
                "reader_id": rid,
                "return_date": (today - timedelta(days=1)).isoformat(),
                "items": [{"copy_id": copy_id, "return_condition": "Mất"}],
            },
        )
    ).status_code == 201
    assert (
        await client.post(
            "/api/v1/fines",
            json={"reader_id": rid, "amount_collected": 20000},
        )
    ).status_code == 201

    # Admin sees all 3 activity histories.
    admin_detail = (await client.get(f"/api/v1/readers/{rid}")).json()
    assert len(admin_detail["loan_history"]) == 1
    assert admin_detail["loan_history"][0]["return_condition"] == "Mất"
    assert admin_detail["loan_history"][0]["compensation_amount"] == 50000
    assert len(admin_detail["renewal_history"]) == 1
    assert len(admin_detail["fine_history"]) == 1
    assert admin_detail["fine_history"][0]["amount_collected"] == 20000

    # Export BM3 Excel with debt_status=has_debt filter.
    export_res = await client.get(
        "/api/v1/readers/export",
        params={"debt_status": "has_debt"},
    )
    assert export_res.status_code == 200
    assert export_res.headers["content-type"].startswith(XLSX_MEDIA_TYPE)
    wb = load_workbook(BytesIO(export_res.content))
    ws = wb.active
    assert ws.freeze_panes == "A6"
    assert ws.print_title_rows == "$1:$5"
    assert [ws.cell(row=5, column=c).value for c in range(1, 7)] == [
        "STT",
        "Mã Độc Giả",
        "Họ Và Tên",
        "Loại Độc Giả",
        "Ngày Hết Hạn",
        "Tổng Nợ",
    ]
    assert ws["C6"].value == "Nguyễn Nhật Minh"
    assert ws["F6"].value == 30000

    # YC3-only user: can export BM3, but activity histories on detail are RBAC-masked (None).
    await _create_and_login_custom_user(
        client,
        db_session,
        username="yc3_mask_check",
        group_name="Chỉ YC3 kiểm tra ẩn lịch sử",
        function_ids=[FunctionId.MANAGE_READERS],
    )
    assert (await client.get("/api/v1/readers/export")).status_code == 200
    yc3_detail = (await client.get(f"/api/v1/readers/{rid}")).json()
    assert yc3_detail["loan_history"] is None
    assert yc3_detail["renewal_history"] is None
    assert yc3_detail["fine_history"] is None

    # YC1-only user lacks YC3 -> 403 on BM3 export.
    await _create_and_login_custom_user(
        client,
        db_session,
        username="yc1_no_bm3_export",
        group_name="Không xuất BM3",
        function_ids=[FunctionId.CREATE_READER],
    )
    assert (await client.get("/api/v1/readers/export")).status_code == 403


# --- Integration & Concurrency Tests: Conditional `NgayLapThe` Edit on MH06 ---


async def test_update_reader_card_created_date_edge_cases(
    client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    """Verify conditional `NgayLapThe` editing (`can_delete == true`), Formula (2.1), and "QĐ1"."""
    await _login_admin(client)
    today = get_today()
    base_year = today.year - 2

    # Create an unreferenced reader (`can_delete == true`) born `base_year - 25`.
    initial_created = date(base_year, 1, 15)
    created_res = await client.post(
        "/api/v1/readers",
        json={
            "full_name": "Nguyễn Thị Sửa Ngày",
            "reader_type_id": 1,
            "birth_date": date(base_year - 25, 5, 10).isoformat(),
            "address": "123 Lê Lợi",
            "email": "suangay@example.com",
            "card_created_date": initial_created.isoformat(),
        },
    )
    assert created_res.status_code == 201, created_res.text
    reader = created_res.json()
    rid = reader["id"]
    assert reader["card_expiry_date"] == add_months_clamped(initial_created, 6).isoformat()

    # 1) Edit ONLY `card_created_date` to Aug 31 -> clamps expiry to Feb 28/29 via Formula (2.1).
    aug_31 = date(base_year, 8, 31)
    clamped_res = await client.put(
        f"/api/v1/readers/{rid}",
        json={
            "full_name": reader["full_name"],
            "reader_type_id": 1,
            "birth_date": reader["birth_date"],
            "address": reader["address"],
            "email": reader["email"],
            "card_created_date": aug_31.isoformat(),
        },
    )
    assert clamped_res.status_code == 200, clamped_res.text
    assert clamped_res.json()["card_created_date"] == aug_31.isoformat()
    assert clamped_res.json()["card_expiry_date"] == add_months_clamped(aug_31, 6).isoformat()

    # 2) Change `ThoiHanThe` 6 -> 12 ("QĐ11"):
    #    - Updating address with omitted OR unchanged `card_created_date` keeps existing expiry.
    #    - Changing `card_created_date` recalculates expiry with live `ThoiHanThe = 12`.
    assert (await client.put("/api/v1/settings", json={"ThoiHanThe": 12})).status_code == 200

    unchanged_date_res = await client.put(
        f"/api/v1/readers/{rid}",
        json={
            "full_name": reader["full_name"],
            "reader_type_id": 1,
            "birth_date": reader["birth_date"],
            "address": "456 Nguyễn Huệ",
            "email": reader["email"],
            "card_created_date": aug_31.isoformat(),
        },
    )
    assert unchanged_date_res.status_code == 200
    assert (
        unchanged_date_res.json()["card_expiry_date"]
        == add_months_clamped(aug_31, 6).isoformat()
    )

    sep_15 = date(base_year, 9, 15)
    recalc_res = await client.put(
        f"/api/v1/readers/{rid}",
        json={
            "full_name": reader["full_name"],
            "reader_type_id": 1,
            "birth_date": reader["birth_date"],
            "address": "456 Nguyễn Huệ",
            "email": reader["email"],
            "card_created_date": sep_15.isoformat(),
        },
    )
    assert recalc_res.status_code == 200, recalc_res.text
    assert recalc_res.json()["card_created_date"] == sep_15.isoformat()
    assert recalc_res.json()["card_expiry_date"] == add_months_clamped(sep_15, 12).isoformat()

    # Restore default `ThoiHanThe = 6`.
    assert (await client.put("/api/v1/settings", json={"ThoiHanThe": 6})).status_code == 200

    # 3) Future `card_created_date` -> 400 FUTURE_DATE_NOT_ALLOWED.
    future_res = await client.put(
        f"/api/v1/readers/{rid}",
        json={
            "full_name": reader["full_name"],
            "reader_type_id": 1,
            "birth_date": reader["birth_date"],
            "address": "456 Nguyễn Huệ",
            "email": reader["email"],
            "card_created_date": (today + timedelta(days=1)).isoformat(),
        },
    )
    assert future_res.status_code == 400
    assert future_res.json()["code"] == "FUTURE_DATE_NOT_ALLOWED"

    # 4) `card_created_date < birth_date` -> 400 BIRTH_DATE_AFTER_CREATED.
    before_birth_res = await client.put(
        f"/api/v1/readers/{rid}",
        json={
            "full_name": reader["full_name"],
            "reader_type_id": 1,
            "birth_date": reader["birth_date"],
            "address": "456 Nguyễn Huệ",
            "email": reader["email"],
            "card_created_date": date(base_year - 26, 1, 1).isoformat(),
        },
    )
    assert before_birth_res.status_code == 400
    assert before_birth_res.json()["code"] == "BIRTH_DATE_AFTER_CREATED"

    # 5) Invalid formats / explicit null -> 422.
    for bad_val in (None, "2025-02-30", "15/09/2025", 20250915):
        bad_fmt = await client.put(
            f"/api/v1/readers/{rid}",
            json={
                "full_name": reader["full_name"],
                "reader_type_id": 1,
                "birth_date": reader["birth_date"],
                "address": "456 Nguyễn Huệ",
                "email": reader["email"],
                "card_created_date": bad_val,
            },
        )
        assert bad_fmt.status_code == 422, f"Expected 422 for bad_val={bad_val!r}"

    # 6) Moving `card_created_date` breaches "QĐ1" min age (17) or max age (56) -> 400.
    underage_created = date(base_year - 8, 5, 10)  # Age 17
    underage_res = await client.put(
        f"/api/v1/readers/{rid}",
        json={
            "full_name": reader["full_name"],
            "reader_type_id": 1,
            "birth_date": reader["birth_date"],
            "address": "456 Nguyễn Huệ",
            "email": reader["email"],
            "card_created_date": underage_created.isoformat(),
        },
    )
    assert underage_res.status_code == 400
    assert underage_res.json()["code"] == "INVALID_READER_AGE"

    # Create a reader born Feb 29, 2004 (leap-day birthday) to verify leap-day boundary when
    # editing `card_created_date` (2022-02-28 -> age 17 -> 400; 2022-03-01 -> age 18 -> 200).
    leap_reader = (
        await client.post(
            "/api/v1/readers",
            json={
                "full_name": "Trần Ngày Nhuận",
                "reader_type_id": 1,
                "birth_date": "2004-02-29",
                "address": "10 Pasteur",
                "email": "leap.edit@example.com",
                "card_created_date": "2023-03-01",
            },
        )
    ).json()
    leap_fail = await client.put(
        f"/api/v1/readers/{leap_reader['id']}",
        json={
            "full_name": leap_reader["full_name"],
            "reader_type_id": 1,
            "birth_date": "2004-02-29",
            "address": "10 Pasteur",
            "email": "leap.edit@example.com",
            "card_created_date": "2022-02-28",
        },
    )
    assert leap_fail.status_code == 400
    assert leap_fail.json()["code"] == "INVALID_READER_AGE"

    leap_ok = await client.put(
        f"/api/v1/readers/{leap_reader['id']}",
        json={
            "full_name": leap_reader["full_name"],
            "reader_type_id": 1,
            "birth_date": "2004-02-29",
            "address": "10 Pasteur",
            "email": "leap.edit@example.com",
            "card_created_date": "2022-03-01",
        },
    )
    assert leap_ok.status_code == 200, leap_ok.text
    assert leap_ok.json()["card_created_date"] == "2022-03-01"
    assert leap_ok.json()["card_expiry_date"] == "2022-09-01"

    # 7) Simultaneous edit of BOTH `birth_date` and `card_created_date` validates the new pair.
    both_res = await client.put(
        f"/api/v1/readers/{rid}",
        json={
            "full_name": reader["full_name"],
            "reader_type_id": 1,
            "birth_date": date(base_year - 20, 1, 1).isoformat(),
            "address": "456 Nguyễn Huệ",
            "email": reader["email"],
            "card_created_date": date(base_year, 2, 1).isoformat(),
        },
    )
    assert both_res.status_code == 200, both_res.text
    assert both_res.json()["birth_date"] == date(base_year - 20, 1, 1).isoformat()
    assert both_res.json()["card_created_date"] == date(base_year, 2, 1).isoformat()
    assert both_res.json()["card_expiry_date"] == date(base_year, 8, 1).isoformat()

    # 8) Tighten `TuoiToiThieu` 18 -> 21: unchanged dates still allowed ("QĐ11"), changing
    #    `card_created_date` while age is 20 -> 400, moving forward so age is 21 -> 200.
    assert (await client.put("/api/v1/settings", json={"TuoiToiThieu": 21})).status_code == 200
    age20_fail = await client.put(
        f"/api/v1/readers/{rid}",
        json={
            "full_name": reader["full_name"],
            "reader_type_id": 1,
            "birth_date": date(base_year - 20, 1, 1).isoformat(),
            "address": "456 Nguyễn Huệ",
            "email": reader["email"],
            "card_created_date": date(base_year, 3, 1).isoformat(),  # Age 20 < 21
        },
    )
    assert age20_fail.status_code == 400
    assert age20_fail.json()["code"] == "INVALID_READER_AGE"

    age21_ok = await client.put(
        f"/api/v1/readers/{rid}",
        json={
            "full_name": reader["full_name"],
            "reader_type_id": 1,
            "birth_date": date(base_year - 20, 1, 1).isoformat(),
            "address": "456 Nguyễn Huệ",
            "email": reader["email"],
            "card_created_date": date(base_year + 1, 1, 1).isoformat(),  # Exact age 21
        },
    )
    assert age21_ok.status_code == 200, age21_ok.text
    assert age21_ok.json()["card_expiry_date"] == date(base_year + 1, 7, 1).isoformat()
    assert (await client.put("/api/v1/settings", json={"TuoiToiThieu": 18})).status_code == 200

    # 9) Duplicate email rollback preserves previous `card_created_date` and `card_expiry_date`.
    dup_res = await client.put(
        f"/api/v1/readers/{rid}",
        json={
            "full_name": reader["full_name"],
            "reader_type_id": 1,
            "birth_date": date(base_year - 20, 1, 1).isoformat(),
            "address": "456 Nguyễn Huệ",
            "email": "leap.edit@example.com",
            "card_created_date": date(base_year + 1, 2, 1).isoformat(),
        },
    )
    assert dup_res.status_code == 409
    assert dup_res.json()["code"] == "DUPLICATE_READER_EMAIL"
    after_dup = (await client.get(f"/api/v1/readers/{rid}")).json()
    assert after_dup["card_created_date"] == date(base_year + 1, 1, 1).isoformat()
    assert after_dup["card_expiry_date"] == date(base_year + 1, 7, 1).isoformat()

    # 10) Independently verify all 4 referencing slip tables lock `card_created_date` with 409.
    tx_scenarios = (
        (
            "renewals",
            lambda r_id: CardRenewalSlip(
                reader_id=r_id,
                renewal_date=date(base_year, 7, 2),
                old_expiry_date=date(base_year, 7, 1),
                new_expiry_date=date(base_year + 1, 1, 2),
            ),
        ),
        (
            "borrows",
            lambda r_id: BorrowSlip(
                reader_id=r_id,
                borrow_date=date(base_year, 2, 1),
                due_date=date(base_year, 2, 5),
            ),
        ),
        (
            "returns",
            lambda r_id: ReturnSlip(
                reader_id=r_id,
                return_date=date(base_year, 2, 3),
                applied_fine_rate=Decimal("1000"),
                period_fine_total=Decimal("0"),
                new_total_debt=Decimal("0"),
            ),
        ),
        (
            "fines",
            lambda r_id: FineReceipt(
                reader_id=r_id,
                collection_date=date(base_year, 2, 4),
                debt_before=Decimal("1000"),
                amount_collected=Decimal("1000"),
                remaining_debt=Decimal("0"),
            ),
        ),
    )

    for tx_key, make_slip in tx_scenarios:
        r_tx = Reader(
            full_name=f"Độc giả khóa {tx_key}",
            reader_type_id=1,
            birth_date=date(base_year - 25, 1, 1),
            address="TP.HCM",
            email=f"lock_{tx_key}@example.com",
            card_created_date=date(base_year, 1, 1),
            card_expiry_date=date(base_year, 7, 1),
            total_debt=Decimal("0"),
        )
        db_session.add(r_tx)
        await db_session.flush()
        db_session.add(make_slip(r_tx.id))
        await db_session.commit()

        locked_res = await client.put(
            f"/api/v1/readers/{r_tx.id}",
            json={
                "full_name": r_tx.full_name,
                "reader_type_id": 1,
                "birth_date": r_tx.birth_date.isoformat(),
                "address": "Địa chỉ mới",
                "email": r_tx.email,
                "card_created_date": date(base_year, 1, 10).isoformat(),
            },
        )
        assert locked_res.status_code == 409, f"Expected 409 for {tx_key}: {locked_res.text}"
        body = locked_res.json()
        assert body["code"] == "READER_CARD_CREATED_DATE_LOCKED"
        assert body["message"] == Messages.READER_CARD_CREATED_DATE_LOCKED
        assert body["details"]["transaction_counts"][tx_key] == 1


async def test_update_reader_card_created_date_concurrent_renewal_serializes_with_409(
    db_session: AsyncSession,
    migrate_test_database: str,
) -> None:
    """Concurrent renewal + `card_created_date` edit serialize via `DOCGIA FOR UPDATE`."""
    today = get_today()
    card_created = today - timedelta(days=250)
    initial_expiry = add_months_clamped(card_created, 6)
    renewal_day = today - timedelta(days=5)
    expected_renewed_expiry = add_months_clamped(renewal_day, 6)

    reader = Reader(
        full_name="Độc giả đồng thời sửa ngày lập thẻ",
        reader_type_id=1,
        birth_date=date(today.year - 25, 3, 15),
        address="TP.HCM",
        email="concurrent_edit_created@example.com",
        card_created_date=card_created,
        card_expiry_date=initial_expiry,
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
    lock_acquired = asyncio.Event()

    async def worker_locks_and_renews() -> str:
        async with session_factory() as session:
            locked = await session.scalar(
                select(Reader).where(Reader.id == reader_id).with_for_update()
            )
            assert locked is not None
            lock_acquired.set()
            await asyncio.sleep(0.05)
            res = await readers_service.renew_reader_card(
                session,
                reader_id,
                RenewalCreateRequest(renewal_date=renewal_day, confirmed=False),
            )
            return res.new_expiry_date.isoformat()

    async def worker_edits_card_created_date() -> tuple[int, str, dict]:
        await lock_acquired.wait()
        async with session_factory() as session:
            try:
                await readers_service.update_reader(
                    session,
                    reader_id,
                    ReaderUpdateRequest(
                        full_name=reader.full_name,
                        reader_type_id=1,
                        birth_date=reader.birth_date,
                        address=reader.address,
                        email=reader.email,
                        card_created_date=card_created + timedelta(days=5),
                    ),
                )
            except AppError as exc:
                return exc.status_code, exc.code, exc.details
            raise AssertionError("Expected concurrent card_created_date edit to fail with 409")

    try:
        renewed_expiry, edit_outcome = await asyncio.gather(
            worker_locks_and_renews(),
            worker_edits_card_created_date(),
        )
        assert renewed_expiry == expected_renewed_expiry.isoformat()
        status_code, err_code, details = edit_outcome
        assert status_code == 409
        assert err_code == "READER_CARD_CREATED_DATE_LOCKED"
        assert details["transaction_counts"]["renewals"] == 1

        async with session_factory() as verify_session:
            refreshed = await verify_session.get(Reader, reader_id)
            assert refreshed is not None
            assert refreshed.card_created_date == card_created
            assert refreshed.card_expiry_date == expected_renewed_expiry
    finally:
        await engine.dispose()


# --- Guarded Card Renewal Edit & Delete Tests (MH08, YC2, BM2) ---


async def test_renewal_edit_delete_rbac_and_input_validation(
    client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    """Verify 401/403 RBAC, 404 bounds, and 422 extra-field guards on renewal edit/delete."""
    today = get_today()
    card_created = date(today.year - 2, 1, 10)
    old_expiry = add_months_clamped(card_created, 6)
    renewal_day = date(today.year - 1, 8, 1)
    new_expiry = add_months_clamped(renewal_day, 6)

    reader = Reader(
        full_name="Độc giả kiểm thử RBAC gia hạn",
        reader_type_id=1,
        birth_date=date(today.year - 26, 4, 15),
        address="TP.HCM",
        email="rbac_renewal_manage@example.com",
        card_created_date=card_created,
        card_expiry_date=new_expiry,
        total_debt=Decimal("0"),
    )
    db_session.add(reader)
    await db_session.flush()
    slip = CardRenewalSlip(
        reader_id=reader.id,
        renewal_date=renewal_day,
        old_expiry_date=old_expiry,
        new_expiry_date=new_expiry,
    )
    db_session.add(slip)
    await db_session.commit()
    slip_id = slip.id

    # Logged-out requests -> 401.
    assert (await client.get(f"/api/v1/readers/renewals/{slip_id}")).status_code == 401
    assert (
        await client.put(
            f"/api/v1/readers/renewals/{slip_id}",
            json={"renewal_date": renewal_day.isoformat()},
        )
    ).status_code == 401
    assert (await client.delete(f"/api/v1/readers/renewals/{slip_id}")).status_code == 401

    # YC3-only user (lacks YC2) -> 403 across detail/edit/delete.
    await _create_and_login_custom_user(
        client,
        db_session,
        username="yc3_no_renew_edit",
        group_name="Chỉ quản lý độc giả",
        function_ids=[FunctionId.MANAGE_READERS],
    )
    assert (await client.get(f"/api/v1/readers/renewals/{slip_id}")).status_code == 403
    assert (
        await client.put(
            f"/api/v1/readers/renewals/{slip_id}",
            json={"renewal_date": renewal_day.isoformat()},
        )
    ).status_code == 403
    assert (await client.delete(f"/api/v1/readers/renewals/{slip_id}")).status_code == 403

    # YC2-only user can access all 3 endpoints.
    await _create_and_login_custom_user(
        client,
        db_session,
        username="yc2_manage_renewals",
        group_name="Quản lý phiếu gia hạn",
        function_ids=[FunctionId.RENEW_READER],
    )
    detail_res = await client.get(f"/api/v1/readers/renewals/{slip_id}")
    assert detail_res.status_code == 200
    assert detail_res.json()["id"] == slip_id

    # Invalid / out-of-range int32 IDs -> 404 (no PG overflow).
    for bad_id in (0, -5, 999999, 2_147_483_648):
        assert (await client.get(f"/api/v1/readers/renewals/{bad_id}")).status_code == 404
        assert (
            await client.put(
                f"/api/v1/readers/renewals/{bad_id}",
                json={"renewal_date": renewal_day.isoformat()},
            )
        ).status_code == 404
        assert (await client.delete(f"/api/v1/readers/renewals/{bad_id}")).status_code == 404

    # Extra / immutable fields rejected via `extra="forbid"` -> 422.
    for bad_payload in (
        {"renewal_date": renewal_day.isoformat(), "reader_id": reader.id},
        {"renewal_date": renewal_day.isoformat(), "old_expiry_date": old_expiry.isoformat()},
        {"renewal_date": renewal_day.isoformat(), "new_expiry_date": new_expiry.isoformat()},
        {"renewal_date": "2026-02-30"},
        {"renewal_date": 12345},
    ):
        res = await client.put(f"/api/v1/readers/renewals/{slip_id}", json=bad_payload)
        assert res.status_code == 422


async def test_renewal_edit_delete_guards_chain_borrow_and_qd11(
    client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    """Verify multi-slip latest guard, borrow guards, QĐ2/QĐ11, clamping, and delete unlock."""
    await _login_admin(client)
    today = get_today()
    base_year = today.year - 2

    # Create reader born on leap day Feb 29 to also verify leap-day QĐ2 boundary on edit.
    # Choose a leap year so reader is 18 at `card_created` and turns 19/20 across renewals.
    birth_year = base_year - 20
    while not (birth_year % 4 == 0 and (birth_year % 100 != 0 or birth_year % 400 == 0)):
        birth_year -= 1
    birth_date = date(birth_year, 2, 29)
    card_created = date(base_year, 1, 15)

    created = await client.post(
        "/api/v1/readers",
        json={
            "full_name": "Nguyễn Văn Gia Hạn Chuỗi",
            "reader_type_id": 1,
            "birth_date": birth_date.isoformat(),
            "address": "123 Lý Tự Trọng",
            "email": "chain_renew@example.com",
            "card_created_date": card_created.isoformat(),
        },
    )
    assert created.status_code == 201, created.text
    reader_id = created.json()["id"]
    initial_expiry = add_months_clamped(card_created, 6)
    assert created.json()["card_expiry_date"] == initial_expiry.isoformat()

    # Slip 1: Renew after expiry on Aug 31 (clamps +6m -> Feb 28/29 of next year).
    slip1_date = date(base_year, 8, 31)
    r1 = await client.post(
        f"/api/v1/readers/{reader_id}/renewals",
        json={"renewal_date": slip1_date.isoformat(), "confirmed": True},
    )
    assert r1.status_code == 201, r1.text
    slip1 = r1.json()
    slip1_id = slip1["id"]
    slip1_expiry = add_months_clamped(slip1_date, 6)
    assert slip1["old_expiry_date"] == initial_expiry.isoformat()
    assert slip1["new_expiry_date"] == slip1_expiry.isoformat()
    assert slip1["is_latest"] is True
    assert slip1["can_edit"] is True
    assert slip1["can_delete"] is True

    # Slip 2: Stacked renewal on the EXACT SAME DAY as Slip 1 (`slip1_date`), testing tie-breaking
    # by `MaPhieuGiaHan` rather than `NgayGiaHan`.
    r2 = await client.post(
        f"/api/v1/readers/{reader_id}/renewals",
        json={"renewal_date": slip1_date.isoformat(), "confirmed": True},
    )
    assert r2.status_code == 201, r2.text
    slip2 = r2.json()
    slip2_id = slip2["id"]
    slip2_expiry = add_months_clamped(slip1_expiry, 6)
    assert slip2["old_expiry_date"] == slip1_expiry.isoformat()
    assert slip2["new_expiry_date"] == slip2_expiry.isoformat()

    # `GET /readers/renewals`: Slip 2 is editable/deletable, Slip 1 is strictly locked!
    list_res = await client.get("/api/v1/readers/renewals")
    assert list_res.status_code == 200
    by_id = {item["id"]: item for item in list_res.json()["items"]}
    assert by_id[slip2_id]["is_latest"] is True
    assert by_id[slip2_id]["can_edit"] is True
    assert by_id[slip2_id]["can_delete"] is True
    assert by_id[slip1_id]["is_latest"] is False
    assert by_id[slip1_id]["can_edit"] is False
    assert by_id[slip1_id]["can_delete"] is False

    # `GET /readers/renewals/{slip2_id}` reports `previous_renewal_date == slip1_date`.
    d2 = (await client.get(f"/api/v1/readers/renewals/{slip2_id}")).json()
    assert d2["previous_renewal_date"] == slip1_date.isoformat()
    assert d2["card_created_date"] == card_created.isoformat()
    assert d2["birth_date"] == birth_date.isoformat()

    # Attempting to edit (even no-op!) or delete non-latest Slip 1 -> 409 RENEWAL_NOT_LATEST.
    for resp in (
        await client.put(
            f"/api/v1/readers/renewals/{slip1_id}",
            json={"renewal_date": slip1_date.isoformat()},
        ),
        await client.delete(f"/api/v1/readers/renewals/{slip1_id}"),
    ):
        assert resp.status_code == 409
        assert resp.json()["code"] == "RENEWAL_NOT_LATEST"
        assert resp.json()["details"]["latest_renewal_id"] == slip2_id

    # Validation errors on editing Slip 2:
    # 1) Future date -> 400
    res_future = await client.put(
        f"/api/v1/readers/renewals/{slip2_id}",
        json={"renewal_date": (today + timedelta(days=1)).isoformat()},
    )
    assert res_future.status_code == 400
    assert res_future.json()["code"] == "FUTURE_DATE_NOT_ALLOWED"

    # 2) Before card_created_date -> 400
    res_before_created = await client.put(
        f"/api/v1/readers/renewals/{slip2_id}",
        json={"renewal_date": (card_created - timedelta(days=1)).isoformat()},
    )
    assert res_before_created.status_code == 400
    assert res_before_created.json()["code"] == "RENEWAL_BEFORE_CREATED"

    # 3) Before previous renewal slip date (`slip1_date - 1 day`) -> 400
    res_before_prev = await client.put(
        f"/api/v1/readers/renewals/{slip2_id}",
        json={"renewal_date": (slip1_date - timedelta(days=1)).isoformat()},
    )
    assert res_before_prev.status_code == 400
    assert res_before_prev.json()["code"] == "RENEWAL_BEFORE_PREVIOUS"

    # 4) QĐ11 check: change `ThoiHanThe` 6 -> 12 and tighten `TuoiToiDa` below reader's age.
    #    Unchanged `renewal_date` MUST succeed without changing `new_expiry_date`!
    age_at_slip2 = calculate_completed_age(birth_date, slip1_date)
    assert (
        await client.put(
            "/api/v1/settings",
            json={"ThoiHanThe": 12, "TuoiToiDa": age_at_slip2 - 1},
        )
    ).status_code == 200
    noop_res = await client.put(
        f"/api/v1/readers/renewals/{slip2_id}",
        json={"renewal_date": slip1_date.isoformat()},
    )
    assert noop_res.status_code == 200, noop_res.text
    assert noop_res.json()["new_expiry_date"] == slip2_expiry.isoformat()

    #    Changed `renewal_date` under tightened `TuoiToiDa` -> 400 INVALID_READER_AGE.
    age_fail = await client.put(
        f"/api/v1/readers/renewals/{slip2_id}",
        json={"renewal_date": (slip1_date + timedelta(days=5)).isoformat()},
    )
    assert age_fail.status_code == 400
    assert age_fail.json()["code"] == "INVALID_READER_AGE"

    #    Restore `TuoiToiDa = 55`, keep `ThoiHanThe = 12`:
    #    Editing `renewal_date` to a post-expiry date (`base_year + 1`, May 10 > `slip1_expiry`)
    #    recalculates `new_expiry_date` using live `ThoiHanThe = 12`!
    assert (await client.put("/api/v1/settings", json={"TuoiToiDa": 55})).status_code == 200
    edited_post_date = date(base_year + 1, 5, 10)
    expected_12m_expiry = add_months_clamped(edited_post_date, 12)
    edit_ok = await client.put(
        f"/api/v1/readers/renewals/{slip2_id}",
        json={"renewal_date": edited_post_date.isoformat()},
    )
    assert edit_ok.status_code == 200, edit_ok.text
    assert edit_ok.json()["renewal_date"] == edited_post_date.isoformat()
    assert edit_ok.json()["old_expiry_date"] == slip1_expiry.isoformat()
    assert edit_ok.json()["new_expiry_date"] == expected_12m_expiry.isoformat()
    assert (
        await client.get(f"/api/v1/readers/{reader_id}")
    ).json()["card_expiry_date"] == expected_12m_expiry.isoformat()

    # Restore `ThoiHanThe = 6` to test borrow dependency guard (A1) cleanly!
    assert (await client.put("/api/v1/settings", json={"ThoiHanThe": 6})).status_code == 200

    # Add a borrow slip dated AFTER `slip2.old_expiry_date` (`slip1_expiry`):
    # `borrow_date = date(base_year + 1, 10, 20)` (> `slip1_expiry`, <= `expected_12m_expiry`).
    borrow_after_old = BorrowSlip(
        reader_id=reader_id,
        borrow_date=date(base_year + 1, 10, 20),
        due_date=date(base_year + 1, 10, 24),
    )
    db_session.add(borrow_after_old)
    await db_session.commit()
    borrow_id = borrow_after_old.id

    # Now Slip 2 has `can_edit=True`, `can_delete=False`, `max_borrow_date=2025-10-20`.
    d2_borrowed = (await client.get(f"/api/v1/readers/renewals/{slip2_id}")).json()
    assert d2_borrowed["can_edit"] is True
    assert d2_borrowed["can_delete"] is False
    assert d2_borrowed["max_borrow_date"] == date(base_year + 1, 10, 20).isoformat()

    # DELETE Slip 2 is blocked with 409 RENEWAL_LOCKED_BY_BORROW.
    del_blocked = await client.delete(f"/api/v1/readers/renewals/{slip2_id}")
    assert del_blocked.status_code == 409
    assert del_blocked.json()["code"] == "RENEWAL_LOCKED_BY_BORROW"
    assert (
        del_blocked.json()["details"]["max_borrow_date"]
        == date(base_year + 1, 10, 20).isoformat()
    )

    # PUT Slip 2 moving `renewal_date` to `base_year + 1, 4, 15`:
    # `new_expiry = base_year + 1, 10, 15 < 10, 20` -> 400 RENEWAL_EXPIRY_BEFORE_BORROW!
    edit_short = await client.put(
        f"/api/v1/readers/renewals/{slip2_id}",
        json={"renewal_date": date(base_year + 1, 4, 15).isoformat()},
    )
    assert edit_short.status_code == 400
    assert edit_short.json()["code"] == "RENEWAL_EXPIRY_BEFORE_BORROW"
    assert (
        edit_short.json()["details"]["max_borrow_date"]
        == date(base_year + 1, 10, 20).isoformat()
    )

    # PUT Slip 2 to exact boundary `base_year + 1, 4, 20` -> `new_expiry == 10, 20` -> 200 OK!
    edit_boundary = await client.put(
        f"/api/v1/readers/renewals/{slip2_id}",
        json={"renewal_date": date(base_year + 1, 4, 20).isoformat()},
    )
    assert edit_boundary.status_code == 200, edit_boundary.text
    assert edit_boundary.json()["new_expiry_date"] == date(base_year + 1, 10, 20).isoformat()
    assert edit_boundary.json()["can_delete"] is False

    # Remove the post-old-expiry borrow slip and add an earlier borrow dated `<= initial_expiry`
    # to confirm borrows BEFORE/ON `old_expiry_date` do NOT block deleting renewal slips!
    await db_session.delete(borrow_after_old)
    borrow_before_old = BorrowSlip(
        reader_id=reader_id,
        borrow_date=initial_expiry,  # Exact boundary: `borrow_date == initial_expiry`
        due_date=initial_expiry + timedelta(days=4),
    )
    db_session.add(borrow_before_old)
    await db_session.commit()
    assert borrow_id > 0

    # Delete Slip 2 -> succeeds, reverts `docgia.card_expiry_date` to `slip1_expiry`,
    # and automatically unlocks Slip 1 as the new latest slip!
    del2 = await client.delete(f"/api/v1/readers/renewals/{slip2_id}")
    assert del2.status_code == 200, del2.text
    assert del2.json()["message"] == Messages.RENEWAL_DELETE_SUCCESS

    reader_after_del2 = (await client.get(f"/api/v1/readers/{reader_id}")).json()
    assert reader_after_del2["card_expiry_date"] == slip1_expiry.isoformat()
    assert reader_after_del2["transaction_counts"]["renewals"] == 1

    d1_unlocked = (await client.get(f"/api/v1/readers/renewals/{slip1_id}")).json()
    assert d1_unlocked["is_latest"] is True
    assert d1_unlocked["can_edit"] is True
    assert d1_unlocked["can_delete"] is True
    assert d1_unlocked["previous_renewal_date"] is None

    # Delete Slip 1 -> succeeds even with borrow on `initial_expiry`, reverting expiry back.
    del1 = await client.delete(f"/api/v1/readers/renewals/{slip1_id}")
    assert del1.status_code == 200, del1.text

    reader_after_del1 = (await client.get(f"/api/v1/readers/{reader_id}")).json()
    assert reader_after_del1["card_expiry_date"] == initial_expiry.isoformat()
    assert reader_after_del1["transaction_counts"]["renewals"] == 0
    # Still has `borrow_before_old`, so `can_delete` is False until borrow is removed.
    assert reader_after_del1["can_delete"] is False

    # Remove `borrow_before_old` -> reader now has 0 transactions, so `can_delete` becomes True
    # and reader can be hard-deleted cleanly!
    await db_session.delete(borrow_before_old)
    await db_session.commit()
    reader_clean = (await client.get(f"/api/v1/readers/{reader_id}")).json()
    assert reader_clean["can_delete"] is True
    assert (await client.delete(f"/api/v1/readers/{reader_id}")).status_code == 200


async def test_renewal_delete_concurrent_with_new_renewal_borrow_and_double_delete(
    db_session: AsyncSession,
    migrate_test_database: str,
) -> None:
    """Verify `DOCGIA FOR UPDATE` serializes delete vs new renewal, borrow, and double delete."""
    today = get_today()
    card_created = today - timedelta(days=360)
    initial_expiry = add_months_clamped(card_created, 6)
    renewal1_day = today - timedelta(days=60)
    renewal1_expiry = add_months_clamped(renewal1_day, 6)
    renewal2_day = today - timedelta(days=10)

    engine = create_async_engine(migrate_test_database, poolclass=NullPool)
    session_factory = async_sessionmaker(
        bind=engine,
        class_=AsyncSession,
        expire_on_commit=False,
        autoflush=False,
    )

    try:
        # --- Scenario A: Concurrent new renewal vs delete of Slip 1 -> 409 RENEWAL_NOT_LATEST ---
        r_a = Reader(
            full_name="Độc giả đồng thời hủy vs gia hạn mới",
            reader_type_id=1,
            birth_date=date(today.year - 25, 3, 15),
            address="TP.HCM",
            email="concurrent_del_vs_renew@example.com",
            card_created_date=card_created,
            card_expiry_date=renewal1_expiry,
            total_debt=Decimal("0"),
        )
        db_session.add(r_a)
        await db_session.flush()
        s_a = CardRenewalSlip(
            reader_id=r_a.id,
            renewal_date=renewal1_day,
            old_expiry_date=initial_expiry,
            new_expiry_date=renewal1_expiry,
        )
        db_session.add(s_a)
        await db_session.commit()
        r_a_id, s_a_id = r_a.id, s_a.id

        lock_a = asyncio.Event()

        async def worker_a_renews() -> int:
            async with session_factory() as session:
                locked = await session.scalar(
                    select(Reader).where(Reader.id == r_a_id).with_for_update()
                )
                assert locked is not None
                lock_a.set()
                await asyncio.sleep(0.05)
                res = await readers_service.renew_reader_card(
                    session,
                    r_a_id,
                    RenewalCreateRequest(renewal_date=renewal2_day, confirmed=True),
                )
                return res.id

        async def worker_a_deletes_old() -> tuple[int, str]:
            await lock_a.wait()
            async with session_factory() as session:
                try:
                    await readers_service.delete_renewal_slip(session, s_a_id)
                except AppError as exc:
                    return exc.status_code, exc.code
                raise AssertionError("Expected 409 RENEWAL_NOT_LATEST")

        new_slip_id, del_a_result = await asyncio.gather(
            worker_a_renews(),
            worker_a_deletes_old(),
        )
        assert new_slip_id > s_a_id
        assert del_a_result == (409, "RENEWAL_NOT_LATEST")

        # --- Scenario B: Concurrent borrow after old_expiry vs delete -> 409 LOCKED_BY_BORROW ---
        r_b = Reader(
            full_name="Độc giả đồng thời hủy vs mượn sách",
            reader_type_id=1,
            birth_date=date(today.year - 25, 3, 15),
            address="TP.HCM",
            email="concurrent_del_vs_borrow@example.com",
            card_created_date=card_created,
            card_expiry_date=renewal1_expiry,
            total_debt=Decimal("0"),
        )
        db_session.add(r_b)
        await db_session.flush()
        s_b = CardRenewalSlip(
            reader_id=r_b.id,
            renewal_date=renewal1_day,
            old_expiry_date=initial_expiry,
            new_expiry_date=renewal1_expiry,
        )
        db_session.add(s_b)
        await db_session.commit()
        r_b_id, s_b_id = r_b.id, s_b.id

        lock_b = asyncio.Event()

        async def worker_b_borrows() -> None:
            async with session_factory() as session:
                locked = await session.scalar(
                    select(Reader).where(Reader.id == r_b_id).with_for_update()
                )
                assert locked is not None
                lock_b.set()
                await asyncio.sleep(0.05)
                session.add(
                    BorrowSlip(
                        reader_id=r_b_id,
                        borrow_date=renewal1_day + timedelta(days=5),
                        due_date=renewal1_day + timedelta(days=9),
                    )
                )
                await session.commit()

        async def worker_b_deletes() -> tuple[int, str]:
            await lock_b.wait()
            async with session_factory() as session:
                try:
                    await readers_service.delete_renewal_slip(session, s_b_id)
                except AppError as exc:
                    return exc.status_code, exc.code
                raise AssertionError("Expected 409 RENEWAL_LOCKED_BY_BORROW")

        _, del_b_result = await asyncio.gather(worker_b_borrows(), worker_b_deletes())
        assert del_b_result == (409, "RENEWAL_LOCKED_BY_BORROW")

        # --- Scenario C: Double concurrent delete -> 1 succeeds, 1 cleanly gets 404 ---
        r_c = Reader(
            full_name="Độc giả đồng thời hủy 2 lần",
            reader_type_id=1,
            birth_date=date(today.year - 25, 3, 15),
            address="TP.HCM",
            email="concurrent_double_del@example.com",
            card_created_date=card_created,
            card_expiry_date=renewal1_expiry,
            total_debt=Decimal("0"),
        )
        db_session.add(r_c)
        await db_session.flush()
        s_c = CardRenewalSlip(
            reader_id=r_c.id,
            renewal_date=renewal1_day,
            old_expiry_date=initial_expiry,
            new_expiry_date=renewal1_expiry,
        )
        db_session.add(s_c)
        await db_session.commit()
        r_c_id, s_c_id = r_c.id, s_c.id

        async def worker_c_delete() -> str:
            async with session_factory() as session:
                try:
                    await readers_service.delete_renewal_slip(session, s_c_id)
                    return "OK"
                except AppError as exc:
                    return f"{exc.status_code}:{exc.code}"

        c_outcomes = sorted(await asyncio.gather(worker_c_delete(), worker_c_delete()))
        assert c_outcomes == ["404:NOT_FOUND", "OK"]

        async with session_factory() as verify_session:
            refreshed_c = await verify_session.get(Reader, r_c_id)
            assert refreshed_c is not None
            assert refreshed_c.card_expiry_date == initial_expiry
            remaining_c = await verify_session.get(CardRenewalSlip, s_c_id)
            assert remaining_c is None

        # --- Scenario D: Concurrent edit while slip is deleted -> 404 NOT_FOUND ---
        r_d = Reader(
            full_name="Độc giả đồng thời sửa vs hủy",
            reader_type_id=1,
            birth_date=date(today.year - 25, 3, 15),
            address="TP.HCM",
            email="concurrent_edit_vs_del@example.com",
            card_created_date=card_created,
            card_expiry_date=renewal1_expiry,
            total_debt=Decimal("0"),
        )
        db_session.add(r_d)
        await db_session.flush()
        s_d = CardRenewalSlip(
            reader_id=r_d.id,
            renewal_date=renewal1_day,
            old_expiry_date=initial_expiry,
            new_expiry_date=renewal1_expiry,
        )
        db_session.add(s_d)
        await db_session.commit()
        r_d_id, s_d_id = r_d.id, s_d.id

        lock_d = asyncio.Event()

        async def worker_d_deletes() -> str:
            async with session_factory() as session:
                locked = await session.scalar(
                    select(Reader).where(Reader.id == r_d_id).with_for_update()
                )
                assert locked is not None
                lock_d.set()
                await asyncio.sleep(0.05)
                return await readers_service.delete_renewal_slip(session, s_d_id)

        async def worker_d_edits() -> tuple[int, str]:
            await lock_d.wait()
            async with session_factory() as session:
                try:
                    await readers_service.update_renewal_slip(
                        session,
                        s_d_id,
                        RenewalUpdateRequest(renewal_date=renewal2_day),
                    )
                except AppError as exc:
                    return exc.status_code, exc.code
                raise AssertionError("Expected 404 NOT_FOUND")

        _, edit_d_result = await asyncio.gather(worker_d_deletes(), worker_d_edits())
        assert edit_d_result == (404, "NOT_FOUND")
    finally:
        await engine.dispose()
