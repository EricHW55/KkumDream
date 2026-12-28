"""Private archive favorites."""

from alembic import op

revision = "202612280001"
down_revision = "202606140001"


def upgrade() -> None:
    op.execute("""
        CREATE TABLE dream_favorites (
            user_id uuid REFERENCES users(id) ON DELETE CASCADE,
            dream_id uuid REFERENCES dreams(id) ON DELETE CASCADE,
            created_at timestamptz NOT NULL DEFAULT now(),
            PRIMARY KEY(user_id, dream_id)
        )
    """)
    op.execute("ALTER TABLE dream_favorites ENABLE ROW LEVEL SECURITY")
    op.create_index(
        "ix_favorites_user_created", "dream_favorites", ["user_id", "created_at", "dream_id"]
    )
    op.create_index("ix_favorites_dream", "dream_favorites", ["dream_id"])


def downgrade() -> None:
    op.drop_table("dream_favorites")
