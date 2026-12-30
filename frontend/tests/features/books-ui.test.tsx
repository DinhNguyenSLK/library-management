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
    listBookEditionsApi: vi.fn(),
    updateBookEditionApi: vi.fn(),
    getBookCopyDetailApi: vi.fn(),
    retireBookCopyApi: vi.fn(),
    listBookTitlesApi: vi.fn(),
    createBookTitleApi: vi.fn(),
    updateBookTitleApi: vi.fn(),
    deleteBookTitleApi: vi.fn(),
    listBookReceiptsApi: vi.fn(),
    getBookReceiptDetailApi: vi.fn(),
    createBookReceiptApi: vi.fn(),
    updateBookReceiptApi: vi.fn(),
    deleteBookReceiptApi: vi.fn(),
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
    vi.mocked(booksApi.listBookReceiptsApi).mockResolvedValue({ items: [] });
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
          publisher: "NXB Trẻ",
          publish_year: 2024,
          price: 85000,
          receipt_date: "2024-10-22",
          status: "Có thể mượn",
        },
        {
          copy_id: 102,
          title: "Lão Hạc",
          genre_name: "B",
          authors: ["Nam Cao"],
          publisher: "NXB Văn Học",
          publish_year: 2022,
          price: 45000,
          receipt_date: "2024-09-15",
          status: "Đang được mượn",
        },
        {
          copy_id: 103,
          title: "Cấu Trúc Dữ Liệu",
          genre_name: "A",
          authors: ["Hồ Thanh Phong"],
          publisher: "NXB Giáo Dục",
          publish_year: 2023,
          price: 120000,
          receipt_date: "2024-08-01",
          status: "Ngừng lưu hành",
        },
      ],
    });

    renderAt("/books");

    await waitFor(() => {
      expect(screen.getByTestId("tblDanhSachSach")).toBeInTheDocument();
      expect(screen.getAllByText("CNPM").length).toBeGreaterThan(0);
    });
    expect(screen.getByTestId("butXemChiTiet-101")).toBeInTheDocument();
    expect(screen.getByTestId("tblDanhSachSach")).not.toHaveTextContent("NXB Trẻ");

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
          publisher: "NXB Trẻ",
          publish_year: 2024,
          price: 85000,
          receipt_date: "2024-10-22",
          status: "Có thể mượn",
        },
      ],
    });

    renderAt("/books");

    await waitFor(() => {
      expect(screen.getByTestId("tblDanhSachSach")).toBeInTheDocument();
      expect(screen.getByTestId("butXemChiTiet-10")).toBeInTheDocument();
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
        "Cuốn sách hiện đang được mượn, vui lòng xử lý mất hoặc hư hỏng tại mục Lập phiếu trả sách",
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
      expect(screen.getByTestId("lblThongBao")).toHaveTextContent("Lập phiếu trả sách");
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
      expect(screen.getByTestId("cboTheLoai")).toHaveTextContent("A");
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
    expect(screen.getByTestId("rowChiTietNhap-1")).toHaveTextContent("Vi phạm năm xuất bản");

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
      expect(screen.getByTestId("cboTheLoai")).toHaveTextContent("A");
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
    // Alphabetical Vietnamese order: Entry 0 = all, Entry 1 = author 1 ("Hồ Thanh Phong"), Entry 2 = author 3 ("Nam Cao").
    fireEvent.keyDown(authorCombo, { key: "ArrowDown" });
    expect(authorCombo).toHaveAttribute("aria-activedescendant", "cboTacGia-option-all");
    fireEvent.keyDown(authorCombo, { key: "ArrowDown" });
    expect(authorCombo).toHaveAttribute("aria-activedescendant", "cboTacGia-option-1");
    fireEvent.keyDown(authorCombo, { key: "ArrowDown" });
    expect(authorCombo).toHaveAttribute("aria-activedescendant", "cboTacGia-option-3");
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
      expect(screen.getByTestId("cboTheLoai")).toHaveTextContent("A");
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

  it("MH09 filters books in realtime while typing and opens detail dialog via butXemChiTiet", async () => {
    vi.mocked(booksApi.searchBookCopiesApi).mockImplementation(async (filters = {}) => {
      const allCopies: booksApi.BookCopySummary[] = [
        {
          copy_id: 201,
          title: "Lập Trình Python",
          genre_name: "A",
          authors: ["Hồ Thanh Phong"],
          publisher: "NXB Trẻ",
          publish_year: 2024,
          price: 95000,
          receipt_date: "2025-02-10",
          status: "Có thể mượn",
        },
        {
          copy_id: 202,
          title: "Lão Hạc",
          genre_name: "B",
          authors: ["Nam Cao"],
          publisher: "NXB Văn Học",
          publish_year: 2021,
          price: 45000,
          receipt_date: "2024-11-05",
          status: "Có thể mượn",
        },
      ];
      const keyword = filters.title?.toLowerCase() ?? "";
      const filtered = keyword
        ? allCopies.filter((item) => item.title.toLowerCase().includes(keyword))
        : allCopies;
      return { total: filtered.length, items: filtered };
    });
    vi.mocked(booksApi.getBookCopyDetailApi).mockResolvedValue({
      copy_id: 201,
      edition_id: 12,
      title_id: 4,
      title: "Lập Trình Python",
      genre_name: "A",
      authors: ["Hồ Thanh Phong"],
      publisher: "NXB Trẻ",
      publish_year: 2024,
      price: 95000,
      receipt_date: "2025-02-10",
      last_return_date: "2025-03-01",
      status: "Có thể mượn",
    });

    renderAt("/books");

    await waitFor(() => {
      expect(screen.getByTestId("tblDanhSachSach")).toHaveTextContent("Lão Hạc");
    });

    // Typing "Python" filters MH09 automatically after debounce without clicking butTimKiem.
    fireEvent.change(screen.getByTestId("txtTenSach"), { target: { value: "Python" } });

    await waitFor(() => {
      expect(booksApi.searchBookCopiesApi).toHaveBeenLastCalledWith({
        title: "Python",
      });
      expect(screen.getByTestId("tblDanhSachSach")).toHaveTextContent(
        "Lập Trình Python"
      );
      expect(screen.getByTestId("tblDanhSachSach")).not.toHaveTextContent("Lão Hạc");
    });

    // Clicking "Xem chi tiết" opens dlgChiTietCuonSach with full copy & edition metadata.
    fireEvent.click(screen.getByTestId("butXemChiTiet-201"));

    await waitFor(() => {
      expect(booksApi.getBookCopyDetailApi).toHaveBeenCalledWith(201);
      expect(screen.getByTestId("dlgChiTietCuonSach")).toBeInTheDocument();
      expect(screen.getByTestId("dlgChiTietCuonSach")).toHaveTextContent("NXB Trẻ");
      expect(screen.getByTestId("dlgChiTietCuonSach")).toHaveTextContent("95.000 đồng");
      expect(screen.getByTestId("dlgChiTietCuonSach")).toHaveTextContent("10/02/2025");
      expect(screen.getByTestId("dlgChiTietCuonSach")).toHaveTextContent("01/03/2025");
    });

    fireEvent.click(screen.getByTestId("butDongChiTietCuonSach"));
    await waitFor(() => {
      expect(screen.queryByTestId("dlgChiTietCuonSach")).not.toBeInTheDocument();
    });
  });

  it("MH11 supports editing and deleting DAUSACH with genre-lock and ON DELETE RESTRICT UI guards", async () => {
    vi.mocked(booksApi.listBookTitlesApi).mockResolvedValue({
      items: [
        {
          id: 10,
          title: "Giải Tích 1",
          genre_id: 1,
          genre_name: "A",
          authors: [{ id: 1, name: "Hồ Thanh Phong" }],
          edition_count: 1,
          has_borrows: true,
        },
        {
          id: 11,
          title: "Sách Chưa Nhập Kho",
          genre_id: 2,
          genre_name: "B",
          authors: [{ id: 3, name: "Nam Cao" }],
          edition_count: 0,
          has_borrows: false,
        },
      ],
    });
    vi.mocked(booksApi.updateBookTitleApi).mockResolvedValue({
      id: 10,
      title: "Giải Tích 1 (Sửa)",
      genre_id: 1,
      genre_name: "A",
      authors: [
        { id: 1, name: "Hồ Thanh Phong" },
        { id: 2, name: "Nguyễn Nhật Ánh" },
      ],
      edition_count: 1,
      has_borrows: true,
    });
    vi.mocked(booksApi.deleteBookTitleApi).mockResolvedValue({
      message: "Xóa đầu sách thành công",
    });

    renderAt("/books/titles/new");

    await waitFor(() => {
      expect(screen.getByTestId("butSuaDauSach-10")).toBeInTheDocument();
      expect(screen.getByTestId("butXoaDauSach-11")).toBeInTheDocument();
    });

    // Title #10 has editions -> Delete button disabled; Title #11 has 0 editions -> Delete enabled.
    expect(screen.getByTestId("butXoaDauSach-10")).toBeDisabled();
    expect(screen.getByTestId("butXoaDauSach-11")).not.toBeDisabled();

    // Open Edit Dialog for borrowed title #10 -> genre select is locked for BM10.1 integrity.
    fireEvent.click(screen.getByTestId("butSuaDauSach-10"));
    await waitFor(() => {
      expect(screen.getByTestId("dlgSuaDauSach")).toBeInTheDocument();
    });
    expect(screen.getByTestId("cboSuaTheLoai")).toBeDisabled();
    expect(screen.getByTestId("lblKhoaTheLoai")).toHaveTextContent(
      "thống kê theo thể loại"
    );

    // Unchanged save shows warning without calling PUT.
    fireEvent.click(screen.getByTestId("butLuuSuaDauSach"));
    expect(screen.getByTestId("lblThongBaoSuaDauSach")).toHaveTextContent(
      "Không có thay đổi nào để lưu"
    );
    expect(booksApi.updateBookTitleApi).not.toHaveBeenCalled();

    // Edit title + add co-author -> calls PUT and closes dialog.
    fireEvent.change(screen.getByTestId("txtSuaTenDauSach"), {
      target: { value: "  Giải Tích 1 (Sửa)  " },
    });
    fireEvent.focus(screen.getByTestId("cboSuaChonTacGia"));
    fireEvent.click(await screen.findByTestId("cboSuaChonTacGia-option-2"));
    fireEvent.click(screen.getByTestId("butSuaThemTacGia"));
    fireEvent.click(screen.getByTestId("butLuuSuaDauSach"));

    await waitFor(() => {
      expect(booksApi.updateBookTitleApi).toHaveBeenCalledWith(10, {
        title: "Giải Tích 1 (Sửa)",
        genre_id: 1,
        author_ids: [1, 2],
      });
      expect(screen.queryByTestId("dlgSuaDauSach")).not.toBeInTheDocument();
      expect(screen.getByTestId("lblThongBao")).toHaveTextContent(
        "Cập nhật đầu sách thành công"
      );
    });

    // Open Delete Dialog for unreferenced title #11 and confirm deletion.
    fireEvent.click(screen.getByTestId("butXoaDauSach-11"));
    await waitFor(() => {
      expect(screen.getByTestId("dlgXoaDauSach")).toBeInTheDocument();
    });
    fireEvent.click(screen.getByTestId("butXacNhanXoaDauSach"));

    await waitFor(() => {
      expect(booksApi.deleteBookTitleApi).toHaveBeenCalledWith(11);
      expect(screen.queryByTestId("dlgXoaDauSach")).not.toBeInTheDocument();
      expect(screen.getByTestId("lblThongBao")).toHaveTextContent(
        "Xóa đầu sách thành công"
      );
    });
  });

  it("MH12 renders receipt history table, opens BM4 detail dialog, and reprints via BookReceiptPrintBM4", async () => {
    const printSpy = vi.spyOn(window, "print").mockImplementation(() => undefined);

    vi.mocked(booksApi.listBookTitlesApi).mockResolvedValue({ items: [] });
    vi.mocked(booksApi.listBookReceiptsApi).mockResolvedValue({
      items: [
        {
          receipt_id: 15,
          receipt_date: "2025-10-20",
          edition_count: 1,
          total_copies: 2,
          total_value: 150000,
        },
      ],
    });
    vi.mocked(booksApi.getBookReceiptDetailApi).mockResolvedValue({
      receipt_id: 15,
      receipt_date: "2025-10-20",
      total_copies_created: 2,
      items: [
        {
          book_title_id: 4,
          title: "CNPM",
          genre_name: "A",
          authors: ["Hồ Thanh Phong"],
          publisher: "NXB Trẻ",
          publish_year: 2024,
          price: 75000,
          quantity: 2,
          edition_id: 8,
          copy_ids: [301, 302],
        },
      ],
    });

    renderAt("/books/receipts/new");

    await waitFor(() => {
      expect(screen.getByTestId("tblLichSuPhieuNhap")).toHaveTextContent("#15");
    });
    expect(screen.getByTestId("tblLichSuPhieuNhap")).toHaveTextContent("20/10/2025");
    expect(screen.getByTestId("tblLichSuPhieuNhap")).toHaveTextContent("150.000 đồng");

    fireEvent.click(screen.getByTestId("butXemPhieuNhap-15"));

    await waitFor(() => {
      expect(screen.getByTestId("dlgChiTietPhieuNhap")).toBeInTheDocument();
      expect(screen.getByTestId("tblChiTietPhieuNhapLichSu")).toHaveTextContent(
        "301, 302"
      );
    });
    expect(screen.getByTestId("butInLaiBM4")).not.toBeDisabled();

    fireEvent.click(screen.getByTestId("butInLaiBM4"));
    expect(printSpy).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByTestId("butDongChiTietPhieuNhap"));
    await waitFor(() => {
      expect(screen.queryByTestId("dlgChiTietPhieuNhap")).not.toBeInTheDocument();
    });

    printSpy.mockRestore();
  });

  it("MH09 shows active borrower info and overdue status in BookCopyDetailDialog when authorized (YC3/YC6/YC7)", async () => {
    vi.mocked(booksApi.searchBookCopiesApi).mockResolvedValue({
      total: 2,
      items: [
        {
          copy_id: 401,
          title: "Lão Hạc",
          genre_name: "B",
          authors: ["Nam Cao"],
          publisher: "NXB Văn Học",
          publish_year: 2023,
          price: 55000,
          receipt_date: "2025-01-10",
          status: "Đang được mượn",
        },
        {
          copy_id: 402,
          title: "CNPM",
          genre_name: "A",
          authors: ["Hồ Thanh Phong"],
          publisher: "NXB Trẻ",
          publish_year: 2024,
          price: 90000,
          receipt_date: "2025-01-12",
          status: "Đang được mượn",
        },
      ],
    });
    vi.mocked(booksApi.getBookCopyDetailApi).mockImplementation(async (copyId) => {
      if (copyId === 401) {
        return {
          copy_id: 401,
          edition_id: 21,
          title_id: 5,
          title: "Lão Hạc",
          genre_name: "B",
          authors: ["Nam Cao"],
          publisher: "NXB Văn Học",
          publish_year: 2023,
          price: 55000,
          receipt_date: "2025-01-10",
          last_return_date: null,
          status: "Đang được mượn",
          current_loan: {
            borrow_slip_id: 45,
            reader_id: 12,
            reader_full_name: "Trần Thị Quá Hạn",
            borrow_date: "2026-12-10",
            due_date: "2026-12-14",
            overdue_days: 3,
          },
        };
      }
      return {
        copy_id: 402,
        edition_id: 22,
        title_id: 6,
        title: "CNPM",
        genre_name: "A",
        authors: ["Hồ Thanh Phong"],
        publisher: "NXB Trẻ",
        publish_year: 2024,
        price: 90000,
        receipt_date: "2025-01-12",
        last_return_date: "2026-11-20",
        status: "Đang được mượn",
        current_loan: {
          borrow_slip_id: 46,
          reader_id: 18,
          reader_full_name: "Nguyễn Văn Đúng Hạn",
          borrow_date: "2026-12-23",
          due_date: "2026-12-27",
          overdue_days: 0,
        },
      };
    });

    renderAt("/books");

    await waitFor(() => {
      expect(screen.getByTestId("butXemChiTiet-401")).toBeInTheDocument();
    });

    // Overdue borrowed copy shows borrower section with red overdue badge and no MH14 link.
    fireEvent.click(screen.getByTestId("butXemChiTiet-401"));
    await waitFor(() => {
      expect(screen.getByTestId("secThongTinDangMuon")).toBeInTheDocument();
    });
    expect(screen.getByTestId("lblNguoiDangMuon")).toHaveTextContent(
      "#12 – Trần Thị Quá Hạn"
    );
    expect(screen.getByTestId("lblMaPhieuMuonHienTai")).toHaveTextContent("#45");
    expect(screen.getByTestId("lblNgayMuonHienTai")).toHaveTextContent("10/12/2026");
    expect(screen.getByTestId("lblHanTraHienTai")).toHaveTextContent("14/12/2026");
    expect(screen.getByTestId("lblTrangThaiHanTra")).toHaveTextContent("Quá hạn 3 ngày");

    fireEvent.click(screen.getByTestId("butDongChiTietCuonSach"));
    await waitFor(() => {
      expect(screen.queryByTestId("dlgChiTietCuonSach")).not.toBeInTheDocument();
    });

    // On-time borrowed copy shows `"Trong hạn trả"` badge.
    fireEvent.click(screen.getByTestId("butXemChiTiet-402"));
    await waitFor(() => {
      expect(screen.getByTestId("secThongTinDangMuon")).toBeInTheDocument();
    });
    expect(screen.getByTestId("lblNguoiDangMuon")).toHaveTextContent(
      "#18 – Nguyễn Văn Đúng Hạn"
    );
    expect(screen.getByTestId("lblTrangThaiHanTra")).toHaveTextContent("Trong hạn trả");
  });

  it("MH09 hides active borrower section in BookCopyDetailDialog when user holds only YC5", async () => {
    vi.mocked(authApi.getMeApi).mockResolvedValue({
      ...LIBRARIAN_USER,
      permissions: [5],
    });
    vi.mocked(booksApi.searchBookCopiesApi).mockResolvedValue({
      total: 1,
      items: [
        {
          copy_id: 403,
          title: "Lão Hạc",
          genre_name: "B",
          authors: ["Nam Cao"],
          publisher: "NXB Văn Học",
          publish_year: 2023,
          price: 55000,
          receipt_date: "2025-01-10",
          status: "Đang được mượn",
        },
      ],
    });
    vi.mocked(booksApi.getBookCopyDetailApi).mockResolvedValue({
      copy_id: 403,
      edition_id: 21,
      title_id: 5,
      title: "Lão Hạc",
      genre_name: "B",
      authors: ["Nam Cao"],
      publisher: "NXB Văn Học",
      publish_year: 2023,
      price: 55000,
      receipt_date: "2025-01-10",
      last_return_date: null,
      status: "Đang được mượn",
      current_loan: null,
    });

    renderAt("/books");

    await waitFor(() => {
      expect(screen.getByTestId("butXemChiTiet-403")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByTestId("butXemChiTiet-403"));
    await waitFor(() => {
      expect(screen.getByTestId("dlgChiTietCuonSach")).toBeInTheDocument();
      expect(screen.getByTestId("dlgChiTietCuonSach")).toHaveTextContent("NXB Văn Học");
    });
    expect(screen.queryByTestId("secThongTinDangMuon")).not.toBeInTheDocument();
  });

  it("MH12 supports Edit quantity & Cancel on unused receipts while disabling Cancel on receipts with locked copies", async () => {
    vi.mocked(booksApi.listBookReceiptsApi).mockResolvedValue({
      items: [
        {
          receipt_id: 21,
          receipt_date: "2025-10-20",
          edition_count: 1,
          total_copies: 3,
          total_value: 150000,
          locked_copies: 0,
          can_delete: true,
        },
        {
          receipt_id: 20,
          receipt_date: "2025-10-15",
          edition_count: 1,
          total_copies: 4,
          total_value: 200000,
          locked_copies: 2,
          can_delete: false,
        },
      ],
    });
    vi.mocked(booksApi.getBookReceiptDetailApi).mockResolvedValue({
      receipt_id: 20,
      receipt_date: "2025-10-15",
      total_copies_created: 4,
      locked_copies: 2,
      can_delete: false,
      items: [
        {
          book_title_id: 1,
          title: "Nhập Môn CNPM",
          genre_name: "A",
          authors: ["Hồ Thanh Phong"],
          publisher: "NXB ĐHQG",
          publish_year: 2024,
          price: 50000,
          quantity: 4,
          edition_id: 50,
          copy_ids: [101, 102, 103, 104],
          locked_copy_count: 2,
          removable_copy_count: 2,
        },
      ],
    });
    vi.mocked(booksApi.updateBookReceiptApi).mockResolvedValue({
      receipt_id: 20,
      receipt_date: "2025-10-15",
      total_copies_created: 5,
      locked_copies: 2,
      can_delete: false,
      items: [
        {
          book_title_id: 1,
          title: "Nhập Môn CNPM",
          genre_name: "A",
          authors: ["Hồ Thanh Phong"],
          publisher: "NXB ĐHQG",
          publish_year: 2024,
          price: 50000,
          quantity: 5,
          edition_id: 50,
          copy_ids: [101, 102, 103, 104, 105],
          locked_copy_count: 2,
          removable_copy_count: 3,
        },
      ],
    });
    vi.mocked(booksApi.deleteBookReceiptApi).mockResolvedValue({
      message: "Hủy phiếu nhập sách thành công",
    });

    renderAt("/books/receipts/new");

    await waitFor(() => {
      expect(screen.getByTestId("butXoaPhieuNhap-20")).toBeInTheDocument();
    });

    // Receipt #20 has 2 locked copies -> Cancel disabled, Edit enabled.
    expect(screen.getByTestId("butXoaPhieuNhap-20")).toBeDisabled();
    expect(screen.getByTestId("butSuaPhieuNhap-20")).not.toBeDisabled();

    // Open Edit modal for Receipt #20, increase quantity 4 -> 5, and save.
    fireEvent.click(screen.getByTestId("butSuaPhieuNhap-20"));
    await waitFor(() => {
      expect(screen.getByTestId("butTangSLSuaNhap-50")).toBeInTheDocument();
    });
    fireEvent.click(screen.getByTestId("butTangSLSuaNhap-50"));
    fireEvent.click(screen.getByTestId("butLuuSuaPhieuNhap"));

    await waitFor(() => {
      expect(booksApi.updateBookReceiptApi).toHaveBeenCalledWith(20, {
        receipt_date: "2025-10-15",
        items: [{ edition_id: 50, quantity: 5 }],
      });
    });

    // Receipt #21 has 0 locked copies -> Cancel succeeds via confirmation dialog.
    expect(screen.getByTestId("butXoaPhieuNhap-21")).not.toBeDisabled();
    fireEvent.click(screen.getByTestId("butXoaPhieuNhap-21"));
    await waitFor(() => {
      expect(screen.getByTestId("butXacNhanXoaPhieuNhap")).toBeInTheDocument();
    });
    fireEvent.click(screen.getByTestId("butXacNhanXoaPhieuNhap"));

    await waitFor(() => {
      expect(booksApi.deleteBookReceiptApi).toHaveBeenCalledWith(21);
    });
  });

  it("MH09 switches to Edition Stock Inventory tab, edits edition metadata, and drills into edition copies", async () => {
    vi.mocked(booksApi.searchBookCopiesApi).mockResolvedValue({
      total: 1,
      items: [
        {
          copy_id: 501,
          title: "Thiết Kế Hệ Thống",
          genre_name: "A",
          authors: ["Hồ Thanh Phong"],
          publisher: "NXB Khoa Học",
          publish_year: 2025,
          price: 80000,
          receipt_date: "2026-01-10",
          status: "Có thể mượn",
        },
      ],
    });
    vi.mocked(booksApi.listBookEditionsApi).mockResolvedValue({
      total_editions: 2,
      total_copies: 4,
      total_available: 1,
      total_borrowed: 2,
      total_retired: 1,
      items: [
        {
          edition_id: 11,
          book_title_id: 5,
          title: "Thiết Kế Hệ Thống",
          genre_name: "A",
          authors: ["Hồ Thanh Phong"],
          publisher: "NXB Khoa Học",
          publish_year: 2025,
          price: 80000,
          total_copies: 3,
          available_copies: 1,
          borrowed_copies: 2,
          retired_copies: 0,
          earliest_receipt_date: "2026-01-10",
        },
        {
          edition_id: 12,
          book_title_id: 6,
          title: "Sách Hết Tồn",
          genre_name: "B",
          authors: ["Nam Cao"],
          publisher: "NXB Văn Học",
          publish_year: 2024,
          price: 60000,
          total_copies: 1,
          available_copies: 0,
          borrowed_copies: 0,
          retired_copies: 1,
          earliest_receipt_date: "2026-01-12",
        },
      ],
    });
    vi.mocked(booksApi.updateBookEditionApi).mockResolvedValue({
      edition_id: 11,
      book_title_id: 5,
      title: "Thiết Kế Hệ Thống",
      genre_name: "A",
      authors: ["Hồ Thanh Phong"],
      publisher: "NXB ĐHQG TP.HCM",
      publish_year: 2025,
      price: 85000,
      total_copies: 3,
      available_copies: 1,
      borrowed_copies: 2,
      retired_copies: 0,
      earliest_receipt_date: "2026-01-10",
    });

    renderAt("/books");

    await waitFor(() => {
      expect(screen.getByTestId("tabTonKhoAnBan")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByTestId("tabTonKhoAnBan"));

    await waitFor(() => {
      expect(screen.getByTestId("tblTonKhoAnBan")).toHaveTextContent("Thiết Kế Hệ Thống");
      expect(screen.getByTestId("lblKpiTonSan")).toHaveTextContent("1");
      expect(screen.getByTestId("rowAnBan-12")).toHaveTextContent("Hết sách");
    });

    // Edit edition #11 metadata.
    fireEvent.click(screen.getByTestId("butSuaAnBan-11"));
    await waitFor(() => {
      expect(screen.getByTestId("dlgSuaAnBan")).toBeInTheDocument();
    });
    fireEvent.change(screen.getByTestId("txtSuaNhaXuatBan"), {
      target: { value: "NXB ĐHQG TP.HCM" },
    });
    fireEvent.change(screen.getByTestId("txtSuaTriGia"), {
      target: { value: "85000" },
    });
    fireEvent.click(screen.getByTestId("butLuuSuaAnBan"));

    await waitFor(() => {
      expect(booksApi.updateBookEditionApi).toHaveBeenCalledWith(11, {
        publisher: "NXB ĐHQG TP.HCM",
        publish_year: 2025,
        price: 85000,
      });
    });

    // Click "Xem cuốn" on edition #11 -> switches back to Copies tab filtered by edition_id=11.
    fireEvent.click(screen.getByTestId("butXemCuonTheoAnBan-11"));
    await waitFor(() => {
      expect(screen.getByTestId("barLocTheoAnBan")).toHaveTextContent("#11");
      expect(booksApi.searchBookCopiesApi).toHaveBeenCalledWith({ edition_id: 11 });
    });
  });

  it("MH12 shows existing edition chips, publisher autocomplete (allowing new values), reuse-line, and clone-receipt with QĐ4 check", async () => {
    vi.mocked(settingsApi.getSettingsApi).mockResolvedValue(DEFAULT_SETTINGS);
    vi.mocked(booksApi.listBookTitlesApi).mockResolvedValue({
      items: [
        {
          id: 5,
          title: "Mắt Biếc",
          genre_id: 2,
          genre_name: "B",
          authors: [{ id: 1, name: "Nguyễn Nhật Ánh" }],
        },
        {
          id: 6,
          title: "Đầu Sách Mới Tinh",
          genre_id: 1,
          genre_name: "A",
          authors: [{ id: 2, name: "Tác Giả Mới" }],
        },
      ],
    });
    vi.mocked(booksApi.listBookEditionsApi).mockResolvedValue({
      total_editions: 2,
      total_copies: 6,
      total_available: 4,
      total_borrowed: 2,
      total_retired: 0,
      items: [
        {
          edition_id: 11,
          book_title_id: 5,
          title: "Mắt Biếc",
          genre_name: "B",
          authors: ["Nguyễn Nhật Ánh"],
          publisher: "NXB Trẻ",
          publish_year: 2024,
          price: 95000,
          total_copies: 4,
          available_copies: 3,
          borrowed_copies: 1,
          retired_copies: 0,
          earliest_receipt_date: "2024-06-01",
        },
        {
          edition_id: 12,
          book_title_id: 99,
          title: "Sách Khác",
          genre_name: "A",
          authors: ["Khác"],
          publisher: "NXB Kim Đồng",
          publish_year: 2025,
          price: 65000,
          total_copies: 2,
          available_copies: 1,
          borrowed_copies: 1,
          retired_copies: 0,
          earliest_receipt_date: "2025-02-01",
        },
      ],
    });
    vi.mocked(booksApi.listBookReceiptsApi).mockResolvedValue({
      items: [
        {
          receipt_id: 50,
          receipt_date: "2024-06-01",
          edition_count: 1,
          total_copies: 3,
          total_value: 285000,
          locked_copies: 1,
          can_delete: false,
        },
      ],
    });
    vi.mocked(booksApi.getBookReceiptDetailApi).mockResolvedValue({
      receipt_id: 50,
      receipt_date: "2024-06-01",
      total_copies_created: 3,
      locked_copies: 1,
      can_delete: false,
      items: [
        {
          book_title_id: 5,
          title: "Mắt Biếc",
          genre_name: "B",
          authors: ["Nguyễn Nhật Ánh"],
          publisher: "NXB Trẻ",
          publish_year: 2015, // Violates QĐ4 (gap > 8) when cloned onto today's date!
          price: 80000,
          quantity: 3,
          edition_id: 11,
          copy_ids: [1, 2, 3],
        },
      ],
    });

    renderAt("/books/receipts/new");

    await waitFor(() => {
      expect(screen.getByTestId("cboDauSach")).toBeInTheDocument();
    });

    // 1. Select new title (#6) with 0 editions -> displays new-title empty hint.
    fireEvent.focus(screen.getByTestId("cboDauSach"));
    await waitFor(() => {
      expect(screen.getByTestId("cboDauSach-option-6")).toBeInTheDocument();
    });
    fireEvent.click(screen.getByTestId("cboDauSach-option-6"));
    await waitFor(() => {
      expect(screen.getByTestId("lblDauSachChuaCoAnBan")).toBeInTheDocument();
    });

    // 2. Select title (#5) with existing edition #11 -> chip appears, click pre-fills fields & shows "Tái nhập ấn bản cũ #11".
    fireEvent.focus(screen.getByTestId("cboDauSach"));
    await waitFor(() => {
      expect(screen.getByTestId("cboDauSach-option-5")).toBeInTheDocument();
    });
    fireEvent.click(screen.getByTestId("cboDauSach-option-5"));
    await waitFor(() => {
      expect(screen.getByTestId("chipAnBan-11")).toBeInTheDocument();
    });
    fireEvent.click(screen.getByTestId("chipAnBan-11"));
    expect(screen.getByTestId("txtNhaXuatBan")).toHaveValue("NXB Trẻ");
    expect(screen.getByTestId("numNamXuatBan")).toHaveValue("2024");
    expect(screen.getByTestId("numTriGia")).toHaveValue("95000");
    expect(screen.getByTestId("lblTrangThaiAnBanNhap")).toHaveTextContent(
      "Tái nhập ấn bản cũ #11"
    );

    // 3. Add line 1 -> table shows "Tái nhập #11" badge before save.
    fireEvent.click(screen.getByTestId("butThemDongNhap"));
    await waitFor(() => {
      expect(screen.getByTestId("rowChiTietNhap-1")).toHaveTextContent("Tái nhập #11");
    });

    // 4. Click "Dùng lại" on row 1 -> populates inputs, change year to 2025 & type a brand-new publisher via autocomplete.
    fireEvent.click(screen.getByTestId("butDungLaiDongNhap-1"));
    expect(screen.getByTestId("txtNhaXuatBan")).toHaveValue("NXB Trẻ");
    fireEvent.focus(screen.getByTestId("txtNhaXuatBan"));
    await waitFor(() => {
      expect(screen.getByTestId("lstGoiYNXB-txtNhaXuatBan")).toHaveTextContent(
        "NXB Kim Đồng"
      );
    });
    fireEvent.change(screen.getByTestId("txtNhaXuatBan"), {
      target: { value: "NXB Mới Hoàn Toàn" },
    });
    fireEvent.change(screen.getByTestId("numNamXuatBan"), {
      target: { value: "2025" },
    });
    expect(screen.getByTestId("lblTrangThaiAnBanNhap")).toHaveTextContent("Ấn bản mới");
    fireEvent.click(screen.getByTestId("butThemDongNhap"));
    await waitFor(() => {
      expect(screen.getByTestId("rowChiTietNhap-2")).toHaveTextContent("Ấn bản mới");
    });

    // 5. Click "Nhập tương tự" on receipt #50 while 2 unsaved draft lines exist -> shows confirmation dialog.
    fireEvent.click(screen.getByTestId("butNhapTuongTu-50"));
    await waitFor(() => {
      expect(screen.getByTestId("dlgXacNhanNhapTuongTu")).toBeInTheDocument();
    });
    fireEvent.click(screen.getByTestId("butXacNhanNhapTuongTu"));

    // Cloned line with publish_year=2015 triggers QĐ4 warning banner & row violation badge!
    await waitFor(() => {
      expect(screen.getByTestId("lblThongBao")).toHaveTextContent("vi phạm khoảng cách năm xuất bản");
      expect(screen.getByTestId("rowChiTietNhap-1")).toHaveTextContent("Vi phạm năm xuất bản");
      expect(screen.getByTestId("butLuuPhieuNhap")).toBeDisabled();
    });
  });
});
