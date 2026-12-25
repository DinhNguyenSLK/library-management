import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AppRouter } from "@/app/router";
import { AuthProvider } from "@/features/auth/context/AuthContext";
import {
  createBorrowSlipApi,
  createFineReceiptApi,
  createReturnSlipApi,
  getBorrowContextApi,
  getFineContextApi,
  getLossRecordApi,
  getReturnContextApi,
} from "@/features/circulation/api/circulation-api";
import {
  ReaderCardPrintBM1,
  ReaderListPrintBM3,
  RenewalSlipPrintBM2,
} from "@/features/readers/components/ReaderPrintTemplates";
import {
  BookListPrintBM5,
  BookReceiptPrintBM4,
} from "@/features/books/components/BookPrintTemplates";
import {
  BorrowSlipPrintBM6,
  FineReceiptPrintBM8,
  LossRecordPrintBM9,
  ReturnSlipPrintBM7,
} from "@/features/circulation/components/CirculationPrintTemplates";
import {
  BorrowsByGenrePrintBM10_1,
  OverdueBooksPrintBM10_2,
} from "@/features/reports/components/ReportPrintTemplates";
import { addDaysIso, formatDateVN, getTodayIsoVN } from "@/lib/formatters";

const ADMIN_ME = {
  username: "admin",
  full_name: "Quản trị viên hệ thống",
  group_id: 1,
  group_name: "Quản trị viên",
  permissions: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
};

const LIBRARIAN_ME = {
  username: "thuthu",
  full_name: "Nguyễn Thị Hoa",
  group_id: 2,
  group_name: "Thủ thư",
  permissions: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
};

const DEFAULT_SETTINGS = {
  TuoiToiThieu: 18,
  TuoiToiDa: 55,
  ThoiHanThe: 6,
  KhoangCachNamXuatBanToiDa: 8,
  SoSachMuonToiDa: 5,
  SoNgayMuonToiDa: 4,
  MucPhatMoiNgay: 1000,
  TiLeBoiThuong: 1,
};

function makeJsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function createDefaultFetchStub(currentUser: typeof ADMIN_ME | null = ADMIN_ME) {
  const todayIso = getTodayIsoVN();
  const createdIso = addDaysIso(todayIso, -30)!;
  const expiryIso = addDaysIso(todayIso, 150)!;

  return vi.fn(async (input: RequestInfo | URL) => {
    const urlStr = typeof input === "string" ? input : input.toString();
    const pathname = new URL(urlStr).pathname;

    if (pathname === "/api/v1/auth/me") {
      return currentUser
        ? makeJsonResponse(currentUser)
        : makeJsonResponse(
            { code: "UNAUTHORIZED", message: "Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại" },
            401
          );
    }
    if (pathname === "/api/v1/dashboard/summary") {
      return makeJsonResponse({
        total_readers: 12,
        circulating_copies: 45,
        borrowed_copies: 5,
        overdue_copies: 1,
      });
    }
    if (pathname === "/api/v1/settings") {
      return makeJsonResponse(DEFAULT_SETTINGS);
    }
    if (pathname === "/api/v1/catalogs/reader-types") {
      return makeJsonResponse({ items: [{ id: 1, name: "X" }, { id: 2, name: "Y" }] });
    }
    if (/^\/api\/v1\/catalogs\/reader-types\/\d+$/.test(pathname)) {
      return makeJsonResponse({ id: 1, name: "X", reference_count: 0 });
    }
    if (pathname === "/api/v1/catalogs/genres") {
      return makeJsonResponse({ items: [{ id: 1, name: "A" }, { id: 2, name: "B" }] });
    }
    if (/^\/api\/v1\/catalogs\/genres\/\d+$/.test(pathname)) {
      return makeJsonResponse({ id: 1, name: "A", reference_count: 0 });
    }
    if (pathname === "/api/v1/catalogs/authors") {
      return makeJsonResponse({
        items: [{ id: 1, name: "Hồ Thanh Phong" }, { id: 2, name: "Nguyễn Nhật Ánh" }],
      });
    }
    if (/^\/api\/v1\/catalogs\/authors\/\d+$/.test(pathname)) {
      return makeJsonResponse({ id: 1, name: "Hồ Thanh Phong", reference_count: 0 });
    }
    if (pathname === "/api/v1/readers") {
      return makeJsonResponse({
        items: [
          {
            id: 1,
            full_name: "Ngô Kinh",
            reader_type_id: 1,
            reader_type_name: "X",
            birth_date: "1998-05-10",
            email: "ngokinh@example.com",
            card_expiry_date: expiryIso,
            total_debt: 3000,
          },
        ],
        total: 1,
      });
    }
    if (pathname === "/api/v1/readers/renewals") {
      return makeJsonResponse({ items: [] });
    }
    if (/^\/api\/v1\/readers\/\d+$/.test(pathname)) {
      return makeJsonResponse({
        id: 1,
        full_name: "Ngô Kinh",
        reader_type_id: 1,
        reader_type_name: "X",
        birth_date: "1998-05-10",
        address: "98 Yên Đỗ",
        email: "ngokinh@example.com",
        card_created_date: createdIso,
        card_expiry_date: expiryIso,
        total_debt: 0,
        can_delete: true,
        transaction_counts: { renewals: 0, borrows: 0, returns: 0, fines: 0 },
      });
    }
    if (pathname === "/api/v1/books/copies") {
      return makeJsonResponse({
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
        total: 1,
      });
    }
    if (/^\/api\/v1\/books\/copies\/\d+$/.test(pathname)) {
      return makeJsonResponse({
        copy_id: 10,
        edition_id: 1,
        title_id: 1,
        title: "CNPM",
        genre_name: "A",
        authors: ["Hồ Thanh Phong"],
        publisher: "NXB Trẻ",
        publish_year: 2024,
        price: 30000,
        receipt_date: createdIso,
        last_return_date: null,
        status: "Có thể mượn",
      });
    }
    if (pathname === "/api/v1/book-titles") {
      return makeJsonResponse({
        items: [
          {
            id: 1,
            title: "CNPM",
            genre_id: 1,
            genre_name: "A",
            authors: [{ id: 1, name: "Hồ Thanh Phong" }],
          },
        ],
      });
    }
    if (pathname === "/api/v1/book-receipts") {
      return makeJsonResponse({ items: [] });
    }
    if (pathname === "/api/v1/borrows") {
      return makeJsonResponse({ items: [] });
    }
    if (pathname === "/api/v1/returns") {
      return makeJsonResponse({ items: [] });
    }
    if (pathname === "/api/v1/fines") {
      return makeJsonResponse({ items: [] });
    }
    if (/^\/api\/v1\/loss-records\/\d+$/.test(pathname)) {
      return makeJsonResponse({
        loss_record_id: 7,
        copy_id: 10,
        title: "CNPM",
        return_date: todayIso,
        book_condition: "Mất",
        reader_full_name: "Ngô Kinh",
        applied_price: 30000,
        applied_comp_rate: 1.0,
        compensation_amount: 30000,
        new_total_debt: 34000,
      });
    }
    if (pathname === "/api/v1/reports/borrows-by-genre") {
      return makeJsonResponse({
        month: 12,
        year: 2026,
        total_borrows: 2,
        items: [
          { genre_id: 1, genre_name: "A", borrow_count: 2, ratio: 100.0 },
          { genre_id: 2, genre_name: "B", borrow_count: 0, ratio: 0.0 },
        ],
      });
    }
    if (pathname === "/api/v1/reports/overdue-books") {
      return makeJsonResponse({
        report_date: todayIso,
        total_overdue: 1,
        items: [
          {
            copy_id: 10,
            title: "CNPM",
            borrow_date: createdIso,
            due_date: addDaysIso(createdIso, 4)!,
            overdue_days: 5,
          },
        ],
      });
    }
    if (pathname === "/api/v1/accounts") {
      return makeJsonResponse({
        items: [
          {
            username: "admin",
            full_name: "Quản trị viên hệ thống",
            group_id: 1,
            group_name: "Quản trị viên",
            is_self: true,
          },
        ],
      });
    }
    if (/^\/api\/v1\/accounts\/[^/]+$/.test(pathname)) {
      return makeJsonResponse({
        username: "thuthu",
        full_name: "Nguyễn Thị Hoa",
        group_id: 2,
        group_name: "Thủ thư",
        is_self: false,
        is_last_admin: false,
      });
    }
    if (pathname === "/api/v1/groups") {
      return makeJsonResponse({
        items: [
          { id: 1, name: "Quản trị viên", account_count: 1, is_admin_group: true },
          { id: 2, name: "Thủ thư", account_count: 1, is_admin_group: false },
        ],
      });
    }
    if (/^\/api\/v1\/groups\/\d+$/.test(pathname)) {
      return makeJsonResponse({
        id: 2,
        name: "Thủ thư",
        account_count: 0,
        is_admin_group: false,
        is_current_user_group: false,
        permission_ids: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
      });
    }
    if (pathname === "/api/v1/functions") {
      return makeJsonResponse({
        items: Array.from({ length: 12 }, (_, idx) => ({
          id: idx + 1,
          name: `Chức năng ${idx + 1}`,
        })),
      });
    }
    return makeJsonResponse({ code: "NOT_FOUND", message: `Unmocked path: ${pathname}` }, 404);
  });
}

function renderApp(path: string, { strict = false }: { strict?: boolean } = {}) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const tree = (
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[path]}>
        <AuthProvider>
          <AppRouter />
        </AuthProvider>
      </MemoryRouter>
    </QueryClientProvider>
  );
  return render(strict ? <StrictMode>{tree}</StrictMode> : tree);
}

describe("Phase 7 Parity Suite — Circulation Wire Contract, All 36 Screens, 11 Print Forms & Regressions", () => {
  beforeEach(() => {
    window.sessionStorage.clear();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("circulation-api sends single `/api/v1` paths and single-encoded JSON objects on all 7 endpoints", async () => {
    const fetchMock = vi.fn(async () => makeJsonResponse({ ok: true }));
    vi.stubGlobal("fetch", fetchMock);

    await getBorrowContextApi(7);
    await createBorrowSlipApi({ reader_id: 7, borrow_date: "2026-05-12", copy_ids: [10, 11] });
    await getReturnContextApi(7);
    await createReturnSlipApi({
      reader_id: 7,
      return_date: "2026-05-20",
      items: [{ copy_id: 10, return_condition: "Bình thường" }],
    });
    await getLossRecordApi(99);
    await getFineContextApi(7);
    await createFineReceiptApi({ reader_id: 7, amount_collected: 3000 });

    const calls = fetchMock.mock.calls as unknown as Array<[string, RequestInit]>;
    expect(calls).toHaveLength(7);

    const expectedPaths = [
      "/api/v1/readers/7/borrow-context",
      "/api/v1/borrows",
      "/api/v1/readers/7/return-context",
      "/api/v1/returns",
      "/api/v1/loss-records/99",
      "/api/v1/readers/7/fine-context",
      "/api/v1/fines",
    ];

    calls.forEach(([url, init], idx) => {
      const parsedUrl = new URL(url);
      expect(parsedUrl.pathname).toBe(expectedPaths[idx]);
      expect(parsedUrl.pathname).not.toContain("/api/v1/api/v1/");
      expect(init.credentials).toBe("include");
    });

    // Verify all 3 POST bodies deserialize ONCE directly into JSON objects (never double-stringified).
    expect(JSON.parse(calls[1][1].body as string)).toEqual({
      reader_id: 7,
      borrow_date: "2026-05-12",
      copy_ids: [10, 11],
    });
    expect(JSON.parse(calls[3][1].body as string)).toEqual({
      reader_id: 7,
      return_date: "2026-05-20",
      items: [{ copy_id: 10, return_condition: "Bình thường" }],
    });
    expect(JSON.parse(calls[6][1].body as string)).toEqual({
      reader_id: 7,
      amount_collected: 3000,
    });
  });

  it("renders Auth, Readers, and Books screens (MH01–MH12) with Chapter 5 control IDs", async () => {
    // MH01 (public unauthenticated login screen)
    vi.stubGlobal("fetch", createDefaultFetchStub(null));
    const loginView = renderApp("/login");
    await waitFor(() => {
      expect(screen.getByTestId("txtTenDangNhap")).toBeInTheDocument();
      expect(screen.getByTestId("butDangNhap")).toBeInTheDocument();
    });
    loginView.unmount();

    // Authenticated Auth + Readers + Books screens (MH02–MH12)
    vi.stubGlobal("fetch", createDefaultFetchStub(ADMIN_ME));
    const routes: Array<{ id: string; path: string; controlId: string }> = [
      { id: "MH02", path: "/", controlId: "lblThongKeNhanh" },
      { id: "MH03", path: "/change-password", controlId: "butLuuMatKhau" },
      { id: "MH04", path: "/readers", controlId: "tblDanhSachDocGia" },
      { id: "MH05", path: "/readers/new", controlId: "butLapThe" },
      { id: "MH06", path: "/readers/1/edit", controlId: "butLuuCapNhat" },
      { id: "MH07", path: "/readers/1/delete", controlId: "butXacNhanXoa" },
      { id: "MH08", path: "/readers/renew", controlId: "butGiaHan" },
      { id: "MH09", path: "/books", controlId: "tblDanhSachSach" },
      { id: "MH10", path: "/books/10/retire", controlId: "butXacNhanNgung" },
      { id: "MH11", path: "/books/titles/new", controlId: "butLuuDauSach" },
      { id: "MH12", path: "/books/receipts/new", controlId: "butLuuPhieuNhap" },
    ];
    expect(routes).toHaveLength(11);

    for (const entry of routes) {
      const view = renderApp(entry.path);
      await waitFor(() => {
        expect(screen.getByTestId(entry.controlId)).toBeInTheDocument();
      });
      view.unmount();
    }
  });

  it("renders Circulation, Reports, and Settings screens (MH13–MH28) with Chapter 5 control IDs", async () => {
    vi.stubGlobal("fetch", createDefaultFetchStub(ADMIN_ME));
    const routes: Array<{ id: string; path: string; controlId: string }> = [
      { id: "MH13", path: "/circulation/borrows/new", controlId: "butLapPhieuMuon" },
      { id: "MH14", path: "/circulation/returns/new", controlId: "butLapPhieuTra" },
      { id: "MH15", path: "/circulation/loss-records/7", controlId: "butInBM9" },
      { id: "MH16", path: "/circulation/fines/new", controlId: "butLapPhieuThu" },
      { id: "MH17", path: "/reports/borrows-by-genre", controlId: "tblBaoCaoTheLoai" },
      { id: "MH18", path: "/reports/overdue-books", controlId: "tblSachTraTre" },
      { id: "MH19", path: "/settings/parameters", controlId: "butLuuThamSo" },
      { id: "MH20", path: "/settings/reader-types", controlId: "butThemLoaiDocGia" },
      { id: "MH21", path: "/settings/reader-types/1/edit", controlId: "txtTenLoaiDocGia" },
      { id: "MH22", path: "/settings/reader-types/1/delete", controlId: "lblSoDocGiaThamChieu" },
      { id: "MH23", path: "/settings/genres", controlId: "butThemTheLoai" },
      { id: "MH24", path: "/settings/genres/1/edit", controlId: "txtTenTheLoai" },
      { id: "MH25", path: "/settings/genres/1/delete", controlId: "lblSoDauSachThamChieu" },
      { id: "MH26", path: "/settings/authors", controlId: "butThemTacGia" },
      { id: "MH27", path: "/settings/authors/1/edit", controlId: "txtTenTacGia" },
      { id: "MH28", path: "/settings/authors/1/delete", controlId: "lblSoDauSachThamChieu" },
    ];
    expect(routes).toHaveLength(16);

    for (const entry of routes) {
      const view = renderApp(entry.path);
      await waitFor(() => {
        expect(screen.getByTestId(entry.controlId)).toBeInTheDocument();
      });
      view.unmount();
    }
  });

  it("renders Admin screens (MH29–MH36) with Chapter 5 control IDs and enforces RBAC route guard", async () => {
    vi.stubGlobal("fetch", createDefaultFetchStub(ADMIN_ME));
    const routes: Array<{ id: string; path: string; controlId: string }> = [
      { id: "MH29", path: "/admin/accounts", controlId: "tblDanhSachTaiKhoan" },
      { id: "MH30", path: "/admin/accounts/new", controlId: "butTaoTaiKhoan" },
      { id: "MH31", path: "/admin/accounts/thuthu/edit", controlId: "butLuuCapNhat" },
      { id: "MH32", path: "/admin/accounts/thuthu/delete", controlId: "butXacNhanXoa" },
      { id: "MH33", path: "/admin/groups", controlId: "tblDanhSachNhom" },
      { id: "MH34", path: "/admin/groups/new", controlId: "butTaoNhom" },
      { id: "MH35", path: "/admin/groups/2/permissions", controlId: "butLuuPhanQuyen" },
      { id: "MH36", path: "/admin/groups/2/delete", controlId: "lblSoTaiKhoanThuocNhom" },
    ];
    expect(routes).toHaveLength(8);

    for (const entry of routes) {
      const view = renderApp(entry.path);
      await waitFor(() => {
        expect(screen.getByTestId(entry.controlId)).toBeInTheDocument();
      });
      view.unmount();
    }

    // RBAC route guard: Librarian attempting MH19 redirects to MH02 with red alert banner.
    vi.stubGlobal("fetch", createDefaultFetchStub(LIBRARIAN_ME));
    const guardedView = renderApp("/settings/parameters");
    await waitFor(() => {
      expect(screen.getByTestId("lblThongKeNhanh")).toBeInTheDocument();
      expect(screen.getByTestId("lblThongBao")).toHaveTextContent(
        "Bạn không có quyền thực hiện chức năng này"
      );
    });
    guardedView.unmount();
  });

  it("renders all 11 print templates (BM1–BM10.2) matching Chapter 2/5 report fields and formatting", () => {
    const { container } = render(
      <div>
        <ReaderCardPrintBM1
          reader={{
            id: 1,
            full_name: "Ngô Kinh",
            reader_type_id: 1,
            reader_type_name: "X",
            birth_date: "1978-09-27",
            address: "98 Yên Đỗ",
            email: "nmkhang@yahoo.com",
            card_created_date: "2004-10-22",
            card_expiry_date: "2005-04-22",
            total_debt: 0,
          }}
        />
        <RenewalSlipPrintBM2
          slip={{
            id: 2,
            reader_id: 1,
            full_name: "Ngô Kinh",
            renewal_date: "2005-05-01",
            old_expiry_date: "2005-04-22",
            new_expiry_date: "2005-11-01",
          }}
        />
        <ReaderListPrintBM3
          readers={[
            {
              id: 1,
              full_name: "Ngô Kinh",
              reader_type_id: 1,
              reader_type_name: "X",
              birth_date: "1978-09-27",
              email: "nmkhang@yahoo.com",
              card_expiry_date: "2005-04-22",
              total_debt: 4000,
            },
          ]}
        />
        <BookReceiptPrintBM4
          receipt={{
            receipt_id: 3,
            receipt_date: "2004-10-22",
            total_copies_created: 2,
            items: [
              {
                book_title_id: 1,
                title: "CNPM",
                genre_name: "A",
                authors: ["Hồ Thanh Phong"],
                publisher: "NXB Trẻ",
                publish_year: 2003,
                price: 30000,
                quantity: 2,
                edition_id: 10,
                copy_ids: [101, 102],
              },
            ],
          }}
        />
        <BookListPrintBM5
          copies={[
            {
              copy_id: 101,
              title: "CNPM",
              genre_name: "A",
              authors: ["Hồ Thanh Phong"],
              publisher: "NXB Trẻ",
              publish_year: 2003,
              price: 30000,
              receipt_date: "2004-10-22",
              status: "Có thể mượn",
            },
          ]}
        />
        <BorrowSlipPrintBM6
          slip={{
            borrow_slip_id: 4,
            reader_id: 1,
            full_name: "Trần A",
            borrow_date: "2006-05-12",
            due_date: "2006-05-16",
            items: [
              {
                copy_id: 76,
                title: "Lập Trình Cơ Bản",
                genre_name: "A",
                authors: ["Trần Trung"],
              },
            ],
          }}
        />
        <ReturnSlipPrintBM7
          slip={{
            return_slip_id: 5,
            reader_id: 1,
            full_name: "Trần A",
            return_date: "2006-05-20",
            applied_fine_rate: 1000,
            period_fine_total: 4000,
            new_total_debt: 4000,
            items: [
              {
                borrow_detail_id: 1,
                copy_id: 76,
                title: "Lập Trình Cơ Bản",
                borrow_date: "2006-05-12",
                due_date: "2006-05-16",
                borrow_days: 8,
                late_days: 4,
                return_condition: "Bình thường",
                late_fine: 4000,
                compensation_amount: 0,
                loss_record_id: null,
              },
            ],
          }}
        />
        <FineReceiptPrintBM8
          receipt={{
            fine_receipt_id: 6,
            reader_id: 1,
            full_name: "Trần A",
            collection_date: "2006-05-20",
            debt_before: 4000,
            amount_collected: 3000,
            remaining_debt: 1000,
          }}
        />
        <LossRecordPrintBM9
          record={{
            loss_record_id: 7,
            copy_id: 76,
            title: "Lập Trình Cơ Bản",
            return_date: "2006-05-20",
            book_condition: "Mất",
            reader_full_name: "Trần A",
            applied_price: 30000,
            applied_comp_rate: 1.0,
            compensation_amount: 30000,
            new_total_debt: 34000,
          }}
        />
        <BorrowsByGenrePrintBM10_1
          report={{
            month: 5,
            year: 2006,
            total_borrows: 2,
            items: [
              { genre_id: 1, genre_name: "A", borrow_count: 2, ratio: 100.0 },
              { genre_id: 2, genre_name: "B", borrow_count: 0, ratio: 0.0 },
            ],
          }}
        />
        <OverdueBooksPrintBM10_2
          report={{
            report_date: "2006-05-20",
            total_overdue: 1,
            items: [
              {
                copy_id: 76,
                title: "Lập Trình Cơ Bản",
                borrow_date: "2006-05-12",
                due_date: "2006-05-16",
                overdue_days: 4,
              },
            ],
          }}
        />
      </div>
    );

    const sections = container.querySelectorAll("section");
    expect(sections).toHaveLength(11);
    sections.forEach((section) => {
      expect(section.className).toContain("hidden");
      expect(section.className).toContain("print:block");
    });

    const formCodes = Array.from(sections).map((s) =>
      s.getAttribute("data-form-code")
    );
    expect(formCodes).toEqual([
      "BM1",
      "BM2",
      "BM3",
      "BM4",
      "BM5",
      "BM6",
      "BM7",
      "BM8",
      "BM9",
      "BM10.1",
      "BM10.2",
    ]);

    const fullText = container.textContent ?? "";
    // Printed sheets must not leak raw academic form codes (BM1..BM10.2) visibly.
    for (const code of ["BM1", "BM2", "BM3", "BM4", "BM5", "BM6", "BM7", "BM8", "BM9", "BM10.1", "BM10.2"]) {
      expect(fullText).not.toContain(code);
    }
    // Exact Vietnamese report copy, dates, currency, percentages, and zero Action columns.
    expect(fullText).toContain("Họ tên độc giả");
    expect(fullText).toContain("22/10/2004");
    expect(fullText).toContain("22/04/2005");
    expect(fullText).toContain("30.000 đồng");
    expect(fullText).toContain("100,00%");
    expect(fullText).toContain("0,00%");
    expect(fullText).not.toContain("Thao tác");
    expect(fullText).not.toContain("Số tiền thu (đồng)");
  });

  it("MH12 preserves unsaved receipt draft under React 19 StrictMode and locks butThemDauSachNhanh after save", async () => {
    const todayIso = getTodayIsoVN();
    const todayVN = formatDateVN(todayIso);
    window.sessionStorage.setItem(
      "library_mh12_receipt_draft",
      JSON.stringify({
        receiptDateText: todayVN,
        lines: [
          {
            key: "1|NXB Trẻ|2024|30000",
            book_title_id: 1,
            title: "CNPM",
            genre_name: "A",
            authors: ["Hồ Thanh Phong"],
            publisher: "NXB Trẻ",
            publish_year: 2024,
            price: 30000,
            quantity: 2,
          },
        ],
      })
    );

    const baseFetch = createDefaultFetchStub(ADMIN_ME);
    const wrappedFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const urlStr = typeof input === "string" ? input : input.toString();
      if (new URL(urlStr).pathname === "/api/v1/book-receipts" && init?.method === "POST") {
        return makeJsonResponse(
          {
            receipt_id: 55,
            receipt_date: todayIso,
            total_copies_created: 2,
            items: [
              {
                book_title_id: 1,
                title: "CNPM",
                genre_name: "A",
                authors: ["Hồ Thanh Phong"],
                publisher: "NXB Trẻ",
                publish_year: 2024,
                price: 30000,
                quantity: 2,
                edition_id: 10,
                copy_ids: [201, 202],
              },
            ],
          },
          201
        );
      }
      return baseFetch(input);
    });
    vi.stubGlobal("fetch", wrappedFetch);

    renderApp("/books/receipts/new", { strict: true });

    // Even under `<StrictMode>` double-invocation, restored line survives!
    await waitFor(() => {
      expect(screen.getByTestId("tblChiTietNhap")).toHaveTextContent("CNPM");
      expect(screen.getByTestId("butLuuPhieuNhap")).not.toBeDisabled();
    });
    expect(screen.getByTestId("butThemDauSachNhanh")).not.toBeDisabled();

    fireEvent.click(screen.getByTestId("butLuuPhieuNhap"));
    await waitFor(() => {
      expect(screen.getByTestId("lblMaPhieuNhap")).toHaveTextContent("55");
    });
    // Table 5.24: Quick-add title button MUST lock after saving slip.
    expect(screen.getByTestId("butThemDauSachNhanh")).toBeDisabled();
  });

  it("MH13 clears tblSachMuon when switching to a different reader via cboTimDocGia", async () => {
    const todayIso = getTodayIsoVN();
    const createdIso = addDaysIso(todayIso, -30)!;
    const expiryIso = addDaysIso(todayIso, 150)!;

    const baseFetch = createDefaultFetchStub(ADMIN_ME);
    const wrappedFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(typeof input === "string" ? input : input.toString());
      if (url.pathname === "/api/v1/readers/lookup") {
        const q = url.searchParams.get("q");
        if (q === "1") {
          return makeJsonResponse({
            items: [
              {
                id: 1,
                full_name: "Độc Giả Một",
                birth_date: "1998-05-10",
                card_created_date: createdIso,
                card_expiry_date: expiryIso,
                total_debt: 0,
              },
            ],
          });
        }
        return makeJsonResponse({
          items: [
            {
              id: 2,
              full_name: "Độc Giả Hai",
              birth_date: "1996-03-15",
              card_created_date: createdIso,
              card_expiry_date: expiryIso,
              total_debt: 0,
            },
          ],
        });
      }
      if (url.pathname === "/api/v1/readers/1/borrow-context") {
        return makeJsonResponse({
          reader: {
            id: 1,
            full_name: "Độc Giả Một",
            card_created_date: createdIso,
            card_expiry_date: expiryIso,
          },
          active_loans: [],
          params: { max_borrow_books: 5, max_borrow_days: 4 },
        });
      }
      if (url.pathname === "/api/v1/readers/2/borrow-context") {
        return makeJsonResponse({
          reader: {
            id: 2,
            full_name: "Độc Giả Hai",
            card_created_date: createdIso,
            card_expiry_date: expiryIso,
          },
          active_loans: [],
          params: { max_borrow_books: 5, max_borrow_days: 4 },
        });
      }
      return baseFetch(input);
    });
    vi.stubGlobal("fetch", wrappedFetch);

    renderApp("/circulation/borrows/new");

    await waitFor(() => {
      expect(screen.getByTestId("cboTimDocGia")).toBeInTheDocument();
    });

    // Load Reader 1 and add copy 10 to `tblSachMuon`.
    fireEvent.change(screen.getByTestId("cboTimDocGia"), { target: { value: "1" } });
    fireEvent.click(screen.getByTestId("butTimDocGia"));
    await waitFor(() => {
      expect(screen.getByTestId("lblHoTenDocGia")).toHaveTextContent("Độc Giả Một");
    });

    fireEvent.change(screen.getByTestId("txtMaCuonSach"), { target: { value: "10" } });
    fireEvent.click(screen.getByTestId("butThemSach"));
    await waitFor(() => {
      expect(screen.getByTestId("tblSachMuon")).toHaveTextContent("CNPM");
    });

    // Now type Reader 2 into `cboTimDocGia` (which clears `context` while typing) and search.
    fireEvent.change(screen.getByTestId("cboTimDocGia"), { target: { value: "2" } });
    fireEvent.click(screen.getByTestId("butTimDocGia"));
    await waitFor(() => {
      expect(screen.getByTestId("lblHoTenDocGia")).toHaveTextContent("Độc Giả Hai");
    });

    // Previous reader's book MUST be cleared from `tblSachMuon` (Table 5.27 #2).
    expect(screen.getByTestId("tblSachMuon")).not.toHaveTextContent("CNPM");
    expect(screen.getByTestId("butLapPhieuMuon")).toBeDisabled();
  });
});
