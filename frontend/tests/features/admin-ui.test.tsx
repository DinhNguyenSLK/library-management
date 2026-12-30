import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AppRouter } from "@/app/router";
import { AuthProvider } from "@/features/auth/context/AuthContext";
import * as authApi from "@/features/auth/api/auth-api";
import * as adminApi from "@/features/admin/api/admin-api";
import { ApiError } from "@/lib/api-client";

vi.mock("@/features/auth/api/auth-api");
vi.mock("@/features/admin/api/admin-api", async (importOriginal) => {
  const actual = await importOriginal<typeof adminApi>();
  return {
    ...actual,
    listAccountsApi: vi.fn(),
    createAccountApi: vi.fn(),
    getAccountDetailApi: vi.fn(),
    updateAccountApi: vi.fn(),
    deleteAccountApi: vi.fn(),
    listGroupsApi: vi.fn(),
    createGroupApi: vi.fn(),
    getGroupDetailApi: vi.fn(),
    updateGroupPermissionsApi: vi.fn(),
    deleteGroupApi: vi.fn(),
    listFunctionsApi: vi.fn(),
  };
});

const ADMIN_USER: authApi.AuthUser = {
  username: "admin",
  full_name: "Quản trị viên hệ thống",
  group_id: 1,
  group_name: "Quản trị viên",
  permissions: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
};

const ALL_FUNCTIONS: adminApi.SystemFunctionItem[] = Array.from(
  { length: 12 },
  (_, index) => ({
    id: index + 1,
    name: index === 11 ? "Quản lý tài khoản và phân quyền" : `Chức năng ${index + 1}`,
  })
);

function renderAt(path: string) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[path]}>
        <AuthProvider>
          <AppRouter />
        </AuthProvider>
      </MemoryRouter>
    </QueryClientProvider>
  );
}

describe("Phase 2 Accounts & RBAC screens (MH29–MH36)", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(authApi.getMeApi).mockResolvedValue(ADMIN_USER);
    vi.mocked(adminApi.listGroupsApi).mockResolvedValue({
      items: [
        { id: 1, name: "Quản trị viên", account_count: 1, is_admin_group: true },
        { id: 2, name: "Thủ thư", account_count: 1, is_admin_group: false },
        { id: 3, name: "Nhóm rỗng", account_count: 0, is_admin_group: false },
      ],
    });
  });

  it("MH29 filters accounts and disables delete button on the currently logged-in account", async () => {
    vi.mocked(adminApi.listAccountsApi).mockResolvedValue({
      items: [
        {
          username: "admin",
          full_name: "Quản trị viên hệ thống",
          group_id: 1,
          group_name: "Quản trị viên",
          is_self: true,
        },
        {
          username: "thuthu1",
          full_name: "Trần Thị Lan",
          group_id: 2,
          group_name: "Thủ thư",
          is_self: false,
        },
      ],
    });

    renderAt("/admin/accounts");

    await waitFor(() => {
      expect(screen.getByTestId("tblDanhSachTaiKhoan")).toHaveTextContent("thuthu1");
    });

    expect(screen.getByTestId("butXoa-admin")).toBeDisabled();
    expect(screen.getByTestId("butXoa-thuthu1")).not.toBeDisabled();

    fireEvent.change(screen.getByTestId("cboLocNhom"), { target: { value: "2" } });
    expect(screen.getByTestId("tblDanhSachTaiKhoan")).toHaveTextContent("thuthu1");
    expect(screen.getByTestId("tblDanhSachTaiKhoan")).not.toHaveTextContent(
      "Quản trị viên hệ thống"
    );
  });

  it("MH30 rejects forbidden username chars and sends untrimmed password on create", async () => {
    vi.mocked(adminApi.createAccountApi).mockResolvedValue({
      username: "thuthu2",
      full_name: "Lê Văn Hùng",
      group_id: 2,
      group_name: "Thủ thư",
    });
    vi.mocked(adminApi.listAccountsApi).mockResolvedValue({ items: [] });

    renderAt("/admin/accounts/new");

    await waitFor(() => {
      expect(screen.getByTestId("cboNhomNguoiDung")).toHaveTextContent("Thủ thư");
    });

    fireEvent.change(screen.getByTestId("txtHoTen"), { target: { value: "  Lê Văn Hùng  " } });
    fireEvent.change(screen.getByTestId("cboNhomNguoiDung"), { target: { value: "2" } });
    fireEvent.change(screen.getByTestId("txtTenDangNhap"), { target: { value: "bad/user" } });
    fireEvent.change(screen.getByTestId("txtMatKhau"), { target: { value: "  pass12  " } });
    fireEvent.change(screen.getByTestId("txtXacNhanMatKhau"), {
      target: { value: "  pass12  " },
    });

    fireEvent.click(screen.getByTestId("butTaoTaiKhoan"));
    expect(screen.getByTestId("lblThongBao")).toHaveTextContent("không chứa khoảng trắng");
    expect(adminApi.createAccountApi).not.toHaveBeenCalled();

    fireEvent.change(screen.getByTestId("txtTenDangNhap"), { target: { value: "thuthu2" } });
    fireEvent.click(screen.getByTestId("butTaoTaiKhoan"));

    await waitFor(() => {
      expect(adminApi.createAccountApi).toHaveBeenCalledWith({
        full_name: "Lê Văn Hùng",
        group_id: 2,
        username: "thuthu2",
        password: "  pass12  ",
      });
    });
  });

  it("MH31 locks group & hides password reset when editing self, and syncs auth header", async () => {
    vi.mocked(adminApi.getAccountDetailApi).mockResolvedValue({
      username: "admin",
      full_name: "Quản trị viên hệ thống",
      group_id: 1,
      group_name: "Quản trị viên",
      is_self: true,
      is_last_admin: true,
    });
    vi.mocked(adminApi.updateAccountApi).mockResolvedValue({
      username: "admin",
      full_name: "Quản trị viên mới",
      group_id: 1,
      group_name: "Quản trị viên",
    });
    vi.mocked(adminApi.listAccountsApi).mockResolvedValue({ items: [] });

    renderAt("/admin/accounts/admin/edit");

    await waitFor(() => {
      expect(screen.getByTestId("lblTenDangNhap")).toHaveTextContent("admin");
    });

    expect(screen.getByTestId("cboNhomNguoiDung")).toBeDisabled();
    expect(screen.queryByTestId("txtMatKhauMoi")).not.toBeInTheDocument();

    fireEvent.change(screen.getByTestId("txtHoTen"), {
      target: { value: "Quản trị viên mới" },
    });
    fireEvent.click(screen.getByTestId("butLuuCapNhat"));

    await waitFor(() => {
      expect(adminApi.updateAccountApi).toHaveBeenCalledWith("admin", {
        full_name: "Quản trị viên mới",
        group_id: 1,
      });
    });
    // `refreshUser` calls `getMeApi` a second time to update header immediately.
    expect(authApi.getMeApi).toHaveBeenCalledTimes(2);
  });

  it("MH32 disables deletion for the last Admin account", async () => {
    vi.mocked(adminApi.getAccountDetailApi).mockResolvedValue({
      username: "admin_other",
      full_name: "Quản trị viên cuối",
      group_id: 1,
      group_name: "Quản trị viên",
      is_self: false,
      is_last_admin: true,
    });

    renderAt("/admin/accounts/admin_other/delete");

    await waitFor(() => {
      expect(screen.getByTestId("lblTenDangNhap")).toHaveTextContent("admin_other");
    });
    expect(screen.getByTestId("lblCanhBaoXoa")).toHaveTextContent(
      "Quản trị viên cuối cùng"
    );
    expect(screen.getByTestId("butXacNhanXoa")).toBeDisabled();
  });

  it("MH33 & MH35 protect Admin group deletion and lock YC12 even when clicking Deselect All", async () => {
    vi.mocked(adminApi.listFunctionsApi).mockResolvedValue({ items: ALL_FUNCTIONS });
    vi.mocked(adminApi.getGroupDetailApi).mockResolvedValue({
      id: 1,
      name: "Quản trị viên",
      account_count: 1,
      is_admin_group: true,
      is_current_user_group: true,
      permission_ids: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
    });
    vi.mocked(adminApi.updateGroupPermissionsApi).mockResolvedValue({
      id: 1,
      name: "Quản trị viên",
      permission_ids: [12],
      message: "Cập nhật phân quyền nhóm người dùng thành công",
    });

    renderAt("/admin/groups");

    await waitFor(() => {
      expect(screen.getByTestId("tblDanhSachNhom")).toHaveTextContent("Quản trị viên");
    });
    expect(screen.getByTestId("butXoaNhom-1")).toBeDisabled();
    expect(screen.getByTestId("butXoaNhom-3")).not.toBeDisabled();

    // Open MH35 for Admin group.
    fireEvent.click(screen.getByTestId("butPhanQuyen-1"));
    await waitFor(() => {
      expect(screen.getByTestId("lblTenNhom")).toHaveTextContent("Quản trị viên");
    });

    const yc12Checkbox = screen.getByTestId("chkChucNang-12");
    expect(yc12Checkbox).toBeChecked();
    expect(yc12Checkbox).toBeDisabled();

    // Clicking "Bỏ chọn tất cả" unchecks YC1..YC11 but preserves locked YC12!
    fireEvent.click(screen.getByTestId("butBoChonTatCa"));
    expect(screen.getByTestId("chkChucNang-1")).not.toBeChecked();
    expect(yc12Checkbox).toBeChecked();

    fireEvent.click(screen.getByTestId("butLuuPhanQuyen"));
    await waitFor(() => {
      expect(adminApi.updateGroupPermissionsApi).toHaveBeenCalledWith(1, [12]);
    });
    // Saving caller's own group triggers immediate auth permission resync.
    expect(authApi.getMeApi).toHaveBeenCalledTimes(2);
  });

  it("MH36 blocks non-empty group deletion and deletes empty custom group cleanly", async () => {
    vi.mocked(adminApi.getGroupDetailApi)
      .mockResolvedValueOnce({
        id: 2,
        name: "Thủ thư",
        account_count: 1,
        is_admin_group: false,
        is_current_user_group: false,
        permission_ids: [1, 2, 3],
      })
      .mockResolvedValueOnce({
        id: 3,
        name: "Nhóm rỗng",
        account_count: 0,
        is_admin_group: false,
        is_current_user_group: false,
        permission_ids: [],
      });
    vi.mocked(adminApi.deleteGroupApi).mockResolvedValue({
      message: "Xóa nhóm người dùng thành công",
    });

    // Non-empty group 2 is blocked by ON DELETE RESTRICT.
    const blockedRender = renderAt("/admin/groups/2/delete");

    await waitFor(() => {
      expect(screen.getByTestId("lblSoTaiKhoanThuocNhom")).toHaveTextContent("1");
    });
    expect(screen.getByTestId("butXacNhanXoa")).toBeDisabled();
    expect(screen.getByTestId("lblCanhBaoXoa")).toHaveTextContent(
      "đang có tài khoản trực thuộc"
    );
    blockedRender.unmount();

    // Empty custom group 3 enables delete, calls deleteGroupApi(3), and redirects to MH33 with flash.
    renderAt("/admin/groups/3/delete");

    await waitFor(() => {
      expect(screen.getByTestId("lblSoTaiKhoanThuocNhom")).toHaveTextContent("0");
    });
    expect(screen.getByTestId("butXacNhanXoa")).not.toBeDisabled();

    fireEvent.click(screen.getByTestId("butXacNhanXoa"));

    await waitFor(() => {
      expect(adminApi.deleteGroupApi).toHaveBeenCalledWith(3);
      expect(screen.getByTestId("tblDanhSachNhom")).toBeInTheDocument();
      expect(screen.getByTestId("lblThongBao")).toHaveTextContent(
        "Xóa nhóm người dùng thành công"
      );
    });
  });

  it("MH34 creates user group with M1/H1 whitespace collapse, default 0 perms, and handles 409 duplicate error", async () => {
    const nfdGroup = "  Nho\u0301m   Kie\u0302\u0309m   Toa\u0301n  ";
    const nfcGroup = "Nhóm Kiểm Toán";

    vi.mocked(adminApi.listFunctionsApi).mockResolvedValue({ items: ALL_FUNCTIONS });
    vi.mocked(adminApi.createGroupApi)
      .mockRejectedValueOnce(
        new ApiError(409, "GROUP_DUPLICATE", "Tên nhóm người dùng đã tồn tại")
      )
      .mockResolvedValueOnce({
        id: 4,
        name: nfcGroup,
        account_count: 0,
        permission_ids: [],
      });

    renderAt("/admin/groups/new");

    await waitFor(() => {
      expect(screen.getByTestId("lblGhiChuQuyen")).toBeInTheDocument();
      expect(screen.getByTestId("chkChucNang-1")).not.toBeChecked();
    });

    // Duplicate group 409 shows error banner on MH34 without redirecting.
    fireEvent.change(screen.getByTestId("txtTenNhom"), {
      target: { value: "Thủ thư" },
    });
    fireEvent.click(screen.getByTestId("butTaoNhom"));

    await waitFor(() => {
      expect(screen.getByTestId("lblThongBao")).toHaveTextContent(
        "Tên nhóm người dùng đã tồn tại"
      );
    });

    // Valid name with NFD + extra internal spaces -> normalized to NFC single-spaced -> redirects to MH33.
    fireEvent.change(screen.getByTestId("txtTenNhom"), {
      target: { value: nfdGroup },
    });
    fireEvent.click(screen.getByTestId("butTaoNhom"));

    await waitFor(() => {
      expect(adminApi.createGroupApi).toHaveBeenCalledWith(nfcGroup, []);
      expect(screen.getByTestId("tblDanhSachNhom")).toBeInTheDocument();
      expect(screen.getByTestId("lblThongBao")).toHaveTextContent(
        "Đã thêm nhóm người dùng mới"
      );
    });
  });

  it("MH34 lets admin select initial permissions, toggle all/none, preserves selection on error, and submits sorted IDs", async () => {
    vi.mocked(adminApi.listFunctionsApi).mockResolvedValue({ items: ALL_FUNCTIONS });
    vi.mocked(adminApi.createGroupApi)
      .mockRejectedValueOnce(
        new ApiError(409, "DUPLICATE_GROUP_NAME", "Tên nhóm người dùng đã tồn tại")
      )
      .mockResolvedValueOnce({
        id: 5,
        name: "Nhóm Lưu Thông",
        account_count: 0,
        permission_ids: [3, 5, 10],
      });

    renderAt("/admin/groups/new");

    await waitFor(() => {
      expect(screen.getByTestId("chkChucNang-12")).toBeInTheDocument();
    });

    // Select All checks all 12 (including YC12, unlocked on MH34); Deselect All clears all 12.
    fireEvent.click(screen.getByTestId("butChonTatCa"));
    expect(screen.getByTestId("chkChucNang-1")).toBeChecked();
    expect(screen.getByTestId("chkChucNang-12")).toBeChecked();
    expect(screen.getByTestId("chkChucNang-12")).not.toBeDisabled();

    fireEvent.click(screen.getByTestId("butBoChonTatCa"));
    expect(screen.getByTestId("chkChucNang-1")).not.toBeChecked();
    expect(screen.getByTestId("chkChucNang-12")).not.toBeChecked();

    // Check unsorted set [10, 3, 5], trigger 409 error -> checked boxes stay preserved!
    fireEvent.click(screen.getByTestId("chkChucNang-10"));
    fireEvent.click(screen.getByTestId("chkChucNang-3"));
    fireEvent.click(screen.getByTestId("chkChucNang-5"));

    fireEvent.change(screen.getByTestId("txtTenNhom"), { target: { value: "Thủ thư" } });
    fireEvent.click(screen.getByTestId("butTaoNhom"));

    await waitFor(() => {
      expect(screen.getByTestId("lblThongBao")).toHaveTextContent(
        "Tên nhóm người dùng đã tồn tại"
      );
    });
    expect(screen.getByTestId("chkChucNang-3")).toBeChecked();
    expect(screen.getByTestId("chkChucNang-5")).toBeChecked();
    expect(screen.getByTestId("chkChucNang-10")).toBeChecked();

    // Fix group name -> submits sorted `[3, 5, 10]` and returns to MH33.
    fireEvent.change(screen.getByTestId("txtTenNhom"), {
      target: { value: "  Nhóm   Lưu   Thông  " },
    });
    fireEvent.click(screen.getByTestId("butTaoNhom"));

    await waitFor(() => {
      expect(adminApi.createGroupApi).toHaveBeenLastCalledWith(
        "Nhóm Lưu Thông",
        [3, 5, 10]
      );
      expect(screen.getByTestId("tblDanhSachNhom")).toBeInTheDocument();
    });
  });

  it("MH34 handles GET /functions failure with retry button and still allows 0-permission fallback", async () => {
    vi.mocked(adminApi.listFunctionsApi)
      .mockRejectedValueOnce(new ApiError(500, "INTERNAL_ERROR", "Lỗi tải danh sách chức năng"))
      .mockResolvedValueOnce({ items: ALL_FUNCTIONS });
    vi.mocked(adminApi.createGroupApi).mockResolvedValue({
      id: 6,
      name: "Nhóm Phục Hồi",
      account_count: 0,
      permission_ids: [5],
    });

    renderAt("/admin/groups/new");

    await waitFor(() => {
      expect(screen.getByTestId("lblLoiTaiChucNang")).toHaveTextContent(
        "Lỗi tải danh sách chức năng"
      );
    });
    expect(screen.getByTestId("butChonTatCa")).toBeDisabled();
    expect(screen.getByTestId("butTaoNhom")).not.toBeDisabled();

    // Click Retry -> loads all 12 checkboxes cleanly.
    fireEvent.click(screen.getByTestId("butThuTaiLaiChucNang"));

    await waitFor(() => {
      expect(screen.getByTestId("chkChucNang-5")).toBeInTheDocument();
    });
    expect(screen.queryByTestId("lblLoiTaiChucNang")).not.toBeInTheDocument();

    fireEvent.change(screen.getByTestId("txtTenNhom"), {
      target: { value: "Nhóm Phục Hồi" },
    });
    fireEvent.click(screen.getByTestId("chkChucNang-5"));
    fireEvent.click(screen.getByTestId("butTaoNhom"));

    await waitFor(() => {
      expect(adminApi.createGroupApi).toHaveBeenCalledWith("Nhóm Phục Hồi", [5]);
    });
  });

  it("MH30 rejects '.', '..', backslash usernames (M2) and >128-char passwords (M5)", async () => {
    renderAt("/admin/accounts/new");

    await waitFor(() => {
      expect(screen.getByTestId("cboNhomNguoiDung")).toHaveTextContent("Thủ thư");
    });

    fireEvent.change(screen.getByTestId("txtHoTen"), { target: { value: "Nguyễn Văn X" } });
    fireEvent.change(screen.getByTestId("cboNhomNguoiDung"), { target: { value: "2" } });
    fireEvent.change(screen.getByTestId("txtMatKhau"), { target: { value: "validpass1" } });
    fireEvent.change(screen.getByTestId("txtXacNhanMatKhau"), {
      target: { value: "validpass1" },
    });

    for (const badUsername of [".", "..", "a\\b"]) {
      fireEvent.change(screen.getByTestId("txtTenDangNhap"), {
        target: { value: badUsername },
      });
      fireEvent.click(screen.getByTestId("butTaoTaiKhoan"));
      expect(screen.getByTestId("lblThongBao")).toHaveTextContent("không phải \".\" hay \"..\"");
    }
    expect(adminApi.createAccountApi).not.toHaveBeenCalled();

    // Valid username + >128-char password rejected client-side (M5).
    const overLong = "p".repeat(129);
    fireEvent.change(screen.getByTestId("txtTenDangNhap"), {
      target: { value: "staff_ok" },
    });
    fireEvent.change(screen.getByTestId("txtMatKhau"), { target: { value: overLong } });
    fireEvent.change(screen.getByTestId("txtXacNhanMatKhau"), {
      target: { value: overLong },
    });
    fireEvent.click(screen.getByTestId("butTaoTaiKhoan"));

    expect(screen.getByTestId("lblThongBao")).toHaveTextContent(
      "không được vượt quá 128 ký tự"
    );
    expect(adminApi.createAccountApi).not.toHaveBeenCalled();
  });

  it("MH31 refreshes group dropdown on 404 GROUP_NOT_FOUND and locks dropdown on 409 LAST_ADMIN_PROTECTED (LOW)", async () => {
    vi.mocked(adminApi.listGroupsApi)
      .mockResolvedValueOnce({
        items: [
          { id: 1, name: "Quản trị viên", account_count: 2, is_admin_group: true },
          { id: 2, name: "Thủ thư", account_count: 1, is_admin_group: false },
          { id: 3, name: "Nhóm sắp xóa", account_count: 0, is_admin_group: false },
        ],
      })
      .mockResolvedValueOnce({
        items: [
          { id: 1, name: "Quản trị viên", account_count: 2, is_admin_group: true },
          { id: 2, name: "Thủ thư", account_count: 1, is_admin_group: false },
        ],
      });
    vi.mocked(adminApi.getAccountDetailApi).mockResolvedValue({
      username: "admin2",
      full_name: "Quản trị viên 2",
      group_id: 1,
      group_name: "Quản trị viên",
      is_self: false,
      is_last_admin: false,
    });
    vi.mocked(adminApi.updateAccountApi)
      .mockRejectedValueOnce(
        new ApiError(404, "GROUP_NOT_FOUND", "Nhóm người dùng không tồn tại")
      )
      .mockRejectedValueOnce(
        new ApiError(
          409,
          "LAST_ADMIN_PROTECTED",
          "Không thể thay đổi nhóm của tài khoản Quản trị viên cuối cùng"
        )
      );

    renderAt("/admin/accounts/admin2/edit");

    await waitFor(() => {
      expect(screen.getByTestId("cboNhomNguoiDung")).toHaveValue("1");
    });

    // Choose group 3 -> 404 GROUP_NOT_FOUND refreshes dropdown and removes group 3.
    fireEvent.change(screen.getByTestId("cboNhomNguoiDung"), { target: { value: "3" } });
    fireEvent.click(screen.getByTestId("butLuuCapNhat"));

    await waitFor(() => {
      expect(screen.getByTestId("lblThongBao")).toHaveTextContent(
        "Nhóm người dùng không tồn tại"
      );
      expect(adminApi.listGroupsApi).toHaveBeenCalledTimes(2);
    });
    expect(screen.getByTestId("cboNhomNguoiDung")).not.toHaveTextContent("Nhóm sắp xóa");
    expect(screen.getByTestId("cboNhomNguoiDung")).toHaveValue("");

    // Choose group 2 -> 409 LAST_ADMIN_PROTECTED reverts selection to 1 and locks dropdown!
    fireEvent.change(screen.getByTestId("cboNhomNguoiDung"), { target: { value: "2" } });
    fireEvent.click(screen.getByTestId("butLuuCapNhat"));

    await waitFor(() => {
      expect(screen.getByTestId("lblThongBao")).toHaveTextContent(
        "Quản trị viên cuối cùng"
      );
      expect(screen.getByTestId("cboNhomNguoiDung")).toBeDisabled();
      expect(screen.getByTestId("cboNhomNguoiDung")).toHaveValue("1");
    });
  });

  it("MH35 hides info/warning Alert while loading and on load error (LOW)", async () => {
    let rejectGroupDetail!: (reason?: unknown) => void;
    const pendingGroupDetail = new Promise<adminApi.UserGroupDetail>((_, reject) => {
      rejectGroupDetail = reject;
    });
    vi.mocked(adminApi.listFunctionsApi).mockResolvedValue({ items: ALL_FUNCTIONS });
    vi.mocked(adminApi.getGroupDetailApi).mockReturnValue(pendingGroupDetail);

    renderAt("/admin/groups/2/permissions");

    await waitFor(() => {
      expect(screen.getByTestId("chkChucNang")).toBeInTheDocument();
    });

    // While loading: neither yc12LockNotice nor emptyPermsAllowedNote is rendered.
    expect(
      screen.queryByText("Tài khoản thuộc nhóm chưa được cấp quyền", {
        exact: false,
      })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText("luôn được giữ cố định", { exact: false })
    ).not.toBeInTheDocument();

    // After load error (500): error Alert appears, info/warning Alert stays hidden.
    rejectGroupDetail(new ApiError(500, "INTERNAL_ERROR", "Lỗi tải nhóm người dùng"));

    await waitFor(() => {
      expect(screen.getByTestId("lblThongBao")).toHaveTextContent(
        "Lỗi tải nhóm người dùng"
      );
    });
    expect(
      screen.queryByText("Tài khoản thuộc nhóm chưa được cấp quyền", {
        exact: false,
      })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText("luôn được giữ cố định", { exact: false })
    ).not.toBeInTheDocument();
  });
});
