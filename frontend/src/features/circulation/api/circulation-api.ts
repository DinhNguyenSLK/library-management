import { apiRequest } from "@/lib/api-client";

export type ReturnCondition = "Bình thường" | "Mất" | "Hư hỏng";
export type LossBookCondition = "Mất" | "Hư hỏng";

// --- MH13: Borrow Slip (YC6, BM6) ---

export interface BorrowContextReader {
  id: number;
  full_name: string;
  card_created_date: string;
  card_expiry_date: string;
}

export interface BorrowContextActiveLoan {
  borrow_detail_id: number;
  copy_id: number;
  title: string;
  borrow_date: string;
  due_date: string;
}

export interface BorrowPolicyParams {
  max_borrow_books: number;
  max_borrow_days: number;
}

export interface BorrowContextResponse {
  reader: BorrowContextReader;
  active_loans: BorrowContextActiveLoan[];
  params: BorrowPolicyParams;
}

export interface BorrowCreatePayload {
  reader_id: number;
  borrow_date: string;
  copy_ids: number[];
}

export interface BorrowUpdatePayload {
  borrow_date: string;
  copy_ids: number[];
}

export interface BorrowDeleteResponse {
  message: string;
}

export interface BorrowSlipItem {
  copy_id: number;
  title: string;
  genre_name: string;
  authors: string[];
}

export interface BorrowSlipResponse {
  borrow_slip_id: number;
  reader_id: number;
  full_name: string;
  borrow_date: string;
  due_date: string;
  items: BorrowSlipItem[];
}

export interface BorrowSlipSummary {
  borrow_slip_id: number;
  reader_id: number;
  full_name: string;
  borrow_date: string;
  due_date: string;
  total_books: number;
  returned_books: number;
}

export interface BorrowSlipListResponse {
  items: BorrowSlipSummary[];
}

export interface BorrowSlipDetailItem extends BorrowSlipItem {
  is_returned: boolean;
  return_slip_id: number | null;
  return_date: string | null;
}

export interface BorrowSlipDetailResponse {
  borrow_slip_id: number;
  reader_id: number;
  full_name: string;
  borrow_date: string;
  due_date: string;
  items: BorrowSlipDetailItem[];
}

// --- MH14: Return Slip (YC7 + YC9, BM7) ---

export interface ReturnContextReader {
  id: number;
  full_name: string;
  total_debt: number;
}

export interface ReturnContextActiveLoan {
  borrow_detail_id: number;
  copy_id: number;
  title: string;
  borrow_date: string;
  due_date: string;
  price: number;
}

export interface ReturnDamageLevelOption {
  id: number;
  damage_rate: number;
  compensation_rate: number;
  retires_book?: boolean;
  description: string;
}

export interface ReturnPolicyParams {
  daily_fine_rate: number;
  compensation_rate: number;
  apply_late_fine?: boolean;
  apply_compensation?: boolean;
  damage_levels?: ReturnDamageLevelOption[];
}

export interface ReturnContextResponse {
  reader: ReturnContextReader;
  active_loans: ReturnContextActiveLoan[];
  params: ReturnPolicyParams;
}

export interface ReturnItemPayload {
  copy_id: number;
  return_condition: ReturnCondition;
  damage_rate?: number | null;
}

export interface ReturnCreatePayload {
  reader_id: number;
  return_date: string;
  items: ReturnItemPayload[];
}

export interface ReturnSlipItem {
  borrow_detail_id: number;
  copy_id: number;
  title: string;
  borrow_date: string;
  due_date: string;
  borrow_days: number;
  late_days: number;
  return_condition: ReturnCondition;
  applied_damage_rate?: number | null;
  applied_comp_rate?: number | null;
  late_fine: number;
  compensation_amount: number;
  loss_record_id: number | null;
}

export interface ReturnSlipResponse {
  return_slip_id: number;
  reader_id: number;
  full_name: string;
  return_date: string;
  applied_fine_rate: number;
  period_fine_total: number;
  new_total_debt: number;
  items: ReturnSlipItem[];
}

export interface ReturnSlipSummary {
  return_slip_id: number;
  reader_id: number;
  full_name: string;
  return_date: string;
  total_books: number;
  loss_damage_count: number;
  period_fine_total: number;
  new_total_debt: number;
  can_modify?: boolean;
  lock_reason?: string | null;
}

export interface ReturnEditLoanOption {
  borrow_detail_id: number;
  copy_id: number;
  title: string;
  borrow_date: string;
  due_date: string;
  price: number;
  initially_selected: boolean;
  return_condition: ReturnCondition;
  applied_damage_rate?: number | null;
}

export interface ReturnEditContextResponse {
  return_slip_id: number;
  reader_id: number;
  full_name: string;
  return_date: string;
  period_fine_total: number;
  reader_current_debt: number;
  base_debt_without_slip: number;
  can_modify: boolean;
  lock_reason?: string | null;
  items: ReturnEditLoanOption[];
  params: ReturnPolicyParams;
}

export interface ReturnUpdatePayload {
  return_date: string;
  items: ReturnItemPayload[];
}

export interface ReturnSlipListResponse {
  items: ReturnSlipSummary[];
}

// --- MH15: Lost / Damaged Book Record (YC7 & YC9, BM9) ---

export interface LossRecordResponse {
  loss_record_id: number;
  copy_id: number;
  title: string;
  return_date: string;
  book_condition: LossBookCondition;
  applied_damage_rate?: number | null;
  reader_full_name: string;
  applied_price: number;
  applied_comp_rate: number;
  compensation_amount: number;
  new_total_debt: number;
}

// --- MH16: Fine Collection Receipt (YC8, BM8) ---

export interface FineContextResponse {
  reader_id: number;
  full_name: string;
  total_debt: number;
  collection_date: string;
}

export interface FineCreatePayload {
  reader_id: number;
  amount_collected: number;
}

export interface FineVoidPayload {
  reason: string;
}

export interface FineReceiptResponse {
  fine_receipt_id: number;
  reader_id: number;
  full_name: string;
  collection_date: string;
  debt_before: number;
  amount_collected: number;
  remaining_debt: number;
  is_voided?: boolean;
  void_reason?: string | null;
  voided_by?: string | null;
  voided_at?: string | null;
}

export interface FineReceiptListResponse {
  items: FineReceiptResponse[];
}

export const BORROWS_QUERY_KEY = ["circulation", "borrows"] as const;
export const RETURNS_QUERY_KEY = ["circulation", "returns"] as const;
export const FINES_QUERY_KEY = ["circulation", "fines"] as const;

export function borrowDetailQueryKey(borrowSlipId: number) {
  return ["circulation", "borrows", "detail", borrowSlipId] as const;
}

export function returnDetailQueryKey(returnSlipId: number) {
  return ["circulation", "returns", "detail", returnSlipId] as const;
}

// --- API Functions ---

export function getBorrowContextApi(readerId: number): Promise<BorrowContextResponse> {
  return apiRequest<BorrowContextResponse>(`/readers/${readerId}/borrow-context`);
}

export function listBorrowSlipsApi(): Promise<BorrowSlipListResponse> {
  return apiRequest<BorrowSlipListResponse>("/borrows");
}

export function getBorrowSlipDetailApi(
  borrowSlipId: number
): Promise<BorrowSlipDetailResponse> {
  return apiRequest<BorrowSlipDetailResponse>(`/borrows/${borrowSlipId}`);
}

export function createBorrowSlipApi(
  payload: BorrowCreatePayload
): Promise<BorrowSlipResponse> {
  return apiRequest<BorrowSlipResponse>("/borrows", {
    method: "POST",
    body: payload,
  });
}

export function updateBorrowSlipApi(
  borrowSlipId: number,
  payload: BorrowUpdatePayload
): Promise<BorrowSlipDetailResponse> {
  return apiRequest<BorrowSlipDetailResponse>(`/borrows/${borrowSlipId}`, {
    method: "PUT",
    body: payload,
  });
}

export function deleteBorrowSlipApi(
  borrowSlipId: number
): Promise<BorrowDeleteResponse> {
  return apiRequest<BorrowDeleteResponse>(`/borrows/${borrowSlipId}`, {
    method: "DELETE",
  });
}

export function getReturnContextApi(readerId: number): Promise<ReturnContextResponse> {
  return apiRequest<ReturnContextResponse>(`/readers/${readerId}/return-context`);
}

export function listReturnSlipsApi(): Promise<ReturnSlipListResponse> {
  return apiRequest<ReturnSlipListResponse>("/returns");
}

export function getReturnSlipDetailApi(
  returnSlipId: number
): Promise<ReturnSlipResponse> {
  return apiRequest<ReturnSlipResponse>(`/returns/${returnSlipId}`);
}

export function getReturnSlipEditContextApi(
  returnSlipId: number
): Promise<ReturnEditContextResponse> {
  return apiRequest<ReturnEditContextResponse>(
    `/returns/${returnSlipId}/edit-context`
  );
}

export function createReturnSlipApi(
  payload: ReturnCreatePayload
): Promise<ReturnSlipResponse> {
  return apiRequest<ReturnSlipResponse>("/returns", {
    method: "POST",
    body: payload,
  });
}

export function updateReturnSlipApi(
  returnSlipId: number,
  payload: ReturnUpdatePayload
): Promise<ReturnSlipResponse> {
  return apiRequest<ReturnSlipResponse>(`/returns/${returnSlipId}`, {
    method: "PUT",
    body: payload,
  });
}

export function deleteReturnSlipApi(
  returnSlipId: number
): Promise<BorrowDeleteResponse> {
  return apiRequest<BorrowDeleteResponse>(`/returns/${returnSlipId}`, {
    method: "DELETE",
  });
}

export function getLossRecordApi(recordId: number): Promise<LossRecordResponse> {
  return apiRequest<LossRecordResponse>(`/loss-records/${recordId}`);
}

export function getFineContextApi(readerId: number): Promise<FineContextResponse> {
  return apiRequest<FineContextResponse>(`/readers/${readerId}/fine-context`);
}

export function listFineReceiptsApi(): Promise<FineReceiptListResponse> {
  return apiRequest<FineReceiptListResponse>("/fines");
}

export function createFineReceiptApi(
  payload: FineCreatePayload
): Promise<FineReceiptResponse> {
  return apiRequest<FineReceiptResponse>("/fines", {
    method: "POST",
    body: payload,
  });
}

export function voidFineReceiptApi(
  fineReceiptId: number,
  payload: FineVoidPayload
): Promise<FineReceiptResponse> {
  return apiRequest<FineReceiptResponse>(`/fines/${fineReceiptId}/void`, {
    method: "POST",
    body: payload,
  });
}
