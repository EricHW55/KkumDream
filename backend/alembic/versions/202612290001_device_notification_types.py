"""Per-device notification types. NULL means every type, as older apps expect."""

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision = "202612290001"
down_revision = "202612280003"


def upgrade() -> None:
    op.add_column(
        "device_tokens",
        sa.Column("notification_types", postgresql.ARRAY(sa.Text()), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("device_tokens", "notification_types")
