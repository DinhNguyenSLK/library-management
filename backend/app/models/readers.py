"""Reader domain ORM models: `loaidocgia`, `docgia`, `phieugiahan` (Tables 4.2–4.4)."""

from datetime import date
from decimal import Decimal
from typing import TYPE_CHECKING

from sqlalchemy import (
    CheckConstraint,
    Date,
    ForeignKey,
    Identity,
    Index,
    Integer,
    Numeric,
    String,
    desc,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base

if TYPE_CHECKING:
    from app.models.circulation import BorrowSlip, FineReceipt, ReturnSlip


class ReaderType(Base):
    """Table 4.2: `LOAIDOCGIA` — Reader categories (e.g., `"X"`, `"Y"`)."""

    __tablename__ = "loaidocgia"
    __table_args__ = (Index("uq_loaidocgia_ten_lower", text("LOWER(tenloaidocgia)"), unique=True),)

    id: Mapped[int] = mapped_column(
        "maloaidocgia", Integer, Identity(always=False), primary_key=True
    )
    name: Mapped[str] = mapped_column("tenloaidocgia", String(50), nullable=False, unique=True)

    readers: Mapped[list["Reader"]] = relationship(back_populates="reader_type")


class Reader(Base):
    """Table 4.3: `DOCGIA` — Library readers, card validity, and debt balance."""

    __tablename__ = "docgia"
    __table_args__ = (
        CheckConstraint("tongno >= 0", name="tongno_nonneg"),
        Index("idx_docgia_hoten", "hoten"),
        Index("idx_docgia_maloai", "maloaidocgia"),
        Index("idx_docgia_ngayhethan", "ngayhethan"),
        Index("idx_docgia_tongno", "tongno"),
    )

    id: Mapped[int] = mapped_column("madocgia", Integer, Identity(always=False), primary_key=True)
    full_name: Mapped[str] = mapped_column("hoten", String(100), nullable=False)
    reader_type_id: Mapped[int] = mapped_column(
        "maloaidocgia",
        Integer,
        ForeignKey("loaidocgia.maloaidocgia", ondelete="RESTRICT"),
        nullable=False,
    )
    birth_date: Mapped[date] = mapped_column("ngaysinh", Date, nullable=False)
    address: Mapped[str] = mapped_column("diachi", String(200), nullable=False)
    email: Mapped[str] = mapped_column("email", String(100), nullable=False)
    card_created_date: Mapped[date] = mapped_column("ngaylapthe", Date, nullable=False)
    card_expiry_date: Mapped[date] = mapped_column("ngayhethan", Date, nullable=False)
    total_debt: Mapped[Decimal] = mapped_column(
        "tongno", Numeric(12, 0), nullable=False, server_default=text("0")
    )

    reader_type: Mapped[ReaderType] = relationship(back_populates="readers")
    renewal_slips: Mapped[list["CardRenewalSlip"]] = relationship(back_populates="reader")
    borrow_slips: Mapped[list["BorrowSlip"]] = relationship(back_populates="reader")
    return_slips: Mapped[list["ReturnSlip"]] = relationship(back_populates="reader")
    fine_receipts: Mapped[list["FineReceipt"]] = relationship(back_populates="reader")


class CardRenewalSlip(Base):
    """Table 4.4: `PHIEUGIAHAN` — Reader card renewal history slips (BM2)."""

    __tablename__ = "phieugiahan"
    __table_args__ = (Index("idx_phieugiahan_reader_date", "madocgia", desc("ngaygiahan")),)

    id: Mapped[int] = mapped_column(
        "maphieugiahan", Integer, Identity(always=False), primary_key=True
    )
    reader_id: Mapped[int] = mapped_column(
        "madocgia",
        Integer,
        ForeignKey("docgia.madocgia", ondelete="RESTRICT"),
        nullable=False,
    )
    renewal_date: Mapped[date] = mapped_column("ngaygiahan", Date, nullable=False)
    old_expiry_date: Mapped[date] = mapped_column("ngayhethancu", Date, nullable=False)
    new_expiry_date: Mapped[date] = mapped_column("ngayhethanmoi", Date, nullable=False)

    reader: Mapped[Reader] = relationship(back_populates="renewal_slips")
