"""Book & intake domain ORM models (Tables 4.5–4.12)."""

from datetime import date
from decimal import Decimal
from typing import TYPE_CHECKING

from sqlalchemy import (
    CheckConstraint,
    Date,
    ForeignKey,
    ForeignKeyConstraint,
    Identity,
    Index,
    Integer,
    Numeric,
    String,
    UniqueConstraint,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.constants import BookCopyStatus
from app.db.base import Base

if TYPE_CHECKING:
    from app.models.circulation import BorrowDetail

_BOOK_COPY_STATUS_SQL = ", ".join(f"'{item.value}'" for item in BookCopyStatus)


class Genre(Base):
    """Table 4.5: `THELOAI` — Book genre master catalog."""

    __tablename__ = "theloai"
    __table_args__ = (Index("uq_theloai_ten_lower", text("LOWER(tentheloai)"), unique=True),)

    id: Mapped[int] = mapped_column("matheloai", Integer, Identity(always=False), primary_key=True)
    name: Mapped[str] = mapped_column("tentheloai", String(50), nullable=False, unique=True)

    book_titles: Mapped[list["BookTitle"]] = relationship(back_populates="genre")


class Author(Base):
    """Table 4.6: `TACGIA` — Author master catalog."""

    __tablename__ = "tacgia"
    __table_args__ = (Index("uq_tacgia_ten_lower", text("LOWER(tentacgia)"), unique=True),)

    id: Mapped[int] = mapped_column("matacgia", Integer, Identity(always=False), primary_key=True)
    name: Mapped[str] = mapped_column("tentacgia", String(100), nullable=False, unique=True)

    title_links: Mapped[list["BookTitleAuthor"]] = relationship(back_populates="author")


class BookTitle(Base):
    """Table 4.7: `DAUSACH` — Logical book title record."""

    __tablename__ = "dausach"
    __table_args__ = (
        Index("idx_dausach_tendausach", "tendausach"),
        Index("idx_dausach_matheloai", "matheloai"),
    )

    id: Mapped[int] = mapped_column("madausach", Integer, Identity(always=False), primary_key=True)
    title: Mapped[str] = mapped_column("tendausach", String(200), nullable=False)
    genre_id: Mapped[int] = mapped_column(
        "matheloai",
        Integer,
        ForeignKey("theloai.matheloai", ondelete="RESTRICT"),
        nullable=False,
    )

    genre: Mapped[Genre] = relationship(back_populates="book_titles")
    author_links: Mapped[list["BookTitleAuthor"]] = relationship(back_populates="book_title")
    editions: Mapped[list["BookEdition"]] = relationship(back_populates="book_title")


class BookTitleAuthor(Base):
    """Table 4.8: `CTTACGIA` — Many-to-many join between `dausach` and `tacgia`."""

    __tablename__ = "cttacgia"
    __table_args__ = (Index("idx_cttacgia_matacgia", "matacgia"),)

    book_title_id: Mapped[int] = mapped_column(
        "madausach",
        Integer,
        ForeignKey("dausach.madausach", ondelete="RESTRICT"),
        primary_key=True,
    )
    author_id: Mapped[int] = mapped_column(
        "matacgia",
        Integer,
        ForeignKey("tacgia.matacgia", ondelete="RESTRICT"),
        primary_key=True,
    )

    book_title: Mapped[BookTitle] = relationship(back_populates="author_links")
    author: Mapped[Author] = relationship(back_populates="title_links")


class BookReceiptSlip(Base):
    """Table 4.9: `PHIEUNHAP` — Book intake receipt header (BM4)."""

    __tablename__ = "phieunhap"

    id: Mapped[int] = mapped_column(
        "maphieunhap", Integer, Identity(always=False), primary_key=True
    )
    receipt_date: Mapped[date] = mapped_column("ngaynhap", Date, nullable=False)

    details: Mapped[list["BookReceiptDetail"]] = relationship(back_populates="receipt")


class BookEdition(Base):
    """Table 4.10: `SACH` — Specific published edition with immutable cover price."""

    __tablename__ = "sach"
    __table_args__ = (
        CheckConstraint("namxuatban > 0", name="namxuatban_pos"),
        CheckConstraint("trigia > 0", name="trigia_pos"),
        UniqueConstraint(
            "madausach",
            "nhaxuatban",
            "namxuatban",
            "trigia",
            name="uq_sach_edition",
        ),
        Index(
            "uq_sach_edition_lower",
            "madausach",
            text("LOWER(nhaxuatban)"),
            "namxuatban",
            "trigia",
            unique=True,
        ),
    )

    id: Mapped[int] = mapped_column("masach", Integer, Identity(always=False), primary_key=True)
    book_title_id: Mapped[int] = mapped_column(
        "madausach",
        Integer,
        ForeignKey("dausach.madausach", ondelete="RESTRICT"),
        nullable=False,
    )
    publisher: Mapped[str] = mapped_column("nhaxuatban", String(100), nullable=False)
    publish_year: Mapped[int] = mapped_column("namxuatban", Integer, nullable=False)
    price: Mapped[Decimal] = mapped_column("trigia", Numeric(12, 0), nullable=False)

    book_title: Mapped[BookTitle] = relationship(back_populates="editions")
    receipt_details: Mapped[list["BookReceiptDetail"]] = relationship(back_populates="edition")


class BookReceiptDetail(Base):
    """Table 4.11: `CTPHIEUNHAP` — Edition quantities per intake batch."""

    __tablename__ = "ctphieunhap"
    __table_args__ = (CheckConstraint("soluongnhap > 0", name="soluongnhap_pos"),)

    receipt_id: Mapped[int] = mapped_column(
        "maphieunhap",
        Integer,
        ForeignKey("phieunhap.maphieunhap", ondelete="RESTRICT"),
        primary_key=True,
    )
    edition_id: Mapped[int] = mapped_column(
        "masach",
        Integer,
        ForeignKey("sach.masach", ondelete="RESTRICT"),
        primary_key=True,
    )
    quantity: Mapped[int] = mapped_column("soluongnhap", Integer, nullable=False)

    receipt: Mapped[BookReceiptSlip] = relationship(back_populates="details")
    edition: Mapped[BookEdition] = relationship(back_populates="receipt_details")
    copies: Mapped[list["BookCopy"]] = relationship(back_populates="receipt_detail")


class BookCopy(Base):
    """Table 4.12: `CUONSACH` — Individual physical book copies on the shelf."""

    __tablename__ = "cuonsach"
    __table_args__ = (
        ForeignKeyConstraint(
            ["maphieunhap", "masach"],
            ["ctphieunhap.maphieunhap", "ctphieunhap.masach"],
            ondelete="RESTRICT",
            name="fk_cuonsach_ctphieunhap",
        ),
        CheckConstraint(f"tinhtrang IN ({_BOOK_COPY_STATUS_SQL})", name="tinhtrang_valid"),
        Index("idx_cuonsach_masach", "masach"),
        Index("idx_cuonsach_tinhtrang", "tinhtrang"),
        Index("idx_cuonsach_maphieunhap", "maphieunhap"),
    )

    id: Mapped[int] = mapped_column("macuonsach", Integer, Identity(always=False), primary_key=True)
    edition_id: Mapped[int] = mapped_column("masach", Integer, nullable=False)
    receipt_id: Mapped[int] = mapped_column("maphieunhap", Integer, nullable=False)
    status: Mapped[str] = mapped_column(
        "tinhtrang",
        String(20),
        nullable=False,
        server_default=text(f"'{BookCopyStatus.AVAILABLE.value}'"),
    )

    receipt_detail: Mapped[BookReceiptDetail] = relationship(back_populates="copies")
    borrow_details: Mapped[list["BorrowDetail"]] = relationship(back_populates="copy")
