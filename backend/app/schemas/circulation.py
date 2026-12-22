"""Pydantic schemas for Circulation, Loss/Damage Records, and Fines (YC6–YC9, MH13–MH16)."""

from datetime import date

from pydantic import BaseModel

from app.schemas.base import NfcText, StrictIsoDate, StrictJsonInt

# --- MH13: Create Borrow Slip (BM6, "QĐ6", Formula 2.4) ---


class BorrowContextReader(BaseModel):
    """Reader metadata displayed on MH13."""

    id: int
    full_name: str
    card_created_date: date
    card_expiry_date: date


class BorrowContextActiveLoan(BaseModel):
    """Currently unreturned loan of a reader (`CTMUON.MaPhieuTra IS NULL`)."""

    borrow_detail_id: int
    copy_id: int
    title: str
    borrow_date: date
    due_date: date


class BorrowPolicyParams(BaseModel):
    """Live "QĐ6" parameters loaded from `THAMSO`."""

    max_borrow_books: int
    max_borrow_days: int


class BorrowContextResponse(BaseModel):
    """Response for `GET /api/v1/readers/{reader_id}/borrow-context` (MH13)."""

    reader: BorrowContextReader
    active_loans: list[BorrowContextActiveLoan]
    params: BorrowPolicyParams


class BorrowCreateRequest(BaseModel):
    """Request payload for `POST /api/v1/borrows` (MH13, BM6)."""

    reader_id: StrictJsonInt
    borrow_date: StrictIsoDate
    copy_ids: list[StrictJsonInt]


class BorrowSlipItemResponse(BaseModel):
    """Single borrowed physical copy line on BM6."""

    copy_id: int
    title: str
    genre_name: str
    authors: list[str]


class BorrowSlipResponse(BaseModel):
    """Response payload for `POST /api/v1/borrows` (`201 Created`)."""

    borrow_slip_id: int
    reader_id: int
    full_name: str
    borrow_date: date
    due_date: date
    items: list[BorrowSlipItemResponse]


# --- MH14: Create Return Slip (BM7, "QĐ7", "QĐ9", Formulas 2.5–2.9 & 2.11) ---


class ReturnContextReader(BaseModel):
    """Reader debt summary displayed on MH14."""

    id: int
    full_name: str
    total_debt: int


class ReturnContextActiveLoan(BaseModel):
    """Open loan item eligible for return on MH14, including `SACH.TriGia`."""

    borrow_detail_id: int
    copy_id: int
    title: str
    borrow_date: date
    due_date: date
    price: int


class ReturnPolicyParams(BaseModel):
    """Live "QĐ7" & "QĐ9" parameters loaded from `THAMSO`."""

    daily_fine_rate: int
    compensation_rate: float


class ReturnContextResponse(BaseModel):
    """Response for `GET /api/v1/readers/{reader_id}/return-context` (MH14)."""

    reader: ReturnContextReader
    active_loans: list[ReturnContextActiveLoan]
    params: ReturnPolicyParams


class ReturnItemRequest(BaseModel):
    """Single returned copy line in `POST /api/v1/returns`."""

    copy_id: StrictJsonInt
    return_condition: NfcText


class ReturnCreateRequest(BaseModel):
    """Request payload for `POST /api/v1/returns` (MH14, BM7 & BM9)."""

    reader_id: StrictJsonInt
    return_date: StrictIsoDate
    items: list[ReturnItemRequest]


class ReturnSlipItemResponse(BaseModel):
    """Persisted return line detail with late fine, compensation, and optional `MaPhieuXuLy`."""

    borrow_detail_id: int
    copy_id: int
    title: str
    borrow_date: date
    due_date: date
    borrow_days: int
    late_days: int
    return_condition: str
    late_fine: int
    compensation_amount: int
    loss_record_id: int | None


class ReturnSlipResponse(BaseModel):
    """Response payload for `POST /api/v1/returns` (`201 Created`)."""

    return_slip_id: int
    reader_id: int
    full_name: str
    return_date: date
    applied_fine_rate: int
    period_fine_total: int
    new_total_debt: int
    items: list[ReturnSlipItemResponse]


# --- MH15: Lost / Damaged Book Record (BM9, "QĐ9", Formula 2.11) ---


class LossRecordResponse(BaseModel):
    """Response for `GET /api/v1/loss-records/{record_id}` — `MaPhieuXuLy` + all 9 BM9 fields."""

    loss_record_id: int
    copy_id: int
    title: str
    return_date: date
    book_condition: str
    reader_full_name: str
    applied_price: int
    applied_comp_rate: float
    compensation_amount: int
    new_total_debt: int


# --- MH16: Create Fine Receipt (BM8, "QĐ8", Formula 2.10) ---


class FineContextResponse(BaseModel):
    """Response for `GET /api/v1/readers/{reader_id}/fine-context` (MH16)."""

    reader_id: int
    full_name: str
    total_debt: int
    collection_date: date


class FineCreateRequest(BaseModel):
    """Request payload for `POST /api/v1/fines` (MH16, BM8)."""

    reader_id: StrictJsonInt
    amount_collected: StrictJsonInt


class FineReceiptResponse(BaseModel):
    """Response payload for `POST /api/v1/fines` (`201 Created`)."""

    fine_receipt_id: int
    reader_id: int
    full_name: str
    collection_date: date
    debt_before: int
    amount_collected: int
    remaining_debt: int
