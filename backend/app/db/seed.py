"""Idempotent database seed script for initial regulations, catalogs, and RBAC."""

import asyncio

from sqlalchemy import select, text
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.constants import (
    DEFAULT_DAMAGE_LEVELS,
    DEFAULT_GENRES,
    DEFAULT_PARAMETERS,
    DEFAULT_READER_TYPES,
    FORBIDDEN_USERNAME_CHARS,
    FUNCTION_NAMES,
    MAX_FULL_NAME_LENGTH,
    MAX_USERNAME_LENGTH,
    RESERVED_USERNAMES,
    FunctionId,
    SystemGroupName,
)
from app.core.security import hash_password, is_valid_new_password
from app.core.text_utils import contains_disallowed_control_chars, normalize_nfc
from app.db.session import AsyncSessionLocal, engine
from app.models import (
    Author,
    DamageLevel,
    Genre,
    GroupPermission,
    ReaderType,
    SystemFunction,
    SystemParameter,
    UserAccount,
    UserGroup,
)

# Exact 100 distinct Vietnamese and international authors ("QĐ4" & MH26).
DEFAULT_AUTHORS: tuple[str, ...] = (
    # Vietnamese literary & academic authors (50)
    "Nguyễn Nhật Ánh",
    "Nam Cao",
    "Tô Hoài",
    "Vũ Trọng Phụng",
    "Ngô Tất Tố",
    "Hồ Thanh Phong",
    "Trần Trung",
    "Nguyễn Cường",
    "Nguyễn Du",
    "Hồ Xuân Hương",
    "Nguyễn Trãi",
    "Nguyễn Đình Chiểu",
    "Nguyễn Tuân",
    "Thạch Lam",
    "Xuân Diệu",
    "Huy Cận",
    "Hàn Mặc Tử",
    "Chế Lan Viên",
    "Tố Hữu",
    "Nguyễn Bính",
    "Kim Lân",
    "Nguyễn Khải",
    "Nguyễn Minh Châu",
    "Bảo Ninh",
    "Nguyễn Huy Thiệp",
    "Ma Văn Kháng",
    "Lê Lựu",
    "Nguyễn Ngọc Tư",
    "Dương Hướng",
    "Chu Lai",
    "Sơn Nam",
    "Đoàn Giỏi",
    "Võ Quảng",
    "Phạm Hổ",
    "Xuân Quỳnh",
    "Lưu Quang Vũ",
    "Nguyễn Khoa Điềm",
    "Bằng Việt",
    "Trần Đăng Khoa",
    "Nguyễn Phong Việt",
    "Phan Việt",
    "Nguyễn Ngọc Thuần",
    "Đặng Hoàng Giang",
    "Rosie Nguyễn",
    "Tony Buổi Sáng",
    "Nguyễn Hiến Lê",
    "Hoàng Xuân Hãn",
    "Trần Trọng Kim",
    "Đào Duy Anh",
    "Lê Minh Quốc",
    # International computing, science & literature authors (50)
    "Robert C. Martin",
    "Martin Fowler",
    "Donald Knuth",
    "Thomas H. Cormen",
    "Andrew S. Tanenbaum",
    "Abraham Silberschatz",
    "Martin Kleppmann",
    "Eric Evans",
    "Kent Beck",
    "Erich Gamma",
    "Brian W. Kernighan",
    "Dennis M. Ritchie",
    "Bjarne Stroustrup",
    "Guido van Rossum",
    "Ian Sommerville",
    "Roger S. Pressman",
    "Stuart Russell",
    "Peter Norvig",
    "Ian Goodfellow",
    "Christopher M. Bishop",
    "Richard Feynman",
    "Stephen Hawking",
    "Carl Sagan",
    "Yuval Noah Harari",
    "Jared Diamond",
    "Daniel Kahneman",
    "Malcolm Gladwell",
    "Cal Newport",
    "James Clear",
    "Dale Carnegie",
    "Napoleon Hill",
    "Paulo Coelho",
    "Haruki Murakami",
    "Kazuo Ishiguro",
    "Keigo Higashino",
    "Gabriel García Márquez",
    "George Orwell",
    "Aldous Huxley",
    "J. R. R. Tolkien",
    "J. K. Rowling",
    "Agatha Christie",
    "Arthur Conan Doyle",
    "Victor Hugo",
    "Alexandre Dumas",
    "Fyodor Dostoevsky",
    "Leo Tolstoy",
    "Anton Chekhov",
    "Ernest Hemingway",
    "F. Scott Fitzgerald",
    "Mark Twain",
)

assert len(DEFAULT_AUTHORS) == 100
assert len({author.lower() for author in DEFAULT_AUTHORS}) == 100


async def _sync_identity_sequence(
    session: AsyncSession,
    table_name: str,
    pk_column: str,
) -> None:
    """Reset PostgreSQL identity sequence to `MAX(pk)` so subsequent inserts never collide."""
    await session.execute(
        text(
            f"SELECT setval("
            f"pg_get_serial_sequence('{table_name}', '{pk_column}'), "
            f"COALESCE((SELECT MAX({pk_column}) FROM {table_name}), 1), "
            f"EXISTS (SELECT 1 FROM {table_name})"
            f")"
        )
    )


async def seed_database(session: AsyncSession) -> None:
    """Populate all required initial data idempotently inside a single transaction."""
    settings = get_settings()
    if not is_valid_new_password(settings.default_admin_password):
        raise ValueError(
            "DEFAULT_ADMIN_PASSWORD must be 6..128 characters, contain no NUL, and not be blank."
        )
    if contains_disallowed_control_chars(settings.default_admin_username):
        raise ValueError("DEFAULT_ADMIN_USERNAME contains disallowed control characters.")
    if contains_disallowed_control_chars(settings.default_admin_full_name):
        raise ValueError("DEFAULT_ADMIN_FULL_NAME contains disallowed control characters.")

    admin_username = normalize_nfc(settings.default_admin_username).strip()
    if (
        not admin_username
        or len(admin_username) > MAX_USERNAME_LENGTH
        or admin_username in RESERVED_USERNAMES
        or any(ch.isspace() for ch in admin_username)
        or any(ch in FORBIDDEN_USERNAME_CHARS for ch in admin_username)
    ):
        raise ValueError("DEFAULT_ADMIN_USERNAME is invalid.")

    admin_full_name = normalize_nfc(settings.default_admin_full_name).strip()
    if not admin_full_name or len(admin_full_name) > MAX_FULL_NAME_LENGTH:
        raise ValueError("DEFAULT_ADMIN_FULL_NAME must be between 1 and 100 characters.")

    # 1. THAMSO (regulation parameters + policy toggles)
    await session.execute(
        pg_insert(SystemParameter)
        .values(
            [{"tenthamso": key.value, "giatri": val} for key, val in DEFAULT_PARAMETERS.items()]
        )
        .on_conflict_do_nothing(index_elements=["tenthamso"])
    )

    # 1b. MUCHUHONG (default damage percentage -> compensation tiers when table is empty)
    if await session.scalar(select(DamageLevel.id).limit(1)) is None:
        await session.execute(
            pg_insert(DamageLevel)
            .values(
                [
                    {
                        "tilehuhong": damage_rate,
                        "tileboithuong": comp_rate,
                        "ngungluuhanh": retires_book,
                        "mota": desc,
                    }
                    for damage_rate, comp_rate, retires_book, desc in DEFAULT_DAMAGE_LEVELS
                ]
            )
            .on_conflict_do_nothing(index_elements=["tilehuhong"])
        )

    # 2. LOAIDOCGIA ("X", "Y" — "QĐ1")
    await session.execute(
        pg_insert(ReaderType)
        .values([{"tenloaidocgia": name} for name in DEFAULT_READER_TYPES])
        .on_conflict_do_nothing()
    )

    # 3. THELOAI ("A", "B", "C" — "QĐ4")
    await session.execute(
        pg_insert(Genre)
        .values([{"tentheloai": name} for name in DEFAULT_GENRES])
        .on_conflict_do_nothing()
    )

    # 4. TACGIA (100 default authors — "QĐ4" & MH26)
    await session.execute(
        pg_insert(Author)
        .values([{"tentacgia": name} for name in DEFAULT_AUTHORS])
        .on_conflict_do_nothing()
    )

    # 5. NHOMNGUOIDUNG (1: "Quản trị viên", 2: "Thủ thư")
    await session.execute(
        pg_insert(UserGroup)
        .values(
            [
                {"manhom": 1, "tennhom": SystemGroupName.ADMIN.value},
                {"manhom": 2, "tennhom": SystemGroupName.LIBRARIAN.value},
            ]
        )
        .on_conflict_do_nothing()
    )

    # 6. CHUCNANG (exact IDs 1..12 — Table 2.20)
    chucnang_insert = pg_insert(SystemFunction).values(
        [
            {"machucnang": func_id.value, "tenchucnang": func_name}
            for func_id, func_name in FUNCTION_NAMES.items()
        ]
    )
    await session.execute(
        chucnang_insert.on_conflict_do_update(
            index_elements=["machucnang"],
            set_={"tenchucnang": chucnang_insert.excluded.tenchucnang},
        )
    )

    await session.flush()

    # Synchronize sequences for tables seeded with explicit IDs.
    await _sync_identity_sequence(session, "nhomnguoidung", "manhom")
    await _sync_identity_sequence(session, "chucnang", "machucnang")

    # Resolve actual group IDs by system group name in case DB already existed.
    admin_group_id = await session.scalar(
        select(UserGroup.id).where(UserGroup.name == SystemGroupName.ADMIN.value)
    )
    librarian_group_id = await session.scalar(
        select(UserGroup.id).where(UserGroup.name == SystemGroupName.LIBRARIAN.value)
    )

    # 7. PHANQUYEN (Admin: 1..12, Librarian: 1..10)
    permission_rows: list[dict[str, int]] = []
    if admin_group_id is not None:
        permission_rows.extend(
            {"manhom": admin_group_id, "machucnang": fn.value} for fn in FunctionId
        )
    if librarian_group_id is not None:
        permission_rows.extend(
            {"manhom": librarian_group_id, "machucnang": fn.value}
            for fn in FunctionId
            if fn.value <= FunctionId.GENERATE_REPORTS.value
        )
    if permission_rows:
        await session.execute(
            pg_insert(GroupPermission)
            .values(permission_rows)
            .on_conflict_do_nothing(index_elements=["manhom", "machucnang"])
        )

    # 8. Default Admin account in TAIKHOAN (only if missing, race-safe)
    existing_admin = await session.get(UserAccount, admin_username)
    if existing_admin is None and admin_group_id is not None:
        await session.execute(
            pg_insert(UserAccount)
            .values(
                {
                    "tendangnhap": admin_username,
                    "manhom": admin_group_id,
                    "hoten": admin_full_name,
                    "matkhaubam": hash_password(settings.default_admin_password),
                }
            )
            .on_conflict_do_nothing(index_elements=["tendangnhap"])
        )

    await session.commit()


async def main() -> None:
    """CLI entrypoint for `python -m app.db.seed`."""
    async with AsyncSessionLocal() as session:
        await seed_database(session)
    await engine.dispose()
    print("Database seed completed successfully.")


if __name__ == "__main__":
    asyncio.run(main())
