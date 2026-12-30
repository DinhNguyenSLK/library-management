"""Add void/reversal audit columns to `phieuthu` fine receipts.

Revision ID: 0005_fine_receipt_void_columns
Revises: 0004_damage_level_retires_book
Create Date: 2026-12-30 16:48:00
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0005_fine_receipt_void_columns"
down_revision: str | Sequence[str] | None = "0004_damage_level_retires_book"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "phieuthu",
        sa.Column(
            "dahuy",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("false"),
        ),
    )
    op.add_column(
        "phieuthu",
        sa.Column("lydohuy", sa.String(length=255), nullable=True),
    )
    op.add_column(
        "phieuthu",
        sa.Column("nguoihuy", sa.String(length=50), nullable=True),
    )
    op.add_column(
        "phieuthu",
        sa.Column("thoigianhuy", sa.DateTime(timezone=True), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("phieuthu", "thoigianhuy")
    op.drop_column("phieuthu", "nguoihuy")
    op.drop_column("phieuthu", "lydohuy")
    op.drop_column("phieuthu", "dahuy")
