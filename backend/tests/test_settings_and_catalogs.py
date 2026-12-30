"""Unit & integration tests for YC11: Parameters (MH19) and Master Catalogs (MH20–MH28)."""

from datetime import date
from decimal import Decimal

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.constants import MAX_DAILY_FINE_RATE, Messages, ParamKey
from app.core.errors import AppError
from app.models import (
    Author,
    BookTitle,
    BookTitleAuthor,
    Genre,
    Reader,
    ReaderType,
)
from app.services.settings_service import (
    parse_compensation_rate,
    parse_strict_integer,
    validate_merged_settings,
)
from tests.helpers import (
    create_and_login_librarian as _create_and_login_librarian,
)
from tests.helpers import (
    login_admin as _login_admin,
)

# --- Pure Unit Tests for Settings Validation ---


def test_parse_strict_integer_and_compensation_rate_boundaries() -> None:
    """Verify strict parsing rejects booleans, floats with fractions, >2 decimals, and overflow."""
    assert parse_strict_integer(18, error_message="err") == 18
    assert parse_strict_integer(" 55 ", error_message="err") == 55
    assert parse_strict_integer(Decimal("1000.00"), error_message="err") == 1000

    for bad_int in (True, False, None, 18.5, "18.5", "abc", "", float("inf")):
        with pytest.raises(AppError):
            parse_strict_integer(bad_int, error_message="err")

    assert parse_compensation_rate(0) == Decimal("0.00")
    assert parse_compensation_rate(1) == Decimal("1.00")
    assert parse_compensation_rate(1.25) == Decimal("1.25")
    assert parse_compensation_rate("999.99") == Decimal("999.99")

    for bad_rate in (True, None, -0.01, 1000, "1.234", 1.234, "abc", float("nan")):
        with pytest.raises(AppError):
            parse_compensation_rate(bad_rate)


def test_validate_merged_settings_edge_cases() -> None:
    """Verify Table 2.16 & Table 5.38 parameter constraints."""
    base = {
        ParamKey.MIN_AGE: Decimal("0"),
        ParamKey.MAX_AGE: Decimal("1"),
        ParamKey.CARD_VALIDITY_MONTHS: Decimal("1"),
        ParamKey.MAX_PUBLISH_YEAR_GAP: Decimal("0"),
        ParamKey.MAX_BORROW_BOOKS: Decimal("1"),
        ParamKey.MAX_BORROW_DAYS: Decimal("1"),
        ParamKey.DAILY_FINE_RATE: Decimal(MAX_DAILY_FINE_RATE),
        ParamKey.COMPENSATION_RATE: Decimal("999.99"),
    }
    validate_merged_settings(base)

    # TuoiToiThieu >= TuoiToiDa fails.
    bad_age = dict(base, **{ParamKey.MIN_AGE: Decimal("1"), ParamKey.MAX_AGE: Decimal("1")})
    with pytest.raises(AppError) as exc_info:
        validate_merged_settings(bad_age)
    assert exc_info.value.status_code == 400

    # Daily fine above NUMERIC(12,2) integer max (9,999,999,999) fails.
    bad_fine = dict(base, **{ParamKey.DAILY_FINE_RATE: Decimal(MAX_DAILY_FINE_RATE + 1)})
    with pytest.raises(AppError) as exc_info:
        validate_merged_settings(bad_fine)
    assert exc_info.value.status_code == 400


# --- Integration Tests: MH19 Regulation Parameters ---


async def test_settings_get_and_put_permissions_validation_and_no_change(
    client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    """Any logged-in user can GET /settings; only YC11 can PUT with full bounds & no-change."""
    assert (await client.get("/api/v1/settings")).status_code == 401

    await _create_and_login_librarian(client, db_session)
    lib_get = await client.get("/api/v1/settings")
    assert lib_get.status_code == 200
    assert lib_get.json() == {
        "TuoiToiThieu": 18,
        "TuoiToiDa": 55,
        "ThoiHanThe": 6,
        "KhoangCachNamXuatBanToiDa": 8,
        "SoSachMuonToiDa": 5,
        "SoNgayMuonToiDa": 4,
        "MucPhatMoiNgay": 1000,
        "TiLeBoiThuong": 1.0,
        "ApDungPhatTraTre": True,
        "ApDungBoiThuong": True,
    }
    lib_put = await client.put("/api/v1/settings", json={"ThoiHanThe": 12})
    assert lib_put.status_code == 403

    await _login_admin(client)

    # Identical values -> changed=False, "Không có thay đổi".
    same_res = await client.put(
        "/api/v1/settings",
        json={"TuoiToiThieu": 18, "TiLeBoiThuong": 1.0},
    )
    assert same_res.status_code == 200
    assert same_res.json()["changed"] is False
    assert same_res.json()["message"] == Messages.SETTINGS_NO_CHANGE

    # Unknown parameter key rejected (no insert/delete on THAMSO).
    extra_res = await client.put("/api/v1/settings", json={"UnknownKey": 1})
    assert extra_res.status_code == 422

    # Cross-field check on partial update: TuoiToiThieu=55 >= current DB TuoiToiDa=55 -> 400.
    bad_age_res = await client.put("/api/v1/settings", json={"TuoiToiThieu": 55})
    assert bad_age_res.status_code == 400
    assert bad_age_res.json()["message"] == Messages.SETTINGS_MIN_AGE_INVALID

    # Invalid zero card months / >2 decimals compensation -> 400.
    assert (await client.put("/api/v1/settings", json={"ThoiHanThe": 0})).status_code == 400
    assert (await client.put("/api/v1/settings", json={"TiLeBoiThuong": 1.234})).status_code == 400
    assert (await client.put("/api/v1/settings", json={"TuoiToiThieu": None})).status_code == 400

    # Valid partial update persists atomically and returns updated snapshot.
    ok_res = await client.put(
        "/api/v1/settings",
        json={
            "TuoiToiThieu": 16,
            "TuoiToiDa": 60,
            "MucPhatMoiNgay": 2000,
            "TiLeBoiThuong": 1.25,
        },
    )
    assert ok_res.status_code == 200
    body = ok_res.json()
    assert body["changed"] is True
    assert body["message"] == Messages.SETTINGS_UPDATE_SUCCESS
    assert body["settings"]["TuoiToiThieu"] == 16
    assert body["settings"]["TuoiToiDa"] == 60
    assert body["settings"]["MucPhatMoiNgay"] == 2000
    assert body["settings"]["TiLeBoiThuong"] == 1.25
    assert body["settings"]["ThoiHanThe"] == 6


# --- Integration Tests: MH20–MH28 Master Catalogs ---


async def test_reader_types_crud_and_on_delete_restrict(
    client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    """Verify Reader Types CRUD, case-insensitive uniqueness, and ON DELETE RESTRICT on DOCGIA."""
    await _create_and_login_librarian(client, db_session)
    assert (await client.get("/api/v1/catalogs/reader-types")).status_code == 200
    assert (
        await client.post("/api/v1/catalogs/reader-types", json={"name": "Z"})
    ).status_code == 403

    await _login_admin(client)

    # Case-insensitive duplicate against seeded "X".
    dup = await client.post("/api/v1/catalogs/reader-types", json={"name": "  x  "})
    assert dup.status_code == 409
    assert dup.json()["message"] == Messages.READER_TYPE_DUPLICATE

    # Empty / >50 chars -> 400.
    assert (
        await client.post("/api/v1/catalogs/reader-types", json={"name": "   "})
    ).status_code == 400
    assert (
        await client.post("/api/v1/catalogs/reader-types", json={"name": "A" * 51})
    ).status_code == 400

    # Create + Detail + Rename.
    created = await client.post("/api/v1/catalogs/reader-types", json={"name": "  Sinh viên  "})
    assert created.status_code == 201
    rt_id = created.json()["id"]
    assert created.json()["name"] == "Sinh viên"

    detail = await client.get(f"/api/v1/catalogs/reader-types/{rt_id}")
    assert detail.status_code == 200
    assert detail.json() == {"id": rt_id, "name": "Sinh viên", "reference_count": 0}

    renamed = await client.put(
        f"/api/v1/catalogs/reader-types/{rt_id}",
        json={"name": "Sinh viên đại học"},
    )
    assert renamed.status_code == 200
    assert renamed.json()["name"] == "Sinh viên đại học"

    # Reference from DOCGIA blocks hard delete with 409 + reference_count.
    db_session.add(
        Reader(
            full_name="Nguyễn Văn An",
            reader_type_id=rt_id,
            birth_date=date(2000, 1, 1),
            address="123 Lê Lợi",
            email="an@example.com",
            card_created_date=date(2026, 1, 1),
            card_expiry_date=date(2026, 7, 1),
            total_debt=Decimal("0"),
        )
    )
    await db_session.commit()

    detail_used = await client.get(f"/api/v1/catalogs/reader-types/{rt_id}")
    assert detail_used.json()["reference_count"] == 1

    blocked = await client.delete(f"/api/v1/catalogs/reader-types/{rt_id}")
    assert blocked.status_code == 409
    assert blocked.json()["message"] == Messages.READER_TYPE_DELETE_RESTRICTED
    assert blocked.json()["details"]["reference_count"] == 1

    # Unreferenced reader type deletes cleanly.
    temp = await client.post("/api/v1/catalogs/reader-types", json={"name": "Tạm"})
    temp_id = temp.json()["id"]
    deleted = await client.delete(f"/api/v1/catalogs/reader-types/{temp_id}")
    assert deleted.status_code == 200
    assert deleted.json()["message"] == Messages.READER_TYPE_DELETE_SUCCESS
    assert (await client.get(f"/api/v1/catalogs/reader-types/{temp_id}")).status_code == 404


async def test_genres_and_authors_crud_search_and_restrict(
    client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    """Verify Genres (MH23–MH25) and Authors (MH26–MH28) CRUD, search, and ON DELETE RESTRICT."""
    await _login_admin(client)

    # Genres: create, duplicate, restrict via DAUSACH, delete unreferenced.
    g_res = await client.post("/api/v1/catalogs/genres", json={"name": "Khoa học"})
    assert g_res.status_code == 201
    genre_id = g_res.json()["id"]

    assert (
        await client.post("/api/v1/catalogs/genres", json={"name": "khoa học"})
    ).status_code == 409

    # Authors: initial 100 seeded + substring search + create + restrict via CTTACGIA.
    all_authors = await client.get("/api/v1/catalogs/authors")
    assert all_authors.status_code == 200
    assert len(all_authors.json()["items"]) == 100

    search_res = await client.get("/api/v1/catalogs/authors", params={"q": "nhật ánh"})
    assert search_res.status_code == 200
    assert any(item["name"] == "Nguyễn Nhật Ánh" for item in search_res.json()["items"])

    a_res = await client.post("/api/v1/catalogs/authors", json={"name": "Tác giả kiểm thử"})
    assert a_res.status_code == 201
    author_id = a_res.json()["id"]

    # Link genre and author to a BookTitle so both are protected by ON DELETE RESTRICT.
    title = BookTitle(title="Lập trình nâng cao", genre_id=genre_id)
    db_session.add(title)
    await db_session.flush()
    db_session.add(BookTitleAuthor(book_title_id=title.id, author_id=author_id))
    await db_session.commit()

    g_del = await client.delete(f"/api/v1/catalogs/genres/{genre_id}")
    assert g_del.status_code == 409
    assert g_del.json()["message"] == Messages.GENRE_DELETE_RESTRICTED
    assert g_del.json()["details"]["reference_count"] == 1

    a_del = await client.delete(f"/api/v1/catalogs/authors/{author_id}")
    assert a_del.status_code == 409
    assert a_del.json()["message"] == Messages.AUTHOR_DELETE_RESTRICTED
    assert a_del.json()["details"]["reference_count"] == 1

    # Unreferenced genre & author delete cleanly.
    g2 = await client.post("/api/v1/catalogs/genres", json={"name": "Thể loại xóa"})
    assert (await client.delete(f"/api/v1/catalogs/genres/{g2.json()['id']}")).status_code == 200

    a2 = await client.post("/api/v1/catalogs/authors", json={"name": "Tác giả xóa"})
    a2_id = a2.json()["id"]
    assert (
        await client.put(f"/api/v1/catalogs/authors/{a2_id}", json={"name": "Tác giả đổi tên"})
    ).status_code == 200
    assert (await client.delete(f"/api/v1/catalogs/authors/{a2_id}")).status_code == 200

    # Ensure seeded Genre & Author models remain clean.
    assert await db_session.get(Genre, genre_id) is not None
    assert await db_session.get(Author, author_id) is not None
    assert await db_session.get(ReaderType, 1) is not None


async def test_policy_toggles_and_damage_levels_end_to_end_on_return(
    client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    """Verify fine/compensation toggles, damage tier CRUD, and BM9 historical snapshot."""
    from datetime import timedelta

    from app.core.constants import BookCopyStatus, ReturnCondition
    from app.core.timezone import get_today
    from app.models import BookCopy

    # Librarian can read damage levels (including default retires_book) but gets 403 on write.
    await _create_and_login_librarian(client, db_session)
    lib_list = await client.get("/api/v1/settings/damage-levels")
    assert lib_list.status_code == 200
    assert [item["damage_rate"] for item in lib_list.json()["items"]] == [25, 50, 75, 100]
    assert [item["retires_book"] for item in lib_list.json()["items"]] == [
        False,
        False,
        True,
        True,
    ]
    assert (
        await client.post(
            "/api/v1/settings/damage-levels",
            json={"damage_rate": 30, "compensation_rate": 0.4, "description": "Rách nhẹ"},
        )
    ).status_code == 403

    await _login_admin(client)

    # Create a custom non-retiring damage tier (30% -> 45% comp, book stays AVAILABLE).
    create_lvl = await client.post(
        "/api/v1/settings/damage-levels",
        json={
            "damage_rate": 30,
            "compensation_rate": 0.45,
            "retires_book": False,
            "description": "Rách mép trang",
        },
    )
    assert create_lvl.status_code == 201
    custom_level_id = create_lvl.json()["id"]
    assert create_lvl.json()["damage_rate"] == 30
    assert create_lvl.json()["compensation_rate"] == 0.45
    assert create_lvl.json()["retires_book"] is False

    dup_lvl = await client.post(
        "/api/v1/settings/damage-levels",
        json={"damage_rate": 30, "compensation_rate": 0.5, "description": "Trùng"},
    )
    assert dup_lvl.status_code == 409

    # Update custom tier description (keeping retires_book=False).
    upd_lvl = await client.put(
        f"/api/v1/settings/damage-levels/{custom_level_id}",
        json={
            "damage_rate": 30,
            "compensation_rate": 0.45,
            "retires_book": False,
            "description": "Hư nhẹ 30%",
        },
    )
    assert upd_lvl.status_code == 200
    assert upd_lvl.json()["description"] == "Hư nhẹ 30%"
    assert upd_lvl.json()["retires_book"] is False

    # Seed reader + 2 copies (price = 100.000) and borrow 10 days ago (6 days overdue today).
    today = get_today()
    reader = (
        await client.post(
            "/api/v1/readers",
            json={
                "full_name": "Nguyễn Thị Bồi Thường",
                "reader_type_id": 1,
                "birth_date": (today - timedelta(days=24 * 365)).isoformat(),
                "address": "TP.HCM",
                "email": "damage_tier_test@example.com",
                "card_created_date": (today - timedelta(days=20)).isoformat(),
            },
        )
    ).json()
    title = (
        await client.post(
            "/api/v1/book-titles",
            json={"title": "Kiểm Thử Phần Mềm", "genre_id": 1, "author_ids": [1]},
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
                        "publisher": "NXB Khoa Học",
                        "publish_year": today.year,
                        "price": 100000,
                        "quantity": 2,
                    }
                ],
            },
        )
    ).json()
    c1, c2 = receipt["items"][0]["copy_ids"]

    borrow_res = await client.post(
        "/api/v1/borrows",
        json={
            "reader_id": reader["id"],
            "borrow_date": (today - timedelta(days=10)).isoformat(),
            "copy_ids": [c1, c2],
        },
    )
    assert borrow_res.status_code == 201

    # Turn OFF late fine while keeping compensation ON.
    toggle_off_late = await client.put(
        "/api/v1/settings",
        json={"ApDungPhatTraTre": False},
    )
    assert toggle_off_late.status_code == 200
    assert toggle_off_late.json()["settings"]["ApDungPhatTraTre"] is False
    assert toggle_off_late.json()["settings"]["MucPhatMoiNgay"] == 1000

    # Return c1 as DAMAGED at custom 30% tier: late_fine=0 (toggled off), comp=45.000 (45% of 100k).
    ret1 = await client.post(
        "/api/v1/returns",
        json={
            "reader_id": reader["id"],
            "return_date": today.isoformat(),
            "items": [
                {
                    "copy_id": c1,
                    "return_condition": ReturnCondition.DAMAGED.value,
                    "damage_rate": 30,
                }
            ],
        },
    )
    assert ret1.status_code == 201
    r1_data = ret1.json()
    assert r1_data["applied_fine_rate"] == 0
    assert r1_data["items"][0]["late_fine"] == 0
    assert r1_data["items"][0]["applied_damage_rate"] == 30
    assert r1_data["items"][0]["compensation_amount"] == 45000
    loss_id_1 = r1_data["items"][0]["loss_record_id"]
    assert loss_id_1 is not None
    # Because custom 30% tier has `retires_book=False`, copy c1 returns to `"Có thể mượn"`.
    db_c1 = await db_session.get(BookCopy, c1)
    assert db_c1 is not None and db_c1.status == BookCopyStatus.AVAILABLE.value

    # Deleting the 30% damage tier does NOT alter historical BM9 snapshot.
    assert (
        await client.delete(f"/api/v1/settings/damage-levels/{custom_level_id}")
    ).status_code == 200
    bm9_1 = (await client.get(f"/api/v1/loss-records/{loss_id_1}")).json()
    assert bm9_1["applied_damage_rate"] == 30
    assert bm9_1["applied_comp_rate"] == 0.45
    assert bm9_1["compensation_amount"] == 45000

    # Turn OFF compensation too and return c2 as LOST -> both late fine and compensation = 0!
    assert (
        await client.put("/api/v1/settings", json={"ApDungBoiThuong": False})
    ).status_code == 200
    ret2 = await client.post(
        "/api/v1/returns",
        json={
            "reader_id": reader["id"],
            "return_date": today.isoformat(),
            "items": [{"copy_id": c2, "return_condition": ReturnCondition.LOST.value}],
        },
    )
    assert ret2.status_code == 201
    assert ret2.json()["items"][0]["late_fine"] == 0
    assert ret2.json()["items"][0]["compensation_amount"] == 0
    assert ret2.json()["new_total_debt"] == 45000
    # LOST copy always transitions to `"Ngừng lưu hành"`.
    db_c2 = await db_session.get(BookCopy, c2)
    assert db_c2 is not None and db_c2.status == BookCopyStatus.RETIRED.value


async def test_unhandled_500_includes_cors_headers_for_allowed_origin() -> None:
    """Verify 500 responses include CORS headers so browsers do not mask them as network errors."""
    from httpx import ASGITransport

    from app.core.config import get_settings
    from app.main import create_app

    test_app = create_app()

    @test_app.get("/_test_unhandled_500")
    async def _boom() -> None:
        raise RuntimeError("simulated database failure")

    allowed_origin = get_settings().cors_origin_list[0]
    transport = ASGITransport(app=test_app, raise_app_exceptions=False)
    async with AsyncClient(transport=transport, base_url="http://testserver") as raw_client:
        allowed_res = await raw_client.get(
            "/_test_unhandled_500",
            headers={"Origin": allowed_origin},
        )
        assert allowed_res.status_code == 500
        assert allowed_res.json()["code"] == "INTERNAL_SERVER_ERROR"
        assert allowed_res.headers.get("access-control-allow-origin") == allowed_origin
        assert allowed_res.headers.get("access-control-allow-credentials") == "true"
        assert "Origin" in (allowed_res.headers.get("vary") or "")

        disallowed_res = await raw_client.get(
            "/_test_unhandled_500",
            headers={"Origin": "https://evil.example.com"},
        )
        assert disallowed_res.status_code == 500
        assert disallowed_res.headers.get("access-control-allow-origin") is None
