"""Circulation, Loss/Damage Records & Fine Collection endpoints (YC6–YC9, MH13–MH16)."""

from fastapi import APIRouter, Depends, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import require_permissions
from app.core.constants import FunctionId
from app.db.session import get_db
from app.schemas.auth import MessageResponse
from app.schemas.base import ReaderIdParam
from app.schemas.circulation import (
    BorrowContextResponse,
    BorrowCreateRequest,
    BorrowSlipDetailResponse,
    BorrowSlipListResponse,
    BorrowSlipResponse,
    BorrowUpdateRequest,
    FineContextResponse,
    FineCreateRequest,
    FineReceiptListResponse,
    FineReceiptResponse,
    FineVoidRequest,
    LossRecordResponse,
    ReturnContextResponse,
    ReturnCreateRequest,
    ReturnEditContextResponse,
    ReturnSlipListResponse,
    ReturnSlipResponse,
    ReturnUpdateRequest,
)
from app.services import circulation_service
from app.services.auth_service import CurrentUser

reader_context_router = APIRouter(prefix="/readers", tags=["Circulation"])
borrows_router = APIRouter(prefix="/borrows", tags=["Borrows"])
returns_router = APIRouter(prefix="/returns", tags=["Returns"])
loss_records_router = APIRouter(prefix="/loss-records", tags=["Loss Records"])
fines_router = APIRouter(prefix="/fines", tags=["Fines"])


# --- Reader Context Endpoints for MH13, MH14, MH16 ---


@reader_context_router.get("/{reader_id}/borrow-context", response_model=BorrowContextResponse)
async def get_borrow_context(
    reader_id: ReaderIdParam,
    _user: CurrentUser = Depends(require_permissions(FunctionId.BORROW_BOOKS)),
    db: AsyncSession = Depends(get_db),
) -> BorrowContextResponse:
    """Load reader card validity, open loans, and live "QĐ6" parameters (MH13, YC6)."""
    return await circulation_service.get_borrow_context(db, reader_id)


@reader_context_router.get("/{reader_id}/return-context", response_model=ReturnContextResponse)
async def get_return_context(
    reader_id: ReaderIdParam,
    _user: CurrentUser = Depends(require_permissions(FunctionId.RETURN_BOOKS)),
    db: AsyncSession = Depends(get_db),
) -> ReturnContextResponse:
    """Load reader debt, open loans with prices, and live "QĐ7"/"QĐ9" parameters (MH14, YC7)."""
    return await circulation_service.get_return_context(db, reader_id)


@reader_context_router.get("/{reader_id}/fine-context", response_model=FineContextResponse)
async def get_fine_context(
    reader_id: ReaderIdParam,
    _user: CurrentUser = Depends(require_permissions(FunctionId.COLLECT_FINES)),
    db: AsyncSession = Depends(get_db),
) -> FineContextResponse:
    """Load reader current debt and today's collection date (MH16, YC8)."""
    return await circulation_service.get_fine_context(db, reader_id)


# --- Borrow Slip (`/api/v1/borrows`, MH13, YC6) ---


@borrows_router.get("", response_model=BorrowSlipListResponse)
async def list_borrow_slips(
    _user: CurrentUser = Depends(require_permissions(FunctionId.BORROW_BOOKS)),
    db: AsyncSession = Depends(get_db),
) -> BorrowSlipListResponse:
    """List persisted borrow slips ordered newest first (MH13, YC6)."""
    return await circulation_service.list_borrow_slips(db)


@borrows_router.get("/{borrow_slip_id}", response_model=BorrowSlipDetailResponse)
async def get_borrow_slip(
    borrow_slip_id: int,
    _user: CurrentUser = Depends(require_permissions(FunctionId.BORROW_BOOKS)),
    db: AsyncSession = Depends(get_db),
) -> BorrowSlipDetailResponse:
    """Fetch complete BM6 borrow slip detail with per-copy return status (MH13, YC6)."""
    return await circulation_service.get_borrow_slip_detail(db, borrow_slip_id)


@borrows_router.post(
    "",
    response_model=BorrowSlipResponse,
    status_code=status.HTTP_201_CREATED,
)
async def create_borrow_slip(
    payload: BorrowCreateRequest,
    _user: CurrentUser = Depends(require_permissions(FunctionId.BORROW_BOOKS)),
    db: AsyncSession = Depends(get_db),
) -> BorrowSlipResponse:
    """Create a borrow slip enforcing "QĐ6" and deadlock-free concurrency (MH13, BM6)."""
    return await circulation_service.create_borrow_slip(db, payload)


@borrows_router.put("/{borrow_slip_id}", response_model=BorrowSlipDetailResponse)
async def update_borrow_slip(
    borrow_slip_id: int,
    payload: BorrowUpdateRequest,
    _user: CurrentUser = Depends(require_permissions(FunctionId.BORROW_BOOKS)),
    db: AsyncSession = Depends(get_db),
) -> BorrowSlipDetailResponse:
    """Update borrow slip date/copies when zero copies have been returned (MH13, YC6)."""
    return await circulation_service.update_borrow_slip(db, borrow_slip_id, payload)


@borrows_router.delete("/{borrow_slip_id}", response_model=MessageResponse)
async def delete_borrow_slip(
    borrow_slip_id: int,
    _user: CurrentUser = Depends(require_permissions(FunctionId.BORROW_BOOKS)),
    db: AsyncSession = Depends(get_db),
) -> MessageResponse:
    """Cancel a borrow slip with zero returned copies and restore copies to available (MH13)."""
    message = await circulation_service.delete_borrow_slip(db, borrow_slip_id)
    return MessageResponse(message=message)


# --- Return Slip (`/api/v1/returns`, MH14, YC7 + optional YC9) ---


@returns_router.get("", response_model=ReturnSlipListResponse)
async def list_return_slips(
    _user: CurrentUser = Depends(require_permissions(FunctionId.RETURN_BOOKS)),
    db: AsyncSession = Depends(get_db),
) -> ReturnSlipListResponse:
    """List persisted return slips ordered newest first (MH14, YC7)."""
    return await circulation_service.list_return_slips(db)


@returns_router.get("/{return_slip_id}/edit-context", response_model=ReturnEditContextResponse)
async def get_return_slip_edit_context(
    return_slip_id: int,
    _user: CurrentUser = Depends(require_permissions(FunctionId.RETURN_BOOKS)),
    db: AsyncSession = Depends(get_db),
) -> ReturnEditContextResponse:
    """Load editable return slip context (returned + open loans & lock status, MH14)."""
    return await circulation_service.get_return_slip_edit_context(db, return_slip_id)


@returns_router.get("/{return_slip_id}", response_model=ReturnSlipResponse)
async def get_return_slip(
    return_slip_id: int,
    _user: CurrentUser = Depends(require_permissions(FunctionId.RETURN_BOOKS)),
    db: AsyncSession = Depends(get_db),
) -> ReturnSlipResponse:
    """Fetch complete BM7 return slip detail with fines and BM9 links (MH14, YC7)."""
    return await circulation_service.get_return_slip_detail(db, return_slip_id)


@returns_router.post(
    "",
    response_model=ReturnSlipResponse,
    status_code=status.HTTP_201_CREATED,
)
async def create_return_slip(
    payload: ReturnCreateRequest,
    user: CurrentUser = Depends(require_permissions(FunctionId.RETURN_BOOKS)),
    db: AsyncSession = Depends(get_db),
) -> ReturnSlipResponse:
    """Create a return slip (BM7) and optional loss/damage records (BM9, requires YC9)."""
    has_loss_permission = FunctionId.HANDLE_LOST_DAMAGED.value in user.permission_set
    return await circulation_service.create_return_slip(
        db,
        payload,
        has_loss_permission=has_loss_permission,
    )


@returns_router.put("/{return_slip_id}", response_model=ReturnSlipResponse)
async def update_return_slip(
    return_slip_id: int,
    payload: ReturnUpdateRequest,
    user: CurrentUser = Depends(require_permissions(FunctionId.RETURN_BOOKS)),
    db: AsyncSession = Depends(get_db),
) -> ReturnSlipResponse:
    """Atomically edit a return slip when copies are un-reborrowed and debt covers fine (MH14)."""
    has_loss_permission = FunctionId.HANDLE_LOST_DAMAGED.value in user.permission_set
    return await circulation_service.update_return_slip(
        db,
        return_slip_id,
        payload,
        has_loss_permission=has_loss_permission,
    )


@returns_router.delete("/{return_slip_id}", response_model=MessageResponse)
async def delete_return_slip(
    return_slip_id: int,
    user: CurrentUser = Depends(require_permissions(FunctionId.RETURN_BOOKS)),
    db: AsyncSession = Depends(get_db),
) -> MessageResponse:
    """Undo/cancel a return slip, restoring copies to borrowed & reversing period fine (MH14)."""
    has_loss_permission = FunctionId.HANDLE_LOST_DAMAGED.value in user.permission_set
    message = await circulation_service.delete_return_slip(
        db,
        return_slip_id,
        has_loss_permission=has_loss_permission,
    )
    return MessageResponse(message=message)


# --- Lost / Damaged Book Record (`/api/v1/loss-records`, MH15, YC7 AND YC9) ---


@loss_records_router.get("/{record_id}", response_model=LossRecordResponse)
async def get_loss_record(
    record_id: int,
    _user: CurrentUser = Depends(
        require_permissions(FunctionId.RETURN_BOOKS, FunctionId.HANDLE_LOST_DAMAGED)
    ),
    db: AsyncSession = Depends(get_db),
) -> LossRecordResponse:
    """Fetch persisted historical BM9 snapshot from `PHIEUXULY` & `PHIEUTRA` (MH15)."""
    return await circulation_service.get_loss_record(db, record_id)


# --- Fine Collection Receipt (`/api/v1/fines`, MH16, YC8) ---


@fines_router.get("", response_model=FineReceiptListResponse)
async def list_fine_receipts(
    _user: CurrentUser = Depends(require_permissions(FunctionId.COLLECT_FINES)),
    db: AsyncSession = Depends(get_db),
) -> FineReceiptListResponse:
    """List persisted fine receipts ordered newest first (MH16, YC8)."""
    return await circulation_service.list_fine_receipts(db)


@fines_router.post(
    "",
    response_model=FineReceiptResponse,
    status_code=status.HTTP_201_CREATED,
)
async def create_fine_receipt(
    payload: FineCreateRequest,
    _user: CurrentUser = Depends(require_permissions(FunctionId.COLLECT_FINES)),
    db: AsyncSession = Depends(get_db),
) -> FineReceiptResponse:
    """Create a fine payment receipt with atomic conditional debt subtraction (MH16, BM8)."""
    return await circulation_service.create_fine_receipt(db, payload)


@fines_router.post("/{fine_receipt_id}/void", response_model=FineReceiptResponse)
async def void_fine_receipt(
    fine_receipt_id: int,
    payload: FineVoidRequest,
    user: CurrentUser = Depends(require_permissions(FunctionId.COLLECT_FINES)),
    db: AsyncSession = Depends(get_db),
) -> FineReceiptResponse:
    """Void a fine receipt with mandatory audit reason and restore reader debt (MH16, YC8)."""
    return await circulation_service.void_fine_receipt(
        db,
        fine_receipt_id,
        payload,
        actor_username=user.username,
    )
