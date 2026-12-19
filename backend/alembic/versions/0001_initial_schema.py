"""Initial schema for all 21 Chapter 4 tables, constraints, and indexes.

Revision ID: 0001_initial_schema
Revises:
Create Date: 2026-12-19 00:00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0001_initial_schema"
down_revision: str | Sequence[str] | None = None
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    # 1. LOAIDOCGIA (Table 4.2)
    op.create_table(
        "loaidocgia",
        sa.Column(
            "maloaidocgia",
            sa.Integer(),
            sa.Identity(always=False),
            nullable=False,
        ),
        sa.Column("tenloaidocgia", sa.String(length=50), nullable=False),
        sa.PrimaryKeyConstraint("maloaidocgia", name="pk_loaidocgia"),
        sa.UniqueConstraint("tenloaidocgia", name="uq_loaidocgia_tenloaidocgia"),
    )
    op.create_index(
        "uq_loaidocgia_ten_lower",
        "loaidocgia",
        [sa.text("LOWER(tenloaidocgia)")],
        unique=True,
    )

    # 2. DOCGIA (Table 4.3)
    op.create_table(
        "docgia",
        sa.Column("madocgia", sa.Integer(), sa.Identity(always=False), nullable=False),
        sa.Column("hoten", sa.String(length=100), nullable=False),
        sa.Column("maloaidocgia", sa.Integer(), nullable=False),
        sa.Column("ngaysinh", sa.Date(), nullable=False),
        sa.Column("diachi", sa.String(length=200), nullable=False),
        sa.Column("email", sa.String(length=100), nullable=False),
        sa.Column("ngaylapthe", sa.Date(), nullable=False),
        sa.Column("ngayhethan", sa.Date(), nullable=False),
        sa.Column(
            "tongno",
            sa.Numeric(precision=12, scale=0),
            server_default=sa.text("0"),
            nullable=False,
        ),
        sa.CheckConstraint("tongno >= 0", name="ck_docgia_tongno_nonneg"),
        sa.ForeignKeyConstraint(
            ["maloaidocgia"],
            ["loaidocgia.maloaidocgia"],
            name="fk_docgia_maloaidocgia_loaidocgia",
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("madocgia", name="pk_docgia"),
    )
    op.create_index("idx_docgia_hoten", "docgia", ["hoten"], unique=False)
    op.create_index("idx_docgia_maloai", "docgia", ["maloaidocgia"], unique=False)
    op.create_index("idx_docgia_ngayhethan", "docgia", ["ngayhethan"], unique=False)
    op.create_index("idx_docgia_tongno", "docgia", ["tongno"], unique=False)

    # 3. PHIEUGIAHAN (Table 4.4)
    op.create_table(
        "phieugiahan",
        sa.Column(
            "maphieugiahan",
            sa.Integer(),
            sa.Identity(always=False),
            nullable=False,
        ),
        sa.Column("madocgia", sa.Integer(), nullable=False),
        sa.Column("ngaygiahan", sa.Date(), nullable=False),
        sa.Column("ngayhethancu", sa.Date(), nullable=False),
        sa.Column("ngayhethanmoi", sa.Date(), nullable=False),
        sa.ForeignKeyConstraint(
            ["madocgia"],
            ["docgia.madocgia"],
            name="fk_phieugiahan_madocgia_docgia",
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("maphieugiahan", name="pk_phieugiahan"),
    )
    op.create_index(
        "idx_phieugiahan_reader_date",
        "phieugiahan",
        ["madocgia", sa.text("ngaygiahan DESC")],
        unique=False,
    )

    # 4. THELOAI (Table 4.5)
    op.create_table(
        "theloai",
        sa.Column("matheloai", sa.Integer(), sa.Identity(always=False), nullable=False),
        sa.Column("tentheloai", sa.String(length=50), nullable=False),
        sa.PrimaryKeyConstraint("matheloai", name="pk_theloai"),
        sa.UniqueConstraint("tentheloai", name="uq_theloai_tentheloai"),
    )
    op.create_index(
        "uq_theloai_ten_lower",
        "theloai",
        [sa.text("LOWER(tentheloai)")],
        unique=True,
    )

    # 5. TACGIA (Table 4.6)
    op.create_table(
        "tacgia",
        sa.Column("matacgia", sa.Integer(), sa.Identity(always=False), nullable=False),
        sa.Column("tentacgia", sa.String(length=100), nullable=False),
        sa.PrimaryKeyConstraint("matacgia", name="pk_tacgia"),
        sa.UniqueConstraint("tentacgia", name="uq_tacgia_tentacgia"),
    )
    op.create_index(
        "uq_tacgia_ten_lower",
        "tacgia",
        [sa.text("LOWER(tentacgia)")],
        unique=True,
    )

    # 6. DAUSACH (Table 4.7)
    op.create_table(
        "dausach",
        sa.Column("madausach", sa.Integer(), sa.Identity(always=False), nullable=False),
        sa.Column("tendausach", sa.String(length=200), nullable=False),
        sa.Column("matheloai", sa.Integer(), nullable=False),
        sa.ForeignKeyConstraint(
            ["matheloai"],
            ["theloai.matheloai"],
            name="fk_dausach_matheloai_theloai",
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("madausach", name="pk_dausach"),
    )
    op.create_index("idx_dausach_tendausach", "dausach", ["tendausach"], unique=False)
    op.create_index("idx_dausach_matheloai", "dausach", ["matheloai"], unique=False)

    # 7. CTTACGIA (Table 4.8)
    op.create_table(
        "cttacgia",
        sa.Column("madausach", sa.Integer(), nullable=False),
        sa.Column("matacgia", sa.Integer(), nullable=False),
        sa.ForeignKeyConstraint(
            ["madausach"],
            ["dausach.madausach"],
            name="fk_cttacgia_madausach_dausach",
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["matacgia"],
            ["tacgia.matacgia"],
            name="fk_cttacgia_matacgia_tacgia",
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("madausach", "matacgia", name="pk_cttacgia"),
    )
    op.create_index("idx_cttacgia_matacgia", "cttacgia", ["matacgia"], unique=False)

    # 8. PHIEUNHAP (Table 4.9)
    op.create_table(
        "phieunhap",
        sa.Column(
            "maphieunhap",
            sa.Integer(),
            sa.Identity(always=False),
            nullable=False,
        ),
        sa.Column("ngaynhap", sa.Date(), nullable=False),
        sa.PrimaryKeyConstraint("maphieunhap", name="pk_phieunhap"),
    )

    # 9. SACH (Table 4.10)
    op.create_table(
        "sach",
        sa.Column("masach", sa.Integer(), sa.Identity(always=False), nullable=False),
        sa.Column("madausach", sa.Integer(), nullable=False),
        sa.Column("nhaxuatban", sa.String(length=100), nullable=False),
        sa.Column("namxuatban", sa.Integer(), nullable=False),
        sa.Column("trigia", sa.Numeric(precision=12, scale=0), nullable=False),
        sa.CheckConstraint("namxuatban > 0", name="ck_sach_namxuatban_pos"),
        sa.CheckConstraint("trigia > 0", name="ck_sach_trigia_pos"),
        sa.ForeignKeyConstraint(
            ["madausach"],
            ["dausach.madausach"],
            name="fk_sach_madausach_dausach",
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("masach", name="pk_sach"),
        sa.UniqueConstraint(
            "madausach",
            "nhaxuatban",
            "namxuatban",
            "trigia",
            name="uq_sach_edition",
        ),
    )

    # 10. CTPHIEUNHAP (Table 4.11)
    op.create_table(
        "ctphieunhap",
        sa.Column("maphieunhap", sa.Integer(), nullable=False),
        sa.Column("masach", sa.Integer(), nullable=False),
        sa.Column("soluongnhap", sa.Integer(), nullable=False),
        sa.CheckConstraint("soluongnhap > 0", name="ck_ctphieunhap_soluongnhap_pos"),
        sa.ForeignKeyConstraint(
            ["maphieunhap"],
            ["phieunhap.maphieunhap"],
            name="fk_ctphieunhap_maphieunhap_phieunhap",
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["masach"],
            ["sach.masach"],
            name="fk_ctphieunhap_masach_sach",
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("maphieunhap", "masach", name="pk_ctphieunhap"),
    )

    # 11. CUONSACH (Table 4.12)
    op.create_table(
        "cuonsach",
        sa.Column(
            "macuonsach",
            sa.Integer(),
            sa.Identity(always=False),
            nullable=False,
        ),
        sa.Column("masach", sa.Integer(), nullable=False),
        sa.Column("maphieunhap", sa.Integer(), nullable=False),
        sa.Column(
            "tinhtrang",
            sa.String(length=20),
            server_default=sa.text("'Có thể mượn'"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "tinhtrang IN ('Có thể mượn', 'Đang được mượn', 'Ngừng lưu hành')",
            name="ck_cuonsach_tinhtrang_valid",
        ),
        sa.ForeignKeyConstraint(
            ["maphieunhap", "masach"],
            ["ctphieunhap.maphieunhap", "ctphieunhap.masach"],
            name="fk_cuonsach_ctphieunhap",
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("macuonsach", name="pk_cuonsach"),
    )
    op.create_index("idx_cuonsach_masach", "cuonsach", ["masach"], unique=False)
    op.create_index("idx_cuonsach_tinhtrang", "cuonsach", ["tinhtrang"], unique=False)
    op.create_index("idx_cuonsach_maphieunhap", "cuonsach", ["maphieunhap"], unique=False)

    # 12. PHIEUMUON (Table 4.13)
    op.create_table(
        "phieumuon",
        sa.Column(
            "maphieumuon",
            sa.Integer(),
            sa.Identity(always=False),
            nullable=False,
        ),
        sa.Column("madocgia", sa.Integer(), nullable=False),
        sa.Column("ngaymuon", sa.Date(), nullable=False),
        sa.Column("hantra", sa.Date(), nullable=False),
        sa.CheckConstraint("hantra >= ngaymuon", name="ck_phieumuon_hantra_gte_ngaymuon"),
        sa.ForeignKeyConstraint(
            ["madocgia"],
            ["docgia.madocgia"],
            name="fk_phieumuon_madocgia_docgia",
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("maphieumuon", name="pk_phieumuon"),
    )
    op.create_index("idx_phieumuon_madocgia", "phieumuon", ["madocgia"], unique=False)
    op.create_index("idx_phieumuon_ngaymuon", "phieumuon", ["ngaymuon"], unique=False)
    op.create_index("idx_phieumuon_hantra", "phieumuon", ["hantra"], unique=False)

    # 13. PHIEUTRA (Table 4.15)
    op.create_table(
        "phieutra",
        sa.Column("maphieutra", sa.Integer(), sa.Identity(always=False), nullable=False),
        sa.Column("madocgia", sa.Integer(), nullable=False),
        sa.Column("ngaytra", sa.Date(), nullable=False),
        sa.Column("mucphatapdung", sa.Numeric(precision=12, scale=0), nullable=False),
        sa.Column(
            "tienphatkynay",
            sa.Numeric(precision=12, scale=0),
            server_default=sa.text("0"),
            nullable=False,
        ),
        sa.Column("tongnomoi", sa.Numeric(precision=12, scale=0), nullable=False),
        sa.CheckConstraint("mucphatapdung >= 0", name="ck_phieutra_mucphatapdung_nonneg"),
        sa.CheckConstraint("tienphatkynay >= 0", name="ck_phieutra_tienphatkynay_nonneg"),
        sa.CheckConstraint(
            "tongnomoi >= tienphatkynay",
            name="ck_phieutra_tongnomoi_gte_tienphatkynay",
        ),
        sa.ForeignKeyConstraint(
            ["madocgia"],
            ["docgia.madocgia"],
            name="fk_phieutra_madocgia_docgia",
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("maphieutra", name="pk_phieutra"),
    )
    op.create_index("idx_phieutra_madocgia", "phieutra", ["madocgia"], unique=False)
    op.create_index("idx_phieutra_ngaytra", "phieutra", ["ngaytra"], unique=False)

    # 14. CTMUON (Table 4.14)
    op.create_table(
        "ctmuon",
        sa.Column("mactmuon", sa.Integer(), sa.Identity(always=False), nullable=False),
        sa.Column("maphieumuon", sa.Integer(), nullable=False),
        sa.Column("macuonsach", sa.Integer(), nullable=False),
        sa.Column("maphieutra", sa.Integer(), nullable=True),
        sa.Column(
            "tienphat",
            sa.Numeric(precision=12, scale=0),
            server_default=sa.text("0"),
            nullable=False,
        ),
        sa.CheckConstraint("tienphat >= 0", name="ck_ctmuon_tienphat_nonneg"),
        sa.ForeignKeyConstraint(
            ["maphieumuon"],
            ["phieumuon.maphieumuon"],
            name="fk_ctmuon_maphieumuon_phieumuon",
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["macuonsach"],
            ["cuonsach.macuonsach"],
            name="fk_ctmuon_macuonsach_cuonsach",
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["maphieutra"],
            ["phieutra.maphieutra"],
            name="fk_ctmuon_maphieutra_phieutra",
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("mactmuon", name="pk_ctmuon"),
        sa.UniqueConstraint("maphieumuon", "macuonsach", name="uq_ctmuon_slip_copy"),
    )
    op.create_index(
        "uq_ctmuon_open_copy",
        "ctmuon",
        ["macuonsach"],
        unique=True,
        postgresql_where=sa.text("maphieutra IS NULL"),
    )
    op.create_index("idx_ctmuon_maphieutra", "ctmuon", ["maphieutra"], unique=False)
    op.create_index("idx_ctmuon_macuonsach", "ctmuon", ["macuonsach"], unique=False)

    # 15. PHIEUTHU (Table 4.16)
    op.create_table(
        "phieuthu",
        sa.Column("maphieuthu", sa.Integer(), sa.Identity(always=False), nullable=False),
        sa.Column("madocgia", sa.Integer(), nullable=False),
        sa.Column("ngaythu", sa.Date(), nullable=False),
        sa.Column("tongnotruocthu", sa.Numeric(precision=12, scale=0), nullable=False),
        sa.Column("sotienthu", sa.Numeric(precision=12, scale=0), nullable=False),
        sa.Column("conlai", sa.Numeric(precision=12, scale=0), nullable=False),
        sa.CheckConstraint("tongnotruocthu > 0", name="ck_phieuthu_tongnotruocthu_pos"),
        sa.CheckConstraint(
            "sotienthu > 0 AND sotienthu <= tongnotruocthu",
            name="ck_phieuthu_sotienthu_bounds",
        ),
        sa.CheckConstraint(
            "conlai >= 0 AND conlai = tongnotruocthu - sotienthu",
            name="ck_phieuthu_conlai_valid",
        ),
        sa.ForeignKeyConstraint(
            ["madocgia"],
            ["docgia.madocgia"],
            name="fk_phieuthu_madocgia_docgia",
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("maphieuthu", name="pk_phieuthu"),
    )
    op.create_index("idx_phieuthu_madocgia", "phieuthu", ["madocgia"], unique=False)

    # 16. PHIEUXULY (Table 4.17)
    op.create_table(
        "phieuxuly",
        sa.Column(
            "maphieuxuly",
            sa.Integer(),
            sa.Identity(always=False),
            nullable=False,
        ),
        sa.Column("mactmuon", sa.Integer(), nullable=False),
        sa.Column("tinhtrangsach", sa.String(length=20), nullable=False),
        sa.Column("trigiaapdung", sa.Numeric(precision=12, scale=0), nullable=False),
        sa.Column("tileboithuongapdung", sa.Numeric(precision=5, scale=2), nullable=False),
        sa.Column(
            "tienboithuong",
            sa.Numeric(precision=12, scale=0),
            server_default=sa.text("0"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "tinhtrangsach IN ('Mất', 'Hư hỏng')",
            name="ck_phieuxuly_tinhtrangsach_valid",
        ),
        sa.CheckConstraint("trigiaapdung > 0", name="ck_phieuxuly_trigiaapdung_pos"),
        sa.CheckConstraint(
            "tileboithuongapdung >= 0",
            name="ck_phieuxuly_tileboithuongapdung_nonneg",
        ),
        sa.CheckConstraint("tienboithuong >= 0", name="ck_phieuxuly_tienboithuong_nonneg"),
        sa.ForeignKeyConstraint(
            ["mactmuon"],
            ["ctmuon.mactmuon"],
            name="fk_phieuxuly_mactmuon_ctmuon",
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("maphieuxuly", name="pk_phieuxuly"),
        sa.UniqueConstraint("mactmuon", name="uq_phieuxuly_mactmuon"),
    )

    # 17. THAMSO (Table 4.18)
    op.create_table(
        "thamso",
        sa.Column("tenthamso", sa.String(length=50), nullable=False),
        sa.Column("giatri", sa.Numeric(precision=12, scale=2), nullable=False),
        sa.CheckConstraint("giatri >= 0", name="ck_thamso_giatri_nonneg"),
        sa.PrimaryKeyConstraint("tenthamso", name="pk_thamso"),
    )

    # 18. NHOMNGUOIDUNG (Table 4.19)
    op.create_table(
        "nhomnguoidung",
        sa.Column("manhom", sa.Integer(), sa.Identity(always=False), nullable=False),
        sa.Column("tennhom", sa.String(length=50), nullable=False),
        sa.PrimaryKeyConstraint("manhom", name="pk_nhomnguoidung"),
        sa.UniqueConstraint("tennhom", name="uq_nhomnguoidung_tennhom"),
    )
    op.create_index(
        "uq_nhomnguoidung_tennhom_lower",
        "nhomnguoidung",
        [sa.text("LOWER(tennhom)")],
        unique=True,
    )

    # 19. CHUCNANG (Table 4.20)
    op.create_table(
        "chucnang",
        sa.Column("machucnang", sa.Integer(), sa.Identity(always=False), nullable=False),
        sa.Column("tenchucnang", sa.String(length=100), nullable=False),
        sa.PrimaryKeyConstraint("machucnang", name="pk_chucnang"),
        sa.UniqueConstraint("tenchucnang", name="uq_chucnang_tenchucnang"),
    )

    # 20. PHANQUYEN (Table 4.21)
    op.create_table(
        "phanquyen",
        sa.Column("manhom", sa.Integer(), nullable=False),
        sa.Column("machucnang", sa.Integer(), nullable=False),
        sa.ForeignKeyConstraint(
            ["manhom"],
            ["nhomnguoidung.manhom"],
            name="fk_phanquyen_manhom_nhomnguoidung",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["machucnang"],
            ["chucnang.machucnang"],
            name="fk_phanquyen_machucnang_chucnang",
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("manhom", "machucnang", name="pk_phanquyen"),
    )

    # 21. TAIKHOAN (Table 4.22)
    op.create_table(
        "taikhoan",
        sa.Column("tendangnhap", sa.String(length=50), nullable=False),
        sa.Column("manhom", sa.Integer(), nullable=False),
        sa.Column("hoten", sa.String(length=100), nullable=False),
        sa.Column("matkhaubam", sa.String(length=255), nullable=False),
        sa.ForeignKeyConstraint(
            ["manhom"],
            ["nhomnguoidung.manhom"],
            name="fk_taikhoan_manhom_nhomnguoidung",
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("tendangnhap", name="pk_taikhoan"),
    )


def downgrade() -> None:
    op.drop_table("taikhoan")
    op.drop_table("phanquyen")
    op.drop_table("chucnang")
    op.drop_index("uq_nhomnguoidung_tennhom_lower", table_name="nhomnguoidung")
    op.drop_table("nhomnguoidung")
    op.drop_table("thamso")
    op.drop_table("phieuxuly")
    op.drop_index("idx_phieuthu_madocgia", table_name="phieuthu")
    op.drop_table("phieuthu")
    op.drop_index("idx_ctmuon_macuonsach", table_name="ctmuon")
    op.drop_index("idx_ctmuon_maphieutra", table_name="ctmuon")
    op.drop_index("uq_ctmuon_open_copy", table_name="ctmuon")
    op.drop_table("ctmuon")
    op.drop_index("idx_phieutra_ngaytra", table_name="phieutra")
    op.drop_index("idx_phieutra_madocgia", table_name="phieutra")
    op.drop_table("phieutra")
    op.drop_index("idx_phieumuon_hantra", table_name="phieumuon")
    op.drop_index("idx_phieumuon_ngaymuon", table_name="phieumuon")
    op.drop_index("idx_phieumuon_madocgia", table_name="phieumuon")
    op.drop_table("phieumuon")
    op.drop_index("idx_cuonsach_maphieunhap", table_name="cuonsach")
    op.drop_index("idx_cuonsach_tinhtrang", table_name="cuonsach")
    op.drop_index("idx_cuonsach_masach", table_name="cuonsach")
    op.drop_table("cuonsach")
    op.drop_table("ctphieunhap")
    op.drop_table("sach")
    op.drop_table("phieunhap")
    op.drop_index("idx_cttacgia_matacgia", table_name="cttacgia")
    op.drop_table("cttacgia")
    op.drop_index("idx_dausach_matheloai", table_name="dausach")
    op.drop_index("idx_dausach_tendausach", table_name="dausach")
    op.drop_table("dausach")
    op.drop_index("uq_tacgia_ten_lower", table_name="tacgia")
    op.drop_table("tacgia")
    op.drop_index("uq_theloai_ten_lower", table_name="theloai")
    op.drop_table("theloai")
    op.drop_index("idx_phieugiahan_reader_date", table_name="phieugiahan")
    op.drop_table("phieugiahan")
    op.drop_index("idx_docgia_tongno", table_name="docgia")
    op.drop_index("idx_docgia_ngayhethan", table_name="docgia")
    op.drop_index("idx_docgia_maloai", table_name="docgia")
    op.drop_index("idx_docgia_hoten", table_name="docgia")
    op.drop_table("docgia")
    op.drop_index("uq_loaidocgia_ten_lower", table_name="loaidocgia")
    op.drop_table("loaidocgia")
