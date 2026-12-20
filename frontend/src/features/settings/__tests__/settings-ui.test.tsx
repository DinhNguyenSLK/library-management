import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AppRouter } from "@/app/router";
import { AuthProvider } from "@/features/auth/context/AuthContext";
import * as authApi from "@/features/auth/api/auth-api";
import * as settingsApi from "@/features/settings/api/settings-api";
import { ApiError } from "@/lib/api-client";

vi.mock("@/features/auth/api/auth-api");
vi.mock("@/features/settings/api/settings-api", async (importOriginal) => {
  const actual = await importOriginal<typeof settingsApi>();
  return {
    ...actual,
    getSettingsApi: vi.fn(),
    updateSettingsApi: vi.fn(),
    listCatalogApi: vi.fn(),
    getCatalogItemApi: vi.fn(),
    createCatalogItemApi: vi.fn(),
    updateCatalogItemApi: vi.fn(),
    deleteCatalogItemApi: vi.fn(),
  };
});

const ADMIN_USER: authApi.AuthUser = {
  username: "admin",
  full_name: "Quản trị viên hệ thống",
  group_id: 1,
  group_name: "Quản trị viên",
  permissions: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
};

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

describe("Phase 2 Settings & Catalog screens (MH19–MH28)", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(authApi.getMeApi).mockResolvedValue(ADMIN_USER);
  });

  it("MH19 loads 8 parameters, enforces bounds/no-change, and submits only modified fields", async () => {
    const initial: settingsApi.SystemSettings = {
      TuoiToiThieu: 18,
      TuoiToiDa: 55,
      ThoiHanThe: 6,
      KhoangCachNamXuatBanToiDa: 8,
      SoSachMuonToiDa: 5,
      SoNgayMuonToiDa: 4,
      MucPhatMoiNgay: 1000,
      TiLeBoiThuong: 1,
    };
    vi.mocked(settingsApi.getSettingsApi).mockResolvedValue(initial);
    vi.mocked(settingsApi.updateSettingsApi).mockResolvedValue({
      changed: true,
      message: "Cập nhật qui định thành công",
      settings: { ...initial, TuoiToiThieu: 16, TiLeBoiThuong: 1.5 },
    });

    renderAt("/settings/parameters");

    await waitFor(() => {
      expect(screen.getByTestId("numTuoiToiThieu")).toHaveValue("18");
    });

    // Submitting unchanged values shows amber "Không có thay đổi" without calling API.
    fireEvent.click(screen.getByTestId("butLuuThamSo"));
    expect(screen.getByTestId("lblThongBao")).toHaveTextContent("Không có thay đổi");
    expect(settingsApi.updateSettingsApi).not.toHaveBeenCalled();

    // Invalid cross-field age bound rejected client-side.
    fireEvent.change(screen.getByTestId("numTuoiToiThieu"), { target: { value: "55" } });
    fireEvent.click(screen.getByTestId("butLuuThamSo"));
    expect(screen.getByTestId("lblThongBao")).toHaveTextContent("nhỏ hơn Tuổi tối đa");
    expect(settingsApi.updateSettingsApi).not.toHaveBeenCalled();

    // Invalid >2 decimal places on compensation rate rejected client-side.
    fireEvent.change(screen.getByTestId("numTuoiToiThieu"), { target: { value: "16" } });
    fireEvent.change(screen.getByTestId("numTiLeBoiThuong"), { target: { value: "1.234" } });
    fireEvent.click(screen.getByTestId("butLuuThamSo"));
    expect(screen.getByTestId("lblThongBao")).toHaveTextContent("2 chữ số thập phân");

    // Valid Vietnamese comma decimal "1,5" parses cleanly and sends diff payload.
    fireEvent.change(screen.getByTestId("numTiLeBoiThuong"), { target: { value: "1,5" } });
    fireEvent.click(screen.getByTestId("butLuuThamSo"));

    await waitFor(() => {
      expect(screen.getByTestId("lblThongBao")).toHaveTextContent(
        "Cập nhật qui định thành công"
      );
    });
    expect(settingsApi.updateSettingsApi).toHaveBeenCalledWith({
      TuoiToiThieu: 16,
      TiLeBoiThuong: 1.5,
    });

    // Reset button restores updated snapshot cleanly.
    fireEvent.change(screen.getByTestId("numThoiHanThe"), { target: { value: "12" } });
    fireEvent.click(screen.getByTestId("butHuyThayDoi"));
    expect(screen.getByTestId("numThoiHanThe")).toHaveValue("6");
  });

  it("MH20–MH22 manages reader types, unchanged-edit flash, and ON DELETE RESTRICT guard", async () => {
    vi.mocked(settingsApi.listCatalogApi).mockResolvedValue({
      items: [
        { id: 1, name: "X" },
        { id: 2, name: "Y" },
      ],
    });
    vi.mocked(settingsApi.createCatalogItemApi).mockResolvedValue({
      id: 3,
      name: "Sinh viên",
    });

    renderAt("/settings/reader-types");

    await waitFor(() => {
      expect(screen.getByTestId("tblLoaiDocGia")).toHaveTextContent("X");
    });

    fireEvent.change(screen.getByTestId("txtTenLoaiDocGiaMoi"), {
      target: { value: "  Sinh viên  " },
    });
    fireEvent.click(screen.getByTestId("butThemLoaiDocGia"));

    await waitFor(() => {
      expect(screen.getByTestId("lblThongBao")).toHaveTextContent(
        "Đã thêm loại độc giả mới"
      );
    });
    expect(settingsApi.createCatalogItemApi).toHaveBeenCalledWith(
      "reader-types",
      "Sinh viên"
    );

    // MH22: referenced reader type disables delete confirmation button.
    vi.mocked(settingsApi.getCatalogItemApi).mockResolvedValue({
      id: 1,
      name: "X",
      reference_count: 3,
    });

    fireEvent.click(screen.getByTestId("butXoa-1"));
    await waitFor(() => {
      expect(screen.getByTestId("lblSoDocGiaThamChieu")).toHaveTextContent("3");
    });
    expect(screen.getByTestId("butXacNhanXoa")).toBeDisabled();
    expect(screen.getByTestId("lblCanhBaoXoa")).toHaveTextContent("ON DELETE RESTRICT");
  });

  it("MH21 redirects back with no-change flash when name is unmodified, and MH22 handles concurrent 409", async () => {
    vi.mocked(settingsApi.listCatalogApi).mockResolvedValue({
      items: [{ id: 1, name: "X" }],
    });
    vi.mocked(settingsApi.getCatalogItemApi).mockResolvedValue({
      id: 1,
      name: "X",
      reference_count: 0,
    });
    vi.mocked(settingsApi.deleteCatalogItemApi).mockRejectedValue(
      new ApiError(
        409,
        "CATALOG_IN_USE",
        "Không thể xóa loại độc giả đang được độc giả tham chiếu",
        { reference_count: 2 }
      )
    );

    renderAt("/settings/reader-types/1/edit");
    await waitFor(() => {
      expect(screen.getByTestId("txtTenLoaiDocGia")).toHaveValue("X");
    });

    // Save with only surrounding spaces -> unchanged -> navigates to MH20 with "Không có thay đổi".
    fireEvent.change(screen.getByTestId("txtTenLoaiDocGia"), { target: { value: " X " } });
    fireEvent.click(screen.getByTestId("butLuu"));

    await waitFor(() => {
      expect(screen.getByTestId("lblThongBao")).toHaveTextContent("Không có thay đổi");
    });
    expect(settingsApi.updateCatalogItemApi).not.toHaveBeenCalled();

    // Navigate to MH22 and trigger concurrent 409 conflict.
    const deleteRowBtn = await screen.findByTestId("butXoa-1");
    fireEvent.click(deleteRowBtn);
    await waitFor(() => {
      expect(screen.getByTestId("butXacNhanXoa")).not.toBeDisabled();
    });

    fireEvent.click(screen.getByTestId("butXacNhanXoa"));
    await waitFor(() => {
      expect(screen.getByTestId("lblThongBao")).toHaveTextContent("đang được độc giả tham chiếu");
    });
    expect(screen.getByTestId("lblSoDocGiaThamChieu")).toHaveTextContent("2");
    expect(screen.getByTestId("butXacNhanXoa")).toBeDisabled();
  });

  it("MH26 paginates authors and filters case-insensitively with empty-result notice", async () => {
    const authors = Array.from({ length: 25 }, (_, i) => ({
      id: i + 1,
      name: i === 24 ? "Nguyễn Nhật Ánh" : `Tác giả ${i + 1}`,
    }));
    vi.mocked(settingsApi.listCatalogApi).mockResolvedValue({ items: authors });

    renderAt("/settings/authors");

    await waitFor(() => {
      expect(screen.getByTestId("tblTacGia")).toHaveTextContent("Tác giả 1");
    });
    expect(screen.getByText("Trang 1 / 2")).toBeInTheDocument();

    // Search matches author on page 2 -> resets to page 1 and displays STT = 1.
    fireEvent.change(screen.getByTestId("txtTimTacGia"), {
      target: { value: "nhật ánh" },
    });
    expect(screen.getByTestId("tblTacGia")).toHaveTextContent("Nguyễn Nhật Ánh");
    expect(screen.queryByTestId("tblTacGia")).not.toHaveTextContent("Tác giả 1");

    // Non-matching search displays "Không tìm thấy tác giả phù hợp".
    fireEvent.change(screen.getByTestId("txtTimTacGia"), {
      target: { value: "không tồn tại xyz" },
    });
    expect(screen.getByTestId("lblThongBao")).toHaveTextContent(
      "Không tìm thấy tác giả phù hợp"
    );
  });
});
