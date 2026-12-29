import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AppRouter } from "@/app/router";
import { AuthProvider } from "@/features/auth/context/AuthContext";
import * as authApi from "@/features/auth/api/auth-api";
import * as reportsApi from "@/features/reports/api/reports-api";
import * as apiClient from "@/lib/api-client";
import { formatDateVN, getTodayIsoVN } from "@/lib/formatters";

vi.mock("@/features/auth/api/auth-api");
vi.mock("@/features/reports/api/reports-api", async (importOriginal) => {
  const actual = await importOriginal<typeof reportsApi>();
  return {
    ...actual,
    getBorrowsByGenreReportApi: vi.fn(),
    getBorrowsByGenreDetailsApi: vi.fn(),
    exportBorrowsByGenreXlsxApi: vi.fn(),
    getOverdueBooksReportApi: vi.fn(),
    exportOverdueBooksXlsxApi: vi.fn(),
  };
});

const LIBRARIAN_USER: authApi.AuthUser = {
  username: "thuthu",
  full_name: "Nguyễn Thị Hoa",
  group_id: 2,
  group_name: "Thủ thư",
  permissions: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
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

describe("Phase 6 Statistical Report screens (MH17–MH18, BM10.1–BM10.2)", () => {
  const todayIso = getTodayIsoVN();
  const [todayYearStr, todayMonthStr] = todayIso.split("-");
  const todayMonth = Number(todayMonthStr);
  const todayYear = Number(todayYearStr);

  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(authApi.getMeApi).mockResolvedValue(LIBRARIAN_USER);
  });

  it("MH17 auto-loads current month, disables print/export when dirty, validates year, prints BM10.1 and exports Excel", async () => {
    const printSpy = vi.spyOn(window, "print").mockImplementation(() => undefined);
    const downloadSpy = vi
      .spyOn(apiClient, "triggerBrowserDownload")
      .mockImplementation(() => undefined);

    vi.mocked(reportsApi.getBorrowsByGenreReportApi)
      .mockResolvedValueOnce({
        month: todayMonth,
        year: todayYear,
        total_borrows: 3,
        items: [
          { genre_id: 1, genre_name: "A", borrow_count: 2, ratio: 66.67 },
          { genre_id: 2, genre_name: "B", borrow_count: 1, ratio: 33.33 },
          { genre_id: 3, genre_name: "C", borrow_count: 0, ratio: 0.0 },
        ],
      })
      .mockResolvedValueOnce({
        month: 1,
        year: 2025,
        total_borrows: 0,
        items: [
          { genre_id: 1, genre_name: "A", borrow_count: 0, ratio: 0.0 },
          { genre_id: 2, genre_name: "B", borrow_count: 0, ratio: 0.0 },
          { genre_id: 3, genre_name: "C", borrow_count: 0, ratio: 0.0 },
        ],
      });

    vi.mocked(reportsApi.exportBorrowsByGenreXlsxApi).mockResolvedValue({
      blob: new Blob(["xlsx-bytes"], {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      }),
      filename: "BM10_1_MuonSachTheoTheLoai_01_2025.xlsx",
    });

    renderAt("/reports/borrows-by-genre");

    await waitFor(() => {
      expect(screen.getByTestId("lblTongSoLuotMuon")).toHaveTextContent("3");
    });

    expect(screen.getByTestId("tblBaoCaoTheLoai")).toHaveTextContent("66,67%");
    expect(screen.getByTestId("tblBaoCaoTheLoai")).toHaveTextContent("33,33%");
    expect(screen.getByTestId("tblBaoCaoTheLoai")).toHaveTextContent("0,00%");
    expect(screen.getByTestId("butInBaoCao")).not.toBeDisabled();
    expect(screen.getByTestId("butXuatExcel")).not.toBeDisabled();

    // Changing period immediately disables print/export (Table 5.35 #2).
    fireEvent.change(screen.getByTestId("cboThang"), { target: { value: "1" } });
    expect(screen.getByTestId("butInBaoCao")).toBeDisabled();
    expect(screen.getByTestId("butXuatExcel")).toBeDisabled();

    // Invalid year shows error and clears stale report.
    fireEvent.change(screen.getByTestId("numNam"), { target: { value: "1899" } });
    fireEvent.click(screen.getByTestId("butLapBaoCao"));
    await waitFor(() => {
      expect(screen.getByTestId("lblThongBao")).toHaveTextContent("1900 đến 2100");
    });
    expect(screen.getByTestId("butInBaoCao")).toBeDisabled();

    // Regenerate valid 0-borrow month (`01/2025`).
    fireEvent.change(screen.getByTestId("numNam"), { target: { value: "2025" } });
    fireEvent.click(screen.getByTestId("butLapBaoCao"));
    await waitFor(() => {
      expect(screen.getByTestId("lblKyBaoCao")).toHaveTextContent("Tháng 01 / 2025");
    });
    expect(screen.getByTestId("lblTongSoLuotMuon")).toHaveTextContent("0");
    expect(screen.getByTestId("butInBaoCao")).not.toBeDisabled();

    fireEvent.click(screen.getByTestId("butInBaoCao"));
    expect(printSpy).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByTestId("butXuatExcel"));
    await waitFor(() => {
      expect(downloadSpy).toHaveBeenCalledWith(
        expect.any(Blob),
        "BM10_1_MuonSachTheoTheLoai_01_2025.xlsx"
      );
    });
    expect(screen.getByTestId("lblThongBao")).toHaveTextContent(
      "Xuất tệp Excel thành công"
    );

    printSpy.mockRestore();
    downloadSpy.mockRestore();
  });

  it("MH18 handles empty overdue report, invalid date, non-empty overdue list, print BM10.2, and Excel export", async () => {
    const printSpy = vi.spyOn(window, "print").mockImplementation(() => undefined);
    const downloadSpy = vi
      .spyOn(apiClient, "triggerBrowserDownload")
      .mockImplementation(() => undefined);

    vi.mocked(reportsApi.getOverdueBooksReportApi)
      .mockResolvedValueOnce({
        report_date: todayIso,
        total_overdue: 0,
        items: [],
      })
      .mockResolvedValueOnce({
        report_date: "2026-05-20",
        total_overdue: 2,
        items: [
          {
            copy_id: 101,
            title: "Lập Trình Cơ Bản",
            borrow_date: "2026-05-12",
            due_date: "2026-05-16",
            overdue_days: 4,
          },
          {
            copy_id: 102,
            title: "Nhập Môn Công Nghệ Phần Mềm",
            borrow_date: "2026-05-10",
            due_date: "2026-05-14",
            overdue_days: 6,
          },
        ],
      });

    vi.mocked(reportsApi.exportOverdueBooksXlsxApi).mockResolvedValue({
      blob: new Blob(["xlsx-bytes"], {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      }),
      filename: "BM10_2_SachTraTre_20_05_2026.xlsx",
    });

    renderAt("/reports/overdue-books");

    // Empty overdue list disables print/export and shows info banner.
    await waitFor(() => {
      expect(screen.getByTestId("lblNgayBaoCao")).toHaveTextContent(
        formatDateVN(todayIso)
      );
    });
    expect(screen.getByTestId("lblThongBao")).toHaveTextContent(
      "Không có sách trả trễ tại ngày báo cáo"
    );
    expect(screen.getByTestId("butInBaoCao")).toBeDisabled();
    expect(screen.getByTestId("butXuatExcel")).toBeDisabled();

    // Invalid calendar date shows red error.
    fireEvent.change(screen.getByTestId("dtpNgayBaoCao"), {
      target: { value: "31/02/2026" },
    });
    fireEvent.click(screen.getByTestId("butLapBaoCao"));
    await waitFor(() => {
      expect(screen.getByTestId("lblThongBao")).toHaveTextContent("dd/MM/yyyy");
    });

    // Valid date with 2 overdue books enables print & Excel export.
    fireEvent.change(screen.getByTestId("dtpNgayBaoCao"), {
      target: { value: "20/05/2026" },
    });
    fireEvent.click(screen.getByTestId("butLapBaoCao"));
    await waitFor(() => {
      expect(screen.getByTestId("lblNgayBaoCao")).toHaveTextContent("20/05/2026");
    });
    expect(screen.getByTestId("lblThongBao")).toHaveTextContent(
      "Tổng số sách trả trễ: 2 cuốn"
    );
    expect(screen.getByTestId("tblSachTraTre")).toHaveTextContent("Mã Cuốn Sách");
    expect(screen.getByTestId("tblSachTraTre")).toHaveTextContent("101");
    expect(screen.getByTestId("tblSachTraTre")).toHaveTextContent("102");
    expect(screen.getByTestId("tblSachTraTre")).toHaveTextContent("12/05/2026");
    expect(screen.getByTestId("tblSachTraTre")).toHaveTextContent(
      "Nhập Môn Công Nghệ Phần Mềm"
    );
    const printSection = document.querySelector('[data-form-code="BM10.2"]');
    expect(printSection).not.toBeNull();
    expect(printSection?.textContent).not.toContain("Mã Cuốn Sách");
    expect(screen.getByTestId("butInBaoCao")).not.toBeDisabled();
    expect(screen.getByTestId("butXuatExcel")).not.toBeDisabled();

    fireEvent.click(screen.getByTestId("butInBaoCao"));
    expect(printSpy).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByTestId("butXuatExcel"));
    await waitFor(() => {
      expect(downloadSpy).toHaveBeenCalledWith(
        expect.any(Blob),
        "BM10_2_SachTraTre_20_05_2026.xlsx"
      );
    });

    printSpy.mockRestore();
    downloadSpy.mockRestore();
  });

  it("MH17 and MH18 disable butLapBaoCao while Excel export is in flight (LOW)", async () => {
    const downloadSpy = vi
      .spyOn(apiClient, "triggerBrowserDownload")
      .mockImplementation(() => undefined);

    // MH17 in-flight export lock.
    let resolveGenreExport!: (value: apiClient.DownloadedBlobResult) => void;
    const pendingGenreExport = new Promise<apiClient.DownloadedBlobResult>((resolve) => {
      resolveGenreExport = resolve;
    });
    vi.mocked(reportsApi.getBorrowsByGenreReportApi).mockResolvedValue({
      month: todayMonth,
      year: todayYear,
      total_borrows: 2,
      items: [{ genre_id: 1, genre_name: "A", borrow_count: 2, ratio: 100 }],
    });
    vi.mocked(reportsApi.exportBorrowsByGenreXlsxApi).mockReturnValue(
      pendingGenreExport
    );

    const mh17 = renderAt("/reports/borrows-by-genre");
    await waitFor(() => {
      expect(screen.getByTestId("butXuatExcel")).not.toBeDisabled();
    });

    fireEvent.click(screen.getByTestId("butXuatExcel"));
    expect(screen.getByTestId("butLapBaoCao")).toBeDisabled();
    expect(screen.getByTestId("butXuatExcel")).toBeDisabled();

    resolveGenreExport({
      blob: new Blob(["xlsx-genre"]),
      filename: "BM10_1.xlsx",
    });
    await waitFor(() => {
      expect(screen.getByTestId("butLapBaoCao")).not.toBeDisabled();
      expect(screen.getByTestId("lblThongBao")).toHaveTextContent(
        "Xuất tệp Excel thành công"
      );
    });
    mh17.unmount();

    // MH18 in-flight export lock.
    let resolveOverdueExport!: (value: apiClient.DownloadedBlobResult) => void;
    const pendingOverdueExport = new Promise<apiClient.DownloadedBlobResult>(
      (resolve) => {
        resolveOverdueExport = resolve;
      }
    );
    vi.mocked(reportsApi.getOverdueBooksReportApi).mockResolvedValue({
      report_date: todayIso,
      total_overdue: 1,
      items: [
        {
          copy_id: 101,
          title: "Lập Trình Cơ Bản",
          borrow_date: "2026-05-01",
          due_date: "2026-05-05",
          overdue_days: 3,
        },
      ],
    });
    vi.mocked(reportsApi.exportOverdueBooksXlsxApi).mockReturnValue(
      pendingOverdueExport
    );

    renderAt("/reports/overdue-books");
    await waitFor(() => {
      expect(screen.getByTestId("butXuatExcel")).not.toBeDisabled();
    });

    fireEvent.click(screen.getByTestId("butXuatExcel"));
    expect(screen.getByTestId("butLapBaoCao")).toBeDisabled();
    expect(screen.getByTestId("butXuatExcel")).toBeDisabled();

    resolveOverdueExport({
      blob: new Blob(["xlsx-overdue"]),
      filename: "BM10_2.xlsx",
    });
    await waitFor(() => {
      expect(screen.getByTestId("butLapBaoCao")).not.toBeDisabled();
      expect(screen.getByTestId("lblThongBao")).toHaveTextContent(
        "Xuất tệp Excel thành công"
      );
    });

    downloadSpy.mockRestore();
  });

  it("MH17 shows Tạm tính/Chính thức badges and opens interactive drill-down dialog for genre counts", async () => {
    vi.mocked(reportsApi.getBorrowsByGenreReportApi)
      .mockResolvedValueOnce({
        month: todayMonth,
        year: todayYear,
        total_borrows: 2,
        items: [
          { genre_id: 1, genre_name: "Tin học", borrow_count: 2, ratio: 100 },
          { genre_id: 2, genre_name: "Văn học", borrow_count: 0, ratio: 0 },
        ],
      })
      .mockResolvedValueOnce({
        month: 1,
        year: 2025,
        total_borrows: 1,
        items: [{ genre_id: 1, genre_name: "Tin học", borrow_count: 1, ratio: 100 }],
      });

    vi.mocked(reportsApi.getBorrowsByGenreDetailsApi).mockResolvedValue({
      month: todayMonth,
      year: todayYear,
      genre_id: 1,
      genre_name: "Tin học",
      total: 2,
      items: [
        {
          borrow_slip_id: 501,
          borrow_date: todayIso,
          due_date: todayIso,
          copy_id: 11,
          title: "Giải Thuật Và Lập Trình",
          genre_id: 1,
          genre_name: "Tin học",
          reader_id: 7,
          reader_name: "Nguyễn Minh Khang",
          return_date: null,
          return_condition: null,
          is_overdue: false,
        },
        {
          borrow_slip_id: 502,
          borrow_date: todayIso,
          due_date: todayIso,
          copy_id: 12,
          title: "Cơ Sở Dữ Liệu",
          genre_id: 1,
          genre_name: "Tin học",
          reader_id: null,
          reader_name: null,
          return_date: todayIso,
          return_condition: "Bình thường",
          is_overdue: false,
        },
      ],
    });

    renderAt("/reports/borrows-by-genre");

    await waitFor(() => {
      expect(screen.getByTestId("lblTrangThaiBaoCao")).toHaveTextContent("Tạm tính");
    });

    // Click genre count -> opens drill-down dialog right on MH17
    fireEvent.click(screen.getByTestId("butXemChiTietTheLoai-1"));
    await waitFor(() => {
      expect(screen.getByTestId("tblChiTietLuotMuon")).toHaveTextContent(
        "Giải Thuật Và Lập Trình"
      );
    });
    expect(screen.getByTestId("tblChiTietLuotMuon")).toHaveTextContent(
      "Nguyễn Minh Khang"
    );
    expect(screen.getByTestId("tblChiTietLuotMuon")).toHaveTextContent(
      "Ẩn theo quyền"
    );
    expect(reportsApi.getBorrowsByGenreDetailsApi).toHaveBeenCalledWith(
      todayMonth,
      todayYear,
      1
    );

    // Close dialog, switch to past month (01/2025) -> shows Chính thức badge
    fireEvent.click(screen.getAllByRole("button", { name: "Đóng" })[0]);
    fireEvent.change(screen.getByTestId("cboThang"), { target: { value: "1" } });
    fireEvent.change(screen.getByTestId("numNam"), { target: { value: "2025" } });
    fireEvent.click(screen.getByTestId("butLapBaoCao"));

    await waitFor(() => {
      expect(screen.getByTestId("lblTrangThaiBaoCao")).toHaveTextContent(
        "Chính thức"
      );
    });
  });
});
