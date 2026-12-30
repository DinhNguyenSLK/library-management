"""Reader Management endpoints (`/api/v1/readers`, MH04–MH08, YC1–YC3)."""

from fastapi import APIRouter, Depends, Query, status
from fastapi.responses import Response
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import require_any_permission, require_permissions
from app.core.constants import MAX_PG_INT32, FunctionId
from app.core.timezone import get_today
from app.db.session import get_db
from app.models import ReaderType
from app.schemas.auth import MessageResponse
from app.schemas.base import ReaderIdParam
from app.schemas.readers import (
    BorrowStatusFilter,
    CardStatusFilter,
    DebtStatusFilter,
    ReaderCreateRequest,
    ReaderDetailResponse,
    ReaderDuplicateCheckRequest,
    ReaderDuplicateCheckResponse,
    ReaderListResponse,
    ReaderLookupListResponse,
    ReaderResponse,
    ReaderUpdateRequest,
    RenewalContextResponse,
    RenewalCreateRequest,
    RenewalDetailResponse,
    RenewalListResponse,
    RenewalResponse,
    RenewalUpdateRequest,
)
from app.services import readers_service, reports_service
from app.services.auth_service import CurrentUser

router = APIRouter(prefix="/readers", tags=["Readers"])


@router.get("", response_model=ReaderListResponse)
async def list_readers(
    reader_id: ReaderIdParam | None = Query(default=None, ge=1, le=MAX_PG_INT32),
    full_name: str | None = Query(default=None, max_length=100),
    reader_type_id: int | None = Query(default=None, ge=1, le=MAX_PG_INT32),
    card_status: CardStatusFilter | None = Query(default=None),
    debt_status: DebtStatusFilter | None = Query(default=None),
    borrow_status: BorrowStatusFilter | None = Query(default=None),
    user: CurrentUser = Depends(require_permissions(FunctionId.MANAGE_READERS)),
    db: AsyncSession = Depends(get_db),
) -> ReaderListResponse:
    """Search readers with AND filters for MH04 / Form BM3 (YC3) + RBAC-gated borrow counts."""
    include_borrow_counts = bool(
        readers_service.READER_ACTIVE_LOANS_PERMISSION_IDS.intersection(user.permission_set)
    )
    return await readers_service.search_readers(
        db,
        reader_id=reader_id,
        full_name=full_name,
        reader_type_id=reader_type_id,
        card_status=card_status,
        debt_status=debt_status,
        borrow_status=borrow_status,
        include_borrow_counts=include_borrow_counts,
    )


@router.get("/export")
async def export_readers_bm3(
    reader_id: ReaderIdParam | None = Query(default=None, ge=1, le=MAX_PG_INT32),
    full_name: str | None = Query(default=None, max_length=100),
    reader_type_id: int | None = Query(default=None, ge=1, le=MAX_PG_INT32),
    card_status: CardStatusFilter | None = Query(default=None),
    debt_status: DebtStatusFilter | None = Query(default=None),
    borrow_status: BorrowStatusFilter | None = Query(default=None),
    user: CurrentUser = Depends(require_permissions(FunctionId.MANAGE_READERS)),
    db: AsyncSession = Depends(get_db),
) -> Response:
    """Export filtered reader list (Form BM3) as UTF-8 `.xlsx` (MH04, YC3)."""
    include_borrow_counts = bool(
        readers_service.READER_ACTIVE_LOANS_PERMISSION_IDS.intersection(user.permission_set)
    )
    report = await readers_service.search_readers(
        db,
        reader_id=reader_id,
        full_name=full_name,
        reader_type_id=reader_type_id,
        card_status=card_status,
        debt_status=debt_status,
        borrow_status=borrow_status,
        include_borrow_counts=include_borrow_counts,
    )
    criteria: list[str] = []
    if reader_id is not None:
        criteria.append(f"Mã #{reader_id}")
    if full_name and full_name.strip():
        criteria.append(f"Từ khóa: '{full_name.strip()}'")
    if reader_type_id is not None:
        rt = await db.get(ReaderType, reader_type_id)
        criteria.append(f"Loại: {rt.name if rt else reader_type_id}")
    if card_status == "valid":
        criteria.append("Thẻ còn hạn")
    elif card_status == "expired":
        criteria.append("Thẻ hết hạn")
    if debt_status == "has_debt":
        criteria.append("Có nợ")
    elif debt_status == "no_debt":
        criteria.append("Không nợ")
    if include_borrow_counts:
        if borrow_status == "borrowing":
            criteria.append("Đang mượn sách")
        elif borrow_status == "overdue":
            criteria.append("Có sách quá hạn")
        elif borrow_status == "none":
            criteria.append("Không mượn sách")
    filter_summary = (
        "Điều kiện lọc: " + ", ".join(criteria) if criteria else "Điều kiện lọc: Tất cả"
    )
    xlsx_bytes, filename = reports_service.build_readers_bm3_xlsx(
        report,
        export_date=get_today(),
        filter_summary=filter_summary,
    )
    return reports_service.build_xlsx_download_response(xlsx_bytes, filename)


@router.get("/lookup", response_model=ReaderLookupListResponse)
async def lookup_readers(
    q: str = Query(default="", max_length=100),
    _user: CurrentUser = Depends(
        require_any_permission(
            FunctionId.RENEW_READER,
            FunctionId.MANAGE_READERS,
            FunctionId.BORROW_BOOKS,
            FunctionId.RETURN_BOOKS,
            FunctionId.COLLECT_FINES,
        )
    ),
    db: AsyncSession = Depends(get_db),
) -> ReaderLookupListResponse:
    """Lookup readers by exact `MaDocGia` or substring `HoTen` (MH08/13/14/16)."""
    return await readers_service.lookup_readers(db, q=q)


@router.get("/renewals", response_model=RenewalListResponse)
async def list_renewals(
    _user: CurrentUser = Depends(require_permissions(FunctionId.RENEW_READER)),
    db: AsyncSession = Depends(get_db),
) -> RenewalListResponse:
    """List persisted card renewal slips ordered newest first (MH08, YC2)."""
    return await readers_service.list_renewals(db)


@router.get("/renewals/{renewal_id}", response_model=RenewalDetailResponse)
async def get_renewal_detail(
    renewal_id: int,
    _user: CurrentUser = Depends(require_permissions(FunctionId.RENEW_READER)),
    db: AsyncSession = Depends(get_db),
) -> RenewalDetailResponse:
    """Fetch complete card renewal slip detail with edit/delete guards (MH08, YC2)."""
    return await readers_service.get_renewal_detail(db, renewal_id)


@router.put("/renewals/{renewal_id}", response_model=RenewalResponse)
async def update_renewal_slip(
    renewal_id: int,
    payload: RenewalUpdateRequest,
    _user: CurrentUser = Depends(require_permissions(FunctionId.RENEW_READER)),
    db: AsyncSession = Depends(get_db),
) -> RenewalResponse:
    """Update the latest card renewal slip's date obeying QĐ2, QĐ6, and QĐ11 (MH08, YC2)."""
    return await readers_service.update_renewal_slip(db, renewal_id, payload)


@router.delete("/renewals/{renewal_id}", response_model=MessageResponse)
async def delete_renewal_slip(
    renewal_id: int,
    _user: CurrentUser = Depends(require_permissions(FunctionId.RENEW_READER)),
    db: AsyncSession = Depends(get_db),
) -> MessageResponse:
    """Cancel the latest card renewal slip and restore `DOCGIA.NgayHetHan` (MH08, YC2)."""
    message = await readers_service.delete_renewal_slip(db, renewal_id)
    return MessageResponse(message=message)


@router.post("/check-duplicate", response_model=ReaderDuplicateCheckResponse)
async def check_duplicate_readers(
    payload: ReaderDuplicateCheckRequest,
    _user: CurrentUser = Depends(require_permissions(FunctionId.CREATE_READER)),
    db: AsyncSession = Depends(get_db),
) -> ReaderDuplicateCheckResponse:
    """Check existing readers matching email or full name + birth date before creation (MH05)."""
    return await readers_service.check_duplicate_readers(db, payload)


@router.post(
    "",
    response_model=ReaderResponse,
    status_code=status.HTTP_201_CREATED,
)
async def create_reader(
    payload: ReaderCreateRequest,
    _user: CurrentUser = Depends(require_permissions(FunctionId.CREATE_READER)),
    db: AsyncSession = Depends(get_db),
) -> ReaderResponse:
    """Create a new reader card obeying "QĐ1" and Formula (2.1) (MH05, YC1)."""
    return await readers_service.create_reader(db, payload)


@router.get("/{reader_id}", response_model=ReaderDetailResponse)
async def get_reader(
    reader_id: ReaderIdParam,
    user: CurrentUser = Depends(require_permissions(FunctionId.MANAGE_READERS)),
    db: AsyncSession = Depends(get_db),
) -> ReaderDetailResponse:
    """Fetch reader details alongside live `can_delete`, tx counts, and RBAC-gated activity."""
    include_active_loans = bool(
        readers_service.READER_ACTIVE_LOANS_PERMISSION_IDS.intersection(user.permission_set)
    )
    include_renewal_history = int(FunctionId.RENEW_READER) in user.permission_set
    include_fine_history = int(FunctionId.COLLECT_FINES) in user.permission_set
    return await readers_service.get_reader_detail(
        db,
        reader_id,
        include_active_loans=include_active_loans,
        include_renewal_history=include_renewal_history,
        include_fine_history=include_fine_history,
    )


@router.put("/{reader_id}", response_model=ReaderResponse)
async def update_reader(
    reader_id: ReaderIdParam,
    payload: ReaderUpdateRequest,
    _user: CurrentUser = Depends(require_permissions(FunctionId.MANAGE_READERS)),
    db: AsyncSession = Depends(get_db),
) -> ReaderResponse:
    """Update reader info obeying "QĐ1" (allows `card_created_date` edit only if `can_delete`)."""
    return await readers_service.update_reader(db, reader_id, payload)


@router.delete("/{reader_id}", response_model=MessageResponse)
async def delete_reader(
    reader_id: ReaderIdParam,
    _user: CurrentUser = Depends(require_permissions(FunctionId.MANAGE_READERS)),
    db: AsyncSession = Depends(get_db),
) -> MessageResponse:
    """Hard-delete a reader without transaction history (`ON DELETE RESTRICT`, MH07, YC3)."""
    message = await readers_service.delete_reader(db, reader_id)
    return MessageResponse(message=message)


@router.get("/{reader_id}/renewal-context", response_model=RenewalContextResponse)
async def get_renewal_context(
    reader_id: ReaderIdParam,
    _user: CurrentUser = Depends(require_permissions(FunctionId.RENEW_READER)),
    db: AsyncSession = Depends(get_db),
) -> RenewalContextResponse:
    """Load reader renewal metadata, last renewal date, and live "QĐ1"/"QĐ2" params (MH08, YC2)."""
    return await readers_service.get_renewal_context(db, reader_id)


@router.post(
    "/{reader_id}/renewals",
    response_model=RenewalResponse,
    status_code=status.HTTP_201_CREATED,
)
async def renew_reader_card(
    reader_id: ReaderIdParam,
    payload: RenewalCreateRequest,
    _user: CurrentUser = Depends(require_permissions(FunctionId.RENEW_READER)),
    db: AsyncSession = Depends(get_db),
) -> RenewalResponse:
    """Renew reader card with `DOCGIA FOR UPDATE` lock and early-renewal 409 check (MH08, YC2)."""
    return await readers_service.renew_reader_card(db, reader_id, payload)
