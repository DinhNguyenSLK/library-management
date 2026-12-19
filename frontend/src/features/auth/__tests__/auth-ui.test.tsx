import { describe, expect, it, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AuthProvider } from "@/features/auth/context/AuthContext";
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

  it("MH03 validates password length/mismatch and resets fields on success", async () => {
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

    fireEvent.change(oldInput, { target: { value: "admin123" } });
    fireEvent.change(newInput, { target: { value: "123" } });
    expect(screen.getByTestId("lblThongBao")).toHaveTextContent("tối thiểu 6 ký tự");

    fireEvent.change(newInput, { target: { value: "  newpass  " } });
    fireEvent.change(confirmInput, { target: { value: "  newpass  " } });
    fireEvent.click(screen.getByTestId("butLuuMatKhau"));

    await waitFor(() => {
      expect(screen.getByTestId("lblThongBao")).toHaveTextContent(
        "Đổi mật khẩu thành công"
      );
    });
    // Untrimmed password transmitted verbatim.
    expect(authApi.changePasswordApi).toHaveBeenCalledWith({
      old_password: "admin123",
      new_password: "  newpass  ",
    });
    expect(oldInput).toHaveValue("");
    expect(newInput).toHaveValue("");
    expect(confirmInput).toHaveValue("");
  });
});
