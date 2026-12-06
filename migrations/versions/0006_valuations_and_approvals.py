"""valuations and approvals

Revision ID: 0006_valuations_and_approvals
Revises: 0005_inventory_items
Create Date: 2026-12-05 23:02:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0006_valuations_and_approvals"
down_revision: str | Sequence[str] | None = "0005_inventory_items"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "comparable_sales",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("property_id", sa.Integer(), nullable=False),
        sa.Column("item_id", sa.Integer(), nullable=False),
        sa.Column("source", sa.String(length=100), nullable=False),
        sa.Column("title", sa.String(length=255), nullable=False),
        sa.Column("price", sa.Float(), nullable=False),
        sa.Column("is_completed", sa.Boolean(), nullable=False),
        sa.Column("url", sa.String(length=500), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["item_id"], ["inventory_items.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["property_id"], ["properties.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(op.f("ix_comparable_sales_id"), "comparable_sales", ["id"], unique=False)
    op.create_index(
        op.f("ix_comparable_sales_item_id"), "comparable_sales", ["item_id"], unique=False
    )
    op.create_index(
        op.f("ix_comparable_sales_property_id"),
        "comparable_sales",
        ["property_id"],
        unique=False,
    )

    op.create_table(
        "disposition_approvals",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("property_id", sa.Integer(), nullable=False),
        sa.Column("item_id", sa.Integer(), nullable=False),
        sa.Column("approved_by", sa.Integer(), nullable=True),
        sa.Column("disposition", sa.String(length=50), nullable=False),
        sa.Column("approved_price", sa.Float(), nullable=True),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["approved_by"], ["users.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["item_id"], ["inventory_items.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["property_id"], ["properties.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        op.f("ix_disposition_approvals_id"), "disposition_approvals", ["id"], unique=False
    )
    op.create_index(
        op.f("ix_disposition_approvals_item_id"),
        "disposition_approvals",
        ["item_id"],
        unique=False,
    )
    op.create_index(
        op.f("ix_disposition_approvals_property_id"),
        "disposition_approvals",
        ["property_id"],
        unique=False,
    )


def downgrade() -> None:
    op.drop_index(op.f("ix_disposition_approvals_property_id"), table_name="disposition_approvals")
    op.drop_index(op.f("ix_disposition_approvals_item_id"), table_name="disposition_approvals")
    op.drop_index(op.f("ix_disposition_approvals_id"), table_name="disposition_approvals")
    op.drop_table("disposition_approvals")
    op.drop_index(op.f("ix_comparable_sales_property_id"), table_name="comparable_sales")
    op.drop_index(op.f("ix_comparable_sales_item_id"), table_name="comparable_sales")
    op.drop_index(op.f("ix_comparable_sales_id"), table_name="comparable_sales")
    op.drop_table("comparable_sales")
