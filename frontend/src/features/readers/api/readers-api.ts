import {
  apiDownloadBlob,
  apiRequest,
  type DownloadedBlobResult,
} from "@/lib/api-client";
import { normalizeTrimmedText } from "@/lib/validation";

export type CardStatusFilter = "valid" | "expired";
export type DebtStatusFilter = "has_debt" | "no_debt";
export type BorrowStatusFilter = "borrowing" | "overdue" | "none";

export interface ReaderSearchParams {
  reader_id?: number;
  full_name?: string;
  reader_type_id?: number;
  card_status?: CardStatusFilter;
  debt_status?: DebtStatusFilter;
  borrow_status?: BorrowStatusFilter;
}

export interface ReaderSummary {
  id: number;
  full_name: string;
  reader_type_id: number;
  reader_type_name: string;
  birth_date: string;
  email: string;
  card_expiry_date: string;
  total_debt: number;
  active_borrow_count?: number | null;
  overdue_borrow_count?: number | null;
}

export interface ReaderListResponse {
  items: ReaderSummary[];
  total: number;
}

export interface ReaderLookupItem {
  id: number;
  full_name: string;
  birth_date: string;
  email: string;
  card_created_date: string;
  card_expiry_date: string;
  total_debt: number;
}

export interface ReaderLookupListResponse {
  items: ReaderLookupItem[];
}

export interface ReaderRecord {
  id: number;
  full_name: string;
  reader_type_id: number;
  reader_type_name: string;
  birth_date: string;
  address: string;
  email: string;
  card_created_date: string;
  card_expiry_date: string;
  total_debt: number;
}

export interface ReaderTransactionCounts {
  renewals: number;
  borrows: number;
  returns: number;
  fines: number;
}

export interface ReaderActiveLoanItem {
  borrow_slip_id: number;
  copy_id: number;
  title: string;
  borrow_date: string;
  due_date: string;
  overdue_days: number;
}

export interface ReaderLoanHistoryItem {
  borrow_slip_id: number;
  copy_id: number;
  title: string;
  borrow_date: string;
  due_date: string;
  return_slip_id: number | null;
  return_date: string | null;
  return_condition: string | null;
  overdue_days: number;
  late_fine: number;
  compensation_amount: number;
  loss_record_id: number | null;
}

export interface ReaderRenewalHistoryItem {
  renewal_slip_id: number;
  renewal_date: string;
  old_expiry_date: string;
  new_expiry_date: string;
}

export interface ReaderFineHistoryItem {
  fine_receipt_id: number;
  collection_date: string;
  debt_before: number;
  amount_collected: number;
  remaining_debt: number;
}

export interface ReaderDetail extends ReaderRecord {
  can_delete: boolean;
  transaction_counts: ReaderTransactionCounts;
  active_loans?: ReaderActiveLoanItem[] | null;
  loan_history?: ReaderLoanHistoryItem[] | null;
  renewal_history?: ReaderRenewalHistoryItem[] | null;
  fine_history?: ReaderFineHistoryItem[] | null;
}

export interface ReaderCreatePayload {
  full_name: string;
  reader_type_id: number;
  birth_date: string;
  address: string;
  email: string;
  card_created_date: string;
}

export interface ReaderDuplicateCheckPayload {
  full_name: string;
  birth_date: string;
  email: string;
}

export interface ReaderDuplicateMatch {
  id: number;
  full_name: string;
  reader_type_name: string;
  birth_date: string;
  email: string;
  card_expiry_date: string;
  matched_email: boolean;
  matched_name_and_birth_date: boolean;
}

export interface ReaderDuplicateCheckResponse {
  items: ReaderDuplicateMatch[];
  total: number;
}

export interface ReaderUpdatePayload {
  full_name: string;
  reader_type_id: number;
  birth_date: string;
  address: string;
  email: string;
  card_created_date?: string;
}

export interface RenewalContextReader {
  id: number;
  full_name: string;
  birth_date: string;
  card_created_date: string;
  card_expiry_date: string;
}

export interface RenewalPolicyParams {
  min_age: number;
  max_age: number;
  card_validity_months: number;
}

export interface RenewalContextResponse {
  reader: RenewalContextReader;
  last_renewal_date: string | null;
  params: RenewalPolicyParams;
}

export interface RenewalCreatePayload {
  renewal_date: string;
  confirmed: boolean;
  expected_old_expiry_date?: string;
}

export interface RenewalUpdatePayload {
  renewal_date: string;
}

export interface RenewalSlipResponse {
  id: number;
  reader_id: number;
  full_name: string;
  renewal_date: string;
  old_expiry_date: string;
  new_expiry_date: string;
  is_latest?: boolean;
  can_edit?: boolean;
  can_delete?: boolean;
  max_borrow_date?: string | null;
}

export interface RenewalDetailResponse extends RenewalSlipResponse {
  birth_date: string;
  card_created_date: string;
  card_expiry_date: string;
  previous_renewal_date: string | null;
  params: RenewalPolicyParams;
}

export interface RenewalListResponse {
  items: RenewalSlipResponse[];
}

export interface MessageResponse {
  message: string;
}

export const READERS_QUERY_KEY = ["readers"] as const;
export const RENEWALS_QUERY_KEY = ["readers", "renewals"] as const;

export function readerDetailQueryKey(id: number) {
  return ["readers", "detail", id] as const;
}

export function searchReadersApi(
  filters: ReaderSearchParams = {}
): Promise<ReaderListResponse> {
  const qs = buildReaderFilterQueryString(filters);
  return apiRequest<ReaderListResponse>(`/readers${qs ? `?${qs}` : ""}`, {
    method: "GET",
  });
}

export function exportReadersXlsxApi(
  filters: ReaderSearchParams = {}
): Promise<DownloadedBlobResult> {
  const qs = buildReaderFilterQueryString(filters);
  return apiDownloadBlob(`/readers/export${qs ? `?${qs}` : ""}`, {
    method: "GET",
  });
}

function buildReaderFilterQueryString(filters: ReaderSearchParams): string {
  const params = new URLSearchParams();
  if (filters.reader_id !== undefined) {
    params.set("reader_id", String(filters.reader_id));
  }
  if (filters.full_name) {
    const normalizedName = normalizeTrimmedText(filters.full_name);
    if (normalizedName) {
      params.set("full_name", normalizedName);
    }
  }
  if (filters.reader_type_id !== undefined) {
    params.set("reader_type_id", String(filters.reader_type_id));
  }
  if (filters.card_status) {
    params.set("card_status", filters.card_status);
  }
  if (filters.debt_status) {
    params.set("debt_status", filters.debt_status);
  }
  if (filters.borrow_status) {
    params.set("borrow_status", filters.borrow_status);
  }
  return params.toString();
}

export function lookupReadersApi(q: string): Promise<ReaderLookupListResponse> {
  const params = new URLSearchParams();
  params.set("q", normalizeTrimmedText(q));
  return apiRequest<ReaderLookupListResponse>(`/readers/lookup?${params.toString()}`, {
    method: "GET",
  });
}

export function checkDuplicateReadersApi(
  payload: ReaderDuplicateCheckPayload
): Promise<ReaderDuplicateCheckResponse> {
  return apiRequest<ReaderDuplicateCheckResponse>("/readers/check-duplicate", {
    method: "POST",
    body: payload,
  });
}

export function createReaderApi(payload: ReaderCreatePayload): Promise<ReaderRecord> {
  return apiRequest<ReaderRecord>("/readers", {
    method: "POST",
    body: payload,
  });
}

export function getReaderDetailApi(readerId: number): Promise<ReaderDetail> {
  return apiRequest<ReaderDetail>(`/readers/${readerId}`, {
    method: "GET",
  });
}

export function updateReaderApi(
  readerId: number,
  payload: ReaderUpdatePayload
): Promise<ReaderRecord> {
  return apiRequest<ReaderRecord>(`/readers/${readerId}`, {
    method: "PUT",
    body: payload,
  });
}

export function deleteReaderApi(readerId: number): Promise<MessageResponse> {
  return apiRequest<MessageResponse>(`/readers/${readerId}`, {
    method: "DELETE",
  });
}

export function getRenewalContextApi(
  readerId: number
): Promise<RenewalContextResponse> {
  return apiRequest<RenewalContextResponse>(`/readers/${readerId}/renewal-context`, {
    method: "GET",
  });
}

export function listRenewalsApi(): Promise<RenewalListResponse> {
  return apiRequest<RenewalListResponse>("/readers/renewals", {
    method: "GET",
  });
}

export function getRenewalDetailApi(
  renewalId: number
): Promise<RenewalDetailResponse> {
  return apiRequest<RenewalDetailResponse>(`/readers/renewals/${renewalId}`, {
    method: "GET",
  });
}

export function updateRenewalSlipApi(
  renewalId: number,
  payload: RenewalUpdatePayload
): Promise<RenewalSlipResponse> {
  return apiRequest<RenewalSlipResponse>(`/readers/renewals/${renewalId}`, {
    method: "PUT",
    body: payload,
  });
}

export function deleteRenewalSlipApi(
  renewalId: number
): Promise<MessageResponse> {
  return apiRequest<MessageResponse>(`/readers/renewals/${renewalId}`, {
    method: "DELETE",
  });
}

export function renewReaderCardApi(
  readerId: number,
  payload: RenewalCreatePayload
): Promise<RenewalSlipResponse> {
  return apiRequest<RenewalSlipResponse>(`/readers/${readerId}/renewals`, {
    method: "POST",
    body: payload,
  });
}
