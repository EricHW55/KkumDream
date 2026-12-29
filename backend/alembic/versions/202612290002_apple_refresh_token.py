"""Refresh token used to revoke Sign in with Apple when an account is deleted."""

import sqlalchemy as sa

from alembic import op

revision = "202612290002"
down_revision = "202612290001"


def upgrade() -> None:
    op.add_column("users", sa.Column("apple_refresh_token", sa.Text(), nullable=True))


def downgrade() -> None:
    op.drop_column("users", "apple_refresh_token")
