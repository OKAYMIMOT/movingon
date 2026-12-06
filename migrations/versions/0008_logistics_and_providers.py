"""logistics and providers

Revision ID: 0008_logistics_and_providers
Revises: 0007_marketplace_listings
Create Date: 2026-12-05 23:08:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0008_logistics_and_providers"
down_revision: str | Sequence[str] | None = "0007_marketplace_listings"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "buyer_inquiries",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("property_id", sa.Integer(), nullable=False),
        sa.Column("listing_id", sa.Integer(), nullable=False),
        sa.Column("buyer_name", sa.String(length=255), nullable=False),
        sa.Column("buyer_contact", sa.String(length=255), nullable=False),
        sa.Column("message", sa.Text(), nullable=False),
        sa.Column("status", sa.String(length=50), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["listing_id"], ["marketplace_listings.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["property_id"], ["properties.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(op.f("ix_buyer_inquiries_id"), "buyer_inquiries", ["id"], unique=False)
    op.create_index(
        op.f("ix_buyer_inquiries_listing_id"), "buyer_inquiries", ["listing_id"], unique=False
    )
    op.create_index(
        op.f("ix_buyer_inquiries_property_id"), "buyer_inquiries", ["property_id"], unique=False
    )

    op.create_table(
        "pickup_schedules",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("property_id", sa.Integer(), nullable=False),
        sa.Column("listing_id", sa.Integer(), nullable=False),
        sa.Column("buyer_name", sa.String(length=255), nullable=False),
        sa.Column("scheduled_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("status", sa.String(length=50), nullable=False),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["listing_id"], ["marketplace_listings.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["property_id"], ["properties.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(op.f("ix_pickup_schedules_id"), "pickup_schedules", ["id"], unique=False)
    op.create_index(
        op.f("ix_pickup_schedules_listing_id"), "pickup_schedules", ["listing_id"], unique=False
    )
    op.create_index(
        op.f("ix_pickup_schedules_property_id"), "pickup_schedules", ["property_id"], unique=False
    )

    op.create_table(
        "service_providers",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("name", sa.String(length=255), nullable=False),
        sa.Column("service_type", sa.String(length=50), nullable=False),
        sa.Column("phone", sa.String(length=50), nullable=True),
        sa.Column("email", sa.String(length=255), nullable=True),
        sa.Column("service_area", sa.String(length=255), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(op.f("ix_service_providers_id"), "service_providers", ["id"], unique=False)

    op.create_table(
        "provider_bookings",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("property_id", sa.Integer(), nullable=False),
        sa.Column("provider_id", sa.Integer(), nullable=False),
        sa.Column("service_type", sa.String(length=50), nullable=False),
        sa.Column("scheduled_date", sa.DateTime(timezone=True), nullable=True),
        sa.Column("quoted_amount", sa.Float(), nullable=True),
        sa.Column("status", sa.String(length=50), nullable=False),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["property_id"], ["properties.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["provider_id"], ["service_providers.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(op.f("ix_provider_bookings_id"), "provider_bookings", ["id"], unique=False)
    op.create_index(
        op.f("ix_provider_bookings_property_id"),
        "provider_bookings",
        ["property_id"],
        unique=False,
    )
    op.create_index(
        op.f("ix_provider_bookings_provider_id"),
        "provider_bookings",
        ["provider_id"],
        unique=False,
    )


def downgrade() -> None:
    op.drop_index(op.f("ix_provider_bookings_provider_id"), table_name="provider_bookings")
    op.drop_index(op.f("ix_provider_bookings_property_id"), table_name="provider_bookings")
    op.drop_index(op.f("ix_provider_bookings_id"), table_name="provider_bookings")
    op.drop_table("provider_bookings")
    op.drop_index(op.f("ix_service_providers_id"), table_name="service_providers")
    op.drop_table("service_providers")
    op.drop_index(op.f("ix_pickup_schedules_property_id"), table_name="pickup_schedules")
    op.drop_index(op.f("ix_pickup_schedules_listing_id"), table_name="pickup_schedules")
    op.drop_index(op.f("ix_pickup_schedules_id"), table_name="pickup_schedules")
    op.drop_table("pickup_schedules")
    op.drop_index(op.f("ix_buyer_inquiries_property_id"), table_name="buyer_inquiries")
    op.drop_index(op.f("ix_buyer_inquiries_listing_id"), table_name="buyer_inquiries")
    op.drop_index(op.f("ix_buyer_inquiries_id"), table_name="buyer_inquiries")
    op.drop_table("buyer_inquiries")
