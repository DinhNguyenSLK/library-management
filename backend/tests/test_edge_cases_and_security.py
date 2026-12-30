"""Exhaustive edge-case, security, concurrency, Unicode, and audit-gap test suite."""

import asyncio
import unicodedata
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from io import BytesIO
from zoneinfo import ZoneInfo

import openpyxl
import pytest
from httpx import AsyncClient
from pydantic import ValidationError
from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core import timezone as app_timezone
from app.core.config import Settings
from app.core.constants import (
    MAX_BOOK_PRICE,
    BookCopyStatus,
    FunctionId,
    Messages,
    ReturnCondition,
    SystemGroupName,
)
from app.core.security import verify_password
from app.core.timezone import get_today
from app.db.seed import seed_database
from app.models import (
    BookCopy,
    BookEdition,
    BorrowDetail,
    LossDamageRecord,
    Reader,
)
from tests.helpers import (
    create_and_login_custom_user,
    create_reader,
    create_title_and_copies,
    login,
    login_admin,
    make_client,
    seed_book_copies,
    seed_staff_user,
)


def _to_nfd(value: str) -> str:
    return unicodedata.normalize("NFD", value)


# =============================================================================
# H1: UNICODE NFD -> NFC NORMALIZATION & BYTE-EXACT PASSWORDS
# =============================================================================


async def test_h1_unicode_nfd_return_conditions_and_storage(
    client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    """NFD Vietnamese return conditions are accepted on POST /returns and stored as NFC."""
    await login_admin(client)
    today = get_today()

    reader = await create_reader(client, card_created_date=today - timedelta(days=30))
    copies = await seed_book_copies(
        client,
        title="Sách Kiểm Tra NFD",
        price=40000,
        quantity=3,
        receipt_date=today - timedelta(days=20),
    )

    borrow_res = await client.post(
        "/api/v1/borrows",
        json={
            "reader_id": reader["id"],
            "borrow_date": (today - timedelta(days=2)).isoformat(),
            "copy_ids": copies,
        },
    )
    assert borrow_res.status_code == 201, borrow_res.text

    nfd_normal = _to_nfd(ReturnCondition.NORMAL.value)
    nfd_lost = _to_nfd(ReturnCondition.LOST.value)
    nfd_damaged = _to_nfd(ReturnCondition.DAMAGED.value)
    assert nfd_normal != ReturnCondition.NORMAL.value
    assert nfd_lost != ReturnCondition.LOST.value
    assert nfd_damaged != ReturnCondition.DAMAGED.value

    ret_res = await client.post(
        "/api/v1/returns",
        json={
            "reader_id": reader["id"],
            "return_date": today.isoformat(),
            "items": [
                {"copy_id": copies[0], "return_condition": nfd_normal},
                {"copy_id": copies[1], "return_condition": nfd_lost},
                {"copy_id": copies[2], "return_condition": nfd_damaged},
            ],
        },
    )
    assert ret_res.status_code == 201, ret_res.text
    ret_items = ret_res.json()["items"]
    assert [it["return_condition"] for it in ret_items] == [
        ReturnCondition.NORMAL.value,
        ReturnCondition.LOST.value,
        ReturnCondition.DAMAGED.value,
    ]

    loss_records = (await db_session.scalars(select(LossDamageRecord))).all()
    assert len(loss_records) == 2
    for rec in loss_records:
        assert unicodedata.is_normalized("NFC", rec.book_condition)
    assert {rec.book_condition for rec in loss_records} == {
        ReturnCondition.LOST.value,
        ReturnCondition.DAMAGED.value,
    }


async def test_h1_unicode_nfd_vs_nfc_duplicate_guards_and_edition_reuse(
    client: AsyncClient,
) -> None:
    """NFD vs NFC duplicates return 409 across catalogs/groups/titles and reuse SACH edition."""
    await login_admin(client)
    today = get_today()

    # 1) LOAIDOCGIA
    rt_nfc = "Độc giả ưu tiên"
    assert (
        await client.post("/api/v1/catalogs/reader-types", json={"name": rt_nfc})
    ).status_code == 201
    rt_dup = await client.post("/api/v1/catalogs/reader-types", json={"name": _to_nfd(rt_nfc)})
    assert rt_dup.status_code == 409

    # 2) THELOAI
    genre_nfc = "Văn học hiện đại"
    assert (
        await client.post("/api/v1/catalogs/genres", json={"name": genre_nfc})
    ).status_code == 201
    genre_dup = await client.post("/api/v1/catalogs/genres", json={"name": _to_nfd(genre_nfc)})
    assert genre_dup.status_code == 409

    # 3) TACGIA
    author_nfc = "Nguyễn Trãi Đại Việt"
    assert (
        await client.post("/api/v1/catalogs/authors", json={"name": author_nfc})
    ).status_code == 201
    author_dup = await client.post("/api/v1/catalogs/authors", json={"name": _to_nfd(author_nfc)})
    assert author_dup.status_code == 409

    # 4) NHOMNGUOIDUNG
    group_nfc = "Nhóm kiểm duyệt nội bộ"
    assert (await client.post("/api/v1/groups", json={"name": group_nfc})).status_code == 201
    group_dup = await client.post("/api/v1/groups", json={"name": _to_nfd(group_nfc)})
    assert group_dup.status_code == 409

    # 5) DAUSACH
    title_nfc = "Tiếng Việt Thực Hành"
    t1 = await client.post(
        "/api/v1/book-titles",
        json={"title": title_nfc, "genre_id": 1, "author_ids": [1]},
    )
    assert t1.status_code == 201
    title_id = t1.json()["id"]
    t_dup = await client.post(
        "/api/v1/book-titles",
        json={"title": _to_nfd(title_nfc), "genre_id": 1, "author_ids": [1]},
    )
    assert t_dup.status_code == 409

    # 6) SACH edition reuse on POST /book-receipts (NFC vs NFD publisher)
    pub_nfc = "NXB Thế Giới Mới"
    r1 = await client.post(
        "/api/v1/book-receipts",
        json={
            "receipt_date": today.isoformat(),
            "items": [
                {
                    "book_title_id": title_id,
                    "publisher": pub_nfc,
                    "publish_year": today.year,
                    "price": 65000,
                    "quantity": 1,
                }
            ],
        },
    )
    assert r1.status_code == 201
    r2 = await client.post(
        "/api/v1/book-receipts",
        json={
            "receipt_date": today.isoformat(),
            "items": [
                {
                    "book_title_id": title_id,
                    "publisher": _to_nfd(pub_nfc),
                    "publish_year": today.year,
                    "price": 65000,
                    "quantity": 1,
                }
            ],
        },
    )
    assert r2.status_code == 201
    assert r1.json()["items"][0]["edition_id"] == r2.json()["items"][0]["edition_id"]


async def test_h1_unicode_nfd_search_queries_match_nfc_rows(client: AsyncClient) -> None:
    """NFD search parameters match NFC PostgreSQL rows across all 6 searchable endpoints."""
    await login_admin(client)
    today = get_today()

    reader = await create_reader(
        client,
        full_name="Nguyễn Văn Đạt",
        card_created_date=today - timedelta(days=10),
    )
    author_res = await client.post("/api/v1/catalogs/authors", json={"name": "Đoàn Giỏi Nam Bộ"})
    assert author_res.status_code == 201
    author_id = author_res.json()["id"]

    title_id, copy_ids = await create_title_and_copies(
        client,
        title="Chí Phèo Tập Truyện",
        author_ids=[author_id],
        receipt_date=today - timedelta(days=5),
        quantity=1,
    )
    acct_res = await client.post(
        "/api/v1/accounts",
        json={
            "full_name": "Đỗ Thị Hương Giang",
            "group_id": 2,
            "username": "huong_nfc",
            "password": "password123",
        },
    )
    assert acct_res.status_code == 201

    res_readers = await client.get("/api/v1/readers", params={"full_name": _to_nfd("Đạt")})
    assert [item["id"] for item in res_readers.json()["items"]] == [reader["id"]]

    res_lookup = await client.get("/api/v1/readers/lookup", params={"q": _to_nfd("Nguyễn Văn Đạt")})
    assert [item["id"] for item in res_lookup.json()["items"]] == [reader["id"]]

    res_copies = await client.get("/api/v1/books/copies", params={"title": _to_nfd("Chí Phèo")})
    assert [item["copy_id"] for item in res_copies.json()["items"]] == copy_ids

    res_titles = await client.get("/api/v1/book-titles", params={"q": _to_nfd("Chí Phèo")})
    assert [item["id"] for item in res_titles.json()["items"]] == [title_id]

    res_authors = await client.get(
        "/api/v1/catalogs/authors",
        params={"q": _to_nfd("Đoàn Giỏi Nam Bộ")},
    )
    assert [item["id"] for item in res_authors.json()["items"]] == [author_id]

    res_accounts = await client.get("/api/v1/accounts", params={"q": _to_nfd("Đỗ Thị Hương")})
    assert [item["username"] for item in res_accounts.json()["items"]] == ["huong_nfc"]


async def test_h1_passwords_stay_byte_exact_untrimmed_and_nfd_distinct(
    client: AsyncClient,
) -> None:
    """Passwords are never trimmed or NFC-normalized across MH30 create and MH31 reset."""
    await login_admin(client)

    padded_pwd = "  secret123  "
    create_res = await client.post(
        "/api/v1/accounts",
        json={
            "full_name": "Nhân Viên Mật Khẩu",
            "group_id": 2,
            "username": "byte_exact_user",
            "password": padded_pwd,
        },
    )
    assert create_res.status_code == 201

    # Untrimmed padded password logs in; trimmed version fails with 401.
    assert (
        await client.post(
            "/api/v1/auth/login",
            json={"username": "byte_exact_user", "password": "secret123"},
        )
    ).status_code == 401
    assert (
        await client.post(
            "/api/v1/auth/login",
            json={"username": "byte_exact_user", "password": padded_pwd},
        )
    ).status_code == 200

    # MH31 reset to padded password preserves surrounding spaces.
    await login_admin(client)
    reset_padded = "  new_pad_pwd  "
    assert (
        await client.put(
            "/api/v1/accounts/byte_exact_user",
            json={
                "full_name": "Nhân Viên Mật Khẩu",
                "group_id": 2,
                "new_password": reset_padded,
            },
        )
    ).status_code == 200
    assert (
        await client.post(
            "/api/v1/auth/login",
            json={"username": "byte_exact_user", "password": "new_pad_pwd"},
        )
    ).status_code == 401
    assert (
        await client.post(
            "/api/v1/auth/login",
            json={"username": "byte_exact_user", "password": reset_padded},
        )
    ).status_code == 200

    # MH31 reset to NFD Unicode password remains byte-distinct from NFC equivalent.
    await login_admin(client)
    nfc_pwd = "mậtkhẩu123"
    nfd_pwd = _to_nfd(nfc_pwd)
    assert nfd_pwd != nfc_pwd
    assert (
        await client.put(
            "/api/v1/accounts/byte_exact_user",
            json={
                "full_name": "Nhân Viên Mật Khẩu",
                "group_id": 2,
                "new_password": nfd_pwd,
            },
        )
    ).status_code == 200
    assert (
        await client.post(
            "/api/v1/auth/login",
            json={"username": "byte_exact_user", "password": nfc_pwd},
        )
    ).status_code == 401
    assert (
        await client.post(
            "/api/v1/auth/login",
            json={"username": "byte_exact_user", "password": nfd_pwd},
        )
    ).status_code == 200


# =============================================================================
# H2: EDIT READER (UNCHANGED DOB, HISTORICAL RENEWAL CHECK, IMMUTABLE FORBID)
# =============================================================================


async def test_h2_update_reader_unchanged_dob_historical_renewal_and_extra_forbid(
    client: AsyncClient,
) -> None:
    """Verify H2 rules: unchanged DOB skips age check, changed DOB checks renewals, extra=forbid."""
    await login_admin(client)
    today = get_today()
    ref_year = today.year - 2

    # 1) Create 18yo reader, tighten TuoiToiThieu=20, edit address/email keeping DOB -> 200.
    created_date = date(ref_year, 3, 15)
    r_young = await create_reader(
        client,
        full_name="Độc Giả 18 Tuổi",
        birth_date=date(ref_year - 18, 3, 15),
        card_created_date=created_date,
    )
    assert (await client.put("/api/v1/settings", json={"TuoiToiThieu": 20})).status_code == 200

    edit_unchanged = await client.put(
        f"/api/v1/readers/{r_young['id']}",
        json={
            "full_name": "Độc Giả 18 Tuổi",
            "reader_type_id": 1,
            "birth_date": r_young["birth_date"],
            "address": "999 Đường Mới, TP.HCM",
            "email": "moi18@example.com",
        },
    )
    assert edit_unchanged.status_code == 200, edit_unchanged.text
    assert edit_unchanged.json()["address"] == "999 Đường Mới, TP.HCM"
    assert edit_unchanged.json()["email"] == "moi18@example.com"

    # Restore default min age.
    assert (await client.put("/api/v1/settings", json={"TuoiToiThieu": 18})).status_code == 200

    # 2) Changed DOB valid at card_created_date (age 55) but violating historical renewal (age 56).
    r_hist = await create_reader(
        client,
        full_name="Độc Giả Lịch Sử Gia Hạn",
        birth_date=date(ref_year - 54, 1, 10),
        card_created_date=date(ref_year, 2, 1),  # Age 54 at creation
    )
    hist_renewal_date = date(ref_year + 1, 2, 1)  # Age 55 at renewal
    renew_res = await client.post(
        f"/api/v1/readers/{r_hist['id']}/renewals",
        json={"renewal_date": hist_renewal_date.isoformat(), "confirmed": False},
    )
    assert renew_res.status_code == 201, renew_res.text

    earlier_dob = date(ref_year - 55, 1, 10)  # Age 55 at card_created, 56 at hist_renewal_date!
    bad_edit = await client.put(
        f"/api/v1/readers/{r_hist['id']}",
        json={
            "full_name": r_hist["full_name"],
            "reader_type_id": 1,
            "birth_date": earlier_dob.isoformat(),
            "address": r_hist["address"],
            "email": r_hist["email"],
        },
    )
    assert bad_edit.status_code == 400, bad_edit.text
    bad_body = bad_edit.json()
    assert bad_body["code"] == "INVALID_READER_AGE"
    assert bad_body["details"]["reference_date"] == hist_renewal_date.isoformat()
    assert hist_renewal_date.strftime("%d/%m/%Y") in bad_body["message"]

    # 3) Always-immutable extra fields rejected with 422 (`extra="forbid"`), explicit null
    # `card_created_date` rejected with 422, and changing `card_created_date` on a reader with
    # existing transactions (`can_delete == false`) rejected with 409.
    base_edit = {
        "full_name": r_hist["full_name"],
        "reader_type_id": 1,
        "birth_date": r_hist["birth_date"],
        "address": r_hist["address"],
        "email": r_hist["email"],
    }
    for extra_key, extra_val in (
        ("card_expiry_date", "2099-01-01"),
        ("total_debt", 0),
    ):
        res_extra = await client.put(
            f"/api/v1/readers/{r_hist['id']}",
            json={**base_edit, extra_key: extra_val},
        )
        assert res_extra.status_code == 422, f"Expected 422 for immutable field {extra_key}"

    res_null_created = await client.put(
        f"/api/v1/readers/{r_hist['id']}",
        json={**base_edit, "card_created_date": None},
    )
    assert res_null_created.status_code == 422

    res_locked_created = await client.put(
        f"/api/v1/readers/{r_hist['id']}",
        json={**base_edit, "card_created_date": "2020-01-01"},
    )
    assert res_locked_created.status_code == 409, res_locked_created.text
    assert res_locked_created.json()["code"] == "READER_CARD_CREATED_DATE_LOCKED"
    assert res_locked_created.json()["details"]["transaction_counts"]["renewals"] == 1

    # Passing the unchanged `card_created_date` on a reader with transactions is still allowed.
    res_same_created = await client.put(
        f"/api/v1/readers/{r_hist['id']}",
        json={**base_edit, "card_created_date": r_hist["card_created_date"]},
    )
    assert res_same_created.status_code == 200, res_same_created.text
    assert res_same_created.json()["card_created_date"] == r_hist["card_created_date"]
    assert res_same_created.json()["card_expiry_date"] == renew_res.json()["new_expiry_date"]


# =============================================================================
# H3 (OPTION 1A): CARD RENEWAL NON-EXTENSION & STALE CONFIRMATION GUARD
# =============================================================================


async def test_h3_renewal_shortening_same_day_and_stale_confirmation(client: AsyncClient) -> None:
    """Verify H3 Option 1A blocks non-extending renewals before confirmation and stale dates."""
    await login_admin(client)
    today = get_today()
    y = today.year - 1

    # Step 1: Set ThoiHanThe = 3, create card on (y-1)-12-30 -> old_expiry = y-03-30.
    assert (await client.put("/api/v1/settings", json={"ThoiHanThe": 3})).status_code == 200
    reader = await create_reader(
        client,
        full_name="Độc Giả Gia Hạn H3",
        birth_date=date(y - 25, 5, 5),
        card_created_date=date(y - 1, 12, 30),
    )
    assert reader["card_expiry_date"] == date(y, 3, 30).isoformat()

    # Step 2: Set ThoiHanThe = 1, renew early on y-02-28 (<= y-03-30) -> stacks from y-03-30
    # to y-04-30 (preserving remaining days!).
    assert (await client.put("/api/v1/settings", json={"ThoiHanThe": 1})).status_code == 200
    early_stacked = await client.post(
        f"/api/v1/readers/{reader['id']}/renewals",
        json={
            "renewal_date": date(y, 2, 28).isoformat(),
            "confirmed": True,
            "expected_old_expiry_date": date(y, 3, 30).isoformat(),
        },
    )
    assert early_stacked.status_code == 201, early_stacked.text
    assert early_stacked.json()["old_expiry_date"] == date(y, 3, 30).isoformat()
    assert early_stacked.json()["new_expiry_date"] == date(y, 4, 30).isoformat()

    # Step 3: Restore ThoiHanThe = 6, renew after expiry on y-05-01 (> y-04-30) -> y-11-01.
    assert (await client.put("/api/v1/settings", json={"ThoiHanThe": 6})).status_code == 200
    after_expiry = await client.post(
        f"/api/v1/readers/{reader['id']}/renewals",
        json={
            "renewal_date": date(y, 5, 1).isoformat(),
            "confirmed": True,
            "expected_old_expiry_date": date(y, 4, 30).isoformat(),
        },
    )
    assert after_expiry.status_code == 201
    assert after_expiry.json()["new_expiry_date"] == date(y, 11, 1).isoformat()

    # Step 4: Stale expected_old_expiry_date -> 409 RENEWAL_CONFIRMATION_REQUIRED with latest date!
    stale_conf = await client.post(
        f"/api/v1/readers/{reader['id']}/renewals",
        json={
            "renewal_date": date(y, 6, 1).isoformat(),
            "confirmed": True,
            "expected_old_expiry_date": date(y, 3, 30).isoformat(),
        },
    )
    assert stale_conf.status_code == 409
    assert stale_conf.json()["code"] == "RENEWAL_CONFIRMATION_REQUIRED"
    assert stale_conf.json()["details"]["old_expiry_date"] == date(y, 11, 1).isoformat()

    # Step 5: Valid early renewal with matching expected_old_expiry_date stacks +6m from y-11-01!
    valid_conf = await client.post(
        f"/api/v1/readers/{reader['id']}/renewals",
        json={
            "renewal_date": date(y, 6, 1).isoformat(),
            "confirmed": True,
            "expected_old_expiry_date": date(y, 11, 1).isoformat(),
        },
    )
    assert valid_conf.status_code == 201
    assert valid_conf.json()["new_expiry_date"] == date(y + 1, 5, 1).isoformat()


# =============================================================================
# H4 (OPTION 4A): HTTP 500 CRASH PREVENTIONS
# =============================================================================


async def test_h4_return_numeric_overflow_fine_and_debt(client: AsyncClient) -> None:
    """Verify NUMERIC(12,0) overflow returns 400 FINE_AMOUNT_OVERFLOW & DEBT_AMOUNT_OVERFLOW."""
    await login_admin(client)
    today = get_today()

    reader = await create_reader(client, card_created_date=today - timedelta(days=30))
    copies = await seed_book_copies(
        client,
        title="Sách Quý Hiếm Tối Đa",
        price=MAX_BOOK_PRICE,
        quantity=2,
        receipt_date=today - timedelta(days=20),
    )

    # Borrow both copies.
    borrow_res = await client.post(
        "/api/v1/borrows",
        json={
            "reader_id": reader["id"],
            "borrow_date": (today - timedelta(days=1)).isoformat(),
            "copy_ids": copies,
        },
    )
    assert borrow_res.status_code == 201

    # Case 1: `TriGia = 999_999_999_999` * `TiLeBoiThuong = 2.00` -> 400 FINE_AMOUNT_OVERFLOW.
    assert (await client.put("/api/v1/settings", json={"TiLeBoiThuong": 2.0})).status_code == 200
    fine_overflow = await client.post(
        "/api/v1/returns",
        json={
            "reader_id": reader["id"],
            "return_date": today.isoformat(),
            "items": [{"copy_id": copies[0], "return_condition": ReturnCondition.LOST.value}],
        },
    )
    assert fine_overflow.status_code == 400, fine_overflow.text
    assert fine_overflow.json()["code"] == "FINE_AMOUNT_OVERFLOW"

    # Case 2: `TiLeBoiThuong = 1.00`: first lost copy brings total_debt to 999_999_999_999;
    # second lost copy overflows existing_debt + period_fine -> 400 DEBT_AMOUNT_OVERFLOW.
    assert (await client.put("/api/v1/settings", json={"TiLeBoiThuong": 1.0})).status_code == 200
    first_lost = await client.post(
        "/api/v1/returns",
        json={
            "reader_id": reader["id"],
            "return_date": today.isoformat(),
            "items": [{"copy_id": copies[0], "return_condition": ReturnCondition.LOST.value}],
        },
    )
    assert first_lost.status_code == 201
    assert first_lost.json()["new_total_debt"] == MAX_BOOK_PRICE

    debt_overflow = await client.post(
        "/api/v1/returns",
        json={
            "reader_id": reader["id"],
            "return_date": today.isoformat(),
            "items": [{"copy_id": copies[1], "return_condition": ReturnCondition.LOST.value}],
        },
    )
    assert debt_overflow.status_code == 400, debt_overflow.text
    assert debt_overflow.json()["code"] == "DEBT_AMOUNT_OVERFLOW"


async def test_h4_book_receipt_chunked_batch_insert_1050_copies(
    client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    """Inserting 1,050 copies in one receipt spans 2 batches cleanly with exact 1,050 IDs."""
    await login_admin(client)
    today = get_today()

    title_res = await client.post(
        "/api/v1/book-titles",
        json={"title": "Giáo Trình Nhập Lô Lớn", "genre_id": 1, "author_ids": [1]},
    )
    assert title_res.status_code == 201
    title_id = title_res.json()["id"]

    receipt_res = await client.post(
        "/api/v1/book-receipts",
        json={
            "receipt_date": today.isoformat(),
            "items": [
                {
                    "book_title_id": title_id,
                    "publisher": "NXB Đại Học",
                    "publish_year": today.year,
                    "price": 25000,
                    "quantity": 1050,
                }
            ],
        },
    )
    assert receipt_res.status_code == 201, receipt_res.text
    body = receipt_res.json()
    assert body["total_copies_created"] == 1050
    copy_ids = body["items"][0]["copy_ids"]
    assert len(copy_ids) == 1050
    assert len(set(copy_ids)) == 1050

    db_count = await db_session.scalar(select(func.count()).select_from(BookCopy))
    assert db_count == 1050


async def test_h4_date_overflow_guards_readers_renewals_and_borrows(client: AsyncClient) -> None:
    """Extreme ThoiHanThe / SoNgayMuonToiDa return 400 DATE_OVERFLOW (never HTTP 500)."""
    await login_admin(client)
    today = get_today()

    # 1) POST /readers with ThoiHanThe = 200_000 -> 400 DATE_OVERFLOW.
    assert (await client.put("/api/v1/settings", json={"ThoiHanThe": 200_000})).status_code == 200
    reader_overflow = await client.post(
        "/api/v1/readers",
        json={
            "full_name": "Độc Giả Tràn Ngày",
            "reader_type_id": 1,
            "birth_date": date(today.year - 25, 1, 1).isoformat(),
            "address": "TP.HCM",
            "email": "overflow@example.com",
            "card_created_date": today.isoformat(),
        },
    )
    assert reader_overflow.status_code == 400, reader_overflow.text
    assert reader_overflow.json()["code"] == "DATE_OVERFLOW"

    # 2) POST /readers/{id}/renewals with ThoiHanThe = 200_000 -> 400 DATE_OVERFLOW.
    assert (await client.put("/api/v1/settings", json={"ThoiHanThe": 6})).status_code == 200
    reader = await create_reader(client, card_created_date=today - timedelta(days=200))
    assert (await client.put("/api/v1/settings", json={"ThoiHanThe": 200_000})).status_code == 200
    renew_overflow = await client.post(
        f"/api/v1/readers/{reader['id']}/renewals",
        json={"renewal_date": today.isoformat(), "confirmed": False},
    )
    assert renew_overflow.status_code == 400, renew_overflow.text
    assert renew_overflow.json()["code"] == "DATE_OVERFLOW"

    # 3) POST /borrows with SoNgayMuonToiDa = 5_000_000 -> 400 DATE_OVERFLOW.
    assert (await client.put("/api/v1/settings", json={"ThoiHanThe": 6})).status_code == 200
    valid_reader = await create_reader(client, card_created_date=today - timedelta(days=10))
    copies = await seed_book_copies(client, receipt_date=today - timedelta(days=5), quantity=1)
    assert (
        await client.put("/api/v1/settings", json={"SoNgayMuonToiDa": 5_000_000})
    ).status_code == 200
    borrow_overflow = await client.post(
        "/api/v1/borrows",
        json={
            "reader_id": valid_reader["id"],
            "borrow_date": today.isoformat(),
            "copy_ids": copies,
        },
    )
    assert borrow_overflow.status_code == 400, borrow_overflow.text
    assert borrow_overflow.json()["code"] == "DATE_OVERFLOW"


async def test_h4_settings_huge_strings_and_negative_zero_and_control_chars(
    client: AsyncClient,
) -> None:
    """Oversized number strings, -0.00 normalization, and NUL/C0 chars never return 500."""
    await login_admin(client)

    huge_int = await client.put("/api/v1/settings", json={"TuoiToiDa": "9" * 5000})
    assert huge_int.status_code == 400
    assert huge_int.json()["code"] == "INVALID_PARAMETER_VALUE"

    huge_dec = await client.put("/api/v1/settings", json={"TiLeBoiThuong": "1e1000000"})
    assert huge_dec.status_code == 400
    assert huge_dec.json()["code"] == "INVALID_PARAMETER_VALUE"

    neg_zero = await client.put("/api/v1/settings", json={"TiLeBoiThuong": "-0.00"})
    assert neg_zero.status_code == 200
    assert neg_zero.json()["settings"]["TiLeBoiThuong"] == 0.0
    assert str(neg_zero.json()["settings"]["TiLeBoiThuong"]) == "0.0"

    # NUL byte & C0 control chars in URL query params -> 400 INVALID_CHARACTERS.
    for path in (
        "/api/v1/readers?full_name=abc%00def",
        "/api/v1/books/copies?title=book%07bell",
        "/api/v1/catalogs/authors?q=test%1Fctrl",
    ):
        res = await client.get(path)
        assert res.status_code == 400, f"Expected 400 for {path}, got {res.status_code}"
        assert res.json()["code"] == "INVALID_CHARACTERS"

    # NUL byte & C0 control chars in JSON body:
    # - Raw string fields on PUT /settings -> 400 INVALID_CHARACTERS.
    ctrl_settings = await client.put("/api/v1/settings", json={"TuoiToiDa": "55\x00"})
    assert ctrl_settings.status_code == 400
    assert ctrl_settings.json()["code"] == "INVALID_CHARACTERS"

    ctrl_bell = await client.put("/api/v1/settings", json={"TiLeBoiThuong": "1.0\x07"})
    assert ctrl_bell.status_code == 400
    assert ctrl_bell.json()["code"] == "INVALID_CHARACTERS"

    # - Schema-validated NfcText / RawPasswordText fields reject NUL/C0 cleanly (422, never 500).
    for endpoint, payload in (
        ("/api/v1/catalogs/genres", {"name": "Khoa\x00Học"}),
        ("/api/v1/catalogs/genres", {"name": "Khoa\x07Học"}),
        (
            "/api/v1/accounts",
            {
                "full_name": "Test User",
                "group_id": 2,
                "username": "ctrl_user",
                "password": "pass\x00word",
            },
        ),
    ):
        resp = await client.post(endpoint, json=payload)
        assert resp.status_code in (400, 422), resp.text


# =============================================================================
# H5: CASE-INSENSITIVE SACH.NHAXUATBAN + MIGRATION 0002 INDEX
# =============================================================================


async def test_h5_case_insensitive_publisher_index_and_concurrent_edition_reuse(
    concurrent_app: tuple[object, async_sessionmaker[AsyncSession]],
) -> None:
    """Verify `uq_sach_edition_lower` index exists and case-variant publishers reuse `MaSach`."""
    app, session_factory = concurrent_app
    today = get_today()

    # 1) Verify `uq_sach_edition_lower` exists in PostgreSQL `pg_indexes`.
    async with session_factory() as check_db:
        idx_exists = await check_db.scalar(
            text(
                "SELECT 1 FROM pg_indexes "
                "WHERE schemaname = 'public' AND tablename = 'sach' "
                "AND indexname = 'uq_sach_edition_lower'"
            )
        )
        assert idx_exists == 1

    await seed_staff_user(
        session_factory,
        username="tt_h5_1",
        password="password123",
        full_name="Thủ thư H5 Một",
        group_name=SystemGroupName.LIBRARIAN.value,
    )
    await seed_staff_user(
        session_factory,
        username="tt_h5_2",
        password="password123",
        full_name="Thủ thư H5 Hai",
        group_name=SystemGroupName.LIBRARIAN.value,
    )

    async with make_client(app) as c1, make_client(app) as c2:
        await login(c1, "tt_h5_1", "password123")
        await login(c2, "tt_h5_2", "password123")

        title_res = await c1.post(
            "/api/v1/book-titles",
            json={"title": "Sách Kiểm Tra NXB", "genre_id": 1, "author_ids": [1]},
        )
        assert title_res.status_code == 201
        title_id = title_res.json()["id"]

        # 2) Same receipt with `"NXB Trẻ"` and `"nxb trẻ"` -> 400 DUPLICATE_EDITION_IN_RECEIPT.
        dup_same_slip = await c1.post(
            "/api/v1/book-receipts",
            json={
                "receipt_date": today.isoformat(),
                "items": [
                    {
                        "book_title_id": title_id,
                        "publisher": "NXB Trẻ",
                        "publish_year": today.year,
                        "price": 50000,
                        "quantity": 1,
                    },
                    {
                        "book_title_id": title_id,
                        "publisher": "nxb trẻ",
                        "publish_year": today.year,
                        "price": 50000,
                        "quantity": 1,
                    },
                ],
            },
        )
        assert dup_same_slip.status_code == 400
        assert dup_same_slip.json()["code"] == "DUPLICATE_EDITION_IN_RECEIPT"

        # 3) Two separate receipts with `"NXB Trẻ"` and `"NXB TRẺ"` reuse exact same edition_id.
        rec1 = await c1.post(
            "/api/v1/book-receipts",
            json={
                "receipt_date": today.isoformat(),
                "items": [
                    {
                        "book_title_id": title_id,
                        "publisher": "NXB Trẻ",
                        "publish_year": today.year,
                        "price": 50000,
                        "quantity": 1,
                    }
                ],
            },
        )
        assert rec1.status_code == 201
        rec2 = await c2.post(
            "/api/v1/book-receipts",
            json={
                "receipt_date": today.isoformat(),
                "items": [
                    {
                        "book_title_id": title_id,
                        "publisher": "NXB TRẺ",
                        "publish_year": today.year,
                        "price": 50000,
                        "quantity": 1,
                    }
                ],
            },
        )
        assert rec2.status_code == 201
        assert rec1.json()["items"][0]["edition_id"] == rec2.json()["items"][0]["edition_id"]

        # 4) Concurrent receipts via asyncio.Barrier(2) with case-variant publishers reuse MaSach.
        barrier = asyncio.Barrier(2)

        async def submit_receipt(cli: AsyncClient, publisher: str) -> tuple[int, dict]:
            await barrier.wait()
            resp = await cli.post(
                "/api/v1/book-receipts",
                json={
                    "receipt_date": today.isoformat(),
                    "items": [
                        {
                            "book_title_id": title_id,
                            "publisher": publisher,
                            "publish_year": today.year,
                            "price": 88000,
                            "quantity": 2,
                        }
                    ],
                },
            )
            return resp.status_code, resp.json()

        r_conc = await asyncio.gather(
            submit_receipt(c1, "NXB Khoa Học"),
            submit_receipt(c2, "nxb khoa học"),
        )
        assert [code for code, _ in r_conc] == [201, 201], r_conc
        assert r_conc[0][1]["items"][0]["edition_id"] == r_conc[1][1]["items"][0]["edition_id"]

    async with session_factory() as verify_db:
        ed_count = await verify_db.scalar(
            select(func.count())
            .select_from(BookEdition)
            .where(func.lower(BookEdition.publisher) == "nxb khoa học")
        )
        assert ed_count == 1


# =============================================================================
# M1, M2, M3: WHITESPACE COLLAPSE, CASE-SENSITIVE USERNAMES, EXCEL FORMULA SAFETY
# =============================================================================


async def test_m1_internal_whitespace_collapsing_on_catalogs_and_groups(
    client: AsyncClient,
) -> None:
    """Internal whitespace collapses on LOAIDOCGIA, THELOAI, TACGIA, and NHOMNGUOIDUNG."""
    await login_admin(client)

    # Seeded author `"Nguyễn Nhật Ánh"` rejects multi-space variant immediately with 409.
    seeded_dup = await client.post(
        "/api/v1/catalogs/authors",
        json={"name": "Nguyễn  Nhật   Ánh"},
    )
    assert seeded_dup.status_code == 409

    # New multi-space entry is stored collapsed and rejects canonical duplicate with 409 on all 4.
    raw_spaced = "  Trần   Minh   Quang  "
    canonical = "Trần Minh Quang"

    for endpoint in (
        "/api/v1/catalogs/reader-types",
        "/api/v1/catalogs/genres",
        "/api/v1/catalogs/authors",
        "/api/v1/groups",
    ):
        created = await client.post(endpoint, json={"name": raw_spaced})
        assert created.status_code == 201, f"{endpoint}: {created.text}"
        assert created.json()["name"] == canonical

        dup = await client.post(endpoint, json={"name": canonical})
        assert dup.status_code == 409, f"{endpoint} should reject collapsed duplicate"


async def test_m2_case_sensitive_username_and_reserved_forbidden_chars(
    client: AsyncClient,
) -> None:
    """`TenDangNhap` is case-sensitive (`Admin` alongside `admin`) and blocks `.`, `..`, `\\`."""
    await login_admin(client)

    # Creating `"Admin"` alongside default `"admin"` succeeds.
    upper_res = await client.post(
        "/api/v1/accounts",
        json={
            "full_name": "Quản Trị Viên Hoa",
            "group_id": 2,
            "username": "Admin",
            "password": "AdminPassword1",
        },
    )
    assert upper_res.status_code == 201, upper_res.text
    assert upper_res.json()["username"] == "Admin"

    # Reserved & path-traversal/special characters rejected with 400 INVALID_USERNAME.
    for bad_username in (".", "..", "user\\name", "user/name", "user?a", "user#1", "user%20"):
        res = await client.post(
            "/api/v1/accounts",
            json={
                "full_name": "Tên Không Hợp Lệ",
                "group_id": 2,
                "username": bad_username,
                "password": "password123",
            },
        )
        assert res.status_code == 400, f"Expected 400 for {bad_username!r}, got {res.status_code}"
        assert res.json()["code"] == "INVALID_USERNAME"

    # Verify `"Admin"` logs in with its own credentials independently of `"admin"`.
    login_upper = await login(client, "Admin", "AdminPassword1")
    assert login_upper["username"] == "Admin"


async def test_m3_excel_formula_injection_mitigation_bm10_1_and_bm10_2(
    client: AsyncClient,
) -> None:
    """Formula-like genre/title strings export as literal quoted text (`quotePrefix=True`)."""
    await login_admin(client)
    today = get_today()
    setup_date = today - timedelta(days=20)
    borrow_date = today - timedelta(days=10)  # Due 6 days ago -> appears in BM10.2 on today.

    formula_genre = "=SUM(A1:A2)"
    formula_title_1 = '+HYPERLINK("http://evil")'
    formula_title_2 = "=CMD()"

    g_res = await client.post("/api/v1/catalogs/genres", json={"name": formula_genre})
    assert g_res.status_code == 201
    genre_id = g_res.json()["id"]

    reader = await create_reader(client, card_created_date=setup_date)
    c1 = await seed_book_copies(
        client, title=formula_title_1, genre_id=genre_id, receipt_date=setup_date, quantity=1
    )
    c2 = await seed_book_copies(
        client, title=formula_title_2, genre_id=genre_id, receipt_date=setup_date, quantity=1
    )

    borrow_res = await client.post(
        "/api/v1/borrows",
        json={
            "reader_id": reader["id"],
            "borrow_date": borrow_date.isoformat(),
            "copy_ids": [c1[0], c2[0]],
        },
    )
    assert borrow_res.status_code == 201

    # BM10.1 Excel export check.
    bm1_res = await client.get(
        "/api/v1/reports/borrows-by-genre/export",
        params={"month": borrow_date.month, "year": borrow_date.year},
    )
    assert bm1_res.status_code == 200
    wb1 = openpyxl.load_workbook(BytesIO(bm1_res.content))
    ws1 = wb1.active
    assert ws1 is not None
    found_genre_cell = None
    for row in range(6, ws1.max_row + 1):
        cell = ws1.cell(row=row, column=2)
        if cell.value == formula_genre:
            found_genre_cell = cell
            break
    assert found_genre_cell is not None
    assert found_genre_cell.data_type == "s"
    assert found_genre_cell.quotePrefix is True

    # BM10.2 Excel export check.
    bm2_res = await client.get(
        "/api/v1/reports/overdue-books/export",
        params={"report_date": today.isoformat()},
    )
    assert bm2_res.status_code == 200
    wb2 = openpyxl.load_workbook(BytesIO(bm2_res.content))
    ws2 = wb2.active
    assert ws2 is not None
    title_cells = {
        ws2.cell(row=row, column=2).value: ws2.cell(row=row, column=2)
        for row in range(6, ws2.max_row + 1)
    }
    for expected_title in (formula_title_1, formula_title_2):
        assert expected_title in title_cells
        cell = title_cells[expected_title]
        assert cell.data_type == "s"
        assert cell.quotePrefix is True
        assert cell.value == expected_title


# =============================================================================
# M4 & M5: CONFIG VALIDATION, PASSWORD MAX LENGTH, UNKNOWN HASH ERROR
# =============================================================================


async def test_m4_m5_settings_security_password_max_length_and_unknown_hash(
    client: AsyncClient,
) -> None:
    """Verify Settings production validators, 129-char password limits, and UnknownHashError."""
    # 1) Unit test Settings security validators (bypass .env via _env_file=None).
    with pytest.raises(ValidationError):
        Settings(
            _env_file=None,
            app_env="production",
            cookie_secure=True,
            jwt_secret_key="change_me_to_a_long_random_secret_at_least_32_chars",
        )
    with pytest.raises(ValidationError):
        Settings(
            _env_file=None,
            app_env="production",
            cookie_secure=False,
            jwt_secret_key="s" * 48,
        )
    with pytest.raises(ValidationError):
        Settings(
            _env_file=None,
            app_env="development",
            cookie_samesite="none",
            cookie_secure=False,
        )
    with pytest.raises(ValidationError):
        Settings(
            _env_file=None,
            app_env="development",
            jwt_algorithm="none",  # type: ignore[arg-type]
        )

    valid_prod = Settings(
        _env_file=None,
        app_env="production",
        cookie_secure=True,
        jwt_secret_key="a_strong_non_placeholder_production_secret_key_64_chars_long!",
    )
    assert valid_prod.app_env == "production"

    # 2) Corrupted password hash safely returns False (no HTTP 500).
    assert verify_password("any-password", "not-a-valid-argon2-hash") is False

    # 3) 129-char password across POST /accounts, PUT /accounts/{u}, PUT /change-password, login.
    await login_admin(client)
    pwd_129 = "a" * 129

    c_res = await client.post(
        "/api/v1/accounts",
        json={
            "full_name": "Test Max Pwd",
            "group_id": 2,
            "username": "maxpwd_user",
            "password": pwd_129,
        },
    )
    assert c_res.status_code == 400
    assert c_res.json()["code"] == "PASSWORD_TOO_LONG"

    # Create valid account, then test PUT /accounts/{u} with 129-char password.
    ok_res = await client.post(
        "/api/v1/accounts",
        json={
            "full_name": "Test Max Pwd",
            "group_id": 2,
            "username": "maxpwd_user",
            "password": "a" * 128,
        },
    )
    assert ok_res.status_code == 201

    u_res = await client.put(
        "/api/v1/accounts/maxpwd_user",
        json={"full_name": "Test Max Pwd", "group_id": 2, "new_password": pwd_129},
    )
    assert u_res.status_code == 400
    assert u_res.json()["code"] == "PASSWORD_TOO_LONG"

    cp_res = await client.put(
        "/api/v1/auth/change-password",
        json={"old_password": "admin123", "new_password": pwd_129},
    )
    assert cp_res.status_code == 400
    assert cp_res.json()["code"] == "PASSWORD_TOO_LONG"

    # Login with 129-char password returns generic 401 INVALID_CREDENTIALS (no 500).
    login_long = await client.post(
        "/api/v1/auth/login",
        json={"username": "maxpwd_user", "password": pwd_129},
    )
    assert login_long.status_code == 401
    assert login_long.json()["code"] == "INVALID_CREDENTIALS"
    assert login_long.json()["message"] == Messages.INVALID_CREDENTIALS


# =============================================================================
# M6: PREFIX ID PARSING (DG001, CS076, MS076)
# =============================================================================


async def test_m6_prefix_id_parsing_readers_and_book_copies(client: AsyncClient) -> None:
    """Verify case-insensitive `DG`, `CS`, and `MS` prefixes work across all ID endpoints."""
    await login_admin(client)
    today = get_today()

    reader = await create_reader(
        client,
        full_name="Độc Giả Tiền Tố",
        card_created_date=today - timedelta(days=10),
    )
    rid = reader["id"]
    dg_upper = f"DG{rid:03d}"
    dg_lower = f"dg{rid:03d}"

    copies = await seed_book_copies(
        client,
        title="Sách Tiền Tố",
        receipt_date=today - timedelta(days=5),
        quantity=1,
    )
    cid = copies[0]
    cs_upper = f"CS{cid:03d}"
    ms_upper = f"MS{cid:03d}"
    ms_lower = f"ms{cid:03d}"

    # Reader endpoints with DG/dg prefix.
    for q_val in (dg_upper, dg_lower):
        list_res = await client.get("/api/v1/readers", params={"reader_id": q_val})
        assert list_res.status_code == 200
        assert [item["id"] for item in list_res.json()["items"]] == [rid]

        lookup_res = await client.get("/api/v1/readers/lookup", params={"q": q_val})
        assert lookup_res.status_code == 200
        assert [item["id"] for item in lookup_res.json()["items"]] == [rid]

    assert (await client.get(f"/api/v1/readers/{dg_upper}")).json()["id"] == rid
    put_res = await client.put(
        f"/api/v1/readers/{dg_lower}",
        json={
            "full_name": "Độc Giả Tiền Tố Sửa",
            "reader_type_id": 1,
            "birth_date": reader["birth_date"],
            "address": reader["address"],
            "email": reader["email"],
        },
    )
    assert put_res.status_code == 200
    assert put_res.json()["id"] == rid

    assert (await client.get(f"/api/v1/readers/{dg_upper}/renewal-context")).status_code == 200
    assert (await client.get(f"/api/v1/readers/{dg_lower}/borrow-context")).status_code == 200
    assert (await client.get(f"/api/v1/readers/{dg_upper}/return-context")).status_code == 200
    assert (await client.get(f"/api/v1/readers/{dg_lower}/fine-context")).status_code == 200

    # Book copy endpoints with CS/MS/ms prefix.
    for copy_prefix in (cs_upper, ms_upper, ms_lower):
        list_cp = await client.get("/api/v1/books/copies", params={"copy_id": copy_prefix})
        assert list_cp.status_code == 200
        assert [item["copy_id"] for item in list_cp.json()["items"]] == [cid]

    assert (await client.get(f"/api/v1/books/copies/{cs_upper}")).json()["copy_id"] == cid
    assert (await client.get(f"/api/v1/books/copies/{ms_upper}")).json()["copy_id"] == cid

    retire_res = await client.patch(f"/api/v1/books/copies/{ms_lower}/retire")
    assert retire_res.status_code == 200
    assert retire_res.json()["copy_id"] == cid
    assert retire_res.json()["status"] == BookCopyStatus.RETIRED.value


# =============================================================================
# PREVIOUSLY MISSING AUDIT EDGE CASES
# =============================================================================


async def test_qd6_reader_with_debt_allowed_to_borrow_and_card_expiry_exact_boundary(
    client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    """Verify "QĐ6" allows `TongNo > 0` borrow and exact `NgayHetHan` boundary."""
    await login_admin(client)
    today = get_today()

    # 1) Reader with TongNo = 50_000, valid card, no overdue loans -> 201 Created!
    debt_reader = await create_reader(
        client,
        full_name="Độc Giả Có Nợ",
        card_created_date=today - timedelta(days=20),
    )
    db_row = await db_session.get(Reader, debt_reader["id"])
    assert db_row is not None
    db_row.total_debt = Decimal("50000")
    await db_session.commit()

    copies = await seed_book_copies(
        client,
        title="Sách Cho Mượn Khi Có Nợ",
        receipt_date=today - timedelta(days=250),
        quantity=3,
    )
    debt_borrow = await client.post(
        "/api/v1/borrows",
        json={
            "reader_id": debt_reader["id"],
            "borrow_date": today.isoformat(),
            "copy_ids": [copies[0]],
        },
    )
    assert debt_borrow.status_code == 201, debt_borrow.text

    # 2) Card expiry exact boundary: NgayMuon == NgayHetHan -> 201; NgayHetHan + 1d -> 400.
    boundary_reader = await create_reader(
        client,
        full_name="Độc Giả Biên Hết Hạn",
        card_created_date=today - timedelta(days=200),
    )
    expiry_date = date.fromisoformat(boundary_reader["card_expiry_date"])
    assert expiry_date + timedelta(days=1) <= today

    on_expiry = await client.post(
        "/api/v1/borrows",
        json={
            "reader_id": boundary_reader["id"],
            "borrow_date": expiry_date.isoformat(),
            "copy_ids": [copies[1]],
        },
    )
    assert on_expiry.status_code == 201, on_expiry.text

    after_expiry = await client.post(
        "/api/v1/borrows",
        json={
            "reader_id": boundary_reader["id"],
            "borrow_date": (expiry_date + timedelta(days=1)).isoformat(),
            "copy_ids": [copies[2]],
        },
    )
    assert after_expiry.status_code == 400
    assert after_expiry.json()["code"] == "BORROW_CARD_EXPIRED"


async def test_qd7_returning_another_readers_borrowed_book_blocked(
    client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    """Reader B attempting to return a copy borrowed by Reader A is rejected cleanly."""
    await login_admin(client)
    today = get_today()

    reader_a = await create_reader(client, full_name="Độc Giả Mượn A")
    reader_b = await create_reader(client, full_name="Độc Giả Khác B")
    copies = await seed_book_copies(client, quantity=1, receipt_date=today - timedelta(days=10))

    assert (
        await client.post(
            "/api/v1/borrows",
            json={
                "reader_id": reader_a["id"],
                "borrow_date": today.isoformat(),
                "copy_ids": [copies[0]],
            },
        )
    ).status_code == 201

    wrong_return = await client.post(
        "/api/v1/returns",
        json={
            "reader_id": reader_b["id"],
            "return_date": today.isoformat(),
            "items": [{"copy_id": copies[0], "return_condition": ReturnCondition.NORMAL.value}],
        },
    )
    assert wrong_return.status_code == 409, wrong_return.text
    assert wrong_return.json()["code"] == "COPY_ALREADY_RETURNED"
    assert Messages.RETURN_COPY_NOT_BORROWED in wrong_return.json()["message"]

    # Verify Reader A's loan is untouched and copy remains `"Đang được mượn"`.
    copy_row = await db_session.get(BookCopy, copies[0])
    assert copy_row is not None and copy_row.status == BookCopyStatus.BORROWED.value
    open_count = await db_session.scalar(
        select(func.count())
        .select_from(BorrowDetail)
        .where(BorrowDetail.copy_id == copies[0], BorrowDetail.return_slip_id.is_(None))
    )
    assert open_count == 1


async def test_concurrent_borrow_and_return_same_reader_deadlock_free(
    concurrent_app: tuple[object, async_sessionmaker[AsyncSession]],
) -> None:
    """Concurrent Borrow + Return for the SAME reader serialize on DOCGIA with zero deadlocks."""
    app, session_factory = concurrent_app
    today = get_today()

    await seed_staff_user(
        session_factory,
        username="tt_br_1",
        password="password123",
        full_name="Thủ thư Mượn Trả 1",
        group_name=SystemGroupName.LIBRARIAN.value,
    )
    await seed_staff_user(
        session_factory,
        username="tt_br_2",
        password="password123",
        full_name="Thủ thư Mượn Trả 2",
        group_name=SystemGroupName.LIBRARIAN.value,
    )

    async with make_client(app) as c1, make_client(app) as c2:
        await login(c1, "tt_br_1", "password123")
        await login(c2, "tt_br_2", "password123")

        reader = await create_reader(
            c1,
            full_name="Độc Giả Mượn Trả Đồng Thời",
            card_created_date=today - timedelta(days=30),
        )
        _tid, copies = await create_title_and_copies(
            c1,
            title="Sách Mượn Trả Đồng Thời",
            price=50000,
            quantity=2,
            receipt_date=today - timedelta(days=15),
        )

        # Borrow copies[0] 2 days ago (not overdue, due in +2 days).
        initial_borrow = await c1.post(
            "/api/v1/borrows",
            json={
                "reader_id": reader["id"],
                "borrow_date": (today - timedelta(days=2)).isoformat(),
                "copy_ids": [copies[0]],
            },
        )
        assert initial_borrow.status_code == 201

        barrier = asyncio.Barrier(2)

        async def do_borrow() -> tuple[int, dict]:
            await barrier.wait()
            resp = await c1.post(
                "/api/v1/borrows",
                json={
                    "reader_id": reader["id"],
                    "borrow_date": today.isoformat(),
                    "copy_ids": [copies[1]],
                },
            )
            return resp.status_code, resp.json()

        async def do_return() -> tuple[int, dict]:
            await barrier.wait()
            resp = await c2.post(
                "/api/v1/returns",
                json={
                    "reader_id": reader["id"],
                    "return_date": today.isoformat(),
                    "items": [
                        {"copy_id": copies[0], "return_condition": ReturnCondition.DAMAGED.value}
                    ],
                },
            )
            return resp.status_code, resp.json()

        borrow_out, return_out = await asyncio.gather(do_borrow(), do_return())
        assert borrow_out[0] == 201, borrow_out
        assert return_out[0] == 201, return_out

    async with session_factory() as verify_db:
        c0 = await verify_db.get(BookCopy, copies[0])
        c1_row = await verify_db.get(BookCopy, copies[1])
        r_row = await verify_db.get(Reader, reader["id"])
        assert c0 is not None and c0.status == BookCopyStatus.RETIRED.value
        assert c1_row is not None and c1_row.status == BookCopyStatus.BORROWED.value
        assert r_row is not None and int(r_row.total_debt) == 50000


async def test_qd8_fine_collection_negative_decimal_and_boolean_rejected(
    client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    """POST /fines rejects negative/zero (400), decimal (422), and boolean (422) amounts."""
    await login_admin(client)
    reader = await create_reader(client, full_name="Độc Giả Nộp Phạt Biên")
    db_row = await db_session.get(Reader, reader["id"])
    assert db_row is not None
    db_row.total_debt = Decimal("10000")
    await db_session.commit()

    for bad_int in (-1000, 0):
        res = await client.post(
            "/api/v1/fines",
            json={"reader_id": reader["id"], "amount_collected": bad_int},
        )
        assert res.status_code == 400
        assert res.json()["code"] == "INVALID_FINE_AMOUNT"

    for bad_type in (1500.5, True, False):
        res = await client.post(
            "/api/v1/fines",
            json={"reader_id": reader["id"], "amount_collected": bad_type},
        )
        assert res.status_code == 422


async def test_http_leap_day_birthday_and_jan31_plus_1m_clamping(client: AsyncClient) -> None:
    """Verify HTTP Feb 29 leap-day age on create/renew and `31/01 + 1m = 28/02` clamping."""
    await login_admin(client)

    # 1) HTTP POST /readers with Feb 29 birthday (born 2004-02-29):
    # On 2022-02-28 -> age 17 (400); on 2022-03-01 -> age 18 (201).
    too_young = await client.post(
        "/api/v1/readers",
        json={
            "full_name": "Sinh Ngày Nhuận",
            "reader_type_id": 1,
            "birth_date": "2004-02-29",
            "address": "TP.HCM",
            "email": "leap@example.com",
            "card_created_date": "2022-02-28",
        },
    )
    assert too_young.status_code == 400
    assert too_young.json()["code"] == "INVALID_READER_AGE"

    exact_18 = await client.post(
        "/api/v1/readers",
        json={
            "full_name": "Sinh Ngày Nhuận",
            "reader_type_id": 1,
            "birth_date": "2004-02-29",
            "address": "TP.HCM",
            "email": "leap@example.com",
            "card_created_date": "2022-03-01",
        },
    )
    assert exact_18.status_code == 201

    # 2) HTTP POST /readers/{id}/renewals with Feb 29 birthday:
    # Lower TuoiToiThieu=17 to create reader born 2004-02-29 on 2021-03-01 (expired 2021-09-01),
    # restore TuoiToiThieu=18, then renew on 2022-02-28 (age 17 -> 400) vs 2022-03-01 (18 -> 201).
    assert (await client.put("/api/v1/settings", json={"TuoiToiThieu": 17})).status_code == 200
    leap_renew_reader = await create_reader(
        client,
        full_name="Gia Hạn Ngày Nhuận",
        birth_date=date(2004, 2, 29),
        card_created_date=date(2021, 3, 1),
    )
    assert (await client.put("/api/v1/settings", json={"TuoiToiThieu": 18})).status_code == 200

    renew_feb28 = await client.post(
        f"/api/v1/readers/{leap_renew_reader['id']}/renewals",
        json={"renewal_date": "2022-02-28", "confirmed": False},
    )
    assert renew_feb28.status_code == 400
    assert renew_feb28.json()["code"] == "INVALID_READER_AGE"

    renew_mar01 = await client.post(
        f"/api/v1/readers/{leap_renew_reader['id']}/renewals",
        json={"renewal_date": "2022-03-01", "confirmed": False},
    )
    assert renew_mar01.status_code == 201

    # 3) HTTP `31/01 + 1m = 28/02` clamping (`ThoiHanThe = 1`, non-leap year 2025).
    assert (await client.put("/api/v1/settings", json={"ThoiHanThe": 1})).status_code == 200
    clamped_reader = await create_reader(
        client,
        full_name="Kẹp Tháng Hai",
        birth_date=date(1998, 5, 10),
        card_created_date=date(2025, 1, 31),
    )
    assert clamped_reader["card_expiry_date"] == "2025-02-28"


async def test_http_book_receipt_boundaries(client: AsyncClient) -> None:
    """Verify POST /book-receipts boundaries: pub year, gap=0, price<=0, qty<=0, blank pub."""
    await login_admin(client)
    today = get_today()

    title_res = await client.post(
        "/api/v1/book-titles",
        json={"title": "Sách Biên Nhập Kho", "genre_id": 1, "author_ids": [1]},
    )
    assert title_res.status_code == 201
    title_id = title_res.json()["id"]

    # NamXuatBan == receipt_year + 1 -> 400 PUBLISH_YEAR_AFTER_RECEIPT.
    future_pub = await client.post(
        "/api/v1/book-receipts",
        json={
            "receipt_date": today.isoformat(),
            "items": [
                {
                    "book_title_id": title_id,
                    "publisher": "NXB Trẻ",
                    "publish_year": today.year + 1,
                    "price": 50000,
                    "quantity": 1,
                }
            ],
        },
    )
    assert future_pub.status_code == 400
    assert future_pub.json()["code"] == "PUBLISH_YEAR_AFTER_RECEIPT"

    # KhoangCachNamXuatBanToiDa == 0: same year passes (201), previous year rejected (400).
    assert (
        await client.put("/api/v1/settings", json={"KhoangCachNamXuatBanToiDa": 0})
    ).status_code == 200

    same_year = await client.post(
        "/api/v1/book-receipts",
        json={
            "receipt_date": today.isoformat(),
            "items": [
                {
                    "book_title_id": title_id,
                    "publisher": "NXB Năm Nay",
                    "publish_year": today.year,
                    "price": 50000,
                    "quantity": 1,
                }
            ],
        },
    )
    assert same_year.status_code == 201

    prev_year = await client.post(
        "/api/v1/book-receipts",
        json={
            "receipt_date": today.isoformat(),
            "items": [
                {
                    "book_title_id": title_id,
                    "publisher": "NXB Năm Trước",
                    "publish_year": today.year - 1,
                    "price": 50000,
                    "quantity": 1,
                }
            ],
        },
    )
    assert prev_year.status_code == 400
    assert prev_year.json()["code"] == "PUBLISH_YEAR_GAP_EXCEEDED"

    # price <= 0, quantity <= 0, blank publisher -> 400.
    for bad_item, expected_code in (
        (
            {
                "book_title_id": title_id,
                "publisher": "NXB Trẻ",
                "publish_year": today.year,
                "price": 0,
                "quantity": 1,
            },
            "INVALID_PRICE",
        ),
        (
            {
                "book_title_id": title_id,
                "publisher": "NXB Trẻ",
                "publish_year": today.year,
                "price": -5000,
                "quantity": 1,
            },
            "INVALID_PRICE",
        ),
        (
            {
                "book_title_id": title_id,
                "publisher": "NXB Trẻ",
                "publish_year": today.year,
                "price": 50000,
                "quantity": 0,
            },
            "INVALID_QUANTITY",
        ),
        (
            {
                "book_title_id": title_id,
                "publisher": "NXB Trẻ",
                "publish_year": today.year,
                "price": 50000,
                "quantity": -2,
            },
            "INVALID_QUANTITY",
        ),
        (
            {
                "book_title_id": title_id,
                "publisher": "   ",
                "publish_year": today.year,
                "price": 50000,
                "quantity": 1,
            },
            "INVALID_PUBLISHER",
        ),
    ):
        res = await client.post(
            "/api/v1/book-receipts",
            json={"receipt_date": today.isoformat(), "items": [bad_item]},
        )
        assert res.status_code == 400, res.text
        assert res.json()["code"] == expected_code


def test_timezone_utc_midnight_crossover_asia_ho_chi_minh(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """`get_today()` shifts to the next calendar day at 17:00:00Z (`00:00:00+07:00`)."""
    vn_tz = ZoneInfo("Asia/Ho_Chi_Minh")

    for utc_dt, expected_local_date in (
        (datetime(2026, 5, 1, 16, 59, 59, tzinfo=UTC), date(2026, 5, 1)),
        (datetime(2026, 5, 1, 17, 0, 0, tzinfo=UTC), date(2026, 5, 2)),
        (datetime(2026, 5, 1, 20, 0, 0, tzinfo=UTC), date(2026, 5, 2)),
    ):

        class _FrozenDateTime(datetime):
            _fixed = utc_dt

            @classmethod
            def now(cls, tz=None):  # type: ignore[override]
                target_tz = tz or vn_tz
                return cls._fixed.astimezone(target_tz)

        monkeypatch.setattr(app_timezone, "datetime", _FrozenDateTime)
        assert app_timezone.get_today() == expected_local_date


async def test_single_permission_and_zero_permission_cross_403_matrix(
    client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    """Verify 0-permission and single-permission users (YC1..YC9) across shared & gated routes."""
    await login_admin(client)
    today = get_today()
    reader = await create_reader(client, card_created_date=today - timedelta(days=20))
    copies = await seed_book_copies(client, receipt_date=today - timedelta(days=10), quantity=1)
    rid, cid = reader["id"], copies[0]

    shared_get_endpoints = (
        "/api/v1/auth/me",
        "/api/v1/dashboard/summary",
        "/api/v1/settings",
        "/api/v1/catalogs/reader-types",
        "/api/v1/catalogs/genres",
        "/api/v1/catalogs/authors",
    )

    # 1) 0-permission user: all shared endpoints + change-password work; all gated modules -> 403.
    await create_and_login_custom_user(
        client,
        db_session,
        username="zero_perm_user",
        group_name="Nhóm không quyền",
        function_ids=[],
    )
    for url in shared_get_endpoints:
        assert (await client.get(url)).status_code == 200, url

    assert (
        await client.put(
            "/api/v1/auth/change-password",
            json={"old_password": "pass12345", "new_password": "newpass123"},
        )
    ).status_code == 200

    for forbidden_url in (
        "/api/v1/readers",
        "/api/v1/readers/lookup?q=a",
        f"/api/v1/readers/{rid}/renewal-context",
        f"/api/v1/readers/{rid}/borrow-context",
        f"/api/v1/readers/{rid}/return-context",
        f"/api/v1/readers/{rid}/fine-context",
        "/api/v1/books/copies",
        f"/api/v1/books/copies/{cid}",
        "/api/v1/book-titles",
        f"/api/v1/reports/overdue-books?report_date={today.isoformat()}",
        "/api/v1/accounts",
    ):
        assert (await client.get(forbidden_url)).status_code == 403, forbidden_url

    # 2) Single-permission cross-403 matrix: ONLY YC1, YC2, YC4, YC5, YC6, YC7, YC8, YC9.
    matrix: list[tuple[FunctionId, list[str], list[str]]] = [
        (
            FunctionId.CREATE_READER,
            list(shared_get_endpoints),
            ["/api/v1/readers", "/api/v1/readers/lookup?q=a", "/api/v1/books/copies"],
        ),
        (
            FunctionId.RENEW_READER,
            ["/api/v1/readers/lookup?q=a", f"/api/v1/readers/{rid}/renewal-context"],
            ["/api/v1/readers", f"/api/v1/readers/{rid}/borrow-context", "/api/v1/book-titles"],
        ),
        (
            FunctionId.RECEIVE_BOOKS,
            ["/api/v1/book-titles", "/api/v1/catalogs/genres", "/api/v1/catalogs/authors"],
            ["/api/v1/books/copies", "/api/v1/readers", "/api/v1/accounts"],
        ),
        (
            FunctionId.SEARCH_BOOKS,
            ["/api/v1/books/copies", f"/api/v1/books/copies/{cid}"],
            ["/api/v1/book-titles", "/api/v1/readers", f"/api/v1/readers/{rid}/borrow-context"],
        ),
        (
            FunctionId.BORROW_BOOKS,
            [
                "/api/v1/readers/lookup?q=a",
                f"/api/v1/readers/{rid}/borrow-context",
                f"/api/v1/books/copies/{cid}",
            ],
            ["/api/v1/books/copies", f"/api/v1/readers/{rid}/return-context", "/api/v1/readers"],
        ),
        (
            FunctionId.RETURN_BOOKS,
            ["/api/v1/readers/lookup?q=a", f"/api/v1/readers/{rid}/return-context"],
            [f"/api/v1/readers/{rid}/borrow-context", f"/api/v1/readers/{rid}/fine-context"],
        ),
        (
            FunctionId.COLLECT_FINES,
            ["/api/v1/readers/lookup?q=a", f"/api/v1/readers/{rid}/fine-context"],
            [f"/api/v1/readers/{rid}/return-context", f"/api/v1/readers/{rid}/renewal-context"],
        ),
        (
            FunctionId.HANDLE_LOST_DAMAGED,
            [f"/api/v1/books/copies/{cid}"],
            [
                "/api/v1/books/copies",
                "/api/v1/book-titles",
                f"/api/v1/readers/{rid}/return-context",
            ],
        ),
    ]

    for fid, allowed_urls, denied_urls in matrix:
        await create_and_login_custom_user(
            client,
            db_session,
            username=f"only_yc{fid.value}",
            group_name=f"Nhóm chỉ YC{fid.value}",
            function_ids=[fid],
        )
        for url in shared_get_endpoints:
            assert (await client.get(url)).status_code == 200, f"YC{fid.value} shared {url}"
        for url in allowed_urls:
            assert (await client.get(url)).status_code == 200, f"YC{fid.value} allowed {url}"
        for url in denied_urls:
            assert (await client.get(url)).status_code == 403, f"YC{fid.value} denied {url}"


async def test_post_reseed_sequence_setval_alignment(
    client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    """Running `seed_database` twice preserves IDENTITY sequence alignment without PK collision."""
    await seed_database(db_session)
    await seed_database(db_session)

    await login_admin(client)
    assert (
        await client.post("/api/v1/groups", json={"name": "Nhóm Sau Reseed"})
    ).status_code == 201
    assert (
        await client.post("/api/v1/catalogs/reader-types", json={"name": "Z"})
    ).status_code == 201
    assert (await client.post("/api/v1/catalogs/genres", json={"name": "D"})).status_code == 201
    assert (
        await client.post("/api/v1/catalogs/authors", json={"name": "Tác Giả Sau Reseed"})
    ).status_code == 201


async def test_strict_json_typing_rejects_booleans_and_unix_timestamps(
    client: AsyncClient,
) -> None:
    """Strict Pydantic types reject JSON booleans for ints and numeric timestamps for dates."""
    await login_admin(client)
    today = get_today()

    # Boolean for reader_type_id -> 422.
    res_bool_int = await client.post(
        "/api/v1/readers",
        json={
            "full_name": "Kiểm Tra Kiểu",
            "reader_type_id": True,
            "birth_date": "1998-05-10",
            "address": "TP.HCM",
            "email": "strict@example.com",
            "card_created_date": today.isoformat(),
        },
    )
    assert res_bool_int.status_code == 422

    # Unix timestamp int for birth_date -> 422.
    res_ts_date = await client.post(
        "/api/v1/readers",
        json={
            "full_name": "Kiểm Tra Kiểu",
            "reader_type_id": 1,
            "birth_date": 1700000000,
            "address": "TP.HCM",
            "email": "strict@example.com",
            "card_created_date": today.isoformat(),
        },
    )
    assert res_ts_date.status_code == 422

    # Datetime string with time component for date -> 422.
    res_dt_str = await client.post(
        "/api/v1/readers",
        json={
            "full_name": "Kiểm Tra Kiểu",
            "reader_type_id": 1,
            "birth_date": "1998-05-10T00:00:00",
            "address": "TP.HCM",
            "email": "strict@example.com",
            "card_created_date": today.isoformat(),
        },
    )
    assert res_dt_str.status_code == 422

    # String `"true"` for StrictJsonBool `confirmed` -> 422.
    reader = await create_reader(client, card_created_date=today - timedelta(days=200))
    res_str_bool = await client.post(
        f"/api/v1/readers/{reader['id']}/renewals",
        json={"renewal_date": today.isoformat(), "confirmed": "true"},
    )
    assert res_str_bool.status_code == 422

    # Boolean for reader_id in POST /borrows -> 422.
    res_borrow_bool = await client.post(
        "/api/v1/borrows",
        json={"reader_id": True, "borrow_date": today.isoformat(), "copy_ids": [1]},
    )
    assert res_borrow_bool.status_code == 422


async def test_book_search_multi_space_collapse(client: AsyncClient) -> None:
    """Searching `"Công   Nghệ"` with extra spaces matches `"Công Nghệ Phần Mềm"`."""
    await login_admin(client)
    today = get_today()

    title_id, copy_ids = await create_title_and_copies(
        client,
        title="Công Nghệ Phần Mềm",
        receipt_date=today - timedelta(days=2),
        quantity=1,
    )

    copies_res = await client.get("/api/v1/books/copies", params={"title": "  Công   Nghệ  "})
    assert copies_res.status_code == 200
    assert [item["copy_id"] for item in copies_res.json()["items"]] == copy_ids

    titles_res = await client.get("/api/v1/book-titles", params={"q": "  Công   Nghệ  "})
    assert titles_res.status_code == 200
    assert [item["id"] for item in titles_res.json()["items"]] == [title_id]
