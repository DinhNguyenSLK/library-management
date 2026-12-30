"""Pytest fixtures backed by a dedicated PostgreSQL test database."""

import os
import subprocess
import sys
from collections.abc import AsyncGenerator
from pathlib import Path
from urllib.parse import urlsplit, urlunsplit

import asyncpg
import pytest
import pytest_asyncio
from httpx import ASGITransport, AsyncClient
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.pool import NullPool

from app.core.config import get_settings
from app.db.seed import seed_database
from app.db.session import get_db
from app.main import create_app

BACKEND_DIR = Path(__file__).resolve().parents[1]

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


def _derive_database_url(base_url: str, target_db: str) -> str:
    parsed = urlsplit(base_url)
    return urlunsplit((parsed.scheme, parsed.netloc, f"/{target_db}", parsed.query, ""))


def _to_asyncpg_dsn(sqlalchemy_url: str) -> str:
    return sqlalchemy_url.replace("postgresql+asyncpg://", "postgresql://", 1)


def get_test_database_url() -> str:
    """Return isolated PostgreSQL URL (`<db>_test`) derived from runtime config."""
    settings = get_settings()
    parsed = urlsplit(settings.database_url)
    db_name = parsed.path.lstrip("/") or "library_management"
    test_db_name = db_name if db_name.endswith("_test") else f"{db_name}_test"
    return _derive_database_url(settings.database_url, test_db_name)


async def _ensure_test_database_exists(test_url: str) -> None:
    parsed = urlsplit(test_url)
    test_db_name = parsed.path.lstrip("/")
    admin_url = _derive_database_url(test_url, "postgres")
    conn = await asyncpg.connect(_to_asyncpg_dsn(admin_url))
    try:
        exists = await conn.fetchval(
            "SELECT 1 FROM pg_database WHERE datname = $1",
            test_db_name,
        )
        if not exists:
            await conn.execute(f"CREATE DATABASE \"{test_db_name}\" ENCODING 'UTF8'")
    finally:
        await conn.close()


@pytest.fixture(scope="session", autouse=True)
def migrate_test_database() -> str:
    """Create the isolated PostgreSQL test DB and apply Alembic migrations once per session."""
    import asyncio

    test_url = get_test_database_url()
    asyncio.run(_ensure_test_database_exists(test_url))

    env = os.environ.copy()
    env["DATABASE_URL"] = test_url
    subprocess.run(
        [sys.executable, "-m", "alembic", "upgrade", "head"],
        cwd=str(BACKEND_DIR),
        env=env,
        check=True,
    )
    return test_url


@pytest_asyncio.fixture
async def db_session(migrate_test_database: str) -> AsyncGenerator[AsyncSession, None]:
    """Provide a clean, freshly seeded async PostgreSQL session for each test."""
    test_engine = create_async_engine(migrate_test_database, poolclass=NullPool)
    session_factory = async_sessionmaker(
        bind=test_engine,
        class_=AsyncSession,
        expire_on_commit=False,
        autoflush=False,
    )

    async with session_factory() as session:
        tables_sql = ", ".join(ALL_21_TABLES)
        await session.execute(text(f"TRUNCATE TABLE {tables_sql} RESTART IDENTITY CASCADE"))
        await session.commit()
        await seed_database(session)

    async with session_factory() as session:
        yield session

    await test_engine.dispose()


@pytest_asyncio.fixture
async def client(db_session: AsyncSession) -> AsyncGenerator[AsyncClient, None]:
    """Provide an HTTPX async client wired to the FastAPI app and isolated test DB."""
    app = create_app()

    async def override_get_db() -> AsyncGenerator[AsyncSession, None]:
        yield db_session

    app.dependency_overrides[get_db] = override_get_db

    async with AsyncClient(
        transport=ASGITransport(app=app),
        base_url="http://testserver",
    ) as async_client:
        yield async_client


@pytest_asyncio.fixture
async def concurrent_app(
    migrate_test_database: str,
    db_session: AsyncSession,  # noqa: ARG001 — ensures clean truncated + seeded DB per test
) -> AsyncGenerator[tuple[object, async_sessionmaker[AsyncSession]], None]:
    """Provide a FastAPI app where EVERY HTTP request opens its own independent PG session.

    Unlike `client` (which reuses a single `db_session`), this fixture enables genuine concurrent
    HTTP transactions (`asyncio.gather` across separate `AsyncClient` instances) that contend on
    real PostgreSQL row locks (`FOR UPDATE`, conditional `UPDATE`, `ON CONFLICT`, partial indexes).
    """
    concurrent_engine = create_async_engine(migrate_test_database, poolclass=NullPool)
    session_factory = async_sessionmaker(
        bind=concurrent_engine,
        class_=AsyncSession,
        expire_on_commit=False,
        autoflush=False,
    )
    app = create_app()

    async def override_get_db_per_request() -> AsyncGenerator[AsyncSession, None]:
        async with session_factory() as session:
            yield session

    app.dependency_overrides[get_db] = override_get_db_per_request
    try:
        yield app, session_factory
    finally:
        await concurrent_engine.dispose()
