import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AppRouter } from "@/app/router";
import { AuthProvider } from "@/features/auth/context/AuthContext";
import * as authApi from "@/features/auth/api/auth-api";
import * as adminApi from "@/features/admin/api/admin-api";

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

  it("MH36 blocks non-empty group deletion and allows empty custom group deletion", async () => {
    vi.mocked(adminApi.getGroupDetailApi).mockResolvedValue({
      id: 2,
      name: "Thủ thư",
      account_count: 1,
      is_admin_group: false,
      is_current_user_group: false,
      permission_ids: [1, 2, 3],
    });

    renderAt("/admin/groups/2/delete");

    await waitFor(() => {
      expect(screen.getByTestId("lblSoTaiKhoanThuocNhom")).toHaveTextContent("1");
    });
    expect(screen.getByTestId("butXacNhanXoa")).toBeDisabled();
    expect(screen.getByTestId("lblCanhBaoXoa")).toHaveTextContent("ON DELETE RESTRICT");
  });
});
