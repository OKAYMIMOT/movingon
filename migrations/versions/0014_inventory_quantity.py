"""add quantity to inventory_items

Revision ID: 0014_inventory_quantity
Revises: 0013_harbor_light_donations
Create Date: 2026-12-10 11:36:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0014_inventory_quantity"
down_revision: str | None = "0013_harbor_light_donations"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "inventory_items",
        sa.Column("quantity", sa.Integer(), nullable=False, server_default="1"),
    )


def downgrade() -> None:
    op.drop_column("inventory_items", "quantity")
