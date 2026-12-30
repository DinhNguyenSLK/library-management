"""Re-export all 21 Chapter 4 ORM models for Alembic metadata discovery."""

from app.models.admin import (
    DamageLevel,
    GroupPermission,
    SystemFunction,
    SystemParameter,
    UserAccount,
    UserGroup,
)
from app.models.books import (
    Author,
    BookCopy,
    BookEdition,
    BookReceiptDetail,
    BookReceiptSlip,
    BookTitle,
    BookTitleAuthor,
    Genre,
)
from app.models.circulation import (
    BorrowDetail,
    BorrowSlip,
    FineReceipt,
    LossDamageRecord,
    ReturnSlip,
)
from app.models.readers import CardRenewalSlip, Reader, ReaderType

__all__ = [
    "Author",
    "BookCopy",
    "BookEdition",
    "BookReceiptDetail",
    "BookReceiptSlip",
    "BookTitle",
    "BookTitleAuthor",
    "BorrowDetail",
    "BorrowSlip",
    "CardRenewalSlip",
    "DamageLevel",
    "FineReceipt",
    "Genre",
    "GroupPermission",
    "LossDamageRecord",
    "Reader",
    "ReaderType",
    "ReturnSlip",
    "SystemFunction",
    "SystemParameter",
    "UserAccount",
    "UserGroup",
]
