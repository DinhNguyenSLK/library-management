"""Configuration and RBAC ORM models (Tables 4.18–4.22)."""

from decimal import Decimal

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    ForeignKey,
    Identity,
    Index,
    Integer,
    Numeric,
    String,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base


class SystemParameter(Base):
    """Table 4.18: `THAMSO` — Dynamic regulation parameters (Table 4.23)."""

    __tablename__ = "thamso"
    __table_args__ = (CheckConstraint("giatri >= 0", name="giatri_nonneg"),)

    key: Mapped[str] = mapped_column("tenthamso", String(50), primary_key=True)
    value: Mapped[Decimal] = mapped_column("giatri", Numeric(12, 2), nullable=False)


class DamageLevel(Base):
    """`MUCHUHONG` — Configurable book damage percentage -> compensation rate mapping (MH19)."""

    __tablename__ = "muchuhong"
    __table_args__ = (
        CheckConstraint("tilehuhong >= 1 AND tilehuhong <= 100", name="tilehuhong_range"),
        CheckConstraint("tileboithuong >= 0", name="muchuhong_tileboithuong_nonneg"),
    )

    id: Mapped[int] = mapped_column(
        "mamuchuhong", Integer, Identity(always=False), primary_key=True
    )
    damage_rate: Mapped[int] = mapped_column("tilehuhong", Integer, nullable=False, unique=True)
    compensation_rate: Mapped[Decimal] = mapped_column(
        "tileboithuong", Numeric(5, 2), nullable=False
    )
    retires_book: Mapped[bool] = mapped_column(
        "ngungluuhanh", Boolean, nullable=False, server_default=text("true")
    )
    description: Mapped[str] = mapped_column(
        "mota", String(100), nullable=False, server_default=text("''")
    )


class UserGroup(Base):
    """Table 4.19: `NHOMNGUOIDUNG` — User groups (`"Quản trị viên"`, `"Thủ thư"`, etc.)."""

    __tablename__ = "nhomnguoidung"
    __table_args__ = (Index("uq_nhomnguoidung_tennhom_lower", text("LOWER(tennhom)"), unique=True),)

    id: Mapped[int] = mapped_column("manhom", Integer, Identity(always=False), primary_key=True)
    name: Mapped[str] = mapped_column("tennhom", String(50), nullable=False, unique=True)

    permissions: Mapped[list["GroupPermission"]] = relationship(
        back_populates="group",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )
    accounts: Mapped[list["UserAccount"]] = relationship(back_populates="group")


class SystemFunction(Base):
    """Table 4.20: `CHUCNANG` — Software requirement functions (YC1–YC12)."""

    __tablename__ = "chucnang"

    id: Mapped[int] = mapped_column("machucnang", Integer, Identity(always=False), primary_key=True)
    name: Mapped[str] = mapped_column("tenchucnang", String(100), nullable=False, unique=True)

    group_permissions: Mapped[list["GroupPermission"]] = relationship(back_populates="function")


class GroupPermission(Base):
    """Table 4.21: `PHANQUYEN` — Permissions granted to each user group."""

    __tablename__ = "phanquyen"

    group_id: Mapped[int] = mapped_column(
        "manhom",
        Integer,
        ForeignKey("nhomnguoidung.manhom", ondelete="CASCADE"),
        primary_key=True,
    )
    function_id: Mapped[int] = mapped_column(
        "machucnang",
        Integer,
        ForeignKey("chucnang.machucnang", ondelete="RESTRICT"),
        primary_key=True,
    )

    group: Mapped[UserGroup] = relationship(back_populates="permissions")
    function: Mapped[SystemFunction] = relationship(back_populates="group_permissions")


class UserAccount(Base):
    """Table 4.22: `TAIKHOAN` — Staff login accounts (BM12)."""

    __tablename__ = "taikhoan"

    username: Mapped[str] = mapped_column("tendangnhap", String(50), primary_key=True)
    group_id: Mapped[int] = mapped_column(
        "manhom",
        Integer,
        ForeignKey("nhomnguoidung.manhom", ondelete="RESTRICT"),
        nullable=False,
    )
    full_name: Mapped[str] = mapped_column("hoten", String(100), nullable=False)
    password_hash: Mapped[str] = mapped_column("matkhaubam", String(255), nullable=False)

    group: Mapped[UserGroup] = relationship(back_populates="accounts")
