"""Pydantic schemas for Circulation, Loss/Damage Records, and Fines (YC6–YC9, MH13–MH16)."""

from datetime import date, datetime

from pydantic import BaseModel, ConfigDict

from app.schemas.base import NfcCollapsibleText, NfcText, StrictIsoDate, StrictJsonInt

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


class BorrowUpdateRequest(BaseModel):
    """Request payload for `PUT /api/v1/borrows/{borrow_slip_id}` (MH13, BM6)."""

    model_config = ConfigDict(extra="forbid")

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


class BorrowSlipSummaryResponse(BaseModel):
    """Single borrow slip history row returned by `GET /api/v1/borrows` (MH13)."""

    borrow_slip_id: int
    reader_id: int
    full_name: str
    borrow_date: date
    due_date: date
    total_books: int
    returned_books: int


class BorrowSlipListResponse(BaseModel):
    """List envelope for `GET /api/v1/borrows` (MH13)."""

    items: list[BorrowSlipSummaryResponse]


class BorrowSlipDetailItemResponse(BorrowSlipItemResponse):
    """Borrowed copy line with live return state for `GET /api/v1/borrows/{id}` (MH13)."""

    is_returned: bool
    return_slip_id: int | None
    return_date: date | None


class BorrowSlipDetailResponse(BaseModel):
    """Full borrow slip detail returned by `GET /api/v1/borrows/{id}` (MH13, BM6)."""

    borrow_slip_id: int
    reader_id: int
    full_name: str
    borrow_date: date
    due_date: date
    items: list[BorrowSlipDetailItemResponse]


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


class ReturnDamageLevelOption(BaseModel):
    """Single configurable damage tier available when returning a damaged copy on MH14."""

    id: int
    damage_rate: int
    compensation_rate: float
    retires_book: bool = True
    description: str


class ReturnPolicyParams(BaseModel):
    """Live "QĐ7" & "QĐ9" parameters, policy toggles, and damage tiers loaded from DB."""

    daily_fine_rate: int
    compensation_rate: float
    apply_late_fine: bool = True
    apply_compensation: bool = True
    damage_levels: list[ReturnDamageLevelOption] = []


class ReturnContextResponse(BaseModel):
    """Response for `GET /api/v1/readers/{reader_id}/return-context` (MH14)."""

    reader: ReturnContextReader
    active_loans: list[ReturnContextActiveLoan]
    params: ReturnPolicyParams


class ReturnItemRequest(BaseModel):
    """Single returned copy line in `POST /api/v1/returns`."""

    copy_id: StrictJsonInt
    return_condition: NfcText
    damage_rate: StrictJsonInt | None = None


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
    applied_damage_rate: int | None = None
    applied_comp_rate: float | None = None
    late_fine: int
    compensation_amount: int
    loss_record_id: int | None


class ReturnSlipResponse(BaseModel):
    """Response payload for `POST/GET /api/v1/returns` (MH14, BM7)."""

    return_slip_id: int
    reader_id: int
    full_name: str
    return_date: date
    applied_fine_rate: int
    period_fine_total: int
    new_total_debt: int
    items: list[ReturnSlipItemResponse]


class ReturnUpdateRequest(BaseModel):
    """Request payload for `PUT /api/v1/returns/{return_slip_id}` (MH14, YC7 & YC9)."""

    model_config = ConfigDict(extra="forbid")

    return_date: StrictIsoDate
    items: list[ReturnItemRequest]


class ReturnEditLoanOption(BaseModel):
    """Selectable loan row inside the MH14 Edit Return Slip modal."""

    borrow_detail_id: int
    copy_id: int
    title: str
    borrow_date: date
    due_date: date
    price: int
    initially_selected: bool
    return_condition: str
    applied_damage_rate: int | None = None


class ReturnEditContextResponse(BaseModel):
    """Edit context for `GET /api/v1/returns/{return_slip_id}/edit-context` (MH14)."""

    return_slip_id: int
    reader_id: int
    full_name: str
    return_date: date
    period_fine_total: int
    reader_current_debt: int
    base_debt_without_slip: int
    can_modify: bool
    lock_reason: str | None = None
    items: list[ReturnEditLoanOption]
    params: ReturnPolicyParams


class ReturnSlipSummaryResponse(BaseModel):
    """Single return slip history row returned by `GET /api/v1/returns` (MH14)."""

    return_slip_id: int
    reader_id: int
    full_name: str
    return_date: date
    total_books: int
    loss_damage_count: int
    period_fine_total: int
    new_total_debt: int
    can_modify: bool = True
    lock_reason: str | None = None


class ReturnSlipListResponse(BaseModel):
    """List envelope for `GET /api/v1/returns` (MH14)."""

    items: list[ReturnSlipSummaryResponse]


# --- MH15: Lost / Damaged Book Record (BM9, "QĐ9", Formula 2.11) ---


class LossRecordResponse(BaseModel):
    """Response for `GET /api/v1/loss-records/{record_id}` — `MaPhieuXuLy` + all 9 BM9 fields."""

    loss_record_id: int
    copy_id: int
    title: str
    return_date: date
    book_condition: str
    applied_damage_rate: int | None = None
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


class FineVoidRequest(BaseModel):
    """Request payload for `POST /api/v1/fines/{fine_receipt_id}/void` (MH16, YC8)."""

    model_config = ConfigDict(extra="forbid")

    reason: NfcCollapsibleText


class FineReceiptResponse(BaseModel):
    """Response payload for `POST/GET /api/v1/fines` (MH16, BM8)."""

    fine_receipt_id: int
    reader_id: int
    full_name: str
    collection_date: date
    debt_before: int
    amount_collected: int
    remaining_debt: int
    is_voided: bool = False
    void_reason: str | None = None
    voided_by: str | None = None
    voided_at: datetime | None = None


class FineReceiptListResponse(BaseModel):
    """List envelope for `GET /api/v1/fines` (MH16)."""

    items: list[FineReceiptResponse]
