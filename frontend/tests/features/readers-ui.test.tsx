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
    checkDuplicateReadersApi: vi.fn(),
    createReaderApi: vi.fn(),
    getReaderDetailApi: vi.fn(),
    updateReaderApi: vi.fn(),
    deleteReaderApi: vi.fn(),
    getRenewalContextApi: vi.fn(),
    renewReaderCardApi: vi.fn(),
    listRenewalsApi: vi.fn(),
    getRenewalDetailApi: vi.fn(),
    updateRenewalSlipApi: vi.fn(),
    deleteRenewalSlipApi: vi.fn(),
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
    vi.mocked(readersApi.checkDuplicateReadersApi).mockResolvedValue({
      items: [],
      total: 0,
    });
    vi.mocked(readersApi.listRenewalsApi).mockResolvedValue({
      items: [],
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
          birth_date: "1978-09-27",
          email: "nmkhang@yahoo.com",
          card_expiry_date: "2027-04-22",
          total_debt: 5000,
        },
        {
          id: 2,
          full_name: "Trần Lan",
          reader_type_id: 2,
          reader_type_name: "Y",
          birth_date: "1996-08-14",
          email: "lan.tran@example.com",
          card_expiry_date: "2025-01-01",
          total_debt: 0,
        },
      ],
    });

    renderAt("/readers");

    await waitFor(() => {
      expect(screen.getByTestId("tblDanhSachDocGia")).toHaveTextContent("Ngô Kinh");
    });
    expect(screen.getByTestId("tblDanhSachDocGia")).not.toHaveTextContent(
      "27/09/1978"
    );
    expect(screen.getByTestId("tblDanhSachDocGia")).not.toHaveTextContent(
      "nmkhang@yahoo.com"
    );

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
    expect(screen.getByTestId("lblCanhBaoXoa")).toHaveTextContent(
      "đã phát sinh giao dịch trong hệ thống"
    );
  });

  it("MH08 supports multi-match lookup, early-renewal confirmation modal, concurrent 409, and BM2 print", async () => {
    const printSpy = vi.spyOn(window, "print").mockImplementation(() => undefined);

    vi.mocked(readersApi.lookupReadersApi).mockResolvedValue({
      items: [
        {
          id: 10,
          full_name: "Nguyễn Văn A",
          birth_date: "1998-05-10",
          email: "vana10@example.com",
          card_created_date: "2025-01-01",
          card_expiry_date: "2027-01-01",
          total_debt: 0,
        },
        {
          id: 11,
          full_name: "Nguyễn Văn A",
          birth_date: "1995-03-02",
          email: "vana11@example.com",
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
      new_expiry_date: "2027-06-30",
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
    expect(screen.getByTestId("optDocGia-10")).toHaveTextContent(
      "10/05/1998 · vana10@example.com"
    );
    expect(screen.getByTestId("optDocGia-11")).toHaveTextContent(
      "02/03/1995 · vana11@example.com"
    );
    expect(screen.getByTestId("butGiaHan")).toBeDisabled();

    // Pick reader 10 from suggestion dropdown.
    fireEvent.click(screen.getByTestId("optDocGia-10"));
    await waitFor(() => {
      expect(screen.getByTestId("lblHoTenDocGia")).toHaveTextContent("Nguyễn Văn A");
    });
    expect(screen.getByTestId("lblNgayHetHanCu")).toHaveTextContent("31/12/2026");
    expect(screen.getByTestId("butGiaHan")).not.toBeDisabled();

    // Set renewal date to 01/12/2026 (still valid) -> stacks +6 months from 31/12/2026 = 30/06/2027!
    fireEvent.change(screen.getByTestId("dtpNgayGiaHan"), {
      target: { value: "01/12/2026" },
    });
    expect(screen.getByTestId("lblNgayHetHanMoi")).toHaveTextContent("30/06/2027");
    expect(screen.getByTestId("lblGoiYGiaHan")).toHaveTextContent("cộng nối tiếp");

    // Submit directly (no days lost -> no early-loss penalty dialog).
    fireEvent.click(screen.getByTestId("butGiaHan"));

    await waitFor(() => {
      expect(screen.getByTestId("lblThongBao")).toHaveTextContent(
        "Gia hạn thẻ độc giả thành công"
      );
    });
    expect(readersApi.renewReaderCardApi).toHaveBeenCalledWith(10, {
      renewal_date: "2026-12-01",
      confirmed: true,
      expected_old_expiry_date: "2026-12-31",
    });
    expect(screen.getByTestId("lblNgayHetHanCu")).toHaveTextContent("31/12/2026");
    expect(screen.getByTestId("lblNgayHetHanMoi")).toHaveTextContent("30/06/2027");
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
            old_expiry_date: "2026-06-15",
            new_expiry_date: "2026-12-15",
            days_lost: 0,
            last_renewal_date: "2025-12-15",
          }
        )
      )
      .mockResolvedValueOnce({
        id: 77,
        reader_id: 22,
        full_name: "Phạm Thị Minh",
        renewal_date: "2026-02-01",
        old_expiry_date: "2026-06-15",
        new_expiry_date: "2026-12-15",
      });

    renderAt("/readers/renew?readerId=22");

    await waitFor(() => {
      expect(screen.getByTestId("lblHoTenDocGia")).toHaveTextContent("Phạm Thị Minh");
    });
    expect(screen.getByTestId("lblNgayHetHanCu")).toHaveTextContent("01/07/2025");

    // Card looks expired at 01/02/2026 -> submits with expected_old_expiry_date=2025-07-01.
    fireEvent.change(screen.getByTestId("dtpNgayGiaHan"), {
      target: { value: "01/02/2026" },
    });
    fireEvent.click(screen.getByTestId("butGiaHan"));

    // Concurrent 409 refreshes lblNgayHetHanCu to 15/06/2026 and opens confirmation modal.
    await waitFor(() => {
      expect(screen.getByTestId("dlgCanhBaoConHan")).toBeInTheDocument();
    });
    expect(screen.getByTestId("lblNgayHetHanCu")).toHaveTextContent("15/06/2026");
    expect(readersApi.renewReaderCardApi).toHaveBeenNthCalledWith(1, 22, {
      renewal_date: "2026-02-01",
      confirmed: true,
      expected_old_expiry_date: "2025-07-01",
    });

    // Confirming modal sends confirmed: true with latest expected_old_expiry_date and completes slip.
    fireEvent.click(screen.getByTestId("butXacNhanGiaHan"));
    await waitFor(() => {
      expect(screen.getByTestId("lblThongBao")).toHaveTextContent(
        "Gia hạn thẻ độc giả thành công"
      );
    });
    expect(readersApi.renewReaderCardApi).toHaveBeenNthCalledWith(2, 22, {
      renewal_date: "2026-02-01",
      confirmed: true,
      expected_old_expiry_date: "2026-06-15",
    });
  });

  it("MH08 stacks early renewal expiry from old_expiry_date and handles concurrent 409 non-extension (H3)", async () => {
    vi.mocked(settingsApi.getSettingsApi).mockResolvedValue({
      ...DEFAULT_SETTINGS,
      ThoiHanThe: 1,
    });
    vi.mocked(readersApi.getRenewalContextApi).mockResolvedValue({
      reader: {
        id: 30,
        full_name: "Đỗ Minh Khoa",
        birth_date: "1996-06-15",
        card_created_date: "2026-01-30",
        card_expiry_date: "2026-03-30",
      },
      last_renewal_date: null,
      params: { min_age: 18, max_age: 55, card_validity_months: 1 },
    });

    const firstRender = renderAt("/readers/renew?readerId=30");

    await waitFor(() => {
      expect(screen.getByTestId("lblHoTenDocGia")).toHaveTextContent("Đỗ Minh Khoa");
    });

    // Renewing early on 28/02/2026 stacks +1 month from 30/03/2026 -> 30/04/2026 (valid!).
    fireEvent.change(screen.getByTestId("dtpNgayGiaHan"), {
      target: { value: "28/02/2026" },
    });
    expect(screen.getByTestId("lblNgayHetHanMoi")).toHaveTextContent("30/04/2026");
    expect(screen.getByTestId("butGiaHan")).not.toBeDisabled();

    firstRender.unmount();

    // Concurrent 409 returning new_expiry <= old_expiry shows error banner instead of modal.
    vi.mocked(settingsApi.getSettingsApi).mockResolvedValue(DEFAULT_SETTINGS);
    vi.mocked(readersApi.getRenewalContextApi).mockResolvedValue({
      reader: {
        id: 31,
        full_name: "Trịnh Quốc Bảo",
        birth_date: "1997-04-10",
        card_created_date: "2025-01-01",
        card_expiry_date: "2025-07-01",
      },
      last_renewal_date: null,
      params: { min_age: 18, max_age: 55, card_validity_months: 6 },
    });
    vi.mocked(readersApi.renewReaderCardApi).mockRejectedValueOnce(
      new ApiError(
        409,
        "RENEWAL_CONFIRMATION_REQUIRED",
        "Thẻ độc giả vẫn còn hạn sử dụng.",
        {
          old_expiry_date: "2026-08-01",
          new_expiry_date: "2026-08-01",
          days_lost: 0,
          last_renewal_date: "2026-02-01",
        }
      )
    );

    renderAt("/readers/renew?readerId=31");

    await waitFor(() => {
      expect(screen.getByTestId("lblHoTenDocGia")).toHaveTextContent("Trịnh Quốc Bảo");
    });

    fireEvent.change(screen.getByTestId("dtpNgayGiaHan"), {
      target: { value: "01/02/2026" },
    });
    fireEvent.click(screen.getByTestId("butGiaHan"));

    await waitFor(() => {
      expect(screen.getByTestId("lblThongBao")).toHaveTextContent(
        "Ngày hết hạn mới (01/08/2026) phải sau ngày hết hạn hiện tại (01/08/2026)"
      );
    });
    expect(screen.queryByTestId("dlgCanhBaoConHan")).not.toBeInTheDocument();
    expect(screen.getByTestId("lblNgayHetHanCu")).toHaveTextContent("01/08/2026");
  });

  it("MH06 allows editing DiaChi/Email with unchanged NgaySinh after age bounds narrowed, handles PHIEUGIAHAN 400, and disables Today button when card_created_date < today (H2/LOW)", async () => {
    // Reader was 17 on 2025-01-10 (birth_date 2007-05-01); current TuoiToiThieu is 18.
    vi.mocked(readersApi.getReaderDetailApi).mockResolvedValue({
      id: 40,
      full_name: "Võ Minh Anh",
      reader_type_id: 1,
      reader_type_name: "X",
      birth_date: "2007-05-01",
      address: "12 Lý Tự Trọng",
      email: "anh.old@example.com",
      card_created_date: "2025-01-10",
      card_expiry_date: "2025-07-10",
      total_debt: 0,
      can_delete: false,
      transaction_counts: { renewals: 1, borrows: 0, returns: 0, fines: 0 },
    });
    vi.mocked(readersApi.updateReaderApi)
      .mockResolvedValueOnce({
        id: 40,
        full_name: "Võ Minh Anh",
        reader_type_id: 1,
        reader_type_name: "X",
        birth_date: "2007-05-01",
        address: "99 Nguyễn Huệ",
        email: "anh.new@example.com",
        card_created_date: "2025-01-10",
        card_expiry_date: "2025-07-10",
        total_debt: 0,
      })
      .mockRejectedValueOnce(
        new ApiError(
          400,
          "BIRTH_DATE_RENEWAL_CONFLICT",
          "Ngày sinh mới làm tuổi độc giả tại phiếu gia hạn lịch sử không thỏa qui định QĐ2"
        )
      );
    vi.mocked(readersApi.searchReadersApi).mockResolvedValue({ total: 0, items: [] });

    const firstRender = renderAt("/readers/40/edit");

    await waitFor(() => {
      expect(screen.getByTestId("txtHoTen")).toHaveValue("Võ Minh Anh");
    });

    // LOW: DatePickerVN "Hôm nay" button is disabled when maxIso (card_created_date) < today.
    fireEvent.click(screen.getByRole("button", { name: "Chọn ngày từ lịch" }));
    expect(screen.getByRole("button", { name: "Hôm nay" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Đóng" }));

    // Typing valid Email must NOT trigger an unrelated age error banner.
    fireEvent.change(screen.getByTestId("txtEmail"), {
      target: { value: "anh.new@example.com" },
    });
    expect(screen.queryByTestId("lblThongBao")).not.toBeInTheDocument();

    fireEvent.change(screen.getByTestId("txtDiaChi"), {
      target: { value: "99 Nguyễn Huệ" },
    });
    fireEvent.click(screen.getByTestId("butLuuCapNhat"));

    await waitFor(() => {
      expect(readersApi.updateReaderApi).toHaveBeenCalledWith(40, {
        full_name: "Võ Minh Anh",
        reader_type_id: 1,
        birth_date: "2007-05-01",
        address: "99 Nguyễn Huệ",
        email: "anh.new@example.com",
      });
    });

    firstRender.unmount();

    // Changing NgaySinh and getting backend PHIEUGIAHAN age-conflict 400 displays backend error.
    renderAt("/readers/40/edit");
    await waitFor(() => {
      expect(screen.getByTestId("txtHoTen")).toHaveValue("Võ Minh Anh");
    });

    fireEvent.change(screen.getByTestId("dtpNgaySinh"), {
      target: { value: "01/05/2000" },
    });
    fireEvent.click(screen.getByTestId("butLuuCapNhat"));

    await waitFor(() => {
      expect(screen.getByTestId("lblThongBao")).toHaveTextContent(
        "Ngày sinh mới làm tuổi độc giả tại phiếu gia hạn lịch sử không thỏa qui định QĐ2"
      );
    });
  });

  it("MH04 and MH08 unwrap DG prefix IDs and normalize NFD Vietnamese input to NFC (M6/H1)", async () => {
    const nfdName = "Nguye\u0302\u0303n Va\u0306n A";
    const nfcName = "Nguyễn Văn A";

    vi.mocked(readersApi.searchReadersApi).mockResolvedValue({ total: 0, items: [] });

    const mh04 = renderAt("/readers");
    await waitFor(() => {
      expect(screen.getByTestId("txtMaDocGia")).toBeInTheDocument();
    });

    fireEvent.change(screen.getByTestId("txtMaDocGia"), { target: { value: "DG007" } });
    fireEvent.change(screen.getByTestId("txtHoTen"), { target: { value: `  ${nfdName}  ` } });
    fireEvent.click(screen.getByTestId("butTimKiem"));

    await waitFor(() => {
      expect(readersApi.searchReadersApi).toHaveBeenLastCalledWith({
        reader_id: 7,
        full_name: nfcName,
      });
    });
    mh04.unmount();

    vi.mocked(readersApi.lookupReadersApi).mockResolvedValue({
      items: [
        {
          id: 10,
          full_name: nfcName,
          birth_date: "1998-05-10",
          email: "vana10@example.com",
          card_created_date: "2025-01-01",
          card_expiry_date: "2025-07-01",
          total_debt: 0,
        },
      ],
    });
    vi.mocked(readersApi.getRenewalContextApi).mockResolvedValue({
      reader: {
        id: 10,
        full_name: nfcName,
        birth_date: "1998-05-10",
        card_created_date: "2025-01-01",
        card_expiry_date: "2025-07-01",
      },
      last_renewal_date: null,
      params: { min_age: 18, max_age: 55, card_validity_months: 6 },
    });

    renderAt("/readers/renew");
    await waitFor(() => {
      expect(screen.getByTestId("cboTimDocGia")).toBeInTheDocument();
    });

    fireEvent.change(screen.getByTestId("cboTimDocGia"), {
      target: { value: "DG010" },
    });
    fireEvent.click(screen.getByTestId("butTimDocGia"));

    await waitFor(() => {
      expect(readersApi.lookupReadersApi).toHaveBeenCalledWith("10");
      expect(screen.getByTestId("lblHoTenDocGia")).toHaveTextContent(nfcName);
    });
  });

  it("MH05 blocks duplicate email outright and soft-warns on same name+birth_date with different email", async () => {
    vi.mocked(readersApi.checkDuplicateReadersApi)
      .mockResolvedValueOnce({
        total: 1,
        items: [
          {
            id: 5,
            full_name: "Ngô Kinh",
            reader_type_name: "X",
            birth_date: "1978-09-27",
            email: "nmkhang@yahoo.com",
            card_expiry_date: "2026-04-22",
            matched_email: true,
            matched_name_and_birth_date: true,
          },
        ],
      })
      .mockResolvedValue({
        total: 1,
        items: [
          {
            id: 5,
            full_name: "Ngô Kinh",
            reader_type_name: "X",
            birth_date: "1978-09-27",
            email: "nmkhang@yahoo.com",
            card_expiry_date: "2026-04-22",
            matched_email: false,
            matched_name_and_birth_date: true,
          },
        ],
      });
    vi.mocked(readersApi.createReaderApi).mockResolvedValue({
      id: 102,
      full_name: "Ngô Kinh",
      reader_type_id: 1,
      reader_type_name: "X",
      birth_date: "1978-09-27",
      address: "98 Yên Đỗ",
      email: "ngokinh.new@yahoo.com",
      card_created_date: "2004-10-22",
      card_expiry_date: "2005-04-22",
      total_debt: 0,
    });

    renderAt("/readers/new");

    await waitFor(() => {
      expect(screen.getByTestId("cboLoaiDocGia")).toHaveTextContent("X");
    });

    fireEvent.change(screen.getByTestId("txtHoTen"), { target: { value: "Ngô Kinh" } });
    fireEvent.change(screen.getByTestId("cboLoaiDocGia"), { target: { value: "1" } });
    fireEvent.change(screen.getByTestId("dtpNgaySinh"), {
      target: { value: "27/09/1978" },
    });
    fireEvent.change(screen.getByTestId("dtpNgayLapThe"), {
      target: { value: "22/10/2004" },
    });
    fireEvent.change(screen.getByTestId("txtDiaChi"), { target: { value: "98 Yên Đỗ" } });
    fireEvent.change(screen.getByTestId("txtEmail"), {
      target: { value: "nmkhang@yahoo.com" },
    });

    // Duplicate email -> blocked with red error, NO confirmation modal, NO POST!
    fireEvent.click(screen.getByTestId("butLapThe"));
    await waitFor(() => {
      expect(screen.getByTestId("lblThongBao")).toHaveTextContent("không thể sử dụng trùng lặp");
    });
    expect(screen.queryByTestId("dlgCanhBaoTrungDocGia")).not.toBeInTheDocument();
    expect(readersApi.createReaderApi).not.toHaveBeenCalled();

    // Changing to a unique email with same name+birth_date -> opens soft confirmation modal!
    fireEvent.change(screen.getByTestId("txtEmail"), {
      target: { value: "ngokinh.new@yahoo.com" },
    });
    fireEvent.click(screen.getByTestId("butLapThe"));

    await waitFor(() => {
      expect(screen.getByTestId("dlgCanhBaoTrungDocGia")).toBeInTheDocument();
    });
    expect(screen.getByTestId("dlgCanhBaoTrungDocGia")).toHaveTextContent("#5");
    expect(readersApi.createReaderApi).not.toHaveBeenCalled();

    // Canceling closes modal, preserves form values, and skips POST.
    fireEvent.click(screen.getByTestId("butHuyTrungDocGia"));
    await waitFor(() => {
      expect(screen.queryByTestId("dlgCanhBaoTrungDocGia")).not.toBeInTheDocument();
    });
    expect(screen.getByTestId("txtHoTen")).toHaveValue("Ngô Kinh");
    expect(readersApi.createReaderApi).not.toHaveBeenCalled();

    // Submitting again and confirming creates the reader and locks the form.
    fireEvent.click(screen.getByTestId("butLapThe"));
    await waitFor(() => {
      expect(screen.getByTestId("butXacNhanLapTheTrung")).toBeInTheDocument();
    });
    fireEvent.click(screen.getByTestId("butXacNhanLapTheTrung"));

    await waitFor(() => {
      expect(screen.getByTestId("lblMaDocGia")).toHaveTextContent("102");
    });
    expect(readersApi.createReaderApi).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("butLapThe")).toBeDisabled();
  });

  it("MH04 filters table in realtime while typing and MH08 previews lookup suggestions without clicking Search", async () => {
    vi.mocked(readersApi.searchReadersApi).mockImplementation(async (filters = {}) => {
      const allReaders: readersApi.ReaderSummary[] = [
        {
          id: 1,
          full_name: "Nguyễn Văn An",
          reader_type_id: 1,
          reader_type_name: "X",
          birth_date: "1998-05-10",
          email: "an.nguyen@example.com",
          card_expiry_date: "2027-04-22",
          total_debt: 0,
        },
        {
          id: 2,
          full_name: "Trần Thị Lan",
          reader_type_id: 2,
          reader_type_name: "Y",
          birth_date: "1996-08-14",
          email: "lan.tran@example.com",
          card_expiry_date: "2027-01-01",
          total_debt: 0,
        },
      ];
      const keyword = filters.full_name?.toLowerCase() ?? "";
      const filtered = keyword
        ? allReaders.filter((item) => item.full_name.toLowerCase().includes(keyword))
        : allReaders;
      return { total: filtered.length, items: filtered };
    });

    const mh04 = renderAt("/readers");
    await waitFor(() => {
      expect(screen.getByTestId("tblDanhSachDocGia")).toHaveTextContent("Trần Thị Lan");
    });

    // Typing "Nguyễn" filters the MH04 table automatically after debounce without clicking butTimKiem.
    fireEvent.change(screen.getByTestId("txtHoTen"), { target: { value: "Nguyễn" } });
    await waitFor(() => {
      expect(readersApi.searchReadersApi).toHaveBeenLastCalledWith({
        full_name: "Nguyễn",
      });
      expect(screen.getByTestId("tblDanhSachDocGia")).toHaveTextContent("Nguyễn Văn An");
      expect(screen.getByTestId("tblDanhSachDocGia")).not.toHaveTextContent(
        "Trần Thị Lan"
      );
    });
    mh04.unmount();

    // Typing "Nguyễn" on MH08 previews even a single matching reader in realtime.
    vi.mocked(readersApi.lookupReadersApi).mockResolvedValue({
      items: [
        {
          id: 1,
          full_name: "Nguyễn Văn An",
          birth_date: "1998-05-10",
          email: "an.nguyen@example.com",
          card_created_date: "2025-01-01",
          card_expiry_date: "2027-04-22",
          total_debt: 0,
        },
      ],
    });
    vi.mocked(readersApi.getRenewalContextApi).mockResolvedValue({
      reader: {
        id: 1,
        full_name: "Nguyễn Văn An",
        birth_date: "1998-05-10",
        card_created_date: "2025-01-01",
        card_expiry_date: "2027-04-22",
      },
      last_renewal_date: null,
      params: { min_age: 18, max_age: 55, card_validity_months: 6 },
    });

    renderAt("/readers/renew");
    const lookupInput = await screen.findByTestId("cboTimDocGia");
    fireEvent.change(lookupInput, { target: { value: "Nguyễn" } });

    await waitFor(() => {
      expect(readersApi.lookupReadersApi).toHaveBeenCalledWith("Nguyễn");
      expect(screen.getByTestId("optDocGia-1")).toHaveTextContent(
        "10/05/1998 · an.nguyen@example.com"
      );
    });

    // Clicking the live suggestion loads reader context and hides the dropdown.
    fireEvent.click(screen.getByTestId("optDocGia-1"));
    await waitFor(() => {
      expect(screen.getByTestId("lblHoTenDocGia")).toHaveTextContent("Nguyễn Văn An");
      expect(screen.queryByTestId("lstGoiYDocGia")).not.toBeInTheDocument();
    });
  });

  it("MH04 opens reader detail dialog (dlgChiTietDocGia) with full profile & transaction counts and reprints BM1", async () => {
    const printSpy = vi.spyOn(window, "print").mockImplementation(() => undefined);

    vi.mocked(readersApi.searchReadersApi).mockResolvedValue({
      total: 1,
      items: [
        {
          id: 1,
          full_name: "Ngô Kinh",
          reader_type_id: 1,
          reader_type_name: "X",
          birth_date: "1978-09-27",
          email: "nmkhang@yahoo.com",
          card_expiry_date: "2027-04-22",
          total_debt: 5000,
        },
      ],
    });
    vi.mocked(readersApi.getReaderDetailApi).mockResolvedValue({
      id: 1,
      full_name: "Ngô Kinh",
      reader_type_id: 1,
      reader_type_name: "X",
      birth_date: "1978-09-27",
      address: "98 Yên Đỗ, Quận 1",
      email: "nmkhang@yahoo.com",
      card_created_date: "2026-10-22",
      card_expiry_date: "2027-04-22",
      total_debt: 5000,
      can_delete: false,
      transaction_counts: { renewals: 2, borrows: 3, returns: 1, fines: 1 },
    });

    renderAt("/readers");

    await waitFor(() => {
      expect(screen.getByTestId("butXem-1")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByTestId("butXem-1"));

    await waitFor(() => {
      expect(readersApi.getReaderDetailApi).toHaveBeenCalledWith(1);
      expect(screen.getByTestId("dlgChiTietDocGia")).toHaveTextContent("98 Yên Đỗ, Quận 1");
    });
    expect(screen.getByTestId("dlgChiTietDocGia")).toHaveTextContent("22/10/2026");
    expect(screen.getByTestId("dlgChiTietDocGia")).toHaveTextContent("5.000 đồng");
    expect(screen.getByTestId("butInLaiTheBM1")).not.toBeDisabled();

    fireEvent.click(screen.getByTestId("butInLaiTheBM1"));
    expect(printSpy).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByTestId("butDongChiTietDocGia"));
    await waitFor(() => {
      expect(screen.queryByTestId("dlgChiTietDocGia")).not.toBeInTheDocument();
    });

    printSpy.mockRestore();
  });

  it("MH08 renders renewal history table (tblLichSuGiaHan), opens detail dialog, and reprints BM2", async () => {
    const printSpy = vi.spyOn(window, "print").mockImplementation(() => undefined);

    vi.mocked(readersApi.listRenewalsApi).mockResolvedValue({
      items: [
        {
          id: 55,
          reader_id: 10,
          full_name: "Nguyễn Văn A",
          renewal_date: "2026-12-01",
          old_expiry_date: "2026-10-31",
          new_expiry_date: "2027-06-01",
        },
      ],
    });

    renderAt("/readers/renew");

    await waitFor(() => {
      expect(screen.getByTestId("tblLichSuGiaHan")).toHaveTextContent("#55");
    });
    expect(screen.getByTestId("tblLichSuGiaHan")).toHaveTextContent("Nguyễn Văn A");
    expect(screen.getByTestId("tblLichSuGiaHan")).toHaveTextContent("01/12/2026");
    expect(screen.getByTestId("tblLichSuGiaHan")).toHaveTextContent("01/06/2027");

    fireEvent.click(screen.getByTestId("butXemPhieuGiaHan-55"));

    await waitFor(() => {
      expect(screen.getByTestId("dlgChiTietPhieuGiaHan")).toBeInTheDocument();
    });
    expect(screen.getByTestId("dlgChiTietPhieuGiaHan")).toHaveTextContent("31/10/2026");

    fireEvent.click(screen.getByTestId("butInLaiBM2"));
    expect(printSpy).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByTestId("butDongChiTietPhieuGiaHan"));
    await waitFor(() => {
      expect(screen.queryByTestId("dlgChiTietPhieuGiaHan")).not.toBeInTheDocument();
    });

    printSpy.mockRestore();
  });

  it("MH04 renders active loans table and empty state in ReaderDetailDialog when authorized (YC5/YC6/YC7)", async () => {
    vi.mocked(readersApi.searchReadersApi).mockResolvedValue({
      total: 2,
      items: [
        {
          id: 11,
          full_name: "Nguyễn Thị Đang Mượn",
          reader_type_id: 1,
          reader_type_name: "X",
          birth_date: "2000-05-10",
          email: "dangmuon@example.com",
          card_expiry_date: "2027-04-22",
          total_debt: 0,
        },
        {
          id: 12,
          full_name: "Trần Văn Chưa Mượn",
          reader_type_id: 1,
          reader_type_name: "X",
          birth_date: "1999-08-15",
          email: "chuamuon@example.com",
          card_expiry_date: "2027-04-22",
          total_debt: 0,
        },
      ],
    });
    vi.mocked(readersApi.getReaderDetailApi).mockImplementation(async (readerId) => {
      if (readerId === 11) {
        return {
          id: 11,
          full_name: "Nguyễn Thị Đang Mượn",
          reader_type_id: 1,
          reader_type_name: "X",
          birth_date: "2000-05-10",
          address: "10 Nguyễn Huệ",
          email: "dangmuon@example.com",
          card_created_date: "2026-10-22",
          card_expiry_date: "2027-04-22",
          total_debt: 0,
          can_delete: false,
          transaction_counts: { renewals: 0, borrows: 2, returns: 1, fines: 0 },
          active_loans: [
            {
              borrow_slip_id: 31,
              copy_id: 101,
              title: "Lão Hạc",
              borrow_date: "2026-12-10",
              due_date: "2026-12-14",
              overdue_days: 3,
            },
            {
              borrow_slip_id: 32,
              copy_id: 105,
              title: "Công Nghệ Phần Mềm",
              borrow_date: "2026-12-22",
              due_date: "2026-12-26",
              overdue_days: 0,
            },
          ],
        };
      }
      return {
        id: 12,
        full_name: "Trần Văn Chưa Mượn",
        reader_type_id: 1,
        reader_type_name: "X",
        birth_date: "1999-08-15",
        address: "20 Lê Lợi",
        email: "chuamuon@example.com",
        card_created_date: "2026-10-22",
        card_expiry_date: "2027-04-22",
        total_debt: 0,
        can_delete: true,
        transaction_counts: { renewals: 0, borrows: 0, returns: 0, fines: 0 },
        active_loans: [],
      };
    });

    renderAt("/readers");

    await waitFor(() => {
      expect(screen.getByTestId("butXem-11")).toBeInTheDocument();
    });

    // Reader with 2 active loans shows table with overdue and on-time badges.
    fireEvent.click(screen.getByTestId("butXem-11"));
    await waitFor(() => {
      expect(screen.getByTestId("secSachDangMuon")).toBeInTheDocument();
    });
    expect(screen.getByTestId("secSachDangMuon")).toHaveTextContent(
      "Sách đang mượn (2 cuốn)"
    );
    expect(screen.getByTestId("rowSachDangMuonDocGia-101")).toHaveTextContent("#101");
    expect(screen.getByTestId("rowSachDangMuonDocGia-101")).toHaveTextContent("Lão Hạc");
    expect(screen.getByTestId("rowSachDangMuonDocGia-101")).toHaveTextContent(
      "10/12/2026"
    );
    expect(screen.getByTestId("rowSachDangMuonDocGia-101")).toHaveTextContent(
      "14/12/2026"
    );
    expect(screen.getByTestId("rowSachDangMuonDocGia-101")).toHaveTextContent(
      "Quá hạn 3 ngày"
    );
    expect(screen.getByTestId("rowSachDangMuonDocGia-105")).toHaveTextContent(
      "Trong hạn trả"
    );

    fireEvent.click(screen.getByTestId("butDongChiTietDocGia"));
    await waitFor(() => {
      expect(screen.queryByTestId("dlgChiTietDocGia")).not.toBeInTheDocument();
    });

    // Reader with 0 active loans shows friendly empty state.
    fireEvent.click(screen.getByTestId("butXem-12"));
    await waitFor(() => {
      expect(screen.getByTestId("lblKhongCoSachDangMuon")).toBeInTheDocument();
    });
    expect(screen.getByTestId("secSachDangMuon")).toHaveTextContent(
      "Sách đang mượn (0 cuốn)"
    );
    expect(screen.getByTestId("lblKhongCoSachDangMuon")).toHaveTextContent(
      "Độc giả hiện không mượn cuốn sách nào."
    );
  });

  it("MH04 hides active loans section in ReaderDetailDialog when user holds only YC3", async () => {
    vi.mocked(authApi.getMeApi).mockResolvedValue({
      ...LIBRARIAN_USER,
      permissions: [3],
    });
    vi.mocked(readersApi.searchReadersApi).mockResolvedValue({
      total: 1,
      items: [
        {
          id: 13,
          full_name: "Lê Văn Ẩn Sách",
          reader_type_id: 1,
          reader_type_name: "X",
          birth_date: "1998-03-10",
          email: "ansach@example.com",
          card_expiry_date: "2027-04-22",
          total_debt: 0,
        },
      ],
    });
    vi.mocked(readersApi.getReaderDetailApi).mockResolvedValue({
      id: 13,
      full_name: "Lê Văn Ẩn Sách",
      reader_type_id: 1,
      reader_type_name: "X",
      birth_date: "1998-03-10",
      address: "30 Hai Bà Trưng",
      email: "ansach@example.com",
      card_created_date: "2026-10-22",
      card_expiry_date: "2027-04-22",
      total_debt: 0,
      can_delete: false,
      transaction_counts: { renewals: 0, borrows: 1, returns: 0, fines: 0 },
      active_loans: null,
    });

    renderAt("/readers");

    await waitFor(() => {
      expect(screen.getByTestId("butXem-13")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByTestId("butXem-13"));
    await waitFor(() => {
      expect(screen.getByTestId("dlgChiTietDocGia")).toHaveTextContent("30 Hai Bà Trưng");
    });
    expect(screen.queryByTestId("secSachDangMuon")).not.toBeInTheDocument();
  });

  it("MH06 allows editing NgayLapThe when can_delete=true, previews live Formula (2.1), enforces QĐ1, and locks on 409", async () => {
    // Live ThoiHanThe changed from 6 -> 12 months since reader was originally created!
    vi.mocked(settingsApi.getSettingsApi).mockResolvedValue({
      ...DEFAULT_SETTINGS,
      ThoiHanThe: 12,
    });
    vi.mocked(readersApi.getReaderDetailApi).mockResolvedValue({
      id: 77,
      full_name: "Đỗ Thị Chưa Giao Dịch",
      reader_type_id: 1,
      reader_type_name: "X",
      birth_date: "2007-06-01",
      address: "15 Nguyễn Du",
      email: "chuagiaodich@example.com",
      card_created_date: "2025-07-01",
      card_expiry_date: "2026-01-01", // Persisted under old 6-month setting
      total_debt: 0,
      can_delete: true,
      transaction_counts: { renewals: 0, borrows: 0, returns: 0, fines: 0 },
    });
    vi.mocked(readersApi.updateReaderApi).mockResolvedValue({
      id: 77,
      full_name: "Đỗ Thị Chưa Giao Dịch",
      reader_type_id: 1,
      reader_type_name: "X",
      birth_date: "2007-06-01",
      address: "15 Nguyễn Du",
      email: "chuagiaodich@example.com",
      card_created_date: "2025-08-31",
      card_expiry_date: "2026-08-31",
      total_debt: 0,
    });
    vi.mocked(readersApi.searchReadersApi).mockResolvedValue({ total: 0, items: [] });

    const first = renderAt("/readers/77/edit");

    await waitFor(() => {
      expect(screen.getByTestId("dtpNgayLapThe")).toHaveValue("01/07/2025");
    });
    expect(screen.getByTestId("dtpNgayLapThe")).not.toBeDisabled();
    // Unchanged NgayLapThe preserves original persisted NgayHetHan (QĐ11).
    expect(screen.getByTestId("lblNgayHetHan")).toHaveTextContent("01/01/2026");

    // Moving NgayLapThe earlier (01/05/2025 -> age 17 < 18) triggers live QĐ1 age warning & blocks PUT.
    fireEvent.change(screen.getByTestId("dtpNgayLapThe"), {
      target: { value: "01/05/2025" },
    });
    expect(screen.getByTestId("lblThongBao")).toHaveTextContent("18 đến 55 tuổi");
    fireEvent.click(screen.getByTestId("butLuuCapNhat"));
    expect(readersApi.updateReaderApi).not.toHaveBeenCalled();

    // Moving NgayLapThe to a future date shows future error, sets expiry preview to "—", blocks PUT.
    fireEvent.change(screen.getByTestId("dtpNgayLapThe"), {
      target: { value: "31/12/2099" },
    });
    expect(screen.getByTestId("lblThongBao")).toHaveTextContent(
      "Ngày lập thẻ không được sau ngày hiện tại"
    );
    expect(screen.getByTestId("lblNgayHetHan")).toHaveTextContent("—");
    fireEvent.click(screen.getByTestId("butLuuCapNhat"));
    expect(readersApi.updateReaderApi).not.toHaveBeenCalled();

    // Reverting to original date snaps NgayHetHan back to stored 01/01/2026 and skips PUT as unchanged.
    fireEvent.change(screen.getByTestId("dtpNgayLapThe"), {
      target: { value: "01/07/2025" },
    });
    expect(screen.getByTestId("lblNgayHetHan")).toHaveTextContent("01/01/2026");
    fireEvent.click(screen.getByTestId("butLuuCapNhat"));
    expect(screen.getByTestId("lblThongBao")).toHaveTextContent(
      "Không có thay đổi nào để lưu"
    );
    expect(readersApi.updateReaderApi).not.toHaveBeenCalled();

    // Changing NgayLapThe to valid 31/08/2025 previews live 12-month expiry (31/08/2026) and submits PUT.
    fireEvent.change(screen.getByTestId("dtpNgayLapThe"), {
      target: { value: "31/08/2025" },
    });
    expect(screen.getByTestId("lblNgayLapThe")).toHaveTextContent("31/08/2025");
    expect(screen.getByTestId("lblNgayHetHan")).toHaveTextContent("31/08/2026");
    expect(screen.getByTestId("lblGoiYNgayLapThe")).toHaveTextContent("31/08/2026");

    fireEvent.click(screen.getByTestId("butLuuCapNhat"));
    await waitFor(() => {
      expect(readersApi.updateReaderApi).toHaveBeenCalledWith(77, {
        full_name: "Đỗ Thị Chưa Giao Dịch",
        reader_type_id: 1,
        birth_date: "2007-06-01",
        address: "15 Nguyễn Du",
        email: "chuagiaodich@example.com",
        card_created_date: "2025-08-31",
      });
    });
    first.unmount();

    // Concurrent 409 READER_CARD_CREATED_DATE_LOCKED immediately locks & reverts dtpNgayLapThe.
    vi.mocked(readersApi.updateReaderApi).mockRejectedValueOnce(
      new ApiError(
        409,
        "READER_CARD_CREATED_DATE_LOCKED",
        "Không thể sửa ngày lập thẻ của độc giả đã phát sinh giao dịch trong hệ thống",
        { transaction_counts: { renewals: 0, borrows: 1, returns: 0, fines: 0 } }
      )
    );

    renderAt("/readers/77/edit");
    await waitFor(() => {
      expect(screen.getByTestId("dtpNgayLapThe")).toHaveValue("01/07/2025");
    });

    fireEvent.change(screen.getByTestId("dtpNgayLapThe"), {
      target: { value: "15/08/2025" },
    });
    fireEvent.click(screen.getByTestId("butLuuCapNhat"));

    await waitFor(() => {
      expect(screen.getByTestId("lblThongBao")).toHaveTextContent(
        "Không thể sửa ngày lập thẻ của độc giả đã phát sinh giao dịch trong hệ thống"
      );
    });
    expect(screen.getByTestId("dtpNgayLapThe")).toBeDisabled();
    expect(screen.getByTestId("dtpNgayLapThe")).toHaveValue("01/07/2025");
    expect(screen.getByTestId("lblGoiYNgayLapThe")).toHaveTextContent(
      "Đã khóa chỉnh sửa vì độc giả đã phát sinh giao dịch trong hệ thống."
    );
  });

  it("MH06 locks dtpNgayLapThe when reader already has transactions (can_delete=false)", async () => {
    vi.mocked(readersApi.getReaderDetailApi).mockResolvedValue({
      id: 78,
      full_name: "Lê Văn Đã Mượn",
      reader_type_id: 1,
      reader_type_name: "X",
      birth_date: "1995-03-10",
      address: "20 Cách Mạng Tháng 8",
      email: "damuon@example.com",
      card_created_date: "2025-01-10",
      card_expiry_date: "2025-07-10",
      total_debt: 0,
      can_delete: false,
      transaction_counts: { renewals: 0, borrows: 1, returns: 0, fines: 0 },
    });

    renderAt("/readers/78/edit");

    await waitFor(() => {
      expect(screen.getByTestId("dtpNgayLapThe")).toHaveValue("10/01/2025");
    });
    expect(screen.getByTestId("dtpNgayLapThe")).toBeDisabled();
    expect(screen.getByTestId("lblGoiYNgayLapThe")).toHaveTextContent(
      "Đã khóa chỉnh sửa vì độc giả đã phát sinh giao dịch trong hệ thống."
    );
  });

  it("MH08 gates edit/cancel buttons by latest & borrow guards, validates edit modal, and handles cancel rollback", async () => {
    vi.mocked(readersApi.listRenewalsApi).mockResolvedValue({
      items: [
        {
          id: 92,
          reader_id: 20,
          full_name: "Trần Gia Hạn Mới Nhất",
          renewal_date: "2026-06-10",
          old_expiry_date: "2026-06-01",
          new_expiry_date: "2026-12-10",
          is_latest: true,
          can_edit: true,
          can_delete: false,
          max_borrow_date: "2026-11-15",
        },
        {
          id: 91,
          reader_id: 20,
          full_name: "Trần Gia Hạn Mới Nhất",
          renewal_date: "2026-01-01",
          old_expiry_date: "2025-12-01",
          new_expiry_date: "2026-06-01",
          is_latest: false,
          can_edit: false,
          can_delete: false,
          max_borrow_date: "2026-11-15",
        },
        {
          id: 93,
          reader_id: 21,
          full_name: "Lê Hủy Được",
          renewal_date: "2026-07-01",
          old_expiry_date: "2026-06-15",
          new_expiry_date: "2027-01-01",
          is_latest: true,
          can_edit: true,
          can_delete: true,
          max_borrow_date: null,
        },
      ],
    });

    vi.mocked(readersApi.getRenewalDetailApi).mockResolvedValue({
      id: 92,
      reader_id: 20,
      full_name: "Trần Gia Hạn Mới Nhất",
      renewal_date: "2026-06-10",
      old_expiry_date: "2026-06-01",
      new_expiry_date: "2026-12-10",
      is_latest: true,
      can_edit: true,
      can_delete: false,
      max_borrow_date: "2026-11-15",
      birth_date: "2000-01-01",
      card_created_date: "2025-06-01",
      card_expiry_date: "2026-12-10",
      previous_renewal_date: "2026-01-01",
      params: {
        min_age: 18,
        max_age: 55,
        card_validity_months: 6,
      },
    });

    vi.mocked(readersApi.updateRenewalSlipApi).mockResolvedValue({
      id: 92,
      reader_id: 20,
      full_name: "Trần Gia Hạn Mới Nhất",
      renewal_date: "2026-06-20",
      old_expiry_date: "2026-06-01",
      new_expiry_date: "2026-12-20",
      is_latest: true,
      can_edit: true,
      can_delete: false,
      max_borrow_date: "2026-11-15",
    });

    vi.mocked(readersApi.deleteRenewalSlipApi).mockResolvedValue({
      message: "Hủy phiếu gia hạn thẻ độc giả thành công",
    });

    renderAt("/readers/renew");

    await waitFor(() => {
      expect(screen.getByTestId("butSuaPhieuGiaHan-92")).toBeInTheDocument();
    });

    // Row 92 (latest, borrowed after old_expiry): edit enabled, cancel disabled with borrow tooltip.
    expect(screen.getByTestId("butSuaPhieuGiaHan-92")).not.toBeDisabled();
    const cancelBtn92 = screen.getByTestId("butXoaPhieuGiaHan-92");
    expect(cancelBtn92).toBeDisabled();
    expect(cancelBtn92).toHaveAttribute("title", expect.stringContaining("15/11/2026"));
    expect(cancelBtn92).toHaveAttribute("title", expect.stringContaining("01/06/2026"));

    // Hovering the disabled cancel button shows the portal tooltip with both borrow & old expiry dates.
    fireEvent.mouseEnter(cancelBtn92.parentElement!);
    expect(screen.getByRole("tooltip")).toHaveTextContent("15/11/2026");
    expect(screen.getByRole("tooltip")).toHaveTextContent("01/06/2026");
    fireEvent.mouseLeave(cancelBtn92.parentElement!);
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();

    // Row 91 (superseded older slip): both edit and cancel disabled with exact hover reasons.
    const editBtn91 = screen.getByTestId("butSuaPhieuGiaHan-91");
    expect(editBtn91).toBeDisabled();
    expect(screen.getByTestId("butXoaPhieuGiaHan-91")).toBeDisabled();
    fireEvent.mouseEnter(editBtn91.parentElement!);
    expect(screen.getByRole("tooltip")).toHaveTextContent("phiếu gia hạn mới hơn");
    fireEvent.mouseLeave(editBtn91.parentElement!);

    // Main submit button before selecting a reader also displays exact reason on hover.
    const renewSubmitBtn = screen.getByTestId("butGiaHan");
    expect(renewSubmitBtn).toBeDisabled();
    fireEvent.mouseEnter(renewSubmitBtn.parentElement!);
    expect(screen.getByRole("tooltip")).toHaveTextContent(
      "Vui lòng tìm và chọn một độc giả trước khi gia hạn"
    );
    fireEvent.mouseLeave(renewSubmitBtn.parentElement!);

    // Row 93 (latest, no borrow): both edit and cancel enabled.
    expect(screen.getByTestId("butSuaPhieuGiaHan-93")).not.toBeDisabled();
    expect(screen.getByTestId("butXoaPhieuGiaHan-93")).not.toBeDisabled();

    // Open Edit dialog for slip #92.
    fireEvent.click(screen.getByTestId("butSuaPhieuGiaHan-92"));
    await waitFor(() => {
      expect(screen.getByTestId("dtpNgayGiaHanSua")).toHaveValue("10/06/2026");
    });
    expect(screen.getByTestId("lblNgayHetHanMoiSua")).toHaveTextContent("10/12/2026");

    // Unchanged save displays warning and skips PUT.
    fireEvent.click(screen.getByTestId("butLuuSuaPhieuGiaHan"));
    expect(screen.getByTestId("lblThongBaoSuaPhieuGiaHan")).toHaveTextContent(
      "Không có thay đổi nào để lưu"
    );
    expect(readersApi.updateRenewalSlipApi).not.toHaveBeenCalled();

    // Date before previous renewal slip (31/12/2025 < 01/01/2026) -> client error, skips PUT.
    fireEvent.change(screen.getByTestId("dtpNgayGiaHanSua"), {
      target: { value: "31/12/2025" },
    });
    expect(screen.getByTestId("lblThongBaoSuaPhieuGiaHan")).toHaveTextContent("01/01/2026");
    fireEvent.click(screen.getByTestId("butLuuSuaPhieuGiaHan"));
    expect(readersApi.updateRenewalSlipApi).not.toHaveBeenCalled();

    // Valid new date (20/06/2026) -> live recalculated preview 20/12/2026 -> PUT succeeds.
    fireEvent.change(screen.getByTestId("dtpNgayGiaHanSua"), {
      target: { value: "20/06/2026" },
    });
    expect(screen.getByTestId("lblNgayHetHanMoiSua")).toHaveTextContent("20/12/2026");
    fireEvent.click(screen.getByTestId("butLuuSuaPhieuGiaHan"));

    await waitFor(() => {
      expect(readersApi.updateRenewalSlipApi).toHaveBeenCalledWith(92, {
        renewal_date: "2026-06-20",
      });
    });
    await waitFor(() => {
      expect(screen.queryByTestId("dlgSuaPhieuGiaHan")).not.toBeInTheDocument();
    });
    expect(screen.getByTestId("lblThongBao")).toHaveTextContent(
      "Cập nhật phiếu gia hạn #92 thành công"
    );

    // Open Cancel dialog for slip #93 -> verify rollback preview & confirm DELETE.
    fireEvent.click(screen.getByTestId("butXoaPhieuGiaHan-93"));
    await waitFor(() => {
      expect(screen.getByTestId("dlgXoaPhieuGiaHan")).toBeInTheDocument();
    });
    expect(screen.getByTestId("dlgXoaPhieuGiaHan")).toHaveTextContent("15/06/2026");
    expect(screen.getByTestId("dlgXoaPhieuGiaHan")).toHaveTextContent("01/01/2027");

    fireEvent.click(screen.getByTestId("butXacNhanXoaPhieuGiaHan"));
    await waitFor(() => {
      expect(readersApi.deleteRenewalSlipApi).toHaveBeenCalledWith(93);
    });
    await waitFor(() => {
      expect(screen.queryByTestId("dlgXoaPhieuGiaHan")).not.toBeInTheDocument();
    });
    expect(screen.getByTestId("lblThongBao")).toHaveTextContent(
      "Hủy phiếu gia hạn #93 thành công"
    );
  });

  it("MH08 locks edit & cancel modals cleanly on concurrent 409 conflicts and borrow-expiry violation", async () => {
    vi.mocked(readersApi.listRenewalsApi).mockResolvedValue({
      items: [
        {
          id: 95,
          reader_id: 25,
          full_name: "Phạm Đồng Thời",
          renewal_date: "2026-06-15",
          old_expiry_date: "2026-06-01",
          new_expiry_date: "2026-12-15",
          is_latest: true,
          can_edit: true,
          can_delete: true,
          max_borrow_date: null,
        },
      ],
    });
    vi.mocked(readersApi.getRenewalDetailApi).mockResolvedValue({
      id: 95,
      reader_id: 25,
      full_name: "Phạm Đồng Thời",
      renewal_date: "2026-06-15",
      old_expiry_date: "2026-06-01",
      new_expiry_date: "2026-12-15",
      is_latest: true,
      can_edit: true,
      can_delete: true,
      max_borrow_date: null,
      birth_date: "2000-01-01",
      card_created_date: "2025-12-01",
      card_expiry_date: "2026-12-15",
      previous_renewal_date: null,
      params: { min_age: 18, max_age: 55, card_validity_months: 6 },
    });
    vi.mocked(readersApi.updateRenewalSlipApi).mockRejectedValueOnce(
      new ApiError(
        409,
        "RENEWAL_NOT_LATEST",
        "Chỉ có thể sửa hoặc hủy phiếu gia hạn mới nhất của độc giả để bảo toàn chuỗi thời hạn thẻ",
        { latest_renewal_id: 96 }
      )
    );
    vi.mocked(readersApi.deleteRenewalSlipApi).mockRejectedValueOnce(
      new ApiError(
        409,
        "RENEWAL_LOCKED_BY_BORROW",
        "Không thể hủy phiếu gia hạn vì độc giả đã mượn sách vào ngày 20/06/2026 (sau ngày hết hạn cũ 01/06/2026)",
        { max_borrow_date: "2026-06-20", old_expiry_date: "2026-06-01" }
      )
    );

    renderAt("/readers/renew");

    await waitFor(() => {
      expect(screen.getByTestId("butSuaPhieuGiaHan-95")).toBeInTheDocument();
    });

    // Concurrent 409 RENEWAL_NOT_LATEST locks the edit dialog input & save button.
    fireEvent.click(screen.getByTestId("butSuaPhieuGiaHan-95"));
    await waitFor(() => {
      expect(screen.getByTestId("dtpNgayGiaHanSua")).toHaveValue("15/06/2026");
    });
    fireEvent.change(screen.getByTestId("dtpNgayGiaHanSua"), {
      target: { value: "20/06/2026" },
    });
    fireEvent.click(screen.getByTestId("butLuuSuaPhieuGiaHan"));

    await waitFor(() => {
      expect(screen.getByTestId("lblThongBaoSuaPhieuGiaHan")).toHaveTextContent(
        "phiếu gia hạn mới nhất"
      );
    });
    expect(screen.getByTestId("dtpNgayGiaHanSua")).toBeDisabled();
    expect(screen.getByTestId("butLuuSuaPhieuGiaHan")).toBeDisabled();
    fireEvent.click(screen.getByTestId("butDongSuaPhieuGiaHan"));

    // Concurrent 409 RENEWAL_LOCKED_BY_BORROW disables confirm button in cancel dialog.
    fireEvent.click(screen.getByTestId("butXoaPhieuGiaHan-95"));
    await waitFor(() => {
      expect(screen.getByTestId("dlgXoaPhieuGiaHan")).toBeInTheDocument();
    });
    fireEvent.click(screen.getByTestId("butXacNhanXoaPhieuGiaHan"));

    await waitFor(() => {
      expect(screen.getByTestId("lblThongBaoXoaPhieuGiaHan")).toHaveTextContent(
        "20/06/2026"
      );
    });
    expect(screen.getByTestId("butXacNhanXoaPhieuGiaHan")).toBeDisabled();
  });

  it("MH08 edit modal enforces live QĐ11 ThoiHanThe recalc, revert snap-back, and max_borrow_date guard", async () => {
    vi.mocked(readersApi.listRenewalsApi).mockResolvedValue({
      items: [
        {
          id: 97,
          reader_id: 27,
          full_name: "Hoàng Kiểm Tra QĐ11",
          renewal_date: "2026-07-01",
          old_expiry_date: "2026-06-01",
          new_expiry_date: "2027-01-01", // Originally stored under old 6-month setting
          is_latest: true,
          can_edit: true,
          can_delete: false,
          max_borrow_date: "2026-12-20",
        },
      ],
    });
    // Live ThoiHanThe is now 12 months; reader borrowed on 20/12/2026!
    vi.mocked(readersApi.getRenewalDetailApi).mockResolvedValue({
      id: 97,
      reader_id: 27,
      full_name: "Hoàng Kiểm Tra QĐ11",
      renewal_date: "2026-07-01",
      old_expiry_date: "2026-06-01",
      new_expiry_date: "2027-01-01",
      is_latest: true,
      can_edit: true,
      can_delete: false,
      max_borrow_date: "2026-12-20",
      birth_date: "2000-01-01",
      card_created_date: "2025-12-01",
      card_expiry_date: "2027-01-01",
      previous_renewal_date: null,
      params: { min_age: 18, max_age: 55, card_validity_months: 12 },
    });

    renderAt("/readers/renew");

    await waitFor(() => {
      expect(screen.getByTestId("butSuaPhieuGiaHan-97")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByTestId("butSuaPhieuGiaHan-97"));
    await waitFor(() => {
      expect(screen.getByTestId("dtpNgayGiaHanSua")).toHaveValue("01/07/2026");
    });

    // Unchanged date preserves historical 01/01/2027 (QĐ11) despite live ThoiHanThe=12.
    expect(screen.getByTestId("lblNgayHetHanMoiSua")).toHaveTextContent("01/01/2027");
    expect(screen.getByTestId("lblGoiYSuaPhieuGiaHan")).toHaveTextContent("QĐ11");

    // Changing date to 02/07/2026 recalculates with live 12 months -> 02/07/2027.
    fireEvent.change(screen.getByTestId("dtpNgayGiaHanSua"), {
      target: { value: "02/07/2026" },
    });
    expect(screen.getByTestId("lblNgayHetHanMoiSua")).toHaveTextContent("02/07/2027");
    expect(screen.getByTestId("lblGoiYSuaPhieuGiaHan")).toHaveTextContent("12 tháng");

    // Reverting back to original 01/07/2026 snaps preview back to historical 01/01/2027.
    fireEvent.change(screen.getByTestId("dtpNgayGiaHanSua"), {
      target: { value: "01/07/2026" },
    });
    expect(screen.getByTestId("lblNgayHetHanMoiSua")).toHaveTextContent("01/01/2027");
    expect(screen.getByTestId("lblGoiYSuaPhieuGiaHan")).toHaveTextContent("QĐ11");

    // Now test borrow-expiry client guard under 6-month setting: 10/06/2026 + 6m = 10/12/2026 < 20/12/2026!
    fireEvent.click(screen.getByTestId("butDongSuaPhieuGiaHan"));
    vi.mocked(readersApi.getRenewalDetailApi).mockResolvedValueOnce({
      id: 97,
      reader_id: 27,
      full_name: "Hoàng Kiểm Tra QĐ11",
      renewal_date: "2026-07-01",
      old_expiry_date: "2026-06-01",
      new_expiry_date: "2027-01-01",
      is_latest: true,
      can_edit: true,
      can_delete: false,
      max_borrow_date: "2026-12-20",
      birth_date: "2000-01-01",
      card_created_date: "2025-12-01",
      card_expiry_date: "2027-01-01",
      previous_renewal_date: null,
      params: { min_age: 18, max_age: 55, card_validity_months: 6 },
    });
    fireEvent.click(screen.getByTestId("butSuaPhieuGiaHan-97"));
    await waitFor(() => {
      expect(screen.getByTestId("dtpNgayGiaHanSua")).toHaveValue("01/07/2026");
    });

    fireEvent.change(screen.getByTestId("dtpNgayGiaHanSua"), {
      target: { value: "10/06/2026" },
    });
    expect(screen.getByTestId("lblThongBaoSuaPhieuGiaHan")).toHaveTextContent(
      "20/12/2026"
    );
    fireEvent.click(screen.getByTestId("butLuuSuaPhieuGiaHan"));
    expect(readersApi.updateRenewalSlipApi).not.toHaveBeenCalled();
  });
});
