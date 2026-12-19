"""Auth, HttpOnly cookie JWT, live-DB RBAC, and password change tests (MH01–MH03)."""

from fastapi import Depends
from httpx import AsyncClient
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import require_any_permission, require_permissions
from app.core.config import get_settings
from app.core.constants import FunctionId, Messages, SystemGroupName
from app.core.security import hash_password
from app.db.session import get_db
from app.main import create_app
from app.models import GroupPermission, UserAccount, UserGroup
from app.services.auth_service import CurrentUser


async def test_login_me_and_logout_lifecycle(client: AsyncClient) -> None:
    """Valid login sets HttpOnly cookie, `/auth/me` returns live permissions, logout clears it."""
    settings = get_settings()

    # Unauthenticated `/auth/me` returns 401.
    unauth = await client.get("/api/v1/auth/me")
    assert unauth.status_code == 401
    assert unauth.json()["message"] == Messages.SESSION_EXPIRED

    # Login trims username whitespace and preserves exact password.
    login_res = await client.post(
        "/api/v1/auth/login",
        json={
            "username": f"  {settings.default_admin_username}  ",
            "password": settings.default_admin_password,
        },
    )
    assert login_res.status_code == 200
    data = login_res.json()
    assert data["username"] == settings.default_admin_username
    assert data["group_name"] == SystemGroupName.ADMIN.value
    assert data["permissions"] == list(range(1, 13))

    set_cookie = login_res.headers.get("set-cookie", "")
    assert settings.cookie_name in set_cookie
    assert "HttpOnly" in set_cookie

    me_res = await client.get("/api/v1/auth/me")
    assert me_res.status_code == 200
    assert me_res.json()["username"] == settings.default_admin_username

    logout_res = await client.post("/api/v1/auth/logout")
    assert logout_res.status_code == 200
    assert logout_res.json()["message"] == Messages.LOGOUT_SUCCESS

    after_logout = await client.get("/api/v1/auth/me")
    assert after_logout.status_code == 401


async def test_login_invalid_credentials_returns_generic_401(client: AsyncClient) -> None:
    """Wrong username or wrong password both return the exact generic Vietnamese 401 message."""
    settings = get_settings()

    wrong_user = await client.post(
        "/api/v1/auth/login",
        json={"username": "no_such_user", "password": "wrongpassword"},
    )
    assert wrong_user.status_code == 401
    assert wrong_user.json()["message"] == Messages.INVALID_CREDENTIALS

    wrong_pass = await client.post(
        "/api/v1/auth/login",
        json={"username": settings.default_admin_username, "password": "wrongpassword"},
    )
    assert wrong_pass.status_code == 401
    assert wrong_pass.json()["message"] == Messages.INVALID_CREDENTIALS


async def test_deleted_account_immediately_returns_401(
    client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    """Deleting a logged-in account in `taikhoan` forces immediate 401 on the next request."""
    librarian_group = await db_session.scalar(
        select(UserGroup).where(UserGroup.name == SystemGroupName.LIBRARIAN.value)
    )
    assert librarian_group is not None

    temp_user = UserAccount(
        username="thuthu_temp",
        group_id=librarian_group.id,
        full_name="Trần Thị Bình",
        password_hash=hash_password("secret123"),
    )
    db_session.add(temp_user)
    await db_session.commit()

    login_res = await client.post(
        "/api/v1/auth/login",
        json={"username": "thuthu_temp", "password": "secret123"},
    )
    assert login_res.status_code == 200
    assert login_res.json()["permissions"] == list(range(1, 11))

    # Delete account directly in PostgreSQL while cookie is still unexpired.
    await db_session.execute(delete(UserAccount).where(UserAccount.username == "thuthu_temp"))
    await db_session.commit()

    me_res = await client.get("/api/v1/auth/me")
    assert me_res.status_code == 401
    assert me_res.json()["message"] == Messages.SESSION_EXPIRED


async def test_live_db_rbac_revocation_returns_403_immediately(
    db_session: AsyncSession,
) -> None:
    """Permission guards evaluate live `phanquyen` rows and reject revoked access with 403."""
    from collections.abc import AsyncGenerator

    from httpx import ASGITransport

    app = create_app()

    @app.get("/api/v1/_test/yc11-only")
    async def yc11_only(
        user: CurrentUser = Depends(require_permissions(FunctionId.CHANGE_REGULATIONS)),
    ) -> dict[str, str]:
        return {"ok": user.username}

    @app.get("/api/v1/_test/yc7-and-yc9")
    async def yc7_and_yc9(
        user: CurrentUser = Depends(
            require_permissions(FunctionId.RETURN_BOOKS, FunctionId.HANDLE_LOST_DAMAGED)
        ),
    ) -> dict[str, str]:
        return {"ok": user.username}

    @app.get("/api/v1/_test/any-reader-lookup")
    async def any_reader_lookup(
        user: CurrentUser = Depends(
            require_any_permission(FunctionId.MANAGE_READERS, FunctionId.BORROW_BOOKS)
        ),
    ) -> dict[str, str]:
        return {"ok": user.username}

    async def override_get_db() -> AsyncGenerator[AsyncSession, None]:
        yield db_session

    app.dependency_overrides[get_db] = override_get_db

    librarian_group = await db_session.scalar(
        select(UserGroup).where(UserGroup.name == SystemGroupName.LIBRARIAN.value)
    )
    assert librarian_group is not None
    db_session.add(
        UserAccount(
            username="thuthu1",
            group_id=librarian_group.id,
            full_name="Lê Văn Minh",
            password_hash=hash_password("pass1234"),
        )
    )
    await db_session.commit()

    async with AsyncClient(
        transport=ASGITransport(app=app),
        base_url="http://testserver",
    ) as test_client:
        login_res = await test_client.post(
            "/api/v1/auth/login",
            json={"username": "thuthu1", "password": "pass1234"},
        )
        assert login_res.status_code == 200

        # Librarian lacks YC11 -> 403.
        forbidden_yc11 = await test_client.get("/api/v1/_test/yc11-only")
        assert forbidden_yc11.status_code == 403
        assert forbidden_yc11.json()["message"] == Messages.FORBIDDEN

        # Librarian initially has YC7 + YC9 and YC3/YC6 -> 200.
        assert (await test_client.get("/api/v1/_test/yc7-and-yc9")).status_code == 200
        assert (await test_client.get("/api/v1/_test/any-reader-lookup")).status_code == 200

        # Revoke YC9 in DB without logging out -> next call immediately returns 403!
        await db_session.execute(
            delete(GroupPermission).where(
                GroupPermission.group_id == librarian_group.id,
                GroupPermission.function_id == FunctionId.HANDLE_LOST_DAMAGED.value,
            )
        )
        await db_session.commit()

        revoked_res = await test_client.get("/api/v1/_test/yc7-and-yc9")
        assert revoked_res.status_code == 403
        assert revoked_res.json()["message"] == Messages.FORBIDDEN


async def test_change_password_validation_and_no_trimming(client: AsyncClient) -> None:
    """Verify MH03 password rules: old password check, >= 6 chars, non-blank, never trimmed."""
    settings = get_settings()

    await client.post(
        "/api/v1/auth/login",
        json={
            "username": settings.default_admin_username,
            "password": settings.default_admin_password,
        },
    )

    # Wrong old password -> 400.
    bad_old = await client.put(
        "/api/v1/auth/change-password",
        json={"old_password": "wrong_old", "new_password": "newpass123"},
    )
    assert bad_old.status_code == 400
    assert bad_old.json()["message"] == Messages.OLD_PASSWORD_INCORRECT

    # Too short -> 400.
    short_new = await client.put(
        "/api/v1/auth/change-password",
        json={"old_password": settings.default_admin_password, "new_password": "12345"},
    )
    assert short_new.status_code == 400

    # All whitespace (>= 6 spaces) -> 400.
    blank_new = await client.put(
        "/api/v1/auth/change-password",
        json={"old_password": settings.default_admin_password, "new_password": "      "},
    )
    assert blank_new.status_code == 400

    # Password with leading/trailing spaces MUST NOT be trimmed.
    padded_password = "  pass 123  "
    ok_res = await client.put(
        "/api/v1/auth/change-password",
        json={
            "old_password": settings.default_admin_password,
            "new_password": padded_password,
        },
    )
    assert ok_res.status_code == 200
    assert ok_res.json()["message"] == Messages.CHANGE_PASSWORD_SUCCESS

    await client.post("/api/v1/auth/logout")

    # Trimmed version must fail; exact untrimmed password succeeds.
    trimmed_fail = await client.post(
        "/api/v1/auth/login",
        json={"username": settings.default_admin_username, "password": padded_password.strip()},
    )
    assert trimmed_fail.status_code == 401

    exact_ok = await client.post(
        "/api/v1/auth/login",
        json={"username": settings.default_admin_username, "password": padded_password},
    )
    assert exact_ok.status_code == 200
