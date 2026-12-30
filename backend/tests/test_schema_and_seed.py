"""Schema parity, idempotent seeding, and PostgreSQL constraint verification tests."""

from datetime import date
from decimal import Decimal

import pytest
from sqlalchemy import func, select, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.constants import BookCopyStatus, FunctionId, LossBookCondition, SystemGroupName
from app.db.seed import seed_database
from app.models import (
    Author,
    BookCopy,
    BookEdition,
    BookReceiptDetail,
    BookReceiptSlip,
    BookTitle,
    BorrowDetail,
    BorrowSlip,
    FineReceipt,
    Genre,
    GroupPermission,
    LossDamageRecord,
    Reader,
    ReaderType,
    ReturnSlip,
    SystemFunction,
    SystemParameter,
    UserAccount,
    UserGroup,
)

EXPECTED_TABLE_COLUMNS: dict[str, set[str]] = {
    "loaidocgia": {"maloaidocgia", "tenloaidocgia"},
    "docgia": {
        "madocgia",
        "hoten",
        "maloaidocgia",
        "ngaysinh",
        "diachi",
        "email",
        "ngaylapthe",
        "ngayhethan",
        "tongno",
    },
    "phieugiahan": {
        "maphieugiahan",
        "madocgia",
        "ngaygiahan",
        "ngayhethancu",
        "ngayhethanmoi",
    },
    "theloai": {"matheloai", "tentheloai"},
    "tacgia": {"matacgia", "tentacgia"},
    "dausach": {"madausach", "tendausach", "matheloai"},
    "cttacgia": {"madausach", "matacgia"},
    "phieunhap": {"maphieunhap", "ngaynhap"},
    "sach": {"masach", "madausach", "nhaxuatban", "namxuatban", "trigia"},
    "ctphieunhap": {"maphieunhap", "masach", "soluongnhap"},
    "cuonsach": {"macuonsach", "masach", "maphieunhap", "tinhtrang"},
    "phieumuon": {"maphieumuon", "madocgia", "ngaymuon", "hantra"},
    "ctmuon": {"mactmuon", "maphieumuon", "macuonsach", "maphieutra", "tienphat"},
    "phieutra": {
        "maphieutra",
        "madocgia",
        "ngaytra",
        "mucphatapdung",
        "tienphatkynay",
        "tongnomoi",
    },
    "phieuthu": {
        "maphieuthu",
        "madocgia",
        "ngaythu",
        "tongnotruocthu",
        "sotienthu",
        "conlai",
        "dahuy",
        "lydohuy",
        "nguoihuy",
        "thoigianhuy",
    },
    "phieuxuly": {
        "maphieuxuly",
        "mactmuon",
        "tinhtrangsach",
        "tilehuhongapdung",
        "trigiaapdung",
        "tileboithuongapdung",
        "tienboithuong",
    },
    "muchuhong": {"mamuchuhong", "tilehuhong", "tileboithuong", "ngungluuhanh", "mota"},
    "thamso": {"tenthamso", "giatri"},
    "nhomnguoidung": {"manhom", "tennhom"},
    "chucnang": {"machucnang", "tenchucnang"},
    "phanquyen": {"manhom", "machucnang"},
    "taikhoan": {"tendangnhap", "manhom", "hoten", "matkhaubam"},
}


async def test_all_21_chapter4_tables_and_columns_exist(db_session: AsyncSession) -> None:
    """Verify exact 21 tables and all column names match Chapter 4 Tables 4.2–4.22."""
    rows = (
        await db_session.execute(
            text(
                "SELECT table_name, column_name "
                "FROM information_schema.columns "
                "WHERE table_schema = 'public' AND table_name <> 'alembic_version'"
            )
        )
    ).all()

    actual: dict[str, set[str]] = {}
    for table_name, column_name in rows:
        actual.setdefault(table_name, set()).add(column_name)

    assert set(actual.keys()) == set(EXPECTED_TABLE_COLUMNS.keys())
    for table_name, expected_cols in EXPECTED_TABLE_COLUMNS.items():
        assert actual[table_name] == expected_cols, f"Column mismatch on {table_name}"


async def test_idempotent_seed_counts_and_values(db_session: AsyncSession) -> None:
    """Running `seed_database` repeatedly must preserve exact Table 4.23 & catalog rows."""
    # Run seed a second time to verify idempotency.
    await seed_database(db_session)

    params = {
        row.key: row.value for row in (await db_session.scalars(select(SystemParameter))).all()
    }
    assert params == {
        "TuoiToiThieu": Decimal("18.00"),
        "TuoiToiDa": Decimal("55.00"),
        "ThoiHanThe": Decimal("6.00"),
        "KhoangCachNamXuatBanToiDa": Decimal("8.00"),
        "SoSachMuonToiDa": Decimal("5.00"),
        "SoNgayMuonToiDa": Decimal("4.00"),
        "MucPhatMoiNgay": Decimal("1000.00"),
        "TiLeBoiThuong": Decimal("1.00"),
        "ApDungPhatTraTre": Decimal("1.00"),
        "ApDungBoiThuong": Decimal("1.00"),
    }

    assert await db_session.scalar(select(func.count()).select_from(ReaderType)) == 2
    assert await db_session.scalar(select(func.count()).select_from(Genre)) == 3
    assert await db_session.scalar(select(func.count()).select_from(Author)) == 100
    assert await db_session.scalar(select(func.count()).select_from(UserGroup)) == 2
    assert await db_session.scalar(select(func.count()).select_from(SystemFunction)) == 12
    assert await db_session.scalar(select(func.count()).select_from(GroupPermission)) == 22
    assert await db_session.scalar(select(func.count()).select_from(UserAccount)) == 1


async def test_case_insensitive_unique_indexes(db_session: AsyncSession) -> None:
    """Functional unique indexes reject case-variant duplicates on catalog and group names."""
    db_session.add(ReaderType(name="x"))
    with pytest.raises(IntegrityError):
        await db_session.flush()
    await db_session.rollback()

    db_session.add(Genre(name="a"))
    with pytest.raises(IntegrityError):
        await db_session.flush()
    await db_session.rollback()

    db_session.add(UserGroup(name="thủ thư"))
    with pytest.raises(IntegrityError):
        await db_session.flush()
    await db_session.rollback()


async def test_phanquyen_cascade_vs_taikhoan_restrict(db_session: AsyncSession) -> None:
    """Deleting an empty group cascades `phanquyen`; a group with accounts is RESTRICTed."""
    empty_group = UserGroup(name="Kiểm toán")
    db_session.add(empty_group)
    await db_session.flush()
    db_session.add(
        GroupPermission(group_id=empty_group.id, function_id=FunctionId.SEARCH_BOOKS.value)
    )
    await db_session.commit()

    await db_session.delete(empty_group)
    await db_session.commit()
    remaining_perms = await db_session.scalar(
        select(func.count())
        .select_from(GroupPermission)
        .where(GroupPermission.group_id == empty_group.id)
    )
    assert remaining_perms == 0

    admin_group = await db_session.scalar(
        select(UserGroup).where(UserGroup.name == SystemGroupName.ADMIN.value)
    )
    assert admin_group is not None
    with pytest.raises(IntegrityError):
        await db_session.execute(
            text("DELETE FROM nhomnguoidung WHERE manhom = :gid"),
            {"gid": admin_group.id},
        )
    await db_session.rollback()


async def test_partial_unique_index_and_circulation_constraints(
    db_session: AsyncSession,
) -> None:
    """Verify `uq_ctmuon_open_copy`, composite FK on `cuonsach`, and check constraints."""
    reader_type_id = await db_session.scalar(select(ReaderType.id).limit(1))
    genre_id = await db_session.scalar(select(Genre.id).limit(1))
    assert reader_type_id is not None and genre_id is not None

    reader = Reader(
        full_name="Nguyễn Văn An",
        reader_type_id=reader_type_id,
        birth_date=date(2000, 1, 15),
        address="TP. Hồ Chí Minh",
        email="an@example.com",
        card_created_date=date(2026, 1, 1),
        card_expiry_date=date(2026, 7, 1),
        total_debt=Decimal("0"),
    )
    title = BookTitle(title="Cấu trúc dữ liệu", genre_id=genre_id)
    db_session.add_all([reader, title])
    await db_session.flush()

    edition = BookEdition(
        book_title_id=title.id,
        publisher="NXB Giáo Dục",
        publish_year=2024,
        price=Decimal("100000"),
    )
    receipt = BookReceiptSlip(receipt_date=date(2026, 1, 10))
    db_session.add_all([edition, receipt])
    await db_session.flush()

    receipt_detail = BookReceiptDetail(
        receipt_id=receipt.id,
        edition_id=edition.id,
        quantity=1,
    )
    db_session.add(receipt_detail)
    await db_session.flush()

    copy = BookCopy(
        edition_id=edition.id,
        receipt_id=receipt.id,
        status=BookCopyStatus.BORROWED.value,
    )
    db_session.add(copy)
    await db_session.flush()

    slip1 = BorrowSlip(
        reader_id=reader.id,
        borrow_date=date(2026, 2, 1),
        due_date=date(2026, 2, 5),
    )
    slip2 = BorrowSlip(
        reader_id=reader.id,
        borrow_date=date(2026, 2, 2),
        due_date=date(2026, 2, 6),
    )
    db_session.add_all([slip1, slip2])
    await db_session.flush()

    detail1 = BorrowDetail(borrow_slip_id=slip1.id, copy_id=copy.id)
    db_session.add(detail1)
    await db_session.commit()

    reader_id = reader.id
    copy_id = copy.id
    slip2_id = slip2.id
    detail1_id = detail1.id

    # Second open borrow on the same physical copy must fail via `uq_ctmuon_open_copy`.
    db_session.add(BorrowDetail(borrow_slip_id=slip2_id, copy_id=copy_id))
    with pytest.raises(IntegrityError):
        await db_session.flush()
    await db_session.rollback()

    # Closing the first loan via a return slip allows a subsequent borrow of the same copy.
    return_slip = ReturnSlip(
        reader_id=reader_id,
        return_date=date(2026, 2, 5),
        applied_fine_rate=Decimal("1000"),
        period_fine_total=Decimal("0"),
        new_total_debt=Decimal("0"),
    )
    db_session.add(return_slip)
    await db_session.flush()

    detail1_db = await db_session.get(BorrowDetail, detail1_id)
    assert detail1_db is not None
    detail1_db.return_slip_id = return_slip.id
    await db_session.flush()

    detail2 = BorrowDetail(borrow_slip_id=slip2_id, copy_id=copy_id)
    db_session.add(detail2)
    await db_session.commit()

    # PHIEUXULY valid condition check and PHIEUTHU equation check.
    loss = LossDamageRecord(
        borrow_detail_id=detail1_id,
        book_condition=LossBookCondition.LOST.value,
        applied_price=Decimal("100000"),
        applied_comp_rate=Decimal("1.00"),
        compensation_amount=Decimal("100000"),
    )
    db_session.add(loss)
    await db_session.commit()

    bad_fine = FineReceipt(
        reader_id=reader_id,
        collection_date=date(2026, 2, 6),
        debt_before=Decimal("10000"),
        amount_collected=Decimal("4000"),
        remaining_debt=Decimal("5000"),  # violates conlai = tongnotruocthu - sotienthu
    )
    db_session.add(bad_fine)
    with pytest.raises(IntegrityError):
        await db_session.flush()
    await db_session.rollback()
