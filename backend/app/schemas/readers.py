"""Pydantic DTOs for Reader Management (`DOCGIA`, `PHIEUGIAHAN`, MH04–MH08, YC1–YC3)."""

from datetime import date
from typing import Literal

from pydantic import BaseModel, ConfigDict

from app.schemas.base import NfcText, StrictIsoDate, StrictJsonBool, StrictJsonInt

CardStatusFilter = Literal["valid", "expired"]
DebtStatusFilter = Literal["has_debt", "no_debt"]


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


class ReaderDetailResponse(ReaderResponse):
    """Detailed reader payload including `can_delete`, tx counts, and optional active loans."""

    can_delete: bool
    transaction_counts: ReaderTransactionCounts
    active_loans: list[ReaderActiveLoanItemResponse] | None = None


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
    """Request payload for `PUT /api/v1/readers/{reader_id}` (MH06, "QĐ1")."""

    model_config = ConfigDict(extra="forbid")

    full_name: NfcText
    reader_type_id: StrictJsonInt
    birth_date: StrictIsoDate
    address: NfcText
    email: NfcText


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


class RenewalResponse(BaseModel):
    """Persisted card renewal slip matching Form BM2 returned by `POST /readers/{id}/renewals`."""

    id: int
    reader_id: int
    full_name: str
    renewal_date: date
    old_expiry_date: date
    new_expiry_date: date


class RenewalListResponse(BaseModel):
    """List envelope for `GET /api/v1/readers/renewals` (MH08 history)."""

    items: list[RenewalResponse]
