"""Unit, integration, RBAC, and concurrency tests for Phase 4 Book Management (YC4, YC5, YC9)."""

import asyncio
from datetime import date, timedelta
from decimal import Decimal

import pytest
from httpx import AsyncClient
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.pool import NullPool

from app.core.constants import BookCopyStatus, FunctionId, Messages, ParamKey
from app.core.errors import AppError
from app.core.timezone import get_today
from app.models import (
    BookCopy,
    BookEdition,
    BorrowDetail,
    BorrowSlip,
    LossDamageRecord,
    Reader,
    ReturnSlip,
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
from tests.helpers import (
    create_and_login_custom_user as _create_and_login_custom_user,
)
from tests.helpers import (
    login_admin as _login_admin,
)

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
        assert row["publisher"] == "NXB KH&KT"
        assert row["publish_year"] == today.year
        assert row["price"] == 80000
        assert row["receipt_date"] == today.isoformat()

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


async def test_update_and_delete_book_titles_with_bm10_1_and_restrict_guards(
    client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    """Verify `PUT/DELETE /api/v1/book-titles/{id}` RBAC, duplicate, BM10.1, and RESTRICT rules."""
    # Unauthenticated -> 401.
    assert (
        await client.put(
            "/api/v1/book-titles/1",
            json={"title": "Test", "genre_id": 1, "author_ids": [1]},
        )
    ).status_code == 401
    assert (await client.delete("/api/v1/book-titles/1")).status_code == 401

    # YC5-only user lacks YC4 -> 403.
    await _create_and_login_custom_user(
        client,
        db_session,
        username="yc5_no_title_edit",
        group_name="Chỉ tra cứu đầu sách",
        function_ids=[FunctionId.SEARCH_BOOKS],
    )
    assert (
        await client.put(
            "/api/v1/book-titles/1",
            json={"title": "Test", "genre_id": 1, "author_ids": [1]},
        )
    ).status_code == 403
    assert (await client.delete("/api/v1/book-titles/1")).status_code == 403

    await _login_admin(client)
    today = get_today()

    # Create two titles: title_a (will be edited & used in receipts/borrows) and title_b (deleted).
    title_a = (
        await client.post(
            "/api/v1/book-titles",
            json={"title": "Giải Tích 1", "genre_id": 1, "author_ids": [1]},
        )
    ).json()
    title_b = (
        await client.post(
            "/api/v1/book-titles",
            json={"title": "Đại Số Tuyến Tính", "genre_id": 2, "author_ids": [2]},
        )
    ).json()

    # Extra unknown field rejected via ConfigDict(extra="forbid").
    assert (
        await client.put(
            f"/api/v1/book-titles/{title_a['id']}",
            json={
                "title": "Giải Tích 1",
                "genre_id": 1,
                "author_ids": [1],
                "id": 999,
            },
        )
    ).status_code == 422

    # Updating title_a to match title_b's (title, genre, author_set) is rejected with 409.
    dup_edit = await client.put(
        f"/api/v1/book-titles/{title_a['id']}",
        json={"title": "đại   số tuyến tính", "genre_id": 2, "author_ids": [2]},
    )
    assert dup_edit.status_code == 409
    assert dup_edit.json()["code"] == "DUPLICATE_BOOK_TITLE"

    # Valid update before any borrows: changes title, genre, and co-authors cleanly.
    updated_a = await client.put(
        f"/api/v1/book-titles/{title_a['id']}",
        json={"title": "  Giải  Tích  Nâng Cao  ", "genre_id": 2, "author_ids": [1, 3]},
    )
    assert updated_a.status_code == 200
    assert updated_a.json()["title"] == "Giải Tích Nâng Cao"
    assert updated_a.json()["genre_id"] == 2
    assert [a["id"] for a in updated_a.json()["authors"]] == [1, 3]
    assert updated_a.json()["edition_count"] == 0
    assert updated_a.json()["has_borrows"] is False

    # Deleting unreferenced title_b succeeds and removes its CTTACGIA rows.
    del_b = await client.delete(f"/api/v1/book-titles/{title_b['id']}")
    assert del_b.status_code == 200
    assert del_b.json()["message"] == Messages.BOOK_TITLE_DELETE_SUCCESS
    assert (await client.delete(f"/api/v1/book-titles/{title_b['id']}")).status_code == 404
    assert (
        await client.put(
            f"/api/v1/book-titles/{title_b['id']}",
            json={"title": "Đã Xóa", "genre_id": 1, "author_ids": [1]},
        )
    ).status_code == 404

    # Intake an edition for title_a -> edition_count becomes 1, DELETE is blocked (409).
    receipt = (
        await client.post(
            "/api/v1/book-receipts",
            json={
                "receipt_date": today.isoformat(),
                "items": [
                    {
                        "book_title_id": title_a["id"],
                        "publisher": "NXB Giáo Dục",
                        "publish_year": today.year,
                        "price": 75000,
                        "quantity": 1,
                    }
                ],
            },
        )
    ).json()
    copy_id = receipt["items"][0]["copy_ids"][0]

    list_after_receipt = (await client.get("/api/v1/book-titles")).json()["items"]
    item_a = next(item for item in list_after_receipt if item["id"] == title_a["id"])
    assert item_a["edition_count"] == 1
    assert item_a["has_borrows"] is False

    del_in_use = await client.delete(f"/api/v1/book-titles/{title_a['id']}")
    assert del_in_use.status_code == 409
    assert del_in_use.json()["code"] == "BOOK_TITLE_IN_USE"
    assert del_in_use.json()["message"] == Messages.BOOK_TITLE_DELETE_RESTRICTED

    # Genre can still change when edition exists but zero borrows occurred.
    genre_change_ok = await client.put(
        f"/api/v1/book-titles/{title_a['id']}",
        json={"title": "Giải Tích Nâng Cao", "genre_id": 1, "author_ids": [1, 3]},
    )
    assert genre_change_ok.status_code == 200
    assert genre_change_ok.json()["genre_id"] == 1

    # Borrow the copy -> has_borrows becomes True, genre change blocked (409 BM10.1 guard).
    reader = (
        await client.post(
            "/api/v1/readers",
            json={
                "full_name": "Nguyễn Mượn Sách",
                "reader_type_id": 1,
                "birth_date": date(today.year - 22, 4, 15).isoformat(),
                "address": "TP.HCM",
                "email": "muonsach_title@example.com",
                "card_created_date": today.isoformat(),
            },
        )
    ).json()
    borrow_res = await client.post(
        "/api/v1/borrows",
        json={
            "reader_id": reader["id"],
            "borrow_date": today.isoformat(),
            "copy_ids": [copy_id],
        },
    )
    assert borrow_res.status_code == 201

    list_after_borrow = (await client.get("/api/v1/book-titles")).json()["items"]
    item_a_borrowed = next(item for item in list_after_borrow if item["id"] == title_a["id"])
    assert item_a_borrowed["edition_count"] == 1
    assert item_a_borrowed["has_borrows"] is True

    genre_locked = await client.put(
        f"/api/v1/book-titles/{title_a['id']}",
        json={"title": "Giải Tích Nâng Cao", "genre_id": 3, "author_ids": [1, 3]},
    )
    assert genre_locked.status_code == 409
    assert genre_locked.json()["code"] == "BOOK_TITLE_GENRE_LOCKED"
    assert genre_locked.json()["message"] == Messages.BOOK_TITLE_GENRE_LOCKED

    # Updating title & authors while keeping genre unchanged STILL succeeds!
    rename_borrowed_ok = await client.put(
        f"/api/v1/book-titles/{title_a['id']}",
        json={"title": "Giải Tích Nâng Cao (Tái Bản)", "genre_id": 1, "author_ids": [1, 2]},
    )
    assert rename_borrowed_ok.status_code == 200
    assert rename_borrowed_ok.json()["title"] == "Giải Tích Nâng Cao (Tái Bản)"
    assert rename_borrowed_ok.json()["has_borrows"] is True
    assert [a["id"] for a in rename_borrowed_ok.json()["authors"]] == [1, 2]


async def test_list_and_get_book_receipt_history_with_rbac(
    client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    """Verify `GET /api/v1/book-receipts` and `GET /api/v1/book-receipts/{id}` RBAC & BM4 data."""
    assert (await client.get("/api/v1/book-receipts")).status_code == 401
    assert (await client.get("/api/v1/book-receipts/1")).status_code == 401

    await _create_and_login_custom_user(
        client,
        db_session,
        username="yc5_no_receipt_history",
        group_name="Chỉ tra cứu phiếu nhập",
        function_ids=[FunctionId.SEARCH_BOOKS],
    )
    assert (await client.get("/api/v1/book-receipts")).status_code == 403
    assert (await client.get("/api/v1/book-receipts/1")).status_code == 403

    await _login_admin(client)
    assert (await client.get("/api/v1/book-receipts/999999")).status_code == 404
    assert (await client.get("/api/v1/book-receipts/0")).status_code == 404

    today = get_today()
    title_1 = (
        await client.post(
            "/api/v1/book-titles",
            json={"title": "Nhập Môn Mạng Máy Tính", "genre_id": 1, "author_ids": [1, 2]},
        )
    ).json()
    title_2 = (
        await client.post(
            "/api/v1/book-titles",
            json={"title": "Hệ Điều Hành", "genre_id": 2, "author_ids": [3]},
        )
    ).json()

    receipt_1 = (
        await client.post(
            "/api/v1/book-receipts",
            json={
                "receipt_date": (today - timedelta(days=2)).isoformat(),
                "items": [
                    {
                        "book_title_id": title_1["id"],
                        "publisher": "NXB Trẻ",
                        "publish_year": today.year,
                        "price": 50000,
                        "quantity": 2,
                    }
                ],
            },
        )
    ).json()
    receipt_2 = (
        await client.post(
            "/api/v1/book-receipts",
            json={
                "receipt_date": today.isoformat(),
                "items": [
                    {
                        "book_title_id": title_1["id"],
                        "publisher": "NXB Trẻ",
                        "publish_year": today.year,
                        "price": 50000,
                        "quantity": 1,
                    },
                    {
                        "book_title_id": title_2["id"],
                        "publisher": "NXB Giáo Dục",
                        "publish_year": today.year,
                        "price": 80000,
                        "quantity": 3,
                    },
                ],
            },
        )
    ).json()

    list_res = await client.get("/api/v1/book-receipts")
    assert list_res.status_code == 200
    items = list_res.json()["items"]
    assert [row["receipt_id"] for row in items] == [
        receipt_2["receipt_id"],
        receipt_1["receipt_id"],
    ]
    assert items[0] == {
        "receipt_id": receipt_2["receipt_id"],
        "receipt_date": today.isoformat(),
        "edition_count": 2,
        "total_copies": 4,
        "total_value": 290000,
        "locked_copies": 0,
        "can_delete": True,
    }
    assert items[1] == {
        "receipt_id": receipt_1["receipt_id"],
        "receipt_date": (today - timedelta(days=2)).isoformat(),
        "edition_count": 1,
        "total_copies": 2,
        "total_value": 100000,
        "locked_copies": 0,
        "can_delete": True,
    }

    detail_res = await client.get(f"/api/v1/book-receipts/{receipt_2['receipt_id']}")
    assert detail_res.status_code == 200
    detail = detail_res.json()
    assert detail["receipt_id"] == receipt_2["receipt_id"]
    assert detail["receipt_date"] == today.isoformat()
    assert detail["total_copies_created"] == 4
    assert len(detail["items"]) == 2
    by_title = {item["book_title_id"]: item for item in detail["items"]}
    assert by_title[title_1["id"]]["copy_ids"] == receipt_2["items"][0]["copy_ids"]
    assert len(by_title[title_1["id"]]["authors"]) == 2
    assert by_title[title_2["id"]]["copy_ids"] == receipt_2["items"][1]["copy_ids"]
    assert by_title[title_2["id"]]["price"] == 80000


async def test_lookup_book_copies_by_id_prefix_and_title_with_all_statuses_and_rbac(
    client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    """Verify `GET /api/v1/books/copies/lookup` RBAC (YC6), ID prefix, title, and status order."""
    assert (await client.get("/api/v1/books/copies/lookup", params={"q": "1"})).status_code == 401

    await _create_and_login_custom_user(
        client,
        db_session,
        username="yc1_no_copy_lookup",
        group_name="Chỉ lập thẻ tra sách",
        function_ids=[FunctionId.CREATE_READER],
    )
    assert (await client.get("/api/v1/books/copies/lookup", params={"q": "1"})).status_code == 403

    await _login_admin(client)
    today = get_today()

    title = (
        await client.post(
            "/api/v1/book-titles",
            json={"title": "Lập Trình Python Cơ Bản", "genre_id": 1, "author_ids": [1, 2]},
        )
    ).json()
    receipt = (
        await client.post(
            "/api/v1/book-receipts",
            json={
                "receipt_date": today.isoformat(),
                "items": [
                    {
                        "book_title_id": title["id"],
                        "publisher": "NXB Trẻ",
                        "publish_year": today.year,
                        "price": 90000,
                        "quantity": 3,
                    }
                ],
            },
        )
    ).json()
    c_borrowed, c_retired, c_available = receipt["items"][0]["copy_ids"]

    reader = (
        await client.post(
            "/api/v1/readers",
            json={
                "full_name": "Trần Mượn Thử",
                "reader_type_id": 1,
                "birth_date": date(today.year - 23, 5, 10).isoformat(),
                "address": "TP.HCM",
                "email": "lookup_copy_borrow@example.com",
                "card_created_date": today.isoformat(),
            },
        )
    ).json()
    assert (
        await client.post(
            "/api/v1/borrows",
            json={
                "reader_id": reader["id"],
                "borrow_date": today.isoformat(),
                "copy_ids": [c_borrowed],
            },
        )
    ).status_code == 201
    assert (await client.patch(f"/api/v1/books/copies/{c_retired}/retire")).status_code == 200

    # YC6-only user can access `/api/v1/books/copies/lookup` for MH13.
    await _create_and_login_custom_user(
        client,
        db_session,
        username="yc6_copy_lookup",
        group_name="Chỉ cho mượn sách",
        function_ids=[FunctionId.BORROW_BOOKS],
    )

    # Title query returns all 3 statuses with `"Có thể mượn"` prioritized first.
    by_title_res = await client.get("/api/v1/books/copies/lookup", params={"q": "Python"})
    assert by_title_res.status_code == 200
    title_items = by_title_res.json()["items"]
    assert len(title_items) == 3
    assert title_items[0]["copy_id"] == c_available
    assert title_items[0]["status"] == BookCopyStatus.AVAILABLE.value
    assert {item["status"] for item in title_items} == {
        BookCopyStatus.AVAILABLE.value,
        BookCopyStatus.BORROWED.value,
        BookCopyStatus.RETIRED.value,
    }
    assert title_items[0]["publisher"] == "NXB Trẻ"
    assert title_items[0]["publish_year"] == today.year
    assert len(title_items[0]["authors"]) == 2

    # Prefixed ID query (`CS0...`) finds the exact copy first even if borrowed.
    by_id_res = await client.get(
        "/api/v1/books/copies/lookup", params={"q": f"CS0{c_borrowed}"}
    )
    assert by_id_res.status_code == 200
    id_items = by_id_res.json()["items"]
    assert len(id_items) >= 1
    assert id_items[0]["copy_id"] == c_borrowed
    assert id_items[0]["status"] == BookCopyStatus.BORROWED.value

    # Empty query returns empty list.
    assert (await client.get("/api/v1/books/copies/lookup", params={"q": "   "})).json() == {
        "items": []
    }


async def test_book_copy_detail_current_loan_rbac_and_overdue_calculation(
    client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    """Verify `GET /api/v1/books/copies/{copy_id}` gates `current_loan` by YC3/YC6/YC7."""
    await _login_admin(client)
    today = get_today()

    title = (
        await client.post(
            "/api/v1/book-titles",
            json={"title": "Cơ Sở Dữ Liệu Nâng Cao", "genre_id": 1, "author_ids": [1]},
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
                        "publisher": "NXB Giáo Dục",
                        "publish_year": today.year,
                        "price": 110000,
                        "quantity": 3,
                    }
                ],
            },
        )
    ).json()
    copy_available, copy_on_time, copy_overdue = receipt["items"][0]["copy_ids"]

    reader_on_time = (
        await client.post(
            "/api/v1/readers",
            json={
                "full_name": "Nguyễn Văn Đúng Hạn",
                "reader_type_id": 1,
                "birth_date": date(today.year - 22, 3, 10).isoformat(),
                "address": "TP.HCM",
                "email": "dunghan_copy_detail@example.com",
                "card_created_date": (today - timedelta(days=15)).isoformat(),
            },
        )
    ).json()
    reader_overdue = (
        await client.post(
            "/api/v1/readers",
            json={
                "full_name": "Trần Thị Quá Hạn",
                "reader_type_id": 1,
                "birth_date": date(today.year - 24, 6, 12).isoformat(),
                "address": "TP.HCM",
                "email": "quahan_copy_detail@example.com",
                "card_created_date": (today - timedelta(days=15)).isoformat(),
            },
        )
    ).json()

    slip_on_time = (
        await client.post(
            "/api/v1/borrows",
            json={
                "reader_id": reader_on_time["id"],
                "borrow_date": today.isoformat(),
                "copy_ids": [copy_on_time],
            },
        )
    ).json()
    slip_overdue = (
        await client.post(
            "/api/v1/borrows",
            json={
                "reader_id": reader_overdue["id"],
                "borrow_date": (today - timedelta(days=7)).isoformat(),
                "copy_ids": [copy_overdue],
            },
        )
    ).json()

    # Admin sees `current_loan: None` on available copy and accurate loan info on borrowed copies.
    avail_detail = (await client.get(f"/api/v1/books/copies/{copy_available}")).json()
    assert avail_detail["status"] == BookCopyStatus.AVAILABLE.value
    assert avail_detail["current_loan"] is None

    on_time_detail = (await client.get(f"/api/v1/books/copies/{copy_on_time}")).json()
    assert on_time_detail["status"] == BookCopyStatus.BORROWED.value
    assert on_time_detail["current_loan"] == {
        "borrow_slip_id": slip_on_time["borrow_slip_id"],
        "reader_id": reader_on_time["id"],
        "reader_full_name": "Nguyễn Văn Đúng Hạn",
        "borrow_date": today.isoformat(),
        "due_date": (today + timedelta(days=4)).isoformat(),
        "overdue_days": 0,
    }

    overdue_detail = (await client.get(f"/api/v1/books/copies/{copy_overdue}")).json()
    assert overdue_detail["status"] == BookCopyStatus.BORROWED.value
    assert overdue_detail["current_loan"] == {
        "borrow_slip_id": slip_overdue["borrow_slip_id"],
        "reader_id": reader_overdue["id"],
        "reader_full_name": "Trần Thị Quá Hạn",
        "borrow_date": (today - timedelta(days=7)).isoformat(),
        "due_date": (today - timedelta(days=3)).isoformat(),
        "overdue_days": 3,
    }

    # YC5-only user cannot view borrower info (`current_loan` is omitted/null).
    await _create_and_login_custom_user(
        client,
        db_session,
        username="yc5_no_borrower_info",
        group_name="Chỉ tra cứu sách không xem người mượn",
        function_ids=[FunctionId.SEARCH_BOOKS],
    )
    yc5_res = await client.get(f"/api/v1/books/copies/{copy_overdue}")
    assert yc5_res.status_code == 200
    assert yc5_res.json()["status"] == BookCopyStatus.BORROWED.value
    assert yc5_res.json()["current_loan"] is None

    # YC5 + YC9 (still lacks YC3/YC6/YC7) also receives `current_loan: None`.
    await _create_and_login_custom_user(
        client,
        db_session,
        username="yc5_yc9_no_borrower_info",
        group_name="Tra cứu và xử lý kho",
        function_ids=[FunctionId.SEARCH_BOOKS, FunctionId.HANDLE_LOST_DAMAGED],
    )
    yc5_yc9_res = await client.get(f"/api/v1/books/copies/{copy_overdue}")
    assert yc5_yc9_res.status_code == 200
    assert yc5_yc9_res.json()["current_loan"] is None

    # Each of YC3, YC6, and YC7 unlocks `current_loan`.
    for username, group_name, fids in [
        (
            "yc5_yc3_borrower_info",
            "Tra cứu sách và độc giả",
            [FunctionId.SEARCH_BOOKS, FunctionId.MANAGE_READERS],
        ),
        (
            "yc6_borrower_info",
            "Cho mượn xem người giữ",
            [FunctionId.BORROW_BOOKS],
        ),
        (
            "yc5_yc7_borrower_info",
            "Tra cứu sách và nhận trả",
            [FunctionId.SEARCH_BOOKS, FunctionId.RETURN_BOOKS],
        ),
    ]:
        await _create_and_login_custom_user(
            client,
            db_session,
            username=username,
            group_name=group_name,
            function_ids=fids,
        )
        res = await client.get(f"/api/v1/books/copies/{copy_on_time}")
        assert res.status_code == 200
        assert res.json()["current_loan"] is not None
        assert res.json()["current_loan"]["reader_id"] == reader_on_time["id"]
        assert res.json()["current_loan"]["reader_full_name"] == "Nguyễn Văn Đúng Hạn"

    # Once returned, `current_loan` clears back to None and `last_return_date` updates.
    await _login_admin(client)
    return_res = await client.post(
        "/api/v1/returns",
        json={
            "reader_id": reader_on_time["id"],
            "return_date": today.isoformat(),
            "items": [{"copy_id": copy_on_time, "return_condition": "Bình thường"}],
        },
    )
    assert return_res.status_code == 201
    returned_detail = (await client.get(f"/api/v1/books/copies/{copy_on_time}")).json()
    assert returned_detail["status"] == BookCopyStatus.AVAILABLE.value
    assert returned_detail["current_loan"] is None
    assert returned_detail["last_return_date"] == today.isoformat()


async def test_books_bm5_excel_export_accent_search_and_retirement_history_rbac(
    client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    """Verify BM5 `.xlsx` export, accent-insensitive search, retirement reason, and RBAC masking."""
    from io import BytesIO

    from openpyxl import load_workbook

    from app.core.constants import XLSX_MEDIA_TYPE

    assert (await client.get("/api/v1/books/copies/export")).status_code == 401

    await _login_admin(client)
    today = get_today()

    title = (
        await client.post(
            "/api/v1/book-titles",
            json={"title": "Mắt Biếc", "genre_id": 1, "author_ids": [1, 2]},
        )
    ).json()
    receipt = (
        await client.post(
            "/api/v1/book-receipts",
            json={
                "receipt_date": (today - timedelta(days=15)).isoformat(),
                "items": [
                    {
                        "book_title_id": title["id"],
                        "publisher": "NXB Trẻ",
                        "publish_year": today.year,
                        "price": 85000,
                        "quantity": 2,
                    }
                ],
            },
        )
    ).json()
    copy_stock_retired, copy_lost = receipt["items"][0]["copy_ids"]

    # Accent-insensitive title search ("mat biec") matches "Mắt Biếc"!
    unaccent_copies = await client.get("/api/v1/books/copies", params={"title": "mat biec"})
    assert unaccent_copies.json()["total"] == 2

    # 1) Retire copy 1 directly in stock.
    retire_res = await client.patch(f"/api/v1/books/copies/{copy_stock_retired}/retire")
    assert retire_res.status_code == 200

    # 2) Borrow & report copy 2 as LOST by a reader.
    reader = (
        await client.post(
            "/api/v1/readers",
            json={
                "full_name": "Đặng Thị Mất Sách",
                "reader_type_id": 1,
                "birth_date": date(today.year - 22, 6, 15).isoformat(),
                "address": "TP.HCM",
                "email": "matsach_bm5@example.com",
                "card_created_date": (today - timedelta(days=20)).isoformat(),
            },
        )
    ).json()
    assert (
        await client.post(
            "/api/v1/borrows",
            json={
                "reader_id": reader["id"],
                "borrow_date": (today - timedelta(days=5)).isoformat(),
                "copy_ids": [copy_lost],
            },
        )
    ).status_code == 201
    assert (
        await client.post(
            "/api/v1/returns",
            json={
                "reader_id": reader["id"],
                "return_date": today.isoformat(),
                "items": [{"copy_id": copy_lost, "return_condition": "Mất"}],
            },
        )
    ).status_code == 201

    # Admin inspects both retired copies: distinguishes stock retirement vs reader loss!
    stock_detail = (await client.get(f"/api/v1/books/copies/{copy_stock_retired}")).json()
    assert stock_detail["receipt_id"] == receipt["receipt_id"]
    assert stock_detail["retirement_info"]["reason_type"] == "stock_retired"
    assert stock_detail["loan_history"] == []

    lost_detail = (await client.get(f"/api/v1/books/copies/{copy_lost}")).json()
    assert lost_detail["retirement_info"]["reason_type"] == "reader_loss_damage"
    assert lost_detail["retirement_info"]["book_condition"] == "Mất"
    assert lost_detail["retirement_info"]["reader_id"] == reader["id"]
    assert lost_detail["retirement_info"]["reader_full_name"] == "Đặng Thị Mất Sách"
    assert len(lost_detail["loan_history"]) == 1
    assert lost_detail["loan_history"][0]["reader_full_name"] == "Đặng Thị Mất Sách"

    # Export BM5 Excel filtered by status = Ngừng lưu hành.
    export_res = await client.get(
        "/api/v1/books/copies/export",
        params={"status": BookCopyStatus.RETIRED.value},
    )
    assert export_res.status_code == 200
    assert export_res.headers["content-type"].startswith(XLSX_MEDIA_TYPE)
    wb = load_workbook(BytesIO(export_res.content))
    ws = wb.active
    assert ws.freeze_panes == "A6"
    assert ws.print_title_rows == "$1:$5"
    assert [ws.cell(row=5, column=c).value for c in range(1, 7)] == [
        "STT",
        "Mã Cuốn Sách",
        "Tên Sách",
        "Thể Loại",
        "Tác Giả",
        "Tình Trạng",
    ]
    assert ws["C6"].value == "Mắt Biếc"

    # YC5-only user can export BM5 and see retirement reason & loan turn dates,
    # while reader identity (`reader_id` / `reader_full_name`) is masked to None!
    await _create_and_login_custom_user(
        client,
        db_session,
        username="yc5_mask_reader_hist",
        group_name="Chỉ YC5 ẩn tên độc giả",
        function_ids=[FunctionId.SEARCH_BOOKS],
    )
    assert (await client.get("/api/v1/books/copies/export")).status_code == 200
    yc5_lost = (await client.get(f"/api/v1/books/copies/{copy_lost}")).json()
    assert yc5_lost["retirement_info"]["reason_type"] == "reader_loss_damage"
    assert yc5_lost["retirement_info"]["reader_id"] is None
    assert yc5_lost["retirement_info"]["reader_full_name"] is None
    assert len(yc5_lost["loan_history"]) == 1
    assert yc5_lost["loan_history"][0]["reader_id"] is None
    assert yc5_lost["loan_history"][0]["reader_full_name"] is None

    # YC4-only user lacks YC5 -> 403 on BM5 export.
    await _create_and_login_custom_user(
        client,
        db_session,
        username="yc4_no_bm5_export",
        group_name="Không xuất BM5",
        function_ids=[FunctionId.RECEIVE_BOOKS],
    )
    assert (await client.get("/api/v1/books/copies/export")).status_code == 403


async def test_update_and_delete_book_receipt_with_historical_copy_guards(
    client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    """Verify PUT/DELETE on book receipts: increase/decrease unused copies, block used copies."""
    await _login_admin(client)
    today = get_today()

    title_res = await client.post(
        "/api/v1/book-titles",
        json={"title": "Cấu Trúc Dữ Liệu", "genre_id": 1, "author_ids": [1]},
    )
    assert title_res.status_code == 201
    title_id = title_res.json()["id"]

    # Receipt 1: 3 copies.
    receipt_res = await client.post(
        "/api/v1/book-receipts",
        json={
            "receipt_date": (today - timedelta(days=5)).isoformat(),
            "items": [
                {
                    "book_title_id": title_id,
                    "publisher": "NXB ĐHQG",
                    "publish_year": today.year,
                    "price": 65000,
                    "quantity": 3,
                }
            ],
        },
    )
    assert receipt_res.status_code == 201
    receipt1 = receipt_res.json()
    receipt1_id = receipt1["receipt_id"]
    edition1_id = receipt1["items"][0]["edition_id"]
    copy_ids_initial = receipt1["items"][0]["copy_ids"]
    assert len(copy_ids_initial) == 3

    # Borrow 1 copy from Receipt 1 so that copy is now locked.
    reader_res = await client.post(
        "/api/v1/readers",
        json={
            "full_name": "Lê Văn Kiểm Tra Phiếu Nhập",
            "reader_type_id": 1,
            "birth_date": (today - timedelta(days=22 * 365)).isoformat(),
            "address": "TP.HCM",
            "email": "check_receipt@example.com",
            "card_created_date": (today - timedelta(days=10)).isoformat(),
        },
    )
    assert reader_res.status_code == 201
    reader_id = reader_res.json()["id"]

    borrow_res = await client.post(
        "/api/v1/borrows",
        json={
            "reader_id": reader_id,
            "borrow_date": (today - timedelta(days=3)).isoformat(),
            "copy_ids": [copy_ids_initial[0]],
        },
    )
    assert borrow_res.status_code == 201

    # Receipt summary & detail report 1 locked copy and can_delete=False.
    list_items = (await client.get("/api/v1/book-receipts")).json()["items"]
    r1_summary = next(item for item in list_items if item["receipt_id"] == receipt1_id)
    assert r1_summary["locked_copies"] == 1
    assert r1_summary["can_delete"] is False

    # DELETE Receipt 1 is blocked with 409 because 1 copy was borrowed.
    del_blocked = await client.delete(f"/api/v1/book-receipts/{receipt1_id}")
    assert del_blocked.status_code == 409
    assert del_blocked.json()["code"] == "BOOK_RECEIPT_DELETE_RESTRICTED"

    # Moving receipt_date AFTER earliest borrow_date (today - 3) is rejected with 400.
    bad_date_res = await client.put(
        f"/api/v1/book-receipts/{receipt1_id}",
        json={
            "receipt_date": today.isoformat(),
            "items": [{"edition_id": edition1_id, "quantity": 3}],
        },
    )
    assert bad_date_res.status_code == 400
    assert bad_date_res.json()["code"] == "BOOK_RECEIPT_DATE_AFTER_BORROW"

    # Reducing quantity below locked count (0 < 1) -> 409.
    below_locked = await client.put(
        f"/api/v1/book-receipts/{receipt1_id}",
        json={
            "receipt_date": (today - timedelta(days=5)).isoformat(),
            "items": [{"edition_id": edition1_id, "quantity": 0}],
        },
    )
    assert below_locked.status_code == 400 or below_locked.status_code == 409

    # Increasing quantity from 3 -> 5 succeeds even though 1 copy is borrowed!
    inc_res = await client.put(
        f"/api/v1/book-receipts/{receipt1_id}",
        json={
            "receipt_date": (today - timedelta(days=5)).isoformat(),
            "items": [{"edition_id": edition1_id, "quantity": 5}],
        },
    )
    assert inc_res.status_code == 200
    assert inc_res.json()["total_copies_created"] == 5
    assert inc_res.json()["items"][0]["locked_copy_count"] == 1
    assert inc_res.json()["items"][0]["removable_copy_count"] == 4

    # Decreasing quantity from 5 -> 2 deletes 3 unused copies and keeps borrowed copy intact.
    dec_res = await client.put(
        f"/api/v1/book-receipts/{receipt1_id}",
        json={
            "receipt_date": (today - timedelta(days=4)).isoformat(),
            "items": [{"edition_id": edition1_id, "quantity": 2}],
        },
    )
    assert dec_res.status_code == 200
    assert dec_res.json()["total_copies_created"] == 2
    assert copy_ids_initial[0] in dec_res.json()["items"][0]["copy_ids"]

    # Receipt 2 (all copies unused) can be cancelled (DELETE), removing copies & orphan edition.
    title2_id = (
        await client.post(
            "/api/v1/book-titles",
            json={"title": "Sách Nhập Nhầm", "genre_id": 1, "author_ids": [1]},
        )
    ).json()["id"]
    receipt2 = (
        await client.post(
            "/api/v1/book-receipts",
            json={
                "receipt_date": today.isoformat(),
                "items": [
                    {
                        "book_title_id": title2_id,
                        "publisher": "NXB Nhầm",
                        "publish_year": today.year,
                        "price": 40000,
                        "quantity": 2,
                    }
                ],
            },
        )
    ).json()
    receipt2_id = receipt2["receipt_id"]
    receipt2_copy_id = receipt2["items"][0]["copy_ids"][0]

    del_ok = await client.delete(f"/api/v1/book-receipts/{receipt2_id}")
    assert del_ok.status_code == 200
    assert (await client.get(f"/api/v1/book-receipts/{receipt2_id}")).status_code == 404
    assert (await client.get(f"/api/v1/books/copies/{receipt2_copy_id}")).status_code == 404

    # Orphan edition was cleaned up, so title2 now has 0 editions and can even be deleted!
    assert (await client.delete(f"/api/v1/book-titles/{title2_id}")).status_code == 200

    # RBAC check: user without YC4 gets 403 on PUT/DELETE receipt.
    await _create_and_login_custom_user(
        client,
        db_session,
        username="no_yc4_receipt_mod",
        group_name="Không có YC4",
        function_ids=[FunctionId.SEARCH_BOOKS],
    )
    assert (
        await client.put(
            f"/api/v1/book-receipts/{receipt1_id}",
            json={
                "receipt_date": (today - timedelta(days=4)).isoformat(),
                "items": [{"edition_id": edition1_id, "quantity": 3}],
            },
        )
    ).status_code == 403
    assert (await client.delete(f"/api/v1/book-receipts/{receipt1_id}")).status_code == 403


async def test_book_edition_inventory_filters_and_update_guards(
    client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    """Verify GET /books/editions stock aggregation, filters, and PUT /books/editions/{id}."""
    await _login_admin(client)
    today = get_today()

    title_id = (
        await client.post(
            "/api/v1/book-titles",
            json={"title": "Thiết Kế Hệ Thống", "genre_id": 1, "author_ids": [1]},
        )
    ).json()["id"]

    # Create 2 editions of the same title: Edition 1 (3 copies), Edition 2 (1 copy).
    receipt = (
        await client.post(
            "/api/v1/book-receipts",
            json={
                "receipt_date": today.isoformat(),
                "items": [
                    {
                        "book_title_id": title_id,
                        "publisher": "NXB Khoa Học",
                        "publish_year": today.year,
                        "price": 80000,
                        "quantity": 3,
                    },
                    {
                        "book_title_id": title_id,
                        "publisher": "NXB Trẻ",
                        "publish_year": today.year,
                        "price": 90000,
                        "quantity": 1,
                    },
                ],
            },
        )
    ).json()
    ed1 = receipt["items"][0]
    ed2 = receipt["items"][1]
    ed1_id, ed2_id = ed1["edition_id"], ed2["edition_id"]

    # Borrow 1 copy of ed1, retire 1 copy of ed1 (leaves 1 available); retire the only copy of ed2.
    reader_id = (
        await client.post(
            "/api/v1/readers",
            json={
                "full_name": "Trần Văn Tồn Kho",
                "reader_type_id": 1,
                "birth_date": (today - timedelta(days=23 * 365)).isoformat(),
                "address": "TP.HCM",
                "email": "edition_stock_test@example.com",
                "card_created_date": (today - timedelta(days=5)).isoformat(),
            },
        )
    ).json()["id"]
    assert (
        await client.post(
            "/api/v1/borrows",
            json={
                "reader_id": reader_id,
                "borrow_date": today.isoformat(),
                "copy_ids": [ed1["copy_ids"][0]],
            },
        )
    ).status_code == 201
    assert (
        await client.patch(f"/api/v1/books/copies/{ed1['copy_ids'][1]}/retire")
    ).status_code == 200
    assert (
        await client.patch(f"/api/v1/books/copies/{ed2['copy_ids'][0]}/retire")
    ).status_code == 200

    # Check aggregated stock counts.
    inv_res = await client.get("/api/v1/books/editions")
    assert inv_res.status_code == 200
    inv = inv_res.json()
    assert inv["total_editions"] == 2
    assert inv["total_copies"] == 4
    assert inv["total_available"] == 1
    assert inv["total_borrowed"] == 1
    assert inv["total_retired"] == 2

    by_ed = {item["edition_id"]: item for item in inv["items"]}
    assert by_ed[ed1_id]["available_copies"] == 1
    assert by_ed[ed1_id]["borrowed_copies"] == 1
    assert by_ed[ed1_id]["retired_copies"] == 1
    assert by_ed[ed2_id]["available_copies"] == 0
    assert by_ed[ed2_id]["retired_copies"] == 1

    # Filter stock_status=in_stock and out_of_stock.
    in_stock = (
        await client.get("/api/v1/books/editions", params={"stock_status": "in_stock"})
    ).json()["items"]
    assert [item["edition_id"] for item in in_stock] == [ed1_id]

    out_stock = (
        await client.get("/api/v1/books/editions", params={"stock_status": "out_of_stock"})
    ).json()["items"]
    assert [item["edition_id"] for item in out_stock] == [ed2_id]

    # Filter /books/copies by edition_id returns exact copies of that edition.
    ed1_copies = (
        await client.get("/api/v1/books/copies", params={"edition_id": ed1_id})
    ).json()["items"]
    assert sorted(c["copy_id"] for c in ed1_copies) == sorted(ed1["copy_ids"])

    # Update ed1 metadata -> succeeds; duplicate tuple -> 409; QĐ4 gap -> 400.
    upd_ok = await client.put(
        f"/api/v1/books/editions/{ed1_id}",
        json={"publisher": "NXB ĐHQG TP.HCM", "publish_year": today.year - 1, "price": 85000},
    )
    assert upd_ok.status_code == 200
    assert upd_ok.json()["publisher"] == "NXB ĐHQG TP.HCM"
    assert upd_ok.json()["price"] == 85000

    dup_ed = await client.put(
        f"/api/v1/books/editions/{ed1_id}",
        json={"publisher": "nxb trẻ", "publish_year": today.year, "price": 90000},
    )
    assert dup_ed.status_code == 409

    bad_gap = await client.put(
        f"/api/v1/books/editions/{ed1_id}",
        json={"publisher": "NXB ĐHQG TP.HCM", "publish_year": today.year - 20, "price": 85000},
    )
    assert bad_gap.status_code == 400

    # YC5-only user can read /books/editions but gets 403 on PUT /books/editions/{id}.
    await _create_and_login_custom_user(
        client,
        db_session,
        username="yc5_editions_only",
        group_name="Chỉ tra cứu tồn ấn bản",
        function_ids=[FunctionId.SEARCH_BOOKS],
    )
    assert (await client.get("/api/v1/books/editions")).status_code == 200
    assert (
        await client.put(
            f"/api/v1/books/editions/{ed1_id}",
            json={"publisher": "NXB Mới", "publish_year": today.year, "price": 85000},
        )
    ).status_code == 403

    # Admin: test receipt metadata update (NXB/year/price) & guarded book edition deletion.
    await _login_admin(client)
    fresh_receipt = (
        await client.post(
            "/api/v1/book-receipts",
            json={
                "receipt_date": today.isoformat(),
                "items": [
                    {
                        "book_title_id": title_id,
                        "publisher": "NXB Cũ",
                        "publish_year": today.year - 1,
                        "price": 50000,
                        "quantity": 2,
                    }
                ],
            },
        )
    ).json()
    fresh_rid = fresh_receipt["receipt_id"]
    fresh_eid = fresh_receipt["items"][0]["edition_id"]

    # Update publisher, publish_year, price, and quantity directly via PUT /book-receipts/{id}.
    upd_receipt = await client.put(
        f"/api/v1/book-receipts/{fresh_rid}",
        json={
            "receipt_date": today.isoformat(),
            "items": [
                {
                    "edition_id": fresh_eid,
                    "quantity": 3,
                    "publisher": "NXB Mới Sửa",
                    "publish_year": today.year,
                    "price": 65000,
                }
            ],
        },
    )
    assert upd_receipt.status_code == 200
    upd_item = upd_receipt.json()["items"][0]
    assert upd_item["publisher"] == "NXB Mới Sửa"
    assert upd_item["publish_year"] == today.year
    assert upd_item["price"] == 65000
    assert upd_item["quantity"] == 3

    # Used edition `ed1_id` (has borrowed & retired copies) -> DELETE blocked (409).
    del_used = await client.delete(f"/api/v1/books/editions/{ed1_id}")
    assert del_used.status_code == 409
    assert del_used.json()["code"] == "BOOK_EDITION_DELETE_RESTRICTED"

    # Untouched edition `fresh_eid` -> DELETE succeeds and cleans up empty receipt `fresh_rid`.
    del_fresh = await client.delete(f"/api/v1/books/editions/{fresh_eid}")
    assert del_fresh.status_code == 200
    assert (await client.get(f"/api/v1/book-receipts/{fresh_rid}")).status_code == 404

    # Auto-merge test: fixing a typo edition on a new receipt to match existing `ed1_id`
    # ("NXB ĐHQG TP.HCM", today.year - 1, 85000) moves its copies into `ed1_id` and cleans orphan.
    typo_receipt = (
        await client.post(
            "/api/v1/book-receipts",
            json={
                "receipt_date": today.isoformat(),
                "items": [
                    {
                        "book_title_id": title_id,
                        "publisher": "NXB ĐHQG Sai Chinh Ta",
                        "publish_year": today.year - 1,
                        "price": 85000,
                        "quantity": 2,
                    }
                ],
            },
        )
    ).json()
    typo_rid = typo_receipt["receipt_id"]
    typo_eid = typo_receipt["items"][0]["edition_id"]
    typo_copy_ids = typo_receipt["items"][0]["copy_ids"]
    assert typo_eid != ed1_id

    merged_res = await client.put(
        f"/api/v1/book-receipts/{typo_rid}",
        json={
            "receipt_date": today.isoformat(),
            "items": [
                {
                    "edition_id": typo_eid,
                    "quantity": 2,
                    "publisher": "nxb đhqg tp.hcm",
                    "publish_year": today.year - 1,
                    "price": 85000,
                }
            ],
        },
    )
    assert merged_res.status_code == 200
    merged_item = merged_res.json()["items"][0]
    assert merged_item["edition_id"] == ed1_id
    assert merged_item["publisher"] == "NXB ĐHQG TP.HCM"
    assert sorted(merged_item["copy_ids"]) == sorted(typo_copy_ids)

    # Orphan typo edition was deleted and ed1_id now owns 3 + 2 = 5 copies!
    inv_after_merge = (
        await client.get("/api/v1/books/editions", params={"edition_id": typo_eid})
    ).json()["items"]
    assert inv_after_merge == []
    ed1_after_merge = (
        await client.get("/api/v1/books/editions", params={"edition_id": ed1_id})
    ).json()["items"][0]
    assert ed1_after_merge["total_copies"] == 5

    # Auto-split test: `ed1_id` is now shared by Receipt #1 (3 copies) and `typo_rid` (2 copies).
    # Editing `typo_rid`'s publish_year from `today.year - 1` -> `today.year` MUST create a brand
    # new edition for `typo_rid` (2 copies) while keeping `ed1_id` (3 copies, old year) untouched!
    split_res = await client.put(
        f"/api/v1/book-receipts/{typo_rid}",
        json={
            "receipt_date": today.isoformat(),
            "items": [
                {
                    "edition_id": ed1_id,
                    "quantity": 2,
                    "publisher": "NXB ĐHQG TP.HCM",
                    "publish_year": today.year,
                    "price": 85000,
                }
            ],
        },
    )
    assert split_res.status_code == 200
    split_item = split_res.json()["items"][0]
    split_new_eid = split_item["edition_id"]
    assert split_new_eid != ed1_id
    assert split_item["publish_year"] == today.year
    assert sorted(split_item["copy_ids"]) == sorted(typo_copy_ids)

    ed1_after_split = (
        await client.get("/api/v1/books/editions", params={"edition_id": ed1_id})
    ).json()["items"][0]
    assert ed1_after_split["publish_year"] == today.year - 1
    assert ed1_after_split["total_copies"] == 3

    new_ed_after_split = (
        await client.get("/api/v1/books/editions", params={"edition_id": split_new_eid})
    ).json()["items"][0]
    assert new_ed_after_split["publish_year"] == today.year
    assert new_ed_after_split["total_copies"] == 2

    # RBAC check: YC4-only user (`RECEIVE_BOOKS`) can read `/api/v1/books/editions` for MH12
    # edition & publisher autocomplete, while a user with neither YC4 nor YC5 gets 403.
    await _create_and_login_custom_user(
        client,
        db_session,
        username="yc4_intake_suggestions",
        group_name="Chỉ nhập sách YC4",
        function_ids=[FunctionId.RECEIVE_BOOKS],
    )
    yc4_editions = await client.get("/api/v1/books/editions")
    assert yc4_editions.status_code == 200
    assert yc4_editions.json()["total_editions"] >= 2

    await _create_and_login_custom_user(
        client,
        db_session,
        username="no_book_editions_perm",
        group_name="Không có quyền sách",
        function_ids=[FunctionId.MANAGE_READERS],
    )
    denied_editions = await client.get("/api/v1/books/editions")
    assert denied_editions.status_code == 403
