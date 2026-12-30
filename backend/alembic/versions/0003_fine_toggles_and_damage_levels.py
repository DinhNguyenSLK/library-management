"""Add fine/compensation policy toggles, `muchuhong` damage tiers, and BM9 damage snapshot.

Revision ID: 0003_fine_toggles_damage_tiers
Revises: 0002_sach_publisher_lower
Create Date: 2026-12-30 15:10:00
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0003_fine_toggles_damage_tiers"
down_revision: str | Sequence[str] | None = "0002_sach_publisher_lower"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "muchuhong",
        sa.Column("mamuchuhong", sa.Integer(), sa.Identity(always=False), nullable=False),
        sa.Column("tilehuhong", sa.Integer(), nullable=False),
        sa.Column("tileboithuong", sa.Numeric(5, 2), nullable=False),
        sa.Column("mota", sa.String(length=100), nullable=False, server_default=sa.text("''")),
        sa.CheckConstraint("tilehuhong >= 1 AND tilehuhong <= 100", name="tilehuhong_range"),
        sa.CheckConstraint("tileboithuong >= 0", name="muchuhong_tileboithuong_nonneg"),
        sa.PrimaryKeyConstraint("mamuchuhong"),
        sa.UniqueConstraint("tilehuhong"),
    )

    op.add_column(
        "phieuxuly",
        sa.Column("tilehuhongapdung", sa.Integer(), nullable=True),
    )
    op.create_check_constraint(
        "tilehuhongapdung_range",
        "phieuxuly",
        "tilehuhongapdung IS NULL OR (tilehuhongapdung >= 1 AND tilehuhongapdung <= 100)",
    )

    # Seed default policy toggles and default damage tiers idempotently on existing DBs.
    op.execute(
        """
        INSERT INTO thamso (tenthamso, giatri)
        VALUES ('ApDungPhatTraTre', 1), ('ApDungBoiThuong', 1)
        ON CONFLICT (tenthamso) DO NOTHING;
        """
    )
    op.execute(
        """
        INSERT INTO muchuhong (tilehuhong, tileboithuong, mota)
        VALUES
            (25, 0.30, 'Hư hỏng nhẹ (rách bìa, bẩn trang)'),
            (50, 0.50, 'Hư hỏng trung bình (rách nhiều trang)'),
            (75, 0.80, 'Hư hỏng nặng (bong gáy, thấm nước)'),
            (100, 1.00, 'Hư hỏng hoàn toàn (không thể phục hồi)')
        ON CONFLICT (tilehuhong) DO NOTHING;
        """
    )


def downgrade() -> None:
    op.drop_constraint("tilehuhongapdung_range", "phieuxuly", type_="check")
    op.drop_column("phieuxuly", "tilehuhongapdung")
    op.execute(
        "DELETE FROM thamso WHERE tenthamso IN ('ApDungPhatTraTre', 'ApDungBoiThuong');"
    )
    op.drop_table("muchuhong")
