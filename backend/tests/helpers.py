"""Shared test helpers for authentication, RBAC setup, and domain entity seeding."""

from datetime import date, timedelta
from itertools import count
from typing import Any

from httpx import ASGITransport, AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.config import get_settings
from app.core.constants import FunctionId, SystemGroupName
from app.core.security import hash_password
from app.core.timezone import get_today
from app.models import GroupPermission, UserAccount, UserGroup


def make_client(app: object) -> AsyncClient:
    """Create an isolated HTTPX `AsyncClient` bound to an ASGI FastAPI app."""
    return AsyncClient(
        transport=ASGITransport(app=app),  # type: ignore[arg-type]
        base_url="http://testserver",
    )


async def login(client: AsyncClient, username: str, password: str) -> dict[str, Any]:
    """Authenticate an existing account via `POST /api/v1/auth/login` and return JSON payload."""
    res = await client.post(
        "/api/v1/auth/login",
        json={"username": username, "password": password},
    )
    assert res.status_code == 200, res.text
    return res.json()


async def login_admin(client: AsyncClient) -> dict[str, Any]:
    """Authenticate as the seeded default Administrator account."""
    settings = get_settings()
    return await login(
        client,
        settings.default_admin_username,
        settings.default_admin_password,
    )


async def create_and_login_custom_user(
    client: AsyncClient,
    db_session: AsyncSession,
    *,
    username: str,
    group_name: str,
    function_ids: list[FunctionId],
    password: str = "pass12345",
) -> None:
    """Create a custom user group with exact `function_ids`, seed one user, and log in."""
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
            password_hash=hash_password(password),
        )
    )
    await db_session.commit()
    await login(client, username, password)


async def create_and_login_librarian(
    client: AsyncClient,
    db_session: AsyncSession,
    *,
    username: str = "thuthu_test",
    password: str = "lib12345",
    full_name: str = "Nguyễn Thị Lan",
) -> None:
    """Seed an account in the default `"Thủ thư"` group and log in."""
    librarian_group = await db_session.scalar(
        select(UserGroup).where(UserGroup.name == SystemGroupName.LIBRARIAN.value)
    )
    assert librarian_group is not None
    db_session.add(
        UserAccount(
            username=username,
            group_id=librarian_group.id,
            full_name=full_name,
            password_hash=hash_password(password),
        )
    )
    await db_session.commit()
    await login(client, username, password)


async def seed_staff_user(
    session_factory: async_sessionmaker[AsyncSession],
    *,
    username: str,
    password: str,
    full_name: str,
    group_name: str,
) -> None:
    """Seed a staff user inside an independent session for concurrent HTTP tests."""
    async with session_factory() as session:
        group = await session.scalar(
            select(UserGroup).where(UserGroup.name == group_name)
        )
        assert group is not None
        session.add(
            UserAccount(
                username=username,
                group_id=group.id,
                full_name=full_name,
                password_hash=hash_password(password),
            )
        )
        await session.commit()


_READER_EMAIL_COUNTER = count(1)


async def create_reader(
    client: AsyncClient,
    *,
    full_name: str = "Trần Văn A",
    reader_type_id: int = 1,
    birth_date: date = date(1998, 5, 10),
    address: str = "123 Lý Thường Kiệt, TP.HCM",
    email: str | None = None,
    card_created_date: date | None = None,
) -> dict[str, Any]:
    """Create a reader via `POST /api/v1/readers` and return the created reader payload."""
    created = card_created_date or (get_today() - timedelta(days=30))
    resolved_email = email or f"reader{next(_READER_EMAIL_COUNTER)}@example.com"
    res = await client.post(
        "/api/v1/readers",
        json={
            "full_name": full_name,
            "reader_type_id": reader_type_id,
            "birth_date": birth_date.isoformat(),
            "address": address,
            "email": resolved_email,
            "card_created_date": created.isoformat(),
        },
    )
    assert res.status_code == 201, res.text
    return res.json()


async def create_title_and_copies(
    client: AsyncClient,
    *,
    title: str = "Lập Trình Cơ Bản",
    genre_id: int = 1,
    author_ids: list[int] | None = None,
    publisher: str = "NXB Trẻ",
    publish_year: int | None = None,
    price: int = 50000,
    quantity: int = 3,
    receipt_date: date | None = None,
) -> tuple[int, list[int]]:
    """Create a book title + receipt slip via HTTP and return `(title_id, copy_ids)`."""
    rec_date = receipt_date or (get_today() - timedelta(days=20))
    pub_year = publish_year if publish_year is not None else rec_date.year
    title_res = await client.post(
        "/api/v1/book-titles",
        json={
            "title": title,
            "genre_id": genre_id,
            "author_ids": author_ids or [1],
        },
    )
    assert title_res.status_code == 201, title_res.text
    title_id = int(title_res.json()["id"])

    receipt_res = await client.post(
        "/api/v1/book-receipts",
        json={
            "receipt_date": rec_date.isoformat(),
            "items": [
                {
                    "book_title_id": title_id,
                    "publisher": publisher,
                    "publish_year": pub_year,
                    "price": price,
                    "quantity": quantity,
                }
            ],
        },
    )
    assert receipt_res.status_code == 201, receipt_res.text
    return title_id, list(receipt_res.json()["items"][0]["copy_ids"])


async def seed_book_copies(
    client: AsyncClient,
    *,
    title: str = "Lập Trình Cơ Bản",
    genre_id: int = 1,
    author_ids: list[int] | None = None,
    publisher: str = "NXB Trẻ",
    publish_year: int | None = None,
    price: int = 30000,
    quantity: int = 6,
    receipt_date: date | None = None,
) -> list[int]:
    """Create a book title + receipt slip and return only the generated `copy_ids`."""
    _title_id, copy_ids = await create_title_and_copies(
        client,
        title=title,
        genre_id=genre_id,
        author_ids=author_ids,
        publisher=publisher,
        publish_year=publish_year,
        price=price,
        quantity=quantity,
        receipt_date=receipt_date,
    )
    return copy_ids
