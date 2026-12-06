"""initial baseline

Revision ID: 0001_initial_baseline
Revises:
Create Date: 2026-12-05 22:25:00.000000
"""

from collections.abc import Sequence

revision: str = "0001_initial_baseline"
down_revision: str | Sequence[str] | None = None
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    pass


def downgrade() -> None:
    pass
