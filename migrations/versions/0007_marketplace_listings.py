"""marketplace listings

Revision ID: 0007_marketplace_listings
Revises: 0006_valuations_and_approvals
Create Date: 2026-12-05 23:05:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0007_marketplace_listings"
down_revision: str | Sequence[str] | None = "0006_valuations_and_approvals"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "marketplace_listings",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("property_id", sa.Integer(), nullable=False),
        sa.Column("item_id", sa.Integer(), nullable=False),
        sa.Column("platform", sa.String(length=50), nullable=False),
        sa.Column("title", sa.String(length=255), nullable=False),
        sa.Column("description", sa.Text(), nullable=False),
        sa.Column("price", sa.Float(), nullable=False),
        sa.Column("status", sa.String(length=50), nullable=False),
        sa.Column("external_id", sa.String(length=255), nullable=True),
        sa.Column("external_url", sa.String(length=500), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["item_id"], ["inventory_items.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["property_id"], ["properties.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        op.f("ix_marketplace_listings_id"), "marketplace_listings", ["id"], unique=False
    )
    op.create_index(
        op.f("ix_marketplace_listings_item_id"),
        "marketplace_listings",
        ["item_id"],
        unique=False,
    )
    op.create_index(
        op.f("ix_marketplace_listings_property_id"),
        "marketplace_listings",
        ["property_id"],
        unique=False,
    )


def downgrade() -> None:
    op.drop_index(op.f("ix_marketplace_listings_property_id"), table_name="marketplace_listings")
    op.drop_index(op.f("ix_marketplace_listings_item_id"), table_name="marketplace_listings")
    op.drop_index(op.f("ix_marketplace_listings_id"), table_name="marketplace_listings")
    op.drop_table("marketplace_listings")
