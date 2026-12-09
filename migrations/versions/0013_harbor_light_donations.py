"""Add harbor_light_donations table

Revision ID: 0013_harbor_light_donations
Revises: 0012_inventory_image_url_text
Create Date: 2026-12-09
"""

from alembic import op
import sqlalchemy as sa

revision = "0013_harbor_light_donations"
down_revision = "0012_inventory_image_url_text"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "harbor_light_donations",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("property_address", sa.String(length=255), nullable=False),
        sa.Column("seller_name", sa.String(length=255), nullable=False),
        sa.Column("seller_email", sa.String(length=255), nullable=False, server_default=""),
        sa.Column("seller_phone", sa.String(length=64), nullable=False, server_default=""),
        sa.Column("preferred_dates_json", sa.Text(), nullable=False, server_default="[]"),
        sa.Column("items_json", sa.Text(), nullable=False, server_default="[]"),
        sa.Column("total_estimated_value", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("status", sa.String(length=32), nullable=False, server_default="pending"),
        sa.Column("confirmed_date", sa.String(length=64), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        op.f("ix_harbor_light_donations_id"),
        "harbor_light_donations",
        ["id"],
        unique=False,
    )


def downgrade() -> None:
    op.drop_index(op.f("ix_harbor_light_donations_id"), table_name="harbor_light_donations")
    op.drop_table("harbor_light_donations")
