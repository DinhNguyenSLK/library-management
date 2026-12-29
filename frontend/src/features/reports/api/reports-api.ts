import { apiDownloadBlob, apiRequest, type DownloadedBlobResult } from "@/lib/api-client";

export type GenreReportPeriodType = "month" | "range" | "year";
export type OverdueReportPeriodType = "day" | "month" | "year";

export interface GenreBorrowStatItem {
  genre_id: number;
  genre_name: string;
  borrow_count: number;
  ratio: number;
}

export interface BorrowsByGenreReportResponse {
  period_type?: GenreReportPeriodType;
  month: number;
  start_month?: number;
  end_month?: number;
  year: number;
  period_label?: string;
  total_borrows: number;
  items: GenreBorrowStatItem[];
}

export interface GenreBorrowDetailItem {
  borrow_slip_id: number;
  borrow_date: string;
  due_date: string;
  copy_id: number;
  title: string;
  genre_id: number;
  genre_name: string;
  reader_id: number | null;
  reader_name: string | null;
  return_date: string | null;
  return_condition: string | null;
  is_overdue: boolean;
}

export interface GenreBorrowDetailsResponse {
  period_type?: GenreReportPeriodType;
  month: number;
  start_month?: number;
  end_month?: number;
  year: number;
  period_label?: string;
  genre_id: number | null;
  genre_name: string | null;
  total: number;
  items: GenreBorrowDetailItem[];
}

export interface OverdueBookItem {
  borrow_slip_id?: number;
  copy_id: number;
  title: string;
  borrow_date: string;
  due_date: string;
  overdue_days: number;
  reader_id?: number | null;
  reader_name?: string | null;
  return_date?: string | null;
  late_fine?: number;
  is_returned?: boolean;
}

export interface OverdueBooksReportResponse {
  period_type?: OverdueReportPeriodType;
  report_date: string;
  month?: number | null;
  year?: number | null;
  period_label?: string;
  total_overdue: number;
  returned_late_count?: number;
  still_overdue_count?: number;
  total_late_fine?: number;
  items: OverdueBookItem[];
}

export interface GenrePeriodQueryOptions {
  periodType?: GenreReportPeriodType;
  startMonth?: number;
  endMonth?: number;
}

function buildGenreReportQuery(
  month: number,
  year: number,
  options?: GenrePeriodQueryOptions
): URLSearchParams {
  const periodType = options?.periodType ?? "month";
  const params = new URLSearchParams({ year: String(year) });
  if (periodType === "year") {
    params.set("period_type", "year");
  } else if (periodType === "range") {
    params.set("period_type", "range");
    params.set("start_month", String(options?.startMonth ?? month));
    params.set("end_month", String(options?.endMonth ?? options?.startMonth ?? month));
  } else {
    params.set("month", String(month));
  }
  return params;
}

/** GET `/api/v1/reports/borrows-by-genre` (MH17, BM10.1, YC10). */
export async function getBorrowsByGenreReportApi(
  month: number,
  year: number,
  options?: GenrePeriodQueryOptions
): Promise<BorrowsByGenreReportResponse> {
  const params = buildGenreReportQuery(month, year, options);
  return apiRequest<BorrowsByGenreReportResponse>(
    `/reports/borrows-by-genre?${params.toString()}`
  );
}

/** GET `/api/v1/reports/borrows-by-genre/details` (MH17 drill-down, YC10). */
export async function getBorrowsByGenreDetailsApi(
  month: number,
  year: number,
  genreId?: number | null,
  options?: GenrePeriodQueryOptions
): Promise<GenreBorrowDetailsResponse> {
  const params = buildGenreReportQuery(month, year, options);
  if (genreId !== undefined && genreId !== null) {
    params.set("genre_id", String(genreId));
  }
  return apiRequest<GenreBorrowDetailsResponse>(
    `/reports/borrows-by-genre/details?${params.toString()}`
  );
}

/** GET `/api/v1/reports/borrows-by-genre/export` (MH17, BM10.1 `.xlsx`, YC10). */
export async function exportBorrowsByGenreXlsxApi(
  month: number,
  year: number,
  options?: GenrePeriodQueryOptions
): Promise<DownloadedBlobResult> {
  const params = buildGenreReportQuery(month, year, options);
  return apiDownloadBlob(`/reports/borrows-by-genre/export?${params.toString()}`);
}

export interface OverduePeriodQueryOptions {
  periodType?: OverdueReportPeriodType;
  month?: number;
  year?: number;
}

function buildOverdueReportQuery(
  reportDateIso: string,
  options?: OverduePeriodQueryOptions
): URLSearchParams {
  const periodType = options?.periodType ?? "day";
  const params = new URLSearchParams();
  if (periodType === "month") {
    params.set("period_type", "month");
    if (options?.month !== undefined) params.set("month", String(options.month));
    if (options?.year !== undefined) params.set("year", String(options.year));
  } else if (periodType === "year") {
    params.set("period_type", "year");
    if (options?.year !== undefined) params.set("year", String(options.year));
  } else {
    params.set("report_date", reportDateIso);
  }
  return params;
}

/** GET `/api/v1/reports/overdue-books` (MH18, BM10.2, YC10). */
export async function getOverdueBooksReportApi(
  reportDateIso: string,
  options?: OverduePeriodQueryOptions
): Promise<OverdueBooksReportResponse> {
  const params = buildOverdueReportQuery(reportDateIso, options);
  return apiRequest<OverdueBooksReportResponse>(
    `/reports/overdue-books?${params.toString()}`
  );
}

/** GET `/api/v1/reports/overdue-books/export` (MH18, BM10.2 `.xlsx`, YC10). */
export async function exportOverdueBooksXlsxApi(
  reportDateIso: string,
  options?: OverduePeriodQueryOptions
): Promise<DownloadedBlobResult> {
  const params = buildOverdueReportQuery(reportDateIso, options);
  return apiDownloadBlob(`/reports/overdue-books/export?${params.toString()}`);
}
