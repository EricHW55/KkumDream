"""Notifications of one room, turned off by one member."""

import sqlalchemy as sa

from alembic import op

revision = "202612300001"
down_revision = "202612290002"


def upgrade() -> None:
    op.add_column(
        "group_members",
        sa.Column("muted", sa.Boolean(), nullable=False, server_default=sa.false()),
    )


def downgrade() -> None:
    op.drop_column("group_members", "muted")
