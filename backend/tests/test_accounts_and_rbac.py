"""Integration & concurrency tests for YC12: Accounts (MH29–MH32) & Groups/RBAC (MH33–MH36)."""

import asyncio
import unicodedata

from httpx import ASGITransport, AsyncClient
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.pool import NullPool

from app.core.config import get_settings
from app.core.constants import FunctionId, Messages, SystemGroupName
from app.core.errors import AppError
from app.core.security import hash_password
from app.models import GroupPermission, UserAccount, UserGroup
from app.services import admin_service
from app.services.auth_service import CurrentUser
from tests.helpers import login_admin as _login_admin


async def test_yc12_endpoints_forbidden_for_librarian(
    client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    """All YC12 endpoints must reject a Librarian account with HTTP 403."""
    librarian_group = await db_session.scalar(
        select(UserGroup).where(UserGroup.name == SystemGroupName.LIBRARIAN.value)
    )
    assert librarian_group is not None
    db_session.add(
        UserAccount(
            username="thuthu_no_yc12",
            group_id=librarian_group.id,
            full_name="Phạm Văn Bảo",
            password_hash=hash_password("secret123"),
        )
    )
    await db_session.commit()

    await client.post(
        "/api/v1/auth/login",
        json={"username": "thuthu_no_yc12", "password": "secret123"},
    )
    assert (await client.get("/api/v1/accounts")).status_code == 403
    assert (await client.get("/api/v1/groups")).status_code == 403
    assert (await client.get("/api/v1/functions")).status_code == 403


async def test_accounts_full_lifecycle_self_guards_and_last_admin(
    client: AsyncClient,
) -> None:
    """Verify MH29–MH32: create, filter, self-guards, password reset, and last-Admin protection."""
    await _login_admin(client)
    settings = get_settings()
    admin_username = settings.default_admin_username

    # List initially contains only default admin with is_self=True.
    list_res = await client.get("/api/v1/accounts")
    assert list_res.status_code == 200
    items = list_res.json()["items"]
    assert len(items) == 1
    assert items[0]["username"] == admin_username
    assert items[0]["is_self"] is True

    # Detail for sole admin reports is_self=True and is_last_admin=True.
    self_detail = await client.get(f"/api/v1/accounts/{admin_username}")
    assert self_detail.status_code == 200
    assert self_detail.json()["is_self"] is True
    assert self_detail.json()["is_last_admin"] is True

    # Self-guards on PUT & DELETE.
    self_group_change = await client.put(
        f"/api/v1/accounts/{admin_username}",
        json={"full_name": "Admin Mới", "group_id": 2},
    )
    assert self_group_change.status_code == 400

    self_pwd_reset = await client.put(
        f"/api/v1/accounts/{admin_username}",
        json={"full_name": "Admin Mới", "group_id": 1, "new_password": "newpassword"},
    )
    assert self_pwd_reset.status_code == 400

    self_delete = await client.delete(f"/api/v1/accounts/{admin_username}")
    assert self_delete.status_code == 400
    assert self_delete.json()["message"] == Messages.ACCOUNT_SELF_DELETE

    # Self full_name update succeeds and updates live /auth/me immediately.
    self_rename = await client.put(
        f"/api/v1/accounts/{admin_username}",
        json={"full_name": "  Quản trị viên trưởng  ", "group_id": 1},
    )
    assert self_rename.status_code == 200
    assert self_rename.json()["full_name"] == "Quản trị viên trưởng"
    me_res = await client.get("/api/v1/auth/me")
    assert me_res.json()["full_name"] == "Quản trị viên trưởng"

    # MH30 validation: forbidden chars, spaces, short/blank password, unknown group.
    for bad_user in ("has space", "bad/slash", "bad?q", "bad#h", "bad%p", "", "a" * 51):
        bad_res = await client.post(
            "/api/v1/accounts",
            json={
                "full_name": "Test User",
                "group_id": 2,
                "username": bad_user,
                "password": "password123",
            },
        )
        assert bad_res.status_code == 400

    assert (
        await client.post(
            "/api/v1/accounts",
            json={
                "full_name": "Test User",
                "group_id": 2,
                "username": "valid_user",
                "password": "      ",
            },
        )
    ).status_code == 400

    assert (
        await client.post(
            "/api/v1/accounts",
            json={
                "full_name": "Test User",
                "group_id": 999,
                "username": "valid_user",
                "password": "password123",
            },
        )
    ).status_code == 404

    # Create a Librarian account with untrimmed padded password.
    create_lib = await client.post(
        "/api/v1/accounts",
        json={
            "full_name": "  Trần Thị Thủ Thư  ",
            "group_id": 2,
            "username": "thuthu.a",
            "password": "  libpass  ",
        },
    )
    assert create_lib.status_code == 201
    assert create_lib.json()["full_name"] == "Trần Thị Thủ Thư"
    assert create_lib.json()["group_name"] == SystemGroupName.LIBRARIAN.value

    # Duplicate username -> 409.
    dup_res = await client.post(
        "/api/v1/accounts",
        json={
            "full_name": "Dup",
            "group_id": 2,
            "username": "thuthu.a",
            "password": "password123",
        },
    )
    assert dup_res.status_code == 409

    # Filter by keyword & group.
    filtered = await client.get("/api/v1/accounts", params={"q": "thủ thư", "group_id": 2})
    assert filtered.status_code == 200
    assert [row["username"] for row in filtered.json()["items"]] == ["thuthu.a"]

    # Reset other account's password & promote to Admin, then demote back, then delete.
    reset_res = await client.put(
        "/api/v1/accounts/thuthu.a",
        json={"full_name": "Trần Thị Cập Nhật", "group_id": 1, "new_password": "  reset99  "},
    )
    assert reset_res.status_code == 200
    assert reset_res.json()["group_id"] == 1

    # Now there are 2 admins -> neither is last admin.
    d1 = await client.get(f"/api/v1/accounts/{admin_username}")
    d2 = await client.get("/api/v1/accounts/thuthu.a")
    assert d1.json()["is_last_admin"] is False
    assert d2.json()["is_last_admin"] is False

    # Demote thuthu.a back to Librarian, then delete cleanly.
    demote_res = await client.put(
        "/api/v1/accounts/thuthu.a",
        json={"full_name": "Trần Thị Cập Nhật", "group_id": 2},
    )
    assert demote_res.status_code == 200

    del_res = await client.delete("/api/v1/accounts/thuthu.a")
    assert del_res.status_code == 200
    assert del_res.json()["message"] == Messages.ACCOUNT_DELETE_SUCCESS
    assert (await client.get("/api/v1/accounts/thuthu.a")).status_code == 404


async def test_groups_and_permissions_lifecycle_locks_and_cascade(
    client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    """Verify MH33–MH36: 12 functions, 0-perm creation, YC12 locks, RESTRICT & CASCADE."""
    await _login_admin(client)

    # GET /functions returns 1..12.
    funcs_res = await client.get("/api/v1/functions")
    assert funcs_res.status_code == 200
    funcs = funcs_res.json()["items"]
    assert len(funcs) == 12
    assert [f["id"] for f in funcs] == list(range(1, 13))

    # Case-insensitive duplicate group name rejected (409).
    dup_group = await client.post("/api/v1/groups", json={"name": "  quản trị viên  "})
    assert dup_group.status_code == 409

    # Create custom group -> starts with 0 permissions & 0 accounts.
    new_group = await client.post("/api/v1/groups", json={"name": "Thực tập sinh"})
    assert new_group.status_code == 201
    gid = new_group.json()["id"]
    assert new_group.json()["account_count"] == 0

    g_detail = await client.get(f"/api/v1/groups/{gid}")
    assert g_detail.status_code == 200
    assert g_detail.json()["permission_ids"] == []
    assert g_detail.json()["is_admin_group"] is False
    assert g_detail.json()["is_current_user_group"] is False

    # Assign deduplicated permissions (YC5, YC10) then allow clearing to [].
    put_perms = await client.put(
        f"/api/v1/groups/{gid}/permissions",
        json={"permission_ids": [10, 5, 5]},
    )
    assert put_perms.status_code == 200
    assert put_perms.json()["permission_ids"] == [5, 10]
    assert put_perms.json()["message"] == Messages.GROUP_PERMISSIONS_UPDATE_SUCCESS

    # Unknown function ID -> 400.
    bad_fn = await client.put(
        f"/api/v1/groups/{gid}/permissions",
        json={"permission_ids": [1, 999]},
    )
    assert bad_fn.status_code == 400

    # Admin group cannot lose YC12.
    admin_drop_yc12 = await client.put(
        "/api/v1/groups/1/permissions",
        json={"permission_ids": list(range(1, 12))},
    )
    assert admin_drop_yc12.status_code == 400
    assert admin_drop_yc12.json()["message"] == Messages.GROUP_ADMIN_YC12_REQUIRED

    # Caller's own custom group with YC12 also cannot revoke its own YC12.
    self_mgr_group = await client.post("/api/v1/groups", json={"name": "Quản lý phân quyền"})
    assert self_mgr_group.status_code == 201
    self_mgr_gid = self_mgr_group.json()["id"]
    assert (
        await client.put(
            f"/api/v1/groups/{self_mgr_gid}/permissions",
            json={"permission_ids": [12]},
        )
    ).status_code == 200
    assert (
        await client.post(
            "/api/v1/accounts",
            json={
                "full_name": "Quản lý tự giữ quyền",
                "group_id": self_mgr_gid,
                "username": "self_mgr",
                "password": "password123",
            },
        )
    ).status_code == 201
    await client.post(
        "/api/v1/auth/login",
        json={"username": "self_mgr", "password": "password123"},
    )
    self_drop = await client.put(
        f"/api/v1/groups/{self_mgr_gid}/permissions",
        json={"permission_ids": []},
    )
    assert self_drop.status_code == 400
    assert self_drop.json()["message"] == Messages.GROUP_SELF_YC12_REQUIRED

    # Non-admin, non-self group CAN be cleared to empty permissions [].
    clear_custom = await client.put(
        f"/api/v1/groups/{gid}/permissions",
        json={"permission_ids": []},
    )
    assert clear_custom.status_code == 200
    assert clear_custom.json()["permission_ids"] == []

    # Re-login as default admin to finish cleanup & RESTRICT/CASCADE assertions.
    await _login_admin(client)
    assert (await client.delete("/api/v1/accounts/self_mgr")).status_code == 200
    assert (await client.delete(f"/api/v1/groups/{self_mgr_gid}")).status_code == 200

    # Re-assign permissions to custom group so CASCADE deletion is verified below.
    assert (
        await client.put(
            f"/api/v1/groups/{gid}/permissions",
            json={"permission_ids": [5, 10]},
        )
    ).status_code == 200

    # Deleting Admin group -> 400.
    assert (await client.delete("/api/v1/groups/1")).status_code == 400

    # Group with an account cannot be deleted (ON DELETE RESTRICT -> 409 + account_count).
    await client.post(
        "/api/v1/accounts",
        json={
            "full_name": "Thực tập A",
            "group_id": gid,
            "username": "intern1",
            "password": "password123",
        },
    )
    restricted_del = await client.delete(f"/api/v1/groups/{gid}")
    assert restricted_del.status_code == 409
    assert restricted_del.json()["message"] == Messages.GROUP_DELETE_RESTRICTED
    assert restricted_del.json()["details"]["account_count"] == 1

    # Remove the account, then delete the group -> succeeds & cascades PHANQUYEN!
    assert (await client.delete("/api/v1/accounts/intern1")).status_code == 200
    ok_del = await client.delete(f"/api/v1/groups/{gid}")
    assert ok_del.status_code == 200
    assert ok_del.json()["message"] == Messages.GROUP_DELETE_SUCCESS

    remaining_perms = await db_session.scalar(
        select(func.count()).where(GroupPermission.group_id == gid)
    )
    assert remaining_perms == 0


async def test_concurrent_last_admin_deletes_preserve_at_least_one_admin(
    migrate_test_database: str,
    db_session: AsyncSession,
) -> None:
    """Two simultaneous delete operations on the final two Admins must allow only ONE."""
    # Add a second Admin and a separate YC12 manager group acting as the caller.
    manager_group = UserGroup(name="Điều phối hệ thống")
    db_session.add(manager_group)
    await db_session.flush()
    db_session.add(
        GroupPermission(
            group_id=manager_group.id,
            function_id=FunctionId.MANAGE_ACCOUNTS_RBAC.value,
        )
    )
    db_session.add_all(
        [
            UserAccount(
                username="admin2",
                group_id=1,
                full_name="Quản trị viên 2",
                password_hash=hash_password("admin2pass"),
            ),
            UserAccount(
                username="caller_mgr",
                group_id=manager_group.id,
                full_name="Điều phối viên",
                password_hash=hash_password("mgrpass123"),
            ),
        ]
    )
    await db_session.commit()

    settings = get_settings()
    caller = CurrentUser(
        username="caller_mgr",
        full_name="Điều phối viên",
        group_id=manager_group.id,
        group_name=manager_group.name,
        permissions=(FunctionId.MANAGE_ACCOUNTS_RBAC.value,),
    )

    engine = create_async_engine(migrate_test_database, poolclass=NullPool)
    session_factory = async_sessionmaker(
        bind=engine,
        class_=AsyncSession,
        expire_on_commit=False,
        autoflush=False,
    )

    async def attempt_delete(target_username: str) -> str:
        async with session_factory() as session:
            try:
                await admin_service.delete_account(session, target_username, caller)
                return "deleted"
            except AppError as exc:
                assert exc.status_code == 409
                assert exc.code == "LAST_ADMIN_PROTECTED"
                return "blocked"

    try:
        results = await asyncio.gather(
            attempt_delete(settings.default_admin_username),
            attempt_delete("admin2"),
        )
        assert sorted(results) == ["blocked", "deleted"]

        async with session_factory() as verify_session:
            remaining_admins = await verify_session.scalar(
                select(func.count()).where(UserAccount.group_id == 1)
            )
            assert remaining_admins == 1
    finally:
        await engine.dispose()


async def test_create_group_with_initial_permissions_edge_cases_and_rbac(
    client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    """Verify MH34 initial permissions: defaults, dedup, live RBAC, validation, and rollback."""
    await _login_admin(client)

    initial_group_count = int(
        (await db_session.scalar(select(func.count()).select_from(UserGroup))) or 0
    )
    initial_perm_count = int(
        (await db_session.scalar(select(func.count()).select_from(GroupPermission))) or 0
    )

    # 1. Omitting `permission_ids` preserves backwards-compatible 0-permission behavior.
    omitted_res = await client.post("/api/v1/groups", json={"name": "Nhóm Mặc Định"})
    assert omitted_res.status_code == 201
    assert omitted_res.json()["permission_ids"] == []
    omitted_gid = omitted_res.json()["id"]
    assert (await client.get(f"/api/v1/groups/{omitted_gid}")).json()["permission_ids"] == []

    # 2. Explicit empty list `[]` also creates a 0-permission group.
    empty_res = await client.post(
        "/api/v1/groups",
        json={"name": "Nhóm Trống Rõ Ràng", "permission_ids": []},
    )
    assert empty_res.status_code == 201
    assert empty_res.json()["permission_ids"] == []
    empty_gid = empty_res.json()["id"]

    # 3. Unsorted & duplicate `permission_ids` are deduplicated, sorted, and persisted atomically.
    created_res = await client.post(
        "/api/v1/groups",
        json={
            "name": "  Nhóm   Tra   Cứu   Báo   Cáo  ",
            "permission_ids": [10, 5, 10, 5],
        },
    )
    assert created_res.status_code == 201
    body = created_res.json()
    assert body["name"] == "Nhóm Tra Cứu Báo Cáo"
    assert body["account_count"] == 0
    assert body["permission_ids"] == [5, 10]
    custom_gid = body["id"]

    detail_res = await client.get(f"/api/v1/groups/{custom_gid}")
    assert detail_res.status_code == 200
    assert detail_res.json()["permission_ids"] == [5, 10]

    # 4. Invalid function IDs (0, negative, >12, int64 overflow) -> 400 with zero orphan rows.
    count_before_invalid = int(
        (await db_session.scalar(select(func.count()).select_from(UserGroup))) or 0
    )
    perms_before_invalid = int(
        (await db_session.scalar(select(func.count()).select_from(GroupPermission))) or 0
    )
    for bad_ids in ([0], [-1], [13], [1, 999], [99_999_999_999_999_999_999]):
        bad_res = await client.post(
            "/api/v1/groups",
            json={"name": "Nhóm Lỗi Quyền", "permission_ids": bad_ids},
        )
        assert bad_res.status_code == 400, f"Expected 400 for {bad_ids}, got {bad_res.status_code}"
        assert bad_res.json()["code"] == "INVALID_FUNCTION_IDS"
        assert bad_res.json()["message"] == Messages.GROUP_FUNCTIONS_INVALID

    # 5. Strict JSON typing & oversized list bounds -> 422 with zero orphan rows.
    for malformed_ids in (
        ["5"],
        [True],
        [1.5],
        [1, None],
        None,
        "5",
        [1] * 101,
    ):
        malformed_res = await client.post(
            "/api/v1/groups",
            json={"name": "Nhóm Sai Kiểu", "permission_ids": malformed_ids},
        )
        assert malformed_res.status_code == 422, f"Expected 422 for {malformed_ids!r}"

    # 6. Duplicate name (case-insensitive & NFD) with valid permissions -> 409, zero orphan perms.
    nfd_dup_name = unicodedata.normalize("NFD", "nhóm tra cứu báo cáo")
    for dup_name in ("  quản trị viên  ", "NHÓM TRA CỨU BÁO CÁO", nfd_dup_name):
        dup_res = await client.post(
            "/api/v1/groups",
            json={"name": dup_name, "permission_ids": [1, 2, 3]},
        )
        assert dup_res.status_code == 409
        assert dup_res.json()["code"] == "DUPLICATE_GROUP_NAME"

    # 7. Invalid group name with valid permissions -> 400/422, zero orphan rows.
    for bad_name in ("   ", "X" * 51, "Bad\x00Name"):
        bad_name_res = await client.post(
            "/api/v1/groups",
            json={"name": bad_name, "permission_ids": [1, 2]},
        )
        assert bad_name_res.status_code in (400, 422)

    assert (
        int((await db_session.scalar(select(func.count()).select_from(UserGroup))) or 0)
        == count_before_invalid
    )
    assert (
        int((await db_session.scalar(select(func.count()).select_from(GroupPermission))) or 0)
        == perms_before_invalid
    )

    # 8. Live RBAC works immediately for an account in the newly created group (no MH35 step).
    acc_res = await client.post(
        "/api/v1/accounts",
        json={
            "full_name": "Nhân viên tra cứu",
            "group_id": custom_gid,
            "username": "viewer_mh34",
            "password": "password123",
        },
    )
    assert acc_res.status_code == 201

    login_viewer = await client.post(
        "/api/v1/auth/login",
        json={"username": "viewer_mh34", "password": "password123"},
    )
    assert login_viewer.status_code == 200
    assert (await client.get("/api/v1/auth/me")).json()["permissions"] == [5, 10]
    assert (await client.get("/api/v1/books/copies")).status_code == 200
    assert (
        await client.get(
            "/api/v1/reports/borrows-by-genre",
            params={"month": 12, "year": 2026},
        )
    ).status_code == 200
    assert (await client.get("/api/v1/readers")).status_code == 403
    assert (
        await client.post("/api/v1/groups", json={"name": "Unauthorized", "permission_ids": [5]})
    ).status_code == 403

    # 9. Creating a custom YC12 group directly on MH34 still enforces self-YC12 lock on MH35.
    await _login_admin(client)
    yc12_res = await client.post(
        "/api/v1/groups",
        json={"name": "Điều phối quyền", "permission_ids": list(range(1, 13))},
    )
    assert yc12_res.status_code == 201
    assert yc12_res.json()["permission_ids"] == list(range(1, 13))
    yc12_gid = yc12_res.json()["id"]

    assert (
        await client.post(
            "/api/v1/accounts",
            json={
                "full_name": "Điều phối viên",
                "group_id": yc12_gid,
                "username": "coord_mh34",
                "password": "password123",
            },
        )
    ).status_code == 201
    assert (
        await client.post(
            "/api/v1/auth/login",
            json={"username": "coord_mh34", "password": "password123"},
        )
    ).status_code == 200
    assert (
        await client.put(
            f"/api/v1/groups/{yc12_gid}/permissions",
            json={"permission_ids": [1, 2, 3]},
        )
    ).status_code == 400

    # 10. Permissions created on MH34 remain fully editable on MH35 and cascade on MH36 delete.
    await _login_admin(client)
    edit_res = await client.put(
        f"/api/v1/groups/{custom_gid}/permissions",
        json={"permission_ids": [1, 5, 10]},
    )
    assert edit_res.status_code == 200
    assert edit_res.json()["permission_ids"] == [1, 5, 10]

    assert (await client.delete("/api/v1/accounts/viewer_mh34")).status_code == 200
    assert (await client.delete("/api/v1/accounts/coord_mh34")).status_code == 200
    for gid_to_del in (omitted_gid, empty_gid, custom_gid, yc12_gid):
        assert (await client.delete(f"/api/v1/groups/{gid_to_del}")).status_code == 200

    # Final DB state returns cleanly to baseline counts with zero leftover `phanquyen` rows.
    assert (
        int((await db_session.scalar(select(func.count()).select_from(UserGroup))) or 0)
        == initial_group_count
    )
    assert (
        int((await db_session.scalar(select(func.count()).select_from(GroupPermission))) or 0)
        == initial_perm_count
    )


async def test_concurrent_create_group_with_permissions_same_name_is_atomic(
    concurrent_app,
) -> None:
    """Two concurrent `POST /groups` with identical case-folded name produce 1x 201 and 1x 409."""
    app, session_factory = concurrent_app

    async def send_create(group_name: str, permission_ids: list[int]) -> tuple[int, dict]:
        async with AsyncClient(
            transport=ASGITransport(app=app),
            base_url="http://testserver",
        ) as c:
            await _login_admin(c)
            res = await c.post(
                "/api/v1/groups",
                json={"name": group_name, "permission_ids": permission_ids},
            )
            return res.status_code, res.json()

    r1, r2 = await asyncio.gather(
        send_create("Nhóm Đua Quyền", [1, 2, 3]),
        send_create("  nhóm   đua   quyền  ", [5, 10]),
    )
    statuses = sorted([r1[0], r2[0]])
    assert statuses == [201, 409], f"Unexpected concurrent statuses: {r1}, {r2}"

    winner_body = r1[1] if r1[0] == 201 else r2[1]
    loser_body = r2[1] if r1[0] == 201 else r1[1]
    assert loser_body["code"] == "DUPLICATE_GROUP_NAME"

    async with session_factory() as verify_db:
        matching_groups = (
            await verify_db.scalars(
                select(UserGroup).where(func.lower(UserGroup.name) == "nhóm đua quyền")
            )
        ).all()
        assert len(matching_groups) == 1
        persisted_perms = sorted(
            (
                await verify_db.scalars(
                    select(GroupPermission.function_id).where(
                        GroupPermission.group_id == matching_groups[0].id
                    )
                )
            ).all()
        )
        assert persisted_perms == winner_body["permission_ids"]
