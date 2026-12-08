"""Add image_url to inventory_items.

Revision ID: 0011_inventory_image_url
Revises: 0010_partner_organizations
Create Date: 2026-12-08
"""

from alembic import op
import sqlalchemy as sa

revision = "0011_inventory_image_url"
down_revision = "0010_partner_organizations"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("inventory_items", sa.Column("image_url", sa.String(1024), nullable=True))


def downgrade() -> None:
    op.drop_column("inventory_items", "image_url")
