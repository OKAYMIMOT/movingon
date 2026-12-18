"""add ai credits on users and ai_usage_events table

Revision ID: 0016_ai_credits_and_usage
Revises: 0015_property_portal_state
Create Date: 2026-12-18 14:05:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0016_ai_credits_and_usage"
down_revision: str | None = "0015_property_portal_state"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "users",
        sa.Column("plan_tier", sa.String(length=32), nullable=False, server_default="free"),
    )
    op.add_column(
        "users",
        sa.Column("scans_remaining", sa.Integer(), nullable=False, server_default="15"),
    )
    op.add_column(
        "users",
        sa.Column("enhancements_remaining", sa.Integer(), nullable=False, server_default="5"),
    )
    op.add_column(
        "users",
        sa.Column("price_checks_remaining", sa.Integer(), nullable=False, server_default="15"),
    )
    op.add_column(
        "users",
        sa.Column("listings_remaining", sa.Integer(), nullable=False, server_default="20"),
    )
    op.add_column(
        "users",
        sa.Column("is_beta_unlimited", sa.Boolean(), nullable=False, server_default=sa.false()),
    )

    op.create_table(
        "ai_usage_events",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
        sa.Column("action", sa.String(length=50), nullable=False),
        sa.Column("plan_tier", sa.String(length=32), nullable=False, server_default="free"),
        sa.Column("estimated_cost_cents", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
    )
    op.create_index("ix_ai_usage_events_user_id", "ai_usage_events", ["user_id"])
    op.create_index("ix_ai_usage_events_action", "ai_usage_events", ["action"])
    op.create_index("ix_ai_usage_events_created_at", "ai_usage_events", ["created_at"])


def downgrade() -> None:
    op.drop_index("ix_ai_usage_events_created_at", table_name="ai_usage_events")
    op.drop_index("ix_ai_usage_events_action", table_name="ai_usage_events")
    op.drop_index("ix_ai_usage_events_user_id", table_name="ai_usage_events")
    op.drop_table("ai_usage_events")
    op.drop_column("users", "is_beta_unlimited")
    op.drop_column("users", "listings_remaining")
    op.drop_column("users", "price_checks_remaining")
    op.drop_column("users", "enhancements_remaining")
    op.drop_column("users", "scans_remaining")
    op.drop_column("users", "plan_tier")
