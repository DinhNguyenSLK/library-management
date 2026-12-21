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

export interface ReturnPolicyParams {
  daily_fine_rate: number;
  compensation_rate: number;
}

export interface ReturnContextResponse {
  reader: ReturnContextReader;
  active_loans: ReturnContextActiveLoan[];
  params: ReturnPolicyParams;
}

export interface ReturnItemPayload {
  copy_id: number;
  return_condition: ReturnCondition;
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

// --- MH15: Lost / Damaged Book Record (YC7 & YC9, BM9) ---

export interface LossRecordResponse {
  loss_record_id: number;
  copy_id: number;
  title: string;
  return_date: string;
  book_condition: LossBookCondition;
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

export interface FineReceiptResponse {
  fine_receipt_id: number;
  reader_id: number;
  full_name: string;
  collection_date: string;
  debt_before: number;
  amount_collected: number;
  remaining_debt: number;
}

// --- API Functions ---

export function getBorrowContextApi(readerId: number): Promise<BorrowContextResponse> {
  return apiRequest<BorrowContextResponse>(
    `/api/v1/readers/${readerId}/borrow-context`
  );
}

export function createBorrowSlipApi(
  payload: BorrowCreatePayload
): Promise<BorrowSlipResponse> {
  return apiRequest<BorrowSlipResponse>("/api/v1/borrows", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function getReturnContextApi(readerId: number): Promise<ReturnContextResponse> {
  return apiRequest<ReturnContextResponse>(
    `/api/v1/readers/${readerId}/return-context`
  );
}

export function createReturnSlipApi(
  payload: ReturnCreatePayload
): Promise<ReturnSlipResponse> {
  return apiRequest<ReturnSlipResponse>("/api/v1/returns", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function getLossRecordApi(recordId: number): Promise<LossRecordResponse> {
  return apiRequest<LossRecordResponse>(`/api/v1/loss-records/${recordId}`);
}

export function getFineContextApi(readerId: number): Promise<FineContextResponse> {
  return apiRequest<FineContextResponse>(`/api/v1/readers/${readerId}/fine-context`);
}

export function createFineReceiptApi(
  payload: FineCreatePayload
): Promise<FineReceiptResponse> {
  return apiRequest<FineReceiptResponse>("/api/v1/fines", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}
