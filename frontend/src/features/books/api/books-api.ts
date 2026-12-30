import {
  apiDownloadBlob,
  apiRequest,
  type DownloadedBlobResult,
} from "@/lib/api-client";
import { normalizeTrimmedText } from "@/lib/validation";

export type BookCopyStatus = "Có thể mượn" | "Đang được mượn" | "Ngừng lưu hành";

export interface BookCopySearchParams {
  copy_id?: number;
  edition_id?: number;
  title?: string;
  genre_id?: number;
  author_id?: number;
  status?: BookCopyStatus;
}

export type BookStockStatusFilter = "in_stock" | "out_of_stock";

export interface BookEditionSearchParams {
  edition_id?: number;
  title?: string;
  genre_id?: number;
  author_id?: number;
  stock_status?: BookStockStatusFilter;
}

export interface BookEditionInventoryItem {
  edition_id: number;
  book_title_id: number;
  title: string;
  genre_name: string;
  authors: string[];
  publisher: string;
  publish_year: number;
  price: number;
  total_copies: number;
  available_copies: number;
  borrowed_copies: number;
  retired_copies: number;
  locked_copies?: number;
  can_delete?: boolean;
  earliest_receipt_date?: string | null;
}

export interface BookEditionInventoryListResponse {
  items: BookEditionInventoryItem[];
  total_editions: number;
  total_copies: number;
  total_available: number;
  total_borrowed: number;
  total_retired: number;
}

export interface BookEditionUpdatePayload {
  publisher: string;
  publish_year: number;
  price: number;
}

export interface BookCopySummary {
  copy_id: number;
  title: string;
  genre_name: string;
  authors: string[];
  publisher: string;
  publish_year: number;
  price: number;
  receipt_date: string;
  status: BookCopyStatus;
}

export interface BookCopyListResponse {
  items: BookCopySummary[];
  total: number;
}

export interface BookCopyLookupItem {
  copy_id: number;
  title: string;
  genre_name: string;
  authors: string[];
  publisher: string;
  publish_year: number;
  status: BookCopyStatus;
}

export interface BookCopyLookupListResponse {
  items: BookCopyLookupItem[];
}

export interface BookCopyActiveLoan {
  borrow_slip_id: number;
  reader_id: number;
  reader_full_name: string;
  borrow_date: string;
  due_date: string;
  overdue_days: number;
}

export interface BookCopyRetirementInfo {
  reason_type: "stock_retired" | "reader_loss_damage" | string;
  book_condition?: string | null;
  return_date?: string | null;
  loss_record_id?: number | null;
  compensation_amount?: number | null;
  reader_id?: number | null;
  reader_full_name?: string | null;
}

export interface BookCopyLoanHistoryItem {
  borrow_slip_id: number;
  reader_id?: number | null;
  reader_full_name?: string | null;
  borrow_date: string;
  due_date: string;
  return_date?: string | null;
  return_condition?: string | null;
  late_fine: number;
  compensation_amount: number;
  loss_record_id?: number | null;
}

export interface BookCopyDetail {
  copy_id: number;
  edition_id: number;
  title_id: number;
  receipt_id?: number | null;
  title: string;
  genre_name: string;
  authors: string[];
  publisher: string;
  publish_year: number;
  price: number;
  receipt_date: string;
  last_return_date: string | null;
  status: BookCopyStatus;
  current_loan?: BookCopyActiveLoan | null;
  retirement_info?: BookCopyRetirementInfo | null;
  loan_history?: BookCopyLoanHistoryItem[];
}

export interface BookCopyRetireResponse {
  copy_id: number;
  status: BookCopyStatus;
  message: string;
}

export interface AuthorRef {
  id: number;
  name: string;
}

export interface BookTitleRecord {
  id: number;
  title: string;
  genre_id: number;
  genre_name: string;
  authors: AuthorRef[];
  edition_count?: number;
  has_borrows?: boolean;
}

export interface BookTitleListResponse {
  items: BookTitleRecord[];
}

export interface BookTitleCreatePayload {
  title: string;
  genre_id: number;
  author_ids: number[];
}

export type BookTitleUpdatePayload = BookTitleCreatePayload;

export interface BookTitleDeleteResponse {
  message: string;
}

export interface BookReceiptItemPayload {
  book_title_id: number;
  publisher: string;
  publish_year: number;
  price: number;
  quantity: number;
}

export interface BookReceiptCreatePayload {
  receipt_date: string;
  items: BookReceiptItemPayload[];
}

export interface BookReceiptUpdateItemPayload {
  edition_id: number;
  quantity: number;
  publisher?: string;
  publish_year?: number;
  price?: number;
}

export interface BookReceiptUpdatePayload {
  receipt_date: string;
  items: BookReceiptUpdateItemPayload[];
}

export interface BookReceiptDeleteResponse {
  message: string;
}

export interface BookReceiptItemRecord {
  book_title_id: number;
  title: string;
  genre_name: string;
  authors: string[];
  publisher: string;
  publish_year: number;
  price: number;
  quantity: number;
  edition_id: number;
  copy_ids: number[];
  locked_copy_count?: number;
  removable_copy_count?: number;
  shared_receipt_count?: number;
}

export interface BookReceiptRecord {
  receipt_id: number;
  receipt_date: string;
  total_copies_created: number;
  locked_copies?: number;
  can_delete?: boolean;
  items: BookReceiptItemRecord[];
}

export interface BookReceiptSummary {
  receipt_id: number;
  receipt_date: string;
  edition_count: number;
  total_copies: number;
  total_value: number;
  locked_copies?: number;
  can_delete?: boolean;
}

export interface BookReceiptListResponse {
  items: BookReceiptSummary[];
}

export const BOOK_COPIES_QUERY_KEY = ["books", "copies"] as const;
export const BOOK_EDITIONS_QUERY_KEY = ["books", "editions"] as const;
export const BOOK_TITLES_QUERY_KEY = ["book-titles"] as const;
export const BOOK_RECEIPTS_QUERY_KEY = ["book-receipts"] as const;

export function bookCopyDetailQueryKey(copyId: number) {
  return ["books", "copies", "detail", copyId] as const;
}

export function bookReceiptDetailQueryKey(receiptId: number) {
  return ["book-receipts", "detail", receiptId] as const;
}

function buildBookCopyFilterQueryString(filters: BookCopySearchParams): string {
  const params = new URLSearchParams();
  if (filters.copy_id !== undefined) {
    params.set("copy_id", String(filters.copy_id));
  }
  if (filters.edition_id !== undefined) {
    params.set("edition_id", String(filters.edition_id));
  }
  if (filters.title) {
    const normalizedTitle = normalizeTrimmedText(filters.title);
    if (normalizedTitle) {
      params.set("title", normalizedTitle);
    }
  }
  if (filters.genre_id !== undefined) {
    params.set("genre_id", String(filters.genre_id));
  }
  if (filters.author_id !== undefined) {
    params.set("author_id", String(filters.author_id));
  }
  if (filters.status) {
    params.set("status", filters.status);
  }
  return params.toString();
}

export function searchBookCopiesApi(
  filters: BookCopySearchParams = {}
): Promise<BookCopyListResponse> {
  const qs = buildBookCopyFilterQueryString(filters);
  return apiRequest<BookCopyListResponse>(`/books/copies${qs ? `?${qs}` : ""}`, {
    method: "GET",
  });
}

export function listBookEditionsApi(
  filters: BookEditionSearchParams = {}
): Promise<BookEditionInventoryListResponse> {
  const params = new URLSearchParams();
  if (filters.edition_id !== undefined) {
    params.set("edition_id", String(filters.edition_id));
  }
  if (filters.title) {
    const normalizedTitle = normalizeTrimmedText(filters.title);
    if (normalizedTitle) {
      params.set("title", normalizedTitle);
    }
  }
  if (filters.genre_id !== undefined) {
    params.set("genre_id", String(filters.genre_id));
  }
  if (filters.author_id !== undefined) {
    params.set("author_id", String(filters.author_id));
  }
  if (filters.stock_status) {
    params.set("stock_status", filters.stock_status);
  }
  const qs = params.toString();
  return apiRequest<BookEditionInventoryListResponse>(
    `/books/editions${qs ? `?${qs}` : ""}`,
    { method: "GET" }
  );
}

export function updateBookEditionApi(
  editionId: number,
  payload: BookEditionUpdatePayload
): Promise<BookEditionInventoryItem> {
  return apiRequest<BookEditionInventoryItem>(`/books/editions/${editionId}`, {
    method: "PUT",
    body: payload,
  });
}

export function deleteBookEditionApi(
  editionId: number
): Promise<BookReceiptDeleteResponse> {
  return apiRequest<BookReceiptDeleteResponse>(`/books/editions/${editionId}`, {
    method: "DELETE",
  });
}

export function exportBookCopiesXlsxApi(
  filters: BookCopySearchParams = {}
): Promise<DownloadedBlobResult> {
  const qs = buildBookCopyFilterQueryString(filters);
  return apiDownloadBlob(`/books/copies/export${qs ? `?${qs}` : ""}`, {
    method: "GET",
  });
}

export function lookupBookCopiesApi(
  q: string
): Promise<BookCopyLookupListResponse> {
  const params = new URLSearchParams();
  params.set("q", normalizeTrimmedText(q));
  return apiRequest<BookCopyLookupListResponse>(
    `/books/copies/lookup?${params.toString()}`,
    {
      method: "GET",
    }
  );
}

export function getBookCopyDetailApi(copyId: number): Promise<BookCopyDetail> {
  return apiRequest<BookCopyDetail>(`/books/copies/${copyId}`, {
    method: "GET",
  });
}

export function retireBookCopyApi(copyId: number): Promise<BookCopyRetireResponse> {
  return apiRequest<BookCopyRetireResponse>(`/books/copies/${copyId}/retire`, {
    method: "PATCH",
  });
}

export function listBookTitlesApi(q?: string): Promise<BookTitleListResponse> {
  const params = new URLSearchParams();
  if (q) {
    const normalizedQ = normalizeTrimmedText(q);
    if (normalizedQ) {
      params.set("q", normalizedQ);
    }
  }
  const qs = params.toString();
  return apiRequest<BookTitleListResponse>(`/book-titles${qs ? `?${qs}` : ""}`, {
    method: "GET",
  });
}

export function createBookTitleApi(
  payload: BookTitleCreatePayload
): Promise<BookTitleRecord> {
  return apiRequest<BookTitleRecord>("/book-titles", {
    method: "POST",
    body: payload,
  });
}

export function updateBookTitleApi(
  titleId: number,
  payload: BookTitleUpdatePayload
): Promise<BookTitleRecord> {
  return apiRequest<BookTitleRecord>(`/book-titles/${titleId}`, {
    method: "PUT",
    body: payload,
  });
}

export function deleteBookTitleApi(titleId: number): Promise<BookTitleDeleteResponse> {
  return apiRequest<BookTitleDeleteResponse>(`/book-titles/${titleId}`, {
    method: "DELETE",
  });
}

export function listBookReceiptsApi(): Promise<BookReceiptListResponse> {
  return apiRequest<BookReceiptListResponse>("/book-receipts", {
    method: "GET",
  });
}

export function getBookReceiptDetailApi(
  receiptId: number
): Promise<BookReceiptRecord> {
  return apiRequest<BookReceiptRecord>(`/book-receipts/${receiptId}`, {
    method: "GET",
  });
}

export function createBookReceiptApi(
  payload: BookReceiptCreatePayload
): Promise<BookReceiptRecord> {
  return apiRequest<BookReceiptRecord>("/book-receipts", {
    method: "POST",
    body: payload,
  });
}

export function updateBookReceiptApi(
  receiptId: number,
  payload: BookReceiptUpdatePayload
): Promise<BookReceiptRecord> {
  return apiRequest<BookReceiptRecord>(`/book-receipts/${receiptId}`, {
    method: "PUT",
    body: payload,
  });
}

export function deleteBookReceiptApi(
  receiptId: number
): Promise<BookReceiptDeleteResponse> {
  return apiRequest<BookReceiptDeleteResponse>(`/book-receipts/${receiptId}`, {
    method: "DELETE",
  });
}
