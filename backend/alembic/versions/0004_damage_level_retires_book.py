"""Add configurable `ngungluuhanh` flag to `muchuhong` damage tiers.

Revision ID: 0004_damage_level_retires_book
Revises: 0003_fine_toggles_damage_tiers
Create Date: 2026-12-30 15:55:00
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0004_damage_level_retires_book"
down_revision: str | Sequence[str] | None = "0003_fine_toggles_damage_tiers"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "muchuhong",
        sa.Column(
            "ngungluuhanh",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("true"),
        ),
    )
    # Mild/medium default tiers (<= 50%) remain available for borrowing after return.
    op.execute(
        "UPDATE muchuhong SET ngungluuhanh = false WHERE tilehuhong IN (25, 50);"
    )


def downgrade() -> None:
    op.drop_column("muchuhong", "ngungluuhanh")
