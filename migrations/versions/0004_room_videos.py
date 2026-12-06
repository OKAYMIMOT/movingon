"""room videos

Revision ID: 0004_room_videos
Revises: 0003_properties_and_rooms
Create Date: 2026-12-05 22:55:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0004_room_videos"
down_revision: str | Sequence[str] | None = "0003_properties_and_rooms"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "room_videos",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("property_id", sa.Integer(), nullable=False),
        sa.Column("room_id", sa.Integer(), nullable=False),
        sa.Column("uploaded_by", sa.Integer(), nullable=True),
        sa.Column("s3_key", sa.String(length=500), nullable=False),
        sa.Column("filename", sa.String(length=255), nullable=False),
        sa.Column("content_type", sa.String(length=100), nullable=False),
        sa.Column("status", sa.String(length=50), nullable=False),
        sa.Column("duration_seconds", sa.Integer(), nullable=True),
        sa.Column("frame_count", sa.Integer(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["property_id"], ["properties.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["room_id"], ["rooms.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["uploaded_by"], ["users.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("s3_key"),
    )
    op.create_index(op.f("ix_room_videos_id"), "room_videos", ["id"], unique=False)
    op.create_index(op.f("ix_room_videos_property_id"), "room_videos", ["property_id"], unique=False)
    op.create_index(op.f("ix_room_videos_room_id"), "room_videos", ["room_id"], unique=False)


def downgrade() -> None:
    op.drop_index(op.f("ix_room_videos_room_id"), table_name="room_videos")
    op.drop_index(op.f("ix_room_videos_property_id"), table_name="room_videos")
    op.drop_index(op.f("ix_room_videos_id"), table_name="room_videos")
    op.drop_table("room_videos")
