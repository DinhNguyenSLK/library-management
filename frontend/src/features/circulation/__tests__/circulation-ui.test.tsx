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
    getBookCopyDetailApi: vi.fn(),
  };
});
vi.mock("@/features/circulation/api/circulation-api", async (importOriginal) => {
  const actual = await importOriginal<typeof circulationApi>();
  return {
    ...actual,
    getBorrowContextApi: vi.fn(),
    createBorrowSlipApi: vi.fn(),
    getReturnContextApi: vi.fn(),
    createReturnSlipApi: vi.fn(),
    getLossRecordApi: vi.fn(),
    getFineContextApi: vi.fn(),
    createFineReceiptApi: vi.fn(),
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
  });

  it("MH13 enforces QĐ6 eligibility, quota capping, copy lookup, save locking, and BM6 print", async () => {
    const printSpy = vi.spyOn(window, "print").mockImplementation(() => undefined);

    vi.mocked(readersApi.lookupReadersApi).mockResolvedValue({
      items: [
        {
          id: 1,
          full_name: "Trần Văn A",
          birth_date: "1998-05-10",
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
  });
});
