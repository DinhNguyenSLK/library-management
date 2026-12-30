import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AppRouter } from "@/app/router";
import { AuthProvider } from "@/features/auth/context/AuthContext";
import * as authApi from "@/features/auth/api/auth-api";
import * as settingsApi from "@/features/settings/api/settings-api";
import * as readersApi from "@/features/readers/api/readers-api";
import * as booksApi from "@/features/books/api/books-api";
import * as circulationApi from "@/features/circulation/api/circulation-api";
import { ApiError } from "@/lib/api-client";
import { addDaysIso, formatDateVN, getTodayIsoVN } from "@/lib/formatters";

vi.mock("@/features/auth/api/auth-api");
vi.mock("@/features/settings/api/settings-api", async (importOriginal) => {
  const actual = await importOriginal<typeof settingsApi>();
  return {
    ...actual,
    getSettingsApi: vi.fn(),
  };
});
vi.mock("@/features/readers/api/readers-api", async (importOriginal) => {
  const actual = await importOriginal<typeof readersApi>();
  return {
    ...actual,
    lookupReadersApi: vi.fn(),
  };
});
vi.mock("@/features/books/api/books-api", async (importOriginal) => {
  const actual = await importOriginal<typeof booksApi>();
  return {
    ...actual,
    lookupBookCopiesApi: vi.fn(),
    getBookCopyDetailApi: vi.fn(),
  };
});
vi.mock("@/features/circulation/api/circulation-api", async (importOriginal) => {
  const actual = await importOriginal<typeof circulationApi>();
  return {
    ...actual,
    getBorrowContextApi: vi.fn(),
    createBorrowSlipApi: vi.fn(),
    updateBorrowSlipApi: vi.fn(),
    deleteBorrowSlipApi: vi.fn(),
    listBorrowSlipsApi: vi.fn(),
    getBorrowSlipDetailApi: vi.fn(),
    getReturnContextApi: vi.fn(),
    createReturnSlipApi: vi.fn(),
    listReturnSlipsApi: vi.fn(),
    getReturnSlipDetailApi: vi.fn(),
    getLossRecordApi: vi.fn(),
    getFineContextApi: vi.fn(),
    createFineReceiptApi: vi.fn(),
    listFineReceiptsApi: vi.fn(),
  };
});

const LIBRARIAN_USER: authApi.AuthUser = {
  username: "thuthu",
  full_name: "Nguyễn Thị Hoa",
  group_id: 2,
  group_name: "Thủ thư",
  permissions: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
};

const RETURN_ONLY_USER: authApi.AuthUser = {
  username: "traonly",
  full_name: "Lê Văn B",
  group_id: 3,
  group_name: "Chỉ nhận trả",
  permissions: [7],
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

describe("Phase 5 Circulation, Loss Handling & Fine Collection screens (MH13–MH16)", () => {
  const todayIso = getTodayIsoVN();
  const createdIso = addDaysIso(todayIso, -30)!;
  const expiryIso = addDaysIso(todayIso, 150)!;
  const receiptIso = addDaysIso(todayIso, -20)!;
  const borrowPastIso = addDaysIso(todayIso, -10)!;
  const duePastIso = addDaysIso(borrowPastIso, 4)!;

  beforeEach(() => {
    vi.resetAllMocks();
    window.sessionStorage.clear();
    vi.mocked(authApi.getMeApi).mockResolvedValue(LIBRARIAN_USER);
    vi.mocked(settingsApi.getSettingsApi).mockResolvedValue(DEFAULT_SETTINGS);
    vi.mocked(booksApi.lookupBookCopiesApi).mockResolvedValue({ items: [] });
    vi.mocked(circulationApi.listBorrowSlipsApi).mockResolvedValue({ items: [] });
    vi.mocked(circulationApi.listReturnSlipsApi).mockResolvedValue({ items: [] });
    vi.mocked(circulationApi.listFineReceiptsApi).mockResolvedValue({ items: [] });
  });

  it("MH13 enforces QĐ6 eligibility, quota capping, copy lookup, save locking, and BM6 print", async () => {
    const printSpy = vi.spyOn(window, "print").mockImplementation(() => undefined);

    vi.mocked(readersApi.lookupReadersApi).mockResolvedValue({
      items: [
        {
          id: 1,
          full_name: "Trần Văn A",
          birth_date: "1998-05-10",
          email: "tranvana@example.com",
          card_created_date: createdIso,
          card_expiry_date: expiryIso,
          total_debt: 0,
        },
      ],
    });
    vi.mocked(circulationApi.getBorrowContextApi).mockResolvedValue({
      reader: {
        id: 1,
        full_name: "Trần Văn A",
        card_created_date: createdIso,
        card_expiry_date: expiryIso,
      },
      // Reader already has 4 active non-overdue loans out of max 5 -> can add only 1 more!
      active_loans: [1, 2, 3, 4].map((n) => ({
        borrow_detail_id: n,
        copy_id: n,
        title: `Sách ${n}`,
        borrow_date: todayIso,
        due_date: addDaysIso(todayIso, 4)!,
      })),
      params: { max_borrow_books: 5, max_borrow_days: 4 },
    });
    vi.mocked(booksApi.getBookCopyDetailApi).mockImplementation(async (copyId) => {
      if (copyId === 10) {
        return {
          copy_id: 10,
          edition_id: 1,
          title_id: 1,
          title: "Lập Trình Cơ Bản",
          genre_name: "A",
          authors: ["Trần Trung"],
          publisher: "NXB Trẻ",
          publish_year: 2024,
          price: 30000,
          receipt_date: receiptIso,
          last_return_date: null,
          status: "Có thể mượn",
        };
      }
      return {
        copy_id: copyId,
        edition_id: 2,
        title_id: 2,
        title: "Sách Đang Mượn",
        genre_name: "B",
        authors: ["Nam Cao"],
        publisher: "NXB Trẻ",
        publish_year: 2024,
        price: 30000,
        receipt_date: receiptIso,
        last_return_date: null,
        status: "Đang được mượn",
      };
    });
    vi.mocked(circulationApi.createBorrowSlipApi).mockResolvedValue({
      borrow_slip_id: 55,
      reader_id: 1,
      full_name: "Trần Văn A",
      borrow_date: todayIso,
      due_date: addDaysIso(todayIso, 4)!,
      items: [
        {
          copy_id: 10,
          title: "Lập Trình Cơ Bản",
          genre_name: "A",
          authors: ["Trần Trung"],
        },
      ],
    });

    renderAt("/circulation/borrows/new");

    await waitFor(() => {
      expect(screen.getByTestId("lblHanTra")).toHaveTextContent(
        formatDateVN(addDaysIso(todayIso, 4)!)
      );
    });

    // Copy inputs disabled before reader selected.
    expect(screen.getByTestId("txtMaCuonSach")).toBeDisabled();
    expect(screen.getByTestId("butLapPhieuMuon")).toBeDisabled();

    // Lookup reader.
    fireEvent.change(screen.getByTestId("cboTimDocGia"), { target: { value: "1" } });
    fireEvent.click(screen.getByTestId("butTimDocGia"));

    await waitFor(() => {
      expect(screen.getByTestId("lblHoTenDocGia")).toHaveTextContent("Trần Văn A");
      expect(screen.getByTestId("txtMaCuonSach")).not.toBeDisabled();
    });

    // Adding an unavailable copy shows red "QĐ6" error.
    fireEvent.change(screen.getByTestId("txtMaCuonSach"), { target: { value: "20" } });
    fireEvent.click(screen.getByTestId("butThemSach"));
    await waitFor(() => {
      expect(screen.getByTestId("lblThongBao")).toHaveTextContent("Đang được mượn");
    });

    // Adding available copy 10 fills quota (4 + 1 = 5 / 5) -> disables further copy entry.
    fireEvent.change(screen.getByTestId("txtMaCuonSach"), { target: { value: "10" } });
    fireEvent.click(screen.getByTestId("butThemSach"));

    await waitFor(() => {
      expect(screen.getByTestId("rowSachMuon-10")).toBeInTheDocument();
      expect(screen.getByTestId("txtMaCuonSach")).toBeDisabled();
      expect(screen.getByTestId("butThemSach")).toBeDisabled();
      expect(screen.getByTestId("butLapPhieuMuon")).not.toBeDisabled();
    });

    // Submit borrow slip -> locks inputs & enables BM6 print.
    fireEvent.click(screen.getByTestId("butLapPhieuMuon"));
    await waitFor(() => {
      expect(screen.getByTestId("lblMaPhieuMuon")).toHaveTextContent("55");
      expect(screen.getByTestId("butLapPhieuMuon")).toBeDisabled();
      expect(screen.getByTestId("butInPhieuMuon")).not.toBeDisabled();
      expect(screen.getByTestId("butXoaSachMuon-10")).toBeDisabled();
    });

    fireEvent.click(screen.getByTestId("butInPhieuMuon"));
    expect(printSpy).toHaveBeenCalledTimes(1);
  });

  it("MH14 + MH15 support pre-save BM9 editing, state restoration, saving BM7, and post-save BM9 print", async () => {
    const printSpy = vi.spyOn(window, "print").mockImplementation(() => undefined);

    vi.mocked(readersApi.lookupReadersApi).mockResolvedValue({
      items: [
        {
          id: 2,
          full_name: "Nguyễn Thị Lan",
          birth_date: "1995-03-15",
          email: "lan@example.com",
          card_created_date: createdIso,
          card_expiry_date: expiryIso,
          total_debt: 2000,
        },
      ],
    });
    vi.mocked(circulationApi.getReturnContextApi).mockResolvedValue({
      reader: { id: 2, full_name: "Nguyễn Thị Lan", total_debt: 2000 },
      active_loans: [
        {
          borrow_detail_id: 101,
          copy_id: 76,
          title: "Thuật Toán",
          borrow_date: borrowPastIso,
          due_date: duePastIso,
          price: 30000,
        },
      ],
      params: { daily_fine_rate: 1000, compensation_rate: 1 },
    });
    vi.mocked(circulationApi.createReturnSlipApi).mockResolvedValue({
      return_slip_id: 88,
      reader_id: 2,
      full_name: "Nguyễn Thị Lan",
      return_date: todayIso,
      applied_fine_rate: 1000,
      period_fine_total: 36000, // 6 late days * 1000 + 30000 comp
      new_total_debt: 38000, // 2000 + 36000
      items: [
        {
          borrow_detail_id: 101,
          copy_id: 76,
          title: "Thuật Toán",
          borrow_date: borrowPastIso,
          due_date: duePastIso,
          borrow_days: 10,
          late_days: 6,
          return_condition: "Hư hỏng",
          late_fine: 6000,
          compensation_amount: 30000,
          loss_record_id: 19,
        },
      ],
    });
    vi.mocked(circulationApi.getLossRecordApi).mockResolvedValue({
      loss_record_id: 19,
      copy_id: 76,
      title: "Thuật Toán",
      return_date: todayIso,
      book_condition: "Hư hỏng",
      reader_full_name: "Nguyễn Thị Lan",
      applied_price: 30000,
      applied_comp_rate: 1,
      compensation_amount: 30000,
      new_total_debt: 38000,
    });

    renderAt("/circulation/returns/new");

    // Lookup reader once AuthProvider finishes loading.
    const lookupInput = await screen.findByTestId("cboTimDocGia");
    fireEvent.change(lookupInput, { target: { value: "2" } });
    fireEvent.click(screen.getByTestId("butTimDocGia"));

    await waitFor(() => {
      expect(screen.getByTestId("rowSachDangMuon-76")).toBeInTheDocument();
      expect(screen.getByTestId("lblTongNoHienTai")).toHaveTextContent("2.000 đồng");
    });

    // Check copy 76 -> late fine 6.000 -> total debt 8.000.
    fireEvent.click(screen.getByTestId("chkChonTra-76"));
    expect(screen.getByTestId("lblTienPhatKyNay")).toHaveTextContent("6.000 đồng");
    expect(screen.getByTestId("lblTongNoMoi")).toHaveTextContent("8.000 đồng");

    // Switch condition to "Mất" -> compensation 30.000 -> period fine 36.000, new debt 38.000.
    fireEvent.change(screen.getByTestId("cboTinhTrangTra-76"), {
      target: { value: "Mất" },
    });
    expect(screen.getByTestId("lblTienPhatKyNay")).toHaveTextContent("36.000 đồng");
    expect(screen.getByTestId("lblTongNoMoi")).toHaveTextContent("38.000 đồng");

    // Open MH15 pre-save mode via `butChiTietBM9-76`.
    fireEvent.click(screen.getByTestId("butChiTietBM9-76"));

    await waitFor(() => {
      expect(screen.getByTestId("lblMaPhieuXuLy")).toHaveTextContent(
        "(Chờ lưu cùng phiếu trả)"
      );
      expect(screen.getByTestId("lblTienBoiThuong")).toHaveTextContent("30.000 đồng");
      expect(screen.getByTestId("lblTongNoMoi")).toHaveTextContent("38.000 đồng");
      expect(screen.getByTestId("butInBM9")).toBeDisabled();
    });

    // Change condition to "Hư hỏng" and confirm BM9 -> returns to MH14 with updated condition!
    fireEvent.change(screen.getByTestId("cboTinhTrangSach"), {
      target: { value: "Hư hỏng" },
    });
    fireEvent.click(screen.getByTestId("butXacNhanBM9"));

    await waitFor(() => {
      expect(screen.getByTestId("cboTinhTrangTra-76")).toHaveValue("Hư hỏng");
      expect(screen.getByTestId("butLapPhieuTra")).not.toBeDisabled();
    });

    // Save BM7 -> locks controls, enables BM7 print & `butChuyenThuPhat`, keeps `butChiTietBM9` clickable!
    fireEvent.click(screen.getByTestId("butLapPhieuTra"));

    await waitFor(() => {
      expect(screen.getByTestId("lblMaPhieuTra")).toHaveTextContent("88");
      expect(screen.getByTestId("butLapPhieuTra")).toBeDisabled();
      expect(screen.getByTestId("butInPhieuTra")).not.toBeDisabled();
      expect(screen.getByTestId("butChuyenThuPhat")).not.toBeDisabled();
      expect(screen.getByTestId("butChiTietBM9-76")).not.toBeDisabled();
    });

    // Print BM7.
    fireEvent.click(screen.getByTestId("butInPhieuTra"));
    expect(printSpy).toHaveBeenCalledTimes(1);

    // Click `butChiTietBM9-76` post-save -> opens `/circulation/loss-records/19`, enables `butInBM9`!
    fireEvent.click(screen.getByTestId("butChiTietBM9-76"));

    await waitFor(() => {
      expect(screen.getByTestId("lblMaPhieuXuLy")).toHaveTextContent("19");
      expect(screen.getByTestId("cboTinhTrangSach")).toBeDisabled();
      expect(screen.queryByTestId("butXacNhanBM9")).not.toBeInTheDocument();
      expect(screen.getByTestId("butInBM9")).not.toBeDisabled();
    });

    fireEvent.click(screen.getByTestId("butInBM9"));
    expect(printSpy).toHaveBeenCalledTimes(2);
  });

  it("MH14 locks Lost/Damaged options without YC9 and MH15 redirects without draft", async () => {
    vi.mocked(authApi.getMeApi).mockResolvedValue(RETURN_ONLY_USER);
    vi.mocked(readersApi.lookupReadersApi).mockResolvedValue({
      items: [
        {
          id: 3,
          full_name: "Phạm Văn C",
          birth_date: "1995-01-01",
          email: "phamvanc@example.com",
          card_created_date: createdIso,
          card_expiry_date: expiryIso,
          total_debt: 0,
        },
      ],
    });
    vi.mocked(circulationApi.getReturnContextApi).mockResolvedValue({
      reader: { id: 3, full_name: "Phạm Văn C", total_debt: 0 },
      active_loans: [
        {
          borrow_detail_id: 201,
          copy_id: 91,
          title: "Cơ Sở Dữ Liệu",
          borrow_date: todayIso,
          due_date: addDaysIso(todayIso, 4)!,
          price: 40000,
        },
      ],
      params: { daily_fine_rate: 1000, compensation_rate: 1 },
    });

    renderAt("/circulation/returns/new");

    const lookupInput = await screen.findByTestId("cboTimDocGia");
    fireEvent.change(lookupInput, { target: { value: "3" } });
    fireEvent.click(screen.getByTestId("butTimDocGia"));

    await waitFor(() => {
      expect(screen.getByTestId("chkChonTra-91")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByTestId("chkChonTra-91"));
    const select = screen.getByTestId("cboTinhTrangTra-91") as HTMLSelectElement;
    const lostOpt = Array.from(select.options).find((o) => o.value === "Mất");
    const dmgOpt = Array.from(select.options).find((o) => o.value === "Hư hỏng");
    expect(lostOpt?.disabled).toBe(true);
    expect(dmgOpt?.disabled).toBe(true);
    expect(screen.queryByTestId("butChuyenThuPhat")).not.toBeInTheDocument();
  });

  it("MH15 redirects to MH14 when opened directly at pre-save route without draft context", async () => {
    renderAt("/circulation/returns/loss-form");

    await waitFor(() => {
      expect(screen.getByTestId("tblSachDangMuon")).toBeInTheDocument();
    });
  });

  it("MH16 enforces QĐ8 live math, handles 409 FINE_DEBT_CHANGED, locks after save, and prints BM8", async () => {
    const printSpy = vi.spyOn(window, "print").mockImplementation(() => undefined);

    vi.mocked(circulationApi.getFineContextApi).mockResolvedValue({
      reader_id: 5,
      full_name: "Ngô Kinh",
      total_debt: 4000,
      collection_date: todayIso,
    });
    vi.mocked(circulationApi.createFineReceiptApi)
      .mockRejectedValueOnce(
        new ApiError(
          409,
          "FINE_DEBT_CHANGED",
          "Số tiền thu không được vượt quá tổng nợ hiện tại của độc giả (tổng nợ hiện tại: 3.500 đồng)",
          { current_debt: 3500 }
        )
      )
      .mockResolvedValueOnce({
        fine_receipt_id: 12,
        reader_id: 5,
        full_name: "Ngô Kinh",
        collection_date: todayIso,
        debt_before: 3500,
        amount_collected: 3000,
        remaining_debt: 500,
      });

    renderAt("/circulation/fines/new?readerId=5&from=returns");

    await waitFor(() => {
      expect(screen.getByTestId("lblHoTenDocGia")).toHaveTextContent("Ngô Kinh");
      expect(screen.getByTestId("lblTongNo")).toHaveTextContent("4.000 đồng");
      expect(screen.getByTestId("lblConLai")).toHaveTextContent("4.000 đồng");
    });

    // Exceeding debt disables submit and displays "—".
    fireEvent.change(screen.getByTestId("numSoTienThu"), { target: { value: "5000" } });
    expect(screen.getByTestId("lblConLai")).toHaveTextContent("—");
    expect(screen.getByTestId("butLapPhieuThu")).toBeDisabled();

    // Valid 4000 triggers 409 FINE_DEBT_CHANGED (current_debt = 3500) -> refreshes lblTongNo & disables submit!
    fireEvent.change(screen.getByTestId("numSoTienThu"), { target: { value: "4000" } });
    expect(screen.getByTestId("lblConLai")).toHaveTextContent("0 đồng");
    fireEvent.click(screen.getByTestId("butLapPhieuThu"));

    await waitFor(() => {
      expect(screen.getByTestId("lblTongNo")).toHaveTextContent("3.500 đồng");
      expect(screen.getByTestId("lblConLai")).toHaveTextContent("—");
      expect(screen.getByTestId("butLapPhieuThu")).toBeDisabled();
    });

    // Enter 3000 -> ConLai = 500 -> submit succeeds -> locks inputs & enables BM8 print!
    fireEvent.change(screen.getByTestId("numSoTienThu"), { target: { value: "3000" } });
    expect(screen.getByTestId("lblConLai")).toHaveTextContent("500 đồng");
    fireEvent.click(screen.getByTestId("butLapPhieuThu"));

    await waitFor(() => {
      expect(screen.getByTestId("lblMaPhieuThu")).toHaveTextContent("12");
      expect(screen.getByTestId("lblTongNo")).toHaveTextContent("3.500 đồng");
      expect(screen.getByTestId("lblConLai")).toHaveTextContent("500 đồng");
      expect(screen.getByTestId("numSoTienThu")).toBeDisabled();
      expect(screen.getByTestId("butLapPhieuThu")).toBeDisabled();
      expect(screen.getByTestId("butInPhieuThu")).not.toBeDisabled();
    });

    fireEvent.click(screen.getByTestId("butInPhieuThu"));
    expect(printSpy).toHaveBeenCalledTimes(1);
    printSpy.mockRestore();
  });

  it("MH13 allows reader with TongNo > 0 to borrow when eligible (QĐ6) and blocks expired card or overdue loan", async () => {
    // 1. Reader with TongNo = 25.000, valid card, no overdue loans -> ALLOWED under "QĐ6".
    vi.mocked(readersApi.lookupReadersApi).mockResolvedValue({
      items: [
        {
          id: 5,
          full_name: "Nguyễn Có Nợ",
          birth_date: "1995-01-01",
          email: "cono@example.com",
          card_created_date: createdIso,
          card_expiry_date: expiryIso,
          total_debt: 25000,
        },
      ],
    });
    vi.mocked(circulationApi.getBorrowContextApi).mockResolvedValue({
      reader: {
        id: 5,
        full_name: "Nguyễn Có Nợ",
        card_created_date: createdIso,
        card_expiry_date: expiryIso,
      },
      active_loans: [],
      params: { max_borrow_books: 5, max_borrow_days: 4 },
    });
    vi.mocked(booksApi.getBookCopyDetailApi).mockImplementation(async (copyId) => ({
      copy_id: copyId,
      edition_id: 1,
      title_id: 1,
      title: `Sách #${copyId}`,
      genre_name: "A",
      authors: ["Tác giả A"],
      publisher: "NXB Trẻ",
      publish_year: 2024,
      price: 30000,
      receipt_date: receiptIso,
      last_return_date: null,
      status: "Có thể mượn",
    }));
    vi.mocked(circulationApi.createBorrowSlipApi).mockResolvedValue({
      borrow_slip_id: 91,
      reader_id: 5,
      full_name: "Nguyễn Có Nợ",
      borrow_date: todayIso,
      due_date: addDaysIso(todayIso, 4)!,
      items: [
        { copy_id: 76, title: "Sách #76", genre_name: "A", authors: ["Tác giả A"] },
        { copy_id: 91, title: "Sách #91", genre_name: "A", authors: ["Tác giả A"] },
      ],
    });

    const first = renderAt("/circulation/borrows/new");
    const lookupInput = await screen.findByTestId("cboTimDocGia");

    // M6 prefix IDs on MH13: DG005, CS076, MS091.
    fireEvent.change(lookupInput, { target: { value: "DG005" } });
    fireEvent.click(screen.getByTestId("butTimDocGia"));

    await waitFor(() => {
      expect(readersApi.lookupReadersApi).toHaveBeenCalledWith("5");
      expect(screen.getByTestId("lblHoTenDocGia")).toHaveTextContent("Nguyễn Có Nợ");
      expect(screen.getByTestId("txtMaCuonSach")).not.toBeDisabled();
    });

    fireEvent.change(screen.getByTestId("txtMaCuonSach"), { target: { value: "CS076" } });
    fireEvent.click(screen.getByTestId("butThemSach"));
    await waitFor(() => {
      expect(booksApi.getBookCopyDetailApi).toHaveBeenCalledWith(76);
      expect(screen.getByTestId("rowSachMuon-76")).toBeInTheDocument();
    });

    fireEvent.change(screen.getByTestId("txtMaCuonSach"), { target: { value: "MS091" } });
    fireEvent.click(screen.getByTestId("butThemSach"));
    await waitFor(() => {
      expect(booksApi.getBookCopyDetailApi).toHaveBeenCalledWith(91);
      expect(screen.getByTestId("rowSachMuon-91")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByTestId("butLapPhieuMuon"));
    await waitFor(() => {
      expect(circulationApi.createBorrowSlipApi).toHaveBeenCalledWith({
        reader_id: 5,
        borrow_date: todayIso,
        copy_ids: [76, 91],
      });
      expect(screen.getByTestId("lblMaPhieuMuon")).toHaveTextContent("91");
    });
    first.unmount();

    // 2. Expired card blocks borrowing.
    vi.mocked(readersApi.lookupReadersApi).mockResolvedValue({
      items: [
        {
          id: 6,
          full_name: "Độc Giả Hết Hạn",
          birth_date: "1995-01-01",
          email: "hethan@example.com",
          card_created_date: addDaysIso(todayIso, -200)!,
          card_expiry_date: addDaysIso(todayIso, -1)!,
          total_debt: 0,
        },
      ],
    });
    vi.mocked(circulationApi.getBorrowContextApi).mockResolvedValue({
      reader: {
        id: 6,
        full_name: "Độc Giả Hết Hạn",
        card_created_date: addDaysIso(todayIso, -200)!,
        card_expiry_date: addDaysIso(todayIso, -1)!,
      },
      active_loans: [],
      params: { max_borrow_books: 5, max_borrow_days: 4 },
    });

    const second = renderAt("/circulation/borrows/new");
    fireEvent.change(await screen.findByTestId("cboTimDocGia"), {
      target: { value: "6" },
    });
    fireEvent.click(screen.getByTestId("butTimDocGia"));

    await waitFor(() => {
      expect(screen.getByTestId("lblThongBao")).toHaveTextContent("đã hết hạn");
      expect(screen.getByTestId("txtMaCuonSach")).toBeDisabled();
      expect(screen.getByTestId("butLapPhieuMuon")).toBeDisabled();
    });
    second.unmount();

    // 3. Overdue loan blocks borrowing.
    vi.mocked(readersApi.lookupReadersApi).mockResolvedValue({
      items: [
        {
          id: 7,
          full_name: "Độc Giả Quá Hạn",
          birth_date: "1995-01-01",
          email: "quahan@example.com",
          card_created_date: createdIso,
          card_expiry_date: expiryIso,
          total_debt: 0,
        },
      ],
    });
    vi.mocked(circulationApi.getBorrowContextApi).mockResolvedValue({
      reader: {
        id: 7,
        full_name: "Độc Giả Quá Hạn",
        card_created_date: createdIso,
        card_expiry_date: expiryIso,
      },
      active_loans: [
        {
          borrow_detail_id: 500,
          copy_id: 88,
          title: "Sách Quá Hạn",
          borrow_date: borrowPastIso,
          due_date: duePastIso,
        },
      ],
      params: { max_borrow_books: 5, max_borrow_days: 4 },
    });

    renderAt("/circulation/borrows/new");
    fireEvent.change(await screen.findByTestId("cboTimDocGia"), {
      target: { value: "7" },
    });
    fireEvent.click(screen.getByTestId("butTimDocGia"));

    await waitFor(() => {
      expect(screen.getByTestId("lblThongBao")).toHaveTextContent("quá hạn");
      expect(screen.getByTestId("txtMaCuonSach")).toBeDisabled();
      expect(screen.getByTestId("butLapPhieuMuon")).toBeDisabled();
    });
  });

  it("MH13 clears tblSachMuon when editing reader input or hitting multi-match disambiguation (LOW)", async () => {
    vi.mocked(readersApi.lookupReadersApi)
      .mockResolvedValueOnce({
        items: [
          {
            id: 1,
            full_name: "Trần Văn A",
            birth_date: "1998-05-10",
            email: "tranvana@example.com",
            card_created_date: createdIso,
            card_expiry_date: expiryIso,
            total_debt: 0,
          },
        ],
      })
      .mockResolvedValueOnce({
        items: [
          {
            id: 1,
            full_name: "Trần Văn A",
            birth_date: "1998-05-10",
            email: "tranvana@example.com",
            card_created_date: createdIso,
            card_expiry_date: expiryIso,
            total_debt: 0,
          },
        ],
      })
      .mockResolvedValueOnce({
        items: [
          {
            id: 1,
            full_name: "Trần Văn A",
            birth_date: "1998-05-10",
            email: "tranvana@example.com",
            card_created_date: createdIso,
            card_expiry_date: expiryIso,
            total_debt: 0,
          },
          {
            id: 2,
            full_name: "Trần Văn An",
            birth_date: "1997-01-01",
            email: "tranvanan@example.com",
            card_created_date: createdIso,
            card_expiry_date: expiryIso,
            total_debt: 0,
          },
        ],
      });
    vi.mocked(circulationApi.getBorrowContextApi).mockResolvedValue({
      reader: {
        id: 1,
        full_name: "Trần Văn A",
        card_created_date: createdIso,
        card_expiry_date: expiryIso,
      },
      active_loans: [],
      params: { max_borrow_books: 5, max_borrow_days: 4 },
    });
    vi.mocked(booksApi.getBookCopyDetailApi).mockResolvedValue({
      copy_id: 10,
      edition_id: 1,
      title_id: 1,
      title: "Lập Trình Cơ Bản",
      genre_name: "A",
      authors: ["Trần Trung"],
      publisher: "NXB Trẻ",
      publish_year: 2024,
      price: 30000,
      receipt_date: receiptIso,
      last_return_date: null,
      status: "Có thể mượn",
    });

    renderAt("/circulation/borrows/new");

    const lookupInput = await screen.findByTestId("cboTimDocGia");
    fireEvent.change(lookupInput, { target: { value: "1" } });
    fireEvent.click(screen.getByTestId("butTimDocGia"));

    await waitFor(() => {
      expect(screen.getByTestId("txtMaCuonSach")).not.toBeDisabled();
    });

    fireEvent.change(screen.getByTestId("txtMaCuonSach"), { target: { value: "10" } });
    fireEvent.click(screen.getByTestId("butThemSach"));
    await waitFor(() => {
      expect(screen.getByTestId("rowSachMuon-10")).toBeInTheDocument();
    });

    // Editing reader lookup input clears queued borrow rows immediately.
    fireEvent.change(lookupInput, { target: { value: "Trần" } });
    expect(screen.queryByTestId("rowSachMuon-10")).not.toBeInTheDocument();

    // Re-load reader 1, re-add book 10, then trigger multi-match lookup -> clears rows & shows dropdown.
    fireEvent.change(lookupInput, { target: { value: "1" } });
    fireEvent.click(screen.getByTestId("butTimDocGia"));
    await waitFor(() => {
      expect(screen.getByTestId("txtMaCuonSach")).not.toBeDisabled();
    });
    fireEvent.change(screen.getByTestId("txtMaCuonSach"), { target: { value: "10" } });
    fireEvent.click(screen.getByTestId("butThemSach"));
    await waitFor(() => {
      expect(screen.getByTestId("rowSachMuon-10")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByTestId("butTimDocGia"));
    await waitFor(() => {
      expect(screen.getByTestId("lstGoiYDocGia")).toBeInTheDocument();
    });
    expect(screen.queryByTestId("rowSachMuon-10")).not.toBeInTheDocument();
  });

  it("MH14 unwraps DG005 prefix, validates return_date < borrow_date, and submits mixed Normal + Lost return (M6/LOW)", async () => {
    vi.mocked(readersApi.lookupReadersApi).mockResolvedValue({
      items: [
        {
          id: 5,
          full_name: "Lê Minh Tâm",
          birth_date: "1996-02-02",
          email: "tam.le@example.com",
          card_created_date: createdIso,
          card_expiry_date: expiryIso,
          total_debt: 1000,
        },
      ],
    });
    vi.mocked(circulationApi.getReturnContextApi).mockResolvedValue({
      reader: { id: 5, full_name: "Lê Minh Tâm", total_debt: 1000 },
      active_loans: [
        {
          borrow_detail_id: 301,
          copy_id: 41,
          title: "Sách Bình Thường",
          borrow_date: todayIso,
          due_date: addDaysIso(todayIso, 4)!,
          price: 20000,
        },
        {
          borrow_detail_id: 302,
          copy_id: 42,
          title: "Sách Bị Mất",
          borrow_date: borrowPastIso,
          due_date: duePastIso,
          price: 50000,
        },
      ],
      params: { daily_fine_rate: 1000, compensation_rate: 1 },
    });
    vi.mocked(circulationApi.createReturnSlipApi).mockResolvedValue({
      return_slip_id: 95,
      reader_id: 5,
      full_name: "Lê Minh Tâm",
      return_date: todayIso,
      applied_fine_rate: 1000,
      period_fine_total: 56000,
      new_total_debt: 57000,
      items: [
        {
          borrow_detail_id: 301,
          copy_id: 41,
          title: "Sách Bình Thường",
          borrow_date: todayIso,
          due_date: addDaysIso(todayIso, 4)!,
          borrow_days: 0,
          late_days: 0,
          return_condition: "Bình thường",
          late_fine: 0,
          compensation_amount: 0,
          loss_record_id: null,
        },
        {
          borrow_detail_id: 302,
          copy_id: 42,
          title: "Sách Bị Mất",
          borrow_date: borrowPastIso,
          due_date: duePastIso,
          borrow_days: 10,
          late_days: 6,
          return_condition: "Mất",
          late_fine: 6000,
          compensation_amount: 50000,
          loss_record_id: 31,
        },
      ],
    });

    renderAt("/circulation/returns/new");

    fireEvent.change(await screen.findByTestId("cboTimDocGia"), {
      target: { value: "DG005" },
    });
    fireEvent.click(screen.getByTestId("butTimDocGia"));

    await waitFor(() => {
      expect(readersApi.lookupReadersApi).toHaveBeenCalledWith("5");
      expect(screen.getByTestId("chkChonTra-41")).toBeInTheDocument();
      expect(screen.getByTestId("chkChonTra-42")).toBeInTheDocument();
    });

    // Check copy 41 (borrowed today) and backdate dtpNgayTra to yesterday -> return_date < borrow_date error!
    fireEvent.click(screen.getByTestId("chkChonTra-41"));
    const yesterdayIso = addDaysIso(todayIso, -1)!;
    fireEvent.change(screen.getByTestId("dtpNgayTra"), {
      target: { value: formatDateVN(yesterdayIso) },
    });
    expect(screen.getByTestId("lblThongBao")).toHaveTextContent(
      "Ngày trả không được trước ngày mượn"
    );
    expect(screen.getByTestId("butLapPhieuTra")).toBeDisabled();

    // Restore return date to today, also check copy 42 as "Mất" -> mixed Normal + Lost return!
    fireEvent.change(screen.getByTestId("dtpNgayTra"), {
      target: { value: formatDateVN(todayIso) },
    });
    fireEvent.click(screen.getByTestId("chkChonTra-42"));
    fireEvent.change(screen.getByTestId("cboTinhTrangTra-42"), {
      target: { value: "Mất" },
    });

    expect(screen.getByTestId("lblTienPhatKyNay")).toHaveTextContent("56.000 đồng");
    expect(screen.getByTestId("lblTongNoMoi")).toHaveTextContent("57.000 đồng");

    fireEvent.click(screen.getByTestId("butLapPhieuTra"));
    await waitFor(() => {
      expect(circulationApi.createReturnSlipApi).toHaveBeenCalledWith({
        reader_id: 5,
        return_date: todayIso,
        items: [
          { copy_id: 41, return_condition: "Bình thường" },
          { copy_id: 42, return_condition: "Mất" },
        ],
      });
      expect(screen.getByTestId("lblMaPhieuTra")).toHaveTextContent("95");
    });
  });

  it("MH16 unwraps DG005 prefix, locks input when total_debt === 0, and rejects negative/decimal amounts (M6/LOW)", async () => {
    vi.mocked(readersApi.lookupReadersApi).mockResolvedValue({
      items: [
        {
          id: 5,
          full_name: "Độc Giả Không Nợ",
          birth_date: "1994-01-01",
          email: "khongno@example.com",
          card_created_date: createdIso,
          card_expiry_date: expiryIso,
          total_debt: 0,
        },
      ],
    });
    vi.mocked(circulationApi.getFineContextApi).mockResolvedValueOnce({
      reader_id: 5,
      full_name: "Độc Giả Không Nợ",
      total_debt: 0,
      collection_date: todayIso,
    });

    const first = renderAt("/circulation/fines/new");

    fireEvent.change(await screen.findByTestId("cboTimDocGia"), {
      target: { value: "DG005" },
    });
    fireEvent.click(screen.getByTestId("butTimDocGia"));

    await waitFor(() => {
      expect(readersApi.lookupReadersApi).toHaveBeenCalledWith("5");
      expect(screen.getByTestId("lblThongBao")).toHaveTextContent(
        "Độc giả hiện không có nợ tiền phạt"
      );
    });
    expect(screen.getByTestId("numSoTienThu")).toBeDisabled();
    expect(screen.getByTestId("butLapPhieuThu")).toBeDisabled();
    first.unmount();

    // Negative and decimal inputs rejected on a reader with debt.
    vi.mocked(circulationApi.getFineContextApi).mockResolvedValueOnce({
      reader_id: 8,
      full_name: "Độc Giả Có Nợ",
      total_debt: 5000,
      collection_date: todayIso,
    });

    renderAt("/circulation/fines/new?readerId=8");
    await waitFor(() => {
      expect(screen.getByTestId("numSoTienThu")).not.toBeDisabled();
    });

    fireEvent.change(screen.getByTestId("numSoTienThu"), {
      target: { value: "-1000" },
    });
    expect(screen.getByTestId("lblThongBao")).toHaveTextContent(
      "số nguyên dương lớn hơn 0"
    );
    expect(screen.getByTestId("butLapPhieuThu")).toBeDisabled();

    fireEvent.change(screen.getByTestId("numSoTienThu"), {
      target: { value: "1500.5" },
    });
    expect(screen.getByTestId("lblThongBao")).toHaveTextContent(
      "số nguyên dương lớn hơn 0"
    );
    expect(screen.getByTestId("butLapPhieuThu")).toBeDisabled();
  });

  it("MH13 previews book copies in realtime with all status badges and adds available copy on click", async () => {
    vi.mocked(readersApi.lookupReadersApi).mockResolvedValue({
      items: [
        {
          id: 1,
          full_name: "Trần Văn A",
          birth_date: "1998-05-10",
          email: "tranvana@example.com",
          card_created_date: createdIso,
          card_expiry_date: expiryIso,
          total_debt: 0,
        },
      ],
    });
    vi.mocked(circulationApi.getBorrowContextApi).mockResolvedValue({
      reader: {
        id: 1,
        full_name: "Trần Văn A",
        card_created_date: createdIso,
        card_expiry_date: expiryIso,
      },
      active_loans: [],
      params: { max_borrow_books: 5, max_borrow_days: 4 },
    });
    vi.mocked(booksApi.lookupBookCopiesApi).mockResolvedValue({
      items: [
        {
          copy_id: 10,
          title: "Lập Trình Python",
          genre_name: "A",
          authors: ["Hồ Thanh Phong"],
          publisher: "NXB Trẻ",
          publish_year: 2024,
          status: "Có thể mượn",
        },
        {
          copy_id: 11,
          title: "Lập Trình Python",
          genre_name: "A",
          authors: ["Hồ Thanh Phong"],
          publisher: "NXB Trẻ",
          publish_year: 2024,
          status: "Đang được mượn",
        },
        {
          copy_id: 12,
          title: "Lập Trình Python",
          genre_name: "A",
          authors: ["Hồ Thanh Phong"],
          publisher: "NXB Trẻ",
          publish_year: 2024,
          status: "Ngừng lưu hành",
        },
      ],
    });
    vi.mocked(booksApi.getBookCopyDetailApi).mockResolvedValue({
      copy_id: 10,
      edition_id: 1,
      title_id: 1,
      title: "Lập Trình Python",
      genre_name: "A",
      authors: ["Hồ Thanh Phong"],
      publisher: "NXB Trẻ",
      publish_year: 2024,
      price: 90000,
      receipt_date: receiptIso,
      last_return_date: null,
      status: "Có thể mượn",
    });

    renderAt("/circulation/borrows/new");

    const readerInput = await screen.findByTestId("cboTimDocGia");
    fireEvent.change(readerInput, { target: { value: "1" } });
    fireEvent.click(screen.getByTestId("butTimDocGia"));

    await waitFor(() => {
      expect(screen.getByTestId("txtMaCuonSach")).not.toBeDisabled();
    });

    // Typing "1" previews matching copies with all 3 status badges in realtime.
    fireEvent.change(screen.getByTestId("txtMaCuonSach"), {
      target: { value: "1" },
    });

    await waitFor(() => {
      expect(booksApi.lookupBookCopiesApi).toHaveBeenCalledWith("1");
      expect(screen.getByTestId("lstGoiYCuonSach")).toBeInTheDocument();
    });
    expect(screen.getByTestId("optCuonSach-10")).toHaveTextContent("Có thể mượn");
    expect(screen.getByTestId("optCuonSach-10")).not.toBeDisabled();
    expect(screen.getByTestId("optCuonSach-11")).toHaveTextContent("Đang được mượn");
    expect(screen.getByTestId("optCuonSach-11")).toBeDisabled();
    expect(screen.getByTestId("optCuonSach-12")).toHaveTextContent("Ngừng lưu hành");
    expect(screen.getByTestId("optCuonSach-12")).toBeDisabled();

    // Clicking the available copy adds it to tblSachMuon and closes the dropdown.
    fireEvent.click(screen.getByTestId("optCuonSach-10"));

    await waitFor(() => {
      expect(booksApi.getBookCopyDetailApi).toHaveBeenCalledWith(10);
      expect(screen.getByTestId("rowSachMuon-10")).toBeInTheDocument();
      expect(screen.queryByTestId("lstGoiYCuonSach")).not.toBeInTheDocument();
    });
  });

  it("MH13 displays borrow slip history (tblLichSuPhieuMuon), opens detail dialog, and reprints BM6", async () => {
    const printSpy = vi.spyOn(window, "print").mockImplementation(() => undefined);

    vi.mocked(circulationApi.listBorrowSlipsApi).mockResolvedValue({
      items: [
        {
          borrow_slip_id: 44,
          reader_id: 1,
          full_name: "Trần Văn A",
          borrow_date: borrowPastIso,
          due_date: duePastIso,
          total_books: 2,
          returned_books: 1,
        },
      ],
    });
    vi.mocked(circulationApi.getBorrowSlipDetailApi).mockResolvedValue({
      borrow_slip_id: 44,
      reader_id: 1,
      full_name: "Trần Văn A",
      borrow_date: borrowPastIso,
      due_date: duePastIso,
      items: [
        {
          copy_id: 10,
          title: "Lập Trình Python",
          genre_name: "A",
          authors: ["Hồ Thanh Phong"],
          is_returned: true,
          return_slip_id: 66,
          return_date: todayIso,
        },
        {
          copy_id: 11,
          title: "Cấu Trúc Dữ Liệu",
          genre_name: "B",
          authors: ["Nam Cao"],
          is_returned: false,
          return_slip_id: null,
          return_date: null,
        },
      ],
    });

    renderAt("/circulation/borrows/new");

    await waitFor(() => {
      expect(screen.getByTestId("tblLichSuPhieuMuon")).toHaveTextContent("#44");
    });
    expect(screen.getByTestId("tblLichSuPhieuMuon")).toHaveTextContent("Đã trả 1/2");

    fireEvent.click(screen.getByTestId("butXemPhieuMuon-44"));

    await waitFor(() => {
      expect(circulationApi.getBorrowSlipDetailApi).toHaveBeenCalledWith(44);
      expect(screen.getByTestId("tblChiTietPhieuMuonLichSu")).toHaveTextContent(
        "Lập Trình Python"
      );
    });
    expect(screen.getByTestId("tblChiTietPhieuMuonLichSu")).toHaveTextContent("Đã trả");
    expect(screen.getByTestId("tblChiTietPhieuMuonLichSu")).toHaveTextContent("Đang mượn");

    fireEvent.click(screen.getByTestId("butInLaiBM6"));
    expect(printSpy).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByTestId("butDongChiTietPhieuMuon"));
    await waitFor(() => {
      expect(screen.queryByTestId("dlgChiTietPhieuMuon")).not.toBeInTheDocument();
    });

    printSpy.mockRestore();
  });

  it("MH14 displays return slip history (tblLichSuPhieuTra), reprints BM7, and navigates to BM9", async () => {
    const printSpy = vi.spyOn(window, "print").mockImplementation(() => undefined);

    vi.mocked(circulationApi.listReturnSlipsApi).mockResolvedValue({
      items: [
        {
          return_slip_id: 66,
          reader_id: 2,
          full_name: "Nguyễn Thị Lan",
          return_date: todayIso,
          total_books: 2,
          loss_damage_count: 1,
          period_fine_total: 36000,
          new_total_debt: 38000,
        },
      ],
    });
    vi.mocked(circulationApi.getReturnSlipDetailApi).mockResolvedValue({
      return_slip_id: 66,
      reader_id: 2,
      full_name: "Nguyễn Thị Lan",
      return_date: todayIso,
      applied_fine_rate: 1000,
      period_fine_total: 36000,
      new_total_debt: 38000,
      items: [
        {
          borrow_detail_id: 101,
          copy_id: 75,
          title: "Sách Bình Thường",
          borrow_date: todayIso,
          due_date: addDaysIso(todayIso, 4)!,
          borrow_days: 0,
          late_days: 0,
          return_condition: "Bình thường",
          late_fine: 0,
          compensation_amount: 0,
          loss_record_id: null,
        },
        {
          borrow_detail_id: 102,
          copy_id: 76,
          title: "Thuật Toán",
          borrow_date: borrowPastIso,
          due_date: duePastIso,
          borrow_days: 10,
          late_days: 6,
          return_condition: "Mất",
          late_fine: 6000,
          compensation_amount: 30000,
          loss_record_id: 21,
        },
      ],
    });
    vi.mocked(circulationApi.getLossRecordApi).mockResolvedValue({
      loss_record_id: 21,
      copy_id: 76,
      title: "Thuật Toán",
      return_date: todayIso,
      book_condition: "Mất",
      reader_full_name: "Nguyễn Thị Lan",
      applied_price: 30000,
      applied_comp_rate: 1,
      compensation_amount: 30000,
      new_total_debt: 38000,
    });

    renderAt("/circulation/returns/new");

    await waitFor(() => {
      expect(screen.getByTestId("tblLichSuPhieuTra")).toHaveTextContent("#66");
    });
    expect(screen.getByTestId("tblLichSuPhieuTra")).toHaveTextContent("36.000 đồng");

    fireEvent.click(screen.getByTestId("butXemPhieuTra-66"));

    await waitFor(() => {
      expect(circulationApi.getReturnSlipDetailApi).toHaveBeenCalledWith(66);
      expect(screen.getByTestId("tblChiTietPhieuTraLichSu")).toHaveTextContent(
        "Thuật Toán"
      );
    });
    expect(screen.getByTestId("butXemBM9LichSu-21")).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("butInLaiBM7"));
    expect(printSpy).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByTestId("butXemBM9LichSu-21"));
    await waitFor(() => {
      expect(screen.getByTestId("lblMaPhieuXuLy")).toHaveTextContent("21");
    });

    printSpy.mockRestore();
  });

  it("MH16 displays fine receipt history (tblLichSuPhieuThu), opens detail dialog, and reprints BM8", async () => {
    const printSpy = vi.spyOn(window, "print").mockImplementation(() => undefined);

    vi.mocked(circulationApi.listFineReceiptsApi).mockResolvedValue({
      items: [
        {
          fine_receipt_id: 33,
          reader_id: 5,
          full_name: "Ngô Kinh",
          collection_date: todayIso,
          debt_before: 4000,
          amount_collected: 3000,
          remaining_debt: 1000,
        },
      ],
    });

    renderAt("/circulation/fines/new");

    await waitFor(() => {
      expect(screen.getByTestId("tblLichSuPhieuThu")).toHaveTextContent("#33");
    });
    expect(screen.getByTestId("tblLichSuPhieuThu")).toHaveTextContent("Ngô Kinh");
    expect(screen.getByTestId("tblLichSuPhieuThu")).toHaveTextContent("3.000 đồng");

    fireEvent.click(screen.getByTestId("butXemPhieuThu-33"));

    await waitFor(() => {
      expect(screen.getByTestId("dlgChiTietPhieuThu")).toBeInTheDocument();
    });
    expect(screen.getByTestId("dlgChiTietPhieuThu")).toHaveTextContent("4.000 đồng");
    expect(screen.getByTestId("dlgChiTietPhieuThu")).toHaveTextContent("1.000 đồng");

    fireEvent.click(screen.getByTestId("butInLaiBM8"));
    expect(printSpy).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByTestId("butDongChiTietPhieuThu"));
    await waitFor(() => {
      expect(screen.queryByTestId("dlgChiTietPhieuThu")).not.toBeInTheDocument();
    });

    printSpy.mockRestore();
  });

  it("MH13 enables Edit/Cancel on unreturned borrow slips, disables on returned slips, and executes update & delete", async () => {
    vi.mocked(circulationApi.listBorrowSlipsApi).mockResolvedValue({
      items: [
        {
          borrow_slip_id: 80,
          reader_id: 5,
          full_name: "Trần Văn Đang Mượn",
          borrow_date: todayIso,
          due_date: addDaysIso(todayIso, 4)!,
          total_books: 2,
          returned_books: 0,
        },
        {
          borrow_slip_id: 79,
          reader_id: 6,
          full_name: "Nguyễn Thị Đã Trả",
          borrow_date: borrowPastIso,
          due_date: duePastIso,
          total_books: 1,
          returned_books: 1,
        },
      ],
    });
    vi.mocked(circulationApi.getBorrowSlipDetailApi).mockResolvedValue({
      borrow_slip_id: 80,
      reader_id: 5,
      full_name: "Trần Văn Đang Mượn",
      borrow_date: todayIso,
      due_date: addDaysIso(todayIso, 4)!,
      items: [
        {
          copy_id: 11,
          title: "Sách A",
          genre_name: "A",
          authors: ["Tác giả 1"],
          is_returned: false,
          return_slip_id: null,
          return_date: null,
        },
        {
          copy_id: 12,
          title: "Sách B (nhập nhầm)",
          genre_name: "B",
          authors: ["Tác giả 2"],
          is_returned: false,
          return_slip_id: null,
          return_date: null,
        },
      ],
    });
    vi.mocked(circulationApi.getBorrowContextApi).mockResolvedValue({
      reader: {
        id: 5,
        full_name: "Trần Văn Đang Mượn",
        card_created_date: createdIso,
        card_expiry_date: expiryIso,
      },
      active_loans: [
        {
          borrow_detail_id: 501,
          copy_id: 11,
          title: "Sách A",
          borrow_date: todayIso,
          due_date: addDaysIso(todayIso, 4)!,
        },
        {
          borrow_detail_id: 502,
          copy_id: 12,
          title: "Sách B (nhập nhầm)",
          borrow_date: todayIso,
          due_date: addDaysIso(todayIso, 4)!,
        },
      ],
      params: { max_borrow_books: 5, max_borrow_days: 4 },
    });
    vi.mocked(circulationApi.updateBorrowSlipApi).mockResolvedValue({
      borrow_slip_id: 80,
      reader_id: 5,
      full_name: "Trần Văn Đang Mượn",
      borrow_date: todayIso,
      due_date: addDaysIso(todayIso, 4)!,
      items: [
        {
          copy_id: 11,
          title: "Sách A",
          genre_name: "A",
          authors: ["Tác giả 1"],
          is_returned: false,
          return_slip_id: null,
          return_date: null,
        },
      ],
    });
    vi.mocked(circulationApi.deleteBorrowSlipApi).mockResolvedValue({
      message: "Hủy phiếu mượn sách thành công",
    });

    renderAt("/circulation/borrows/new");

    await waitFor(() => {
      expect(screen.getByTestId("butSuaPhieuMuon-80")).toBeInTheDocument();
    });

    // Returned slip #79 has Edit and Cancel disabled.
    expect(screen.getByTestId("butSuaPhieuMuon-79")).toBeDisabled();
    expect(screen.getByTestId("butXoaPhieuMuon-79")).toBeDisabled();

    // Unreturned slip #80 opens Edit modal, removes copy #12, and saves.
    expect(screen.getByTestId("butSuaPhieuMuon-80")).not.toBeDisabled();
    fireEvent.click(screen.getByTestId("butSuaPhieuMuon-80"));

    await waitFor(() => {
      expect(screen.getByTestId("butGoSachSuaPhieuMuon-12")).toBeInTheDocument();
    });
    fireEvent.click(screen.getByTestId("butGoSachSuaPhieuMuon-12"));
    fireEvent.click(screen.getByTestId("butLuuSuaPhieuMuon"));

    await waitFor(() => {
      expect(circulationApi.updateBorrowSlipApi).toHaveBeenCalledWith(80, {
        borrow_date: todayIso,
        copy_ids: [11],
      });
    });

    // Cancel unreturned slip #80 via confirmation dialog.
    fireEvent.click(screen.getByTestId("butXoaPhieuMuon-80"));
    await waitFor(() => {
      expect(screen.getByTestId("butXacNhanXoaPhieuMuon")).toBeInTheDocument();
    });
    fireEvent.click(screen.getByTestId("butXacNhanXoaPhieuMuon"));

    await waitFor(() => {
      expect(circulationApi.deleteBorrowSlipApi).toHaveBeenCalledWith(80);
    });
  });

  it("MH14 applies disabled late-fine toggle and custom damage tier rate when returning a damaged copy", async () => {
    vi.mocked(circulationApi.getReturnContextApi).mockResolvedValue({
      reader: { id: 9, full_name: "Phạm Thị Hư Hỏng", total_debt: 0 },
      active_loans: [
        {
          borrow_detail_id: 701,
          copy_id: 88,
          title: "Kỹ Thuật Phần Mềm",
          borrow_date: borrowPastIso,
          due_date: duePastIso,
          price: 100000,
        },
      ],
      params: {
        daily_fine_rate: 1000,
        compensation_rate: 1,
        apply_late_fine: false,
        apply_compensation: true,
        damage_levels: [
          {
            id: 1,
            damage_rate: 25,
            compensation_rate: 0.3,
            description: "Hư hỏng nhẹ",
          },
          {
            id: 2,
            damage_rate: 50,
            compensation_rate: 0.5,
            description: "Hư hỏng trung bình",
          },
        ],
      },
    });
    vi.mocked(circulationApi.createReturnSlipApi).mockResolvedValue({
      return_slip_id: 120,
      reader_id: 9,
      full_name: "Phạm Thị Hư Hỏng",
      return_date: todayIso,
      applied_fine_rate: 0,
      period_fine_total: 50000,
      new_total_debt: 50000,
      items: [
        {
          borrow_detail_id: 701,
          copy_id: 88,
          title: "Kỹ Thuật Phần Mềm",
          borrow_date: borrowPastIso,
          due_date: duePastIso,
          borrow_days: 10,
          late_days: 6,
          return_condition: "Hư hỏng",
          applied_damage_rate: 50,
          applied_comp_rate: 0.5,
          late_fine: 0,
          compensation_amount: 50000,
          loss_record_id: 41,
        },
      ],
    });

    renderAt("/circulation/returns/new?readerId=9");

    await waitFor(() => {
      expect(screen.getByTestId("chkChonTra-88")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByTestId("chkChonTra-88"));
    fireEvent.change(screen.getByTestId("cboTinhTrangTra-88"), {
      target: { value: "Hư hỏng" },
    });

    await waitFor(() => {
      expect(screen.getByTestId("cboMucHuHong-88")).toBeInTheDocument();
    });
    // Default tier 25% -> 30.000đ (late fine is 0 because apply_late_fine=false).
    expect(screen.getByTestId("lblTienPhatKyNay")).toHaveTextContent("30.000 đồng");

    // Switch to 50% tier -> 50.000đ and submit with damage_rate=50.
    fireEvent.change(screen.getByTestId("cboMucHuHong-88"), {
      target: { value: "50" },
    });
    expect(screen.getByTestId("lblTienPhatKyNay")).toHaveTextContent("50.000 đồng");

    fireEvent.click(screen.getByTestId("butLapPhieuTra"));
    await waitFor(() => {
      expect(circulationApi.createReturnSlipApi).toHaveBeenCalledWith({
        reader_id: 9,
        return_date: todayIso,
        items: [{ copy_id: 88, return_condition: "Hư hỏng", damage_rate: 50 }],
      });
    });
  });
});
