"""Idempotent database seed script for initial regulations, catalogs, and RBAC."""

import asyncio

from sqlalchemy import func, select, text
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.constants import (
    DEFAULT_GENRES,
    DEFAULT_PARAMETERS,
    DEFAULT_READER_TYPES,
    FUNCTION_NAMES,
    FunctionId,
    SystemGroupName,
)
from app.core.security import hash_password, is_valid_new_password
from app.db.session import AsyncSessionLocal, engine
from app.models import (
    Author,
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
        raise ValueError("DEFAULT_ADMIN_PASSWORD must be at least 6 characters and not blank.")

    # 1. THAMSO (exact 8 regulation parameters — Table 4.23)
    await session.execute(
        pg_insert(SystemParameter)
        .values(
            [{"tenthamso": key.value, "giatri": val} for key, val in DEFAULT_PARAMETERS.items()]
        )
        .on_conflict_do_nothing(index_elements=["tenthamso"])
    )

    # 2. LOAIDOCGIA ("X", "Y" — "QĐ1")
    for name in DEFAULT_READER_TYPES:
        exists = await session.scalar(
            select(ReaderType.id).where(func.lower(ReaderType.name) == name.lower())
        )
        if exists is None:
            session.add(ReaderType(name=name))

    # 3. THELOAI ("A", "B", "C" — "QĐ4")
    for name in DEFAULT_GENRES:
        exists = await session.scalar(
            select(Genre.id).where(func.lower(Genre.name) == name.lower())
        )
        if exists is None:
            session.add(Genre(name=name))

    # 4. TACGIA (100 default authors — "QĐ4" & MH26)
    existing_authors = set((await session.scalars(select(func.lower(Author.name)))).all())
    new_authors = [
        Author(name=name) for name in DEFAULT_AUTHORS if name.lower() not in existing_authors
    ]
    if new_authors:
        session.add_all(new_authors)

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
    await session.execute(
        pg_insert(SystemFunction)
        .values(
            [
                {"machucnang": func_id.value, "tenchucnang": func_name}
                for func_id, func_name in FUNCTION_NAMES.items()
            ]
        )
        .on_conflict_do_nothing()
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

    # 8. Default Admin account in TAIKHOAN (only if missing)
    admin_username = settings.default_admin_username.strip()
    admin_full_name = settings.default_admin_full_name.strip()
    existing_admin = await session.get(UserAccount, admin_username)
    if existing_admin is None and admin_group_id is not None:
        session.add(
            UserAccount(
                username=admin_username,
                group_id=admin_group_id,
                full_name=admin_full_name,
                password_hash=hash_password(settings.default_admin_password),
            )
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
