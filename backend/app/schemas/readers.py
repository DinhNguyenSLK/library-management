"""Pydantic DTOs for Reader Management (`DOCGIA`, `PHIEUGIAHAN`, MH04–MH08, YC1–YC3)."""

from datetime import date
from typing import Literal

from pydantic import BaseModel, ConfigDict, model_validator

from app.schemas.base import NfcText, StrictIsoDate, StrictJsonBool, StrictJsonInt

CardStatusFilter = Literal["valid", "expired"]
DebtStatusFilter = Literal["has_debt", "no_debt"]
BorrowStatusFilter = Literal["borrowing", "overdue", "none"]


class ReaderSummaryResponse(BaseModel):
    """Single row matching Form BM3 returned by `GET /api/v1/readers` (MH04)."""

    id: int
    full_name: str
    reader_type_id: int
    reader_type_name: str
    birth_date: date
    email: str
    card_expiry_date: date
    total_debt: int
    active_borrow_count: int | None = None
    overdue_borrow_count: int | None = None


class ReaderListResponse(BaseModel):
    """List envelope for `GET /api/v1/readers` (MH04)."""

    items: list[ReaderSummaryResponse]
    total: int


class ReaderLookupItemResponse(BaseModel):
    """Autocomplete suggestion row returned by `GET /api/v1/readers/lookup` (MH08/13/14/16)."""

    id: int
    full_name: str
    birth_date: date
    email: str
    card_created_date: date
    card_expiry_date: date
    total_debt: int


class ReaderLookupListResponse(BaseModel):
    """List envelope for `GET /api/v1/readers/lookup`."""

    items: list[ReaderLookupItemResponse]


class ReaderResponse(BaseModel):
    """Full reader card representation returned after create/update (MH05/MH06, BM1)."""

    id: int
    full_name: str
    reader_type_id: int
    reader_type_name: str
    birth_date: date
    address: str
    email: str
    card_created_date: date
    card_expiry_date: date
    total_debt: int


class ReaderTransactionCounts(BaseModel):
    """Live referencing transaction counts across the 4 slip tables (`ON DELETE RESTRICT`)."""

    renewals: int
    borrows: int
    returns: int
    fines: int


class ReaderActiveLoanItemResponse(BaseModel):
    """Single unreturned physical copy currently held by a reader (MH04 detail dialog)."""

    borrow_slip_id: int
    copy_id: int
    title: str
    borrow_date: date
    due_date: date
    overdue_days: int


class ReaderLoanHistoryItemResponse(BaseModel):
    """Historical or active borrowed copy turn for a reader (MH04 object activity history)."""

    borrow_slip_id: int
    copy_id: int
    title: str
    borrow_date: date
    due_date: date
    return_slip_id: int | None = None
    return_date: date | None = None
    return_condition: str | None = None
    overdue_days: int = 0
    late_fine: int = 0
    compensation_amount: int = 0
    loss_record_id: int | None = None


class ReaderRenewalHistoryItemResponse(BaseModel):
    """Single card renewal history record for a reader (MH04 object activity history, YC2)."""

    renewal_slip_id: int
    renewal_date: date
    old_expiry_date: date
    new_expiry_date: date


class ReaderFineHistoryItemResponse(BaseModel):
    """Single fine payment receipt record for a reader (MH04 object activity history, YC8)."""

    fine_receipt_id: int
    collection_date: date
    debt_before: int
    amount_collected: int
    remaining_debt: int


class ReaderDetailResponse(ReaderResponse):
    """Detailed reader payload including `can_delete`, tx counts, and RBAC-gated activity."""

    can_delete: bool
    transaction_counts: ReaderTransactionCounts
    active_loans: list[ReaderActiveLoanItemResponse] | None = None
    loan_history: list[ReaderLoanHistoryItemResponse] | None = None
    renewal_history: list[ReaderRenewalHistoryItemResponse] | None = None
    fine_history: list[ReaderFineHistoryItemResponse] | None = None


class ReaderCreateRequest(BaseModel):
    """Request payload for `POST /api/v1/readers` (MH05, BM1, "QĐ1")."""

    full_name: NfcText
    reader_type_id: StrictJsonInt
    birth_date: StrictIsoDate
    address: NfcText
    email: NfcText
    card_created_date: StrictIsoDate


class ReaderDuplicateCheckRequest(BaseModel):
    """Request payload for `POST /api/v1/readers/check-duplicate` (MH05 pre-create warning)."""

    full_name: NfcText
    birth_date: StrictIsoDate
    email: NfcText


class ReaderDuplicateMatchResponse(BaseModel):
    """Existing reader matching a pending create request by email and/or name + birth date."""

    id: int
    full_name: str
    reader_type_name: str
    birth_date: date
    email: str
    card_expiry_date: date
    matched_email: bool
    matched_name_and_birth_date: bool


class ReaderDuplicateCheckResponse(BaseModel):
    """List envelope returned by `POST /api/v1/readers/check-duplicate`."""

    items: list[ReaderDuplicateMatchResponse]
    total: int


class ReaderUpdateRequest(BaseModel):
    """Request payload for `PUT /api/v1/readers/{reader_id}` (MH06, "QĐ1").

    `card_created_date` is optional and may only be changed when the reader has zero
    referencing transactions (`can_delete == true`), in which case `card_expiry_date` is
    recalculated via Formula (2.1) using the current `ThoiHanThe` setting.
    """

    model_config = ConfigDict(extra="forbid")

    full_name: NfcText
    reader_type_id: StrictJsonInt
    birth_date: StrictIsoDate
    address: NfcText
    email: NfcText
    card_created_date: StrictIsoDate | None = None

    @model_validator(mode="after")
    def _reject_explicit_null_card_created_date(self) -> "ReaderUpdateRequest":
        if "card_created_date" in self.model_fields_set and self.card_created_date is None:
            raise ValueError("card_created_date cannot be null")
        return self


class RenewalContextReader(BaseModel):
    """Reader metadata shown on MH08 and used for "QĐ2" verification."""

    id: int
    full_name: str
    birth_date: date
    card_created_date: date
    card_expiry_date: date


class RenewalPolicyParams(BaseModel):
    """Live `thamso` parameters governing reader card renewal ("QĐ1"/"QĐ2")."""

    min_age: int
    max_age: int
    card_validity_months: int


class RenewalContextResponse(BaseModel):
    """Context payload returned by `GET /api/v1/readers/{reader_id}/renewal-context` (MH08)."""

    reader: RenewalContextReader
    last_renewal_date: date | None
    params: RenewalPolicyParams


class RenewalCreateRequest(BaseModel):
    """Request payload for `POST /api/v1/readers/{reader_id}/renewals` (MH08, BM2)."""

    renewal_date: StrictIsoDate
    confirmed: StrictJsonBool = False
    expected_old_expiry_date: StrictIsoDate | None = None


class RenewalUpdateRequest(BaseModel):
    """Request payload for `PUT /api/v1/readers/renewals/{renewal_id}` (MH08, BM2)."""

    model_config = ConfigDict(extra="forbid")

    renewal_date: StrictIsoDate


class RenewalResponse(BaseModel):
    """Persisted card renewal slip matching Form BM2 returned by renewal endpoints."""

    id: int
    reader_id: int
    full_name: str
    renewal_date: date
    old_expiry_date: date
    new_expiry_date: date
    is_latest: bool = True
    can_edit: bool = True
    can_delete: bool = True
    max_borrow_date: date | None = None


class RenewalDetailResponse(RenewalResponse):
    """Full renewal slip context for guarded editing on MH08 (`GET /readers/renewals/{id}`)."""

    birth_date: date
    card_created_date: date
    card_expiry_date: date
    previous_renewal_date: date | None = None
    params: RenewalPolicyParams


class RenewalListResponse(BaseModel):
    """List envelope for `GET /api/v1/readers/renewals` (MH08 history)."""

    items: list[RenewalResponse]
