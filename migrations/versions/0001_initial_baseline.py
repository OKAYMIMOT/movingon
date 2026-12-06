"""initial baseline

Revision ID: 0001_initial_baseline
Revises:
Create Date: 2026-12-05 22:25:00.000000
"""

from typing import Sequence, Union

revision: str = "0001_initial_baseline"
down_revision: Union[str, Sequence[str], None] = None
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    pass


def downgrade() -> None:
    pass
