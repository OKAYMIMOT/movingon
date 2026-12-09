"""Widen inventory_items.image_url to Text for cross-device studio photo sync.

Revision ID: 0012_inventory_image_url_text
Revises: 0011_inventory_image_url
Create Date: 2026-12-08
"""

from alembic import op
import sqlalchemy as sa

revision = "0012_inventory_image_url_text"
down_revision = "0011_inventory_image_url"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.alter_column(
        "inventory_items",
        "image_url",
        existing_type=sa.String(length=1024),
        type_=sa.Text(),
        existing_nullable=True,
    )


def downgrade() -> None:
    op.alter_column(
        "inventory_items",
        "image_url",
        existing_type=sa.Text(),
        type_=sa.String(length=1024),
        existing_nullable=True,
    )
