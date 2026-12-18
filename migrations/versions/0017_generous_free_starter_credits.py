"""raise default free starter credits to 300 across scans, enhancements, price checks, and listings

Revision ID: 0017_generous_free_starter_credits
Revises: 0016_ai_credits_and_usage
Create Date: 2026-12-18 15:00:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0017_generous_free_starter_credits"
down_revision: str | None = "0016_ai_credits_and_usage"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.alter_column("users", "scans_remaining", server_default="300")
    op.alter_column("users", "enhancements_remaining", server_default="300")
    op.alter_column("users", "price_checks_remaining", server_default="300")
    op.alter_column("users", "listings_remaining", server_default="300")
    op.execute(
        sa.text(
            "UPDATE users "
            "SET scans_remaining = CASE WHEN scans_remaining < 300 THEN 300 ELSE scans_remaining END, "
            "    enhancements_remaining = CASE WHEN enhancements_remaining < 300 THEN 300 ELSE enhancements_remaining END, "
            "    price_checks_remaining = CASE WHEN price_checks_remaining < 300 THEN 300 ELSE price_checks_remaining END, "
            "    listings_remaining = CASE WHEN listings_remaining < 300 THEN 300 ELSE listings_remaining END "
            "WHERE plan_tier = 'free'"
        )
    )


def downgrade() -> None:
    op.alter_column("users", "scans_remaining", server_default="15")
    op.alter_column("users", "enhancements_remaining", server_default="5")
    op.alter_column("users", "price_checks_remaining", server_default="15")
    op.alter_column("users", "listings_remaining", server_default="20")
