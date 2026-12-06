"""partner organizations

Revision ID: 0010_partner_organizations
Revises: 0009_financial_ledger
Create Date: 2026-12-05 23:18:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0010_partner_organizations"
down_revision: str | Sequence[str] | None = "0009_financial_ledger"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "partner_organizations",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("name", sa.String(length=255), nullable=False),
        sa.Column("partner_type", sa.String(length=50), nullable=False),
        sa.Column("contact_email", sa.String(length=255), nullable=False),
        sa.Column("is_active", sa.Boolean(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        op.f("ix_partner_organizations_id"), "partner_organizations", ["id"], unique=False
    )


def downgrade() -> None:
    op.drop_index(op.f("ix_partner_organizations_id"), table_name="partner_organizations")
    op.drop_table("partner_organizations")
