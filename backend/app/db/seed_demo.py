"""Reusable CLI demo data seeder for the Library Management System ("Quản lý thư viện").

Populates a realistic, 100% business-rule-compliant dataset across all 21 PostgreSQL tables
by invoking the authoritative domain services (`seed_database`, `catalogs_service`,
`admin_service`, `readers_service`, `books_service`, `circulation_service`).

Usage (from `backend/`):
    python -m app.db.seed_demo           # Seed demo data if database has no readers/titles
    python -m app.db.seed_demo --reset   # Truncate all 21 tables and re-seed fresh demo data
"""

import argparse
import asyncio
from dataclasses import dataclass
from datetime import date, timedelta

from dateutil.relativedelta import relativedelta
from sqlalchemy import func, select, text, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.constants import FunctionId, ReturnCondition, SystemGroupName
from app.core.timezone import get_today
from app.db.seed import seed_database
from app.db.session import AsyncSessionLocal, engine
from app.models import (
    Author,
    BookCopy,
    BookEdition,
    BookReceiptSlip,
    BookTitle,
    BorrowDetail,
    BorrowSlip,
    CardRenewalSlip,
    FineReceipt,
    Genre,
    LossDamageRecord,
    Reader,
    ReaderType,
    ReturnSlip,
    UserAccount,
    UserGroup,
)
from app.schemas.admin import AccountCreateRequest
from app.schemas.books import (
    BookReceiptCreateRequest,
    BookReceiptItemRequest,
    BookTitleCreateRequest,
)
from app.schemas.circulation import (
    BorrowCreateRequest,
    FineCreateRequest,
    FineVoidRequest,
    ReturnCreateRequest,
    ReturnItemRequest,
)
from app.schemas.readers import ReaderCreateRequest, RenewalCreateRequest
from app.services import (
    admin_service,
    books_service,
    catalogs_service,
    circulation_service,
    dashboard_service,
    readers_service,
)
from app.services.auth_service import CurrentUser
from app.services.catalogs_service import GENRE_SPEC, READER_TYPE_SPEC

ALL_21_TABLES: tuple[str, ...] = (
    "loaidocgia",
    "docgia",
    "phieugiahan",
    "theloai",
    "tacgia",
    "dausach",
    "cttacgia",
    "phieunhap",
    "sach",
    "ctphieunhap",
    "cuonsach",
    "phieumuon",
    "ctmuon",
    "phieutra",
    "phieuthu",
    "phieuxuly",
    "muchuhong",
    "thamso",
    "nhomnguoidung",
    "chucnang",
    "phanquyen",
    "taikhoan",
)

DEMO_STAFF_PASSWORD = "demo12345"


@dataclass(frozen=True, slots=True)
class _ReaderSeedSpec:
    key: str
    full_name: str
    reader_type_name: str
    age_years: int
    birth_month: int
    birth_day: int
    address: str
    email: str
    created_days_ago: int


@dataclass(frozen=True, slots=True)
class _BookTitleSeedSpec:
    key: str
    title: str
    genre_name: str
    author_names: tuple[str, ...]


async def _reset_all_tables(session: AsyncSession) -> None:
    """Truncate all 21 tables, restart identity sequences at 1, and run base `seed_database`."""
    tables_sql = ", ".join(ALL_21_TABLES)
    await session.execute(text(f"TRUNCATE TABLE {tables_sql} RESTART IDENTITY CASCADE"))
    await session.commit()
    await seed_database(session)


async def _seed_catalogs(
    session: AsyncSession,
) -> tuple[dict[str, int], dict[str, int], dict[str, int]]:
    """Keep default `X, Y` & `A, B, C` catalogs and add realistic YC11 master catalog items."""
    extra_reader_types = (
        "Sinh viên",
        "Giảng viên",
        "Cán bộ nghiên cứu",  # Intentionally unreferenced (0 readers) for MH22 delete demo
    )
    for rt_name in extra_reader_types:
        exists = await session.scalar(
            select(ReaderType.id).where(func.lower(ReaderType.name) == rt_name.lower())
        )
        if exists is None:
            await catalogs_service.create_catalog_item(session, READER_TYPE_SPEC, rt_name)

    extra_genres = (
        "Công nghệ thông tin",
        "Văn học Việt Nam",
        "Khoa học & Kinh tế",
        "Kỹ năng & Tư duy",
        "Tài liệu tham khảo",  # Intentionally unreferenced (0 titles) for MH25 & BM10.1 0% demo
    )
    for g_name in extra_genres:
        exists = await session.scalar(
            select(Genre.id).where(func.lower(Genre.name) == g_name.lower())
        )
        if exists is None:
            await catalogs_service.create_catalog_item(session, GENRE_SPEC, g_name)

    reader_types = {
        row.name: row.id
        for row in (await session.scalars(select(ReaderType).order_by(ReaderType.id.asc()))).all()
    }
    genres = {
        row.name: row.id
        for row in (await session.scalars(select(Genre).order_by(Genre.id.asc()))).all()
    }
    authors = {
        row.name: row.id
        for row in (await session.scalars(select(Author).order_by(Author.id.asc()))).all()
    }
    return reader_types, genres, authors


async def _seed_rbac_and_accounts(session: AsyncSession) -> None:
    """Create custom RBAC groups and demo staff accounts covering every permission scenario."""
    admin_group = await session.scalar(
        select(UserGroup).where(UserGroup.name == SystemGroupName.ADMIN.value)
    )
    librarian_group = await session.scalar(
        select(UserGroup).where(UserGroup.name == SystemGroupName.LIBRARIAN.value)
    )
    assert admin_group is not None and librarian_group is not None

    acting_admin = CurrentUser(
        username="admin",
        full_name="Quản trị viên hệ thống",
        group_id=admin_group.id,
        group_name=admin_group.name,
        permissions=tuple(fn.value for fn in FunctionId),
    )

    custom_groups_spec: tuple[tuple[str, list[int]], ...] = (
        # Counter circulation staff without YC9 (cannot mark Lost/Damaged or retire stock copies)
        (
            "Quầy lưu thông",
            [
                FunctionId.MANAGE_READERS.value,
                FunctionId.SEARCH_BOOKS.value,
                FunctionId.BORROW_BOOKS.value,
                FunctionId.RETURN_BOOKS.value,
                FunctionId.COLLECT_FINES.value,
            ],
        ),
        # Warehouse & reporting staff without YC3/YC6/YC7 (field-level borrower masking demo)
        (
            "Chuyên viên kho & báo cáo",
            [
                FunctionId.RECEIVE_BOOKS.value,
                FunctionId.SEARCH_BOOKS.value,
                FunctionId.HANDLE_LOST_DAMAGED.value,
                FunctionId.GENERATE_REPORTS.value,
            ],
        ),
        # 0-permission trainee group (demonstrates MH02 0-permission dashboard isolation)
        ("Nhân sự thực tập", []),
        # Empty group with 0 assigned accounts (demonstrates MH36 hard-delete group with CASCADE)
        (
            "Nhóm thử nghiệm trống",
            [FunctionId.SEARCH_BOOKS.value, FunctionId.GENERATE_REPORTS.value],
        ),
    )

    group_ids_by_name: dict[str, int] = {
        admin_group.name: admin_group.id,
        librarian_group.name: librarian_group.id,
    }

    for group_name, perm_ids in custom_groups_spec:
        created_group = await admin_service.create_group(session, group_name)
        group_ids_by_name[group_name] = created_group.id
        if perm_ids:
            await admin_service.update_group_permissions(
                session,
                created_group.id,
                perm_ids,
                acting_admin,
            )

    accounts_spec: tuple[tuple[str, str, str], ...] = (
        ("quanly_quan", "Trần Minh Quân", SystemGroupName.ADMIN.value),
        ("thuthu_lan", "Nguyễn Thị Phương Lan", SystemGroupName.LIBRARIAN.value),
        ("thuthu_hung", "Lê Quốc Hưng", SystemGroupName.LIBRARIAN.value),
        ("quay_thao", "Phạm Thu Thảo", "Quầy lưu thông"),
        ("kho_nam", "Đặng Hoàng Nam", "Chuyên viên kho & báo cáo"),
        ("thuctap_vy", "Võ Khánh Vy", "Nhân sự thực tập"),
    )

    for username, full_name, group_name in accounts_spec:
        await admin_service.create_account(
            session,
            AccountCreateRequest(
                username=username,
                full_name=full_name,
                group_id=group_ids_by_name[group_name],
                password=DEMO_STAFF_PASSWORD,
            ),
        )


async def _seed_readers_and_renewals(
    session: AsyncSession,
    reader_types: dict[str, int],
    today: date,
) -> tuple[dict[str, int], dict[str, date], dict[str, list[date]]]:
    """Create 28 readers spanning valid, expiring, expired, age-boundary, duplicate, and 0-tx."""

    def days_ago(n: int) -> date:
        return today - timedelta(days=n)

    def birth_date_for_age(age_years: int, month: int, day: int) -> date:
        return date(today.year - age_years, month, day)

    reader_specs: tuple[_ReaderSeedSpec, ...] = (
        # R01–R04: Expired cards (`NgayHetHan < today`)
        _ReaderSeedSpec(
            "R01",
            "Nguyễn Văn An",
            "X",
            23,
            3,
            15,
            "12 Nguyễn Du, Phường Đông Hòa, TP. Dĩ An, Bình Dương",
            "an.nguyenvan@uit.edu.vn",
            245,
        ),
        _ReaderSeedSpec(
            "R02",
            "Trần Thị Bích Ngọc",
            "Y",
            29,
            7,
            22,
            "45 Võ Văn Ngân, Phường Linh Chiểu, TP. Thủ Đức, TP.HCM",
            "ngoc.tranthi@gmail.com",
            230,
        ),
        _ReaderSeedSpec(
            "R03",
            "Lê Hoàng Minh",
            "Sinh viên",
            21,
            11,
            8,
            "KTX Khu A ĐHQG-HCM, Phường Linh Trung, TP. Thủ Đức, TP.HCM",
            "22520881@gm.uit.edu.vn",
            215,
        ),
        _ReaderSeedSpec(
            "R04",
            "Phạm Quốc Bảo",
            "Giảng viên",
            38,
            4,
            12,
            "108 Điện Biên Phủ, Quận Bình Thạnh, TP.HCM",
            "baopq@uit.edu.vn",
            198,
        ),
        # R05–R09: Previously renewed cards (`PHIEUGIAHAN` history, currently valid)
        # R05 created 390 days ago to hold 2 renewal slips (expired-then-renewed + early stacked).
        _ReaderSeedSpec(
            "R05",
            "Hoàng Thị Mai Anh",
            "X",
            25,
            5,
            19,
            "72 Hoàng Diệu 2, Phường Linh Chiểu, TP. Thủ Đức, TP.HCM",
            "maianh.hoang@gmail.com",
            390,
        ),
        _ReaderSeedSpec(
            "R06",
            "Vũ Đức Thắng",
            "Y",
            32,
            9,
            3,
            "19 Lê Văn Việt, Phường Hiệp Phú, TP. Thủ Đức, TP.HCM",
            "thang.vuduc@gmail.com",
            250,
        ),
        _ReaderSeedSpec(
            "R07",
            "Đặng Minh Tuấn",
            "Sinh viên",
            22,
            1,
            25,
            "KTX Khu B ĐHQG-HCM, Phường Đông Hòa, TP. Dĩ An, Bình Dương",
            "22521540@gm.uit.edu.vn",
            220,
        ),
        _ReaderSeedSpec(
            "R08",
            "Bùi Thanh Hà",
            "Giảng viên",
            41,
            8,
            14,
            "215 Nguyễn Gia Trí, Quận Bình Thạnh, TP.HCM",
            "habt@uit.edu.vn",
            240,
        ),
        _ReaderSeedSpec(
            "R09",
            "Đỗ Quang Huy",
            "Sinh viên",
            20,
            12,
            5,
            "34 Tô Vĩnh Diện, Phường Linh Chiểu, TP. Thủ Đức, TP.HCM",
            "24520612@gm.uit.edu.vn",
            198,
        ),
        # R10–R12: Valid cards expiring soon (~18–35 days left — MH08 stacked-renewal demo)
        _ReaderSeedSpec(
            "R10",
            "Ngô Phương Thảo",
            "Sinh viên",
            21,
            6,
            18,
            "88 Kha Vạn Cân, Phường Hiệp Bình Chánh, TP. Thủ Đức, TP.HCM",
            "23521490@gm.uit.edu.vn",
            165,
        ),
        _ReaderSeedSpec(
            "R11",
            "Dương Gia Bảo",
            "X",
            26,
            2,
            11,
            "56 Đặng Văn Bi, Phường Bình Thọ, TP. Thủ Đức, TP.HCM",
            "giabao.duong@gmail.com",
            155,
        ),
        _ReaderSeedSpec(
            "R12",
            "Lý Mỹ Linh",
            "Y",
            28,
            10,
            27,
            "142 Phan Đăng Lưu, Quận Phú Nhuận, TP.HCM",
            "mylinh.ly@gmail.com",
            148,
        ),
        # R13–R21: Active valid readers for circulation, overdue, quota, loss/damage, and fines
        _ReaderSeedSpec(
            "R13",
            "Trương Quốc Khánh",
            "Sinh viên",
            22,
            4,
            9,
            "KTX Khu A ĐHQG-HCM, Phường Linh Trung, TP. Thủ Đức, TP.HCM",
            "22520675@gm.uit.edu.vn",
            135,
        ),
        _ReaderSeedSpec(
            "R14",
            "Phan Thị Kim Ngân",
            "X",
            24,
            8,
            21,
            "63 Man Thiện, Phường Tăng Nhơn Phú A, TP. Thủ Đức, TP.HCM",
            "kimngan.phan@gmail.com",
            125,
        ),
        _ReaderSeedSpec(
            "R15",
            "Huỳnh Tấn Phát",
            "Y",
            30,
            1,
            16,
            "290 Lý Thường Kiệt, Quận 10, TP.HCM",
            "tanphat.huynh@gmail.com",
            115,
        ),
        _ReaderSeedSpec(
            "R16",
            "Võ Ngọc Trâm",
            "Sinh viên",
            20,
            9,
            28,
            "KTX Khu B ĐHQG-HCM, Phường Đông Hòa, TP. Dĩ An, Bình Dương",
            "24521803@gm.uit.edu.vn",
            105,
        ),
        _ReaderSeedSpec(
            "R17",
            "Nguyễn Hải Đăng",
            "Giảng viên",
            36,
            3,
            7,
            "15 Hàn Thuyên, Khu phố 6, Phường Linh Trung, TP. Thủ Đức, TP.HCM",
            "dangnh@uit.edu.vn",
            95,
        ),
        _ReaderSeedSpec(
            "R18",
            "Lương Thị Thu Thủy",
            "Sinh viên",
            21,
            7,
            4,
            "91 Quốc lộ 1K, Phường Linh Xuân, TP. Thủ Đức, TP.HCM",
            "23521562@gm.uit.edu.vn",
            85,
        ),
        _ReaderSeedSpec(
            "R19",
            "Cao Minh Nhật",
            "X",
            27,
            11,
            19,
            "174 Nguyễn Văn Đậu, Quận Bình Thạnh, TP.HCM",
            "minhnhat.cao@gmail.com",
            80,
        ),
        _ReaderSeedSpec(
            "R20",
            "Đinh Thị Lan Hương",
            "Y",
            33,
            5,
            24,
            "27 Cách Mạng Tháng Tám, Quận 3, TP.HCM",
            "lanhuong.dinh@gmail.com",
            75,
        ),
        _ReaderSeedSpec(
            "R21",
            "Mai Xuân Trường",
            "Giảng viên",
            44,
            2,
            2,
            "50 Nguyễn Thị Minh Khai, Quận 1, TP.HCM",
            "truongmx@uit.edu.vn",
            65,
        ),
        # R22–R25: Fresh valid readers with 0 transactions (`can_delete == True` for MH07 demo)
        _ReaderSeedSpec(
            "R22",
            "Tạ Minh Khôi",
            "Sinh viên",
            20,
            6,
            12,
            "KTX Khu A ĐHQG-HCM, Phường Linh Trung, TP. Thủ Đức, TP.HCM",
            "24520819@gm.uit.edu.vn",
            25,
        ),
        _ReaderSeedSpec(
            "R23",
            "Châu Bảo Ngọc",
            "X",
            23,
            10,
            8,
            "118 Lê Văn Sỹ, Quận Phú Nhuận, TP.HCM",
            "baongoc.chau@gmail.com",
            18,
        ),
        _ReaderSeedSpec(
            "R24",
            "Hà Tuấn Kiệt",
            "Y",
            31,
            1,
            20,
            "402 Nguyễn Thị Thập, Quận 7, TP.HCM",
            "tuankiet.ha@gmail.com",
            10,
        ),
        _ReaderSeedSpec(
            "R25",
            "Lâm Thanh Trúc",
            "Giảng viên",
            35,
            9,
            15,
            "82 Pasteur, Quận 1, TP.HCM",
            "truclt@uit.edu.vn",
            3,
        ),
    )

    reader_ids: dict[str, int] = {}
    reader_expiries: dict[str, date] = {}
    for spec in reader_specs:
        created_reader = await readers_service.create_reader(
            session,
            ReaderCreateRequest(
                full_name=spec.full_name,
                reader_type_id=reader_types[spec.reader_type_name],
                birth_date=birth_date_for_age(
                    spec.age_years, spec.birth_month, spec.birth_day
                ),
                address=spec.address,
                email=spec.email,
                card_created_date=days_ago(spec.created_days_ago),
            ),
        )
        reader_ids[spec.key] = created_reader.id
        reader_expiries[spec.key] = created_reader.card_expiry_date

    # Special boundary & lookup-disambiguation readers (R26–R28), computed relative to `today`
    # so age constraints hold on every calendar date of any year:
    # - R26: Exact minimum age 18 ("QĐ1" lower boundary), valid card, 0 tx (deletable).
    r26_created = days_ago(14)
    r26_birth = (r26_created - timedelta(days=5)) - relativedelta(years=18)
    # - R27: Age 55 at card creation (valid under "QĐ1") -> aged to 56 today (expired card).
    #   Blocks MH08 renewal under default `TuoiToiDa = 55` ("QĐ2") until raised on MH19!
    r27_created = days_ago(210)
    r27_birth = (today - timedelta(days=30)) - relativedelta(years=56)
    # - R28: Exact duplicate full name `"Nguyễn Văn An"` matching R01 (different birth date,
    #   email, and active status) for MH08/MH13/MH14/MH16 autocomplete disambiguation demo.
    r28_created = days_ago(12)
    r28_birth = birth_date_for_age(25, 8, 10)

    special_readers: tuple[tuple[str, str, str, date, str, str, date], ...] = (
        (
            "R26",
            "Trịnh Ngọc Hân",
            "Sinh viên",
            r26_birth,
            "KTX Khu B ĐHQG-HCM, Phường Đông Hòa, TP. Dĩ An, Bình Dương",
            "26520108@gm.uit.edu.vn",
            r26_created,
        ),
        (
            "R27",
            "Nguyễn Thành Công",
            "Giảng viên",
            r27_birth,
            "245 Lý Tự Trọng, Quận 1, TP.HCM",
            "congnt@uit.edu.vn",
            r27_created,
        ),
        (
            "R28",
            "Nguyễn Văn An",
            "Sinh viên",
            r28_birth,
            "28 Võ Trường Toản, Phường Linh Trung, TP. Thủ Đức, TP.HCM",
            "24520999@gm.uit.edu.vn",
            r28_created,
        ),
    )
    for key, full_name, rt_name, bday, address, email, created_dt in special_readers:
        created_reader = await readers_service.create_reader(
            session,
            ReaderCreateRequest(
                full_name=full_name,
                reader_type_id=reader_types[rt_name],
                birth_date=bday,
                address=address,
                email=email,
                card_created_date=created_dt,
            ),
        )
        reader_ids[key] = created_reader.id
        reader_expiries[key] = created_reader.card_expiry_date

    # Record 6 card renewal slips (`PHIEUGIAHAN`, BM2) anchored cleanly to each reader's expiry
    # so post-expiry vs early stacked renewals remain deterministic on any calendar date:
    # - R05 has 2 renewal slips (1st post-expiry, 2nd early stacked) for multi-renewal history.
    renewal_dates_by_reader: dict[str, list[date]] = {}

    async def _apply_renewal(r_key: str, renewal_date: date, *, is_early: bool) -> date:
        slip = await readers_service.renew_reader_card(
            session,
            reader_ids[r_key],
            RenewalCreateRequest(
                renewal_date=renewal_date,
                confirmed=is_early,
                expected_old_expiry_date=reader_expiries[r_key] if is_early else None,
            ),
        )
        reader_expiries[r_key] = slip.new_expiry_date
        renewal_dates_by_reader.setdefault(r_key, []).append(renewal_date)
        return slip.new_expiry_date

    r05_first_renew = reader_expiries["R05"] + timedelta(days=7)
    r05_second_expiry = await _apply_renewal("R05", r05_first_renew, is_early=False)
    r05_second_renew = min(r05_second_expiry - timedelta(days=10), today - timedelta(days=5))
    await _apply_renewal("R05", r05_second_renew, is_early=True)

    await _apply_renewal("R06", reader_expiries["R06"] + timedelta(days=10), is_early=False)
    r07_second_expiry = await _apply_renewal(
        "R07", reader_expiries["R07"] - timedelta(days=8), is_early=True
    )
    # R07 2nd early stacked renewal: leaves older renewal locked (`is_latest=False`) while
    # this latest renewal has no borrow after `old_expiry_date` (`can_edit/delete=True`).
    r07_second_renew = min(r07_second_expiry - timedelta(days=15), today - timedelta(days=2))
    await _apply_renewal("R07", r07_second_renew, is_early=True)
    await _apply_renewal("R08", reader_expiries["R08"] + timedelta(days=15), is_early=False)
    await _apply_renewal("R09", reader_expiries["R09"] + timedelta(days=5), is_early=False)

    return reader_ids, reader_expiries, renewal_dates_by_reader


async def _seed_books_and_receipts(
    session: AsyncSession,
    genres: dict[str, int],
    authors: dict[str, int],
    today: date,
) -> tuple[dict[str, int], dict[str, list[int]]]:
    """Create 27 book titles (`DAUSACH`), 7 intake receipts (`PHIEUNHAP`), and 109 copies."""

    def days_ago(n: int) -> date:
        return today - timedelta(days=n)

    title_specs: tuple[_BookTitleSeedSpec, ...] = (
        # Genre "A" (default SE104 genre)
        _BookTitleSeedSpec(
            "T01",
            "Ngôn Ngữ Lập Trình C Chuẩn ANSI",
            "A",
            ("Brian W. Kernighan", "Dennis M. Ritchie"),
        ),
        _BookTitleSeedSpec(
            "T02",
            "Hệ Điều Hành Hiện Đại",
            "A",
            ("Andrew S. Tanenbaum",),
        ),
        _BookTitleSeedSpec(
            "T03",
            "Các Hệ Cơ Sở Dữ Liệu",
            "A",
            ("Abraham Silberschatz",),
        ),
        # Genre "B" (default SE104 genre)
        _BookTitleSeedSpec(
            "T04",
            "Dế Mèn Phiêu Lưu Ký",
            "B",
            ("Tô Hoài",),
        ),
        _BookTitleSeedSpec(
            "T05",
            "Chí Phèo Và Tuyển Tập Truyện Ngắn",
            "B",
            ("Nam Cao",),
        ),
        _BookTitleSeedSpec(
            "T06",
            "Hai Đứa Trẻ",
            "B",
            ("Thạch Lam",),
        ),
        # Genre "C" (default SE104 genre — borrowed in past months, 0 borrows in current month)
        _BookTitleSeedSpec(
            "T07",
            "Tắt Đèn",
            "C",
            ("Ngô Tất Tố",),
        ),
        _BookTitleSeedSpec(
            "T08",
            "Đất Rừng Phương Nam",
            "C",
            ("Đoàn Giỏi",),
        ),
        # Genre "Công nghệ thông tin" (with multi-author software engineering classics)
        _BookTitleSeedSpec(
            "T09",
            "Nhập Môn Công Nghệ Phần Mềm",
            "Công nghệ thông tin",
            ("Ian Sommerville", "Roger S. Pressman"),
        ),
        _BookTitleSeedSpec(
            "T10",
            "Mã Sạch Và Kiến Trúc Linh Hoạt",
            "Công nghệ thông tin",
            ("Robert C. Martin",),
        ),
        _BookTitleSeedSpec(
            "T11",
            "Cấu Trúc Dữ Liệu Và Giải Thuật",
            "Công nghệ thông tin",
            ("Thomas H. Cormen", "Donald Knuth"),
        ),
        _BookTitleSeedSpec(
            "T12",
            "Thiết Kế Hệ Thống Hướng Dữ Liệu Chuyên Sâu",
            "Công nghệ thông tin",
            ("Martin Kleppmann",),
        ),
        _BookTitleSeedSpec(
            "T13",
            "Mẫu Thiết Kế Hướng Đối Tượng",
            "Công nghệ thông tin",
            ("Erich Gamma", "Kent Beck"),
        ),
        _BookTitleSeedSpec(
            "T14",
            "Trí Tuệ Nhân Tạo Hiện Đại",
            "Công nghệ thông tin",
            ("Stuart Russell", "Peter Norvig"),
        ),
        # Genre "Văn học Việt Nam"
        _BookTitleSeedSpec(
            "T15",
            "Mắt Biếc",
            "Văn học Việt Nam",
            ("Nguyễn Nhật Ánh",),
        ),
        _BookTitleSeedSpec(
            "T16",
            "Số Đỏ",
            "Văn học Việt Nam",
            ("Vũ Trọng Phụng",),
        ),
        _BookTitleSeedSpec(
            "T17",
            "Nỗi Buồn Chiến Tranh",
            "Văn học Việt Nam",
            ("Bảo Ninh",),
        ),
        _BookTitleSeedSpec(
            "T18",
            "Cánh Đồng Bất Tận",
            "Văn học Việt Nam",
            ("Nguyễn Ngọc Tư",),
        ),
        _BookTitleSeedSpec(
            "T19",
            "Vợ Nhặt",
            "Văn học Việt Nam",
            ("Kim Lân",),
        ),
        # Genre "Khoa học & Kinh tế"
        _BookTitleSeedSpec(
            "T20",
            "Sapiens Lược Sử Loài Người",
            "Khoa học & Kinh tế",
            ("Yuval Noah Harari",),
        ),
        _BookTitleSeedSpec(
            "T21",
            "Tư Duy Nhanh Và Chậm",
            "Khoa học & Kinh tế",
            ("Daniel Kahneman",),
        ),
        _BookTitleSeedSpec(
            "T22",
            "Việt Nam Sử Lược",
            "Khoa học & Kinh tế",
            ("Trần Trọng Kim",),
        ),
        # Genre "Kỹ năng & Tư duy"
        _BookTitleSeedSpec(
            "T23",
            "Thói Quen Nguyên Tử",
            "Kỹ năng & Tư duy",
            ("James Clear",),
        ),
        _BookTitleSeedSpec(
            "T24",
            "Làm Ra Làm Chơi Ra Chơi Và Tự Học",
            "Kỹ năng & Tư duy",
            ("Cal Newport", "Nguyễn Hiến Lê"),
        ),
        # T25–T26: Unreferenced titles (0 editions) to test Edit Genre & Delete Title on MH11
        _BookTitleSeedSpec(
            "T25",
            "Kiến Trúc Phần Mềm Hướng Sự Kiện",
            "Công nghệ thông tin",
            ("Martin Fowler", "Eric Evans"),
        ),
        _BookTitleSeedSpec(
            "T26",
            "Tuyển Tập Thơ Và Kịch Lưu Quang Vũ Xuân Quỳnh",
            "Văn học Việt Nam",
            ("Xuân Quỳnh", "Lưu Quang Vũ"),
        ),
        # T27: 3-author title in unused Receipt 7 (`edition_count > 0`, `has_borrows == False`)
        _BookTitleSeedSpec(
            "T27",
            "Kỹ Thuật Lập Trình Và Thiết Kế Giải Thuật",
            "Công nghệ thông tin",
            ("Donald Knuth", "Robert C. Martin", "Martin Fowler"),
        ),
    )

    title_ids: dict[str, int] = {}
    for spec in title_specs:
        created_title = await books_service.create_book_title(
            session,
            BookTitleCreateRequest(
                title=spec.title,
                genre_id=genres[spec.genre_name],
                author_ids=[authors[name] for name in spec.author_names],
            ),
        )
        title_ids[spec.key] = created_title.id

    # Anchor publish years to `earliest_receipt_year - offset` (`offset <= 4`) so Formula (2.3)
    # (`0 < publish_year <= receipt_date.year` and gap <= 8) holds on every day of any year.
    base_year = days_ago(215).year
    receipt7_year = days_ago(2).year
    copies_by_title: dict[str, list[int]] = {key: [] for key in title_ids}

    receipts_spec: tuple[tuple[int, tuple[tuple[str, str, int, int, int], ...]], ...] = (
        (
            215,
            (
                ("T01", "NXB Khoa Học và Kỹ Thuật", base_year - 3, 125_000, 4),
                ("T02", "NXB Đại Học Quốc Gia TP.HCM", base_year - 2, 180_000, 4),
                ("T03", "NXB Đại Học Quốc Gia TP.HCM", base_year - 4, 195_000, 4),
                ("T04", "NXB Kim Đồng", base_year - 1, 65_000, 4),
                ("T05", "NXB Văn Học", base_year - 2, 78_000, 4),
                ("T06", "NXB Văn Học", base_year - 3, 62_000, 4),
                ("T07", "NXB Văn Học", base_year - 4, 58_000, 4),
                ("T08", "NXB Trẻ", base_year - 2, 85_000, 4),
            ),
        ),
        (
            115,
            (
                ("T09", "NXB Đại Học Quốc Gia TP.HCM", base_year - 1, 165_000, 4),
                ("T10", "NXB Thông Tin và Truyền Thông", base_year - 2, 175_000, 4),
                ("T11", "NXB Khoa Học và Kỹ Thuật", base_year - 3, 240_000, 4),
                ("T12", "NXB Thông Tin và Truyền Thông", base_year - 1, 220_000, 4),
                ("T13", "NXB Khoa Học và Kỹ Thuật", base_year - 4, 190_000, 4),
                ("T14", "NXB Đại Học Quốc Gia Hà Nội", base_year - 1, 260_000, 4),
            ),
        ),
        (
            80,
            (
                ("T15", "NXB Trẻ", base_year - 2, 95_000, 4),
                ("T16", "NXB Văn Học", base_year - 3, 88_000, 4),
                ("T17", "NXB Trẻ", base_year - 1, 110_000, 4),
                ("T18", "NXB Trẻ", base_year - 2, 82_000, 4),
                ("T19", "NXB Văn Học", base_year - 4, 60_000, 4),
            ),
        ),
        (
            45,
            (
                ("T20", "NXB Thế Giới", base_year - 1, 185_000, 4),
                ("T21", "NXB Thế Giới", base_year - 2, 179_000, 4),
                ("T22", "NXB Văn Học", base_year - 3, 135_000, 4),
                ("T23", "NXB Thế Giới", base_year - 1, 145_000, 4),
                ("T24", "NXB Tổng Hợp TP.HCM", base_year - 2, 115_000, 4),
            ),
        ),
        # Receipt 5: Re-imports exact same editions of T09 & T10 (edition reuse!) + new T15 edition
        (
            20,
            (
                ("T09", "NXB Đại Học Quốc Gia TP.HCM", base_year - 1, 165_000, 2),
                ("T10", "NXB Thông Tin và Truyền Thông", base_year - 2, 175_000, 2),
                ("T15", "NXB Trẻ", base_year, 115_000, 2),
            ),
        ),
        # Receipt 6: Recent restock of T23 (1 copy borrowed by R18 -> partially locked edit demo)
        (
            4,
            (
                ("T23", "NXB Thế Giới", base_year - 1, 145_000, 2),
            ),
        ),
        # Receipt 7: Unused receipt (`locked_copies == 0`, `can_delete == True` for MH12 demo).
        # Uses exact 8-year boundary (`receipt7_year - 8`) on T27 for Formula (2.3) ("QĐ4").
        (
            2,
            (
                ("T27", "NXB Khoa Học và Kỹ Thuật", receipt7_year - 8, 210_000, 3),
                ("T06", "NXB Kim Đồng", receipt7_year - 1, 72_000, 2),
            ),
        ),
    )

    for receipt_days_ago, lines in receipts_spec:
        created_receipt = await books_service.create_book_receipt(
            session,
            BookReceiptCreateRequest(
                receipt_date=days_ago(receipt_days_ago),
                items=[
                    BookReceiptItemRequest(
                        book_title_id=title_ids[t_key],
                        publisher=publisher,
                        publish_year=pub_year,
                        price=price,
                        quantity=qty,
                    )
                    for t_key, publisher, pub_year, price, qty in lines
                ],
            ),
        )
        for (t_key, *_rest), item_resp in zip(lines, created_receipt.items, strict=True):
            copies_by_title[t_key].extend(item_resp.copy_ids)

    # Retire 3 damaged warehouse copies directly in stock (MH10, Path B of "QĐ9" — no PHIEUXULY)
    for retire_copy_id in (
        copies_by_title["T01"][3],
        copies_by_title["T07"][3],
        copies_by_title["T16"][3],
    ):
        await books_service.retire_book_copy_in_stock(session, retire_copy_id)

    return title_ids, copies_by_title


async def _create_fine_with_date(
    session: AsyncSession,
    *,
    reader_id: int,
    amount_collected: int,
    collection_date: date,
) -> None:
    """Create a fine receipt via `circulation_service` and align its historical collection date."""
    receipt = await circulation_service.create_fine_receipt(
        session,
        FineCreateRequest(
            reader_id=reader_id,
            amount_collected=amount_collected,
        ),
    )
    if collection_date != receipt.collection_date:
        await session.execute(
            update(FineReceipt)
            .where(FineReceipt.id == receipt.fine_receipt_id)
            .values(collection_date=collection_date)
        )
        await session.commit()


async def _seed_circulation_and_fines(
    session: AsyncSession,
    reader_ids: dict[str, int],
    reader_expiries: dict[str, date],
    renewal_dates_by_reader: dict[str, list[date]],
    copies: dict[str, list[int]],
    today: date,
) -> None:
    """Execute realistic chronological borrow, return, loss/damage, and fine transactions."""

    def days_ago(n: int) -> date:
        return today - timedelta(days=n)

    # -------------------------------------------------------------------------
    # 0. Historical wave ~6.5 months ago (populates Q2 for BM10.1 range/yearly reports)
    # -------------------------------------------------------------------------
    r05_first_renew = renewal_dates_by_reader["R05"][0]
    await circulation_service.create_borrow_slip(
        session,
        BorrowCreateRequest(
            reader_id=reader_ids["R05"],
            borrow_date=r05_first_renew + timedelta(days=2),
            copy_ids=[copies["T01"][0], copies["T04"][0], copies["T07"][0]],
        ),
    )
    await circulation_service.create_return_slip(
        session,
        ReturnCreateRequest(
            reader_id=reader_ids["R05"],
            return_date=r05_first_renew + timedelta(days=5),
            items=[
                ReturnItemRequest(copy_id=copies["T01"][0], return_condition="Bình thường"),
                ReturnItemRequest(copy_id=copies["T04"][0], return_condition="Bình thường"),
                ReturnItemRequest(copy_id=copies["T07"][0], return_condition="Bình thường"),
            ],
        ),
        has_loss_permission=True,
    )

    # -------------------------------------------------------------------------
    # 1. Historical wave ~3–4 months ago (includes Genre "C" for historical BM10.1;
    #    reuses `T01[0]`, `T04[0]`, `T07[0]` on a 2nd borrow cycle)
    # -------------------------------------------------------------------------
    await circulation_service.create_borrow_slip(
        session,
        BorrowCreateRequest(
            reader_id=reader_ids["R01"],
            borrow_date=days_ago(130),
            copy_ids=[copies["T01"][0], copies["T04"][0], copies["T07"][0]],
        ),
    )
    await circulation_service.create_return_slip(
        session,
        ReturnCreateRequest(
            reader_id=reader_ids["R01"],
            return_date=days_ago(127),
            items=[
                ReturnItemRequest(copy_id=copies["T01"][0], return_condition="Bình thường"),
                ReturnItemRequest(copy_id=copies["T04"][0], return_condition="Bình thường"),
                ReturnItemRequest(copy_id=copies["T07"][0], return_condition="Bình thường"),
            ],
        ),
        has_loss_permission=True,
    )

    # R02 (now expired card) returned 2 books 4 days late (4 late days * 2 = 8,000 VND)
    # and paid 4,000 VND partially, leaving 4,000 VND unpaid debt on an expired card!
    await circulation_service.create_borrow_slip(
        session,
        BorrowCreateRequest(
            reader_id=reader_ids["R02"],
            borrow_date=days_ago(105),
            copy_ids=[copies["T02"][0], copies["T08"][0]],
        ),
    )
    await circulation_service.create_return_slip(
        session,
        ReturnCreateRequest(
            reader_id=reader_ids["R02"],
            return_date=days_ago(97),
            items=[
                ReturnItemRequest(copy_id=copies["T02"][0], return_condition="Bình thường"),
                ReturnItemRequest(copy_id=copies["T08"][0], return_condition="Bình thường"),
            ],
        ),
        has_loss_permission=True,
    )
    await _create_fine_with_date(
        session,
        reader_id=reader_ids["R02"],
        amount_collected=4_000,
        collection_date=days_ago(96),
    )

    # -------------------------------------------------------------------------
    # 2. Historical wave ~2 months ago ("C", "Công nghệ thông tin", "Văn học Việt Nam")
    # -------------------------------------------------------------------------
    await circulation_service.create_borrow_slip(
        session,
        BorrowCreateRequest(
            reader_id=reader_ids["R05"],
            borrow_date=days_ago(66),
            copy_ids=[copies["T09"][0], copies["T15"][0], copies["T07"][1]],
        ),
    )
    await circulation_service.create_return_slip(
        session,
        ReturnCreateRequest(
            reader_id=reader_ids["R05"],
            return_date=days_ago(63),
            items=[
                ReturnItemRequest(copy_id=copies["T09"][0], return_condition="Bình thường"),
                ReturnItemRequest(copy_id=copies["T15"][0], return_condition="Bình thường"),
                ReturnItemRequest(copy_id=copies["T07"][1], return_condition="Bình thường"),
            ],
        ),
        has_loss_permission=True,
    )

    # R21 lost copy T05[3] (78,000 VND) on time -> paid full 78,000 VND (`ConLai = 0`, BM9 #1)
    await circulation_service.create_borrow_slip(
        session,
        BorrowCreateRequest(
            reader_id=reader_ids["R21"],
            borrow_date=days_ago(56),
            copy_ids=[copies["T05"][3], copies["T11"][0]],
        ),
    )
    await circulation_service.create_return_slip(
        session,
        ReturnCreateRequest(
            reader_id=reader_ids["R21"],
            return_date=days_ago(53),
            items=[
                ReturnItemRequest(
                    copy_id=copies["T05"][3],
                    return_condition=ReturnCondition.LOST.value,
                ),
                ReturnItemRequest(copy_id=copies["T11"][0], return_condition="Bình thường"),
            ],
        ),
        has_loss_permission=True,
    )
    await _create_fine_with_date(
        session,
        reader_id=reader_ids["R21"],
        amount_collected=78_000,
        collection_date=days_ago(52),
    )

    # -------------------------------------------------------------------------
    # 3. Historical wave ~1 month ago (last month's BM10.1 statistics & prior-debt setup)
    # -------------------------------------------------------------------------
    await circulation_service.create_borrow_slip(
        session,
        BorrowCreateRequest(
            reader_id=reader_ids["R06"],
            borrow_date=days_ago(40),
            copy_ids=[copies["T20"][0], copies["T23"][0], copies["T10"][0]],
        ),
    )
    await circulation_service.create_return_slip(
        session,
        ReturnCreateRequest(
            reader_id=reader_ids["R06"],
            return_date=days_ago(37),
            items=[
                ReturnItemRequest(copy_id=copies["T20"][0], return_condition="Bình thường"),
                ReturnItemRequest(copy_id=copies["T23"][0], return_condition="Bình thường"),
                ReturnItemRequest(copy_id=copies["T10"][0], return_condition="Bình thường"),
            ],
        ),
        has_loss_permission=True,
    )

    # R20 earlier late return (3 late days = 3,000 VND unpaid `TongNoCu`) so her later
    # loss/damage return slip proves `TongNoMoi > TienPhatKyNay` on BM7 & BM9!
    await circulation_service.create_borrow_slip(
        session,
        BorrowCreateRequest(
            reader_id=reader_ids["R20"],
            borrow_date=days_ago(35),
            copy_ids=[copies["T24"][1]],
        ),
    )
    await circulation_service.create_return_slip(
        session,
        ReturnCreateRequest(
            reader_id=reader_ids["R20"],
            return_date=days_ago(28),
            items=[
                ReturnItemRequest(copy_id=copies["T24"][1], return_condition="Bình thường"),
            ],
        ),
        has_loss_permission=True,
    )

    # R08 mildly damaged T19[3] (25% damage -> 30% comp = 18,000 VND, stays `Có thể mượn`!)
    # + 3 late days on 2 books (6,000 VND) = 24,000 VND -> paid in full (`ConLai = 0`, BM9 #2)
    await circulation_service.create_borrow_slip(
        session,
        BorrowCreateRequest(
            reader_id=reader_ids["R08"],
            borrow_date=days_ago(29),
            copy_ids=[copies["T19"][3], copies["T21"][0]],
        ),
    )
    await circulation_service.create_return_slip(
        session,
        ReturnCreateRequest(
            reader_id=reader_ids["R08"],
            return_date=days_ago(22),
            items=[
                ReturnItemRequest(
                    copy_id=copies["T19"][3],
                    return_condition=ReturnCondition.DAMAGED.value,
                    damage_rate=25,
                ),
                ReturnItemRequest(copy_id=copies["T21"][0], return_condition="Bình thường"),
            ],
        ),
        has_loss_permission=True,
    )
    await _create_fine_with_date(
        session,
        reader_id=reader_ids["R08"],
        amount_collected=24_000,
        collection_date=days_ago(21),
    )

    # -------------------------------------------------------------------------
    # 4. Recent & current-month completed/loss/partial-fine workflows (BM7, BM8, BM9, BM10.1)
    #    Note: Genre "C" & "Tài liệu tham khảo" have 0 borrows here so BM10.1 shows 0.00% rows!
    # -------------------------------------------------------------------------
    # R19 lost T04[3] (65,000 VND) + 5 late days on 2 books (10,000 VND) = 75,000 VND ->
    # 1 mistyped receipt (50,000 VND) voided for audit demo, then paid in 2 valid installments
    # (25,000 + 15,000 VND), leaving 35,000 VND for MH16 demo (BM9 #3)!
    await circulation_service.create_borrow_slip(
        session,
        BorrowCreateRequest(
            reader_id=reader_ids["R19"],
            borrow_date=days_ago(24),
            copy_ids=[copies["T04"][3], copies["T12"][0]],
        ),
    )
    await circulation_service.create_return_slip(
        session,
        ReturnCreateRequest(
            reader_id=reader_ids["R19"],
            return_date=days_ago(15),
            items=[
                ReturnItemRequest(
                    copy_id=copies["T04"][3],
                    return_condition=ReturnCondition.LOST.value,
                ),
                ReturnItemRequest(copy_id=copies["T12"][0], return_condition="Bình thường"),
            ],
        ),
        has_loss_permission=True,
    )
    mistyped_fine = await circulation_service.create_fine_receipt(
        session,
        FineCreateRequest(
            reader_id=reader_ids["R19"],
            amount_collected=50_000,
        ),
    )
    await session.execute(
        update(FineReceipt)
        .where(FineReceipt.id == mistyped_fine.fine_receipt_id)
        .values(collection_date=days_ago(14))
    )
    await session.commit()
    await circulation_service.void_fine_receipt(
        session,
        mistyped_fine.fine_receipt_id,
        FineVoidRequest(
            reason="Nhập nhầm số tiền thu (độc giả thanh toán 25.000 đ, hủy để lập lại phiếu đúng)"
        ),
        actor_username="thuthu_lan",
    )
    await _create_fine_with_date(
        session,
        reader_id=reader_ids["R19"],
        amount_collected=25_000,
        collection_date=days_ago(14),
    )
    await _create_fine_with_date(
        session,
        reader_id=reader_ids["R19"],
        amount_collected=15_000,
        collection_date=days_ago(7),
    )

    # R20 returned 3 books 3 days late (9,000 VND) with severe `"Hư hỏng"` (`T18[3]`, 75% ->
    # 61,500 VND, retired -> BM9 #4) and `"Mất"` (`T22[3]`, 135,000 VND -> BM9 #5) plus 1
    # `"Bình thường"` (`T22[0]`): `TienPhatKyNay = 205,500 VND`, `TongNoCu = 3,000 VND`!
    await circulation_service.create_borrow_slip(
        session,
        BorrowCreateRequest(
            reader_id=reader_ids["R20"],
            borrow_date=days_ago(19),
            copy_ids=[copies["T18"][3], copies["T22"][3], copies["T22"][0]],
        ),
    )
    await circulation_service.create_return_slip(
        session,
        ReturnCreateRequest(
            reader_id=reader_ids["R20"],
            return_date=days_ago(12),
            items=[
                ReturnItemRequest(
                    copy_id=copies["T18"][3],
                    return_condition=ReturnCondition.DAMAGED.value,
                    damage_rate=75,
                ),
                ReturnItemRequest(
                    copy_id=copies["T22"][3],
                    return_condition=ReturnCondition.LOST.value,
                ),
                ReturnItemRequest(copy_id=copies["T22"][0], return_condition="Bình thường"),
            ],
        ),
        has_loss_permission=True,
    )

    # R14 had an earlier late return creating 15,000 VND unpaid debt before her overdue loan
    await circulation_service.create_borrow_slip(
        session,
        BorrowCreateRequest(
            reader_id=reader_ids["R14"],
            borrow_date=days_ago(26),
            copy_ids=[copies["T03"][0], copies["T15"][1], copies["T24"][0]],
        ),
    )
    await circulation_service.create_return_slip(
        session,
        ReturnCreateRequest(
            reader_id=reader_ids["R14"],
            return_date=days_ago(17),  # 5 late days * 3 books = 15,000 VND debt
            items=[
                ReturnItemRequest(copy_id=copies["T03"][0], return_condition="Bình thường"),
                ReturnItemRequest(copy_id=copies["T15"][1], return_condition="Bình thường"),
                ReturnItemRequest(copy_id=copies["T24"][0], return_condition="Bình thường"),
            ],
        ),
        has_loss_permission=True,
    )

    # R07 clean on-time return inside the current month (enriches BM10.1 genre ratios)
    await circulation_service.create_borrow_slip(
        session,
        BorrowCreateRequest(
            reader_id=reader_ids["R07"],
            borrow_date=days_ago(16),
            copy_ids=[copies["T09"][4], copies["T14"][0], copies["T20"][1]],
        ),
    )
    await circulation_service.create_return_slip(
        session,
        ReturnCreateRequest(
            reader_id=reader_ids["R07"],
            return_date=days_ago(13),
            items=[
                ReturnItemRequest(copy_id=copies["T09"][4], return_condition="Bình thường"),
                ReturnItemRequest(copy_id=copies["T14"][0], return_condition="Bình thường"),
                ReturnItemRequest(copy_id=copies["T20"][1], return_condition="Bình thường"),
            ],
        ),
        has_loss_permission=True,
    )

    # Today's fine payment receipt (BM8) on R11 after a 6-day late return (12,000 VND paid today)
    await circulation_service.create_borrow_slip(
        session,
        BorrowCreateRequest(
            reader_id=reader_ids["R11"],
            borrow_date=days_ago(15),
            copy_ids=[copies["T01"][1], copies["T23"][1]],
        ),
    )
    await circulation_service.create_return_slip(
        session,
        ReturnCreateRequest(
            reader_id=reader_ids["R11"],
            return_date=days_ago(5),
            items=[
                ReturnItemRequest(copy_id=copies["T01"][1], return_condition="Bình thường"),
                ReturnItemRequest(copy_id=copies["T23"][1], return_condition="Bình thường"),
            ],
        ),
        has_loss_permission=True,
    )
    await _create_fine_with_date(
        session,
        reader_id=reader_ids["R11"],
        amount_collected=12_000,
        collection_date=today,
    )

    # R05 ("power reader"): 3rd cycle on `T01[0]` & 2nd on `T09[0]`, 2 days late (4,000 VND),
    # paid 2,000 VND partially -> 2,000 VND debt alongside renewals and an active loan!
    await circulation_service.create_borrow_slip(
        session,
        BorrowCreateRequest(
            reader_id=reader_ids["R05"],
            borrow_date=days_ago(13),
            copy_ids=[copies["T01"][0], copies["T09"][0]],
        ),
    )
    await circulation_service.create_return_slip(
        session,
        ReturnCreateRequest(
            reader_id=reader_ids["R05"],
            return_date=days_ago(7),
            items=[
                ReturnItemRequest(copy_id=copies["T01"][0], return_condition="Bình thường"),
                ReturnItemRequest(copy_id=copies["T09"][0], return_condition="Bình thường"),
            ],
        ),
        has_loss_permission=True,
    )
    await _create_fine_with_date(
        session,
        reader_id=reader_ids["R05"],
        amount_collected=2_000,
        collection_date=days_ago(6),
    )

    # -------------------------------------------------------------------------
    # 5. Currently OPEN OVERDUE loans (`MaPhieuTra IS NULL`, `HanTra < today`)
    #    Populates MH02 overdue KPI, MH18 (BM10.2), MH13 overdue block, and MH14 live fine preview!
    # -------------------------------------------------------------------------
    # R04 (EXPIRED card!) borrowed 5 days before card expiry -> still unreturned & overdue!
    # Demonstrates MH04 combined `"Hết hạn"` + `"Quá hạn"` filter and returning on an expired card.
    r04_borrow_date = reader_expiries["R04"] - timedelta(days=5)
    await circulation_service.create_borrow_slip(
        session,
        BorrowCreateRequest(
            reader_id=reader_ids["R04"],
            borrow_date=r04_borrow_date,
            copy_ids=[copies["T03"][1]],
        ),
    )

    # R13: 2 copies borrowed 14 days ago -> due 10 days ago (10 days overdue!)
    await circulation_service.create_borrow_slip(
        session,
        BorrowCreateRequest(
            reader_id=reader_ids["R13"],
            borrow_date=days_ago(14),
            copy_ids=[copies["T09"][1], copies["T11"][1]],
        ),
    )

    # R14: 2 copies borrowed 9 days ago -> due 5 days ago (5 days overdue!)
    await circulation_service.create_borrow_slip(
        session,
        BorrowCreateRequest(
            reader_id=reader_ids["R14"],
            borrow_date=days_ago(9),
            copy_ids=[copies["T15"][2], copies["T20"][2]],
        ),
    )

    # R15: 1 copy borrowed 7 days ago -> due 3 days ago (3 days overdue!)
    await circulation_service.create_borrow_slip(
        session,
        BorrowCreateRequest(
            reader_id=reader_ids["R15"],
            borrow_date=days_ago(7),
            copy_ids=[copies["T02"][1]],
        ),
    )

    # -------------------------------------------------------------------------
    # 6. Currently OPEN ON-TIME loans (`MaPhieuTra IS NULL`, `HanTra >= today`)
    #    Populates MH02 on-time slice, MH13 due-today / 4-of-5 / 5-of-5, and multi-slip return!
    # -------------------------------------------------------------------------
    # R10: 1 copy borrowed 4 days ago -> `HanTra == today` (due TODAY: 0 days overdue today,
    # 1 day overdue tomorrow in MH18 projected report; 4th borrow cycle on `T01[0]`!).
    await circulation_service.create_borrow_slip(
        session,
        BorrowCreateRequest(
            reader_id=reader_ids["R10"],
            borrow_date=days_ago(4),
            copy_ids=[copies["T01"][0]],
        ),
    )

    # R16: Holds 4 open books (borrowed 2 days ago, due in 2 days -> 4/5 quota used!)
    await circulation_service.create_borrow_slip(
        session,
        BorrowCreateRequest(
            reader_id=reader_ids["R16"],
            borrow_date=days_ago(2),
            copy_ids=[
                copies["T09"][2],
                copies["T10"][1],
                copies["T12"][1],
                copies["T13"][0],
            ],
        ),
    )

    # R17: Holds 5/5 FULL QUOTA on-time books split across TWO separate borrow slips
    # (immediately triggers MH13 quota-full guard and enables MH14 multi-slip return demo!).
    await circulation_service.create_borrow_slip(
        session,
        BorrowCreateRequest(
            reader_id=reader_ids["R17"],
            borrow_date=days_ago(2),
            copy_ids=[copies["T14"][1], copies["T21"][1], copies["T10"][2]],
        ),
    )
    await circulation_service.create_borrow_slip(
        session,
        BorrowCreateRequest(
            reader_id=reader_ids["R17"],
            borrow_date=days_ago(1),
            copy_ids=[copies["T13"][1], copies["T15"][4]],
        ),
    )

    # R18: Borrowed 3 books yesterday, partially returned 1 book today -> 2 books remain open!
    await circulation_service.create_borrow_slip(
        session,
        BorrowCreateRequest(
            reader_id=reader_ids["R18"],
            borrow_date=days_ago(1),
            copy_ids=[copies["T04"][1], copies["T17"][0], copies["T23"][4]],
        ),
    )
    await circulation_service.create_return_slip(
        session,
        ReturnCreateRequest(
            reader_id=reader_ids["R18"],
            return_date=today,
            items=[
                ReturnItemRequest(copy_id=copies["T04"][1], return_condition="Bình thường"),
            ],
        ),
        has_loss_permission=True,
    )

    # R05: Active on-time loan (3rd borrow cycle on `T09[0]`) completing her 360-degree profile
    await circulation_service.create_borrow_slip(
        session,
        BorrowCreateRequest(
            reader_id=reader_ids["R05"],
            borrow_date=days_ago(1),
            copy_ids=[copies["T09"][0]],
        ),
    )

    # R09: Borrowed 1 book today (due in 4 days)
    await circulation_service.create_borrow_slip(
        session,
        BorrowCreateRequest(
            reader_id=reader_ids["R09"],
            borrow_date=today,
            copy_ids=[copies["T16"][0]],
        ),
    )


async def seed_demo_data(session: AsyncSession, *, reset: bool = False) -> bool:
    """Populate demo dataset into PostgreSQL. Returns `True` if seeded, `False` if skipped."""
    if reset:
        await _reset_all_tables(session)
    else:
        await seed_database(session)
        existing_readers = int(
            (await session.scalar(select(func.count()).select_from(Reader))) or 0
        )
        existing_titles = int(
            (await session.scalar(select(func.count()).select_from(BookTitle))) or 0
        )
        if existing_readers > 0 or existing_titles > 0:
            print(
                f"Database already contains domain records "
                f"(docgia={existing_readers}, dausach={existing_titles}). "
                f"Re-run with `--reset` to wipe and re-seed clean demo data."
            )
            return False

    today = get_today()
    reader_types, genres, authors = await _seed_catalogs(session)
    await _seed_rbac_and_accounts(session)
    reader_ids, reader_expiries, renewal_dates_by_reader = await _seed_readers_and_renewals(
        session, reader_types, today
    )
    _title_ids, copies_by_title = await _seed_books_and_receipts(
        session, genres, authors, today
    )
    await _seed_circulation_and_fines(
        session,
        reader_ids,
        reader_expiries,
        renewal_dates_by_reader,
        copies_by_title,
        today,
    )
    return True


async def _print_summary(session: AsyncSession) -> None:
    """Print live table counts and MH02 dashboard KPIs after seeding."""
    kpi = await dashboard_service.get_dashboard_summary(session)
    counts = {
        "loaidocgia": await session.scalar(select(func.count()).select_from(ReaderType)),
        "theloai": await session.scalar(select(func.count()).select_from(Genre)),
        "tacgia": await session.scalar(select(func.count()).select_from(Author)),
        "nhomnguoidung": await session.scalar(select(func.count()).select_from(UserGroup)),
        "taikhoan": await session.scalar(select(func.count()).select_from(UserAccount)),
        "docgia": await session.scalar(select(func.count()).select_from(Reader)),
        "phieugiahan": await session.scalar(select(func.count()).select_from(CardRenewalSlip)),
        "dausach": await session.scalar(select(func.count()).select_from(BookTitle)),
        "sach": await session.scalar(select(func.count()).select_from(BookEdition)),
        "phieunhap": await session.scalar(select(func.count()).select_from(BookReceiptSlip)),
        "cuonsach": await session.scalar(select(func.count()).select_from(BookCopy)),
        "phieumuon": await session.scalar(select(func.count()).select_from(BorrowSlip)),
        "ctmuon": await session.scalar(select(func.count()).select_from(BorrowDetail)),
        "phieutra": await session.scalar(select(func.count()).select_from(ReturnSlip)),
        "phieuxuly": await session.scalar(select(func.count()).select_from(LossDamageRecord)),
        "phieuthu": await session.scalar(select(func.count()).select_from(FineReceipt)),
    }

    print("Demo dataset seeded successfully:")
    for table_name, count in counts.items():
        print(f"  - {table_name:15s}: {int(count or 0)}")
    print(
        f"Dashboard KPIs (MH02): total_readers={kpi.total_readers}, "
        f"circulating_copies={kpi.circulating_copies}, "
        f"borrowed_copies={kpi.borrowed_copies}, "
        f"overdue_copies={kpi.overdue_copies}"
    )


async def _async_main(*, reset: bool) -> None:
    try:
        async with AsyncSessionLocal() as session:
            seeded = await seed_demo_data(session, reset=reset)
            if seeded:
                await _print_summary(session)
    finally:
        await engine.dispose()


def main() -> None:
    """CLI entrypoint for `python -m app.db.seed_demo [--reset]`."""
    parser = argparse.ArgumentParser(
        description=(
            'Seed realistic demo data for the Library Management System ("Quản lý thư viện").'
        )
    )
    parser.add_argument(
        "--reset",
        action="store_true",
        help="Truncate all 21 tables, restore base regulations/catalogs, and seed fresh demo data.",
    )
    args = parser.parse_args()
    asyncio.run(_async_main(reset=args.reset))


if __name__ == "__main__":
    main()
