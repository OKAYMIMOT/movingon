"""add portal_state to properties

Revision ID: 0015_property_portal_state
Revises: 0014_inventory_quantity
Create Date: 2026-12-12 12:36:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0015_property_portal_state"
down_revision: str | None = "0014_inventory_quantity"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "properties",
        sa.Column("portal_state", sa.Text(), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("properties", "portal_state")
