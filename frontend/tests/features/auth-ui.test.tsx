import { describe, expect, it, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AuthProvider } from "@/features/auth/context/AuthContext";
import { useAuth } from "@/features/auth/context/use-auth";
import { LoginPage } from "@/features/auth/pages/LoginPage";
import { ChangePasswordPage } from "@/features/auth/pages/ChangePasswordPage";
import { DashboardPage } from "@/features/dashboard/pages/DashboardPage";
import { AppShell } from "@/components/layout/AppShell";
import { ProtectedRoute } from "@/app/ProtectedRoute";
import { UI_STRINGS } from "@/constants/ui-strings";
import * as authApi from "@/features/auth/api/auth-api";
import * as dashboardApi from "@/features/dashboard/api/dashboard-api";
import { ApiError } from "@/lib/api-client";

vi.mock("@/features/auth/api/auth-api");
vi.mock("@/features/dashboard/api/dashboard-api");

function RefreshProbePage() {
  const { user, refreshUser } = useAuth();
  return (
    <div>
      <span data-testid="probeUsername">{user?.username ?? "none"}</span>
      <button
        type="button"
        data-testid="butTriggerRefresh"
        onClick={() => void refreshUser()}
      >
        Refresh
      </button>
    </div>
  );
}

function renderAppAt(initialEntry: string) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[initialEntry]}>
        <AuthProvider>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route
              element={
                <ProtectedRoute>
                  <AppShell />
                </ProtectedRoute>
              }
            >
              <Route path="/" element={<DashboardPage />} />
              <Route path="/change-password" element={<ChangePasswordPage />} />
              <Route path="/refresh-probe" element={<RefreshProbePage />} />
            </Route>
          </Routes>
        </AuthProvider>
      </MemoryRouter>
    </QueryClientProvider>
  );
}

describe("Phase 1 UI screens (MH01–MH03)", () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it("MH01 validates credentials, toggles password visibility, and shows generic 401 error", async () => {
    vi.mocked(authApi.getMeApi).mockRejectedValue(
      new ApiError(401, "UNAUTHORIZED", UI_STRINGS.errors.sessionExpired)
    );
    vi.mocked(authApi.loginApi).mockRejectedValue(
      new ApiError(401, "INVALID_CREDENTIALS", "Tên đăng nhập hoặc mật khẩu không đúng")
    );

    renderAppAt("/login");

    await waitFor(() => {
      expect(screen.getByTestId("lblTieuDe")).toHaveTextContent("QUẢN LÝ THƯ VIỆN");
    });

    const usernameInput = screen.getByTestId("txtTenDangNhap");
    const passwordInput = screen.getByTestId("txtMatKhau");
    const toggleBtn = screen.getByTestId("butHienAnMatKhau");
    const submitBtn = screen.getByTestId("butDangNhap");

    expect(passwordInput).toHaveAttribute("type", "password");
    fireEvent.click(toggleBtn);
    expect(passwordInput).toHaveAttribute("type", "text");

    fireEvent.change(usernameInput, { target: { value: "  admin  " } });
    fireEvent.change(passwordInput, { target: { value: "wrongpass" } });
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(screen.getByTestId("lblThongBaoLoi")).toHaveTextContent(
        "Tên đăng nhập hoặc mật khẩu không đúng"
      );
    });
    expect(authApi.loginApi).toHaveBeenCalledWith({
      username: "admin",
      password: "wrongpass",
    });
    // Password field must be cleared and re-masked on 401.
    expect(passwordInput).toHaveValue("");
    expect(passwordInput).toHaveAttribute("type", "password");
  });

  it("MH02 renders permission-gated navigation and dot-formatted KPI cards for Librarian", async () => {
    vi.mocked(authApi.getMeApi).mockResolvedValue({
      username: "thuthu1",
      full_name: "Trần Thị Lan",
      group_id: 2,
      group_name: "Thủ thư",
      permissions: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
    });
    vi.mocked(dashboardApi.getDashboardSummaryApi).mockResolvedValue({
      total_readers: 1250,
      circulating_copies: 4800,
      borrowed_copies: 320,
      overdue_copies: 14,
    });

    renderAppAt("/");

    await waitFor(() => {
      expect(screen.getByTestId("lblNguoiDung")).toHaveTextContent("Trần Thị Lan");
    });

    // Librarian sees YC1-YC10 nav groups and does NOT see YC11/YC12 Admin groups.
    expect(screen.getByTestId("mnuQuanLyDocGia")).toBeInTheDocument();
    expect(screen.getByTestId("mnuQuanLySach")).toBeInTheDocument();
    expect(screen.getByTestId("mnuMuonTraThuPhat")).toBeInTheDocument();
    expect(screen.getByTestId("mnuBaoCao")).toBeInTheDocument();
    expect(screen.queryByTestId("mnuQuiDinh")).not.toBeInTheDocument();
    expect(screen.queryByTestId("mnuTaiKhoanPhanQuyen")).not.toBeInTheDocument();

    // KPI counts formatted with Vietnamese dot separator.
    await waitFor(() => {
      expect(screen.getByTestId("kpiTotalReaders")).toHaveTextContent("1.250");
      expect(screen.getByTestId("kpiCirculatingCopies")).toHaveTextContent("4.800");
      expect(screen.getByTestId("kpiBorrowedCopies")).toHaveTextContent("320");
      expect(screen.getByTestId("kpiOverdueCopies")).toHaveTextContent("14");
    });

    // All 4 shortcut buttons visible for Librarian.
    expect(screen.getByTestId("butLoiTatMuonSach")).toBeInTheDocument();
    expect(screen.getByTestId("butLoiTatTraSach")).toBeInTheDocument();
    expect(screen.getByTestId("butLoiTatTraCuuSach")).toBeInTheDocument();
    expect(screen.getByTestId("butLoiTatTraCuuDocGia")).toBeInTheDocument();
  });

  it("MH03 validates password length (>128 & <6), confirmation mismatch, clears stale red error on fix, and preserves padded password", async () => {
    vi.mocked(authApi.getMeApi).mockResolvedValue({
      username: "admin",
      full_name: "Quản trị viên hệ thống",
      group_id: 1,
      group_name: "Quản trị viên",
      permissions: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
    });
    vi.mocked(authApi.changePasswordApi).mockResolvedValue({
      message: "Đổi mật khẩu thành công",
    });

    renderAppAt("/change-password");

    await waitFor(() => {
      expect(screen.getByTestId("lblTenDangNhap")).toHaveTextContent("admin");
    });

    const oldInput = screen.getByTestId("txtMatKhauCu");
    const newInput = screen.getByTestId("txtMatKhauMoi");
    const confirmInput = screen.getByTestId("txtXacNhanMatKhauMoi");
    const submitBtn = screen.getByTestId("butLuuMatKhau");

    fireEvent.change(oldInput, { target: { value: "admin123" } });

    // Too short (< 6 chars).
    fireEvent.change(newInput, { target: { value: "123" } });
    expect(screen.getByTestId("lblThongBao")).toHaveTextContent("tối thiểu 6 ký tự");

    // Too long (> 128 chars) rejected both inline and on submit.
    const overLong = "a".repeat(129);
    fireEvent.change(newInput, { target: { value: overLong } });
    fireEvent.change(confirmInput, { target: { value: overLong } });
    expect(screen.getByTestId("lblThongBao")).toHaveTextContent(
      "không được vượt quá 128 ký tự"
    );
    fireEvent.click(submitBtn);
    expect(authApi.changePasswordApi).not.toHaveBeenCalled();

    // Explicit password confirmation mismatch -> submit produces red error banner.
    fireEvent.change(newInput, { target: { value: "newpass1" } });
    fireEvent.change(confirmInput, { target: { value: "newpass2" } });
    expect(screen.getByTestId("lblThongBao")).toHaveTextContent(
      "Xác nhận mật khẩu mới không khớp"
    );
    fireEvent.click(submitBtn);
    expect(screen.getByTestId("lblThongBao")).toHaveTextContent(
      "Xác nhận mật khẩu mới không khớp"
    );
    expect(authApi.changePasswordApi).not.toHaveBeenCalled();

    // LOW MH03: fixing mismatch clears stale red error banner immediately.
    fireEvent.change(confirmInput, { target: { value: "newpass1" } });
    expect(screen.queryByTestId("lblThongBao")).not.toBeInTheDocument();

    // Untrimmed padded password transmitted verbatim and fields reset on success.
    fireEvent.change(newInput, { target: { value: "  newpass  " } });
    fireEvent.change(confirmInput, { target: { value: "  newpass  " } });
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(screen.getByTestId("lblThongBao")).toHaveTextContent(
        "Đổi mật khẩu thành công"
      );
    });
    expect(authApi.changePasswordApi).toHaveBeenCalledWith({
      old_password: "admin123",
      new_password: "  newpass  ",
    });
    expect(oldInput).toHaveValue("");
    expect(newInput).toHaveValue("");
    expect(confirmInput).toHaveValue("");
  });

  it("M7 AuthContext.refreshUser preserves session on transient 5xx/network error and redirects to /login on 401", async () => {
    vi.mocked(authApi.getMeApi)
      .mockResolvedValueOnce({
        username: "admin",
        full_name: "Quản trị viên hệ thống",
        group_id: 1,
        group_name: "Quản trị viên",
        permissions: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
      })
      .mockRejectedValueOnce(new ApiError(500, "INTERNAL_ERROR", "Lỗi máy chủ"))
      .mockRejectedValueOnce(
        new ApiError(0, "NETWORK_ERROR", UI_STRINGS.errors.networkError)
      )
      .mockRejectedValueOnce(
        new ApiError(401, "UNAUTHORIZED", UI_STRINGS.errors.sessionExpired)
      );

    renderAppAt("/refresh-probe");

    await waitFor(() => {
      expect(screen.getByTestId("probeUsername")).toHaveTextContent("admin");
    });

    // Transient 500 keeps user logged in without redirecting.
    fireEvent.click(screen.getByTestId("butTriggerRefresh"));
    await waitFor(() => {
      expect(authApi.getMeApi).toHaveBeenCalledTimes(2);
    });
    expect(screen.getByTestId("probeUsername")).toHaveTextContent("admin");
    expect(screen.queryByTestId("txtTenDangNhap")).not.toBeInTheDocument();

    // Transient network failure keeps user logged in without redirecting.
    fireEvent.click(screen.getByTestId("butTriggerRefresh"));
    await waitFor(() => {
      expect(authApi.getMeApi).toHaveBeenCalledTimes(3);
    });
    expect(screen.getByTestId("probeUsername")).toHaveTextContent("admin");

    // 401 clears session and redirects to /login with expired-session flash message.
    fireEvent.click(screen.getByTestId("butTriggerRefresh"));
    await waitFor(() => {
      expect(screen.getByTestId("txtTenDangNhap")).toBeInTheDocument();
      expect(screen.getByTestId("lblThongBaoLoi")).toHaveTextContent(
        "Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại"
      );
    });
  });

  it("MH02 handles logout confirmation modal and renders 0-permission user nav/dashboard cleanly", async () => {
    vi.mocked(authApi.getMeApi).mockResolvedValue({
      username: "guest_staff",
      full_name: "Nhân viên mới",
      group_id: 4,
      group_name: "Chưa phân quyền",
      permissions: [],
    });
    vi.mocked(dashboardApi.getDashboardSummaryApi).mockResolvedValue({
      total_readers: 10,
      circulating_copies: 20,
      borrowed_copies: 0,
      overdue_copies: 0,
    });
    vi.mocked(authApi.logoutApi).mockResolvedValue({ message: "Đã đăng xuất" });

    renderAppAt("/");

    await waitFor(() => {
      expect(screen.getByTestId("lblNguoiDung")).toHaveTextContent("Nhân viên mới");
    });

    // 0-permission user sees only Home nav button, zero module nav groups, hides KPIs/chart, and prompts contacting Admin.
    expect(screen.getByTestId("mnuTrangChu")).toBeInTheDocument();
    expect(screen.queryByTestId("mnuQuanLyDocGia")).not.toBeInTheDocument();
    expect(screen.queryByTestId("mnuQuanLySach")).not.toBeInTheDocument();
    expect(screen.queryByTestId("mnuMuonTraThuPhat")).not.toBeInTheDocument();
    expect(screen.queryByTestId("mnuBaoCao")).not.toBeInTheDocument();
    expect(screen.queryByTestId("mnuQuiDinh")).not.toBeInTheDocument();
    expect(screen.queryByTestId("mnuTaiKhoanPhanQuyen")).not.toBeInTheDocument();
    expect(screen.queryByTestId("lblThongKeNhanh")).not.toBeInTheDocument();
    expect(screen.queryByTestId("kpiTotalReaders")).not.toBeInTheDocument();
    expect(screen.queryByTestId("butLoiTatMuonSach")).not.toBeInTheDocument();
    expect(dashboardApi.getDashboardSummaryApi).not.toHaveBeenCalled();
    expect(screen.getByTestId("cardChuaPhanQuyen")).toHaveTextContent(
      "Tài khoản hiện tại chưa được cấp quyền sử dụng chức năng nghiệp vụ nào. Vui lòng liên hệ Quản trị viên để được phân quyền."
    );

    // Open user menu -> click logout -> confirm modal -> calls logoutApi and redirects to /login.
    const userMenuTrigger = screen.getByTestId("lblNguoiDung");
    fireEvent.keyDown(userMenuTrigger, { key: "Enter" });
    const logoutItem = await screen.findByTestId("butDangXuat");
    fireEvent.click(logoutItem);

    await waitFor(() => {
      expect(screen.getByTestId("dlgXacNhanDangXuat")).toBeInTheDocument();
    });
    fireEvent.click(screen.getByTestId("butXacNhanDangXuat"));

    await waitFor(() => {
      expect(authApi.logoutApi).toHaveBeenCalledTimes(1);
      expect(screen.getByTestId("txtTenDangNhap")).toBeInTheDocument();
    });
  });
});
