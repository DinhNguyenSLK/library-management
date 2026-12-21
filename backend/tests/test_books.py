"""Unit, integration, RBAC, and concurrency tests for Phase 4 Book Management (YC4, YC5, YC9)."""

import asyncio
from datetime import date, timedelta
from decimal import Decimal

import pytest
from httpx import AsyncClient
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.pool import NullPool

from app.core.config import get_settings
from app.core.constants import BookCopyStatus, FunctionId, Messages, ParamKey
from app.core.errors import AppError
from app.core.security import hash_password
from app.core.timezone import get_today
from app.models import (
    BookCopy,
    BookEdition,
    BorrowDetail,
    BorrowSlip,
    GroupPermission,
    LossDamageRecord,
    Reader,
    ReturnSlip,
    UserAccount,
    UserGroup,
)
from app.schemas.books import (
    BookReceiptCreateRequest,
    BookReceiptItemRequest,
    BookTitleCreateRequest,
)
from app.services import books_service
from app.services.books_service import (
    normalize_collapsed_whitespace,
    validate_publish_year_rule,
)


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


# --- Pure Unit Tests: Normalization & Formula (2.3) ---


def test_normalize_collapsed_whitespace() -> None:
    """Verify leading/trailing trim and internal whitespace collapsing."""
    assert normalize_collapsed_whitespace("   Công   Nghệ\tPhần\nMềm  ") == "Công Nghệ Phần Mềm"
    assert normalize_collapsed_whitespace("   ") == ""
    assert normalize_collapsed_whitespace("NXB   Trẻ") == "NXB Trẻ"


def test_validate_publish_year_rule_formula_2_3_boundaries() -> None:
    """Verify Formula (2.3) and "QĐ4" publish-year boundaries."""
    # Report Table 2.7 example: receipt 2004, publish 2003, max gap 8 -> gap 1 (valid).
    validate_publish_year_rule(publish_year=2003, receipt_year=2004, max_publish_year_gap=8)

    # Exact lower boundary: 2026 - 2018 == 8 <= 8 (valid).
    validate_publish_year_rule(publish_year=2018, receipt_year=2026, max_publish_year_gap=8)

    # Same year: 2026 - 2026 == 0 even when max_gap == 0 (valid).
    validate_publish_year_rule(publish_year=2026, receipt_year=2026, max_publish_year_gap=0)

    # Gap exceeded: 2026 - 2017 == 9 > 8.
    with pytest.raises(AppError) as gap_exc:
        validate_publish_year_rule(publish_year=2017, receipt_year=2026, max_publish_year_gap=8)
    assert gap_exc.value.status_code == 400
    assert gap_exc.value.code == "PUBLISH_YEAR_GAP_EXCEEDED"

    # Publish year greater than receipt year: 2027 > 2026.
    with pytest.raises(AppError) as future_exc:
        validate_publish_year_rule(publish_year=2027, receipt_year=2026, max_publish_year_gap=8)
    assert future_exc.value.status_code == 400
    assert future_exc.value.code == "PUBLISH_YEAR_AFTER_RECEIPT"

    # Non-positive publish year.
    with pytest.raises(AppError) as zero_exc:
        validate_publish_year_rule(publish_year=0, receipt_year=2026, max_publish_year_gap=8)
    assert zero_exc.value.status_code == 400
    assert zero_exc.value.code == "INVALID_PUBLISH_YEAR"


# --- MH11: Book Titles (`GET/POST /api/v1/book-titles`, YC4) ---


async def test_create_and_list_book_titles_with_multi_author_duplicate_check(
    client: AsyncClient,
) -> None:
    """Verify MH11 title creation, whitespace normalization, and exact set duplicate detection."""
    await _login_admin(client)

    # Create a multi-author title with extra whitespace.
    create_res = await client.post(
        "/api/v1/book-titles",
        json={
            "title": "  Nhập  Môn   CNPM  ",
            "genre_id": 1,
            "author_ids": [3, 1],
        },
    )
    assert create_res.status_code == 201
    created = create_res.json()
    assert created["title"] == "Nhập Môn CNPM"
    assert created["genre_id"] == 1
    assert created["genre_name"] == "A"
    assert [a["id"] for a in created["authors"]] == [1, 3]

    # Exact duplicate with different case, extra whitespace, and reversed author order -> 409.
    dup_res = await client.post(
        "/api/v1/book-titles",
        json={
            "title": "nhập môn   cnpm",
            "genre_id": 1,
            "author_ids": [1, 3],
        },
    )
    assert dup_res.status_code == 409
    assert dup_res.json()["code"] == "DUPLICATE_BOOK_TITLE"
    assert dup_res.json()["message"] == Messages.BOOK_TITLE_DUPLICATE

    # Same title + same genre + DIFFERENT author set (subset) -> allowed (201).
    diff_authors_res = await client.post(
        "/api/v1/book-titles",
        json={
            "title": "Nhập Môn CNPM",
            "genre_id": 1,
            "author_ids": [1],
        },
    )
    assert diff_authors_res.status_code == 201
    assert diff_authors_res.json()["id"] != created["id"]

    # Same title + same author set + DIFFERENT genre -> allowed (201).
    diff_genre_res = await client.post(
        "/api/v1/book-titles",
        json={
            "title": "Nhập Môn CNPM",
            "genre_id": 2,
            "author_ids": [1, 3],
        },
    )
    assert diff_genre_res.status_code == 201

    # List all titles and query filter.
    list_res = await client.get("/api/v1/book-titles")
    assert list_res.status_code == 200
    assert len(list_res.json()["items"]) == 3

    filtered_res = await client.get("/api/v1/book-titles", params={"q": "cnpm"})
    assert filtered_res.status_code == 200
    assert len(filtered_res.json()["items"]) == 3


async def test_create_book_title_validation_errors(client: AsyncClient) -> None:
    """Verify MH11 rejects blank title, missing/duplicate authors, and unknown genre/author."""
    await _login_admin(client)

    blank_res = await client.post(
        "/api/v1/book-titles",
        json={"title": "   ", "genre_id": 1, "author_ids": [1]},
    )
    assert blank_res.status_code == 400
    assert blank_res.json()["code"] == "INVALID_BOOK_TITLE"

    empty_authors = await client.post(
        "/api/v1/book-titles",
        json={"title": "Giải tích 1", "genre_id": 1, "author_ids": []},
    )
    assert empty_authors.status_code == 400
    assert empty_authors.json()["code"] == "AUTHORS_REQUIRED"

    dup_authors = await client.post(
        "/api/v1/book-titles",
        json={"title": "Giải tích 1", "genre_id": 1, "author_ids": [2, 2]},
    )
    assert dup_authors.status_code == 400
    assert dup_authors.json()["code"] == "DUPLICATE_AUTHORS_IN_REQUEST"

    unknown_genre = await client.post(
        "/api/v1/book-titles",
        json={"title": "Giải tích 1", "genre_id": 99999, "author_ids": [1]},
    )
    assert unknown_genre.status_code == 400
    assert unknown_genre.json()["code"] == "INVALID_GENRE"

    unknown_author = await client.post(
        "/api/v1/book-titles",
        json={"title": "Giải tích 1", "genre_id": 1, "author_ids": [99999]},
    )
    assert unknown_author.status_code == 400
    assert unknown_author.json()["code"] == "INVALID_AUTHOR"


# --- MH12: Book Receipts (`POST /api/v1/book-receipts`, YC4, BM4, "QĐ4") ---


async def test_create_book_receipt_edition_reuse_and_price_separation(
    client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    """Verify BM4 receipt creation, `SACH` edition reuse (`ON CONFLICT`), and price separation."""
    await _login_admin(client)

    title_res = await client.post(
        "/api/v1/book-titles",
        json={"title": "CNPM", "genre_id": 1, "author_ids": [1, 2]},
    )
    assert title_res.status_code == 201
    title_id = title_res.json()["id"]

    # Receipt #1 (Report Table 2.7 back-dated example: 22/10/2004, publish 2003, 30.000 VND).
    receipt1_res = await client.post(
        "/api/v1/book-receipts",
        json={
            "receipt_date": "2004-10-22",
            "items": [
                {
                    "book_title_id": title_id,
                    "publisher": "  NXB   Trẻ  ",
                    "publish_year": 2003,
                    "price": 30000,
                    "quantity": 2,
                }
            ],
        },
    )
    assert receipt1_res.status_code == 201
    r1 = receipt1_res.json()
    assert r1["receipt_date"] == "2004-10-22"
    assert r1["total_copies_created"] == 2
    assert len(r1["items"]) == 1
    item1 = r1["items"][0]
    assert item1["publisher"] == "NXB Trẻ"
    assert item1["title"] == "CNPM"
    assert item1["genre_name"] == "A"
    assert len(item1["authors"]) == 2
    assert len(item1["copy_ids"]) == 2
    first_edition_id = item1["edition_id"]

    # Receipt #2 with SAME `(book_title_id, normalized publisher, publish_year, price)` ->
    # MUST reuse `first_edition_id` (`MaSach`) and generate 3 new copies.
    receipt2_res = await client.post(
        "/api/v1/book-receipts",
        json={
            "receipt_date": "2005-03-10",
            "items": [
                {
                    "book_title_id": title_id,
                    "publisher": "NXB Trẻ",
                    "publish_year": 2003,
                    "price": 30000,
                    "quantity": 3,
                }
            ],
        },
    )
    assert receipt2_res.status_code == 201
    r2 = receipt2_res.json()
    assert r2["total_copies_created"] == 3
    assert r2["items"][0]["edition_id"] == first_edition_id
    assert len(r2["items"][0]["copy_ids"]) == 3
    assert set(r2["items"][0]["copy_ids"]).isdisjoint(set(item1["copy_ids"]))

    # Receipt #3 with DIFFERENT price (35.000 VND) -> MUST create a NEW `edition_id` so older
    # copies retain 30.000 VND for BM9 compensation!
    receipt3_res = await client.post(
        "/api/v1/book-receipts",
        json={
            "receipt_date": "2005-05-01",
            "items": [
                {
                    "book_title_id": title_id,
                    "publisher": "NXB Trẻ",
                    "publish_year": 2003,
                    "price": 35000,
                    "quantity": 1,
                }
            ],
        },
    )
    assert receipt3_res.status_code == 201
    r3 = receipt3_res.json()
    assert r3["items"][0]["edition_id"] != first_edition_id

    edition_count = await db_session.scalar(select(func.count()).select_from(BookEdition))
    copy_count = await db_session.scalar(select(func.count()).select_from(BookCopy))
    assert edition_count == 2
    assert copy_count == 6


async def test_create_book_receipt_validation_and_dynamic_thamso(
    client: AsyncClient,
) -> None:
    """Verify MH12 enforces future date, duplicate line, and live `KhoangCachNamXuatBanToiDa`."""
    await _login_admin(client)

    title_res = await client.post(
        "/api/v1/book-titles",
        json={"title": "Cấu trúc dữ liệu", "genre_id": 1, "author_ids": [1]},
    )
    title_id = title_res.json()["id"]
    today = get_today()

    # Future receipt date -> 400.
    future_res = await client.post(
        "/api/v1/book-receipts",
        json={
            "receipt_date": (today + timedelta(days=1)).isoformat(),
            "items": [
                {
                    "book_title_id": title_id,
                    "publisher": "NXB Giáo Dục",
                    "publish_year": today.year,
                    "price": 50000,
                    "quantity": 1,
                }
            ],
        },
    )
    assert future_res.status_code == 400
    assert future_res.json()["code"] == "FUTURE_DATE_NOT_ALLOWED"

    # Empty items -> 400.
    empty_res = await client.post(
        "/api/v1/book-receipts",
        json={"receipt_date": today.isoformat(), "items": []},
    )
    assert empty_res.status_code == 400
    assert empty_res.json()["code"] == "EMPTY_RECEIPT_ITEMS"

    # Duplicate edition tuple (after whitespace normalization) within same receipt -> 400.
    dup_line_res = await client.post(
        "/api/v1/book-receipts",
        json={
            "receipt_date": today.isoformat(),
            "items": [
                {
                    "book_title_id": title_id,
                    "publisher": "NXB  Kim Đồng",
                    "publish_year": today.year - 1,
                    "price": 40000,
                    "quantity": 1,
                },
                {
                    "book_title_id": title_id,
                    "publisher": "NXB Kim Đồng",
                    "publish_year": today.year - 1,
                    "price": 40000,
                    "quantity": 2,
                },
            ],
        },
    )
    assert dup_line_res.status_code == 400
    assert dup_line_res.json()["code"] == "DUPLICATE_EDITION_IN_RECEIPT"

    # Default gap is 8 -> 9 years old rejected.
    gap_9_res = await client.post(
        "/api/v1/book-receipts",
        json={
            "receipt_date": today.isoformat(),
            "items": [
                {
                    "book_title_id": title_id,
                    "publisher": "NXB Trẻ",
                    "publish_year": today.year - 9,
                    "price": 40000,
                    "quantity": 1,
                }
            ],
        },
    )
    assert gap_9_res.status_code == 400
    assert gap_9_res.json()["code"] == "PUBLISH_YEAR_GAP_EXCEEDED"

    # Lower live `KhoangCachNamXuatBanToiDa` to 2 -> 4-year-old book is now rejected dynamically.
    update_param = await client.put(
        "/api/v1/settings",
        json={ParamKey.MAX_PUBLISH_YEAR_GAP.value: 2},
    )
    assert update_param.status_code == 200

    gap_4_res = await client.post(
        "/api/v1/book-receipts",
        json={
            "receipt_date": today.isoformat(),
            "items": [
                {
                    "book_title_id": title_id,
                    "publisher": "NXB Trẻ",
                    "publish_year": today.year - 4,
                    "price": 40000,
                    "quantity": 1,
                }
            ],
        },
    )
    assert gap_4_res.status_code == 400
    assert gap_4_res.json()["code"] == "PUBLISH_YEAR_GAP_EXCEEDED"

    # 2-year-old book is still accepted.
    gap_2_res = await client.post(
        "/api/v1/book-receipts",
        json={
            "receipt_date": today.isoformat(),
            "items": [
                {
                    "book_title_id": title_id,
                    "publisher": "NXB Trẻ",
                    "publish_year": today.year - 2,
                    "price": 40000,
                    "quantity": 1,
                }
            ],
        },
    )
    assert gap_2_res.status_code == 201


# --- MH09 & MH10: Search Book Copies (BM5) & Stock Retirement ("QĐ9" without PHIEUXULY) ---


async def test_search_book_copies_5_and_filters_and_multi_author_exists(
    client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    """Verify MH09 5 AND filters and EXISTS author filter returning all co-authors once."""
    await _login_admin(client)
    today = get_today()

    # Title 1: Genre A (id=1), Authors [1, 2].
    t1 = (
        await client.post(
            "/api/v1/book-titles",
            json={"title": "Lập Trình Python 100%", "genre_id": 1, "author_ids": [1, 2]},
        )
    ).json()
    # Title 2: Genre B (id=2), Author [3].
    t2 = (
        await client.post(
            "/api/v1/book-titles",
            json={"title": "Cơ Sở Dữ Liệu", "genre_id": 2, "author_ids": [3]},
        )
    ).json()

    receipt = (
        await client.post(
            "/api/v1/book-receipts",
            json={
                "receipt_date": today.isoformat(),
                "items": [
                    {
                        "book_title_id": t1["id"],
                        "publisher": "NXB KH&KT",
                        "publish_year": today.year,
                        "price": 80000,
                        "quantity": 2,
                    },
                    {
                        "book_title_id": t2["id"],
                        "publisher": "NXB ĐHQG",
                        "publish_year": today.year,
                        "price": 65000,
                        "quantity": 1,
                    },
                ],
            },
        )
    ).json()
    t1_copies = receipt["items"][0]["copy_ids"]
    t2_copy = receipt["items"][1]["copy_ids"][0]

    # Retire one copy of Title 1 so we have both Available & Retired statuses.
    retire_res = await client.patch(f"/api/v1/books/copies/{t1_copies[1]}/retire")
    assert retire_res.status_code == 200

    # Empty filters -> returns all 3 copies ordered by copy_id ASC.
    all_res = await client.get("/api/v1/books/copies")
    assert all_res.status_code == 200
    assert all_res.json()["total"] == 3

    # Filter by author_id=1 -> matches Title 1's 2 copies once each AND still lists BOTH authors!
    author_res = await client.get("/api/v1/books/copies", params={"author_id": 1})
    assert author_res.status_code == 200
    author_items = author_res.json()["items"]
    assert len(author_items) == 2
    assert [row["copy_id"] for row in author_items] == t1_copies
    for row in author_items:
        assert len(row["authors"]) == 2

    # Combined 5 AND filters: copy_id + title (with literal `%`) + genre_id + author_id + status.
    combo_res = await client.get(
        "/api/v1/books/copies",
        params={
            "copy_id": t1_copies[0],
            "title": "python 100%",
            "genre_id": 1,
            "author_id": 2,
            "status": BookCopyStatus.AVAILABLE.value,
        },
    )
    assert combo_res.status_code == 200
    assert combo_res.json()["total"] == 1
    assert combo_res.json()["items"][0]["copy_id"] == t1_copies[0]

    # Status filter "Ngừng lưu hành" returns only the retired copy.
    retired_res = await client.get(
        "/api/v1/books/copies",
        params={"status": BookCopyStatus.RETIRED.value},
    )
    assert retired_res.status_code == 200
    assert [row["copy_id"] for row in retired_res.json()["items"]] == [t1_copies[1]]

    # Non-matching AND combination -> empty list.
    empty_res = await client.get(
        "/api/v1/books/copies",
        params={"copy_id": t2_copy, "genre_id": 1},
    )
    assert empty_res.status_code == 200
    assert empty_res.json()["total"] == 0
    assert empty_res.json()["items"] == []

    # Invalid integer copy_id -> 422.
    invalid_res = await client.get("/api/v1/books/copies", params={"copy_id": 0})
    assert invalid_res.status_code == 422


async def test_book_copy_detail_and_retire_in_stock_without_phieuxuly(
    client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    """Verify MH10 copy detail (incl. `last_return_date`), stock retire without `phieuxuly`,
    dashboard KPI update, and 409 rejection for borrowed/already-retired copies.
    """
    await _login_admin(client)
    today = get_today()

    title_id = (
        await client.post(
            "/api/v1/book-titles",
            json={"title": "Mạng Máy Tính", "genre_id": 1, "author_ids": [1]},
        )
    ).json()["id"]

    receipt = (
        await client.post(
            "/api/v1/book-receipts",
            json={
                "receipt_date": (today - timedelta(days=20)).isoformat(),
                "items": [
                    {
                        "book_title_id": title_id,
                        "publisher": "NXB Thông Tin",
                        "publish_year": today.year,
                        "price": 90000,
                        "quantity": 2,
                    }
                ],
            },
        )
    ).json()
    copy_a, copy_b = receipt["items"][0]["copy_ids"]

    # Seed a completed historical return on `copy_a` to verify `last_return_date` on detail API,
    # and mark `copy_b` as `"Đang được mượn"` to verify 409 protection.
    reader = Reader(
        full_name="Độc Giả Thử Nghiệm",
        reader_type_id=1,
        birth_date=date(1998, 5, 10),
        address="123 Lê Lợi",
        email="docgia@example.com",
        card_created_date=today - timedelta(days=30),
        card_expiry_date=today + timedelta(days=150),
        total_debt=Decimal("0"),
    )
    db_session.add(reader)
    await db_session.flush()

    borrow_slip = BorrowSlip(
        reader_id=reader.id,
        borrow_date=today - timedelta(days=15),
        due_date=today - timedelta(days=11),
    )
    return_slip = ReturnSlip(
        reader_id=reader.id,
        return_date=today - timedelta(days=12),
        applied_fine_rate=Decimal("1000"),
        period_fine_total=Decimal("0"),
        new_total_debt=Decimal("0"),
    )
    db_session.add_all([borrow_slip, return_slip])
    await db_session.flush()

    db_session.add(
        BorrowDetail(
            borrow_slip_id=borrow_slip.id,
            copy_id=copy_a,
            return_slip_id=return_slip.id,
            late_fine=Decimal("0"),
        )
    )
    copy_b_row = await db_session.get(BookCopy, copy_b)
    assert copy_b_row is not None
    copy_b_row.status = BookCopyStatus.BORROWED.value
    await db_session.commit()

    # Check copy detail payload for MH10 / MH13.
    detail_res = await client.get(f"/api/v1/books/copies/{copy_a}")
    assert detail_res.status_code == 200
    detail = detail_res.json()
    assert detail["copy_id"] == copy_a
    assert detail["title"] == "Mạng Máy Tính"
    assert detail["genre_name"] == "A"
    assert detail["publisher"] == "NXB Thông Tin"
    assert detail["price"] == 90000
    assert detail["receipt_date"] == (today - timedelta(days=20)).isoformat()
    assert detail["last_return_date"] == (today - timedelta(days=12)).isoformat()
    assert detail["status"] == BookCopyStatus.AVAILABLE.value

    # Dashboard before retirement: 2 circulating copies.
    dash_before = (await client.get("/api/v1/dashboard/summary")).json()
    assert dash_before["circulating_copies"] == 2

    # Retire `copy_a` in stock -> 200, ZERO rows in `phieuxuly`.
    retire_a = await client.patch(f"/api/v1/books/copies/{copy_a}/retire")
    assert retire_a.status_code == 200
    assert retire_a.json() == {
        "copy_id": copy_a,
        "status": BookCopyStatus.RETIRED.value,
        "message": Messages.BOOK_COPY_RETIRE_SUCCESS,
    }

    loss_record_count = await db_session.scalar(
        select(func.count()).select_from(LossDamageRecord)
    )
    assert loss_record_count == 0

    # Dashboard after retirement: 1 circulating copy.
    dash_after = (await client.get("/api/v1/dashboard/summary")).json()
    assert dash_after["circulating_copies"] == 1

    # Re-retiring already retired `copy_a` -> 409 with latest status.
    retire_again = await client.patch(f"/api/v1/books/copies/{copy_a}/retire")
    assert retire_again.status_code == 409
    assert retire_again.json()["code"] == "BOOK_COPY_NOT_AVAILABLE"
    assert retire_again.json()["details"]["status"] == BookCopyStatus.RETIRED.value

    # Retiring borrowed `copy_b` -> 409 pointing to MH14, status remains `"Đang được mượn"`.
    retire_b = await client.patch(f"/api/v1/books/copies/{copy_b}/retire")
    assert retire_b.status_code == 409
    assert retire_b.json()["code"] == "BOOK_COPY_NOT_AVAILABLE"
    assert retire_b.json()["details"]["status"] == BookCopyStatus.BORROWED.value

    # Unknown copy -> 404.
    assert (await client.get("/api/v1/books/copies/999999")).status_code == 404
    assert (await client.patch("/api/v1/books/copies/999999/retire")).status_code == 404


# --- RBAC & Auth Tests (YC4, YC5, YC9) ---


async def test_books_rbac_permissions_strictly_enforced(
    client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    """Verify strict 401/403 RBAC isolation across YC4, YC5, YC6, and YC9 endpoints."""
    # Unauthenticated -> 401.
    assert (await client.get("/api/v1/books/copies")).status_code == 401
    assert (await client.get("/api/v1/book-titles")).status_code == 401
    assert (await client.patch("/api/v1/books/copies/1/retire")).status_code == 401

    # Seed one book title + copy as admin first.
    await _login_admin(client)
    t_id = (
        await client.post(
            "/api/v1/book-titles",
            json={"title": "Hệ Điều Hành", "genre_id": 1, "author_ids": [1]},
        )
    ).json()["id"]
    today = get_today()
    copy_id = (
        await client.post(
            "/api/v1/book-receipts",
            json={
                "receipt_date": today.isoformat(),
                "items": [
                    {
                        "book_title_id": t_id,
                        "publisher": "NXB Giáo Dục",
                        "publish_year": today.year,
                        "price": 50000,
                        "quantity": 1,
                    }
                ],
            },
        )
    ).json()["items"][0]["copy_ids"][0]

    # User with ONLY YC5 (Search Books): allowed GET copies & detail; 403 on YC4 and YC9.
    await _create_and_login_custom_user(
        client,
        db_session,
        username="search_only",
        group_name="Chỉ tra cứu sách",
        function_ids=[FunctionId.SEARCH_BOOKS],
    )
    assert (await client.get("/api/v1/books/copies")).status_code == 200
    assert (await client.get(f"/api/v1/books/copies/{copy_id}")).status_code == 200
    assert (await client.get("/api/v1/book-titles")).status_code == 403
    assert (
        await client.post(
            "/api/v1/book-titles",
            json={"title": "Bị chặn", "genre_id": 1, "author_ids": [1]},
        )
    ).status_code == 403
    assert (
        await client.post(
            "/api/v1/book-receipts",
            json={"receipt_date": today.isoformat(), "items": []},
        )
    ).status_code == 403
    assert (await client.patch(f"/api/v1/books/copies/{copy_id}/retire")).status_code == 403

    # User with ONLY YC9 (Lost/Damaged): allowed copy detail & retire; 403 on YC5 list & YC4.
    await _create_and_login_custom_user(
        client,
        db_session,
        username="retire_only",
        group_name="Chỉ xử lý kho",
        function_ids=[FunctionId.HANDLE_LOST_DAMAGED],
    )
    assert (await client.get("/api/v1/books/copies")).status_code == 403
    assert (await client.get("/api/v1/book-titles")).status_code == 403
    assert (await client.get(f"/api/v1/books/copies/{copy_id}")).status_code == 200
    assert (await client.patch(f"/api/v1/books/copies/{copy_id}/retire")).status_code == 200

    # User with ONLY YC4 (Receive Books): allowed book-titles & receipts; 403 on copies & retire.
    await _create_and_login_custom_user(
        client,
        db_session,
        username="intake_only",
        group_name="Chỉ nhập sách",
        function_ids=[FunctionId.RECEIVE_BOOKS],
    )
    assert (await client.get("/api/v1/book-titles")).status_code == 200
    assert (await client.get("/api/v1/books/copies")).status_code == 403
    assert (await client.get(f"/api/v1/books/copies/{copy_id}")).status_code == 403
    assert (await client.patch(f"/api/v1/books/copies/{copy_id}/retire")).status_code == 403


# --- Concurrency Tests (MH11 Advisory Lock, MH12 `ON CONFLICT`, MH10 Conditional Update) ---


async def test_concurrent_book_title_duplicate_guard(
    migrate_test_database: str,
    db_session: AsyncSession,
) -> None:
    """Two simultaneous `create_book_title` calls with same `(title, genre, author_set)` allow
    only ONE insert and reject the second with 409 `DUPLICATE_BOOK_TITLE`.
    """
    engine = create_async_engine(migrate_test_database, poolclass=NullPool)
    session_factory = async_sessionmaker(
        bind=engine,
        class_=AsyncSession,
        expire_on_commit=False,
        autoflush=False,
    )

    async def worker() -> str:
        async with session_factory() as session:
            try:
                await books_service.create_book_title(
                    session,
                    BookTitleCreateRequest(
                        title="Kiến Trúc Máy Tính",
                        genre_id=1,
                        author_ids=[1, 2],
                    ),
                )
                return "created"
            except AppError as exc:
                assert exc.status_code == 409
                assert exc.code == "DUPLICATE_BOOK_TITLE"
                return "conflict"

    try:
        results = await asyncio.gather(worker(), worker())
        assert sorted(results) == ["conflict", "created"]
    finally:
        await engine.dispose()


async def test_concurrent_book_receipts_reuse_same_edition_via_on_conflict(
    migrate_test_database: str,
    db_session: AsyncSession,
) -> None:
    """Two simultaneous receipts for the same new edition BOTH succeed, share ONE `SACH` row,
    and generate disjoint `CUONSACH` copies.
    """
    title = await books_service.create_book_title(
        db_session,
        BookTitleCreateRequest(title="Toán Rời Rạc", genre_id=1, author_ids=[1]),
    )
    today = get_today()

    engine = create_async_engine(migrate_test_database, poolclass=NullPool)
    session_factory = async_sessionmaker(
        bind=engine,
        class_=AsyncSession,
        expire_on_commit=False,
        autoflush=False,
    )

    async def worker(qty: int):
        async with session_factory() as session:
            return await books_service.create_book_receipt(
                session,
                BookReceiptCreateRequest(
                    receipt_date=today,
                    items=[
                        BookReceiptItemRequest(
                            book_title_id=title.id,
                            publisher="NXB Khoa Học",
                            publish_year=today.year,
                            price=75000,
                            quantity=qty,
                        )
                    ],
                ),
            )

    try:
        res_a, res_b = await asyncio.gather(worker(2), worker(3))
        edition_a = res_a.items[0].edition_id
        edition_b = res_b.items[0].edition_id
        assert edition_a == edition_b
        copies_a = set(res_a.items[0].copy_ids)
        copies_b = set(res_b.items[0].copy_ids)
        assert len(copies_a) == 2
        assert len(copies_b) == 3
        assert copies_a.isdisjoint(copies_b)

        async with session_factory() as verify_session:
            total_editions = await verify_session.scalar(
                select(func.count()).select_from(BookEdition)
            )
            total_copies = await verify_session.scalar(
                select(func.count()).select_from(BookCopy)
            )
            assert total_editions == 1
            assert total_copies == 5
    finally:
        await engine.dispose()


async def test_concurrent_retire_book_copy_allows_only_one_transition(
    migrate_test_database: str,
    db_session: AsyncSession,
) -> None:
    """Two simultaneous `retire_book_copy_in_stock` calls allow only ONE success and one 409."""
    title = await books_service.create_book_title(
        db_session,
        BookTitleCreateRequest(title="Trí Tuệ Nhân Tạo", genre_id=1, author_ids=[1]),
    )
    receipt = await books_service.create_book_receipt(
        db_session,
        BookReceiptCreateRequest(
            receipt_date=get_today(),
            items=[
                BookReceiptItemRequest(
                    book_title_id=title.id,
                    publisher="NXB Trẻ",
                    publish_year=get_today().year,
                    price=120000,
                    quantity=1,
                )
            ],
        ),
    )
    copy_id = receipt.items[0].copy_ids[0]

    engine = create_async_engine(migrate_test_database, poolclass=NullPool)
    session_factory = async_sessionmaker(
        bind=engine,
        class_=AsyncSession,
        expire_on_commit=False,
        autoflush=False,
    )

    async def worker() -> str:
        async with session_factory() as session:
            try:
                res = await books_service.retire_book_copy_in_stock(session, copy_id)
                assert res.status == BookCopyStatus.RETIRED.value
                return "retired"
            except AppError as exc:
                assert exc.status_code == 409
                assert exc.code == "BOOK_COPY_NOT_AVAILABLE"
                return "conflict"

    try:
        results = await asyncio.gather(worker(), worker())
        assert sorted(results) == ["conflict", "retired"]
        async with session_factory() as verify_session:
            loss_count = await verify_session.scalar(
                select(func.count()).select_from(LossDamageRecord)
            )
            assert loss_count == 0
    finally:
        await engine.dispose()
