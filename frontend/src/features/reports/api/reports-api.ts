import { apiDownloadBlob, apiRequest, type DownloadedBlobResult } from "@/lib/api-client";

export interface GenreBorrowStatItem {
  genre_id: number;
  genre_name: string;
  borrow_count: number;
  ratio: number;
}

export interface BorrowsByGenreReportResponse {
  month: number;
  year: number;
  total_borrows: number;
  items: GenreBorrowStatItem[];
}

export interface OverdueBookItem {
  copy_id: number;
  title: string;
  borrow_date: string;
  due_date: string;
  overdue_days: number;
}

export interface OverdueBooksReportResponse {
  report_date: string;
  total_overdue: number;
  items: OverdueBookItem[];
}

/** GET `/api/v1/reports/borrows-by-genre` (MH17, BM10.1, YC10). */
export async function getBorrowsByGenreReportApi(
  month: number,
  year: number
): Promise<BorrowsByGenreReportResponse> {
  const params = new URLSearchParams({
    month: String(month),
    year: String(year),
  });
  return apiRequest<BorrowsByGenreReportResponse>(
    `/reports/borrows-by-genre?${params.toString()}`
  );
}

/** GET `/api/v1/reports/borrows-by-genre/export` (MH17, BM10.1 `.xlsx`, YC10). */
export async function exportBorrowsByGenreXlsxApi(
  month: number,
  year: number
): Promise<DownloadedBlobResult> {
  const params = new URLSearchParams({
    month: String(month),
    year: String(year),
  });
  return apiDownloadBlob(`/reports/borrows-by-genre/export?${params.toString()}`);
}

/** GET `/api/v1/reports/overdue-books` (MH18, BM10.2, YC10). */
export async function getOverdueBooksReportApi(
  reportDateIso: string
): Promise<OverdueBooksReportResponse> {
  const params = new URLSearchParams({
    report_date: reportDateIso,
  });
  return apiRequest<OverdueBooksReportResponse>(
    `/reports/overdue-books?${params.toString()}`
  );
}

/** GET `/api/v1/reports/overdue-books/export` (MH18, BM10.2 `.xlsx`, YC10). */
export async function exportOverdueBooksXlsxApi(
  reportDateIso: string
): Promise<DownloadedBlobResult> {
  const params = new URLSearchParams({
    report_date: reportDateIso,
  });
  return apiDownloadBlob(`/reports/overdue-books/export?${params.toString()}`);
}
