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
    listDamageLevelsApi: vi.fn(),
    createDamageLevelApi: vi.fn(),
    updateDamageLevelApi: vi.fn(),
    deleteDamageLevelApi: vi.fn(),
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
    vi.mocked(settingsApi.listDamageLevelsApi).mockResolvedValue({ items: [] });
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
      message: "Cập nhật quy định thành công",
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
        "Cập nhật quy định thành công"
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
    expect(screen.getByTestId("lblCanhBaoXoa")).toHaveTextContent(
      "đang được độc giả sử dụng"
    );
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

  it("MH26 clears stale add-success banner when searching a non-matching term (M8) and normalizes NFD/spaces (M1/H1)", async () => {
    const nfdAuthor = "  Nguye\u0302\u0303n   Nha\u0323\u0302t   A\u0301nh  ";
    const nfcAuthor = "Nguyễn Nhật Ánh";

    vi.mocked(settingsApi.listCatalogApi).mockResolvedValue({
      items: [{ id: 1, name: "Nam Cao" }],
    });
    vi.mocked(settingsApi.createCatalogItemApi).mockResolvedValue({
      id: 2,
      name: nfcAuthor,
    });

    renderAt("/settings/authors");

    await waitFor(() => {
      expect(screen.getByTestId("tblTacGia")).toHaveTextContent("Nam Cao");
    });

    // Add author with NFD characters and extra internal spaces -> M1 + H1 normalized.
    fireEvent.change(screen.getByTestId("txtTenTacGiaMoi"), {
      target: { value: nfdAuthor },
    });
    fireEvent.click(screen.getByTestId("butThemTacGia"));

    await waitFor(() => {
      expect(settingsApi.createCatalogItemApi).toHaveBeenCalledWith(
        "authors",
        nfcAuthor
      );
      expect(screen.getByTestId("lblThongBao")).toHaveTextContent(
        "Đã thêm tác giả mới"
      );
    });

    // M8: typing a non-matching search term immediately clears stale success banner and shows no-match notice.
    fireEvent.change(screen.getByTestId("txtTimTacGia"), {
      target: { value: "không có ai tên này" },
    });
    expect(screen.getByTestId("lblThongBao")).not.toHaveTextContent(
      "Đã thêm tác giả mới"
    );
    expect(screen.getByTestId("lblThongBao")).toHaveTextContent(
      "Không tìm thấy tác giả phù hợp"
    );
  });

  it("MH23–MH25 manages Genres CRUD (add, edit with M1/H1 normalization, delete, and ON DELETE RESTRICT)", async () => {
    const nfdGenreAdd = "  Khoa   Ho\u0323c   Tu\u031b\u0323   Nhie\u0302n  ";
    const nfcGenreAdd = "Khoa Học Tự Nhiên";
    const nfdGenreEdit = "  Va\u0306n   Ho\u0323c   Vie\u0323\u0302t   Nam  ";
    const nfcGenreEdit = "Văn Học Việt Nam";

    vi.mocked(settingsApi.listCatalogApi).mockResolvedValue({
      items: [
        { id: 1, name: "A" },
        { id: 2, name: "B" },
      ],
    });
    vi.mocked(settingsApi.createCatalogItemApi).mockResolvedValue({
      id: 3,
      name: nfcGenreAdd,
    });
    vi.mocked(settingsApi.getCatalogItemApi)
      .mockResolvedValueOnce({ id: 1, name: "A", reference_count: 4 })
      .mockResolvedValueOnce({ id: 1, name: "A", reference_count: 4 })
      .mockResolvedValueOnce({ id: 2, name: "B", reference_count: 0 });
    vi.mocked(settingsApi.updateCatalogItemApi).mockResolvedValue({
      id: 1,
      name: nfcGenreEdit,
    });
    vi.mocked(settingsApi.deleteCatalogItemApi).mockResolvedValue({
      message: "Xóa thể loại thành công",
    });

    // MH23: list + inline add with collapsed spaces and NFC normalization.
    const mh23 = renderAt("/settings/genres");
    await waitFor(() => {
      expect(screen.getByTestId("tblTheLoai")).toHaveTextContent("A");
    });

    fireEvent.change(screen.getByTestId("txtTenTheLoaiMoi"), {
      target: { value: nfdGenreAdd },
    });
    fireEvent.click(screen.getByTestId("butThemTheLoai"));

    await waitFor(() => {
      expect(settingsApi.createCatalogItemApi).toHaveBeenCalledWith(
        "genres",
        nfcGenreAdd
      );
      expect(screen.getByTestId("lblThongBao")).toHaveTextContent(
        "Đã thêm thể loại mới"
      );
    });
    mh23.unmount();

    // MH24: edit genre name with collapsed spaces + NFC -> redirects to MH23 with flash.
    const mh24 = renderAt("/settings/genres/1/edit");
    await waitFor(() => {
      expect(screen.getByTestId("txtTenTheLoai")).toHaveValue("A");
    });

    fireEvent.change(screen.getByTestId("txtTenTheLoai"), {
      target: { value: nfdGenreEdit },
    });
    fireEvent.click(screen.getByTestId("butLuu"));

    await waitFor(() => {
      expect(settingsApi.updateCatalogItemApi).toHaveBeenCalledWith(
        "genres",
        1,
        nfcGenreEdit
      );
      expect(screen.getByTestId("lblThongBao")).toHaveTextContent(
        "Cập nhật thể loại thành công"
      );
    });
    mh24.unmount();

    // MH25 (blocked): referenced genre disables confirm delete button (ON DELETE RESTRICT).
    const mh25Blocked = renderAt("/settings/genres/1/delete");
    await waitFor(() => {
      expect(screen.getByTestId("lblSoDauSachThamChieu")).toHaveTextContent("4");
    });
    expect(screen.getByTestId("butXacNhanXoa")).toBeDisabled();
    expect(screen.getByTestId("lblCanhBaoXoa")).toHaveTextContent(
      "đang được đầu sách sử dụng"
    );
    mh25Blocked.unmount();

    // MH25 (allowed): unreferenced genre deletes cleanly and redirects to MH23.
    renderAt("/settings/genres/2/delete");
    await waitFor(() => {
      expect(screen.getByTestId("lblSoDauSachThamChieu")).toHaveTextContent("0");
    });
    expect(screen.getByTestId("butXacNhanXoa")).not.toBeDisabled();
    fireEvent.click(screen.getByTestId("butXacNhanXoa"));

    await waitFor(() => {
      expect(settingsApi.deleteCatalogItemApi).toHaveBeenCalledWith("genres", 2);
      expect(screen.getByTestId("lblThongBao")).toHaveTextContent(
        "Xóa thể loại thành công"
      );
    });
  });

  it("MH27–MH28 edits author with M1/H1 normalization and enforces ON DELETE RESTRICT / successful delete", async () => {
    const nfdUpdated = "  To\u0302   Hoa\u0300i  ";
    const nfcUpdated = "Tô Hoài";

    vi.mocked(settingsApi.listCatalogApi).mockResolvedValue({
      items: [
        { id: 1, name: "Nam Cao" },
        { id: 2, name: "Tác giả chưa gán" },
      ],
    });
    vi.mocked(settingsApi.getCatalogItemApi)
      .mockResolvedValueOnce({ id: 1, name: "Nam Cao", reference_count: 2 })
      .mockResolvedValueOnce({ id: 1, name: "Nam Cao", reference_count: 2 })
      .mockResolvedValueOnce({ id: 2, name: "Tác giả chưa gán", reference_count: 0 });
    vi.mocked(settingsApi.updateCatalogItemApi).mockResolvedValue({
      id: 1,
      name: nfcUpdated,
    });
    vi.mocked(settingsApi.deleteCatalogItemApi).mockResolvedValue({
      message: "Xóa tác giả thành công",
    });

    // MH27: edit author name.
    const mh27 = renderAt("/settings/authors/1/edit");
    await waitFor(() => {
      expect(screen.getByTestId("txtTenTacGia")).toHaveValue("Nam Cao");
    });

    fireEvent.change(screen.getByTestId("txtTenTacGia"), {
      target: { value: nfdUpdated },
    });
    fireEvent.click(screen.getByTestId("butLuu"));

    await waitFor(() => {
      expect(settingsApi.updateCatalogItemApi).toHaveBeenCalledWith(
        "authors",
        1,
        nfcUpdated
      );
      expect(screen.getByTestId("lblThongBao")).toHaveTextContent(
        "Cập nhật tác giả thành công"
      );
    });
    mh27.unmount();

    // MH28 (blocked): referenced author disables deletion.
    const mh28Blocked = renderAt("/settings/authors/1/delete");
    await waitFor(() => {
      expect(screen.getByTestId("lblSoDauSachThamChieu")).toHaveTextContent("2");
    });
    expect(screen.getByTestId("butXacNhanXoa")).toBeDisabled();
    expect(screen.getByTestId("lblCanhBaoXoa")).toHaveTextContent(
      "đang được đầu sách sử dụng"
    );
    mh28Blocked.unmount();

    // MH28 (allowed): unreferenced author deletes cleanly and redirects to MH26.
    renderAt("/settings/authors/2/delete");
    await waitFor(() => {
      expect(screen.getByTestId("lblSoDauSachThamChieu")).toHaveTextContent("0");
    });
    expect(screen.getByTestId("butXacNhanXoa")).not.toBeDisabled();
    fireEvent.click(screen.getByTestId("butXacNhanXoa"));

    await waitFor(() => {
      expect(settingsApi.deleteCatalogItemApi).toHaveBeenCalledWith("authors", 2);
      expect(screen.getByTestId("lblThongBao")).toHaveTextContent(
        "Xóa tác giả thành công"
      );
    });
  });

  it("MH19 supports independent fine/compensation toggles and custom damage tier CRUD", async () => {
    const initial: settingsApi.SystemSettings = {
      TuoiToiThieu: 18,
      TuoiToiDa: 55,
      ThoiHanThe: 6,
      KhoangCachNamXuatBanToiDa: 8,
      SoSachMuonToiDa: 5,
      SoNgayMuonToiDa: 4,
      MucPhatMoiNgay: 1000,
      TiLeBoiThuong: 1,
      ApDungPhatTraTre: true,
      ApDungBoiThuong: true,
    };
    vi.mocked(settingsApi.getSettingsApi).mockResolvedValue(initial);
    vi.mocked(settingsApi.updateSettingsApi).mockResolvedValue({
      changed: true,
      message: "Cập nhật quy định thành công",
      settings: { ...initial, ApDungPhatTraTre: false },
    });
    vi.mocked(settingsApi.listDamageLevelsApi).mockResolvedValue({
      items: [
        {
          id: 1,
          damage_rate: 25,
          compensation_rate: 0.3,
          retires_book: false,
          description: "Hư hỏng nhẹ",
        },
      ],
    });
    vi.mocked(settingsApi.createDamageLevelApi).mockResolvedValue({
      id: 2,
      damage_rate: 40,
      compensation_rate: 0.5,
      retires_book: true,
      description: "Rách bìa",
    });
    vi.mocked(settingsApi.deleteDamageLevelApi).mockResolvedValue({
      message: "Xóa mức hư hỏng thành công",
    });

    renderAt("/settings/parameters");

    await waitFor(() => {
      expect(screen.getByTestId("chkApDungPhatTraTre")).toBeChecked();
      expect(screen.getByTestId("tblMucHuHong")).toHaveTextContent("25%");
      expect(screen.getByTestId("tblMucHuHong")).toHaveTextContent("Vẫn cho mượn");
    });

    // Toggle off late fine -> disables MucPhatMoiNgay input and submits diff.
    fireEvent.click(screen.getByTestId("chkApDungPhatTraTre"));
    expect(screen.getByTestId("numMucPhatMoiNgay")).toBeDisabled();
    fireEvent.click(screen.getByTestId("butLuuThamSo"));

    await waitFor(() => {
      expect(settingsApi.updateSettingsApi).toHaveBeenCalledWith({
        ApDungPhatTraTre: false,
      });
    });

    // Add a custom damage tier (40% -> 50%, retires_book: true).
    fireEvent.change(screen.getByTestId("txtTiLeHuHongMoi"), {
      target: { value: "40" },
    });
    fireEvent.change(screen.getByTestId("txtTiLeBoiThuongMoi"), {
      target: { value: "50" },
    });
    fireEvent.change(screen.getByTestId("txtMoTaHuHongMoi"), {
      target: { value: "Rách bìa" },
    });
    fireEvent.click(screen.getByTestId("chkNgungLuuHanhMoi"));
    fireEvent.click(screen.getByTestId("butThemMucHuHong"));

    await waitFor(() => {
      expect(settingsApi.createDamageLevelApi).toHaveBeenCalledWith({
        damage_rate: 40,
        compensation_rate: 0.5,
        retires_book: true,
        description: "Rách bìa",
      });
    });

    // Delete existing tier #1.
    fireEvent.click(screen.getByTestId("butXoaMucHuHong-1"));
    await waitFor(() => {
      expect(settingsApi.deleteDamageLevelApi).toHaveBeenCalledWith(1);
    });
  });

  it("MH19 displays error banner when damage levels fail to load", async () => {
    vi.mocked(settingsApi.getSettingsApi).mockResolvedValue({
      TuoiToiThieu: 18,
      TuoiToiDa: 55,
      ThoiHanThe: 6,
      KhoangCachNamXuatBanToiDa: 8,
      SoSachMuonToiDa: 5,
      SoNgayMuonToiDa: 4,
      MucPhatMoiNgay: 1000,
      TiLeBoiThuong: 1,
      ApDungPhatTraTre: true,
      ApDungBoiThuong: true,
    });
    vi.mocked(settingsApi.listDamageLevelsApi).mockRejectedValue(
      new ApiError(
        500,
        "INTERNAL_SERVER_ERROR",
        "Đã xảy ra lỗi hệ thống, vui lòng thử lại sau"
      )
    );

    renderAt("/settings/parameters");

    await waitFor(() => {
      expect(screen.getByTestId("lblThongBaoMucHuHong")).toHaveTextContent(
        "Đã xảy ra lỗi hệ thống, vui lòng thử lại sau"
      );
    });
  });
});
