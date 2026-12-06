"""financial ledger

Revision ID: 0009_financial_ledger
Revises: 0008_logistics_and_providers
Create Date: 2026-12-05 23:14:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0009_financial_ledger"
down_revision: str | Sequence[str] | None = "0008_logistics_and_providers"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "financial_entries",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("property_id", sa.Integer(), nullable=False),
        sa.Column("entry_type", sa.String(length=50), nullable=False),
        sa.Column("amount", sa.Float(), nullable=False),
        sa.Column("description", sa.String(length=500), nullable=False),
        sa.Column("reference_id", sa.String(length=255), nullable=True),
        sa.Column("recorded_by", sa.Integer(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["property_id"], ["properties.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["recorded_by"], ["users.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(op.f("ix_financial_entries_id"), "financial_entries", ["id"], unique=False)
    op.create_index(
        op.f("ix_financial_entries_property_id"),
        "financial_entries",
        ["property_id"],
        unique=False,
    )


def downgrade() -> None:
    op.drop_index(op.f("ix_financial_entries_property_id"), table_name="financial_entries")
    op.drop_index(op.f("ix_financial_entries_id"), table_name="financial_entries")
    op.drop_table("financial_entries")
