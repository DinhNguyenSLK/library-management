"""Circulation, loss/damage, and fine ORM models (Tables 4.13–4.17)."""

from datetime import date, datetime
from decimal import Decimal
from typing import TYPE_CHECKING

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    Identity,
    Index,
    Integer,
    Numeric,
    String,
    UniqueConstraint,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.constants import LossBookCondition
from app.db.base import Base

if TYPE_CHECKING:
    from app.models.books import BookCopy
    from app.models.readers import Reader

_LOSS_CONDITION_SQL = ", ".join(f"'{item.value}'" for item in LossBookCondition)


class BorrowSlip(Base):
    """Table 4.13: `PHIEUMUON` — Book borrowing slip header (BM6)."""

    __tablename__ = "phieumuon"
    __table_args__ = (
        CheckConstraint("hantra >= ngaymuon", name="hantra_gte_ngaymuon"),
        Index("idx_phieumuon_madocgia", "madocgia"),
        Index("idx_phieumuon_ngaymuon", "ngaymuon"),
        Index("idx_phieumuon_hantra", "hantra"),
    )

    id: Mapped[int] = mapped_column(
        "maphieumuon", Integer, Identity(always=False), primary_key=True
    )
    reader_id: Mapped[int] = mapped_column(
        "madocgia",
        Integer,
        ForeignKey("docgia.madocgia", ondelete="RESTRICT"),
        nullable=False,
    )
    borrow_date: Mapped[date] = mapped_column("ngaymuon", Date, nullable=False)
    due_date: Mapped[date] = mapped_column("hantra", Date, nullable=False)

    reader: Mapped["Reader"] = relationship(back_populates="borrow_slips")
    details: Mapped[list["BorrowDetail"]] = relationship(back_populates="borrow_slip")


class ReturnSlip(Base):
    """Table 4.15: `PHIEUTRA` — Book return slip header (BM7)."""

    __tablename__ = "phieutra"
    __table_args__ = (
        CheckConstraint("mucphatapdung >= 0", name="mucphatapdung_nonneg"),
        CheckConstraint("tienphatkynay >= 0", name="tienphatkynay_nonneg"),
        CheckConstraint("tongnomoi >= tienphatkynay", name="tongnomoi_gte_tienphatkynay"),
        Index("idx_phieutra_madocgia", "madocgia"),
        Index("idx_phieutra_ngaytra", "ngaytra"),
    )

    id: Mapped[int] = mapped_column("maphieutra", Integer, Identity(always=False), primary_key=True)
    reader_id: Mapped[int] = mapped_column(
        "madocgia",
        Integer,
        ForeignKey("docgia.madocgia", ondelete="RESTRICT"),
        nullable=False,
    )
    return_date: Mapped[date] = mapped_column("ngaytra", Date, nullable=False)
    applied_fine_rate: Mapped[Decimal] = mapped_column(
        "mucphatapdung", Numeric(12, 0), nullable=False
    )
    period_fine_total: Mapped[Decimal] = mapped_column(
        "tienphatkynay", Numeric(12, 0), nullable=False, server_default=text("0")
    )
    new_total_debt: Mapped[Decimal] = mapped_column("tongnomoi", Numeric(12, 0), nullable=False)

    reader: Mapped["Reader"] = relationship(back_populates="return_slips")
    borrow_details: Mapped[list["BorrowDetail"]] = relationship(back_populates="return_slip")


class BorrowDetail(Base):
    """Table 4.14: `CTMUON` — Individual borrowed copy lines and late fines."""

    __tablename__ = "ctmuon"
    __table_args__ = (
        CheckConstraint("tienphat >= 0", name="tienphat_nonneg"),
        UniqueConstraint("maphieumuon", "macuonsach", name="uq_ctmuon_slip_copy"),
        Index(
            "uq_ctmuon_open_copy",
            "macuonsach",
            unique=True,
            postgresql_where=text("maphieutra IS NULL"),
        ),
        Index("idx_ctmuon_maphieutra", "maphieutra"),
        Index("idx_ctmuon_macuonsach", "macuonsach"),
    )

    id: Mapped[int] = mapped_column("mactmuon", Integer, Identity(always=False), primary_key=True)
    borrow_slip_id: Mapped[int] = mapped_column(
        "maphieumuon",
        Integer,
        ForeignKey("phieumuon.maphieumuon", ondelete="RESTRICT"),
        nullable=False,
    )
    copy_id: Mapped[int] = mapped_column(
        "macuonsach",
        Integer,
        ForeignKey("cuonsach.macuonsach", ondelete="RESTRICT"),
        nullable=False,
    )
    return_slip_id: Mapped[int | None] = mapped_column(
        "maphieutra",
        Integer,
        ForeignKey("phieutra.maphieutra", ondelete="RESTRICT"),
        nullable=True,
    )
    late_fine: Mapped[Decimal] = mapped_column(
        "tienphat", Numeric(12, 0), nullable=False, server_default=text("0")
    )

    borrow_slip: Mapped[BorrowSlip] = relationship(back_populates="details")
    copy: Mapped["BookCopy"] = relationship(back_populates="borrow_details")
    return_slip: Mapped[ReturnSlip | None] = relationship(back_populates="borrow_details")
    loss_record: Mapped["LossDamageRecord | None"] = relationship(
        back_populates="borrow_detail", uselist=False
    )


class FineReceipt(Base):
    """Table 4.16: `PHIEUTHU` — Reader fine payment receipts (BM8)."""

    __tablename__ = "phieuthu"
    __table_args__ = (
        CheckConstraint("tongnotruocthu > 0", name="tongnotruocthu_pos"),
        CheckConstraint(
            "sotienthu > 0 AND sotienthu <= tongnotruocthu",
            name="sotienthu_bounds",
        ),
        CheckConstraint(
            "conlai >= 0 AND conlai = tongnotruocthu - sotienthu",
            name="conlai_valid",
        ),
        Index("idx_phieuthu_madocgia", "madocgia"),
    )

    id: Mapped[int] = mapped_column("maphieuthu", Integer, Identity(always=False), primary_key=True)
    reader_id: Mapped[int] = mapped_column(
        "madocgia",
        Integer,
        ForeignKey("docgia.madocgia", ondelete="RESTRICT"),
        nullable=False,
    )
    collection_date: Mapped[date] = mapped_column("ngaythu", Date, nullable=False)
    debt_before: Mapped[Decimal] = mapped_column("tongnotruocthu", Numeric(12, 0), nullable=False)
    amount_collected: Mapped[Decimal] = mapped_column("sotienthu", Numeric(12, 0), nullable=False)
    remaining_debt: Mapped[Decimal] = mapped_column("conlai", Numeric(12, 0), nullable=False)
    is_voided: Mapped[bool] = mapped_column(
        "dahuy", Boolean, nullable=False, server_default=text("false")
    )
    void_reason: Mapped[str | None] = mapped_column("lydohuy", String(255), nullable=True)
    voided_by: Mapped[str | None] = mapped_column("nguoihuy", String(50), nullable=True)
    voided_at: Mapped[datetime | None] = mapped_column(
        "thoigianhuy", DateTime(timezone=True), nullable=True
    )

    reader: Mapped["Reader"] = relationship(back_populates="fine_receipts")


class LossDamageRecord(Base):
    """Table 4.17: `PHIEUXULY` — Lost/damaged book compensation records (BM9)."""

    __tablename__ = "phieuxuly"
    __table_args__ = (
        CheckConstraint(f"tinhtrangsach IN ({_LOSS_CONDITION_SQL})", name="tinhtrangsach_valid"),
        CheckConstraint("trigiaapdung > 0", name="trigiaapdung_pos"),
        CheckConstraint("tileboithuongapdung >= 0", name="tileboithuongapdung_nonneg"),
        CheckConstraint("tienboithuong >= 0", name="tienboithuong_nonneg"),
        CheckConstraint(
            "tilehuhongapdung IS NULL OR (tilehuhongapdung >= 1 AND tilehuhongapdung <= 100)",
            name="tilehuhongapdung_range",
        ),
    )

    id: Mapped[int] = mapped_column(
        "maphieuxuly", Integer, Identity(always=False), primary_key=True
    )
    borrow_detail_id: Mapped[int] = mapped_column(
        "mactmuon",
        Integer,
        ForeignKey("ctmuon.mactmuon", ondelete="RESTRICT"),
        nullable=False,
        unique=True,
    )
    book_condition: Mapped[str] = mapped_column("tinhtrangsach", String(20), nullable=False)
    applied_damage_rate: Mapped[int | None] = mapped_column(
        "tilehuhongapdung", Integer, nullable=True
    )
    applied_price: Mapped[Decimal] = mapped_column("trigiaapdung", Numeric(12, 0), nullable=False)
    applied_comp_rate: Mapped[Decimal] = mapped_column(
        "tileboithuongapdung", Numeric(5, 2), nullable=False
    )
    compensation_amount: Mapped[Decimal] = mapped_column(
        "tienboithuong", Numeric(12, 0), nullable=False, server_default=text("0")
    )

    borrow_detail: Mapped[BorrowDetail] = relationship(back_populates="loss_record")
