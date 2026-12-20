import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AppRouter } from "@/app/router";
import { AuthProvider } from "@/features/auth/context/AuthContext";
import * as authApi from "@/features/auth/api/auth-api";
import * as settingsApi from "@/features/settings/api/settings-api";
import * as readersApi from "@/features/readers/api/readers-api";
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
vi.mock("@/features/readers/api/readers-api", async (importOriginal) => {
  const actual = await importOriginal<typeof readersApi>();
  return {
    ...actual,
    searchReadersApi: vi.fn(),
    lookupReadersApi: vi.fn(),
    createReaderApi: vi.fn(),
    getReaderDetailApi: vi.fn(),
    updateReaderApi: vi.fn(),
    deleteReaderApi: vi.fn(),
    getRenewalContextApi: vi.fn(),
    renewReaderCardApi: vi.fn(),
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

describe("Phase 3 Reader Management screens (MH04–MH08)", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(authApi.getMeApi).mockResolvedValue(LIBRARIAN_USER);
    vi.mocked(settingsApi.getSettingsApi).mockResolvedValue(DEFAULT_SETTINGS);
    vi.mocked(settingsApi.listCatalogApi).mockResolvedValue({
      items: [
        { id: 1, name: "X" },
        { id: 2, name: "Y" },
      ],
    });
  });

  it("MH04 renders BM3 list, gates action buttons, runs 5 AND filters, and prints BM3", async () => {
    const printSpy = vi.spyOn(window, "print").mockImplementation(() => undefined);

    vi.mocked(readersApi.searchReadersApi).mockResolvedValue({
      total: 2,
      items: [
        {
          id: 1,
          full_name: "Ngô Kinh",
          reader_type_id: 1,
          reader_type_name: "X",
          card_expiry_date: "2027-04-22",
          total_debt: 5000,
        },
        {
          id: 2,
          full_name: "Trần Lan",
          reader_type_id: 2,
          reader_type_name: "Y",
          card_expiry_date: "2025-01-01",
          total_debt: 0,
        },
      ],
    });

    renderAt("/readers");

    await waitFor(() => {
      expect(screen.getByTestId("tblDanhSachDocGia")).toHaveTextContent("Ngô Kinh");
    });

    // Debt-aware fine button gating: reader 1 (debt 5.000) enabled, reader 2 (debt 0) disabled.
    expect(screen.getByTestId("butThuPhat-1")).not.toBeDisabled();
    expect(screen.getByTestId("butThuPhat-2")).toBeDisabled();
    expect(screen.getByTestId("butInDanhSach")).not.toBeDisabled();

    // Clicking print triggers window.print().
    fireEvent.click(screen.getByTestId("butInDanhSach"));
    expect(printSpy).toHaveBeenCalledTimes(1);

    // Invalid reader ID rejected client-side without calling API again.
    fireEvent.change(screen.getByTestId("txtMaDocGia"), { target: { value: "0" } });
    fireEvent.click(screen.getByTestId("butTimKiem"));
    expect(screen.getByTestId("lblThongBao")).toHaveTextContent("số nguyên dương");

    // Submit combined 5 AND filters.
    fireEvent.change(screen.getByTestId("txtMaDocGia"), { target: { value: "1" } });
    fireEvent.change(screen.getByTestId("txtHoTen"), { target: { value: "Ngô" } });
    fireEvent.change(screen.getByTestId("cboLoaiDocGia"), { target: { value: "1" } });
    fireEvent.change(screen.getByTestId("cboTinhTrangThe"), { target: { value: "valid" } });
    fireEvent.change(screen.getByTestId("cboTinhTrangNo"), { target: { value: "has_debt" } });
    fireEvent.click(screen.getByTestId("butTimKiem"));

    await waitFor(() => {
      expect(readersApi.searchReadersApi).toHaveBeenLastCalledWith({
        reader_id: 1,
        full_name: "Ngô",
        reader_type_id: 1,
        card_status: "valid",
        debt_status: "has_debt",
      });
    });

    // Empty search result disables print button and displays empty notice.
    vi.mocked(readersApi.searchReadersApi).mockResolvedValueOnce({ total: 0, items: [] });
    fireEvent.click(screen.getByTestId("butLamMoi"));
    await waitFor(() => {
      expect(screen.getByTestId("lblThongBao")).toHaveTextContent(
        "Không tìm thấy độc giả phù hợp"
      );
    });
    expect(screen.getByTestId("butInDanhSach")).toBeDisabled();

    printSpy.mockRestore();
  });

  it("MH05 validates QĐ1 dynamically, computes Formula (2.1), locks after save, prints BM1, and resets", async () => {
    const printSpy = vi.spyOn(window, "print").mockImplementation(() => undefined);

    vi.mocked(readersApi.createReaderApi).mockResolvedValue({
      id: 101,
      full_name: "Ngô Kinh",
      reader_type_id: 1,
      reader_type_name: "X",
      birth_date: "1978-09-27",
      address: "98 Yên Đỗ",
      email: "nmkhang@yahoo.com",
      card_created_date: "2004-10-22",
      card_expiry_date: "2005-04-22",
      total_debt: 0,
    });

    renderAt("/readers/new");

    await waitFor(() => {
      expect(screen.getByTestId("cboLoaiDocGia")).toHaveTextContent("X");
    });

    expect(screen.getByTestId("lblMaDocGia")).toHaveTextContent("(Tự động cấp sau khi lưu)");
    expect(screen.getByTestId("lblTongNo")).toHaveTextContent("0 đồng");
    expect(screen.getByTestId("butInThe")).toBeDisabled();

    // Enter Table 2.3 example date and verify live Formula (2.1) preview.
    fireEvent.change(screen.getByTestId("dtpNgayLapThe"), {
      target: { value: "22/10/2004" },
    });
    expect(screen.getByTestId("lblNgayHetHan")).toHaveTextContent("22/04/2005");

    // Enter underage birth date (age 17 at 22/10/2004) -> immediate warning & blocks POST.
    fireEvent.change(screen.getByTestId("txtHoTen"), { target: { value: "Ngô Kinh" } });
    fireEvent.change(screen.getByTestId("cboLoaiDocGia"), { target: { value: "1" } });
    fireEvent.change(screen.getByTestId("dtpNgaySinh"), {
      target: { value: "23/10/1986" },
    });
    fireEvent.change(screen.getByTestId("txtDiaChi"), { target: { value: "98 Yên Đỗ" } });
    fireEvent.change(screen.getByTestId("txtEmail"), {
      target: { value: "nmkhang@yahoo.com" },
    });
    fireEvent.click(screen.getByTestId("butLapThe"));
    expect(screen.getByTestId("lblThongBao")).toHaveTextContent("18 đến 55 tuổi");
    expect(readersApi.createReaderApi).not.toHaveBeenCalled();

    // Fix birth date to Table 2.3 value and submit.
    fireEvent.change(screen.getByTestId("dtpNgaySinh"), {
      target: { value: "27/09/1978" },
    });
    fireEvent.click(screen.getByTestId("butLapThe"));

    await waitFor(() => {
      expect(screen.getByTestId("lblMaDocGia")).toHaveTextContent("101");
    });
    expect(screen.getByTestId("lblThongBao")).toHaveTextContent(
      "Lập thẻ độc giả thành công"
    );
    // Inputs & submit locked after save; print button enabled.
    expect(screen.getByTestId("txtHoTen")).toBeDisabled();
    expect(screen.getByTestId("butLapThe")).toBeDisabled();
    expect(screen.getByTestId("butInThe")).not.toBeDisabled();

    fireEvent.click(screen.getByTestId("butInThe"));
    expect(printSpy).toHaveBeenCalledTimes(1);

    // Reset unlocks inputs and restores defaults.
    fireEvent.click(screen.getByTestId("butLamMoi"));
    expect(screen.getByTestId("txtHoTen")).not.toBeDisabled();
    expect(screen.getByTestId("txtHoTen")).toHaveValue("");
    expect(screen.getByTestId("butInThe")).toBeDisabled();
    expect(screen.getByTestId("butLapThe")).not.toBeDisabled();

    printSpy.mockRestore();
  });

  it("MH06 detects unchanged snapshot without PUT and updates reader info cleanly", async () => {
    vi.mocked(readersApi.getReaderDetailApi).mockResolvedValue({
      id: 7,
      full_name: "Lê Quốc Hùng",
      reader_type_id: 1,
      reader_type_name: "X",
      birth_date: "1995-05-05",
      address: "10 Hai Bà Trưng",
      email: "hung@example.com",
      card_created_date: "2025-01-10",
      card_expiry_date: "2025-07-10",
      total_debt: 2000,
      can_delete: true,
      transaction_counts: { renewals: 0, borrows: 0, returns: 0, fines: 0 },
    });
    vi.mocked(readersApi.updateReaderApi).mockResolvedValue({
      id: 7,
      full_name: "Lê Quốc Hùng Mới",
      reader_type_id: 2,
      reader_type_name: "Y",
      birth_date: "1995-05-05",
      address: "10 Hai Bà Trưng",
      email: "hung@example.com",
      card_created_date: "2025-01-10",
      card_expiry_date: "2025-07-10",
      total_debt: 2000,
    });
    vi.mocked(readersApi.searchReadersApi).mockResolvedValue({ total: 0, items: [] });

    renderAt("/readers/7/edit");

    await waitFor(() => {
      expect(screen.getByTestId("txtHoTen")).toHaveValue("Lê Quốc Hùng");
    });
    expect(screen.getByTestId("lblNgayLapThe")).toHaveTextContent("10/01/2025");
    expect(screen.getByTestId("lblTongNo")).toHaveTextContent("2.000 đồng");

    // Unchanged save shows warning and skips PUT.
    fireEvent.change(screen.getByTestId("txtHoTen"), { target: { value: "  Lê Quốc Hùng  " } });
    fireEvent.click(screen.getByTestId("butLuuCapNhat"));
    expect(screen.getByTestId("lblThongBao")).toHaveTextContent(
      "Không có thay đổi nào để lưu"
    );
    expect(readersApi.updateReaderApi).not.toHaveBeenCalled();

    // Modify name & reader type -> submits PUT and redirects to MH04 with green flash.
    fireEvent.change(screen.getByTestId("txtHoTen"), {
      target: { value: "Lê Quốc Hùng Mới" },
    });
    fireEvent.change(screen.getByTestId("cboLoaiDocGia"), { target: { value: "2" } });
    fireEvent.click(screen.getByTestId("butLuuCapNhat"));

    await waitFor(() => {
      expect(screen.getByTestId("lblThongBao")).toHaveTextContent(
        "Cập nhật thông tin độc giả thành công"
      );
    });
    expect(readersApi.updateReaderApi).toHaveBeenCalledWith(7, {
      full_name: "Lê Quốc Hùng Mới",
      reader_type_id: 2,
      birth_date: "1995-05-05",
      address: "10 Hai Bà Trưng",
      email: "hung@example.com",
    });
  });

  it("MH07 enforces ON DELETE RESTRICT on initial load and concurrent 409 conflict", async () => {
    vi.mocked(readersApi.getReaderDetailApi).mockResolvedValue({
      id: 9,
      full_name: "Độc giả mới",
      reader_type_id: 1,
      reader_type_name: "X",
      birth_date: "2000-01-01",
      address: "TP.HCM",
      email: "new@example.com",
      card_created_date: "2026-01-01",
      card_expiry_date: "2026-07-01",
      total_debt: 0,
      can_delete: true,
      transaction_counts: { renewals: 0, borrows: 0, returns: 0, fines: 0 },
    });
    vi.mocked(readersApi.deleteReaderApi).mockRejectedValueOnce(
      new ApiError(
        409,
        "READER_HAS_TRANSACTIONS",
        "Không thể xóa độc giả đã phát sinh giao dịch trong hệ thống",
        {
          transaction_counts: { renewals: 1, borrows: 0, returns: 0, fines: 0 },
        }
      )
    );

    renderAt("/readers/9/delete");

    await waitFor(() => {
      expect(screen.getByTestId("lblHoTen")).toHaveTextContent("Độc giả mới");
    });
    expect(screen.getByTestId("butXacNhanXoa")).not.toBeDisabled();

    // Concurrent 409 disables confirm delete button and updates warning.
    fireEvent.click(screen.getByTestId("butXacNhanXoa"));
    await waitFor(() => {
      expect(screen.getByTestId("lblThongBao")).toHaveTextContent(
        "Không thể xóa độc giả đã phát sinh giao dịch trong hệ thống"
      );
    });
    expect(screen.getByTestId("butXacNhanXoa")).toBeDisabled();
    expect(screen.getByTestId("lblCanhBaoXoa")).toHaveTextContent("ON DELETE RESTRICT");
  });

  it("MH08 supports multi-match lookup, early-renewal confirmation modal, concurrent 409, and BM2 print", async () => {
    const printSpy = vi.spyOn(window, "print").mockImplementation(() => undefined);

    vi.mocked(readersApi.lookupReadersApi).mockResolvedValue({
      items: [
        {
          id: 10,
          full_name: "Nguyễn Văn A",
          birth_date: "1998-05-10",
          card_created_date: "2025-01-01",
          card_expiry_date: "2027-01-01",
          total_debt: 0,
        },
        {
          id: 11,
          full_name: "Nguyễn Văn A",
          birth_date: "1995-03-02",
          card_created_date: "2025-01-01",
          card_expiry_date: "2025-07-01",
          total_debt: 0,
        },
      ],
    });

    vi.mocked(readersApi.getRenewalContextApi).mockResolvedValue({
      reader: {
        id: 10,
        full_name: "Nguyễn Văn A",
        birth_date: "1998-05-10",
        card_created_date: "2025-01-01",
        card_expiry_date: "2026-12-31",
      },
      last_renewal_date: null,
      params: { min_age: 18, max_age: 55, card_validity_months: 6 },
    });

    vi.mocked(readersApi.renewReaderCardApi).mockResolvedValue({
      id: 55,
      reader_id: 10,
      full_name: "Nguyễn Văn A",
      renewal_date: "2026-12-01",
      old_expiry_date: "2026-12-31",
      new_expiry_date: "2027-06-01",
    });

    renderAt("/readers/renew");

    await waitFor(() => {
      expect(screen.getByTestId("cboTimDocGia")).toBeInTheDocument();
    });
    expect(screen.getByTestId("butGiaHan")).toBeDisabled();

    // Multi-match lookup opens disambiguation dropdown and keeps butGiaHan disabled.
    fireEvent.change(screen.getByTestId("cboTimDocGia"), {
      target: { value: "Nguyễn Văn A" },
    });
    fireEvent.click(screen.getByTestId("butTimDocGia"));

    await waitFor(() => {
      expect(screen.getByTestId("optDocGia-10")).toBeInTheDocument();
    });
    expect(screen.getByTestId("butGiaHan")).toBeDisabled();

    // Pick reader 10 from suggestion dropdown.
    fireEvent.click(screen.getByTestId("optDocGia-10"));
    await waitFor(() => {
      expect(screen.getByTestId("lblHoTenDocGia")).toHaveTextContent("Nguyễn Văn A");
    });
    expect(screen.getByTestId("lblNgayHetHanCu")).toHaveTextContent("31/12/2026");
    expect(screen.getByTestId("butGiaHan")).not.toBeDisabled();

    // Set renewal date to 01/12/2026 (still valid -> 30 days lost) -> opens dlgCanhBaoConHan!
    fireEvent.change(screen.getByTestId("dtpNgayGiaHan"), {
      target: { value: "01/12/2026" },
    });
    expect(screen.getByTestId("lblNgayHetHanMoi")).toHaveTextContent("01/06/2027");

    fireEvent.click(screen.getByTestId("butGiaHan"));
    await waitFor(() => {
      expect(screen.getByTestId("dlgCanhBaoConHan")).toBeInTheDocument();
    });
    expect(screen.getByTestId("dlgCanhBaoConHan")).toHaveTextContent("30 ngày");

    // Cancel modal shows amber "Hủy gia hạn" and does NOT call API.
    fireEvent.click(screen.getByTestId("butHuyGiaHan"));
    await waitFor(() => {
      expect(screen.getByTestId("lblThongBao")).toHaveTextContent("Hủy gia hạn");
    });
    expect(readersApi.renewReaderCardApi).not.toHaveBeenCalled();

    // Trigger modal again and confirm -> sends confirmed=true, preserves old expiry, enables print!
    fireEvent.click(screen.getByTestId("butGiaHan"));
    await waitFor(() => {
      expect(screen.getByTestId("butXacNhanGiaHan")).toBeInTheDocument();
    });
    fireEvent.click(screen.getByTestId("butXacNhanGiaHan"));

    await waitFor(() => {
      expect(screen.getByTestId("lblThongBao")).toHaveTextContent(
        "Gia hạn thẻ độc giả thành công"
      );
    });
    expect(readersApi.renewReaderCardApi).toHaveBeenCalledWith(10, {
      renewal_date: "2026-12-01",
      confirmed: true,
    });
    expect(screen.getByTestId("lblNgayHetHanCu")).toHaveTextContent("31/12/2026");
    expect(screen.getByTestId("lblNgayHetHanMoi")).toHaveTextContent("01/06/2027");
    expect(screen.getByTestId("butGiaHan")).toBeDisabled();
    expect(screen.getByTestId("butInPhieu")).not.toBeDisabled();

    fireEvent.click(screen.getByTestId("butInPhieu"));
    expect(printSpy).toHaveBeenCalledTimes(1);

    printSpy.mockRestore();
  });

  it("MH08 handles ?readerId auto-load and concurrent 409 RENEWAL_CONFIRMATION_REQUIRED handshake", async () => {
    vi.mocked(readersApi.getRenewalContextApi).mockResolvedValue({
      reader: {
        id: 22,
        full_name: "Phạm Thị Minh",
        birth_date: "1999-04-12",
        card_created_date: "2025-01-01",
        card_expiry_date: "2025-07-01",
      },
      last_renewal_date: null,
      params: { min_age: 18, max_age: 55, card_validity_months: 6 },
    });

    vi.mocked(readersApi.renewReaderCardApi)
      .mockRejectedValueOnce(
        new ApiError(
          409,
          "RENEWAL_CONFIRMATION_REQUIRED",
          "Thẻ độc giả vẫn còn hạn sử dụng.",
          {
            old_expiry_date: "2026-08-01",
            new_expiry_date: "2026-08-01",
            days_lost: 181,
            last_renewal_date: "2026-02-01",
          }
        )
      )
      .mockResolvedValueOnce({
        id: 77,
        reader_id: 22,
        full_name: "Phạm Thị Minh",
        renewal_date: "2026-02-01",
        old_expiry_date: "2026-08-01",
        new_expiry_date: "2026-08-01",
      });

    renderAt("/readers/renew?readerId=22");

    await waitFor(() => {
      expect(screen.getByTestId("lblHoTenDocGia")).toHaveTextContent("Phạm Thị Minh");
    });
    expect(screen.getByTestId("lblNgayHetHanCu")).toHaveTextContent("01/07/2025");

    // Card looks expired at 01/02/2026 -> sends confirmed: false directly.
    fireEvent.change(screen.getByTestId("dtpNgayGiaHan"), {
      target: { value: "01/02/2026" },
    });
    fireEvent.click(screen.getByTestId("butGiaHan"));

    // Concurrent 409 refreshes lblNgayHetHanCu to 01/08/2026 and opens modal with 181 days lost.
    await waitFor(() => {
      expect(screen.getByTestId("dlgCanhBaoConHan")).toBeInTheDocument();
    });
    expect(screen.getByTestId("lblNgayHetHanCu")).toHaveTextContent("01/08/2026");
    expect(screen.getByTestId("dlgCanhBaoConHan")).toHaveTextContent("181 ngày");
    expect(readersApi.renewReaderCardApi).toHaveBeenNthCalledWith(1, 22, {
      renewal_date: "2026-02-01",
      confirmed: false,
    });

    // Confirming modal sends confirmed: true and completes slip.
    fireEvent.click(screen.getByTestId("butXacNhanGiaHan"));
    await waitFor(() => {
      expect(screen.getByTestId("lblThongBao")).toHaveTextContent(
        "Gia hạn thẻ độc giả thành công"
      );
    });
    expect(readersApi.renewReaderCardApi).toHaveBeenNthCalledWith(2, 22, {
      renewal_date: "2026-02-01",
      confirmed: true,
    });
  });
});
