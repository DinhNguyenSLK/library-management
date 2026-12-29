"""Unit, API integration, RBAC, and Excel Unicode export tests for Phase 6 (YC10, MH17–MH18)."""

from datetime import date, datetime, timedelta
from decimal import Decimal
from io import BytesIO

from httpx import AsyncClient
from openpyxl import load_workbook
from sqlalchemy import delete
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.constants import (
    XLSX_MEDIA_TYPE,
    FunctionId,
    Messages,
    ReturnCondition,
)
from app.core.timezone import get_today
from app.models import (
    Genre,
    UserAccount,
)
from app.services.reports_service import (
    calculate_genre_ratio_decimal,
    calculate_overdue_days,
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

# --- 1. Unit Tests: Formulas (2.12) & (2.13) ---


def test_formula_2_12_genre_ratio_rounding() -> None:
    """Verify Formula (2.12) including zero totals and exact `ROUND_HALF_UP` ties."""
    assert calculate_genre_ratio_decimal(0, 0) == Decimal("0.00")
    assert calculate_genre_ratio_decimal(0, 10) == Decimal("0.00")
    assert calculate_genre_ratio_decimal(5, 5) == Decimal("100.00")
    assert calculate_genre_ratio_decimal(1, 3) == Decimal("33.33")
    assert calculate_genre_ratio_decimal(2, 3) == Decimal("66.67")
    assert calculate_genre_ratio_decimal(3, 7) == Decimal("42.86")
    # Exact half-cent ties: 0.005%, 0.015%, 0.025% must ALL round UP (`ROUND_HALF_UP`).
    assert calculate_genre_ratio_decimal(1, 20_000) == Decimal("0.01")
    assert calculate_genre_ratio_decimal(3, 20_000) == Decimal("0.02")
    assert calculate_genre_ratio_decimal(5, 20_000) == Decimal("0.03")


def test_formula_2_13_overdue_days() -> None:
    """Verify Formula (2.13): `SoNgayTraTre = NgayBaoCao - HanTra`."""
    due = date(2026, 5, 10)
    assert calculate_overdue_days(date(2026, 5, 9), due) == -1
    assert calculate_overdue_days(date(2026, 5, 10), due) == 0
    assert calculate_overdue_days(date(2026, 5, 11), due) == 1
    assert calculate_overdue_days(date(2026, 5, 17), due) == 7


# --- 2. API Integration Tests: BM10.1 (Borrows by Genre Monthly Report, MH17) ---


async def test_bm10_1_zero_borrows_lists_all_genres_with_zero_ratio(
    client: AsyncClient,
) -> None:
    """Zero-borrow month still lists every genre with `0` borrows and `0.0` ratio."""
    await _login_admin(client)
    res = await client.get("/api/v1/reports/borrows-by-genre", params={"month": 1, "year": 2020})
    assert res.status_code == 200
    body = res.json()
    assert body["month"] == 1
    assert body["year"] == 2020
    assert body["total_borrows"] == 0
    assert [item["genre_name"] for item in body["items"]] == ["A", "B", "C"]
    assert all(item["borrow_count"] == 0 and item["ratio"] == 0.0 for item in body["items"])


async def test_bm10_1_monthly_aggregation_reborrows_retired_and_boundaries(
    client: AsyncClient,
) -> None:
    """Verify BM10.1 counts per copy turn, includes 0-borrow & retired books, isolates months."""
    await _login_admin(client)

    # Create a custom genre with Vietnamese Unicode characters to test dynamic catalog + 0 turns.
    custom_genre_res = await client.post(
        "/api/v1/catalogs/genres",
        json={"name": "Khoa học – Kỹ thuật"},
    )
    assert custom_genre_res.status_code == 201
    custom_genre_id = custom_genre_res.json()["id"]

    # Pick a clean historical month guaranteed `<= today` across any local clock.
    today = get_today()
    first_of_this_month = today.replace(day=1)
    prev_month_last = first_of_this_month - timedelta(days=1)
    prev_month_first = prev_month_last.replace(day=1)
    two_months_ago_day = prev_month_first - timedelta(days=1)
    setup_date = prev_month_first - timedelta(days=45)

    reader = await _seed_reader(client, full_name="Lê Thị Thống Kê", card_created_date=setup_date)
    copies_a = await _seed_book_copies(
        client, title="Nhập Môn CNPM", genre_id=1, receipt_date=setup_date, quantity=3
    )
    copies_b = await _seed_book_copies(
        client, title="Cấu Trúc Dữ Liệu", genre_id=2, receipt_date=setup_date, quantity=2
    )

    # 1) Borrow in the month BEFORE `prev_month` (must NOT leak into `prev_month`!).
    outside_borrow = await client.post(
        "/api/v1/borrows",
        json={
            "reader_id": reader["id"],
            "borrow_date": two_months_ago_day.isoformat(),
            "copy_ids": [copies_b[1]],
        },
    )
    assert outside_borrow.status_code == 201, outside_borrow.text
    outside_return = await client.post(
        "/api/v1/returns",
        json={
            "reader_id": reader["id"],
            "return_date": two_months_ago_day.isoformat(),
            "items": [{"copy_id": copies_b[1], "return_condition": ReturnCondition.NORMAL.value}],
        },
    )
    assert outside_return.status_code == 201

    # 2) Borrow 2 copies of Genre A + 1 copy of Genre B on first day of `prev_month` (3 turns).
    borrow_1 = await client.post(
        "/api/v1/borrows",
        json={
            "reader_id": reader["id"],
            "borrow_date": prev_month_first.isoformat(),
            "copy_ids": [copies_a[0], copies_a[1], copies_b[0]],
        },
    )
    assert borrow_1.status_code == 201, borrow_1.text

    # Return `copies_a[0]` normally (to borrow again) and `copies_a[1]` as LOST
    # (`"Ngừng lưu hành"`).
    ret_1 = await client.post(
        "/api/v1/returns",
        json={
            "reader_id": reader["id"],
            "return_date": (prev_month_first + timedelta(days=2)).isoformat(),
            "items": [
                {"copy_id": copies_a[0], "return_condition": ReturnCondition.NORMAL.value},
                {"copy_id": copies_a[1], "return_condition": ReturnCondition.LOST.value},
                {"copy_id": copies_b[0], "return_condition": ReturnCondition.NORMAL.value},
            ],
        },
    )
    assert ret_1.status_code == 201

    # 3) Re-borrow `copies_a[0]` on last day of `prev_month` (boundary day; 4th turn total).
    borrow_2 = await client.post(
        "/api/v1/borrows",
        json={
            "reader_id": reader["id"],
            "borrow_date": prev_month_last.isoformat(),
            "copy_ids": [copies_a[0]],
        },
    )
    assert borrow_2.status_code == 201, borrow_2.text

    # Query `prev_month`: Genre A = 3 (75.0%), Genre B = 1 (25.0%), Genre C = 0, Custom = 0.
    report_res = await client.get(
        "/api/v1/reports/borrows-by-genre",
        params={"month": prev_month_first.month, "year": prev_month_first.year},
    )
    assert report_res.status_code == 200
    data = report_res.json()
    assert data["month"] == prev_month_first.month
    assert data["year"] == prev_month_first.year
    assert data["total_borrows"] == 4

    by_id = {item["genre_id"]: item for item in data["items"]}
    assert by_id[1]["borrow_count"] == 3
    assert by_id[1]["ratio"] == 75.0
    assert by_id[2]["borrow_count"] == 1
    assert by_id[2]["ratio"] == 25.0
    assert by_id[3]["borrow_count"] == 0
    assert by_id[3]["ratio"] == 0.0
    assert by_id[custom_genre_id]["genre_name"] == "Khoa học – Kỹ thuật"
    assert by_id[custom_genre_id]["borrow_count"] == 0
    assert by_id[custom_genre_id]["ratio"] == 0.0

    # Query `two_months_ago_day` month: only the 1 Genre B borrow should appear.
    earlier_res = await client.get(
        "/api/v1/reports/borrows-by-genre",
        params={"month": two_months_ago_day.month, "year": two_months_ago_day.year},
    )
    assert earlier_res.status_code == 200
    earlier = earlier_res.json()
    assert earlier["total_borrows"] == 1
    earlier_by_id = {item["genre_id"]: item for item in earlier["items"]}
    assert earlier_by_id[2]["borrow_count"] == 1
    assert earlier_by_id[2]["ratio"] == 100.0


async def test_bm10_1_empty_genre_catalog_returns_empty_list(
    client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    """When `THELOAI` has no rows, BM10.1 returns `items: []` and `total_borrows: 0`."""
    await _login_admin(client)
    await db_session.execute(delete(Genre))
    await db_session.commit()

    res = await client.get("/api/v1/reports/borrows-by-genre", params={"month": 6, "year": 2026})
    assert res.status_code == 200
    assert res.json() == {
        "period_type": "month",
        "month": 6,
        "start_month": 6,
        "end_month": 6,
        "year": 2026,
        "period_label": "Tháng 06 / 2026",
        "total_borrows": 0,
        "items": [],
    }


async def test_bm10_1_invalid_query_params_rejected(client: AsyncClient) -> None:
    """Out-of-range month/year return 400 with Vietnamese messages; non-integers stay 422."""
    await _login_admin(client)
    for endpoint in (
        "/api/v1/reports/borrows-by-genre",
        "/api/v1/reports/borrows-by-genre/export",
    ):
        for params, expected_msg in (
            ({"month": 0, "year": 2026}, Messages.REPORT_MONTH_INVALID),
            ({"month": 13, "year": 2026}, Messages.REPORT_MONTH_INVALID),
            ({"month": 5, "year": 1899}, Messages.REPORT_YEAR_INVALID),
            ({"month": 5, "year": 2101}, Messages.REPORT_YEAR_INVALID),
        ):
            res = await client.get(endpoint, params=params)
            assert res.status_code == 400, res.text
            assert res.json()["code"] == "INVALID_REPORT_PERIOD"
            assert res.json()["message"] == expected_msg

        bad_type_res = await client.get(endpoint, params={"month": "abc", "year": 2026})
        assert bad_type_res.status_code == 422
        assert bad_type_res.json()["code"] == "VALIDATION_ERROR"


# --- 3. API Integration Tests: BM10.2 (Daily Overdue Books Report, MH18) ---


async def test_bm10_2_overdue_filtering_historical_return_loss_and_evolution(
    client: AsyncClient,
) -> None:
    """Verify BM10.2 exact date boundaries, historical snapshots, lost-book closure & QĐ11."""
    await _login_admin(client)
    today = get_today()
    setup_date = today - timedelta(days=40)

    reader = await _seed_reader(client, full_name="Phạm Quá Hạn", card_created_date=setup_date)
    copies_open = await _seed_book_copies(
        client, title="Giải Tích Ứng Dụng – Tiếng Việt", genre_id=1, receipt_date=setup_date
    )
    copies_returned = await _seed_book_copies(
        client, title="Cơ Sở Dữ Liệu Quan Hệ", genre_id=2, receipt_date=setup_date
    )
    copies_lost = await _seed_book_copies(
        client, title="Kiến Trúc Máy Tính", genre_id=3, receipt_date=setup_date
    )

    # Default SoNgayMuonToiDa = 4 days.
    # Borrow on `today - 12` -> `due_date = today - 8`.
    borrow_date = today - timedelta(days=12)
    due_date = borrow_date + timedelta(days=4)  # today - 8

    borrow_res = await client.post(
        "/api/v1/borrows",
        json={
            "reader_id": reader["id"],
            "borrow_date": borrow_date.isoformat(),
            "copy_ids": [copies_open[0], copies_returned[0], copies_lost[0]],
        },
    )
    assert borrow_res.status_code == 201, borrow_res.text
    assert borrow_res.json()["due_date"] == due_date.isoformat()

    # Return `copies_returned[0]` normally and `copies_lost[0]` as LOST on `today - 4`
    # (4 days late).
    return_date = today - timedelta(days=4)
    ret_res = await client.post(
        "/api/v1/returns",
        json={
            "reader_id": reader["id"],
            "return_date": return_date.isoformat(),
            "items": [
                {"copy_id": copies_returned[0], "return_condition": ReturnCondition.NORMAL.value},
                {"copy_id": copies_lost[0], "return_condition": ReturnCondition.LOST.value},
            ],
        },
    )
    assert ret_res.status_code == 201, ret_res.text

    # Evolution rule (Section 4.1.10.b): change `SoNgayMuonToiDa` to 10 AFTER the borrow;
    # historical BM10.2 MUST still use stored `PHIEUMUON.HanTra` (`due_date = today - 8`).
    settings_res = await client.put("/api/v1/settings", json={"SoNgayMuonToiDa": 10})
    assert settings_res.status_code == 200

    # A) Report on exact `due_date` (`SoNgayTraTre = 0`): MUST be empty!
    on_due = await client.get(
        "/api/v1/reports/overdue-books",
        params={"report_date": due_date.isoformat()},
    )
    assert on_due.status_code == 200
    assert on_due.json()["total_overdue"] == 0
    assert on_due.json()["items"] == []

    # B) Historical report on `return_date - 1` (`today - 5`, which is 3 days past `due_date`):
    # ALL 3 copies were unreturned as of `today - 5` (`NgayTra > NgayBaoCao` or `NULL`).
    historical_day = return_date - timedelta(days=1)
    hist_res = await client.get(
        "/api/v1/reports/overdue-books",
        params={"report_date": historical_day.isoformat()},
    )
    assert hist_res.status_code == 200
    hist_body = hist_res.json()
    assert hist_body["report_date"] == historical_day.isoformat()
    assert hist_body["total_overdue"] == 3
    assert {item["copy_id"] for item in hist_body["items"]} == {
        copies_open[0],
        copies_returned[0],
        copies_lost[0],
    }
    assert all(item["overdue_days"] == 3 for item in hist_body["items"])

    # C) Report ON `return_date` (`today - 4`, 4 days past `due_date`):
    # Both returned copy and lost/damaged copy closed on `return_date` MUST NOT appear!
    # Only `copies_open[0]` remains overdue.
    on_return_res = await client.get(
        "/api/v1/reports/overdue-books",
        params={"report_date": return_date.isoformat()},
    )
    assert on_return_res.status_code == 200
    on_return = on_return_res.json()
    assert on_return["total_overdue"] == 1
    assert on_return["items"][0]["copy_id"] == copies_open[0]
    assert on_return["items"][0]["title"] == "Giải Tích Ứng Dụng – Tiếng Việt"
    assert on_return["items"][0]["borrow_date"] == borrow_date.isoformat()
    assert on_return["items"][0]["due_date"] == due_date.isoformat()
    assert on_return["items"][0]["overdue_days"] == 4

    # D) Future `report_date` (`today + 5`) is allowed (Table 5.36 has no `<= today` limit).
    future_date = today + timedelta(days=5)
    future_res = await client.get(
        "/api/v1/reports/overdue-books",
        params={"report_date": future_date.isoformat()},
    )
    assert future_res.status_code == 200
    future_body = future_res.json()
    assert future_body["total_overdue"] == 1
    assert future_body["items"][0]["overdue_days"] == (future_date - due_date).days


async def test_bm10_2_invalid_date_rejected(client: AsyncClient) -> None:
    """Invalid ISO calendar date query parameter returns HTTP 422."""
    await _login_admin(client)
    res = await client.get("/api/v1/reports/overdue-books", params={"report_date": "2026-02-30"})
    assert res.status_code == 422


# --- 4. Excel (.xlsx) Unicode Export Tests (BM10.1 & BM10.2) ---


async def test_bm10_1_excel_export_unicode_and_formats(client: AsyncClient) -> None:
    """Export BM10.1 as `.xlsx` and verify Unicode strings, headers, number formats & total."""
    await _login_admin(client)

    genre_res = await client.post("/api/v1/catalogs/genres", json={"name": "Văn học Việt Nam"})
    assert genre_res.status_code == 201
    vn_genre_id = genre_res.json()["id"]

    today = get_today()
    setup_date = today - timedelta(days=20)
    borrow_date = today - timedelta(days=5)

    reader = await _seed_reader(client, full_name="Đỗ Văn Xuất Excel", card_created_date=setup_date)
    copies_vn = await _seed_book_copies(
        client, title="Truyện Kiều", genre_id=vn_genre_id, receipt_date=setup_date, quantity=2
    )
    copies_a = await _seed_book_copies(
        client, title="Toán Rời Rạc", genre_id=1, receipt_date=setup_date, quantity=1
    )

    borrow_res = await client.post(
        "/api/v1/borrows",
        json={
            "reader_id": reader["id"],
            "borrow_date": borrow_date.isoformat(),
            "copy_ids": [copies_vn[0], copies_vn[1], copies_a[0]],
        },
    )
    assert borrow_res.status_code == 201

    export_res = await client.get(
        "/api/v1/reports/borrows-by-genre/export",
        params={"month": borrow_date.month, "year": borrow_date.year},
    )
    assert export_res.status_code == 200
    assert export_res.headers["content-type"].startswith(XLSX_MEDIA_TYPE)
    expected_name = (
        f"BM10_1_MuonSachTheoTheLoai_{borrow_date.month:02d}_{borrow_date.year:04d}.xlsx"
    )
    assert f'filename="{expected_name}"' in export_res.headers["content-disposition"]
    assert f"filename*=UTF-8''{expected_name}" in export_res.headers["content-disposition"]

    wb = load_workbook(BytesIO(export_res.content))
    ws = wb.active
    assert ws.title == Messages.REPORT_BM10_1_SHEET_NAME
    assert ws["A1"].value == Messages.REPORT_LIBRARY_HEADER
    assert "BM10.1" in str(ws["A2"].value)
    assert ws["A3"].value == f"Tháng {borrow_date.month:02d} / {borrow_date.year:04d}"

    # Verify table header row
    assert [ws.cell(row=5, column=c).value for c in range(1, 5)] == [
        "STT",
        "Tên Thể Loại",
        "Số Lượt Mượn",
        "Tỉ Lệ",
    ]

    # 4 genres: A (1 -> 33.33%), B (0 -> 0.00%), C (0 -> 0.00%), "Văn học Việt Nam" (2 -> 66.67%).
    rows_by_name = {
        ws.cell(row=r, column=2).value: (
            ws.cell(row=r, column=3).value,
            ws.cell(row=r, column=4).value,
            ws.cell(row=r, column=3).number_format,
            ws.cell(row=r, column=4).number_format,
        )
        for r in range(6, 10)
    }
    assert rows_by_name["A"] == (1, 0.3333, "#,##0", "0.00%")
    assert rows_by_name["B"] == (0, 0.0, "#,##0", "0.00%")
    assert rows_by_name["C"] == (0, 0.0, "#,##0", "0.00%")
    assert rows_by_name["Văn học Việt Nam"] == (2, 0.6667, "#,##0", "0.00%")

    # Footer row (row 10) + sticky/print headers & Forest Emerald palette
    assert ws["A10"].value == Messages.REPORT_TOTAL_BORROWS_LABEL
    assert ws["C10"].value == 3
    assert ws["C10"].number_format == "#,##0"
    assert ws["D10"].value == 1.0
    assert ws["D10"].number_format == "0.00%"
    assert ws.freeze_panes == "A6"
    assert ws.print_title_rows == "$1:$5"
    assert str(ws["A5"].fill.start_color.rgb).endswith("2D7A62")


async def test_bm10_2_excel_export_unicode_dates_and_empty_case(client: AsyncClient) -> None:
    """Export BM10.2 as `.xlsx` both with overdue rows and empty state."""
    await _login_admin(client)
    today = get_today()
    setup_date = today - timedelta(days=30)
    borrow_date = today - timedelta(days=10)
    # Default SoNgayMuonToiDa = 4 -> due_date = today - 6 -> overdue at today = 6 days.

    reader = await _seed_reader(client, full_name="Trần Trả Trễ", card_created_date=setup_date)
    copies = await _seed_book_copies(
        client, title="Lập Trình Hướng Đối Tượng", genre_id=1, receipt_date=setup_date, quantity=1
    )
    borrow_res = await client.post(
        "/api/v1/borrows",
        json={
            "reader_id": reader["id"],
            "borrow_date": borrow_date.isoformat(),
            "copy_ids": [copies[0]],
        },
    )
    assert borrow_res.status_code == 201

    # 1) Non-empty export on `today`
    export_res = await client.get(
        "/api/v1/reports/overdue-books/export",
        params={"report_date": today.isoformat()},
    )
    assert export_res.status_code == 200
    assert export_res.headers["content-type"].startswith(XLSX_MEDIA_TYPE)
    expected_name = f"BM10_2_SachTraTre_{today.strftime('%d_%m_%Y')}.xlsx"
    assert f'filename="{expected_name}"' in export_res.headers["content-disposition"]
    assert f"filename*=UTF-8''{expected_name}" in export_res.headers["content-disposition"]

    wb = load_workbook(BytesIO(export_res.content))
    ws = wb.active
    assert ws.title == Messages.REPORT_BM10_2_SHEET_NAME
    assert ws["A3"].value == f"Ngày: {today.strftime('%d/%m/%Y')}"
    assert [ws.cell(row=5, column=c).value for c in range(1, 5)] == [
        "STT",
        "Tên Sách",
        "Ngày Mượn",
        "Số Ngày Trả Trễ",
    ]
    assert ws["A6"].value == 1
    assert ws["B6"].value == "Lập Trình Hướng Đối Tượng"
    cell_date = ws["C6"].value
    assert isinstance(cell_date, datetime)
    assert cell_date.date() == borrow_date
    assert ws["C6"].number_format == "dd/mm/yyyy"
    assert ws["D6"].value == 6
    assert ws["D6"].number_format == "#,##0"
    assert ws["A7"].value == Messages.REPORT_TOTAL_OVERDUE_LABEL
    assert ws["D7"].value == 1

    # 2) Empty export on `borrow_date` (no overdue books yet)
    empty_res = await client.get(
        "/api/v1/reports/overdue-books/export",
        params={"report_date": borrow_date.isoformat()},
    )
    assert empty_res.status_code == 200
    empty_wb = load_workbook(BytesIO(empty_res.content))
    empty_ws = empty_wb.active
    assert empty_ws["A6"].value == Messages.REPORT_NO_OVERDUE_BOOKS


# --- 5. RBAC & Live-DB Auth Tests (YC10, 401 & 403) ---


async def test_reports_auth_and_rbac_enforcement(
    client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    """Verify `401` unauthenticated, `403` without YC10, `200` with YC10, `401` deleted user."""
    endpoints = [
        ("/api/v1/reports/borrows-by-genre", {"month": 5, "year": 2026}),
        ("/api/v1/reports/borrows-by-genre/details", {"month": 5, "year": 2026}),
        ("/api/v1/reports/borrows-by-genre/export", {"month": 5, "year": 2026}),
        ("/api/v1/reports/overdue-books", {"report_date": "2026-05-20"}),
        ("/api/v1/reports/overdue-books/export", {"report_date": "2026-05-20"}),
    ]

    # 1) Unauthenticated -> 401
    for path, params in endpoints:
        res = await client.get(path, params=params)
        assert res.status_code == 401

    # 2) Authenticated user WITHOUT YC10 (only YC5) -> 403
    await _create_and_login_custom_user(
        client,
        db_session,
        username="no_report_staff",
        group_name="Nhóm không báo cáo",
        function_ids=[FunctionId.SEARCH_BOOKS],
    )
    for path, params in endpoints:
        res = await client.get(path, params=params)
        assert res.status_code == 403
        assert res.json()["message"] == Messages.FORBIDDEN

    # 3) Authenticated user WITH ONLY YC10 -> 200 across all 4 endpoints
    await _create_and_login_custom_user(
        client,
        db_session,
        username="report_only_staff",
        group_name="Nhóm báo cáo",
        function_ids=[FunctionId.GENERATE_REPORTS],
    )
    for path, params in endpoints:
        res = await client.get(path, params=params)
        assert res.status_code == 200

    # 4) Delete account live from PostgreSQL -> next request MUST immediately return 401
    await db_session.execute(delete(UserAccount).where(UserAccount.username == "report_only_staff"))
    await db_session.commit()

    res_after_delete = await client.get(
        "/api/v1/reports/borrows-by-genre", params={"month": 5, "year": 2026}
    )
    assert res_after_delete.status_code == 401


async def test_reports_drilldown_and_rbac_reader_masking(
    client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    """Verify BM10.1 drill-down counts match 1:1 and RBAC masks reader identity for YC10-only."""
    await _login_admin(client)

    today = get_today()
    setup_date = today - timedelta(days=20)
    borrow_date = today - timedelta(days=10)

    reader = await _seed_reader(
        client, full_name="Nguyễn Bảo Mật Báo Cáo", card_created_date=setup_date
    )
    copies_a = await _seed_book_copies(
        client, title="Sách Thể Loại A DrillDown", genre_id=1, receipt_date=setup_date, quantity=2
    )
    copies_b = await _seed_book_copies(
        client, title="Sách Thể Loại B DrillDown", genre_id=2, receipt_date=setup_date, quantity=1
    )

    borrow_res = await client.post(
        "/api/v1/borrows",
        json={
            "reader_id": reader["id"],
            "borrow_date": borrow_date.isoformat(),
            "copy_ids": [copies_a[0], copies_a[1], copies_b[0]],
        },
    )
    assert borrow_res.status_code == 201
    slip_id = borrow_res.json()["borrow_slip_id"]

    # 1) Admin (has YC10 + YC3/YC6/YC7) sees full drill-down + reader identity
    all_res = await client.get(
        "/api/v1/reports/borrows-by-genre/details",
        params={"month": borrow_date.month, "year": borrow_date.year},
    )
    assert all_res.status_code == 200
    all_body = all_res.json()
    assert all_body["total"] == 3
    assert len(all_body["items"]) == 3
    assert all(item["borrow_slip_id"] == slip_id for item in all_body["items"])
    assert all(item["reader_id"] == reader["id"] for item in all_body["items"])
    assert all(item["reader_name"] == "Nguyễn Bảo Mật Báo Cáo" for item in all_body["items"])

    genre_a_res = await client.get(
        "/api/v1/reports/borrows-by-genre/details",
        params={"month": borrow_date.month, "year": borrow_date.year, "genre_id": 1},
    )
    assert genre_a_res.status_code == 200
    assert genre_a_res.json()["total"] == 2
    assert genre_a_res.json()["genre_id"] == 1

    overdue_admin = await client.get(
        "/api/v1/reports/overdue-books",
        params={"report_date": today.isoformat()},
    )
    assert overdue_admin.status_code == 200
    assert overdue_admin.json()["total_overdue"] == 3
    assert all(
        item["reader_id"] == reader["id"]
        and item["reader_name"] == "Nguyễn Bảo Mật Báo Cáo"
        and item["borrow_slip_id"] == slip_id
        for item in overdue_admin.json()["items"]
    )

    # 2) YC10-only user gets drill-down and overdue lists, with reader identity masked (None)
    await _create_and_login_custom_user(
        client,
        db_session,
        username="report_masked_staff",
        group_name="Nhóm chỉ xem báo cáo",
        function_ids=[FunctionId.GENERATE_REPORTS],
    )
    masked_drill = await client.get(
        "/api/v1/reports/borrows-by-genre/details",
        params={"month": borrow_date.month, "year": borrow_date.year, "genre_id": 1},
    )
    assert masked_drill.status_code == 200
    assert masked_drill.json()["total"] == 2
    assert all(
        item["reader_id"] is None and item["reader_name"] is None
        for item in masked_drill.json()["items"]
    )

    masked_overdue = await client.get(
        "/api/v1/reports/overdue-books",
        params={"report_date": today.isoformat()},
    )
    assert masked_overdue.status_code == 200
    assert masked_overdue.json()["total_overdue"] == 3
    assert all(
        item["reader_id"] is None and item["reader_name"] is None
        for item in masked_overdue.json()["items"]
    )


async def test_multi_period_genre_and_overdue_reports(client: AsyncClient) -> None:
    """Verify BM10.1 range/year modes and BM10.2 monthly/yearly overdue summaries + Excel."""
    await _login_admin(client)
    today = get_today()
    setup_date = today - timedelta(days=25)
    borrow_date = today - timedelta(days=15)
    return_date = today - timedelta(days=2)  # Returned late (15 - 2 = 13 > 4 days)

    reader = await _seed_reader(
        client, full_name="Trần Báo Cáo Đa Kỳ", card_created_date=setup_date
    )
    copies_a = await _seed_book_copies(
        client, title="Sách Đa Kỳ Trả Trễ", genre_id=1, receipt_date=setup_date, quantity=2
    )

    borrow_res = await client.post(
        "/api/v1/borrows",
        json={
            "reader_id": reader["id"],
            "borrow_date": borrow_date.isoformat(),
            "copy_ids": [copies_a[0], copies_a[1]],
        },
    )
    assert borrow_res.status_code == 201

    # Return copy 0 late, leave copy 1 still overdue!
    ret_res = await client.post(
        "/api/v1/returns",
        json={
            "reader_id": reader["id"],
            "return_date": return_date.isoformat(),
            "items": [{"copy_id": copies_a[0], "return_condition": "Bình thường"}],
        },
    )
    assert ret_res.status_code == 201

    # 1) BM10.1 yearly & month-range modes
    year_res = await client.get(
        "/api/v1/reports/borrows-by-genre",
        params={"period_type": "year", "year": borrow_date.year},
    )
    assert year_res.status_code == 200
    assert year_res.json()["period_type"] == "year"
    assert year_res.json()["period_label"] == f"Năm {borrow_date.year:04d}"
    assert year_res.json()["total_borrows"] == 2

    range_res = await client.get(
        "/api/v1/reports/borrows-by-genre",
        params={
            "period_type": "range",
            "start_month": 1,
            "end_month": 12,
            "year": borrow_date.year,
        },
    )
    assert range_res.status_code == 200
    assert range_res.json()["total_borrows"] == 2

    # 2) BM10.2 monthly summary includes BOTH returned-late copy 0 AND still-overdue copy 1
    monthly_overdue = await client.get(
        "/api/v1/reports/overdue-books",
        params={"period_type": "month", "month": today.month, "year": today.year},
    )
    assert monthly_overdue.status_code == 200
    body = monthly_overdue.json()
    assert body["period_type"] == "month"
    assert body["total_overdue"] == 2
    assert body["returned_late_count"] == 1
    assert body["still_overdue_count"] == 1
    assert body["total_late_fine"] > 0

    # 3) BM10.2 yearly Excel export returns 6-column workbook
    xlsx_res = await client.get(
        "/api/v1/reports/overdue-books/export",
        params={"period_type": "year", "year": today.year},
    )
    assert xlsx_res.status_code == 200
    wb = load_workbook(BytesIO(xlsx_res.content))
    ws = wb.active
    assert ws.cell(row=5, column=4).value == "Trạng Thái / Ngày Trả"
    assert ws.cell(row=5, column=6).value == "Tiền Phạt (đồng)"
