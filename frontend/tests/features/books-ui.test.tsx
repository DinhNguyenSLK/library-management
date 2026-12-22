import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AppRouter } from "@/app/router";
import { AuthProvider } from "@/features/auth/context/AuthContext";
import * as authApi from "@/features/auth/api/auth-api";
import * as settingsApi from "@/features/settings/api/settings-api";
import * as booksApi from "@/features/books/api/books-api";
import { ApiError } from "@/lib/api-client";

vi.mock("@/features/auth/api/auth-api");
vi.mock("@/features/settings/api/settings-api", async (importOriginal) => {
  const actual = await importOriginal<typeof settingsApi>();
  return {
    ...actual,
    getSettingsApi: vi.fn(),
    listCatalogApi: vi.fn(),
  };
});
vi.mock("@/features/books/api/books-api", async (importOriginal) => {
  const actual = await importOriginal<typeof booksApi>();
  return {
    ...actual,
    searchBookCopiesApi: vi.fn(),
    getBookCopyDetailApi: vi.fn(),
    retireBookCopyApi: vi.fn(),
    listBookTitlesApi: vi.fn(),
    createBookTitleApi: vi.fn(),
    createBookReceiptApi: vi.fn(),
  };
});

const LIBRARIAN_USER: authApi.AuthUser = {
  username: "thuthu",
  full_name: "Nguyễn Thị Hoa",
  group_id: 2,
  group_name: "Thủ thư",
  permissions: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
};

const DEFAULT_SETTINGS: settingsApi.SystemSettings = {
  TuoiToiThieu: 18,
  TuoiToiDa: 55,
  ThoiHanThe: 6,
  KhoangCachNamXuatBanToiDa: 8,
  SoSachMuonToiDa: 5,
  SoNgayMuonToiDa: 4,
  MucPhatMoiNgay: 1000,
  TiLeBoiThuong: 1,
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

describe("Phase 4 Book Management & Stock Retirement screens (MH09–MH12)", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    window.sessionStorage.clear();
    vi.mocked(authApi.getMeApi).mockResolvedValue(LIBRARIAN_USER);
    vi.mocked(settingsApi.getSettingsApi).mockResolvedValue(DEFAULT_SETTINGS);
    vi.mocked(settingsApi.listCatalogApi).mockImplementation(async (resource) => {
      if (resource === "genres") {
        return {
          items: [
            { id: 1, name: "A" },
            { id: 2, name: "B" },
            { id: 3, name: "C" },
          ],
        };
      }
      if (resource === "authors") {
        return {
          items: [
            { id: 1, name: "Hồ Thanh Phong" },
            { id: 2, name: "Nguyễn Nhật Ánh" },
            { id: 3, name: "Nam Cao" },
          ],
        };
      }
      return { items: [] };
    });
  });

  it("MH09 renders BM5 list, gates buttons by YC4/YC9, runs 5 AND filters, and prints BM5", async () => {
    const printSpy = vi.spyOn(window, "print").mockImplementation(() => undefined);

    vi.mocked(booksApi.searchBookCopiesApi).mockResolvedValue({
      total: 3,
      items: [
        {
          copy_id: 101,
          title: "CNPM",
          genre_name: "A",
          authors: ["Hồ Thanh Phong", "Nguyễn Nhật Ánh"],
          status: "Có thể mượn",
        },
        {
          copy_id: 102,
          title: "Lão Hạc",
          genre_name: "B",
          authors: ["Nam Cao"],
          status: "Đang được mượn",
        },
        {
          copy_id: 103,
          title: "Cấu Trúc Dữ Liệu",
          genre_name: "A",
          authors: ["Hồ Thanh Phong"],
          status: "Ngừng lưu hành",
        },
      ],
    });

    renderAt("/books");

    await waitFor(() => {
      expect(screen.getByTestId("tblDanhSachSach")).toBeInTheDocument();
      expect(screen.getAllByText("CNPM").length).toBeGreaterThan(0);
    });

    // Action buttons gated correctly by status.
    expect(screen.getByTestId("butThemDauSach")).toBeInTheDocument();
    expect(screen.getByTestId("butLapPhieuNhap")).toBeInTheDocument();
    expect(screen.getByTestId("butNgungLuuHanh-101")).not.toBeDisabled();
    expect(screen.getByTestId("butNgungLuuHanh-102")).toBeDisabled();
    expect(screen.queryByTestId("butNgungLuuHanh-103")).not.toBeInTheDocument();

    // Print BM5 button triggers window.print().
    expect(screen.getByTestId("butInDanhSach")).not.toBeDisabled();
    fireEvent.click(screen.getByTestId("butInDanhSach"));
    expect(printSpy).toHaveBeenCalledTimes(1);

    // Apply all 5 AND filters.
    fireEvent.change(screen.getByTestId("txtMaCuonSach"), { target: { value: "101" } });
    fireEvent.change(screen.getByTestId("txtTenSach"), { target: { value: "CNPM" } });
    fireEvent.change(screen.getByTestId("cboTheLoai"), { target: { value: "1" } });
    fireEvent.focus(screen.getByTestId("cboTacGia"));
    fireEvent.click(screen.getByTestId("cboTacGia-option-1"));
    fireEvent.change(screen.getByTestId("cboTinhTrang"), {
      target: { value: "Có thể mượn" },
    });
    fireEvent.click(screen.getByTestId("butTimKiem"));

    await waitFor(() => {
      expect(booksApi.searchBookCopiesApi).toHaveBeenLastCalledWith({
        copy_id: 101,
        title: "CNPM",
        genre_id: 1,
        author_id: 1,
        status: "Có thể mượn",
      });
    });

    printSpy.mockRestore();
  });

  it("MH09 hides Action column and YC4 buttons when user lacks YC4 and YC9", async () => {
    vi.mocked(authApi.getMeApi).mockResolvedValue({
      ...LIBRARIAN_USER,
      permissions: [5],
    });
    vi.mocked(booksApi.searchBookCopiesApi).mockResolvedValue({
      total: 1,
      items: [
        {
          copy_id: 10,
          title: "CNPM",
          genre_name: "A",
          authors: ["Hồ Thanh Phong"],
          status: "Có thể mượn",
        },
      ],
    });

    renderAt("/books");

    await waitFor(() => {
      expect(screen.getByTestId("tblDanhSachSach")).toBeInTheDocument();
    });
    expect(screen.queryByTestId("butThemDauSach")).not.toBeInTheDocument();
    expect(screen.queryByTestId("butLapPhieuNhap")).not.toBeInTheDocument();
    expect(screen.queryByTestId("butNgungLuuHanh-10")).not.toBeInTheDocument();
  });

  it("MH10 retires an available copy in stock and handles 409 conflict by refreshing status", async () => {
    vi.mocked(booksApi.getBookCopyDetailApi).mockResolvedValue({
      copy_id: 55,
      edition_id: 12,
      title_id: 3,
      title: "CNPM",
      genre_name: "A",
      authors: ["Hồ Thanh Phong"],
      publisher: "NXB Trẻ",
      publish_year: 2024,
      price: 30000,
      receipt_date: "2026-01-15",
      last_return_date: null,
      status: "Có thể mượn",
    });

    // Simulate concurrent borrow returning 409 with latest status `"Đang được mượn"`.
    vi.mocked(booksApi.retireBookCopyApi).mockRejectedValueOnce(
      new ApiError(
        409,
        "BOOK_COPY_NOT_AVAILABLE",
        "Cuốn sách hiện đang được mượn, vui lòng xử lý mất hoặc hư hỏng qua màn hình Lập phiếu trả sách (MH14)",
        { status: "Đang được mượn" }
      )
    );

    renderAt("/books/55/retire");

    await waitFor(() => {
      expect(screen.getByTestId("lblMaCuonSach")).toHaveTextContent("55");
      expect(screen.getByTestId("lblThongTinAnBan")).toHaveTextContent("30.000 đồng");
      expect(screen.getByTestId("lblThongTinAnBan")).toHaveTextContent("15/01/2026");
      expect(screen.getByTestId("butXacNhanNgung")).not.toBeDisabled();
    });

    fireEvent.click(screen.getByTestId("butXacNhanNgung"));

    await waitFor(() => {
      expect(screen.getByTestId("lblTinhTrangHienTai")).toHaveTextContent(
        "Đang được mượn"
      );
      expect(screen.getByTestId("butXacNhanNgung")).toBeDisabled();
      expect(screen.getByTestId("lblThongBao")).toHaveTextContent("MH14");
    });
  });

  it("MH11 manages multi-author selection, rejects duplicate author in UI, saves, and resets on edit", async () => {
    vi.mocked(booksApi.listBookTitlesApi).mockResolvedValue({ items: [] });
    vi.mocked(booksApi.createBookTitleApi).mockResolvedValue({
      id: 7,
      title: "Nhập Môn CNPM",
      genre_id: 1,
      genre_name: "A",
      authors: [
        { id: 1, name: "Hồ Thanh Phong" },
        { id: 2, name: "Nguyễn Nhật Ánh" },
      ],
    });

    renderAt("/books/titles/new");

    await waitFor(() => {
      expect(screen.getByTestId("txtTenDauSach")).toBeInTheDocument();
    });

    expect(screen.getByTestId("butThemTacGiaVaoDS")).toBeDisabled();

    fireEvent.change(screen.getByTestId("txtTenDauSach"), {
      target: { value: "  Nhập   Môn CNPM  " },
    });
    fireEvent.change(screen.getByTestId("cboTheLoai"), { target: { value: "1" } });

    // Add author 1.
    fireEvent.focus(screen.getByTestId("cboChonTacGia"));
    fireEvent.click(await screen.findByTestId("cboChonTacGia-option-1"));
    expect(screen.getByTestId("butThemTacGiaVaoDS")).not.toBeDisabled();
    fireEvent.click(screen.getByTestId("butThemTacGiaVaoDS"));

    // Attempting to add author 1 again shows duplicate error.
    fireEvent.focus(screen.getByTestId("cboChonTacGia"));
    fireEvent.click(await screen.findByTestId("cboChonTacGia-option-1"));
    fireEvent.click(screen.getByTestId("butThemTacGiaVaoDS"));
    expect(screen.getByTestId("lblThongBao")).toHaveTextContent(
      "Tác giả đã tồn tại trong danh sách"
    );

    // Add author 2 and save.
    fireEvent.focus(screen.getByTestId("cboChonTacGia"));
    fireEvent.click(await screen.findByTestId("cboChonTacGia-option-2"));
    fireEvent.click(screen.getByTestId("butThemTacGiaVaoDS"));
    fireEvent.click(screen.getByTestId("butLuuDauSach"));

    await waitFor(() => {
      expect(booksApi.createBookTitleApi).toHaveBeenCalledWith({
        title: "Nhập Môn CNPM",
        genre_id: 1,
        author_ids: [1, 2],
      });
      expect(screen.getByTestId("lblMaDauSach")).toHaveTextContent("7");
      expect(screen.getByTestId("butLuuDauSach")).toBeDisabled();
      expect(screen.getByTestId("lblThongBao")).toHaveTextContent(
        "Thêm mới đầu sách thành công (Mã đầu sách: 7)"
      );
    });

    // Editing title after save resets `lblMaDauSach` and re-enables `butLuuDauSach`.
    fireEvent.change(screen.getByTestId("txtTenDauSach"), {
      target: { value: "Nhập Môn CNPM Tập 2" },
    });
    expect(screen.getByTestId("lblMaDauSach")).toHaveTextContent(
      "(Tự động cấp sau khi lưu)"
    );
    expect(screen.getByTestId("butLuuDauSach")).not.toBeDisabled();
  });

  it("MH12 validates QĐ4 dynamically on date change, saves receipt, locks form, and prints BM4", async () => {
    const printSpy = vi.spyOn(window, "print").mockImplementation(() => undefined);

    vi.mocked(booksApi.listBookTitlesApi).mockResolvedValue({
      items: [
        {
          id: 4,
          title: "CNPM",
          genre_id: 1,
          genre_name: "A",
          authors: [{ id: 1, name: "Hồ Thanh Phong" }],
        },
      ],
    });
    vi.mocked(booksApi.createBookReceiptApi).mockResolvedValue({
      receipt_id: 99,
      receipt_date: "2024-10-22",
      total_copies_created: 2,
      items: [
        {
          book_title_id: 4,
          title: "CNPM",
          genre_name: "A",
          authors: ["Hồ Thanh Phong"],
          publisher: "NXB Trẻ",
          publish_year: 2023,
          price: 30000,
          quantity: 2,
          edition_id: 15,
          copy_ids: [201, 202],
        },
      ],
    });

    renderAt("/books/receipts/new?titleId=4");

    await waitFor(() => {
      expect(screen.getByTestId("cboDauSach")).toHaveValue("#4 – CNPM");
    });

    // Set back-dated receipt date `22/10/2024`.
    fireEvent.change(screen.getByTestId("dtpNgayNhap"), {
      target: { value: "22/10/2024" },
    });
    fireEvent.change(screen.getByTestId("txtNhaXuatBan"), {
      target: { value: "NXB   Trẻ" },
    });
    fireEvent.change(screen.getByTestId("numNamXuatBan"), {
      target: { value: "2023" },
    });
    fireEvent.change(screen.getByTestId("numTriGia"), {
      target: { value: "30000" },
    });
    fireEvent.change(screen.getByTestId("numSoLuongNhap"), {
      target: { value: "2" },
    });
    fireEvent.click(screen.getByTestId("butThemDongNhap"));

    expect(screen.getByTestId("rowChiTietNhap-1")).toBeInTheDocument();
    expect(screen.getByTestId("butLuuPhieuNhap")).not.toBeDisabled();

    // Changing `dtpNgayNhap` to `22/10/2022` makes publish year 2023 > 2022 -> violates "QĐ4".
    fireEvent.change(screen.getByTestId("dtpNgayNhap"), {
      target: { value: "22/10/2022" },
    });
    expect(screen.getByTestId("butLuuPhieuNhap")).toBeDisabled();
    expect(screen.getByTestId("rowChiTietNhap-1")).toHaveTextContent("Vi phạm QĐ4");

    // Restore valid receipt date `22/10/2024` -> row valid again, save receipt!
    fireEvent.change(screen.getByTestId("dtpNgayNhap"), {
      target: { value: "22/10/2024" },
    });
    expect(screen.getByTestId("butLuuPhieuNhap")).not.toBeDisabled();

    fireEvent.click(screen.getByTestId("butLuuPhieuNhap"));

    await waitFor(() => {
      expect(booksApi.createBookReceiptApi).toHaveBeenCalledWith({
        receipt_date: "2024-10-22",
        items: [
          {
            book_title_id: 4,
            publisher: "NXB Trẻ",
            publish_year: 2023,
            price: 30000,
            quantity: 2,
          },
        ],
      });
      expect(screen.getByTestId("lblMaPhieuNhap")).toHaveTextContent("99");
      expect(screen.getByTestId("rowChiTietNhap-1")).toHaveTextContent("#15");
      expect(screen.getByTestId("rowChiTietNhap-1")).toHaveTextContent("201, 202");
      expect(screen.getByTestId("butLuuPhieuNhap")).toBeDisabled();
      expect(screen.getByTestId("butThemDongNhap")).toBeDisabled();
      expect(screen.getByTestId("dtpNgayNhap")).toBeDisabled();
      expect(screen.getByTestId("butInPhieuNhap")).not.toBeDisabled();
    });

    fireEvent.click(screen.getByTestId("butInPhieuNhap"));
    expect(printSpy).toHaveBeenCalledTimes(1);

    // Clicking "Làm mới" unlocks and resets for next receipt.
    fireEvent.click(screen.getByTestId("butLamMoi"));
    expect(screen.getByTestId("lblMaPhieuNhap")).toHaveTextContent(
      "(Tự động cấp sau khi lưu)"
    );
    expect(screen.getByTestId("dtpNgayNhap")).not.toBeDisabled();
    expect(screen.getByTestId("butInPhieuNhap")).toBeDisabled();

    printSpy.mockRestore();
  });

  it("MH12 preserves unsaved receipt draft across quick-add navigation to MH11 and back", async () => {
    vi.mocked(booksApi.listBookTitlesApi).mockResolvedValue({
      items: [
        {
          id: 4,
          title: "CNPM",
          genre_id: 1,
          genre_name: "A",
          authors: [{ id: 1, name: "Hồ Thanh Phong" }],
        },
        {
          id: 9,
          title: "Kỹ Thuật Lập Trình",
          genre_id: 1,
          genre_name: "A",
          authors: [{ id: 2, name: "Nguyễn Nhật Ánh" }],
        },
      ],
    });
    vi.mocked(booksApi.createBookTitleApi).mockResolvedValue({
      id: 9,
      title: "Kỹ Thuật Lập Trình",
      genre_id: 1,
      genre_name: "A",
      authors: [{ id: 2, name: "Nguyễn Nhật Ánh" }],
    });

    renderAt("/books/receipts/new");

    await waitFor(() => {
      expect(screen.getByTestId("cboDauSach")).toBeInTheDocument();
    });

    // Add 1 unsaved draft line on MH12.
    fireEvent.change(screen.getByTestId("dtpNgayNhap"), {
      target: { value: "20/10/2025" },
    });
    fireEvent.focus(screen.getByTestId("cboDauSach"));
    fireEvent.click(await screen.findByTestId("cboDauSach-option-4"));
    fireEvent.change(screen.getByTestId("txtNhaXuatBan"), {
      target: { value: "NXB Trẻ" },
    });
    fireEvent.change(screen.getByTestId("numNamXuatBan"), {
      target: { value: "2024" },
    });
    fireEvent.change(screen.getByTestId("numTriGia"), {
      target: { value: "45000" },
    });
    fireEvent.click(screen.getByTestId("butThemDongNhap"));
    expect(screen.getByTestId("rowChiTietNhap-1")).toBeInTheDocument();

    // Click quick-add title -> navigates to MH11 and stores draft in sessionStorage.
    fireEvent.click(screen.getByTestId("butThemDauSachNhanh"));
    await waitFor(() => {
      expect(screen.getByTestId("txtTenDauSach")).toBeInTheDocument();
    });

    // Create new title #9 on MH11 and click "Chuyển lập phiếu nhập sách".
    fireEvent.change(screen.getByTestId("txtTenDauSach"), {
      target: { value: "Kỹ Thuật Lập Trình" },
    });
    fireEvent.change(screen.getByTestId("cboTheLoai"), { target: { value: "1" } });
    fireEvent.focus(screen.getByTestId("cboChonTacGia"));
    fireEvent.click(await screen.findByTestId("cboChonTacGia-option-2"));
    fireEvent.click(screen.getByTestId("butThemTacGiaVaoDS"));
    fireEvent.click(screen.getByTestId("butLuuDauSach"));

    await waitFor(() => {
      expect(screen.getByTestId("lblMaDauSach")).toHaveTextContent("9");
    });

    fireEvent.click(screen.getByTestId("butChuyenLapPhieuNhap"));

    // Returning to MH12 restores the draft line + receipt date AND pre-selects title #9!
    await waitFor(() => {
      expect(screen.getByTestId("rowChiTietNhap-1")).toHaveTextContent("CNPM");
      expect(screen.getByTestId("dtpNgayNhap")).toHaveValue("20/10/2025");
      expect(screen.getByTestId("cboDauSach")).toHaveValue("#9 – Kỹ Thuật Lập Trình");
    });
  });

  it("MH09 unwraps CS/MS prefix IDs and supports SearchableCombobox ArrowDown/ArrowUp keyboard navigation (M6/UX)", async () => {
    vi.mocked(booksApi.searchBookCopiesApi).mockResolvedValue({ total: 0, items: [] });

    renderAt("/books");

    await waitFor(() => {
      expect(screen.getByTestId("txtMaCuonSach")).toBeInTheDocument();
    });

    // CS prefix unwraps to copy_id: 76.
    fireEvent.change(screen.getByTestId("txtMaCuonSach"), {
      target: { value: "CS076" },
    });
    fireEvent.click(screen.getByTestId("butTimKiem"));

    await waitFor(() => {
      expect(booksApi.searchBookCopiesApi).toHaveBeenLastCalledWith({
        copy_id: 76,
      });
    });

    // MS prefix also unwraps to copy_id: 76, and SearchableCombobox keyboard navigation selects an author.
    fireEvent.change(screen.getByTestId("txtMaCuonSach"), {
      target: { value: "ms0076" },
    });
    const authorCombo = screen.getByTestId("cboTacGia");
    fireEvent.focus(authorCombo);
    // Entry 0 = all, Entry 1 = author 1 ("Hồ Thanh Phong"), Entry 2 = author 2 ("Nguyễn Nhật Ánh").
    fireEvent.keyDown(authorCombo, { key: "ArrowDown" });
    expect(authorCombo).toHaveAttribute("aria-activedescendant", "cboTacGia-option-all");
    fireEvent.keyDown(authorCombo, { key: "ArrowDown" });
    expect(authorCombo).toHaveAttribute("aria-activedescendant", "cboTacGia-option-1");
    fireEvent.keyDown(authorCombo, { key: "ArrowDown" });
    expect(authorCombo).toHaveAttribute("aria-activedescendant", "cboTacGia-option-2");
    fireEvent.keyDown(authorCombo, { key: "ArrowUp" });
    expect(authorCombo).toHaveAttribute("aria-activedescendant", "cboTacGia-option-1");
    fireEvent.keyDown(authorCombo, { key: "Enter" });

    expect(authorCombo).toHaveValue("Hồ Thanh Phong");

    fireEvent.click(screen.getByTestId("butTimKiem"));
    await waitFor(() => {
      expect(booksApi.searchBookCopiesApi).toHaveBeenLastCalledWith({
        copy_id: 76,
        author_id: 1,
      });
    });
  });

  it("MH12 blocks case-insensitive duplicate editions (H5), normalizes NFD title/publisher (H1), and preserves modified dtpNgayNhap with 0 lines (LOW)", async () => {
    const nfdTitle = "Nha\u0323\u0302p   Mo\u0302n   Thu\u031b\u0323c Ha\u0300nh";
    const nfcTitle = "Nhập Môn Thực Hành";
    const nfdPublisher = "NXB   Tre\u0309";
    const nfcPublisher = "NXB Trẻ";

    vi.mocked(booksApi.listBookTitlesApi).mockResolvedValue({
      items: [
        {
          id: 4,
          title: "CNPM",
          genre_id: 1,
          genre_name: "A",
          authors: [{ id: 1, name: "Hồ Thanh Phong" }],
        },
      ],
    });
    vi.mocked(booksApi.createBookTitleApi).mockResolvedValue({
      id: 12,
      title: nfcTitle,
      genre_id: 1,
      genre_name: "A",
      authors: [{ id: 1, name: "Hồ Thanh Phong" }],
    });

    // Step 1: LOW — modify dtpNgayNhap with 0 lines -> jump to MH11 -> create NFD title -> return preserves date!
    renderAt("/books/receipts/new");
    await waitFor(() => {
      expect(screen.getByTestId("dtpNgayNhap")).toBeInTheDocument();
    });

    fireEvent.change(screen.getByTestId("dtpNgayNhap"), {
      target: { value: "15/09/2025" },
    });
    fireEvent.click(screen.getByTestId("butThemDauSachNhanh"));

    await waitFor(() => {
      expect(screen.getByTestId("txtTenDauSach")).toBeInTheDocument();
    });

    // H1: NFD title normalized to NFC + collapsed spaces before POST.
    fireEvent.change(screen.getByTestId("txtTenDauSach"), {
      target: { value: `  ${nfdTitle}  ` },
    });
    fireEvent.change(screen.getByTestId("cboTheLoai"), { target: { value: "1" } });
    fireEvent.focus(screen.getByTestId("cboChonTacGia"));
    fireEvent.click(await screen.findByTestId("cboChonTacGia-option-1"));
    fireEvent.click(screen.getByTestId("butThemTacGiaVaoDS"));
    fireEvent.click(screen.getByTestId("butLuuDauSach"));

    await waitFor(() => {
      expect(booksApi.createBookTitleApi).toHaveBeenCalledWith({
        title: nfcTitle,
        genre_id: 1,
        author_ids: [1],
      });
    });

    fireEvent.click(screen.getByTestId("butQuayLai"));

    await waitFor(() => {
      expect(screen.getByTestId("dtpNgayNhap")).toHaveValue("15/09/2025");
    });

    // Step 2: H1 + H5 — add edition with NFD publisher "NXB   Tre\u0309", then reject lowercase "nxb trẻ".
    fireEvent.focus(screen.getByTestId("cboDauSach"));
    fireEvent.click(await screen.findByTestId("cboDauSach-option-4"));
    fireEvent.change(screen.getByTestId("txtNhaXuatBan"), {
      target: { value: nfdPublisher },
    });
    fireEvent.change(screen.getByTestId("numNamXuatBan"), { target: { value: "2024" } });
    fireEvent.change(screen.getByTestId("numTriGia"), { target: { value: "30000" } });
    fireEvent.change(screen.getByTestId("numSoLuongNhap"), { target: { value: "2" } });
    fireEvent.click(screen.getByTestId("butThemDongNhap"));

    expect(screen.getByTestId("rowChiTietNhap-1")).toHaveTextContent(nfcPublisher);

    // Attempt to add duplicate edition differing only in publisher casing ("nxb trẻ").
    fireEvent.focus(screen.getByTestId("cboDauSach"));
    fireEvent.click(await screen.findByTestId("cboDauSach-option-4"));
    fireEvent.change(screen.getByTestId("txtNhaXuatBan"), {
      target: { value: "nxb trẻ" },
    });
    fireEvent.change(screen.getByTestId("numNamXuatBan"), { target: { value: "2024" } });
    fireEvent.change(screen.getByTestId("numTriGia"), { target: { value: "30000" } });
    fireEvent.change(screen.getByTestId("numSoLuongNhap"), { target: { value: "1" } });
    fireEvent.click(screen.getByTestId("butThemDongNhap"));

    expect(screen.getByTestId("lblThongBao")).toHaveTextContent(
      "đã tồn tại trên phiếu nhập này"
    );
    expect(screen.queryByTestId("rowChiTietNhap-2")).not.toBeInTheDocument();
  });
});
