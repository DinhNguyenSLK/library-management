"""Add case-insensitive functional unique index on `sach` edition publisher.

Revision ID: 0002_sach_publisher_lower
Revises: 0001_initial_schema
Create Date: 2026-12-21 00:00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0002_sach_publisher_lower"
down_revision: str | Sequence[str] | None = "0001_initial_schema"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_index(
        "uq_sach_edition_lower",
        "sach",
        ["madausach", sa.text("LOWER(nhaxuatban)"), "namxuatban", "trigia"],
        unique=True,
    )


def downgrade() -> None:
    op.drop_index("uq_sach_edition_lower", table_name="sach")
